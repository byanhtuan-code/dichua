//! What JavaScript sees. The page owns the DOM, sound and connections;
//! everything else happens behind this one object.

use crate::camera::{project, Camera};
use crate::cast::{self, Cast, COLORS};
use crate::codex;
use crate::gpu::Gpu;
use crate::minimap::Minimap;
use crate::render::{Quality, Renderer, View};
use crate::scatter;
use crate::scene::{v2, Ctx, Overlay, Scene};
use crate::session::Session;
use crate::title::{Drift, Sight};
use crate::ui::{scores, Hands, Ui};
use glam::{Vec2, Vec3};
use instar_net::{LobbyEdit, Net, NetEvent, Phase, SeatKind, SeatWish, Via};
use instar_sim::command::Command;
use instar_sim::defs::*;
use instar_sim::fx::{Fx, V2};
use instar_sim::player::*;
use instar_sim::world::{Event, World, HEARTS_TICKS, MONUMENT_TICKS};
use serde_json::{json, Value};
use wasm_bindgen::prelude::*;
use web_sys::{HtmlCanvasElement, ImageBitmap};

#[wasm_bindgen(start)]
pub fn start() {
    console_error_panic_hook::set_once();
}

fn err(e: impl ToString) -> JsValue {
    JsValue::from_str(&e.to_string())
}

#[wasm_bindgen]
pub struct Game {
    r: Renderer,
    shaders: js_sys::Promise,
    cam: Camera,
    view: View,
    scene: Scene,
    s: Session,
    ui: Ui,
    net: Option<Net>,
    map: Minimap,
    /// Window size in the units pointer events use.
    css: Vec2,
    last_frame: f64,
    last_run: f64,
    time: f32,
    recast: bool,
    litter_due: bool,
    cleared_sig: Option<u64>,
    menu: Option<Drift>,
    scroll: Vec2,
    events: Vec<Value>,
    sent: Vec<(&'static str, String)>,
    hud_at: f64,
    war: f32,
    no_spiders: bool,
    bars: bool,
    clicks: u32,
    /// What the film camera is set to, while one is running.
    #[cfg(feature = "film")]
    lens: Option<crate::film::Lens>,
    #[cfg(feature = "film")]
    look: (u32, u32),
    /// Who acts something out without a reason, and since which tick.
    #[cfg(feature = "film")]
    poses: Vec<(instar_sim::slab::Eid, instar_sim::world::Act, u32)>,
    /// Where nothing may lie about in front of the lens: middle and radius.
    #[cfg(feature = "film")]
    swept: Vec<(Vec2, f32)>,
}

#[cfg(feature = "film")]
mod studio;

fn backdrop(seed: u64) -> MatchConfig {
    let f = [Faction::Formic, Faction::Elytran, Faction::Vespine, Faction::Mantid];
    let ai = |i: u8| PlayerSetup {
        name: format!("Đàn {}", i + 1),
        faction: f[(seed as usize + i as usize) % 4],
        color: (seed as u8).wrapping_add(i * 3) % 8,
        team: i,
        control: Control::Ai(Difficulty::Hard),
    };
    MatchConfig {
        seed,
        map: MapKind::MeadowFloor,
        size: 96,
        players: vec![ai(0), ai(1)],
        start: [2000, 2000, 1200, 1200],
        start_age: 2,
        pop_cap: 120,
        standard_victory: false,
        explored: true,
    }
}

#[wasm_bindgen]
impl Game {
    // ------------------------------------------------------------ setup

    #[allow(clippy::too_many_arguments)]
    pub async fn boot(canvas: HtmlCanvasElement, w: u32, h: u32, css_w: f32, css_h: f32, quality: usize, mood: usize, seed: u32) -> Result<Game, JsValue> {
        let gpu = Gpu::new(wgpu::SurfaceTarget::Canvas(canvas), (w, h)).await.map_err(err)?;
        let (r, shaders) = Renderer::new(gpu, (w, h), Quality::preset(quality), mood);
        let shaders = wasm_bindgen_futures::future_to_promise(async {
            shaders.await;
            Ok(JsValue::UNDEFINED)
        });
        let mut cam = Camera::new(Vec2::splat(48.0), Vec2::splat(96.0));
        cam.aspect = css_w / css_h.max(1.0);
        let scene = Scene::new(Cast::new(&r));
        let world = World::new(backdrop(seed as u64));
        let view = cam.view(0.0);
        let mut g = Game {
            r,
            shaders,
            cam,
            view,
            scene,
            s: Session::new(world, GAIA, false),
            ui: Ui::default(),
            net: None,
            map: Minimap::default(),
            css: Vec2::new(css_w, css_h),
            last_frame: 0.0,
            last_run: 0.0,
            time: 0.0,
            recast: false,
            litter_due: true,
            cleared_sig: None,
            menu: None,
            scroll: Vec2::ZERO,
            events: vec![],
            sent: vec![],
            hud_at: 0.0,
            war: 0.0,
            no_spiders: false,
            bars: false,
            clicks: seed,
            #[cfg(feature = "film")]
            lens: None,
            #[cfg(feature = "film")]
            look: (0, 1),
            #[cfg(feature = "film")]
            poses: vec![],
            #[cfg(feature = "film")]
            swept: vec![],
        };
        g.mood_changed(mood);
        g.settle();
        g.menu = Some(Drift::new(None));
        Ok(g)
    }

