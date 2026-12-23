//! The effects. Every function takes the number of the variation and a random
//! stream, and returns a mono buffer; levels are evened out afterwards.
//!
//! The microphone sits among the insects: a Forager is as close as a dog would
//! be to us, a Stag Knight as big as a horse. So everything sounds an octave or
//! two below what a naturalist would record.

use crate::dsp::*;
use crate::kit::*;
use crate::space::{Space, FOREST};

type R<'a> = &'a Rng;

// ------------------------------------------------------------ unit replies

/// Rates, start and length of the strokes, one row per variation.
type Song = &'static [(f64, f64, f64, f64, f64, f64)];
fn sing(song: Song) -> Vec<Syl> {
    // The body opens as the pitch goes up and closes as it comes down, which is
    // most of what makes a buzz sound like a question or an answer.
    song.iter()
        .map(|s| {
            let up = (s.4 / s.2).ln().clamp(-0.6, 0.6);
            Syl { open: (1.0 - 0.18 * up, 1.0 + 0.32 * up), ..syl(s.0, s.1, [s.2, s.3, s.4], s.5) }
        })
        .collect()
}

const SMALL: [M; 5] = [M(870.0, 0.017, 0.5), M(1460.0, 0.014, 1.0), M(2320.0, 0.010, 0.85), M(3650.0, 0.007, 0.45), M(5400.0, 0.005, 0.22)];
const SOLDIER: [M; 6] =
    [M(400.0, 0.030, 0.7), M(660.0, 0.024, 1.0), M(1130.0, 0.017, 0.9), M(1880.0, 0.012, 0.6), M(3050.0, 0.008, 0.35), M(4700.0, 0.005, 0.15)];
const GLAND: [M; 5] = [M(620.0, 0.020, 0.4), M(1180.0, 0.018, 0.8), M(2050.0, 0.016, 1.0), M(3150.0, 0.011, 0.6), M(5100.0, 0.006, 0.25)];
const ELYTRA: [M; 6] =
    [M(185.0, 0.065, 1.0), M(320.0, 0.052, 0.95), M(540.0, 0.036, 0.8), M(930.0, 0.022, 0.6), M(1650.0, 0.014, 0.4), M(2900.0, 0.008, 0.2)];
const HULK: [M; 6] =
    [M(105.0, 0.11, 1.0), M(178.0, 0.085, 1.0), M(315.0, 0.06, 0.8), M(590.0, 0.038, 0.55), M(1120.0, 0.02, 0.35), M(2100.0, 0.011, 0.18)];
const LEAF: [M; 5] = [M(140.0, 0.05, 1.0), M(290.0, 0.035, 0.8), M(610.0, 0.018, 0.6), M(1300.0, 0.009, 0.4), M(2700.0, 0.005, 0.25)];

/// A soldier closing her mandibles, not in anger.
fn clack(o: &mut Buf, g: R, t: f64, f: f64, amp: f64) {
    let (a, b) = (shell(g, f, 7, 0.032), shell(g, f * 0.83, 7, 0.036));
    strike(o, t, &a, 0.00014, amp);
    strike(o, t + g.r(0.011, 0.017), &b, 0.00016, amp * 0.8);
    tick(o, g, t, 2400.0, 0.005, amp * 0.3);
    ring(o, t, M(f * 0.3, 0.03, 0.5), amp, 0.001, 0.2, 0.01);
}

