//! Reverberation. The impulse responses are computed, not recorded: early
//! reflections from an image-source model of a box, then a diffuse tail of
//! noise whose decay time depends on frequency. Offline this is simply
//! convolved, which gives a density no network of delay lines reaches.

use crate::dsp::*;

pub struct Spec {
    /// Metres.
    pub size: [f64; 3],
    /// (Hz, seconds to -60 dB), rising in frequency.
    pub t60: &'static [(f64, f64)],
    /// Seconds before the tail begins to build.
    pub pre: f64,
    /// Energy of the early part and of the tail, dB against the dry sound at a send of 1.
    pub early: f64,
    pub late: f64,
    /// Tilt of the tail above 2 kHz, dB per octave.
    pub tilt: f64,
}

/// The place where the music is played: a hollow log the size of a chapel.
pub const HOLLOW: Spec = Spec {
    size: [15.0, 9.0, 6.5],
    t60: &[(60.0, 2.1), (200.0, 2.5), (700.0, 2.3), (2000.0, 1.8), (5000.0, 1.1), (12000.0, 0.55)],
    pre: 0.022,
    early: -4.0,
    late: 0.0,
    tilt: -2.5,
};
/// Drier and closer, for war.
pub const PIT: Spec = Spec {
    size: [11.0, 8.0, 5.0],
    t60: &[(60.0, 1.5), (200.0, 1.6), (700.0, 1.45), (2000.0, 1.2), (5000.0, 0.8), (12000.0, 0.4)],
    pre: 0.014,
    early: -2.0,
    late: 0.0,
    tilt: -2.0,
};
/// Open air among trunks: hardly any early sound, a long dull tail.
pub const FOREST: Spec = Spec {
    size: [28.0, 24.0, 17.0],
    t60: &[(60.0, 0.9), (250.0, 1.5), (1000.0, 1.7), (2500.0, 1.2), (6000.0, 0.6), (12000.0, 0.3)],
    pre: 0.035,
    early: -8.0,
    late: 0.0,
    tilt: -4.0,
};

/// Left to left, right to left, left to right, right to right.
pub struct Space(Vec<Buf>);

impl Space {
    pub fn new(s: &Spec, seed: &str) -> Space {
        let mut t = tail(s, seed);
        for (i, ir) in t.iter_mut().enumerate() {
            let (src, ear) = (i % 2, i / 2);
            let mut e = early(s, src, ear);
            // Direct sound feeds both ears, so each path carries half the energy.
            let (ge, gl) = (db(s.early) / strength(&e) * 0.707, db(s.late) / strength(ir) * 0.707);
            scale(ir, gl);
            scale(&mut e, ge);
            add(ir, 0, &e, 1.0);
        }
        Space(t)
    }
    pub fn apply(&self, x: &Stereo) -> Stereo {
        let src = [&x.l, &x.r, &x.l, &x.r];
        let wet: Vec<Buf> = std::thread::scope(|s| {
            let h: Vec<_> = (0..4).map(|i| s.spawn(move || convolve(src[i], &self.0[i]))).collect();
            h.into_iter().map(|h| h.join().unwrap()).collect()
        });
        let mut out = Stereo { l: wet[0].clone(), r: wet[2].clone() };
        add(&mut out.l, 0, &wet[1], 1.0);
        add(&mut out.r, 0, &wet[3], 1.0);
        out
    }
    /// The same without help from other threads, for callers who are many themselves.
    pub fn alone(&self, x: &Stereo) -> Stereo {
        let mut out = Stereo { l: convolve(&x.l, &self.0[0]), r: convolve(&x.l, &self.0[2]) };
        add(&mut out.l, 0, &convolve(&x.r, &self.0[1]), 1.0);
        add(&mut out.r, 0, &convolve(&x.r, &self.0[3]), 1.0);
        out
    }
    /// One source, one ear: for effects.
    pub fn mono(&self, x: &[f32]) -> Buf {
        convolve(x, &self.0[0])
    }
}

/// Gain of an impulse response where music lives, 200 Hz to 2 kHz.
fn strength(ir: &[f32]) -> f64 {
    let band = |x: &[f32]| {
        let mut y = x.to_vec();
        for _ in 0..2 {
            Biquad::hp(200.0, 0.7).on(&mut y);
            Biquad::lp(2000.0, 0.7).on(&mut y);
        }
        y.iter().map(|v| (*v as f64).powi(2)).sum::<f64>().sqrt()
    };
    let mut one = vec![0f32; 9600];
    one[0] = 1.0;
    band(ir) / band(&one)
}