    /// Kept once the shaders are compiled. Until then nothing is drawn.
    pub fn awake(&self) -> js_sys::Promise {
        self.shaders.clone()
    }
    pub fn wanted() -> Vec<String> {
        cast::wanted()
    }
    /// Names, numbers and descriptions of everything in the game.
    pub fn codex() -> String {
        codex::all().to_string()
    }
    pub fn add_model(&mut self, name: &str, bytes: &[u8]) -> Result<u16, JsValue> {
        let id = self.r.add_model(name, bytes).map_err(|e| err(format!("{name}: {e}")))?;
        self.recast = true;
        self.litter_due |= name.starts_with("c_");
        Ok(id)
    }
    pub fn model_texture(&mut self, model: u16, part: usize, bmp: &ImageBitmap) {
        self.r.set_model_texture(model, part, bmp);
    }
    pub fn layer(&mut self, leaf: bool, layer: u32, layers: u32, part: usize, bmp: &ImageBitmap) {
        self.r.set_layer(leaf, layer, layers, part, bmp);
    }
    pub fn resize(&mut self, w: u32, h: u32, css_w: f32, css_h: f32) {
        self.r.resize((w, h));
        self.css = Vec2::new(css_w, css_h);
        self.cam.aspect = css_w / css_h.max(1.0);
    }
    pub fn option(&mut self, name: &str, v: f64) {
        match name {
            "quality" => self.r.set_quality(Quality::preset(v as usize)),
            "mood" => {
                self.r.set_mood(v as usize);
                self.mood_changed(v as usize);
            }
            "spiders" => self.no_spiders = v == 0.0,
            "bars" => self.bars = v != 0.0,
            "speed" if !self.s.online => self.s.speed = v.clamp(0.25, 8.0) as f32,
            _ => {}
        }
    }
    fn mood_changed(&mut self, m: usize) {
        self.scene.fireflies = m == 3;
    }

    /// Point everything at the current world.
    fn settle(&mut self) {
        let w = &self.s.w;
        self.r.set_land(&w.map);
        self.scene.leaves = scatter::leaves(&w.map, 6, w.cfg.seed as u32);
        self.scene.reset(w);
        self.litter_due = true;
        self.cleared_sig = None;
        self.ui = Ui::default();
        self.sent.clear();
        let limit = Vec2::new(w.map.w as f32, w.map.h as f32);
        let home = w.players.get(self.s.me as usize).map_or(limit * 0.5, |p| Vec2::new(p.start.0 as f32, p.start.1 as f32));
        let aspect = self.cam.aspect;
        self.cam = Camera::new(home, limit);
        self.cam.aspect = aspect;
        self.menu = None;
        self.war = 0.0;
    }

    /// Two computer colonies at war behind the main menu.
    pub fn show_menu(&mut self) {
        self.leave();
        self.clicks = self.clicks.wrapping_mul(31).wrapping_add(17);
        self.s = Session::new(World::new(backdrop(self.clicks as u64)), GAIA, false);
        self.settle();
        self.menu = Some(Drift::new(None));
    }
    /// Raise the curtain on a battle picked for the title (`headless stage`).
    /// False if it was fought under other rules.
    pub fn stage(&mut self, data: &[u8]) -> bool {
        let Some((head, body)) = data.split_at_checked(16) else { return false };
        if head[..8] != instar_net::rules().to_le_bytes() {
            return false;
        }
        let Some(w) = World::load(body) else { return false };
        let f = |i: usize| f32::from_le_bytes([head[i], head[i + 1], head[i + 2], head[i + 3]]);
        self.leave();
        self.s = Session::new(w, GAIA, false);
        self.settle();
        self.menu = Some(Drift::new(Some(Vec2::new(f(8), f(12)))));
        true
    }
    /// Hand my colony to the computer and look on, seeing everything.
    pub fn watch(&mut self) {
        if self.s.online {
            return;
        }
        let me = self.s.me;
        self.s.w.apply(me, &Command::HandOver { player: me });
        self.s.me = GAIA;
        self.ui = Ui::default();
        self.menu = None;
        self.sent.clear();
    }
    /// Take over any seat of an offline match, to try things out.
    pub fn sit(&mut self, player: u8) {
        if !self.s.online && (player as usize) < self.s.w.players.len() {
            self.s.me = player;
            self.ui = Ui::default();
            self.menu = None;
        }
    }
    /// Let the war behind the menu develop out of sight.
    pub fn fast_forward(&mut self, ticks: u32) {
        for _ in 0..ticks {
            self.s.w.step(&[]);
        }
        self.s.w.events.clear();
    }

    // ------------------------------------------------------------ table

