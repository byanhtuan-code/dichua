//! The orchestra of the trailer: what a full hall has and the small band of the
//! game lacks. Bowed sections, brass whose waves steepen the harder they are blown,
//! a choir that can shout, drums by the dozen. And the other half of the band:
//! mandibles, files, wings and cicadas, all of them in tune.

use crate::dsp::*;
use crate::inst::{hands, Body, Ev, Manner};
use crate::kit::{shell, stridulate, syl, tick, twig, File, Syl};

/// For the bench.
pub const NAMES: &[&str] = &["violins", "violas", "celli", "basses", "horns", "trombones", "tubas", "trumpets", "chorus", "hum", "cicadas"];

/// Where player `i` of `n` sits, from -1 to 1.
fn seat(i: usize, n: usize, g: &Rng) -> f64 {
    if n < 2 {
        return 0.0;
    }
    // Neighbours sit on alternate sides, so that a few players already fill the stage.
    let x = (i as f64 + 0.5) / n as f64;
    let k = if i % 2 == 0 { x } else { 1.0 - x };
    (2.0 * k - 1.0 + g.r(-0.12, 0.12)).clamp(-1.0, 1.0)
}
/// Adds what a phrase came to, evened out note by note.
fn lay(x: &mut [f32], start: usize, y: &[f32], g: &[f32]) {
    for (o, (y, g)) in x.iter_mut().skip(start).zip(y.iter().zip(g)) {
        *o += y * g;
    }
}
/// A bell or a dip: `gain` dB around `f`.
pub fn bump(x: &mut [f32], f: f64, q: f64, gain: f64) {
    let (mut b, k) = (Biquad::bp(f, q), db(gain) - 1.0);
    for s in x {
        *s += (b.run(*s as f64) * k) as f32;
    }
}
/// The same for both sides, for anyone who balances.
pub fn tone(s: &mut Stereo, f: f64, q: f64, gain: f64) {
    bump(&mut s.l, f, q, gain);
    bump(&mut s.r, f, q, gain);
}

// ------------------------------------------------------------- bowed sections

pub struct Bowed {
    pub name: &'static str,
    /// Players in the section.
    pub n: usize,
    pub body: Body,
    /// Hz that get through from the string at the softest and the loudest.
    pub open: (f64, f64),
    pub vib: f64,
    /// Seconds a short stroke rings on, at A3.
    pub ring: f64,
    /// Hz below which the box is too small to move air.
    pub floor: f64,
    pub width: f64,
}
pub const VIOLINS: Bowed = Bowed {
    name: "violins",
    n: 12,
    body: Body {
        low: &[M(276.0, 0.040, 0.55), M(404.0, 0.030, 0.30), M(462.0, 0.032, 0.70), M(548.0, 0.030, -0.70), M(695.0, 0.022, 0.35)],
        from: 760.0,
        to: 12000.0,
        n: 84,
        t60: (0.022, 0.005),
        knee: 3600.0,
        tilt: -7.0,
        direct: 0.30,
    },
    open: (3200.0, 12500.0),
    vib: 17.0,
    ring: 0.26,
    floor: 170.0,
    width: 0.85,
};
pub const VIOLAS: Bowed = Bowed {
    name: "violas",
    n: 8,
    body: Body {
        low: &[M(222.0, 0.045, 0.55), M(352.0, 0.036, 0.60), M(436.0, 0.034, -0.60), M(590.0, 0.026, 0.40)],
        from: 650.0,
        to: 11000.0,
        n: 78,
        t60: (0.028, 0.006),
        knee: 3000.0,
        tilt: -7.0,
        direct: 0.30,
    },
    open: (2700.0, 10500.0),
    vib: 14.0,
    ring: 0.28,
    floor: 120.0,
    width: 0.7,
};
pub const CELLI: Bowed = Bowed {
    name: "celli",
    n: 8,
    body: Body {
        low: &[M(98.0, 0.075, 0.50), M(176.0, 0.055, 0.75), M(204.0, 0.050, -0.55), M(292.0, 0.044, 0.45), M(384.0, 0.036, 0.40)],
        from: 440.0,
        to: 10000.0,
        n: 78,
        t60: (0.040, 0.007),
        knee: 2500.0,
        tilt: -7.0,
        direct: 0.32,
    },
    open: (2200.0, 9000.0),
    vib: 12.0,
    ring: 0.32,
    floor: 62.0,
    width: 0.6,
};
pub const BASSES: Bowed = Bowed {
    name: "basses",
    n: 5,
    body: Body {
        low: &[M(61.0, 0.110, 0.60), M(98.0, 0.090, 0.75), M(122.0, 0.080, -0.55), M(171.0, 0.060, 0.50), M(238.0, 0.050, 0.40)],
        from: 300.0,
        to: 8000.0,
        n: 64,
        t60: (0.050, 0.008),
        knee: 1800.0,
        tilt: -7.0,
        direct: 0.36,
    },
    open: (1500.0, 7000.0),
    vib: 7.0,
    ring: 0.38,
    floor: 52.0,
    width: 0.4,
};

