//! 16.16 fixed point numbers and 2D vectors.
//!
//! Every quantity that influences the simulation goes through these types, so
//! that two machines given the same commands stay bit-identical. `f32()` exists
//! for the renderer only and must never feed back into the world.

use core::ops::{Add, AddAssign, Div, Mul, Neg, Sub, SubAssign};
use serde::{Deserialize, Serialize};

#[derive(Copy, Clone, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[repr(transparent)]
pub struct Fx(pub i32);

impl core::fmt::Debug for Fx {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        write!(f, "{:.3}", self.f32())
    }
}

impl Fx {
    pub const ZERO: Fx = Fx(0);
    pub const ONE: Fx = Fx(1 << 16);
    pub const HALF: Fx = Fx(1 << 15);
    pub const MAX: Fx = Fx(i32::MAX);

    #[inline]
    pub const fn int(i: i32) -> Fx {
        Fx(i << 16)
    }
    /// Thousandths: `Fx::milli(1500)` is 1.5.
    #[inline]
    pub const fn milli(m: i32) -> Fx {
        Fx(((m as i64 * 65536) / 1000) as i32)
    }
    #[inline]
    pub const fn ratio(n: i32, d: i32) -> Fx {
        Fx(((n as i64 * 65536) / d as i64) as i32)
    }
    #[inline]
    pub const fn floor(self) -> i32 {
        self.0 >> 16
    }
    #[inline]
    pub const fn round(self) -> i32 {
        (self.0 + (1 << 15)) >> 16
    }
    #[inline]
    pub fn abs(self) -> Fx {
        Fx(self.0.abs())
    }
    #[inline]
    pub fn pct(self, percent: i32) -> Fx {
        Fx((self.0 as i64 * percent as i64 / 100) as i32)
    }
    #[inline]
    pub fn f32(self) -> f32 {
        self.0 as f32 / 65536.0
    }
}

impl Add for Fx {
    type Output = Fx;
    #[inline]
    fn add(self, o: Fx) -> Fx {
        Fx(self.0.wrapping_add(o.0))
    }
}
impl Sub for Fx {
    type Output = Fx;
    #[inline]
    fn sub(self, o: Fx) -> Fx {
        Fx(self.0.wrapping_sub(o.0))
    }
}
impl Mul for Fx {
    type Output = Fx;
    #[inline]
    fn mul(self, o: Fx) -> Fx {
        Fx(((self.0 as i64 * o.0 as i64) >> 16) as i32)
    }
}
impl Div for Fx {
    type Output = Fx;
    #[inline]
    fn div(self, o: Fx) -> Fx {
        if o.0 == 0 {
            return Fx(0);
        }
        Fx((((self.0 as i64) << 16) / o.0 as i64) as i32)
    }
}
impl Neg for Fx {
    type Output = Fx;
    #[inline]
    fn neg(self) -> Fx {
        Fx(-self.0)
    }
}
impl AddAssign for Fx {
    #[inline]
    fn add_assign(&mut self, o: Fx) {
        *self = *self + o;
    }
}
impl SubAssign for Fx {
    #[inline]
    fn sub_assign(&mut self, o: Fx) {
        *self = *self - o;
    }
}

/// Integer square root, rounding down.
pub fn isqrt(v: u64) -> u64 {
    if v == 0 {
        return 0;
    }
    let mut x = 1u64 << ((64 - v.leading_zeros()).div_ceil(2));
    loop {
        let y = (x + v / x) >> 1;
        if y >= x {
            return x;
        }
        x = y;
    }
}

#[derive(Copy, Clone, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct V2 {
    pub x: Fx,
    pub y: Fx,
}

impl core::fmt::Debug for V2 {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        write!(f, "({:.2}, {:.2})", self.x.f32(), self.y.f32())
    }
}

impl V2 {
    pub const ZERO: V2 = V2 { x: Fx::ZERO, y: Fx::ZERO };

