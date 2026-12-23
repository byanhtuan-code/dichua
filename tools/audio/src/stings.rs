//! Effects with a tune in them. They share the family of notes of the music, so
//! that none of them is ever out of key with what is playing.

use crate::dsp::*;
use crate::inst::*;
use crate::kit::*;
use crate::music;
use crate::pieces;
use crate::space::{Space, HOLLOW};
use std::sync::OnceLock;

fn n(t: f64, d: f64, p: f64, v: f64) -> Ev {
    Ev { t, d, p, v, fl: 0, g: 1.0 }
}
fn mono(s: &Stereo) -> Buf {
    s.l.iter().zip(&s.r).map(|(a, b)| 0.5 * (a + b)).collect()
}
/// Adds the music's room, `wet` dB under the sound.
fn hall(x: Buf, wet: f64) -> Buf {
    static ROOM: OnceLock<Space> = OnceLock::new();
    let mut send = x.clone();
    Biquad::hp(160.0, 0.6).on(&mut send);
    let mut y = ROOM.get_or_init(|| Space::new(&HOLLOW, "stings")).mono(&send);
    // One path carries half the energy.
    scale(&mut y, db(wet + 3.0));
    add(&mut y, 0, &x, 1.0);
    y
}
/// Level of a layer: its loudest 400 ms, in LUFS.
fn at(mut x: Buf, lufs: f64) -> Buf {
    let k = db(lufs - loudness(&[&x]).m);
    scale(&mut x, k);
    x
}
fn cutoff(mut x: Buf, sec: f64, out: f64) -> Buf {
    x.truncate(ns(sec));
    fade(&mut x, 0.0, out);
    finish(x, 60.0)
}

/// Royal jelly: three rims begin to sing, something warm bubbles, light falls.
pub fn mend(i: usize, g: &Rng) -> Buf {
    let p = [[74.0, 81.0, 88.0], [79.0, 74.0, 86.0]][i];
    let len = ns(1.9);
    let mut x = at(mono(&glass(&[n(0.0, 0.5, p[0], 0.8), n(0.13, 0.5, p[1], 0.7), n(0.27, 0.5, p[2], 0.55)], len, g)), -24.0);
    let mut warm = zeros(1.9);
    bubbles(&mut warm, g, 0.02, 0.6, (2.2, 5.0), |t| 26.0 * (1.0 - t / 0.6), |_| 0.5);
    let body = [M(310.0, 0.03, 1.0), M(620.0, 0.02, 0.5), M(940.0, 0.014, 0.3)];
    stridulate(&mut warm, g, &body, &File { rough: 0.2, jitter: 0.03, hiss: 0.02, contact: 0.0003 }, &[syl(0.0, 0.42, [46.0, 62.0, 74.0], 0.25)]);
    add(&mut x, 0, &at(warm, -30.0), 1.0);
    let light: Vec<Ev> = (0..6).map(|k| n(0.10 + 0.085 * k as f64 * g.jit(0.12), 0.3, p[k % 3] + if k < 3 { 0.0 } else { 12.0 }, g.r(0.25, 0.5))).collect();
    add(&mut x, 0, &at(mono(&bars(Bars::Quartz, &light, len, g)), -29.0), 1.0);
    cutoff(hall(x, -7.0), 1.75, 0.5)
}

