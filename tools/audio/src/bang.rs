//! What the trailer needs besides music and the sounds of the game: impacts, air
//! rushing past, swells that end on a cut, a falling stalk, a spider. Each effect
//! knows how much of it comes before its moment and is tuned to the harmony there.

use crate::dsp::*;
use crate::epic::*;
use crate::inst::{bars, glass, Bars, Ev, HARP, KANTELE, SLUR};
use crate::kit::*;
use crate::space::{Space, Spec};
use std::sync::OnceLock;

// -------------------------------------------------------------------- rooms

/// Where the drums stand: boards, and walls not far away.
const STAGE: Spec = Spec {
    size: [19.0, 14.0, 9.0],
    t60: &[(60.0, 1.2), (200.0, 1.4), (700.0, 1.35), (2000.0, 1.2), (5000.0, 0.85), (12000.0, 0.45)],
    pre: 0.012,
    early: -1.0,
    late: 0.0,
    tilt: -1.5,
};
/// Where the others sit: a hollow oak with room for a choir.
const HALL: Spec = Spec {
    size: [34.0, 24.0, 17.0],
    t60: &[(60.0, 2.3), (200.0, 2.8), (700.0, 2.8), (2000.0, 2.4), (5000.0, 1.5), (12000.0, 0.7)],
    pre: 0.028,
    early: -4.0,
    late: 0.0,
    tilt: -2.0,
};
/// What answers when something enormous falls.
const CANYON: Spec = Spec {
    size: [60.0, 40.0, 30.0],
    t60: &[(40.0, 4.6), (150.0, 5.4), (700.0, 4.4), (2000.0, 3.0), (5000.0, 1.5), (12000.0, 0.6)],
    pre: 0.040,
    early: -7.0,
    late: 0.0,
    tilt: -3.5,
};
pub fn stage() -> &'static Space {
    static S: OnceLock<Space> = OnceLock::new();
    S.get_or_init(|| Space::new(&STAGE, "stage"))
}
pub fn hall() -> &'static Space {
    static S: OnceLock<Space> = OnceLock::new();
    S.get_or_init(|| Space::new(&HALL, "hall"))
}
pub fn canyon() -> &'static Space {
    static S: OnceLock<Space> = OnceLock::new();
    S.get_or_init(|| Space::new(&CANYON, "canyon"))
}
/// The effect with its echo, `send` dB of it.
fn placed(dry: Stereo, room: &Space, send: f64) -> Stereo {
    let mut x = dry.clone();
    x.eq(Biquad::hp(90.0, 0.6));
    let mut wet = room.alone(&x);
    wet.scale(db(send));
    wet.mix(&dry, 1.0);
    wet
}

// ------------------------------------------------------------------- pieces

fn one(c: char, t: f64, v: f64, tune: f64) -> Ev {
    Ev { t, d: 0.3, p: c as u32 as f64, v, fl: tune as u32, g: 1.0 }
}
fn note(p: f64, t: f64, d: f64, v: f64) -> Ev {
    Ev { t, d, p, v, fl: 0, g: 1.0 }
}
/// Moves a sound between the ears while it plays.
fn across(x: &[f32], pan: impl Fn(f64) -> f64) -> Stereo {
    let mut s = Stereo { l: x.to_vec(), r: x.to_vec() };
    for i in 0..x.len() {
        let a = (pan(i as f64 / SR).clamp(-1.0, 1.0) + 1.0) * PI / 4.0;
        s.l[i] *= (a.cos() * 1.4142) as f32;
        s.r[i] *= (a.sin() * 1.4142) as f32;
    }
    s
}
/// A tone that falls from far above onto `f` and dies away in `t60` seconds.
fn plunge(sec: f64, f: f64, from: f64, fall: f64, t60: f64) -> Buf {
    let mut ph = 0.0;
    let mut o: Buf = (0..ns(sec))
        .map(|i| {
            let t = i as f64 / SR;
            ph += f * (1.0 + from * (-t / fall).exp() + 0.25 * (-t / (fall * 7.0)).exp()) / SR;
            let e = smooth(t / 0.0025) * (0.55 * (-t * 6.9 / (t60 * 0.3)).exp() + 0.62 * (-t * 6.9 / t60).exp());
            ((TAU * ph).sin() * 1.9 * e).tanh() as f32
        })
        .collect();
    fade(&mut o, 0.0, sec * 0.3);
    o
}
/// Wood gives way: a handful of splits within a few milliseconds.
fn split(o: &mut [f32], g: &Rng, t: f64, n: usize, a: f64) {
    for k in 0..n {
        let at = t + if k == 0 { 0.0 } else { 0.016 * g.f().powf(1.5) };
        strike(o, at, &twig(g, g.lr(170.0, 820.0), g.r(0.03, 0.08)), 0.0002, a * g.r(0.45, 1.0));
        tick(o, g, at, 700.0, g.r(0.010, 0.030), a * g.r(0.4, 0.9));
    }
}
/// Bits of everything coming down again.
fn debris(s: &mut Stereo, g: &Rng, t: f64, d: f64, a: f64) {
    for k in 0..4 {
        let mut x = vec![0f32; s.len()];
        Grains { f: (420.0, 3600.0), t60: (0.004, 0.022), tail: 3.5 }.pour(&mut x, g, t, d, |t| 110.0 * (-t * 2.6 / d).exp(), |t| a * (-t * 2.0 / d).exp());
        s.put(0, &x, -0.9 + 0.6 * k as f64, 1.0);
    }
}
/// Noise between two frequencies that wander: `level` over time.
fn gust(sec: f64, f: &Curve, q: f64, level: &Curve, g: &Rng) -> Buf {
    let (mut lo, mut hi) = (Svf::default(), Svf::default());
    let (mut slow, mut mid) = (Drift::new(0.7, g), Drift::new(2.3, g));
    (0..ns(sec))
        .map(|i| {
            let t = i as f64 / SR;
            let (a, b) = (slow.next(), mid.next());
            if i % 32 == 0 {
                let c = f.at(t) * cents(420.0 * a + 160.0 * b);
                lo.set(c, q);
                hi.set(c * 1.9, q);
            }
            let w = g.w();
            ((lo.run(w).1 + 0.45 * hi.run(w).1) * level.at(t) * (1.0 + 0.45 * a + 0.2 * b)) as f32
        })
        .collect()
}

