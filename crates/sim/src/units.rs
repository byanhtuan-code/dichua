//! What units do with their orders, and how they get there.

use crate::defs::*;
use crate::fx::*;
use crate::map::*;
use crate::path::{line_clear, Goal};
use crate::slab::{EKind, Eid};
use crate::world::*;

/// Path nodes expanded per tick before the rest of the queue waits.
const PATH_BUDGET: u32 = 24_000;
const PATH_CAP: u32 = 9_000;
/// Foragers per node before the next one looks elsewhere.
const CREW_MAX: u8 = 5;

#[derive(PartialEq, Eq, Clone, Copy, Debug)]
pub(crate) enum Fight {
    /// Target gone, hidden, or not worth it.
    Over,
    /// Swinging, waiting to swing, or closing in.
    On,
}

impl World {
    pub(crate) fn step_units(&mut self) {
        // Crews are recounted each tick so nobody has to sign off.
        for n in self.nodes.iter_mut() {
            n.crew = 0;
        }
        for i in 0..self.units.cap() {
            if let Some(Order::Gather { target, .. }) =
                self.units.at(i).and_then(|u| u.orders.front()).copied()
            {
                if let Some(n) = self.nodes.get_mut(target) {
                    n.crew = n.crew.saturating_add(1);
                }
            }
        }
        for i in 0..self.units.cap() {
            let Some(mut u) = self.units.lift(i) else { continue };
            if u.alive() {
                self.step_unit(&mut u);
            }
            self.units.put_back(i, u);
        }
    }

    fn step_unit(&mut self, u: &mut Unit) {
        u.cd = u.cd.saturating_sub(1);
        u.agony = u.agony.saturating_sub(1);
        u.repath = u.repath.saturating_sub(1);
        if !u.inside.is_none() {
            // Resting indoors mends slowly.
            let max = self.ustats(u).hp;
            if self.tick % 16 == 0 && u.hp < max {
                u.hp += 1;
            }
            return;
        }
        u.moving = false;
        if u.kind == UnitKind::Luminary {
            let gain = self.mods(u.owner).glow_recharge as u16;
            // Full recovery takes 50 seconds at 100%.
            u.glow = (u.glow + gain / 100 + (self.tick % 100 < gain as u32 % 100) as u16).min(1000);
        }
        if u.kind.is(class::BEAST) {
            self.step_beast(u);
        } else {
            if u.kind == UnitKind::Aphid {
                self.step_aphid(u);
            }
            self.step_orders(u);
        }
        if u.moving {
            u.still = 0;
            u.set_act(Act::Walk, (u.load > 0 || u.heart) as u8, self.tick);
        } else {
            u.still = u.still.saturating_add(1);
        }
    }

    fn step_orders(&mut self, u: &mut Unit) {
        let Some(order) = u.orders.front().copied() else {
            self.idle(u);
            return;
        };
        let done = match order {
            Order::Move { to, via, pace } => {
                u.pace = pace;
                self.undig(u) && self.go(u, Goal { via, ..Goal::point(to) })
            }
            Order::AttackMove { to, via, pace } => {
                if self.skirmish(u, true, None) {
                    false
                } else {
                    u.pace = pace;
                    self.undig(u) && self.go(u, Goal { via, ..Goal::point(to) })
                }
            }
            Order::Patrol { a, b } => {
                if !self.skirmish(u, true, None) && self.undig(u) && self.go(u, Goal::point(b)) {
                    u.orders[0] = Order::Patrol { a: b, b: a };
                    u.halt();
                }
                false
            }
            Order::Attack { target } => {
                let prey = self.units.get(target).filter(|t| t.kind.is(class::BEAST));
                let spot = prey.map(|t| t.pos);
                match self.attack(u, target, true) {
                    Fight::On => {
                        // Remember where the meal will be lying.
                        if let (Some(p), UnitKind::Forager) = (spot, u.kind) {
                            u.home = p;
                        }
                        false
                    }
                    Fight::Over => {
                        if u.kind == UnitKind::Forager && u.orders.len() == 1 && spot.is_none() {
                            let at = u.home;
                            if self.find_node(u.owner, at, 3, |k| k == NodeKind::Carcass).is_some() {
                                u.orders[0] = Order::Gather {
                                    target: Eid::NONE,
                                    src: GatherSrc::Carcass,
                                    spot: at,
                                };
                                return;
                            }
                        }
                        true
                    }
                }
            }
            Order::AttackGround { at } => {
                self.bombard(u, at);
                false
            }
            Order::Gather { target, src, spot } => self.gather(u, target, src, spot),
            Order::Deliver => {
                u.returning = u.load > 0;
                !u.returning || self.deliver(u)
            }
            Order::Build { site } => self.build(u, site),
            Order::Repair { target } => self.repair(u, target),
            Order::Enter { target } => self.enter(u, target),
            Order::Follow { target } => self.follow(u, target),
            Order::Mend { target } => self.mend(u, target),
            Order::Sway { target } => self.sway(u, target),
            Order::Take { heart } => self.take_heart(u, heart),
            Order::Store { shrine } => self.store_heart(u, shrine),
        };
        if done {
            u.orders.pop_front();
            u.halt();
            u.engaged = Eid::NONE;
            u.windup = 0;
            u.channel = 0;
            u.pace = Fx::ZERO;
            u.home = u.pos;
            if u.orders.is_empty() {
                u.set_act(Act::Idle, 0, self.tick);
            }
        }
    }

    // ------------------------------------------------------------ walking

    /// Head for a goal. True once there, or as near as it is possible to get.
    pub(crate) fn go(&self, u: &mut Unit, goal: Goal) -> bool {
        if goal.reached(u.pos) {
            u.halt();
            return true;
        }
        if u.goal != Some(goal) {
            u.goal = Some(goal);
            u.path.clear();
            u.need_path = true;
            u.arrived = false;
            u.stuck = 0;
            u.detours = 0;
        } else if u.arrived {
            u.halt();
            return true;
        }
        u.moving = true;
        false
    }

    /// Walk up to something and report whether it is now within reach.
    /// `None` while still on the way.
    fn approach(&self, u: &mut Unit, area: Aabb, reach: Fx) -> Option<bool> {
        let goal = Goal::near(area, reach);
        if goal.reached(u.pos) {
            u.halt();
            return Some(true);
        }
        // Reaching the end of the path without being close enough means the
        // way is barred.
        self.go(u, goal).then_some(false)
    }

    fn face(&self, u: &mut Unit, p: V2) -> bool {
        let d = p - u.pos;
        if d == V2::ZERO {
            return true;
        }
        let want = d.angle();
        u.facing = turn_towards(u.facing, want, 4200);
        turn_diff(u.facing, want).abs() < 5000
    }

    /// Cicadas must climb out before they can walk.
    fn undig(&self, u: &mut Unit) -> bool {
        if u.dig == 0 {
            return true;
        }
        u.dig -= 1;
        u.set_act(Act::Dig, 1, self.tick);
        u.dig == 0
    }

