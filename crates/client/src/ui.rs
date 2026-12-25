//! Pointer, keyboard, selection and the command card. Knows nothing about
//! the browser; the page forwards events and draws what `hud` reports.

use crate::camera::{project, Camera};
use crate::cast::COLORS;
use crate::heights::Heights;
use crate::render::View;
use crate::scene::{pick, v2, Cue, Ghost, Overlay, Scene, Shape};
use crate::session::Session;
use glam::{Vec2, Vec3};
use instar_sim::command::{wall_line, Command, Formation, Verb};
use instar_sim::defs::*;
use instar_sim::fx::{Fx, V2};
use instar_sim::player::Control;
use instar_sim::slab::{EKind, Eid};
use instar_sim::world::*;
use serde_json::{json, Value};

pub const SHIFT: u32 = 1;
pub const CTRL: u32 = 2;
pub const ALT: u32 = 4;
const MAX_SEL: usize = 240;
const KEYS: [&str; 15] = ["Q", "W", "E", "R", "T", "A", "S", "D", "F", "G", "Z", "X", "C", "V", "B"];

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Mode {
    Normal,
    Place { kind: BuildingKind, rot: bool },
    AttackMove,
    AttackGround,
    Patrol,
    On(Verb),
    Rally,
    Ping,
}

struct Press {
    px: Vec2,
    dragged: bool,
    from: Option<(i16, i16)>,
}

pub struct Note {
    pub text: String,
    pub kind: &'static str,
    pub at: Option<Vec2>,
}

/// The things an input event may touch.
pub struct Hands<'a> {
    pub s: &'a mut Session,
    pub cam: &'a mut Camera,
    pub scene: &'a mut Scene,
    pub heights: &'a Heights,
    pub view: &'a View,
    /// Picture size in the same pixels as pointer events.
    pub size: Vec2,
    pub now: f64,
}

pub struct Ui {
    pub sel: Vec<Eid>,
    groups: Vec<Vec<Eid>>,
    pub hover: Eid,
    pub mode: Mode,
    page: Option<u8>,
    pub form: Formation,
    press: Option<Press>,
    pub ptr: Vec2,
    hover_ptr: Vec2,
    hover_tick: u32,
    last_click: (f64, Eid),
    last_group: (f64, usize),
    pub notes: Vec<Note>,
    pub pings: Vec<(Vec2, u8)>,
    alarm_at: Option<Vec2>,
    alarm_tick: u32,
    idle_at: usize,
    army_at: usize,
    home_at: usize,
    pub ghosts: Vec<Ghost>,
    pub watch: bool,
}

fn ndc(px: Vec2, size: Vec2) -> Vec2 {
    Vec2::new(px.x / size.x * 2.0 - 1.0, 1.0 - px.y / size.y * 2.0)
}
fn fx2(p: Vec2) -> V2 {
    V2::new(Fx((p.x * 65536.0) as i32), Fx((p.y * 65536.0) as i32))
}

/// Which voice answers.
fn voice(k: UnitKind, ack: bool) -> &'static str {
    let i = match k {
        UnitKind::Forager => 0,
        UnitKind::Hornet => 6,
        UnitKind::OrchidMantis => 7,
        k if k.is(class::PRIEST) => 5,
        k if k.is(class::SIEGE) => 4,
        k if k.is(class::BEETLE) => 3,
        k if k.is(class::RANGED) => 2,
        k if k.is(class::HERD) => return "sel_aphid",
        k if k.is(class::BEAST) => return "sel_beast",
        _ => 1,
    };
    if ack {
        ["ack_worker", "ack_infantry", "ack_ranged", "ack_beetle", "ack_siege", "ack_priest", "ack_hornet", "ack_mantis"][i]
    } else {
        ["sel_worker", "sel_infantry", "sel_ranged", "sel_beetle", "sel_siege", "sel_priest", "sel_hornet", "sel_mantis"][i]
    }
}

pub fn unit_name(w: &World, u: &Unit) -> &'static str {
    let d = u.kind.def();
    let t = w.ustats(u).tier as usize;
    if t == 0 { d.name } else { d.tiers.get(t).copied().unwrap_or(d.name) }
}

impl Default for Ui {
    fn default() -> Self {
        Ui {
            sel: vec![],
            groups: vec![vec![]; 10],
            hover: Eid::NONE,
            mode: Mode::Normal,
            page: None,
            form: Formation::Line,
            press: None,
            ptr: Vec2::ZERO,
            hover_ptr: Vec2::splat(-1.0),
            hover_tick: 0,
            last_click: (0.0, Eid::NONE),
            last_group: (0.0, 99),
            notes: vec![],
            pings: vec![],
            alarm_at: None,
            alarm_tick: 0,
            idle_at: 0,
            army_at: 0,
            home_at: 0,
            ghosts: vec![],
            watch: false,
        }
    }
}

impl Ui {
    // ------------------------------------------------------------ helpers

    fn say(h: &mut Hands, key: &'static str, gain: f32) {
        h.scene.cues.push(Cue { key, at: None, gain });
    }
    pub fn note(&mut self, text: impl Into<String>, kind: &'static str, at: Option<Vec2>) {
        self.notes.push(Note { text: text.into(), kind, at });
    }
    fn can_act(&self, w: &World, me: u8) -> bool {
        !self.watch && w.winner.is_none() && w.players.get(me as usize).is_some_and(|p| p.alive)
    }

    /// Own units in the selection.
    fn mine(&self, s: &Session) -> Vec<Eid> {
        self.sel.iter().copied().filter(|i| s.w.units.get(*i).is_some_and(|u| u.owner == s.me)).collect()
    }
    fn my_blds(&self, s: &Session) -> Vec<Eid> {
        self.sel.iter().copied().filter(|i| s.w.blds.get(*i).is_some_and(|b| b.owner == s.me)).collect()
    }
    fn foragers(&self, s: &Session) -> Vec<Eid> {
        self.mine(s).into_iter().filter(|i| s.w.units.get(*i).unwrap().kind == UnitKind::Forager).collect()
    }

    fn ground(&self, h: &Hands, px: Vec2) -> Option<Vec2> {
        let (o, d) = h.cam.ray(ndc(px, h.size));
        let p = h.heights.hit(o, d).unwrap_or_else(|| o + d * (o.y / (-d.y).max(0.05)));
        let q = Vec2::new(p.x, p.z);
        h.heights.inside(q).then_some(q)
    }
    fn under(&self, h: &Hands, px: Vec2) -> Option<Eid> {
        let (o, d) = h.cam.ray(ndc(px, h.size));
        pick(&h.scene.picks, o, d)
    }

    pub fn set_sel(&mut self, h: &mut Hands, ids: Vec<Eid>, sound: bool) {
        self.sel = ids;
        self.sel.truncate(MAX_SEL);
        self.page = None;
        self.mode = Mode::Normal;
        if !sound {
            return;
        }
        if let Some(id) = self.sel.first() {
            if let Some(u) = h.s.w.units.get(*id) {
                let k = voice(u.kind, false);
                Self::say(h, k, 0.6);
            } else {
                Self::say(h, "click", 0.4);
            }
        }
    }

    /// Drop what has died or slipped out of sight.
    fn prune(&mut self, s: &Session) {
        let ok = |id: &Eid| match id.kind() {
            EKind::Unit => s.w.units.get(*id).is_some_and(|u| {
                u.alive() && u.inside.is_none() && (u.owner == s.me || self.watch || s.w.can_target(s.me, *id))
            }),
            EKind::Building => s.w.blds.get(*id).is_some(),
            EKind::Node => s.w.nodes.get(*id).is_some(),
            EKind::None => false,
        };
        let n = self.sel.len();
        let kept: Vec<Eid> = self.sel.iter().copied().filter(ok).collect();
        if kept.len() != n {
            self.sel = kept;
            if self.sel.is_empty() {
                self.page = None;
                if !matches!(self.mode, Mode::Ping) {
                    self.mode = Mode::Normal;
                }
            }
        }
        for g in &mut self.groups {
            g.retain(|id| match id.kind() {
                EKind::Unit => s.w.units.get(*id).is_some_and(|u| u.owner == s.me && u.alive()),
                _ => s.w.blds.get(*id).is_some_and(|b| b.owner == s.me),
            });
        }
    }

    // ------------------------------------------------------------ pointer

    pub fn pointer_move(&mut self, _h: &mut Hands, px: Vec2) {
        self.ptr = px;
        if let Some(p) = &mut self.press {
            if (px - p.px).length() > 6.0 {
                p.dragged = true;
            }
        }
    }

    pub fn drag_box(&self) -> Option<(Vec2, Vec2)> {
        let p = self.press.as_ref()?;
        (p.dragged && !matches!(self.mode, Mode::Place { .. })).then(|| (p.px.min(self.ptr), p.px.max(self.ptr)))
    }

