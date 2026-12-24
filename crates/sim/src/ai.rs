//! Computer kingdoms.
//!
//! The AI is part of the world: it draws from its own seeded generator, issues
//! ordinary `Command`s and is saved with everything else. Every peer therefore
//! computes the same opponent without a byte of network traffic.

use crate::command::{Command, Formation, Verb};
use crate::defs::*;
use crate::fx::{Fx, V2};
use crate::map::*;
use crate::player::Difficulty;
use crate::rng::Rng;
use crate::slab::Eid;
use crate::world::*;
use serde::{Deserialize, Serialize};
use Tech as T;

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Temper {
    /// Early pressure from the Pit.
    Rusher,
    /// Economy first, then weight of numbers.
    Boomer,
    /// Steady upgrades and mixed armies.
    Marshal,
}

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
enum War {
    Muster,
    /// Gathering outside the enemy's walls.
    Stage,
    March,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct AiState {
    pub level: Difficulty,
    pub temper: Temper,
    me: u8,
    rng: Rng,
    war: War,
    wave: u32,
    not_before: u32,
    march_began: u32,
    squad: Vec<Eid>,
    /// Whom the current march is for, and where it gathers.
    mark: u8,
    stage: V2,
    /// What the march has broken so far, and when that last grew.
    gain: (u32, u32),
    raiders: Vec<Eid>,
    next_raid: u32,
    scout: Eid,
    scout_leg: u16,
    bell_until: u32,
    last_shuffle: u32,
    /// Tick of the last failed search for building room, to avoid retrying at once.
    no_room: u32,
}

impl AiState {
    pub fn new(level: Difficulty, seed: u64, me: u8) -> AiState {
        let mut rng = Rng::new(seed ^ 0xA1A1 ^ ((me as u64) << 32));
        let temper = match rng.below(3) {
            0 => Temper::Rusher,
            1 => Temper::Boomer,
            _ => Temper::Marshal,
        };
        AiState {
            level,
            temper,
            me,
            rng,
            war: War::Muster,
            wave: 0,
            not_before: 0,
            march_began: 0,
            squad: Vec::new(),
            mark: GAIA,
            stage: V2::ZERO,
            gain: (0, 0),
            raiders: Vec::new(),
            next_raid: 0,
            scout: Eid::NONE,
            scout_leg: 0,
            bell_until: 0,
            last_shuffle: 0,
            no_room: 0,
        }
    }
    /// What the kingdom is up to, for the test runner.
    pub fn mood(&self) -> String {
        format!("{:?} {}{}", self.war, self.squad.len(), if self.raiders.is_empty() { "" } else { "+r" })
    }
    fn beat(&self) -> u32 {
        match self.level {
            Difficulty::Gentle => 50,
            Difficulty::Standard => 26,
            Difficulty::Hard => 16,
            Difficulty::Merciless => 10,
        }
    }
    fn pick<T: Copy>(&self, by_level: [T; 4]) -> T {
        by_level[self.level as usize]
    }
}

pub fn think(w: &mut World) {
    if w.winner.is_some() {
        return;
    }
    for p in 0..w.players.len() {
        if !w.players[p].alive {
            continue;
        }
        let Some(every) = w.ai[p].as_ref().map(|a| a.beat()) else { continue };
        if (w.tick + p as u32 * 5) % every != 0 {
            continue;
        }
        let mut ai = w.ai[p].take().unwrap();
        ai.turn(w);
        w.ai[p] = Some(ai);
    }
}

/// A head count, taken once per thought.
struct Census {
    foragers: Vec<Eid>,
    idle: Vec<Eid>,
    on: [i32; 4],
    builders: i32,
    army: Vec<Eid>,
    kinds: [i32; UNIT_KINDS],
    queued: [i32; UNIT_KINDS],
    blds: [i32; BUILDING_KINDS],
    done: [i32; BUILDING_KINDS],
    home: V2,
    mound: Eid,
    unfinished: Vec<Eid>,
}

impl Census {
    fn take(w: &World, me: u8) -> Census {
        let start = w.players[me as usize].start;
        let mut c = Census {
            foragers: Vec::new(),
            idle: Vec::new(),
            on: [0; 4],
            builders: 0,
            army: Vec::new(),
            kinds: [0; UNIT_KINDS],
            queued: [0; UNIT_KINDS],
            blds: [0; BUILDING_KINDS],
            done: [0; BUILDING_KINDS],
            home: V2::tile(start.0 as i32, start.1 as i32),
            mound: Eid::NONE,
            unfinished: Vec::new(),
        };
        for b in w.owned_blds(me) {
            c.blds[b.kind as usize] += 1;
            if b.built {
                c.done[b.kind as usize] += 1;
                if b.kind == BuildingKind::GreatMound && c.mound.is_none() {
                    c.mound = b.id;
                    c.home = b.center();
                }
            } else {
                c.unfinished.push(b.id);
            }
            for q in &b.queue {
                if let Make::Unit(k) = q.make {
                    c.queued[k as usize] += 1;
                }
            }
        }
        for u in w.owned(me) {
            c.kinds[u.kind as usize] += 1;
            if u.kind == UnitKind::Forager {
                c.foragers.push(u.id);
                match u.orders.front() {
                    None if u.inside.is_none() => c.idle.push(u.id),
                    Some(Order::Gather { src, .. }) => c.on[src.res() as usize] += 1,
                    Some(Order::Build { .. }) => c.builders += 1,
                    _ => {}
                }
            } else if u.kind.is_military() && u.kind != UnitKind::Luminary {
                c.army.push(u.id);
            }
        }
        c
    }
    fn have(&self, k: BuildingKind) -> i32 {
        self.blds[k as usize]
    }
    fn total(&self, k: UnitKind) -> i32 {
        self.kinds[k as usize] + self.queued[k as usize]
    }
}

impl AiState {
    fn turn(&mut self, w: &mut World) {
        let c = Census::take(w, self.me);
        self.herd(w, &c);
        self.housing(w, &c);
        let saving = self.moult(w, &c).or_else(|| self.dream(w, &c));
        self.hatch(w, &c, saving);
        self.finish_sites(w, &c);
        self.hunt(w, &c);
        self.assign(w, &c);
        self.expand(w, &c, saving);
        self.study(w, &c, saving);
        self.raise(w, &c, saving);
        if self.yields(w, &c) {
            w.apply(self.me, &Command::Resign);
            return;
        }
        if !self.defend(w, &c) || self.war != War::Muster {
            self.wage(w, &c);
        }
        self.raid(w, &c);
        self.explore(w, &c);
        self.lamps(w, &c);
        self.barter(w, &c);
    }

    fn res(&self, w: &World) -> [i32; 4] {
        w.players[self.me as usize].res
    }
    fn age(&self, w: &World) -> u8 {
        w.players[self.me as usize].age
    }
    fn affords(&self, w: &World, cost: &Cost, keep: &Cost) -> bool {
        let r = self.res(w);
        (0..4).all(|i| cost[i] == 0 || r[i] >= cost[i] + keep[i])
    }

    // ------------------------------------------------------------ economy

    /// Bring stray aphids home.
    fn herd(&mut self, w: &mut World, c: &Census) {
        let strays: Vec<Eid> = w
            .owned(self.me)
            .filter(|u| {
                u.kind == UnitKind::Aphid && u.orders.is_empty() && !u.pos.within(c.home, Fx::int(6))
            })
            .map(|u| u.id)
            .collect();
        for id in strays {
            let a = self.rng.turn();
            let to = c.home + V2::from_angle(a).scale(Fx::milli(3700));
            w.apply(
                self.me,
                &Command::Move { units: vec![id], to, form: Formation::Box, attack: false, queue: false },
            );
        }
    }

    fn housing(&mut self, w: &mut World, c: &Census) {
        let p = &w.players[self.me as usize];
        if p.pop_room >= w.cfg.pop_cap as i32 {
            return;
        }
        let makers = c.done[BuildingKind::GreatMound as usize]
            + c.done[BuildingKind::MandiblePit as usize]
            + c.done[BuildingKind::SpitterGallery as usize]
            + c.done[BuildingKind::BeetleRun as usize];
        let rising = c.have(BuildingKind::BroodCell) - c.done[BuildingKind::BroodCell as usize];
        let per = w.mods(self.me).blds[BuildingKind::BroodCell as usize].pop;
        let room = p.pop_room + rising * per - p.pop;
        if room < 3 + makers * 2 && rising < 1 + (p.pop > 60) as i32 {
            self.raise_near_home(w, c, BuildingKind::BroodCell, 5, 13);
        }
    }

    fn forager_goal(&self, w: &World) -> i32 {
        let by_age = match self.level {
            Difficulty::Gentle => [16, 24, 32, 36],
            Difficulty::Standard => [22, 36, 52, 60],
            Difficulty::Hard => [24, 44, 72, 84],
            Difficulty::Merciless => [25, 50, 86, 100],
        };
        by_age[self.age(w) as usize].min(w.cfg.pop_cap as i32 * 11 / 20)
    }

