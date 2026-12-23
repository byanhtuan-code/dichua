//! From parts to a finished piece: performance, balance, room, master. And a
//! proof-reader that looks for clashes nobody meant to write.

use crate::dsp::*;
use crate::inst::*;
use crate::out::say;
use crate::score::*;
use crate::space::{Space, Spec};
use std::sync::Mutex;

#[derive(Clone)]
pub enum Voice {
    Lute,
    Harp,
    Kantele,
    Bass,
    Marimba,
    Husk,
    Quartz,
    Flute,
    /// Number of players, size of the instrument (1 bass, 1.4 tenor, 1.9 treble).
    Viols(usize, f64),
    /// Vowel over bars: 0 oo, 1 oh, 2 ah.
    Choir(&'static [(f64, f64)]),
    Glass,
    Drums,
}
use Voice::*;

pub struct Part {
    pub name: &'static str,
    pub voice: Voice,
    pub line: Line,
    /// Loudness while it plays, in LUFS, before the whole is levelled.
    pub loud: f64,
    pub pan: f64,
    /// Amount sent to the room.
    pub send: f64,
    pub habit: Habit,
}
/// A part with the usual place on stage and manners of its instrument.
pub fn part(name: &'static str, voice: Voice, line: Line, loud: f64) -> Part {
    let h = |lag: f64, loose: f64, touch: f64, roll: f64| Habit { lag, loose, touch, roll };
    let (pan, send, habit) = match voice {
        Lute => (-0.22, 0.42, h(0.004, 0.011, 0.07, 0.024)),
        Harp => (0.25, 0.55, h(0.0, 0.010, 0.08, 0.030)),
        Kantele => (0.35, 0.75, h(0.0, 0.010, 0.09, 0.022)),
        Bass => (0.0, 0.18, h(-0.004, 0.008, 0.06, 0.0)),
        Marimba => (0.08, 0.42, h(0.0, 0.008, 0.09, 0.012)),
        Husk => (-0.12, 0.38, h(0.0, 0.008, 0.10, 0.012)),
        Quartz => (0.0, 0.9, h(0.0, 0.014, 0.10, 0.03)),
        Flute => (0.12, 0.62, h(0.012, 0.014, 0.04, 0.0)),
        Viols(..) => (-0.1, 0.55, h(-0.02, 0.012, 0.04, 0.0)),
        Choir(_) => (0.0, 0.85, h(-0.12, 0.03, 0.05, 0.0)),
        Glass => (0.0, 0.9, h(-0.1, 0.03, 0.06, 0.05)),
        Drums => (0.0, 0.30, h(0.0, 0.006, 0.08, 0.0)),
    };
    Part { name, voice, line, loud, pan, send, habit }
}
impl Part {
    pub fn pan(mut self, x: f64) -> Part {
        self.pan = x;
        self
    }
    pub fn send(mut self, x: f64) -> Part {
        self.send = x;
        self
    }
    fn sustains(&self) -> bool {
        matches!(self.voice, Flute | Viols(..) | Choir(_) | Glass)
    }
}

pub struct Piece {
    pub key: &'static str,
    pub title: &'static str,
    pub mood: &'static str,
    pub tonic: &'static str,
    pub bpm: f64,
    pub looped: bool,
    pub bar: f64,
    pub bars: usize,
    pub tempo: Tempo,
    /// What the harmony is meant to be, for the proof-reader.
    pub harmony: Vec<Chord>,
    /// Strings left free on the lute.
    pub open: &'static [f64],
    pub space: &'static Spec,
    pub parts: Vec<Part>,
    /// Integrated loudness of the result.
    pub level: f64,
}

/// One stem, before balance.
fn play(p: &Part, piece: &Piece, len: usize) -> Stereo {
    let g = Rng::named(p.name, piece.key.len() + piece.bars);
    let mut ev = perform(&p.line, &piece.tempo, p.habit, &g);
    macro_rules! go {
        ($f:expr) => {{
            let f = $f;
            even(&mut ev, &f);
            f(&ev, len, &g)
        }};
    }
    let mut s = match &p.voice {
        Lute => {
            let mut s = go!(|e: &[Ev], n: usize, g: &Rng| LUTE.play(e, n, g));
            if !piece.open.is_empty() {
                let mut h = halo(&s, piece.open, 5.0);
                let k = db(s.loud().i - 17.0 - h.loud().i);
                h.scale(k);
                s.mix(&h, 1.0);
            }
            s
        }
        Harp => go!(|e: &[Ev], n: usize, g: &Rng| HARP.play(e, n, g)),
        Kantele => go!(|e: &[Ev], n: usize, g: &Rng| KANTELE.play(e, n, g)),
        Bass => go!(|e: &[Ev], n: usize, g: &Rng| BASS.play(e, n, g)),
        Marimba => go!(|e: &[Ev], n: usize, g: &Rng| bars(Bars::Marimba, e, n, g)),
        Husk => go!(|e: &[Ev], n: usize, g: &Rng| bars(Bars::Husk, e, n, g)),
        Quartz => go!(|e: &[Ev], n: usize, g: &Rng| bars(Bars::Quartz, e, n, g)),
        Flute => {
            legato(&mut ev, &p.line);
            go!(flute)
        }
        Viols(n, size) => {
            legato(&mut ev, &p.line);
            go!(|e: &[Ev], len: usize, g: &Rng| viols(e, *n, *size, len, g))
        }
        Choir(v) => {
            let v = curve(&v.iter().map(|(b, x)| (piece.tempo.sec(b * piece.bar), *x)).collect::<Vec<_>>());
            go!(|e: &[Ev], n: usize, g: &Rng| choir(e, &v, n, g))
        }
        Glass => go!(glass),
        Drums => drums(&ev, len, &g),
    };
    let cut = match p.voice {
        Drums | Bass => 28.0,
        Harp | Viols(..) => 55.0,
        Lute | Marimba | Husk => 75.0,
        Choir(_) => 110.0,
        Kantele | Flute | Glass => 200.0,
        Quartz => 350.0,
    };
    s.eq(Biquad::hp(cut, 0.6));
    s
}

fn section(p: &Piece) -> usize {
    (p.bars / 26).max(1).next_power_of_two()
}
/// Loudness of every few bars, as a line of a table.
fn by_section(p: &Piece, x: &Stereo) -> String {
    let k = section(p);
    (0..p.bars)
        .step_by(k)
        .map(|b| {
            let at = |b: usize| ns(p.tempo.sec(b as f64 * p.bar)).min(x.len());
            let (a, b) = (at(b), at((b + k).min(p.bars)));
            let l = loudness(&[&x.l[a..b], &x.r[a..b]]).i;
            if l < -60.0 { "   .".into() } else { format!("{l:4.0}") }
        })
        .collect()
}

/// Plays, balances and masters a piece. Returns it with a report.
pub fn render(piece: &Piece, table: bool) -> (Stereo, String) {
    let end = piece.tempo.sec(piece.bars as f64 * piece.bar);
    let tail = 9.0;
    let len = ns(end + tail);
    let mix = Mutex::new((Stereo::new(len), Stereo::new(len), vec![]));
    let next = std::sync::atomic::AtomicUsize::new(0);
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get().saturating_sub(3).max(2));
    std::thread::scope(|s| {
        for _ in 0..threads.min(piece.parts.len()) {
            s.spawn(|| {
                while let Some(p) = piece.parts.get(next.fetch_add(1, std::sync::atomic::Ordering::Relaxed)) {
                    if p.line.is_empty() {
                        continue;
                    }
                    let mut x = play(p, piece, len);
                    let l = x.loud().i;
                    let k = db(p.loud - l);
                    x.scale(k);
                    let a = (p.pan + 1.0) * PI / 4.0;
                    let (gl, gr) = (a.cos() * 1.4142, a.sin() * 1.4142);
                    let rows = if table { by_section(piece, &x) } else { String::new() };
                    let mut m = mix.lock().unwrap();
                    add(&mut m.0.l, 0, &x.l, gl);
                    add(&mut m.0.r, 0, &x.r, gr);
                    add(&mut m.1.l, 0, &x.l, gl * p.send);
                    add(&mut m.1.r, 0, &x.r, gr * p.send);
                    m.2.push(format!("   {:10}{rows} peak {:4.0}", p.name, to_db(peak(&x.l).max(peak(&x.r)))));
                }
            });
        }
    });
    let (mut dry, mut send, names) = mix.into_inner().unwrap();
    send.eq(Biquad::hp(130.0, 0.6));
    send.eq(Biquad::lp(9500.0, 0.6));
    let mut wet = Space::new(piece.space, piece.key).apply(&send);
    let wl = wet.loud().i - dry.loud().i;
    dry.l.resize(wet.len(), 0.0);
    dry.r.resize(wet.len(), 0.0);
    wet.mix(&dry, 1.0);
    let mut x = wet;
    x.eq(Biquad::hp(26.0, 0.707));
    x.eq(Biquad::high_shelf(3200.0, 3.0));
    let mut note = format!("room {wl:+.1} LU");
    if table {
        let mut names = names;
        names.sort();
        let head: String = (0..piece.bars).step_by(section(piece)).map(|b| format!("{b:4}")).collect();
        let total = by_section(piece, &x);
        note = format!("loudness by section, bar\n   {:10}{head}\n{}\n   {:10}{total}\n   {note}", "", names.join("\n"), "all");
    }
    if piece.looped {
        let n = ns(end);
        x.wrap(n);
        let g = db(piece.level - x.loud().i);
        x.scale(g);
        // Three rounds through the limiter; the middle one has seen both seams.
        let mut three = Stereo { l: x.l.repeat(3), r: x.r.repeat(3) };
        note += &format!("; true peak {:+.1} dB before limiting", to_db(true_peak(&x.l).max(true_peak(&x.r))));
        limit(&mut [&mut three.l, &mut three.r], db(-1.8), 0.12);
        x = Stereo { l: three.l[n..2 * n].to_vec(), r: three.r[n..2 * n].to_vec() };
    } else {
        let g = db(piece.level - x.loud().i);
        x.scale(g);
        note += &format!("; true peak {:+.1} dB before limiting", to_db(true_peak(&x.l).max(true_peak(&x.r))));
        limit(&mut [&mut x.l, &mut x.r], db(-1.8), 0.12);
        // Ends where the room has fallen silent.
        let floor = db(-62.0) as f32;
        let last = (0..x.len()).rev().find(|i| x.l[*i].abs() > floor || x.r[*i].abs() > floor).unwrap_or(0);
        let n = (last + ns(0.15)).min(x.len());
        for c in [&mut x.l, &mut x.r] {
            c.truncate(n);
            fade(c, 0.004, 1.2);
        }
    }
    (x, note)
}