    pub fn left_down(&mut self, h: &mut Hands, px: Vec2, _mods: u32) {
        self.ptr = px;
        let from = match self.mode {
            Mode::Place { .. } => self.ground(h, px).map(|p| (p.x as i16, p.y as i16)),
            _ => None,
        };
        self.press = Some(Press { px, dragged: false, from });
    }

    pub fn left_up(&mut self, h: &mut Hands, px: Vec2, mods: u32) {
        self.ptr = px;
        let Some(p) = self.press.take() else { return };
        match self.mode {
            Mode::Place { kind, rot } => self.put_down(h, kind, rot, p.from, px, mods),
            Mode::Normal => {
                if p.dragged {
                    self.sweep(h, p.px.min(px), p.px.max(px), mods);
                } else {
                    self.click(h, px, mods);
                }
            }
            m => self.aim(h, m, px, mods),
        }
    }

    pub fn cancel_press(&mut self) {
        self.press = None;
    }

    fn click(&mut self, h: &mut Hands, px: Vec2, mods: u32) {
        let hit = self.under(h, px);
        let twice = h.now - self.last_click.0 < 380.0 && hit == Some(self.last_click.1);
        self.last_click = (h.now, hit.unwrap_or(Eid::NONE));
        let Some(id) = hit else {
            if mods & (SHIFT | CTRL) == 0 {
                self.set_sel(h, vec![], false);
            }
            return;
        };
        let me = h.s.me;
        let own_unit = h.s.w.units.get(id).filter(|u| u.owner == me).map(|u| u.kind);
        let own_bld = h.s.w.blds.get(id).filter(|b| b.owner == me).map(|b| b.kind);
        // Double click, or control: everything of that kind in view.
        if twice || (mods & CTRL != 0 && own_unit.is_some()) {
            let like: Vec<Eid> = h
                .scene
                .picks
                .iter()
                .filter(|p| self.on_screen(h, p.at))
                .map(|p| p.id)
                .filter(|i| match (own_unit, own_bld) {
                    (Some(k), _) => h.s.w.units.get(*i).is_some_and(|u| u.owner == me && u.kind == k),
                    (_, Some(k)) => h.s.w.blds.get(*i).is_some_and(|b| b.owner == me && b.kind == k),
                    _ => *i == id,
                })
                .collect();
            let mut all = if mods & SHIFT != 0 { self.sel.clone() } else { vec![] };
            for i in like {
                if !all.contains(&i) {
                    all.push(i);
                }
            }
            self.set_sel(h, all, true);
            return;
        }
        if mods & SHIFT != 0 && own_unit.is_some() && self.sel.iter().all(|i| h.s.w.units.get(*i).is_some_and(|u| u.owner == me)) {
            let mut all = self.sel.clone();
            match all.iter().position(|i| *i == id) {
                Some(i) => {
                    all.remove(i);
                }
                None => all.push(id),
            }
            self.set_sel(h, all, true);
            return;
        }
        self.set_sel(h, vec![id], true);
    }

    fn on_screen(&self, h: &Hands, at: Vec3) -> bool {
        project(h.view, h.size, at).is_some_and(|p| p.x >= 0.0 && p.y >= 0.0 && p.x <= h.size.x && p.y <= h.size.y)
    }

    /// Box selection: fighters first, then workers, then buildings.
    fn sweep(&mut self, h: &mut Hands, lo: Vec2, hi: Vec2, mods: u32) {
        let me = h.s.me;
        let (mut army, mut crew, mut herd, mut blds) = (vec![], vec![], vec![], vec![]);
        for p in &h.scene.picks {
            let up = match p.shape {
                Shape::Box { h, .. } => h * 0.4,
                _ => 0.0,
            };
            let Some(q) = project(h.view, h.size, p.at + Vec3::Y * up) else { continue };
            if q.x < lo.x || q.y < lo.y || q.x > hi.x || q.y > hi.y {
                continue;
            }
            if let Some(u) = h.s.w.units.get(p.id).filter(|u| u.owner == me) {
                match u.kind {
                    UnitKind::Forager => crew.push(p.id),
                    k if k.is(class::HERD) => herd.push(p.id),
                    _ => army.push(p.id),
                }
            } else if h.s.w.blds.get(p.id).is_some_and(|b| b.owner == me) {
                blds.push(p.id);
            }
        }
        let mut ids = if mods & ALT != 0 {
            army.into_iter().chain(crew).collect()
        } else if !army.is_empty() {
            army
        } else if !crew.is_empty() {
            crew
        } else if !herd.is_empty() {
            herd
        } else {
            let k = blds.first().and_then(|b| h.s.w.blds.get(*b)).map(|b| b.kind);
            blds.into_iter().filter(|b| h.s.w.blds.get(*b).map(|b| b.kind) == k).collect::<Vec<_>>()
        };
        if mods & SHIFT != 0 {
            let mut all: Vec<Eid> = self.sel.iter().copied().filter(|i| i.is_unit()).collect();
            ids.retain(|i| i.is_unit() && !all.contains(i));
            all.append(&mut ids);
            ids = all;
        }
        ids.sort_by_key(|i| h.s.w.units.get(*i).map_or(0, |u| rank(u.kind)));
        self.set_sel(h, ids, true);
    }

    pub fn right_click(&mut self, h: &mut Hands, px: Vec2, mods: u32) {
        self.ptr = px;
        if self.mode != Mode::Normal {
            self.mode = Mode::Normal;
            self.press = None;
            Self::say(h, "click", 0.3);
            return;
        }
        if self.press.take().is_some() || !self.can_act(&h.s.w, h.s.me) {
            return;
        }
        let queue = mods & SHIFT != 0;
        let hit = self.under(h, px).filter(|id| !self.sel.contains(id));
        let units = self.mine(h.s);
        if units.is_empty() {
            let blds = self.my_blds(h.s);
            if !blds.is_empty() {
                self.rally(h, blds, hit, px);
            }
            return;
        }
        let lead = h.s.w.units.get(units[0]).unwrap().kind;
        let useful = hit.filter(|id| {
            let army = units.iter().any(|u| h.s.w.intent(*u, *id).is_some());
            let node = h.s.w.nodes.get(*id).is_some_and(|n| n.kind != NodeKind::Landmark);
            army || (node && units.iter().any(|u| h.s.w.intent(*u, *id).is_some()))
        });
        if let Some(id) = useful {
            let hostile = self.owner_of(&h.s.w, id).is_some_and(|o| h.s.w.hostile(h.s.me, o));
            let at = self.center_of(&h.s.w, id);
            h.scene.mark(at, if hostile { [1.0, 0.22, 0.12] } else { [0.55, 1.0, 0.45] });
            h.s.order(Command::Smart { units, target: id, queue });
        } else {
            let Some(p) = self.ground(h, px) else { return };
            h.scene.mark(p, [0.55, 1.0, 0.45]);
            h.s.order(Command::Move { units, to: fx2(p), form: self.form, attack: false, queue });
        }
        Self::say(h, voice(lead, true), 0.55);
    }

    fn rally(&mut self, h: &mut Hands, blds: Vec<Eid>, hit: Option<Eid>, px: Vec2) {
        let Some(p) = hit.map(|i| self.center_of(&h.s.w, i)).or_else(|| self.ground(h, px)) else { return };
        h.scene.mark(p, [1.0, 0.9, 0.5]);
        Self::say(h, "place", 0.3);
        h.s.order(Command::Rally { buildings: blds, to: fx2(p), target: hit.unwrap_or(Eid::NONE) });
    }

    /// A click while a targeted command is armed.
    fn aim(&mut self, h: &mut Hands, m: Mode, px: Vec2, mods: u32) {
        let queue = mods & SHIFT != 0;
        let hit = self.under(h, px);
        let Some(p) = self.ground(h, px) else { return };
        if m == Mode::Ping {
            self.pings.push((p, h.s.me));
            self.mode = Mode::Normal;
            return;
        }
        if m == Mode::Rally {
            let b = self.my_blds(h.s);
            self.rally(h, b, hit, px);
            self.mode = Mode::Normal;
            return;
        }
        let units = self.mine(h.s);
        if units.is_empty() {
            self.mode = Mode::Normal;
            return;
        }
        let lead = h.s.w.units.get(units[0]).unwrap().kind;
        let foe = hit.filter(|id| self.owner_of(&h.s.w, *id).is_some_and(|o| h.s.w.hostile(h.s.me, o)));
        let red = [1.0, 0.22, 0.12];
        match m {
            Mode::AttackMove => {
                if let Some(t) = foe {
                    h.scene.mark(self.center_of(&h.s.w, t), red);
                    h.s.order(Command::Do { units, verb: Verb::Attack, target: t, queue });
                } else {
                    h.scene.mark(p, red);
                    h.s.order(Command::Move { units, to: fx2(p), form: self.form, attack: true, queue });
                }
            }
            Mode::AttackGround => {
                h.scene.mark(p, red);
                h.s.order(Command::AttackGround { units, at: fx2(p) });
            }
            Mode::Patrol => {
                h.scene.mark(p, [0.5, 0.8, 1.0]);
                h.s.order(Command::Patrol { units, to: fx2(p), queue });
            }
            Mode::On(verb) => {
                let Some(t) = hit else {
                    self.note("Hãy chọn mục tiêu cho lệnh này.", "warn", None);
                    Self::say(h, "error", 0.5);
                    return;
                };
                h.scene.mark(self.center_of(&h.s.w, t), [0.5, 0.8, 1.0]);
                h.s.order(Command::Do { units, verb, target: t, queue });
            }
            _ => {}
        }
        Self::say(h, voice(lead, true), 0.55);
        if !queue {
            self.mode = Mode::Normal;
        }
    }