    fn hatch(&mut self, w: &mut World, c: &Census, _saving: Option<Cost>) {
        let goal = self.forager_goal(w);
        let mut n = c.total(UnitKind::Forager);
        let mounds: Vec<(Eid, usize)> = w
            .owned_blds(self.me)
            .filter(|b| b.kind == BuildingKind::GreatMound && b.built)
            .map(|b| (b.id, b.queue.len()))
            .collect();
        for (id, q) in mounds {
            if n >= goal {
                return;
            }
            let deep = self.pick([1, 2, 2, 3]);
            if q < deep {
                w.apply(self.me, &Command::Train { building: id, unit: UnitKind::Forager, count: 1 });
                n += 1;
            }
        }
    }

    /// Decide whether to moult; returns the price while saving up for it.
    fn moult(&mut self, w: &mut World, c: &Census) -> Option<Cost> {
        let age = self.age(w);
        if age >= 3 {
            return None;
        }
        let tech = [Tech::MoultNymph, Tech::MoultChrysalid, Tech::MoultImago][age as usize];
        if w.players[self.me as usize].is_pending(tech) || c.mound.is_none() {
            return None;
        }
        let need = match self.level {
            Difficulty::Gentle => [15, 23, 31],
            Difficulty::Standard => [20, 32, 46],
            Difficulty::Hard => [21, 34, 54],
            Difficulty::Merciless => [21, 34, 56],
        }[age as usize];
        let need = need + if self.temper == Temper::Boomer && age == 1 { 4 } else { 0 };
        if c.foragers.len() as i32 + 2 < need {
            return None;
        }
        let cost = w.players[self.me as usize].tech_cost(tech);
        if w.moult_ready(self.me) && can_afford(&self.res(w), &cost) {
            w.apply(self.me, &Command::Research { building: c.mound, tech });
            return None;
        }
        w.moult_ready(self.me).then_some(cost)
    }

    /// Late in a long war, a kingdom in good order starts to think of eternity.
    fn wants_monument(&self, w: &World, c: &Census) -> bool {
        self.level >= Difficulty::Hard
            && w.cfg.standard_victory
            && self.age(w) == 3
            && w.tick > 46 * 60 * TICKS_PER_SEC
            && c.have(BuildingKind::AmberMonument) == 0
            && c.army.len() >= 24
    }
    fn dream(&mut self, w: &mut World, c: &Census) -> Option<Cost> {
        if !self.wants_monument(w, c) {
            return None;
        }
        let cost = w.mods(self.me).blds[BuildingKind::AmberMonument as usize].cost;
        if can_afford(&self.res(w), &cost) && self.raise_near_home(w, c, BuildingKind::AmberMonument, 8, 16) {
            return None;
        }
        Some(cost)
    }

    /// Share of foragers wanted on each resource, out of 100 or so.
    fn shares(&self, w: &World, c: &Census) -> [i32; 4] {
        let r = self.res(w);
        let mut s = match self.age(w) {
            0 if c.foragers.len() < 8 => [100, 0, 0, 0],
            0 if c.have(BuildingKind::MandiblePit) == 0 => [62, 38, 0, 0],
            0 => [62, 30, 8, 0],
            1 => match self.temper {
                Temper::Rusher => [40, 28, 28, 4],
                _ => [44, 30, 20, 6],
            },
            2 => [36, 29, 26, if c.have(BuildingKind::Spire) == 0 { 13 } else { 4 }],
            _ => [35, 29, 28, if self.wants_monument(w, c) { 18 } else { 4 }],
        };
        let age = self.age(w) as usize;
        if age < 3 && w.moult_ready(self.me) {
            let cost = [T::MoultNymph, T::MoultChrysalid, T::MoultImago][age].def().cost;
            for i in [0usize, 2] {
                if r[i] < cost[i] {
                    s[i] += 10;
                }
            }
        }
        for i in 0..4 {
            let glut = [1000, 700, 900, if self.wants_monument(w, c) { 1000 } else { 380 }][i];
            if r[i] > glut * 2 {
                s[i] /= 5;
            } else if r[i] > glut {
                s[i] /= 2;
            } else if r[i] < 60 && s[i] > 0 {
                s[i] += 6;
            }
        }
        s
    }

    fn assign(&mut self, w: &mut World, c: &Census) {
        if w.players[self.me as usize].bell {
            return;
        }
        let shares = self.shares(w, c);
        let sum: i32 = shares.iter().sum::<i32>().max(1);
        let n = c.foragers.len() as i32;
        let mut on = c.on;
        let lacking = |on: &[i32; 4]| -> [i32; 4] {
            let mut l = [0; 4];
            for i in 0..4 {
                l[i] = shares[i] * n * 16 / sum - on[i] * 16;
            }
            l
        };
        let mut hands = c.idle.clone();
        // Now and then move somebody from the longest queue to the shortest.
        if w.tick - self.last_shuffle > 9 * TICKS_PER_SEC && hands.is_empty() {
            let l = lacking(&on);
            let (most, _) = l.iter().enumerate().min_by_key(|x| *x.1).unwrap();
            let (least, _) = l.iter().enumerate().max_by_key(|x| *x.1).unwrap();
            if l[least] > 40 && l[most] < -24 {
                self.last_shuffle = w.tick;
                let movers: Vec<Eid> = c
                    .foragers
                    .iter()
                    .copied()
                    .filter(|id| {
                        w.units.get(*id).is_some_and(|u| {
                            u.load == 0
                                && matches!(u.orders.front(), Some(Order::Gather { src, .. })
                                    if src.res() as usize == most && *src != GatherSrc::Garden)
                        })
                    })
                    .take(2 + n as usize / 25)
                    .collect();
                on[most] -= movers.len() as i32;
                hands = movers;
            }
        }
        for id in hands {
            let l = lacking(&on);
            let mut rank = [0usize, 1, 2, 3];
            rank.sort_by_key(|i| (-l[*i], *i));
            for r in rank {
                if self.put_to_work(w, c, id, RES[r]) {
                    on[r] += 1;
                    break;
                }
            }
        }
    }

    /// Bring down game near a drop-off. Hornworms bite, so send a party.
    fn hunt(&mut self, w: &mut World, c: &Census) {
        if self.level == Difficulty::Gentle || c.foragers.len() < 7 || w.players[self.me as usize].bell {
            return;
        }
        let me = self.me;
        let busy = c.foragers.iter().filter_map(|f| w.units.get(*f)).any(|u| {
            matches!(u.orders.front(), Some(Order::Attack { .. } | Order::Gather { src: GatherSrc::Carcass, .. }))
        });
        if busy {
            return;
        }
        let larders: Vec<V2> = w
            .owned_blds(me)
            .filter(|b| b.built && b.kind.def().accepts & 1 == 1)
            .map(|b| b.center())
            .collect();
        let mask = w.eyes(me);
        let mut best: Option<(i64, Eid, UnitKind)> = None;
        for u in w.units.iter() {
            if u.owner != GAIA || !matches!(u.kind, UnitKind::Woodlouse | UnitKind::Hornworm) {
                continue;
            }
            if !w.map.explored(u.pos.tx(), u.pos.ty(), mask) {
                continue;
            }
            let d = larders.iter().map(|l| l.dist(u.pos)).min().unwrap_or(Fx::MAX);
            if d < Fx::int(17) && best.is_none_or(|b| (d.0 as i64, u.id) < (b.0, b.1)) {
                best = Some((d.0 as i64, u.id, u.kind));
            }
        }
        let Some((_, prey, kind)) = best else { return };
        let at = w.units.get(prey).unwrap().pos;
        let mut hands: Vec<(i64, Eid)> = c
            .foragers
            .iter()
            .filter_map(|f| w.units.get(*f))
            .filter(|u| u.hp > 18 && u.inside.is_none())
            .filter(|u| match u.orders.front() {
                None => true,
                Some(Order::Gather { src, .. }) => {
                    src.res() == Res::Nectar && *src != GatherSrc::Garden && u.load < 6
                }
                _ => false,
            })
            .map(|u| (u.pos.dist_sq(at), u.id))
            .collect();
        hands.sort_unstable();
        let party = if kind == UnitKind::Hornworm { 6 } else { 3 };
        if hands.len() >= party {
            let units = hands.into_iter().take(party).map(|h| h.1).collect();
            w.apply(me, &Command::Smart { units, target: prey, queue: false });
        }
    }