    pub fn table_open(&mut self, name: &str, secret: &str, seed: u32) {
        let mut n = Net::host(name, parse_secret(secret), seed as u64, self.last_run);
        n.edit(LobbyEdit::Kind(1, SeatKind::Ai(Difficulty::Standard)));
        self.net = Some(n);
    }
    pub fn table_join(&mut self, name: &str, secret: &str) {
        // Knocking again in the middle of a match keeps the world on screen.
        self.net = Some(Net::join(name, parse_secret(secret), self.last_run));
    }
    /// The host cannot be reached again: play on without it.
    pub fn play_on(&mut self) {
        if let Some(n) = &mut self.net {
            n.give_up();
        }
    }
    pub fn table_leave(&mut self) {
        self.leave();
    }
    fn leave(&mut self) {
        if let Some(n) = &mut self.net {
            n.bye();
        }
    }
    /// After the farewell has been sent.
    pub fn table_forget(&mut self) {
        self.net = None;
    }
    pub fn table(&self) -> String {
        let Some(n) = &self.net else { return "null".into() };
        let l = &n.lobby;
        let seats: Vec<Value> = l
            .seats
            .iter()
            .map(|s| {
                let kind = match s.kind {
                    SeatKind::Open => "open".to_string(),
                    SeatKind::Closed => "closed".to_string(),
                    SeatKind::Human => "human".to_string(),
                    SeatKind::Ai(d) => format!("ai{}", d as u8),
                };
                json!({"kind": kind, "name": s.name, "faction": s.faction.map_or(-1, |f| f as i32), "color": s.color, "team": s.team, "ready": s.ready, "online": s.online, "ping": s.ping})
            })
            .collect();
        json!({
            "seats": seats, "host": l.host, "me": n.me, "isHost": n.is_host(), "map": l.map as u8, "size": l.size, "start": l.start, "startAge": l.start_age,
            "popCap": l.pop_cap, "standard": l.standard_victory, "explored": l.explored, "seed": l.seed, "speed": l.speed, "started": l.started,
            "why": l.can_start().err(), "waiting": n.phase == Phase::Knocking,
        })
        .to_string()
    }
    /// `{"k": "...", "seat": n, "v": ...}`
    pub fn table_edit(&mut self, text: &str) {
        let Ok(v) = serde_json::from_str::<Value>(text) else { return };
        let Some(n) = &mut self.net else { return };
        let seat = v["seat"].as_u64().unwrap_or(n.me as u64) as u8;
        let x = &v["v"];
        let num = x.as_u64().unwrap_or(0);
        let wish = match v["k"].as_str().unwrap_or("") {
            "name" => Some(SeatWish::Name(x.as_str().unwrap_or("").to_string())),
            "faction" => Some(SeatWish::Faction(x.as_i64().filter(|i| *i >= 0).map(|i| Faction::from_index(i as usize)))),
            "color" => Some(SeatWish::Color(num as u8)),
            "team" => Some(SeatWish::Team(num as u8)),
            "ready" => Some(SeatWish::Ready(x.as_bool().unwrap_or(false))),
            _ => None,
        };
        if let Some(w) = wish {
            if seat == n.me {
                n.wish(w);
            } else {
                n.edit(LobbyEdit::Seat(seat, w));
            }
            return;
        }
        let e = match v["k"].as_str().unwrap_or("") {
            "kind" => LobbyEdit::Kind(
                seat,
                match x.as_str().unwrap_or("") {
                    "open" => SeatKind::Open,
                    "ai0" => SeatKind::Ai(Difficulty::Gentle),
                    "ai1" => SeatKind::Ai(Difficulty::Standard),
                    "ai2" => SeatKind::Ai(Difficulty::Hard),
                    "ai3" => SeatKind::Ai(Difficulty::Merciless),
                    _ => SeatKind::Closed,
                },
            ),
            "map" => LobbyEdit::Map(MAP_KINDS[num as usize % MAP_KINDS.len()]),
            "size" => LobbyEdit::Size(num as u16),
            "start" => LobbyEdit::Start(num as u8),
            "startAge" => LobbyEdit::StartAge(num as u8),
            "popCap" => LobbyEdit::PopCap(num as u16),
            "standard" => LobbyEdit::Standard(x.as_bool().unwrap_or(true)),
            "explored" => LobbyEdit::Explored(x.as_bool().unwrap_or(false)),
            "seed" => LobbyEdit::Seed(num),
            "speed" => LobbyEdit::Speed(num as u8),
            _ => return,
        };
        n.edit(e);
    }
    /// Empty when the match begins, otherwise the reason it cannot.
    pub fn table_start(&mut self) -> String {
        match &mut self.net {
            Some(n) => n.start().err().unwrap_or_default(),
            None => "Chưa mở bàn chơi.".into(),
        }
    }

    // ------------------------------------------------------------ links

    pub fn link_open(&mut self, link: u32, via: &str) {
        let Some(n) = &mut self.net else { return };
        let v = match via.split_once(':') {
            Some((_, s)) => Via::Mesh(s.parse().unwrap_or(0)),
            None if via == "host" => Via::Host,
            None => Via::Guest,
        };
        n.open(link, v);
    }
    pub fn link_close(&mut self, link: u32) {
        if let Some(n) = &mut self.net {
            n.close(link);
        }
    }
    pub fn link_data(&mut self, link: u32, data: &[u8]) {
        if let Some(n) = &mut self.net {
            n.recv(link, data);
        }
    }
    /// Flat array: link, bytes, link, bytes…
    pub fn link_out(&mut self) -> js_sys::Array {
        let out = js_sys::Array::new();
        if let Some(n) = &mut self.net {
            for (l, data) in n.take_out() {
                out.push(&JsValue::from(l));
                out.push(&js_sys::Uint8Array::from(&data[..]));
            }
        }
        out
    }
    pub fn mesh_wanted(&self) -> Vec<u8> {
        self.net.as_ref().map_or(vec![], |n| n.mesh_wanted())
    }
    pub fn signal(&mut self, seat: u8, data: String) {
        if let Some(n) = &mut self.net {
            n.signal(seat, data);
        }
    }
    pub fn chat(&mut self, team: bool, text: &str) {
        if let Some(n) = &mut self.net {
            n.chat(team, text);
        }
    }