    pub(crate) fn step_paths(&mut self) {
        let mut pather = std::mem::take(&mut self.scratch.pather);
        pather.work = 0;
        // Goal and team, unit index. Units keep their place in line by index,
        // rotated each tick so a crowded queue cannot starve the tail.
        let cap = self.units.cap();
        let start = if cap == 0 { 0 } else { (self.tick as usize * 37) % cap };
        let mut asks: Vec<(Goal, u8, usize)> = Vec::new();
        for k in 0..cap {
            let i = (start + k) % cap;
            let Some(u) = self.units.at_mut(i) else { continue };
            if !u.need_path || !u.inside.is_none() {
                continue;
            }
            let Some(goal) = u.goal else { continue };
            if u.kind.is(class::FLYING) {
                u.path = vec![goal.area.closest(u.pos)];
                u.need_path = false;
                continue;
            }
            let (pos, owner) = (u.pos, u.owner);
            let team = self.team(owner);
            // Most errands are a short straight walk.
            let end = goal.area.closest(pos);
            if goal.is_point() || goal.reach > Fx::ONE {
                if end.within(pos, Fx::int(10)) && line_clear(&self.map, pos, end, team) {
                    let u = self.units.at_mut(i).unwrap();
                    u.path = vec![end];
                    u.need_path = false;
                    continue;
                }
            }
            asks.push((goal, team, i));
        }
        for (goal, team, i) in asks.iter_mut() {
            let pos = self.units.at(*i).unwrap().pos;
            let reg = self.scratch.regions.near(&self.map, pos, *team);
            if reg == 0 || self.scratch.regions.touches(&self.map, goal, reg, *team) {
                continue;
            }
            // Cut off by water or walls: walk to the nearest ground on this side.
            let near = goal.area.closest(pos);
            if let Some((x, y)) = self.scratch.regions.closest(&self.map, near, reg, *team) {
                *goal = Goal::point(V2::tile(x, y));
            }
        }
        let mut k = 0;
        while k < asks.len() {
            if pather.work > PATH_BUDGET {
                break;
            }
            let (goal, team, i) = asks[k];
            k += 1;
            if !self.units.at(i).is_some_and(|u| u.need_path) {
                continue;
            }
            // Everyone else going the same way comes along on this search.
            let same = |g: &Goal| match (g.via, goal.via) {
                (Some(a), Some(b)) => a == b,
                (None, None) => *g == goal,
                _ => false,
            };
            let party: Vec<(Goal, usize)> = asks[k - 1..]
                .iter()
                .filter(|(g, t, j)| {
                    *t == team && same(g) && self.units.at(*j).is_some_and(|u| u.need_path)
                })
                .map(|(g, _, j)| (*g, *j))
                .collect();
            if party.len() >= 3 {
                let shared = match goal.via {
                    Some((x, y)) => Goal::point(V2::tile(x as i32, y as i32)),
                    None => goal,
                };
                let starts: Vec<V2> =
                    party.iter().map(|(_, j)| self.units.at(*j).unwrap().pos).collect();
                let paths = pather.find_shared(&self.map, &starts, &shared, team);
                for ((g, j), path) in party.into_iter().zip(paths) {
                    let pos = self.units.at(j).unwrap().pos;
                    let path = path.and_then(|p| {
                        if goal.via.is_some() {
                            self.peel_off(pos, p, g.area.lo, team)
                        } else {
                            Some(p)
                        }
                    });
                    let path = match path {
                        Some(p) => p,
                        None => {
                            let own = Goal { via: None, ..g };
                            pather.find(&self.map, pos, &own, team, PATH_CAP).0
                        }
                    };
                    self.set_path(j, path);
                }
            } else {
                let pos = self.units.at(i).unwrap().pos;
                let (path, _) = pather.find(&self.map, pos, &goal, team, PATH_CAP);
                self.set_path(i, path);
            }
        }
        self.scratch.pather = pather;
    }

    fn set_path(&mut self, i: usize, mut path: Vec<V2>) {
        path.reverse();
        let u = self.units.at_mut(i).unwrap();
        u.need_path = false;
        u.arrived = path.is_empty();
        u.path = path;
    }

    /// Leave a shared route as soon as one's own place is in plain sight.
    fn peel_off(&self, from: V2, mut path: Vec<V2>, slot: V2, team: u8) -> Option<Vec<V2>> {
        let mut at = from;
        for k in 0..=path.len() {
            if at.within(slot, Fx::int(14)) && line_clear(&self.map, at, slot, team) {
                path.truncate(k);
                path.push(slot);
                return Some(path);
            }
            at = *path.get(k)?;
        }
        None
    }

    fn walk_speed(&self, u: &Unit) -> Fx {
        let mut v = self.ustats(u).speed;
        if u.pace.0 > 0 {
            v = v.min(u.pace);
        }
        if u.agony > 0 {
            v = v.pct(75);
        }
        if u.heart {
            v = v.pct(85);
        }
        if !u.kind.is(class::FLYING) {
            v = v.pct(100 + self.map.trail_bonus(u.pos.tx(), u.pos.ty()));
            let (x, y) = (u.pos.tx(), u.pos.ty());
            if self.map.inside(x, y) && self.map.ground[self.map.at(x, y)] == Ground::Shallow {
                v = v.pct(75);
            }
        }
        v
    }

    pub(crate) fn step_motion(&mut self) {
        self.build_grid();
        let s = std::mem::take(&mut self.scratch);
        let mut next: Vec<V2> = Vec::with_capacity(s.bodies.len());
        for b in &s.bodies {
            let u = self.units.at(b.idx as usize).unwrap();
            let mut vel = V2::ZERO;
            if let (true, Some(wp)) = (u.moving, u.path.last()) {
                vel = *wp - u.pos;
            }
            let speed = self.walk_speed(u);
            let dist = vel.len();
            let dir = vel.normalized();
            let mut push = V2::ZERO;
            let mut steer = V2::ZERO;
            let reach = b.r + Fx::milli(900);
            let x0 = ((b.pos.x - reach).floor() / 2).clamp(0, s.gw - 1);
            let x1 = ((b.pos.x + reach).floor() / 2).clamp(0, s.gw - 1);
            let y0 = ((b.pos.y - reach).floor() / 2).clamp(0, s.gh - 1);
            let y1 = ((b.pos.y + reach).floor() / 2).clamp(0, s.gh - 1);
            for cy in y0..=y1 {
                for cx in x0..=x1 {
                    let mut k = s.head[(cy * s.gw + cx) as usize];
                    while k != u32::MAX {
                        let o = &s.bodies[k as usize];
                        k = s.next[k as usize];
                        if o.idx == b.idx || o.fly != b.fly {
                            continue;
                        }
                        let away = b.pos - o.pos;
                        let want = b.r + o.r;
                        if !away.within(V2::ZERO, want + Fx::milli(350)) {
                            continue;
                        }
                        let d = away.len();
                        if d < want {
                            // Stacked exactly: split by index so both agree.
                            let axis = if d.0 == 0 {
                                V2::from_angle(((b.idx.min(o.idx) * 7919) as u16).wrapping_add(
                                    if b.idx < o.idx { 0 } else { 32768 },
                                ))
                            } else {
                                away.normalized()
                            };
                            let overlap = want - d;
                            let share = Fx::ratio(o.mass, o.mass + b.mass);
                            push += axis.scale(overlap * share).scale(Fx::milli(550));
                        }
                        // Lean around whoever is standing in the way.
                        if dist.0 > 0 && !(o.moving && o.team == b.team) {
                            let ahead = (-away).dot(dir);
                            if ahead.0 > 0 && ahead < dist {
                                let side = dir.cross(-away);
                                let lean = if side.0 > 0 || (side.0 == 0 && b.idx & 1 == 0) {
                                    -dir.perp()
                                } else {
                                    dir.perp()
                                };
                                steer += lean.scale(Fx::milli(600));
                            }
                        }
                    }
                }
            }
            let mut to = u.pos;
            if dist.0 > 0 {
                let step = speed.min(dist);
                let mut v = dir;
                if steer != V2::ZERO && dist > Fx::HALF {
                    v += V2::new(
                        steer.x.clamp(Fx::milli(-900), Fx::milli(900)),
                        steer.y.clamp(Fx::milli(-900), Fx::milli(900)),
                    );
                }
                to += v.with_len(step);
            }
            let lim = Fx::milli(70);
            if push.len_sq() > lim.0 as i64 * lim.0 as i64 {
                push = push.with_len(lim);
            }
            to += push;
            next.push(self.collide(u.pos, to, b.r, b.fly, b.team));
        }
        for (b, to) in s.bodies.iter().zip(next) {
            let u = self.units.at_mut(b.idx as usize).unwrap();
            u.prev = u.pos;
            u.prev_facing = u.facing;
            let gone = to - u.pos;
            u.pos = to;
            if !u.moving {
                continue;
            }
            let Some(wp) = u.path.last().copied() else { continue };
            let left = wp - to;
            // Facing follows intent rather than jostling.
            let want = if left.len() > Fx::milli(80) { left.angle() } else { u.facing };
            u.facing = turn_towards(u.facing, want, 3600);
            let last = u.path.len() == 1;
            let near = if last { Fx::milli(60) } else { Fx::milli(300) };
            if left.within(V2::ZERO, near) {
                u.path.pop();
                u.arrived = u.path.is_empty();
                u.stuck = 0;
                continue;
            }
            let dir = left.normalized();
            let crawl = Fx(u.kind.def().speed.0 / 4);
            if gone.dot(dir) < crawl {
                u.stuck += 1;
            } else {
                u.stuck = u.stuck.saturating_sub(2);
            }
            let is_point = u.goal.is_some_and(|g| g.is_point());
            if last && is_point && u.stuck > 10 && left.within(V2::ZERO, Fx::milli(1300)) {
                // The spot is taken. Close enough.
                u.arrived = true;
                u.path.clear();
            } else if u.stuck > 24 {
                u.stuck = 0;
                u.detours += 1;
                if u.detours > 5 {
                    u.arrived = true;
                    u.path.clear();
                } else {
                    u.need_path = true;
                }
            }
        }
        self.scratch = s;
    }

