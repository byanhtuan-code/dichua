//! Blows, projectiles and what they do on arrival.

use crate::defs::*;
use crate::fx::{Fx, V2};
use crate::map::BLOCK_WATER;
use crate::slab::{EKind, Eid};
use crate::world::*;

/// Height difference, in tiles, that counts as holding the high ground.
const HIGH_GROUND: Fx = Fx::milli(400);

impl World {
    /// The moment a blow lands or a shot leaves.
    pub(crate) fn strike(&mut self, u: &mut Unit, id: Eid, t: &Target) {
        let def = u.kind.def();
        if def.shot.is_some() {
            let mut at = t.area.closest(u.pos);
            if id.is_unit() {
                at = t.center;
                if self.mods(u.owner).ballistics {
                    // Aim where the target will be, not where it was.
                    let time = t.center.dist(u.pos) / def.shot_speed;
                    if let Some(o) = self.units.get(id) {
                        let v = o.pos - o.prev;
                        at = V2::new(at.x + v.x * time, at.y + v.y * time);
                    }
                } else if self.rng.chance(12, 100) {
                    at.x += Fx::milli(self.rng.range(-600, 600));
                    at.y += Fx::milli(self.rng.range(-600, 600));
                }
            } else if t.area.hi != t.area.lo {
                // Spread hits over the near face rather than one point.
                let c = t.center;
                at = V2::new(Fx((at.x.0 * 3 + c.x.0) / 4), Fx((at.y.0 * 3 + c.y.0) / 4));
            }
            self.loose(u, at, id);
            return;
        }
        // The target may have slipped away during the wind-up.
        let gap = t.area.dist(u.pos) - t.radius - u.radius();
        if gap > self.ustats(u).range.max(MELEE_REACH) + Fx::milli(500) {
            return;
        }
        let mut blow = self.blow_of(u);
        if u.hidden {
            blow.mult = self.mods(u.owner).ambush * 100;
            u.hidden = false;
        }
        u.still = 0;
        let at = t.area.closest(u.pos);
        self.events.push(Event::Hit { pos: at, by: Some(u.kind), on_building: id.is_building() });
        self.land_blow(&blow, id);
        if def.splash.0 > 0 {
            // Bowl over the neighbours for half.
            let side = Blow { mult: blow.mult / 2, ..blow };
            self.splash(&side, at, def.splash, id, false);
        }
        if self.target(id).is_none() {
            u.kills = u.kills.saturating_add(1);
        }
    }

    pub(crate) fn blow_of(&self, u: &Unit) -> Blow {
        Blow {
            owner: u.owner,
            from: u.id,
            kind: Some(u.kind),
            attack: self.ustats(u).attack,
            dmg: u.kind.def().dmg,
            mult: 100,
            height: self.map.height(u.pos),
        }
    }

    pub(crate) fn loose(&mut self, u: &mut Unit, at: V2, id: Eid) {
        let def = u.kind.def();
        let Some(shot) = def.shot else { return };
        let dist = at.dist(u.pos);
        let time = (dist / def.shot_speed).round().max(1) as u32;
        let from = u.pos + V2::from_angle(u.facing).scale(u.radius());
        let blow = self.blow_of(u);
        self.shots.push(Projectile {
            shot,
            from,
            to: at,
            h0: blow.height + Fx::milli(350),
            h1: self.map.height(at),
            born: self.tick,
            lands: self.tick + time,
            target: id,
            blow,
            splash: def.splash,
        });
        u.still = 0;
        self.events.push(Event::Fired { shot, pos: from });
    }

    pub(crate) fn step_shots(&mut self) {
        let mut i = 0;
        while i < self.shots.len() {
            if self.shots[i].lands > self.tick {
                i += 1;
                continue;
            }
            let s = self.shots.remove(i);
            self.events.push(Event::Landed { shot: s.shot, pos: s.to, splash: s.splash });
            if s.splash.0 > 0 {
                self.splash(&s.blow, s.to, s.splash, Eid::NONE, true);
                continue;
            }
            let direct = match s.target.kind() {
                EKind::Building => self.target(s.target).is_some(),
                EKind::Unit => self
                    .target(s.target)
                    .is_some_and(|t| t.center.within(s.to, t.radius + Fx::milli(330))),
                _ => false,
            };
            let hit = if direct {
                Some(s.target)
            } else {
                // A miss can still find somebody else.
                let mut other: Option<(i64, Eid)> = None;
                self.near(s.to, Fx::milli(420), |o| {
                    if self.hostile(o.owner, s.blow.owner) && o.owner != GAIA {
                        let k = (o.pos.dist_sq(s.to), o.id);
                        if other.is_none_or(|b| k < b) {
                            other = Some(k);
                        }
                    }
                });
                other.map(|o| o.1)
            };
            if let Some(id) = hit {
                self.events.push(Event::Hit {
                    pos: s.to,
                    by: s.blow.kind,
                    on_building: id.is_building(),
                });
                self.land_blow(&s.blow, id);
            }
        }
    }