    fn net_event(&mut self, e: NetEvent) {
        let seat = |g: &Game, s: u8| g.net.as_ref().and_then(|n| n.lobby.seats.get(s as usize)).map_or((String::new(), 9), |x| (x.name.clone(), x.color));
        match e {
            NetEvent::Table => self.events.push(json!({"t": "table"})),
            NetEvent::Chat { from, team, text } => {
                let (name, color) = seat(self, from);
                self.scene.cues.push(crate::scene::Cue { key: "chat", at: None, gain: 0.6 });
                self.events.push(json!({"t": "chat", "name": name, "color": color, "team": team, "text": text}));
            }
            NetEvent::Refused(why) => self.events.push(json!({"t": "refused", "why": why})),
            NetEvent::Start(cfg) => {
                let n = self.net.as_mut().unwrap();
                let me = n.me;
                let alone = n.is_host() && n.lobby.seats.iter().filter(|s| s.kind == SeatKind::Human).count() == 1;
                let speed = n.lobby.speed as f32 / 10.0;
                self.s = Session::new(World::new(*cfg), me, !alone);
                self.s.speed = speed;
                self.settle();
                if alone {
                    self.net = None;
                } else {
                    self.net.as_mut().unwrap().built();
                }
                self.events.push(json!({"t": "start", "online": !alone}));
            }
            NetEvent::Snapshot { data, .. } => {
                let Some(w) = World::load(&data) else { return };
                let n = self.net.as_ref().unwrap();
                let (me, speed) = (n.me, n.lobby.speed as f32 / 10.0);
                let same = self.s.online && self.s.me == me && self.s.w.cfg == w.cfg;
                if same {
                    // A correction in mid-match: keep camera and selection.
                    let (cam, ui) = (self.cam.goal(), std::mem::take(&mut self.ui));
                    let zoom = self.cam.zoom();
                    self.s.replace(w);
                    self.settle();
                    self.cam.jump(cam);
                    self.cam.set_zoom(zoom, true);
                    self.ui = ui;
                } else {
                    self.s = Session::new(w, me, true);
                    self.s.speed = speed;
                    self.settle();
                    self.events.push(json!({"t": "start", "online": true}));
                }
            }
            NetEvent::NeedSnapshot => {
                let data = self.s.w.save();
                self.net.as_mut().unwrap().give_snapshot(&data);
            }
            NetEvent::Resynced(s) => self.say(format!("{} đã đồng bộ lại trạng thái.", seat(self, s).0), "info"),
            NetEvent::Left(s) => {
                let name = seat(self, s).0;
                if self.s.online && !name.is_empty() {
                    self.say(format!("{name} đã mất kết nối."), "warn");
                }
            }
            NetEvent::Back(s) => self.say(format!("{} đã quay lại.", seat(self, s).0), "good"),
            NetEvent::Replaced(s) => self.say(format!("Máy đã tiếp quản đàn của {}.", seat(self, s).0), "info"),
            NetEvent::HostLost => {
                // With only two at the table there is nothing to settle.
                let others = self.net.as_ref().is_some_and(|n| {
                    let t = &n.lobby;
                    t.seats.iter().enumerate().any(|(i, s)| s.kind == SeatKind::Human && s.online && i as u8 != n.me && i as u8 != t.host)
                });
                if others {
                    self.say("Chủ phòng đã mất kết nối. Đang bầu người tiếp quản…", "warn");
                }
                self.events.push(json!({"t": "hostlost"}));
            }
            NetEvent::NewHost(s) => {
                let mine = self.net.as_ref().is_some_and(|n| n.me == s);
                self.say(if mine { "Bạn đã trở thành chủ phòng.".to_string() } else { format!("{} đã trở thành chủ phòng.", seat(self, s).0) }, "good");
                self.events.push(json!({"t": "newhost", "mine": mine}));
            }
            NetEvent::Cut => self.events.push(json!({"t": "cut"})),
            NetEvent::Hold { on, by } => {
                let name = seat(self, by).0;
                self.say(if on { format!("{name} đã tạm dừng trận đấu.") } else { format!("{name} đã tiếp tục trận đấu.") }, "info");
            }
            NetEvent::Spot { x, y, .. } => {
                let p = Vec2::new(x as f32 / 16.0, y as f32 / 16.0);
                self.scene.mark(p, [1.0, 0.9, 0.3]);
                self.scene.cues.push(crate::scene::Cue { key: "ping", at: None, gain: 0.8 });
                self.events.push(json!({"t": "spot", "x": p.x, "y": p.y}));
            }
            NetEvent::Signal { peer, data } => self.events.push(json!({"t": "signal", "seat": peer, "data": data})),
        }
    }
    fn say(&mut self, text: impl Into<String>, kind: &'static str) {
        self.ui.note(text, kind, None);
    }

    // ------------------------------------------------------------ time

    /// Network and simulation. Also called by a worker while the tab is hidden.
    pub fn pump(&mut self, now: f64) {
        let dt = if self.last_run == 0.0 { 0.0 } else { ((now - self.last_run) / 1000.0).clamp(0.0, 1.0) as f32 };
        self.last_run = now;
        if let Some(n) = &mut self.net {
            n.tick(now);
        }
        loop {
            let list = self.net.as_mut().map_or(vec![], |n| n.take_events());
            if list.is_empty() {
                break;
            }
            list.into_iter().for_each(|e| self.net_event(e));
        }
        let me = self.s.me;
        let (r, scene, ui, war, view) = (&self.r, &mut self.scene, &mut self.ui, &mut self.war, &self.view);
        let (time, zoom, no_spiders, menu) = (self.time, self.cam.zoom(), self.no_spiders, self.menu.is_some());
        self.s.advance(dt, self.net.as_mut(), |w| {
            let c = Ctx { w, r, v: view, me: sight(w, me), alpha: 1.0, time, dt: 0.0, zoom, no_spiders };
            scene.events(&c, me);
            if !menu {
                w.events.iter().for_each(|e| ui.hear(w, me, e));
            }
            for e in &w.events {
                if let Event::Hit { pos, .. } = e {
                    if menu || c.sees(pos.tx(), pos.ty()) && c.v.sees(Vec3::new(pos.x.f32(), 1.0, pos.y.f32()), 6.0) {
                        *war = (*war + 0.02).min(1.0);
                    }
                }
            }
        });
        self.war = (self.war - dt * 0.05).max(0.0);
        if !self.s.outbox.is_empty() {
            if let Some(n) = &mut self.net {
                n.orders(std::mem::take(&mut self.s.outbox));
            }
        }
    }