    fn put_to_work(&mut self, w: &mut World, c: &Census, id: Eid, res: Res) -> bool {
        let me = self.me;
        if res == Res::Nectar {
            // Aphids first: they are at the door and cannot be stolen while milked.
            let pos = w.units.get(id).unwrap().pos;
            let milkers = w
                .owned(me)
                .filter(|u| matches!(u.orders.front(), Some(Order::Gather { src: GatherSrc::Aphid, .. })))
                .count() as i32;
            let full = w
                .owned(me)
                .filter(|u| u.kind == UnitKind::Aphid && u.nectar > 20 && u.pos.within(c.home, Fx::int(8)))
                .map(|u| (u.pos.dist_sq(pos), u.id))
                .min();
            if let (Some((_, a)), true) = (full, milkers < 7) {
                w.apply(me, &Command::Smart { units: vec![id], target: a, queue: false });
                return true;
            }
        }
        // Work within a short walk of somewhere to put it.
        let drops: Vec<V2> = w
            .owned_blds(me)
            .filter(|b| b.built && b.kind.def().accepts >> res as u8 & 1 == 1)
            .map(|b| b.center())
            .collect();
        let want: fn(NodeKind) -> bool = match res {
            Res::Nectar => |k| matches!(k, NodeKind::Blossom | NodeKind::Carcass),
            Res::Fibre => |k| k == NodeKind::Stalk,
            Res::Resin => |k| k == NodeKind::ResinBead,
            Res::Grit => |k| k == NodeKind::Pebble,
        };
        let nearest = |w: &World, r: i32| {
            let mut best: Option<(i64, Eid)> = None;
            for d in &drops {
                if let Some(n) = w.find_node(me, *d, r, want) {
                    let k = (w.nodes.get(n).unwrap().center().dist_sq(*d), n);
                    if best.is_none_or(|b| k < b) {
                        best = Some(k);
                    }
                }
            }
            best.map(|b| b.1)
        };
        if let Some(n) = nearest(w, 9) {
            w.apply(me, &Command::Smart { units: vec![id], target: n, queue: false });
            return true;
        }
        if res == Res::Nectar {
            if let Some(g) = w.free_garden(me, c.home, 40) {
                w.apply(me, &Command::Smart { units: vec![id], target: g, queue: false });
                return true;
            }
        }
        // A long walk beats standing about.
        if c.idle.contains(&id) {
            if let Some(n) = nearest(w, 26) {
                w.apply(me, &Command::Smart { units: vec![id], target: n, queue: false });
                return true;
            }
        }
        false
    }

    /// Send hands to building sites nobody is working on.
    fn finish_sites(&mut self, w: &mut World, c: &Census) {
        for site in &c.unfinished {
            let Some(b) = w.blds.get(*site) else { continue };
            let (at, kind) = (b.center(), b.kind);
            let busy = c
                .foragers
                .iter()
                .filter(|f| {
                    w.units.get(**f).is_some_and(|u| u.orders.iter().any(|o| *o == Order::Build { site: *site }))
                })
                .count();
            let want = match kind {
                BuildingKind::Spire | BuildingKind::GreatMound => 5,
                BuildingKind::AmberMonument => 10,
                BuildingKind::FungusGarden | BuildingKind::BroodCell => 1,
                _ => 2,
            };
            if busy >= want {
                continue;
            }
            let crew = self.nearest_hands(w, c, at, want - busy);
            if !crew.is_empty() {
                w.apply(self.me, &Command::Smart { units: crew, target: *site, queue: false });
            }
        }
    }

    fn nearest_hands(&self, w: &World, c: &Census, at: V2, n: usize) -> Vec<Eid> {
        let mut v: Vec<(i64, Eid)> = c
            .foragers
            .iter()
            .filter_map(|f| w.units.get(*f))
            .filter(|u| u.inside.is_none())
            .filter(|u| !matches!(u.orders.front(), Some(Order::Build { .. })))
            .map(|u| {
                let busy = match u.orders.front() {
                    None => 0,
                    Some(Order::Gather { src: GatherSrc::Garden, .. }) => 400i64 << 32,
                    _ => 20i64 << 32,
                };
                (u.pos.dist_sq(at) + busy, u.id)
            })
            .collect();
        v.sort_unstable();
        v.into_iter().take(n).map(|x| x.1).collect()
    }

    // ----------------------------------------------------------- building

    /// Room for a footprint with a walkway round it.
    fn roomy(&self, w: &World, kind: BuildingKind, x: i32, y: i32) -> bool {
        if !w.can_place(self.me, kind, x, y, false) {
            return false;
        }
        let (bw, bh) = kind.footprint(false);
        for j in -1..=bh {
            for i in -1..=bw {
                if i >= 0 && j >= 0 && i < bw && j < bh {
                    continue;
                }
                let (tx, ty) = (x + i, y + j);
                if !w.map.inside(tx, ty) {
                    return false;
                }
                let o = w.map.occ[w.map.at(tx, ty)];
                let garden = w.blds.get(o).is_some_and(|b| b.kind == BuildingKind::FungusGarden);
                if w.map.block[w.map.at(tx, ty)] & (BLOCK_BUILDING | BLOCK_NODE | BLOCK_WATER) != 0
                    || (o.is_building() && !garden)
                {
                    return false;
                }
            }
        }
        true
    }

    fn start(&mut self, w: &mut World, c: &Census, kind: BuildingKind, x: i32, y: i32, n: usize) -> bool {
        let (bw, bh) = kind.footprint(false);
        let crew = self.nearest_hands(w, c, V2::int(x + bw / 2, y + bh / 2), n);
        if crew.is_empty() {
            return false;
        }
        w.apply(
            self.me,
            &Command::Build { units: crew, kind, x: x as i16, y: y as i16, rot: false, queue: false },
        );
        true
    }

    fn raise_near_home(&mut self, w: &mut World, c: &Census, kind: BuildingKind, r0: i32, r1: i32) -> bool {
        if !w.building_unlocked(self.me, kind) {
            return false;
        }
        let cost = w.mods(self.me).blds[kind as usize].cost;
        if !can_afford(&self.res(w), &cost) {
            return false;
        }
        if w.tick < self.no_room + 60 && self.no_room > 0 {
            return false;
        }
        let (bw, bh) = kind.footprint(false);
        // Military sites lean towards the middle of the map, houses away.
        let mid = V2::int(w.map.w / 2, w.map.h / 2);
        let out = (mid - c.home).angle();
        let lean = if kind.def().page == 1 { out } else { out.wrapping_add(32768) };
        let mut best: Option<(i32, i32, i32)> = None;
        for _ in 0..70 {
            let spread = self.rng.range(-14000, 14000);
            let r = self.rng.range(r0, r1);
            let v = V2::from_angle(lean.wrapping_add(spread as u16));
            let x = c.home.tx() + (v.x * Fx::int(r)).round() - bw / 2;
            let y = c.home.ty() + (v.y * Fx::int(r)).round() - bh / 2;
            if self.roomy(w, kind, x, y) {
                let k = (r * 4 + spread.abs() / 4000, x, y);
                if best.is_none_or(|b| k < b) {
                    best = Some(k);
                }
            }
        }
        match best {
            Some((_, x, y)) => {
                let n = if kind == BuildingKind::Spire { 6 } else { 1 + (c.foragers.len() > 24) as usize };
                self.start(w, c, kind, x, y, n)
            }
            None => {
                self.no_room = w.tick;
                if r1 < 26 {
                    self.no_room = 0;
                    return self.raise_near_home(w, c, kind, r0 + 4, r1 + 9);
                }
                false
            }
        }
    }

    /// Put a drop-off beside the best unserved patch of a resource.
    fn raise_drop(&mut self, w: &mut World, c: &Census, kind: BuildingKind, want: fn(NodeKind) -> bool, res: Res) -> bool {
        let cost = w.mods(self.me).blds[kind as usize].cost;
        if !can_afford(&self.res(w), &cost) || !w.building_unlocked(self.me, kind) {
            return false;
        }
        let drops: Vec<V2> = w
            .owned_blds(self.me)
            .filter(|b| b.kind.def().accepts >> res as u8 & 1 == 1)
            .map(|b| b.center())
            .collect();
        let served = |p: V2| {
            drops.iter().any(|d| d.within(p, Fx::int(if res == Res::Fibre { 5 } else { 6 })))
        };
        let foes: Vec<V2> = w
            .players
            .iter()
            .filter(|p| p.alive && w.hostile(p.id, self.me))
            .map(|p| V2::tile(p.start.0 as i32, p.start.1 as i32))
            .collect();
        let mask = w.eyes(self.me);
        let mut best: Option<(i64, V2)> = None;
        for n in w.nodes.iter() {
            if !want(n.kind) || n.amount < 40 {
                continue;
            }
            let p = n.center();
            let d = p.dist(c.home);
            if d > Fx::int(36) || !w.map.explored(p.tx(), p.ty(), mask) || served(p) {
                continue;
            }
            if foes.iter().any(|f| f.dist(p) < d + Fx::int(8)) || !w.connected(self.me, c.home, p) {
                continue;
            }
            let k = (d.0 as i64, p);
            if best.is_none_or(|b| k < b) {
                best = Some(k);
            }
        }
        let Some((_, p)) = best else { return false };
        let mut site: Option<(i64, i32, i32)> = None;
        for y in p.ty() - 5..=p.ty() + 4 {
            for x in p.tx() - 5..=p.tx() + 4 {
                if !w.can_place(self.me, kind, x, y, false) {
                    continue;
                }
                let k = V2::int(x + 1, y + 1);
                // Close to the patch, and on the homeward side of it.
                let s = k.dist_sq(p) * 3 + (k.dist(c.home).0 as i64) * 40000;
                if site.is_none_or(|b| (s, x, y) < b) {
                    site = Some((s, x, y));
                }
            }
        }
        match site {
            Some((_, x, y)) => self.start(w, c, kind, x, y, 2),
            None => false,
        }
    }