/// The lantern's lure: pairs of tones that open and close like an eye, a third
/// apart and never quite in tune.
pub fn sway(i: usize, g: &Rng) -> Buf {
    let len = 2.3;
    let mut x = zeros(len);
    let (a, b) = [(74.0, 77.0), (72.0, 76.0)][i];
    let blink = [(0.0, 0.55), (0.52, 0.55), (1.02, 0.95)];
    for (v, p) in [a, b, a + 12.0, b - 12.0].iter().enumerate() {
        let gain = [1.0, 0.8, 0.22, 0.5][v];
        let (mut ph, mut ph2, mut wob) = (g.f(), g.f(), Drift::new(5.0, g));
        for (k, y) in x.iter_mut().enumerate() {
            let t = k as f64 / SR;
            let mut e = 0.0;
            for (t0, d) in blink {
                let u = (t - t0 - 0.03 * v as f64) / d;
                if (0.0..1.0).contains(&u) {
                    e += (PI * u.powf(0.6)).sin().powi(2);
                }
            }
            // Each time it opens the pitch leans upward.
            let f = hz(p + 0.35 * e + 1.6 * smooth((t - 1.0) / 0.9) * if v % 2 == 0 { 1.0 } else { 0.6 }) * cents(7.0 * wob.next());
            ph += f / SR;
            ph2 += f * 1.0065 / SR;
            let s = (TAU * ph).sin() + 0.7 * (TAU * ph2).sin() + 0.16 * (TAU * 2.0 * ph).sin() + 0.10 * (TAU * 3.0 * ph2).sin();
            *y += (s * e * gain * 0.2) as f32;
        }
    }
    let mut whisper = zeros(len);
    for (t0, d) in blink {
        air(&mut whisper, g, t0, &sweep(&[(0.0, 900.0), (d * 0.6, 2300.0), (d, 1500.0)]), 3.0, &curve(&[(0.0, 0.0), (d * 0.4, 1.0), (d, 0.0)]));
    }
    let mut x = at(x, -23.0);
    add(&mut x, 0, &at(whisper, -34.0), 1.0);
    cutoff(hall(x, -4.0), 2.6, 0.6)
}

/// And then it follows: D, A, D.
pub fn swayed(_: usize, g: &Rng) -> Buf {
    let len = ns(1.9);
    let ev = [n(0.0, 0.4, 74.0, 0.7), n(0.15, 0.4, 81.0, 0.7), n(0.30, 0.6, 86.0, 0.8)];
    let mut x = at(mono(&glass(&ev.map(|e| Ev { t: (e.t - 0.03).max(0.0), ..e }), len, g)), -24.0);
    let mut k = ev.to_vec();
    k.push(n(0.31, 0.5, 78.0, 0.5));
    add(&mut x, 0, &at(mono(&KANTELE.play(&k, len, g)), -21.0), 1.0);
    let mut v = zeros(1.9);
    let body = [M(1250.0, 0.012, 1.0), M(2100.0, 0.009, 0.7), M(3300.0, 0.006, 0.4)];
    stridulate(&mut v, g, &body, &File { rough: 0.2, jitter: 0.02, hiss: 0.05, contact: 0.0001 }, &[syl(0.42, 0.10, [240.0, 330.0, 420.0], 0.5), syl(0.56, 0.16, [280.0, 440.0, 560.0], 0.6)]);
    add(&mut x, 0, &at(v, -27.0), 1.0);
    cutoff(hall(x, -7.0), 1.5, 0.45)
}

/// The last clod patted flat, and a fourth and a fifth to say so.
pub fn built(_: usize, g: &Rng) -> Buf {
    let mut x = zeros(1.6);
    for (t, a) in [(0.0, 1.0), (0.115, 0.7)] {
        thud(&mut x, g, t, 118.0, 0.10, 0.6 * a);
        Grains { f: (900.0, 4200.0), t60: (0.003, 0.010), tail: 2.0 }.pour(&mut x, g, t, 0.07, |t| 1500.0 * (1.0 - t / 0.07), |_| 0.35 * a);
    }
    let mut x = at(x, -21.0);
    let bar = [n(0.17, 0.3, 62.0, 0.7), n(0.30, 0.3, 67.0, 0.7), n(0.43, 0.6, 69.0, 0.85)];
    add(&mut x, 0, &at(mono(&bars(Bars::Marimba, &bar, ns(1.6), g)), -17.5), 1.0);
    add(&mut x, 0, &at(mono(&bars(Bars::Quartz, &[n(0.44, 0.4, 81.0, 0.5), n(0.52, 0.4, 86.0, 0.4)], ns(1.6), g)), -27.0), 1.0);
    cutoff(hall(x, -9.0), 1.25, 0.4)
}

