//! The stage and the camera operator of tools/trailer, called from JavaScript.
//! Everything goes through the ordinary world: whoever fights here really does.

use super::*;
use crate::film::{disc, Lens};
use instar_sim::defs::{Tech, ALL_TECHS};
use instar_sim::map::{Ground, BLOCK_NODE, BLOCK_WATER, RESERVED};
use instar_sim::slab::Eid;
use instar_sim::world::{Act, Stance};
use serde::de::DeserializeOwned;

fn num(v: &Value, k: &str, d: f64) -> f64 {
    v[k].as_f64().unwrap_or(d)
}
fn read<T: DeserializeOwned>(v: &Value, k: &str) -> Result<T, JsValue> {
    serde_json::from_value(v[k].clone()).map_err(|e| err(format!("{k}: {e} in {v}")))
}
fn spot(v: &Value) -> V2 {
    at(Vec2::new(num(v, "x", 0.0) as f32, num(v, "y", 0.0) as f32))
}
/// Degrees to the turns of the simulation; 0 looks along +x, 90 along +y.
fn turn(v: &Value, k: &str) -> u16 {
    (num(v, k, 0.0) / 360.0 * 65536.0).rem_euclid(65536.0) as u16
}

impl Game {
    /// Whoever was given a pose holds it. Every tick of the simulation takes it away again, and
    /// the scene must never see that: it would begin to blend into the pose from the start.
    fn hold(&mut self) {
        for (id, act, since) in &self.poses {
            if let Some(u) = self.s.w.units.get_mut(*id) {
                (u.act, u.act_arg, u.act_tick) = (*act, 0, *since);
            }
        }
    }
    /// The film camera takes over. True while one is running.
    pub(super) fn aim(&mut self) -> bool {
        self.hold();
        let Some(l) = self.lens else { return false };
        let Some(f) = &mut self.r.film else { return false };
        let size = f.size();
        let look = l.look(Vec2::new(size.0 as f32, size.1 as f32), self.look.0);
        f.aim(&self.r.gpu, &look, &l, self.look.0, self.look.1);
        self.view = look.view;
        true
    }
}

#[wasm_bindgen]
impl Game {
    /// A new world to film in: {seed, map, size, players: [{faction, color, age}], bare}.
    pub fn film_set(&mut self, text: &str) -> Result<(), JsValue> {
        let v: Value = serde_json::from_str(text).map_err(err)?;
        let none = vec![];
        let players: Vec<PlayerSetup> = v["players"]
            .as_array()
            .unwrap_or(&none)
            .iter()
            .enumerate()
            .map(|(i, p)| PlayerSetup {
                name: p["name"].as_str().unwrap_or("").to_string(),
                faction: Faction::from_index(num(p, "faction", i as f64) as usize),
                color: num(p, "color", i as f64) as u8,
                team: num(p, "team", i as f64) as u8,
                control: if p["ai"].is_null() { Control::Human } else { Control::Ai(Difficulty::from_u8(num(p, "ai", 2.0) as u8)) },
            })
            .collect();
        let cfg = MatchConfig {
            seed: num(&v, "seed", 1.0) as u64,
            map: MAP_KINDS[num(&v, "map", 0.0) as usize % MAP_KINDS.len()],
            size: num(&v, "size", 96.0) as u16,
            players,
            start: std::array::from_fn(|i| v["start"][i].as_i64().unwrap_or(9000) as i32),
            start_age: num(&v, "age", 3.0) as u8,
            pop_cap: 300,
            standard_victory: false,
            explored: true,
        };
        let mut w = World::new(cfg);
        // How long they have been at it, in seconds.
        w.tick = (num(&v, "clock", 0.0) * TICKS_PER_SEC as f64) as u32;
        if v["bare"].as_bool().unwrap_or(true) {
            let units: Vec<Eid> = w.units.iter().map(|u| u.id).collect();
            units.into_iter().for_each(|u| {
                w.units.remove(u);
            });
            let homes: Vec<Eid> = w.blds.iter().map(|b| b.id).collect();
            homes.into_iter().for_each(|b| w.apply(w.blds.get(b).map_or(0, |b| b.owner), &Command::Delete { ids: vec![b] }));
        }
        self.leave();
        self.poses.clear();
        self.swept.clear();
        self.s = Session::new(w, GAIA, false);
        Ok(())
    }