    fn raise_garden(&mut self, w: &mut World, c: &Census) -> bool {
        let kind = BuildingKind::FungusGarden;
        let cost = w.mods(self.me).blds[kind as usize].cost;
        if !w.building_unlocked(self.me, kind) || !can_afford(&self.res(w), &cost) {
            return false;
        }
        let hubs: Vec<V2> = w
            .owned_blds(self.me)
            .filter(|b| b.built && matches!(b.kind, BuildingKind::GreatMound | BuildingKind::Nectary))
            .map(|b| b.center())
            .collect();
        let mut best: Option<(i64, i32, i32)> = None;
        for h in hubs {
            for y in h.ty() - 7..=h.ty() + 5 {
                for x in h.tx() - 7..=h.tx() + 5 {
                    if !w.can_place(self.me, kind, x, y, false) {
                        continue;
                    }
                    let k = V2::new(Fx::int(x) + Fx::milli(1500), Fx::int(y) + Fx::milli(1500));
                    let d = k.dist_sq(h);
                    // Leave a path along the mound's own walls.
                    if d < (Fx::milli(3600).0 as i64).pow(2) && h.within(c.home, Fx::ONE) {
                        continue;
                    }
                    if best.is_none_or(|b| (d, x, y) < b) {
                        best = Some((d, x, y));
                    }
                }
            }
        }
        match best {
            Some((_, x, y)) => self.start(w, c, kind, x, y, 1),
            None => false,
        }
    }

    fn expand(&mut self, w: &mut World, c: &Census, saving: Option<Cost>) {
        use BuildingKind as B;
        let me = self.me;
        let age = self.age(w);
        let n = c.foragers.len() as i32;
        let r = self.res(w);
        if c.mound.is_none() && age >= 2 && n > 0 && c.have(B::GreatMound) == 0 {
            self.raise_near_home(w, c, B::GreatMound, 0, 10);
            return;
        }
        if c.builders > 2 + n / 9 {
            return;
        }
        // Drop-offs, as soon as there is somebody to use them.
        if n >= 6 && c.have(B::FibreYard) == 0 {
            if self.raise_drop(w, c, B::FibreYard, |k| k == NodeKind::Stalk, Res::Fibre) {
                return;
            }
        }
        if n >= 10 && c.have(B::Nectary) == 0 {
            if self.raise_drop(w, c, B::Nectary, |k| k == NodeKind::Blossom, Res::Nectar)
                || self.raise_near_home(w, c, B::Nectary, 5, 10)
            {
                return;
            }
        }
        if n >= 15 && c.have(B::QuarryPress) == 0 {
            if self.raise_drop(w, c, B::QuarryPress, |k| k == NodeKind::ResinBead, Res::Resin) {
                return;
            }
        }
        if n >= 13 && c.have(B::MandiblePit) == 0 {
            if self.raise_near_home(w, c, B::MandiblePit, 7, 14) {
                return;
            }
        }
        // Second and later yards when the near stands thin out.
        let near_nodes = |w: &World, res: Res, want: fn(NodeKind) -> bool| {
            w.owned_blds(me)
                .filter(|b| b.kind.def().accepts >> res as u8 & 1 == 1)
                .any(|b| w.find_node(me, b.center(), 6, want).is_some())
        };
        if n > 18 {
            if (c.have(B::FibreYard) < 1 + n / 22 || !near_nodes(w, Res::Fibre, |k| k == NodeKind::Stalk))
                && self.raise_drop(w, c, B::FibreYard, |k| k == NodeKind::Stalk, Res::Fibre)
            {
                return;
            }
            if age >= 1
                && !near_nodes(w, Res::Resin, |k| k == NodeKind::ResinBead)
                && self.raise_drop(w, c, B::QuarryPress, |k| k == NodeKind::ResinBead, Res::Resin)
            {
                return;
            }
            if age >= 1
                && !near_nodes(w, Res::Grit, |k| k == NodeKind::Pebble)
                && self.raise_drop(w, c, B::QuarryPress, |k| k == NodeKind::Pebble, Res::Grit)
            {
                return;
            }
        }
        // Gardens, once wild food runs short.
        let wild = {
            let patch = |k: NodeKind| matches!(k, NodeKind::Blossom | NodeKind::Carcass);
            near_nodes(w, Res::Nectar, patch)
        };
        let gardens = c.have(B::FungusGarden);
        let want = if (wild || n < 16) && age == 0 { 0 } else { (self.shares(w, c)[0] * n / 100 - 2).max(0) };
        let want = want.min(self.pick([10, 18, 28, 34]));
        let idle_gardens =
            w.owned_blds(me).filter(|b| b.kind == B::FungusGarden && !w.units.contains(b.worker)).count();
        if gardens < want && idle_gardens < 2 && r[1] > 60 + saving.map_or(0, |s| s[1]) {
            if gardens >= 7 * (c.have(B::Nectary) + 1) {
                if self.raise_near_home(w, c, B::Nectary, 8, 15) {
                    return;
                }
            } else if self.raise_garden(w, c) {
                return;
            }
        }
        // Everything else waits its turn and leaves the moulting fund alone.
        let keep = saving.unwrap_or([0; 4]);
        let army = c.army.len() as i32;
        let rush = self.temper == Temper::Rusher;
        let mut list: Vec<(B, i32)> = Vec::new();
        if age >= 1 {
            list.push((B::SpitterGallery, 1));
            list.push((B::ChitinForge, 1));
            list.push((B::BeetleRun, 1));
            if rush || n > 30 {
                list.push((B::StingTower, if self.level == Difficulty::Gentle { 1 } else { 2 }));
            }
            if n > 30 {
                list.push((B::Exchange, 1));
            }
        }
        if age >= 2 {
            list.push((B::SiegeHollow, 1));
            list.push((B::Spire, 1));
            if self.level != Difficulty::Gentle {
                list.push((B::GreatMound, self.pick([1, 2, 3, 3])));
            }
            list.push((B::GlowShrine, 1));
            list.push((B::ScentArchive, 1));
            if n > 40 {
                list.push((B::MandiblePit, 2));
                list.push((B::SpitterGallery, 2));
                list.push((B::BeetleRun, 2));
            }
            if n > 60 && army > 30 {
                list.push((B::BeetleRun, 3));
                list.push((B::SpitterGallery, 3));
                list.push((B::StingTower, 4));
            }
        }
        for (k, many) in list {
            if c.have(k) >= many || !w.building_unlocked(me, k) {
                continue;
            }
            let cost = w.mods(me).blds[k as usize].cost;
            // Fibre spent on the buildings a moult requires is not wasted.
            let needed = !w.moult_ready(me) && k.counts_for_moult() && k.def().age == age;
            let none = [0; 4];
            if self.affords(w, &cost, if needed { &none } else { &keep }) {
                let (r0, r1) = if k == B::GreatMound { (14, 24) } else { (7, 15) };
                self.raise_near_home(w, c, k, r0, r1);
                return;
            }
            // Save for the big one instead of frittering grit away.
            if k == B::Spire {
                continue;
            }
        }
    }

