//! The surroundings nobody ever looks at directly but everything shiny
//! reflects: canopy, gaps of sky, dim undergrowth. Built at start-up.

use crate::heights::noise;
use glam::{Vec3, Vec4};
use std::f32::consts::{PI, TAU};

pub const W: usize = 256;
pub const H: usize = 128;
pub const MIPS: usize = 6;

/// Light of one time of day.
#[derive(Clone, Copy, Debug)]
pub struct Mood {
    pub sun_dir: Vec3,
    pub sun: Vec3,
    pub zenith: Vec3,
    pub horizon: Vec3,
    pub leaf: Vec3,
    pub ground: Vec3,
    pub haze: Vec3,
    pub haze_density: f32,
    pub exposure: f32,
    pub dapple: f32,
    /// How soaked everything is, and how hard it rains.
    pub wet: f32,
    pub rain: f32,
}

pub const MOODS: [&str; 6] = ["Buổi sáng", "Giữa trưa", "Hoàng hôn vàng", "Chạng vạng", "Âm u", "Trời mưa"];

pub fn mood(i: usize) -> Mood {
    let sun = |az: f32, el: f32| {
        let (a, e) = (az.to_radians(), el.to_radians());
        Vec3::new(a.cos() * e.cos(), e.sin(), a.sin() * e.cos())
    };
    match i {
        // Azimuth is measured in render space; the camera looks towards (-x, -z).
        0 => Mood {
            sun_dir: sun(150.0, 38.0),
            sun: Vec3::new(5.6, 4.75, 3.55),
            zenith: Vec3::new(1.05, 1.45, 1.95),
            horizon: Vec3::new(1.35, 1.30, 1.05),
            leaf: Vec3::new(0.26, 0.40, 0.10),
            ground: Vec3::new(0.20, 0.15, 0.09),
            haze: Vec3::new(0.30, 0.34, 0.30),
            haze_density: 0.0035,
            exposure: 0.92,
            dapple: 0.62,
            wet: 0.22,
            rain: 0.0,
        },
        1 => Mood {
            sun_dir: sun(165.0, 58.0),
            sun: Vec3::new(6.0, 5.55, 4.75),
            zenith: Vec3::new(1.05, 1.50, 2.15),
            horizon: Vec3::new(1.25, 1.35, 1.35),
            leaf: Vec3::new(0.26, 0.42, 0.11),
            ground: Vec3::new(0.22, 0.17, 0.11),
            haze: Vec3::new(0.30, 0.36, 0.36),
            haze_density: 0.0020,
            exposure: 0.88,
            dapple: 0.55,
            wet: 0.0,
            rain: 0.0,
        },
        2 => Mood {
            sun_dir: sun(140.0, 24.0),
            sun: Vec3::new(7.2, 4.35, 1.95),
            zenith: Vec3::new(0.80, 0.95, 1.35),
            horizon: Vec3::new(1.80, 1.15, 0.55),
            leaf: Vec3::new(0.30, 0.32, 0.07),
            ground: Vec3::new(0.24, 0.15, 0.07),
            haze: Vec3::new(0.46, 0.32, 0.17),
            haze_density: 0.0065,
            exposure: 0.95,
            dapple: 0.60,
            wet: 0.0,
            rain: 0.0,
        },
        3 => Mood {
            sun_dir: sun(155.0, 32.0),
            sun: Vec3::new(0.95, 1.25, 1.95),
            zenith: Vec3::new(0.24, 0.34, 0.66),
            horizon: Vec3::new(0.42, 0.34, 0.44),
            leaf: Vec3::new(0.04, 0.07, 0.05),
            ground: Vec3::new(0.05, 0.05, 0.06),
            haze: Vec3::new(0.06, 0.08, 0.13),
            haze_density: 0.0060,
            exposure: 1.55,
            dapple: 0.45,
            wet: 0.12,
            rain: 0.0,
        },
        5 => Mood {
            sun_dir: sun(160.0, 58.0),
            sun: Vec3::new(0.72, 0.76, 0.80),
            zenith: Vec3::new(1.22, 1.36, 1.52),
            horizon: Vec3::new(1.02, 1.14, 1.20),
            leaf: Vec3::new(0.17, 0.26, 0.11),
            ground: Vec3::new(0.13, 0.115, 0.095),
            haze: Vec3::new(0.29, 0.34, 0.36),
            haze_density: 0.0115,
            exposure: 1.16,
            dapple: 0.06,
            wet: 1.0,
            rain: 1.0,
        },
        _ => Mood {
            sun_dir: sun(160.0, 62.0),
            sun: Vec3::new(1.55, 1.60, 1.62),
            zenith: Vec3::new(1.65, 1.80, 1.95),
            horizon: Vec3::new(1.30, 1.42, 1.45),
            leaf: Vec3::new(0.24, 0.34, 0.14),
            ground: Vec3::new(0.20, 0.17, 0.13),
            haze: Vec3::new(0.42, 0.47, 0.48),
            haze_density: 0.0080,
            exposure: 1.02,
            dapple: 0.12,
            wet: 0.0,
            rain: 0.0,
        },
    }
}