    /// Take over a world saved by `World::save`, for instance a real match.
    pub fn film_load(&mut self, data: &[u8]) -> bool {
        let Some(w) = World::load(data) else { return false };
        self.leave();
        self.s = Session::new(w, GAIA, false);
        true
    }
    pub fn film_save(&self) -> Vec<u8> {
        self.s.w.save()
    }

    /// Dress the set: a list of steps, answered with the numbers of what they made.
    pub fn film_do(&mut self, text: &str) -> Result<Vec<u32>, JsValue> {
        let list: Vec<Value> = serde_json::from_str(text).map_err(err)?;
        let mut out = vec![];
        // On a stage nobody has lost just because they own nothing.
        self.s.w.players.iter_mut().for_each(|p| p.alive = true);
        self.s.w.winner = None;
        for v in &list {
            let w = &mut self.s.w;
            let owner = num(v, "owner", 255.0) as u8;
            let owner = if (owner as usize) < w.players.len() { owner } else { GAIA };
            let id = Eid(num(v, "id", 0.0) as u32);
            let r2 = {
                let r = num(v, "r", 0.0);
                r * r
            };
            let (cx, cy) = (num(v, "x", 0.0), num(v, "y", 0.0));
            let inside = |p: V2| (p.x.f32() as f64 - cx).powi(2) + (p.y.f32() as f64 - cy).powi(2) < r2;
            match v["op"].as_str().unwrap_or("") {
                "unit" => {
                    let id = w.spawn_unit(read(v, "kind")?, owner, spot(v), turn(v, "face"));
                    let max = w.units.get(id).map_or(1, |u| u.hp);
                    if let Some(u) = w.units.get_mut(id) {
                        u.hp = ((max as f64 * num(v, "hp", 1.0)) as i32).max(1);
                        if !v["stance"].is_null() {
                            u.stance = read::<Stance>(v, "stance")?;
                        }
                        if !v["load"].is_null() {
                            u.load = num(v, "load", 10.0) as i32;
                            u.load_res = read(v, "res")?;
                        }
                    }
                    out.push(id.0);
                }
                "building" => {
                    let built = v["built"].as_bool().unwrap_or(true);
                    let id = w.place(owner, read(v, "kind")?, cx as i32, cy as i32, v["rot"].as_bool().unwrap_or(false), built);
                    out.push(id.0);
                }
                "node" => out.push(w.spawn_node_sized(read(v, "kind")?, cx as i32, cy as i32, num(v, "w", 1.0) as i32, num(v, "h", 1.0) as i32, num(v, "amount", 100.0) as i32, num(v, "variant", 0.0) as u8).0),
                // A stalk is cut through, a bead of resin used up.
                "fell" => {
                    let Some(n) = w.nodes.remove(id) else { continue };
                    let k = w.map.at(n.x as i32, n.y as i32);
                    w.map.occ[k] = Eid::NONE;
                    w.map.block[k] &= !(BLOCK_NODE | RESERVED);
                    w.map.pass_rev += 1;
                    w.events.push(Event::NodeGone { id, kind: n.kind, variant: n.variant, pos: n.center() });
                }
                "clear" => {
                    let what = v["what"].as_str().unwrap_or("nodes");
                    if what != "units" {
                        let gone: Vec<Eid> = w.nodes.iter().filter(|n| inside(n.center())).map(|n| n.id).collect();
                        for id in gone {
                            let Some(n) = w.nodes.remove(id) else { continue };
                            for (i, j) in (0..n.h as i32).flat_map(|j| (0..n.w as i32).map(move |i| (i, j))) {
                                let k = w.map.at(n.x as i32 + i, n.y as i32 + j);
                                w.map.occ[k] = Eid::NONE;
                                w.map.block[k] &= !(BLOCK_NODE | RESERVED);
                            }
                        }
                        w.map.pass_rev += 1;
                    }
                    if what != "nodes" {
                        let gone: Vec<Eid> = w.units.iter().filter(|u| inside(u.pos)).map(|u| u.id).collect();
                        for u in gone {
                            w.units.remove(u);
                        }
                    }
                }
                "order" => {
                    let c: Command = read(v, "cmd")?;
                    w.apply(owner, &c);
                }
                "tell" => {
                    let tick = w.tick;
                    let Some(u) = w.units.get_mut(id) else { continue };
                    for (k, x) in v.as_object().unwrap() {
                        let n = x.as_f64().unwrap_or(0.0);
                        match k.as_str() {
                            "hp" => u.hp = n as i32,
                            "glow" => u.glow = n as u16,
                            "heart" => u.heart = x.as_bool().unwrap_or(false),
                            "stance" => u.stance = read(v, "stance")?,
                            "face" => (u.facing, u.prev_facing) = (turn(v, "face"), turn(v, "face")),
                            "act" => {
                                let a: Act = read(v, "act")?;
                                (u.act, u.act_arg, u.act_tick) = (a, 0, tick);
                            }
                            _ => {}
                        }
                    }
                }
                "pose" => {
                    self.poses.retain(|p| p.0 != id);
                    if !v["act"].is_null() {
                        self.poses.push((id, read(v, "act")?, w.tick));
                    }
                }
                // Nothing loose may lie here.
                "sweep" => self.swept.push((Vec2::new(cx as f32, cy as f32), num(v, "r", 1.0) as f32)),
                // Dust, crumbs or drops thrown up at a place.
                "puff" => {
                    let c = v["c"].as_array().map_or([0.42, 0.30, 0.19], |a| [0, 1, 2].map(|i| a.get(i).and_then(|x| x.as_f64()).unwrap_or(0.3) as f32));
                    let p = Vec2::new(cx as f32, cy as f32);
                    let y = self.r.land.as_ref().map_or(1.0, |l| l.heights.at(p.x, p.y)) + num(v, "h", 0.1) as f32;
                    let (at, n, r, size) = (Vec3::new(p.x, y, p.y), num(v, "n", 8.0) as usize, num(v, "r", 1.0) as f32, num(v, "size", 0.2) as f32);
                    match v["what"].as_str().unwrap_or("dust") {
                        "crumbs" => self.scene.parts.crumbs(at, n, r, size, c),
                        "splash" => self.scene.parts.splash(at, n, r, size, c),
                        "sparkle" => self.scene.parts.sparkle(at, n, r, 0.8, size, c),
                        _ => self.scene.parts.burst(at, n, r, size, c, num(v, "a", 0.5) as f32),
                    }
                }
                "building_set" => {
                    let Some((total, max)) = w.blds.get(id).map(|b| (w.build_total(b), w.bstats(b).hp)) else { continue };
                    let Some(b) = w.blds.get_mut(id) else { continue };
                    b.hp = (num(v, "hp", b.hp as f64 / max as f64) * max as f64) as i32;
                    if let Some(s) = v["share"].as_f64() {
                        (b.started, b.built) = (true, s >= 1.0);
                        b.progress = (total as f64 * s.clamp(0.0, 1.0)) as u32;
                    }
                }
                "techs" => {
                    if let Some(p) = w.players.get_mut(owner as usize) {
                        let f = p.faction;
                        p.techs = ALL_TECHS.iter().filter(|t: &&Tech| t.def().faction.is_none_or(|x| x == f)).fold(0, |m, t| m | 1 << *t as u64);
                        p.rebuild();
                    }
                }
                "flatten" => w.map.flatten(cx as i32, cy as i32, num(v, "w", 1.0) as i32, num(v, "h", 1.0) as i32),
                // A hill or a hollow with soft shoulders; `h` in tiles.
                "raise" => {
                    let (r, h) = (num(v, "r", 1.0), num(v, "h", 0.0));
                    for y in 0..=w.map.h {
                        for x in 0..=w.map.w {
                            let d = ((x as f64 - cx).powi(2) + (y as f64 - cy).powi(2)).sqrt() / r;
                            if d < 1.0 {
                                let k = 0.5 + 0.5 * (d * std::f64::consts::PI).cos();
                                let c = w.map.corner(x, y);
                                let to = w.map.elev[c] as f64 + h * 16.0 * k;
                                w.map.elev[c] = to.clamp(0.0, 250.0) as u8;
                            }
                        }
                    }
                    w.map.elev_rev += 1;
                }
                // Even ground of a given height within `r`, blending out over `soft`. Water stands at 1.
                "level" => {
                    let (r, soft, h) = (num(v, "r", 1.0), num(v, "soft", 3.0), num(v, "h", 1.6));
                    for y in 0..=w.map.h {
                        for x in 0..=w.map.w {
                            let d = ((((x as f64 - cx).powi(2) + (y as f64 - cy).powi(2)).sqrt() - r) / soft).clamp(0.0, 1.0);
                            let k = 1.0 - d * d * (3.0 - 2.0 * d);
                            let c = w.map.corner(x, y);
                            let old = w.map.elev[c] as f64;
                            w.map.elev[c] = (old + (h * 16.0 - old) * k).round().clamp(0.0, 250.0) as u8;
                            if k > 0.5 && w.map.inside(x, y) {
                                let t = w.map.at(x, y);
                                w.map.block[t] &= !BLOCK_WATER;
                            }
                        }
                    }
                    (w.map.elev_rev, w.map.pass_rev) = (w.map.elev_rev + 1, w.map.pass_rev + 1);
                }
                "ground" => {
                    let kind = [Ground::Loam, Ground::Moss, Ground::Litter, Ground::Sand, Ground::Mud, Ground::Shallow, Ground::Deep, Ground::Wood][num(v, "kind", 0.0) as usize % 8];
                    for y in 0..w.map.h {
                        for x in 0..w.map.w {
                            if inside(V2::tile(x, y)) {
                                let k = w.map.at(x, y);
                                w.map.ground[k] = kind;
                            }
                        }
                    }
                }
                other => return Err(err(format!("no step called {other}"))),
            }
        }
        Ok(out)
    }