// ----------------------------------------------------- textures the score uses

/// Wind over the clearing, a different one for either ear and one for both.
pub fn wind(sec: f64, g: &Rng) -> Stereo {
    let mut s = Stereo::new(ns(sec));
    for (pan, f, a) in [(-0.9, 310.0, 0.8), (0.9, 350.0, 0.8), (0.0, 190.0, 1.0), (-0.5, 900.0, 0.18), (0.6, 1150.0, 0.15)] {
        let x = gust(sec, &curve(&[(0.0, f)]), 1.2, &curve(&[(0.0, a)]), g);
        s.put(0, &x, pan, 1.0);
    }
    s.eq(Biquad::lp(1300.0, 0.6));
    s.eq(Biquad::hp(70.0, 0.6));
    s
}
/// One breath in, of something large: `sec` long and loudest near the end.
pub fn breath(sec: f64, g: &Rng) -> Stereo {
    let mut s = Stereo::new(ns(sec));
    for (pan, f, k) in [(-0.5, 620.0, 1.0), (0.5, 690.0, 1.0), (0.0, 1500.0, 0.35), (0.0, 260.0, 0.6)] {
        let x = gust(sec, &sweep(&[(0.0, f * 0.7), (sec * 0.7, f * 1.25), (sec, f)]), 1.6, &curve(&[(0.0, 0.0), (sec * 0.68, k), (sec, 0.0)]).bend(-0.8), g);
        s.put(0, &x, pan, 1.0);
    }
    s
}
/// Rain on wing cases and leaves.
pub fn rain(sec: f64, g: &Rng) -> Stereo {
    let mut s = Stereo::new(ns(sec));
    for k in 0..6 {
        let (mut x, pan) = (zeros(sec), -0.95 + 0.38 * k as f64);
        Grains { f: (1700.0, 8200.0), t60: (0.0015, 0.007), tail: 4.0 }.pour(&mut x, g, 0.0, sec, |_| 420.0, |_| 0.5);
        Grains { f: (600.0, 1900.0), t60: (0.005, 0.016), tail: 3.0 }.pour(&mut x, g, 0.0, sec, |_| 12.0, |_| 0.35);
        for t in arrivals(g, sec, |_| 3.0) {
            bubble(&mut x, t, g.r(0.8, 1.8), 0.2, g.r(0.05, 0.16));
        }
        s.put(0, &x, pan, 1.0);
        s.put(0, &gust(sec, &curve(&[(0.0, 4200.0)]), 0.5, &curve(&[(0.0, 0.05)]), g), pan, 1.0);
    }
    s
}
/// Crickets of a summer night, near and far.
pub fn crickets(sec: f64, g: &Rng) -> Stereo {
    let (mut near, mut far) = (Stereo::new(ns(sec)), Stereo::new(ns(sec)));
    for (k, (f, per, n, pan)) in [(3920.0, 1.02, 3, -0.7), (4260.0, 0.86, 4, 0.75), (4080.0, 1.2, 3, 0.15)].into_iter().enumerate() {
        let mut t = 0.05 + 0.23 * k as f64;
        while t < sec - 0.3 {
            let mut x = zeros(0.35);
            cricket(&mut x, g, 0.0, f, n, 27.0, 0.022, [1.0, 0.8, 0.4][k]);
            near.put(ns(t), &x, pan, 1.0);
            t += per * g.jit(0.05);
        }
    }
    for _ in 0..11 {
        let (f, per, pan) = (g.r(3600.0, 4700.0), g.r(0.7, 1.4), g.r(-1.0, 1.0));
        let mut t = g.r(0.0, per);
        while t < sec - 0.3 {
            let mut x = zeros(0.35);
            cricket(&mut x, g, 0.0, f, 3, 26.0, 0.022, g.r(0.3, 0.6));
            far.put(ns(t), &x, pan, 1.0);
            t += per * g.jit(0.05);
        }
    }
    let mut s = hall().alone(&far);
    s.eq(Biquad::lp(5200.0, 0.6));
    s.scale(0.6);
    s.mix(&near, 1.0);
    trim(&mut s, sec);
    s
}
fn trim(s: &mut Stereo, sec: f64) {
    for c in [&mut s.l, &mut s.r] {
        c.resize(ns(sec), 0.0);
    }
}
/// Everything climbs and nothing arrives: air, tremolo strings, cicadas, and
/// mandibles that click ever faster. Breaks off at full height.
pub fn rise(sec: f64, root: f64, g: &Rng) -> Stereo {
    let mut s = Stereo::new(ns(sec));
    let grow = |from: f64| curve(&(0..=24).map(|i| (sec * i as f64 / 24.0, db(from * (1.0 - i as f64 / 24.0)))).collect::<Vec<_>>());
    for (pan, f0, f1, a) in [(-0.8, 260.0, 3600.0, 0.5), (0.8, 290.0, 4100.0, 0.5), (0.0, 120.0, 900.0, 0.8)] {
        let x = gust(sec, &sweep(&[(0.0, f0), (sec, f1)]).bend(-0.8), 1.3, &grow(-34.0), g);
        s.put(0, &x, pan, a);
    }
    // Strings slide up two octaves in tied notes.
    let r = 57.0 + (root - 57.0).rem_euclid(12.0);
    for (k, from) in [(0, r), (1, r + 7.0)] {
        let n = 24;
        let ev: Vec<Ev> = (0..n)
            .map(|i| Ev { t: sec * i as f64 / n as f64, d: sec / n as f64, p: from + 19.0 * (i as f64 / n as f64).powf(1.2), v: 0.25 + 0.7 * i as f64 / n as f64, fl: if i + 1 < n { SLUR } else { 0 }, g: 1.0 })
            .collect();
        let mut x = bowed(&[ev], if k == 0 { &VIOLAS } else { &VIOLINS }, 0.9, ns(sec), g);
        let (k, up) = (0.22 / rms(&x.l[x.len() / 2..]).max(1e-9), grow(-20.0));
        shape(&mut x.l, |t| k * up.at(t));
        shape(&mut x.r, |t| k * up.at(t));
        s.mix(&x, 1.0);
    }
    let ev: Vec<Ev> = [0.0, 7.0, 12.0].iter().map(|i| note(r + i, 0.0, sec, 1.0)).collect();
    let mut x = cicadas(&ev, sec * 0.95, 0.01, ns(sec), g);
    let k = 0.11 / rms(&x.l[x.len() * 2 / 3..]).max(1e-9);
    let up = grow(-22.0);
    shape(&mut x.l, |t| k * up.at(t));
    shape(&mut x.r, |t| k * up.at(t));
    s.mix(&x, 1.0);
    let mut t = 0.0;
    while t < sec - 0.02 {
        let x = t / sec;
        s.mix_at(&horde(&[one('c', 0.0, 0.3 + 0.6 * x, 0.0)], ns(0.12), g), ns(t), 0.7);
        t += lerp(0.24, 0.034, x.powf(0.7));
    }
    trim(&mut s, sec);
    for c in [&mut s.l, &mut s.r] {
        fade(c, 0.02, 0.004);
    }
    s
}
/// A struck chord played backwards, so that it ends where it was struck.
pub fn suck(sec: f64, notes: &[f64], g: &Rng) -> Stereo {
    let n = ns(sec);
    let ev: Vec<Ev> = notes.iter().map(|p| note(*p, 0.0, sec, 0.9)).collect();
    let mut s = HARP.play(&ev, n, g);
    let k = 0.10 / rms(&s.l[..ns(0.3).min(n)]).max(1e-9);
    s.scale(k);
    let mut z = horde(&[one('Z', 0.0, 0.9, 0.0), one('B', 0.0, 0.5, 0.0)], n, g);
    let k = 0.09 / rms(&z.l[..ns(0.3).min(n)]).max(1e-9);
    z.scale(k);
    s.mix(&z, 1.0);
    let mut s = placed(s, hall(), -1.0);
    trim(&mut s, sec);
    for c in [&mut s.l, &mut s.r] {
        // Swell a little later and steeper than it decayed.
        shape(c, |t| (-t * 2.2 / sec).exp());
        fade(c, 0.0, sec * 0.4);
        c.reverse();
        fade(c, 0.0, 0.004);
    }
    s
}

