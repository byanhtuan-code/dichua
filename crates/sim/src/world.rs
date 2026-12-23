//! The world: every entity, and the order in which a tick happens.

use crate::ai::AiState;
use crate::command::Command;
use crate::defs::*;
use crate::fx::{Aabb, Fx, V2};
use crate::map::*;
use crate::path::{Goal, Pather};
use crate::player::*;
use crate::region::Regions;
use crate::rng::Rng;
use crate::slab::{EKind, Eid, Slab};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

/// Time a phase of the tick when built with the `prof` feature.
macro_rules! phase {
    ($w:ident, $i:expr, $e:expr) => {{
        #[cfg(feature = "prof")]
        let t = std::time::Instant::now();
        $e;
        #[cfg(feature = "prof")]
        {
            $w.prof[$i] = t.elapsed().as_secs_f32() * 1000.0;
        }
    }};
}

/// How close melee units must get, shell to shell.
pub const MELEE_REACH: Fx = Fx::milli(200);
/// Ticks a Cicada needs to dig in or out.
pub const DIG_TICKS: u16 = 50;
/// Hold this long and the Monument wins.
pub const MONUMENT_TICKS: u32 = 600 * TICKS_PER_SEC;
pub const HEARTS_TICKS: u32 = 480 * TICKS_PER_SEC;
pub const QUEUE_MAX: usize = 15;

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum Stance {
    Aggressive,
    Defensive,
    StandGround,
    Passive,
}