    fn study(&mut self, w: &mut World, c: &Census, saving: Option<Cost>) {
        const ORDER: [Tech; 41] = [
            T::SerratedShears, T::LeafSledges, T::SporeBeds, T::ResinTapping, T::HonedChitin,
            T::StrongAcid, T::MandibleGuard, T::LayeredCuticle, T::BroodVigour, T::ElytraLacquer,
            T::SawEdgeShears, T::TrailHighways, T::RichCompost, T::GritCleaving, T::WaxCoat,
            T::BarbedChitin, T::VitriolSpitter, T::RefinedAcid, T::PincerWarden, T::AmberDraughts,
            T::DreadMandible, T::ElytraRibbing, T::ScleritePlates, T::LeadTheMark, T::TarsalGrip,
            T::ForcedMarch, T::ElderNasute, T::SilkLining, T::PackedWalls, T::StagChampion,
            T::CausticMarksman, T::ObsidianEdge, T::EliteChampion, T::AquaVitriol, T::ElytraBulwark,
            T::FullCarapace, T::GreatRoller, T::ScaldingBombardier, T::StagParagon, T::SilkWeave,
            T::BoilingPoint,
        ];
        if self.level == Difficulty::Gentle && self.rng.chance(3, 4) {
            return;
        }
        let me = self.me;
        let mut keep = saving.unwrap_or([0; 4]);
        // Do not starve the hatchery for a book.
        keep[0] += 60;
        let army = c.army.len() as i32;
        let extra: [Option<Tech>; 2] =
            [Some(w.players[me as usize].faction.def().unique_tech), Some(T::LevySwarm)];
        for t in ORDER.into_iter().chain(extra.into_iter().flatten()) {
            if !w.tech_open(me, t) {
                continue;
            }
            let d = t.def();
            let military = matches!(
                d.at,
                BuildingKind::ChitinForge
                    | BuildingKind::MandiblePit
                    | BuildingKind::SpitterGallery
                    | BuildingKind::BeetleRun
                    | BuildingKind::SiegeHollow
                    | BuildingKind::Spire
            );
            if military && army < 6 + 5 * d.age as i32 {
                continue;
            }
            if !self.affords(w, &d.cost, &keep) {
                continue;
            }
            let lab = w
                .owned_blds(me)
                .filter(|b| b.kind == d.at && b.built && b.queue.is_empty())
                .map(|b| b.id)
                .next();
            if let Some(b) = lab {
                w.apply(me, &Command::Research { building: b, tech: t });
                return;
            }
        }
    }

    // ---------------------------------------------------------------- war

    fn foes(&self, w: &World) -> Vec<u8> {
        w.players.iter().filter(|p| p.alive && w.hostile(p.id, self.me)).map(|p| p.id).collect()
    }

    /// Đếm phân loại quân địch 1 lần dùng chung cho cả lượt raise().
    fn foe_mix(&self, w: &World) -> [i32; 4] {
        let (mut inf, mut rng, mut btl, mut sie) = (0, 0, 0, 0);
        for u in w.units.iter() {
            if u.owner != GAIA && w.hostile(u.owner, self.me) {
                inf += u.kind.is(class::INFANTRY) as i32;
                rng += u.kind.is(class::RANGED) as i32;
                btl += u.kind.is(class::BEETLE) as i32;
                sie += u.kind.is(class::SIEGE) as i32;
            }
        }
        [inf, rng, btl, sie]
    }

    /// How attractive each trainable unit is, given what the enemy fields.
    fn taste(&self, w: &World, c: &Census, k: UnitKind, foe_mix: [i32; 4]) -> i32 {
        let [inf, rng, btl, sie] = foe_mix;
        let have = c.total(k);
        let age = self.age(w) as i32;
        let engines = c.total(UnitKind::Roller) + c.total(UnitKind::Cicada) + c.total(UnitKind::Bombardier);
        let heavy = engines > 3 + c.army.len() as i32 / 5;
        // Acid does nothing to walls: keep enough jaws about, and once the
        // enemy's army is gone, raise only what brings nests down.
        let shooters = c.total(UnitKind::Spitter) + c.total(UnitKind::Nasute);
        let won = c.army.len() as i32 > 12 && (inf + rng + btl + sie) * 3 < c.army.len() as i32;
        let slant = match k {
            UnitKind::Biter | UnitKind::Roller | UnitKind::Cicada | UnitKind::Hercules | UnitKind::BulletAnt if won => 40,
            UnitKind::StagKnight if won => 15,
            UnitKind::Spitter | UnitKind::Nasute if won => -60,
            UnitKind::Spitter | UnitKind::Nasute if shooters * 2 > c.army.len() as i32 + 4 => -16,
            _ => 0,
        };
        let base = match k {
            UnitKind::Biter => 32 + inf / 3 - rng / 3,
            UnitKind::Pincer => 6 + btl * 2,
            UnitKind::Spitter => 24 + inf / 2 - btl / 2,
            UnitKind::Nasute => 4 + rng * 5 / 4,
            UnitKind::Courser => 10 + sie * 2 + rng / 3 - age * 2,
            UnitKind::StagKnight => 34 + rng - btl / 3,
            _ if k.is(class::SIEGE) && heavy => 0,
            UnitKind::Roller => 46 - have * 8,
            UnitKind::Bombardier => 18 + rng / 2 + inf / 2 - have * 8,
            UnitKind::Cicada => 48 - have * 10,
            k if k.is(class::UNIQUE) => 44,
            _ => 0,
        };
        let faction = match (w.players[self.me as usize].faction, k) {
            (Faction::Formic, UnitKind::Biter) => 10,
            (Faction::Elytran, UnitKind::StagKnight) => 12,
            (Faction::Vespine, UnitKind::Spitter) => 10,
            (Faction::Vespine, UnitKind::Courser) => 8,
            _ => 0,
        };
        (base + faction + slant - have / 3).max(0)
    }

    fn raise(&mut self, w: &mut World, c: &Census, saving: Option<Cost>) {
        let me = self.me;
        let age = self.age(w);
        let army = c.army.len() as i32 + c.queued.iter().sum::<i32>() - c.queued[0];
        let p = &w.players[me as usize];
        let room = w.cfg.pop_cap as i32 - self.forager_goal(w);
        if army >= room {
            return;
        }
        // Early on, a token guard; a rusher wants more.
        let floor = match (age, self.temper) {
            (0, Temper::Rusher) => self.pick([0, 3, 5, 6]),
            (0, _) => 0,
            (1, Temper::Rusher) => 12,
            (1, _) => 6,
            _ => 16 + self.wave.min(5) as i32 * 3,
        };
        let danger = w.tick.saturating_sub(p.last_alarm) < 30 * TICKS_PER_SEC && p.last_alarm > 0;
        let keep = match saving {
            Some(s) if army >= floor * if danger { 2 } else { 1 } => s,
            // Even a pressed kingdom puts something aside.
            Some(s) => s.map(|x| x / 5),
            _ => [0; 4],
        };
        if age == 0 && army >= floor && !danger {
            return;
        }
        let shops: Vec<(Eid, BuildingKind, usize)> = w
            .owned_blds(me)
            .filter(|b| b.built && ALL_UNITS.iter().any(|k| k.def().at == Some(b.kind)))
            .filter(|b| b.kind != BuildingKind::GreatMound && b.kind != BuildingKind::GlowShrine)
            .map(|b| (b.id, b.kind, b.queue.len()))
            .collect();
        // Engines are dear in fibre: the other nests leave enough for the next one.
        let engines = c.total(UnitKind::Roller) + c.total(UnitKind::Cicada);
        let short = age >= 2 && c.done[BuildingKind::SiegeHollow as usize] > 0 && engines < self.engines_wanted();
        let mut foe_mix: Option<[i32; 4]> = None;
        for (id, kind, q) in shops {
            if q >= self.pick([1, 1, 2, 3]) {
                continue;
            }
            let mut keep = keep;
            if short && kind != BuildingKind::SiegeHollow && !danger {
                keep[1] += 145;
                keep[2] += 65;
            }
            let mut best: Option<(i32, UnitKind)> = None;
            for k in ALL_UNITS {
                if k.def().at != Some(kind) || !w.unit_unlocked(me, k) {
                    continue;
                }
                if !self.affords(w, &w.mods(me).units[k as usize].cost, &keep) {
                    continue;
                }
                let mix = *foe_mix.get_or_insert_with(|| self.foe_mix(w));
                let t = self.taste(w, c, k, mix) + self.rng.range(0, 8);
                if t > 8 && best.is_none_or(|b| t > b.0) {
                    best = Some((t, k));
                }
            }
            if let Some((_, k)) = best {
                w.apply(me, &Command::Train { building: id, unit: k, count: 1 });
            }
        }
        // Gather in front of the mound, facing the middle of the map.
        let mid = V2::int(w.map.w / 2, w.map.h / 2);
        let yard = c.home + (mid - c.home).with_len(Fx::int(9));
        let unset: Vec<Eid> = w
            .owned_blds(me)
            .filter(|b| b.built && b.rally.is_none() && b.kind.def().page == 1 && b.kind.def().garrison > 0)
            .map(|b| b.id)
            .collect();
        if !unset.is_empty() {
            w.apply(me, &Command::Rally { buildings: unset, to: yard, target: Eid::NONE });
        }
    }

    fn engines_wanted(&self) -> i32 {
        self.pick([1, 2, 4, 5])
    }

    /// Rough fighting worth of a unit.
    fn worth(k: UnitKind) -> i32 {
        k.def().cost.iter().sum::<i32>().max(20)
    }