/// Two knocks on something hollow and a grumble: no.
pub fn error(_: usize, g: &Rng) -> Buf {
    let ev = [n(0.0, 0.1, 57.0, 0.6), n(0.115, 0.1, 53.0, 0.6)];
    let mut x = at(mono(&bars(Bars::Husk, &ev, ns(0.5), g)), -20.0);
    let mut v = zeros(0.5);
    let body = [M(520.0, 0.014, 1.0), M(1100.0, 0.010, 0.6), M(1900.0, 0.006, 0.3)];
    stridulate(&mut v, g, &body, &File { rough: 0.4, jitter: 0.04, hiss: 0.06, contact: 0.0002 }, &[syl(0.0, 0.09, [150.0, 130.0, 110.0], 0.6), syl(0.115, 0.14, [130.0, 105.0, 80.0], 0.6)]);
    add(&mut x, 0, &at(v, -23.0), 1.0);
    shape(&mut x, |t| (1.0 - smooth((t - 0.24) / 0.12)).max(0.0));
    cutoff(litter(x, -16.0, g), 0.36, 0.08)
}

/// Husks up a fourth, and a newcomer's chirp.
pub fn train_done(_: usize, g: &Rng) -> Buf {
    let len = ns(1.1);
    let mut x = at(mono(&bars(Bars::Marimba, &[n(0.0, 0.2, 69.0, 0.65), n(0.13, 0.4, 74.0, 0.8)], len, g)), -19.0);
    add(&mut x, 0, &at(mono(&bars(Bars::Husk, &[n(0.0, 0.2, 69.0, 0.6), n(0.13, 0.4, 74.0, 0.7)], len, g)), -22.0), 1.0);
    let mut v = zeros(1.1);
    let body = [M(1450.0, 0.012, 1.0), M(2500.0, 0.009, 0.8), M(3900.0, 0.006, 0.4)];
    stridulate(&mut v, g, &body, &File { rough: 0.25, jitter: 0.02, hiss: 0.06, contact: 0.00009 }, &[syl(0.24, 0.07, [260.0, 340.0, 380.0], 0.6), syl(0.34, 0.12, [300.0, 460.0, 520.0], 0.7)]);
    add(&mut x, 0, &at(v, -23.0), 1.0);
    cutoff(hall(x, -10.0), 0.85, 0.3)
}

/// Three wires, open strings of the world: D, A, E.
pub fn research_done(_: usize, g: &Rng) -> Buf {
    let len = ns(2.4);
    let ev = [n(0.0, 0.5, 74.0, 0.75), n(0.14, 0.5, 81.0, 0.7), n(0.28, 1.0, 88.0, 0.75), n(0.29, 1.0, 62.0, 0.5), n(0.30, 1.0, 69.0, 0.45)];
    let mut x = at(mono(&KANTELE.play(&ev, len, g)), -18.0);
    add(&mut x, 0, &at(mono(&glass(&[n(0.10, 0.8, 81.0, 0.8), n(0.25, 0.8, 88.0, 0.7)], len, g)), -25.0), 1.0);
    add(&mut x, 0, &at(mono(&bars(Bars::Quartz, &[n(0.28, 0.5, 88.0, 0.6), n(0.44, 0.5, 93.0, 0.4)], len, g)), -27.0), 1.0);
    cutoff(hall(x, -7.0), 1.9, 0.6)
}

