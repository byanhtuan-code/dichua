//! The instruments. Each one turns a list of notes into a stereo stem.
//!
//! Strings are travelling waves in a loop with frequency-dependent losses, two
//! polarisations and a wooden body; bars, drums and glass are vibration modes;
//! the flute, the viols and the humming choir are played by a breath or a bow
//! that shapes whole phrases, not single notes.

use crate::dsp::*;
use crate::kit::{shell, stridulate, syl, tick, twig, File, Grains, Syl};

/// A note ready to be played: seconds, seconds, MIDI pitch, 0..1.
#[derive(Clone, Copy, Debug)]
pub struct Ev {
    pub t: f64,
    pub d: f64,
    pub p: f64,
    pub v: f64,
    pub fl: u32,
    /// Correction that evens out the instrument's scale; see `even`.
    pub g: f64,
}
/// Tied into the next note without a new breath or bow.
pub const SLUR: u32 = 1;
pub const STAC: u32 = 2;
/// A quick neighbour from above or below before the note.
pub const GRACE: u32 = 4;
pub const GRACE_LOW: u32 = 8;
/// Repeated strokes for the length of the note.
pub const TREM: u32 = 16;

/// Real instruments have strong and weak notes, but not by ten decibels. Plays
/// each pitch once and sets `Ev::g` so that two thirds of the difference goes.
pub fn even(ev: &mut [Ev], play: impl Fn(&[Ev], usize, &Rng) -> Stereo) {
    let mut seen: Vec<(i64, f64)> = vec![];
    for e in ev.iter() {
        let key = (e.p * 10.0).round() as i64;
        if !seen.iter().any(|s| s.0 == key) {
            let probe = [Ev { t: 0.02, d: 0.7, p: e.p, v: 0.6, fl: 0, g: 1.0 }];
            seen.push((key, play(&probe, ns(1.0), &Rng::named("probe", key as usize)).loud().m));
        }
    }
    let mut sorted: Vec<f64> = seen.iter().map(|s| s.1).collect();
    sorted.sort_by(f64::total_cmp);
    let mid = sorted.get(sorted.len() / 2).copied().unwrap_or(0.0);
    for e in ev.iter_mut() {
        let key = (e.p * 10.0).round() as i64;
        let m = seen.iter().find(|s| s.0 == key).unwrap().1;
        e.g = db((mid - m) * 0.67);
    }
}

// ----------------------------------------------------------------- bodies

/// The box behind the strings: a direct path and a crowd of decaying modes,
/// fixed at the bottom, statistical above. Left and right hear the same low
/// modes and different high ones.
pub struct Body {
    pub low: &'static [M],
    /// Range and number of the statistical modes.
    pub from: f64,
    pub to: f64,
    pub n: usize,
    /// Decay of the lowest and highest of them.
    pub t60: (f64, f64),
    /// dB per octave above the knee.
    pub knee: f64,
    pub tilt: f64,
    pub direct: f64,
}
impl Body {
    fn ir(&self, name: &str, size: f64) -> [Buf; 2] {
        let mut out = [zeros(0.35), zeros(0.35)];
        for (side, o) in out.iter_mut().enumerate() {
            let (same, own) = (Rng::named(name, 0), Rng::named(name, 1 + side));
            for m in self.low {
                ring(o, 0.0, M(m.0 * size, m.1 / size.sqrt(), m.2), 1.0, 0.0, 0.0, 1.0);
            }
            for i in 0..self.n {
                let x = (i as f64 + same.f()) / self.n as f64;
                let from = self.from * size;
                let f = from * (self.to / from).powf(x);
                let t = self.t60.0 * (self.t60.1 / self.t60.0).powf(x);
                let g = db(self.tilt * (f / self.knee).log2().max(0.0)) * same.r(0.35, 1.0) * same.sign();
                let g = g * lerp(1.0, own.r(0.3, 1.6), smooth((f / 500.0).log2() / 2.0));
                ring(o, 0.0, M(f, t, g), 1.0, 0.0, 0.0, 1.0);
            }
            let e = o.iter().map(|s| (*s as f64).powi(2)).sum::<f64>().sqrt();
            scale(o, (1.0 - self.direct * self.direct).sqrt() / e);
            o[0] += self.direct as f32;
            fade(o, 0.0, 0.08);
        }
        out
    }
    pub fn apply(&self, name: &str, size: f64, x: &Stereo) -> Stereo {
        let ir = self.ir(name, size);
        Stereo { l: convolve(&x.l, &ir[0]), r: convolve(&x.r, &ir[1]) }
    }
}

// ---------------------------------------------------------------- plucked

pub struct Gut {
    name: &'static str,
    /// Seconds to -60 dB at A3, and how fast that shrinks with pitch.
    t60: f64,
    slope: f64,
    /// Seconds to -60 dB at 3 kHz.
    high: f64,
    /// Plucking point, as a fraction of the string.
    pick: f64,
    /// Width of the fingertip in ms.
    flesh: f64,
    /// Where the pluck's own spectrum starts to fall, in multiples of the pitch.
    bright: f64,
    noise: f64,
    /// Stiffness: 0 for gut, more for metal.
    stiff: f64,
    /// Rings on after the note's length, or is damped.
    open: bool,
    /// Low strings to the left, high ones to the right.
    spread: f64,
    body: Body,
}