// ------------------------------------------------------------------ effects

/// What an effect gets to know about its place in the film.
pub struct Cue<'a> {
    /// Root of the harmony there, as a pitch from C1 to B1, and the chord's pitch classes.
    pub root: f64,
    pub chord: &'a [i32],
    /// Seconds, for those that can be stretched.
    pub len: f64,
    /// Which way things fly: -1 or 1.
    pub dir: f64,
    pub g: &'a Rng,
}
impl Cue<'_> {
    /// Notes of the chord from `lo` upwards.
    fn tones(&self, lo: f64, n: usize) -> Vec<f64> {
        (0..).map(|i| lo + i as f64).filter(|p| self.chord.contains(&(*p as i32).rem_euclid(12))).take(n).collect()
    }
}
pub struct Kind {
    pub name: &'static str,
    /// Loudest 400 ms at gain 1, in LUFS.
    pub level: f64,
    /// Frames, unless the cut list says otherwise. 0: always the same length.
    pub len: f64,
    /// dB taken off the bass of the music and off everything else, and for how long (s).
    pub duck: (f64, f64, f64),
    /// The sound, and how many seconds of it come before its moment.
    pub make: fn(&Cue) -> (Stereo, f64),
}
#[rustfmt::skip]
pub const KINDS: &[Kind] = &[
    Kind { name: "boom",    level: -10.0,  len: 0.0,  duck: (-9.0, -3.5, 0.50), make: boom },
    Kind { name: "hit",     level: -15.0, len: 0.0,  duck: (-6.0, -1.5, 0.25), make: hit },
    Kind { name: "sub",     level: -16.0, len: 0.0,  duck: (-7.0, -0.5, 0.60), make: sub },
    Kind { name: "whoosh",  level: -20.0, len: 0.0,  duck: (0.0, 0.0, 0.0),    make: whoosh },
    Kind { name: "riser",   level: -17.0, len: 48.0, duck: (0.0, 0.0, 0.0),    make: riser },
    Kind { name: "reverse", level: -18.0, len: 32.0, duck: (0.0, 0.0, 0.0),    make: reverse },
    Kind { name: "text",    level: -19.0, len: 0.0,  duck: (-4.0, -0.5, 0.25), make: text },
    Kind { name: "tick",    level: -30.0, len: 0.0,  duck: (0.0, 0.0, 0.0),    make: ticking },
    Kind { name: "heart",   level: -22.0, len: 0.0,  duck: (0.0, 0.0, 0.0),    make: heart },
    Kind { name: "timber",  level: -15.0, len: 0.0,  duck: (-7.0, -2.0, 0.40), make: timber },
    Kind { name: "stomp",   level: -16.0, len: 0.0,  duck: (-7.0, -1.0, 0.30), make: stomp },
    Kind { name: "skitter", level: -24.0, len: 48.0, duck: (0.0, 0.0, 0.0),    make: skitter },
    Kind { name: "screech", level: -11.5, len: 0.0,  duck: (-3.0, -3.0, 0.40), make: screech },
    Kind { name: "wings",   level: -19.0, len: 0.0,  duck: (0.0, 0.0, 0.0),    make: hornet },
    Kind { name: "wind",    level: -29.0, len: 96.0, duck: (0.0, 0.0, 0.0),    make: windy },
    Kind { name: "drop",    level: -26.0, len: 0.0,  duck: (0.0, 0.0, 0.0),    make: water },
    Kind { name: "shimmer", level: -22.0, len: 0.0,  duck: (0.0, 0.0, 0.0),    make: shimmer },
    // Extras.
    Kind { name: "crack",   level: -16.0, len: 0.0,  duck: (0.0, 0.0, 0.0),    make: crack },
    Kind { name: "clank",   level: -17.0, len: 0.0,  duck: (0.0, 0.0, 0.0),    make: clank },
    Kind { name: "braam",   level: -12.0, len: 56.0, duck: (-5.0, -2.0, 0.60), make: horn },
    Kind { name: "rumble",  level: -24.0, len: 96.0, duck: (0.0, 0.0, 0.0),    make: rumble },
    Kind { name: "rain",    level: -30.0, len: 96.0, duck: (0.0, 0.0, 0.0),    make: rainy },
    Kind { name: "night",   level: -36.0, len: 96.0, duck: (0.0, 0.0, 0.0),    make: night },
];

