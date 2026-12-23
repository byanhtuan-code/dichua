//! Foley kit: the small physical events every effect is assembled from.
//! Shell, twig and quartz are sets of vibration modes; soil, fibre and fire are
//! showers of tiny impacts; water is made of bubbles; voices are scrapers drawn
//! over files of teeth, or beating wings.

use crate::dsp::*;

// --------------------------------------------------------------- materials

/// A small curved plate of chitin: inharmonic, dry, the high modes shortest.
pub fn shell(rng: &Rng, f0: f64, n: usize, t60: f64) -> Vec<M> {
    const R: [f64; 12] = [1.0, 1.47, 2.09, 2.56, 3.31, 4.02, 4.9, 5.83, 7.1, 8.4, 10.2, 12.5];
    let mut v = vec![];
    for r in R.iter().take(n) {
        let f = f0 * r * rng.jit(0.035);
        v.push(M(f, t60 * r.powf(-0.55) * rng.jit(0.15), r.powf(-0.5) * rng.r(0.45, 1.0) * rng.sign()));
    }
    v
}
/// A free wooden bar: twigs, stalks, thorns.
pub fn twig(rng: &Rng, f0: f64, t60: f64) -> Vec<M> {
    let mut v = vec![];
    for (r, g, t) in [(1.0, 1.0, 1.0), (2.76, 0.7, 0.55), (4.1, 0.25, 0.3), (5.40, 0.45, 0.33), (8.93, 0.3, 0.2)] {
        v.push(M(f0 * r * rng.jit(0.03), t60 * t * rng.jit(0.12), g * rng.r(0.6, 1.1) * rng.sign()));
    }
    v
}
/// A quartz grain: dense, high, and it rings.
pub fn stone(rng: &Rng, f0: f64, n: usize, t60: f64) -> Vec<M> {
    const R: [f64; 10] = [1.0, 1.34, 1.71, 2.13, 2.42, 2.95, 3.48, 4.1, 4.77, 5.6];
    let mut v = vec![];
    for r in R.iter().take(n) {
        v.push(M(f0 * r * rng.jit(0.04), t60 * r.powf(-0.5) * rng.jit(0.25), r.powf(-0.3) * rng.r(0.3, 1.0) * rng.sign()));
    }
    v
}

// ----------------------------------------------------------------- impacts

/// Contact noise: a tiny burst above `f` Hz, `d` seconds to -60 dB.
pub fn tick(out: &mut [f32], rng: &Rng, t: f64, f: f64, d: f64, amp: f64) {
    let (i0, k) = (ns(t), 10f64.powf(-3.0 / (d * SR)));
    let (mut hp, mut lp, mut e) = (Biquad::hp(f, 0.7), Lp1::new(12_000.0), amp);
    for i in 0..ns(d * 1.3) {
        if i0 + i >= out.len() {
            break;
        }
        let up = (i as f64 / 6.0).min(1.0);
        out[i0 + i] += lp.run(hp.run(rng.w() * e * up)) as f32;
        e *= k;
    }
}
/// Something soft and heavy meeting the ground: a falling low tone and a puff.
pub fn thud(out: &mut [f32], rng: &Rng, t: f64, f: f64, t60: f64, amp: f64) {
    ring(out, t, M(f, t60, 1.0), amp, 0.004, 0.8, 0.02);
    ring(out, t, M(f * 1.71, t60 * 0.6, 0.4), amp, 0.003, 0.5, 0.016);
    ring(out, t, M(f * 2.6, t60 * 0.35, 0.22), amp, 0.002, 0.3, 0.012);
    air(out, rng, t, &sweep(&[(0.0, f * 7.0), (0.05, f * 3.0)]), 0.6, &curve(&[(0.0, 0.0), (0.003, amp * 0.35), (0.06, 0.0)]).bend(2.0));
}
/// Two hard bodies that chatter against each other for a moment.
pub fn chatter(out: &mut [f32], rng: &Rng, t: f64, a: &[M], b: &[M], tc: f64, amp: f64, bounces: usize) {
    let (mut t, mut g, mut gap) = (t, amp, rng.r(0.014, 0.024));
    for i in 0..=bounces {
        strike(out, t, a, tc * rng.r(0.8, 1.3), g);
        strike(out, t + rng.r(0.0001, 0.0006), b, tc, g * 0.8);
        tick(out, rng, t, 2600.0, 0.006, g * 0.35);
        t += gap;
        gap *= rng.r(0.6, 0.8);
        g *= if i == 0 { 0.42 } else { 0.6 };
    }
}

