//! Places. Every loop is made on a ring: events that run over the end carry on
//! at the beginning, filters start in the state they end in, and every slow
//! movement goes round a whole number of times. There is no seam to hide.

use crate::dsp::*;
use crate::kit::*;
use crate::space::{Space, FOREST};

/// Slow weather, 0..1 around the ring: cycles `from` to `to` per round.
fn tide(n: usize, g: &Rng, from: usize, to: usize) -> Vec<f32> {
    let w: Vec<(f64, f64, f64)> = (from..=to).map(|k| (k as f64, (from as f64 / k as f64).powf(0.7) * g.r(0.5, 1.0), g.f() * TAU)).collect();
    const HOP: usize = 480;
    let at = |i: usize| {
        let x = (i * HOP) as f64 / n as f64;
        w.iter().map(|(k, a, p)| a * (TAU * k * x + p).sin()).sum::<f64>()
    };
    let v: Vec<f64> = (0..n.div_ceil(HOP) + 1).map(at).collect();
    let (lo, hi) = (v.iter().copied().fold(f64::MAX, f64::min), v.iter().copied().fold(f64::MIN, f64::max));
    (0..n)
        .map(|i| {
            let (k, fr) = (i / HOP, (i % HOP) as f64 / HOP as f64);
            ((lerp(v[k], v[k + 1], fr) - lo) / (hi - lo)) as f32
        })
        .collect()
}
fn noise(n: usize, g: &Rng) -> Buf {
    (0..n).map(|_| (g.w() * 0.3) as f32).collect()
}
fn band(n: usize, g: &Rng, lo: f64, hi: f64) -> Buf {
    let mut x = noise(n, g);
    Biquad::hp(lo, 0.6).on_loop(&mut x);
    Biquad::lp(hi, 0.6).on_loop(&mut x);
    x
}
/// Air through leaves: the harder it blows, the brighter it gets.
fn breeze(n: usize, g: &Rng, gust: &[f32], floor: f64) -> Stereo {
    let mut s = Stereo::new(n);
    for (lo, hi, gain, power, same) in [(120.0, 420.0, 0.5, 0.8, true), (380.0, 1100.0, 0.85, 1.2, false), (1000.0, 2800.0, 0.55, 1.7, false), (2600.0, 7500.0, 0.32, 2.3, false)] {
        let mut l = band(n, g, lo, hi);
        let mut r = if same { l.clone() } else { band(n, g, lo, hi) };
        for i in 0..n {
            let a = (gain * (floor + (1.0 - floor) * gust[i] as f64).powf(power)) as f32;
            // The gust crosses from left to right.
            let b = (gain * (floor + (1.0 - floor) * gust[(i + n - 19_200) % n] as f64).powf(power)) as f32;
            l[i] *= a;
            r[i] *= b;
        }
        add(&mut s.l, 0, &l, 1.0);
        add(&mut s.r, 0, &r, 1.0);
    }
    s
}
/// Puts a sound somewhere on the ring.
fn drop(s: &mut Stereo, t: f64, x: &[f32], pan: f64, gain: f64) {
    let n = s.len();
    let a = (pan.clamp(-1.0, 1.0) + 1.0) * PI / 4.0;
    let (gl, gr) = ((a.cos() * 1.4142 * gain) as f32, (a.sin() * 1.4142 * gain) as f32);
    let i0 = ns(t);
    for (i, v) in x.iter().enumerate() {
        let k = (i0 + i) % n;
        s.l[k] += v * gl;
        s.r[k] += v * gr;
    }
}
fn far(s: &Stereo, seed: &str) -> Stereo {
    let mut w = Space::new(&FOREST, seed).apply(s);
    w.wrap(s.len());
    w
}
fn layer(out: &mut Stereo, mut x: Stereo, lufs: f64) {
    let k = db(lufs - x.loud().i);
    x.scale(k);
    out.mix(&x, 1.0);
}

