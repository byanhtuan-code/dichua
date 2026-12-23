//! Smoothed terrain heights shared by the CPU (placing things) and the GPU.

use glam::{Vec2, Vec3};
use instar_sim::map::Map;

/// Samples per tile.
pub const FINE: usize = 4;

pub struct Heights {
    pub w: usize,
    pub h: usize,
    /// Samples per row and column.
    pub sw: usize,
    pub sh: usize,
    pub v: Vec<f32>,
}

fn spline(t: f32) -> [f32; 4] {
    let (t2, t3) = (t * t, t * t * t);
    [
        (1.0 - 3.0 * t + 3.0 * t2 - t3) / 6.0,
        (4.0 - 6.0 * t2 + 3.0 * t3) / 6.0,
        (1.0 + 3.0 * t + 3.0 * t2 - 3.0 * t3) / 6.0,
        t3 / 6.0,
    ]
}

pub fn hash(x: i32, y: i32, s: u32) -> f32 {
    let mut h = (x as u32).wrapping_mul(374761393) ^ (y as u32).wrapping_mul(668265263) ^ s.wrapping_mul(2147483647);
    h = (h ^ (h >> 13)).wrapping_mul(1274126177);
    ((h ^ (h >> 16)) & 0xffffff) as f32 / 16777216.0
}
pub fn noise(x: f32, y: f32, s: u32) -> f32 {
    let (ix, iy) = (x.floor(), y.floor());
    let (fx, fy) = (x - ix, y - iy);
    let (ux, uy) = (fx * fx * (3.0 - 2.0 * fx), fy * fy * (3.0 - 2.0 * fy));
    let (i, j) = (ix as i32, iy as i32);
    let a = hash(i, j, s) + (hash(i + 1, j, s) - hash(i, j, s)) * ux;
    let b = hash(i, j + 1, s) + (hash(i + 1, j + 1, s) - hash(i, j + 1, s)) * ux;
    a + (b - a) * uy
}

impl Heights {
    pub fn new(map: &Map) -> Heights {
        let (w, h) = (map.w as usize, map.h as usize);
        let (sw, sh) = (w * FINE + 1, h * FINE + 1);
        let mut s = Heights { w, h, sw, sh, v: vec![0.0; sw * sh] };
        s.refresh(map, 0, 0, w as i32, h as i32);
        s
    }

    /// Recompute samples for a tile rectangle (and the smoothing margin).
    pub fn refresh(&mut self, map: &Map, x: i32, y: i32, w: i32, h: i32) {
        let f = FINE as i32;
        let (x0, x1) = (((x - 2) * f).max(0), ((x + w + 2) * f).min(self.sw as i32 - 1));
        let (y0, y1) = (((y - 2) * f).max(0), ((y + h + 2) * f).min(self.sh as i32 - 1));
        let corner = |cx: i32, cy: i32| {
            let c = map.corner(cx.clamp(0, map.w), cy.clamp(0, map.h));
            map.elev[c] as f32 / 16.0
        };
        for sy in y0..=y1 {
            let (cy, ty) = (sy.div_euclid(f), sy.rem_euclid(f) as f32 / FINE as f32);
            let by = spline(ty);
            for sx in x0..=x1 {
                let (cx, tx) = (sx.div_euclid(f), sx.rem_euclid(f) as f32 / FINE as f32);
                let bx = spline(tx);
                let mut v = 0.0;
                for j in 0..4 {
                    for i in 0..4 {
                        v += bx[i] * by[j] * corner(cx + i as i32 - 1, cy + j as i32 - 1);
                    }
                }
                // Gentle unevenness that the simulation does not know about.
                let (px, py) = (sx as f32 / FINE as f32, sy as f32 / FINE as f32);
                v += (noise(px * 0.9, py * 0.9, 5) - 0.5) * 0.07 + (noise(px * 2.3, py * 2.3, 6) - 0.5) * 0.03;
                self.v[sy as usize * self.sw + sx as usize] = v;
            }
        }
    }

    pub fn at(&self, x: f32, y: f32) -> f32 {
        let q = |v: f32, n: usize| (v * FINE as f32).clamp(0.0, (n - 1) as f32 - 0.001);
        let (x, y) = (q(x, self.sw), q(y, self.sh));
        let (i, j) = (x as usize, y as usize);
        let (fx, fy) = (x - i as f32, y - j as f32);
        let k = j * self.sw + i;
        let a = self.v[k] + (self.v[k + 1] - self.v[k]) * fx;
        let b = self.v[k + self.sw] + (self.v[k + self.sw + 1] - self.v[k + self.sw]) * fx;
        a + (b - a) * fy
    }

    pub fn normal(&self, x: f32, y: f32, e: f32) -> Vec3 {
        Vec3::new(self.at(x - e, y) - self.at(x + e, y), 2.0 * e, self.at(x, y - e) - self.at(x, y + e)).normalize()
    }

    /// First hit of a ray with the ground.
    pub fn hit(&self, o: Vec3, d: Vec3) -> Option<Vec3> {
        if d.y >= -1e-4 {
            return None;
        }
        let top = 8.0;
        let mut t = ((top - o.y) / d.y).max(0.0);
        let end = (o.y + 1.0) / -d.y;
        let step = 0.12 / d.y.abs().max(0.2);
        while t < end {
            let p = o + d * t;
            if p.y <= self.at(p.x, p.z) {
                // Refine between the last two samples.
                let (mut a, mut b) = (t - step, t);
                for _ in 0..12 {
                    let m = (a + b) * 0.5;
                    let q = o + d * m;
                    if q.y <= self.at(q.x, q.z) {
                        b = m
                    } else {
                        a = m
                    }
                }
                return Some(o + d * b);
            }
            t += step;
        }
        None
    }
    pub fn inside(&self, p: Vec2) -> bool {
        p.x >= 0.0 && p.y >= 0.0 && p.x < self.w as f32 && p.y < self.h as f32
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use instar_sim::map::Map;

    #[test]
    fn flat_map_stays_nearly_flat_and_rays_land() {
        let mut m = Map::new(32, 32);
        m.elev.iter_mut().for_each(|e| *e = 32);
        let h = Heights::new(&m);
        for i in 0..200 {
            let (x, y) = (i as f32 * 0.16, 31.0 - i as f32 * 0.15);
            assert!((h.at(x, y) - 2.0).abs() < 0.08);
        }
        let o = Vec3::new(16.0, 12.0, 28.0);
        let p = h.hit(o, Vec3::new(0.0, -1.0, -1.0).normalize()).unwrap();
        assert!((p.y - 2.0).abs() < 0.1 && (p.z - 18.0).abs() < 0.2, "{p}");
    }
}