    /// The set is dressed: build the land, sow the litter, load the camera.
    pub fn film_ready(&mut self) {
        self.lens = None;
        self.settle();
        self.s.w.events.clear();
        self.recast = true;
        let swept = &self.swept;
        self.scene.leaves.retain(|l| !swept.iter().any(|(p, r)| p.distance(Vec2::new(l.at[0], l.at[1])) < r + l.at[2] * 0.5));
        self.last_run = 0.0;
        self.last_frame = 0.0;
        self.cam.set_zoom(1.0, true);
        if self.r.film.as_ref().map(|f| f.size()) != Some((self.r.pixels().x as u32, self.r.pixels().y as u32)) {
            self.r.load_film();
        }
    }

    /// The light: a mood to start from, and what to change about it.
    pub fn film_light(&mut self, text: &str) -> Result<(), JsValue> {
        let v: Value = serde_json::from_str(text).map_err(err)?;
        let mut m = crate::sky::mood(num(&v, "mood", 0.0) as usize);
        if !v["sun"].is_null() {
            let (a, e) = (num(&v["sun"], "az", 150.0).to_radians() as f32, num(&v["sun"], "el", 38.0).to_radians() as f32);
            m.sun_dir = Vec3::new(a.cos() * e.cos(), e.sin(), a.sin() * e.cos());
        }
        let three = |k: &str, old: Vec3| match v[k].as_array() {
            Some(a) if a.len() == 3 => Vec3::new(a[0].as_f64().unwrap_or(1.0) as f32, a[1].as_f64().unwrap_or(1.0) as f32, a[2].as_f64().unwrap_or(1.0) as f32),
            _ => old * v[k].as_f64().unwrap_or(1.0) as f32,
        };
        m.sun = three("light", m.sun);
        m.zenith = three("zenith", m.zenith);
        m.horizon = three("horizon", m.horizon);
        m.leaf = three("leaf", m.leaf);
        m.haze = three("haze", m.haze);
        m.haze_density = num(&v, "fog", m.haze_density as f64) as f32;
        m.exposure = num(&v, "exposure", m.exposure as f64) as f32;
        m.dapple = num(&v, "dapple", m.dapple as f64) as f32;
        m.wet = num(&v, "wet", m.wet as f64) as f32;
        m.rain = num(&v, "rain", m.rain as f64) as f32;
        self.r.set_moods(m);
        self.scene.fireflies = v["fireflies"].as_bool().unwrap_or(false);
        Ok(())
    }