/// Gut strings on a gourd: the storyteller.
pub const LUTE: Gut = Gut {
    name: "lute",
    t60: 2.9,
    slope: 0.5,
    high: 0.62,
    pick: 0.16,
    flesh: 0.26,
    bright: 8.0,
    noise: 0.10,
    stiff: 0.0,
    open: false,
    spread: 0.12,
    body: Body {
        low: &[M(122.0, 0.13, 0.5), M(207.0, 0.11, 0.8), M(248.0, 0.10, -0.6), M(334.0, 0.08, 0.6), M(431.0, 0.07, -0.55)],
        from: 480.0,
        to: 7000.0,
        n: 46,
        t60: (0.07, 0.012),
        knee: 1500.0,
        tilt: -6.0,
        direct: 0.62,
    },
};
/// Longer, rounder strings, plucked near the middle.
pub const HARP: Gut = Gut {
    name: "harp",
    t60: 4.6,
    slope: 0.55,
    high: 0.75,
    pick: 0.31,
    flesh: 0.5,
    bright: 4.5,
    noise: 0.05,
    stiff: 0.0,
    open: true,
    spread: 0.38,
    body: Body {
        low: &[M(96.0, 0.14, 0.4), M(168.0, 0.12, 0.7), M(229.0, 0.10, 0.6), M(312.0, 0.08, -0.5)],
        from: 370.0,
        to: 6000.0,
        n: 40,
        t60: (0.06, 0.012),
        knee: 1100.0,
        tilt: -6.0,
        direct: 0.72,
    },
};
/// Bronze wires over a thin board: light on water.
pub const KANTELE: Gut = Gut {
    name: "kantele",
    t60: 7.0,
    slope: 0.45,
    high: 1.9,
    pick: 0.11,
    flesh: 0.14,
    bright: 7.0,
    noise: 0.04,
    stiff: 0.18,
    open: true,
    spread: 0.45,
    body: Body {
        low: &[M(214.0, 0.09, 0.5), M(387.0, 0.07, 0.5)],
        from: 480.0,
        to: 9000.0,
        n: 40,
        t60: (0.05, 0.010),
        knee: 2500.0,
        tilt: -4.0,
        direct: 0.8,
    },
};
/// One long string on a hollow log.
pub const BASS: Gut = Gut {
    name: "bass",
    t60: 2.7,
    slope: 0.35,
    high: 0.30,
    pick: 0.21,
    flesh: 1.1,
    bright: 4.0,
    noise: 0.10,
    stiff: 0.0,
    open: false,
    spread: 0.0,
    body: Body {
        low: &[M(62.0, 0.16, 0.6), M(98.0, 0.14, 0.9), M(142.0, 0.12, 0.7), M(189.0, 0.10, -0.6), M(262.0, 0.08, 0.5)],
        from: 320.0,
        to: 4500.0,
        n: 34,
        t60: (0.07, 0.014),
        knee: 700.0,
        tilt: -6.0,
        direct: 0.6,
    },
};

/// One-pole loss filter with the decay times wanted at two frequencies.
/// Returns its gain, its pole and its delay in samples at `f0`.
fn losses(f0: f64, t0: f64, t1: f64) -> (f64, f64, f64) {
    let f1 = (f0 * 3.0).max(3000.0);
    let per_loop = |t: f64| 10f64.powf(-3.0 / (f0 * t));
    let mag = |a: f64, f: f64| (1.0 - a) / (1.0 + a * a - 2.0 * a * (TAU * f / SR).cos()).sqrt();
    let want = per_loop(t1.min(t0 * 0.9)) / per_loop(t0);
    let (mut lo, mut hi) = (0.0, 0.98);
    for _ in 0..50 {
        let a = 0.5 * (lo + hi);
        if mag(a, f1) / mag(a, f0) > want { lo = a } else { hi = a }
    }
    let a = 0.5 * (lo + hi);
    let w = TAU * f0 / SR;
    let delay = (a * w.sin()).atan2(1.0 - a * w.cos()) / w;
    ((per_loop(t0) / mag(a, f0)).min(0.99995), a, delay)
}
/// Delay in samples at `w` of the all-pass (c + z) / (1 + c z).
fn allpass_delay(c: f64, w: f64) -> f64 {
    let (s, k) = (w.sin(), w.cos());
    // Phase of numerator minus phase of denominator.
    let ph = (-s).atan2(c + k) - (-c * s).atan2(1.0 + c * k);
    -ph / w
}

/// A single string: writes `ring` seconds starting at the beginning of `out`.
#[allow(clippy::too_many_arguments)]
fn string(out: &mut [f32], f0: f64, t60: f64, high: f64, stiff: f64, hold: f64, exc: &[f32], amp: f64) {
    let (g, a, d1) = losses(f0, t60, high);
    let w = TAU * f0 / SR;
    // Stiff strings: high partials travel faster.
    let stages = if stiff > 0.0 { 3 } else { 0 };
    let c = -stiff;
    let total = SR / f0 - d1 - stages as f64 * if stages > 0 { allpass_delay(c, w) } else { 0.0 };
    let n = (total - 0.6).floor().max(1.0);
    // The rest of the delay is an all-pass solved for exactly this pitch.
    let need = total - n;
    let (mut lo, mut hi) = (-0.6, 0.9);
    for _ in 0..50 {
        let m = 0.5 * (lo + hi);
        if allpass_delay(m, w) > need { lo = m } else { hi = m }
    }
    let eta = 0.5 * (lo + hi);
    let n = n as usize;
    let mut line = vec![0.0f64; n];
    let (mut i, mut lp, mut ax, mut ay) = (0, 0.0, 0.0, 0.0);
    let mut st = [(0.0, 0.0); 3];
    let hold = ns(hold);
    let stop = ns(0.11);
    // A fingertip stops the string: about 60 dB in a tenth of a second.
    let damp = 10f64.powf(-3.0 / (f0 * 0.10));
    let mut k = 1.0;
    for (j, o) in out.iter_mut().enumerate() {
        let x = exc.get(j).map_or(0.0, |e| *e as f64 * amp);
        let y = line[i];
        lp = g * (1.0 - a) * y + a * lp;
        let mut s = lp;
        let t = eta * s + ax - eta * ay;
        ax = s;
        ay = t;
        s = t;
        for z in st.iter_mut().take(stages) {
            let t = c * s + z.0 - c * z.1;
            *z = (s, t);
            s = t;
        }
        if j > hold {
            k = lerp(1.0, damp, ((j - hold) as f64 / stop as f64).min(1.0));
        }
        line[i] = s * k + x;
        i += 1;
        if i == n {
            i = 0;
        }
        *o += y as f32;
    }
}