fn boom(c: &Cue) -> (Stereo, f64) {
    let g = c.g;
    let (f, n) = (hz(c.root), ns(4.6));
    let mut s = Stereo::new(n);
    let all = [('O', 0.0, 1.2), ('O', 0.0, 1.2), ('B', 0.0, 1.25), ('B', 0.004, 1.1), ('T', 0.0, 1.2), ('K', 0.0, 1.0), ('P', 0.0, 1.1)];
    let mut row = horde(&all.map(|(c, t, v)| one(c, t, v, if f < 39.0 { 38.0 } else { 0.0 })), n, g);
    let k = 0.9 / peak(&row.l).max(peak(&row.r));
    row.scale(k);
    s.mix(&row, 1.0);
    // Most loudspeakers know nothing of its lowest octave, so there is one above it.
    for (f, a, t60) in [(f, 0.34, 3.4), (2.0 * f, 0.50, 2.2)] {
        let mut low = plunge(4.4, f, 2.2, 0.030, t60);
        Biquad::lp(600.0, 0.6).on(&mut low);
        s.put(0, &low, 0.0, a);
    }
    // An iron-hard plate as large as the clearing, tuned to the same root.
    for side in 0..2 {
        let mut x = vec![0f32; n];
        for (r, t, a) in [(3.0, 2.4, 0.26), (4.0, 1.9, 0.22), (6.0, 1.3, 0.14)] {
            strike(&mut x, 0.0, &shell(g, f * r, 11, t), 0.0005, a);
        }
        split(&mut x, g, 0.0, 9, 0.60);
        warm(&mut x, 1.6);
        add(if side == 0 { &mut s.l } else { &mut s.r }, 0, &x, 0.95);
    }
    s.put(0, &gust(3.2, &sweep(&[(0.0, 1600.0), (0.35, 420.0), (3.2, 90.0)]), 0.5, &curve(&[(0.0, 0.0), (0.006, 0.42), (0.10, 0.20), (0.8, 0.09), (3.2, 0.0)]), g), 0.0, 0.8);
    debris(&mut s, g, 0.10, 1.7, 0.05);
    for c in [&mut s.l, &mut s.r] {
        warm(c, 1.5);
    }
    let mut s = placed(s, canyon(), -7.5);
    s.eq(Biquad::hp(24.0, 0.7));
    (s, 0.0)
}
fn hit(c: &Cue) -> (Stereo, f64) {
    let g = c.g;
    let mut s = horde(&[one('B', 0.0, 1.0, 0.0), one('T', 0.0, 0.9, 0.0), one('R', 0.0, 0.7, 0.0)], ns(2.0), g);
    let k = 0.8 / peak(&s.l).max(peak(&s.r));
    s.scale(k);
    let mut x = zeros(2.0);
    split(&mut x, g, 0.0, 6, 0.55);
    strike(&mut x, 0.0, &shell(g, 420.0, 9, 0.10), 0.0002, 0.30);
    thud(&mut x, g, 0.0, hz(c.root + 12.0), 0.5, 0.5);
    s.put(0, &x, 0.0, 1.0);
    for c in [&mut s.l, &mut s.r] {
        warm(c, 1.3);
    }
    (placed(s, stage(), -5.0), 0.0)
}
fn sub(c: &Cue) -> (Stereo, f64) {
    let (f, mut ph) = (hz(c.root), 0.0);
    let sec = 2.6;
    let fall = sweep(&[(0.0, f * 4.0), (0.35, f * 2.2), (1.5, f), (sec, f * 0.94)]);
    let level = curve(&[(0.0, 0.0), (0.012, 1.0), (0.9, 0.85), (1.7, 0.45), (sec, 0.0)]);
    let mut x: Buf = (0..ns(sec))
        .map(|i| {
            let t = i as f64 / SR;
            ph += fall.at(t) / SR;
            let y = (TAU * ph).sin() + 0.30 * (2.0 * TAU * ph).sin() * (-t).exp();
            ((y * 1.8).tanh() * level.at(t)) as f32
        })
        .collect();
    Biquad::lp(700.0, 0.6).on(&mut x);
    let mut s = Stereo::new(x.len());
    s.put(0, &x, 0.0, 1.0);
    (s, 0.0)
}
/// Something goes by, close: loudest at `lead`, bright only when it is near.
fn whoosh(c: &Cue) -> (Stereo, f64) {
    let (g, lead, sec) = (c.g, 0.46, 1.0);
    let mut s = Stereo::new(ns(sec));
    let near = |t: f64, w: f64| 1.0 / (1.0 + ((t - lead) / w).powi(2));
    let bell = |w: f64, p: f64| curve(&(0..=100).map(|i| sec * i as f64 / 100.0).map(|t| (t, near(t, w).powf(p))).collect::<Vec<_>>());
    for (f, w, p, a, q) in [(240.0, 0.10, 1.6, 1.0, 0.9), (700.0, 0.075, 1.8, 0.75, 0.9), (2300.0, 0.050, 2.0, 0.40, 0.8)] {
        let path = sweep(&(0..=50).map(|i| sec * i as f64 / 50.0).map(|t| (t, f * (0.55 + 1.0 * near(t, 0.10)) * if t > lead { 0.86 } else { 1.0 })).collect::<Vec<_>>());
        let mut x = gust(sec, &path, q, &bell(w, p), g);
        // Wings or leaves: something flutters.
        let (mut ph, rate) = (0.0, g.r(52.0, 66.0));
        x.iter_mut().for_each(|x| {
            ph += rate / SR;
            *x *= (0.72 + 0.28 * f64::sin(TAU * ph)) as f32;
        });
        s.mix(&across(&x, |t| c.dir * ((t - lead) / 0.10).tanh() * 0.85), a);
    }
    s.eq(Biquad::lp(7500.0, 0.6));
    for c in [&mut s.l, &mut s.r] {
        fade(c, 0.05, 0.1);
    }
    (placed(s, stage(), -9.0), lead)
}
fn riser(c: &Cue) -> (Stereo, f64) {
    (rise(c.len, c.root, c.g), c.len)
}
fn reverse(c: &Cue) -> (Stereo, f64) {
    let t = c.tones(50.0, 6);
    (suck(c.len, &[t[0], t[2], t[3], t[5]], c.g), c.len)
}
/// For words: a muffled drum, and light running along the edge of the letters.
fn text(c: &Cue) -> (Stereo, f64) {
    let g = c.g;
    let n = ns(2.4);
    let mut s = horde(&[one('O', 0.0, 0.62, c.root + 12.0), one('B', 0.0, 0.5, 0.0)], n, g);
    let k = 0.7 / peak(&s.l).max(peak(&s.r));
    s.scale(k);
    s.eq(Biquad::lp(1500.0, 0.6));
    s.put(0, &plunge(1.4, hz(c.root + 12.0), 1.2, 0.03, 1.1), 0.0, 0.30);
    let up = c.tones(81.0, 5);
    let ev: Vec<Ev> = up.iter().enumerate().map(|(i, p)| note(*p, 0.012 + 0.034 * i as f64, 0.5, 0.42 + 0.06 * i as f64)).collect();
    let mut q = bars(Bars::Quartz, &ev, n, g);
    let k = 0.20 / peak(&q.l).max(peak(&q.r));
    q.scale(k);
    s.mix(&q, 1.0);
    (placed(s, hall(), -7.0), 0.0)
}
fn ticking(c: &Cue) -> (Stereo, f64) {
    let g = c.g;
    let mut x = zeros(0.3);
    let f = g.lr(1500.0, 2100.0);
    strike(&mut x, 0.0, &shell(g, f, 7, 0.030), 0.00008, 0.8);
    strike(&mut x, 0.0, &twig(g, f * 0.42, 0.030), 0.0002, 0.5);
    strike(&mut x, 0.011, &shell(g, f * 0.8, 6, 0.022), 0.0001, 0.35);
    tick(&mut x, g, 0.0, 2600.0, 0.006, 0.4);
    let mut s = Stereo::new(x.len());
    s.put(0, &x, 0.0, 1.0);
    (placed(s, stage(), -12.0), 0.0)
}
/// Heard from inside the chest: the valves close, twice.
pub fn beat(g: &Rng) -> Stereo {
    let mut x = zeros(1.0);
    for (t, f, a) in [(0.0, 49.0, 1.0), (8.0 / 30.0, 58.0, 0.62)] {
        ring(&mut x, t, M(f, 0.24, 1.0), a, 0.006, 0.7, 0.022);
        ring(&mut x, t, M(f * 2.1, 0.13, 0.55), a, 0.005, 0.5, 0.018);
        // The part a small loudspeaker can play.
        ring(&mut x, t, M(f * 3.7, 0.085, 0.42), a, 0.004, 0.35, 0.014);
        ring(&mut x, t, M(f * 6.1, 0.05, 0.22), a, 0.003, 0.2, 0.012);
        air(&mut x, g, t, &sweep(&[(0.0, 420.0), (0.05, 170.0)]), 0.7, &curve(&[(0.0, 0.0), (0.006, 0.5 * a), (0.09, 0.0)]).bend(1.5));
    }
    warm(&mut x, 1.4);
    let mut s = Stereo::new(x.len());
    s.put(0, &x, 0.0, 1.0);
    s
}
fn heart(c: &Cue) -> (Stereo, f64) {
    (placed(beat(c.g), stage(), -13.0), 0.0)
}
/// A stalk as thick as a house: it cracks, leans, gathers speed and lands.
fn timber(c: &Cue) -> (Stereo, f64) {
    let (g, land) = (c.g, 40.0 / 30.0);
    let sec = land + 3.0;
    let mut s = Stereo::new(ns(sec));
    let mut x = zeros(sec);
    for (t, a) in [(0.0, 1.0), (0.07, 0.5), (0.21, 0.6), (0.38, 0.38), (0.47, 0.3), (0.66, 0.24)] {
        split(&mut x, g, t, 6, a * 0.6);
        Grains { f: (300.0, 2600.0), t60: (0.005, 0.02), tail: 2.0 }.pour(&mut x, g, t, 0.13, |t| 420.0 * (-t * 26.0).exp(), |_| a * 0.30);
    }
    // Fibres slip past each other, faster and faster.
    let body = [M(137.0, 0.07, 0.7), M(229.0, 0.06, 1.0), M(391.0, 0.045, 0.9), M(655.0, 0.03, 0.7), M(1140.0, 0.018, 0.5), M(2050.0, 0.010, 0.3)];
    let file = File { rough: 1.2, jitter: 0.20, hiss: 0.02, contact: 0.00014 };
    stridulate(&mut x, g, &body, &file, &[syl(0.04, 0.44, [24.0, 38.0, 30.0], 0.10), syl(0.40, 0.62, [34.0, 62.0, 120.0], 0.09)]);
    s.put(0, &x, -0.25 * c.dir, 0.9);
    // Leaves, and the air they push ahead of them.
    let fall = |from: f64| curve(&[(0.0, 0.0), (0.35, 0.03), (land * 0.8, 0.50), (land - 0.04, 1.0), (land + 0.01, 0.55), (land + 0.25, 0.10), (sec, 0.0)].map(|(t, a): (f64, f64)| (t, a * from)));
    for (pan, f) in [(-0.8, 1.0), (0.8, 1.13)] {
        s.put(0, &gust(sec, &sweep(&[(0.0, 180.0 * f), (land, 760.0 * f), (land + 0.4, 240.0 * f), (sec, 200.0 * f)]), 0.8, &fall(0.30), g), pan, 1.0);
        let mut x = zeros(sec);
        let rush = fall(1.0);
        Grains { f: (1100.0, 6500.0), t60: (0.002, 0.007), tail: 2.0 }.pour(&mut x, g, 0.0, sec, |t| 1100.0 * rush.at(t), |t| 0.07 * (0.3 + rush.at(t)));
        s.put(0, &x, pan, 1.0);
    }
    // The ground.
    let mut x = zeros(sec - land);
    thud(&mut x, g, 0.0, 41.0, 1.1, 1.0);
    thud(&mut x, g, 0.0, 74.0, 0.55, 0.7);
    split(&mut x, g, 0.0, 5, 0.5);
    thud(&mut x, g, 0.31, 63.0, 0.35, 0.30);
    warm(&mut x, 1.6);
    s.put(ns(land), &x, 0.0, 1.3);
    let row = horde(&[one('O', 0.0, 1.0, c.root + 12.0), one('B', 0.0, 1.0, 0.0), one('B', 0.31, 0.4, 0.0)], ns(sec - land), g);
    let k = 1.0 / peak(&row.l).max(peak(&row.r));
    s.mix_at(&row, ns(land), k);
    debris(&mut s, g, land + 0.02, 1.5, 0.10);
    for c in [&mut s.l, &mut s.r] {
        warm(c, 1.2);
    }
    (placed(s, canyon(), -10.0), land)
}
/// One foot of something that has six of them and wears armour.
fn stomp(c: &Cue) -> (Stereo, f64) {
    let g = c.g;
    let mut s = horde(&[one('B', 0.0, 1.0, 0.0), one('B', 0.0, 0.7, 0.0), one('P', 0.018, 0.40, 0.0)], ns(1.8), g);
    let k = 0.7 / peak(&s.l).max(peak(&s.r));
    s.scale(k);
    let mut x = zeros(1.8);
    thud(&mut x, g, 0.0, 44.0, 0.45, 0.9);
    Grains { f: (260.0, 2400.0), t60: (0.004, 0.016), tail: 2.5 }.pour(&mut x, g, 0.0, 0.5, |t| 700.0 * (-t * 9.0).exp(), |t| 0.35 * (-t * 5.0).exp());
    warm(&mut x, 1.4);
    s.put(0, &x, 0.0, 0.8);
    (placed(s, stage(), -8.0), 0.0)
}
/// Eight hard feet, then eight more, over dry leaves: stops and starts.
fn skitter(c: &Cue) -> (Stereo, f64) {
    let (g, sec) = (c.g, c.len);
    let mut s = Stereo::new(ns(sec + 0.3));
    for (who, gain) in [(0, 1.0), (1, 0.45)] {
        let mut t = 0.02 + 0.11 * who as f64;
        let mut x = zeros(sec + 0.2);
        while t < sec {
            // A dash of a few strides, then it listens.
            let (dash, rate) = (g.r(0.28, 0.6).min(sec - t), g.r(12.0, 16.0));
            let mut u = 0.0;
            while u < dash {
                let grow = (0.45 + 0.55 * t / sec) * (0.7 + 0.3 * (PI * u / dash).sin());
                // Four feet of the eight come down almost together.
                for leg in 0..4 {
                    let at = t + u + leg as f64 * 0.0045 * g.jit(0.3);
                    let a = grow * if leg == 0 { 1.0 } else { g.r(0.25, 0.7) };
                    strike(&mut x, at, &[M(g.lr(1300.0, 3300.0), 0.008, 1.0), M(g.lr(560.0, 950.0), 0.012, 0.6), M(g.lr(260.0, 380.0), 0.014, 0.25)], 0.00012, a);
                    tick(&mut x, g, at, 2600.0, 0.004, a * 0.35);
                }
                if g.chance(0.5) {
                    Grains { f: (1800.0, 6000.0), t60: (0.002, 0.006), tail: 2.0 }.pour(&mut x, g, t + u, 0.03, |_| 200.0, |_| grow * 0.16);
                }
                u += g.jit(0.10) / rate;
            }
            t += dash + if t + dash < sec - 0.35 { g.r(0.05, 0.16) } else { 0.0 };
        }
        let d = if who == 0 { c.dir } else { -c.dir };
        s.mix(&across(&x, |t| d * lerp(-0.85, 0.55, smooth(t / sec))), gain);
    }
    (placed(s, stage(), -8.0), 0.0)
}
/// The spider. Two files drawn at once over a hard body, strings that slip, and a
/// chest behind it, so that it frightens by size and not by pain.
fn screech(c: &Cue) -> (Stereo, f64) {
    let g = c.g;
    let sec = 1.25;
    let mut s = Stereo::new(ns(sec));
    let song = [(0.0, 0.70), (0.03, 0.9)];
    for (k, (pan, pull)) in [(-0.5, 1.0), (0.5, 1.37), (0.0, 0.5)].into_iter().enumerate() {
        let mut x = zeros(sec);
        let body = [M(410.0, 0.020, 0.5), M(760.0, 0.016, 0.9), M(1180.0, 0.013, 1.0), M(1730.0, 0.010, 0.9), M(2480.0, 0.007, 0.6), M(3650.0, 0.005, 0.32)].map(|m| M(m.0 * (0.7 + 0.3 * pull), m.1, m.2));
        let (t, d) = song[k % 2];
        let r = 640.0 * pull;
        stridulate(&mut x, g, &body, &File { rough: 0.5, jitter: 0.06, hiss: 0.25, contact: 0.00006 }, &[Syl { open: (0.7, 1.35), ..syl(t, 0.16, [r * 0.5, r * 1.1, r * 1.7], 1.0) }, Syl { open: (1.35, 0.8), ..syl(t + 0.14, d - 0.14, [r * 1.7, r * 1.35, r * 0.7], 0.9) }]);
        // It shakes with rage.
        let (mut ph, mut w) = (0.0, Drift::new(9.0, g));
        x.iter_mut().for_each(|x| {
            ph += 31.0 * (1.0 + 0.2 * w.next()) / SR;
            *x *= (0.66 + 0.34 * f64::sin(TAU * ph)) as f32;
        });
        let k = 0.30 / rms(&x[..ns(0.5)]);
        scale(&mut x, k);
        warm(&mut x, 1.8);
        s.put(0, &x, pan, [0.8, 0.7, 0.9][k as usize % 3]);
    }
    let lines: Vec<Vec<Ev>> = [73.0, 74.0, 79.0, 80.0].iter().map(|p| vec![Ev { fl: SLUR, ..note(p - 5.0, 0.0, 0.07, 1.1) }, Ev { fl: SLUR, ..note(*p, 0.07, 0.40, 1.1) }, note(p - 7.0, 0.47, 0.25, 0.7)]).collect();
    let v = bowed(&lines, &VIOLINS, 0.6, ns(sec), g);
    let k = 0.22 / rms(&v.l[..ns(0.5)]);
    s.mix(&v, k);
    let mut x = zeros(sec);
    let chest = [M(96.0, 0.06, 0.8), M(188.0, 0.05, 1.0), M(330.0, 0.035, 0.8), M(610.0, 0.02, 0.5)];
    stridulate(&mut x, g, &chest, &File { rough: 0.8, jitter: 0.10, hiss: 0.05, contact: 0.00020 }, &[syl(0.0, 0.85, [92.0, 70.0, 44.0], 1.0)]);
    let k = 0.30 / rms(&x[..ns(0.5)]);
    scale(&mut x, k);
    s.put(0, &x, 0.0, 0.9);
    let row = horde(&[one('B', 0.0, 1.0, 0.0), one('K', 0.0, 1.0, 0.0)], ns(sec), g);
    let k = 0.8 / peak(&row.l).max(peak(&row.r));
    s.mix(&row, k);
    for c in [&mut s.l, &mut s.r] {
        warm(c, 1.5);
        Biquad::lp(7200.0, 0.6).on(c);
        shape(c, |t| smooth(t / 0.003) * (0.42 + 0.58 * (-(t - 0.10).max(0.0) / 0.22).exp()) * smooth((sec - t) / 0.65));
        bump(c, 3300.0, 0.8, -4.0);
    }
    (s, 0.0)
}
/// A hornet the size of a hawk, half a metre away `PASS` seconds after the start.
pub const PASS: f64 = 0.62;
pub fn pass(dir: f64, g: &Rng) -> Stereo {
    let (lead, sec) = (PASS, 1.35);
    // Closest at `lead`; the pitch says whether it comes or goes.
    let way = |t: f64| (t - lead) / 0.10;
    let grid: Vec<f64> = (0..=80).map(|i| sec * i as f64 / 80.0).collect();
    let near = curve(&grid.iter().map(|t| (*t, (1.0 / (1.0 + way(*t).powi(2))).powf(0.62))).collect::<Vec<_>>());
    let pitch = sweep(&grid.iter().map(|t| (*t, 128.0 * (1.0 - 0.15 * way(*t) / (1.0 + way(*t).powi(2)).sqrt()))).collect::<Vec<_>>());
    let mut x = zeros(sec);
    wings(&mut x, g, 0.0, &Wings { f: pitch, a: near.clone(), rasp: 1.0, air: 0.8 });
    // Far away only the low part of it arrives.
    let mut lid = Svf::default();
    for (i, x) in x.iter_mut().enumerate() {
        if i % 32 == 0 {
            lid.set(700.0 + 9000.0 * near.at(i as f64 / SR).powi(2), 0.6);
        }
        *x = lid.run(*x as f64).0 as f32;
    }
    fade(&mut x, 0.08, 0.15);
    across(&x, |t| dir * way(t) / (1.0 + way(t).powi(2)).sqrt() * 0.92)
}
fn hornet(c: &Cue) -> (Stereo, f64) {
    (placed(pass(c.dir, c.g), stage(), -11.0), PASS)
}
/// An arm like a whip: a hiss that doubles its pitch, and a snap `WHIP` seconds after
/// the start.
pub const WHIP: f64 = 0.2 * 60.0 / 112.5;
pub fn whip(g: &Rng) -> Stereo {
    let sec = 0.5;
    let mut x = gust(sec, &sweep(&[(0.0, 500.0), (WHIP, 3400.0), (sec, 900.0)]), 1.1, &curve(&[(0.0, 0.0), (WHIP * 0.5, 0.22), (WHIP - 0.032, 0.8), (WHIP - 0.010, 0.10), (WHIP, 0.8), (WHIP + 0.012, 0.25), (WHIP + 0.09, 0.0)]), g);
    split(&mut x, g, WHIP, 6, 0.7);
    strike(&mut x, WHIP, &shell(g, 640.0, 10, 0.05), 0.0001, 0.9);
    warm(&mut x, 1.7);
    across(&x, |t| lerp(0.5, -0.35, smooth(t / WHIP)))
}
/// Fades for effects that lie under a scene.
fn eased(mut s: Stereo, a: f64) -> (Stereo, f64) {
    for c in [&mut s.l, &mut s.r] {
        fade(c, a, a);
    }
    (s, 0.0)
}
fn windy(c: &Cue) -> (Stereo, f64) {
    eased(wind(c.len, c.g), 0.35 * c.len.min(1.4))
}
fn rainy(c: &Cue) -> (Stereo, f64) {
    eased(rain(c.len, c.g), 0.25)
}
fn night(c: &Cue) -> (Stereo, f64) {
    eased(crickets(c.len, c.g), 0.25)
}
fn rumble(c: &Cue) -> (Stereo, f64) {
    let mut s = Stereo::new(ns(c.len));
    for (pan, f) in [(-0.7, 62.0), (0.7, 71.0), (0.0, 44.0), (0.0, 170.0)] {
        s.put(0, &gust(c.len, &curve(&[(0.0, f)]), 1.1, &curve(&[(0.0, 1.0)]), c.g), pan, 1.0);
    }
    s.eq(Biquad::lp(170.0, 0.6));
    eased(s, 0.3 * c.len)
}
/// A drop of water into still water.
fn water(c: &Cue) -> (Stereo, f64) {
    let g = c.g;
    let mut x = zeros(0.6);
    tick(&mut x, g, 0.0, 1500.0, 0.010, 0.10);
    bubble(&mut x, 0.0, 2.9, 0.10, 0.25);
    bubble(&mut x, 0.028, 2.2, 0.32, 1.0);
    bubble(&mut x, 0.115, 1.3, 0.25, 0.22);
    let mut s = Stereo::new(x.len());
    s.put(0, &x, 0.0, 1.0);
    (placed(s, hall(), -10.0), 0.0)
}
/// Light on amber.
fn shimmer(c: &Cue) -> (Stereo, f64) {
    let g = c.g;
    let n = ns(3.4);
    let up = c.tones(74.0, 9);
    let ev: Vec<Ev> = up.iter().enumerate().map(|(i, p)| note(*p, 0.042 * i as f64 * g.jit(0.08), 0.8, 0.30 + 0.05 * i as f64)).collect();
    let mut s = KANTELE.play(&ev, n, g);
    let k = 0.30 / peak(&s.l).max(peak(&s.r));
    s.scale(k);
    let ev: Vec<Ev> = up[2..].iter().enumerate().map(|(i, p)| note(*p + if i % 2 == 0 { 12.0 } else { 0.0 }, 0.05 + 0.055 * i as f64 * g.jit(0.10), 0.8, 0.5)).collect();
    let q = bars(Bars::Quartz, &ev, n, g);
    let k = 0.20 / peak(&q.l).max(peak(&q.r));
    s.mix(&q, k);
    let h = glass(&[note(up[3], 0.0, 1.4, 0.6), note(up[5], 0.1, 1.5, 0.5)], n, g);
    let k = 0.07 / peak(&h.l).max(peak(&h.r));
    s.mix(&h, k);
    s.eq(Biquad::hp(220.0, 0.7));
    (placed(s, hall(), -2.0), 0.0)
}
fn crack(c: &Cue) -> (Stereo, f64) {
    let mut x = zeros(0.6);
    split(&mut x, c.g, 0.0, 9, 0.8);
    split(&mut x, c.g, 0.045, 4, 0.3);
    Grains { f: (300.0, 3200.0), t60: (0.004, 0.018), tail: 2.0 }.pour(&mut x, c.g, 0.0, 0.3, |t| 500.0 * (-t * 14.0).exp(), |_| 0.35);
    warm(&mut x, 1.6);
    let mut s = Stereo::new(x.len());
    s.put(0, &x, 0.0, 1.0);
    (placed(s, stage(), -6.0), 0.0)
}
fn clank(c: &Cue) -> (Stereo, f64) {
    let s = horde(&[one('A', 0.0, 0.9, 0.0), one('P', 0.0, 0.7, 0.0)], ns(2.0), c.g);
    (placed(s, stage(), -5.0), 0.0)
}
fn horn(c: &Cue) -> (Stereo, f64) {
    let s = braam(&[note(c.root, 0.0, c.len, 1.0)], ns(c.len + 1.6), c.g);
    (placed(s, hall(), -7.0), 0.0)
}