fn tail(s: &Spec, seed: &str) -> Vec<Buf> {
    const N: usize = 2048;
    const HOP: usize = N / 4;
    let decay = sweep(s.t60);
    let longest = s.t60.iter().fold(0.0f64, |m, p| m.max(p.1));
    let len = ns(s.pre + longest * 1.05);
    let fft = Fft::new(N);
    let g = Rng::named(seed, 0);
    let mut out = vec![vec![0f32; len + N]; 4];
    let bins: Vec<(f64, f64, f64)> = (0..=N / 2)
        .map(|k| {
            let f = (k as f64 * SR / N as f64).max(20.0);
            let colour = db(s.tilt * (f / 2000.0).log2().max(0.0)) * (f / 45.0).min(1.0);
            // Below 250 Hz the two ears hear nearly the same thing.
            (decay.at(f), colour, 0.75 * (1.0 - smooth((f - 120.0) / 260.0)))
        })
        .collect();
    let mut at = 0;
    while at < len {
        let t = (at as f64 + N as f64 / 2.0) / SR;
        let build = smooth((t - s.pre * 0.5) / (s.pre * 2.2));
        let mut spec = vec![(vec![0.0; N], vec![0.0; N]); 4];
        for k in 1..N / 2 {
            let (t60, colour, same) = bins[k];
            let a = build * colour * 10f64.powf(-3.0 * t / t60);
            let common = (g.g(), g.g());
            for (re, im) in spec.iter_mut() {
                let own = (1.0 - same * same).sqrt();
                re[k] = a * (own * g.g() + same * common.0);
                im[k] = a * (own * g.g() + same * common.1);
                re[N - k] = re[k];
                im[N - k] = -im[k];
            }
        }
        for (c, (re, im)) in spec.iter_mut().enumerate() {
            fft.run(re, im, true);
            for i in 0..N {
                out[c][at + i] += (re[i] * (PI * (i as f64 + 0.5) / N as f64).sin()) as f32;
            }
        }
        at += HOP;
    }
    for c in out.iter_mut() {
        c.truncate(len);
        // Frames start before their centre: keep the pre-delay clean.
        let n = ns(s.pre * 0.6);
        c[..n].fill(0.0);
        fade(&mut c[n..], 0.012, 0.25);
    }
    out
}

fn early(s: &Spec, src: usize, ear: usize) -> Buf {
    let [lx, ly, lz] = s.size;
    let from = [lx * [0.36, 0.64][src], ly * 0.30, lz * 0.31];
    let to = [lx * 0.5 + [-0.17, 0.17][ear], ly * 0.71, lz * 0.33];
    let facing = [-0.85f64, 0.85][ear];
    let direct = ((from[0] - to[0]).powi(2) + (from[1] - to[1]).powi(2) + (from[2] - to[2]).powi(2)).sqrt();
    let mut by_order = vec![zeros(0.12); 3];
    for ix in -2i32..=2 {
        for iy in -2i32..=2 {
            for iz in -2i32..=2 {
                let order = (ix.abs() + iy.abs() + iz.abs()) as usize;
                if order == 0 || order > 3 {
                    continue;
                }
                let image = |i: i32, l: f64, p: f64| if i % 2 == 0 { i as f64 * l + p } else { (i + 1) as f64 * l - p };
                let v = [image(ix, lx, from[0]) - to[0], image(iy, ly, from[1]) - to[1], image(iz, lz, from[2]) - to[2]];
                let d = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
                // Cardioid ears turned outwards; the players are towards -y.
                let angle = v[0].atan2(-v[1]);
                let g = 0.35 + 0.65 * (0.5 + 0.5 * (angle - facing).cos());
                impulse(&mut by_order[order - 1], (d - direct) / 343.0 * SR, g * direct / d * 0.8f64.powi(order as i32));
            }
        }
    }
    let mut out = zeros(0.12);
    for (o, mut b) in by_order.into_iter().enumerate() {
        Biquad::lp([7000.0, 4500.0, 3000.0][o], 0.6).on(&mut b);
        add(&mut out, 0, &b, 1.0);
    }
    fade(&mut out, 0.0, 0.04);
    out
}