    /// Keep a circle out of solid tiles, sliding along their sides.
    fn collide(&self, from: V2, to: V2, r: Fx, fly: bool, team: u8) -> V2 {
        let m = &self.map;
        let edge = Fx::milli(350);
        let mut p = V2::new(
            to.x.clamp(edge, Fx::int(m.w) - edge),
            to.y.clamp(edge, Fx::int(m.h) - edge),
        );
        if fly {
            return p;
        }
        let r = r.min(Fx::milli(290));
        let (tx, ty) = (p.tx(), p.ty());
        if !m.passable(tx, ty, team) {
            // Walked or pushed into something solid. If we came from open
            // ground stay there; if it was built on top of us, walk out.
            if m.passable(from.tx(), from.ty(), team) {
                p = from;
            } else if let Some((x, y)) = m.nearest_open(from.tx(), from.ty(), team, 8) {
                let out = V2::tile(x, y) - from;
                return from + out.with_len(Fx::milli(90).min(out.len()));
            }
        }
        for _ in 0..2 {
            for y in (p.y - r).floor()..=(p.y + r).floor() {
                for x in (p.x - r).floor()..=(p.x + r).floor() {
                    if m.passable(x, y, team) || (x == p.tx() && y == p.ty()) {
                        continue;
                    }
                    let q = Aabb::tiles(x, y, 1, 1).closest(p);
                    let d = p - q;
                    let l = d.len();
                    if l < r && l.0 > 0 {
                        p = q + d.with_len(r);
                    }
                }
            }
        }
        p
    }

    // ----------------------------------------------------------- fighting

    /// Pick something to fight within `r`. Lower scores are better.
    pub(crate) fn acquire(&self, u: &Unit, r: Fx, buildings: bool) -> Eid {
        let mut best = (i64::MAX, Eid::NONE);
        let st = self.ustats(u);
        let only_blds = matches!(u.kind, UnitKind::Roller | UnitKind::Cicada);
        let mask = self.eyes(u.owner);
        let tile = Fx::ONE.0 as i64;
        if !only_blds {
            self.near(u.pos, r, |o| {
                if !self.hostile(u.owner, o.owner) || o.hidden {
                    return;
                }
                if o.owner == GAIA && u.owner != GAIA {
                    // Only the wildlife that bites back is worth a glance.
                    let nasty = o.kind == UnitKind::WolfSpider
                        || (o.kind == UnitKind::Hornworm && !o.engaged.is_none());
                    if !nasty {
                        return;
                    }
                }
                if o.kind == UnitKind::Aphid {
                    return;
                }
                if u.owner != GAIA && !self.map.visible(o.pos.tx(), o.pos.ty(), mask) {
                    return;
                }
                let d = (o.pos.dist(u.pos) - o.radius() - u.radius()).0 as i64;
                if d < u.kind.def().min_range.0 as i64 {
                    return;
                }
                let walks = !u.kind.is(class::FLYING);
                if walks && d > st.range.0 as i64 + tile && !self.connected(u.owner, u.pos, o.pos) {
                    return;
                }
                let mut score = d;
                if o.kind.is(class::WORKER) {
                    score += 2 * tile;
                }
                if st.bonus.iter().any(|b| o.kind.is(b.0) && b.1 >= 4) {
                    score -= 2 * tile;
                }
                if o.id == u.last_foe {
                    score -= 2 * tile;
                }
                if (score, o.id) < best {
                    best = (score, o.id);
                }
            });
        }
        if buildings || only_blds {
            for b in self.blds.iter() {
                if !b.alive() || !self.hostile(u.owner, b.owner) {
                    continue;
                }
                let d = b.area().dist(u.pos);
                if d > r || !b.tiles().any(|(x, y)| self.map.visible(x, y, mask)) {
                    continue;
                }
                let bias = if b.kind.is(class::TOWER | class::FORTRESS) {
                    3
                } else if b.kind.is_wall() {
                    9
                } else {
                    5
                };
                // Whoever is shooting at us is more pressing than a pantry.
                let bias = if b.id == u.last_foe { bias - 4 } else { bias };
                let score = d.0 as i64 + bias * tile;
                if (score, b.id) < best {
                    best = (score, b.id);
                }
            }
        }
        best.1
    }

    /// Fight whatever is around. True while busy.
    fn skirmish(&mut self, u: &mut Unit, buildings: bool, leash: Option<Fx>) -> bool {
        if u.kind.def().attack == 0 {
            return false;
        }
        let beat = (self.tick + u.id.idx() as u32) % 8 == 0;
        if u.engaged.is_none() || (beat && u.windup == 0) {
            if !beat && !u.engaged.is_none() {
                return false;
            }
            if beat {
                let st = self.ustats(u);
                let sight = Fx::int(st.los).max(st.range + Fx::HALF);
                let sight = if u.stance == Stance::StandGround {
                    st.range.max(MELEE_REACH) + u.radius() + Fx::ONE
                } else {
                    sight.min(Fx::int(9)).max(st.range)
                };
                let t = self.acquire(u, sight, buildings);
                // Drop a wall or a pantry for something that fights back.
                let calm = |id: Eid| {
                    self.blds.get(id).is_some_and(|b| !b.kind.is(class::TOWER | class::FORTRESS))
                };
                if u.engaged.is_none()
                    || !self.in_reach(u, u.engaged)
                    || (calm(u.engaged) && !t.is_none() && !calm(t))
                {
                    u.engaged = t;
                }
            }
        }
        if u.engaged.is_none() {
            return false;
        }
        if let Some(l) = leash {
            if !u.pos.within(u.home, l) && !self.in_reach(u, u.engaged) {
                u.engaged = Eid::NONE;
                u.windup = 0;
                return false;
            }
        }
        let chase = u.stance != Stance::StandGround;
        let e = u.engaged;
        if self.attack(u, e, chase) == Fight::Over {
            u.engaged = Eid::NONE;
            u.windup = 0;
            u.halt();
            return false;
        }
        true
    }