    /// The chemistry: see `Stock`. Lists of numbers by name.
    pub fn film_stock(&mut self, text: &str) -> Result<(), JsValue> {
        let v: Value = serde_json::from_str(text).map_err(err)?;
        let Some(f) = &mut self.r.film else { return Ok(()) };
        f.stock = Default::default();
        let s = &mut f.stock;
        for (k, slot) in [("air", &mut s.air), ("beam", &mut s.beam), ("back", &mut s.back), ("tint", &mut s.tint), ("dev", &mut s.dev), ("lift", &mut s.lift), ("gain", &mut s.gain)] {
            if let Some(a) = v[k].as_array() {
                for (o, x) in slot.iter_mut().zip(a) {
                    *o = x.as_f64().unwrap_or(0.0) as f32;
                }
            }
        }
        Ok(())
    }

    /// The direction in which felled stalks fall, in degrees.
    pub fn film_lean(&mut self, deg: f32) {
        self.scene.lean = Some(deg.to_radians());
    }

    /// Let time pass without looking.
    pub fn film_run(&mut self, seconds: f32) -> Result<(), JsValue> {
        let lens = self.lens.take();
        let film = self.r.film.take();
        let mut left = seconds;
        while left > 1e-6 {
            let dt = left.min(0.05);
            left -= dt;
            self.last_run += dt as f64 * 1000.0;
            let now = self.last_run;
            self.last_run -= dt as f64 * 1000.0;
            self.pump(now);
            self.hold();
            // Animation and particles move on as well, unseen.
            self.unseen(dt);
        }
        self.last_frame = self.last_run;
        self.lens = lens;
        self.r.film = film;
        Ok(())
    }