/// Random moments in 0..d, `rate` of them per second, whatever its shape.
pub fn arrivals(rng: &Rng, d: f64, rate: impl Fn(f64) -> f64) -> Vec<f64> {
    let top = (0..=200).map(|i| rate(d * i as f64 / 200.0)).fold(1e-3, f64::max) * 1.05;
    let (mut t, mut v) = (0.0, vec![]);
    loop {
        t += rng.exp(1.0 / top);
        if t > d {
            return v;
        }
        if rng.f() * top < rate(t) {
            v.push(t);
        }
    }
}

/// A shower of tiny impacts: soil, grit, fibres giving way, sizzling.
pub struct Grains {
    pub f: (f64, f64),
    pub t60: (f64, f64),
    /// How rare the big ones are.
    pub tail: f64,
}
impl Grains {
    /// `rate` in grains per second and `amp` are functions of the time since `t0`.
    pub fn pour(&self, out: &mut [f32], rng: &Rng, t0: f64, d: f64, rate: impl Fn(f64) -> f64, amp: impl Fn(f64) -> f64) {
        for t in arrivals(rng, d, rate) {
            let u = rng.f();
            let a = amp(t) * (0.06 + u.powf(self.tail));
            // Bigger pieces sound lower and longer.
            let f = rng.lr(self.f.0, self.f.1) * lerp(1.25, 0.7, u);
            let q = rng.lr(self.t60.0, self.t60.1) * lerp(0.8, 1.5, u);
            ring(out, t0 + t, M(f, q, 1.0), a * rng.sign(), 0.0002, 0.0, 1.0);
            ring(out, t0 + t, M(f * rng.r(1.5, 2.4), q * 0.6, 0.6), a * rng.sign(), 0.0001, 0.0, 1.0);
        }
    }
}

// --------------------------------------------------------------------- air

/// Turbulent air: noise through a moving band. Lasts as long as `a`.
pub fn air(out: &mut [f32], rng: &Rng, t0: f64, f: &Curve, q: f64, a: &Curve) {
    let (i0, mut s) = (ns(t0), Svf::default());
    for i in 0..ns(a.end()) {
        if i0 + i >= out.len() {
            break;
        }
        let t = i as f64 / SR;
        if i % 16 == 0 {
            s.set(f.at(t), q);
        }
        out[i0 + i] += (s.run(rng.w() * a.at(t)).1) as f32;
    }
}
/// The same in puffs: `rate` per second, each dying away within `duty` of its period.
pub fn puffs(out: &mut [f32], rng: &Rng, t0: f64, f: &Curve, q: f64, a: &Curve, rate: &Curve, duty: f64) {
    let (i0, mut s) = (ns(t0), Svf::default());
    let (mut ph, mut g) = (0.0, 1.0);
    for i in 0..ns(a.end()) {
        if i0 + i >= out.len() {
            break;
        }
        let t = i as f64 / SR;
        if i % 16 == 0 {
            s.set(f.at(t), q);
        }
        ph += rate.at(t) / SR * rng.jit(0.05);
        if ph >= 1.0 {
            ph -= 1.0;
            g = rng.jit(0.18);
        }
        let e = (ph / 0.06).min(1.0) * (-ph * 4.0 / duty).exp();
        out[i0 + i] += (s.run(rng.w() * a.at(t) * e * g).1) as f32;
    }
}

// ------------------------------------------------------------------- water

/// A bubble of radius `mm`: Minnaert's pitch, rising as it nears the surface.
pub fn bubble(out: &mut [f32], t: f64, mm: f64, rise: f64, amp: f64) {
    let r = mm * 1e-3;
    let (f, d) = (3.0 / r, 0.13 / r + 0.0072 * r.powf(-1.5));
    let (i0, mut ph) = (ns(t), 0.0);
    for i in 0..ns(7.5 / d) {
        if i0 + i >= out.len() {
            break;
        }
        let t = i as f64 / SR;
        let up = smooth(t / 0.0012);
        out[i0 + i] += (amp * up * (-d * t).exp() * f64::sin(ph)) as f32;
        ph += TAU * f * (1.0 + rise * d * t) / SR;
    }
}
/// Many of them, radii between `mm.0` and `mm.1`, small ones far more common.
pub fn bubbles(out: &mut [f32], rng: &Rng, t0: f64, d: f64, mm: (f64, f64), rate: impl Fn(f64) -> f64, amp: impl Fn(f64) -> f64) {
    for t in arrivals(rng, d, rate) {
        let u = rng.f().powf(2.0);
        let r = mm.0 * (mm.1 / mm.0).powf(u);
        let rise = if rng.chance(0.45) { rng.r(0.05, 0.35) } else { 0.0 };
        bubble(out, t0 + t, r, rise, amp(t) * (r / mm.1).powf(0.6) * rng.r(0.3, 1.0));
    }
}

// ------------------------------------------------------------------ voices