    fn gap(&self, u: &Unit, t: &Target) -> Fx {
        t.area.dist(u.pos) - t.radius - u.radius()
    }

    fn in_reach(&self, u: &Unit, id: Eid) -> bool {
        self.target(id)
            .is_some_and(|t| self.gap(u, &t) <= self.ustats(u).range.max(MELEE_REACH))
    }

    /// One tick of fighting a particular target.
    pub(crate) fn attack(&mut self, u: &mut Unit, id: Eid, chase: bool) -> Fight {
        let Some(t) = self.target(id) else { return Fight::Over };
        if !self.can_target(u.owner, id) || (t.owner == u.owner && u.owner != GAIA && id.is_building()) {
            return Fight::Over;
        }
        let def = u.kind.def();
        if def.attack == 0 {
            return Fight::Over;
        }
        // Boulders are for buildings.
        if u.kind == UnitKind::Roller && !id.is_building() {
            return Fight::Over;
        }
        if u.windup > 0 {
            self.face(u, t.center);
            u.windup -= 1;
            if u.windup == 0 {
                self.strike(u, id, &t);
            }
            return Fight::On;
        }
        let st = self.ustats(u);
        let reach = st.range.max(MELEE_REACH);
        let reload = if u.agony > 0 { st.reload * 3 / 2 } else { st.reload };
        let gap = self.gap(u, &t);
        if gap <= reach {
            u.halt();
            if gap < def.min_range {
                return Fight::Over;
            }
            if u.kind == UnitKind::Cicada && u.dig < DIG_TICKS {
                u.dig += 1;
                u.set_act(Act::Dig, 0, self.tick);
                self.face(u, t.center);
                return Fight::On;
            }
            let aimed = self.face(u, t.center);
            if u.cd == 0 && aimed {
                u.windup = def.windup.max(1);
                u.cd = reload;
                u.act = Act::Attack;
                u.act_arg = 0;
                u.act_tick = self.tick;
                self.events.push(Event::Swing { id: u.id, kind: u.kind, pos: u.pos });
            } else if u.act != Act::Attack {
                u.set_act(Act::Attack, 1, self.tick);
            }
            return Fight::On;
        }
        if !chase || !self.undig(u) {
            return if chase { Fight::On } else { Fight::Over };
        }
        let want = Goal::near(t.area, reach + t.radius + u.radius());
        let goal = match u.goal {
            // Only chase a new spot when the prey has really moved.
            Some(g)
                if g.reach == want.reach
                    && !u.arrived
                    && (u.repath > 0 || g.area.lo.within(want.area.lo, Fx::milli(300))) =>
            {
                g
            }
            _ => {
                u.repath = 7;
                want
            }
        };
        if self.go(u, goal) && goal == want {
            // Arrived, still out of reach: the way is walled off.
            u.fails += 1;
            if u.fails > 2 {
                u.fails = 0;
                return Fight::Over;
            }
        }
        Fight::On
    }

    /// Lob at a spot on the ground.
    fn bombard(&mut self, u: &mut Unit, at: V2) {
        let def = u.kind.def();
        if def.splash.0 == 0 || def.shot.is_none() {
            u.orders.pop_front();
            return;
        }
        if u.windup > 0 {
            u.windup -= 1;
            if u.windup == 0 {
                self.loose(u, at, Eid::NONE);
            }
            return;
        }
        let (range, reload) = (self.ustats(u).range, self.ustats(u).reload);
        if u.pos.within(at, range) {
            u.halt();
            if u.kind == UnitKind::Cicada && u.dig < DIG_TICKS {
                u.dig += 1;
                u.set_act(Act::Dig, 0, self.tick);
                return;
            }
            if self.face(u, at) && u.cd == 0 {
                u.windup = def.windup.max(1);
                u.cd = reload;
                u.act = Act::Attack;
                u.act_arg = 0;
                u.act_tick = self.tick;
                self.events.push(Event::Swing { id: u.id, kind: u.kind, pos: u.pos });
            }
        } else if self.undig(u) {
            self.go(u, Goal::near(Aabb::point(at), range - Fx::HALF));
        }
    }

    // ------------------------------------------------------------ working

    /// Nearest workable node around a point, in growing rings.
    pub(crate) fn find_node(
        &self,
        owner: u8,
        p: V2,
        max_r: i32,
        want: impl Fn(NodeKind) -> bool,
    ) -> Option<Eid> {
        let (cx, cy) = (p.tx(), p.ty());
        let team = self.team(owner);
        let reg = self.scratch.regions.near(&self.map, p, team);
        let mut best: Option<(i64, Eid)> = None;
        for r in 0..=max_r {
            if best.is_some_and(|b| b.0 < ((r as i64 - 1).max(0) << 16).pow(2)) {
                break;
            }
            for d in -r..=r {
                let ring = [(cx + d, cy - r), (cx + d, cy + r), (cx - r, cy + d), (cx + r, cy + d)];
                for (x, y) in ring {
                    if !self.map.inside(x, y) {
                        continue;
                    }
                    let o = self.map.occ[self.map.at(x, y)];
                    if !o.is_node() {
                        continue;
                    }
                    let Some(n) = self.nodes.get(o) else { continue };
                    if !want(n.kind) || n.amount <= 0 || n.crew >= CREW_MAX {
                        continue;
                    }
                    let open = (-1..=1).any(|j| {
                        (-1..=1).any(|i| {
                            self.scratch.regions.at(&self.map, x + i, y + j, team) == reg
                        })
                    });
                    if !open {
                        continue;
                    }
                    let k = (n.center().dist_sq(p), o);
                    if best.is_none_or(|b| k < b) {
                        best = Some(k);
                    }
                }
            }
        }
        best.map(|b| b.1)
    }

    /// Closest finished building that takes this resource.
    pub(crate) fn nearest_drop(&self, owner: u8, res: Res, p: V2) -> Option<(Eid, Aabb)> {
        self.blds
            .iter()
            .filter(|b| {
                b.owner == owner && b.built && b.alive() && b.kind.def().accepts >> res as u8 & 1 == 1
            })
            .map(|b| (b.area().dist_sq(p), b.id, b.area()))
            .min_by_key(|t| (t.0, t.1))
            .map(|t| (t.1, t.2))
    }

    fn carry_cap(&self, u: &Unit, src: GatherSrc) -> i32 {
        let c = self.mods(u.owner).carry;
        // A carcass comes in convenient pieces.
        if src == GatherSrc::Carcass {
            c * 2
        } else {
            c
        }
    }

    /// Carry the load home. True when there is nothing more to do here.
    fn deliver(&mut self, u: &mut Unit) -> bool {
        let Some((_, area)) = self.nearest_drop(u.owner, u.load_res, u.pos) else {
            u.returning = false;
            return true;
        };
        match self.approach(u, area, u.radius() + Fx::milli(230)) {
            None => false,
            Some(true) => {
                let p = &mut self.players[u.owner as usize];
                p.res[u.load_res as usize] += u.load;
                p.tally.gathered[u.load_res as usize] += u.load;
                self.events.push(Event::Delivered {
                    owner: u.owner,
                    res: u.load_res,
                    amount: u.load,
                    pos: u.pos,
                });
                u.load = 0;
                u.returning = false;
                u.fails = 0;
                true
            }
            Some(false) => {
                u.fails += 1;
                u.halt();
                u.fails > 4
            }
        }
    }