    /// Begin a picture made of `n` looks.
    pub fn film_open(&mut self, n: u32) {
        self.look = (0, n.max(1));
        if let Some(f) = &mut self.r.film {
            f.open();
        }
    }
    /// One look, `dt` seconds of the world after the last. `sun` is the sun's radius in degrees.
    pub fn film_look(&mut self, dt: f32, lens: &[f32], sun: f32) -> Result<(), JsValue> {
        let l = Lens::read(lens);
        self.lens = Some(l);
        self.cam.jump(Vec2::new(l.eye.x + (l.at.x - l.eye.x) * 0.5, l.eye.z + (l.at.z - l.eye.z) * 0.5));
        self.cam.set_zoom(1.0, true);
        // The sun is a disc, not a point.
        let still = self.r.mood.sun_dir;
        let d = disc(self.look.0 + 13, 0.618_033_988_75, 0.267_949_192_4) * sun.to_radians();
        let side = still.cross(Vec3::Y).normalize_or(Vec3::X);
        self.r.mood.sun_dir = (still + side * d.x + side.cross(still) * d.y).normalize();
        let done = self.frame(self.last_frame + dt as f64 * 1000.0);
        self.r.mood.sun_dir = still;
        self.look.0 += 1;
        done
    }
    /// The picture: half floats, RGBA, row by row.
    pub fn film_develop(&mut self) -> js_sys::Promise {
        let Some(buf) = self.r.develop() else { return js_sys::Promise::reject(&err("no film")) };
        js_sys::Promise::new(&mut |ok, no| {
            let b = buf.clone();
            buf.slice(..).map_async(wgpu::MapMode::Read, move |r| {
                let _ = match r {
                    Ok(()) => {
                        let out = b.slice(..).get_mapped_range().map(|v| js_sys::Uint8Array::from(&v[..]));
                        b.unmap();
                        match out {
                            Ok(v) => ok.call1(&JsValue::NULL, &v),
                            Err(e) => no.call1(&JsValue::NULL, &err(e)),
                        }
                    }
                    Err(e) => no.call1(&JsValue::NULL, &err(e)),
                };
            });
        })
    }