impl Gut {
    fn pluck(&self, e: &Ev, hold: f64, g: &Rng) -> Buf {
        let f0 = hz(e.p) * cents(g.g() * 1.5);
        let t60 = self.t60 * (220.0 / f0).powf(self.slope) * g.jit(0.06);
        let sec = if hold < t60 { hold + 0.22 } else { t60 }.min(9.0);
        let mut out = zeros(sec);
        // The finger: a soft push of its own width plus a trace of skin, heard
        // twice because the wave also comes back from the near end.
        let period = SR / f0;
        let v = e.v.clamp(0.05, 1.2);
        let width = (self.flesh * (1.55 - 0.9 * v) * 1e-3 * SR).max(2.0);
        let m = (width + period) as usize + 64 + ns(0.012);
        let mut push = vec![0f32; m];
        for (i, p) in push.iter_mut().enumerate() {
            let x = i as f64 / width;
            if x < 1.0 {
                *p = ((0.5 - 0.5 * (TAU * x).cos()) * 2.0 / width) as f32;
            }
            *p += (g.w() * self.noise * v * 0.16 * (-(i as f64) / (SR * 0.0022)).exp()) as f32;
        }
        let back = (self.pick * g.jit(0.10)).clamp(0.04, 0.5) * period;
        let mut soft = Lp1::new((self.bright * f0 * (0.5 + 0.9 * v)).clamp(500.0, 9000.0));
        let exc: Buf = (0..m).map(|i| soft.run(push[i] as f64 - 0.96 * if i as f64 > back { read(&push, i as f64 - back) } else { 0.0 }) as f32).collect();
        let amp = e.g * v.powf(1.35) * (self.bright.sqrt() * 0.5);
        // Two polarisations: one couples to the body and dies, the other lingers.
        let beat = g.r(0.25, 0.75) * g.sign();
        string(&mut out, f0, t60 * 0.42, self.high * 0.8, self.stiff, hold, &exc, amp * 0.62);
        string(&mut out, f0 * cents(beat), t60, self.high, self.stiff, hold, &exc, amp * 0.5);
        fade(&mut out, 0.0, 0.06);
        out
    }
    pub fn play(&self, ev: &[Ev], len: usize, g: &Rng) -> Stereo {
        let mut s = Stereo::new(len);
        for (i, e) in ev.iter().enumerate() {
            // The same string cannot sound twice: the next pluck of a pitch ends this one.
            let again = ev[i + 1..].iter().find(|n| (n.p - e.p).abs() < 0.1 && n.t > e.t + 0.01).map_or(1e9, |n| n.t - e.t);
            let hold = if self.open { 1e9 } else { e.d * if e.fl & STAC != 0 { 0.4 } else { 1.0 } + 0.06 }.min(again);
            let pan = ((e.p - 62.0) / 24.0).clamp(-1.0, 1.0) * self.spread;
            if e.fl & (GRACE | GRACE_LOW) != 0 {
                let p = e.p + if e.fl & GRACE != 0 { 2.0 } else { -2.0 };
                let x = self.pluck(&Ev { p, v: e.v * 0.6, ..*e }, 0.055, g);
                s.put(ns((e.t - 0.075).max(0.0)), &x, pan, 1.0);
            }
            if e.fl & TREM != 0 {
                let n = (e.d / 0.105).round().max(1.0) as usize;
                for k in 0..n {
                    let x = k as f64 / n as f64;
                    let v = e.v * (0.62 + 0.38 * (PI * x).sin()) * g.jit(0.07) * if k % 2 == 0 { 1.0 } else { 0.86 };
                    let y = self.pluck(&Ev { v, ..*e }, if k + 1 == n { hold - e.d * x } else { e.d / n as f64 }, g);
                    s.put(ns(e.t + e.d * x * g.jit(0.004)), &y, pan, 1.0);
                }
                continue;
            }
            let x = self.pluck(e, hold, g);
            s.put(ns(e.t), &x, pan, 1.0);
        }
        self.body.apply(self.name, 1.0, &s)
    }
}

/// Strings nobody touches, tuned to `pitches`, that answer whatever is played.
pub fn halo(x: &Stereo, pitches: &[f64], t60: f64) -> Stereo {
    let mut out = Stereo::new(x.len());
    let mid: Buf = x.l.iter().zip(&x.r).map(|(a, b)| 0.5 * (a + b)).collect();
    for (i, p) in pitches.iter().enumerate() {
        let mut y = vec![0f32; x.len()];
        string(&mut y, hz(*p), t60, t60 * 0.16, 0.0, 1e9, &mid, 0.02);
        let pan = -0.7 + 1.4 * i as f64 / (pitches.len().max(2) - 1) as f64;
        out.put(0, &y, pan, 1.0);
    }
    out.eq(Biquad::hp(140.0, 0.6));
    out
}

// ------------------------------------------------------------------- bars