    fn gather(&mut self, u: &mut Unit, target: Eid, src: GatherSrc, spot: V2) -> bool {
        if u.owner as usize >= self.players.len() || u.kind != UnitKind::Forager {
            return true;
        }
        let cap = self.carry_cap(u, src);
        if u.returning || (u.load >= cap && u.load_res == src.res()) {
            u.returning = true;
            if !self.deliver(u) {
                return false;
            }
            if u.returning {
                // Nowhere to put it.
                u.returning = false;
                return true;
            }
        }
        if u.load_res != src.res() {
            u.load = 0;
            u.load_res = src.res();
        }
        let rate = {
            let m = self.mods(u.owner);
            base_gather_rate(src) * m.gather[src.res() as usize] / 100
        };
        let wants: fn(NodeKind) -> bool = match src {
            GatherSrc::Fibre => |k| k == NodeKind::Stalk,
            GatherSrc::Blossom => |k| k == NodeKind::Blossom,
            GatherSrc::Resin => |k| k == NodeKind::ResinBead,
            GatherSrc::Grit => |k| k == NodeKind::Pebble,
            GatherSrc::Carcass => |k| k == NodeKind::Carcass,
            GatherSrc::Garden => return self.garden(u, target, rate),
            GatherSrc::Aphid => return self.milk(u, target, spot, rate),
        };
        let node = self.nodes.get(target).filter(|n| n.amount > 0);
        let crowded = node.is_some_and(|n| n.crew > CREW_MAX && u.act != Act::Gather);
        let Some(area) = node.filter(|_| !crowded).map(|n| n.area()) else {
            let near = if crowded { u.pos } else { spot };
            let next = self
                .find_node(u.owner, near, 5, wants)
                .or_else(|| self.find_node(u.owner, u.pos, 9, wants))
                .or_else(|| self.find_node(u.owner, spot, 14, wants));
            if let Some(n) = next {
                u.halt();
                let c = self.nodes.get(n).unwrap().center();
                u.orders[0] = Order::Gather { target: n, src, spot: c };
                if let Some(n) = self.nodes.get_mut(n) {
                    n.crew = n.crew.saturating_add(1);
                }
                return false;
            }
            if crowded {
                // Squeeze in after all.
                u.set_act(Act::Gather, src as u8, self.tick);
                return false;
            }
            if u.load > 0 {
                u.returning = true;
                return false;
            }
            return !self.next_job(u, src);
        };
        match self.approach(u, area, u.radius() + Fx::milli(200)) {
            None => {}
            Some(false) => {
                // Walled in. Try a neighbour, then give up.
                u.fails += 1;
                u.halt();
                if u.fails > 3 {
                    u.fails = 0;
                    return true;
                }
                if let Some(n) = self.find_node(u.owner, u.pos, 8, wants) {
                    let c = self.nodes.get(n).unwrap().center();
                    u.orders[0] = Order::Gather { target: n, src, spot: c };
                }
            }
            Some(true) => {
                u.fails = 0;
                self.face(u, area.center());
                u.set_act(Act::Gather, src as u8, self.tick);
                self.work_beat(u, src);
                u.acc += rate;
                if u.acc >= 1000 {
                    u.acc -= 1000;
                    u.load += 1;
                    let n = self.nodes.get_mut(target).unwrap();
                    n.amount -= 1;
                    if n.amount <= 0 {
                        self.remove_node(target);
                    }
                }
            }
        }
        false
    }

    /// Periodic chewing noises, in step with the work animation.
    fn work_beat(&mut self, u: &Unit, src: GatherSrc) {
        let t = self.tick - u.act_tick;
        if t % 20 == 9 {
            self.events.push(Event::WorkTick { src, pos: u.pos });
        }
    }

    /// When a food source runs dry, find something else to eat nearby.
    fn next_job(&mut self, u: &mut Unit, src: GatherSrc) -> bool {
        if src.res() != Res::Nectar {
            return false;
        }
        if let Some(n) = self.find_node(u.owner, u.pos, 10, |k| matches!(k, NodeKind::Blossom | NodeKind::Carcass)) {
            let node = self.nodes.get(n).unwrap();
            let src = if node.kind == NodeKind::Blossom { GatherSrc::Blossom } else { GatherSrc::Carcass };
            u.orders[0] = Order::Gather { target: n, src, spot: node.center() };
            return true;
        }
        if let Some(b) = self.free_garden(u.owner, u.pos, 14) {
            let spot = self.blds.get(b).unwrap().center();
            u.orders[0] = Order::Gather { target: b, src: GatherSrc::Garden, spot };
            return true;
        }
        false
    }

    pub(crate) fn free_garden(&self, owner: u8, p: V2, r: i32) -> Option<Eid> {
        self.blds
            .iter()
            .filter(|b| {
                b.owner == owner
                    && b.kind == BuildingKind::FungusGarden
                    && b.built
                    && b.alive()
                    && !self.units.contains(b.worker)
            })
            .map(|b| (b.center().dist_sq(p), b.id))
            .filter(|k| k.0 <= (Fx::int(r).0 as i64).pow(2))
            .min()
            .map(|k| k.1)
    }

    fn garden(&mut self, u: &mut Unit, id: Eid, rate: i32) -> bool {
        let Some(b) = self.blds.get(id).filter(|b| b.alive() && b.owner == u.owner) else {
            return !self.next_job(u, GatherSrc::Garden);
        };
        if !b.built {
            u.orders[0] = Order::Build { site: id };
            return false;
        }
        if b.worker != u.id && self.units.contains(b.worker) {
            // Taken. Look for another patch.
            return match self.free_garden(u.owner, u.pos, 14) {
                Some(o) => {
                    let spot = self.blds.get(o).unwrap().center();
                    u.orders[0] = Order::Gather { target: o, src: GatherSrc::Garden, spot };
                    false
                }
                None => true,
            };
        }
        let area = b.area();
        let food = b.food;
        // Potter between the beds.
        let bed = (self.tick / 130 + u.id.idx() as u32) % 5;
        let off = [(0, 0), (-850, -700), (800, -650), (750, 800), (-800, 750)][bed as usize];
        let c = area.center();
        let at = V2::new(c.x + Fx::milli(off.0), c.y + Fx::milli(off.1));
        self.blds.get_mut(id).unwrap().worker = u.id;
        if food <= 0 {
            let cost = self.mods(u.owner).blds[BuildingKind::FungusGarden as usize].cost;
            let full = self.mods(u.owner).garden;
            if self.players[u.owner as usize].pay(&cost) {
                self.blds.get_mut(id).unwrap().food = full;
                self.events.push(Event::Placed { id });
            } else {
                if u.load > 0 {
                    u.returning = true;
                }
                u.set_act(Act::Idle, 0, self.tick);
                return false;
            }
        }
        if !area.contains(u.pos) || (!u.pos.within(at, Fx::milli(350)) && u.act != Act::Gather) {
            self.go(u, Goal::point(at));
            return false;
        }
        if !u.pos.within(at, Fx::milli(900)) {
            u.act = Act::Walk;
            self.go(u, Goal::point(at));
            return false;
        }
        u.halt();
        u.set_act(Act::Gather, GatherSrc::Garden as u8, self.tick);
        self.work_beat(u, GatherSrc::Garden);
        u.acc += rate;
        if u.acc >= 1000 {
            u.acc -= 1000;
            u.load += 1;
            self.blds.get_mut(id).unwrap().food -= 1;
        }
        false
    }

