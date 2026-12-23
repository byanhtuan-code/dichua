//! Players, match configuration and the derived stat tables.

use crate::defs::*;
use crate::fx::Fx;
use serde::{Deserialize, Serialize};

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum Difficulty {
    Gentle,
    Standard,
    Hard,
    Merciless,
}
impl Difficulty {
    pub fn from_u8(v: u8) -> Difficulty {
        [Difficulty::Gentle, Difficulty::Standard, Difficulty::Hard, Difficulty::Merciless]
            [v.min(3) as usize]
    }
}

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Control {
    Human,
    Ai(Difficulty),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlayerSetup {
    pub name: String,
    pub faction: Faction,
    pub color: u8,
    pub team: u8,
    pub control: Control,
}

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum MapKind {
    /// Open loam with scattered grass.
    MeadowFloor,
    /// Dense stands of tall grass cut by a few paths.
    TallGrass,
    /// Many ponds, land between them.
    RainPuddles,
    /// One winding stream with fords.
    DryCreek,
    /// A rich hill in the middle.
    TheStump,
}
pub const MAP_KINDS: [MapKind; 5] = [
    MapKind::MeadowFloor,
    MapKind::TallGrass,
    MapKind::RainPuddles,
    MapKind::DryCreek,
    MapKind::TheStump,
];
impl MapKind {
    pub fn name(self) -> &'static str {
        ["Sàn Đồng Cỏ", "Bãi Cỏ Cao", "Vũng Mưa", "Suối Uốn Lượn", "Gốc Cây Cổ"][self as usize]
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct MatchConfig {
    pub seed: u64,
    pub map: MapKind,
    /// Side length in tiles.
    pub size: u16,
    pub players: Vec<PlayerSetup>,
    pub start: [i32; 4],
    pub start_age: u8,
    pub pop_cap: u16,
    /// Hearts and Monument victories in addition to conquest.
    pub standard_victory: bool,
    /// Terrain starts explored.
    pub explored: bool,
}

impl MatchConfig {
    /// A match between computer players that is the same on every machine,
    /// for comparing builds with each other.
    pub fn trial(seed: u64, map: MapKind, n: usize) -> MatchConfig {
        MatchConfig {
            seed,
            map,
            size: Self::size_for(n),
            players: (0..n)
                .map(|i| PlayerSetup {
                    name: format!("Trial {i}"),
                    faction: Faction::from_index(seed as usize + i),
                    color: i as u8,
                    team: i as u8,
                    control: Control::Ai(Difficulty::Hard),
                })
                .collect(),
            start: Self::START_HIGH,
            start_age: 1,
            pop_cap: 150,
            standard_victory: true,
            explored: false,
        }
    }

    pub fn size_for(players: usize) -> u16 {
        match players {
            0..=2 => 96,
            3 => 112,
            4 => 128,
            _ => 160,
        }
    }
    pub const START_LOW: [i32; 4] = [200, 200, 100, 200];
    pub const START_MED: [i32; 4] = [500, 500, 300, 300];
    pub const START_HIGH: [i32; 4] = [1000, 1000, 800, 800];
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct UStats {
    pub hp: i32,
    pub attack: i32,
    pub armor: [i32; 2],
    pub speed: Fx,
    pub range: Fx,
    pub reload: u16,
    pub los: i32,
    pub tier: u8,
    pub cost: Cost,
    pub train: u32,
    pub bonus: Vec<(u32, i32)>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct BStats {
    pub hp: i32,
    pub armor: [i32; 2],
    pub attack: i32,
    pub arrows: i32,
    pub range: Fx,
    pub los: i32,
    pub time: u32,
    pub cost: Cost,
    pub pop: i32,
}

/// Everything technologies and faction traits change, folded over `defs`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Mods {
    pub units: Vec<UStats>,
    pub blds: Vec<BStats>,
    pub gather: [i32; 4],
    pub carry: i32,
    pub garden: i32,
    pub ballistics: bool,
    pub glow_range: Fx,
    /// Percent speed of glow recovery and of mending and swaying.
    pub glow_recharge: i32,
    pub glow_power: i32,
    pub agony_ticks: u16,
    pub ambush: i32,
    pub moult_cost: i32,
}

impl Mods {
    pub fn wild() -> Mods {
        Mods::build(None, 0, 0)
    }

    pub fn build(faction: Option<Faction>, techs: u64, age: u8) -> Mods {
        let mut m = Mods {
            units: ALL_UNITS
                .iter()
                .map(|k| {
                    let d = k.def();
                    UStats {
                        hp: d.hp,
                        attack: d.attack,
                        armor: d.armor,
                        speed: d.speed,
                        range: d.range,
                        reload: d.reload,
                        los: d.los,
                        tier: 0,
                        cost: d.cost,
                        train: d.train,
                        bonus: d.bonus.to_vec(),
                    }
                })
                .collect(),
            blds: ALL_BUILDINGS
                .iter()
                .map(|k| {
                    let d = k.def();
                    BStats {
                        hp: d.hp,
                        armor: d.armor,
                        attack: d.attack,
                        arrows: d.arrows,
                        range: d.range,
                        los: d.los,
                        time: d.time,
                        cost: d.cost,
                        pop: d.pop,
                    }
                })
                .collect(),
            gather: [100; 4],
            carry: BASE_CARRY,
            garden: GARDEN_NECTAR,
            ballistics: false,
            glow_range: UnitKind::Luminary.def().range,
            glow_recharge: 100,
            glow_power: 100,
            agony_ticks: 5 * TICKS_PER_SEC as u16,
            ambush: 2,
            moult_cost: 100,
        };
        for t in ALL_TECHS {
            if techs >> (t as u64) & 1 == 1 {
                for e in t.def().fx {
                    m.apply(e);
                }
            }
        }
        // A little toughness comes with age, whatever was researched.
        for k in ALL_BUILDINGS {
            if !k.is_wall() && k != BuildingKind::FungusGarden {
                let b = &mut m.blds[k as usize];
                b.hp += b.hp * 10 * age as i32 / 100;
            }
        }
        match faction {
            Some(Faction::Formic) => {
                m.carry += 2;
                for k in [UnitKind::Biter, UnitKind::Pincer] {
                    discount(&mut m.units[k as usize].cost, 95);
                }
                m.blds[BuildingKind::BroodCell as usize].pop = 10;
            }
            Some(Faction::Elytran) => {
                if age >= 1 {
                    m.apply(&Fxn::Armor(class::BEETLE, 1, 0));
                }
                m.units[UnitKind::StagKnight as usize].cost[2] =
                    m.units[UnitKind::StagKnight as usize].cost[2] * 85 / 100;
                m.apply(&Fxn::BldHpPct(class::WALL | class::TOWER | class::FORTRESS, 20));
                m.gather[Res::Grit as usize] += 15;
                for b in m.blds.iter_mut() {
                    b.cost[1] = b.cost[1] * 88 / 100;
                }
            }
            Some(Faction::Vespine) => {
                m.apply(&Fxn::ReloadPct(class::RANGED, -15));
                for k in [UnitKind::Courser, UnitKind::Hornet] {
                    m.units[k as usize].speed = m.units[k as usize].speed.pct(110);
                }
                m.gather[Res::Fibre as usize] += 15;
                for k in ALL_BUILDINGS {
                    if k.def().page == 1 && !k.is_wall() {
                        m.blds[k as usize].time = m.blds[k as usize].time * 75 / 100;
                    }
                }
            }
            Some(Faction::Mantid) => {
                for u in m.units.iter_mut() {
                    u.los += 2;
                }
                if age >= 1 {
                    m.apply(&Fxn::Attack(class::INFANTRY, 1));
                }
                m.glow_power += 25;
                m.moult_cost = 90;
            }
            None => {}
        }
        m
    }

    fn apply(&mut self, e: &Fxn) {
        let units = |mask: u32| {
            ALL_UNITS.iter().filter(move |k| k.is(mask)).map(|k| *k as usize)
        };
        let blds = |mask: u32| {
            ALL_BUILDINGS.iter().filter(move |k| k.is(mask)).map(|k| *k as usize)
        };
        match *e {
            Fxn::Age(_) => {}
            Fxn::Attack(mask, n) => units(mask).for_each(|i| {
                if self.units[i].attack > 0 {
                    self.units[i].attack += n
                }
            }),
            Fxn::Armor(mask, a, b) => units(mask).for_each(|i| {
                self.units[i].armor[0] += a;
                self.units[i].armor[1] += b;
            }),
            Fxn::Hp(mask, n) => units(mask).for_each(|i| self.units[i].hp += n),
            Fxn::HpPct(mask, p) => {
                units(mask).for_each(|i| self.units[i].hp += self.units[i].hp * p / 100)
            }
            Fxn::SpeedPct(mask, p) => {
                units(mask).for_each(|i| self.units[i].speed = self.units[i].speed.pct(100 + p))
            }
            Fxn::Range(mask, milli) => {
                units(mask).for_each(|i| self.units[i].range += Fx::milli(milli))
            }
            Fxn::ReloadPct(mask, p) => units(mask).for_each(|i| {
                self.units[i].reload = (self.units[i].reload as i32 * (100 + p) / 100) as u16
            }),
            Fxn::Los(mask, n) => {
                if mask & class::BUILDING != 0 {
                    blds(mask).for_each(|i| self.blds[i].los += n)
                } else {
                    units(mask).for_each(|i| self.units[i].los += n)
                }
            }
            Fxn::Bonus(mask, vs, n) => units(mask).for_each(|i| {
                match self.units[i].bonus.iter_mut().find(|b| b.0 == vs) {
                    Some(b) => b.1 += n,
                    None => self.units[i].bonus.push((vs, n)),
                }
            }),
            Fxn::Line(k, hp, atk, a, b) => {
                let u = &mut self.units[k as usize];
                u.tier += 1;
                u.hp += hp;
                u.attack += atk;
                u.armor[0] += a;
                u.armor[1] += b;
            }
            Fxn::GatherPct(r, p) => self.gather[r as usize] += p,
            Fxn::Carry(n) => self.carry += n,
            Fxn::Garden(n) => self.garden += n,
            Fxn::BldHpPct(mask, p) => {
                blds(mask).for_each(|i| self.blds[i].hp += self.blds[i].hp * p / 100)
            }
            Fxn::BldArmor(mask, a, b) => blds(mask).for_each(|i| {
                self.blds[i].armor[0] += a;
                self.blds[i].armor[1] += b;
            }),
            Fxn::BldAttack(mask, n) => blds(mask).for_each(|i| {
                if self.blds[i].attack > 0 {
                    self.blds[i].attack += n
                }
            }),
            Fxn::BldArrows(mask, n) => blds(mask).for_each(|i| self.blds[i].arrows += n),
            Fxn::BldRange(mask, milli) => blds(mask).for_each(|i| {
                if self.blds[i].attack > 0 {
                    self.blds[i].range += Fx::milli(milli)
                }
            }),
            Fxn::TrainPct(at, p) => {
                for k in ALL_UNITS.iter().filter(|k| k.def().at == Some(at)) {
                    let u = &mut self.units[*k as usize];
                    u.train = (u.train as i32 * (100 + p) / 100) as u32;
                }
            }
            Fxn::Ballistics => self.ballistics = true,
            Fxn::GlowRange(milli) => self.glow_range += Fx::milli(milli),
            Fxn::GlowRecharge(p) => self.glow_recharge += p,
            Fxn::AgonyUp => self.agony_ticks *= 2,
            Fxn::AmbushUp => self.ambush = 3,
        }
    }
}

fn discount(cost: &mut Cost, pct: i32) {
    for c in cost.iter_mut() {
        *c = *c * pct / 100;
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tally {
    pub gathered: [i32; 4],
    pub units_made: u32,
    pub units_lost: u32,
    pub kills: u32,
    pub kill_value: i32,
    pub buildings_made: u32,
    pub buildings_lost: u32,
    pub razed: u32,
    pub raze_value: i32,
    pub techs: u32,
    pub swayed: u32,
    pub hearts: u32,
    pub explored: u32,
    pub tribute: i32,
    pub age_ticks: [u32; 4],
    pub peak_foragers: u32,
    pub peak_army: u32,
    /// Score, foragers and army, sampled every 20 seconds for the end screen.
    pub timeline: Vec<(u32, u16, u16)>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Player {
    pub id: u8,
    pub name: String,
    pub faction: Faction,
    pub color: u8,
    pub team: u8,
    pub control: Control,
    pub alive: bool,
    pub res: [i32; 4],
    pub age: u8,
    pub techs: u64,
    pub pending: u64,
    pub pop: i32,
    /// Units still in the egg count towards the limit once started.
    pub pop_room: i32,
    pub hearts: i32,
    pub bell: bool,
    pub start: (i16, i16),
    pub mods: Mods,
    pub tally: Tally,
    pub last_alarm: u32,
}

impl Player {
    pub fn new(id: u8, s: &PlayerSetup, start: [i32; 4], age: u8) -> Player {
        let mut techs = 0u64;
        for (i, t) in [Tech::MoultNymph, Tech::MoultChrysalid, Tech::MoultImago].iter().enumerate()
        {
            if (i as u8) < age {
                techs |= 1 << (*t as u64);
            }
        }
        Player {
            id,
            name: s.name.clone(),
            faction: s.faction,
            color: s.color,
            team: s.team,
            control: s.control,
            alive: true,
            res: start,
            age,
            techs,
            pending: 0,
            pop: 0,
            pop_room: 0,
            hearts: 0,
            bell: false,
            start: (0, 0),
            mods: Mods::build(Some(s.faction), techs, age),
            tally: Tally::default(),
            last_alarm: 0,
        }
    }
    pub fn has(&self, t: Tech) -> bool {
        self.techs >> (t as u64) & 1 == 1
    }
    pub fn is_pending(&self, t: Tech) -> bool {
        self.pending >> (t as u64) & 1 == 1
    }
    pub fn rebuild(&mut self) {
        self.mods = Mods::build(Some(self.faction), self.techs, self.age);
    }
    pub fn tech_cost(&self, t: Tech) -> Cost {
        let mut cost = t.def().cost;
        if t.is_moult() {
            discount(&mut cost, self.mods.moult_cost);
        }
        cost
    }
    pub fn pay(&mut self, cost: &Cost) -> bool {
        if !can_afford(&self.res, cost) {
            return false;
        }
        for i in 0..4 {
            self.res[i] -= cost[i];
        }
        true
    }
    pub fn refund(&mut self, cost: &Cost) {
        for i in 0..4 {
            self.res[i] += cost[i];
        }
    }
    pub fn score(&self) -> u32 {
        let t = &self.tally;
        let eco: i32 = t.gathered.iter().sum::<i32>() / 10;
        let mil = (t.kill_value + t.raze_value) / 5;
        let tech = t.techs as i32 * 25 + self.age as i32 * 200;
        (eco + mil + tech + t.explored as i32 / 20 + t.hearts as i32 * 100).max(0) as u32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrades_stack() {
        let base = Mods::build(Some(Faction::Vespine), 0, 2);
        let mask = |ts: &[Tech]| ts.iter().fold(0u64, |m, t| m | 1 << (*t as u64));
        let up = Mods::build(
            Some(Faction::Vespine),
            mask(&[Tech::MandibleGuard, Tech::DreadMandible, Tech::HonedChitin]),
            2,
        );
        let i = UnitKind::Biter as usize;
        assert_eq!(up.units[i].tier, 2);
        assert_eq!(up.units[i].attack, base.units[i].attack + 3 + 4 + 1);
        assert_eq!(up.units[i].hp, base.units[i].hp + 28);
    }

    #[test]
    fn faction_traits_apply() {
        let f = Mods::build(Some(Faction::Formic), 0, 0);
        assert_eq!(f.carry, BASE_CARRY + 2);
        assert!(f.units[UnitKind::Biter as usize].cost[0] < UnitKind::Biter.def().cost[0]);
        let e0 = Mods::build(Some(Faction::Elytran), 0, 0);
        let e1 = Mods::build(Some(Faction::Elytran), 0, 1);
        let i = UnitKind::StagKnight as usize;
        assert_eq!(e1.units[i].armor[0], e0.units[i].armor[0] + 1);
    }
}
