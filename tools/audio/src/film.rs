//! The soundtrack of the trailer: the score, the sounds of the game where the film
//! shows them, and effects on its cuts, ducked against each other and mastered.
//!
//! Reads a cut list and, beside it, takes/<take>.json. Writes, beside it too,
//! sound.wav and stem_music.wav, stem_game.wav and stem_fx.wav, which add up to it.

use crate::bang::{Cue, KINDS};
use crate::dsp::*;
use crate::out::say;
use crate::space::{Space, FOREST};
use crate::trailer::{self, crew, HUSH, MARKS, PLAN};
use crate::GROUPS;
use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::Mutex;

/// Loudness of the whole and highest peak between the samples.
const LUFS: f64 = -14.0;
const CEILING: f64 = -1.2;

// -------------------------------------------------------------------- JSON

enum Json {
    Num(f64),
    Str(String),
    Arr(Vec<Json>),
    Obj(Vec<(String, Json)>),
    Other,
}
impl Json {
    fn read(path: &Path) -> Result<Json, String> {
        let text = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
        let b = text.trim_start_matches('\u{feff}').as_bytes();
        let mut at = 0;
        Json::value(b, &mut at).map_err(|e| format!("{}: {e} at byte {at}", path.display()))
    }
    fn skip(b: &[u8], at: &mut usize) -> u8 {
        while b.get(*at).is_some_and(|c| c.is_ascii_whitespace()) {
            *at += 1;
        }
        b.get(*at).copied().unwrap_or(0)
    }
    fn string(b: &[u8], at: &mut usize) -> Result<String, String> {
        let mut s = vec![];
        *at += 1;
        loop {
            match b.get(*at) {
                None => return Err("string without an end".into()),
                Some(b'"') => break,
                Some(b'\\') => {
                    *at += 1;
                    s.push(b.get(*at).copied().unwrap_or(b'?'));
                }
                Some(c) => s.push(*c),
            }
            *at += 1;
        }
        *at += 1;
        Ok(String::from_utf8_lossy(&s).into_owned())
    }
    fn value(b: &[u8], at: &mut usize) -> Result<Json, String> {
        match Json::skip(b, at) {
            open @ (b'{' | b'[') => {
                let (mut obj, mut arr) = (vec![], vec![]);
                *at += 1;
                loop {
                    match Json::skip(b, at) {
                        b'}' | b']' => break,
                        b',' => *at += 1,
                        b'"' if open == b'{' => {
                            let k = Json::string(b, at)?;
                            if Json::skip(b, at) != b':' {
                                return Err("no colon".into());
                            }
                            *at += 1;
                            obj.push((k, Json::value(b, at)?));
                        }
                        0 => return Err("the end came too early".into()),
                        _ if open == b'[' => arr.push(Json::value(b, at)?),
                        _ => return Err("no name".into()),
                    }
                }
                *at += 1;
                Ok(if open == b'{' { Json::Obj(obj) } else { Json::Arr(arr) })
            }
            b'"' => Json::string(b, at).map(Json::Str),
            b't' | b'f' | b'n' => {
                while b.get(*at).is_some_and(|c| c.is_ascii_alphabetic()) {
                    *at += 1;
                }
                Ok(Json::Other)
            }
            _ => {
                let from = *at;
                while b.get(*at).is_some_and(|c| b"+-.eE0123456789".contains(c)) {
                    *at += 1;
                }
                std::str::from_utf8(&b[from..*at]).ok().and_then(|s| s.parse().ok()).map(Json::Num).ok_or("no value".into())
            }
        }
    }
    fn get(&self, key: &str) -> Option<&Json> {
        match self {
            Json::Obj(o) => o.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }
    fn num(&self, key: &str) -> Option<f64> {
        match self.get(key) {
            Some(Json::Num(x)) if x.is_finite() => Some(*x),
            _ => None,
        }
    }
    fn text(&self, key: &str) -> &str {
        match self.get(key) {
            Some(Json::Str(s)) => s,
            _ => "",
        }
    }
    fn list(&self, key: &str) -> &[Json] {
        match self.get(key) {
            Some(Json::Arr(a)) => a,
            _ => &[],
        }
    }
}

// ----------------------------------------------------------------- the cuts

struct Shot {
    take: String,
    /// Pictures: where it begins in the film and in the take, and how many.
    at: f64,
    from: f64,
    frames: f64,
    gain: f64,
}
struct Hit {
    at: f64,
    kind: String,
    gain: f64,
    pan: f64,
    len: Option<f64>,
}
struct Cut {
    fps: f64,
    frames: f64,
    shots: Vec<Shot>,
    hits: Vec<Hit>,
}
/// Takes that bring no cues although something walks past the lens: effects that last
/// as long as the shot, with gain and pan.
const BEDS: &[(&str, &[(&str, f64, f64)])] = &[("haul", &[("wind", 0.5, 0.0), ("skitter", 0.6, 0.3)])];
impl Cut {
    fn read(path: &Path) -> Result<Cut, String> {
        let j = Json::read(path)?;
        let mut shots: Vec<Shot> = vec![];
        for s in j.list("shots") {
            let s = Shot {
                take: s.text("take").into(),
                at: s.num("at").ok_or("a shot has no \"at\"")?,
                from: s.num("from").unwrap_or(0.0),
                frames: s.num("frames").ok_or("a shot has no \"frames\"")?,
                gain: s.num("gain").unwrap_or(1.0),
            };
            // A take that simply goes on is one shot.
            match shots.last_mut() {
                Some(l) if l.take == s.take && l.gain == s.gain && (l.at + l.frames - s.at).abs() < 0.01 && (l.from + l.frames - s.from).abs() < 0.01 => l.frames += s.frames,
                _ => shots.push(s),
            }
        }
        let mut hits: Vec<Hit> = j
            .list("hits")
            .iter()
            .map(|h| Hit { at: h.num("at").unwrap_or(0.0), kind: h.text("kind").into(), gain: h.num("gain").unwrap_or(1.0), pan: h.num("pan").unwrap_or(0.0), len: h.num("len") })
            .collect();
        for s in &shots {
            for (kind, gain, pan) in BEDS.iter().filter(|b| b.0 == s.take).flat_map(|b| b.1) {
                hits.push(Hit { at: s.at, kind: kind.to_string(), gain: gain * s.gain, pan: *pan, len: Some(s.frames) });
            }
        }
        Ok(Cut { fps: j.num("fps").unwrap_or(30.0), frames: j.num("frames").unwrap_or(trailer::frames() as f64), shots, hits })
    }
    fn at(&self, frame: f64) -> usize {
        ns(frame / self.fps)
    }
}

// ------------------------------------------------------- sounds of the game

/// Interface and stings: they belong to the player, or have a key of their own.
fn silent(key: &str) -> bool {
    const NO: [&str; 16] = ["click", "hover", "error", "alarm", "bell", "chat", "ping", "countdown", "train_done", "research_done", "victory", "defeat", "heart", "moult", "swayed", "mend"];
    key.starts_with("sel_") || key.starts_with("ack_") || key.starts_with("amb_") || key.starts_with("mus_") || NO.contains(&key)
}
/// Takes of one sound: more than the game has, all as loud as they are in it.
struct Pool {
    takes: Vec<Buf>,
    level: f64,
    pitch: f64,
    /// Seconds between two of a kind, at least.
    gap: f64,
}
fn pool(key: &str) -> Option<Pool> {
    // The game rings a chord when a building is done; in the film something falls into place.
    let key = if key == "built" { "place" } else { key };
    let g = GROUPS.iter().find(|g| g.key == key)?;
    let many = if g.level > -19.0 { g.n + 2 } else { g.n.max(10) };
    let takes = (0..many)
        .map(|i| {
            let mut x = (g.make)(i % g.n, &Rng::named(g.key, i));
            let k = db(g.level - loudness(&[&x]).m);
            scale(&mut x, k);
            x
        })
        .collect();
    let gap = if g.level > -17.0 { 0.18 } else if g.level > -21.5 { 0.11 } else { 0.055 };
    Some(Pool { takes, level: g.level, pitch: g.pitch, gap })
}
/// One sound at its place in a shot.
#[derive(Clone)]
struct Blow {
    /// Seconds from the start of the shot; may lie before it.
    t: f64,
    key: String,
    /// dB, distance included.
    gain: f64,
    dist: f64,
    pan: f64,
    pace: f64,
}
/// Plays a recording at another speed.
fn bend(x: &[f32], rate: f64) -> Buf {
    let n = (x.len() as f64 / rate) as usize;
    let get = |i: isize| if i >= 0 && (i as usize) < x.len() { x[i as usize] as f64 } else { 0.0 };
    (0..n)
        .map(|i| {
            let pos = i as f64 * rate;
            let (k, f) = (pos as isize, pos.fract());
            let (a, b, c, d) = (get(k - 1), get(k), get(k + 1), get(k + 2));
            (b + 0.5 * f * (c - a + f * (2.0 * a - 5.0 * b + 4.0 * c - d + f * (3.0 * (b - c) + d - a)))) as f32
        })
        .collect()
}
/// Blows of a shot that are heard one by one, and those that only make up the crowd.
fn choose(all: &[Blow], pools: &HashMap<String, Pool>, g: &Rng) -> (Vec<usize>, Vec<usize>) {
    let loud: Vec<f64> = all.iter().map(|b| pools[&b.key].level + b.gain + 1.2 * g.g().clamp(-2.0, 2.0)).collect();
    let mut order: Vec<usize> = (0..all.len()).collect();
    order.sort_by(|a, b| loud[*b].total_cmp(&loud[*a]));
    let (mut taken, mut rest): (Vec<usize>, Vec<usize>) = (vec![], vec![]);
    for i in order {
        let near = |w: f64| taken.iter().filter(move |k| (all[**k].t - all[i].t).abs() < w);
        // Slow motion spreads them out by itself.
        let gap = pools[&all[i].key].gap;
        let crowded = near(gap).any(|k| all[*k].key == all[i].key)
            || near(0.030).count() >= 2
            || near(0.120).count() >= 6
            || near(0.5).count() >= 17
            // What is this much softer would only blur the louder one.
            || near(0.070).any(|k| loud[*k] > loud[i] + 13.0);
        if crowded { &mut rest } else { &mut taken }.push(i);
    }
    // A crowd of more than so many is noise.
    let sec = all.iter().map(|b| b.t).fold(0.0, f64::max) + 1.0;
    while rest.len() as f64 > 45.0 * sec {
        rest.swap_remove(g.i(rest.len()));
    }
    (taken, rest)
}
/// Everything heard in a shot, from its first picture to a little beyond its last.
fn shot(s: &Shot, blows: &[Blow], sec: f64, target: f64, pools: &HashMap<String, Pool>, open: &Space, seed: usize) -> (Stereo, String) {
    const TAIL: f64 = 0.45;
    /// Sounds that were ringing when the shot began.
    const BEFORE: f64 = 1.2;
    let g = Rng::named(&s.take, seed);
    let len = ns(sec + TAIL + BEFORE);
    let (mut near, mut far, mut echo) = (Stereo::new(len), Stereo::new(len), Stereo::new(len));
    let (taken, rest) = choose(blows, pools, &g);
    let mut last: HashMap<&str, usize> = HashMap::new();
    let mut play = |i: usize, crowd: bool| {
        let b = &blows[i];
        let p = &pools[&b.key];
        let before = last.get(b.key.as_str()).copied().unwrap_or(usize::MAX);
        let k = loop {
            let k = g.i(p.takes.len());
            if k != before || p.takes.len() == 1 {
                break k;
            }
        };
        last.insert(&b.key, k);
        // Slow motion: deeper, longer, darker, in a larger room.
        let slow = b.pace.clamp(0.1, 1.0);
        let rate = slow.powf(0.55) * b.pace.clamp(1.0, 4.0).powf(0.15) * (1.0 + p.pitch * g.r(-1.0, 1.0));
        let mut x = bend(&p.takes[k], rate);
        Biquad::lp(17000.0 / (1.0 + b.dist / 7.0) * slow.powf(0.35), 0.6).on(&mut x);
        // Heard from the side, small things are thin.
        let at = ns(b.t + BEFORE);
        let gain = db(b.gain) * if slow < 0.9 { 1.25 } else { 1.0 };
        if crowd {
            far.put(at, &x, (b.pan * 1.3).clamp(-1.0, 1.0), gain);
        } else {
            near.put(at, &x, b.pan * 0.8, gain);
            echo.put(at, &x, b.pan * 0.5, gain * db(-15.0 + 8.0 * (b.dist / 16.0).min(1.0) + 7.0 * (1.0 - slow)));
        }
    };
    taken.iter().for_each(|i| play(*i, false));
    rest.iter().for_each(|i| play(*i, true));
    far.eq(Biquad::lp(2600.0, 0.6));
    far.eq(Biquad::hp(170.0, 0.6));
    echo.mix(&far, 0.35);
    near.mix(&far, db(-10.0));
    echo.eq(Biquad::hp(150.0, 0.6));
    let mut wet = open.alone(&echo);
    wet.mix(&near, 1.0);
    let skip = ns(BEFORE);
    let n = ns(sec);
    for c in [&mut wet.l, &mut wet.r] {
        c.drain(..skip);
        c.resize(n + ns(TAIL), 0.0);
        fade(c, 0.010, 0.0);
        shape(c, |t| 1.0 - smooth((t - sec) / TAIL));
    }
    let l = loudness(&[&wet.l[..n], &wet.r[..n]]).i;
    if l < -69.0 {
        return (wet, format!("{:3} sounds, nothing to hear", blows.len()));
    }
    let k = (target - l).clamp(-14.0, 6.0);
    wet.scale(db(k) * s.gain);
    (wet, format!("{:3} of {:3} sounds, {:3} in the crowd, {l:6.1} LUFS {k:+5.1} dB", taken.len(), blows.len(), rest.len()))
}

/// The bus of the game: every shot with the sounds the camera heard.
fn game(cut: &Cut, dir: &Path, len: usize) -> Stereo {
    let mut takes: BTreeMap<&str, Option<Json>> = BTreeMap::new();
    for s in &cut.shots {
        takes.entry(&s.take).or_insert_with(|| Json::read(&dir.join("takes").join(format!("{}.json", s.take))).map_err(|e| say(&format!("  no sounds for \"{}\": {e}", s.take))).ok());
    }
    // What is heard in each shot.
    let mut blows: Vec<Vec<Blow>> = vec![];
    let (mut keys, mut unknown): (Vec<String>, Vec<String>) = (vec![], vec![]);
    for (n, s) in cut.shots.iter().enumerate() {
        let g = Rng::named("cues", n);
        let mut v = vec![];
        let cues = takes[s.take.as_str()].as_ref().map_or(&[][..], |j| j.list("cues"));
        let (t0, sec) = (s.from / cut.fps, s.frames / cut.fps);
        for c in cues {
            let key = c.text("key");
            let t = c.num("t").unwrap_or(0.0) - t0;
            if silent(key) || t < -1.0 || t >= sec {
                continue;
            }
            let Some(group) = GROUPS.iter().find(|g| g.key == key) else {
                if !unknown.iter().any(|k| k == key) {
                    unknown.push(key.into());
                }
                continue;
            };
            if !keys.iter().any(|k| k == key) {
                keys.push(key.into());
            }
            let range = if group.range == 0 { 40.0 } else { group.range as f64 };
            let dist = c.num("dist").unwrap_or(0.0).max(0.0);
            // Softer with distance, and gone at twice the range it has in the game.
            let far = -10.0 * (1.0 + (dist / (0.22 * range)).powi(2)).log10() + to_db(1.0 - smooth((dist / range - 1.3) / 0.7));
            let gain = to_db(c.num("gain").unwrap_or(1.0)) + far;
            if gain > -50.0 {
                // The film knows the picture; within it, everybody has a moment of their own.
                v.push(Blow { t: t + g.r(0.0, 0.026), key: key.into(), gain, dist, pan: c.num("pan").unwrap_or(0.0).clamp(-1.0, 1.0), pace: c.num("pace").unwrap_or(1.0) });
            }
        }
        blows.push(v);
    }
    if !unknown.is_empty() {
        say(&format!("  not among the sounds of the game: {}", unknown.join(", ")));
    }
    let pools = Mutex::new(HashMap::new());
    crew(keys.len(), |i| {
        if let Some(p) = pool(&keys[i]) {
            pools.lock().unwrap().insert(keys[i].clone(), p);
        }
    });
    let pools = pools.into_inner().unwrap();
    let open = Space::new(&FOREST, "film");
    let bus = Mutex::new((Stereo::new(len), vec![]));
    crew(cut.shots.len(), |i| {
        let s = &cut.shots[i];
        if blows[i].is_empty() {
            return;
        }
        let target = section_at((s.at + s.frames / 2.0) / cut.fps * 30.0).game;
        let (x, note) = shot(s, &blows[i], s.frames / cut.fps, target, &pools, &open, i);
        let mut b = bus.lock().unwrap();
        b.0.mix_at(&x, cut.at(s.at), 1.0);
        b.1.push((s.at as i64, format!("  {:5} {:12} {note}", s.at, s.take)));
    });
    let (bus, mut notes) = bus.into_inner().unwrap();
    notes.sort();
    notes.iter().for_each(|n| say(&n.1));
    bus
}
fn section_at(frame: f64) -> &'static trailer::Section {
    let mut at = 0.0;
    for s in PLAN {
        at += (s.bars * trailer::BAR_FRAMES) as f64;
        if frame < at {
            return s;
        }
    }
    &PLAN[PLAN.len() - 1]
}