/// Advancing an age. The old shell strains, creaks and splits; what stands up
/// in it is a chord of D, with the cell climbing out on top.
pub fn moult(_: usize, g: &Rng) -> Buf {
    let (split, total) = (1.18, 5.2);
    let len = ns(total);
    let mut x = zeros(total);
    // Rustling that thickens until it gives.
    let grow = |t: f64| (t / split).clamp(0.0, 1.0).powf(1.8);
    let after = |t: f64| if t < split { 1.0 } else { (-(t - split) * 5.0).exp() };
    Grains { f: (1500.0, 7000.0), t60: (0.003, 0.012), tail: 3.0 }.pour(&mut x, g, 0.0, 2.0, |t| (60.0 + 1500.0 * grow(t)) * after(t), |t| (0.10 + 0.35 * grow(t)) * after(t).sqrt());
    for t in arrivals(g, split, |t| 5.0 + 34.0 * grow(t)) {
        let s = shell(g, g.lr(700.0, 2100.0), 8, 0.03);
        strike(&mut x, t, &s, 0.0002, (0.10 + 0.5 * grow(t)) * g.r(0.4, 1.0));
    }
    let hide = [M(380.0, 0.05, 1.0), M(690.0, 0.035, 0.7), M(1180.0, 0.02, 0.5), M(2050.0, 0.012, 0.3)];
    stridulate(&mut x, g, &hide, &File { rough: 0.7, jitter: 0.10, hiss: 0.10, contact: 0.0002 }, &[Syl { open: (0.8, 1.5), ..syl(0.35, 0.80, [28.0, 60.0, 150.0], 0.5) }]);
    for (k, f) in [520.0, 760.0, 1240.0].iter().enumerate() {
        strike(&mut x, split + 0.012 * k as f64, &shell(g, *f, 11, 0.06), 0.00015, 1.5);
    }
    let mut x = at(x, -20.0);
    let c = split + 0.02;
    // Viols and wings: D A D F# A, then the ninth.
    let chord = |v: f64| [50.0, 57.0, 62.0, 66.0, 69.0].map(|p| n(c - 0.10, 2.1, p, v));
    for (p, size) in [(38.0, 1.0), (50.0, 1.1), (57.0, 1.3), (62.0, 1.5), (66.0, 1.6)] {
        let mut line = [n(c - 0.06, 2.3, p, 0.85)];
        even(&mut line, |e, n, g| viols(e, 2, size, n, g));
        add(&mut x, 0, &at(mono(&viols(&line, 2, size, len, g)), -25.5), 1.0);
    }
    let mut sung = chord(0.8).to_vec();
    sung.push(n(c + 0.75, 1.3, 64.0, 0.6));
    even(&mut sung, |e, n, g| choir(e, &curve(&[(0.0, 1.5)]), n, g));
    add(&mut x, 0, &at(mono(&choir(&sung, &curve(&[(c, 0.4), (c + 0.9, 1.9), (c + 2.0, 1.0)]), len, g)), -20.0), 1.0);
    // The cell, one more time a little further up.
    let step = [(0.0, 62.0, 0.7), (0.25, 67.0, 0.7), (0.375, 69.0, 0.8), (0.75, 74.0, 0.85), (1.0, 76.0, 0.7), (1.125, 78.0, 0.8), (1.5, 81.0, 0.9)];
    let ev: Vec<Ev> = step.iter().map(|(t, p, v)| n(c + 0.10 + t, 0.6, p + 0.0, *v)).collect();
    add(&mut x, 0, &at(mono(&KANTELE.play(&ev, len, g)), -20.5), 1.0);
    let hi: Vec<Ev> = step.iter().skip(3).map(|(t, p, v)| n(c + 0.10 + t, 0.6, *p, v * 0.8)).collect();
    add(&mut x, 0, &at(mono(&bars(Bars::Quartz, &hi, len, g)), -27.0), 1.0);
    let hit = |t: f64, c: char, v: f64| n(t, 0.5, c as u32 as f64, v);
    let mut roll: Vec<Ev> = (0..9).map(|k| hit(0.42 + 0.085 * k as f64, 'k', 0.18 + 0.07 * k as f64)).collect();
    roll.extend([hit(c, 'B', 1.0), hit(c, 'S', 0.7), hit(c + 0.75, 'B', 0.6), hit(c + 1.5, 'B', 0.7)]);
    add(&mut x, 0, &at(mono(&drums(&roll, len, g)), -19.5), 1.0);
    cutoff(hall(x, -5.5), 4.6, 1.1)
}

/// An acorn cup on a thread, struck with a thorn: the call to the gates.
pub fn bell(_: usize, g: &Rng) -> Buf {
    let mut x = zeros(3.4);
    let f = hz(74.0);
    for (t, a) in [(0.0, 1.0), (0.42, 0.85)] {
        // Hum, prime, tierce, quint, nominal and what lies above.
        for (r, t60, m) in [(0.5, 2.6, 0.45), (1.0, 2.0, 0.8), (1.19, 1.5, 0.55), (1.5, 1.1, 0.25), (2.0, 1.3, 1.0), (2.51, 0.7, 0.35), (3.01, 0.6, 0.45), (4.12, 0.4, 0.35), (5.4, 0.26, 0.28), (6.8, 0.17, 0.2), (8.4, 0.11, 0.15)] {
            // Not quite round, so every mode is two.
            for (d, k) in [(0.9985, 0.55), (1.0015, 0.45)] {
                ring(&mut x, t, M(f * r * d, t60 * g.jit(0.04), m * k * g.r(0.85, 1.1)), a, 0.0006, 0.0, 1.0);
            }
        }
        strike(&mut x, t, &twig(g, 940.0, 0.02), 0.0002, a * 0.6);
        tick(&mut x, g, t, 2600.0, 0.008, a * 0.3);
    }
    cutoff(hall(x, -9.0), 2.5, 0.9)
}

