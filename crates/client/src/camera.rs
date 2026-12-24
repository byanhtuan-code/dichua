//! The eye above the forest floor.

use crate::heights::Heights;
use crate::render::View;
use glam::{Mat4, Vec2, Vec3, Vec4};

const FAR: f32 = 56.0;
const NEAR: f32 = 6.0;
/// Zoom at the start of a match.
const START: f32 = 0.31;
const HALF_FOV: f32 = 0.2309; // tan of 13 degrees

#[derive(Clone)]
pub struct Camera {
    at: Vec2,
    zoom: f32,
    yaw: f32,
    to: Vec2,
    to_zoom: f32,
    to_yaw: f32,
    ground: f32,
    shake: f32,
    limit: Vec2,
    pub aspect: f32,
}

#[derive(Clone, Copy)]
pub struct Rig {
    pub eye: Vec3,
    pub fwd: Vec3,
    pub right: Vec3,
    pub up: Vec3,
    pub dist: f32,
}

impl Camera {
    pub fn new(at: Vec2, limit: Vec2) -> Camera {
        Camera {
            at,
            zoom: START,
            yaw: 0.0,
            to: at,
            to_zoom: START,
            to_yaw: 0.0,
            ground: 1.0,
            shake: 0.0,
            limit,
            aspect: 1.6,
        }
    }
    pub fn zoom(&self) -> f32 {
        self.zoom
    }
    pub fn at(&self) -> Vec2 {
        self.at
    }
    pub fn goal(&self) -> Vec2 {
        self.to
    }
    pub fn yaw(&self) -> f32 {
        self.yaw
    }

    pub fn jump(&mut self, to: Vec2) {
        self.look(to);
        self.at = self.to;
    }
    pub fn look(&mut self, to: Vec2) {
        self.to = to.clamp(Vec2::splat(1.0), self.limit - 1.0);
    }
    pub fn set_zoom(&mut self, z: f32, now: bool) {
        self.to_zoom = z.clamp(0.0, 1.0);
        if now {
            self.zoom = self.to_zoom;
        }
    }
    pub fn set_yaw(&mut self, y: f32, now: bool) {
        self.to_yaw = y;
        if now {
            self.yaw = y;
        }
    }
    pub fn turn(&mut self, by: f32) {
        self.to_yaw += by;
    }
    pub fn goal_yaw(&self) -> f32 {
        self.to_yaw
    }
    pub fn bump(&mut self, by: f32) {
        self.shake = (self.shake + by).min(0.5);
    }

    fn dist(zoom: f32) -> f32 {
        FAR * (NEAR / FAR).powf(zoom)
    }
    fn rig(at: Vec2, y: f32, zoom: f32, yaw: f32) -> Rig {
        let dist = Self::dist(zoom);
        let pitch = (56.0 - 21.0 * zoom.powf(1.6)).to_radians();
        let turn = std::f32::consts::FRAC_PI_4 + yaw;
        let flat = Vec3::new(-turn.cos(), 0.0, -turn.sin());
        let fwd = (flat * pitch.cos() - Vec3::Y * pitch.sin()).normalize();
        let right = fwd.cross(Vec3::Y).normalize();
        let target = Vec3::new(at.x, y, at.y);
        Rig { eye: target - fwd * dist, fwd, right, up: right.cross(fwd), dist }
    }
    fn now(&self) -> Rig {
        Self::rig(self.at, self.ground, self.zoom, self.yaw)
    }

    /// Slide along the ground; units are screen heights at the focus.
    pub fn pan(&mut self, right: f32, up: f32) {
        let r = Self::rig(self.to, self.ground, self.to_zoom, self.to_yaw);
        let span = 2.0 * HALF_FOV * r.dist;
        let f = Vec2::new(r.fwd.x, r.fwd.z).normalize();
        let s = Vec2::new(r.right.x, r.right.z);
        // Moving "up" the screen covers more ground because of the slant.
        self.look(self.to + (s * right + f * up / r.fwd.y.abs()) * span);
    }

    /// Direction through a point of the screen, both axes -1..1, y up.
    fn dir(&self, r: &Rig, ndc: Vec2) -> Vec3 {
        (r.fwd + r.right * ndc.x * HALF_FOV * self.aspect + r.up * ndc.y * HALF_FOV).normalize()
    }
    pub fn ray(&self, ndc: Vec2) -> (Vec3, Vec3) {
        let r = self.now();
        (r.eye, self.dir(&r, ndc))
    }

    /// Zoom while the ground under the pointer stays put.
    pub fn zoom_at(&mut self, by: f32, ndc: Vec2) {
        if !by.is_finite() || !ndc.x.is_finite() || !ndc.y.is_finite() { return; }
        let hit = |c: &Camera, z: f32| {
            let r = Self::rig(c.to, c.ground, z, c.to_yaw);
            let d = c.dir(&r, ndc);
            let t = (r.eye.y - c.ground) / (-d.y).max(0.15);
            let p = r.eye + d * t;
            Vec2::new(p.x, p.z)
        };
        let z = (self.to_zoom + by).clamp(0.0, 1.0);
        let shift = hit(self, self.to_zoom) - hit(self, z);
        self.to_zoom = z;
        self.look(self.to + shift);
    }