// ------------------------------------------------------------------ effects

/// The bus of the effects, and what the others have to give way to: (moment in
/// seconds, dB of bass, dB of the rest, seconds to recover).
fn effects(cut: &Cut, len: usize) -> (Stereo, Vec<(f64, f64, f64, f64)>) {
    // Impacts, all else, and who gives way to what.
    let bus = Mutex::new((Stereo::new(len), Stereo::new(len), vec![]));
    // Impacts on one picture are one impact: the loudest leads, the others colour it.
    let force = |h: &Hit| KINDS.iter().find(|k| k.name == h.kind && k.duck.0 < 0.0).map(|k| k.level + to_db(h.gain.max(1e-3)));
    let leads = |i: usize| {
        let me = force(&cut.hits[i])?;
        Some((0..cut.hits.len()).all(|j| i == j || (cut.hits[i].at - cut.hits[j].at).abs() > 2.0 || force(&cut.hits[j]).is_none_or(|f| f < me || f == me && i < j)))
    };
    let mut odd: Vec<&str> = cut.hits.iter().map(|h| h.kind.as_str()).filter(|k| *k != "silence" && !KINDS.iter().any(|x| x.name == *k)).collect();
    odd.sort();
    odd.dedup();
    if !odd.is_empty() {
        say(&format!("  no such effect: {}. There are: silence, {}", odd.join(", "), KINDS.iter().map(|k| k.name).collect::<Vec<_>>().join(", ")));
    }
    crew(cut.hits.len(), |i| {
        let h = &cut.hits[i];
        let Some(k) = KINDS.iter().find(|k| k.name == h.kind) else { return };
        let ch = trailer::chord_at(h.at / cut.fps * 30.0);
        let g = Rng::named(k.name, i);
        let dir = if h.pan != 0.0 { h.pan.signum() } else if i % 2 == 0 { 1.0 } else { -1.0 };
        let (mut x, lead) = (k.make)(&Cue { root: ch.low(24.0), chord: &ch.pcs, len: h.len.unwrap_or(k.len).max(4.0) / cut.fps, dir, g: &g });
        let a = (0.7 * h.pan.clamp(-1.0, 1.0) + 1.0) * PI / 4.0;
        let v = db(k.level - x.loud().m) * h.gain * if leads(i) == Some(false) { db(-4.0) } else { 1.0 };
        scale(&mut x.l, v * a.cos() * 1.4142);
        scale(&mut x.r, v * a.sin() * 1.4142);
        // A foot or a drum may be loud, but its first millisecond must not eat the music.
        limit(&mut [&mut x.l, &mut x.r], db(k.level + 11.0).max(0.4) * h.gain.max(1.0), 0.03);
        let (at, lead) = (cut.at(h.at), ns(lead));
        // What would begin before the film does is cut off.
        let late = lead.saturating_sub(at);
        for c in [&mut x.l, &mut x.r] {
            c.drain(..late.min(c.len()));
        }
        let mut b = bus.lock().unwrap();
        if k.duck.0 < 0.0 {
            b.0.mix_at(&x, at.saturating_sub(lead), 1.0);
            let soft = h.gain.clamp(0.0, 1.0);
            b.2.push((at as f64 / SR, k.duck.0 * soft, k.duck.1 * soft, k.duck.2));
        } else {
            b.1.mix_at(&x, at.saturating_sub(lead), 1.0);
        }
    });
    let (mut hits, mut air, duck) = bus.into_inner().unwrap();
    // Whatever rushes towards an impact must not hide it.
    give_way(&mut air, &duck.iter().map(|d| (d.0, 2.0 * d.2, 2.0 * d.2, 0.6 * d.3)).collect::<Vec<_>>());
    hits.mix(&air, 1.0);
    (hits, duck)
}