/// One stroke of a scraper: when, how long, teeth per second at the start,
/// middle and end, how hard, and how far the body opens (shifts its resonances)
/// from start to end.
#[derive(Clone, Copy)]
pub struct Syl {
    pub t: f64,
    pub d: f64,
    pub r: [f64; 3],
    pub a: f64,
    pub open: (f64, f64),
}
pub fn syl(t: f64, d: f64, r: [f64; 3], a: f64) -> Syl {
    Syl { t, d, r, a, open: (0.95, 1.08) }
}
/// The file: tooth-to-tooth unevenness, timing jitter, friction noise, and the
/// contact time that dulls each strike.
pub struct File {
    pub rough: f64,
    pub jitter: f64,
    pub hiss: f64,
    pub contact: f64,
}
/// Stridulation: every tooth the scraper passes is an impulse that rings the
/// body. The pitch you hear is the speed of the stroke, the vowel is the body.
pub fn stridulate(out: &mut [f32], rng: &Rng, body: &[M], file: &File, song: &[Syl]) {
    let n = out.len();
    let mut exc = vec![0f32; n];
    let teeth: Vec<f64> = (0..97).map(|_| (1.0 + file.rough * rng.g() * 0.6).clamp(0.15, 2.2)).collect();
    let mut hiss = Svf::default();
    hiss.set(3200.0, 0.6);
    for s in song {
        let rate = sweep(&[(0.0, s.r[0]), (0.5, s.r[1]), (1.0, s.r[2])]);
        let (i0, len) = (s.t * SR, ns(s.d));
        let (mut ph, mut k) = (rng.f(), rng.i(97));
        let mut wob = Drift::new(18.0, rng);
        for i in 0..len {
            let x = i as f64 / len as f64;
            // Pressed on quickly, lifted off gradually.
            let env = s.a * smooth(x / 0.12) * smooth((1.0 - x) / 0.35).powf(0.8);
            let r = rate.at(x) * (1.0 + 0.03 * wob.next());
            ph += r / SR;
            if ph >= 1.0 {
                ph -= 1.0;
                k = (k + 1) % 97;
                let at = i0 + i as f64 - ph * SR / r + rng.g() * file.jitter * SR / r;
                // Slower strokes let go harder.
                impulse(&mut exc, at.max(0.0), env * teeth[k] * (500.0 / r).powf(0.35));
            }
            let j = i0 as usize + i;
            if j < n && file.hiss > 0.0 {
                let gate = 0.35 + 0.65 * (1.0 - ph);
                exc[j] += (hiss.run(rng.w()).1 * env * file.hiss * gate) as f32;
            }
        }
    }
    let (mut a, mut b) = (Lp1::new(0.35 / file.contact), Lp1::new(0.35 / file.contact));
    for x in exc.iter_mut() {
        *x = b.run(a.run(*x as f64)) as f32;
    }
    // How open the body is, over the whole utterance.
    let mut open = vec![];
    for s in song {
        open.push((s.t, s.open.0));
        open.push((s.t + s.d * 0.8, s.open.1));
    }
    let open = curve(&open);
    for m in body {
        let mut r = Reso::new(m.0, m.1);
        for i in 0..n {
            if i % 32 == 0 {
                r.set(m.0 * open.at(i as f64 / SR), m.1);
            }
            out[i] += (r.run(exc[i] as f64) * m.2) as f32;
        }
    }
}

/// Beating wings: two strokes per beat, two wing pairs a little out of step,
/// sounding through the thorax. `f` in Hz, both curves in seconds.
pub struct Wings {
    pub f: Curve,
    pub a: Curve,
    pub rasp: f64,
    pub air: f64,
}
pub fn wings(out: &mut [f32], rng: &Rng, t0: f64, w: &Wings) {
    let n = ns(w.a.end()).min(out.len().saturating_sub(ns(t0)));
    let mut exc = vec![0f32; n];
    let mut wind = vec![0f32; n];
    for pair in 0..2 {
        let (mut ph, mut up) = (rng.f(), false);
        let (det, g) = ([1.0, 1.013][pair], [1.0, 0.6][pair]);
        let (mut slow, mut fast) = (Drift::new(3.0, rng), Drift::new(21.0, rng));
        let mut amp = 1.0;
        for i in 0..n {
            let t = i as f64 / SR;
            let f = w.f.at(t) * det * (1.0 + 0.018 * slow.next() + 0.007 * fast.next());
            ph += f / SR;
            if !up && ph >= 0.46 {
                up = true;
                impulse(&mut exc, i as f64 - (ph - 0.46) * SR / f, -0.62 * amp * g * w.a.at(t) * rng.jit(0.05));
            }
            if ph >= 1.0 {
                ph -= 1.0;
                up = false;
                amp = rng.jit(0.07);
                impulse(&mut exc, i as f64 - ph * SR / f + rng.g() * 0.008 * SR / f, amp * g * w.a.at(t));
            }
            wind[i] += (rng.w() * w.a.at(t) * (PI * ph).sin().powi(2) * g) as f32;
        }
    }
    // Flight muscles and thorax give the low body, the membranes the rasp.
    let (mut low, mut mid) = (Lp1::new(260.0), Lp1::new(900.0));
    let mut form = [Biquad::bp(330.0, 2.0), Biquad::bp(740.0, 2.4), Biquad::bp(1650.0, 2.2), Biquad::bp(3600.0, 1.6)];
    let gains = [15.0, 12.0, 9.0 * w.rasp, 3.2 * w.rasp];
    let mut hiss = Biquad::bp(1900.0, 0.7);
    let i0 = ns(t0);
    for i in 0..n {
        let x = exc[i] as f64;
        let mut y = mid.run(low.run(x)) * 26.0;
        for (f, g) in form.iter_mut().zip(gains) {
            y += f.run(x) * g;
        }
        y += hiss.run(wind[i] as f64) * w.air;
        out[i0 + i] += y as f32;
    }
}