/// What a bowed string does to its bridge: it sticks to the hair and slips back
/// once a period, never quite on time.
fn saw(f: &[f32], a: &[f32], rough: &[f32], open: (f64, f64), g: &Rng) -> Buf {
    let n = f.len();
    let (mut slip, mut rosin) = (vec![0f32; n], vec![0f32; n]);
    let (mut ph, mut last, mut amp) = (g.f(), 0.0f64, 1.0f64);
    for i in 0..n {
        let (f, a, fresh) = (f[i] as f64, a[i] as f64, rough[i] as f64);
        ph += f / SR;
        last += 1.0;
        if ph >= 1.0 {
            ph -= 1.0;
            let jit = (0.0016 + 0.022 * fresh) * SR / f;
            impulse(&mut slip, (i as f64 - ph * SR / f + g.g() * jit).max(0.0), a * amp);
            amp = 1.0 + (0.03 + 0.22 * fresh) * g.g().clamp(-2.0, 2.0);
            last = 0.0;
        }
        // Each period closes on itself, or the wave would wander off.
        slip[i] -= (a * amp * f / SR) as f32;
        let burst = (1.0 - last * f / SR * 5.0).max(0.0);
        rosin[i] = (g.w() * a * (0.014 + 0.06 * burst) * (0.5 + 2.2 * fresh)) as f32;
    }
    let mut y = 0.0;
    let (mut l1, mut l2, mut hair, mut floor) = (Lp1::new(3000.0), Lp1::new(6000.0), Biquad::hp(1100.0, 0.6), Svf::default());
    let mut out = slip;
    for i in 0..n {
        y = y * 0.9994 + out[i] as f64;
        if i % 32 == 0 {
            let a = (a[i] as f64).min(1.1);
            floor.set(f[i] as f64 * 0.62, 0.8);
            // The top strings are thin and keep their overtones even when bowed softly.
            let top = lerp(open.0, open.1, a).max(3.2 * f[i] as f64).min(16_000.0);
            l1.set(top);
            l2.set((2.0 * top).min(20_000.0));
        }
        out[i] = l2.run(l1.run(floor.run(y).2 + hair.run(rosin[i] as f64))) as f32;
    }
    out
}

fn boxed(b: &Bowed, x: &Stereo) -> Stereo {
    let mut s = b.body.apply(b.name, 1.0, x);
    s.eq(Biquad::hp(b.floor, 0.8));
    s
}

/// Long bows. A section divides itself among its lines; `trem` above 0 has every
/// player shiver on the string at a speed of their own.
pub fn bowed(lines: &[Vec<Ev>], b: &Bowed, trem: f64, len: usize, g: &Rng) -> Stereo {
    let mut s = Stereo::new(len);
    let each = (b.n / lines.len().max(1)).max(2);
    for (q, ev) in lines.iter().enumerate() {
        for n in 0..each {
            let g = g.fork();
            let m = Manner {
                attack: 0.085 * g.jit(0.2),
                release: 0.15,
                gap: 0.55,
                vib_rate: 5.7 * g.jit(0.07),
                vib_cents: b.vib * g.jit(0.2) * (1.0 - trem),
                vib_amp: 0.03,
                scoop: 12.0,
            };
            let (late, det) = (if n == 0 { 0.0 } else { g.r(0.0, 0.024) }, cents(g.g().clamp(-1.7, 1.7) * 5.0));
            let mut x = vec![0f32; len];
            for mut h in hands(ev, &m, late, &g) {
                h.f.iter_mut().for_each(|f| *f *= det as f32);
                if trem > 0.0 {
                    let (rate, mut ph) = (13.2 * g.jit(0.07), g.f());
                    let mut wob = Drift::new(4.0, &g);
                    for i in 0..h.a.len() {
                        ph += rate * (1.0 + 0.08 * wob.next()) / SR;
                        // The bow turns round: a dip, and the hair bites again.
                        let e = (PI * ph.fract()).sin().powf(0.6);
                        h.a[i] *= lerp(1.0, 0.25 + 0.85 * e, trem) as f32;
                        h.rough[i] = h.rough[i].max((trem * 0.4 * (1.0 - e)) as f32);
                    }
                }
                let y = saw(&h.f, &h.a, &h.rough, b.open, &g);
                lay(&mut x, h.start, &y, &h.g);
            }
            let k = seat(q * each + n, each * lines.len(), &g);
            s.put(ns(0.0015 * g.f()), &x, k * b.width, 1.0 / (each as f64).sqrt());
        }
    }
    boxed(b, &s)
}

/// Short bows thrown at the string: each note a bite, a tenth of a second of hair,
/// and what the string has to say afterwards.
pub fn spicc(ev: &[Ev], b: &Bowed, len: usize, g: &Rng) -> Stereo {
    let mut s = Stereo::new(len);
    let seats: Vec<(f64, f64, f64)> = (0..b.n).map(|n| (seat(n, b.n, g) * b.width, cents(g.g().clamp(-1.7, 1.7) * 4.5), if n < 2 { 0.0 } else { g.r(0.0, 0.007) })).collect();
    for e in ev {
        let f0 = hz(e.p);
        let v = e.v.clamp(0.05, 1.15);
        let ring = (b.ring * (220.0 / f0).powf(0.45)).clamp(0.12, 0.6);
        for (pan, det, late) in &seats {
            let hold = (e.d * 0.55).clamp(0.040, 0.085) * g.jit(0.10);
            let n = ns(hold + ring * 0.75);
            let (mut f, mut a, mut rough) = (vec![0f32; n], vec![0f32; n], vec![0f32; n]);
            let (rise, touch) = (0.0065 * (1.5 - 0.6 * v) * g.jit(0.15), v.powf(1.25) * g.jit(0.09) * e.g);
            // A hard stroke pulls the string a little sharp before it settles.
            let (f1, pull) = (f0 * det * cents(g.g() * 2.0), 14.0 * v);
            for i in 0..n {
                let t = i as f64 / SR;
                let e = if t < hold { 0.82 + 0.4 * (-t / 0.018).exp() } else { 0.82 * (-(t - hold) * 6.9 / ring).exp() };
                a[i] = (touch * smooth(t / rise) * e) as f32;
                f[i] = (f1 * (1.0 + pull * 0.000_578 * (-t / 0.03).exp())) as f32;
                rough[i] = (0.03 + 0.97 * (-t / 0.014).exp()) as f32;
            }
            let mut y = saw(&f, &a, &rough, b.open, g);
            fade(&mut y, 0.0, 0.02);
            s.put(ns((e.t + late + 0.0018 * g.g().clamp(-1.5, 1.5)).max(0.0)), &y, *pan, 1.0 / (b.n as f64).sqrt());
        }
    }
    boxed(b, &s)
}