pub fn sel_worker(i: usize, g: R) -> Buf {
    const S: [Song; 4] = [
        &[(0.0, 0.065, 430.0, 540.0, 500.0, 0.75), (0.092, 0.11, 540.0, 720.0, 850.0, 1.0)],
        &[(0.0, 0.045, 640.0, 710.0, 620.0, 0.8), (0.078, 0.05, 690.0, 770.0, 700.0, 0.85), (0.155, 0.09, 740.0, 910.0, 1010.0, 1.0)],
        &[(0.0, 0.16, 390.0, 620.0, 880.0, 1.0)],
        &[(0.0, 0.07, 620.0, 540.0, 480.0, 0.85), (0.108, 0.105, 560.0, 760.0, 920.0, 1.0)],
    ];
    let mut o = zeros(0.45);
    stridulate(&mut o, g, &SMALL, &File { rough: 0.24, jitter: 0.012, hiss: 0.08, contact: 0.00005 }, &sing(S[i]));
    let p = peak(&o);
    feet(&mut o, g, 0.245, 2, 0.05, p * 0.22);
    finish(litter(o, -15.0, g), 230.0)
}
pub fn ack_worker(i: usize, g: R) -> Buf {
    const S: [Song; 4] = [
        &[(0.0, 0.05, 780.0, 830.0, 760.0, 0.9), (0.074, 0.085, 660.0, 610.0, 520.0, 1.0)],
        &[(0.0, 0.12, 520.0, 780.0, 600.0, 1.0)],
        &[(0.0, 0.04, 700.0, 760.0, 720.0, 0.8), (0.062, 0.04, 700.0, 760.0, 720.0, 0.85), (0.124, 0.095, 840.0, 740.0, 560.0, 1.0)],
        &[(0.0, 0.075, 480.0, 600.0, 640.0, 0.9), (0.098, 0.075, 640.0, 610.0, 500.0, 1.0)],
    ];
    let mut o = zeros(0.62);
    stridulate(&mut o, g, &SMALL, &File { rough: 0.24, jitter: 0.012, hiss: 0.08, contact: 0.00005 }, &sing(S[i]));
    let p = peak(&o);
    feet(&mut o, g, 0.19 + 0.02 * i as f64, 5, 0.048, p * 0.34);
    finish(litter(o, -15.0, g), 230.0)
}
pub fn sel_infantry(i: usize, g: R) -> Buf {
    const S: [Song; 3] = [
        &[(0.055, 0.15, 185.0, 265.0, 235.0, 1.0)],
        &[(0.0, 0.09, 225.0, 245.0, 205.0, 0.8), (0.128, 0.13, 215.0, 300.0, 335.0, 1.0)],
        &[(0.0, 0.18, 165.0, 245.0, 290.0, 1.0)],
    ];
    let mut o = zeros(0.5);
    stridulate(&mut o, g, &SOLDIER, &File { rough: 0.35, jitter: 0.015, hiss: 0.08, contact: 0.00007 }, &sing(S[i]));
    let p = peak(&o);
    clack(&mut o, g, [0.0, 0.105, 0.195][i], [960.0, 880.0, 1040.0][i], p * 0.55);
    finish(litter(o, -15.0, g), 100.0)
}
pub fn ack_infantry(i: usize, g: R) -> Buf {
    const S: [Song; 4] = [
        &[(0.0, 0.075, 300.0, 330.0, 290.0, 0.9), (0.098, 0.12, 260.0, 235.0, 185.0, 1.0)],
        &[(0.045, 0.16, 200.0, 290.0, 215.0, 1.0)],
        &[(0.0, 0.06, 240.0, 270.0, 250.0, 0.85), (0.082, 0.06, 240.0, 270.0, 250.0, 0.9), (0.164, 0.12, 300.0, 265.0, 200.0, 1.0)],
        &[(0.0, 0.20, 310.0, 255.0, 195.0, 1.0)],
    ];
    let mut o = zeros(0.6);
    stridulate(&mut o, g, &SOLDIER, &File { rough: 0.35, jitter: 0.015, hiss: 0.08, contact: 0.00007 }, &sing(S[i]));
    let p = peak(&o);
    clack(&mut o, g, [0.225, 0.0, 0.295, 0.215][i], [900.0, 1010.0, 940.0, 860.0][i], p * 0.65);
    finish(litter(o, -15.0, g), 100.0)
}
/// Spitters and Nasutes: a wet, hurried trill with a gland at the end of it.
fn ranged(i: usize, g: R, up: bool) -> Buf {
    let n = [5, 4, 6][i];
    let gap = [0.034, 0.040, 0.030][i];
    let song: Vec<Syl> = (0..n)
        .map(|k| {
            let x = k as f64 / (n - 1) as f64;
            let base = if up { 840.0 * (1.0 + 0.42 * x * x) } else { 1120.0 * (1.0 - 0.30 * x) };
            let base = base * [1.0, 0.9, 1.08][i];
            Syl { open: (0.92 + 0.14 * x, 1.0 + 0.14 * x), ..syl(k as f64 * gap, gap * 0.72, [base * 0.94, base * 1.05, base], lerp(0.6, 1.0, x)) }
        })
        .collect();
    let mut o = zeros(0.55);
    stridulate(&mut o, g, &GLAND, &File { rough: 0.25, jitter: 0.015, hiss: 0.16, contact: 0.00005 }, &song);
    let p = peak(&o);
    let at = if up { 0.0 } else { n as f64 * gap + 0.012 };
    // The gland: a pip of fluid and a short hiss.
    let at = if up { at + n as f64 * gap + 0.006 } else { at };
    bubble(&mut o, at, 1.7, 0.3, p * 0.4);
    bubble(&mut o, at + 0.021, 1.25, 0.3, p * 0.3);
    air(&mut o, g, at, &sweep(&[(0.0, 2600.0), (0.07, 4600.0)]), 0.9, &curve(&[(0.0, 0.0), (0.006, p * if up { 0.16 } else { 0.34 }), (0.085, 0.0)]).bend(2.5));
    finish(litter(o, -15.0, g), 150.0)
}
pub fn sel_ranged(i: usize, g: R) -> Buf {
    ranged(i, g, true)
}
pub fn ack_ranged(i: usize, g: R) -> Buf {
    ranged(i, g, false)
}
/// Wing cases opened a crack and dropped again.
fn elytra(o: &mut Buf, g: R, t: f64, f: f64, amp: f64) {
    let a = shell(g, f, 8, 0.075);
    strike(o, t, &a, 0.0004, amp);
    ring(o, t, M(f * 0.52, 0.07, 0.8), amp, 0.002, 0.25, 0.012);
    tick(o, g, t, 1800.0, 0.006, amp * 0.2);
}
pub fn sel_beetle(i: usize, g: R) -> Buf {
    const S: [Song; 3] = [
        &[(0.0, 0.24, 72.0, 104.0, 122.0, 1.0)],
        &[(0.0, 0.12, 92.0, 104.0, 88.0, 0.8), (0.165, 0.18, 84.0, 122.0, 138.0, 1.0)],
        &[(0.0, 0.28, 66.0, 84.0, 118.0, 1.0)],
    ];
    let mut o = zeros(0.65);
    stridulate(&mut o, g, &ELYTRA, &File { rough: 0.55, jitter: 0.03, hiss: 0.06, contact: 0.00012 }, &sing(S[i]));
    let p = peak(&o);
    elytra(&mut o, g, [0.262, 0.0, 0.30][i], [310.0, 285.0, 335.0][i], p * 0.5);
    finish(litter(o, -16.0, g), 70.0)
}
pub fn ack_beetle(i: usize, g: R) -> Buf {
    const S: [Song; 3] = [
        &[(0.0, 0.13, 132.0, 140.0, 118.0, 0.9), (0.165, 0.17, 112.0, 98.0, 72.0, 1.0)],
        &[(0.05, 0.27, 96.0, 134.0, 84.0, 1.0)],
        &[(0.0, 0.22, 138.0, 108.0, 78.0, 1.0)],
    ];
    let mut o = zeros(0.75);
    stridulate(&mut o, g, &ELYTRA, &File { rough: 0.55, jitter: 0.03, hiss: 0.06, contact: 0.00012 }, &sing(S[i]));
    let p = peak(&o);
    elytra(&mut o, g, [0.35, 0.0, 0.235][i], [300.0, 330.0, 275.0][i], p * 0.6);
    // Hind wings flick out and are folded away.
    let t = [0.36, 0.34, 0.25][i];
    puffs(&mut o, g, t, &sweep(&[(0.0, 700.0), (0.16, 1300.0)]), 0.8, &curve(&[(0.0, 0.0), (0.02, p * 0.42), (0.17, 0.0)]), &sweep(&[(0.0, 38.0), (0.17, 52.0)]), 0.8);
    finish(litter(o, -16.0, g), 70.0)
}
pub fn sel_siege(i: usize, g: R) -> Buf {
    const S: [Song; 2] = [&[(0.0, 0.42, 30.0, 44.0, 56.0, 1.0)], &[(0.0, 0.2, 46.0, 50.0, 40.0, 0.85), (0.26, 0.3, 38.0, 54.0, 64.0, 1.0)]];
    let mut o = zeros(0.95);
    stridulate(&mut o, g, &HULK, &File { rough: 0.5, jitter: 0.04, hiss: 0.03, contact: 0.0002 }, &sing(S[i]));
    let p = peak(&o);
    let t = [0.45, 0.58][i];
    thud(&mut o, g, t, 82.0, 0.16, p * 0.7);
    Grains { f: (300.0, 2200.0), t60: (0.003, 0.011), tail: 3.0 }.pour(&mut o, g, t, 0.16, |_| 260.0, |t| p * 0.5 * (1.0 - t / 0.17));
    finish(litter(o, -17.0, g), 45.0)
}
pub fn ack_siege(i: usize, g: R) -> Buf {
    const S: [Song; 2] = [&[(0.0, 0.22, 62.0, 66.0, 52.0, 0.9), (0.27, 0.32, 52.0, 44.0, 30.0, 1.0)], &[(0.0, 0.5, 42.0, 62.0, 34.0, 1.0)]];
    let mut o = zeros(1.05);
    stridulate(&mut o, g, &HULK, &File { rough: 0.5, jitter: 0.04, hiss: 0.03, contact: 0.0002 }, &sing(S[i]));
    let p = peak(&o);
    for (k, t) in [[0.60, 0.76], [0.52, 0.70]][i].iter().enumerate() {
        thud(&mut o, g, *t, 78.0 + 9.0 * k as f64, 0.13, p * (0.75 - 0.2 * k as f64));
        Grains { f: (300.0, 2200.0), t60: (0.003, 0.011), tail: 3.0 }.pour(&mut o, g, *t, 0.12, |_| 240.0, |t| p * 0.4 * (1.0 - t / 0.13));
    }
    finish(litter(o, -17.0, g), 45.0)
}
/// Luminaries: the purest singers of the litter, with a lantern humming behind.
fn priest(g: R, notes: &[(f64, f64, usize)], dur: f64) -> Buf {
    let mut o = zeros(dur + 0.5);
    for (t, p, n) in notes {
        cricket(&mut o, g, *t, hz(*p), *n, 31.0, 0.024, 0.8);
        // The lantern swells with each phrase.
        let d = *n as f64 / 31.0;
        for (k, (r, a)) in [(0.5, 0.20), (1.0, 0.11), (1.498, 0.05)].iter().enumerate() {
            let f = hz(*p) * r * (1.0 + 0.0015 * k as f64);
            let mut am = Drift::new(9.0, g);
            let i0 = ns((*t - 0.02).max(0.0));
            let len = ns(d + 0.42);
            for i in 0..len {
                let x = i as f64 / SR;
                let e = smooth(x / 0.09) * (-(x - d).max(0.0) * 8.0).exp() * smooth((d + 0.42 - x) / 0.1);
                if i0 + i < o.len() {
                    o[i0 + i] += (a * e * (1.0 + 0.2 * am.next()) * (TAU * f * x).sin()) as f32;
                }
            }
        }
    }
    finish(litter(o, -11.0, g), 180.0)
}
pub fn sel_priest(i: usize, g: R) -> Buf {
    // D6 rising to A6; G6 to A6.
    let a: [&[(f64, f64, usize)]; 2] = [&[(0.0, 86.0, 5), (0.2, 93.0, 8)], &[(0.0, 91.0, 6), (0.235, 93.0, 8)]];
    priest(g, a[i], 0.5)
}
pub fn ack_priest(i: usize, g: R) -> Buf {
    let a: [&[(f64, f64, usize)]; 2] = [&[(0.0, 93.0, 5), (0.19, 91.0, 4), (0.35, 86.0, 7)], &[(0.0, 88.0, 5), (0.19, 91.0, 5), (0.38, 86.0, 7)]];
    priest(g, a[i], 0.62)
}
pub fn sel_hornet(i: usize, g: R) -> Buf {
    let mut o = zeros(0.7);
    let w = [
        Wings { f: sweep(&[(0.0, 104.0), (0.12, 128.0), (0.34, 156.0)]), a: curve(&[(0.0, 0.0), (0.03, 0.8), (0.24, 1.0), (0.36, 0.0)]), rasp: 1.0, air: 0.10 },
        Wings {
            f: sweep(&[(0.0, 138.0), (0.13, 128.0), (0.16, 120.0), (0.4, 164.0)]),
            a: curve(&[(0.0, 0.0), (0.02, 0.85), (0.10, 0.75), (0.135, 0.08), (0.165, 0.9), (0.3, 1.0), (0.42, 0.0)]),
            rasp: 1.0,
            air: 0.10,
        },
    ];
    wings(&mut o, g, 0.0, &w[i]);
    let p = peak(&o);
    clack(&mut o, g, [0.37, 0.435][i], 1240.0, p * 0.4);
    finish(litter(o, -17.0, g), 75.0)
}
pub fn ack_hornet(i: usize, g: R) -> Buf {
    let mut o = zeros(0.85);
    let w = [
        Wings {
            f: sweep(&[(0.0, 170.0), (0.09, 164.0), (0.13, 172.0), (0.5, 122.0)]),
            a: curve(&[(0.0, 0.0), (0.015, 1.0), (0.08, 0.8), (0.11, 0.07), (0.135, 1.0), (0.3, 0.85), (0.52, 0.0)]),
            rasp: 1.1,
            air: 0.12,
        },
        // Leaving: up in pitch, then away.
        Wings { f: sweep(&[(0.0, 118.0), (0.14, 176.0), (0.55, 148.0)]), a: curve(&[(0.0, 0.0), (0.05, 0.9), (0.18, 1.0), (0.58, 0.0)]).bend(1.0), rasp: 1.1, air: 0.14 },
    ];
    wings(&mut o, g, 0.0, &w[i]);
    finish(litter(o, -17.0, g), 75.0)
}
/// Mantises barely speak: joints, a dry rasp of folded wings, a hollow breath.
fn mantis(g: R, clicks: &[(f64, f64)], rasp: (f64, f64, [f64; 3]), breath: f64) -> Buf {
    let mut o = zeros(0.8);
    for (t, f) in clicks {
        let s = shell(g, *f, 6, 0.024);
        strike(&mut o, *t, &s, 0.00009, 0.8);
        ring(&mut o, *t, M(f * 0.27, 0.035, 0.6), 0.8, 0.0008, 0.1, 0.01);
        tick(&mut o, g, *t, 3200.0, 0.004, 0.3);
    }
    let body = [M(420.0, 0.02, 0.5), M(980.0, 0.012, 0.7), M(2100.0, 0.008, 1.0), M(3900.0, 0.005, 0.9), M(6200.0, 0.0035, 0.5)];
    let mut r = zeros(0.8);
    stridulate(&mut r, g, &body, &File { rough: 0.7, jitter: 0.05, hiss: 0.18, contact: 0.00004 }, &[syl(rasp.0, rasp.1, rasp.2, 1.0)]);
    let k = 0.75 / peak(&r).max(1e-9);
    add(&mut o, 0, &r, k);
    for (r, a) in [(1.0, 1.1), (2.01, 0.45), (2.98, 0.2)] {
        let (d, f) = (rasp.1 + 0.14, breath * r);
        air(&mut o, g, rasp.0, &sweep(&[(0.0, f), (d, f * 0.93)]), 14.0, &curve(&[(0.0, 0.0), (0.07, a), (d * 0.6, a), (d, 0.0)]));
    }
    finish(litter(o, -14.0, g), 110.0)
}
pub fn sel_mantis(i: usize, g: R) -> Buf {
    [
        |g: R| mantis(g, &[(0.0, 1500.0), (0.082, 1260.0)], (0.15, 0.24, [44.0, 62.0, 96.0]), 293.7),
        |g: R| mantis(g, &[(0.0, 1340.0), (0.30, 1580.0)], (0.045, 0.23, [58.0, 84.0, 118.0]), 293.7),
    ][i](g)
}
pub fn ack_mantis(i: usize, g: R) -> Buf {
    [
        |g: R| mantis(g, &[(0.0, 1620.0), (0.055, 1400.0), (0.285, 1180.0)], (0.09, 0.18, [120.0, 92.0, 60.0]), 220.0),
        |g: R| mantis(g, &[(0.215, 1240.0), (0.262, 1080.0)], (0.0, 0.2, [104.0, 88.0, 54.0]), 220.0),
    ][i](g)
}
pub fn sel_aphid(i: usize, g: R) -> Buf {
    let mut o = zeros(0.4);
    // Two soft pips and a drop of honeydew.
    let song = [
        [syl(0.0, 0.05, [760.0, 980.0, 1060.0], 0.7), syl(0.08, 0.075, [900.0, 1180.0, 1320.0], 1.0)],
        [syl(0.0, 0.07, [1080.0, 1240.0, 1010.0], 1.0), syl(0.105, 0.05, [980.0, 1140.0, 1200.0], 0.7)],
    ][i];
    let body = [M(1050.0, 0.02, 1.0), M(1900.0, 0.012, 0.5), M(3100.0, 0.008, 0.2)];
    stridulate(&mut o, g, &body, &File { rough: 0.12, jitter: 0.008, hiss: 0.05, contact: 0.00011 }, &song);
    let p = peak(&o);
    bubble(&mut o, 0.185, 2.1, 0.35, p * 0.55);
    bubble(&mut o, 0.215, 1.4, 0.35, p * 0.3);
    finish(litter(o, -14.0, g), 200.0)
}
/// Wild things: a purr drummed on dead leaves, and a hiss.
pub fn sel_beast(i: usize, g: R) -> Buf {
    let mut o = zeros(1.1);
    let song: &[Syl] = if i == 0 { &[syl(0.0, 0.55, [23.0, 34.0, 27.0], 1.0)] } else { &[syl(0.0, 0.24, [30.0, 38.0, 34.0], 0.8), syl(0.31, 0.34, [27.0, 36.0, 24.0], 1.0)] };
    stridulate(&mut o, g, &LEAF, &File { rough: 0.6, jitter: 0.06, hiss: 0.04, contact: 0.00016 }, song);
    let p = peak(&o);
    air(&mut o, g, [0.30, 0.42][i], &sweep(&[(0.0, 1500.0), (0.2, 2700.0), (0.42, 1700.0)]), 0.8, &curve(&[(0.0, 0.0), (0.1, p * 0.13), (0.2, p * 0.16), (0.42, 0.0)]));
    Grains { f: (900.0, 4200.0), t60: (0.002, 0.007), tail: 4.0 }.pour(&mut o, g, 0.0, 0.6, |_| 70.0, |_| p * 0.25);
    finish(litter(o, -15.0, g), 60.0)
}