#[derive(Clone, Copy, PartialEq)]
pub enum Bars {
    /// Undercut wooden bars over tubes.
    Marimba,
    /// Seed husks over gourds whose holes are sealed with spider silk, which buzzes.
    Husk,
    /// Slivers of quartz.
    Quartz,
}
pub fn bars(kind: Bars, ev: &[Ev], len: usize, g: &Rng) -> Stereo {
    let mut s = Stereo::new(len);
    for e in ev {
        let f = hz(e.p) * cents(g.g() * 2.0);
        let v = e.v.clamp(0.03, 1.2);
        let r = 220.0 / f;
        let (modes, tc, t) = match kind {
            Bars::Marimba => {
                let t = (2.3 * r.powf(0.75)).min(3.2) * g.jit(0.05);
                (
                    vec![M(f, t, 1.0), M(f * 3.98, t * 0.20, 0.42 * g.r(0.7, 1.2)), M(f * 9.6, t * 0.07, 0.24 * g.r(0.5, 1.2)), M(f * 2.62, 0.05, 0.10)],
                    0.00052 * (1.6 - 0.85 * v) * r.powf(0.25),
                    t,
                )
            }
            Bars::Husk => {
                let t = (0.85 * r.powf(0.6)).min(1.3) * g.jit(0.07);
                (
                    vec![M(f, t, 1.0), M(f * 2.74 * g.jit(0.006), t * 0.32, 0.38), M(f * 5.3 * g.jit(0.01), t * 0.14, 0.26), M(f * 1.62, 0.05, 0.18)],
                    0.00036 * (1.5 - 0.8 * v) * r.powf(0.2),
                    t,
                )
            }
            Bars::Quartz => {
                let t = 2.4 * r.powf(0.35) * g.jit(0.08);
                (vec![M(f, t, 1.0), M(f * 2.756, t * 0.45, 0.30), M(f * 5.404, t * 0.2, 0.18), M(f * 1.003, t * 0.8, 0.35)], 0.00016 * (1.3 - 0.6 * v), t)
            }
        };
        let mut o = zeros((t * 1.1).min(4.0));
        let a = e.g * v.powf(1.4);
        strike(&mut o, 0.0, &modes, tc, a);
        // The knock of the stick itself.
        let knock = match kind {
            Bars::Marimba => 0.05,
            Bars::Husk => 0.11,
            Bars::Quartz => 0.02,
        };
        let w = twig(g, g.r(620.0, 840.0), 0.022);
        strike(&mut o, 0.0, &w, 0.0004, a * knock * 1.6);
        tick(&mut o, g, 0.0, 1800.0, 0.007, a * knock * 0.5);
        if kind == Bars::Husk {
            // Silk over the gourd's mouth rattles only when the air moves enough.
            let (mut hp, mut lp, mut env) = (Biquad::hp(900.0, 0.7), Biquad::bp(1900.0, 0.9), 0.0f64);
            let gate = 0.10 * e.g;
            for x in o.iter_mut() {
                let y = *x as f64;
                env = (env * 0.9996).max(y.abs());
                let over = (y.abs() - gate * (0.35 + env)).max(0.0);
                let buzz = lp.run(hp.run(over * (1.0 + 0.5 * g.w())));
                *x += (buzz * 1.5) as f32;
            }
        }
        fade(&mut o, 0.0, 0.05);
        s.put(ns(e.t), &o, ((e.p - 67.0) / 22.0).clamp(-1.0, 1.0) * 0.55, 1.0);
    }
    s
}

// ------------------------------------------------------- breath and bow

/// What the player does to a phrase: pitch in Hz, loudness 0..1, and a
/// roughness that is high wherever a note is attacked.
pub struct Hand {
    pub g: Buf,
    pub f: Buf,
    pub a: Buf,
    pub rough: Buf,
    pub start: usize,
}
pub struct Manner {
    /// Rise and fall of a phrase in seconds.
    pub attack: f64,
    pub release: f64,
    /// How deep the line dips between separate notes.
    pub gap: f64,
    pub vib_rate: f64,
    pub vib_cents: f64,
    /// Loudness change with the vibrato.
    pub vib_amp: f64,
    /// Cents below the note at which an attack begins.
    pub scoop: f64,
}
pub fn hands(ev: &[Ev], m: &Manner, late: f64, g: &Rng) -> Vec<Hand> {
    let mut out = vec![];
    let mut i = 0;
    while i < ev.len() {
        let mut j = i;
        while j + 1 < ev.len() && ev[j + 1].t < ev[j].t + ev[j].d + 0.05 {
            j += 1;
        }
        let ph = &ev[i..=j];
        i = j + 1;
        let (t0, t1) = (ph[0].t + late, ph[ph.len() - 1].t + ph[ph.len() - 1].d);
        let start = ns((t0 - 0.02).max(0.0));
        let n = ns(t1 + m.release * 2.2).saturating_sub(start).max(1);
        let (mut wander, mut swell, mut vr) = (Drift::new(2.2, g), Drift::new(3.1, g), Drift::new(1.1, g));
        let mut vph = g.f();
        let mut h = Hand { g: Vec::with_capacity(n), f: Vec::with_capacity(n), a: Vec::with_capacity(n), rough: Vec::with_capacity(n), start };
        let mut level = Lp1::new(1.0 / (TAU * 0.022));
        let mut trim = Lp1::new(1.0 / (TAU * 0.02));
        trim.y = ph[0].g;
        let mut k = 0;
        for q in 0..n {
            let t = (start + q) as f64 / SR - late;
            while k + 1 < ph.len() && t >= ph[k + 1].t {
                k += 1;
            }
            let e = &ph[k];
            let since = t - e.t;
            let tied = k > 0 && ph[k - 1].fl & SLUR != 0;
            // Pitch: glide into tied notes, scoop into fresh ones, lean on graces.
            let mut p = e.p;
            if k + 1 < ph.len() && e.fl & SLUR != 0 {
                let w = 0.026 + 0.0022 * (ph[k + 1].p - e.p).abs();
                p = lerp(p, ph[k + 1].p, 0.5 * smooth(1.0 + (t - ph[k + 1].t) / w));
            }
            if tied {
                let w = 0.026 + 0.0022 * (ph[k - 1].p - e.p).abs();
                p = lerp(ph[k - 1].p, p, 0.5 + 0.5 * smooth(since / w));
            } else {
                p -= m.scoop / 100.0 * (-since.max(0.0) / 0.03).exp();
            }
            if e.fl & (GRACE | GRACE_LOW) != 0 {
                let by = if e.fl & GRACE != 0 { 2.0 } else { -2.0 };
                p += by * (1.0 - smooth((since - 0.055) / 0.03));
            }
            // Vibrato grows into long notes.
            let grown = smooth((since - 0.26) / 0.5) * smooth((e.d - 0.3) / 0.7);
            vph += m.vib_rate * (1.0 + 0.10 * vr.next()) / SR;
            let vib = (TAU * vph).sin() * grown;
            let bend = m.vib_cents * vib + 4.0 * wander.next();
            // Loudness: the note's own arch, dips between notes, the last breath.
            let x = (since / e.d).clamp(0.0, 1.0);
            let arch = if e.d > 0.5 { 0.86 + 0.17 * (PI * x.powf(0.85)).sin() } else { 0.98 };
            let mut a = level.run(e.v) * arch * (1.0 + m.vib_amp * vib + 0.05 * swell.next());
            if k + 1 < ph.len() {
                let to = ph[k + 1].t - t;
                let deep = if e.fl & SLUR != 0 { 0.10 } else { m.gap };
                let stop = if e.fl & STAC != 0 { (e.d * 0.45, 0.03) } else { (0.028, 0.016) };
                a *= 1.0 - deep * smooth(1.0 - (to - stop.1) / stop.0);
            }
            if k > 0 {
                let deep = if tied { 0.10 } else { m.gap };
                a *= 1.0 - deep * (1.0 - smooth(since / 0.045));
            }
            a *= smooth((t + late - t0) / m.attack);
            if t > t1 {
                a *= (-(t - t1) / (m.release * 0.32)).exp() * smooth((t1 + m.release * 2.2 - t) / (m.release * 0.6));
            }
            let fresh = if k == 0 || !tied { (-since.max(0.0) / 0.045).exp() } else { 0.12 * (-since.max(0.0) / 0.03).exp() };
            h.g.push(trim.run(e.g) as f32);
            h.f.push((hz(p) * cents(bend)) as f32);
            h.a.push(a.max(0.0) as f32);
            h.rough.push(fresh as f32);
        }
        out.push(h);
    }
    out
}