    /// A finger has no second button: with our own units in hand, a tap on
    /// anything else is an order.
    pub fn tap(&mut self, h: &mut Hands, px: Vec2, mods: u32) {
        self.ptr = px;
        let me = h.s.me;
        let ours = self.under(h, px).is_some_and(|id| self.owner_of(&h.s.w, id) == Some(me));
        let order = self.mode == Mode::Normal && !ours && self.can_act(&h.s.w, me) && !self.mine(h.s).is_empty();
        if order {
            self.right_click(h, px, mods);
        } else {
            self.left_down(h, px, mods);
            self.left_up(h, px, mods);
        }
    }

    /// A click on the little map: orders with the right button, targets with
    /// the left. False when the page should move the camera instead.
    pub fn map_order(&mut self, h: &mut Hands, to: Vec2, left: bool, mods: u32) -> bool {
        let to = to.clamp(Vec2::splat(0.6), Vec2::new(h.s.w.map.w as f32, h.s.w.map.h as f32) - 0.6);
        if self.mode == Mode::Ping {
            self.pings.push((to, h.s.me));
            self.mode = Mode::Normal;
            return true;
        }
        if !self.can_act(&h.s.w, h.s.me) || (left && !matches!(self.mode, Mode::AttackMove | Mode::Patrol | Mode::AttackGround)) {
            return false;
        }
        let queue = mods & SHIFT != 0;
        let units = self.mine(h.s);
        if units.is_empty() {
            let blds = self.my_blds(h.s);
            if left || blds.is_empty() {
                return false;
            }
            h.s.order(Command::Rally { buildings: blds, to: fx2(to), target: Eid::NONE });
            return true;
        }
        let lead = h.s.w.units.get(units[0]).unwrap().kind;
        let mode = if left { self.mode } else { Mode::Normal };
        h.s.order(match mode {
            Mode::Patrol => Command::Patrol { units, to: fx2(to), queue },
            Mode::AttackGround => Command::AttackGround { units, at: fx2(to) },
            m => Command::Move { units, to: fx2(to), form: self.form, attack: m == Mode::AttackMove, queue },
        });
        h.scene.mark(to, if mode == Mode::Normal { [0.55, 1.0, 0.45] } else { [1.0, 0.22, 0.12] });
        Self::say(h, voice(lead, true), 0.55);
        if !queue {
            self.mode = Mode::Normal;
        }
        true
    }

    // ------------------------------------------------------------ building

    fn plot(kind: BuildingKind, rot: bool, p: Vec2) -> (i32, i32) {
        let (w, h) = kind.footprint(rot);
        ((p.x - w as f32 * 0.5 + 0.5).floor() as i32, (p.y - h as f32 * 0.5 + 0.5).floor() as i32)
    }

    /// Gates line up with the wall they are placed on.
    fn gate_turn(w: &World, me: u8, p: Vec2, rot: bool) -> bool {
        let at = |x: i32, y: i32| {
            w.map.inside(x, y) && w.blds.get(w.map.occ[w.map.at(x, y)]).is_some_and(|b| b.owner == me && b.kind.is_wall())
        };
        let (x, y) = (p.x as i32, p.y as i32);
        let ew = at(x - 1, y) as i32 + at(x + 1, y) as i32 + at(x - 2, y) as i32 + at(x + 2, y) as i32;
        let ns = at(x, y - 1) as i32 + at(x, y + 1) as i32 + at(x, y - 2) as i32 + at(x, y + 2) as i32;
        if ew == ns { rot } else { ns > ew }
    }

    fn put_down(&mut self, h: &mut Hands, kind: BuildingKind, rot: bool, from: Option<(i16, i16)>, px: Vec2, mods: u32) {
        let queue = mods & SHIFT != 0;
        let units = self.foragers(h.s);
        let me = h.s.me;
        let Some(p) = self.ground(h, px) else { return };
        if units.is_empty() {
            self.mode = Mode::Normal;
            return;
        }
        let cost = h.s.w.mods(me).blds[kind as usize].cost;
        if !afford(&h.s.w.players[me as usize].res, &cost) {
            self.short(h, &cost);
            return;
        }
        if kind.is_wall() && !kind.is_gate() {
            let to = (p.x as i16, p.y as i16);
            let from = from.unwrap_or(to);
            if !wall_line(from, to).iter().any(|(x, y)| h.s.w.can_place(me, kind, *x, *y, false)) {
                self.note("Không thể xây ở vị trí đó.", "warn", None);
                Self::say(h, "error", 0.5);
                return;
            }
            h.s.order(Command::Wall { units, kind, from, to, queue });
        } else {
            let rot = kind.is_gate() && Self::gate_turn(&h.s.w, me, p, rot);
            let (x, y) = Self::plot(kind, rot, p);
            if !h.s.w.can_place(me, kind, x, y, rot) {
                self.note("Không thể xây ở vị trí đó.", "warn", None);
                Self::say(h, "error", 0.5);
                return;
            }
            h.s.order(Command::Build { units, kind, x: x as i16, y: y as i16, rot, queue });
        }
        Self::say(h, "ack_worker", 0.45);
        if !queue {
            self.mode = Mode::Normal;
            self.page = None;
        }
    }

    fn short(&mut self, h: &mut Hands, cost: &Cost) {
        let have = h.s.w.players[h.s.me as usize].res;
        let miss: Vec<String> = RES
            .iter()
            .filter(|r| have[**r as usize] < cost[**r as usize])
            .map(|r| format!("{} {}", cost[*r as usize] - have[*r as usize], r.name().to_lowercase()))
            .collect();
        self.note(format!("Cần thêm {}.", miss.join(" và ")), "warn", None);
        Self::say(h, "error", 0.5);
    }

    // ------------------------------------------------------------ per frame

    pub fn update(&mut self, h: &mut Hands) {
        self.prune(h.s);
        let busy = self.press.as_ref().is_some_and(|p| p.dragged);
        self.hover_tick = self.hover_tick.wrapping_add(1);
        if busy {
            self.hover = Eid::NONE;
        } else if self.ptr != self.hover_ptr || self.hover_tick % 4 == 0 {
            self.hover_ptr = self.ptr;
            self.hover = self.under(h, self.ptr).unwrap_or(Eid::NONE);
        }
        self.ghosts.clear();
        if let Mode::Place { kind, rot } = self.mode {
            self.hover = Eid::NONE;
            if self.foragers(h.s).is_empty() {
                self.mode = Mode::Normal;
                return;
            }
            let Some(p) = self.ground(h, self.ptr) else { return };
            let me = h.s.me;
            if kind.is_wall() && !kind.is_gate() {
                let to = (p.x as i16, p.y as i16);
                let from = self.press.as_ref().and_then(|p| p.from).unwrap_or(to);
                let cost = h.s.w.mods(me).blds[kind as usize].cost;
                let mut purse = h.s.w.players[me as usize].res;
                for (x, y) in wall_line(from, to) {
                    let ok = h.s.w.can_place(me, kind, x, y, false) && afford(&purse, &cost);
                    if ok {
                        purse.iter_mut().zip(&cost).for_each(|(a, b)| *a -= b);
                    }
                    self.ghosts.push(Ghost { kind, x, y, rot: false, ok });
                }
            } else {
                let rot = kind.is_gate() && Self::gate_turn(&h.s.w, me, p, rot);
                let (x, y) = Self::plot(kind, rot, p);
                self.ghosts.push(Ghost { kind, x, y, rot, ok: h.s.w.can_place(me, kind, x, y, rot) });
            }
        }
    }

    pub fn overlay(&mut self, h: &Hands, bars: bool) -> Overlay {
        let aim = (self.mode == Mode::AttackGround).then(|| self.ground(h, self.ptr)).flatten().map(|p| (p, 1.0));
        Overlay { selected: self.sel.clone(), hover: self.hover, ghosts: std::mem::take(&mut self.ghosts), bars_for_all: bars, aim, plain: false }
    }