    // ------------------------------------------------------------ where things are

    /// x, height, y, facing in degrees, kind, act, hp; empty if it is no more.
    pub fn film_where(&self, id: u32) -> Vec<f32> {
        let a = self.s.alpha;
        let ground = |p: Vec2| self.r.land.as_ref().map_or(0.0, |l| l.heights.at(p.x, p.y));
        if let Some(u) = self.s.w.units.get(Eid(id)) {
            let p = v2(u.prev).lerp(v2(u.pos), a);
            let f = u.prev_facing as f32 + u.facing.wrapping_sub(u.prev_facing) as i16 as f32 * a;
            return vec![p.x, ground(p), p.y, f / 65536.0 * 360.0, u.kind as u8 as f32, u.act as u8 as f32, u.hp as f32];
        }
        if let Some(b) = self.s.w.blds.get(Eid(id)) {
            let p = v2(b.center());
            return vec![p.x, ground(p), p.y, 0.0, b.kind as u8 as f32, 0.0, b.hp as f32];
        }
        vec![]
    }
    pub fn film_ground(&self, x: f32, y: f32) -> f32 {
        self.r.land.as_ref().map_or(0.0, |l| l.heights.at(x, y))
    }
    /// Everyone alive: [id, kind, owner, x, y].
    pub fn film_units(&self) -> String {
        json!(self.s.w.units.iter().filter(|u| u.alive() && u.inside.is_none()).map(|u| json!([u.id.0, u.kind, if u.owner == GAIA { 255 } else { u.owner }, u.pos.x.f32(), u.pos.y.f32()])).collect::<Vec<_>>()).to_string()
    }
    pub fn film_buildings(&self) -> String {
        json!(self.s.w.blds.iter().map(|b| json!([b.id.0, b.kind, b.owner, b.x, b.y, b.w, b.h, b.built])).collect::<Vec<_>>()).to_string()
    }
    /// Size of a model: half extents along x, height, half extents along y.
    pub fn film_size(&self, name: &str) -> Vec<f32> {
        self.r.models.iter().find(|m| m.name == name).map_or(vec![], |m| vec![m.lo.x, m.lo.y, m.lo.z, m.hi.x, m.hi.y, m.hi.z])
    }
    /// Sounds since the last call, with their places: [key, gain, x, y] or [key, gain].
    pub fn film_cues(&mut self) -> String {
        let out: Vec<Value> = std::mem::take(&mut self.scene.cues).into_iter().map(|q| match q.at {
            Some(p) => json!([q.key, q.gain, p.x, p.y]),
            None => json!([q.key, q.gain]),
        }).collect();
        Value::Array(out).to_string()
    }
    pub fn film_tick(&self) -> f32 {
        self.s.w.tick as f32 + self.s.alpha
    }
}

impl Game {
    /// What `frame` does for the living, without drawing them.
    fn unseen(&mut self, dt: f32) {
        self.time += dt;
        let c = Ctx { w: &self.s.w, r: &self.r, v: &self.view, me: GAIA, alpha: self.s.alpha, time: self.time, dt, zoom: 1.0, no_spiders: self.no_spiders };
        self.scene.build(&c, &Overlay { plain: true, ..Default::default() });
    }
}