// ------------------------------------------------------------------ combat

pub fn bite(i: usize, g: R) -> Buf {
    let mut o = zeros(0.45);
    let f = [1180.0, 1330.0, 1040.0, 1450.0, 1250.0][i] * g.jit(0.02);
    // Left and right mandible meet, a little out of step.
    let (a, b) = (shell(g, f, 9, 0.034), shell(g, f * 0.79, 9, 0.040));
    strike(&mut o, 0.004, &a, 0.00012, 1.0);
    strike(&mut o, 0.004 + g.r(0.006, 0.014), &b, 0.00015, 0.85);
    tick(&mut o, g, 0.004, 2200.0, 0.006, 0.4);
    // The shell between them gives way.
    let d = g.r(0.09, 0.15);
    Grains { f: (650.0, 4800.0), t60: (0.003, 0.012), tail: 3.0 }.pour(&mut o, g, 0.012, d, |t| 60.0 + 900.0 * (-t * 26.0).exp(), |t| 1.1 * (-t * 14.0).exp());
    thud(&mut o, g, 0.006, g.r(135.0, 165.0), 0.10, 0.75);
    air(&mut o, g, 0.012, &sweep(&[(0.0, 640.0), (0.08, 300.0)]), 1.1, &curve(&[(0.0, 0.0), (0.012, 0.35), (0.085, 0.0)]).bend(1.5));
    finish(litter(o, -14.0, g), 60.0)
}
pub fn clash(i: usize, g: R) -> Buf {
    let mut o = zeros(0.6);
    let f = [470.0, 560.0, 420.0, 610.0, 520.0][i] * g.jit(0.02);
    let (a, b) = (shell(g, f, 11, 0.105), shell(g, f * [1.37, 1.29, 1.44, 1.22, 1.5][i], 10, 0.085));
    chatter(&mut o, g, 0.003, &a, &b, 0.00016, 1.0, [2, 3, 2, 1, 3][i]);
    thud(&mut o, g, 0.003, g.r(105.0, 135.0), 0.10, 0.7);
    // Plates sliding off one another.
    let r = g.r(420.0, 640.0);
    let mut s = zeros(0.6);
    stridulate(
        &mut s,
        g,
        &[M(f * 1.9, 0.02, 0.8), M(f * 3.4, 0.014, 1.0), M(f * 6.1, 0.008, 0.7)],
        &File { rough: 0.8, jitter: 0.08, hiss: 0.3, contact: 0.00004 },
        &[syl(0.02, g.r(0.07, 0.13), [r, r * 0.7, r * 0.35], 1.0)],
    );
    let k = 0.24 / peak(&s).max(1e-9);
    add(&mut o, 0, &s, k);
    finish(litter(o, -14.0, g), 55.0)
}
pub fn heavy_hit(i: usize, g: R) -> Buf {
    let mut o = zeros(1.0);
    let f = [68.0, 61.0, 74.0][i];
    thud(&mut o, g, 0.004, f, 0.36, 0.85);
    thud(&mut o, g, 0.005, f * 2.3, 0.15, 0.75);
    let (a, b) = (shell(g, f * 3.9, 12, 0.17), shell(g, f * 6.4, 10, 0.12));
    chatter(&mut o, g, 0.004, &a, &b, 0.0002, 1.25, 2);
    Grains { f: (240.0, 3200.0), t60: (0.004, 0.02), tail: 3.0 }.pour(&mut o, g, 0.012, 0.42, |t| 40.0 + 900.0 * (-t * 13.0).exp(), |t| 0.95 * (-t * 7.0).exp());
    air(&mut o, g, 0.004, &sweep(&[(0.0, 420.0), (0.2, 160.0)]), 0.7, &curve(&[(0.0, 0.0), (0.008, 0.7), (0.24, 0.0)]).bend(2.5));
    finish(litter(o, -14.0, g), 38.0)
}
pub fn sting(i: usize, g: R) -> Buf {
    let mut o = zeros(0.6);
    let f = [1.0, 0.86][i];
    air(&mut o, g, 0.0, &sweep(&[(0.0, 1700.0 * f), (0.035, 5200.0 * f), (0.06, 2600.0 * f)]), 1.6, &curve(&[(0.0, 0.0), (0.03, 0.55), (0.062, 0.0)]));
    let s = shell(g, 1750.0 * f, 7, 0.022);
    strike(&mut o, 0.036, &s, 0.00008, 0.9);
    thud(&mut o, g, 0.036, 175.0 * f, 0.07, 0.65);
    // Venom is pumped in, not poured.
    puffs(
        &mut o,
        g,
        0.05,
        &sweep(&[(0.0, 2500.0 * f), (0.2, 1500.0 * f)]),
        1.4,
        &curve(&[(0.0, 0.0), (0.015, 0.75), (0.22, 0.0)]).bend(1.2),
        &sweep(&[(0.0, 74.0), (0.22, 46.0)]),
        0.7,
    );
    for k in 0..5 {
        bubble(&mut o, 0.055 + 0.03 * k as f64 * g.jit(0.2), g.r(1.2, 2.0) * (1.0 + 0.18 * k as f64), 0.2, 0.32 * (1.0 - 0.15 * k as f64));
    }
    finish(litter(o, -14.0, g), 80.0)
}
pub fn spit(i: usize, g: R) -> Buf {
    let mut o = zeros(0.5);
    let f = [1.0, 1.15, 0.88][i];
    // The nozzle opens with a pop, then a jet, then stray drops.
    ring(&mut o, 0.002, M(310.0 * f, 0.035, 0.9), 0.8, 0.0015, 0.5, 0.008);
    puffs(
        &mut o,
        g,
        0.0,
        &sweep(&[(0.0, 900.0 * f), (0.045, 2700.0 * f), (0.13, 1900.0 * f)]),
        1.1,
        &curve(&[(0.0, 0.0), (0.004, 1.5), (0.05, 1.0), (0.14, 0.0)]).bend(1.0),
        &sweep(&[(0.0, 130.0), (0.14, 95.0)]),
        1.6,
    );
    air(&mut o, g, 0.004, &sweep(&[(0.0, 4200.0 * f), (0.1, 6200.0 * f)]), 0.9, &curve(&[(0.0, 0.0), (0.005, 0.5), (0.11, 0.0)]).bend(2.0));
    bubbles(&mut o, g, 0.012, 0.15, (0.5, 1.9), |t| 150.0 * (1.0 - t / 0.17), |t| 0.6 * (1.0 - t / 0.2));
    finish(litter(o, -14.0, g), 110.0)
}
pub fn acid_hit(i: usize, g: R) -> Buf {
    let mut o = zeros(1.1);
    let f = [1.0, 0.87, 1.12][i];
    let d = [0.75, 0.9, 0.65][i];
    // Splat.
    air(&mut o, g, 0.0, &sweep(&[(0.0, 1500.0 * f), (0.05, 600.0 * f)]), 0.8, &curve(&[(0.0, 0.0), (0.003, 1.5), (0.07, 0.0)]).bend(2.5));
    ring(&mut o, 0.002, M(240.0 * f, 0.05, 0.8), 0.9, 0.002, 0.6, 0.01);
    bubbles(&mut o, g, 0.004, 0.12, (0.8, 2.8), |_| 130.0, |t| 0.75 * (1.0 - t / 0.13));
    // Then it eats: spitting, crackling, fizzing.
    let env = |t: f64| smooth(t / 0.03) * (-t * 4.2 / d).exp();
    Grains { f: (2300.0, 8200.0), t60: (0.0015, 0.005), tail: 4.0 }.pour(&mut o, g, 0.02, d, |t| 60.0 + 800.0 * env(t), |t| 0.8 * env(t).powf(0.8));
    bubbles(&mut o, g, 0.05, d * 0.9, (0.32, 0.85), |t| 170.0 * env(t), |t| 0.5 * env(t).powf(0.6));
    let mut am = Drift::new(38.0, g);
    let mut hp = Biquad::hp(3000.0, 0.7);
    let mut lp = Lp1::new(9000.0);
    for k in 0..ns(d) {
        let t = k as f64 / SR;
        let j = ns(0.015) + k;
        if j < o.len() {
            o[j] += (lp.run(hp.run(g.w())) * 0.13 * env(t) * (1.0 + 0.7 * am.next()) * smooth((d - t) / 0.1)) as f32;
        }
    }
    finish(litter(o, -16.0, g), 90.0)
}
pub fn glue(i: usize, g: R) -> Buf {
    let mut o = zeros(0.75);
    let f = [1.0, 0.82][i];
    air(&mut o, g, 0.0, &sweep(&[(0.0, 700.0 * f), (0.06, 330.0 * f)]), 0.9, &curve(&[(0.0, 0.0), (0.005, 1.5), (0.09, 0.0)]).bend(2.0));
    thud(&mut o, g, 0.002, 118.0 * f, 0.09, 0.6);
    // It stretches: a thick sweep that sticks and slips.
    puffs(
        &mut o,
        g,
        0.03,
        &sweep(&[(0.0, 380.0 * f), (0.1, 980.0 * f), (0.26, 520.0 * f)]),
        3.8,
        &curve(&[(0.0, 0.0), (0.05, 2.0), (0.14, 1.6), (0.3, 0.0)]),
        &sweep(&[(0.0, 58.0), (0.3, 19.0)]),
        0.9,
    );
    bubbles(&mut o, g, 0.02, 0.34, (2.0, 6.0), |t| 46.0 * (1.0 - t / 0.36), |t| 0.7 * (1.0 - t / 0.4));
    // Threads snapping.
    for _ in 0..5 {
        let t = g.r(0.16, 0.42);
        strike(&mut o, t, &[M(g.r(900.0, 1900.0), 0.012, 1.0), M(g.r(2600.0, 4200.0), 0.006, 0.5)], 0.0001, g.r(0.1, 0.28));
    }
    finish(litter(o, -15.0, g), 60.0)
}
pub fn boil_jet(i: usize, g: R) -> Buf {
    let mut o = zeros(1.2);
    let f = [1.0, 0.9][i];
    thud(&mut o, g, 0.002, 150.0 * f, 0.09, 0.9);
    air(&mut o, g, 0.0, &sweep(&[(0.0, 1900.0), (0.04, 900.0)]), 0.7, &curve(&[(0.0, 0.0), (0.002, 1.6), (0.045, 0.0)]).bend(2.0));
    // A bombardier fires some 500 explosions a second. Each is a small pressure
    // pulse with steam behind it; together they rasp.
    let d = 0.36;
    let mut rasp = zeros(1.2);
    let body = [M(520.0 * f, 0.008, 0.8), M(1150.0 * f, 0.005, 1.0), M(2150.0 * f, 0.003, 0.7), M(3600.0 * f, 0.002, 0.4)];
    stridulate(
        &mut rasp,
        g,
        &body,
        &File { rough: 0.5, jitter: 0.05, hiss: 0.25, contact: 0.00005 },
        &[Syl { open: (0.85, 1.2), ..syl(0.006, d + 0.06, [300.0 * f, 420.0 * f, 330.0 * f], 1.0) }],
    );
    let k = 0.95 / peak(&rasp);
    add(&mut o, 0, &rasp, k);
    puffs(
        &mut o,
        g,
        0.01,
        &sweep(&[(0.0, 950.0 * f), (0.12, 1900.0 * f), (d, 1250.0 * f)]),
        0.8,
        &curve(&[(0.0, 0.0), (0.012, 1.3), (d * 0.7, 1.0), (d, 0.0)]),
        &sweep(&[(0.0, 300.0 * f), (0.18, 420.0 * f), (d, 330.0 * f)]),
        0.9,
    );
    // What drifts away afterwards.
    let steam = |t: f64| 0.34 * smooth(t / 0.1) * (-(t - 0.22).max(0.0) * 5.5).exp();
    air(&mut o, g, 0.02, &sweep(&[(0.0, 3000.0), (0.4, 5200.0), (1.0, 3600.0)]), 0.6, &curve(&(0..=40).map(|k| (k as f64 * 0.025, if k == 40 { 0.0 } else { steam(k as f64 * 0.025) })).collect::<Vec<_>>()));
    bubbles(&mut o, g, 0.02, 0.5, (0.7, 2.4), |_| 60.0, |t| 0.4 * (1.0 - t / 0.6));
    finish(litter(o, -15.0, g), 70.0)
}
pub fn boil_splash(i: usize, g: R) -> Buf {
    let mut o = zeros(1.5);
    let f = [1.0, 0.88][i];
    thud(&mut o, g, 0.002, 105.0 * f, 0.13, 0.9);
    air(&mut o, g, 0.0, &sweep(&[(0.0, 700.0 * f), (0.05, 1900.0 * f), (0.2, 1000.0 * f)]), 0.6, &curve(&[(0.0, 0.0), (0.006, 1.5), (0.22, 0.0)]).bend(2.2));
    bubbles(&mut o, g, 0.01, 0.85, (0.7, 4.6), |t| 12.0 + 230.0 * (-t * 5.5).exp(), |t| 0.75 * (-t * 2.6).exp());
    // Scalding steam.
    let mut am = Drift::new(14.0, g);
    let (mut s, mut lp) = (Biquad::hp(2400.0, 0.6), Lp1::new(8000.0));
    for k in 0..ns(1.05) {
        let t = k as f64 / SR;
        let e = smooth(t / 0.09) * (-t * 3.6).exp() * smooth((1.05 - t) / 0.2);
        let j = ns(0.02) + k;
        if j < o.len() {
            o[j] += (lp.run(s.run(g.w())) * 0.42 * e * (1.0 + 0.45 * am.next())) as f32;
        }
    }
    finish(litter(o, -15.0, g), 60.0)
}
pub fn ram(i: usize, g: R) -> Buf {
    let mut o = zeros(1.6);
    let f = [52.0, 47.0, 57.0][i];
    // The boulder: heavy, fibrous, no ring of its own.
    thud(&mut o, g, 0.004, f, 0.5, 1.2);
    thud(&mut o, g, 0.010, f * 2.4, 0.2, 0.95);
    air(&mut o, g, 0.0, &sweep(&[(0.0, 520.0), (0.3, 140.0)]), 0.6, &curve(&[(0.0, 0.0), (0.006, 1.2), (0.34, 0.0)]).bend(2.4));
    // What it hits: beams crack, soil lets go.
    for k in 0..[3, 4, 3][i] {
        let t = 0.006 + 0.045 * k as f64 * g.jit(0.3);
        let w = twig(g, 330.0 * g.jit(0.2) + 40.0 * k as f64, 0.10);
        strike(&mut o, t, &w, 0.0002, 1.25 / (1.0 + 0.5 * k as f64));
        tick(&mut o, g, t, 1500.0, 0.012, 0.5);
    }
    Grains { f: (170.0, 2600.0), t60: (0.005, 0.024), tail: 2.8 }.pour(&mut o, g, 0.01, 1.1, |t| 14.0 + 1300.0 * (-t * 9.0).exp(), |t| 0.95 * (-t * 3.4).exp());
    finish(litter(o, -14.0, g), 32.0)
}
pub fn thorn_shot(i: usize, g: R) -> Buf {
    let mut o = zeros(0.5);
    let f = [1.0, 1.13, 0.9][i];
    // A bent stem lets go.
    let w = twig(g, 640.0 * f, 0.05);
    strike(&mut o, 0.003, &w, 0.00013, 0.9);
    tick(&mut o, g, 0.003, 2600.0, 0.005, 0.35);
    let hum = 178.0 * f;
    let (mut ph, mut e) = (0.0, 0.55);
    for k in 0..ns(0.2) {
        let t = k as f64 / SR;
        ph += TAU * hum * (1.0 + 0.35 * (-t * 60.0).exp()) / SR;
        e *= 1.0 - 34.0 / SR;
        o[ns(0.003) + k] += (e * smooth(t / 0.002) * (ph.sin() + 0.5 * (2.0 * ph).sin() + 0.35 * (3.02 * ph).sin() + 0.2 * (4.05 * ph).sin())) as f32;
    }
    air(&mut o, g, 0.006, &sweep(&[(0.0, 900.0 * f), (0.045, 3400.0 * f), (0.2, 1300.0 * f)]), 1.3, &curve(&[(0.0, 0.0), (0.035, 0.75), (0.2, 0.0)]).bend(1.3));
    finish(litter(o, -14.0, g), 90.0)
}
pub fn thorn_hit(i: usize, g: R) -> Buf {
    let mut o = zeros(0.5);
    let f = [1.0, 0.88, 1.14][i];
    let w = twig(g, 455.0 * f, 0.055);
    strike(&mut o, 0.003, &w, 0.00018, 1.0);
    let s = shell(g, 1300.0 * f, 6, 0.018);
    strike(&mut o, 0.0035, &s, 0.0001, 0.45);
    thud(&mut o, g, 0.003, 165.0 * f, 0.07, 0.65);
    // The shaft keeps shivering.
    let mut ph = 0.0;
    for k in 0..ns(0.28) {
        let t = k as f64 / SR;
        ph += TAU * 232.0 * f * (1.0 + 0.03 * (TAU * 27.0 * t).sin()) / SR;
        let e = 0.15 * smooth(t / 0.004) * (-t * 24.0).exp() * (1.0 + 0.6 * (TAU * 27.0 * t).cos());
        o[ns(0.004) + k] += (e * (ph.sin() + 0.45 * (2.02 * ph).sin())) as f32;
    }
    Grains { f: (900.0, 4000.0), t60: (0.002, 0.007), tail: 3.0 }.pour(&mut o, g, 0.006, 0.12, |t| 260.0 * (1.0 - t / 0.13), |t| 0.4 * (1.0 - t / 0.13));
    finish(litter(o, -14.0, g), 80.0)
}
/// The Cicada's weapon. Each singer buckles a ribbed drum in and out about a
/// hundred times a second and an air sac rings with every rib. Two dozen of them,
/// from very large to small, spin up, lock onto one chord and lean on a wall.
pub fn sing_blast(i: usize, g: R) -> Buf {
    let d = 1.65;
    let mut o = zeros(2.3);
    let pull = [1.0, 0.944][i];
    let swell = curve(&[(0.0, 0.0), (0.035, 0.6), (0.24, 1.0), (0.85, 0.85), (d, 0.0)]);
    let spin = sweep(&[(0.0, 0.45), (0.17, 1.0), (0.9, 1.03), (d, 0.5)]);
    let throat = sweep(&[(0.0, 0.74), (0.2, 1.0), (0.85, 1.05), (d, 0.72)]);
    for v in 0..26 {
        let x = v as f64 / 25.0;
        let sac = 360.0 * (5800.0f64 / 360.0).powf(x) * g.jit(0.03) * pull;
        // The drums beat at D, A and D, never quite together.
        let beat = [73.4, 110.0, 146.8][v % 3] * g.jit(0.012) * pull;
        let mut exc = zeros(d + 0.1);
        let (mut ph, mut inward) = (g.f(), false);
        let late = g.r(0.0, 0.07);
        let ribs = 4 + g.i(4);
        for k in 0..ns(d) {
            let t = (k as f64 / SR - late).max(0.0);
            ph += beat * spin.at(t) / SR;
            let half = ph % 1.0 >= 0.5;
            if half != inward {
                inward = half;
                // In: rib after rib. Out: all at once, softer.
                let a = swell.at(t) * g.jit(0.08);
                if inward {
                    for q in 0..ribs {
                        impulse(&mut exc, k as f64 + q as f64 * SR / sac * g.jit(0.02), a * (0.6 + 0.4 * q as f64 / ribs as f64));
                    }
                } else {
                    impulse(&mut exc, k as f64, -a * 0.55);
                }
            }
        }
        let modes = [(1.0, 0.011, 1.0), (1.93, 0.005, 0.35), (0.51, 0.013, 0.45)];
        // Loudest where cicadas are, thinning out towards the bass.
        let level = 0.36 * (-((x - 0.70) / 0.42).powi(2)).exp() + 0.05;
        for (r, t60, a) in modes {
            let mut res = Reso::new(sac * r, t60);
            for (k, e) in exc.iter().enumerate() {
                if k % 64 == 0 {
                    res.set(sac * r * throat.at(k as f64 / SR), t60);
                }
                o[k] += (res.run(*e as f64) * level * a) as f32;
            }
        }
    }
    let p = peak(&o);
    // The beam itself: a pressure you feel, sliding down as it lands.
    let mut ph = 0.0;
    let press = curve(&[(0.0, 0.0), (0.05, 0.8), (0.3, 1.0), (0.9, 0.7), (1.7, 0.0)]);
    let low = sweep(&[(0.0, 104.0), (0.2, 73.4), (0.9, 73.4), (1.7, 46.0)]);
    for (k, y) in o.iter_mut().enumerate().take(ns(1.7)) {
        let t = k as f64 / SR;
        ph += TAU * low.at(t) * pull / SR;
        let trem = 0.72 + 0.28 * (TAU * 18.0 * t).sin();
        *y += (p * 0.26 * press.at(t) * trem * (ph.sin() + 0.6 * (2.0 * ph).sin() + 0.45 * (3.0 * ph).sin() + 0.25 * (4.0 * ph).sin())) as f32;
    }
    thud(&mut o, g, 0.02, 62.0, 0.4, p * 0.6);
    // Masonry shivers and sheds.
    let grit = Grains { f: (900.0, 5200.0), t60: (0.004, 0.035), tail: 2.8 };
    grit.pour(&mut o, g, 0.3, 1.9, |t| 24.0 + 210.0 * smooth(t / 0.5) * (-(t - 0.8).max(0.0) * 2.2).exp(), |t| p * 0.42 * (-(t - 0.8).max(0.0) * 1.6).exp());
    warm(&mut o, 1.3 / p);
    o.resize(ns(3.4), 0.0);
    let wet = Space::new(&FOREST, "blast").mono(&o);
    add(&mut o, 0, &wet, 0.62);
    let n = o.len();
    fade(&mut o[n / 2..], 0.0, 1.2);
    finish(o, 34.0)
}
pub fn die_small(i: usize, g: R) -> Buf {
    let mut o = zeros(1.0);
    let f = [1.0, 0.88, 1.12, 0.94, 1.06][i];
    // The voice runs down, the shell folds, the legs settle.
    let body = [M(520.0 * f, 0.024, 0.6), M(980.0 * f, 0.018, 1.0), M(1720.0 * f, 0.012, 0.9), M(2900.0 * f, 0.008, 0.5), M(4600.0 * f, 0.005, 0.2)];
    let d = [0.26, 0.32, 0.22, 0.30, 0.25][i];
    let song = if i % 2 == 0 {
        vec![Syl { open: (1.12, 0.78), ..syl(0.0, d, [640.0 * f, 430.0 * f, 150.0 * f], 1.0) }]
    } else {
        vec![
            Syl { open: (1.1, 0.95), ..syl(0.0, 0.08, [560.0 * f, 620.0 * f, 480.0 * f], 0.8) },
            Syl { open: (1.05, 0.75), ..syl(0.105, d, [540.0 * f, 330.0 * f, 110.0 * f], 1.0) },
        ]
    };
    stridulate(&mut o, g, &body, &File { rough: 0.5, jitter: 0.035, hiss: 0.18, contact: 0.00006 }, &song);
    let p = peak(&o);
    let t0 = d * 0.75;
    for _ in 0..7 + g.i(4) {
        let t = t0 + 0.2 * g.f().powf(1.5);
        let s = shell(g, 900.0 * f * 0.6, 6, 0.022);
        strike(&mut o, t, &s, 0.00013, p * g.r(0.12, 0.45));
    }
    thud(&mut o, g, t0 + 0.05, 150.0 * f, 0.08, p * 0.7);
    Grains { f: (500.0, 3600.0), t60: (0.003, 0.010), tail: 3.0 }.pour(&mut o, g, t0, 0.24, |t| 420.0 * (1.0 - t / 0.25), |t| p * 0.5 * (1.0 - t / 0.25));
    feet(&mut o, g, t0 + 0.24, 3 + i % 2, 0.055, p * 0.3);
    finish(litter(o, -14.0, g), 80.0)
}
pub fn die_big(i: usize, g: R) -> Buf {
    let mut o = zeros(2.0);
    let f = [1.0, 0.86, 1.1][i];
    let body: Vec<M> = ELYTRA.iter().map(|m| M(m.0 * 0.82 * f, m.1 * 1.15, m.2)).collect();
    let d = [0.55, 0.68, 0.48][i];
    stridulate(
        &mut o,
        g,
        &body,
        &File { rough: 0.6, jitter: 0.05, hiss: 0.05, contact: 0.00014 },
        &[Syl { open: (1.1, 0.76), ..syl(0.0, d, [128.0 * f, 84.0 * f, 24.0 * f], 1.0) }],
    );
    let p = peak(&o);
    let t0 = d * 0.86;
    thud(&mut o, g, t0, 60.0 * f, 0.42, p * 1.2);
    thud(&mut o, g, t0 + 0.13, 84.0 * f, 0.2, p * 0.5);
    let (a, b) = (shell(g, 250.0 * f, 11, 0.13), shell(g, 330.0 * f, 10, 0.1));
    chatter(&mut o, g, t0 + 0.004, &a, &b, 0.0003, p * 0.6, 3);
    Grains { f: (240.0, 3000.0), t60: (0.004, 0.018), tail: 3.0 }.pour(&mut o, g, t0, 0.75, |t| 25.0 + 700.0 * (-t * 8.0).exp(), |t| p * 0.75 * (-t * 4.5).exp());
    feet(&mut o, g, t0 + 0.45, 5, 0.075, p * 0.32);
    finish(litter(o, -14.0, g), 40.0)
}