    fn milk(&mut self, u: &mut Unit, target: Eid, spot: V2, rate: i32) -> bool {
        let ok = |a: &Unit| a.kind == UnitKind::Aphid && a.owner == u.owner && a.alive();
        let cur = self.units.get(target).filter(|a| ok(a));
        let dry = cur.is_some_and(|a| a.nectar <= 0);
        if cur.is_none() || dry {
            let mut best: Option<(i64, Eid)> = None;
            for a in self.units.iter() {
                if ok(a) && a.nectar >= 12 && a.pos.within(spot, Fx::int(9)) {
                    let k = (a.pos.dist_sq(u.pos), a.id);
                    if best.is_none_or(|b| k < b) {
                        best = Some(k);
                    }
                }
            }
            return match best {
                Some((_, a)) => {
                    u.halt();
                    u.orders[0] = Order::Gather { target: a, src: GatherSrc::Aphid, spot };
                    false
                }
                None if u.load > 0 => {
                    u.returning = true;
                    false
                }
                None => !self.next_job(u, GatherSrc::Aphid),
            };
        }
        let a = cur.unwrap();
        let (pos, r) = (a.pos, a.radius());
        // Aphids shuffle about, so aim loosely.
        let goal = match u.goal {
            Some(g) if g.area.lo.within(pos, Fx::milli(500)) && !u.arrived => g,
            _ => Goal::near(Aabb::point(pos), u.radius() + r + Fx::milli(140)),
        };
        if u.pos.dist(pos) <= u.radius() + r + Fx::milli(220) {
            u.halt();
            self.face(u, pos);
            u.set_act(Act::Gather, GatherSrc::Aphid as u8, self.tick);
            self.work_beat(u, GatherSrc::Aphid);
            u.acc += rate;
            if u.acc >= 1000 {
                u.acc -= 1000;
                u.load += 1;
                self.units.get_mut(target).unwrap().nectar -= 1;
            }
        } else {
            self.go(u, goal);
        }
        false
    }

    fn build(&mut self, u: &mut Unit, site: Eid) -> bool {
        let Some(b) = self.blds.get(site).filter(|b| b.alive() && b.owner == u.owner) else {
            return !self.next_site(u);
        };
        let kind = b.kind;
        if b.built {
            return !self.after_building(u, site);
        }
        let area = b.area();
        let c = b.center();
        match self.approach(u, area, u.radius() + Fx::milli(260)) {
            None => {}
            Some(false) => {
                u.fails += 1;
                u.halt();
                if u.fails > 3 {
                    u.fails = 0;
                    return true;
                }
            }
            Some(true) => {
                u.fails = 0;
                // Gardens are walked on, so work can start from inside.
                self.occupy(site);
                self.face(u, c);
                u.set_act(Act::Build, kind as u8, self.tick);
                if (self.tick - u.act_tick) % 18 == 8 {
                    self.events.push(Event::BuildTick { pos: u.pos });
                }
                let b = self.blds.get_mut(site).unwrap();
                b.builders = b.builders.saturating_add(1);
            }
        }
        false
    }

    /// More of the same nearby? Walls in particular come in long lines.
    fn next_site(&mut self, u: &mut Unit) -> bool {
        let next = self
            .blds
            .iter()
            .filter(|b| b.owner == u.owner && !b.built && b.alive())
            .map(|b| (b.area().dist_sq(u.pos), b.id))
            .filter(|k| k.0 < (Fx::int(9).0 as i64).pow(2))
            .min();
        match next {
            Some((_, id)) if u.orders.len() <= 1 => {
                u.halt();
                u.orders.clear();
                u.orders.push_back(Order::Build { site: id });
                true
            }
            _ => false,
        }
    }

    /// Put builders to work in what they just built.
    fn after_building(&mut self, u: &mut Unit, id: Eid) -> bool {
        if u.orders.len() > 1 {
            return false;
        }
        let b = self.blds.get(id).unwrap();
        let (kind, c) = (b.kind, b.center());
        if kind == BuildingKind::FungusGarden && !self.units.contains(b.worker) {
            u.halt();
            self.blds.get_mut(id).unwrap().worker = u.id;
            u.orders[0] = Order::Gather { target: id, src: GatherSrc::Garden, spot: c };
            return true;
        }
        if self.next_site(u) {
            return true;
        }
        let near = |w: fn(NodeKind) -> bool| self.find_node(u.owner, c, 9, w);
        let found = match kind {
            BuildingKind::FibreYard => near(|k| k == NodeKind::Stalk),
            BuildingKind::QuarryPress => near(|k| matches!(k, NodeKind::ResinBead | NodeKind::Pebble)),
            BuildingKind::Nectary => near(|k| matches!(k, NodeKind::Blossom | NodeKind::Carcass)),
            BuildingKind::GreatMound => near(|k| k.res().is_some()),
            _ => None,
        };
        if let Some(n) = found {
            let node = self.nodes.get(n).unwrap();
            u.halt();
            u.orders[0] = Order::Gather { target: n, src: src_of(node.kind), spot: node.center() };
            return true;
        }
        false
    }

    fn repair(&mut self, u: &mut Unit, id: Eid) -> bool {
        let Some(b) = self.blds.get(id).filter(|b| b.alive() && b.built) else { return true };
        if self.hostile(u.owner, b.owner) {
            return true;
        }
        let max = self.bstats(b).hp;
        if b.hp >= max {
            return true;
        }
        let (area, c, kind) = (b.area(), b.center(), b.kind);
        match self.approach(u, area, u.radius() + Fx::milli(260)) {
            None => false,
            Some(false) => true,
            Some(true) => {
                self.face(u, c);
                u.set_act(Act::Build, kind as u8, self.tick);
                if (self.tick - u.act_tick) % 18 == 8 {
                    self.events.push(Event::BuildTick { pos: u.pos });
                }
                // Half price for a full repair, charged in small bites.
                if self.tick % 10 == 0 {
                    let gain = (max / 160).max(3);
                    let cost = kind.def().cost;
                    for r in 0..4 {
                        let owed = cost[r] as i64 * gain as i64 * 500 / max as i64;
                        let roll = self.rng.below(1000) as i64;
                        let pay = (owed / 1000 + (roll < owed % 1000) as i64) as i32;
                        let p = &mut self.players[u.owner as usize];
                        if p.res[r] < pay {
                            return true;
                        }
                        p.res[r] -= pay;
                    }
                    let b = self.blds.get_mut(id).unwrap();
                    b.hp = (b.hp + gain).min(max);
                }
                false
            }
        }
    }

    // ------------------------------------------------------------ shelter

    pub(crate) fn garrison_room(&self, b: &Building, kind: UnitKind) -> bool {
        let max = b.kind.def().garrison;
        if !b.built || b.garrison.len() >= max {
            return false;
        }
        if b.kind.is(class::TOWER) || b.kind == BuildingKind::GreatMound {
            return kind.is(class::WORKER | class::INFANTRY | class::RANGED | class::PRIEST);
        }
        true
    }

    fn enter(&mut self, u: &mut Unit, id: Eid) -> bool {
        let Some(b) = self.blds.get(id).filter(|b| b.alive()) else { return true };
        if self.hostile(u.owner, b.owner) || !self.garrison_room(b, u.kind) {
            return true;
        }
        let area = b.area();
        match self.approach(u, area, u.radius() + Fx::milli(260)) {
            None => false,
            Some(false) => true,
            Some(true) => {
                if u.load > 0 && b_accepts(self.blds.get(id).unwrap().kind, u.load_res) {
                    let p = &mut self.players[u.owner as usize];
                    p.res[u.load_res as usize] += u.load;
                    p.tally.gathered[u.load_res as usize] += u.load;
                    u.load = 0;
                }
                self.blds.get_mut(id).unwrap().garrison.push(u.id);
                u.inside = id;
                u.orders.clear();
                u.halt();
                u.engaged = Eid::NONE;
                u.act = Act::Idle;
                false
            }
        }
    }