    /// Answer raids. True while the army is needed at home.
    fn defend(&mut self, w: &mut World, c: &Census) -> bool {
        let me = self.me;
        let mask = w.eyes(me);
        let homes: Vec<V2> =
            w.owned_blds(me).filter(|b| !b.kind.is_wall()).map(|b| b.center()).collect();
        let mut threat = 0;
        let mut spot: Option<(i64, V2)> = None;
        for u in w.units.iter() {
            if u.owner == GAIA || !w.hostile(u.owner, me) || !u.kind.is_military() || !u.inside.is_none() {
                continue;
            }
            if !w.map.visible(u.pos.tx(), u.pos.ty(), mask) || u.hidden {
                continue;
            }
            if homes.iter().any(|h| h.within(u.pos, Fx::int(11))) {
                threat += Self::worth(u.kind);
                let k = (u.pos.dist_sq(c.home), u.pos);
                if spot.is_none_or(|s| k < s) {
                    spot = Some(k);
                }
            }
        }
        let bell = w.players[me as usize].bell;
        let Some((_, at)) = spot else {
            if bell && w.tick > self.bell_until {
                w.apply(me, &Command::Bell { on: false });
            }
            return false;
        };
        let near: Vec<Eid> = c
            .army
            .iter()
            .copied()
            .filter(|a| w.units.get(*a).is_some_and(|u| u.pos.within(c.home, Fx::int(30))))
            .collect();
        let strength: i32 =
            near.iter().filter_map(|a| w.units.get(*a)).map(|u| Self::worth(u.kind)).sum();
        // Overrun: get the foragers indoors.
        if threat > 350 && strength * 2 < threat && !bell && self.level != Difficulty::Gentle {
            w.apply(me, &Command::Bell { on: true });
            self.bell_until = w.tick + 14 * TICKS_PER_SEC;
        } else if bell && (strength > threat || w.tick > self.bell_until + 25 * TICKS_PER_SEC) {
            w.apply(me, &Command::Bell { on: false });
        }
        let free: Vec<Eid> = near
            .into_iter()
            .filter(|a| {
                w.units.get(*a).is_some_and(|u| {
                    u.engaged.is_none()
                        && match u.orders.front() {
                            Some(Order::AttackMove { to, .. }) => !to.within(at, Fx::int(6)),
                            _ => true,
                        }
                })
            })
            .collect();
        if !free.is_empty() && (strength * 3 >= threat || c.army.len() < 4) {
            w.apply(me, &Command::Move { units: free, to: at, form: Formation::Line, attack: true, queue: false });
        }
        // Bring a distant army back only for serious trouble.
        if self.war != War::Muster && threat > 600 && strength < threat && self.spoils(w) <= self.gain.0 {
            let far = self.squad.iter().filter_map(|s| w.units.get(*s)).any(|u| !u.engaged.is_none());
            if !far {
                self.retreat(w, c);
                self.not_before = w.tick;
            }
        }
        true
    }

    /// Fighting strength of a rival, walls and towers included.
    fn might(&self, w: &World, p: u8) -> i32 {
        let army: i32 = w
            .owned(p)
            .filter(|u| u.kind.is_military())
            .map(|u| Self::worth(u.kind) * u.hp / w.ustats(u).hp.max(1))
            .sum();
        let (mut towers, mut spires) = (0, 0);
        for b in w.owned_blds(p).filter(|b| b.built) {
            towers += (b.kind == BuildingKind::StingTower) as i32;
            spires += (b.kind == BuildingKind::Spire) as i32;
        }
        army + towers.min(3) * 90 + spires.min(2) * 350 + 120
    }

    /// Someone is about to win by hearts or monument: where to strike.
    fn deadline(&self, w: &World) -> Option<Eid> {
        let holder = w.hearts_since.map(|h| h.0).filter(|t| *t != w.team(self.me));
        w.blds
            .iter()
            .filter(|b| w.hostile(b.owner, self.me) && w.players[b.owner as usize].alive)
            .filter(|b| {
                b.kind == BuildingKind::AmberMonument
                    || (b.hearts > 0 && holder == Some(w.team(b.owner)))
            })
            .map(|b| b.id)
            .next()
    }

    fn wage(&mut self, w: &mut World, c: &Census) {
        let me = self.me;
        let foes = self.foes(w);
        if foes.is_empty() {
            return;
        }
        let urgent = self.deadline(w);
        match self.war {
            War::Muster => {
                let age = self.age(w) as u32;
                let base = match self.temper {
                    Temper::Rusher => 8,
                    Temper::Marshal => 14,
                    Temper::Boomer => 20,
                };
                let grow = self.pick([3, 5, 6, 7]);
                let size = (base + self.wave * grow + age * 3).min(w.cfg.pop_cap as u32 * 2 / 5);
                let size = (size * self.pick([13, 10, 10, 9]) / 10) as usize;
                let first = self.pick([14, 9, 7, 6]) * 60 * TICKS_PER_SEC;
                let n = c.army.len();
                if urgent.is_none() && (w.tick < first || w.tick < self.not_before) || n < 6 {
                    return;
                }
                // The weakest neighbour first; near ones look weaker.
                let (theirs, foe) = foes
                    .iter()
                    .map(|f| {
                        let s = w.players[*f as usize].start;
                        let far = V2::tile(s.0 as i32, s.1 as i32).dist(c.home).floor();
                        (self.might(w, *f) + far * 6, *f)
                    })
                    .min()
                    .unwrap();
                let ours: i32 = c
                    .army
                    .iter()
                    .filter_map(|a| w.units.get(*a))
                    .map(|u| Self::worth(u.kind) * u.hp / w.ustats(u).hp.max(1))
                    .sum();
                let p = &w.players[me as usize];
                let room = w.cfg.pop_cap as i32 - self.forager_goal(w);
                let full = p.pop >= w.cfg.pop_cap as i32 - 5 || n as i32 >= room - 3;
                // Only seasoned kingdoms weigh their chances before they march.
                let strong = self.level < Difficulty::Hard || ours * 10 >= theirs * 12;
                let engines = c.kinds[UnitKind::Roller as usize] + c.kinds[UnitKind::Cicada as usize];
                let waited = w.tick.saturating_sub(self.not_before.max(first)) / (60 * TICKS_PER_SEC);
                let armed = age < 2 || engines >= self.engines_wanted() || waited >= 4;
                let bored = waited >= self.pick([9, 7, 7, 6]) && n >= size.min(30);
                let go = match urgent {
                    Some(_) => n >= 10,
                    None => armed && (n >= size || full) && (strong || full) || bored,
                };
                if !go {
                    return;
                }
                let keep_home = if full { 2 } else { n / 7 };
                self.squad = c.army.iter().copied().skip(keep_home).collect();
                self.mark = urgent.and_then(|t| w.blds.get(t)).map_or(foe, |b| b.owner);
                self.war = War::Stage;
                self.march_began = w.tick;
                self.wave += 1;
                self.gather_outside(w, c, urgent);
            }
            War::Stage => {
                self.squad.retain(|s| w.units.get(*s).is_some_and(|u| u.owner == me));
                let n = self.squad.len();
                if n < 4 {
                    self.retreat(w, c);
                    return;
                }
                let (mut here, mut busy) = (0, 0);
                for u in self.squad.iter().filter_map(|s| w.units.get(*s)) {
                    here += u.pos.within(self.stage, Fx::int(8)) as usize;
                    busy += !u.engaged.is_none() as usize;
                }
                let waited = w.tick - self.march_began;
                if busy * 3 > n && self.level >= Difficulty::Standard && self.outmatched(w) {
                    self.retreat(w, c);
                } else if here * 5 >= n * 4 || waited > 170 * TICKS_PER_SEC || (busy * 2 > n && here * 2 > n) {
                    self.war = War::March;
                    self.march_began = w.tick;
                    self.gain = (self.spoils(w), w.tick);
                    self.press(w, c, &foes, urgent);
                } else if w.tick % (12 * TICKS_PER_SEC) < self.beat() {
                    self.gather_outside(w, c, urgent);
                }
            }
            War::March => {
                self.squad.retain(|s| w.units.get(*s).is_some_and(|u| u.owner == me));
                let n = self.squad.len();
                let spoils = self.spoils(w);
                if spoils > self.gain.0 {
                    self.gain = (spoils, w.tick);
                }
                // Go home when beaten, or when nothing has fallen for a while.
                let stuck = w.tick > self.gain.1 + 110 * TICKS_PER_SEC;
                let beaten = self.level >= Difficulty::Standard && self.outmatched(w);
                if n < 4 || stuck || (beaten && urgent.is_none()) {
                    self.retreat(w, c);
                    return;
                }
                // Feed fresh units forward, never one by one.
                if w.tick % (20 * TICKS_PER_SEC) < self.beat() {
                    let spare: Vec<Eid> = c
                        .army
                        .iter()
                        .copied()
                        .filter(|a| !self.squad.contains(a) && !self.raiders.contains(a))
                        .collect();
                    if spare.len() >= 10 {
                        self.squad.extend(spare.into_iter().skip(2));
                    }
                }
                self.press(w, c, &foes, urgent);
            }
        }
    }

    /// Buildings razed, foragers and soldiers killed so far.
    fn spoils(&self, w: &World) -> u32 {
        let t = &w.players[self.me as usize].tally;
        t.razed * 2 + t.kills / 2
    }