// -------------------------------------------------------------------- work

pub fn chop(i: usize, g: R) -> Buf {
    let mut o = zeros(0.42);
    let f = [1.0, 1.1, 0.91, 1.18, 0.97][i];
    let (a, b) = (shell(g, 1500.0 * f, 6, 0.020), shell(g, 1210.0 * f, 6, 0.022));
    strike(&mut o, 0.003, &a, 0.0001, 0.55);
    strike(&mut o, 0.003 + g.r(0.016, 0.026), &b, 0.0001, 0.45);
    // The stalk answers.
    strike(&mut o, 0.004, &[M(465.0 * f, 0.045, 1.0), M(1240.0 * f, 0.022, 0.6), M(2150.0 * f, 0.012, 0.35)], 0.00025, 0.7);
    // Fibres part one by one, faster as the strand thins.
    let mut s = zeros(0.42);
    let d = g.r(0.09, 0.15);
    stridulate(
        &mut s,
        g,
        &[M(820.0 * f, 0.010, 0.6), M(1750.0 * f, 0.007, 1.0), M(2950.0 * f, 0.005, 0.9), M(4700.0 * f, 0.0035, 0.6)],
        &File { rough: 1.0, jitter: 0.25, hiss: 0.35, contact: 0.00004 },
        &[Syl { open: (0.85, 1.25), ..syl(0.02, d, [130.0, 210.0, 420.0], 1.0) }],
    );
    let k = 0.75 / peak(&s).max(1e-9);
    add(&mut o, 0, &s, k);
    finish(litter(o, -15.0, g), 120.0)
}
pub fn mine(i: usize, g: R) -> Buf {
    let mut o = zeros(0.5);
    let f = [2350.0, 2700.0, 2120.0, 2950.0][i];
    let s = stone(g, f, 9, 0.13);
    strike(&mut o, 0.002, &s, 0.00005, 1.0);
    strike(&mut o, 0.002, &[M(430.0, 0.022, 1.0), M(980.0, 0.016, 0.7)], 0.0002, 0.7);
    tick(&mut o, g, 0.002, 3000.0, 0.005, 0.4);
    if i % 2 == 1 {
        let s2 = stone(g, f * 1.17, 7, 0.09);
        strike(&mut o, 0.052, &s2, 0.00005, 0.4);
    }
    // Chips fly and land.
    for _ in 0..9 + g.i(5) {
        let t = 0.012 + 0.2 * g.f().powf(1.4);
        let c = stone(g, g.lr(3200.0, 6500.0), 3, 0.022);
        strike(&mut o, t, &c, 0.00003, 0.30 * (1.0 - t * 3.0).max(0.1) * g.r(0.3, 1.0));
    }
    finish(litter(o, -16.0, g), 160.0)
}
pub fn resin(i: usize, g: R) -> Buf {
    let mut o = zeros(0.6);
    let f = [1.0, 1.12, 0.9][i];
    // Tacky: it lets go in small steps, each with a wet little vowel.
    let n = 6 + i;
    for k in 0..n {
        let x = k as f64 / n as f64;
        let t = 0.005 + 0.22 * x.powf(0.85) * g.jit(0.04);
        let a = lerp(1.0, 0.45, x) * g.r(0.7, 1.0);
        strike(&mut o, t, &[M(640.0 * f * (1.0 + 0.5 * x), 0.020, 1.0), M(1420.0 * f * (1.0 + 0.35 * x), 0.012, 0.8), M(2700.0 * f, 0.006, 0.4)], 0.00012, a * 0.7);
        air(&mut o, g, t, &sweep(&[(0.0, 900.0 * f), (0.02, 1500.0 * f)]), 2.0, &curve(&[(0.0, 0.0), (0.004, a * 0.35), (0.024, 0.0)]));
    }
    // A bead comes free: warm, glassy, soft.
    strike(&mut o, 0.262, &[M(1180.0 * f, 0.13, 1.0), M(1790.0 * f, 0.09, 0.5), M(3080.0 * f, 0.05, 0.3)], 0.00025, 0.55);
    bubble(&mut o, 0.255, 2.6, 0.25, 0.4);
    finish(litter(o, -15.0, g), 140.0)
}
pub fn sip(i: usize, g: R) -> Buf {
    let mut o = zeros(0.6);
    let f = [1.0, 1.14, 0.9][i];
    puffs(
        &mut o,
        g,
        0.0,
        &sweep(&[(0.0, 620.0 * f), (0.12, 1450.0 * f), (0.2, 1750.0 * f)]),
        3.5,
        &curve(&[(0.0, 0.0), (0.03, 1.1), (0.14, 1.3), (0.2, 0.0)]),
        &sweep(&[(0.0, 34.0), (0.2, 62.0)]),
        1.0,
    );
    let n = [4, 5, 3][i];
    for k in 0..n {
        bubble(&mut o, 0.05 + 0.045 * k as f64 * g.jit(0.15), g.r(1.5, 2.6) / f, 0.35, 0.65 * g.r(0.6, 1.0));
    }
    // Swallowed.
    ring(&mut o, 0.05 + 0.045 * n as f64 + 0.05, M(270.0 * f, 0.05, 1.0), 0.55, 0.006, 0.7, 0.014);
    finish(litter(o, -16.0, g), 140.0)
}
pub fn dig(i: usize, g: R) -> Buf {
    let mut o = zeros(0.65);
    let d = [0.2, 0.24, 0.17][i];
    // The scoop, then the spoil.
    Grains { f: (260.0, 3000.0), t60: (0.003, 0.013), tail: 2.6 }.pour(&mut o, g, 0.0, d, |t| 1500.0 * (PI * t / d).sin() + 60.0, |t| 0.8 * (PI * t / d).sin().powf(0.7) + 0.02);
    air(&mut o, g, 0.0, &sweep(&[(0.0, 500.0), (d * 0.6, 1150.0), (d, 700.0)]), 0.7, &curve(&[(0.0, 0.0), (d * 0.5, 0.9), (d, 0.0)]));
    thud(&mut o, g, 0.004, 128.0, 0.07, 0.6);
    let t = d + g.r(0.03, 0.06);
    thud(&mut o, g, t, 165.0, 0.05, 0.4);
    Grains { f: (350.0, 3400.0), t60: (0.003, 0.010), tail: 3.0 }.pour(&mut o, g, t, 0.2, |t| 600.0 * (-t * 12.0).exp() + 15.0, |t| 0.75 * (-t * 8.0).exp());
    finish(litter(o, -16.0, g), 70.0)
}
pub fn build(i: usize, g: R) -> Buf {
    let mut o = zeros(0.6);
    let pats: &[f64] = [&[0.0, 0.125][..], &[0.0, 0.1, 0.2], &[0.0, 0.14], &[0.0, 0.115], &[0.0, 0.095, 0.21]][i];
    for (k, t) in pats.iter().enumerate() {
        let a = [0.85, 1.0, 0.8][k] * g.jit(0.08);
        thud(&mut o, g, *t + 0.002, g.r(125.0, 165.0), 0.075, a);
        Grains { f: (260.0, 2600.0), t60: (0.003, 0.010), tail: 2.6 }.pour(&mut o, g, *t, 0.075, |t| 1500.0 * (-t * 34.0).exp(), |t| a * 0.9 * (-t * 22.0).exp());
        air(&mut o, g, *t, &sweep(&[(0.0, 700.0), (0.05, 340.0)]), 0.8, &curve(&[(0.0, 0.0), (0.004, a * 0.7), (0.06, 0.0)]).bend(1.8));
    }
    // Something wooden is worked into place.
    if i % 2 == 0 {
        let w = twig(g, 560.0 * g.jit(0.12), 0.05);
        strike(&mut o, pats[pats.len() - 1] + 0.004, &w, 0.0002, 0.6);
    } else {
        let mut s = zeros(0.6);
        let r = g.r(70.0, 95.0);
        stridulate(
            &mut s,
            g,
            &[M(520.0, 0.024, 1.0), M(1180.0, 0.015, 0.8), M(2250.0, 0.008, 0.5)],
            &File { rough: 0.7, jitter: 0.06, hiss: 0.05, contact: 0.0001 },
            &[syl(0.03, 0.15, [r, r * 1.5, r * 1.2], 1.0)],
        );
        let k = 0.38 / peak(&s).max(1e-9);
        add(&mut o, 0, &s, k);
    }
    finish(litter(o, -15.0, g), 70.0)
}
pub fn deliver(i: usize, g: R) -> Buf {
    let mut o = zeros(0.75);
    let f = [1.0, 1.12][i];
    thud(&mut o, g, 0.002, 120.0 * f, 0.10, 0.9);
    // The load tumbles into a husk.
    let bowl = [M(300.0 * f, 0.10, 1.0), M(655.0 * f, 0.07, 0.8), M(1130.0 * f, 0.04, 0.5), M(1900.0 * f, 0.02, 0.3)];
    strike(&mut o, 0.004, &bowl, 0.0004, 0.8);
    let mut t = 0.03;
    for k in 0..13 {
        let mut b = bowl;
        for m in b.iter_mut() {
            m.0 *= g.jit(0.05);
            m.1 *= 0.5;
        }
        strike(&mut o, t, &b, 0.0002, 0.55 * (1.0 - k as f64 / 14.0) * g.r(0.4, 1.0));
        strike(&mut o, t, &[M(g.r(1500.0, 3200.0), 0.012, 1.0)], 0.0001, 0.25 * g.r(0.3, 1.0));
        t += g.r(0.012, 0.030) * (1.0 + 0.09 * k as f64);
    }
    finish(litter(o, -14.0, g), 75.0)
}
pub fn place(_: usize, g: R) -> Buf {
    let mut o = zeros(0.6);
    thud(&mut o, g, 0.002, 98.0, 0.14, 1.0);
    let w = twig(g, 293.7, 0.12);
    strike(&mut o, 0.003, &w, 0.0003, 0.7);
    Grains { f: (260.0, 2600.0), t60: (0.003, 0.012), tail: 2.6 }.pour(&mut o, g, 0.004, 0.22, |t| 1200.0 * (-t * 16.0).exp() + 10.0, |t| 0.8 * (-t * 11.0).exp());
    let w = twig(g, 440.0, 0.09);
    strike(&mut o, 0.115, &w, 0.00025, 0.5);
    thud(&mut o, g, 0.115, 130.0, 0.08, 0.45);
    finish(litter(o, -14.0, g), 60.0)
}
fn collapse(g: R, d: f64, size: f64) -> Buf {
    let mut o = zeros(d + 0.9);
    let hump = |t: f64| smooth(t / (0.2 * d)) * (-((t - 0.34 * d).max(0.0) / d) * 5.0).exp();
    // The supports snap one after another ...
    let snaps = (4.0 + 4.0 * size) as usize;
    for k in 0..snaps {
        let t = d * 0.38 * (k as f64 / snaps as f64).powf(0.75) * g.jit(0.1) + 0.003;
        let w = twig(g, g.lr(230.0, 560.0) / size, 0.11 * size);
        let a = g.r(1.0, 1.7) * (1.0 - 0.4 * k as f64 / snaps as f64);
        strike(&mut o, t, &w, 0.00015, a);
        tick(&mut o, g, t, 1400.0, 0.014, a * 0.55);
        Grains { f: (700.0, 4200.0), t60: (0.002, 0.009), tail: 2.6 }.pour(&mut o, g, t, 0.07, |_| 420.0, |t| 0.7 * a * (1.0 - t / 0.08));
    }
    // ... the pieces come down, large ones first ...
    let falls = (5.0 + 6.0 * size) as usize;
    for k in 0..falls {
        let x = k as f64 / falls as f64;
        let t = d * (0.12 + 0.72 * x.powf(1.1)) * g.jit(0.06);
        let a = lerp(1.35, 0.4, x) * g.r(0.7, 1.15);
        thud(&mut o, g, t, g.r(58.0, 100.0) / size.powf(0.4) * lerp(1.0, 1.7, x), 0.26 * size, a);
        let lump = if k % 3 == 0 { stone(g, g.lr(420.0, 1100.0) / size.sqrt(), 7, 0.06) } else { twig(g, g.lr(170.0, 420.0) / size.sqrt(), 0.07) };
        strike(&mut o, t + 0.002, &lump, 0.00025, a * 0.8);
        Grains { f: (240.0, 2900.0), t60: (0.004, 0.016), tail: 2.6 }.pour(&mut o, g, t, 0.2, |t| 1000.0 * (-t * 16.0).exp(), |t| a * 0.8 * (-t * 13.0).exp());
    }
    // ... and the earth runs after them.
    Grains { f: (170.0 / size, 2900.0), t60: (0.004, 0.02 * size), tail: 2.8 }.pour(&mut o, g, 0.0, d + 0.5, |t| 14.0 + 1000.0 * hump(t), |t| 0.62 * hump(t).powf(0.55));
    let mut wob = Drift::new(9.0, g);
    let (mut a, mut b, mut c) = (Svf::default(), Svf::default(), Lp1::new(3000.0));
    a.set(95.0 / size.powf(0.5), 0.7);
    b.set(480.0 / size.powf(0.3), 0.6);
    for k in 0..ns(d + 0.6) {
        let t = k as f64 / SR;
        let e = hump(t) * smooth((d + 0.6 - t) / 0.4) * (1.0 + 0.5 * wob.next());
        let n = g.w();
        o[k] += (e * (1.0 * size * a.run(n).1 + 0.36 * b.run(n).1 + 0.035 * c.run(g.w()))) as f32;
    }
    let mut y = litter(o, -13.0, g);
    let p = peak(&y);
    warm(&mut y, 1.3 / p);
    finish(y, 30.0)
}
pub fn collapse_small(i: usize, g: R) -> Buf {
    collapse(g, [1.15, 1.35][i], [0.95, 1.05][i])
}
pub fn collapse_big(i: usize, g: R) -> Buf {
    collapse(g, [2.5, 2.8][i], [1.75, 1.95][i])
}
pub fn gate(_: usize, g: R) -> Buf {
    let mut o = zeros(1.2);
    let wood = [M(265.0, 0.05, 0.9), M(470.0, 0.042, 1.0), M(790.0, 0.03, 0.8), M(1340.0, 0.018, 0.5), M(2350.0, 0.01, 0.25)];
    stridulate(
        &mut o,
        g,
        &wood,
        &File { rough: 0.6, jitter: 0.05, hiss: 0.05, contact: 0.00016 },
        &[
            Syl { open: (0.92, 1.06), ..syl(0.0, 0.30, [26.0, 52.0, 74.0], 0.8) },
            Syl { open: (1.06, 0.96), ..syl(0.26, 0.40, [70.0, 96.0, 48.0], 1.0) },
        ],
    );
    let p = peak(&o);
    let w = twig(g, 240.0, 0.13);
    strike(&mut o, 0.68, &w, 0.0004, p * 0.8);
    thud(&mut o, g, 0.68, 88.0, 0.16, p * 0.9);
    let w = twig(g, 330.0, 0.09);
    strike(&mut o, 0.765, &w, 0.0004, p * 0.35);
    finish(litter(o, -14.0, g), 60.0)
}
pub fn dig_in(_: usize, g: R) -> Buf {
    let mut o = zeros(1.7);
    // Four strokes, each shorter than the last, and she is seated.
    let mut t = 0.0;
    for k in 0..4 {
        let d = [0.26, 0.23, 0.2, 0.17][k];
        Grains { f: (180.0, 2600.0), t60: (0.004, 0.015), tail: 2.5 }.pour(&mut o, g, t, d, |t| 1500.0 * (PI * t / d).sin() + 40.0, |t| 0.85 * (PI * t / d).sin().powf(0.7) + 0.02);
        air(&mut o, g, t, &sweep(&[(0.0, 380.0), (d * 0.5, 900.0), (d, 480.0)]), 0.7, &curve(&[(0.0, 0.0), (d * 0.45, 1.0), (d, 0.0)]));
        thud(&mut o, g, t + 0.01, 96.0, 0.1, 0.55);
        t += d + 0.045;
    }
    thud(&mut o, g, t + 0.02, 62.0, 0.34, 1.2);
    Grains { f: (240.0, 3000.0), t60: (0.004, 0.014), tail: 3.0 }.pour(&mut o, g, t + 0.02, 0.42, |t| 700.0 * (-t * 9.0).exp() + 12.0, |t| 0.75 * (-t * 6.0).exp());
    finish(litter(o, -15.0, g), 42.0)
}