/// One cricket all the way round: `per` chirps a second of `n` pulses.
fn singer(s: &mut Stereo, g: &Rng, f: f64, per: f64, n: usize, pan: f64, amp: f64, rests: f64) {
    let sec = s.len() as f64 / SR;
    let count = (sec * per).round() as usize;
    let (rate, len) = (g.r(27.0, 33.0), g.r(0.017, 0.022));
    let mut quiet = 0;
    for k in 0..count {
        if quiet > 0 {
            quiet -= 1;
            continue;
        }
        if g.chance(rests) {
            quiet = 2 + g.i(5);
        }
        let mut x = zeros(n as f64 / rate + 0.06);
        cricket(&mut x, g, 0.004, f, n - usize::from(g.chance(0.12)), rate, len, amp * g.jit(0.08));
        drop(s, (k as f64 + 0.10 * g.g().clamp(-1.0, 1.0) + 1.0) / count as f64 * sec, &x, pan, 1.0);
    }
}
/// One that never stops for breath.
fn triller(s: &mut Stereo, g: &Rng, f: f64, rate: f64, pan: f64, amp: f64) {
    let sec = s.len() as f64 / SR;
    let count = (sec * rate).round() as usize;
    let swell = tide(s.len(), g, 2, 9);
    for k in 0..count {
        let t = k as f64 / count as f64 * sec;
        let mut x = zeros(0.6 / rate + 0.004);
        let a = amp * (0.08 + 0.92 * swell[ns(t).min(swell.len() - 1)] as f64);
        cricket(&mut x, g, 0.0, f, 1, rate, 0.55 / rate, a);
        drop(s, t, &x, pan, 1.0);
    }
}
/// A whistled phrase: (start, length, from Hz, to Hz, warble) in turn.
fn whistle(notes: &[(f64, f64, f64, f64, f64)], g: &Rng) -> Buf {
    let end = notes.iter().map(|n| n.0 + n.1).fold(0.0, f64::max);
    let mut x = zeros(end + 0.05);
    for (t, d, a, b, w) in notes {
        let (i0, n) = (ns(*t), ns(*d));
        let mut ph = 0.0;
        let bend = g.r(0.7, 1.4);
        for i in 0..n {
            let u = i as f64 / n as f64;
            let f = a * (b / a).powf(u.powf(bend)) * (1.0 + w * (TAU * 27.0 * i as f64 / SR).sin());
            ph += TAU * f / SR;
            let e = smooth(u / 0.18) * smooth((1.0 - u) / 0.35);
            x[i0 + i] += (e * (ph.sin() + 0.04 * (2.0 * ph).sin() + 0.015 * (3.0 * ph).sin())) as f32;
        }
    }
    x
}