/// A reed cut from a hollow stem: more breath than metal ever has.
pub fn flute(ev: &[Ev], len: usize, g: &Rng) -> Stereo {
    let m = Manner { attack: 0.075, release: 0.14, gap: 0.82, vib_rate: 5.0, vib_cents: 11.0, vib_amp: 0.15, scoop: 32.0 };
    let mut out = vec![0f32; len];
    for h in hands(ev, &m, 0.0, g) {
        let mut ph = 0.0f64;
        let mut wob: Vec<Drift> = (0..10).map(|_| Drift::new(4.0, g)).collect();
        let phase: Vec<f64> = (0..10).map(|_| g.f() * TAU).collect();
        // Breath resonating in the tube.
        let mut tube = vec![0f64; 1024];
        let (mut at, mut loss) = (0usize, Lp1::new(4200.0));
        let (mut air, mut hiss) = (Biquad::bp(1500.0, 0.5), Biquad::hp(2600.0, 0.6));
        let mut amps = [0f64; 10];
        for i in 0..h.f.len() {
            let (f, a, fresh) = (h.f[i] as f64, h.a[i] as f64, h.rough[i] as f64);
            ph += f / SR;
            if i % 64 == 0 {
                let r = (f / 293.7).log2();
                let push = to_db((a / 0.62).max(0.05));
                const LOW: [f64; 10] = [0.0, -4.5, -8.0, -16.0, -19.0, -26.0, -29.0, -34.0, -38.0, -42.0];
                const UP: [f64; 10] = [0.0, -6.5, -8.0, -7.0, -7.5, -6.0, -6.0, -6.0, -6.0, -6.0];
                for (h, z) in amps.iter_mut().enumerate() {
                    let level = LOW[h] + UP[h] * r.max(-0.3) + push * 0.32 * h as f64 + 1.3 * wob[h].next();
                    *z = if f * (h + 1) as f64 > 9500.0 { 0.0 } else { db(level.min(0.0)) };
                }
            } else {
                for w in wob.iter_mut() {
                    w.next();
                }
            }
            let mut y = 0.0;
            for (h, z) in amps.iter().enumerate() {
                y += z * (TAU * ph * (h + 1) as f64 + phase[h]).sin();
            }
            let breath = (a.powf(0.6) * 0.75 + 0.9 * fresh * a.max(0.12)) * g.w();
            let d = SR / f - loss_delay(f);
            let p = (at as f64 + 1024.0 - d).rem_euclid(1024.0);
            let (p0, fr) = (p as usize, p.fract());
            let back = lerp(tube[p0], tube[(p0 + 1) % 1024], fr);
            let t = breath * (1.0 + 0.45 * (TAU * ph).sin()) * 0.22 + 0.93 * loss.run(back);
            tube[at] = t;
            at = (at + 1) % 1024;
            y = y * a + 0.19 * t + air.run(breath) * 0.055 + hiss.run(breath) * 0.011;
            if h.start + i < len {
                out[h.start + i] += y as f32 * h.g[i];
            }
        }
    }
    Biquad::hp(180.0, 0.7).on(&mut out);
    Biquad::lp(7500.0, 0.6).on(&mut out);
    let mut s = Stereo::new(len);
    s.put(0, &out, 0.0, 1.0);
    s
}
fn loss_delay(f: f64) -> f64 {
    let a = (-TAU * 4200.0 / SR).exp();
    let w = TAU * f / SR;
    (a * w.sin()).atan2(1.0 - a * w.cos()) / w + 0.5
}

