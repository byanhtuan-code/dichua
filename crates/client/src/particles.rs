//! Dust, spray, spores and sparks. Purely for show.

use crate::heights::Heights;
use crate::render::{Mote, View};
use glam::{Vec2, Vec3};

#[derive(Clone, Copy)]
pub struct P {
    pub pos: Vec3,
    pub vel: Vec3,
    pub size: f32,
    pub grow: f32,
    pub spin: f32,
    pub turn: f32,
    pub age: f32,
    pub life: f32,
    pub color: [f32; 4],
    /// Shape (0 puff, 1 crumb, 2 droplet, 3 glow), additive share, seed, shine (for puffs: age).
    pub kind: [f32; 4],
    pub drag: f32,
    pub fall: f32,
    pub bounce: bool,
    /// Fade in over this share of life.
    pub ease: f32,
}

pub const DUST: [f32; 3] = [0.34, 0.25, 0.17];
pub const EARTH: [f32; 3] = [0.16, 0.10, 0.06];
pub const ACID: [f32; 3] = [0.62, 0.80, 0.16];
pub const STEAM: [f32; 3] = [0.80, 0.80, 0.78];
pub const BLOOD: [f32; 3] = [0.35, 0.52, 0.22];
pub const EMBER: [f32; 3] = [2.6, 0.75, 0.14];
pub const GLOW: [f32; 3] = [0.65, 1.9, 0.75];
pub const WATER: [f32; 3] = [0.62, 0.72, 0.74];

pub struct Particles {
    v: Vec<P>,
    rng: u32,
    cap: usize,
    pub wind: Vec3,
}

impl Particles {
    pub fn new(cap: usize) -> Particles {
        Particles { v: Vec::with_capacity(cap), rng: 0x9E37_79B9, cap, wind: Vec3::ZERO }
    }
    pub fn clear(&mut self) {
        self.v.clear();
    }
    pub fn len(&self) -> usize {
        self.v.len()
    }
    pub fn is_empty(&self) -> bool {
        self.v.is_empty()
    }
    /// 0..1
    pub fn r(&mut self) -> f32 {
        self.rng ^= self.rng << 13;
        self.rng ^= self.rng >> 17;
        self.rng ^= self.rng << 5;
        (self.rng >> 8) as f32 / 16777216.0
    }
    /// Random direction, y up only when `dome`.
    pub fn dir(&mut self, dome: bool) -> Vec3 {
        let a = self.r() * std::f32::consts::TAU;
        let y = if dome { self.r() } else { self.r() * 2.0 - 1.0 };
        let c = (1.0 - y * y).sqrt();
        Vec3::new(c * a.cos(), y, c * a.sin())
    }
    pub fn add(&mut self, p: P) {
        if self.v.len() < self.cap {
            self.v.push(p);
        } else {
            let i = (self.r() * self.cap as f32) as usize % self.cap;
            self.v[i] = p;
        }
    }
    fn base(&mut self, pos: Vec3, vel: Vec3, size: f32, life: f32, c: [f32; 3], a: f32) -> P {
        let (seed, spin) = (self.r(), self.r() * 6.3);
        P {
            pos,
            vel,
            size,
            grow: 0.0,
            spin,
            turn: 0.0,
            age: 0.0,
            life,
            color: [c[0], c[1], c[2], a],
            kind: [0.0, 0.0, seed, 0.0],
            drag: 1.0,
            fall: 0.0,
            bounce: false,
            ease: 0.12,
        }
    }