/// Breeze in leaves, three crickets a long way off, and now and then a bird a
/// thousand body lengths above it all.
pub fn day(g: &Rng) -> Stereo {
    let n = ns(48.0);
    let mut out = Stereo::new(n);
    let gust = tide(n, g, 1, 11);
    layer(&mut out, breeze(n, g, &gust, 0.22), -29.0);

    // Single leaves answer the gusts.
    let mut leaves = Stereo::new(n);
    for _ in 0..7 {
        let mut x = zeros(48.6);
        let own = tide(n, g, 3, 40);
        let at = |t: f64| ns(t) % n;
        let e = |t: f64| (gust[at(t)] as f64).powf(1.2) * (own[at(t)] as f64).powf(1.6);
        Grains { f: (1400.0, 7500.0), t60: (0.002, 0.009), tail: 3.0 }.pour(&mut x, g, 0.0, 48.0, |t| 380.0 * e(t), |t| 0.2 + 0.4 * e(t));
        drop(&mut leaves, 0.0, &x, g.r(-0.9, 0.9), 1.0);
    }
    leaves.eq_loop(Biquad::lp(9000.0, 0.6));
    layer(&mut out, leaves, -35.5);

    let mut field = Stereo::new(n);
    singer(&mut field, g, 4180.0, 1.55, 3, -0.7, 1.0, 0.10);
    singer(&mut field, g, 4420.0, 1.32, 4, 0.55, 0.6, 0.14);
    singer(&mut field, g, 3950.0, 1.75, 3, 0.1, 0.35, 0.10);
    let mut field = far(&field, "day field");
    field.eq_loop(Biquad::lp(5200.0, 0.6));
    layer(&mut out, field, -39.0);

    // Two birds of no known species. Their notes are A, D, E and G.
    let mut sky = Stereo::new(n);
    let (d, e, gg, a) = (2349.3, 2637.0, 3136.0, 3520.0);
    let slow = [(0.0, 0.34, a, a * 0.985, 0.0), (0.42, 0.16, d, d * 1.03, 0.0), (0.66, 0.62, e * 1.02, d, 0.006)];
    let turn = [(0.0, 0.10, gg, a, 0.0), (0.13, 0.10, gg, a, 0.0), (0.27, 0.30, e, e * 0.97, 0.010), (0.66, 0.42, a, gg, 0.0)];
    let quick: Vec<_> = (0..9).map(|k| (k as f64 * 0.098, 0.062, [4180.0, 3730.0][k % 2], [3730.0, 4435.0][k % 2], 0.0)).collect();
    for (t, song, pan, amp) in [(5.2, &slow[..], -0.5, 1.0), (13.6, &quick[..], 0.65, 0.45), (21.4, &turn[..], -0.45, 0.8), (33.1, &slow[..], -0.55, 0.9), (38.9, &quick[..6], 0.7, 0.4)] {
        drop(&mut sky, t * g.jit(0.004), &whistle(song, g), pan, amp);
    }
    let mut w = far(&sky, "day sky");
    w.mix(&sky, 0.25);
    w.eq_loop(Biquad::lp(5000.0, 0.6));
    layer(&mut out, w, -34.5);
    out
}

/// Evening: a whole meadow of crickets, near and far, and hardly any wind.
pub fn dusk(g: &Rng) -> Stereo {
    let n = ns(48.0);
    let mut out = Stereo::new(n);
    let mut wind = breeze(n, g, &tide(n, g, 1, 8), 0.35);
    wind.eq_loop(Biquad::lp(1400.0, 0.6));
    layer(&mut out, wind, -33.0);

    let mut near = Stereo::new(n);
    for (f, per, k, pan, amp) in [(3920.0, 2.05, 3, -0.75, 1.0), (4260.0, 1.80, 4, 0.7, 0.85), (4080.0, 2.30, 3, 0.2, 0.5), (4510.0, 1.45, 4, -0.3, 0.42)] {
        singer(&mut near, g, f, per, k, pan, amp, 0.05);
    }
    let mut room = far(&near, "dusk near");
    room.mix(&near, 0.55);
    room.eq_loop(Biquad::lp(6500.0, 0.6));
    layer(&mut out, room, -34.0);

    let mut meadow = Stereo::new(n);
    for _ in 0..15 {
        singer(&mut meadow, g, g.r(3700.0, 4800.0), g.r(1.4, 2.7), 3 + g.i(2), g.r(-1.0, 1.0), g.r(0.3, 1.0), 0.06);
    }
    let mut meadow = far(&meadow, "dusk meadow");
    meadow.eq_loop(Biquad::lp(4300.0, 0.6));
    layer(&mut out, meadow, -36.5);

    // Tree crickets hold one low note between them.
    let mut trees = Stereo::new(n);
    for (f, r, pan, amp) in [(2637.0, 44.0, -0.4, 1.0), (2793.8, 47.0, 0.6, 0.7), (2349.3, 39.0, 0.1, 0.5)] {
        triller(&mut trees, g, f, r, pan, amp);
    }
    let mut trees = far(&trees, "dusk trees");
    trees.eq_loop(Biquad::lp(3600.0, 0.6));
    layer(&mut out, trees, -41.0);

    // Bush-crickets: dry whispers, more felt than heard.
    let mut bush = Stereo::new(n);
    for (rate, pan) in [(0.42, -0.85), (0.31, 0.8)] {
        let count = (48.0 * rate) as usize;
        for k in 0..count {
            let mut x = zeros(0.5);
            for j in 0..2 + g.i(3) {
                Grains { f: (5500.0, 9500.0), t60: (0.001, 0.003), tail: 1.0 }.pour(&mut x, g, j as f64 * 0.11, 0.055, |_| 1500.0, |t| (PI * t / 0.055).sin().max(0.0));
            }
            drop(&mut bush, (k as f64 + g.r(0.0, 0.5)) / count as f64 * 48.0, &x, pan, 1.0);
        }
    }
    layer(&mut out, bush, -45.0);
    out
}