/// Two taps on a stem.
pub fn chat(_: usize, g: &Rng) -> Buf {
    let mut x = zeros(0.4);
    for (t, f, a) in [(0.0, 640.0, 0.8), (0.085, 860.0, 1.0)] {
        strike(&mut x, t, &twig(g, f, 0.045), 0.00035, a);
        strike(&mut x, t, &[M(f * 0.5, 0.05, 0.6)], 0.0008, a);
    }
    finish(litter(x, -14.0, g), 150.0)
}

/// A Heart of amber taken: something very large and very old hums once.
pub fn heart(_: usize, g: &Rng) -> Buf {
    let len = ns(3.4);
    let mut low = zeros(3.4);
    for (p, a, d) in [(38.0, 1.0, 2.2), (45.0, 0.6, 1.9), (50.0, 0.5, 1.7), (57.0, 0.25, 1.4)] {
        for det in [-4.0, 4.0] {
            ring(&mut low, 0.0, M(hz(p) * cents(det), d, a * 0.5), 1.0, 0.09, 0.0, 1.0);
        }
    }
    let mut x = at(low, -20.0);
    let ev = [n(0.0, 0.5, 62.0, 0.7), n(0.24, 0.5, 67.0, 0.7), n(0.40, 1.4, 69.0, 0.85), n(0.80, 1.4, 74.0, 0.7), n(0.81, 1.4, 50.0, 0.6)];
    add(&mut x, 0, &at(mono(&HARP.play(&ev, len, g)), -18.5), 1.0);
    let hi: Vec<Ev> = ev[..4].iter().map(|e| Ev { t: (e.t - 0.04).max(0.0), p: e.p + 12.0, d: if e.t > 0.3 { 1.0 } else { 0.3 }, ..*e }).collect();
    add(&mut x, 0, &at(mono(&glass(&hi, len, g)), -22.0), 1.0);
    add(&mut x, 0, &at(mono(&bars(Bars::Quartz, &[n(0.82, 0.5, 86.0, 0.6), n(0.98, 0.5, 93.0, 0.4)], len, g)), -28.0), 1.0);
    cutoff(hall(x, -5.0), 2.7, 0.9)
}

pub fn victory(_: usize, _: &Rng) -> Buf {
    let x = mono(&music::render(&pieces::victory(), false).0);
    cutoff(x, 11.6, 2.0)
}
pub fn defeat(_: usize, _: &Rng) -> Buf {
    let x = mono(&music::render(&pieces::defeat(), false).0);
    cutoff(x, 11.6, 2.2)
}

/// A drop falls into still water.
pub fn ping(_: usize, g: &Rng) -> Buf {
    let mut x = zeros(1.3);
    bubble(&mut x, 0.0, 3.4, 0.10, 0.9);
    bubble(&mut x, 0.055, 2.3, 0.16, 0.6);
    let mut x = at(x, -24.0);
    add(&mut x, 0, &at(mono(&bars(Bars::Quartz, &[n(0.0, 0.5, 81.0, 0.8), n(0.10, 0.5, 86.0, 0.7)], ns(1.3), g)), -19.0), 1.0);
    cutoff(hall(x, -8.0), 1.1, 0.45)
}

/// One tock.
pub fn countdown(_: usize, g: &Rng) -> Buf {
    let mut x = zeros(0.4);
    strike(&mut x, 0.0, &twig(g, 587.0, 0.06), 0.0003, 1.0);
    ring(&mut x, 0.0, M(293.7, 0.09, 0.7), 1.0, 0.001, 0.03, 0.01);
    finish(litter(x, -13.0, g), 120.0)
}