// --------------------------------------------------------------------- brass

pub struct Brass {
    /// Players to a line.
    pub n: usize,
    /// Hz below which the bell lets less and less out.
    pub bell: f64,
    /// Where cup and bell like to sound: Hz, sharpness, dB.
    pub cup: [(f64, f64, f64); 2],
    /// What is left of the top, in Hz, when blown hard.
    pub top: f64,
    /// How far the wave steepens when blown hard; at 1 it breaks.
    pub edge: f64,
    pub attack: f64,
    pub width: f64,
}
pub const HORNS: Brass = Brass { n: 6, bell: 330.0, cup: [(420.0, 1.1, 3.5), (850.0, 1.3, 3.0)], top: 4600.0, edge: 0.96, attack: 0.055, width: 0.6 };
pub const TROMBONES: Brass = Brass { n: 5, bell: 430.0, cup: [(580.0, 1.1, 3.0), (1500.0, 1.4, 3.0)], top: 9000.0, edge: 1.06, attack: 0.042, width: 0.55 };
pub const TUBAS: Brass = Brass { n: 3, bell: 170.0, cup: [(240.0, 1.0, 3.0), (560.0, 1.2, 3.0)], top: 4000.0, edge: 1.0, attack: 0.055, width: 0.3 };
pub const TRUMPETS: Brass = Brass { n: 4, bell: 900.0, cup: [(1250.0, 1.2, 3.0), (2500.0, 1.3, 2.5)], top: 11000.0, edge: 1.0, attack: 0.036, width: 0.5 };

/// Lips on the end of a long tube. The louder it is blown, the more the crests of
/// the wave run ahead of its troughs, until it breaks like surf: the brass in brass.
fn lips(f: &[f32], a: &[f32], rough: &[f32], edge: f64, top: f64, g: &Rng) -> Buf {
    let (mut ph, mut y1, mut y2) = (g.f(), 0.0f64, 0.0f64);
    // The bright part comes a moment after the loud part.
    let (mut lag, mut grit, mut hiss, mut lid) = (Lp1::new(5.0), Lp1::new(700.0), Biquad::bp(1700.0, 0.6), Svf::default());
    let mut k = 0.0;
    (0..f.len())
        .map(|i| {
            let (a, fresh) = (a[i] as f64, rough[i] as f64);
            let open = lag.run(a);
            // Uneven lips: a little always, a lot in the first few periods.
            let step = f[i] as f64 / (2.0 * SR) * (1.0 + grit.run(g.w()) * (0.012 + 0.06 * fresh));
            if i % 16 == 0 {
                k = (edge * (0.30 + 0.72 * open)).min(1.12);
                lid.set(top * (0.25 + 0.80 * open), 0.6);
            }
            let mut y = 0.0;
            for _ in 0..2 {
                ph += step;
                let z = (TAU * ph + k * 0.5 * (y1 + y2)).sin();
                (y2, y1) = (y1, z);
                y += 0.5 * z;
            }
            let air = hiss.run(g.w()) * a * (0.012 + 0.09 * fresh);
            lid.run(y * a + air).0 as f32
        })
        .collect()
}
fn horn_out(x: &mut Buf, bell: f64, cup: &[(f64, f64, f64)], g: &Rng) {
    let size = g.jit(0.035);
    let mut low = Lp1::new(bell * size);
    x.iter_mut().for_each(|s| *s -= low.run(*s as f64) as f32 * 0.93);
    for (f, q, gain) in cup {
        bump(x, f * size * g.jit(0.02), *q, *gain);
    }
}

pub fn brass(lines: &[Vec<Ev>], b: &Brass, len: usize, g: &Rng) -> Stereo {
    let mut s = Stereo::new(len);
    for (q, ev) in lines.iter().enumerate() {
        for n in 0..b.n {
            let g = g.fork();
            let m = Manner { attack: b.attack * g.jit(0.12), release: 0.10, gap: 0.72, vib_rate: 5.0 * g.jit(0.08), vib_cents: 4.0, vib_amp: 0.02, scoop: 40.0 };
            let (late, det) = (if n == 0 { 0.0 } else { g.r(0.0, 0.015) }, cents(g.g().clamp(-1.7, 1.7) * 4.0));
            let mut x = vec![0f32; len];
            for mut h in hands(ev, &m, late, &g) {
                h.f.iter_mut().for_each(|f| *f *= det as f32);
                // Tongued notes start with a push.
                h.a.iter_mut().zip(&h.rough).for_each(|(a, r)| *a *= 1.0 + 0.30 * r);
                let y = lips(&h.f, &h.a, &h.rough, b.edge * g.jit(0.06), b.top, &g);
                lay(&mut x, h.start, &y, &h.g);
            }
            horn_out(&mut x, b.bell, &b.cup, &g);
            s.put(ns(0.002 * g.f()), &x, seat(q * b.n + n, b.n * lines.len(), &g) * b.width, 1.0 / (b.n as f64).sqrt());
        }
    }
    s
}