    #[inline]
    pub const fn new(x: Fx, y: Fx) -> V2 {
        V2 { x, y }
    }
    #[inline]
    pub const fn int(x: i32, y: i32) -> V2 {
        V2 { x: Fx::int(x), y: Fx::int(y) }
    }
    /// Centre of a tile.
    #[inline]
    pub const fn tile(x: i32, y: i32) -> V2 {
        V2 { x: Fx((x << 16) + (1 << 15)), y: Fx((y << 16) + (1 << 15)) }
    }
    #[inline]
    pub const fn tx(self) -> i32 {
        self.x.floor()
    }
    #[inline]
    pub const fn ty(self) -> i32 {
        self.y.floor()
    }
    /// Squared length as raw 32.32, which never overflows on our map sizes.
    #[inline]
    pub fn len_sq(self) -> i64 {
        self.x.0 as i64 * self.x.0 as i64 + self.y.0 as i64 * self.y.0 as i64
    }
    #[inline]
    pub fn len(self) -> Fx {
        Fx(isqrt(self.len_sq() as u64) as i32)
    }
    #[inline]
    pub fn dist(self, o: V2) -> Fx {
        (self - o).len()
    }
    #[inline]
    pub fn dist_sq(self, o: V2) -> i64 {
        (self - o).len_sq()
    }
    #[inline]
    pub fn within(self, o: V2, r: Fx) -> bool {
        self.dist_sq(o) <= r.0 as i64 * r.0 as i64
    }
    pub fn normalized(self) -> V2 {
        let l = self.len();
        if l.0 == 0 {
            V2::ZERO
        } else {
            V2 { x: self.x / l, y: self.y / l }
        }
    }
    /// Same direction, given length.
    pub fn with_len(self, want: Fx) -> V2 {
        let l = self.len();
        if l.0 == 0 {
            return V2::ZERO;
        }
        V2 {
            x: Fx((self.x.0 as i64 * want.0 as i64 / l.0 as i64) as i32),
            y: Fx((self.y.0 as i64 * want.0 as i64 / l.0 as i64) as i32),
        }
    }
    #[inline]
    pub fn scale(self, s: Fx) -> V2 {
        V2 { x: self.x * s, y: self.y * s }
    }
    /// Rotated a quarter turn.
    #[inline]
    pub fn perp(self) -> V2 {
        V2 { x: -self.y, y: self.x }
    }
    #[inline]
    pub fn dot(self, o: V2) -> Fx {
        self.x * o.x + self.y * o.y
    }
    #[inline]
    pub fn cross(self, o: V2) -> Fx {
        self.x * o.y - self.y * o.x
    }
    /// Direction as a turn, 0..65536. Good to about a fifth of a degree.
    pub fn angle(self) -> u16 {
        let (x, y) = (self.x.0 as i64, self.y.0 as i64);
        if x == 0 && y == 0 {
            return 0;
        }
        let (ax, ay) = (x.abs(), y.abs());
        let (lo, hi) = if ax >= ay { (ay, ax) } else { (ax, ay) };
        let z = (lo << 16) / hi;
        let oct = (z * (8192 + ((2847 * (65536 - z)) >> 16))) >> 16;
        let first = if ax >= ay { oct } else { 16384 - oct };
        let a = match (x >= 0, y >= 0) {
            (true, true) => first,
            (false, true) => 32768 - first,
            (false, false) => 32768 + first,
            (true, false) => 65536 - first,
        };
        a as u16
    }
    pub fn from_angle(a: u16) -> V2 {
        V2 { x: sin_turn(a.wrapping_add(16384)), y: sin_turn(a) }
    }
    /// Rotate by a turn.
    pub fn rotated(self, a: u16) -> V2 {
        let d = V2::from_angle(a);
        V2 { x: self.x * d.x - self.y * d.y, y: self.x * d.y + self.y * d.x }
    }
}

/// sin(2*pi*a/65536) by an odd polynomial on the quarter wave.
pub fn sin_turn(a: u16) -> Fx {
    let a = a as i64;
    let (q, neg) = if a >= 32768 { (a - 32768, true) } else { (a, false) };
    let q = if q > 16384 { 32768 - q } else { q };
    let x = q << 2; // quarter turn = 1.0 in Q16
    let x2 = (x * x) >> 16;
    let t = 5223 - ((x2 * 307) >> 16);
    let t = 42334 - ((x2 * t) >> 16);
    let t = 102944 - ((x2 * t) >> 16);
    let s = ((x * t) >> 16).min(65536);
    Fx(if neg { -s } else { s } as i32)
}