    pub fn frame(&mut self, now: f64) -> Result<(), JsValue> {
        self.pump(now);
        let dt = if self.last_frame == 0.0 { 0.0 } else { ((now - self.last_frame) / 1000.0).clamp(0.0, 0.1) as f32 };
        self.last_frame = now;
        self.time += dt;
        if self.recast {
            self.recast = false;
            self.scene.cast = Cast::new(&self.r);
        }
        if self.litter_due {
            self.litter_due = false;
            if let Some(l) = &self.r.land {
                let list = scatter::litter(&self.s.w.map, &l.heights, &self.scene.cast, self.s.w.cfg.seed as u32);
                #[cfg(feature = "film")]
                let list = list.into_iter().filter(|s| !self.swept.iter().any(|(p, r)| p.distance(Vec2::new(s.inst.pos.x, s.inst.pos.z)) < *r)).collect::<Vec<_>>();
                if !list.is_empty() {
                    self.r.set_clutter(list);
                    self.scene.uncover();
                    self.cleared_sig = None;
                }
            }
        }
        if let Some((x, y, w, h)) = self.scene.reshaped(&self.s.w) {
            self.r.update_heights(&self.s.w.map, x, y, w, h);
        }
        let sig = {
            let w = &self.s.w;
            let mut h = (w.map.pass_rev as u64).rotate_left(32) ^ (w.blds.len() as u64);
            for b in w.blds.iter() {
                if b.started || b.built {
                    h = h.wrapping_add((b.id.0 as u64).wrapping_mul(0x9E37_79B9) ^ ((b.built as u64) << 33));
                }
            }
            h
        };
        if self.cleared_sig != Some(sig) {
            self.cleared_sig = Some(sig);
            for (t, on) in self.scene.cleared(&self.s.w) {
                self.r.show_clutter(t, on);
            }
        }
        self.drift(dt);
        if self.scroll != Vec2::ZERO {
            self.cam.pan(self.scroll.x * dt, self.scroll.y * dt);
        }
        self.cam.update(dt, self.r.land.as_ref().map(|l| &l.heights));
        self.view = self.cam.view(self.time);
        let film = self.aim();

        let mut over = Overlay { bars_for_all: self.bars, plain: film || self.menu.is_some(), ..Default::default() };
        if self.menu.is_none() && !film {
            if let Some(l) = &self.r.land {
                let mut h = Hands { s: &mut self.s, cam: &mut self.cam, scene: &mut self.scene, heights: &l.heights, view: &self.view, size: self.css, now };
                self.ui.update(&mut h);
                over = self.ui.overlay(&h, self.bars);
            }
            for (p, _) in std::mem::take(&mut self.ui.pings) {
                match &mut self.net {
                    Some(n) => n.spot((p.x * 16.0) as u16, (p.y * 16.0) as u16),
                    None => {
                        self.scene.mark(p, [1.0, 0.9, 0.3]);
                        self.events.push(json!({"t": "spot", "x": p.x, "y": p.y}));
                    }
                }
            }
        }
        let still = self.s.paused || self.net.as_ref().is_some_and(|n| self.s.online && n.held().is_some());
        let c = Ctx {
            w: &self.s.w,
            r: &self.r,
            v: &self.view,
            me: sight(&self.s.w, self.s.me),
            alpha: self.s.alpha,
            time: self.time,
            dt: if still { 0.0 } else { dt * self.s.speed },
            zoom: self.cam.zoom(),
            no_spiders: self.no_spiders,
        };
        self.scene.build(&c, &over);
        self.r.render(&self.view, &self.scene.lists, self.time, self.cam.zoom(), 1.0).map_err(err)
    }

    /// Hand the picture over to the film camera, if there is one.
    #[cfg(not(feature = "film"))]
    fn aim(&mut self) -> bool {
        false
    }

    fn drift(&mut self, dt: f32) {
        let Some(d) = &mut self.menu else { return };
        if d.over(dt) {
            // Prefer places where something is going on.
            let w = &self.s.w;
            let r = (self.time * 977.0) as usize;
            let fight = d.opening.take().or_else(|| brawl(w).map(|b| v2(b.0)));
            let n = w.units.iter().filter(|u| u.owner != GAIA).count().max(1);
            let any = w.units.iter().filter(|u| u.owner != GAIA).nth(r % n).map(|u| v2(u.pos));
            let at = fight.or(any).unwrap_or(self.cam.at());
            let ground = |p: Vec2| self.r.land.as_ref().map_or(0.0, |l| l.heights.at(p.x, p.y));
            let crowd = w.units.iter().filter(|u| u.owner != GAIA && u.inside.is_none()).map(|u| v2(u.pos)).filter(|p| p.distance(at) < 7.0).map(|p| Vec3::new(p.x, ground(p) + 0.25, p.y)).collect();
            let tall = self.scene.tall(w, &self.r).into_iter().filter(|t| t.0.distance(at) < 13.0).map(|(p, r, h)| (Vec3::new(p.x, ground(p), p.y), r, h)).collect();
            d.cut(&mut self.cam, &Sight { at, crowd, tall }, self.css.x > self.css.y * 1.2, r as i32);
        }
        d.steer(&mut self.cam);
    }

    // ------------------------------------------------------------ input

    fn hands(&mut self, f: impl FnOnce(&mut Ui, &mut Hands)) {
        if self.menu.is_some() {
            return;
        }
        let Some(l) = &self.r.land else { return };
        let mut h = Hands { s: &mut self.s, cam: &mut self.cam, scene: &mut self.scene, heights: &l.heights, view: &self.view, size: self.css, now: self.last_frame };
        f(&mut self.ui, &mut h);
    }