const VIOL_BODY: Body = Body {
    low: &[M(94.0, 0.060, 0.42), M(168.0, 0.050, 0.6), M(204.0, 0.048, -0.55), M(291.0, 0.042, 0.55), M(388.0, 0.040, 0.6), M(446.0, 0.038, -0.55), M(560.0, 0.034, 0.6)],
    from: 640.0,
    to: 9000.0,
    n: 70,
    t60: (0.034, 0.008),
    knee: 2100.0,
    tilt: -9.0,
    direct: 0.30,
};
/// Bowed gut: `players` viols on one line. The string sticks to the bow and
/// slips once per period; every slip is placed by hand, a little unevenly.
///
/// `size` scales the body: 1 for a bass, 1.4 for a tenor, 1.9 for a treble.
pub fn viols(ev: &[Ev], players: usize, size: f64, len: usize, g: &Rng) -> Stereo {
    let mut s = Stereo::new(len);
    for n in 0..players {
        let g = g.fork();
        let m = Manner {
            attack: 0.11 * g.jit(0.15),
            release: 0.16,
            gap: 0.62,
            vib_rate: 5.3 * g.jit(0.05),
            vib_cents: 9.0,
            vib_amp: 0.02,
            scoop: 14.0,
        };
        let (late, det) = if players == 1 { (0.0, 0.0) } else { (g.r(0.0, 0.028), g.g().clamp(-1.6, 1.6) * 3.0) };
        let mut x = vec![0f32; len];
        for h in hands(ev, &m, late, &g) {
            let k = h.f.len();
            let mut slip = vec![0f32; k];
            let mut hair = vec![0f32; k];
            let (mut ph, mut last, mut amp) = (0.0f64, 0.0f64, 1.0f64);
            for i in 0..k {
                let (f, a, fresh) = (h.f[i] as f64 * cents(det), h.a[i] as f64, h.rough[i] as f64);
                ph += f / SR;
                last += 1.0;
                if ph >= 1.0 {
                    ph -= 1.0;
                    let jit = (0.0018 + 0.02 * fresh) * SR / f;
                    impulse(&mut slip, (i as f64 - ph * SR / f + g.g() * jit).max(0.0), a * amp);
                    // Each period closes on itself, or the saw would wander.
                    amp = 1.0 + (0.025 + 0.22 * fresh) * g.g().clamp(-2.0, 2.0);
                    last = 0.0;
                }
                slip[i] -= (a * amp * f / SR) as f32;
                // Rosin: noise that bursts with each slip.
                let burst = (-last / (SR / f * 0.16)).exp();
                hair[i] = (g.w() * a * (0.012 + 0.075 * burst) * (0.6 + 1.6 * fresh)) as f32;
            }
            // Integrating the slips gives the saw-toothed force on the bridge.
            let mut y = 0.0;
            let (mut l1, mut l2) = (Lp1::new(3000.0), Lp1::new(6000.0));
            let mut hh = Biquad::hp(900.0, 0.6);
            let mut floor = Svf::default();
            for i in 0..k {
                y = y * 0.9994 + slip[i] as f64;
                if i % 64 == 0 {
                    floor.set(h.f[i] as f64 * 0.62, 0.8);
                    let a = h.a[i] as f64;
                    l1.set(900.0 + 4200.0 * a);
                    l2.set(2600.0 + 6000.0 * a);
                }
                let z = l2.run(l1.run(floor.run(y).2 + hh.run(hair[i] as f64)));
                if h.start + i < len {
                    x[h.start + i] += z as f32 * h.g[i];
                }
            }
        }
        let pan = if players == 1 { 0.0 } else { -0.55 + 1.1 * n as f64 / (players - 1) as f64 };
        s.put(0, &x, pan * 0.7, 1.0 / (players as f64).sqrt());
    }
    let mut s = VIOL_BODY.apply("viol", size, &s);
    s.eq(Biquad::hp(55.0, 0.7));
    s
}

/// Many small wings humming one note each through something like a throat.
/// `vowel` runs from 0 (oo) over 1 (oh) to 2 (ah), over seconds.
pub fn choir(ev: &[Ev], vowel: &Curve, len: usize, g: &Rng) -> Stereo {
    // Hz, bandwidth, gain in dB.
    const V: [[(f64, f64, f64); 4]; 3] = [
        [(330.0, 60.0, 0.0), (680.0, 80.0, -11.0), (2400.0, 160.0, -32.0), (2900.0, 180.0, -34.0)],
        [(420.0, 60.0, 0.0), (800.0, 85.0, -7.0), (2450.0, 150.0, -26.0), (2850.0, 180.0, -28.0)],
        [(630.0, 80.0, 0.0), (1080.0, 95.0, -5.0), (2500.0, 150.0, -17.0), (2900.0, 170.0, -20.0)],
    ];
    const SECTIONS: usize = 6;
    let mut s = Stereo::new(len);
    for sec in 0..SECTIONS {
        let g = g.fork();
        let mut x = vec![0f32; len];
        for e in ev {
            for _ in 0..3 {
                let late = g.r(0.0, 0.10);
                let (att, rel) = (0.42 * g.jit(0.2), 0.75 * g.jit(0.15));
                let det = cents(g.g() * 7.0);
                let (mut ph, mut vph) = (g.f(), g.f());
                let (rate, depth) = (g.r(4.4, 5.6), g.r(6.0, 15.0));
                let (mut w1, mut w2) = (Drift::new(1.6, &g), Drift::new(23.0, &g));
                let i0 = ns(e.t + late);
                let n = ns(e.d + rel);
                let base = hz(e.p) * det;
                for i in 0..n {
                    if i0 + i >= len {
                        break;
                    }
                    let t = i as f64 / SR;
                    vph += rate / SR;
                    let f = base * cents(depth * (TAU * vph).sin() * smooth((t - 0.3) / 0.8) + 8.0 * w1.next());
                    ph += f / SR;
                    let flutter = 1.0 + 0.22 * w2.next();
                    if ph >= 1.0 {
                        ph -= 1.0;
                        let a = smooth(t / att) * smooth((e.d + rel - t) / rel) * e.v.powf(1.2) * e.g;
                        // Equal loudness for low and high voices.
                        impulse(&mut x, (i0 + i) as f64 - ph * SR / f + g.g() * 0.006 * SR / f, a * flutter * g.jit(0.05) * (220.0 / f).sqrt());
                    }
                }
            }
        }
        // Pulses rounded off, then the throat.
        let (mut a, mut b) = (Lp1::new(420.0), Lp1::new(1700.0));
        for y in x.iter_mut() {
            *y = b.run(a.run(*y as f64)) as f32;
        }
        let size = 0.93 + 0.14 * sec as f64 / (SECTIONS - 1) as f64;
        let mut f = vec![Svf::default(); 4];
        let mut gain = [0.0; 4];
        let mut breath = Drift::new(0.7, &g);
        for (i, y) in x.iter_mut().enumerate() {
            let wander = breath.next();
            if i % 256 == 0 {
                let v = (vowel.at(i as f64 / SR) + 0.18 * wander).clamp(0.0, 1.999);
                let (lo, fr) = (v as usize, v.fract());
                for k in 0..4 {
                    let (p, q) = (V[lo][k], V[lo + 1][k]);
                    let c = lerp(p.0, q.0, fr) * size;
                    f[k].set(c, c / lerp(p.1, q.1, fr));
                    gain[k] = db(lerp(p.2, q.2, fr));
                }
            }
            let v = *y as f64;
            let mut o = 0.10 * v;
            for k in 0..4 {
                o += f[k].run(v).1 * gain[k];
            }
            *y = o as f32;
        }
        let pan = -0.8 + 1.6 * sec as f64 / (SECTIONS - 1) as f64;
        s.put(0, &x, pan, 1.0);
    }
    s.eq(Biquad::hp(110.0, 0.6));
    s
}