/// The sound every trailer is allowed once a minute: a wall of low brass that opens
/// like a gate. Under it a stag beetle draws its file at the pitch of the chord.
/// `Ev::p` is the root.
pub fn braam(ev: &[Ev], len: usize, g: &Rng) -> Stereo {
    let mut s = Stereo::new(len);
    for e in ev {
        let (rel, n) = (0.5, ns(e.d + 1.6));
        let mut wall = Stereo::new(n);
        let stack: [(f64, f64, usize); 5] = [(-12.0, 0.8, 3), (0.0, 1.0, 5), (7.0, 0.62, 4), (12.0, 0.75, 4), (19.0, 0.30, 3)];
        for (iv, level, players) in stack {
            // Very low roots start an octave up.
            let p = if e.p + iv < 25.5 { e.p + iv + 12.0 } else { e.p + iv };
            for k in 0..players {
                let g = g.fork();
                let (det, late) = (g.g().clamp(-1.6, 1.6) * 7.0, if k == 0 { 0.0 } else { g.r(0.0, 0.02) });
                let (mut wob, mut growl) = (Drift::new(3.0, &g), Drift::new(27.0, &g));
                let (mut f, mut a, mut rough) = (vec![0f32; n], vec![0f32; n], vec![0f32; n]);
                for i in 0..n {
                    let t = i as f64 / SR - late;
                    if t <= 0.0 {
                        f[i] = 100.0;
                        continue;
                    }
                    let over = (t - e.d).max(0.0);
                    // Up from below, and sagging as the breath runs out.
                    let bend = -110.0 * (-t / 0.045).exp() - 90.0 * smooth(over / 0.9) + det + 5.0 * wob.next();
                    f[i] = (hz(p) * cents(bend)) as f32;
                    let swell = 0.72 + 0.28 * smooth(t / 0.45) + 0.35 * (-t / 0.09).exp();
                    a[i] = (e.v * smooth(t / 0.035) * swell * (-over / rel * 2.6).exp() * (1.0 + 0.16 * growl.next() * smooth(t / 0.2))) as f32;
                    rough[i] = (-t / 0.05).exp() as f32;
                }
                let mut y = lips(&f, &a, &rough, 1.10 * g.jit(0.05), 9000.0, &g);
                horn_out(&mut y, 260.0, &[(360.0, 1.0, 2.0), (820.0, 1.2, 3.5), (1900.0, 1.2, 4.0)], &g);
                wall.put(0, &y, seat(k, players, &g) * if iv < 0.0 { 0.1 } else { 0.75 }, level / (players as f64).sqrt());
            }
        }
        // Blown harder than metal likes.
        let k = 0.5 / rms(&wall.l[..ns(e.d.min(1.0)).max(1)]).max(1e-6);
        for c in [&mut wall.l, &mut wall.r] {
            scale(c, k);
            warm(c, 2.2);
            // The file: teeth passing at the pitch of the root.
            let mut file = vec![0f32; n];
            let f = hz(if e.p > 40.0 { e.p } else { e.p + 12.0 });
            let body = [M(210.0, 0.05, 0.8), M(430.0, 0.035, 1.0), M(860.0, 0.02, 0.8), M(1750.0, 0.011, 0.5), M(3100.0, 0.007, 0.25)];
            let stroke = Syl { open: (0.75, 1.25), ..syl(0.01, e.d + 0.25, [f * 0.93, f, f], 1.0) };
            stridulate(&mut file, g, &body, &File { rough: 0.35, jitter: 0.012, hiss: 0.05, contact: 0.00010 }, &[stroke]);
            let r = 0.12 / rms(&file[..ns(e.d.min(1.0)).max(1)]).max(1e-6);
            add(c, 0, &file, r);
        }
        let i0 = ns(e.t);
        add(&mut s.l, i0, &wall.l, e.v * e.g);
        add(&mut s.r, i0, &wall.r, e.v * e.g);
    }
    s.eq(Biquad::hp(30.0, 0.7));
    s
}

// --------------------------------------------------------------------- choir