    /// kind: 0 move, 1 left down, 2 left up, 3 right click, 4 cancel, 5 tap
    pub fn pointer(&mut self, kind: u32, x: f32, y: f32, mods: u32) {
        let p = Vec2::new(x, y);
        self.hands(|ui, h| match kind {
            0 => ui.pointer_move(h, p),
            1 => ui.left_down(h, p, mods),
            2 => ui.left_up(h, p, mods),
            3 => ui.right_click(h, p, mods),
            5 => ui.tap(h, p, mods),
            _ => ui.cancel_press(),
        });
    }
    pub fn key(&mut self, code: &str, mods: u32) -> bool {
        let mut used = false;
        self.hands(|ui, h| used = ui.key(h, code, mods));
        used
    }
    pub fn act(&mut self, id: &str, mods: u32) {
        self.hands(|ui, h| match id {
            "idle" => ui.next_idle(h, mods & 1 != 0),
            "army" => ui.next_army(h, mods),
            "home" => ui.go_home(h),
            "ping" => ui.mode = crate::ui::Mode::Ping,
            "screen_army" => ui.screen_army(h),
            "clear_sel" => ui.clear_sel(h),
            _ => ui.act(h, id, mods),
        });
    }
    /// Half a wheel notch is about 0.05.
    pub fn zoom(&mut self, by: f32, x: f32, y: f32) {
        if self.menu.is_none() {
            self.cam.zoom_at(by, Vec2::new(x / self.css.x * 2.0 - 1.0, 1.0 - y / self.css.y * 2.0));
        }
    }
    /// Shift the view by screen heights.
    pub fn pan(&mut self, right: f32, up: f32) {
        self.cam.pan(right, up);
    }
    /// Keep moving at this many screen heights per second.
    pub fn scroll(&mut self, right: f32, up: f32) {
        self.scroll = Vec2::new(right, up);
    }
    pub fn turn(&mut self, by: f32) {
        self.cam.turn(by);
    }
    pub fn straighten(&mut self) {
        self.cam.set_yaw(0.0, false);
    }
    pub fn look(&mut self, x: f32, y: f32) {
        self.cam.look(Vec2::new(x, y));
    }
    pub fn look_now(&mut self, x: f32, y: f32, zoom: f32) {
        self.cam.jump(Vec2::new(x, y));
        self.cam.set_zoom(zoom, true);
    }
    /// Right click on the little map, or a targeted click with the left button.
    pub fn map_order(&mut self, x: f32, y: f32, left: bool, mods: u32) -> bool {
        let to = Vec2::new(x, y);
        let mut used = false;
        self.hands(|ui, h| used = ui.map_order(h, to, left, mods));
        used
    }

    // ------------------------------------------------------------ report

