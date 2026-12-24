//! Turns the state of the world into things to draw and hear.

use crate::cast::{linear, Cast, Roles, COLORS};
use crate::heights::hash;
use crate::particles::{self as fx, Particles};
use crate::render::*;
use glam::{Quat, Vec2, Vec3};
use instar_sim::defs::*;
use instar_sim::fx::V2;
use instar_sim::map::WATER_LEVEL;
use instar_sim::mapgen::STUMP;
use instar_sim::slab::Eid;
use instar_sim::world::*;
use std::collections::HashMap;

pub const WATER: f32 = WATER_LEVEL as f32 / 16.0;
const WILD: [f32; 3] = [0.30, 0.24, 0.16];

pub fn v2(p: V2) -> Vec2 {
    Vec2::new(p.x.f32(), p.y.f32())
}

pub struct Ctx<'a> {
    pub w: &'a World,
    pub r: &'a Renderer,
    pub v: &'a View,
    /// Whose eyes we see through; GAIA sees everything.
    pub me: u8,
    /// Share of the way from the last tick to the next.
    pub alpha: f32,
    pub time: f32,
    /// Game time since the last frame, zero while paused.
    pub dt: f32,
    pub zoom: f32,
    pub no_spiders: bool,
}
impl Ctx<'_> {
    fn eyes(&self) -> u8 {
        if self.me == GAIA { 0xff } else { self.w.eyes(self.me) }
    }
    pub fn sees(&self, x: i32, y: i32) -> bool {
        self.me == GAIA || self.w.map.visible(x, y, self.eyes())
    }
    fn knows(&self, x: i32, y: i32) -> bool {
        self.me == GAIA || self.w.map.explored(x, y, self.eyes())
    }
    fn ours(&self, owner: u8) -> bool {
        self.me == GAIA || (owner != GAIA && self.w.team(owner) == self.w.team(self.me))
    }
    fn now(&self) -> f32 {
        self.w.tick as f32 - 1.0 + self.alpha
    }
    pub fn ground(&self, x: f32, z: f32) -> f32 {
        self.r.land.as_ref().map_or(0.0, |l| l.heights.at(x, z))
    }
    pub fn surface(&self, x: f32, z: f32) -> f32 {
        self.ground(x, z).max(WATER)
    }
}

/// How one unit has been moving; carries poses across frames.
struct Look {
    clip: u16,
    now: [u32; 2],
    lerp: f32,
    was: [u32; 2],
    was_lerp: f32,
    mix: f32,
    walk: f32,
    at: Vec2,
    speed: f32,
    up: Vec3,
    hp: i32,
    flash: f32,
    age: f32,
    last: u32,
    step: f32,
    turn: f32,
    dig: u16,
    /// Where its shots leave the body, while it attacks.
    mouth: Option<Vec3>,
}

struct BLook {
    hp: i32,
    flash: f32,
    open: f32,
    shown: f32,
    puff: f32,
    last: u32,
    born: f32,
}

/// A building as it was when last in sight.
#[derive(Clone)]
struct Seen {
    kind: BuildingKind,
    owner: u8,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    rot: bool,
    built: bool,
    started: bool,
    done: f32,
    arms: u32,
    age: u8,
    health: f32,
    stage: u32,
    hearts: u8,
}

struct Corpse {
    model: ModelId,
    at: Vec3,
    rot: Quat,
    tint: [f32; 4],
    mask: u32,
    age: f32,
    seed: u32,
    scale: f32,
}
struct Ruin {
    model: ModelId,
    rubble: Option<ModelId>,
    at: Vec3,
    turn: f32,
    size: f32,
    tint: [f32; 4],
    soil: f32,
    mask: u32,
    age: f32,
}
struct Falling {
    model: ModelId,
    stump: Option<ModelId>,
    at: Vec3,
    turn: f32,
    scale: f32,
    lean: f32,
    age: f32,
}
struct Stain {
    decal: Decal,
    age: f32,
    life: f32,
    alpha: f32,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Shape {
    Ball { r: f32 },
    Post { r: f32, h: f32 },
    Box { w: f32, d: f32, h: f32 },
}
#[derive(Clone, Copy, Debug)]
pub struct Pick {
    pub id: Eid,
    /// Balls: centre. Posts and boxes: middle of the foot.
    pub at: Vec3,
    pub shape: Shape,
}

/// Something to hear; `at` None means it belongs to the interface.
pub struct Cue {
    pub key: &'static str,
    pub at: Option<Vec2>,
    pub gain: f32,
}

pub struct OrderMark {
    pub at: Vec2,
    pub age: f32,
    pub color: [f32; 3],
}

/// Placement preview, drawn by the renderer in green or red.
pub struct Ghost {
    pub kind: BuildingKind,
    pub x: i32,
    pub y: i32,
    pub rot: bool,
    pub ok: bool,
}

#[derive(Default)]
pub struct Overlay {
    pub selected: Vec<Eid>,
    pub hover: Eid,
    pub ghosts: Vec<Ghost>,
    pub bars_for_all: bool,
    /// Nothing but the picture: no health bars at all.
    pub plain: bool,
    /// Attack-ground aim: centre and splash radius.
    pub aim: Option<(Vec2, f32)>,
}

pub struct Scene {
    pub cast: Cast,
    pub lists: Lists,
    pub parts: Particles,
    pub picks: Vec<Pick>,
    pub cues: Vec<Cue>,
    pub marks: Vec<OrderMark>,
    pub leaves: Vec<Decal>,
    looks: HashMap<Eid, Look>,
    blds: HashMap<Eid, BLook>,
    seen: HashMap<Eid, Seen>,
    corpses: Vec<Corpse>,
    ruins: Vec<Ruin>,
    falling: Vec<Falling>,
    /// Which way felled stalks go, if the director has a say.
    #[cfg(feature = "film")]
    pub lean: Option<f32>,
    stains: Vec<Stain>,
    /// Facing and moment of death of animals that left a carcass.
    fallen: Vec<(Vec2, u16, u32)>,
    fog: Vec<[f32; 2]>,
    fog_px: Vec<u8>,
    wet: Vec<u8>,
    elev: Vec<u8>,
    elev_rev: u32,
    covered: Vec<bool>,
    walls: HashMap<(i32, i32), u8>,
    walls_rev: u32,
    /// Where each shot in the air was seen to start, by shooter and tick.
    starts: HashMap<(Eid, u32), Vec3>,
    frame: u32,
    pub fireflies: bool,
    /// How much is burning near the middle of the picture, 0 to 1.
    pub blaze: f32,
}

fn frames(r: &Renderer, m: ModelId, clip: u16, phase: f32) -> ([u32; 2], f32) {
    let Some(c) = r.models[m as usize].clips.get(clip as usize) else { return ([0, 0], 0.0) };
    if c.looped {
        let x = phase.rem_euclid(1.0) * c.frames as f32;
        let a = (x as u32).min(c.frames - 1);
        ([c.first + a, c.first + (a + 1) % c.frames], x - a as f32)
    } else {
        let x = phase.clamp(0.0, 1.0) * (c.frames - 1) as f32;
        let a = (x as u32).min(c.frames - 1);
        ([c.first + a, c.first + (a + 1).min(c.frames - 1)], x - a as f32)
    }
}

fn yaw(facing: f32) -> Quat {
    Quat::from_rotation_y(-facing / 65536.0 * std::f32::consts::TAU)
}

/// The smallest insects are drawn above their true size, to be told apart.
fn larger(k: UnitKind) -> f32 {
    match k {
        UnitKind::Forager => 1.18,
        UnitKind::Biter | UnitKind::Spitter | UnitKind::Nasute => 1.25,
        UnitKind::Pincer | UnitKind::BulletAnt => 1.2,
        UnitKind::Aphid => 1.1,
        _ => 1.0,
    }
}

/// Quarter turn for gates that run north to south.
fn bturn(rot: bool) -> f32 {
    if rot { -std::f32::consts::FRAC_PI_2 } else { 0.0 }
}

pub fn tint_of(w: &World, owner: u8) -> [f32; 4] {
    let c = w.players.get(owner as usize).map_or(WILD, |p| linear(COLORS[p.color as usize % 8].1));
    [c[0], c[1], c[2], 0.0]
}

impl Scene {
    pub fn new(cast: Cast) -> Scene {
        Scene {
            cast,
            lists: Lists::default(),
            parts: Particles::new(6000),
            picks: vec![],
            cues: vec![],
            marks: vec![],
            leaves: vec![],
            looks: HashMap::new(),
            blds: HashMap::new(),
            seen: HashMap::new(),
            corpses: vec![],
            ruins: vec![],
            falling: vec![],
            #[cfg(feature = "film")]
            lean: None,
            stains: vec![],
            fallen: vec![],
            fog: vec![],
            fog_px: vec![],
            wet: vec![],
            elev: vec![],
            elev_rev: 0,
            covered: vec![],
            walls: HashMap::new(),
            walls_rev: 0,
            starts: HashMap::new(),
            frame: 0,
            fireflies: false,
            blaze: 0.0,
        }
    }

    /// Forget everything tied to the previous match or snapshot.
    pub fn reset(&mut self, w: &World) {
        let cast = std::mem::take(&mut self.cast);
        let (leaves, fireflies) = (std::mem::take(&mut self.leaves), self.fireflies);
        *self = Scene::new(cast);
        self.leaves = leaves;
        self.fireflies = fireflies;
        let n = (w.map.w * w.map.h) as usize;
        self.fog = vec![[0.0; 2]; n];
        self.fog_px = vec![0; n * 4];
        self.covered = vec![false; n];
        self.elev = w.map.elev.clone();
        self.elev_rev = w.map.elev_rev;
        // How damp the soil is: near water, darker and glossier.
        let wetness = |x: i32, y: i32| {
            let mut best = 9.0f32;
            for j in -3..=3 {
                for i in -3..=3 {
                    if w.map.inside(x + i, y + j) && w.map.ground[w.map.at(x + i, y + j)] as u8 >= 5 {
                        best = best.min(((i * i + j * j) as f32).sqrt());
                    }
                }
            }
            ((1.0 - best / 3.6).max(0.0) * 255.0) as u8
        };
        self.wet = (0..w.map.h).flat_map(|y| (0..w.map.w).map(move |x| (x, y))).map(|(x, y)| wetness(x, y)).collect();
        for (i, &wt) in self.wet.iter().enumerate() { self.fog_px[i * 4 + 3] = wt; }
    }

    // ------------------------------------------------------------ events