    pub fn cursor(&self, s: &Session) -> &'static str {
        match self.mode {
            Mode::Place { .. } => return "build",
            Mode::AttackMove | Mode::AttackGround => return "attack",
            Mode::Normal => {}
            _ => return "target",
        }
        if !self.can_act(&s.w, s.me) || self.hover.is_none() {
            return "default";
        }
        let Some(u) = self.sel.iter().find(|i| s.w.units.get(**i).is_some_and(|u| u.owner == s.me)) else { return "pick" };
        match s.w.intent(*u, self.hover) {
            Some(Order::Attack { .. }) => "attack",
            Some(Order::Gather { .. }) => "gather",
            Some(Order::Build { .. } | Order::Repair { .. }) => "build",
            Some(Order::Mend { .. } | Order::Sway { .. }) => "glow",
            Some(Order::Enter { .. } | Order::Deliver | Order::Store { .. } | Order::Take { .. }) => "enter",
            _ => "pick",
        }
    }

    // ------------------------------------------------------------ keyboard

    /// True when the key was used.
    pub fn key(&mut self, h: &mut Hands, code: &str, mods: u32) -> bool {
        if let Some(d) = code.strip_prefix("Digit").and_then(|d| d.parse::<usize>().ok()) {
            self.group(h, d, mods);
            return true;
        }
        if let Some(c) = code.strip_prefix("Key") {
            if mods & CTRL != 0 {
                return false;
            }
            if let (Mode::Place { kind, rot }, "R") = (self.mode, c) {
                self.mode = Mode::Place { kind, rot: !rot };
                return true;
            }
            if let Some(slot) = KEYS.iter().position(|k| *k == c) {
                let card = self.card(h.s);
                // Giving something up takes the Delete key, never a slip.
                let Some(item) = card.iter().find(|i| i["slot"] == slot && i["act"] != "delete") else { return false };
                let act = item["act"].as_str().unwrap_or("").to_string();
                self.act(h, &act, mods);
                return true;
            }
            if c == "H" {
                self.home(h);
                return true;
            }
            if c == "N" {
                self.set_sel(h, vec![], false);
                return true;
            }
            return false;
        }
        match code {
            "Escape" => {
                if self.mode != Mode::Normal {
                    self.mode = Mode::Normal;
                } else if self.page.is_some() {
                    self.page = None;
                } else if !self.sel.is_empty() {
                    self.set_sel(h, vec![], false);
                } else {
                    return false;
                }
                true
            }
            "Period" => {
                self.next_idle(h, mods & SHIFT != 0);
                true
            }
            "Comma" => {
                self.next_army(h, mods);
                true
            }
            "Space" => {
                if let Some(p) = self.alarm_at {
                    h.cam.look(p);
                } else if let Some(p) = self.sel.first().map(|i| self.center_of(&h.s.w, *i)) {
                    h.cam.look(p);
                }
                true
            }
            "Home" => {
                if let Some(id) = self.sel.first() {
                    h.cam.look(self.center_of(&h.s.w, *id));
                }
                true
            }
            "Delete" => {
                self.act(h, "delete", mods);
                true
            }
            _ => false,
        }
    }

    fn group(&mut self, h: &mut Hands, n: usize, mods: u32) {
        if mods & (CTRL | ALT) != 0 {
            let me = h.s.me;
            let own: Vec<Eid> = self
                .sel
                .iter()
                .copied()
                .filter(|i| h.s.w.units.get(*i).is_some_and(|u| u.owner == me) || h.s.w.blds.get(*i).is_some_and(|b| b.owner == me))
                .collect();
            if !own.is_empty() {
                Self::say(h, "click", 0.4);
                self.groups[n] = own;
            }
            return;
        }
        let g: Vec<Eid> = self.groups[n].iter().copied().filter(|i| h.s.w.units.get(*i).is_none_or(|u| u.inside.is_none())).collect();
        if g.is_empty() {
            return;
        }
        if mods & SHIFT != 0 {
            let mut all = self.sel.clone();
            all.extend(g.into_iter().filter(|i| !self.sel.contains(i)));
            self.set_sel(h, all, true);
            return;
        }
        if self.last_group.1 == n && h.now - self.last_group.0 < 420.0 {
            h.cam.look(self.middle(&h.s.w, &g));
        }
        self.last_group = (h.now, n);
        self.set_sel(h, g, true);
    }

    fn middle(&self, w: &World, ids: &[Eid]) -> Vec2 {
        ids.iter().map(|i| self.center_of(w, *i)).sum::<Vec2>() / ids.len().max(1) as f32
    }

    pub fn next_idle(&mut self, h: &mut Hands, all: bool) {
        let me = h.s.me;
        let ids: Vec<Eid> = h.s.w.owned(me).filter(|u| u.kind == UnitKind::Forager && u.is_idle()).map(|u| u.id).collect();
        self.cycle(h, ids, all, false);
    }
    /// The next idle soldier, with Shift all of them, with Ctrl the whole army.
    pub fn next_army(&mut self, h: &mut Hands, mods: u32) {
        let me = h.s.me;
        let whole = mods & CTRL != 0;
        let ids: Vec<Eid> = h.s.w.owned(me).filter(|u| u.kind.is_military() && u.inside.is_none() && (whole || u.is_idle())).map(|u| u.id).collect();
        self.cycle(h, ids, whole || mods & SHIFT != 0, true);
    }
    fn cycle(&mut self, h: &mut Hands, ids: Vec<Eid>, all: bool, army: bool) {
        if ids.is_empty() {
            return;
        }
        if all {
            let p = self.middle(&h.s.w, &ids);
            self.set_sel(h, ids, true);
            h.cam.look(p);
            return;
        }
        let at = if army { &mut self.army_at } else { &mut self.idle_at };
        *at = (*at + 1) % ids.len();
        let id = ids[*at];
        h.cam.look(self.center_of(&h.s.w, id));
        self.set_sel(h, vec![id], true);
    }
    pub fn home(&mut self, h: &mut Hands) {
        let ids: Vec<Eid> = h.s.w.owned_blds(h.s.me).filter(|b| b.kind == BuildingKind::GreatMound).map(|b| b.id).collect();
        if ids.is_empty() {
            return;
        }
        self.home_at = (self.home_at + 1) % ids.len();
        let id = ids[self.home_at];
        let again = self.sel == [id];
        self.set_sel(h, vec![id], true);
        if again || ids.len() > 1 {
            h.cam.look(self.center_of(&h.s.w, id));
        }
    }
    /// Nút Đại Ổ Kiến bên bản đồ mini luôn chọn và đưa góc nhìn về ổ.
    pub fn go_home(&mut self, h: &mut Hands) {
        self.home(h);
        if let Some(id) = self.sel.first() {
            h.cam.look(self.center_of(&h.s.w, *id));
        }
    }
    pub fn screen_army(&mut self, h: &mut Hands) {
        let me = h.s.me;
        let mut ids: Vec<Eid> = h
            .scene
            .picks
            .iter()
            .filter(|p| self.on_screen(h, p.at))
            .map(|p| p.id)
            .filter(|i| h.s.w.units.get(*i).is_some_and(|u| u.owner == me && u.kind.is_military() && u.inside.is_none()))
            .collect();
        ids.sort_unstable();
        ids.dedup();
        if ids.is_empty() {
            let has_any = h.s.w.owned(me).any(|u| u.kind.is_military() && u.inside.is_none());
            self.note(
                if has_any {
                    "Không có quân chiến đấu trong khung hình. Bấm nút Quân rảnh trên bản đồ để nhảy tới."
                } else {
                    "Bạn chưa có quân chiến đấu. Hãy xây Hố Luyện Hàm để chiêu mộ."
                },
                "warn",
                None,
            );
            Self::say(h, "error", 0.4);
            return;
        }
        ids.sort_by_key(|i| h.s.w.units.get(*i).map_or(0, |u| rank(u.kind)));
        self.set_sel(h, ids, true);
    }
    pub fn clear_sel(&mut self, h: &mut Hands) {
        self.press = None;
        self.mode = Mode::Normal;
        self.page = None;
        self.set_sel(h, vec![], false);
    }

    // ------------------------------------------------------------ actions

    /// Run a button of the command card, by its id.
    pub fn act(&mut self, h: &mut Hands, id: &str, mods: u32) {
        if !self.can_act(&h.s.w, h.s.me) {
            return;
        }
        let (verb, arg) = id.split_once(':').unwrap_or((id, ""));
        let n: usize = arg.parse().unwrap_or(0);
        let me = h.s.me;
        let units = self.mine(h.s);
        let blds = self.my_blds(h.s);
        let first = blds.first().copied().unwrap_or(Eid::NONE);
        match verb {
            "page" => self.page = Some(n as u8),
            "back" => self.page = None,
            "build" => {
                let Some(kind) = BuildingKind::from_u8(n as u8) else { return };
                if !h.s.w.building_unlocked(me, kind) {
                    self.note(why_building(&h.s.w, me, kind), "warn", None);
                    Self::say(h, "error", 0.5);
                    return;
                }
                let cost = h.s.w.mods(me).blds[n].cost;
                if !afford(&h.s.w.players[me as usize].res, &cost) {
                    self.short(h, &cost);
                    return;
                }
                self.mode = Mode::Place { kind, rot: false };
            }
            "train" => {
                let Some(unit) = UnitKind::from_u8(n as u8) else { return };
                if !h.s.w.unit_unlocked(me, unit) {
                    self.note(format!("Cần đạt giai đoạn {}.", AGES[unit.def().age as usize]), "warn", None);
                    Self::say(h, "error", 0.5);
                    return;
                }
                let cost = h.s.w.mods(me).units[n].cost;
                if !afford(&h.s.w.players[me as usize].res, &cost) {
                    self.short(h, &cost);
                    return;
                }
                let count = if mods & SHIFT != 0 { 5 } else { 1 };
                // Spread the work over all selected buildings of the right kind.
                let mut load: Vec<(usize, Eid)> = blds
                    .iter()
                    .filter_map(|b| h.s.w.blds.get(*b))
                    .filter(|b| b.built && unit.def().at == Some(b.kind))
                    .map(|b| (b.queue.len(), b.id))
                    .collect();
                for _ in 0..count {
                    let Some(b) = load.iter_mut().min_by_key(|x| x.0) else { return };
                    b.0 += 1;
                    let building = b.1;
                    h.s.order(Command::Train { building, unit, count: 1 });
                }
                Self::say(h, "click", 0.35);
            }
            "tech" => {
                let Some(tech) = Tech::from_u8(n as u8) else { return };
                if let Some(why) = why_tech(&h.s.w, me, tech) {
                    self.note(why, "warn", None);
                    Self::say(h, "error", 0.5);
                    return;
                }
                let cost = h.s.w.players[me as usize].tech_cost(tech);
                if !afford(&h.s.w.players[me as usize].res, &cost) {
                    self.short(h, &cost);
                    return;
                }
                let b = blds
                    .iter()
                    .filter_map(|b| h.s.w.blds.get(*b))
                    .filter(|b| b.built && b.kind == tech.def().at)
                    .min_by_key(|b| b.queue.len())
                    .map(|b| b.id);
                if let Some(building) = b {
                    h.s.order(Command::Research { building, tech });
                    Self::say(h, "click", 0.35);
                }
            }
            "unq" => {
                h.s.order(Command::Cancel { building: first, slot: n as u8 });
                Self::say(h, "click", 0.35);
            }
            "amove" => self.mode = Mode::AttackMove,
            "aground" => self.mode = Mode::AttackGround,
            "patrol" => self.mode = Mode::Patrol,
            "guard" => self.mode = Mode::On(Verb::Guard),
            "repair" => self.mode = Mode::On(Verb::Repair),
            "enter" => self.mode = Mode::On(Verb::Enter),
            "mend" => self.mode = Mode::On(Verb::Mend),
            "sway" => self.mode = Mode::On(Verb::Sway),
            "rally" => self.mode = Mode::Rally,
            "stop" => h.s.order(Command::Stop { units }),
            "deliver" => h.s.order(Command::Deliver { units }),
            "drop" => h.s.order(Command::DropHeart { units }),
            "stance" => h.s.order(Command::Stance { units, stance: STANCES[n.min(3)].0 }),
            "form" => {
                self.form = [Formation::Line, Formation::Box, Formation::Loose][n.min(2)];
                if units.len() > 1 {
                    // Fall in where you stand.
                    let to = self.middle(&h.s.w, &units);
                    h.s.order(Command::Move { units, to: fx2(to), form: self.form, attack: false, queue: false });
                }
            }
            "delete" => {
                let ids: Vec<Eid> = if units.is_empty() { blds } else { units };
                if ids.is_empty() {
                    return;
                }
                // One at a time unless shift is held, so a slip costs little.
                let ids = if mods & SHIFT != 0 { ids } else { vec![ids[0]] };
                h.s.order(Command::Delete { ids });
            }
            "eject" => blds.iter().for_each(|b| h.s.order(Command::Eject { building: *b })),
            "bell" => {
                let on = !h.s.w.players[me as usize].bell;
                h.s.order(Command::Bell { on });
            }
            "lock" => {
                let locked = !h.s.w.blds.get(first).is_some_and(|b| b.locked);
                blds.iter().for_each(|b| h.s.order(Command::GateLock { building: *b, locked }));
            }
            "buy" | "sell" => {
                h.s.order(Command::Trade { buy: verb == "buy", res: RES[n.min(3)] });
                Self::say(h, "deliver", 0.4);
            }
            "one" => {
                // A portrait in the selection panel.
                let Some(id) = self.sel.get(n).copied() else { return };
                if mods & SHIFT != 0 {
                    let rest = self.sel.iter().copied().filter(|i| *i != id).collect();
                    self.set_sel(h, rest, false);
                } else if mods & CTRL != 0 {
                    let kind = h.s.w.units.get(id).map(|u| u.kind);
                    let same = self.sel.iter().copied().filter(|i| h.s.w.units.get(*i).map(|u| u.kind) == kind).collect();
                    self.set_sel(h, same, true);
                } else {
                    self.set_sel(h, vec![id], true);
                }
            }
            _ => {}
        }
    }

    // ------------------------------------------------------------ card

    pub fn card(&self, s: &Session) -> Vec<Value> {
        let w = &s.w;
        if !self.can_act(w, s.me) || self.sel.is_empty() {
            return vec![];
        }
        let p = &w.players[s.me as usize];
        let mut out: Vec<Value> = vec![];
        let cmd = |slot: usize, act: &str, icon: &str, name: &str, desc: &str, on: bool| {
            let key = if act == "delete" { "Del" } else { KEYS[slot] };
            json!({"slot": slot, "act": act, "icon": icon, "name": name, "desc": desc, "key": key, "active": on, "ok": true, "kind": "cmd"})
        };
        let units = self.mine(s);
        if !units.is_empty() {
            let of = |k: u32| units.iter().any(|i| w.units.get(*i).unwrap().kind.is(k));
            let all = |f: &dyn Fn(&Unit) -> bool| units.iter().all(|i| f(w.units.get(*i).unwrap()));
            let workers = all(&|u| u.kind == UnitKind::Forager);
            if workers {
                if let Some(page) = self.page {
                    let kinds = ALL_BUILDINGS.iter().filter(|k| k.def().page == page);
                    for (slot, k) in kinds.enumerate().take(14) {
                        let d = k.def();
                        let cost = w.mods(s.me).blds[*k as usize].cost;
                        let open = w.building_unlocked(s.me, *k);
                        out.push(json!({
                            "slot": slot, "act": format!("build:{}", *k as u8), "icon": format!("b{}", *k as u8), "name": d.name,
                            "desc": d.desc, "key": KEYS[slot], "cost": cost, "ok": open && afford(&p.res, &cost), "locked": !open,
                            "why": if open { Value::Null } else { json!(why_building(w, s.me, *k)) }, "kind": "building",
                        }));
                    }
                    out.push(cmd(14, "back", "back", "Quay lại", "Trở về bảng lệnh chính.", false));
                    return out;
                }
                out.push(cmd(0, "page:0", "economy", "Xây: Kinh tế", "Nhà ở, kho chứa, chợ và nghiên cứu.", false));
                out.push(cmd(1, "page:1", "military", "Xây: Quân sự", "Trại lính, tháp canh, tường và Tháp Đỉnh.", false));
                out.push(cmd(2, "repair", "repair", "Sửa chữa", "Sửa công trình hoặc đơn vị công thành.", false));
                out.push(cmd(3, "enter", "enter", "Trú ẩn", "Vào trú trong Đại Ổ, tháp hoặc Tháp Đỉnh.", false));
                if !all(&|u| u.load == 0) {
                    out.push(cmd(4, "deliver", "deliver", "Nộp hàng", "Mang tài nguyên về kho rồi quay lại làm việc.", false));
                }
                out.push(cmd(5, "stop", "stop", "Dừng lại", "Ngừng mọi hành động hiện tại.", false));
                out.push(cmd(14, "delete", "delete", "Giải tán", "Xóa vĩnh viễn đơn vị này. Giữ Shift để xóa hết nhóm đang chọn.", false));
                return out;
            }
            let fighters = units.iter().any(|i| w.units.get(*i).unwrap().kind.is_military());
            if all(&|u| u.kind.is(class::HERD)) {
                out.push(cmd(5, "stop", "stop", "Dừng lại", "Đứng yên tại đây.", false));
                out.push(cmd(14, "delete", "delete", "Giải tán", "Xóa vĩnh viễn đơn vị này.", false));
                return out;
            }
            if fighters {
                out.push(cmd(0, "amove", "amove", "Tiến công", "Di chuyển và đánh mọi kẻ địch gặp trên đường.", self.mode == Mode::AttackMove));
                out.push(cmd(1, "patrol", "patrol", "Tuần tra", "Đi qua lại và tấn công kẻ địch thấy được.", self.mode == Mode::Patrol));
                out.push(cmd(2, "guard", "guard", "Hộ tống", "Đi theo và bảo vệ đồng minh.", self.mode == Mode::On(Verb::Guard)));
            }
            if units.iter().any(|i| matches!(w.units.get(*i).unwrap().kind, UnitKind::Bombardier | UnitKind::Cicada)) {
                out.push(cmd(3, "aground", "aground", "Pháo kích vùng", "Bắn vào một điểm bất kể có mục tiêu hay không.", self.mode == Mode::AttackGround));
            } else {
                out.push(cmd(3, "enter", "enter", "Trú ẩn", "Vào trong Đại Ổ, tháp hoặc Tháp Đỉnh.", false));
            }
            out.push(cmd(4, "stop", "stop", "Dừng lại", "Đứng yên và chờ kẻ địch tới gần.", false));
            if of(class::PRIEST) {
                out.push(cmd(0, "sway", "sway", "Mê hoặc", "Chiêu dụ quân địch về phe ta. Cần đầy ánh sáng.", false));
                out.push(cmd(1, "mend", "mend", "Chữa trị", "Hồi máu cho đồng minh bị thương.", false));
                if units.iter().any(|i| w.units.get(*i).unwrap().heart) {
                    out.push(cmd(2, "drop", "drop", "Đặt Trái Tim xuống", "Bỏ Trái Tim Hổ Phách tại đây.", false));
                }
            }
            if fighters {
                let stance = w.units.get(units[0]).unwrap().stance;
                for (i, (st, name, desc)) in STANCES.iter().enumerate() {
                    out.push(cmd(5 + i, &format!("stance:{i}"), ["aggressive", "defensive", "standground", "passive"][i], name, desc, stance == *st));
                }
            }
            if units.len() > 1 {
                for (i, (name, desc)) in FORMS.iter().enumerate() {
                    out.push(cmd(10 + i, &format!("form:{i}"), ["line", "box", "loose"][i], name, desc, self.form as usize == i));
                }
            }
            out.push(cmd(14, "delete", "delete", "Giải tán", "Xóa vĩnh viễn đơn vị này. Giữ Shift để xóa hết nhóm đang chọn.", false));
            // Later entries win a contested slot.
            let mut seen = [false; 15];
            out.reverse();
            out.retain(|v| !std::mem::replace(&mut seen[v["slot"].as_u64().unwrap() as usize], true));
            return out;
        }
        let blds = self.my_blds(s);
        let Some(b) = blds.first().and_then(|b| w.blds.get(*b)) else { return vec![] };
        if b.built {
            let mut slot = 0;
            for k in ALL_UNITS.iter().filter(|k| k.def().at == Some(b.kind)) {
                if k.is(class::UNIQUE) && p.faction.def().unique != *k {
                    continue;
                }
                let d = k.def();
                let st = &w.mods(s.me).units[*k as usize];
                let open = w.unit_unlocked(s.me, *k);
                let name = if st.tier == 0 { d.name } else { d.tiers.get(st.tier as usize).copied().unwrap_or(d.name) };
                out.push(json!({
                    "slot": slot, "act": format!("train:{}", *k as u8), "icon": format!("u{}", *k as u8), "name": name,
                    "desc": d.desc, "key": KEYS[slot], "cost": st.cost, "time": st.train / TICKS_PER_SEC, "ok": open && afford(&p.res, &st.cost),
                    "locked": !open, "why": if open { Value::Null } else { json!(format!("Cần đạt giai đoạn {}.", AGES[d.age as usize])) }, "kind": "unit",
                }));
                slot += 1;
            }
            // Studies start on their own row when there is room.
            let techs: Vec<Tech> = ALL_TECHS
                .iter()
                .copied()
                .filter(|t| {
                    let d = t.def();
                    d.at == b.kind && !p.has(*t) && !p.is_pending(*t) && d.faction.is_none_or(|f| f == p.faction) && d.needs.is_none_or(|n| p.has(n))
                })
                .collect();
            let room = if matches!(b.kind, BuildingKind::GreatMound) { 11 } else { 14 };
            if slot > 0 && slot <= 5 && techs.len() <= room - 5 {
                slot = 5;
            }
            for t in techs {
                if slot >= room {
                    break;
                }
                let d = t.def();
                let cost = p.tech_cost(t);
                let why = why_tech(w, s.me, t);
                out.push(json!({
                    "slot": slot, "act": format!("tech:{}", t as u8), "icon": format!("t{}", t as u8), "name": d.name, "desc": d.desc,
                    "key": KEYS[slot], "cost": cost, "time": d.time / TICKS_PER_SEC, "ok": why.is_none() && afford(&p.res, &cost),
                    "locked": why.is_some(), "why": why, "kind": "tech",
                }));
                slot += 1;
            }
            match b.kind {
                BuildingKind::GreatMound => out.push(cmd(11, "bell", "bell", if p.bell { "Báo an toàn" } else { "Báo động" }, "Gọi toàn bộ Kiến Thợ vào trú ẩn hoặc trở lại làm việc.", p.bell)),
                BuildingKind::ThornGate | BuildingKind::GritGate => out.push(cmd(0, "lock", "lock", if b.locked { "Mở khóa cổng" } else { "Khóa cổng" }, "Cổng khóa sẽ đóng kín cả với đồng minh.", b.locked)),
                BuildingKind::Exchange => {
                    for (buy, row) in [(true, 5), (false, 10)] {
                        for (c, r) in [Res::Nectar, Res::Fibre, Res::Grit].iter().enumerate() {
                            let price = w.price(buy, *r);
                            let name = r.name().to_lowercase();
                            let ok = if buy { p.res[2] >= price } else { p.res[*r as usize] >= 100 };
                            out.push(json!({
                                "slot": row + c, "act": format!("{}:{}", if buy { "buy" } else { "sell" }, *r as u8), "icon": format!("r{}", *r as u8),
                                "name": if buy { format!("Mua 100 {name}") } else { format!("Bán 100 {name}") },
                                "desc": if buy { format!("Trả {price} Nhựa Cây.") } else { format!("Nhận {price} Nhựa Cây.") },
                                "key": KEYS[row + c], "ok": ok, "kind": "trade", "badge": price,
                                "tag": if buy { "buy" } else { "sell" },
                            }));
                        }
                    }
                }
                _ => {}
            }
            if b.kind.def().garrison > 0 && blds.iter().any(|b| w.blds.get(*b).is_some_and(|b| !b.garrison.is_empty())) {
                out.push(cmd(12, "eject", "eject", "Thả quân ra", "Đưa tất cả cá thể đang trú ra ngoài.", false));
            }
            if ALL_UNITS.iter().any(|k| k.def().at == Some(b.kind)) {
                out.push(cmd(13, "rally", "rally", "Điểm tập kết", "Quân mới tạo sẽ đi tới đây (chuột phải cũng có tác dụng tương tự).", self.mode == Mode::Rally));
            }
        }
        out.push(cmd(14, "delete", "delete", if b.built { "Phá bỏ" } else { "Hủy xây" }, "Xóa vĩnh viễn công trình này.", false));
        out
    }

    // ------------------------------------------------------------ report

    pub fn center_of(&self, w: &World, id: Eid) -> Vec2 {
        match id.kind() {
            EKind::Unit => w.units.get(id).map(|u| v2(u.pos)),
            EKind::Building => w.blds.get(id).map(|b| v2(b.center())),
            EKind::Node => w.nodes.get(id).map(|n| v2(n.center())),
            EKind::None => None,
        }
        .unwrap_or(Vec2::ZERO)
    }
    fn owner_of(&self, w: &World, id: Eid) -> Option<u8> {
        w.units.get(id).map(|u| u.owner).or_else(|| w.blds.get(id).map(|b| b.owner))
    }

    pub fn top(&self, s: &Session) -> Value {
        let w = &s.w;
        let Some(p) = w.players.get(s.me as usize) else {
            return json!({"watch": true, "time": w.tick / TICKS_PER_SEC});
        };
        let mut crew = [0; 4];
        let (mut idle, mut army, mut total, mut biters) = (0, 0, 0, 0);
        for u in w.owned(s.me) {
            biters += (u.kind == UnitKind::Biter) as i32;
            if u.kind == UnitKind::Forager {
                total += 1;
                if let Some(Order::Gather { src, .. }) = u.orders.front() {
                    crew[src.res() as usize] += 1;
                } else if let (Some(Order::Deliver), Some(Order::Gather { src, .. })) = (u.orders.front(), u.orders.get(1)) {
                    crew[src.res() as usize] += 1;
                }
                idle += u.is_idle() as i32;
            } else if u.kind.is_military() && u.is_idle() {
                army += 1;
            }
        }
        // The moult under way, if any.
        let moult = w.owned_blds(s.me).flat_map(|b| b.queue.front()).find_map(|q| match q.make {
            Make::Tech(t) if t.is_moult() => Some(q.done as f32 / q.total.max(1) as f32),
            _ => None,
        });
        let (mut have, mut begun, mut placed) = ([0; BUILDING_KINDS], [0; BUILDING_KINDS], [0; BUILDING_KINDS]);
        for b in w.owned_blds(s.me) {
            placed[b.kind as usize] += 1;
            if b.built {
                have[b.kind as usize] += 1;
            } else {
                begun[b.kind as usize] += 1;
            }
        }
        json!({
            "have": have, "begun": begun, "placed": placed, "biters": biters, "res": p.res, "crew": crew, "pop": p.pop, "room": p.pop_room.min(w.cfg.pop_cap as i32), "cap": w.cfg.pop_cap,
            "age": p.age, "ageName": AGES[p.age as usize], "moult": moult.map(|m| (m * 100.0) as i32), "idle": idle, "army": army, "foragers": total,
            "time": w.tick / TICKS_PER_SEC, "bell": p.bell, "ready": w.moult_count(s.me).min(2),
        })
    }

    pub fn selection(&self, s: &Session) -> Value {
        let w = &s.w;
        if self.sel.is_empty() {
            return Value::Null;
        }
        if self.sel.len() > 1 && self.sel.iter().all(|i| i.is_unit()) {
            let list: Vec<Value> = self
                .sel
                .iter()
                .enumerate()
                .take(60)
                .filter_map(|(i, id)| {
                    let u = w.units.get(*id)?;
                    Some(json!([i, u.kind as u8, (u.hp * 100 / w.ustats(u).hp.max(1)).max(1)]))
                })
                .collect();
            let color = w.units.get(self.sel[0]).map_or(9, |u| color_of(w, u.owner));
            return json!({"many": list, "count": self.sel.len(), "color": color});
        }
        let id = self.sel[0];
        let who = |o: u8| match w.players.get(o as usize) {
            Some(p) => json!({"name": p.name, "color": p.color, "faction": p.faction.def().name}),
            None => json!({"name": "Hoang dã", "color": 9}),
        };
        if let Some(u) = w.units.get(id) {
            let st = w.ustats(u);
            let d = u.kind.def();
            let mut facts: Vec<Value> = vec![];
            let mut fact = |k: &str, icon: &str, v: String| facts.push(json!({"k": k, "i": icon, "v": v}));
            if st.attack > 0 {
                fact("Tấn công", "attack", format!("{}", st.attack));
            }
            fact("Giáp cận chiến / bắn", "armor", format!("{} / {}", st.armor[0], st.armor[1]));
            if st.range > Fx::ONE {
                fact("Tầm đánh", "range", format!("{}", (st.range.f32() * 10.0).round() / 10.0));
            }
            fact("Tốc độ", "speed", format!("{:.1}", st.speed.f32() * TICKS_PER_SEC as f32));
            if u.load > 0 {
                fact("Đang mang", "load", format!("{} {}", u.load, u.load_res.name().to_lowercase()));
            }
            if u.nectar > 0 {
                fact("Mật rệp", "load", format!("{}", u.nectar));
            }
            if u.kills > 0 {
                fact("Hạ gục", "kills", format!("{}", u.kills));
            }
            if u.kind == UnitKind::Luminary && u.owner == s.me {
                fact("Ánh sáng", "glow", format!("{}%", u.glow / 10));
            }
            return json!({
                "icon": format!("u{}", u.kind as u8), "name": unit_name(w, u), "who": who(u.owner), "hp": u.hp.max(0), "max": st.hp,
                "facts": facts, "desc": d.desc, "doing": if u.owner == s.me { doing(w, u) } else { "" }, "heart": u.heart, "tier": st.tier,
            });
        }
        if let Some(b) = w.blds.get(id) {
            let st = w.bstats(b);
            let d = b.kind.def();
            let mine = b.owner == s.me || self.watch;
            let mut facts: Vec<Value> = vec![];
            let mut fact = |k: &str, icon: &str, v: String| facts.push(json!({"k": k, "i": icon, "v": v}));
            if st.attack > 0 {
                fact("Tấn công", "attack", if st.arrows > 1 { format!("{} x{}", st.attack, st.arrows) } else { format!("{}", st.attack) });
                fact("Tầm đánh", "range", format!("{}", st.range.f32().round()));
            }
            fact("Giáp cận chiến / bắn", "armor", format!("{} / {}", st.armor[0], st.armor[1]));
            if st.pop > 0 {
                fact("Sức chứa", "pop", format!("{}", st.pop));
            }
            if b.kind == BuildingKind::FungusGarden && b.built {
                fact("Mật còn lại", "load", format!("{}", b.food));
            }
            if b.hearts > 0 {
                fact("Trái Tim Hổ Phách", "heart", format!("{}", b.hearts));
            }
            let queue: Vec<Value> = if mine {
                b.queue
                    .iter()
                    .map(|q| {
                        let (icon, name) = match q.make {
                            Make::Unit(k) => (format!("u{}", k as u8), k.def().name),
                            Make::Tech(t) => (format!("t{}", t as u8), t.def().name),
                        };
                        json!({"i": icon, "n": name, "p": q.done as i64 * 100 / q.total.max(1) as i64, "left": (q.total.saturating_sub(q.done)) / TICKS_PER_SEC})
                    })
                    .collect()
            } else {
                vec![]
            };
            let mut inside: Vec<(u8, i32)> = vec![];
            if mine {
                for g in &b.garrison {
                    if let Some(u) = w.units.get(*g) {
                        match inside.iter_mut().find(|x| x.0 == u.kind as u8) {
                            Some(x) => x.1 += 1,
                            None => inside.push((u.kind as u8, 1)),
                        }
                    }
                }
            }
            return json!({
                "icon": format!("b{}", b.kind as u8), "name": d.name, "who": who(b.owner), "hp": b.hp.max(0), "max": st.hp, "facts": facts,
                "desc": d.desc, "queue": queue, "stalled": b.stalled && mine, "inside": inside, "room": d.garrison,
                "built": b.built, "done": (b.progress as i64 * 100 / w.build_total(b).max(1) as i64).min(100), "also": self.sel.len(),
            });
        }
        if let Some(n) = w.nodes.get(id) {
            let desc = match n.kind {
                NodeKind::Stalk => "Kiến Thợ cắt thân cỏ để lấy Sợi Cỏ.",
                NodeKind::Blossom => "Đẫm Mật Hoa. Nên xây Kho Mật ngay cạnh.",
                NodeKind::ResinBead => "Nhựa cây cô đặc, dùng cho quân tinh nhuệ và nghiên cứu.",
                NodeKind::Pebble => "Sỏi thạch anh dùng xây tường, tháp và Tháp Đỉnh.",
                NodeKind::Carcass => "Nguồn Mật Hoa dự trữ.",
                NodeKind::AmberHeart => "Chỉ Đom Đóm Pháp Sư mới mang được. Đặt tại Đền Ánh Sáng để sinh Nhựa Cây.",
                NodeKind::Landmark => "Địa vật cổ xưa trên sàn rừng.",
            };
            let name = if n.kind == NodeKind::Carcass { format!("Xác {}", ALL_UNITS[(n.variant as usize).min(UNIT_KINDS - 1)].def().name) } else { n.kind.name().to_string() };
            let mut facts = vec![];
            if let Some(r) = n.kind.res() {
                facts.push(json!({"k": r.name(), "i": format!("r{}", r as u8), "v": format!("{}", n.amount)}));
            }
            return json!({"icon": format!("n{}", n.kind as u8), "name": name, "facts": facts, "desc": desc, "who": {"name": "", "color": 9}});
        }
        Value::Null
    }

    pub fn hover_text(&self, s: &Session) -> Value {
        let w = &s.w;
        let id = self.hover;
        if let Some(u) = w.units.get(id) {
            let who = w.players.get(u.owner as usize).map_or("Hoang dã", |p| p.name.as_str());
            return json!([unit_name(w, u), who, color_of(w, u.owner)]);
        }
        if let Some(b) = w.blds.get(id) {
            let who = w.players.get(b.owner as usize).map_or("", |p| p.name.as_str());
            return json!([b.kind.def().name, who, color_of(w, b.owner)]);
        }
        if let Some(n) = w.nodes.get(id) {
            let left = n.kind.res().map_or(String::new(), |r| format!("{} {}", n.amount, r.name().to_lowercase()));
            return json!([n.kind.name(), left, 9]);
        }
        Value::Null
    }

    pub fn hint(&self) -> &'static str {
        match self.mode {
            Mode::Normal => "",
            Mode::Place { kind, .. } if kind.is_wall() && !kind.is_gate() => "Kéo chuột để dựng tường. Giữ Shift xây tiếp, chuột phải để hủy.",
            Mode::Place { kind, .. } if kind.is_gate() => "Nhấp lên tường để đặt cổng. R để xoay, chuột phải để hủy.",
            Mode::Place { .. } => "Chọn vị trí đặt. Giữ Shift xây tiếp, chuột phải để hủy.",
            Mode::AttackMove => "Tiến công: chọn điểm hành quân.",
            Mode::AttackGround => "Chọn vị trí cần pháo kích.",
            Mode::Patrol => "Chọn điểm cuối tuyến tuần tra.",
            Mode::On(Verb::Guard) => "Chọn đồng minh cần hộ tống.",
            Mode::On(Verb::Repair) => "Chọn đối tượng cần sửa.",
            Mode::On(Verb::Enter) => "Chọn công trình để trú ẩn.",
            Mode::On(Verb::Mend) => "Chọn đồng minh bị thương.",
            Mode::On(Verb::Sway) => "Chọn kẻ địch để mê hoặc.",
            Mode::On(_) => "Chọn mục tiêu.",
            Mode::Rally => "Chọn nơi tập kết quân mới.",
            Mode::Ping => "Chọn vị trí báo hiệu cho đồng minh.",
        }
    }

    /// Turn what happened in the simulation into messages.
    pub fn hear(&mut self, w: &World, me: u8, e: &Event) {
        let name = |o: u8| w.players.get(o as usize).map_or("?".to_string(), |p| p.name.clone());
        let ours = |o: u8| o == me;
        match e {
            Event::Alarm { owner, pos } if ours(*owner) => {
                let p = v2(*pos);
                let far = self.alarm_at.is_none_or(|a| (a - p).length() > 14.0) || w.tick - self.alarm_tick > 20 * TICKS_PER_SEC;
                self.alarm_at = Some(p);
                if far {
                    self.alarm_tick = w.tick;
                    self.note("Bạn đang bị tấn công!", "alarm", Some(p));
                }
            }
            Event::Researched { owner, tech } if ours(*owner) && !tech.is_moult() => self.note(format!("Đã hoàn thành nghiên cứu: {}.", tech.def().name), "good", None),
            Event::Moulted { owner, age } => {
                let a = AGES[*age as usize];
                if ours(*owner) {
                    self.note(format!("Đàn của bạn đã lột xác lên giai đoạn {a}."), "great", None);
                } else {
                    self.note(format!("{} đã lột xác lên {a}.", name(*owner)), "info", None);
                }
            }
            Event::PopCapped { owner } if ours(*owner) => self.note("Cần xây thêm Buồng Ấp để tăng chỗ trú.", "warn", None),
            Event::BadPlace { owner } if ours(*owner) => self.note("Không thể xây ở vị trí đó.", "warn", None),
            Event::CannotAfford { owner, res } if ours(*owner) => self.note(format!("Không đủ {}.", res.name().to_lowercase()), "warn", None),
            Event::HeartTaken { owner, pos } => {
                let t = if ours(*owner) { "Đom Đóm Pháp Sư phe ta đã nhặt Trái Tim Hổ Phách.".into() } else { format!("{} đã nhặt Trái Tim Hổ Phách.", name(*owner)) };
                self.note(t, "info", Some(v2(*pos)));
            }
            Event::HeartStored { owner, pos } => {
                let t = if ours(*owner) { "Trái Tim Hổ Phách đã được đưa về Đền Ánh Sáng.".into() } else { format!("{} đã cất giữ thêm một Trái Tim Hổ Phách.", name(*owner)) };
                self.note(t, "info", Some(v2(*pos)));
            }
            Event::MonumentBuilt { owner } => {
                let t = if ours(*owner) { "Đài Hổ Phách đã hoàn thành. Hãy bảo vệ nó!".into() } else { format!("{} đã xây xong Đài Hổ Phách!", name(*owner)) };
                self.note(t, "great", None);
            }
            Event::Defeated { owner } => {
                let t = if ours(*owner) { "Đàn của bạn đã bị tiêu diệt.".into() } else { format!("{} đã bại trận.", name(*owner)) };
                self.note(t, "great", None);
            }
            Event::Swayed { from, to, pos, .. } if ours(*from) || ours(*to) => {
                let t = if ours(*to) { "Một kẻ địch đã quy hàng về phe ta." } else { "Một cá thể phe ta đã bị mê hoặc." };
                self.note(t, if ours(*to) { "good" } else { "alarm" }, Some(v2(*pos)));
            }
            Event::Tribute { from, to, res, amount } if ours(*to) => self.note(format!("{} gửi cho bạn {amount} {}.", name(*from), res.name().to_lowercase()), "good", None),
            _ => {}
        }
    }
}