/// Crickets draw the scraper so evenly that the wing sings one pure note:
/// `n` pulses at `rate`, each `len` long, sagging a little in pitch.
pub fn cricket(out: &mut [f32], rng: &Rng, t: f64, f: f64, n: usize, rate: f64, len: f64, amp: f64) {
    for k in 0..n {
        let at = t + k as f64 / rate * rng.jit(0.01);
        let grow = lerp(0.55, 1.0, (k as f64 / (n as f64 * 0.4).max(1.0)).min(1.0)) * rng.jit(0.06);
        let (i0, m, f) = (ns(at), ns(len), f * rng.jit(0.0015));
        let mut ph = rng.f() * TAU;
        for i in 0..m {
            if i0 + i >= out.len() {
                break;
            }
            let x = i as f64 / m as f64;
            let e = (PI * x.powf(0.8)).sin().max(0.0).powf(0.9);
            out[i0 + i] += (amp * grow * e * (ph.sin() + 0.05 * (2.0 * ph).sin() + 0.02 * (3.0 * ph).sin())) as f32;
            ph += TAU * f * (1.012 - 0.035 * x) / SR;
        }
    }
}

/// Six feet: `n` tiny steps from `t`, `gap` apart.
pub fn feet(out: &mut [f32], rng: &Rng, t: f64, n: usize, gap: f64, amp: f64) {
    for k in 0..n {
        let at = t + k as f64 * gap * rng.jit(0.12);
        let a = amp * (1.0 - 0.6 * k as f64 / n as f64) * rng.r(0.6, 1.0);
        strike(out, at, &[M(rng.lr(1500.0, 2600.0), 0.008, 1.0), M(rng.lr(320.0, 480.0), 0.014, 0.8)], 0.0002, a);
        tick(out, rng, at, 3000.0, 0.004, a * 0.3);
    }
}

// ---------------------------------------------------------------- finishing

/// The litter around a sound: a few soft reflections, gone in a quarter second.
pub fn litter(x: Buf, wet: f64, rng: &Rng) -> Buf {
    let mut ir = zeros(0.26);
    for _ in 0..22 {
        let t = 0.004 + 0.045 * rng.f().powf(1.4);
        impulse(&mut ir, t * SR, rng.sign() * (-t * 38.0).exp());
    }
    for i in ns(0.01)..ir.len() {
        let t = i as f64 / SR;
        ir[i] += (rng.w() * 0.07 * (-t * 27.0).exp() * smooth((t - 0.01) / 0.02)) as f32;
    }
    Biquad::lp(3800.0, 0.6).on(&mut ir);
    Biquad::hp(180.0, 0.6).on(&mut ir);
    fade(&mut ir, 0.0, 0.05);
    let e = (ir.iter().map(|s| (*s as f64).powi(2)).sum::<f64>()).sqrt();
    scale(&mut ir, db(wet) / e);
    let mut y = convolve(&x, &ir);
    add(&mut y, 0, &x, 1.0);
    y
}
/// Removes rumble and offset, trims silence at both ends and closes softly.
pub fn finish(mut x: Buf, low_cut: f64) -> Buf {
    Biquad::hp(low_cut, 0.707).on(&mut x);
    let p = peak(&x);
    let first = x.iter().position(|s| s.abs() as f64 > p * 0.002).unwrap_or(0).saturating_sub(ns(0.001));
    let last = x.iter().rposition(|s| s.abs() as f64 > p * 0.0018).unwrap_or(0) + ns(0.012);
    x.truncate(last.min(x.len()));
    x.drain(..first.min(x.len()));
    fade(&mut x, 0.0008, 0.02);
    x
}