/// Signed shortest difference between two turns.
#[inline]
pub fn turn_diff(from: u16, to: u16) -> i32 {
    to.wrapping_sub(from) as i16 as i32
}

/// Step `from` towards `to` by at most `step`.
pub fn turn_towards(from: u16, to: u16, step: i32) -> u16 {
    let d = turn_diff(from, to);
    if d.abs() <= step {
        to
    } else {
        from.wrapping_add((step * d.signum()) as u16)
    }
}

impl Add for V2 {
    type Output = V2;
    #[inline]
    fn add(self, o: V2) -> V2 {
        V2 { x: self.x + o.x, y: self.y + o.y }
    }
}
impl Sub for V2 {
    type Output = V2;
    #[inline]
    fn sub(self, o: V2) -> V2 {
        V2 { x: self.x - o.x, y: self.y - o.y }
    }
}
impl Neg for V2 {
    type Output = V2;
    #[inline]
    fn neg(self) -> V2 {
        V2 { x: -self.x, y: -self.y }
    }
}
impl AddAssign for V2 {
    #[inline]
    fn add_assign(&mut self, o: V2) {
        *self = *self + o;
    }
}

/// An axis-aligned box in world space. Points are zero-sized boxes.
#[derive(Copy, Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct Aabb {
    pub lo: V2,
    pub hi: V2,
}

impl Aabb {
    pub const fn point(p: V2) -> Aabb {
        Aabb { lo: p, hi: p }
    }
    pub const fn tiles(x: i32, y: i32, w: i32, h: i32) -> Aabb {
        Aabb { lo: V2::int(x, y), hi: V2::int(x + w, y + h) }
    }
    pub fn center(&self) -> V2 {
        V2 {
            x: Fx((self.lo.x.0 + self.hi.x.0) / 2),
            y: Fx((self.lo.y.0 + self.hi.y.0) / 2),
        }
    }
    pub fn closest(&self, p: V2) -> V2 {
        V2 { x: p.x.clamp(self.lo.x, self.hi.x), y: p.y.clamp(self.lo.y, self.hi.y) }
    }
    pub fn dist(&self, p: V2) -> Fx {
        self.closest(p).dist(p)
    }
    pub fn dist_sq(&self, p: V2) -> i64 {
        self.closest(p).dist_sq(p)
    }
    pub fn contains(&self, p: V2) -> bool {
        p.x >= self.lo.x && p.x < self.hi.x && p.y >= self.lo.y && p.y < self.hi.y
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqrt_is_exact_on_squares() {
        for i in 0..5000u64 {
            assert_eq!(isqrt(i * i), i);
            if i > 0 {
                assert_eq!(isqrt(i * i - 1), i - 1);
            }
        }
        assert_eq!(isqrt(u64::MAX), u32::MAX as u64);
    }

    #[test]
    fn trig_matches_float() {
        for i in (0..65536).step_by(37) {
            let a = i as u16;
            let r = i as f64 / 65536.0 * std::f64::consts::TAU;
            assert!((sin_turn(a).f32() as f64 - r.sin()).abs() < 0.0006, "sin {i}");
            let v = V2::from_angle(a);
            let back = turn_diff(a, v.angle()).abs();
            assert!(back < 50, "atan {i} off by {back}");
        }
    }

    #[test]
    fn lengths() {
        assert_eq!(V2::int(3, 4).len(), Fx::int(5));
        let v = V2::int(30, -40).with_len(Fx::int(5));
        assert_eq!(v, V2::int(3, -4));
        // The far corner of the largest map must not overflow.
        assert!((V2::int(250, 250).len().f32() - 353.553).abs() < 0.01);
    }

    #[test]
    fn turning() {
        assert_eq!(turn_towards(100, 200, 50), 150);
        assert_eq!(turn_towards(100, 65500, 50), 50);
        assert_eq!(turn_towards(10, 65530, 50), 65530);
    }
}
