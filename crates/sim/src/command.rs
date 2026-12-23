//! Everything a player can ask for. Commands arrive from the network, so
//! nothing in them is trusted.

use crate::defs::*;
use crate::fx::{Fx, V2};
use crate::path::line_clear;
use crate::slab::Eid;
use crate::units::smart_order;
use crate::world::*;
use serde::{Deserialize, Serialize};

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum Formation {
    Line,
    Box,
    Loose,
}

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum Verb {
    Attack,
    Enter,
    Repair,
    Mend,
    Sway,
    Guard,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Command {
    Move { units: Vec<Eid>, to: V2, form: Formation, attack: bool, queue: bool },
    Patrol { units: Vec<Eid>, to: V2, queue: bool },
    /// Context-sensitive order on an entity, as from a right-click.
    Smart { units: Vec<Eid>, target: Eid, queue: bool },
    Do { units: Vec<Eid>, verb: Verb, target: Eid, queue: bool },
    AttackGround { units: Vec<Eid>, at: V2 },
    Build { units: Vec<Eid>, kind: BuildingKind, x: i16, y: i16, rot: bool, queue: bool },
    Wall { units: Vec<Eid>, kind: BuildingKind, from: (i16, i16), to: (i16, i16), queue: bool },
    Train { building: Eid, unit: UnitKind, count: u8 },
    Research { building: Eid, tech: Tech },
    Cancel { building: Eid, slot: u8 },
    Rally { buildings: Vec<Eid>, to: V2, target: Eid },
    Stance { units: Vec<Eid>, stance: Stance },
    Stop { units: Vec<Eid> },
    Delete { ids: Vec<Eid> },
    Eject { building: Eid },
    Bell { on: bool },
    Deliver { units: Vec<Eid> },
    GateLock { building: Eid, locked: bool },
    Trade { buy: bool, res: Res },
    Tribute { to: u8, res: Res, amount: u16 },
    DropHeart { units: Vec<Eid> },
    Resign,
    /// Host only: a player left and the computer takes over.
    HandOver { player: u8 },
    /// Host only: the player has come back.
    TakeBack { player: u8 },
}

/// Tiles a dragged wall covers: along one axis, then the other.
pub fn wall_line(from: (i16, i16), to: (i16, i16)) -> Vec<(i32, i32)> {
    let (mut x, mut y) = (from.0 as i32, from.1 as i32);
    let (tx, ty) = (to.0 as i32, to.1 as i32);
    let mut out = vec![(x, y)];
    while (x, y) != (tx, ty) && out.len() < 160 {
        // Longer axis first keeps the corner near the start of the drag.
        if (tx - x).abs() >= (ty - y).abs() {
            x += (tx - x).signum();
        } else {
            y += (ty - y).signum();
        }
        out.push((x, y));
    }
    out
}

impl World {
    fn mine(&self, p: u8, units: &[Eid]) -> Vec<Eid> {
        let mut out: Vec<Eid> = units
            .iter()
            .copied()
            .take(400)
            .filter(|id| {
                self.units.get(*id).is_some_and(|u| u.owner == p && u.alive() && u.inside.is_none())
            })
            .collect();
        out.sort_unstable();
        out.dedup();
        out
    }
    fn my_building(&self, p: u8, id: Eid) -> Option<&Building> {
        self.blds.get(id).filter(|b| b.owner == p && b.alive())
    }

    /// Replace or extend a unit's orders.
    pub(crate) fn give(&mut self, id: Eid, order: Order, queue: bool) {
        let Some(u) = self.units.get(id) else { return };
        if queue && !u.orders.is_empty() {
            if u.orders.len() < 24 {
                self.units.get_mut(id).unwrap().orders.push_back(order);
            }
            return;
        }
        // Leave the garden to someone else.
        if let Some(Order::Gather { target, .. }) = u.orders.front().copied() {
            if let Some(b) = self.blds.get_mut(target) {
                if b.worker == id {
                    b.worker = Eid::NONE;
                }
            }
        }
        let drop = match order {
            // Carrying something else? Hand it in first if that is on the way.
            Order::Gather { src, .. } => {
                let u = self.units.get(id).unwrap();
                u.load > 0
                    && u.load_res != src.res()
                    && self
                        .nearest_drop(u.owner, u.load_res, u.pos)
                        .is_some_and(|d| d.1.dist(u.pos) < Fx::int(7))
            }
            _ => false,
        };
        let u = self.units.get_mut(id).unwrap();
        u.orders.clear();
        if drop {
            u.orders.push_back(Order::Deliver);
        }
        u.orders.push_back(order);
        u.halt();
        u.engaged = Eid::NONE;
        u.windup = 0;
        u.channel = 0;
        u.returning = false;
        u.fails = 0;
        u.pace = Fx::ZERO;
        u.saved = None;
        u.home = match order {
            Order::Move { to, .. } | Order::AttackMove { to, .. } => to,
            _ => u.pos,
        };
    }

    /// Places for a group around a point, front rank first.
    fn slots(&self, ids: &[Eid], to: V2, form: Formation) -> Vec<(Eid, V2)> {
        let n = ids.len() as i32;
        if n == 1 {
            return vec![(ids[0], to)];
        }
        let us: Vec<&Unit> = ids.iter().map(|i| self.units.get(*i).unwrap()).collect();
        let (mut sx, mut sy) = (0i64, 0i64);
        for u in &us {
            sx += u.pos.x.0 as i64;
            sy += u.pos.y.0 as i64;
        }
        let mid = V2::new(Fx((sx / n as i64) as i32), Fx((sy / n as i64) as i32));
        let mut dir = (to - mid).normalized();
        if dir == V2::ZERO {
            dir = V2::from_angle(us[0].facing);
        }
        let side = dir.perp();
        let rank = |u: &Unit| -> i32 {
            match u.kind {
                k if k == UnitKind::Hercules => 0,
                k if k.is(class::BEETLE | class::FLYING) => 1,
                k if k.is(class::INFANTRY) => 2,
                k if k.is(class::RANGED) => 3,
                UnitKind::Forager => 4,
                k if k.is(class::SIEGE) => 5,
                _ => 6,
            }
        };
        let widest = us.iter().map(|u| u.radius()).max().unwrap();
        let mut gap = widest + widest + Fx::milli(170);
        let mut cols = match form {
            Formation::Line => crate::fx::isqrt((n * 3) as u64) as i32,
            Formation::Box => crate::fx::isqrt((n - 1) as u64) as i32 + 1,
            Formation::Loose => {
                gap += Fx::milli(900);
                crate::fx::isqrt((n * 2) as u64) as i32
            }
        };
        cols = cols.clamp(1, n);
        let mut order: Vec<usize> = (0..us.len()).collect();
        order.sort_by_key(|i| (rank(us[*i]), us[*i].id));
        let rows = (n + cols - 1) / cols;
        let team = self.team(us[0].owner);
        let mut out = Vec::with_capacity(us.len());
        for (r, row) in order.chunks(cols as usize).enumerate() {
            // Keep left on the left, so paths do not cross.
            let mut row = row.to_vec();
            row.sort_by_key(|i| ((us[*i].pos - mid).dot(side), us[*i].id));
            let len = row.len() as i32;
            for (c, i) in row.into_iter().enumerate() {
                let lat = Fx(gap.0 / 2 * (2 * c as i32 - (len - 1)));
                let back = Fx(gap.0 / 2 * (rows - 1 - 2 * r as i32));
                let p = to + side.scale(lat) + dir.scale(back);
                let ok = us[i].kind.is(class::FLYING)
                    || (self.map.passable(p.tx(), p.ty(), team) && line_clear(&self.map, to, p, team));
                let half = Fx::HALF;
                let p = V2::new(
                    p.x.clamp(half, Fx::int(self.map.w) - half),
                    p.y.clamp(half, Fx::int(self.map.h) - half),
                );
                out.push((us[i].id, if ok { p } else { to }));
            }
        }
        out
    }

    pub(crate) fn order_move(&mut self, ids: &[Eid], to: V2, form: Formation, attack: bool, queue: bool) {
        if ids.is_empty() {
            return;
        }
        let team = self.team(self.units.get(ids[0]).unwrap().owner);
        let all_fly = ids.iter().all(|i| self.units.get(*i).unwrap().kind.is(class::FLYING));
        let to = V2::new(
            to.x.clamp(Fx::HALF, Fx::int(self.map.w) - Fx::HALF),
            to.y.clamp(Fx::HALF, Fx::int(self.map.h) - Fx::HALF),
        );
        let to = if all_fly || self.map.passable(to.tx(), to.ty(), team) {
            to
        } else {
            match self.map.nearest_open(to.tx(), to.ty(), team, 20) {
                Some((x, y)) => V2::tile(x, y),
                None => to,
            }
        };
        // Marching together means marching at the pace of the slowest.
        let pace = if ids.len() > 1 {
            ids.iter()
                .map(|i| self.ustats(self.units.get(*i).unwrap()).speed)
                .min()
                .unwrap_or(Fx::ZERO)
        } else {
            Fx::ZERO
        };
        let via = (ids.len() >= 3).then_some((to.tx() as i16, to.ty() as i16));
        for (id, p) in self.slots(ids, to, form) {
            let fly = self.units.get(id).unwrap().kind.is(class::FLYING);
            let via = if fly { None } else { via };
            let o = if attack {
                Order::AttackMove { to: p, via, pace }
            } else {
                Order::Move { to: p, via, pace }
            };
            self.give(id, o, queue);
        }
    }

    fn short_of(&mut self, p: u8, cost: &Cost) {
        let have = self.players[p as usize].res;
        if let Some(r) = RES.iter().find(|r| have[**r as usize] < cost[**r as usize]) {
            self.events.push(Event::CannotAfford { owner: p, res: *r });
        }
    }

    /// What a right-click with this unit on that entity would do.
    pub fn intent(&self, unit: Eid, target: Eid) -> Option<Order> {
        smart_order(self, self.units.get(unit)?, target)
    }

    /// Whether the tech tree allows this building right now.
    pub fn building_unlocked(&self, p: u8, k: BuildingKind) -> bool {
        let pl = &self.players[p as usize];
        pl.age >= k.def().age && k.def().needs.is_none_or(|n| self.has_building(p, n))
    }
    pub fn unit_unlocked(&self, p: u8, k: UnitKind) -> bool {
        let pl = &self.players[p as usize];
        pl.age >= k.def().age
            && k.def().at.is_some()
            && (!k.is(class::UNIQUE) || pl.faction.def().unique == k)
    }
    /// Available, not yet known and not already under way.
    pub fn tech_open(&self, p: u8, t: Tech) -> bool {
        let pl = &self.players[p as usize];
        let d = t.def();
        pl.age >= d.age
            && !pl.has(t)
            && !pl.is_pending(t)
            && d.faction.is_none_or(|f| f == pl.faction)
            && d.needs.is_none_or(|n| pl.has(n))
    }
    /// Distinct buildings of the current instar needed before moulting.
    pub fn moult_ready(&self, p: u8) -> bool {
        self.moult_count(p) >= 2
    }
    pub fn moult_count(&self, p: u8) -> usize {
        let age = self.players[p as usize].age;
        let mut kinds: Vec<BuildingKind> = self
            .owned_blds(p)
            .filter(|b| b.built && b.kind.counts_for_moult() && b.kind.def().age == age)
            .map(|b| b.kind)
            .collect();
        kinds.sort_unstable();
        kinds.dedup();
        // A Spire is effort enough on its own.
        if kinds.contains(&BuildingKind::Spire) {
            return 2;
        }
        kinds.len()
    }

    pub fn apply(&mut self, p: u8, cmd: &Command) {
        if let Command::HandOver { player } = cmd {
            let i = *player as usize;
            if i < self.players.len() && self.ai[i].is_none() {
                let d = crate::player::Difficulty::Standard;
                self.players[i].control = crate::player::Control::Ai(d);
                self.ai[i] = Some(crate::ai::AiState::new(d, self.cfg.seed, *player));
            }
            return;
        }
        if let Command::TakeBack { player } = cmd {
            let i = *player as usize;
            if i < self.players.len() && self.ai[i].is_some() {
                self.players[i].control = crate::player::Control::Human;
                self.ai[i] = None;
            }
            return;
        }
        if !self.players.get(p as usize).is_some_and(|pl| pl.alive) || self.winner.is_some() {
            return;
        }
        match cmd {
            Command::Move { units, to, form, attack, queue } => {
                let ids = self.mine(p, units);
                self.order_move(&ids, *to, *form, *attack, *queue);
            }
            Command::Patrol { units, to, queue } => {
                for id in self.mine(p, units) {
                    let a = self.units.get(id).unwrap().pos;
                    self.give(id, Order::Patrol { a, b: *to }, *queue);
                }
            }
            Command::Smart { units, target, queue } => {
                let area = self.target(*target).map(|t| t.area).or_else(|| {
                    self.nodes.get(*target).map(|n| n.area())
                });
                let Some(area) = area else { return };
                if target.is_unit() && !self.can_target(p, *target) {
                    return;
                }
                let mut rest = Vec::new();
                for id in self.mine(p, units) {
                    if id == *target {
                        continue;
                    }
                    match smart_order(self, self.units.get(id).unwrap(), *target) {
                        Some(o) => {
                            self.give(id, o, *queue);
                            // Keep new crews off nodes that are already full.
                            if let Some(n) = self.nodes.get_mut(*target) {
                                n.crew = n.crew.saturating_add(1);
                            }
                        }
                        None => rest.push(id),
                    }
                }
                if !rest.is_empty() {
                    self.order_move(&rest, area.center(), Formation::Box, false, *queue);
                }
            }
            Command::Do { units, verb, target, queue } => {
                for id in self.mine(p, units) {
                    if id == *target {
                        continue;
                    }
                    let k = self.units.get(id).unwrap().kind;
                    let t = *target;
                    let o = match verb {
                        Verb::Attack if k.def().attack > 0 && self.can_target(p, t) => {
                            Order::Attack { target: t }
                        }
                        Verb::Enter => Order::Enter { target: t },
                        Verb::Repair if k == UnitKind::Forager => Order::Repair { target: t },
                        Verb::Mend if k == UnitKind::Luminary => Order::Mend { target: t },
                        Verb::Sway if k == UnitKind::Luminary => Order::Sway { target: t },
                        Verb::Guard => Order::Follow { target: t },
                        _ => continue,
                    };
                    self.give(id, o, *queue);
                }
            }
            Command::AttackGround { units, at } => {
                for id in self.mine(p, units) {
                    let k = self.units.get(id).unwrap().kind;
                    if matches!(k, UnitKind::Bombardier | UnitKind::Cicada) {
                        self.give(id, Order::AttackGround { at: *at }, false);
                    }
                }
            }
            Command::Build { units, kind, x, y, rot, queue } => {
                self.cmd_build(p, units, *kind, &[(*x as i32, *y as i32)], *rot, *queue);
            }
            Command::Wall { units, kind, from, to, queue } => {
                if kind.is_wall() && !kind.is_gate() {
                    let tiles = wall_line(*from, *to);
                    self.cmd_build(p, units, *kind, &tiles, false, *queue);
                }
            }
            Command::Train { building, unit, count } => {
                for _ in 0..(*count).clamp(1, 10) {
                    let Some(b) = self.my_building(p, *building) else { return };
                    if !b.built
                        || unit.def().at != Some(b.kind)
                        || !self.unit_unlocked(p, *unit)
                        || b.queue.len() >= QUEUE_MAX
                    {
                        return;
                    }
                    let st = &self.mods(p).units[*unit as usize];
                    let (cost, total) = (st.cost, st.train);
                    if !self.players[p as usize].pay(&cost) {
                        self.short_of(p, &cost);
                        return;
                    }
                    self.blds.get_mut(*building).unwrap().queue.push_back(QItem {
                        make: Make::Unit(*unit),
                        paid: cost,
                        done: 0,
                        total,
                    });
                }
            }
            Command::Research { building, tech } => {
                let Some(b) = self.my_building(p, *building) else { return };
                if !b.built
                    || tech.def().at != b.kind
                    || !self.tech_open(p, *tech)
                    || b.queue.len() >= QUEUE_MAX
                    || (tech.is_moult() && !self.moult_ready(p))
                {
                    return;
                }
                let cost = self.players[p as usize].tech_cost(*tech);
                if !self.players[p as usize].pay(&cost) {
                    self.short_of(p, &cost);
                    return;
                }
                self.players[p as usize].pending |= 1 << *tech as u64;
                self.blds.get_mut(*building).unwrap().queue.push_back(QItem {
                    make: Make::Tech(*tech),
                    paid: cost,
                    done: 0,
                    total: tech.def().time,
                });
            }
            Command::Cancel { building, slot } => {
                if self.my_building(p, *building).is_none() {
                    return;
                }
                let b = self.blds.get_mut(*building).unwrap();
                if let Some(q) = b.queue.remove(*slot as usize) {
                    b.stalled = false;
                    let pl = &mut self.players[p as usize];
                    pl.refund(&q.paid);
                    if let Make::Tech(t) = q.make {
                        pl.pending &= !(1 << t as u64);
                    }
                }
            }
            Command::Rally { buildings, to, target } => {
                for id in buildings.iter().take(60) {
                    if self.my_building(p, *id).is_some() {
                        let b = self.blds.get_mut(*id).unwrap();
                        // Rallying a building onto itself clears the flag.
                        b.rally = if b.area().contains(*to) && b.kind.def().garrison == 0 {
                            None
                        } else {
                            Some((*to, *target))
                        };
                    }
                }
            }
            Command::Stance { units, stance } => {
                for id in self.mine(p, units) {
                    let u = self.units.get_mut(id).unwrap();
                    if u.kind.is_military() {
                        u.stance = *stance;
                        u.engaged = Eid::NONE;
                        u.home = u.pos;
                    }
                }
            }
            Command::Stop { units } => {
                for id in self.mine(p, units) {
                    let pos = self.units.get(id).unwrap().pos;
                    self.give(id, Order::Move { to: pos, via: None, pace: Fx::ZERO }, false);
                    self.units.get_mut(id).unwrap().orders.clear();
                }
            }
            Command::Delete { ids } => {
                for id in ids.iter().take(60) {
                    if let Some(u) = self.units.get_mut(*id) {
                        if u.owner == p {
                            u.hp = 0;
                        }
                    }
                    if let Some(b) = self.my_building(p, *id) {
                        let (built, cost) = (b.built, self.bstats(b).cost);
                        let left = 100 - (b.progress as u64 * 100 / self.build_total(b).max(1) as u64) as i32;
                        self.blds.get_mut(*id).unwrap().hp = 0;
                        if !built {
                            // Unused material comes back.
                            let back = cost.map(|c| c * left / 100);
                            self.players[p as usize].refund(&back);
                        }
                    }
                }
            }
            Command::Eject { building } => {
                if self.my_building(p, *building).is_some() {
                    self.eject_all(*building);
                }
            }
            Command::Bell { on } => self.ring_bell(p, *on),
            Command::Deliver { units } => {
                for id in self.mine(p, units) {
                    let u = self.units.get(id).unwrap();
                    if u.load > 0 {
                        // Go back to work afterwards.
                        let back = u.orders.front().copied().filter(|o| matches!(o, Order::Gather { .. }));
                        self.give(id, Order::Deliver, false);
                        if let Some(o) = back {
                            self.give(id, o, true);
                        }
                    }
                }
            }
            Command::GateLock { building, locked } => {
                if self.my_building(p, *building).is_some() {
                    self.set_gate_lock(*building, *locked);
                }
            }
            Command::Trade { buy, res } => self.trade(p, *buy, *res),
            Command::Tribute { to, res, amount } => {
                let n = *amount as i32;
                let i = *to as usize;
                if *to == p || i >= self.players.len() || !self.players[i].alive || n <= 0 {
                    return;
                }
                if !self.has_building(p, BuildingKind::Exchange) {
                    return;
                }
                let mut cost = [0; 4];
                cost[*res as usize] = n * 5 / 4;
                if !self.players[p as usize].pay(&cost) {
                    self.short_of(p, &cost);
                    return;
                }
                self.players[p as usize].tally.tribute += n;
                self.players[i].res[*res as usize] += n;
                self.events.push(Event::Tribute { from: p, to: *to, res: *res, amount: n });
            }
            Command::DropHeart { units } => {
                for id in self.mine(p, units) {
                    let u = self.units.get_mut(id).unwrap();
                    if u.heart {
                        u.heart = false;
                        let pos = u.pos;
                        self.drop_node(NodeKind::AmberHeart, pos, 1, 0);
                    }
                }
            }
            Command::Resign => self.defeat(p),
            Command::HandOver { .. } | Command::TakeBack { .. } => {}
        }
    }

    fn cmd_build(
        &mut self,
        p: u8,
        units: &[Eid],
        kind: BuildingKind,
        tiles: &[(i32, i32)],
        rot: bool,
        queue: bool,
    ) {
        let crew: Vec<Eid> = self
            .mine(p, units)
            .into_iter()
            .filter(|id| self.units.get(*id).unwrap().kind == UnitKind::Forager)
            .collect();
        if crew.is_empty() || !self.building_unlocked(p, kind) {
            return;
        }
        let cost = self.mods(p).blds[kind as usize].cost;
        let mut sites = Vec::new();
        for (x, y) in tiles {
            if !self.can_place(p, kind, *x, *y, rot && kind.is_gate()) {
                continue;
            }
            if !self.players[p as usize].pay(&cost) {
                self.short_of(p, &cost);
                break;
            }
            sites.push(self.place(p, kind, *x, *y, rot && kind.is_gate(), false));
        }
        if sites.is_empty() {
            if tiles.len() == 1 && can_afford(&self.players[p as usize].res, &cost) {
                self.events.push(Event::BadPlace { owner: p });
            }
            return;
        }
        // Long walls are shared out: each builder starts at a different piece.
        for (i, id) in crew.iter().enumerate() {
            let first = i * sites.len() / crew.len();
            self.give(*id, Order::Build { site: sites[first] }, queue);
        }
    }

    fn ring_bell(&mut self, p: u8, on: bool) {
        self.players[p as usize].bell = on;
        self.events.push(Event::BellRung { owner: p, on });
        if !on {
            let homes: Vec<Eid> = self
                .owned_blds(p)
                .filter(|b| {
                    b.garrison.iter().any(|g| self.units.get(*g).is_some_and(|u| u.saved.is_some()))
                })
                .map(|b| b.id)
                .collect();
            for b in homes {
                self.eject_all(b);
            }
            // Those still running for cover turn round.
            let ids: Vec<Eid> = self
                .owned(p)
                .filter(|u| u.saved.is_some() && u.inside.is_none())
                .map(|u| u.id)
                .collect();
            for id in ids {
                let o = self.units.get_mut(id).unwrap().saved.take().unwrap();
                self.give(id, o, false);
            }
            return;
        }
        let mut room: Vec<(Eid, V2, usize)> = self
            .owned_blds(p)
            .filter(|b| {
                b.built && (b.kind == BuildingKind::GreatMound || b.kind.is(class::TOWER | class::FORTRESS))
            })
            .map(|b| (b.id, b.center(), b.kind.def().garrison - b.garrison.len().min(b.kind.def().garrison)))
            .collect();
        let crew: Vec<Eid> = self
            .owned(p)
            .filter(|u| u.kind == UnitKind::Forager && u.inside.is_none())
            .map(|u| u.id)
            .collect();
        for id in crew {
            let u = self.units.get(id).unwrap();
            let pos = u.pos;
            let back = u.orders.front().copied();
            let Some(home) = room.iter_mut().filter(|r| r.2 > 0).min_by_key(|r| (r.1.dist_sq(pos), r.0))
            else {
                return;
            };
            home.2 -= 1;
            let target = home.0;
            self.give(id, Order::Enter { target }, false);
            self.units.get_mut(id).unwrap().saved = back.or(Some(Order::Move { to: pos, via: None, pace: Fx::ZERO }));
        }
    }

    /// Resin paid for, or received for, 100 of a resource.
    pub fn price(&self, buy: bool, res: Res) -> i32 {
        let m = self.market[res as usize];
        if buy {
            m * 130 / 100
        } else {
            m * 70 / 100
        }
    }

    fn trade(&mut self, p: u8, buy: bool, res: Res) {
        if res == Res::Resin || !self.has_building(p, BuildingKind::Exchange) {
            return;
        }
        let price = self.price(buy, res);
        let mut cost = [0; 4];
        let mut gain = [0; 4];
        if buy {
            cost[Res::Resin as usize] = price;
            gain[res as usize] = 100;
        } else {
            cost[res as usize] = 100;
            gain[Res::Resin as usize] = price;
        }
        if !self.players[p as usize].pay(&cost) {
            self.short_of(p, &cost);
            return;
        }
        self.players[p as usize].refund(&gain);
        let m = &mut self.market[res as usize];
        *m = (*m + if buy { 3 } else { -3 }).clamp(20, 400);
    }
}
