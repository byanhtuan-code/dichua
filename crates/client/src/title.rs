//! The camera behind the menu: slow shots of whatever is going on, each one
//! chosen from many for a clear view of it.

use crate::camera::{project, Camera};
use crate::heights::hash;
use glam::{Vec2, Vec3};

/// Seconds until the next cut.
const LONG: f32 = 15.0;
const TRIES: i32 = 48;

/// Something that can stand in the way: foot, radius, height.
pub type Tall = (Vec3, f32, f32);

/// What is there to see, and what may hide it.
pub struct Sight {
    pub at: Vec2,
    pub crowd: Vec<Vec3>,
    pub tall: Vec<Tall>,
}

#[derive(Clone, Copy)]
struct Shot {
    from: Vec2,
    way: Vec2,
    yaw: f32,
    spin: f32,
    zoom: f32,
}

impl Shot {
    /// One of many ways to film `at`. `wide`: there is room beside the menu on the left.
    fn new(cam: &Camera, s: &Sight, wide: bool, seed: i32, k: i32) -> Shot {
        let h = |what: u32| hash(seed, k, what);
        // The distance is settled by the seed alone, or the widest shot would always win.
        let zoom = 0.50 + hash(seed, 0, 4) * 0.20;
        let way = Vec2::from_angle(h(1) * std::f32::consts::TAU) * 0.6 * (1.2 - zoom);
        // Halfway through, the fight is in the middle.
        let mut shot = Shot { from: s.at - way * LONG * 0.5, way, yaw: h(2) * 2.2 - 1.1, spin: if h(3) < 0.5 { 0.022 } else { -0.022 }, zoom };
        if wide {
            let mut c = cam.clone();
            shot.pose(&mut c, 0.0, true);
            c.pan(-0.2, 0.0);
            shot.from = c.goal();
        }
        shot
    }
    fn pose(&self, cam: &mut Camera, t: f32, now: bool) {
        cam.set_zoom(self.zoom + t * 0.004, now);
        cam.set_yaw(self.yaw + self.spin * t, now);
        let to = self.from + self.way * t;
        if now {
            cam.jump(to);
        } else {
            cam.look(to);
        }
    }
    /// How much of the crowd is seen from the first moment to the last.
    fn worth(&self, cam: &Camera, s: &Sight, wide: bool) -> f32 {
        let mut c = cam.clone();
        let mut sum = 0.0;
        for t in [0.5, 5.0, 10.0, LONG - 0.5] {
            self.pose(&mut c, t, true);
            let v = c.view(0.0);
            sum += s.crowd.iter().filter(|p| {
                let Some(q) = project(&v, Vec2::ONE, **p) else { return false };
                let framed = q.x > if wide { 0.34 } else { 0.03 } && q.x < 0.97 && q.y > 0.06 && q.y < 0.94;
                framed && !s.tall.iter().any(|t| hides(v.eye, **p, *t))
            }).count() as f32;
        }
        sum
    }
}

/// Is there something tall between the eye and a point?
fn hides(eye: Vec3, p: Vec3, (foot, r, h): Tall) -> bool {
    let flat = |v: Vec3| Vec2::new(v.x, v.z);
    let d = flat(p) - flat(eye);
    let t = (flat(foot) - flat(eye)).dot(d) / d.length_squared().max(1e-3);
    if !(0.0..1.0).contains(&t) {
        return false;
    }
    let q = eye.lerp(p, t);
    flat(q).distance(flat(foot)) < r && q.y < foot.y + h
}

pub struct Drift {
    left: f32,
    shot: Shot,
    /// Where the first shot looks, if someone has chosen it.
    pub opening: Option<Vec2>,
}

impl Drift {
    pub fn new(opening: Option<Vec2>) -> Drift {
        Drift { left: 0.0, shot: Shot { from: Vec2::splat(48.0), way: Vec2::X, yaw: 0.0, spin: 0.0, zoom: 0.5 }, opening }
    }
    /// Time passes. True when the next shot is due.
    pub fn over(&mut self, dt: f32) -> bool {
        self.left -= dt;
        self.left <= 0.0
    }
    pub fn cut(&mut self, cam: &mut Camera, s: &Sight, wide: bool, seed: i32) {
        let tries = (0..TRIES).map(|k| Shot::new(cam, s, wide, seed, k)).map(|shot| (shot.worth(cam, s, wide), shot));
        if let Some((_, best)) = tries.max_by(|a, b| a.0.total_cmp(&b.0)) {
            self.shot = best;
        }
        self.left = LONG;
        self.shot.pose(cam, 0.0, true);
    }
    pub fn steer(&self, cam: &mut Camera) {
        self.shot.pose(cam, LONG - self.left, false);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plants_hide_only_what_is_behind_them() {
        let eye = Vec3::new(0.0, 10.0, 0.0);
        let ant = Vec3::new(10.0, 0.0, 0.0);
        assert!(hides(eye, ant, (Vec3::new(9.0, 0.0, 0.2), 0.6, 2.0)));
        assert!(!hides(eye, ant, (Vec3::new(9.0, 0.0, 1.2), 0.6, 2.0)), "beside the line");
        assert!(!hides(eye, ant, (Vec3::new(6.0, 0.0, 0.0), 0.6, 2.0)), "the line passes above");
        assert!(!hides(eye, ant, (Vec3::new(11.0, 0.0, 0.0), 0.6, 2.0)), "behind the ant");
    }

    #[test]
    fn the_shot_goes_round_a_hedge() {
        let mut cam = Camera::new(Vec2::splat(48.0), Vec2::splat(96.0));
        cam.aspect = 1.78;
        let at = Vec2::new(40.0, 50.0);
        let crowd: Vec<Vec3> = (0..25).map(|i| Vec3::new(at.x + (i % 5) as f32 * 0.8 - 1.6, 0.2, at.y + (i / 5) as f32 * 0.8 - 1.6)).collect();
        // A hedge east of the crowd hides it from there, not from the south.
        let tall: Vec<Tall> = (0..14).map(|i| (Vec3::new(at.x + 3.0, 0.0, at.y - 5.0 + i as f32 * 0.8), 0.7, 3.4)).collect();
        let s = Sight { at, crowd, tall };
        for seed in 0..8 {
            let mut d = Drift::new(None);
            d.cut(&mut cam, &s, true, seed);
            let all = Sight { at, crowd: s.crowd.clone(), tall: vec![] };
            let (seen, there) = (d.shot.worth(&cam, &s, true), d.shot.worth(&cam, &all, true));
            assert!(seen > there * 0.75 && seen > 0.0, "seed {seed}: {seen} of {there}");
        }
    }
}