// ------------------------------------------------------------------ mixdown

/// Samples between two values of a control curve.
const STEP: usize = 32;
/// Makes room for impacts: their moment is quiet in the others' bass, less so above.
fn give_way(x: &mut Stereo, duck: &[(f64, f64, f64, f64)]) {
    let n = x.len();
    let (mut low, mut all) = (vec![0.0f64; n / STEP + 2], vec![0.0f64; n / STEP + 2]);
    for (at, bass, rest, sec) in duck {
        let from = ((at - 0.012) * SR).max(0.0) as usize / STEP;
        for i in from..low.len() {
            let t = (i * STEP) as f64 / SR - at;
            let e = smooth((t + 0.012) / 0.010) * if t < 0.05 { 1.0 } else { (-(t - 0.05) * 3.0 / sec).exp() };
            if t > 3.0 * sec {
                break;
            }
            low[i] = low[i].min(bass * e);
            all[i] = all[i].min(rest * e);
        }
    }
    for c in [&mut x.l, &mut x.r] {
        let (mut a, mut b) = (Biquad::lp(115.0, 0.7), Lp1::new(230.0));
        for (i, s) in c.iter_mut().enumerate() {
            let (k, f) = (i / STEP, (i % STEP) as f64 / STEP as f64);
            let deep = b.run(a.run(*s as f64));
            let (gl, ga) = (lerp(low[k], low[k + 1], f), lerp(all[k], all[k + 1], f));
            if gl < -0.01 || ga < -0.01 {
                *s = (deep * db(gl) + (*s as f64 - deep) * db(ga)) as f32;
            }
        }
    }
}
/// Where the game is loud, the music leaves it a little room in the middle.
fn listen(music: &mut Stereo, game: &Stereo) {
    let mut key: Buf = game.l.iter().zip(&game.r).map(|(a, b)| (a + b) * 0.5).collect();
    Biquad::hp(300.0, 0.7).on(&mut key);
    let mut power: Buf = music.l.iter().zip(&music.r).map(|(a, b)| (a + b) * 0.5).collect();
    Biquad::hp(300.0, 0.7).on(&mut power);
    let (mut fast, mut slow, mut g) = (Lp1::new(12.0), Lp1::new(3.0), Lp1::new(4.0));
    let mut cut = vec![0f64; music.len()];
    for i in 0..cut.len() {
        let (a, b) = (fast.run((key[i] as f64).powi(2)), slow.run((power[i] as f64).powi(2)));
        // Nothing until the game comes within 9 dB of the music.
        let over = 10.0 * ((a + 1e-9) / (b + 1e-7)).log10() + 9.0;
        cut[i] = g.run(-(over * 0.35).clamp(0.0, 2.5));
    }
    for c in [&mut music.l, &mut music.r] {
        let mut bell = Biquad::bp(1500.0, 0.45);
        for (s, g) in c.iter_mut().zip(&cut) {
            *s += (bell.run(*s as f64) * (db(*g) - 1.0)) as f32;
        }
    }
}
/// Nothing at all from one moment to another: gone in 10 ms, back at once.
fn hush(x: &mut Stereo, spans: &[(usize, usize)]) {
    let (down, back) = (ns(0.010), ns(0.0005));
    for c in [&mut x.l, &mut x.r] {
        for (a, b) in spans {
            for i in a.saturating_sub(down)..(*b).min(c.len()) {
                let out = 1.0 - smooth((i as f64 - (*a as f64 - down as f64)) / down as f64);
                let back = smooth((i as f64 - (*b as f64 - back as f64)) / back as f64);
                c[i] *= out.max(back) as f32;
            }
        }
    }
}
/// Gain for a sample as high as `x`: 1 up to 2.5 dB below the ceiling, and never so
/// much that more than 1.2 dB over it is left.
fn rounded(x: f32) -> f32 {
    let (a, room) = (0.75 * db(CEILING) as f32, 0.40 * db(CEILING) as f32);
    if x <= a { 1.0 } else { (a + room * ((x - a) / room).tanh()) / x }
}
/// One gain for all buses that brings their sum to its loudness and keeps its peaks
/// under the ceiling. Returns the sum and a word on how much was held back.
fn master(buses: &mut [Stereo; 3]) -> (Stereo, String) {
    let n = buses[0].len();
    let mut dry = Stereo::new(n);
    buses.iter().for_each(|b| dry.mix(b, 1.0));
    let mut k = db(LUFS - dry.loud().i);
    let mut tries = 0;
    let (sum, held) = loop {
        let mut sum = dry.clone();
        sum.scale(k);
        // The tips of the drums are rounded off, both ears alike; what is still too high
        // is turned down. A quiet channel of its own shows how much that was.
        let mut held = vec![0.01f32; n];
        for i in 0..n {
            let g = rounded(sum.l[i].abs().max(sum.r[i].abs()));
            sum.l[i] *= g;
            sum.r[i] *= g;
            held[i] *= g;
        }
        limit(&mut [&mut sum.l, &mut sum.r, &mut held], db(CEILING), 0.09);
        let off = LUFS - sum.loud().i;
        tries += 1;
        if off.abs() < 0.04 || tries == 6 {
            held.iter_mut().for_each(|h| *h *= 100.0);
            break (sum, held);
        }
        k *= db(off);
    };
    for b in buses.iter_mut() {
        for c in [&mut b.l, &mut b.r] {
            c.iter_mut().zip(&held).for_each(|(s, h)| *s *= h * k as f32);
        }
    }
    let down: Vec<f64> = held.chunks(1600).map(|c| -to_db(c.iter().fold(1f32, |m, x| m.min(*x)) as f64)).collect();
    let busy: Vec<f64> = down.iter().copied().filter(|d| *d > 0.1).collect();
    // Where it had most to do.
    let mut worst: Vec<(f64, usize)> = down.chunks(16).enumerate().map(|(i, c)| c.iter().enumerate().fold((0.0, 0), |m, (k, d)| if *d > m.0 { (*d, i * 16 + k) } else { m })).collect();
    worst.sort_by(|a, b| b.0.total_cmp(&a.0));
    let note = format!(
        "gain {:+.1} dB; peaks held back in {:.0} % of the pictures, by {:.1} dB on average and {:.1} dB at most (pictures {})",
        to_db(k),
        100.0 * busy.len() as f64 / down.len() as f64,
        busy.iter().sum::<f64>() / busy.len().max(1) as f64,
        busy.iter().copied().fold(0.0, f64::max),
        worst[..5].iter().map(|w| w.1.to_string()).collect::<Vec<_>>().join(", ")
    );
    (sum, note)
}