    pub fn update(&mut self, dt: f32, heights: Option<&Heights>) {
        let k = 1.0 - (-dt * 13.0).exp();
        self.at += (self.to - self.at) * k;
        self.zoom += (self.to_zoom - self.zoom) * k;
        self.yaw += (self.to_yaw - self.yaw) * k;
        if let Some(h) = heights {
            let y = h.at(self.at.x, self.at.y).max(0.6);
            self.ground += (y - self.ground) * (1.0 - (-dt * 4.0).exp());
        }
        self.shake *= (-dt * 6.0).exp();
    }

    pub fn view(&self, time: f32) -> View {
        let mut r = self.now();
        let s = self.shake * r.dist * 0.012;
        r.eye += r.right * (time * 61.0).sin() * s + r.up * (time * 47.0).sin() * s;
        let near = r.dist * 0.14;
        let proj = Mat4::perspective_infinite_rh(2.0 * HALF_FOV.atan(), self.aspect, near);
        let vp = proj * Mat4::look_to_rh(r.eye, r.fwd, Vec3::Y);
        let row = |i: usize| vp.row(i);
        let norm = |p: Vec4| p / Vec3::new(p.x, p.y, p.z).length();
        let planes = [
            norm(row(3) + row(0)),
            norm(row(3) - row(0)),
            norm(row(3) + row(1)),
            norm(row(3) - row(1)),
            norm(row(2)),
        ];
        let mut corners = [Vec2::ZERO; 4];
        for (c, n) in corners.iter_mut().zip([[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]]) {
            let d = self.dir(&r, Vec2::from(n));
            let t = r.eye.y / (-d.y).max(0.12);
            let p = r.eye + d * t;
            *c = Vec2::new(p.x, p.z).clamp(Vec2::splat(-4.0), self.limit + 4.0);
        }
        View {
            view_proj: vp,
            eye: r.eye,
            fwd: r.fwd,
            near,
            proj_scale: 0.5 / HALF_FOV,
            focus: r.dist,
            planes,
            corners,
            lit: None,
        }
    }

    /// Ground outline of the screen at the focus height, for the minimap.
    pub fn outline(&self) -> [Vec2; 4] {
        let r = self.now();
        [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]].map(|n| {
            let d = self.dir(&r, Vec2::from(n));
            let p = r.eye + d * ((r.eye.y - self.ground) / (-d.y).max(0.12));
            Vec2::new(p.x, p.z)
        })
    }
}

/// Pixel position of a world point, or None behind the eye.
pub fn project(v: &View, size: Vec2, p: Vec3) -> Option<Vec2> {
    let c = v.view_proj * p.extend(1.0);
    (c.w > 0.1).then(|| Vec2::new((c.x / c.w * 0.5 + 0.5) * size.x, (0.5 - c.y / c.w * 0.5) * size.y))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rays_and_projection_agree() {
        let mut c = Camera::new(Vec2::new(40.0, 50.0), Vec2::splat(96.0));
        c.aspect = 1.7;
        for z in [0.0, 0.3, 1.0] {
            c.set_zoom(z, true);
            let v = c.view(0.0);
            for n in [Vec2::new(0.3, -0.4), Vec2::new(-0.8, 0.7), Vec2::ZERO] {
                let (o, d) = c.ray(n);
                let p = project(&v, Vec2::new(1700.0, 1000.0), o + d * 9.0).unwrap();
                let want = Vec2::new((n.x * 0.5 + 0.5) * 1700.0, (0.5 - n.y * 0.5) * 1000.0);
                assert!((p - want).length() < 0.6, "{p} {want}");
                assert!(v.sees(o + d * 20.0, 0.0));
            }
            assert!(!v.sees(c.ray(Vec2::new(1.4, 0.0)).0 + c.ray(Vec2::new(1.4, 0.0)).1 * 20.0, 0.1));
        }
        // Looking towards the north corner, east is right.
        assert!(c.now().right.x > 0.5 && c.now().right.z < -0.5);
    }

    #[test]
    fn zoom_keeps_the_spot_under_the_pointer() {
        let mut c = Camera::new(Vec2::new(48.0, 48.0), Vec2::splat(96.0));
        c.ground = 0.0;
        let n = Vec2::new(0.5, 0.3);
        let hit = |c: &Camera| {
            let (o, d) = c.ray(n);
            o + d * (-o.y / d.y)
        };
        let a = hit(&c);
        c.zoom_at(0.3, n);
        c.at = c.to;
        c.zoom = c.to_zoom;
        let b = hit(&c);
        assert!((a - b).length() < 0.02, "{a} {b}");
    }
}