/// Finds semitone and tritone rubs that last, long notes foreign to the
/// harmony, and hidden octaves between the outer melodies.
pub fn proof(piece: &Piece) {
    let at = |t: f64| piece.harmony.iter().find(|c| t >= c.t - 1e-6 && t < c.t + c.d - 1e-6);
    let place = |t: f64| format!("{}.{:.2}", (t / piece.bar + 1e-6) as usize, t - ((t / piece.bar + 1e-6).floor() * piece.bar));
    let sec = |a: f64, b: f64| piece.tempo.sec(b) - piece.tempo.sec(a);
    // (from, to, pitch, part), with a little ringing for struck strings.
    let mut all: Vec<(f64, f64, f64, usize)> = vec![];
    for (k, p) in piece.parts.iter().enumerate() {
        if matches!(p.voice, Drums) {
            continue;
        }
        for n in &p.line {
            all.push((n.t, n.t + if p.sustains() { n.d } else { n.d.max(0.4) }, n.p, k));
        }
    }
    all.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut lines = vec![];
    for i in 0..all.len() {
        let a = all[i];
        for b in &all[i + 1..] {
            if b.0 >= a.1 {
                break;
            }
            let len = sec(b.0.max(a.0), a.1.min(b.1));
            let ic = (a.2 - b.2).abs().rem_euclid(12.0);
            let hard = ic == 1.0 || ic == 11.0;
            if len < 0.45 || !(hard || ic == 6.0 && len > 1.0) {
                continue;
            }
            let c = at(b.0);
            let inside = |p: f64| c.is_some_and(|c| c.pcs.contains(&(p as i32).rem_euclid(12)) || c.bass == (p as i32).rem_euclid(12));
            // Both belong to the chord: it was asked for.
            if inside(a.2) && inside(b.2) {
                continue;
            }
            lines.push(format!(
                "   {:>8} {:8} {}({}) against {}({}) for {len:.1} s over {}",
                place(b.0),
                if hard { "semitone" } else { "tritone" },
                name(a.2),
                piece.parts[a.3].name,
                name(b.2),
                piece.parts[b.3].name,
                c.map_or("-", |c| &c.name)
            ));
        }
    }
    let mut foreign = 0;
    for p in &piece.parts {
        if matches!(p.voice, Drums) {
            continue;
        }
        for n in &p.line {
            let Some(c) = at(n.t) else { continue };
            let d = sec(n.t, (n.t + n.d).min(c.t + c.d));
            if d > 1.2 && !c.pcs.contains(&(n.p as i32).rem_euclid(12)) {
                let r = (n.p as i32 - c.pcs[0]).rem_euclid(12);
                // Fifths, sixths and ninths colour a chord; anything else should move on.
                if ![2, 7, 9].contains(&r) && !(r == 10 && c.pcs.len() == 3) {
                    foreign += 1;
                    lines.push(format!("   {:>8} long     {}({}) for {d:.1} s over {}", place(n.t), name(n.p), p.name, c.name));
                }
            }
        }
    }
    // Two lines that leave and reach a fifth or an octave together, from beat to
    // beat, stop being two lines.
    let single = |p: &Part| !p.line.is_empty() && p.line.windows(2).all(|w| w[1].t >= w[0].t + w[0].d - 1e-6) && (p.sustains() || matches!(p.voice, Bass | Lute));
    let solo: Vec<&Part> = piece.parts.iter().filter(|p| single(p)).collect();
    for (i, a) in solo.iter().enumerate() {
        for b in &solo[i + 1..] {
            let mut moves = vec![];
            for w in a.line.windows(2) {
                let sound = |t: f64| b.line.iter().find(|n| t >= n.t - 1e-6 && t < n.t + n.d - 1e-6);
                let (Some(x), Some(y)) = (sound(w[0].t), sound(w[1].t)) else { continue };
                let (p, q) = ((w[0].p - x.p).rem_euclid(12.0), (w[1].p - y.p).rem_euclid(12.0));
                // Both must move, to notes struck together.
                if (w[1].p - w[0].p) * (y.p - x.p) > 0.0 && (y.t - w[1].t).abs() < 1e-6 && p == q && (p == 0.0 || p == 7.0) {
                    moves.push(format!("{}{}", place(w[1].t), if p == 0.0 { "=" } else { "" }));
                }
            }
            // Whole phrases together are a doubling, and meant.
            if !moves.is_empty() && moves.len() * 3 < a.line.len().min(b.line.len()) {
                say(&format!("   parallels {} / {}: {}", a.name, b.name, moves.join(" ")));
            }
        }
    }
    say(&format!("{}: {} notes in {} parts, {} clashes, {foreign} long foreign notes", piece.key, all.len(), piece.parts.len(), lines.len() - foreign));
    lines.iter().for_each(|l| say(l));
}