/// Five resonances of a throat (Hz, width, dB) for oo, oh and ah; from bass to soprano.
#[rustfmt::skip]
const THROAT: [[[(f64, f64, f64); 5]; 3]; 4] = [
    [[(350.0, 50.0, 0.0), (600.0, 80.0, -16.0), (2400.0, 110.0, -30.0), (2675.0, 120.0, -28.0), (2950.0, 130.0, -36.0)],
     [(400.0, 55.0, 0.0), (750.0, 80.0, -10.0), (2400.0, 110.0, -19.0), (2600.0, 120.0, -19.0), (2900.0, 130.0, -30.0)],
     [(600.0, 70.0, 0.0), (1040.0, 85.0, -6.0), (2250.0, 120.0, -9.0), (2450.0, 130.0, -10.0), (2750.0, 140.0, -18.0)]],
    [[(350.0, 50.0, 0.0), (640.0, 70.0, -17.0), (2700.0, 110.0, -20.0), (2900.0, 120.0, -17.0), (3300.0, 130.0, -27.0)],
     [(420.0, 55.0, 0.0), (800.0, 85.0, -9.0), (2600.0, 110.0, -13.0), (2800.0, 120.0, -13.0), (3050.0, 130.0, -25.0)],
     [(650.0, 80.0, 0.0), (1080.0, 95.0, -5.0), (2650.0, 130.0, -8.0), (2900.0, 140.0, -9.0), (3250.0, 150.0, -20.0)]],
    [[(340.0, 60.0, 0.0), (700.0, 75.0, -12.0), (2530.0, 170.0, -28.0), (3400.0, 180.0, -34.0), (4700.0, 200.0, -50.0)],
     [(450.0, 75.0, 0.0), (820.0, 90.0, -8.0), (2750.0, 130.0, -17.0), (3500.0, 150.0, -25.0), (4800.0, 180.0, -44.0)],
     [(780.0, 95.0, 0.0), (1150.0, 105.0, -4.0), (2800.0, 150.0, -15.0), (3500.0, 170.0, -24.0), (4900.0, 200.0, -40.0)]],
    [[(360.0, 70.0, 0.0), (720.0, 80.0, -13.0), (2700.0, 180.0, -30.0), (3800.0, 200.0, -38.0), (4950.0, 220.0, -52.0)],
     [(470.0, 80.0, 0.0), (850.0, 95.0, -9.0), (2830.0, 140.0, -19.0), (3800.0, 170.0, -26.0), (4950.0, 190.0, -46.0)],
     [(830.0, 100.0, 0.0), (1200.0, 110.0, -5.0), (2900.0, 160.0, -17.0), (3900.0, 190.0, -22.0), (4950.0, 210.0, -40.0)]],
];
pub struct Chorus {
    /// Singers to a line.
    pub n: usize,
    /// 0 to 1: how much of the upper throat they use.
    pub effort: f64,
    pub attack: f64,
    /// How hard a fresh note begins, on the click of a mandible.
    pub bite: f64,
}
/// `vowel` runs from 0 (oo) over 1 (oh) to 2 (ah), over seconds.
pub fn chorus(lines: &[Vec<Ev>], c: &Chorus, vowel: &Curve, len: usize, g: &Rng) -> Stereo {
    const DESKS: usize = 3;
    let mut s = Stereo::new(len);
    for (q, ev) in lines.iter().enumerate().filter(|(_, l)| !l.is_empty()) {
        let mean = ev.iter().map(|e| e.p).sum::<f64>() / ev.len() as f64;
        let throat = &THROAT[if mean < 51.0 { 0 } else if mean < 60.0 { 1 } else if mean < 68.5 { 2 } else { 3 }];
        for desk in 0..DESKS {
            let g = g.fork();
            let (mut x, mut air, mut tune) = (vec![0f32; len], vec![0f32; len], vec![0f32; len]);
            for n in 0..c.n.div_ceil(DESKS) {
                let g = g.fork();
                let m = Manner {
                    attack: c.attack * g.jit(0.2),
                    release: 0.22 * g.jit(0.15),
                    gap: 0.30,
                    vib_rate: g.r(4.9, 6.1),
                    vib_cents: g.r(16.0, 34.0),
                    vib_amp: 0.06,
                    scoop: g.r(15.0, 45.0),
                };
                let (late, det) = (if n + desk == 0 { 0.0 } else { g.r(0.0, 0.035) }, cents(g.g().clamp(-1.8, 1.8) * 7.0));
                for h in hands(ev, &m, late, &g) {
                    let (mut ph, mut flutter) = (g.f(), Drift::new(21.0, &g));
                    for i in 0..h.f.len().min(len.saturating_sub(h.start)) {
                        let (f, a) = (h.f[i] as f64 * det, (h.a[i] * h.g[i]) as f64);
                        if n == 0 {
                            tune[h.start + i] = f as f32;
                        }
                        ph += f / SR;
                        let shiver = 1.0 + 0.16 * flutter.next();
                        if ph >= 1.0 {
                            ph -= 1.0;
                            impulse(&mut x, (h.start + i) as f64 - ph * SR / f + g.g() * 0.005 * SR / f, a * shiver * g.jit(0.05) * (220.0 / f).sqrt());
                        }
                        air[h.start + i] += (g.w() * a * (0.010 + 0.05 * c.bite * h.rough[i] as f64)) as f32;
                    }
                }
            }
            // The throat. Every other resonance is turned over, as in a real one,
            // which keeps the valleys between them shallow.
            let size = 0.95 + 0.10 * desk as f64 / (DESKS - 1) as f64;
            let (mut f, mut gain) = (vec![Svf::default(); 5], [0.0; 5]);
            let (mut wander, mut fold, mut round) = (Drift::new(0.7, &g), Lp1::new(420.0), Biquad::lp(5200.0, 0.6));
            for i in 0..len {
                let w = wander.next();
                if i % 128 == 0 {
                    let v = (vowel.at(i as f64 / SR) + 0.12 * w).clamp(0.0, 1.999);
                    let (lo, fr) = (v as usize, v.fract());
                    for k in 0..5 {
                        let (p, r) = (throat[lo][k], throat[lo + 1][k]);
                        let mut c0 = lerp(p.0, r.0, fr) * size;
                        if k == 0 {
                            // High notes pull the first resonance up with them.
                            c0 = c0.max(tune[i] as f64 * 1.03);
                        }
                        f[k].set(c0, c0 / (lerp(p.1, r.1, fr) * 1.25));
                        gain[k] = db(lerp(p.2, r.2, fr) + if k > 1 { 7.0 * (c.effort - 0.4) } else { 0.0 }) * if k % 2 == 0 { 1.0 } else { -1.0 };
                    }
                }
                // The folds close softly: the source itself falls towards the top.
                let v = fold.run(x[i] as f64);
                let (v, n) = (0.25 * x[i] as f64 + v, air[i] as f64);
                let mut o = 0.12 * v + 0.3 * n;
                for k in 0..5 {
                    o += f[k].run(v + 3.0 * n).1 * gain[k];
                }
                x[i] = round.run(o) as f32;
            }
            // Consonants, for those who have no tongue.
            if c.bite > 0.0 {
                let p = peak(&x);
                for (_, e) in ev.iter().enumerate().filter(|(i, _)| *i == 0 || ev[i - 1].fl & crate::inst::SLUR == 0) {
                    for _ in 0..3 {
                        let plate = shell(&g, g.lr(900.0, 1700.0), 6, 0.022);
                        strike(&mut x, e.t + g.r(0.0, 0.02), &plate, 0.00012, p * c.bite * e.v * g.r(0.15, 0.4));
                    }
                }
            }
            s.put(0, &x, seat(q * DESKS + desk, DESKS * lines.len(), &g) * 0.9, 1.0);
        }
    }
    s.eq(Biquad::hp(75.0, 0.6));
    s
}

// --------------------------------------------------------------------- drums