pub const AGES: [&str; 4] = ["Ấu Trùng", "Thiếu Trùng", "Nhộng", "Thành Trùng"];
const STANCES: [(Stance, &str, &str); 4] = [
    (Stance::Aggressive, "Chủ động", "Truy đuổi mọi kẻ địch trong tầm mắt."),
    (Stance::Defensive, "Phòng thủ", "Đánh trả nhưng không rời xa vị trí."),
    (Stance::StandGround, "Giữ vị trí", "Chỉ đánh kẻ tiến vào tầm."),
    (Stance::Passive, "Thụ động", "Không tự động tấn công."),
];
const FORMS: [(&str, &str); 3] =
    [("Hàng ngang", "Dàn rộng mặt trận."), ("Đội hình khối", "Xếp chặt, bảo vệ quân yếu ở giữa."), ("Giãn cách", "Đứng thưa để tránh sát thương lan.")];

fn rank(k: UnitKind) -> u8 {
    match k {
        k if k.is(class::UNIQUE) => 0,
        k if k.is(class::BEETLE) => 1,
        k if k.is(class::INFANTRY) => 2,
        k if k.is(class::RANGED) => 3,
        k if k.is(class::SIEGE) => 4,
        k if k.is(class::PRIEST) => 5,
        _ => 6,
    }
}
fn afford(have: &[i32; 4], cost: &Cost) -> bool {
    have.iter().zip(cost).all(|(a, b)| a >= b)
}
fn color_of(w: &World, o: u8) -> u8 {
    w.players.get(o as usize).map_or(9, |p| p.color % COLORS.len() as u8)
}
fn why_building(w: &World, me: u8, k: BuildingKind) -> String {
    let d = k.def();
    if w.players[me as usize].age < d.age {
        return format!("Cần đạt giai đoạn {}.", AGES[d.age as usize]);
    }
    d.needs.map_or(String::new(), |n| format!("Cần xây {}.", n.def().name))
}
fn why_tech(w: &World, me: u8, t: Tech) -> Option<String> {
    let d = t.def();
    let p = &w.players[me as usize];
    if p.age < d.age {
        return Some(format!("Cần đạt giai đoạn {}.", AGES[d.age as usize]));
    }
    if t.is_moult() && !w.moult_ready(me) {
        return Some(format!("Cần 2 công trình khác nhau của giai đoạn {} ({}/2).", AGES[p.age as usize], w.moult_count(me).min(2)));
    }
    None
}
fn doing(w: &World, u: &Unit) -> &'static str {
    match u.orders.front() {
        None if u.hidden => "Đang ẩn mình",
        None if u.dig > 0 => "Đang cố thủ",
        None => "Đang rảnh",
        Some(Order::Move { .. }) => "Đang di chuyển",
        Some(Order::AttackMove { .. }) => "Đang tiến công",
        Some(Order::Patrol { .. }) => "Đang tuần tra",
        Some(Order::Attack { .. }) => "Đang tấn công",
        Some(Order::AttackGround { .. }) => "Đang pháo kích",
        Some(Order::Gather { src, .. }) => match src {
            GatherSrc::Fibre => "Đang cắt Sợi Cỏ",
            GatherSrc::Blossom => "Đang lấy Mật Hoa",
            GatherSrc::Aphid => "Đang vắt sữa rệp",
            GatherSrc::Carcass => "Đang thu hoạch xác",
            GatherSrc::Garden => "Đang chăm Vườn Nấm",
            GatherSrc::Resin => "Đang khai thác Nhựa Cây",
            GatherSrc::Grit => "Đang gom Sỏi Thạch",
        },
        Some(Order::Deliver) => "Đang mang về kho",
        Some(Order::Build { site }) => {
            if w.blds.get(*site).is_some_and(|b| b.started) { "Đang xây dựng" } else { "Đang đi tới chỗ xây" }
        }
        Some(Order::Repair { .. }) => "Đang sửa chữa",
        Some(Order::Enter { .. }) => "Đang tìm chỗ trú",
        Some(Order::Follow { .. }) => "Đang hộ tống",
        Some(Order::Mend { .. }) => "Đang chữa trị",
        Some(Order::Sway { .. }) => "Đang mê hoặc",
        Some(Order::Take { .. }) => "Đang đi lấy Trái Tim",
        Some(Order::Store { .. }) => "Đang mang Trái Tim về đền",
    }
}

pub fn scores(w: &World) -> Value {
    json!(w
        .players
        .iter()
        .map(|p| json!({
            "name": p.name, "color": p.color, "team": p.team, "score": p.score(), "age": p.age, "alive": p.alive, "ai": matches!(p.control, Control::Ai(_)),
            "hearts": p.hearts,
        }))
        .collect::<Vec<_>>())
}