/// Dew on a rim, rubbed until it sings.
pub fn glass(ev: &[Ev], len: usize, g: &Rng) -> Stereo {
    let mut s = Stereo::new(len);
    for e in ev {
        let f = hz(e.p) * cents(g.g() * 2.0);
        let (att, rel) = ((0.28 + 0.25 * (1.0 - e.v)) * g.jit(0.15), 1.3 * g.jit(0.15));
        let n = ns(e.d + rel);
        let mut o = vec![0f32; n];
        let (mut turn, mut air) = (g.f(), Svf::default());
        let rate = g.r(3.2, 4.6);
        air.set(f, 30.0);
        let mut wob = Drift::new(2.0, g);
        let parts: Vec<(f64, f64, f64)> =
            [(1.0, 1.0), (1.0021, 0.35), (2.32, 0.10), (4.25, 0.035), (6.63, 0.012)].iter().map(|(r, a)| (TAU * f * r / SR, a * g.r(0.8, 1.2), g.f() * TAU)).collect();
        for (i, y) in o.iter_mut().enumerate() {
            let t = i as f64 / SR;
            let env = smooth(t / att).powf(1.3) * if t > e.d { (-(t - e.d) * 4.6 / rel).exp() } else { 1.0 } * smooth((e.d + rel - t) / 0.15);
            // The finger goes round.
            turn += rate / SR;
            let am = 1.0 + 0.16 * (TAU * turn).sin() + 0.12 * wob.next();
            let mut z = 0.0;
            for (k, (w, a, p)) in parts.iter().enumerate() {
                if f * [1.0, 1.0, 2.32, 4.25, 6.63][k] < 15000.0 {
                    z += a * (w * i as f64 + p).sin() * if k > 1 { env } else { 1.0 };
                }
            }
            let hiss = air.run(g.w()).1 * 0.5;
            *y = ((z + hiss) * env * am * e.v.powf(1.3) * e.g) as f32;
        }
        s.put(ns(e.t), &o, g.r(-0.7, 0.7), 1.0);
    }
    s
}

// ------------------------------------------------------------------ drums

