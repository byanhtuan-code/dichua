//! The ground: elevation, terrain, what stands where, fog and scent trails.

use crate::defs::MAX_PLAYERS;
use crate::fx::{Fx, V2};
use crate::slab::Eid;
use serde::{Deserialize, Serialize};

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum Ground {
    Loam,
    Moss,
    Litter,
    Sand,
    Mud,
    Shallow,
    Deep,
    /// Rotten heartwood, inside the great stump.
    Wood,
}

impl Ground {
    pub fn wet(self) -> bool {
        matches!(self, Ground::Shallow | Ground::Deep)
    }
}

pub const BLOCK_WATER: u8 = 1;
pub const BLOCK_NODE: u8 = 2;
pub const BLOCK_BUILDING: u8 = 4;
/// Passable for the owner's team only; the team is kept in `gate`.
pub const BLOCK_GATE: u8 = 8;
/// Something is planned or lies here: walkable, but not buildable.
pub const RESERVED: u8 = 16;
const SOLID: u8 = BLOCK_WATER | BLOCK_NODE | BLOCK_BUILDING;

/// Elevation is stored per corner in sixteenths of a tile.
pub const ELEV_UNIT: i32 = 65536 / 16;
pub const WATER_LEVEL: u8 = 10;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Map {
    pub w: i32,
    pub h: i32,
    pub elev: Vec<u8>,
    pub ground: Vec<Ground>,
    pub block: Vec<u8>,
    pub gate: Vec<u8>,
    pub occ: Vec<Eid>,
    /// Low byte: players who see the tile now. High byte: who has ever seen it.
    pub fog: Vec<u16>,
    /// Scent laid down by Foragers. Everyone walks faster on a worn trail.
    pub trail: Vec<u8>,
    /// Bumped whenever passability changes.
    pub pass_rev: u32,
    /// Bumped whenever `elev` changes.
    pub elev_rev: u32,
}