// --------------------------------------------------- plain interface sounds

pub fn click(_: usize, g: R) -> Buf {
    let mut o = zeros(0.12);
    let s = shell(g, 1900.0, 5, 0.018);
    strike(&mut o, 0.002, &s, 0.00012, 0.8);
    strike(&mut o, 0.002, &[M(880.0, 0.028, 1.0), M(1760.0, 0.016, 0.4)], 0.0003, 0.6);
    finish(o, 200.0)
}
pub fn hover(_: usize, g: R) -> Buf {
    let mut o = zeros(0.08);
    strike(&mut o, 0.002, &[M(1760.0, 0.016, 1.0), M(3960.0, 0.007, 0.25)], 0.0003, 0.6);
    tick(&mut o, g, 0.002, 4000.0, 0.003, 0.04);
    finish(o, 300.0)
}
/// Under attack: one voice, urgent, three rising cries and three again.
pub fn alarm(_: usize, g: R) -> Buf {
    let mut o = zeros(1.6);
    let mut song = vec![];
    for (k, t) in [0.0, 0.135, 0.27, 0.56, 0.695, 0.83].iter().enumerate() {
        let up = 1.0 + 0.05 * (k % 3) as f64 + if k > 2 { 0.06 } else { 0.0 };
        let d = if k % 3 == 2 { 0.19 } else { 0.1 };
        song.push(Syl { open: (0.9, 1.15), ..syl(*t, d, [500.0 * up, 740.0 * up, 690.0 * up], if k % 3 == 2 { 1.0 } else { 0.85 }) });
    }
    let body = [M(740.0, 0.024, 0.8), M(1480.0, 0.018, 1.0), M(2230.0, 0.012, 0.8), M(3500.0, 0.008, 0.45), M(5200.0, 0.005, 0.2)];
    stridulate(&mut o, g, &body, &File { rough: 0.35, jitter: 0.015, hiss: 0.14, contact: 0.00005 }, &song);
    let p = peak(&o);
    // Feet stamped on hollow wood.
    for t in [0.0, 0.27, 0.56, 0.83] {
        thud(&mut o, g, t, 110.0, 0.16, p * 0.75);
        let w = twig(g, 293.7, 0.08);
        strike(&mut o, t, &w, 0.0004, p * 0.35);
    }
    finish(litter(o, -12.0, g), 70.0)
}