/// A hand or a stick on hide: noise the hide lets through.
fn slap(o: &mut [f32], g: &Rng, t: f64, f: f64, q: f64, d: f64, amp: f64) {
    let (mut s, i0) = (Svf::default(), ns(t));
    s.set(f, q);
    for i in 0..ns(d * 2.2) {
        if i0 + i >= o.len() {
            break;
        }
        let t = i as f64 / SR;
        let (l, b, _) = s.run(g.w() * (t / 0.0008).min(1.0) * (-t * 4.0 / d).exp());
        o[i0 + i] += ((0.5 * l + b) * amp) as f32;
    }
}
/// One stroke on a barrel drum: `f` its lowest mode, `t60` how long that rings,
/// `v` how hard, `stick` how much wood is heard.
pub fn barrel(o: &mut [f32], g: &Rng, t: f64, f: f64, t60: f64, v: f64, stick: f64) {
    // Circular hide over air: Hz over the lowest, ringing, strength when struck off centre.
    const HIDE: [(f64, f64, f64); 13] = [
        (1.0, 1.0, 1.0),
        (1.59, 0.62, 0.62),
        (2.14, 0.48, 0.50),
        (2.30, 0.44, 0.52),
        (2.65, 0.37, 0.40),
        (2.92, 0.33, 0.36),
        (3.16, 0.30, 0.30),
        (3.50, 0.26, 0.28),
        (3.65, 0.24, 0.22),
        (4.06, 0.21, 0.22),
        (4.60, 0.17, 0.18),
        (5.13, 0.14, 0.15),
        (6.20, 0.10, 0.12),
    ];
    let (v, tc) = (v.clamp(0.03, 1.25), lerp(0.0036, 0.0012, v.min(1.0)));
    let a = v.powf(1.35);
    // Soft strokes come from the hand, hard ones from the wood.
    let stick = stick * v.powi(2);
    for (r, d, m) in HIDE {
        let fr = f * r * g.jit(0.008);
        let k = m * g.r(0.6, 1.25) / (1.0 + (2.0 * fr * tc).powi(2)).sqrt() * lerp(0.7, 1.15, v.min(1.0)).powf(r - 1.0);
        ring(o, t, M(fr, t60 * d * g.jit(0.07), k), a, tc * 0.8, 0.12 * v / r.sqrt(), 0.030);
    }
    // The staves answer, short and woody.
    strike(o, t, &[M(f * 3.4 * g.jit(0.03), 0.10, 0.34), M(f * 5.2 * g.jit(0.03), 0.075, 0.28), M(f * 7.7 * g.jit(0.03), 0.05, 0.22)], 0.0005, a);
    slap(o, g, t, f * 6.5, 0.7, 0.045, a * 0.50);
    slap(o, g, t, 1500.0, 0.6, 0.016, a * 0.34 * stick);
    strike(o, t, &twig(g, 760.0 * g.jit(0.10), 0.016), 0.0002, a * 0.22 * stick);
    tick(o, g, t, 2400.0, 0.009, a * 0.20 * stick);
    slap(o, g, t, 3900.0, 0.45, 0.011, a * 0.45 * (stick - 0.8).max(0.0));
}