impl Map {
    pub fn new(w: i32, h: i32) -> Map {
        let n = (w * h) as usize;
        Map {
            w,
            h,
            elev: vec![24; ((w + 1) * (h + 1)) as usize],
            ground: vec![Ground::Loam; n],
            block: vec![0; n],
            gate: vec![0; n],
            occ: vec![Eid::NONE; n],
            fog: vec![0; n],
            trail: vec![0; n],
            pass_rev: 1,
            elev_rev: 1,
        }
    }
    #[inline]
    pub fn inside(&self, x: i32, y: i32) -> bool {
        x >= 0 && y >= 0 && x < self.w && y < self.h
    }
    #[inline]
    pub fn at(&self, x: i32, y: i32) -> usize {
        (y * self.w + x) as usize
    }
    #[inline]
    pub fn corner(&self, x: i32, y: i32) -> usize {
        (y * (self.w + 1) + x) as usize
    }
    /// Can a walker of `team` stand on this tile?
    #[inline]
    pub fn passable(&self, x: i32, y: i32, team: u8) -> bool {
        if !self.inside(x, y) {
            return false;
        }
        let i = self.at(x, y);
        let b = self.block[i];
        b & SOLID == 0 && (b & BLOCK_GATE == 0 || self.gate[i] == team)
    }
    #[inline]
    pub fn buildable(&self, x: i32, y: i32) -> bool {
        self.inside(x, y)
            && self.block[self.at(x, y)] == 0
            && !matches!(self.ground[self.at(x, y)], Ground::Shallow | Ground::Deep)
    }
    /// Smooth height at a point, in tiles.
    pub fn height(&self, p: V2) -> Fx {
        let x = p.x.floor().clamp(0, self.w - 1);
        let y = p.y.floor().clamp(0, self.h - 1);
        let fx = (p.x.0 - (x << 16)).clamp(0, 65536) as i64;
        let fy = (p.y.0 - (y << 16)).clamp(0, 65536) as i64;
        let e = |cx: i32, cy: i32| self.elev[self.corner(cx, cy)] as i64;
        let top = e(x, y) * (65536 - fx) + e(x + 1, y) * fx;
        let bot = e(x, y + 1) * (65536 - fx) + e(x + 1, y + 1) * fx;
        let v = (top * (65536 - fy) + bot * fy) >> 16;
        Fx((v * ELEV_UNIT as i64 >> 16) as i32)
    }
    /// Largest corner difference inside a footprint.
    pub fn slope(&self, x: i32, y: i32, w: i32, h: i32) -> i32 {
        let (mut lo, mut hi) = (255, 0);
        for cy in y..=y + h {
            for cx in x..=x + w {
                let e = self.elev[self.corner(cx, cy)] as i32;
                lo = lo.min(e);
                hi = hi.max(e);
            }
        }
        hi - lo
    }
    /// Level a footprint to its mean so buildings sit flat.
    pub fn flatten(&mut self, x: i32, y: i32, w: i32, h: i32) {
        let mut sum = 0i32;
        for cy in y..=y + h {
            for cx in x..=x + w {
                sum += self.elev[self.corner(cx, cy)] as i32;
            }
        }
        let n = (w + 1) * (h + 1);
        let mean = ((sum + n / 2) / n) as u8;
        for cy in y..=y + h {
            for cx in x..=x + w {
                let i = self.corner(cx, cy);
                self.elev[i] = mean;
            }
        }
        self.elev_rev += 1;
    }
    #[inline]
    pub fn visible(&self, x: i32, y: i32, mask: u8) -> bool {
        self.inside(x, y) && self.fog[self.at(x, y)] as u8 & mask != 0
    }
    #[inline]
    pub fn explored(&self, x: i32, y: i32, mask: u8) -> bool {
        self.inside(x, y) && (self.fog[self.at(x, y)] >> 8) as u8 & mask != 0
    }
    pub fn clear_sight(&mut self, player: u8) {
        let keep = !(1u16 << player);
        for f in self.fog.iter_mut() {
            *f &= keep;
        }
    }
    /// Reveal a disc. Returns how many tiles were seen for the first time.
    pub fn reveal(&mut self, player: u8, cx: i32, cy: i32, r: i32) -> u32 {
        let bits = 1u16 << player | 1u16 << (player as u16 + 8);
        let seen = 1u16 << (player as u16 + 8);
        let mut fresh = 0;
        // Slightly fat circle: reads as round at small radii.
        let rr = r * r + r;
        for dy in -r..=r {
            let y = cy + dy;
            if y < 0 || y >= self.h {
                continue;
            }
            let half = crate::fx::isqrt((rr - dy * dy).max(0) as u64) as i32;
            let x0 = (cx - half).max(0);
            let x1 = (cx + half).min(self.w - 1);
            if x0 > x1 {
                continue;
            }
            let row = self.at(x0, y);
            for f in &mut self.fog[row..=row + (x1 - x0) as usize] {
                fresh += (*f & seen == 0) as u32;
                *f |= bits;
            }
        }
        fresh
    }
    pub fn explore_all(&mut self, players: usize) {
        let bits = (((1u32 << players.min(MAX_PLAYERS)) - 1) << 8) as u16;
        for f in self.fog.iter_mut() {
            *f |= bits;
        }
    }
    /// Percent extra speed from the scent trail at a point.
    #[inline]
    pub fn trail_bonus(&self, x: i32, y: i32) -> i32 {
        if self.inside(x, y) {
            (self.trail[self.at(x, y)] as i32) * 18 / 255
        } else {
            0
        }
    }
    /// Closest passable tile to `(x, y)`, searched in growing rings.
    pub fn nearest_open(&self, x: i32, y: i32, team: u8, max_r: i32) -> Option<(i32, i32)> {
        if self.passable(x, y, team) {
            return Some((x, y));
        }
        for r in 1..=max_r {
            let mut best: Option<(i32, i32, i32)> = None;
            for d in -r..=r {
                for (cx, cy) in [(x + d, y - r), (x + d, y + r), (x - r, y + d), (x + r, y + d)] {
                    if self.passable(cx, cy, team) {
                        let k = (cx - x).pow(2) + (cy - y).pow(2);
                        if best.is_none_or(|b| (k, cy, cx) < (b.0, b.2, b.1)) {
                            best = Some((k, cx, cy));
                        }
                    }
                }
            }
            if let Some((_, cx, cy)) = best {
                return Some((cx, cy));
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn height_interpolates() {
        let mut m = Map::new(8, 8);
        let c = m.corner(4, 4);
        m.elev[c] = 40;
        assert_eq!(m.height(V2::int(4, 4)), Fx::ratio(40, 16));
        assert_eq!(m.height(V2::int(3, 3)), Fx::ratio(24, 16));
        let mid = m.height(V2::new(Fx::milli(3500), Fx::int(4)));
        assert_eq!(mid, Fx::int(2));
        m.flatten(3, 3, 2, 2);
        assert_eq!(m.slope(3, 3, 2, 2), 0);
    }

    #[test]
    fn fog_counts_fresh_tiles_once() {
        let mut m = Map::new(32, 32);
        let a = m.reveal(1, 10, 10, 4);
        assert!(a > 40);
        assert_eq!(m.reveal(1, 10, 10, 4), 0);
        assert!(m.visible(10, 14, 1 << 1) && !m.visible(10, 14, 1 << 0));
        m.clear_sight(1);
        assert!(!m.visible(10, 10, 2) && m.explored(10, 10, 2));
        assert_eq!(m.reveal(1, 0, 0, 3), 4 + 4 + 3 + 2);
    }

    #[test]
    fn gates_are_for_friends() {
        let mut m = Map::new(8, 8);
        let i = m.at(2, 2);
        m.block[i] = BLOCK_GATE;
        m.gate[i] = 3;
        assert!(m.passable(2, 2, 3) && !m.passable(2, 2, 1));
        assert_eq!(m.nearest_open(2, 2, 1, 4), Some((2, 1)));
    }
}