/// Rain on a roof of leaves: a wash far up, patter all around, and the big
/// drops that gather on the leaf tips.
pub fn rain(g: &Rng) -> Stereo {
    let sec = 40.0;
    let n = ns(sec);
    let mut out = Stereo::new(n);
    let slow = tide(n, g, 1, 7);
    let mut wash = Stereo::new(n);
    for (lo, hi, gain) in [(250.0, 900.0, 0.5), (800.0, 2600.0, 0.8), (2200.0, 9000.0, 0.62)] {
        for c in [&mut wash.l, &mut wash.r] {
            let x = band(n, g, lo, hi);
            for i in 0..n {
                c[i] += x[i] * (gain * (0.7 + 0.3 * slow[i] as f64)) as f32;
            }
        }
    }
    layer(&mut out, wash, -32.5);

    // Patter: each drop drums on its leaf for an instant.
    let mut patter = Stereo::new(n);
    let leaves: Vec<(f64, f64, f64)> = (0..40).map(|_| (g.lr(260.0, 1500.0), g.r(-1.0, 1.0), g.r(0.3, 1.0))).collect();
    for t in arrivals(g, sec, |t| 95.0 * (0.6 + 0.6 * slow[ns(t) % n] as f64)) {
        let (f, pan, near) = leaves[g.i(leaves.len())];
        let mut x = zeros(0.07);
        let size = g.f().powf(2.2);
        strike(&mut x, 0.0, &[M(f * g.jit(0.05), 0.035, 1.0), M(f * 1.9, 0.02, 0.5), M(f * 3.3, 0.012, 0.35)], 0.0004, 0.8);
        tick(&mut x, g, 0.0, 2200.0, 0.010, 0.35);
        drop(&mut patter, t, &x, pan, near * (0.12 + size));
    }
    layer(&mut out, patter, -34.0);
    let mut fine = Stereo::new(n);
    for k in 0..6 {
        let mut x = zeros(sec + 0.1);
        Grains { f: (2200.0, 9000.0), t60: (0.001, 0.005), tail: 2.0 }.pour(&mut x, g, 0.0, sec, |t| 260.0 * (0.6 + 0.6 * slow[ns(t) % n] as f64), |_| 0.4);
        drop(&mut fine, 0.0, &x, -0.95 + 0.38 * k as f64, 1.0);
    }
    layer(&mut out, fine, -33.5);

    let mut drips = Stereo::new(n);
    for t in arrivals(g, sec, |_| 1.9) {
        let mut x = zeros(0.4);
        let a = g.r(0.35, 1.0);
        if g.chance(0.45) {
            // Into a puddle.
            tick(&mut x, g, 0.0, 1500.0, 0.008, 0.25 * a);
            bubble(&mut x, g.r(0.010, 0.030), g.r(1.7, 3.6), g.r(0.08, 0.3), a);
        } else {
            // Onto the litter.
            thud(&mut x, g, 0.0, g.r(150.0, 230.0), 0.06, 0.6 * a);
            tick(&mut x, g, 0.0, 1300.0, 0.02, 0.5 * a);
        }
        drop(&mut drips, t, &x, g.r(-0.8, 0.8), 1.0);
    }
    let w = far(&drips, "rain");
    drips.mix(&w, 0.5);
    layer(&mut out, drips, -34.5);
    out
}

