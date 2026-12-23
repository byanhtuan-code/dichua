//! Construction, production, garrisons and gates.

use crate::defs::*;
use crate::fx::{Fx, V2};
use crate::slab::Eid;
use crate::units::src_of;
use crate::world::*;

impl World {
    pub(crate) fn step_buildings(&mut self) {
        for i in 0..self.blds.cap() {
            let Some(b) = self.blds.at(i) else { continue };
            if !b.alive() {
                continue;
            }
            if !b.built {
                self.construct(i);
                continue;
            }
            self.building_shoots(i);
            self.produce(i);
            let b = self.blds.at(i).unwrap();
            if b.kind.is_gate() {
                let (c, owner, locked) = (b.center(), b.owner, b.locked);
                let mut open = false;
                if !locked {
                    self.near(c, Fx::milli(2600), |u| {
                        open |= u.moving && self.team(u.owner) == self.team(owner);
                    });
                }
                self.blds.at_mut(i).unwrap().open = open;
            }
            let b = self.blds.at_mut(i).unwrap();
            if b.hearts > 0 {
                // Half a resin a second for each heart.
                b.acc += b.hearts as i32;
                if b.acc >= 2 * TICKS_PER_SEC as i32 {
                    b.acc = 0;
                    let o = b.owner as usize;
                    self.players[o].res[Res::Resin as usize] += 1;
                    self.players[o].tally.gathered[Res::Resin as usize] += 1;
                }
            }
        }
    }

    fn construct(&mut self, i: usize) {
        let b = self.blds.at(i).unwrap();
        let n = b.builders as u32;
        if n == 0 {
            return;
        }
        let total = self.build_total(b).max(1);
        let max = self.bstats(b).hp;
        // The first pair of hands counts most.
        let step = 100 * (n + 2) / 3;
        let b = self.blds.at_mut(i).unwrap();
        b.builders = 0;
        let was = b.progress;
        b.progress = (b.progress + step).min(total);
        let hp_at = |p: u32| (max / 20).max(1) + ((max - max / 20) as i64 * p as i64 / total as i64) as i32;
        b.hp = (b.hp + hp_at(b.progress) - hp_at(was)).min(max);
        if b.progress < total {
            return;
        }
        b.built = true;
        let (id, kind, owner) = (b.id, b.kind, b.owner);
        if kind == BuildingKind::AmberMonument {
            // `acc` doubles as the moment the clock started.
            b.acc = self.tick as i32;
            self.events.push(Event::MonumentBuilt { owner });
        }
        self.occupy(id);
        self.players[owner as usize].tally.buildings_made += 1;
        self.events.push(Event::Built { id });
    }

    fn produce(&mut self, i: usize) {
        let b = self.blds.at(i).unwrap();
        let Some(q) = b.queue.front() else { return };
        let (make, started, owner, id) = (q.make, q.done > 0, b.owner, b.id);
        if let (Make::Unit(_), false) = (make, started) {
            // An egg needs a free cell before it is laid.
            let laid: i32 = self
                .blds
                .iter()
                .filter(|o| o.owner == owner && o.id != id)
                .filter(|o| {
                    o.queue.front().is_some_and(|q| q.done > 0 && matches!(q.make, Make::Unit(_)))
                })
                .count() as i32;
            let p = &self.players[owner as usize];
            if p.pop + laid >= p.pop_room {
                let b = self.blds.at_mut(i).unwrap();
                if !b.stalled {
                    b.stalled = true;
                    self.events.push(Event::PopCapped { owner });
                }
                return;
            }
        }
        let b = self.blds.at_mut(i).unwrap();
        b.stalled = false;
        let q = b.queue.front_mut().unwrap();
        q.done += 1;
        if q.done < q.total {
            return;
        }
        b.queue.pop_front();
        match make {
            Make::Unit(k) => {
                self.hatch(id, k);
            }
            Make::Tech(t) => self.learn(owner, t),
        }
    }