    // ------------------------------------------------------- the luminary

    fn idle(&mut self, u: &mut Unit) {
        if u.kind == UnitKind::Luminary {
            if (self.tick + u.id.idx() as u32) % 12 == 0 {
                let mut best: Option<(i64, Eid)> = None;
                self.near(u.pos, Fx::int(6), |o| {
                    if self.team(o.owner) == self.team(u.owner)
                        && !o.kind.is(class::SIEGE | class::HERD)
                        && o.hp < self.ustats(o).hp
                    {
                        let k = (o.pos.dist_sq(u.pos), o.id);
                        if best.is_none_or(|b| k < b) {
                            best = Some(k);
                        }
                    }
                });
                if let Some((_, id)) = best {
                    u.orders.push_back(Order::Mend { target: id });
                    return;
                }
            }
            u.set_act(Act::Idle, 0, self.tick);
            return;
        }
        if u.stance != Stance::Passive && u.kind.def().attack > 0 {
            let leash = match u.stance {
                Stance::Defensive => Some(Fx::int(6)),
                Stance::Aggressive => Some(Fx::int(16)),
                _ => None,
            };
            if self.skirmish(u, false, leash) {
                return;
            }
            // Drift back to where we were told to stand.
            if u.stance != Stance::StandGround
                && u.dig == 0
                && !u.pos.within(u.home, Fx::milli(2500))
                && !self.go(u, Goal::point(u.home))
            {
                return;
            }
            if u.arrived {
                u.home = u.pos;
            }
        }
        if u.kind == UnitKind::Cicada && u.dig > 0 {
            u.set_act(Act::Dig, 2, self.tick);
            return;
        }
        u.set_act(Act::Idle, 0, self.tick);
    }

    fn follow(&mut self, u: &mut Unit, id: Eid) -> bool {
        let Some(t) = self.target(id) else { return true };
        if u.kind.is_military()
            && u.stance != Stance::Passive
            && u.pos.within(t.center, Fx::int(7))
            && self.skirmish(u, false, None)
        {
            return false;
        }
        let keep = t.radius + u.radius() + Fx::milli(900);
        if t.area.dist(u.pos) > keep {
            let goal = match u.goal {
                Some(g) if u.repath > 0 && !u.arrived => g,
                _ => {
                    u.repath = 9;
                    Goal::near(t.area, keep)
                }
            };
            self.go(u, goal);
        } else {
            u.halt();
            u.set_act(Act::Idle, 0, self.tick);
        }
        false
    }

    fn mend(&mut self, u: &mut Unit, id: Eid) -> bool {
        let Some(o) = self.units.get(id).filter(|o| o.alive() && o.inside.is_none()) else {
            return true;
        };
        if self.hostile(u.owner, o.owner) || o.hp >= self.ustats(o).hp {
            return true;
        }
        let (pos, r) = (o.pos, o.radius());
        if u.pos.dist(pos) > Fx::int(4) + r {
            let goal = match u.goal {
                Some(g) if u.repath > 0 && !u.arrived => g,
                _ => {
                    u.repath = 9;
                    Goal::near(Aabb::point(pos), Fx::milli(3500))
                }
            };
            return self.go(u, goal) && goal.area.lo.within(pos, Fx::milli(300));
        }
        u.halt();
        self.face(u, pos);
        u.set_act(Act::Mend, 0, self.tick);
        // 2.4 health a second, before the Synod's gift.
        u.channel += self.mods(u.owner).glow_power as u16;
        if u.channel >= 830 {
            u.channel -= 830;
            self.units.get_mut(id).unwrap().hp += 1;
        }
        false
    }

    fn sway(&mut self, u: &mut Unit, id: Eid) -> bool {
        if u.kind != UnitKind::Luminary || !self.can_target(u.owner, id) {
            return true;
        }
        let Some(o) = self.units.get(id).filter(|o| o.alive() && o.inside.is_none()) else {
            return true;
        };
        if !self.hostile(u.owner, o.owner) || o.kind.is(class::HERD) {
            return true;
        }
        let (pos, from) = (o.pos, o.owner);
        let range = self.mods(u.owner).glow_range;
        if u.glow < 1000 {
            // Not yet. Keep the lantern pointed the right way.
            u.set_act(Act::Idle, 0, self.tick);
            self.face(u, pos);
            u.channel = 0;
            return false;
        }
        if !u.pos.within(pos, range) {
            u.channel = 0;
            let goal = match u.goal {
                Some(g) if u.repath > 0 && !u.arrived => g,
                _ => {
                    u.repath = 9;
                    Goal::near(Aabb::point(pos), range - Fx::HALF)
                }
            };
            self.go(u, goal);
            return false;
        }
        u.halt();
        self.face(u, pos);
        u.set_act(Act::Sway, 0, self.tick);
        u.channel += 1;
        let power = self.mods(u.owner).glow_power as u32;
        // Nothing for four seconds, then even odds roughly every two.
        let warm = 4 * TICKS_PER_SEC * 100 / power;
        let beat = u.channel as u32 >= warm && u.channel as u32 % TICKS_PER_SEC == 0;
        if beat && (self.rng.chance(28, 100) || u.channel as u32 > 10 * TICKS_PER_SEC) {
            u.channel = 0;
            u.glow = 0;
            let to = u.owner;
            let max = self.mods(to).units[self.units.get(id).unwrap().kind as usize].hp;
            let o = self.units.get_mut(id).unwrap();
            o.owner = to;
            o.hp = o.hp.min(max);
            o.orders.clear();
            o.halt();
            o.engaged = Eid::NONE;
            o.last_foe = Eid::NONE;
            o.windup = 0;
            o.load = 0;
            o.home = pos;
            self.events.push(Event::Swayed { id, from, to, pos });
            self.players[to as usize].tally.swayed += 1;
            return true;
        }
        false
    }

    fn take_heart(&mut self, u: &mut Unit, id: Eid) -> bool {
        if u.kind != UnitKind::Luminary || u.heart {
            return true;
        }
        let Some(n) = self.nodes.get(id).filter(|n| n.kind == NodeKind::AmberHeart) else {
            return true;
        };
        let c = n.center();
        match self.approach(u, Aabb::point(c), Fx::milli(550)) {
            None => false,
            Some(false) => true,
            Some(true) => {
                self.remove_node(id);
                u.heart = true;
                self.events.push(Event::HeartTaken { owner: u.owner, pos: c });
                // Home is the obvious next stop.
                if u.orders.len() == 1 {
                    let shrine = self
                        .owned_blds(u.owner)
                        .filter(|b| b.kind == BuildingKind::GlowShrine && b.built)
                        .map(|b| (b.center().dist_sq(c), b.id))
                        .min();
                    if let Some((_, s)) = shrine {
                        u.orders.push_back(Order::Store { shrine: s });
                    }
                }
                true
            }
        }
    }