/// A trickle between two stones.
pub fn water(g: &Rng) -> Stereo {
    let sec = 32.0;
    let n = ns(sec);
    let mut s = Stereo::new(n);
    let flow = tide(n, g, 2, 60);
    let slow = tide(n, g, 1, 6);
    let mut x = zeros(sec + 0.3);
    let e = |t: f64| 0.35 + 0.9 * flow[ns(t) % n] as f64 * (0.5 + 0.5 * slow[ns(t) % n] as f64);
    bubbles(&mut x, g, 0.0, sec, (0.55, 2.6), |t| 85.0 * e(t), |t| 0.8 * e(t));
    // Now and then the stream swallows a larger mouthful.
    for t in arrivals(g, sec, |_| 1.3) {
        let r = g.r(2.4, 5.0);
        for k in 0..2 + g.i(4) {
            bubble(&mut x, t + k as f64 * g.r(0.03, 0.055), r * g.jit(0.12), g.r(0.05, 0.35), g.r(0.25, 0.7));
        }
    }
    wrap(&mut x, n);
    let mut hiss = band(n, g, 500.0, 3200.0);
    for i in 0..n {
        hiss[i] *= 0.5 + 0.5 * flow[i];
    }
    let level = |x: &mut Buf, to: f64| {
        let k = db(to - loudness(&[x]).i);
        scale(x, k);
    };
    level(&mut x, -28.0);
    level(&mut hiss, -39.0);
    add(&mut s.l, 0, &x, 1.0);
    add(&mut s.l, 0, &hiss, 1.0);
    s.r = s.l.clone();
    s
}

/// A kiln: breath in a clay belly, embers, a twig letting go.
pub fn fire(g: &Rng) -> Stereo {
    let sec = 32.0;
    let n = ns(sec);
    let mut s = Stereo::new(n);
    let (flutter, slow) = (tide(n, g, 60, 240), tide(n, g, 1, 14));
    let mut roar = noise(n, g);
    Biquad::hp(45.0, 0.7).on_loop(&mut roar);
    Biquad::lp(240.0, 0.6).on_loop(&mut roar);
    let mut belly = roar.clone();
    Biquad::bp(172.0, 3.0).on_loop(&mut belly);
    let mut hiss = band(n, g, 900.0, 5200.0);
    for i in 0..n {
        let a = 0.4 + 0.35 * flutter[i] + 0.45 * slow[i];
        roar[i] = (roar[i] + 1.4 * belly[i]) * a;
        hiss[i] *= 0.3 + 0.7 * slow[i] * flutter[i];
    }
    // Crackle comes in flurries.
    let mut x = zeros(sec + 0.3);
    let busy = tide(n, g, 5, 50);
    for t in arrivals(g, sec, |t| 2.0 + 34.0 * (busy[ns(t) % n] as f64).powf(3.0)) {
        let a = 0.05 + 0.95 * g.f().powf(4.5);
        let f = g.lr(1100.0, 5200.0) * lerp(1.2, 0.6, a);
        strike(&mut x, t, &[M(f, g.r(0.002, 0.007), 1.0), M(f * 1.7, 0.003, 0.6), M(f * 0.42, 0.012, 0.35)], 0.00006, a);
        tick(&mut x, g, t, 2500.0, 0.004, a * 0.6);
        if a > 0.45 {
            strike(&mut x, t + 0.001, &twig(g, g.r(500.0, 900.0), 0.03), 0.0002, a * 0.5);
        }
    }
    wrap(&mut x, n);
    let level = |x: &mut Buf, to: f64| {
        let k = db(to - loudness(&[x]).i);
        scale(x, k);
    };
    level(&mut x, -30.0);
    limit(&mut [&mut x], db(-10.0), 0.02);
    level(&mut roar, -34.0);
    level(&mut hiss, -38.0);
    for y in [&x, &roar, &hiss] {
        add(&mut s.l, 0, y, 1.0);
    }
    s.r = s.l.clone();
    s
}