/// Percussion is written with one letter per stroke, passed in `Ev::p` as its
/// character code.
///
///   D doum   t tek   k soft tek   S slap        frame drum
///   B boom   r rim                              big drum
///   L M H    low, middle, high log              slit logs in D, A, D
///   x o      strong and weak shake              seed husk
///   / \ =    up, down, long                     scraper over a file
///   c C      click, clack                       chitin
///   w        a hand through dry leaves
pub fn drums(ev: &[Ev], len: usize, g: &Rng) -> Stereo {
    let mut s = Stereo::new(len);
    for e in ev {
        let v = e.v.clamp(0.02, 1.25);
        let a = v.powf(1.3);
        let c = e.p as u8 as char;
        let mut o = zeros(match c {
            'B' => 2.2,
            'D' => 1.2,
            'w' | '=' => 1.0,
            _ => 0.7,
        });
        let mut pan = 0.0;
        match c {
            'D' => {
                let f = 73.4 * g.jit(0.006);
                for (r, t, m) in [(1.0, 0.8, 1.0), (1.593, 0.45, 0.42), (2.136, 0.32, 0.22), (2.295, 0.30, 0.30), (2.653, 0.22, 0.14), (2.917, 0.18, 0.13), (3.5, 0.13, 0.08), (4.06, 0.10, 0.06)] {
                    let m = m * (0.8 + 0.4 * v * (r - 1.0f64).min(1.0)) * g.r(0.85, 1.15);
                    ring(&mut o, 0.0, M(f * r, t * g.jit(0.06), m), a, 0.0035, 0.09 * v, 0.045);
                }
                skin(&mut o, g, 420.0, 0.03, a * 0.30);
            }
            't' | 'k' => {
                let f = 73.4 * g.jit(0.01);
                let soft = if c == 'k' { 0.55 } else { 1.0 };
                for (r, t, m) in [(1.0, 0.22, 0.10), (1.593, 0.26, 0.22), (2.136, 0.25, 0.36), (2.653, 0.22, 0.46), (3.155, 0.19, 0.48), (3.6, 0.17, 0.42), (4.06, 0.15, 0.40), (4.6, 0.12, 0.34), (5.13, 0.10, 0.30), (6.2, 0.08, 0.26), (7.4, 0.06, 0.2), (9.1, 0.045, 0.16), (11.3, 0.035, 0.12)] {
                    ring(&mut o, 0.0, M(f * r * g.jit(0.01), t, m * g.r(0.6, 1.2)), a * soft * 0.7, 0.0008, 0.03, 0.03);
                }
                let w = twig(g, if c == 'k' { 880.0 } else { 1080.0 }, 0.018);
                strike(&mut o, 0.0, &w, 0.0002, a * soft * 0.35);
                tick(&mut o, g, 0.0, 1700.0, 0.010, a * soft * 0.22);
            }
            'S' => {
                let f = 73.4;
                for (r, t, m) in [(1.0, 0.1, 0.35), (2.136, 0.09, 0.5), (3.155, 0.08, 0.5), (4.6, 0.06, 0.45), (6.2, 0.05, 0.4), (9.1, 0.035, 0.35)] {
                    ring(&mut o, 0.0, M(f * r * g.jit(0.015), t, m), a * 0.8, 0.0006, 0.08, 0.02);
                }
                skin(&mut o, g, 1500.0, 0.035, a * 0.85);
                tick(&mut o, g, 0.0, 2000.0, 0.018, a * 0.35);
            }
            'B' => {
                let f = 52.0 * g.jit(0.008);
                for (r, t, m) in [(1.0, 1.5, 1.0), (1.55, 0.9, 0.55), (2.02, 0.7, 0.42), (2.45, 0.5, 0.30), (2.93, 0.4, 0.24), (3.6, 0.3, 0.17), (4.4, 0.22, 0.12), (5.6, 0.15, 0.09)] {
                    ring(&mut o, 0.0, M(f * r, t * g.jit(0.05), m * g.r(0.85, 1.15)), a, 0.005, 0.14 * v, 0.06);
                }
                skin(&mut o, g, 260.0, 0.05, a * 0.55);
                skin(&mut o, g, 1100.0, 0.018, a * 0.16);
            }
            'r' => {
                let w = twig(g, 420.0, 0.055);
                strike(&mut o, 0.0, &w, 0.00022, a * 0.8);
                let w = twig(g, 560.0, 0.045);
                strike(&mut o, 0.0, &w, 0.0002, a * 0.5);
                tick(&mut o, g, 0.0, 1600.0, 0.010, a * 0.25);
                pan = 0.12;
            }
            'L' | 'M' | 'H' => {
                let (f, w) = match c {
                    'L' => (146.8, -0.4),
                    'M' => (220.0, 0.35),
                    _ => (293.7, 0.1),
                };
                let f = f * g.jit(0.004);
                pan = w;
                for (r, t, m) in [(1.0, 0.36, 1.0), (2.31, 0.13, 0.35), (3.87, 0.08, 0.28), (6.1, 0.05, 0.18), (0.5, 0.10, 0.18)] {
                    ring(&mut o, 0.0, M(f * r * g.jit(0.006), t, m * g.r(0.8, 1.2)), a / (1.0 + (2.0 * f * r * 0.0009 * (1.3 - 0.6 * v)).powi(2)), 0.0012, 0.02, 0.02);
                }
                let w = twig(g, 700.0, 0.02);
                strike(&mut o, 0.0, &w, 0.0003, a * 0.2);
            }
            'x' | 'o' => {
                let (d, k) = if c == 'x' { (0.055, 1.0) } else { (0.035, 0.5) };
                let up = 0.018;
                let env = move |t: f64| if t < up { (t / up).powf(2.0) } else { (-(t - up) / d * 2.4).exp() };
                Grains { f: (3300.0, 9500.0), t60: (0.003, 0.010), tail: 2.0 }.pour(&mut o, g, 0.0, 0.16, |t| 2600.0 * env(t), |t| a * k * 0.6 * env(t));
                pan = 0.45;
            }
            '/' | '\\' | '=' => {
                let r = match c {
                    '/' => [55.0, 90.0, 150.0],
                    '\\' => [140.0, 90.0, 60.0],
                    _ => [38.0, 62.0, 120.0],
                };
                let d = if c == '=' { e.d.clamp(0.2, 0.9) } else { 0.13 };
                let body = [M(640.0, 0.016, 0.8), M(1320.0, 0.012, 1.0), M(2450.0, 0.008, 0.8), M(4100.0, 0.005, 0.4)];
                stridulate(&mut o, g, &body, &File { rough: 0.45, jitter: 0.02, hiss: 0.12, contact: 0.00006 }, &[Syl { open: (0.92, 1.1), ..syl(0.0, d, r, a * 0.14) }]);
                Biquad::hp(420.0, 0.7).on(&mut o);
                pan = -0.45;
            }
            'c' | 'C' => {
                let f = if c == 'c' { 1500.0 } else { 980.0 };
                let (x, y) = (shell(g, f, 7, 0.03), shell(g, f * 0.81, 7, 0.034));
                strike(&mut o, 0.0, &x, 0.00012, a);
                strike(&mut o, 0.009, &y, 0.00014, a * 0.7);
                pan = if c == 'c' { 0.5 } else { -0.35 };
            }
            'w' => {
                let env = |t: f64| (PI * (t / 0.45).min(1.0)).sin().powf(1.5);
                Grains { f: (1800.0, 8500.0), t60: (0.002, 0.008), tail: 3.0 }.pour(&mut o, g, 0.0, 0.45, |t| 1400.0 * env(t), |t| a * env(t));
                pan = g.r(-0.6, 0.6);
            }
            _ => panic!("no such stroke: {c}"),
        }
        fade(&mut o, 0.0, 0.05);
        s.put(ns(e.t), &o, pan, 1.0);
    }
    s
}
/// A palm meeting a hide.
fn skin(o: &mut [f32], g: &Rng, f: f64, d: f64, a: f64) {
    let mut s = Svf::default();
    s.set(f, 0.7);
    for (i, y) in o.iter_mut().enumerate().take(ns(d * 2.0)) {
        let t = i as f64 / SR;
        let e = (t / 0.0012).min(1.0) * (-t * 4.0 / d).exp();
        let (l, b, _) = s.run(g.w() * e);
        *y += ((0.6 * l + b) * a) as f32;
    }
}