    fn store_heart(&mut self, u: &mut Unit, id: Eid) -> bool {
        let Some(b) = self.blds.get(id).filter(|b| {
            b.alive() && b.built && b.kind == BuildingKind::GlowShrine && b.owner == u.owner
        }) else {
            return true;
        };
        if !u.heart {
            return true;
        }
        let area = b.area();
        match self.approach(u, area, u.radius() + Fx::milli(260)) {
            None => false,
            Some(false) => true,
            Some(true) => {
                u.heart = false;
                self.blds.get_mut(id).unwrap().hearts += 1;
                self.players[u.owner as usize].tally.hearts += 1;
                self.events.push(Event::HeartStored { owner: u.owner, pos: u.pos });
                true
            }
        }
    }

    // ----------------------------------------------------------- wildlife

    fn step_aphid(&mut self, u: &mut Unit) {
        if self.tick % APHID_REGROW == u.id.idx() as u32 % APHID_REGROW && u.nectar < APHID_NECTAR {
            u.nectar += 1;
        }
        if (self.tick + u.id.idx() as u32) % 10 != 0 {
            return;
        }
        // Loyal to whoever stands closest, unless her keepers are about.
        let mut best: Option<(i64, u8)> = None;
        let mut kept = false;
        self.near(u.pos, Fx::int(4), |o| {
            if o.owner == GAIA || o.kind.is(class::HERD) {
                return;
            }
            kept |= o.owner == u.owner;
            let k = (o.pos.dist_sq(u.pos), o.owner);
            if best.is_none_or(|b| k < b) {
                best = Some(k);
            }
        });
        if kept {
            return;
        }
        if let Some((_, p)) = best {
            u.owner = p;
            u.orders.clear();
            u.halt();
            self.events.push(Event::AphidJoined { owner: p, pos: u.pos });
        } else if u.owner == GAIA && u.orders.is_empty() && self.rng.chance(1, 60) {
            self.amble(u, 2);
        }
    }

    /// Wander a little around home.
    fn amble(&mut self, u: &mut Unit, r: i32) {
        let to = V2::new(
            u.home.x + Fx::milli(self.rng.range(-r * 1000, r * 1000)),
            u.home.y + Fx::milli(self.rng.range(-r * 1000, r * 1000)),
        );
        if self.map.passable(to.tx(), to.ty(), GAIA) {
            let home = u.home;
            u.orders.clear();
            u.orders.push_back(Order::Move { to, via: None, pace: Fx(u.kind.def().speed.0 * 3 / 5) });
            u.home = home;
        }
    }

    fn step_beast(&mut self, u: &mut Unit) {
        // Home must survive finishing a stroll.
        let home = u.home;
        match u.kind {
            UnitKind::Woodlouse => {
                let since = self.tick.saturating_sub(u.last_hit);
                if u.last_hit > 0 && since < 3 * TICKS_PER_SEC {
                    if u.orders.is_empty() {
                        let from = self.target(u.last_foe).map_or(u.home, |t| t.center);
                        let dir = (u.pos - from).with_len(Fx::int(5));
                        let to = u.pos + dir.rotated((self.rng.range(-5000, 5000)) as u16);
                        u.orders.push_back(Order::Move { to, via: None, pace: Fx::ZERO });
                    }
                    self.step_orders(u);
                } else if u.last_hit > 0 && since < 14 * TICKS_PER_SEC {
                    u.orders.clear();
                    u.halt();
                    u.set_act(Act::Curl, 0, self.tick);
                } else {
                    self.beast_idles(u, 3);
                }
            }
            UnitKind::Hornworm => {
                if !u.engaged.is_none() {
                    let e = u.engaged;
                    let far = !u.pos.within(u.home, Fx::int(11));
                    if far || self.attack(u, e, true) == Fight::Over {
                        u.engaged = Eid::NONE;
                        u.windup = 0;
                        u.halt();
                        u.orders.clear();
                        u.orders.push_back(Order::Move { to: home, via: None, pace: Fx::ZERO });
                    }
                } else {
                    self.beast_idles(u, 2);
                }
            }
            _ => {
                let beat = (self.tick + u.id.idx() as u32) % 10 == 0;
                let far = !u.pos.within(u.home, Fx::int(12));
                if far {
                    u.engaged = Eid::NONE;
                    u.windup = 0;
                    if u.orders.is_empty() {
                        u.halt();
                        u.orders.push_back(Order::Move { to: home, via: None, pace: Fx::ZERO });
                    }
                } else if u.engaged.is_none() && beat && u.orders.is_empty() {
                    u.engaged = self.acquire(u, Fx::milli(5500), false);
                }
                if !u.engaged.is_none() {
                    let e = u.engaged;
                    if self.attack(u, e, true) == Fight::Over {
                        u.engaged = Eid::NONE;
                        u.windup = 0;
                        u.halt();
                    }
                } else {
                    self.beast_idles(u, 5);
                }
            }
        }
        u.home = home;
    }

    fn beast_idles(&mut self, u: &mut Unit, r: i32) {
        if u.orders.is_empty() {
            u.set_act(Act::Idle, 0, self.tick);
            if self.rng.chance(1, 160) {
                self.amble(u, r);
            }
        } else {
            self.step_orders(u);
        }
    }
}

pub(crate) fn src_of(k: NodeKind) -> GatherSrc {
    match k {
        NodeKind::Stalk => GatherSrc::Fibre,
        NodeKind::ResinBead => GatherSrc::Resin,
        NodeKind::Pebble => GatherSrc::Grit,
        NodeKind::Carcass => GatherSrc::Carcass,
        _ => GatherSrc::Blossom,
    }
}

pub(crate) fn b_accepts(k: BuildingKind, r: Res) -> bool {
    k.def().accepts >> r as u8 & 1 == 1
}

/// What a right-click on this entity means for a given unit.
pub(crate) fn smart_order(w: &World, u: &Unit, target: Eid) -> Option<Order> {
    let worker = u.kind == UnitKind::Forager;
    match target.kind() {
        EKind::Unit => {
            let t = w.units.get(target)?;
            if t.kind == UnitKind::Aphid && worker && (t.owner == u.owner || t.owner == GAIA) {
                return Some(Order::Gather { target, src: GatherSrc::Aphid, spot: t.pos });
            }
            if w.hostile(u.owner, t.owner) {
                if u.kind == UnitKind::Luminary {
                    return Some(Order::Sway { target });
                }
                return Some(Order::Attack { target });
            }
            if u.kind == UnitKind::Luminary && t.hp < w.ustats(t).hp {
                return Some(Order::Mend { target });
            }
            (t.id != u.id).then_some(Order::Follow { target })
        }
        EKind::Building => {
            let b = w.blds.get(target)?;
            if w.hostile(u.owner, b.owner) {
                return (u.kind.def().attack > 0).then_some(Order::Attack { target });
            }
            if u.heart && b.kind == BuildingKind::GlowShrine {
                return Some(Order::Store { shrine: target });
            }
            if worker {
                if !b.built {
                    return Some(Order::Build { site: target });
                }
                if b.kind == BuildingKind::FungusGarden && b.owner == u.owner {
                    return Some(Order::Gather { target, src: GatherSrc::Garden, spot: b.center() });
                }
                if u.load > 0 && b_accepts(b.kind, u.load_res) {
                    return Some(Order::Deliver);
                }
                if b.hp < w.bstats(b).hp {
                    return Some(Order::Repair { target });
                }
            }
            None
        }
        EKind::Node => {
            let n = w.nodes.get(target)?;
            if worker && n.kind.res().is_some() {
                return Some(Order::Gather { target, src: src_of(n.kind), spot: n.center() });
            }
            if u.kind == UnitKind::Luminary && n.kind == NodeKind::AmberHeart {
                return Some(Order::Take { heart: target });
            }
            None
        }
        EKind::None => None,
    }
}