    /// Soft cloud rolling out over the ground.
    pub fn dust(&mut self, at: Vec3, n: usize, spread: f32, size: f32, c: [f32; 3], a: f32) {
        for _ in 0..n {
            let d = self.dir(true);
            let (k, s, l) = (0.4 + self.r() * 0.8, 0.6 + self.r() * 0.8, 0.7 + self.r() * 0.9);
            let mut p = self.base(at + d * spread * 0.25, d * spread * k * Vec3::new(1.0, 0.45, 1.0), size * s, l, c, a);
            p.grow = size * 0.9;
            p.drag = 2.6;
            p.turn = (self.r() - 0.5) * 1.6;
            p.fall = -0.05;
            self.add(p);
        }
    }
    /// Solid bits that fly, bounce and lie still.
    pub fn crumbs(&mut self, at: Vec3, n: usize, speed: f32, size: f32, c: [f32; 3]) {
        for _ in 0..n {
            let d = self.dir(true);
            let (k, s, l, b) = (0.35 + self.r(), 0.5 + self.r(), 0.9 + self.r() * 1.2, 0.65 + self.r() * 0.7);
            let mut p = self.base(at, (d + Vec3::Y * 0.6) * speed * k, size * s, l, c.map(|v| v * b), 1.0);
            p.kind[0] = 1.0;
            p.fall = 9.0;
            p.drag = 0.4;
            p.bounce = true;
            p.ease = 0.0;
            self.add(p);
        }
    }
    /// Wet drops.
    pub fn splash(&mut self, at: Vec3, n: usize, speed: f32, size: f32, c: [f32; 3]) {
        for _ in 0..n {
            let d = self.dir(true);
            let (k, s, l) = (0.3 + self.r(), 0.5 + self.r(), 0.35 + self.r() * 0.4);
            let mut p = self.base(at, (d + Vec3::Y * 0.8) * speed * k, size * s, l, c, 0.9);
            p.kind = [2.0, 0.0, 0.0, 0.8];
            p.fall = 9.0;
            p.drag = 0.3;
            p.ease = 0.0;
            self.add(p);
        }
    }
    /// Rising column: smoke, steam, vapour.
    pub fn plume(&mut self, at: Vec3, size: f32, c: [f32; 3], a: f32, rise: f32) {
        let j = self.dir(false) * size * 0.4;
        let (k, l) = (0.7 + self.r() * 0.6, 1.8 + self.r() * 1.4);
        let mut p = self.base(at + j, Vec3::Y * rise * k + j * 0.6, size * k, l, c, a);
        p.grow = size * 0.8;
        p.drag = 0.35;
        p.turn = (self.r() - 0.5) * 0.9;
        p.ease = 0.25;
        self.add(p);
    }
    /// A shred of vapour that is gone in a moment.
    pub fn wisp(&mut self, at: Vec3, size: f32, c: [f32; 3], a: f32) {
        let j = self.dir(false) * size * 0.5;
        let (k, l) = (0.7 + self.r() * 0.6, 0.35 + self.r() * 0.45);
        let mut p = self.base(at + j, j * 1.2 + Vec3::Y * 0.12, size * k, l, c, a);
        p.grow = size * 1.6;
        p.drag = 1.2;
        p.turn = (self.r() - 0.5) * 2.0;
        p.ease = 0.15;
        self.add(p);
    }
    /// Vapour that bursts outwards along the ground and thins as it spreads.
    pub fn burst(&mut self, at: Vec3, n: usize, reach: f32, size: f32, c: [f32; 3], a: f32) {
        for i in 0..n {
            let t = (i as f32 + self.r()) / n as f32 * std::f32::consts::TAU;
            let d = Vec3::new(t.cos(), 0.12 + self.r() * 0.75, t.sin());
            let (k, s, l, b) = (0.3 + self.r(), 0.55 + self.r() * 0.9, 0.7 + self.r() * 1.2, 0.7 + self.r() * 0.5);
            let mut p = self.base(at + d * reach * 0.15, d * reach * 3.2 * k, size * s, l, c, a * b);
            p.grow = size * 1.3;
            p.drag = 3.4;
            p.turn = (self.r() - 0.5) * 1.6;
            p.ease = 0.06;
            self.add(p);
        }
    }
    /// Is something that happens `rate` times a second due in this frame?
    pub fn due(&mut self, dt: f32, rate: f32) -> bool {
        self.r() < dt * rate
    }
    /// Lights that drift and fade.
    pub fn sparkle(&mut self, at: Vec3, n: usize, spread: f32, rise: f32, size: f32, c: [f32; 3]) {
        for _ in 0..n {
            let d = self.dir(false);
            let (k, s, l) = (self.r(), 0.5 + self.r(), 0.7 + self.r() * 1.1);
            let mut p = self.base(at + d * spread * k, d * spread * 0.5 + Vec3::Y * rise * (0.5 + k), size * s, l, c, 1.0);
            p.kind = [3.0, 1.0, 0.0, 0.0];
            p.drag = 0.9;
            p.ease = 0.2;
            self.add(p);
        }
    }