/// What a body is visibly doing. Drives animation and sound.
#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum Act {
    Idle,
    Walk,
    Attack,
    Gather,
    Build,
    Mend,
    Sway,
    Dig,
    Curl,
}

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Order {
    Move { to: V2, via: Option<(i16, i16)>, pace: Fx },
    AttackMove { to: V2, via: Option<(i16, i16)>, pace: Fx },
    Patrol { a: V2, b: V2 },
    Attack { target: Eid },
    AttackGround { at: V2 },
    Gather { target: Eid, src: GatherSrc, spot: V2 },
    Deliver,
    Build { site: Eid },
    Repair { target: Eid },
    Enter { target: Eid },
    Follow { target: Eid },
    Mend { target: Eid },
    Sway { target: Eid },
    Take { heart: Eid },
    Store { shrine: Eid },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Unit {
    pub id: Eid,
    pub kind: UnitKind,
    pub owner: u8,
    pub pos: V2,
    pub prev: V2,
    pub facing: u16,
    pub prev_facing: u16,
    pub hp: i32,
    pub orders: VecDeque<Order>,
    pub act: Act,
    pub act_arg: u8,
    /// Tick the current action, or the current blow, began.
    pub act_tick: u32,
    pub stance: Stance,
    // Movement
    pub goal: Option<Goal>,
    /// Waypoints, last one first.
    pub path: Vec<V2>,
    pub need_path: bool,
    pub moving: bool,
    pub arrived: bool,
    pub pace: Fx,
    pub stuck: u8,
    pub detours: u8,
    pub repath: u8,
    // Fighting
    pub engaged: Eid,
    pub cd: u16,
    pub windup: u16,
    pub home: V2,
    pub agony: u16,
    pub last_hit: u32,
    pub last_foe: Eid,
    pub kills: u16,
    // Working
    pub load: i32,
    pub load_res: Res,
    pub acc: i32,
    pub returning: bool,
    pub fails: u8,
    pub inside: Eid,
    pub saved: Option<Order>,
    // Kind-specific
    pub still: u16,
    pub hidden: bool,
    pub dig: u16,
    /// Luminary: readiness to sway, 0..=1000.
    pub glow: u16,
    pub channel: u16,
    pub heart: bool,
    /// Aphid: nectar in store.
    pub nectar: i32,
}

impl Unit {
    pub fn radius(&self) -> Fx {
        self.kind.def().radius
    }
    pub fn alive(&self) -> bool {
        self.hp > 0
    }
    pub fn halt(&mut self) {
        self.moving = false;
        self.path.clear();
        self.goal = None;
        self.need_path = false;
        self.arrived = false;
        self.stuck = 0;
        self.detours = 0;
    }
    pub fn set_act(&mut self, a: Act, arg: u8, tick: u32) {
        if self.act != a || self.act_arg != arg {
            self.act = a;
            self.act_arg = arg;
            self.act_tick = tick;
        }
    }
    pub fn is_idle(&self) -> bool {
        self.orders.is_empty() && self.inside.is_none()
    }
}

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Make {
    Unit(UnitKind),
    Tech(Tech),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct QItem {
    pub make: Make,
    pub paid: Cost,
    pub done: u32,
    pub total: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Building {
    pub id: Eid,
    pub kind: BuildingKind,
    pub owner: u8,
    pub x: i16,
    pub y: i16,
    pub w: u8,
    pub h: u8,
    pub rot: bool,
    pub hp: i32,
    pub built: bool,
    /// Construction progress in hundredths of a builder-tick.
    pub progress: u32,
    /// Ground is only occupied once work begins.
    pub started: bool,
    pub builders: u8,
    pub born: u32,
    pub queue: VecDeque<QItem>,
    pub stalled: bool,
    pub rally: Option<(V2, Eid)>,
    pub garrison: Vec<Eid>,
    pub cd: u16,
    pub target: Eid,
    pub food: i32,
    pub worker: Eid,
    pub hearts: u8,
    pub acc: i32,
    pub locked: bool,
    pub open: bool,
    pub last_hit: u32,
}

impl Building {
    pub fn area(&self) -> Aabb {
        Aabb::tiles(self.x as i32, self.y as i32, self.w as i32, self.h as i32)
    }
    pub fn center(&self) -> V2 {
        self.area().center()
    }
    pub fn alive(&self) -> bool {
        self.hp > 0
    }
    pub fn tiles(&self) -> impl Iterator<Item = (i32, i32)> {
        let (x, y, w, h) = (self.x as i32, self.y as i32, self.w as i32, self.h as i32);
        (0..h).flat_map(move |j| (0..w).map(move |i| (x + i, y + j)))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Node {
    pub id: Eid,
    pub kind: NodeKind,
    pub amount: i32,
    pub max: i32,
    pub x: i16,
    pub y: i16,
    pub w: u8,
    pub h: u8,
    pub variant: u8,
    /// Foragers assigned this tick.
    pub crew: u8,
}
impl Node {
    pub fn area(&self) -> Aabb {
        Aabb::tiles(self.x as i32, self.y as i32, self.w as i32, self.h as i32)
    }
    pub fn center(&self) -> V2 {
        self.area().center()
    }
}

/// What a blow carries to its target.
#[derive(Copy, Clone, Debug, Serialize, Deserialize)]
pub struct Blow {
    pub owner: u8,
    pub from: Eid,
    pub kind: Option<UnitKind>,
    pub attack: i32,
    pub dmg: Dmg,
    pub mult: i32,
    pub height: Fx,
}

#[derive(Copy, Clone, Debug, Serialize, Deserialize)]
pub struct Projectile {
    pub shot: Shot,
    pub from: V2,
    pub to: V2,
    /// Launch and landing height above sea level.
    pub h0: Fx,
    pub h1: Fx,
    pub born: u32,
    pub lands: u32,
    pub target: Eid,
    pub blow: Blow,
    pub splash: Fx,
}

/// Things worth showing or hearing. Never read by the simulation.
#[derive(Clone, Debug, PartialEq)]
pub enum Event {
    UnitBorn { id: Eid },
    UnitDied { id: Eid, kind: UnitKind, owner: u8, pos: V2, facing: u16, tier: u8 },
    Placed { id: Eid },
    Built { id: Eid },
    Razed { id: Eid, kind: BuildingKind, owner: u8, x: i16, y: i16, w: u8, h: u8, rot: bool },
    Swing { id: Eid, kind: UnitKind, pos: V2 },
    Fired { shot: Shot, pos: V2 },
    Hit { pos: V2, by: Option<UnitKind>, on_building: bool },
    Landed { shot: Shot, pos: V2, splash: Fx },
    Delivered { owner: u8, res: Res, amount: i32, pos: V2 },
    WorkTick { src: GatherSrc, pos: V2 },
    BuildTick { pos: V2 },
    NodeGone { id: Eid, kind: NodeKind, variant: u8, pos: V2 },
    Researched { owner: u8, tech: Tech },
    Moulted { owner: u8, age: u8 },
    Alarm { owner: u8, pos: V2 },
    Swayed { id: Eid, from: u8, to: u8, pos: V2 },
    HeartTaken { owner: u8, pos: V2 },
    HeartStored { owner: u8, pos: V2 },
    PopCapped { owner: u8 },
    CannotAfford { owner: u8, res: Res },
    BadPlace { owner: u8 },
    Defeated { owner: u8 },
    Victory { team: u8 },
    MonumentBuilt { owner: u8 },
    Tribute { from: u8, to: u8, res: Res, amount: i32 },
    AphidJoined { owner: u8, pos: V2 },
    BellRung { owner: u8, on: bool },
}

#[derive(Clone, Copy)]
pub(crate) struct Body {
    pub idx: u32,
    pub pos: V2,
    pub r: Fx,
    pub mass: i32,
    pub team: u8,
    pub fly: bool,
    pub moving: bool,
}

/// Rebuilt from scratch whenever it is needed; never part of the state.
#[derive(Clone, Default)]
pub(crate) struct Scratch {
    pub bodies: Vec<Body>,
    pub head: Vec<u32>,
    pub next: Vec<u32>,
    pub gw: i32,
    pub gh: i32,
    pub pather: Pather,
    pub regions: Regions,
}

pub(crate) struct Target {
    pub area: Aabb,
    pub center: V2,
    pub radius: Fx,
    pub owner: u8,
    pub class: u32,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct World {
    pub cfg: MatchConfig,
    pub tick: u32,
    pub rng: Rng,
    pub map: Map,
    pub players: Vec<Player>,
    pub wild: Mods,
    pub units: Slab<Unit>,
    pub blds: Slab<Building>,
    pub nodes: Slab<Node>,
    pub shots: Vec<Projectile>,
    /// Resin per 100 of each resource, before the exchange's cut.
    pub market: [i32; 4],
    pub ai: Vec<Option<AiState>>,
    pub hearts_total: i32,
    pub hearts_since: Option<(u8, u32)>,
    pub winner: Option<u8>,
    #[serde(skip)]
    pub events: Vec<Event>,
    #[serde(skip)]
    pub(crate) scratch: Scratch,
    #[cfg(feature = "prof")]
    #[serde(skip)]
    pub prof: [f32; 8],
    /// Who died of what: victim's owner and kind, killer (unit kind, or 100 +
    /// building kind), where and when.
    #[cfg(feature = "prof")]
    #[serde(skip)]
    pub autopsy: Vec<(u8, UnitKind, usize, V2, u32)>,
}

impl World {
    pub fn new(cfg: MatchConfig) -> World {
        let size = cfg.size.clamp(48, 220) as i32;
        let players: Vec<Player> = cfg
            .players
            .iter()
            .take(MAX_PLAYERS)
            .enumerate()
            .map(|(i, s)| Player::new(i as u8, s, cfg.start, cfg.start_age))
            .collect();
        let ai = players
            .iter()
            .map(|p| match p.control {
                Control::Ai(d) => Some(AiState::new(d, cfg.seed, p.id)),
                Control::Human => None,
            })
            .collect();
        let mut w = World {
            tick: 0,
            rng: Rng::new(cfg.seed),
            map: Map::new(size, size),
            players,
            wild: Mods::wild(),
            units: Slab::units(),
            blds: Slab::buildings(),
            nodes: Slab::nodes(),
            shots: Vec::new(),
            market: [100, 100, 0, 130],
            ai,
            hearts_total: 0,
            hearts_since: None,
            winner: None,
            events: Vec::new(),
            scratch: Scratch::default(),
            #[cfg(feature = "prof")]
            prof: [0.0; 8],
            #[cfg(feature = "prof")]
            autopsy: Vec::new(),
            cfg,
        };
        crate::mapgen::generate(&mut w);
        if w.cfg.explored {
            let n = w.players.len();
            w.map.explore_all(n);
        }
        w.count_heads();
        for p in 0..w.players.len() {
            w.look_around(p as u8);
        }
        w.events.clear();
        w
    }

    /// Advance one tick. Commands apply in the order given.
    pub fn step(&mut self, cmds: &[(u8, Command)]) {
        self.events.clear();
        self.tick += 1;
        for (p, c) in cmds {
            self.apply(*p, c);
        }
        phase!(self, 0, {
            self.map_regions();
            self.build_grid()
        });
        phase!(self, 1, crate::ai::think(self));
        phase!(self, 2, {
            self.count_heads();
            self.step_buildings()
        });
        phase!(self, 3, self.step_units());
        phase!(self, 4, self.step_paths());
        phase!(self, 5, self.step_motion());
        phase!(self, 6, {
            self.step_shots();
            self.reap()
        });
        phase!(self, 7, {
            self.step_sight();
            self.step_ground();
            self.check_victory()
        });
    }

    // ------------------------------------------------------------- lookups

    #[inline]
    pub fn team(&self, owner: u8) -> u8 {
        self.players.get(owner as usize).map_or(GAIA, |p| p.team)
    }
    #[inline]
    pub fn hostile(&self, a: u8, b: u8) -> bool {
        self.team(a) != self.team(b)
    }
    /// Players whose eyes `owner` can use.
    pub fn eyes(&self, owner: u8) -> u8 {
        let t = self.team(owner);
        self.players.iter().filter(|p| p.team == t).fold(0, |m, p| m | 1 << p.id)
    }
    #[inline]
    pub fn mods(&self, owner: u8) -> &Mods {
        self.players.get(owner as usize).map_or(&self.wild, |p| &p.mods)
    }
    #[inline]
    pub fn ustats(&self, u: &Unit) -> &UStats {
        &self.mods(u.owner).units[u.kind as usize]
    }
    #[inline]
    pub fn bstats(&self, b: &Building) -> &BStats {
        &self.mods(b.owner).blds[b.kind as usize]
    }
    pub fn build_total(&self, b: &Building) -> u32 {
        self.bstats(b).time * 100
    }
    pub(crate) fn target(&self, id: Eid) -> Option<Target> {
        match id.kind() {
            EKind::Unit => self.units.get(id).filter(|u| u.alive() && u.inside.is_none()).map(|u| {
                Target {
                    area: Aabb::point(u.pos),
                    center: u.pos,
                    radius: u.radius(),
                    owner: u.owner,
                    class: u.kind.def().class,
                }
            }),
            EKind::Building => self.blds.get(id).filter(|b| b.alive()).map(|b| Target {
                area: b.area(),
                center: b.center(),
                radius: Fx::ZERO,
                owner: b.owner,
                class: b.kind.def().class,
            }),
            _ => None,
        }
    }
    /// Whether `owner`'s side can currently see and single out this entity.
    pub fn can_target(&self, owner: u8, id: Eid) -> bool {
        if owner == GAIA {
            return true;
        }
        let mask = self.eyes(owner);
        match id.kind() {
            EKind::Unit => self.units.get(id).is_some_and(|u| {
                !(u.hidden && self.hostile(owner, u.owner))
                    && self.map.visible(u.pos.tx(), u.pos.ty(), mask)
            }),
            EKind::Building => self
                .blds
                .get(id)
                .is_some_and(|b| b.tiles().any(|(x, y)| self.map.explored(x, y, mask))),
            _ => false,
        }
    }
    pub fn owned<'a>(&'a self, owner: u8) -> impl Iterator<Item = &'a Unit> {
        self.units.iter().filter(move |u| u.owner == owner)
    }
    pub fn owned_blds<'a>(&'a self, owner: u8) -> impl Iterator<Item = &'a Building> {
        self.blds.iter().filter(move |b| b.owner == owner)
    }
    pub fn has_building(&self, owner: u8, k: BuildingKind) -> bool {
        self.owned_blds(owner).any(|b| b.kind == k && b.built)
    }

    // ------------------------------------------------------------- regions

    /// Relabel walkable regions if the ground has changed.
    pub(crate) fn map_regions(&mut self) {
        let mut r = std::mem::take(&mut self.scratch.regions);
        r.refresh(&self.map, self.players.iter().map(|p| p.team).chain([GAIA]));
        self.scratch.regions = r;
    }
    /// Could a walker of `owner` get from one point to the other?
    pub fn connected(&self, owner: u8, a: V2, b: V2) -> bool {
        let t = self.team(owner);
        let r = &self.scratch.regions;
        let l = r.near(&self.map, a, t);
        l != 0 && l == r.near(&self.map, b, t)
    }

    // -------------------------------------------------------- spatial grid

    pub(crate) fn build_grid(&mut self) {
        let mut s = std::mem::take(&mut self.scratch);
        s.gw = (self.map.w + 1) / 2;
        s.gh = (self.map.h + 1) / 2;
        s.bodies.clear();
        for i in 0..self.units.cap() {
            let Some(u) = self.units.at(i) else { continue };
            if !u.inside.is_none() || !u.alive() {
                continue;
            }
            let planted = matches!(
                u.act,
                Act::Attack | Act::Gather | Act::Build | Act::Mend | Act::Sway | Act::Curl
            );
            s.bodies.push(Body {
                idx: i as u32,
                pos: u.pos,
                r: u.radius(),
                mass: if u.dig > 0 {
                    60
                } else if planted {
                    8
                } else {
                    2
                },
                team: self.team(u.owner),
                fly: u.kind.is(class::FLYING),
                moving: u.moving,
            });
        }
        s.head.clear();
        s.head.resize((s.gw * s.gh) as usize, u32::MAX);
        s.next.clear();
        s.next.resize(s.bodies.len(), u32::MAX);
        // Back to front, so each cell lists bodies in ascending index order.
        for (k, b) in s.bodies.iter().enumerate().rev() {
            let c = ((b.pos.ty() / 2).clamp(0, s.gh - 1) * s.gw
                + (b.pos.tx() / 2).clamp(0, s.gw - 1)) as usize;
            s.next[k] = s.head[c];
            s.head[c] = k as u32;
        }
        self.scratch = s;
    }

    /// Visit living, ungarrisoned units whose centre is within `r` of `p`.
    pub fn near<'a>(&'a self, p: V2, r: Fx, mut f: impl FnMut(&'a Unit)) {
        let s = &self.scratch;
        if s.head.is_empty() {
            return;
        }
        let x0 = ((p.x - r).floor() / 2).clamp(0, s.gw - 1);
        let x1 = ((p.x + r).floor() / 2).clamp(0, s.gw - 1);
        let y0 = ((p.y - r).floor() / 2).clamp(0, s.gh - 1);
        let y1 = ((p.y + r).floor() / 2).clamp(0, s.gh - 1);
        for cy in y0..=y1 {
            for cx in x0..=x1 {
                let mut k = s.head[(cy * s.gw + cx) as usize];
                while k != u32::MAX {
                    let b = &s.bodies[k as usize];
                    k = s.next[k as usize];
                    if b.pos.within(p, r) {
                        if let Some(u) = self.units.at(b.idx as usize) {
                            if u.alive() && u.inside.is_none() {
                                f(u);
                            }
                        }
                    }
                }
            }
        }
    }

    // ------------------------------------------------------ making things

    pub fn spawn_unit(&mut self, kind: UnitKind, owner: u8, pos: V2, facing: u16) -> Eid {
        let hp = self.mods(owner).units[kind as usize].hp;
        let tick = self.tick;
        let id = self.units.insert_with(|id| Unit {
            id,
            kind,
            owner,
            pos,
            prev: pos,
            facing,
            prev_facing: facing,
            hp,
            orders: VecDeque::new(),
            act: Act::Idle,
            act_arg: 0,
            act_tick: tick,
            stance: if kind.is(class::WORKER | class::HERD | class::PRIEST) {
                Stance::Passive
            } else {
                Stance::Aggressive
            },
            goal: None,
            path: Vec::new(),
            need_path: false,
            moving: false,
            arrived: false,
            pace: Fx::ZERO,
            stuck: 0,
            detours: 0,
            repath: 0,
            engaged: Eid::NONE,
            cd: 0,
            windup: 0,
            home: pos,
            agony: 0,
            last_hit: 0,
            last_foe: Eid::NONE,
            kills: 0,
            load: 0,
            load_res: Res::Nectar,
            acc: 0,
            returning: false,
            fails: 0,
            inside: Eid::NONE,
            saved: None,
            still: 0,
            hidden: false,
            dig: 0,
            glow: 1000,
            channel: 0,
            heart: false,
            nectar: if kind == UnitKind::Aphid { APHID_NECTAR } else { 0 },
        });
        self.events.push(Event::UnitBorn { id });
        id
    }

    pub fn spawn_node(&mut self, kind: NodeKind, x: i32, y: i32, amount: i32, variant: u8) -> Eid {
        self.spawn_node_sized(kind, x, y, 1, 1, amount, variant)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn spawn_node_sized(
        &mut self,
        kind: NodeKind,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        amount: i32,
        variant: u8,
    ) -> Eid {
        let id = self.nodes.insert_with(|id| Node {
            id,
            kind,
            amount,
            max: amount,
            x: x as i16,
            y: y as i16,
            w: w as u8,
            h: h as u8,
            variant,
            crew: 0,
        });
        for j in 0..h {
            for i in 0..w {
                let k = self.map.at(x + i, y + j);
                self.map.occ[k] = id;
                self.map.block[k] |= if kind.blocks() { BLOCK_NODE } else { RESERVED };
            }
        }
        if kind.blocks() {
            self.map.pass_rev += 1;
        }
        id
    }

    pub(crate) fn remove_node(&mut self, id: Eid) {
        let Some(n) = self.nodes.remove(id) else { return };
        for j in 0..n.h as i32 {
            for i in 0..n.w as i32 {
                let k = self.map.at(n.x as i32 + i, n.y as i32 + j);
                if self.map.occ[k] == id {
                    self.map.occ[k] = Eid::NONE;
                    self.map.block[k] &= !(BLOCK_NODE | RESERVED);
                }
            }
        }
        if n.kind.blocks() {
            self.map.pass_rev += 1;
        }
        self.events.push(Event::NodeGone {
            id,
            kind: n.kind,
            variant: n.variant,
            pos: n.center(),
        });
    }

    /// Drop a loose object on the closest tile with nothing on it.
    pub(crate) fn drop_node(&mut self, kind: NodeKind, p: V2, amount: i32, variant: u8) -> Eid {
        let (cx, cy) = (p.tx(), p.ty());
        for r in 0..12 {
            for dy in -r..=r {
                for dx in -r..=r {
                    if i32::max(i32::abs(dx), i32::abs(dy)) != r {
                        continue;
                    }
                    let (x, y) = (cx + dx, cy + dy);
                    if self.map.inside(x, y)
                        && self.map.block[self.map.at(x, y)] == 0
                        && self.map.occ[self.map.at(x, y)].is_none()
                    {
                        return self.spawn_node(kind, x, y, amount, variant);
                    }
                }
            }
        }
        Eid::NONE
    }

    /// Can this footprint be claimed by `owner`? Units in the way do not matter,
    /// they step aside when work starts.
    pub fn can_place(&self, owner: u8, kind: BuildingKind, x: i32, y: i32, rot: bool) -> bool {
        let (w, h) = kind.footprint(rot);
        let mask = self.eyes(owner);
        for j in 0..h {
            for i in 0..w {
                let (tx, ty) = (x + i, y + j);
                if !self.map.inside(tx, ty) || !self.map.explored(tx, ty, mask) {
                    return false;
                }
                if !self.map.buildable(tx, ty) {
                    // A gate may replace pieces of your own wall.
                    let b = self.blds.get(self.map.occ[self.map.at(tx, ty)]);
                    let own_wall = b.is_some_and(|b| {
                        b.owner == owner && b.kind.is_wall() && !b.kind.is_gate() && b.built
                    });
                    if !(kind.is_gate() && own_wall) {
                        return false;
                    }
                }
            }
        }
        kind.is_wall() || self.map.slope(x, y, w, h) <= 14
    }

    /// Put a building on the map. `built` skips construction.
    pub fn place(&mut self, owner: u8, kind: BuildingKind, x: i32, y: i32, rot: bool, built: bool) -> Eid {
        let (w, h) = kind.footprint(rot);
        // Clear wall segments a gate is replacing.
        for j in 0..h {
            for i in 0..w {
                let o = self.map.occ[self.map.at(x + i, y + j)];
                if o.is_building() {
                    self.unmap_building(o);
                    self.blds.remove(o);
                }
            }
        }
        let st = self.mods(owner).blds[kind as usize].clone();
        let garden = self.mods(owner).garden;
        let tick = self.tick;
        let id = self.blds.insert_with(|id| Building {
            id,
            kind,
            owner,
            x: x as i16,
            y: y as i16,
            w: w as u8,
            h: h as u8,
            rot,
            hp: if built { st.hp } else { (st.hp / 20).max(1) },
            built,
            progress: 0,
            started: false,
            builders: 0,
            born: tick,
            queue: VecDeque::new(),
            stalled: false,
            rally: None,
            garrison: Vec::new(),
            cd: 0,
            target: Eid::NONE,
            food: if kind == BuildingKind::FungusGarden { garden } else { 0 },
            worker: Eid::NONE,
            hearts: 0,
            acc: 0,
            locked: false,
            open: false,
            last_hit: 0,
        });
        for j in 0..h {
            for i in 0..w {
                let k = self.map.at(x + i, y + j);
                self.map.occ[k] = id;
                self.map.block[k] |= RESERVED;
            }
        }
        if !kind.is_wall() && kind != BuildingKind::FungusGarden {
            self.map.flatten(x, y, w, h);
        }
        if built {
            self.occupy(id);
        }
        self.events.push(Event::Placed { id });
        id
    }

    /// Make the ground under a building solid (or a gate).
    pub(crate) fn occupy(&mut self, id: Eid) {
        let Some(b) = self.blds.get_mut(id) else { return };
        if b.started {
            return;
        }
        b.started = true;
        let (kind, owner) = (b.kind, b.owner);
        let tiles: Vec<_> = b.tiles().collect();
        if kind == BuildingKind::FungusGarden {
            return;
        }
        let team = self.team(owner);
        for (x, y) in tiles {
            let k = self.map.at(x, y);
            if kind.is_gate() {
                self.map.block[k] |= BLOCK_GATE;
                self.map.gate[k] = team;
            } else {
                self.map.block[k] |= BLOCK_BUILDING;
            }
        }
        self.map.pass_rev += 1;
    }

    pub(crate) fn set_gate_lock(&mut self, id: Eid, locked: bool) {
        let Some(b) = self.blds.get_mut(id) else { return };
        if !b.kind.is_gate() || b.locked == locked {
            return;
        }
        b.locked = locked;
        let (started, owner) = (b.started, b.owner);
        let tiles: Vec<_> = b.tiles().collect();
        if started {
            // 254 is nobody's team, so a locked gate is a wall to everyone.
            let team = if locked { 254 } else { self.team(owner) };
            for (x, y) in tiles {
                let k = self.map.at(x, y);
                self.map.gate[k] = team;
            }
            self.map.pass_rev += 1;
        }
    }

    pub(crate) fn unmap_building(&mut self, id: Eid) {
        let Some(b) = self.blds.get(id) else { return };
        let tiles: Vec<_> = b.tiles().collect();
        for (x, y) in tiles {
            let k = self.map.at(x, y);
            if self.map.occ[k] == id {
                self.map.occ[k] = Eid::NONE;
                self.map.block[k] &= !(BLOCK_BUILDING | BLOCK_GATE | RESERVED);
            }
        }
        self.map.pass_rev += 1;
    }

    // -------------------------------------------------------- bookkeeping

    pub(crate) fn count_heads(&mut self) {
        let n = self.players.len();
        let mut pop = [0i32; MAX_PLAYERS];
        let mut foragers = [0u32; MAX_PLAYERS];
        for u in self.units.iter() {
            if (u.owner as usize) < n && !u.kind.is(class::HERD) {
                pop[u.owner as usize] += 1;
                foragers[u.owner as usize] += (u.kind == UnitKind::Forager) as u32;
            }
        }
        let mut room = [0i32; MAX_PLAYERS];
        let mut hearts = [0i32; MAX_PLAYERS];
        for b in self.blds.iter() {
            if b.built && (b.owner as usize) < n {
                room[b.owner as usize] += self.bstats(b).pop;
                hearts[b.owner as usize] += b.hearts as i32;
            }
        }
        let cap = self.cfg.pop_cap as i32;
        for (i, p) in self.players.iter_mut().enumerate() {
            p.pop = pop[i];
            p.pop_room = room[i].min(cap);
            p.hearts = hearts[i];
            p.tally.peak_foragers = p.tally.peak_foragers.max(foragers[i]);
            p.tally.peak_army = p.tally.peak_army.max(pop[i] as u32 - foragers[i]);
        }
        if self.tick % (20 * TICKS_PER_SEC) == 1 {
            for (i, p) in self.players.iter_mut().enumerate() {
                let s = p.score();
                p.tally.timeline.push((s, foragers[i] as u16, pop[i] as u16 - foragers[i] as u16));
            }
        }
    }

    pub(crate) fn look_around(&mut self, p: u8) {
        self.map.clear_sight(p);
        let mods = &self.players[p as usize].mods;
        let mut fresh = 0;
        for u in self.units.iter() {
            if u.owner == p && u.inside.is_none() {
                fresh += self.map.reveal(p, u.pos.tx(), u.pos.ty(), mods.units[u.kind as usize].los);
            }
        }
        for b in self.blds.iter() {
            if b.owner == p {
                let los = if b.built { mods.blds[b.kind as usize].los + b.w as i32 / 2 } else { 2 };
                let c = b.center();
                fresh += self.map.reveal(p, c.tx(), c.ty(), los);
            }
        }
        self.players[p as usize].tally.explored += fresh;
    }

    fn step_sight(&mut self) {
        for p in 0..self.players.len() {
            if (self.tick + p as u32) % 5 == 0 && self.players[p].alive {
                self.look_around(p as u8);
            }
        }
        // Orchid mantises fade once they have held still, unless crowded.
        if self.tick % 4 == 0 {
            for i in 0..self.units.cap() {
                let Some(u) = self.units.at(i) else { continue };
                if u.kind != UnitKind::OrchidMantis {
                    continue;
                }
                let hide = u.still > 50 && u.inside.is_none() && {
                    let mut spotted = false;
                    self.near(u.pos, Fx::milli(2500), |o| {
                        spotted |= self.hostile(o.owner, u.owner) && o.kind != UnitKind::Aphid;
                    });
                    !spotted
                };
                self.units.at_mut(i).unwrap().hidden = hide;
            }
        }
    }

    fn step_ground(&mut self) {
        if self.tick % 2 == 0 {
            for u in self.units.iter() {
                if u.kind == UnitKind::Forager && u.moving && u.inside.is_none() {
                    let (x, y) = (u.pos.tx(), u.pos.ty());
                    if self.map.inside(x, y) {
                        let k = self.map.at(x, y);
                        self.map.trail[k] = self.map.trail[k].saturating_add(1);
                    }
                }
            }
        }
        if self.tick % (4 * TICKS_PER_SEC) == 0 {
            for t in self.map.trail.iter_mut() {
                *t = t.saturating_sub(1);
            }
        }
    }

    /// Bury the dead and clear the rubble.
    fn reap(&mut self) {
        for i in 0..self.units.cap() {
            let Some(u) = self.units.at(i) else { continue };
            if u.alive() {
                continue;
            }
            let id = u.id;
            let u = self.units.remove(id).unwrap();
            let tier = self.mods(u.owner).units[u.kind as usize].tier;
            if u.heart {
                self.drop_node(NodeKind::AmberHeart, u.pos, 1, 0);
            }
            if let Some(b) = self.blds.get_mut(u.inside) {
                b.garrison.retain(|g| *g != id);
            }
            if let Some(Order::Gather { target, .. }) = u.orders.front() {
                if let Some(b) = self.blds.get_mut(*target) {
                    if b.worker == id {
                        b.worker = Eid::NONE;
                    }
                }
            }
            let food = match u.kind {
                UnitKind::Woodlouse => 140,
                UnitKind::Hornworm => 340,
                _ => 0,
            };
            if food > 0 {
                self.drop_node(NodeKind::Carcass, u.pos, food, u.kind as u8);
            }
            if let Some(p) = self.players.get_mut(u.owner as usize) {
                if !u.kind.is(class::HERD) {
                    p.tally.units_lost += 1;
                }
            }
            self.events.push(Event::UnitDied {
                id,
                kind: u.kind,
                owner: u.owner,
                pos: u.pos,
                facing: u.facing,
                tier,
            });
        }
        for i in 0..self.blds.cap() {
            let Some(b) = self.blds.at(i) else { continue };
            if b.alive() {
                continue;
            }
            let id = b.id;
            self.eject_all(id);
            self.unmap_building(id);
            let b = self.blds.remove(id).unwrap();
            for _ in 0..b.hearts {
                self.drop_node(NodeKind::AmberHeart, b.center(), 1, 0);
            }
            if let Some(p) = self.players.get_mut(b.owner as usize) {
                p.tally.buildings_lost += 1;
                for q in &b.queue {
                    if let Make::Tech(t) = q.make {
                        p.pending &= !(1 << t as u64);
                    }
                    p.refund(&q.paid);
                }
            }
            self.events.push(Event::Razed {
                id,
                kind: b.kind,
                owner: b.owner,
                x: b.x,
                y: b.y,
                w: b.w,
                h: b.h,
                rot: b.rot,
            });
        }
    }

    pub(crate) fn defeat(&mut self, p: u8) {
        let pl = &mut self.players[p as usize];
        if !pl.alive {
            return;
        }
        pl.alive = false;
        for u in self.units.iter_mut() {
            if u.owner == p {
                if u.kind.is(class::HERD) {
                    u.owner = GAIA;
                    u.orders.clear();
                } else {
                    u.hp = 0;
                }
            }
        }
        for b in self.blds.iter_mut() {
            if b.owner == p {
                b.hp = 0;
            }
        }
        self.events.push(Event::Defeated { owner: p });
    }

    fn check_victory(&mut self) {
        if self.winner.is_some() || self.tick % TICKS_PER_SEC != 0 {
            return;
        }
        for p in 0..self.players.len() as u8 {
            if !self.players[p as usize].alive {
                continue;
            }
            let has_units = self.owned(p).any(|u| !u.kind.is(class::HERD));
            let has_base = self.owned_blds(p).any(|b| b.kind.is_productive() && b.built);
            // Losing the last nest with no Forager to raise another is the end,
            // unless there is still an army in the field.
            if !has_units && !has_base {
                self.defeat(p);
            }
        }
        let mut teams: Vec<u8> = self.players.iter().filter(|p| p.alive).map(|p| p.team).collect();
        teams.sort_unstable();
        teams.dedup();
        let started_with = {
            let mut t: Vec<u8> = self.players.iter().map(|p| p.team).collect();
            t.sort_unstable();
            t.dedup();
            t.len()
        };
        if teams.len() <= 1 && started_with > 1 {
            self.win(teams.first().copied().unwrap_or(GAIA));
            return;
        }
        if !self.cfg.standard_victory {
            return;
        }
        let ready = self.blds.iter().find(|b| {
            b.kind == BuildingKind::AmberMonument
                && b.built
                && self.tick.saturating_sub(b.acc as u32) >= MONUMENT_TICKS
        });
        if let Some(b) = ready {
            let t = self.team(b.owner);
            self.win(t);
            return;
        }
        // One team holding every heart starts a clock.
        let holder = teams.iter().copied().find(|t| {
            self.hearts_total >= 3
                && self.players.iter().filter(|p| p.team == *t).map(|p| p.hearts).sum::<i32>()
                    == self.hearts_total
        });
        match (holder, self.hearts_since) {
            (Some(t), Some((h, since))) if h == t => {
                if self.tick - since >= HEARTS_TICKS {
                    self.win(t);
                }
            }
            (Some(t), _) => self.hearts_since = Some((t, self.tick)),
            (None, _) => self.hearts_since = None,
        }
    }

    fn win(&mut self, team: u8) {
        self.winner = Some(team);
        self.events.push(Event::Victory { team });
    }

    pub(crate) fn alarm(&mut self, owner: u8, pos: V2) {
        let tick = self.tick;
        if let Some(p) = self.players.get_mut(owner as usize) {
            if tick.saturating_sub(p.last_alarm) > 8 * TICKS_PER_SEC || p.last_alarm == 0 {
                self.events.push(Event::Alarm { owner, pos });
            }
            p.last_alarm = tick;
        }
    }

    /// Path nodes expanded during the last tick, for profiling.
    pub fn path_work(&self) -> u32 {
        self.scratch.pather.work
    }

    // --------------------------------------------------------- snapshots

    pub fn save(&self) -> Vec<u8> {
        postcard::to_allocvec(self).expect("world serialises")
    }
    pub fn load(bytes: &[u8]) -> Option<World> {
        postcard::from_bytes(bytes).ok()
    }
    /// Fingerprint of the entire state. Equal hashes mean equal worlds.
    pub fn hash(&self) -> u64 {
        let h = postcard::serialize_with_flavor(self, HashFlavor(0xcbf2_9ce4_8422_2325, 0, 0));
        h.expect("world serialises")
    }
}

/// Feeds serialised bytes straight into a hash, eight at a time.
struct HashFlavor(u64, u64, u32);
impl HashFlavor {
    #[inline]
    fn mix(&mut self) {
        self.0 = (self.0 ^ self.1).wrapping_mul(0x9E37_79B9_7F4A_7C15);
        self.0 ^= self.0 >> 29;
    }
}
impl postcard::ser_flavors::Flavor for HashFlavor {
    type Output = u64;
    #[inline]
    fn try_push(&mut self, b: u8) -> postcard::Result<()> {
        self.1 = self.1 << 8 | b as u64;
        self.2 += 1;
        if self.2 & 7 == 0 {
            self.mix();
        }
        Ok(())
    }
    fn finalize(mut self) -> postcard::Result<u64> {
        self.mix();
        self.1 = self.2 as u64;
        self.mix();
        Ok(self.0)
    }
}