    /// Form up within sight of the enemy, out of reach of the towers.
    fn gather_outside(&mut self, w: &mut World, c: &Census, urgent: Option<Eid>) {
        let me = self.me;
        let goal = urgent.and_then(|t| w.blds.get(t)).map(|b| b.center());
        let edge = w
            .blds
            .iter()
            .filter(|b| b.owner == self.mark && !b.kind.is_wall())
            .map(|b| (b.center().dist_sq(goal.unwrap_or(c.home)), b.id, b.center()))
            .min_by_key(|b| (b.0, b.1))
            .map(|b| b.2);
        let Some(edge) = goal.or(edge) else {
            self.war = War::March;
            self.gain = (self.spoils(w), w.tick);
            return;
        };
        let back = c.home - edge;
        let far = back.len().min(Fx::int(13));
        let at = edge + back.with_len(far);
        let open = w.map.nearest_open(at.tx(), at.ty(), me, 6).unwrap_or((at.tx(), at.ty()));
        self.stage = V2::tile(open.0, open.1);
        let units: Vec<Eid> = self
            .squad
            .iter()
            .copied()
            .filter(|s| {
                w.units.get(*s).is_some_and(|u| u.engaged.is_none() && !u.pos.within(self.stage, Fx::int(6)))
            })
            .collect();
        if !units.is_empty() {
            let to = self.stage;
            w.apply(me, &Command::Move { units, to, form: Formation::Line, attack: true, queue: false });
        }
    }

    /// Fast units slip round the army and fall on the enemy's foragers.
    fn raid(&mut self, w: &mut World, c: &Census) {
        let me = self.me;
        if self.level < Difficulty::Hard {
            return;
        }
        self.raiders.retain(|s| w.units.get(*s).is_some_and(|u| u.owner == me));
        if self.raiders.len() < 3 {
            self.raiders.clear();
            if w.tick < self.next_raid || w.tick < 11 * 60 * TICKS_PER_SEC {
                return;
            }
            let party: Vec<Eid> = c
                .army
                .iter()
                .copied()
                .filter(|a| !self.squad.contains(a) && *a != self.scout)
                .filter(|a| {
                    w.units.get(*a).is_some_and(|u| {
                        matches!(u.kind, UnitKind::Courser | UnitKind::Hornet)
                            && u.engaged.is_none()
                            && u.hp * 3 > w.ustats(u).hp * 2
                    })
                })
                .take(8)
                .collect();
            if party.len() < 4 {
                return;
            }
            self.raiders = party;
            self.next_raid = w.tick + self.pick([600, 400, 240, 180]) * TICKS_PER_SEC;
        }
        let Some(lead) = w.units.get(self.raiders[0]).map(|u| u.pos) else { return };
        // Too hot: home again.
        let mut hot = 0;
        w.near(lead, Fx::int(8), |u| {
            if u.owner != GAIA && w.hostile(u.owner, me) && u.kind.is_military() {
                hot += Self::worth(u.kind);
            }
        });
        let forts: Vec<(V2, Fx)> = w
            .blds
            .iter()
            .filter(|b| b.built && w.hostile(b.owner, me) && b.kind.def().attack > 0)
            .map(|b| (b.center(), b.kind.def().range + Fx::int(if b.kind == BuildingKind::GreatMound { 1 } else { 3 })))
            .collect();
        let ours: i32 = self.raiders.iter().filter_map(|r| w.units.get(*r)).map(|u| Self::worth(u.kind)).sum();
        let prey = w
            .units
            .iter()
            .filter(|u| u.kind == UnitKind::Forager && u.inside.is_none() && u.owner != GAIA && w.hostile(u.owner, me))
            .filter(|u| !forts.iter().any(|f| f.0.within(u.pos, f.1)))
            .map(|u| (u.pos.dist_sq(lead), u.id))
            .min();
        let (Some((_, prey)), false) = (prey, hot > ours * 3 / 2) else {
            let units = std::mem::take(&mut self.raiders);
            let to = c.home;
            w.apply(me, &Command::Move { units, to, form: Formation::Box, attack: false, queue: false });
            return;
        };
        let units: Vec<Eid> = self
            .raiders
            .iter()
            .copied()
            .filter(|r| {
                w.units.get(*r).is_some_and(|u| match u.orders.front() {
                    Some(Order::Attack { target }) => !w.units.contains(*target),
                    _ => true,
                })
            })
            .collect();
        if !units.is_empty() {
            w.apply(me, &Command::Do { units, verb: Verb::Attack, target: prey, queue: false });
        }
    }

    /// Nobody enjoys being chased around the map by the last three Biters.
    fn yields(&self, w: &World, c: &Census) -> bool {
        if w.tick < 12 * 60 * TICKS_PER_SEC || w.tick % (10 * TICKS_PER_SEC) >= self.beat() {
            return false;
        }
        let ally = w.players.iter().any(|p| p.alive && p.id != self.me && p.team == w.team(self.me));
        let (army, hands) = (c.army.len() as i32, c.foragers.len() as i32);
        let rival = self.foes(w).iter().map(|f| self.might(w, *f)).max().unwrap_or(0);
        let homeless = c.mound.is_none() && !can_afford(&self.res(w), &BuildingKind::GreatMound.def().cost);
        let broken = army < 5 && hands < 12 && rival > 900;
        (homeless && army < 8 && hands < 20) || (broken && (c.mound.is_none() || hands < 5 || !ally))
    }

    fn outmatched(&self, w: &World) -> bool {
        let mut sum = V2::ZERO;
        let mut n = 0;
        let mut ours = 0;
        for u in self.squad.iter().filter_map(|s| w.units.get(*s)) {
            sum += V2::new(Fx(u.pos.x.0 / 64), Fx(u.pos.y.0 / 64));
            n += 1;
            ours += Self::worth(u.kind) * u.hp / w.ustats(u).hp.max(1);
        }
        if n == 0 {
            return true;
        }
        let mid = V2::new(Fx(sum.x.0 / n * 64), Fx(sum.y.0 / n * 64));
        let mut theirs = 0;
        w.near(mid, Fx::int(10), |u| {
            if w.hostile(u.owner, self.me) && u.owner != GAIA && u.kind.is_military() {
                theirs += Self::worth(u.kind) * u.hp / w.ustats(u).hp.max(1);
            }
        });
        for b in w.blds.iter() {
            if w.hostile(b.owner, self.me) && b.built && b.area().dist(mid) < Fx::int(9) {
                theirs += match b.kind {
                    BuildingKind::Spire => 700,
                    BuildingKind::StingTower => 170,
                    BuildingKind::GreatMound => 60 + 25 * b.garrison.len() as i32,
                    _ => 0,
                };
            }
        }
        theirs > ours * self.pick([99, 24, 19, 17]) / 10
    }

    fn retreat(&mut self, w: &mut World, c: &Census) {
        let units = std::mem::take(&mut self.squad);
        if !units.is_empty() {
            let mid = V2::int(w.map.w / 2, w.map.h / 2);
            let yard = c.home + (mid - c.home).with_len(Fx::int(8));
            w.apply(
                self.me,
                &Command::Move { units, to: yard, form: Formation::Box, attack: false, queue: false },
            );
        }
        self.war = War::Muster;
        self.not_before = w.tick + self.pick([240, 110, 70, 45]) * TICKS_PER_SEC;
    }