    pub fn events(&mut self, c: &Ctx, me: u8) {
        for e in &c.w.events {
            self.event(c, me, e);
        }
    }

    fn cue(&mut self, key: &'static str, at: Option<Vec2>, gain: f32) {
        self.cues.push(Cue { key, at, gain });
    }

    fn event(&mut self, c: &Ctx, me: u8, e: &Event) {
        let w = c.w;
        let vis = |p: V2| c.sees(p.tx(), p.ty());
        let at = |p: V2, up: f32| {
            let q = v2(p);
            Vec3::new(q.x, c.surface(q.x, q.y) + up, q.y)
        };
        let near = |p: V2| c.zoom > 0.08 && c.v.sees(at(p, 0.3), 2.0);
        match e {
            Event::UnitBorn { id } => {
                if let Some(u) = w.units.get(*id) {
                    if u.owner == me && w.tick > 40 {
                        let p = v2(u.pos);
                        self.parts.dust(at(u.pos, 0.1), 3, 0.5, 0.16, fx::DUST, 0.3);
                        self.cue("train_done", Some(p), 0.6);
                    }
                }
            }
            Event::UnitDied { id, kind, owner, pos, facing, tier } => {
                let was = self.looks.remove(id);
                if !vis(*pos) {
                    return;
                }
                let p = at(*pos, 0.0);
                let big = kind.def().radius.f32() > 0.42;
                self.cue(if big { "die_big" } else { "die_small" }, Some(v2(*pos)), 0.8);
                self.parts.splash(p + Vec3::Y * 0.25, if big { 14 } else { 7 }, 1.6, 0.035, fx::BLOOD);
                self.stain(v2(*pos), kind.def().radius.f32() * 1.5, 5.0, [0.10, 0.12, 0.05], 0.5, 40.0, 0.7);
                if matches!(kind, UnitKind::Aphid | UnitKind::Hornworm | UnitKind::WolfSpider | UnitKind::Woodlouse) {
                    self.fallen.push((v2(*pos), *facing, w.tick));
                    if self.fallen.len() > 60 {
                        self.fallen.remove(0);
                    }
                    return;
                }
                let Some(m) = self.unit_model(c, *kind) else { return };
                let up = was.map_or(Vec3::Y, |l| l.up);
                self.corpses.push(Corpse {
                    model: m,
                    at: Vec3::new(p.x, c.ground(p.x, p.z).max(WATER - 0.1), p.z),
                    rot: Quat::from_rotation_arc(Vec3::Y, up) * yaw(*facing as f32),
                    tint: tint_of(w, *owner),
                    mask: tier_bits(*tier),
                    age: 0.0,
                    seed: id.0,
                    scale: larger(*kind),
                });
                if self.corpses.len() > 260 {
                    self.corpses.remove(0);
                }
            }
            Event::Placed { id } => {
                if let Some(b) = w.blds.get(*id) {
                    if b.owner == me {
                        self.cue("place", Some(v2(b.center())), 0.7);
                    }
                }
            }
            Event::Built { id } => {
                if let Some(b) = w.blds.get(*id) {
                    let p = v2(b.center());
                    if c.sees(b.x as i32, b.y as i32) {
                        let r = b.w.max(b.h) as f32 * 0.5;
                        self.parts.dust(Vec3::new(p.x, c.ground(p.x, p.y) + 0.2, p.y), 10, r * 1.4, 0.3 + r * 0.12, fx::DUST, 0.35);
                    }
                    if b.owner == me && !b.kind.is_wall() {
                        self.cue("built", Some(p), 0.8);
                    }
                }
            }
            Event::Razed { id, kind, owner, x, y, w: bw, h: bh, rot } => {
                self.blds.remove(id);
                if !c.sees(*x as i32 + *bw as i32 / 2, *y as i32 + *bh as i32 / 2) && !c.ours(*owner) {
                    return;
                }
                self.seen.remove(id);
                let size = (*bw).max(*bh) as f32;
                let p = Vec2::new(*x as f32 + *bw as f32 * 0.5, *y as f32 + *bh as f32 * 0.5);
                let g = c.ground(p.x, p.y);
                self.cue(if size > 1.5 { "collapse_big" } else { "collapse_small" }, Some(p), 1.0);
                let n = (6.0 + size * 9.0) as usize;
                self.parts.dust(Vec3::new(p.x, g + 0.4, p.y), n, size * 0.9, 0.3 + size * 0.14, fx::DUST, 0.5);
                self.parts.crumbs(Vec3::new(p.x, g + 0.6, p.y), n, 2.2 + size * 0.5, 0.05, fx::EARTH);
                self.stain(p, size * 0.85, 6.0, [0.06, 0.04, 0.03], 0.0, 90.0, 0.75);
                if let Some(m) = self.cast.blds[*kind as usize] {
                    self.ruins.push(Ruin {
                        model: m,
                        rubble: self.cast.rubble[(size as usize).clamp(1, 5) - 1],
                        at: Vec3::new(p.x, g, p.y),
                        turn: bturn(*rot),
                        size,
                        tint: tint_of(w, *owner),
                        soil: soil_of(w, *owner),
                        mask: age_bits(w.players.get(*owner as usize).map_or(0, |p| p.age)),
                        age: 0.0,
                    });
                    if self.ruins.len() > 80 {
                        self.ruins.remove(0);
                    }
                }
            }
            Event::Swing { kind, pos, .. } => {
                if vis(*pos) {
                    let key = match kind {
                        UnitKind::Hornet => "sting",
                        UnitKind::Roller => "ram",
                        k if k.def().shot.is_some() => return,
                        k if k.def().radius.f32() > 0.42 => "clash",
                        _ => "bite",
                    };
                    self.cue(key, Some(v2(*pos)), 0.55);
                }
            }
            Event::Fired { shot, pos } => {
                if !vis(*pos) {
                    return;
                }
                let key = match shot {
                    Shot::Acid => "spit",
                    Shot::Glue => "glue",
                    Shot::Boil => "boil_jet",
                    Shot::Sonic => "sing_blast",
                    Shot::Thorn | Shot::Bolt => "thorn_shot",
                };
                self.cue(key, Some(v2(*pos)), 0.6);
            }
            Event::Hit { pos, by, on_building } => {
                if !vis(*pos) {
                    return;
                }
                if near(*pos) {
                    if *on_building {
                        self.parts.crumbs(at(*pos, 0.4), 3, 1.4, 0.03, fx::EARTH);
                        self.parts.dust(at(*pos, 0.3), 1, 0.4, 0.12, fx::DUST, 0.3);
                    } else {
                        self.parts.splash(at(*pos, 0.3), 2, 1.1, 0.02, fx::BLOOD);
                    }
                }
                if by.is_some_and(|k| k.def().radius.f32() > 0.42) {
                    self.cue("heavy_hit", Some(v2(*pos)), 0.5);
                }
            }
            Event::Landed { shot, pos, splash } => {
                if !vis(*pos) {
                    return;
                }
                let p = at(*pos, 0.08);
                let r = splash.f32();
                match shot {
                    Shot::Acid => {
                        self.cue("acid_hit", Some(v2(*pos)), 0.4);
                        self.parts.splash(p, 4, 1.3, 0.024, fx::ACID);
                        self.stain(v2(*pos), 0.16, 5.0, [0.20, 0.22, 0.05], 0.9, 9.0, 0.6);
                    }
                    Shot::Glue => {
                        self.cue("glue", Some(v2(*pos)), 0.3);
                        self.stain(v2(*pos), 0.22, 5.0, [0.45, 0.36, 0.20], 1.0, 9.0, 0.6);
                    }
                    Shot::Boil => {
                        self.cue("boil_splash", Some(v2(*pos)), 0.9);
                        self.parts.splash(p, 16, 2.6, 0.045, [0.75, 0.62, 0.35]);
                        self.parts.burst(p, 14, r.max(0.6) * 0.9, 0.20, fx::STEAM, 0.34);
                        self.stain(v2(*pos), (r * 0.9).max(0.5), 5.0, [0.09, 0.06, 0.03], 0.8, 26.0, 0.75);
                    }
                    Shot::Sonic => {
                        self.parts.dust(p, 14, (r * 1.8).max(1.0), 0.32, fx::DUST, 0.4);
                        self.parts.crumbs(p, 12, 3.2, 0.045, fx::EARTH);
                        self.marks.push(OrderMark { at: v2(*pos), age: -1.0, color: [0.5, 0.42, 0.3] });
                    }
                    Shot::Thorn | Shot::Bolt => {
                        self.cue("thorn_hit", Some(v2(*pos)), 0.35);
                        self.parts.crumbs(p, 2, 1.0, 0.02, fx::EARTH);
                    }
                }
            }
            Event::Delivered { owner, pos, .. } => {
                if *owner == me {
                    self.cue("deliver", Some(v2(*pos)), 0.3);
                }
            }
            Event::WorkTick { src, pos } => {
                if !vis(*pos) {
                    return;
                }
                let (key, col) = match src {
                    GatherSrc::Fibre => ("chop", [0.36, 0.42, 0.13]),
                    GatherSrc::Grit => ("mine", [0.60, 0.56, 0.48]),
                    GatherSrc::Resin => ("resin", [0.80, 0.42, 0.06]),
                    GatherSrc::Garden => ("dig", [0.72, 0.68, 0.56]),
                    _ => ("sip", [0.80, 0.70, 0.40]),
                };
                self.cue(key, Some(v2(*pos)), 0.35);
                if near(*pos) {
                    match src {
                        GatherSrc::Fibre | GatherSrc::Grit | GatherSrc::Resin => self.parts.crumbs(at(*pos, 0.3), 3, 1.1, 0.022, col),
                        GatherSrc::Garden => {}
                        _ => self.parts.splash(at(*pos, 0.25), 1, 0.6, 0.016, col),
                    }
                }
            }
            Event::BuildTick { pos } => {
                if vis(*pos) {
                    self.cue("build", Some(v2(*pos)), 0.4);
                    if near(*pos) {
                        self.parts.crumbs(at(*pos, 0.35), 2, 0.9, 0.026, fx::EARTH);
                        self.parts.dust(at(*pos, 0.2), 1, 0.3, 0.10, fx::DUST, 0.25);
                    }
                }
            }
            Event::NodeGone { id, kind, variant, pos } => {
                if !vis(*pos) {
                    return;
                }
                let p = v2(*pos);
                let g = c.ground(p.x, p.y);
                match kind {
                    NodeKind::Stalk if !self.cast.stalk.is_empty() => {
                        let (m, turn, scale) = self.stalk_look(*id, *variant);
                        self.falling.push(Falling {
                            model: m,
                            stump: self.cast.stump,
                            at: Vec3::new(p.x, g, p.y),
                            turn,
                            scale,
                            #[cfg(not(feature = "film"))]
                            lean: hash(id.0 as i32, 3, 9) * std::f32::consts::TAU,
                            #[cfg(feature = "film")]
                            lean: self.lean.unwrap_or(hash(id.0 as i32, 3, 9) * std::f32::consts::TAU),
                            age: 0.0,
                        });
                        if self.falling.len() > 400 {
                            self.falling.remove(0);
                        }
                        self.cue("collapse_small", Some(p), 0.35);
                    }
                    NodeKind::ResinBead => self.parts.crumbs(Vec3::new(p.x, g + 0.2, p.y), 8, 1.2, 0.035, [0.80, 0.42, 0.06]),
                    NodeKind::Pebble => self.parts.crumbs(Vec3::new(p.x, g + 0.2, p.y), 8, 1.2, 0.035, [0.60, 0.56, 0.48]),
                    _ => {}
                }
            }
            Event::Researched { owner, .. } => {
                if *owner == me {
                    self.cue("research_done", None, 0.8);
                }
            }
            Event::Moulted { owner, .. } => {
                if *owner == me {
                    self.cue("moult", None, 1.0);
                }
                for b in w.owned_blds(*owner) {
                    if b.kind == BuildingKind::GreatMound && c.sees(b.x as i32 + 1, b.y as i32 + 1) {
                        let p = v2(b.center());
                        self.parts.sparkle(Vec3::new(p.x, c.ground(p.x, p.y) + 0.8, p.y), 60, 1.8, 1.3, 0.07, [1.8, 1.3, 0.5]);
                    }
                }
            }
            Event::Alarm { owner, pos } => {
                if *owner == me {
                    self.cue("alarm", None, 0.8);
                    let _ = pos;
                }
            }
            Event::Swayed { pos, to, from, .. } => {
                if vis(*pos) {
                    self.parts.sparkle(at(*pos, 0.4), 24, 0.6, 0.9, 0.05, fx::GLOW);
                }
                if *to == me || *from == me {
                    self.cue("swayed", Some(v2(*pos)), 0.9);
                }
            }
            Event::HeartTaken { .. } | Event::HeartStored { .. } => self.cue("heart", None, 0.9),
            Event::MonumentBuilt { .. } => self.cue("heart", None, 1.0),
            Event::PopCapped { owner } | Event::CannotAfford { owner, .. } | Event::BadPlace { owner } => {
                if *owner == me {
                    self.cue("error", None, 0.6);
                }
            }
            Event::BellRung { owner, on } => {
                if *owner == me && *on {
                    self.cue("bell", None, 0.9);
                }
            }
            Event::AphidJoined { owner, .. } => {
                if *owner == me {
                    self.cue("ping", None, 0.4);
                }
            }
            Event::Tribute { to, from, .. } => {
                if *to == me || *from == me {
                    self.cue("chat", None, 0.7);
                }
            }
            Event::Defeated { .. } | Event::Victory { .. } => {}
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn stain(&mut self, p: Vec2, size: f32, kind: f32, c: [f32; 3], gloss: f32, life: f32, alpha: f32) {
        let r = self.parts.r();
        let decal = Decal { at: [p.x, p.y, size, r * 6.3], color: [c[0], c[1], c[2], alpha], shape: [kind, 0.0, gloss, r * 20.0] };
        self.stains.push(Stain { decal, age: 0.0, life, alpha });
        if self.stains.len() > 220 {
            self.stains.remove(0);
        }
    }

    pub fn mark(&mut self, at: Vec2, color: [f32; 3]) {
        self.marks.push(OrderMark { at, age: 0.0, color });
    }

    // ------------------------------------------------------------ frame

    pub fn build(&mut self, c: &Ctx, o: &Overlay) {
        self.frame += 1;
        self.lists.clear();
        self.lists.plain = o.plain;
        self.picks.clear();
        self.blaze *= 1.0 - (c.dt * 2.0).min(1.0);
        if self.walls_rev != c.w.map.pass_rev || self.frame % 10 == 1 {
            self.walls_rev = c.w.map.pass_rev;
            self.walls.clear();
            for b in c.w.blds.iter().filter(|b| b.kind.is_wall()) {
                for t in b.tiles() {
                    self.walls.insert(t, b.owner);
                }
            }
        }
        self.sight(c);
        for u in c.w.units.iter() {
            if u.inside.is_none() && u.alive() {
                self.unit(c, u, o);
            }
        }
        self.buildings(c, o);
        for n in c.w.nodes.iter() {
            self.node(c, n, o);
        }
        if c.w.shots.is_empty() {
            self.starts.clear();
        } else if !self.starts.is_empty() && (self.starts.len() > c.w.shots.len() + 8 || self.frame % 16 == 0) {
            self.starts.retain(|(from, born), _| c.w.shots.iter().any(|s| s.blow.from == *from && s.born == *born));
        }
        for s in &c.w.shots {
            self.shot(c, s);
        }
        self.remains(c);
        self.ground_marks(c, o);
        for g in &o.ghosts {
            self.ghost(c, g);
        }
        self.weather(c);
        self.parts.step(c.dt, c.r.land.as_ref().map(|l| &l.heights));
        self.parts.fill(c.v, &mut self.lists.motes);
        if self.frame % 256 == 0 {
            let f = self.frame;
            self.looks.retain(|_, l| f - l.last < 600);
            self.blds.retain(|_, l| f - l.last < 600);
        }
    }

    /// Ease the fog towards what the simulation says and upload it.
    fn sight(&mut self, c: &Ctx) {
        if self.frame > 2 && self.frame % 2 != 0 {
            return;
        }
        let k = 1.0 - (-c.dt.max(0.016) * 10.0).exp();
        let (eyes, all) = (c.eyes() as u16, c.me == GAIA);
        let mut dirty = self.frame <= 2;
        for (i, f) in self.fog.iter_mut().enumerate() {
            let bits = c.w.map.fog[i];
            let see = (all || bits & eyes != 0) as u8 as f32;
            let know = (all || (bits >> 8) & eyes != 0) as u8 as f32;
            f[0] += (see - f[0]) * k;
            f[1] += (know - f[1]) * k;
            let o = i * 4;
            let r = (f[0] * 255.0 + 0.5) as u8;
            let g = (f[1] * 255.0 + 0.5) as u8;
            let b = c.w.map.trail[i];
            if self.fog_px[o] != r || self.fog_px[o + 1] != g || self.fog_px[o + 2] != b {
                self.fog_px[o] = r;
                self.fog_px[o + 1] = g;
                self.fog_px[o + 2] = b;
                self.fog_px[o + 3] = self.wet[i];
                dirty = true;
            }
        }
        if dirty {
            c.r.update_sight(&self.fog_px);
        }
    }

    /// True once per change of the ground's shape: the rectangle that moved.
    pub fn reshaped(&mut self, w: &World) -> Option<(i32, i32, i32, i32)> {
        if w.map.elev_rev == self.elev_rev {
            return None;
        }
        self.elev_rev = w.map.elev_rev;
        let (mut x0, mut y0, mut x1, mut y1) = (i32::MAX, i32::MAX, -1, -1);
        let row = w.map.w + 1;
        for (i, (a, b)) in self.elev.iter_mut().zip(&w.map.elev).enumerate() {
            if a != b {
                *a = *b;
                let (x, y) = (i as i32 % row, i as i32 / row);
                (x0, y0, x1, y1) = (x0.min(x), y0.min(y), x1.max(x), y1.max(y));
            }
        }
        (x1 >= 0).then_some((x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2))
    }

    /// Fresh litter lies everywhere, also under buildings.
    pub fn uncover(&mut self) {
        self.covered.iter_mut().for_each(|c| *c = false);
    }

    /// Tiles whose litter appeared or vanished under buildings.
    pub fn cleared(&mut self, w: &World) -> Vec<(usize, bool)> {
        let mut now = vec![false; self.covered.len()];
        for b in w.blds.iter().filter(|b| b.started || b.built) {
            for (x, y) in b.tiles() {
                if w.map.inside(x, y) {
                    now[w.map.at(x, y)] = true;
                }
            }
        }
        let out = self.covered.iter().zip(&now).enumerate().filter(|(_, (a, b))| a != b).map(|(i, (_, b))| (i, !*b)).collect();
        self.covered = now;
        out
    }

    fn unit_model(&self, c: &Ctx, k: UnitKind) -> Option<ModelId> {
        if k == UnitKind::WolfSpider && c.no_spiders {
            return self.cast.spider_stand_in.or(self.cast.units[k as usize]);
        }
        self.cast.units[k as usize]
    }
    fn roles(&self, m: ModelId) -> Roles {
        self.cast.roles.get(m as usize).copied().unwrap_or_default()
    }

    fn unit(&mut self, c: &Ctx, u: &Unit, o: &Overlay) {
        let ours = c.ours(u.owner);
        if !ours && (!c.sees(u.pos.tx(), u.pos.ty()) || u.hidden) {
            return;
        }
        let Some(m) = self.unit_model(c, u.kind) else { return };
        let roles = self.roles(m);
        let model = &c.r.models[m as usize];
        let p = v2(u.prev).lerp(v2(u.pos), c.alpha);
        let turn = {
            let d = u.facing.wrapping_sub(u.prev_facing) as i16 as f32;
            u.prev_facing as f32 + d * c.alpha
        };
        let fly = u.kind.is(class::FLYING);
        let floor = c.ground(p.x, p.y);
        let y = if fly { floor.max(WATER) } else { floor.max(WATER - 0.09) };
        let at = Vec3::new(p.x, y, p.y);
        let first = !self.looks.contains_key(&u.id);
        let frame = self.frame;
        let l = self.looks.entry(u.id).or_insert_with(|| Look {
            clip: u16::MAX,
            now: [0; 2],
            lerp: 0.0,
            was: [0; 2],
            was_lerp: 0.0,
            mix: 0.0,
            walk: hash(u.id.0 as i32, 1, 1),
            at: p,
            speed: 0.0,
            up: Vec3::Y,
            hp: u.hp,
            flash: 0.0,
            age: 0.0,
            last: frame,
            step: 0.0,
            turn,
            dig: u.dig,
            mouth: None,
        });
        let dt = c.dt;
        if frame - l.last > 30 {
            (l.at, l.turn) = (p, turn);
        }
        l.last = frame;
        l.age += dt;
        let moved = (p - l.at).length().min(1.0);
        l.at = p;
        let spun = (turn - l.turn).abs().min(9000.0) / 65536.0 * std::f32::consts::TAU;
        l.turn = turn;
        l.walk = (l.walk + (moved + if moved < 1e-4 { spun * u.radius().f32() * 0.8 } else { 0.0 }) / (model.stride * larger(u.kind))).fract();
        let tick_speed = (v2(u.pos) - v2(u.prev)).length();
        l.speed += (tick_speed - l.speed) * (1.0 - (-dt * 14.0).exp());
        if u.hp < l.hp {
            l.flash = 1.0;
        }
        // A Cicada starts digging in, or working itself out.
        if !first && (l.dig == 0 && u.dig > 0 || l.dig == DIG_TICKS && u.dig < DIG_TICKS) {
            self.cues.push(Cue { key: "dig_in", at: Some(p), gain: 0.7 });
        }
        l.dig = u.dig;
        l.hp = u.hp;
        l.flash = (l.flash - dt * 4.5).max(0.0);
        if let Some(h) = c.r.land.as_ref().map(|l| &l.heights) {
            let n = if fly || floor < WATER { Vec3::Y } else { h.normal(p.x, p.y, (u.radius().f32() * 0.9).max(0.22)) };
            let k = if first { 1.0 } else { 1.0 - (-dt * 9.0).exp() };
            l.up = l.up.lerp(n, k).normalize_or(Vec3::Y);
        }

        // --- which clip, how far along
        let since = c.now() - u.act_tick as f32;
        let secs = |clip: Option<u16>| clip.and_then(|i| model.clips.get(i as usize)).map_or(1.0, |c| c.seconds().max(0.05));
        let offset = hash(u.id.0 as i32, 5, 2);
        let blow = || {
            let d = u.kind.def();
            let up = (d.windup.max(1)) as f32;
            let rest = ((d.reload as f32 - up) * 0.9).min(secs(roles.attack) * TICKS_PER_SEC as f32 * 0.6).max(3.0);
            if since < up { since / up * 0.4 } else { 0.4 + (since - up) / rest * 0.6 }
        };
        let walking = l.speed > 0.0045 && u.act != Act::Attack;
        let (clip, phase, quick) = if u.kind == UnitKind::Cicada && u.dig > 0 {
            let b = blow();
            if u.act == Act::Attack && u.act_arg == 0 && b < 1.0 {
                (roles.attack.or(roles.other), b, true)
            } else {
                (roles.extra, u.dig as f32 / DIG_TICKS as f32, false)
            }
        } else if walking {
            (if u.load > 0 || u.heart { roles.carry } else { roles.walk }, l.walk, false)
        } else {
            match u.act {
                Act::Attack if u.act_arg == 0 && blow() < 1.0 => (roles.attack, blow(), true),
                Act::Gather | Act::Build => (roles.work, c.time / secs(roles.work) + offset, false),
                Act::Mend => (roles.other.or(roles.work), c.time / secs(roles.other) + offset, false),
                Act::Sway => (roles.extra, c.time / secs(roles.extra) + offset, false),
                Act::Curl => (roles.extra, since / (secs(roles.extra) * TICKS_PER_SEC as f32), true),
                _ if u.hidden => (roles.extra, c.time / secs(roles.extra) + offset, false),
                _ => (roles.idle, c.time / secs(roles.idle) + offset, false),
            }
        };
        let clip = clip.or(roles.idle).unwrap_or(0);
        if clip != l.clip {
            if l.clip != u16::MAX {
                (l.was, l.was_lerp, l.mix) = (l.now, l.lerp, 1.0);
            }
            l.clip = clip;
        }
        (l.now, l.lerp) = frames(c.r, m, clip, phase);
        l.mix = (l.mix - dt / if quick { 0.09 } else { 0.20 }).max(0.0);

        // --- the instance
        let load = if u.load > 0 { [1u32, 2, 4, 8][u.load_res as usize] } else { 128 };
        let tier = c.w.ustats(u).tier;
        let mask = if u.load > 0 { load } else { 128 } | tier_bits(tier) | if u.heart { 64 } else { 0 };
        let mut tint = tint_of(c.w, u.owner);
        let hover = o.hover == u.id;
        // Seen from far up a rim of their colour tells friend from foe.
        tint[3] = if hover { 0.5 } else { (0.5 - c.zoom).clamp(0.0, 0.35) * if u.owner == GAIA { 0.25 } else { 0.62 } };
        let big = larger(u.kind);
        let rise = (l.age * 3.2).min(1.0);
        let born = c.w.tick > 60 && !first && l.age < 0.32;
        let inst = Inst {
            pos: at,
            scale: if born { 0.55 + 0.45 * rise } else { 1.0 } * big,
            rot: (Quat::from_rotation_arc(Vec3::Y, l.up) * yaw(turn)).to_array(),
            anim: [l.now[0], l.now[1], l.was[0], l.was[1]],
            mixv: [l.lerp, l.was_lerp, l.mix * l.mix * (3.0 - 2.0 * l.mix), 0.0],
            tint,
            look: [99.0, l.flash, if u.kind == UnitKind::Luminary { 0.4 + u.glow as f32 / 1000.0 } else { 1.0 }, 0.0],
            mask: [mask, 0, u.id.0, 0],
        };
        let on_body = |name: &str| {
            let q = model.point(name)?;
            Some(at + Quat::from_array(inst.rot) * model.data.bone_point(q.bone, l.now[0], q.at) * inst.scale)
        };
        l.mouth = if u.act == Act::Attack && u.kind.def().shot.is_some() { on_body("muzzle") } else { None };
        let lantern = if u.kind == UnitKind::Luminary { on_body("light") } else { None };
        let up = l.up;
        l.step += moved;
        let stomp = l.step > model.stride * big * 0.5;
        if stomp {
            l.step = 0.0;
        }
        let shown = c.r.draw(&mut self.lists, c.v, Pass::Unit, m, inst);
        if !shown {
            return;
        }
        let r = u.radius().f32();
        let hover_y = if fly { 0.95 } else { model.hi.y * 0.45 };
        self.picks.push(Pick { id: u.id, at: at + up * hover_y, shape: Shape::Ball { r: r * 1.15 + 0.06 } });
        // --- small signs of life
        if stomp && c.zoom > 0.15 && !fly && floor > WATER + 0.02 && r > 0.3 {
            self.parts.dust(at + Vec3::Y * 0.04, 1, 0.25, 0.05 + r * 0.14, fx::DUST, 0.16);
        }
        if stomp && !fly && floor < WATER {
            self.parts.splash(Vec3::new(p.x, WATER, p.y), 2, 0.7, 0.018, fx::WATER);
        }
        if u.kind == UnitKind::Luminary {
            let k = 0.35 + u.glow as f32 / 1000.0;
            let w = lantern.unwrap_or(at) + up * 0.12;
            self.lists.lamps.push(Lamp { pos: [w.x, w.y, w.z, 2.4], color: [0.45 * k, 1.5 * k, 0.55 * k, 0.0] });
            if matches!(u.act, Act::Sway | Act::Mend) && dt > 0.0 {
                self.parts.sparkle(at + Vec3::Y * 0.4, 1, 0.35, 0.5, 0.035, fx::GLOW);
            }
        }
        if u.heart {
            self.lists.lamps.push(Lamp { pos: [p.x, y + 0.5, p.y, 2.0], color: [2.2, 1.0, 0.2, 0.0] });
        }
        let selected = o.selected.contains(&u.id);
        let hurt = c.w.tick.saturating_sub(u.last_hit) < 50 && u.last_hit > 0;
        if !o.plain && (selected || hover || hurt || (o.bars_for_all && u.hp < c.w.ustats(u).hp)) {
            let share = u.hp as f32 / c.w.ustats(u).hp.max(1) as f32;
            self.bar(c, at + Vec3::Y * (model.hi.y.min(1.4) + 0.12), r * 1.1, share, 2.0);
        }
        if selected {
            let col = if u.owner == c.me { [0.75, 1.0, 0.62] } else if ours { [0.5, 0.8, 1.0] } else if u.owner == GAIA { [0.95, 0.9, 0.7] } else { [1.0, 0.30, 0.20] };
            self.ring(p, r * 1.45 + 0.05, col, 0.9);
        }
        if o.selected.len() == 1 && selected && u.owner == c.me && u.kind.def().shot.is_some() {
            let range = c.w.ustats(u).range.f32() + r;
            self.lists.wides.push(Decal { at: [p.x, p.y, range, 0.0], color: [0.95, 0.92, 0.7, 0.35], shape: [4.0, 40.0, 0.0, 0.0] });
        }
    }

    fn ring(&mut self, p: Vec2, r: f32, col: [f32; 3], a: f32) {
        self.lists.marks.push(Decal { at: [p.x, p.y, r, 0.0], color: [col[0], col[1], col[2], a], shape: [1.0, 0.045, 0.0, 0.0] });
    }

    /// A small meter floating over something.
    fn bar(&mut self, c: &Ctx, at: Vec3, half: f32, share: f32, tall: f32) {
        let size = c.r.pixels();
        let Some(p) = crate::camera::project(c.v, size, at) else { return };
        let k = c.v.proj_scale * size.y / (at - c.v.eye).length();
        let w = (half * k).clamp(11.0, 90.0);
        let s = share.clamp(0.0, 1.0);
        let col = if s > 0.6 { [0.32, 0.78, 0.22] } else if s > 0.3 { [0.92, 0.72, 0.14] } else { [0.88, 0.20, 0.12] };
        self.lists.bars.push(Bar { rect: [p.x, p.y, w, tall], color: [col[0], col[1], col[2], 1.0], back: [s, 0.0, 0.0, 0.0] });
    }

    // ------------------------------------------------------------ buildings

    fn arms(&self, b: &Building) -> u32 {
        let at = |x: i32, y: i32| self.walls.get(&(x, y)) == Some(&b.owner);
        let (x, y) = (b.x as i32, b.y as i32);
        at(x + 1, y) as u32 | (at(x, y - 1) as u32) << 1 | (at(x - 1, y) as u32) << 2 | (at(x, y + 1) as u32) << 3
    }

    fn buildings(&mut self, c: &Ctx, o: &Overlay) {
        for b in c.w.blds.iter() {
            let visible = b.tiles().any(|(x, y)| c.sees(x, y));
            if !visible && !c.ours(b.owner) {
                continue;
            }
            // Enemy plans stay secret until work begins.
            if !b.started && !b.built && !c.ours(b.owner) {
                continue;
            }
            let share = b.progress as f32 / c.w.build_total(b).max(1) as f32;
            let food = b.food as f32 / GARDEN_NECTAR as f32;
            let s = Seen {
                kind: b.kind,
                owner: b.owner,
                x: b.x as i32,
                y: b.y as i32,
                w: b.w as i32,
                h: b.h as i32,
                rot: b.rot,
                built: b.built,
                started: b.started,
                done: share.min(1.0),
                arms: if b.kind.is_wall() && !b.kind.is_gate() { self.arms(b) } else { 0 },
                age: c.w.players.get(b.owner as usize).map_or(0, |p| p.age),
                health: b.hp as f32 / c.w.bstats(b).hp.max(1) as f32,
                stage: if food > 0.66 { 7 } else if food > 0.33 { 3 } else { 1 },
                hearts: b.hearts,
            };
            self.seen.insert(b.id, s);
        }
        // Things that vanished while we were looking.
        let gone: Vec<Eid> = self
            .seen
            .iter()
            .filter(|(id, s)| {
                c.w.blds.get(**id).is_none()
                    && (c.ours(s.owner) || (0..s.h).any(|j| (0..s.w).any(|i| c.sees(s.x + i, s.y + j))))
            })
            .map(|(id, _)| *id)
            .collect();
        gone.iter().for_each(|id| {
            self.seen.remove(id);
        });
        let mut all: Vec<(Eid, Seen)> = self.seen.iter().map(|(i, s)| (*i, s.clone())).collect();
        all.sort_unstable_by_key(|x| x.0);
        for (id, s) in all {
            let live = c.w.blds.get(id).filter(|b| c.ours(b.owner) || b.tiles().any(|(x, y)| c.sees(x, y)));
            self.building(c, id, &s, live, o);
        }
    }

    fn building(&mut self, c: &Ctx, id: Eid, s: &Seen, live: Option<&Building>, o: &Overlay) {
        let Some(m) = self.cast.blds[s.kind as usize] else { return };
        let model = &c.r.models[m as usize];
        let p = Vec2::new(s.x as f32 + s.w as f32 * 0.5, s.y as f32 + s.h as f32 * 0.5);
        let at = Vec3::new(p.x, c.ground(p.x, p.y), p.y);
        let size = s.w.max(s.h) as f32;
        let frame = self.frame;
        let l = self.blds.entry(id).or_insert_with(|| BLook {
            hp: live.map_or(0, |b| b.hp),
            flash: 0.0,
            open: 0.0,
            shown: s.done,
            puff: 0.0,
            last: frame,
            born: c.time,
        });
        l.last = frame;
        if let Some(b) = live {
            if b.hp < l.hp {
                l.flash = 0.22;
            }
            l.hp = b.hp;
            let want = b.open as u8 as f32;
            if (want - l.open).abs() > 0.99 && c.time - l.born > 1.0 {
                self.cues.push(Cue { key: "gate", at: Some(p), gain: 0.5 });
            }
            l.open += (want - l.open).clamp(-c.dt * 1.8, c.dt * 1.8);
        }
        l.flash = (l.flash - c.dt * 4.0).max(0.0);
        l.shown += (s.done - l.shown) * (1.0 - (-c.dt * 6.0).exp());
        let (flash, open, shown) = (l.flash, l.open, l.shown);
        l.puff += c.dt;
        let puff = l.puff > 0.11;
        if puff {
            l.puff = 0.0;
        }

        let roles = self.roles(m);
        let mut tint = tint_of(c.w, s.owner);
        let hover = o.hover == id;
        tint[3] = if hover { 0.35 } else { 0.0 };
        let mask = match s.kind {
            BuildingKind::FungusGarden => s.stage,
            k if k.is_wall() && !k.is_gate() => s.arms,
            _ => age_bits(s.age) | if s.hearts > 0 { 64 } else { 0 },
        };
        let mut inst = Inst {
            pos: at,
            rot: Quat::from_rotation_y(bturn(s.rot)).to_array(),
            tint,
            look: [99.0, flash, 1.0, soil_of(c.w, s.owner)],
            mask: [mask, 0, id.0, 0],
            ..Default::default()
        };
        if model.bones > 0 {
            let (f, k) = if s.kind.is_gate() {
                frames(c.r, m, roles.extra.unwrap_or(0), open * open * (3.0 - 2.0 * open))
            } else {
                let clip = roles.idle.unwrap_or(0);
                let secs = model.clips.get(clip as usize).map_or(1.0, |c| c.seconds());
                frames(c.r, m, clip, c.time / secs + hash(id.0 as i32, 2, 2))
            };
            inst.anim = [f[0], f[1], f[0], f[1]];
            inst.mixv[0] = k;
        }
        let selected = o.selected.contains(&id);
        let shown_now = if s.built {
            c.r.draw(&mut self.lists, c.v, Pass::Solid, m, inst)
        } else {
            let tall = model.hi.y;
            let done = if s.started { shown } else { 0.0 };
            inst.look[0] = done * (tall + 0.3) - 0.12;
            let frame_model = self.cast.scaffold[(size as usize).clamp(1, 5) - 1];
            if let Some(f) = frame_model.filter(|_| s.started || c.ours(s.owner)) {
                let mut i = inst;
                i.anim = [0; 4];
                // The frame goes up first and is taken down at the end.
                let k = if done < 0.12 { 0.25 + done / 0.12 * 0.75 } else { 1.0 };
                i.look[0] = k * (c.r.models[f as usize].hi.y + 0.4);
                if s.kind.is_wall() && !s.kind.is_gate() {
                    i.scale = 0.9;
                }
                c.r.draw(&mut self.lists, c.v, Pass::Cut, f, i);
            }
            let on = c.r.draw(&mut self.lists, c.v, Pass::Cut, m, inst);
            if c.ours(s.owner) && !s.started {
                self.footprint(p, s.w as f32, s.h as f32, [0.9, 0.85, 0.6], 0.55);
            }
            on
        };
        if !shown_now {
            return;
        }
        let tall = if s.built { model.hi.y } else { (model.hi.y * s.done).max(0.35) };
        self.picks.push(Pick { id, at, shape: Shape::Box { w: s.w as f32, d: s.h as f32, h: tall * 0.72 } });

        // --- smoke, steam, lamps
        let q = Quat::from_rotation_y(bturn(s.rot));
        if s.built {
            let busy = live.is_some_and(|b| !b.queue.is_empty());
            for pt in &model.points {
                let w = at + q * pt.at;
                match pt.name.as_str() {
                    "light" => {
                        let f = 0.88 + 0.12 * (c.time * 7.0 + w.x * 3.0).sin() * (c.time * 3.1 + w.z).sin();
                        let col = match s.kind {
                            BuildingKind::GlowShrine | BuildingKind::ScentArchive => [0.35, 1.25, 0.45],
                            BuildingKind::ChitinForge | BuildingKind::SiegeHollow => [1.9, 0.62, 0.14],
                            BuildingKind::AmberMonument => [1.9, 1.05, 0.25],
                            _ => [1.5, 0.78, 0.26],
                        };
                        self.lists.lamps.push(Lamp { pos: [w.x, w.y, w.z, pt.value.max(1.0)], color: [col[0] * f, col[1] * f, col[2] * f, 0.0] });
                    }
                    "smoke" if puff && self.parts.r() < if busy { 0.7 } else { 0.30 } => {
                        self.parts.plume(w, pt.value.max(0.12), [0.33, 0.31, 0.29], 0.22, 0.55);
                    }
                    "steam" if puff && self.parts.r() < if busy { 0.8 } else { 0.25 } => {
                        self.parts.plume(w, pt.value.max(0.12), fx::STEAM, 0.18, 0.5);
                    }
                    "spore" if puff && self.parts.r() < 0.25 => {
                        self.parts.sparkle(w, 1, pt.value.max(0.15), 0.25, 0.022, [0.75, 0.70, 0.45]);
                    }
                    "ember" if puff && self.parts.r() < if busy { 0.6 } else { 0.2 } => {
                        self.parts.sparkle(w, 1, 0.08, 0.6, 0.018, fx::EMBER);
                    }
                    _ => {}
                }
            }
            if s.hearts > 0 {
                if let Some(h) = self.cast.heart {
                    for (i, pt) in model.points.iter().filter(|p| p.name.starts_with("heart")).enumerate() {
                        if i < s.hearts as usize {
                            let w = at + q * pt.at;
                            let k = Inst { pos: w, scale: 0.6, rot: Quat::from_rotation_y(c.time * 0.5 + i as f32).to_array(), look: [99.0, 0.0, 1.2, 0.0], ..Default::default() };
                            c.r.draw(&mut self.lists, c.v, Pass::Solid, h, k);
                        }
                    }
                    self.lists.lamps.push(Lamp { pos: [at.x, at.y + 1.0, at.z, 3.0], color: [2.0, 0.95, 0.2, 0.0] });
                }
            }
        }
        // Wounded buildings smoulder.
        if live.is_some() && s.health < 0.55 && puff && (s.built || s.done > 0.4) {
            let n = if s.health < 0.28 { 2 } else { 1 };
            let far = (c.v.eye + c.v.fwd * c.v.focus - at).length() / (c.v.focus * 0.4);
            self.blaze = self.blaze.max((1.2 - far).clamp(0.0, 1.0) * if n > 1 { 0.9 } else { 0.35 });
            for _ in 0..n {
                let (a, b, h) = (self.parts.r() - 0.5, self.parts.r() - 0.5, self.parts.r());
                let w = at + Vec3::new(a * s.w as f32 * 0.7, tall * (0.35 + h * 0.4), b * s.h as f32 * 0.7);
                self.parts.plume(w, 0.12 + size * 0.05, [0.16, 0.14, 0.12], 0.32, 0.75);
                if s.health < 0.28 {
                    self.parts.sparkle(w, 1, 0.12, 0.7, 0.022, fx::EMBER);
                }
            }
            if s.health < 0.28 && size > 1.5 {
                self.lists.lamps.push(Lamp { pos: [at.x, at.y + tall * 0.5, at.z, size * 0.9], color: [1.6, 0.45, 0.08, 0.0] });
            }
        }
        let hurt = live.is_some_and(|b| b.last_hit > 0 && c.w.tick.saturating_sub(b.last_hit) < 60);
        if !o.plain && live.is_some() && (selected || hover || hurt || (!s.built && c.ours(s.owner) && s.started)) {
            let share = if s.built || hurt { s.health } else { s.done };
            self.bar(c, at + Vec3::Y * (tall + 0.25), size * 0.36, share, 2.5);
        }
        if selected {
            let col = if s.owner == c.me { [0.75, 1.0, 0.62] } else if c.ours(s.owner) { [0.5, 0.8, 1.0] } else { [1.0, 0.30, 0.20] };
            self.footprint(p, s.w as f32, s.h as f32, col, 0.9);
            if let Some(b) = live.filter(|b| b.owner == c.me) {
                if let Some((to, _)) = b.rally {
                    self.rally(c, p, v2(to), s.owner);
                }
                if c.w.bstats(b).attack > 0 && s.built {
                    let r = c.w.bstats(b).range.f32() + size * 0.5;
                    self.lists.wides.push(Decal { at: [p.x, p.y, r, 0.0], color: [0.95, 0.92, 0.7, 0.4], shape: [4.0, 48.0, 0.0, 0.0] });
                }
            }
        }
    }

    fn footprint(&mut self, p: Vec2, w: f32, h: f32, col: [f32; 3], a: f32) {
        let size = w.max(h) * 0.5 + 0.15;
        self.lists.marks.push(Decal {
            at: [p.x, p.y, size, 0.0],
            color: [col[0], col[1], col[2], a],
            shape: [3.0, (w * 0.5 + 0.02) / size, (h * 0.5 + 0.02) / size, 0.0],
        });
    }

    fn rally(&mut self, c: &Ctx, from: Vec2, to: Vec2, owner: u8) {
        let d = to - from;
        let len = d.length();
        if len > 0.5 {
            let t = tint_of(c.w, owner);
            let mid = (from + to) * 0.5;
            self.lists.wides.push(Decal {
                at: [mid.x, mid.y, len * 0.5, d.y.atan2(d.x)],
                color: [t[0] * 0.6 + 0.5, t[1] * 0.6 + 0.5, t[2] * 0.6 + 0.5, 0.75],
                shape: [7.0, (len * 0.9).max(1.0), 0.05 / (len * 0.5).max(0.1), 0.0],
            });
        }
        if let Some(m) = self.cast.rally {
            let i = Inst { pos: Vec3::new(to.x, c.surface(to.x, to.y), to.y), tint: tint_of(c.w, owner), ..Default::default() };
            c.r.draw(&mut self.lists, c.v, Pass::Solid, m, i);
        }
    }

    fn ghost(&mut self, c: &Ctx, g: &Ghost) {
        let Some(m) = self.cast.blds[g.kind as usize] else { return };
        let d = g.kind.def();
        let (w, h) = if g.rot { (d.size.1 as f32, d.size.0 as f32) } else { (d.size.0 as f32, d.size.1 as f32) };
        let p = Vec2::new(g.x as f32 + w * 0.5, g.y as f32 + h * 0.5);
        // Rest on the highest spot of the plot so nothing sinks in.
        let y = [(0.1, 0.1), (0.9, 0.1), (0.1, 0.9), (0.9, 0.9), (0.5, 0.5)]
            .iter()
            .map(|(a, b)| c.ground(g.x as f32 + w * a, g.y as f32 + h * b))
            .sum::<f32>()
            / 5.0;
        let model = &c.r.models[m as usize];
        let clip = self.roles(m);
        let f = frames(c.r, m, clip.idle.or(clip.extra).unwrap_or(0), 0.0).0;
        let wall = g.kind.is_wall() && !g.kind.is_gate();
        let i = Inst {
            pos: Vec3::new(p.x, y, p.y),
            rot: Quat::from_rotation_y(bturn(g.rot)).to_array(),
            anim: if model.bones > 0 { [f[0], f[1], f[0], f[1]] } else { [0; 4] },
            tint: tint_of(c.w, c.me),
            mask: [if wall { 0 } else { age_bits(c.w.players.get(c.me as usize).map_or(0, |p| p.age)) | 1 }, if g.ok { F_GHOST_OK } else { F_GHOST_BAD }, 0, 0],
            ..Default::default()
        };
        c.r.draw(&mut self.lists, c.v, Pass::Ghost, m, i);
        self.footprint(p, w, h, if g.ok { [0.4, 1.0, 0.45] } else { [1.0, 0.22, 0.12] }, 0.8);
    }

    // ------------------------------------------------------------ nature

    fn stalk_look(&self, id: Eid, variant: u8) -> (ModelId, f32, f32) {
        let h = |k: u32| hash(id.0 as i32, variant as i32, k);
        let m = self.cast.stalk[variant as usize % self.cast.stalk.len()];
        (m, h(1) * std::f32::consts::TAU, 0.86 + h(2) * 0.3)
    }

    /// Plants and buildings that can stand in front of something: foot, radius, height.
    pub fn tall(&self, w: &World, r: &Renderer) -> Vec<(Vec2, f32, f32)> {
        let size = |m: ModelId| {
            let m = &r.models[m as usize];
            ((m.hi.x - m.lo.x).min(m.hi.z - m.lo.z) * 0.5, m.hi.y)
        };
        let plants = w.nodes.iter().filter_map(|n| {
            let ((wide, high), scale) = match n.kind {
                NodeKind::Stalk if !self.cast.stalk.is_empty() => {
                    let (m, _, scale) = self.stalk_look(n.id, n.variant);
                    (size(m), scale)
                }
                NodeKind::Blossom if !self.cast.blossom.is_empty() => (size(self.cast.blossom[n.variant as usize % self.cast.blossom.len()]), 1.0),
                NodeKind::Landmark => ((n.w.min(n.h) as f32 * 0.6, 1.6), 1.0),
                _ => return None,
            };
            // Leaves let some light through at the edges.
            Some((Vec2::new(n.x as f32 + n.w as f32 * 0.5, n.y as f32 + n.h as f32 * 0.5), wide * scale * 0.62, high * scale * 0.85))
        });
        let houses = w.blds.iter().filter_map(|b| {
            let (wide, high) = size(self.cast.blds[b.kind as usize]?);
            Some((Vec2::new(b.x as f32 + b.w as f32 * 0.5, b.y as f32 + b.h as f32 * 0.5), wide * 0.9, high * 0.8))
        });
        plants.chain(houses).collect()
    }

    fn node(&mut self, c: &Ctx, n: &Node, o: &Overlay) {
        let (x, y) = (n.x as i32, n.y as i32);
        if !c.knows(x, y) && !(n.w > 1 && c.knows(x + n.w as i32 - 1, y + n.h as i32 - 1)) {
            return;
        }
        let p = Vec2::new(n.x as f32 + n.w as f32 * 0.5, n.y as f32 + n.h as f32 * 0.5);
        let g = c.ground(p.x, p.y);
        let left = (n.amount as f32 / n.max.max(1) as f32).clamp(0.0, 1.0);
        let h = |k: u32| hash(n.id.0 as i32, 7, k);
        let hover = if o.hover == n.id { 0.45 } else { 0.0 };
        let selected = o.selected.contains(&n.id);
        let pick = |v: &Vec<ModelId>| (!v.is_empty()).then(|| v[n.variant as usize % v.len()]);
        let mut i = Inst { pos: Vec3::new(p.x, g, p.y), tint: [0.9, 0.95, 0.7, hover], mask: [0, 0, n.id.0, 0], ..Default::default() };
        let (m, shape) = match n.kind {
            NodeKind::Stalk => {
                if self.cast.stalk.is_empty() {
                    return;
                }
                let (m, turn, scale) = self.stalk_look(n.id, n.variant);
                i.rot = Quat::from_rotation_y(turn).to_array();
                i.scale = scale;
                // A bitten stalk sways more.
                i.mixv[3] = 1.0 + (1.0 - left) * 0.8;
                (Some(m), Shape::Post { r: 0.30, h: 1.7 })
            }
            NodeKind::Blossom => {
                i.rot = Quat::from_rotation_y(h(1) * std::f32::consts::TAU).to_array();
                i.scale = 0.78 + left * 0.22;
                (pick(&self.cast.blossom), Shape::Post { r: 0.55, h: 0.6 })
            }
            NodeKind::ResinBead => {
                i.rot = Quat::from_rotation_y(h(1) * std::f32::consts::TAU).to_array();
                i.scale = 0.72 + left * 0.28;
                (pick(&self.cast.resin), Shape::Post { r: 0.5, h: 0.6 })
            }
            NodeKind::Pebble => {
                i.rot = Quat::from_rotation_y(h(1) * std::f32::consts::TAU).to_array();
                i.scale = 0.72 + left * 0.28;
                (pick(&self.cast.pebble), Shape::Post { r: 0.5, h: 0.6 })
            }
            NodeKind::AmberHeart => {
                i.pos.y += 0.10 + 0.05 * (c.time * 1.7 + h(1) * 6.0).sin();
                i.rot = Quat::from_rotation_y(c.time * 0.7).to_array();
                i.look[2] = 1.3;
                self.lists.lamps.push(Lamp { pos: [p.x, g + 0.5, p.y, 2.6], color: [2.4, 1.1, 0.22, 0.0] });
                if self.parts.due(c.dt, 3.0) && c.sees(x, y) {
                    self.parts.sparkle(i.pos + Vec3::Y * 0.3, 1, 0.3, 0.35, 0.03, [2.0, 1.1, 0.3]);
                }
                (self.cast.heart, Shape::Ball { r: 0.45 })
            }
            NodeKind::Landmark => {
                if n.variant >= STUMP {
                    // A piece of the great stump, bark outwards.
                    let (shape, turn) = ((n.variant - STUMP) / 32, (n.variant - STUMP) % 32);
                    i.rot = Quat::from_rotation_y(-(turn as f32) * std::f32::consts::TAU / 32.0).to_array();
                    if let Some(m) = self.cast.landmark.get(5 + shape as usize) {
                        c.r.draw(&mut self.lists, c.v, Pass::Solid, *m, i);
                    }
                    return;
                }
                let v = n.variant as usize / 8;
                let bits = (n.variant % 8) as f32;
                let long = n.h > n.w;
                let turn = if n.w == n.h { bits * std::f32::consts::FRAC_PI_4 } else { bturn(long) + if bits >= 4.0 { std::f32::consts::PI } else { 0.0 } };
                i.rot = Quat::from_rotation_y(turn).to_array();
                (self.cast.landmark.get(v).copied(), Shape::Box { w: n.w as f32, d: n.h as f32, h: 0.7 })
            }
            NodeKind::Carcass => {
                self.carcass(c, n, p, g, left, hover);
                if selected {
                    self.ring(p, 0.6, [0.95, 0.9, 0.7], 0.8);
                }
                return;
            }
        };
        let Some(m) = m else { return };
        if c.r.draw(&mut self.lists, c.v, Pass::Solid, m, i) && n.kind != NodeKind::Landmark {
            let up = if matches!(shape, Shape::Ball { .. }) { 0.3 } else { 0.0 };
            self.picks.push(Pick { id: n.id, at: Vec3::new(p.x, g + up, p.y), shape });
        }
        if selected {
            self.ring(p, 0.62, [0.95, 0.9, 0.7], 0.8);
        }
    }

    fn carcass(&mut self, c: &Ctx, n: &Node, p: Vec2, g: f32, left: f32, hover: f32) {
        let kind = ALL_UNITS[(n.variant as usize).min(UNIT_KINDS - 1)];
        let Some(m) = self.unit_model(c, kind) else { return };
        let (facing, died) = self
            .fallen
            .iter()
            .filter(|f| (f.0 - p).length() < 1.2)
            .min_by(|a, b| (a.0 - p).length().total_cmp(&(b.0 - p).length()))
            .map_or(((hash(n.id.0 as i32, 1, 1) * 65535.0) as u16, 0), |f| (f.1, f.2));
        let clip = self.roles(m).death.unwrap_or(0);
        let secs = c.r.models[m as usize].clips.get(clip as usize).map_or(1.0, |c| c.seconds());
        let phase = (c.now() - died as f32) / TICKS_PER_SEC as f32 / secs;
        let (f, k) = frames(c.r, m, clip, phase);
        let up = c.r.land.as_ref().map_or(Vec3::Y, |l| l.heights.normal(p.x, p.y, 0.4));
        let i = Inst {
            pos: Vec3::new(p.x, g.max(WATER - 0.1), p.y),
            scale: 0.8 + left * 0.2,
            rot: (Quat::from_rotation_arc(Vec3::Y, up) * yaw(facing as f32)).to_array(),
            anim: [f[0], f[1], f[0], f[1]],
            mixv: [k, 0.0, 0.0, 0.0],
            tint: [WILD[0], WILD[1], WILD[2], hover],
            ..Default::default()
        };
        if c.r.draw(&mut self.lists, c.v, Pass::Solid, m, i) {
            let r = kind.def().radius.f32() * 1.2;
            self.picks.push(Pick { id: n.id, at: Vec3::new(p.x, g + 0.2, p.y), shape: Shape::Ball { r } });
        }
    }

    fn shot(&mut self, c: &Ctx, s: &Projectile) {
        let span = (s.lands - s.born).max(1) as f32;
        let t = ((c.now() - s.born as f32) / span).clamp(0.0, 1.0);
        let b = v2(s.to);
        if c.now() < s.born as f32 {
            return;
        }
        let key = (s.blow.from, s.born);
        let start = match self.starts.get(&key) {
            Some(p) => *p,
            None => {
                let p = self.launch(c, s);
                self.starts.insert(key, p);
                if c.dt > 0.0 && c.sees(p.x as i32, p.z as i32) && c.v.sees(p, 1.0) {
                    match s.shot {
                        Shot::Acid => self.parts.splash(p, 2, 0.8, 0.02, fx::ACID),
                        Shot::Boil => self.parts.burst(p, 7, 0.35, 0.12, fx::STEAM, 0.36),
                        _ => {}
                    }
                }
                p
            }
        };
        let a = Vec2::new(start.x, start.z);
        let p = a.lerp(b, t);
        if !c.sees(p.x as i32, p.y as i32) && !c.ours(s.blow.owner) {
            return;
        }
        let dist = (b - a).length();
        let lift = match s.shot {
            Shot::Acid => 0.10,
            Shot::Glue => 0.14,
            Shot::Boil => 0.30,
            Shot::Sonic => 0.0,
            Shot::Thorn => 0.09,
            Shot::Bolt => 0.05,
        } * dist;
        let y0 = start.y;
        let y1 = s.h1.f32().max(c.surface(b.x, b.y)) + 0.22;
        let y = y0 + (y1 - y0) * t + lift * 4.0 * t * (1.0 - t);
        let slope = (y1 - y0) + lift * 4.0 * (1.0 - 2.0 * t);
        let pos = Vec3::new(p.x, y, p.y);
        let dir = Vec3::new(b.x - a.x, slope, b.y - a.y).normalize_or(Vec3::X);
        let (m, scale) = match s.shot {
            Shot::Acid => (self.cast.shot_acid, 1.0),
            Shot::Glue => (self.cast.shot_glue, 1.0),
            Shot::Boil => (self.cast.shot_acid, 2.1),
            Shot::Thorn => (self.cast.shot_thorn, 1.0),
            Shot::Bolt => (self.cast.shot_thorn, 1.7),
            Shot::Sonic => (None, 1.0),
        };
        if let Some(m) = m {
            let i = Inst { pos, scale, rot: Quat::from_rotation_arc(Vec3::X, dir).to_array(), ..Default::default() };
            c.r.draw(&mut self.lists, c.v, Pass::Solid, m, i);
        }
        if c.dt <= 0.0 || !c.v.sees(pos, 0.5) {
            return;
        }
        match s.shot {
            Shot::Acid if self.parts.due(c.dt, 20.0) => self.parts.splash(pos, 1, 0.3, 0.014, fx::ACID),
            Shot::Boil => {
                if self.parts.due(c.dt, 34.0) {
                    self.parts.wisp(pos, 0.11, fx::STEAM, 0.30);
                }
                if self.parts.due(c.dt, 34.0) {
                    self.parts.splash(pos, 1, 0.5, 0.025, [0.75, 0.62, 0.35]);
                }
            }
            Shot::Sonic => {
                // A pressure front racing over the ground.
                let side = Vec3::new(-dir.z, 0.0, dir.x);
                for k in [-1.0f32, -0.5, 0.0, 0.5, 1.0] {
                    let q = pos + side * k * (0.25 + t * 0.7) - dir * k.abs() * 0.25;
                    let g = c.surface(q.x, q.z);
                    if self.parts.due(c.dt, 30.0) {
                        self.parts.dust(Vec3::new(q.x, g + 0.08, q.z), 1, 0.3, 0.10, fx::DUST, 0.35);
                    }
                }
                self.lists.marks.push(Decal { at: [p.x, p.y, 0.4 + t * 0.5, 0.0], color: [0.95, 0.9, 0.75, 0.35], shape: [1.0, 0.05, 0.0, 0.0] });
            }
            _ => {}
        }
    }

    /// Where a shot leaves its shooter: the nozzle, the snout, or the opening of
    /// a fort that looks towards the target.
    fn launch(&self, c: &Ctx, s: &Projectile) -> Vec3 {
        let (a, b) = (v2(s.from), v2(s.to));
        if let Some(p) = self.looks.get(&s.blow.from).and_then(|l| l.mouth) {
            return p;
        }
        if let Some(f) = self.seen.get(&s.blow.from) {
            if let Some(m) = self.cast.blds[f.kind as usize] {
                let p = Vec2::new(f.x as f32 + f.w as f32 * 0.5, f.y as f32 + f.h as f32 * 0.5);
                let at = Vec3::new(p.x, c.ground(p.x, p.y), p.y);
                let q = Quat::from_rotation_y(bturn(f.rot));
                let to = (b - p).normalize_or(Vec2::X);
                let best = c.r.models[m as usize]
                    .points
                    .iter()
                    .filter(|k| k.name == "muzzle")
                    .map(|k| q * k.at)
                    .map(|k| (k.x * to.x + k.z * to.y + hash(s.born as i32, (k.y * 100.0) as i32, 7) * 0.9, k))
                    .max_by(|x, y| x.0.total_cmp(&y.0));
                if let Some((_, k)) = best {
                    return at + k;
                }
            }
        }
        Vec3::new(a.x, s.h0.f32().max(c.surface(a.x, a.y) + 0.3), a.y)
    }

    /// Corpses, rubble, toppled grass, stains.
    fn remains(&mut self, c: &Ctx) {
        const LIE: f32 = 28.0;
        self.corpses.retain_mut(|k| {
            k.age += c.dt;
            k.age < LIE + 4.0
        });
        for k in &self.corpses {
            let r = &c.r.models[k.model as usize];
            let clip = self.cast.roles.get(k.model as usize).and_then(|r| r.death).unwrap_or(0);
            let secs = r.clips.get(clip as usize).map_or(1.0, |c| c.seconds());
            let (f, t) = frames(c.r, k.model, clip, k.age / secs);
            let fade = ((k.age - LIE) / 4.0).max(0.0);
            let i = Inst {
                pos: k.at - Vec3::Y * fade * 0.12,
                scale: k.scale,
                rot: k.rot.to_array(),
                anim: [f[0], f[1], f[0], f[1]],
                mixv: [t, 0.0, 0.0, 0.0],
                tint: k.tint,
                look: [if fade > 0.0 { (1.0 - fade) * 0.9 - 0.2 } else { 99.0 }, 0.0, 0.0, 0.0],
                mask: [k.mask, 0, k.seed, 0],
                ..Default::default()
            };
            c.r.draw(&mut self.lists, c.v, if fade > 0.0 { Pass::Cut } else { Pass::Solid }, k.model, i);
        }
        self.ruins.retain_mut(|k| {
            k.age += c.dt;
            k.age < 120.0
        });
        let mut dust = vec![];
        for k in &self.ruins {
            let tall = c.r.models[k.model as usize].hi.y;
            let rot = Quat::from_rotation_y(k.turn);
            let base = Inst { pos: k.at, rot: rot.to_array(), tint: k.tint, look: [99.0, 0.0, 0.0, k.soil], mask: [k.mask, 0, 0, 0], ..Default::default() };
            const FALL: f32 = 1.5;
            if k.age < FALL {
                let t = k.age / FALL;
                let e = t * t;
                let mut i = base;
                i.pos.y -= e * tall * 0.35;
                i.look[0] = (1.0 - e) * (tall + 0.2);
                i.rot = (Quat::from_rotation_x((k.age * 23.0).sin() * 0.02 * (1.0 - t)) * rot).to_array();
                c.r.draw(&mut self.lists, c.v, Pass::Cut, k.model, i);
                if self.frame % 3 == 0 && c.dt > 0.0 {
                    dust.push((k.at + Vec3::Y * (1.0 - t) * tall * 0.5, k.size));
                }
            }
            if let Some(m) = k.rubble {
                let up = (k.age / FALL).min(1.0);
                let gone = ((k.age - 110.0) / 10.0).max(0.0);
                let mut i = base;
                let h = c.r.models[m as usize].hi.y;
                i.pos.y -= (1.0 - up) * h * 0.8 + gone * h;
                c.r.draw(&mut self.lists, c.v, Pass::Solid, m, i);
            }
        }
        for (p, s) in dust {
            self.parts.dust(p, 2, s * 0.7, 0.25 + s * 0.08, fx::DUST, 0.4);
        }
        self.falling.retain_mut(|k| {
            k.age += c.dt;
            k.age < 240.0
        });
        let mut landed = vec![];
        for k in &self.falling {
            if k.age < 9.0 {
                const DROP: f32 = 1.5;
                let t = (k.age / DROP).min(1.0);
                // Slow to start, then all at once, with a little bounce.
                let bounce = if k.age > DROP { ((k.age - DROP) * 9.0).sin() * (-(k.age - DROP) * 5.0).exp() * 0.05 } else { 0.0 };
                let a = (t * t * t - bounce) * 1.50;
                let axis = Vec3::new(k.lean.sin(), 0.0, -k.lean.cos());
                let fade = ((k.age - 6.5) / 2.5).clamp(0.0, 1.0);
                let i = Inst {
                    pos: k.at - Vec3::Y * fade * 0.25,
                    scale: k.scale * (1.0 - fade * 0.25),
                    rot: (Quat::from_axis_angle(axis, a) * Quat::from_rotation_y(k.turn)).to_array(),
                    look: [if fade > 0.0 { (1.0 - fade) * 0.8 - 0.1 } else { 99.0 }, 0.0, 0.0, 0.0],
                    mixv: [0.0, 0.0, 0.0, 1.0 - t],
                    ..Default::default()
                };
                c.r.draw(&mut self.lists, c.v, if fade > 0.0 { Pass::Cut } else { Pass::Solid }, k.model, i);
                if k.age >= DROP && k.age - c.dt < DROP {
                    landed.push((k.at, k.lean, k.scale));
                }
            }
            if let Some(m) = k.stump {
                let i = Inst { pos: k.at - Vec3::Y * ((k.age - 225.0) / 15.0).max(0.0) * 0.4, scale: k.scale, rot: Quat::from_rotation_y(k.turn).to_array(), ..Default::default() };
                c.r.draw(&mut self.lists, c.v, Pass::Solid, m, i);
            }
        }
        for (p, a, s) in landed {
            let d = Vec3::new(a.cos(), 0.0, a.sin());
            for k in 1..5 {
                let q = p + d * k as f32 * 0.8 * s;
                self.parts.dust(Vec3::new(q.x, c.surface(q.x, q.z) + 0.06, q.z), 2, 0.5, 0.16, fx::DUST, 0.3);
            }
        }
        self.stains.retain_mut(|k| {
            k.age += c.dt;
            k.age < k.life
        });
        for k in &self.stains {
            if !c.v.sees(Vec3::new(k.decal.at[0], 1.0, k.decal.at[1]), k.decal.at[2] + 1.5) {
                continue;
            }
            let mut d = k.decal;
            d.color[3] = k.alpha * (k.age * 6.0).min(1.0) * ((k.life - k.age) / (k.life * 0.4)).min(1.0);
            self.lists.marks.push(d);
        }
        let leaf_step = if c.r.quality.ssao { 1 } else if c.r.quality.high { 2 } else { 3 };
        for d in self.leaves.iter().step_by(leaf_step) {
            if c.v.sees(Vec3::new(d.at[0], 1.0, d.at[1]), d.at[2] * 1.5 + 1.0) {
                self.lists.leaves.push(*d);
            }
        }
    }

    fn ground_marks(&mut self, c: &Ctx, o: &Overlay) {
        self.marks.retain_mut(|m| {
            // Real time, so orders given while paused still show.
            if m.age < 0.0 {
                m.age += c.dt * 2.2 + 1e-4;
                m.age < 0.0
            } else {
                m.age += 0.028;
                m.age < 1.0
            }
        });
        for m in &self.marks {
            let d = if m.age < 0.0 {
                let t = 1.0 + m.age;
                Decal { at: [m.at.x, m.at.y, 0.4 + t * 2.6, 0.0], color: [m.color[0], m.color[1], m.color[2], (1.0 - t) * 0.8], shape: [1.0, 0.25 * (1.0 - t) + 0.03, 0.0, 0.0] }
            } else {
                Decal { at: [m.at.x, m.at.y, 0.55, 0.6], color: [m.color[0], m.color[1], m.color[2], 1.0], shape: [2.0, m.age, 0.0, 0.0] }
            };
            self.lists.marks.push(d);
        }
        if let Some((p, r)) = o.aim {
            self.lists.wides.push(Decal { at: [p.x, p.y, r.max(0.5), 0.0], color: [1.0, 0.35, 0.15, 0.9], shape: [4.0, 18.0, 0.0, 0.0] });
        }
        // Where the leading selected unit is heading.
        if let Some(u) = o.selected.first().and_then(|id| c.w.units.get(*id)).filter(|u| u.owner == c.me) {
            let mut from = v2(u.pos);
            let path: Vec<Vec2> = u
                .orders
                .iter()
                .skip(1)
                .filter_map(|o| match o {
                    Order::Move { to, .. } | Order::AttackMove { to, .. } | Order::Patrol { b: to, .. } | Order::AttackGround { at: to } => Some(v2(*to)),
                    Order::Build { site } => c.w.blds.get(*site).map(|b| v2(b.center())),
                    _ => None,
                })
                .collect();
            if !path.is_empty() {
                if let Some(Order::Move { to, .. } | Order::AttackMove { to, .. }) = u.orders.front() {
                    from = v2(*to);
                }
                for to in path {
                    let (d, len) = (to - from, (to - from).length());
                    if len > 0.3 {
                        let mid = (from + to) * 0.5;
                        self.lists.wides.push(Decal { at: [mid.x, mid.y, len * 0.5, d.y.atan2(d.x)], color: [0.8, 1.0, 0.6, 0.6], shape: [7.0, len, 0.045 / (len * 0.5), 0.0] });
                    }
                    self.ring(to, 0.2, [0.8, 1.0, 0.6], 0.8);
                    from = to;
                }
            }
        }
    }

    fn weather(&mut self, c: &Ctx) {
        self.parts.wind = Vec3::new(0.24, 0.015, 0.16);
        let f = c.v.eye + c.v.fwd * c.v.focus;
        let reach = c.v.focus * 0.45;
        if self.fireflies {
            self.parts.air(Vec2::new(f.x, f.z), f.y, reach, c.dt, 9.0, [0.55, 1.5, 0.35], 0.045);
        }
        let size = (0.006 + c.v.focus * 0.00035).min(0.03);
        self.parts.air(Vec2::new(f.x, f.z), f.y, reach, c.dt, if c.r.quality.ssao { 16.0 } else if c.r.quality.high { 9.0 } else { 5.0 }, [0.95, 0.85, 0.60], size);
    }
}

fn tier_bits(t: u8) -> u32 {
    [0, 16, 48, 48][t.min(3) as usize]
}
fn age_bits(a: u8) -> u32 {
    [0, 0, 16, 48][a.min(3) as usize]
}
fn soil_of(w: &World, owner: u8) -> f32 {
    w.players.get(owner as usize).map_or(0.0, |p| p.faction as u8 as f32 + 1.0)
}

/// Nearest thing under a ray; small things win over the buildings behind them.
pub fn pick(picks: &[Pick], o: Vec3, d: Vec3) -> Option<Eid> {
    let mut best: Option<(f32, Eid)> = None;
    for p in picks {
        let score = match p.shape {
            Shape::Ball { r } => {
                let t = (p.at - o).dot(d);
                let miss = (o + d * t - p.at).length();
                (miss < r).then(|| t - 60.0 + miss / r * 1.5)
            }
            Shape::Post { r, h } => {
                // Closest approach of the ray to a vertical segment.
                let w = p.at - o;
                let (b, e, f) = (d.y, d.dot(w), w.y);
                let den = 1.0 - b * b;
                let s = if den > 1e-4 { ((b * e - f) / den).clamp(0.0, h) } else { 0.0 };
                let q = p.at + Vec3::Y * s;
                let t = (q - o).dot(d);
                let miss = (o + d * t - q).length();
                (miss < r).then(|| t - 30.0 + miss / r)
            }
            Shape::Box { w, d: depth, h } => {
                let (lo, hi) = (p.at - Vec3::new(w * 0.5, 0.1, depth * 0.5), p.at + Vec3::new(w * 0.5, h, depth * 0.5));
                let (a, b) = ((lo - o) / d, (hi - o) / d);
                let near = a.min(b).max_element();
                let far = a.max(b).min_element();
                (near <= far && far > 0.0).then_some(near)
            }
        };
        if let Some(s) = score {
            if best.is_none_or(|b| s < b.0) {
                best = Some((s, p.id));
            }
        }
    }
    best.map(|b| b.1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picking_prefers_the_unit_in_front_of_a_building() {
        let id = |n: u32| Eid((1 << 30) | n);
        let picks = [
            Pick { id: id(1), at: Vec3::new(5.0, 0.0, 5.0), shape: Shape::Box { w: 4.0, d: 4.0, h: 2.0 } },
            Pick { id: id(2), at: Vec3::new(7.6, 0.2, 7.6), shape: Shape::Ball { r: 0.4 } },
            Pick { id: id(3), at: Vec3::new(1.0, 0.0, 9.0), shape: Shape::Post { r: 0.3, h: 2.0 } },
        ];
        let from = Vec3::new(15.0, 12.0, 15.0);
        let to = |p: Vec3| (p - from).normalize();
        assert_eq!(pick(&picks, from, to(Vec3::new(7.5, 0.25, 7.65))), Some(id(2)));
        assert_eq!(pick(&picks, from, to(Vec3::new(5.0, 1.9, 5.0))), Some(id(1)));
        assert_eq!(pick(&picks, from, to(Vec3::new(1.05, 1.4, 9.0))), Some(id(3)));
        assert_eq!(pick(&picks, from, to(Vec3::new(12.0, 0.0, 2.0))), None);
    }
}