    /// Hurt every enemy in a disc, less towards the rim.
    fn splash(&mut self, blow: &Blow, at: V2, r: Fx, skip: Eid, buildings: bool) {
        let mut hits: Vec<(Eid, i32)> = Vec::new();
        self.near(at, r + Fx::milli(500), |o| {
            if o.id == skip || !self.hostile(o.owner, blow.owner) {
                return;
            }
            let d = o.pos.dist(at) - o.radius();
            if d <= r {
                hits.push((o.id, if d.0 * 2 <= r.0 { 100 } else { 55 }));
            }
        });
        if buildings {
            for b in self.blds.iter() {
                if b.alive() && self.hostile(b.owner, blow.owner) && b.area().dist(at) <= r / Fx::int(2) {
                    hits.push((b.id, 100));
                }
            }
        }
        for (id, pct) in hits {
            let b = Blow { mult: blow.mult * pct / 100, ..*blow };
            self.land_blow(&b, id);
        }
    }

    /// Damage one target and let it react.
    pub(crate) fn land_blow(&mut self, blow: &Blow, id: Eid) {
        let Some(t) = self.target(id) else { return };
        let armor = match id.kind() {
            EKind::Unit => {
                let u = self.units.get(id).unwrap();
                let mut a = self.ustats(u).armor;
                if u.act == Act::Curl {
                    a = [a[0] + 2, a[1] + 6];
                }
                a
            }
            _ => self.bstats(self.blds.get(id).unwrap()).armor,
        };
        let mut n = match blow.dmg {
            Dmg::Melee => blow.attack - armor[0],
            Dmg::Pierce => blow.attack - armor[1],
            Dmg::Siege => blow.attack,
        }
        .max(0);
        if let Some(k) = blow.kind {
            for (mask, extra) in &self.mods(blow.owner).units[k as usize].bonus {
                if t.class & mask != 0 {
                    n += extra;
                }
            }
            if k == UnitKind::Cicada && id.is_unit() {
                // The song is tuned to walls. Flesh mostly finds it unpleasant.
                n /= 5;
            }
        }
        n = n * blow.mult / 100;
        let above = blow.height - self.map.height(t.center);
        if above > HIGH_GROUND {
            n = n * 5 / 4;
        } else if above < -HIGH_GROUND {
            n = n * 4 / 5;
        }
        let n = n.max(1);
        let tick = self.tick;
        let agony = (blow.kind == Some(UnitKind::BulletAnt)).then(|| self.mods(blow.owner).agony_ticks);
        let (dead, value) = match id.kind() {
            EKind::Unit => {
                let u = self.units.get_mut(id).unwrap();
                u.hp -= n;
                u.last_hit = tick;
                u.last_foe = blow.from;
                if let Some(a) = agony {
                    u.agony = u.agony.max(a);
                }
                (u.hp <= 0, u.kind.def().cost.iter().sum::<i32>())
            }
            _ => {
                let b = self.blds.get_mut(id).unwrap();
                b.hp -= n;
                b.last_hit = tick;
                (b.hp <= 0, b.kind.def().cost.iter().sum::<i32>())
            }
        };
        if self.hostile(blow.owner, t.owner) && t.owner != GAIA {
            self.alarm(t.owner, t.center);
        }
        if dead {
            #[cfg(feature = "prof")]
            if let Some(u) = self.units.get(id) {
                let by = match (blow.kind, self.blds.get(blow.from)) {
                    (Some(k), _) => k as usize,
                    (_, Some(b)) => 100 + b.kind as usize,
                    _ => 199,
                };
                self.autopsy.push((u.owner, u.kind, by, u.pos, self.tick));
            }
            if let Some(p) = self.players.get_mut(blow.owner as usize) {
                if id.is_unit() {
                    if t.owner != GAIA {
                        p.tally.kills += 1;
                        p.tally.kill_value += value;
                    }
                } else {
                    p.tally.razed += 1;
                    p.tally.raze_value += value;
                }
            }
            return;
        }
        if id.is_unit() && blow.from.is_unit() {
            self.react(id, blow.from);
        }
    }