    /// Keep the squad moving at the nearest thing worth breaking.
    fn press(&mut self, w: &mut World, c: &Census, foes: &[u8], urgent: Option<Eid>) {
        let me = self.me;
        let (mut sum, mut n, mut engines) = (V2::ZERO, 0, 0);
        for u in self.squad.iter().filter_map(|s| w.units.get(*s)) {
            sum += V2::new(Fx(u.pos.x.0 / 64), Fx(u.pos.y.0 / 64));
            n += 1;
            engines += matches!(u.kind, UnitKind::Roller | UnitKind::Cicada) as i32;
        }
        let from = if n > 0 { V2::new(Fx(sum.x.0 / n * 64), Fx(sum.y.0 / n * 64)) } else { c.home };
        let marked = w.owned_blds(self.mark).any(|b| !b.kind.is_wall()) && foes.contains(&self.mark);
        // How far out of the way each enemy fortress is worth going.
        let forts: Vec<(V2, Fx, i32)> = w
            .blds
            .iter()
            .filter(|b| b.built && foes.contains(&b.owner))
            .filter_map(|b| {
                let reach = w.mods(b.owner).blds[b.kind as usize].range + Fx::ONE;
                match b.kind {
                    BuildingKind::Spire => Some((b.center(), reach + Fx::int(2), 26)),
                    BuildingKind::StingTower => Some((b.center(), reach, 5)),
                    BuildingKind::GreatMound if b.garrison.len() > 4 => Some((b.center(), reach + Fx::int(2), 12)),
                    _ => None,
                }
            })
            .collect();
        let danger = |p: V2| forts.iter().filter(|f| f.0.within(p, f.1)).map(|f| f.2).sum::<i32>();
        let nearest = |breaking: bool| {
            let mut best: Option<(i32, Eid, V2)> = None;
            for b in w.blds.iter() {
                if !foes.contains(&b.owner) || b.kind.is_wall() || (marked && b.owner != self.mark) {
                    continue;
                }
                let bias = match b.kind {
                    BuildingKind::Spire if breaking => -7,
                    BuildingKind::StingTower if breaking => -2,
                    // A lone tower falls quickly to many jaws, and kills all day if left.
                    BuildingKind::StingTower if n > 11 => -4,
                    // Bare gardens feed nobody.
                    BuildingKind::FungusGarden => 3,
                    BuildingKind::BroodCell => 8,
                    k if k.is_productive() => 0,
                    _ => 4,
                };
                // Engines go for the guns, everyone else for what they do not cover.
                let bias = bias + if breaking { 0 } else { danger(b.center()) };
                let k = (b.center().dist(from) + Fx::int(bias)).0;
                if best.is_none_or(|x| (k, b.id) < (x.0, x.1)) {
                    best = Some((k, b.id, b.center()));
                }
            }
            best.map(|b| (b.1, b.2))
        };
        // Against a broken army even a Spire can be torn down by hand.
        let ours: i32 = self
            .squad
            .iter()
            .filter_map(|s| w.units.get(*s))
            .map(|u| Self::worth(u.kind) * u.hp / w.ustats(u).hp.max(1))
            .sum();
        let theirs: i32 = w
            .owned(self.mark)
            .filter(|u| u.kind.is_military())
            .map(|u| Self::worth(u.kind) * u.hp / w.ustats(u).hp.max(1))
            .sum();
        let storm = marked && n >= 24 && theirs * 4 < ours;
        let goal = urgent
            .and_then(|t| w.blds.get(t))
            .map(|b| (b.id, b.center()))
            .or_else(|| nearest(engines > 0 || storm));
        let (target, at) = match goal {
            Some(g) => g,
            None => {
                // No nests left: hunt down whoever remains.
                let Some(u) = w.units.iter().find(|u| foes.contains(&u.owner) && !u.kind.is(class::HERD))
                else {
                    return;
                };
                (u.id, u.pos)
            }
        };
        // While the engines work on a fortress, the others cover them from
        // beyond its reach.
        let shield = engines > 0
            && !storm
            && w.blds.get(target).is_some_and(|b| b.kind == BuildingKind::Spire || b.garrison.len() > 4);
        let at = if shield {
            let reach = forts.iter().find(|f| f.0 == at).map_or(Fx::int(9), |f| f.1);
            at + (from - at).with_len(reach.min(from.dist(at)))
        } else {
            at
        };
        let mut fighters = Vec::new();
        let mut breakers = Vec::new();
        for u in self.squad.iter().filter_map(|s| w.units.get(*s)) {
            let siege = matches!(u.kind, UnitKind::Roller | UnitKind::Cicada);
            let idle = match u.orders.front() {
                None => u.engaged.is_none(),
                Some(Order::AttackMove { to, .. }) => !to.within(at, Fx::int(7)) && u.engaged.is_none(),
                Some(Order::Attack { target: t }) => !w.blds.contains(*t) && !w.units.contains(*t),
                _ => true,
            };
            if idle {
                if siege { &mut breakers } else { &mut fighters }.push(u.id);
            }
        }
        if engines == 0 && !storm && urgent.is_none() && self.age(w) >= 2 && self.level >= Difficulty::Standard {
            let army: i32 = self.squad.len() as i32;
            if danger(at) >= 26 && army < 45 {
                self.retreat(w, c);
                return;
            }
        }
        // Slow boulders get a head start.
        let hold = engines > 0 && w.tick < self.march_began + 7 * TICKS_PER_SEC;
        let fort = w.blds.get(target).is_some_and(|b| b.kind == BuildingKind::Spire);
        if storm && fort && !hold {
            // Everyone with jaws goes for the walls, the rest keep watch.
            let (jaws, rest): (Vec<Eid>, Vec<Eid>) = fighters
                .iter()
                .partition(|f| w.units.get(**f).is_some_and(|u| !u.kind.is(class::RANGED)));
            if !jaws.is_empty() {
                w.apply(me, &Command::Do { units: jaws, verb: Verb::Attack, target, queue: false });
            }
            fighters = rest;
        }
        if !fighters.is_empty() && !hold {
            w.apply(
                me,
                &Command::Move { units: fighters, to: at, form: Formation::Line, attack: true, queue: false },
            );
        }
        if !breakers.is_empty() {
            w.apply(me, &Command::Do { units: breakers, verb: Verb::Attack, target, queue: false });
        }
    }

    // ------------------------------------------------------- odds and ends

    fn explore(&mut self, w: &mut World, c: &Census) {
        if w.units.get(self.scout).is_none_or(|u| u.owner != self.me) {
            let pick = w.owned(self.me).find(|u| u.kind == UnitKind::Courser).map(|u| u.id);
            match pick {
                Some(s) if self.scout_leg < 34 => self.scout = s,
                _ => return,
            }
        }
        if self.scout_leg >= 34 {
            self.scout = Eid::NONE;
            return;
        }
        let u = w.units.get(self.scout).unwrap();
        if !u.orders.is_empty() {
            return;
        }
        // Spiral outwards from home.
        let leg = self.scout_leg as i32;
        self.scout_leg += 1;
        let r = 11 + leg * 3 / 2;
        let v = V2::from_angle((leg * 9400) as u16);
        let m = w.map.w - 4;
        let to = V2::tile(
            (c.home.tx() + (v.x * Fx::int(r)).round()).clamp(3, m),
            (c.home.ty() + (v.y * Fx::int(r)).round()).clamp(3, m),
        );
        let units = vec![self.scout];
        w.apply(self.me, &Command::Move { units, to, form: Formation::Box, attack: false, queue: false });
    }

    /// Luminaries fetch hearts and otherwise stay with the army.
    fn lamps(&mut self, w: &mut World, c: &Census) {
        let me = self.me;
        let shrine = w
            .owned_blds(me)
            .find(|b| b.kind == BuildingKind::GlowShrine && b.built)
            .map(|b| (b.id, b.queue.len()));
        let Some((shrine, q)) = shrine else { return };
        let want = self.pick([1, 2, 3, 4]);
        if c.total(UnitKind::Luminary) < want && q == 0 && self.res(w)[2] > 220 {
            w.apply(me, &Command::Train { building: shrine, unit: UnitKind::Luminary, count: 1 });
        }
        let idle: Vec<(Eid, V2, bool)> = w
            .owned(me)
            .filter(|u| u.kind == UnitKind::Luminary && u.is_idle())
            .map(|u| (u.id, u.pos, u.heart))
            .collect();
        let mask = w.eyes(me);
        for (id, pos, heart) in idle {
            if heart {
                w.apply(me, &Command::Smart { units: vec![id], target: shrine, queue: false });
                continue;
            }
            let claimed: Vec<Eid> = w
                .owned(me)
                .filter_map(|u| match u.orders.front() {
                    Some(Order::Take { heart }) => Some(*heart),
                    _ => None,
                })
                .collect();
            let next = w
                .nodes
                .iter()
                .filter(|n| n.kind == NodeKind::AmberHeart && !claimed.contains(&n.id))
                .filter(|n| w.map.explored(n.x as i32, n.y as i32, mask))
                .map(|n| (n.center().dist_sq(pos), n.id))
                .min();
            if let Some((_, h)) = next {
                w.apply(me, &Command::Smart { units: vec![id], target: h, queue: false });
            }
        }
    }

    /// Turn a glut into resin, or resin into whatever is missing.
    fn barter(&mut self, w: &mut World, c: &Census) {
        if c.done[BuildingKind::Exchange as usize] == 0 || !self.rng.chance(1, 3) {
            return;
        }
        let r = self.res(w);
        for res in [Res::Nectar, Res::Fibre, Res::Grit] {
            let i = res as usize;
            let spare = if res != Res::Grit { 1300 } else if self.wants_monument(w, c) { 1400 } else if c.have(BuildingKind::Spire) > 0 { 420 } else { 900 };
            if r[i] > spare && r[2] < 900 {
                w.apply(self.me, &Command::Trade { buy: false, res });
                return;
            }
            let stuck = res == Res::Fibre && r[1] < 60 && r[2] > 260;
            if res != Res::Grit && (stuck || (r[i] < 90 && r[2] > 900)) {
                w.apply(self.me, &Command::Trade { buy: true, res });
                return;
            }
        }
    }
}

impl PartialOrd for Difficulty {
    fn partial_cmp(&self, o: &Difficulty) -> Option<std::cmp::Ordering> {
        (*self as u8).partial_cmp(&(*o as u8))
    }
}