    /// Sections of the interface that changed since the last call.
    pub fn hud(&mut self, now: f64) -> String {
        if now - self.hud_at < 90.0 {
            return String::new();
        }
        self.hud_at = now;
        let w = &self.s.w;
        let mut out = serde_json::Map::new();
        let held = self.net.as_ref().filter(|_| self.s.online).and_then(|n| n.held()).is_some();
        let waiting: Vec<String> = self
            .net
            .as_ref()
            .filter(|_| self.s.online)
            .map_or(vec![], |n| n.waiting().iter().filter_map(|s| n.lobby.seats.get(*s as usize)).map(|s| s.name.clone()).collect());
        let me = w.players.get(self.s.me as usize);
        let state = json!({
            "menu": self.menu.is_some(), "watch": me.is_none(), "online": self.s.online, "paused": self.s.paused || held, "speed": self.s.speed, "waiting": waiting,
            "ping": self.net.as_ref().filter(|n| !n.is_host()).map(|n| n.ping()), "alive": me.is_none_or(|p| p.alive), "winner": w.winner,
            "won": w.winner.is_some() && w.winner == me.map(|p| p.team), "hint": self.ui.hint(), "cursor": self.ui.cursor(&self.s),
            "hover": self.ui.hover_text(&self.s), "war": (self.war * 10.0).round() / 10.0, "settling": self.net.as_ref().is_some_and(|n| n.phase == Phase::Orphaned),
            "races": races(w),
        });
        let parts: [(&'static str, Value); 5] = [
            ("top", self.ui.top(&self.s)),
            ("sel", self.ui.selection(&self.s)),
            ("card", Value::Array(self.ui.card(&self.s))),
            ("score", scores(w)),
            ("state", state),
        ];
        for (k, v) in parts {
            let text = v.to_string();
            match self.sent.iter_mut().find(|s| s.0 == k) {
                Some(s) if s.1 == text => continue,
                Some(s) => s.1 = text,
                None => self.sent.push((k, text)),
            }
            out.insert(k.into(), v);
        }
        if out.is_empty() { String::new() } else { Value::Object(out).to_string() }
    }
    /// Things that happened: chat, notes, connection matters.
    pub fn events(&mut self) -> String {
        for n in std::mem::take(&mut self.ui.notes) {
            self.events.push(json!({"t": "note", "text": n.text, "kind": n.kind, "at": n.at.map(|p| [p.x, p.y])}));
        }
        if self.events.is_empty() {
            return String::new();
        }
        Value::Array(std::mem::take(&mut self.events)).to_string()
    }
    /// The rubber band: x0, y0, x1, y1, or empty.
    pub fn band(&self) -> Vec<f32> {
        self.ui.drag_box().map_or(vec![], |(a, b)| vec![a.x, a.y, b.x, b.y])
    }

    /// Sounds since the last call: [key, gain, pan]…
    pub fn cues(&mut self) -> String {
        let mut out: Vec<(f32, Value)> = vec![];
        for q in std::mem::take(&mut self.scene.cues) {
            let (gain, pan) = match q.at {
                None => (q.gain, 0.0),
                Some(p) => {
                    let y = self.r.land.as_ref().map_or(1.0, |l| l.heights.at(p.x, p.y));
                    let d = (p - self.cam.at()).length() / (self.view.focus * 0.55);
                    // Louder up close, silent well outside the picture.
                    let near = (1.25 - self.view.focus / 90.0).clamp(0.45, 1.15);
                    let g = q.gain * near * (1.35 - d).clamp(0.0, 1.0);
                    let x = project(&self.view, self.css, Vec3::new(p.x, y, p.y)).map_or(0.0, |s| s.x / self.css.x * 2.0 - 1.0);
                    (g, x.clamp(-1.0, 1.0) * 0.7)
                }
            };
            if gain > 0.02 {
                out.push((gain, json!([q.key, (gain * 100.0).round() / 100.0, (pan * 100.0).round() / 100.0])));
            }
        }
        if out.is_empty() {
            return String::new();
        }
        out.sort_by(|a, b| b.0.total_cmp(&a.0));
        out.truncate(16);
        Value::Array(out.into_iter().map(|o| o.1).collect()).to_string()
    }

    pub fn minimap(&mut self) -> Vec<u8> {
        self.map.draw(&self.s.w, sight(&self.s.w, self.s.me));
        self.map.px.clone()
    }
    pub fn map_size(&self) -> u32 {
        self.s.w.map.w as u32
    }
    /// Corners of the picture on the ground, in tiles.
    pub fn outline(&self) -> Vec<f32> {
        self.cam.outline().iter().flat_map(|p| [p.x, p.y]).collect()
    }
    pub fn yaw(&self) -> f32 {
        self.cam.yaw()
    }
    /// Which player looks through this window; 255 is nobody.
    pub fn who(&self) -> u8 {
        self.s.me
    }
    pub fn map_kind(&self) -> u8 {
        self.s.w.cfg.map as u8
    }
    /// How much open water lies around the middle of the picture, 0 to 1.
    pub fn near_water(&self) -> f32 {
        let (m, at) = (&self.s.w.map, self.cam.at());
        let (cx, cy) = (at.x as i32, at.y as i32);
        let mut wet = 0;
        for y in cy - 8..=cy + 8 {
            for x in cx - 8..=cx + 8 {
                if x >= 0 && y >= 0 && x < m.w && y < m.h && m.ground[(y * m.w + x) as usize].wet() {
                    wet += 1;
                }
            }
        }
        (wet as f32 / 90.0).min(1.0) * (0.35 + 0.65 * self.cam.zoom())
    }
    /// How much of what is in the picture is burning.
    pub fn blaze(&self) -> f32 {
        self.scene.blaze
    }
    /// The little map of an example of this kind of ground.
    pub fn sample_map(kind: usize) -> Vec<u8> {
        let mut cfg = backdrop(20 + kind as u64);
        cfg.map = MAP_KINDS[kind % MAP_KINDS.len()];
        cfg.size = 120;
        let mut m = Minimap::default();
        m.draw(&World::new(cfg), GAIA);
        m.px
    }

    // ------------------------------------------------------------ match

    pub fn pause(&mut self, on: bool) {
        if self.s.online {
            if let Some(n) = &mut self.net {
                n.hold(on);
            }
        } else {
            self.s.paused = on;
        }
    }
    pub fn resign(&mut self) {
        self.s.order(Command::Resign);
    }
    pub fn tribute(&mut self, to: u8, res: u8, amount: u16) {
        self.s.order(Command::Tribute { to, res: RES[res as usize % 4], amount });
    }
    pub fn save(&self) -> Vec<u8> {
        if self.s.online || self.menu.is_some() {
            return vec![];
        }
        let mut out = vec![self.s.me];
        out.extend(instar_net::rules().to_le_bytes());
        out.extend(self.s.w.save());
        out
    }
    pub fn load(&mut self, data: &[u8]) -> Result<(), JsValue> {
        let bad = || err("Bản lưu này thuộc phiên bản trò chơi khác.");
        let (head, body) = data.split_at_checked(9).ok_or_else(bad)?;
        if head[1..] != instar_net::rules().to_le_bytes() {
            return Err(bad());
        }
        let w = World::load(body).ok_or_else(bad)?;
        self.net = None;
        self.s = Session::new(w, head[0], false);
        self.settle();
        self.rouse();
        self.events.push(json!({"t": "start", "online": false, "loaded": true}));
        Ok(())
    }
    pub fn result(&self) -> String {
        codex::result(&self.s.w, self.s.me).to_string()
    }

    // ------------------------------------------------------------ inspection

    pub fn stats(&self) -> String {
        let s = self.r.stats;
        format!("{} draws, {}k tris, {} insts, {} motes, tick {}", s.draws, s.tris / 1000, s.insts, self.scene.parts.len(), self.s.w.tick)
    }
    /// Milliseconds the graphics card needs for a frame.
    pub fn gpu_ms(&self) -> f32 {
        f32::from_bits(self.r.load.0.load(std::sync::atomic::Ordering::Relaxed))
    }
    pub fn heavy(&self) -> String {
        self.r.heavy()
    }
    pub fn state_hash(&self) -> String {
        format!("{}:{:016x}", self.s.w.tick, self.s.w.hash())
    }
    /// Hashes every 2000 ticks of a match among computer players, to compare
    /// with `headless trial`.
    pub fn trial(seed: u32, map: usize, players: usize) -> String {
        let mut w = World::new(MatchConfig::trial(seed as u64, MAP_KINDS[map % MAP_KINDS.len()], players));
        let mut out = String::new();
        for i in 0..=10 {
            out += &format!("{} {:016x}\n", w.tick, w.hash());
            (0..if i < 10 { 2000 } else { 0 }).for_each(|_| w.step(&[]));
        }
        out
    }
    /// Position of the n-th unit of a player.
    pub fn unit_at(&self, owner: u8, n: usize) -> Vec<f32> {
        self.s.w.owned(owner).nth(n).map_or(vec![], |u| vec![u.pos.x.f32(), u.pos.y.f32()])
    }
    /// Pixel under which a map position appears.
    pub fn where_is(&self, x: f32, y: f32) -> Vec<f32> {
        let z = self.r.land.as_ref().map_or(0.0, |l| l.heights.at(x, y));
        project(&self.view, self.css, Vec3::new(x, z, y)).map_or(vec![], |p| vec![p.x, p.y])
    }
    /// Where the biggest fight is: x, y, fighters.
    pub fn busiest(&self) -> Vec<f32> {
        brawl(&self.s.w).map_or(vec![], |(p, n)| vec![v2(p).x, v2(p).y, n as f32])
    }
    /// A parade of every model, for looking at the art.
    pub fn parade(&mut self) {
        self.s = Session::new(codex::parade(), 0, false);
        self.settle();
        self.s.paused = true;
        self.events.push(json!({"t": "start", "online": false}));
    }
    /// A small match against a sleepy rival, for the first steps.
    pub fn tutorial(&mut self) {
        self.quick(0, 11, 0, 2, 0);
        // Đối thủ tạm nghỉ cho tới khi hoàn thành hướng dẫn.
        self.s.w.ai.iter_mut().for_each(|a| *a = None);
    }
    /// Đánh thức toàn bộ đối thủ máy đang ngủ trong bài hướng dẫn.
    pub fn rouse(&mut self) {
        if self.s.online || self.menu.is_some() {
            return;
        }
        let w = &mut self.s.w;
        for (i, p) in w.players.iter().enumerate() {
            if let (instar_sim::player::Control::Ai(d), None) = (p.control, &w.ai[i]) {
                w.ai[i] = Some(instar_sim::ai::AiState::new(d, w.cfg.seed, i as u8));
            }
        }
    }
    /// Đưa góc nhìn và đánh dấu mục tiêu gần nhất cho bài hướng dẫn.
    pub fn show_spot(&mut self, what: &str) {
        let w = &self.s.w;
        let Some(p) = w.players.get(self.s.me as usize) else { return };
        let start = instar_sim::fx::V2::new(instar_sim::fx::Fx::int(p.start.0 as i32), instar_sim::fx::Fx::int(p.start.1 as i32));
        let nest = |owner: u8, k: BuildingKind| w.owned_blds(owner).find(|b| b.kind == k).map(|b| b.center());
        let home = nest(self.s.me, BuildingKind::GreatMound).unwrap_or(start);
        let node = |k: NodeKind| {
            w.nodes.iter().filter(|n| n.kind == k && n.amount > 0 && w.map.explored(n.x as i32, n.y as i32, 1 << self.s.me)).map(|n| n.center()).min_by_key(|c| c.dist(home))
        };
        let at = match what {
            "blossom" => node(NodeKind::Blossom),
            "grass" => node(NodeKind::Stalk),
            "pit" => nest(self.s.me, BuildingKind::MandiblePit),
            "rival" => w.players.iter().find(|q| q.team != p.team && q.alive).and_then(|q| w.owned_blds(q.id).next()).map(|b| b.center()),
            _ => Some(home),
        };
        let at = crate::scene::v2(at.unwrap_or(home));
        self.cam.look(at);
        self.scene.mark(at, [1.0, 0.9, 0.3]);
        self.events.push(json!({"t": "spot", "x": at.x, "y": at.y}));
    }
    /// Straight into a skirmish against the computer.
    pub fn quick(&mut self, map: usize, seed: u32, level: usize, players: usize, age: u8) {
        let p = |i: usize| PlayerSetup {
            name: if i == 0 { "Bạn".into() } else { format!("Đối thủ {i}") },
            faction: Faction::from_index(i + seed as usize),
            color: i as u8,
            team: i as u8,
            control: if i == 0 { Control::Human } else { Control::Ai([Difficulty::Gentle, Difficulty::Standard, Difficulty::Hard, Difficulty::Merciless][level % 4]) },
        };
        let cfg = MatchConfig {
            seed: seed as u64,
            map: MAP_KINDS[map % MAP_KINDS.len()],
            size: MatchConfig::size_for(players),
            players: (0..players.clamp(2, 8)).map(p).collect(),
            start: MatchConfig::START_MED,
            start_age: age,
            pop_cap: 200,
            standard_victory: true,
            explored: false,
        };
        self.s = Session::new(World::new(cfg), 0, false);
        self.settle();
        self.events.push(json!({"t": "start", "online": false}));
    }
}

/// The thick of the biggest fight, and how many are in it.
fn brawl(w: &World) -> Option<(V2, usize)> {
    let hot: Vec<V2> = w.units.iter().filter(|u| u.owner != GAIA && u.last_hit > 0 && w.tick.saturating_sub(u.last_hit) < 80).map(|u| u.pos).collect();
    let near = |p: V2| hot.iter().filter(|q| p.dist(**q) < Fx::int(6)).count();
    hot.iter().map(|p| (*p, near(*p))).max_by_key(|b| b.1).filter(|b| b.1 >= 3)
}

fn parse_secret(s: &str) -> u64 {
    u64::from_str_radix(s, 16).unwrap_or(0) | 1
}

/// Whose eyes to use: once a whole side has fallen it may watch everything.
fn sight(w: &World, me: u8) -> u8 {
    match w.players.get(me as usize) {
        Some(p) if w.winner.is_none() && w.players.iter().any(|q| q.team == p.team && q.alive) => me,
        _ => GAIA,
    }
}

/// Clocks that end the match unless someone stops them, in seconds left.
fn races(w: &World) -> Vec<Value> {
    if !w.cfg.standard_victory || w.winner.is_some() {
        return vec![];
    }
    let mut out = vec![];
    if let Some((team, since)) = w.hearts_since {
        let who: Vec<&str> = w.players.iter().filter(|p| p.team == team).map(|p| p.name.as_str()).collect();
        let color = w.players.iter().find(|p| p.team == team).map_or(9, |p| p.color as usize % COLORS.len());
        out.push(json!({"heart": true, "who": who.join(", "), "color": color, "left": (HEARTS_TICKS - (w.tick - since).min(HEARTS_TICKS)) / TICKS_PER_SEC}));
    }
    for b in w.blds.iter().filter(|b| b.kind == BuildingKind::AmberMonument && b.built) {
        let Some(p) = w.players.get(b.owner as usize) else { continue };
        let gone = w.tick.saturating_sub(b.acc as u32).min(MONUMENT_TICKS);
        out.push(json!({"heart": false, "who": p.name, "color": p.color, "left": (MONUMENT_TICKS - gone) / TICKS_PER_SEC}));
    }
    out
}

/// Fixed-point position from page coordinates.
pub fn at(p: Vec2) -> V2 {
    V2::new(Fx((p.x * 65536.0) as i32), Fx((p.y * 65536.0) as i32))
}