/// How far behind the beat the others are, once the first of them is on it.
fn straggle(i: usize, spread: f64, g: &Rng) -> f64 {
    if i == 0 { 0.0 } else { spread * g.f().powf(1.4) }
}
/// Whole rows of players, one letter per stroke (the character code in `Ev::p`).
///
///   O  the giants, three of them; tuned to the pitch in `Ev::fl` if there is one
///   B  big barrels, five        T  middle drums, eight       S  small tight ones, six
///   R  sticks on rims, seven    K  sixteen pairs of mandibles at once
///   c  a few mandibles          f  many small feet
///   h H  files, short and long  A  anvils                    P  plates of armour
///   Z  a thousand wing cases
pub fn horde(ev: &[Ev], len: usize, g: &Rng) -> Stereo {
    let mut s = Stereo::new(len);
    for e in ev {
        let v = e.v.clamp(0.03, 1.25);
        let a = v.powf(1.3);
        let mut row = |n: usize, spread: f64, wide: f64, sec: f64, play: &dyn Fn(&mut Buf, usize)| {
            for i in 0..n {
                let mut o = zeros(sec);
                play(&mut o, i);
                fade(&mut o, 0.0, 0.04);
                s.put(ns(e.t + straggle(i, spread, g)), &o, seat(i, n, g) * wide, 1.0 / (n as f64).sqrt());
            }
        };
        match e.p as u8 as char {
            'O' => {
                let f = if e.fl > 0 { hz(e.fl as f64) } else { 49.0 };
                row(3, 0.007, 0.35, 2.4, &|o, i| barrel(o, g, 0.0, f * [1.0, 1.012, 0.99][i], 1.7 * g.jit(0.08), v, 2.2))
            }
            'B' => row(5, 0.010, 0.6, 1.6, &|o, i| barrel(o, g, 0.0, [73.0, 68.0, 77.0, 65.0, 80.0][i] * g.jit(0.01), 0.95 * g.jit(0.1), v * g.jit(0.08), 2.4)),
            'T' => row(8, 0.011, 0.9, 0.9, &|o, i| barrel(o, g, 0.0, [110.0, 104.0, 117.0, 98.0, 124.0, 107.0, 114.0, 101.0][i] * g.jit(0.012), 0.48 * g.jit(0.1), v * g.jit(0.10), 2.2)),
            'S' => row(6, 0.007, 0.8, 0.4, &|o, i| {
                barrel(o, g, 0.0, [262.0, 247.0, 281.0, 239.0, 294.0, 255.0][i] * g.jit(0.015), 0.16, v * g.jit(0.10), 1.1);
                slap(o, g, 0.0, 2600.0, 0.6, 0.020, a * 0.30);
            }),
            'R' => row(7, 0.009, 0.95, 0.2, &|o, _| {
                strike(o, 0.0, &twig(g, g.lr(620.0, 1050.0), 0.034), 0.00016, a * 0.9);
                tick(o, g, 0.0, 2000.0, 0.008, a * 0.25);
            }),
            'K' => row(16, 0.017, 1.0, 0.25, &|o, _| {
                let f = g.lr(620.0, 1500.0);
                strike(o, 0.0, &shell(g, f, 8, 0.034), 0.00012, a);
                strike(o, g.r(0.005, 0.012), &shell(g, f * 0.81, 8, 0.038), 0.00014, a * 0.8);
                strike(o, 0.0, &[M(f * 0.33, 0.05, 0.5)], 0.0005, a);
                slap(o, g, 0.0, 1300.0, 0.7, 0.030, a * 0.55);
            }),
            'c' => row(3, 0.004, 0.7, 0.12, &|o, _| {
                strike(o, 0.0, &shell(g, g.lr(1300.0, 2300.0), 6, 0.020), 0.0001, a);
                tick(o, g, 0.0, 3000.0, 0.005, a * 0.25);
            }),
            'f' => row(9, 0.055, 1.0, 0.08, &|o, _| {
                strike(o, 0.0, &[M(g.lr(1500.0, 3000.0), 0.009, 1.0), M(g.lr(330.0, 620.0), 0.016, 0.9)], 0.00018, a * g.r(0.4, 1.0));
                tick(o, g, 0.0, 3000.0, 0.004, a * 0.2);
            }),
            'h' | 'H' => {
                let long = e.p as u8 == b'H';
                let d = if long { 0.17 } else { 0.042 };
                row(4, 0.005, 0.9, d + 0.08, &|o, _| {
                    let body = [M(3300.0 * g.jit(0.08), 0.008, 0.6), M(5200.0 * g.jit(0.08), 0.007, 1.0), M(7600.0 * g.jit(0.08), 0.005, 0.8), M(10500.0, 0.004, 0.5)];
                    let r = g.r(150.0, 210.0);
                    stridulate(o, g, &body, &File { rough: 0.6, jitter: 0.10, hiss: 0.9, contact: 0.00002 }, &[syl(0.0, d, [r, r * 1.4, r * 1.7], a * 0.05)]);
                })
            }
            'A' => row(3, 0.006, 0.5, 1.6, &|o, i| {
                // Quartz under a hammer: hard, dense, every mode a pair that beats.
                let f = [587.3, 880.0, 1174.7][i] * g.jit(0.004);
                for (r, t, m) in [(1.0, 0.9, 0.7), (1.52, 0.8, 0.8), (2.13, 0.75, 1.0), (2.77, 0.6, 0.8), (3.46, 0.5, 0.7), (4.32, 0.36, 0.55), (5.21, 0.28, 0.5), (6.7, 0.2, 0.4), (8.3, 0.12, 0.3)] {
                    for d in [0.9985, 1.0015] {
                        ring(o, 0.0, M(f * r * d * g.jit(0.002), t * g.jit(0.1), m * 0.5 * g.r(0.7, 1.2)), a, 0.0004, 0.0, 1.0);
                    }
                }
                strike(o, 0.0, &shell(g, 420.0, 9, 0.05), 0.0001, a * 0.8);
                tick(o, g, 0.0, 2500.0, 0.010, a * 0.4);
            }),
            'P' => row(5, 0.012, 0.8, 0.7, &|o, i| {
                let f = [196.0, 233.0, 175.0, 262.0, 220.0][i] * g.jit(0.02);
                strike(o, 0.0, &shell(g, f, 12, 0.20), 0.0002, a);
                strike(o, 0.012, &shell(g, f * 1.41, 11, 0.13), 0.0002, a * 0.7);
                tick(o, g, 0.0, 1700.0, 0.009, a * 0.25);
            }),
            'Z' => {
                // Plates of every size, thinly struck. The bright ones need a moment to wake.
                for side in 0..2 {
                    let mut o = zeros(4.2);
                    for k in 0..150 {
                        let x = (k as f64 + g.f()) / 150.0;
                        let f = 380.0 * (13500.0f64 / 380.0).powf(x.powf(0.72));
                        let t60 = 3.4 * (f / 380.0f64).powf(-0.30) * g.jit(0.15);
                        ring(&mut o, 0.0, M(f, t60, g.r(0.3, 1.0) * g.sign() * (f / 3000.0).powf(-0.12)), a * 0.12, 0.004 + 0.014 * x, 0.0, 1.0);
                    }
                    slap(&mut o, g, 0.0, 4200.0, 0.4, 0.12, a * 0.35);
                    fade(&mut o, 0.0, 0.6);
                    add(if side == 0 { &mut s.l } else { &mut s.r }, ns(e.t), &o, 1.0);
                }
            }
            c => panic!("no such stroke: {c}"),
        }
    }
    s
}

// ------------------------------------------------- wings, cicadas, the lowest notes