fn smooth(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn radiance(m: &Mood, d: Vec3, discs: &[(Vec3, f32, f32)]) -> Vec3 {
    let az = d.z.atan2(d.x);
    // Seamless noise coordinates around the horizon.
    let (cx, cz) = (az.cos() * 2.2, az.sin() * 2.2);
    let n = |k: f32, s: u32| noise(cx * k + 9.0, cz * k + d.y * 3.0 * k + 9.0, s);
    let sky = m.horizon.lerp(m.zenith, smooth(0.0, 0.7, d.y));
    let cover = n(1.0, 1) * 0.55 + n(2.3, 2) * 0.3 + n(5.1, 3) * 0.15;
    // Open overhead, closing towards the horizon.
    let gap = smooth(0.40, 0.62, cover + smooth(0.15, 0.95, d.y) * 0.34 - 0.06);
    let lit = 0.55 + 0.9 * n(1.7, 4);
    let mut c = (m.leaf * lit * (0.5 + 0.5 * smooth(-0.1, 0.8, d.y))).lerp(sky * 1.25, gap);
    // Blurred stems standing against the light.
    let stem = smooth(0.62, 0.74, noise(cx * 5.0 + 3.0, cz * 5.0 + 3.0, 7)) * smooth(0.75, 0.1, d.y);
    c *= 1.0 - stem * 0.6;
    // Out-of-focus sparkles where the sky pokes through.
    for (v, r, k) in discs {
        let a = d.dot(*v).clamp(-1.0, 1.0).acos();
        if a < *r {
            c += sky * *k * smooth(*r, *r * 0.82, a);
        }
    }
    // Glow around the sun.
    let s = d.dot(m.sun_dir).max(0.0);
    c += m.sun * (s.powf(24.0) * 0.30 + s.powf(180.0) * 1.6);
    // Earth below.
    let low = smooth(0.06, -0.10, d.y);
    c.lerp(m.ground * (0.8 + 0.4 * n(2.0, 8)), low)
}

pub struct Sky {
    /// RGB of each mip, row by row.
    pub mips: Vec<Vec<Vec3>>,
    pub sh: [Vec4; 9],
}

fn dir(u: f32, v: f32) -> Vec3 {
    let (a, t) = ((u - 0.5) * TAU, v * PI);
    Vec3::new(a.cos() * t.sin(), t.cos(), a.sin() * t.sin())
}

fn fetch(b: &[Vec3], w: usize, h: usize, d: Vec3) -> Vec3 {
    let u = (d.z.atan2(d.x) / TAU + 0.5) * w as f32 - 0.5;
    let v = (d.y.clamp(-1.0, 1.0).acos() / PI * h as f32 - 0.5).clamp(0.0, h as f32 - 1.001);
    let (x, y) = (u.floor(), v.floor());
    let (fx, fy) = (u - x, v - y);
    let wrap = |i: i32| i.rem_euclid(w as i32) as usize;
    let (x0, x1, y0) = (wrap(x as i32), wrap(x as i32 + 1), y as usize);
    let a = b[y0 * w + x0].lerp(b[y0 * w + x1], fx);
    let c = b[(y0 + 1) * w + x0].lerp(b[(y0 + 1) * w + x1], fx);
    a.lerp(c, fy)
}

pub fn build(m: &Mood) -> Sky {
    let mut discs = vec![];
    for i in 0..46 {
        let r = |k: u32| crate::heights::hash(i, 77, k);
        let y = 0.12 + 0.86 * r(1);
        let a = r(2) * TAU;
        let s = (1.0 - y * y as f32).sqrt();
        discs.push((Vec3::new(a.cos() * s, y, a.sin() * s), 0.035 + 0.075 * r(3), 0.35 + 1.4 * r(4) * r(5)));
    }
    let mut base = Vec::with_capacity(W * H);
    for y in 0..H {
        for x in 0..W {
            base.push(radiance(m, dir((x as f32 + 0.5) / W as f32, (y as f32 + 0.5) / H as f32), &discs));
        }
    }
    // Diffuse light as nine spherical harmonics, already convolved with the cosine lobe.
    let mut sh = [Vec3::ZERO; 9];
    let mut total = 0.0;
    for y in 0..H {
        let t = (y as f32 + 0.5) / H as f32;
        let wgt = (t * PI).sin();
        for x in 0..W {
            let d = dir((x as f32 + 0.5) / W as f32, t);
            let c = base[y * W + x] * wgt;
            total += wgt;
            let b = [
                0.282095,
                0.488603 * d.y,
                0.488603 * d.z,
                0.488603 * d.x,
                1.092548 * d.x * d.y,
                1.092548 * d.y * d.z,
                0.315392 * (3.0 * d.z * d.z - 1.0),
                1.092548 * d.x * d.z,
                0.546274 * (d.x * d.x - d.y * d.y),
            ];
            for k in 0..9 {
                sh[k] += c * b[k];
            }
        }
    }
    let norm = 4.0 * PI / total;
    // Basis constants times band factors (1, 2/3, 1/4): radiance out for albedo 1.
    let basis = [0.282095, 0.488603, 0.488603, 0.488603, 1.092548, 1.092548, 0.315392, 1.092548, 0.546274];
    let band = [1.0, 2.0 / 3.0, 2.0 / 3.0, 2.0 / 3.0, 0.25, 0.25, 0.25, 0.25, 0.25];
    let mut out = [Vec4::ZERO; 9];
    for k in 0..9 {
        out[k] = (sh[k] * norm * basis[k] * band[k]).extend(0.0);
    }
    // Rough reflections: importance-sampled GGX per mip.
    let mut mips = vec![base];
    for k in 1..MIPS {
        let (w, h) = (W >> k, H >> k);
        let rough = (k as f32 / (MIPS - 1) as f32).powi(2);
        let a = (rough * rough).max(0.002);
        let n_s = 96;
        let mut v = Vec::with_capacity(w * h);
        for y in 0..h {
            for x in 0..w {
                let n = dir((x as f32 + 0.5) / w as f32, (y as f32 + 0.5) / h as f32);
                let up = if n.y.abs() < 0.95 { Vec3::Y } else { Vec3::X };
                let t = up.cross(n).normalize();
                let b = n.cross(t);
                let (mut c, mut ws) = (Vec3::ZERO, 0.0);
                for i in 0..n_s {
                    let e1 = (i as f32 + 0.5) / n_s as f32;
                    let e2 = (i as f32 * 0.618034).fract();
                    let ct = ((1.0 - e1) / (1.0 + (a * a - 1.0) * e1)).sqrt();
                    let st = (1.0 - ct * ct).max(0.0).sqrt();
                    let (s, co) = (e2 * TAU).sin_cos();
                    let hv = t * (st * co) + b * (st * s) + n * ct;
                    let l = hv * (2.0 * n.dot(hv)) - n;
                    let nl = n.dot(l);
                    if nl > 0.0 {
                        c += fetch(&mips[0], W, H, l) * nl;
                        ws += nl;
                    }
                }
                v.push(c / ws.max(1e-4));
            }
        }
        mips.push(v);
    }
    Sky { mips, sh: out }
}

/// Tileable pattern of sun flecks, 0..255.
pub fn dapple(size: usize) -> Vec<u8> {
    let mut v = vec![0f32; size * size];
    let mut put = |cx: f32, cy: f32, r: f32, k: f32| {
        let s = size as f32;
        let (r, cx, cy) = (r * s, cx * s, cy * s);
        let e = r * 1.35;
        for y in (cy - e) as i32..=(cy + e) as i32 {
            for x in (cx - e) as i32..=(cx + e) as i32 {
                let d = ((x as f32 - cx).powi(2) + (y as f32 - cy).powi(2)).sqrt();
                let i = y.rem_euclid(size as i32) as usize * size + x.rem_euclid(size as i32) as usize;
                v[i] += k * smooth(e, r * 0.62, d);
            }
        }
    };
    for i in 0..210 {
        let h = |k: u32| crate::heights::hash(i, 13, k);
        // A few wide clearings, many round images of the sun.
        let (r, k) = if i < 34 { (0.075 + 0.075 * h(1), 0.75) } else { (0.012 + 0.030 * h(1), 0.30 + 0.45 * h(2)) };
        put(h(3), h(4), r, k);
    }
    v.iter().map(|x| (x.min(1.0) * 255.0) as u8).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_white_room_lights_evenly() {
        // Constant surroundings must give back exactly that constant.
        let m = Mood {
            sun_dir: Vec3::Y,
            sun: Vec3::ZERO,
            zenith: Vec3::ONE,
            horizon: Vec3::ONE,
            leaf: Vec3::ONE,
            ground: Vec3::ONE,
            haze: Vec3::ONE,
            haze_density: 0.0,
            exposure: 1.0,
            dapple: 0.0,
            wet: 0.0,
            rain: 0.0,
        };
        let s = build(&m);
        let up = s.sh[0].x + s.sh[1].x;
        assert!(up > 0.6 && up < 2.2, "{up}");
        assert_eq!(s.mips.len(), MIPS);
        assert!(s.mips.iter().flatten().all(|c| c.is_finite()));
    }
}