/// 24-bit WAV.
fn write(path: &Path, x: &Stereo) {
    let bytes = (x.len() * 6) as u32;
    let mut b = Vec::with_capacity(bytes as usize + 44);
    b.extend(b"RIFF");
    b.extend((36 + bytes).to_le_bytes());
    b.extend(b"WAVEfmt ");
    b.extend(16u32.to_le_bytes());
    b.extend([1u8, 0, 2, 0]);
    b.extend(48_000u32.to_le_bytes());
    b.extend(288_000u32.to_le_bytes());
    b.extend([6u8, 0, 24, 0]);
    b.extend(b"data");
    b.extend(bytes.to_le_bytes());
    for (l, r) in x.l.iter().zip(&x.r) {
        for s in [l, r] {
            let v = (*s as f64 * 8_388_608.0).round().clamp(-8_388_608.0, 8_388_607.0) as i32;
            b.extend(&v.to_le_bytes()[..3]);
        }
    }
    std::fs::write(path, b).unwrap();
}

/// Mixes the film. `list` is the cut list; without one there is only music.
pub fn mix(list: &Path) {
    let dir = list.parent().unwrap();
    let cut = match Cut::read(list) {
        Ok(c) => c,
        Err(e) => {
            say(&format!("  {e}\n  so there is only music"));
            Cut { fps: 30.0, frames: trailer::frames() as f64, shots: vec![], hits: vec![] }
        }
    };
    let len = cut.at(cut.frames);
    let mut music = trailer::assemble();
    for c in [&mut music.l, &mut music.r] {
        c.resize(len, 0.0);
    }
    let mut game = game(&cut, dir, len);
    let (mut fx, duck) = effects(&cut, len);
    listen(&mut music, &game);
    give_way(&mut music, &duck);
    give_way(&mut game, &duck);
    let mut spans: Vec<(usize, usize)> = cut.hits.iter().filter(|h| h.kind == "silence").map(|h| (cut.at(h.at), cut.at(h.at + h.len.unwrap_or(4.0)))).collect();
    for (name, a, b) in HUSH {
        let at = |beat: f64| cut.at((trailer::start(name) as f64 + beat * 16.0) / 30.0 * cut.fps);
        spans.push((at(*a), at(*b)));
    }
    for b in [&mut music, &mut game, &mut fx] {
        hush(b, &spans);
        for c in [&mut b.l, &mut b.r] {
            fade(c, 0.0, 0.004);
        }
    }
    let mut buses = [music, game, fx];
    let (sum, note) = master(&mut buses);
    write(&dir.join("sound.wav"), &sum);
    for (b, name) in buses.iter().zip(["music", "game", "fx"]) {
        write(&dir.join(format!("stem_{name}.wav")), b);
    }
    report(&sum, &buses, &note, &cut);
}