/// Pitch and loudness of a line in which tied notes slide into each other.
fn slide(ev: &[Ev], glide: f64, attack: f64, release: f64, len: usize) -> (Buf, Buf, Buf) {
    let (mut p, mut a, mut since) = (vec![0f32; len], vec![0f32; len], vec![9f32; len]);
    let mut now = ev.first().map_or(40.0, |e| e.p);
    for (k, e) in ev.iter().enumerate() {
        let tied = k > 0 && ev[k - 1].fl & crate::inst::SLUR != 0;
        let (from, i0) = (if tied { now } else { e.p }, ns(e.t));
        let on = e.fl & crate::inst::SLUR != 0 && k + 1 < ev.len();
        let n = if on { ns(ev[k + 1].t).saturating_sub(i0) } else { ns(e.d + release) };
        let next = ev.get(k + 1).map_or(len, |x| ns(x.t));
        for i in 0..n {
            if i0 + i >= len.min(next) {
                break;
            }
            let t = i as f64 / SR;
            p[i0 + i] = lerp(from, e.p, smooth(t / glide)) as f32;
            let up = if tied { 1.0 } else { smooth(t / attack) };
            let down = if on { 1.0 } else { smooth((e.d + release - t) / release) };
            a[i0 + i] = (e.v * e.g * up * down) as f32;
            since[i0 + i] = t as f32;
        }
        now = e.p;
    }
    // Pitch stays where it was in the gaps.
    let mut last = ev.first().map_or(40.0, |e| e.p) as f32;
    for x in p.iter_mut() {
        if *x == 0.0 { *x = last } else { last = *x }
    }
    (p, a, since)
}
/// Hornets for a double bass: `n` of them beat one line and slide from note to note.
/// `throat` is how far they open up at the start of each note.
pub fn hum(ev: &[Ev], n: usize, glide: f64, throat: f64, len: usize, g: &Rng) -> Stereo {
    let (p, a, since) = slide(ev, glide, 0.014, 0.05, len);
    let mut s = Stereo::new(len);
    for k in 0..n {
        let g = g.fork();
        let det = if k == 0 { 0.0 } else { g.g().clamp(-1.5, 1.5) * 8.0 };
        let (mut exc, mut wind) = (vec![0f32; len], vec![0f32; len]);
        let (mut ph, mut up, mut amp, mut wob) = (g.f(), false, 1.0, Drift::new(3.0, &g));
        for i in 0..len {
            let e = a[i] as f64;
            let w = wob.next();
            if e < 1e-5 {
                continue;
            }
            let f = hz(p[i] as f64) * cents(det + 6.0 * w);
            ph += f / SR;
            // Down stroke and up stroke, never quite alike.
            if !up && ph >= 0.46 {
                up = true;
                impulse(&mut exc, i as f64 - (ph - 0.46) * SR / f, -0.62 * amp * e);
            }
            if ph >= 1.0 {
                ph -= 1.0;
                up = false;
                amp = g.jit(0.06);
                impulse(&mut exc, i as f64 - ph * SR / f + g.g() * 0.004 * SR / f, amp * e);
            }
            wind[i] = (g.w() * e * (PI * ph).sin().powi(2)) as f32;
        }
        let (mut low, mut mid, mut hiss) = (Lp1::new(200.0), Lp1::new(800.0), Biquad::bp(2300.0, 0.6));
        let mut form = [Svf::default(), Svf::default(), Svf::default(), Svf::default()];
        let mut y = vec![0f32; len];
        for i in 0..len {
            if i % 32 == 0 {
                let o = 1.0 + throat * ((-since[i] as f64 / 0.10).exp() - 0.35);
                for (f, (c, q)) in form.iter_mut().zip([(300.0, 1.8), (690.0, 2.2), (1500.0, 2.2), (3200.0, 1.6)]) {
                    f.set(c * o.max(0.3) * (1.0 + 0.02 * k as f64), q);
                }
            }
            let x = exc[i] as f64;
            let mut o = mid.run(low.run(x)) * 30.0;
            for (f, g) in form.iter_mut().zip([13.0, 11.0, 7.0, 3.0]) {
                o += f.run(x).1 * g;
            }
            y[i] = (o + hiss.run(wind[i] as f64) * 0.10) as f32;
        }
        // The lowest notes stay in the middle.
        let mut deep = y.clone();
        Biquad::lp(130.0, 0.7).on(&mut deep);
        y.iter_mut().zip(&deep).for_each(|(y, d)| *y -= d);
        s.put(0, &deep, 0.0, 1.0 / (n as f64).sqrt());
        s.put(0, &y, seat(k, n, &g) * 0.7, 1.0 / (n as f64).sqrt());
    }
    let k = 0.35 / rms(&s.l).max(rms(&s.r)).max(1e-9);
    s.scale(k);
    warm(&mut s.l, 1.4);
    warm(&mut s.r, 1.4);
    s
}
/// The floor under the floor: one low voice with just enough overtones to be
/// missed where there is no woofer.
pub fn deep(ev: &[Ev], glide: f64, len: usize, g: &Rng) -> Stereo {
    let (p, a, _) = slide(ev, glide, 0.02, 0.09, len);
    let (mut ph, mut w) = (0.0, Drift::new(1.5, g));
    let mut x = vec![0f32; len];
    for i in 0..len {
        ph += hz(p[i] as f64) * cents(2.0 * w.next()) / SR;
        let y = (TAU * ph).sin() + 0.22 * (2.0 * TAU * ph + 0.5).sin() + 0.10 * (3.0 * TAU * ph).sin();
        x[i] = ((y * 1.4).tanh() * a[i] as f64) as f32;
    }
    Stereo { l: x.clone(), r: x }
}
/// Cicadas on a chord. Each buckles its drum at the pitch of its note, and ribs and
/// air sac ring far above, so that a chord hangs in the treble.
pub fn cicadas(ev: &[Ev], attack: f64, release: f64, len: usize, g: &Rng) -> Stereo {
    let mut s = Stereo::new(len);
    for e in ev {
        for _ in 0..4 {
            let g = g.fork();
            let (sac, beat) = (g.lr(1100.0, 6200.0), hz(e.p) * cents(g.g().clamp(-1.5, 1.5) * 6.0));
            let ribs = 4 + g.i(3);
            let n = ns(e.d + release);
            let mut exc = vec![0f32; n];
            let (mut ph, mut inward, mut slow, mut fast) = (g.f(), false, Drift::new(1.3, &g), Drift::new(17.0, &g));
            for i in 0..n {
                let t = i as f64 / SR;
                ph += beat * (1.0 + 0.002 * slow.next()) / SR;
                let env = smooth(t / attack) * smooth((e.d + release - t) / release) * e.v * e.g * (1.0 + 0.25 * fast.next());
                let half = ph.fract() >= 0.5;
                if half != inward {
                    inward = half;
                    if inward {
                        for q in 0..ribs {
                            impulse(&mut exc, i as f64 + q as f64 * SR / sac * g.jit(0.02), env * (0.5 + 0.5 * q as f64 / ribs as f64));
                        }
                    } else {
                        impulse(&mut exc, i as f64, -env * 0.5);
                    }
                }
            }
            let mut o = vec![0f32; n];
            for (r, t60, m) in [(1.0, 0.0075, 1.0), (1.93, 0.004, 0.35), (0.51, 0.010, 0.55)] {
                let mut res = Reso::new(sac * r, t60);
                o.iter_mut().zip(&exc).for_each(|(o, x)| *o += (res.run(*x as f64) * m) as f32);
            }
            s.put(ns(e.t), &o, g.r(-1.0, 1.0), (-((sac / 3000.0).ln()).powi(2)).exp());
        }
    }
    s
}