    pub fn step(&mut self, dt: f32, heights: Option<&Heights>) {
        let wind = self.wind;
        let mut i = 0;
        while i < self.v.len() {
            let p = &mut self.v[i];
            p.age += dt;
            if p.age >= p.life {
                self.v.swap_remove(i);
                continue;
            }
            p.vel.y -= p.fall * dt;
            let k = (-p.drag * dt).exp();
            let w = if p.fall > 1.0 { Vec3::ZERO } else { wind };
            p.vel = w + (p.vel - w) * k;
            p.pos += p.vel * dt;
            p.size += p.grow * dt;
            p.spin += p.turn * dt;
            if p.fall > 1.0 {
                if let Some(h) = heights {
                    let y = h.at(p.pos.x, p.pos.z) + p.size * 0.6;
                    if p.pos.y < y {
                        p.pos.y = y;
                        if p.bounce {
                            p.vel *= Vec3::new(0.45, -0.32, 0.45);
                            if p.vel.y < 0.4 {
                                p.vel = Vec3::ZERO;
                            }
                        } else {
                            p.age = p.life;
                        }
                    }
                }
            }
            i += 1;
        }
    }

    pub fn fill(&self, v: &View, out: &mut Vec<Mote>) {
        for p in &self.v {
            if !v.sees(p.pos, p.size * 2.0) {
                continue;
            }
            let t = p.age / p.life;
            let fade = if t < p.ease { t / p.ease } else { ((1.0 - t) / (1.0 - p.ease).max(0.01)).min(1.0) };
            // Solid bits stay solid until the very end.
            let fade = if p.kind[0] == 1.0 { ((1.0 - t) * 5.0).min(1.0) } else { fade };
            let mut color = p.color;
            color[3] *= fade;
            let mut kind = p.kind;
            if kind[0] == 0.0 {
                kind[3] = t;
            }
            out.push(Mote { pos: p.pos, size: p.size, vel: p.vel, spin: p.spin, color, kind });
        }
        out.sort_by(|a, b| (b.pos - v.eye).dot(v.fwd).total_cmp(&(a.pos - v.eye).dot(v.fwd)));
    }

    /// Pollen and dust hanging in the sun around the focus.
    pub fn air(&mut self, focus: Vec2, y: f32, reach: f32, dt: f32, per_second: f32, color: [f32; 3], size: f32) {
        let mut n = per_second * dt;
        while n > 0.0 {
            if n < 1.0 && self.r() > n {
                break;
            }
            n -= 1.0;
            let (a, b, c) = (self.r() - 0.5, self.r() - 0.5, self.r());
            let d = self.dir(false);
            let (s, l, o) = (0.4 + self.r() * 0.9, 5.0 + self.r() * 5.0, 0.35 + self.r() * 0.65);
            let at = Vec3::new(focus.x + a * reach * 2.0, y + 0.3 + c * c * 5.0, focus.y + b * reach * 2.0);
            let mut p = self.base(at, d * 0.12, size * s, l, color, o);
            p.kind = [3.0, 0.85, 0.0, 0.0];
            p.drag = 0.4;
            p.ease = 0.35;
            self.add(p);
        }
    }
}