// ------------------------------------------------------------------- report

/// How far from `at` the sound breaks out, in ms, and by how many dB on average over
/// four bands: a single click among a hundred must not be taken for the drum.
fn onset(x: &Stereo, at: usize) -> (f64, f64) {
    const HOP: usize = 12;
    const WIN: usize = 144;
    let reach = ns(0.025);
    let from = at.saturating_sub(reach + 4800);
    let to = (at + reach + 2 * WIN).min(x.len());
    let mono: Buf = (from..to).map(|i| x.l[i] + x.r[i]).collect();
    let first = (at - from).saturating_sub(reach) / HOP;
    let mut rise = vec![0f64; (mono.len() - WIN) / HOP];
    for (lo, hi) in [(180.0, 600.0), (600.0, 2000.0), (2000.0, 6000.0), (6000.0, 16000.0)] {
        let mut m = mono.clone();
        Biquad::hp(lo, 0.7).on(&mut m);
        Biquad::lp(hi, 0.7).on(&mut m);
        let e: Vec<f64> = (0..rise.len()).map(|i| to_db(rms(&m[i * HOP..i * HOP + WIN]) + 1e-3)).collect();
        for i in WIN / HOP..rise.len() {
            rise[i] += (e[i] - e[i - WIN / HOP]).max(-6.0) / 4.0;
        }
    }
    let (i, best) = rise.iter().copied().enumerate().skip(first).fold((0, -99.0), |m, x| if x.1 > m.1 { x } else { m });
    ((from as f64 + (i * HOP) as f64 - at as f64) / SR * 1000.0, best)
}
fn report(sum: &Stereo, buses: &[Stereo; 3], note: &str, cut: &Cut) {
    let bar = cut.at(64.0 / 30.0 * cut.fps);
    let bars = sum.len().div_ceil(bar);
    let level = |x: &Stereo, a: usize, b: usize| {
        let l = loudness(&[&x.l[a..b], &x.r[a..b]]).i;
        if l < -69.0 { "     .".into() } else { format!("{l:6.1}") }
    };
    const BANDS: [(f64, &str); 7] = [(60.0, "<60"), (150.0, "150"), (400.0, "400"), (1000.0, "1k"), (2500.0, "2.5k"), (6000.0, "6k"), (20000.0, ">6k")];
    say("bar  picture section   short  phone | music  game    fx   | share of the energy in dB, bands up to");
    say(&format!("                         LUFS   LU   |  LUFS  LUFS  LUFS |{}", BANDS.map(|b| format!("{:>6}", b.1)).join("")));
    // What a telephone plays of it.
    let mut small = sum.clone();
    for f in [Biquad::hp(260.0, 0.54), Biquad::hp(260.0, 1.3), Biquad::lp(11000.0, 0.7)] {
        small.eq(f);
    }
    for i in 0..bars {
        let (a, b) = (i * bar, ((i + 1) * bar).min(sum.len()));
        // Three seconds around the middle of the bar.
        let mid = (a + b) / 2;
        let (sa, sb) = (mid.saturating_sub(ns(1.5)), (mid + ns(1.5)).min(sum.len()));
        let p = spectrum(&sum.l[a..b].iter().zip(&sum.r[a..b]).map(|(l, r)| l + r).collect::<Vec<f32>>(), 1 << 17);
        let mut e = [1e-20f64; 7];
        for (k, p) in p.iter().enumerate().skip(1) {
            let f = k as f64 * SR / (1 << 17) as f64;
            if let Some(j) = BANDS.iter().position(|b| f < b.0) {
                e[j] += 10f64.powf(p / 10.0);
            }
        }
        let all: f64 = e.iter().sum();
        say(&format!(
            "{:3} {:7}  {:9} {} {:5.1} |{}{}{} |{}",
            i + 1,
            i * 64,
            section_at(i as f64 * 64.0).name,
            level(sum, sa, sb),
            loudness(&[&small.l[a..b], &small.r[a..b]]).i - loudness(&[&sum.l[a..b], &sum.r[a..b]]).i,
            level(&buses[0], a, b),
            level(&buses[1], a, b),
            level(&buses[2], a, b),
            e.map(|e| format!("{:6.0}", 10.0 * (e / all).log10())).join("")
        ));
    }
    let mut line = String::from("on time (ms off, dB of the rise):");
    for (name, beat, what) in MARKS {
        let f = trailer::start(name) as f64 + beat * 16.0;
        let at = cut.at(f / 30.0 * cut.fps);
        if at + 1200 < sum.len() {
            let (ms, rise) = onset(sum, at);
            line += &format!("\n  {f:5} {what:18} {ms:+5.1} {rise:5.0}{}", if ms.abs() > 5.0 { "  <-" } else { "" });
        }
    }
    say(&line);
    let (mut ab, mut aa, mut bb) = (0.0, 1e-20, 1e-20);
    for (l, r) in sum.l.iter().zip(&sum.r) {
        ab += (*l * *r) as f64;
        aa += (*l * *l) as f64;
        bb += (*r * *r) as f64;
    }
    let one: Buf = sum.l.iter().zip(&sum.r).map(|(l, r)| (l + r) * 0.5).collect();
    let l = sum.loud();
    say(&format!(
        "{:.3} s, {:.1} LUFS, loudest 400 ms {:.1}, true peak {:.2} dB, left/right {:.2}, on one loudspeaker {:+.1} LU\n{note}",
        sum.len() as f64 / SR,
        l.i,
        l.m,
        to_db(true_peak(&sum.l).max(true_peak(&sum.r))),
        ab / f64::sqrt(aa * bb),
        loudness(&[&one, &one]).i - l.i
    ));
}

/// Stands back: another program is rendering pictures.
#[cfg(windows)]
pub fn step_back() {
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn SetPriorityClass(process: isize, class: u32) -> i32;
    }
    const IDLE: u32 = 0x40;
    // SAFETY: both calls only concern this process and take no pointers.
    unsafe {
        SetPriorityClass(GetCurrentProcess(), IDLE);
    }
}
#[cfg(not(windows))]
pub fn step_back() {}