    /// Idle fighters answer back, and call the friends standing next to them.
    fn react(&mut self, id: Eid, foe: Eid) {
        let Some(u) = self.units.get(id) else { return };
        let (pos, owner, kind) = (u.pos, u.owner, u.kind);
        let fights = |u: &Unit| {
            u.orders.is_empty()
                && u.engaged.is_none()
                && u.kind.def().attack > 0
                && !matches!(u.stance, Stance::Passive | Stance::StandGround)
        };
        if kind == UnitKind::Hornworm {
            let u = self.units.get_mut(id).unwrap();
            if u.engaged.is_none() {
                u.engaged = foe;
                u.orders.clear();
            }
            return;
        }
        if owner == GAIA || kind == UnitKind::Roller {
            return;
        }
        let mut wake: Vec<Eid> = Vec::new();
        if fights(u) {
            wake.push(id);
        }
        self.near(pos, Fx::int(5), |o| {
            if o.owner == owner && o.id != id && fights(o) && o.kind != UnitKind::Roller {
                wake.push(o.id);
            }
        });
        for w in wake {
            self.units.get_mut(w).unwrap().engaged = foe;
        }
    }

    // ------------------------------------------------- towers and mounds

    pub(crate) fn building_shoots(&mut self, i: usize) {
        let Some(b) = self.blds.at(i) else { return };
        let st = self.bstats(b);
        if st.attack == 0 || !b.built {
            return;
        }
        if b.cd > 0 {
            self.blds.at_mut(i).unwrap().cd -= 1;
            return;
        }
        let (who, most) = b.kind.gunners();
        let helpers = b
            .garrison
            .iter()
            .filter(|g| self.units.get(**g).is_some_and(|u| u.kind.is(who)))
            .count() as i32;
        let arrows = st.arrows + helpers.min(most);
        if arrows == 0 {
            return;
        }
        let (range, attack, reload) = (st.range, st.attack, b.kind.def().reload);
        let (area, center, owner, id) = (b.area(), b.center(), b.owner, b.id);
        let tall = if b.kind.is(class::FORTRESS) {
            Fx::milli(3200)
        } else if b.kind.is(class::TOWER) {
            Fx::milli(2400)
        } else {
            Fx::milli(1800)
        };
        let mask = self.eyes(owner);
        let mut marks: Vec<(i64, Eid, V2, V2)> = Vec::new();
        self.near(center, range + Fx::int(area.hi.x.floor() - area.lo.x.floor()), |o| {
            let nasty = o.owner != GAIA || o.kind == UnitKind::WolfSpider;
            if !nasty || o.hidden || o.kind == UnitKind::Aphid || !self.hostile(owner, o.owner) {
                return;
            }
            if area.dist(o.pos) > range + o.radius() || !self.map.visible(o.pos.tx(), o.pos.ty(), mask) {
                return;
            }
            let rams = if o.kind == UnitKind::Roller { 6i64 << 32 } else { 0 };
            marks.push((area.dist_sq(o.pos) + rams, o.id, o.pos, o.pos - o.prev));
        });
        if marks.is_empty() {
            return;
        }
        marks.sort_unstable_by_key(|m| (m.0, m.1));
        marks.truncate(3);
        self.blds.at_mut(i).unwrap().cd = reload;
        let height = self.map.height(center);
        let lead = self.mods(owner).ballistics;
        let speed = Fx::milli(8500) / Fx::int(TICKS_PER_SEC as i32);
        for k in 0..arrows {
            let (_, target, pos, vel) = marks[k as usize % marks.len()];
            let from = area.closest(pos);
            let from = V2::new(Fx((from.x.0 + center.x.0) / 2), Fx((from.y.0 + center.y.0) / 2));
            let time = (pos.dist(from) / speed).max(Fx::ONE);
            let mut to = pos;
            if lead {
                to = V2::new(pos.x + vel.x * time, pos.y + vel.y * time);
            } else if self.rng.chance(15, 100) {
                to.x += Fx::milli(self.rng.range(-700, 700));
                to.y += Fx::milli(self.rng.range(-700, 700));
            }
            let born = self.tick + k as u32;
            self.shots.push(Projectile {
                shot: Shot::Thorn,
                from,
                to,
                h0: height + tall,
                h1: self.map.height(to),
                born,
                lands: born + time.round().max(1) as u32,
                target,
                blow: Blow {
                    owner,
                    from: id,
                    kind: None,
                    attack,
                    dmg: Dmg::Pierce,
                    mult: 100,
                    height: height + Fx::HALF,
                },
                splash: Fx::ZERO,
            });
        }
        self.events.push(Event::Fired { shot: Shot::Thorn, pos: center });
    }

    /// Is this tile open water? Used by effects and placement hints.
    pub fn is_water(&self, x: i32, y: i32) -> bool {
        self.map.inside(x, y) && self.map.block[self.map.at(x, y)] & BLOCK_WATER != 0
    }
}