    pub(crate) fn learn(&mut self, owner: u8, t: Tech) {
        let tick = self.tick;
        let old = self.players[owner as usize].mods.clone();
        let p = &mut self.players[owner as usize];
        p.techs |= 1 << t as u64;
        p.pending &= !(1 << t as u64);
        p.tally.techs += 1;
        let moulted = t.def().fx.iter().find_map(|f| if let Fxn::Age(a) = f { Some(*a) } else { None });
        if let Some(a) = moulted {
            p.age = a;
            p.tally.age_ticks[a as usize] = tick;
        }
        p.rebuild();
        let new = p.mods.clone();
        // Extra health arrives at once, for units and buildings alike.
        for u in self.units.iter_mut().filter(|u| u.owner == owner) {
            let k = u.kind as usize;
            u.hp += (new.units[k].hp - old.units[k].hp).max(0);
        }
        for b in self.blds.iter_mut().filter(|b| b.owner == owner && b.built) {
            let k = b.kind as usize;
            b.hp += (new.blds[k].hp - old.blds[k].hp).max(0);
            if b.kind == BuildingKind::FungusGarden {
                b.food += (new.garden - old.garden).max(0);
            }
        }
        self.events.push(Event::Researched { owner, tech: t });
        if let Some(age) = moulted {
            self.events.push(Event::Moulted { owner, age });
        }
    }

    /// A free spot beside a building, on the side facing `towards`.
    pub(crate) fn doorstep(&self, id: Eid, towards: V2, n: usize) -> V2 {
        let b = self.blds.get(id).unwrap();
        let team = self.team(b.owner);
        let a = b.area();
        let mut spots: Vec<(i64, i32, i32)> = Vec::new();
        for ring in 1..=4 {
            let (x0, y0) = (a.lo.x.floor() - ring, a.lo.y.floor() - ring);
            let (x1, y1) = (a.hi.x.floor() + ring - 1, a.hi.y.floor() + ring - 1);
            for y in y0..=y1 {
                for x in x0..=x1 {
                    if (x == x0 || x == x1 || y == y0 || y == y1) && self.map.passable(x, y, team) {
                        let far = (ring as i64 - 1) << 38;
                        spots.push((V2::tile(x, y).dist_sq(towards) + far, x, y));
                    }
                }
            }
            if spots.len() > n {
                break;
            }
        }
        spots.sort_unstable();
        match spots.get(n % spots.len().max(1)) {
            Some(s) => V2::tile(s.1, s.2),
            None => a.center(),
        }
    }

    fn hatch(&mut self, id: Eid, k: UnitKind) -> Eid {
        let b = self.blds.get(id).unwrap();
        let (owner, rally, c) = (b.owner, b.rally, b.center());
        let front = V2::new(c.x, c.y + Fx::int(b.h as i32));
        let towards = rally.map_or(front, |r| r.0);
        // Rallying onto the building itself means "stay inside".
        let stay = rally.is_some_and(|r| r.1 == id) && self.garrison_room(b, k);
        let at = self.doorstep(id, towards, 0);
        let u = self.spawn_unit(k, owner, at, (at - c).angle());
        self.players[owner as usize].tally.units_made += 1;
        if stay {
            self.blds.get_mut(id).unwrap().garrison.push(u);
            self.units.get_mut(u).unwrap().inside = id;
            return u;
        }
        if let Some((to, target)) = rally {
            let unit = self.units.get(u).unwrap();
            let order = crate::units::smart_order(self, unit, target)
                .or_else(|| {
                    // The thing we rallied to may be gone; its kind is still wanted.
                    if k != UnitKind::Forager || !target.is_node() {
                        return None;
                    }
                    let n = self.find_node(owner, to, 8, |k| k.res().is_some())?;
                    let n = self.nodes.get(n)?;
                    Some(Order::Gather { target: n.id, src: src_of(n.kind), spot: n.center() })
                })
                .unwrap_or(if k.is_military() && k != UnitKind::Luminary {
                    Order::AttackMove { to, via: None, pace: Fx::ZERO }
                } else {
                    Order::Move { to, via: None, pace: Fx::ZERO }
                });
            self.units.get_mut(u).unwrap().orders.push_back(order);
        }
        u
    }

    pub(crate) fn eject_all(&mut self, id: Eid) {
        let Some(b) = self.blds.get_mut(id) else { return };
        let inside = std::mem::take(&mut b.garrison);
        let c = b.center();
        let towards = b.rally.map_or(V2::new(c.x, c.y + Fx::int(8)), |r| r.0);
        for (n, g) in inside.into_iter().enumerate() {
            let at = self.doorstep(id, towards, n);
            if let Some(u) = self.units.get_mut(g) {
                u.inside = Eid::NONE;
                u.pos = at;
                u.prev = at;
                u.home = at;
                u.facing = (at - c).angle();
                u.prev_facing = u.facing;
                u.halt();
                if let Some(o) = u.saved.take() {
                    u.orders.push_back(o);
                }
            }
        }
    }
}
