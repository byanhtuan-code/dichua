//! Pathfinding on the tile grid.
//!
//! One walker uses A*. Several walkers bound for the same place share a single
//! Dijkstra sweep from the goal. Both return smoothed waypoints that are stored
//! in the unit, so nothing here is state that peers could disagree about.

use crate::fx::{Aabb, Fx, V2};
use crate::map::Map;
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// Somewhere to be: within `reach` of a box. Points are boxes of size zero.
#[derive(Copy, Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct Goal {
    pub area: Aabb,
    pub reach: Fx,
    /// Group moves steer for a shared tile first, then fan out.
    pub via: Option<(i16, i16)>,
}

impl Goal {
    pub fn point(p: V2) -> Goal {
        Goal { area: Aabb::point(p), reach: Fx::ZERO, via: None }
    }
    pub fn near(area: Aabb, reach: Fx) -> Goal {
        Goal { area, reach, via: None }
    }
    pub fn is_point(&self) -> bool {
        self.reach.0 == 0 && self.area.lo == self.area.hi
    }
    pub fn reached(&self, p: V2) -> bool {
        if self.is_point() {
            p.within(self.area.lo, Fx::milli(120))
        } else {
            self.area.dist_sq(p) <= self.reach.0 as i64 * self.reach.0 as i64
        }
    }
    /// Would standing in the middle of this tile be good enough?
    pub(crate) fn accepts_tile(&self, x: i32, y: i32) -> bool {
        let c = V2::tile(x, y);
        if self.is_point() {
            self.area.lo.tx() == x && self.area.lo.ty() == y
        } else {
            let r = self.reach.max(Fx::milli(750)).0 as i64;
            self.area.dist_sq(c) <= r * r
        }
    }
}

const DIRS: [(i32, i32); 8] =
    [(1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (-1, 1), (-1, -1), (1, -1)];

/// Scratch buffers. Holds no information between searches.
#[derive(Clone, Default)]
pub struct Pather {
    stamp: u32,
    seen: Vec<u32>,
    done: Vec<u32>,
    g: Vec<u32>,
    from: Vec<u8>,
    heap: BinaryHeap<Reverse<(u32, u32)>>,
    /// Nodes expanded since the caller last reset it.
    pub work: u32,
}

impl Pather {
    fn begin(&mut self, n: usize) {
        if self.seen.len() != n {
            self.seen = vec![0; n];
            self.done = vec![0; n];
            self.g = vec![0; n];
            self.from = vec![0; n];
            self.stamp = 0;
        }
        self.stamp += 1;
        self.heap.clear();
    }

    /// A step from `(x, y)` in direction `d`, refusing to cut corners.
    #[inline]
    fn step(map: &Map, x: i32, y: i32, d: usize, team: u8) -> Option<(i32, i32)> {
        let (dx, dy) = DIRS[d];
        let (nx, ny) = (x + dx, y + dy);
        if !map.passable(nx, ny, team) {
            return None;
        }
        if d >= 4 && !(map.passable(nx, y, team) && map.passable(x, ny, team)) {
            return None;
        }
        Some((nx, ny))
    }

    /// Route for one walker. The flag is false when the goal could not be
    /// reached and the path only gets as close as possible.
    pub fn find(&mut self, map: &Map, from: V2, goal: &Goal, team: u8, cap: u32) -> (Vec<V2>, bool) {
        let (sx, sy) = start_tile(map, from, team);
        let goal = &snap_goal(map, goal, team);
        if goal.accepts_tile(sx, sy) {
            return (finish(map, from, Vec::new(), goal, team), true);
        }
        self.begin(map.block.len());
        let st = self.stamp;
        let h = |x: i32, y: i32| -> u32 {
            let c = V2::tile(x, y);
            let q = goal.area.closest(c);
            let dx = ((c.x - q.x).abs().0 as i64 * 10 >> 16) as u32;
            let dy = ((c.y - q.y).abs().0 as i64 * 10 >> 16) as u32;
            let (lo, hi) = (dx.min(dy), dx.max(dy));
            // Slightly inadmissible: far fewer nodes, visually identical.
            (hi * 10 + lo * 4) * 11 / 100
        };
        let s = map.at(sx, sy);
        self.seen[s] = st;
        self.g[s] = 0;
        self.from[s] = 255;
        let h0 = h(sx, sy);
        self.heap.push(Reverse((h0, s as u32)));
        let mut best = (h0, s);
        let mut found = None;
        let mut spent = 0;
        while let Some(Reverse((_, i))) = self.heap.pop() {
            let i = i as usize;
            if self.done[i] == st {
                continue;
            }
            self.done[i] = st;
            let (x, y) = (i as i32 % map.w, i as i32 / map.w);
            if goal.accepts_tile(x, y) {
                found = Some(i);
                break;
            }
            spent += 1;
            if spent > cap {
                break;
            }
            let g = self.g[i];
            for d in 0..8 {
                let Some((nx, ny)) = Self::step(map, x, y, d, team) else { continue };
                let j = map.at(nx, ny);
                let ng = g + if d >= 4 { 14 } else { 10 };
                if self.done[j] == st || (self.seen[j] == st && self.g[j] <= ng) {
                    continue;
                }
                self.seen[j] = st;
                self.g[j] = ng;
                self.from[j] = d as u8;
                let hh = h(nx, ny);
                if (hh, j) < best {
                    best = (hh, j);
                }
                self.heap.push(Reverse((ng + hh, j as u32)));
            }
        }
        self.work += spent;
        let ok = found.is_some();
        let mut i = found.unwrap_or(best.1);
        let mut tiles = Vec::new();
        while self.from[i] != 255 {
            let (x, y) = (i as i32 % map.w, i as i32 / map.w);
            tiles.push((x, y));
            let (dx, dy) = DIRS[self.from[i] as usize];
            i = map.at(x - dx, y - dy);
        }
        tiles.reverse();
        if ok {
            (finish(map, from, tiles, goal, team), true)
        } else {
            let pts: Vec<V2> = tiles.iter().map(|t| V2::tile(t.0, t.1)).collect();
            (smooth(map, from, &pts, team), false)
        }
    }

    /// Routes for many walkers to one goal, by sweeping outward from it.
    pub fn find_shared(
        &mut self,
        map: &Map,
        starts: &[V2],
        goal: &Goal,
        team: u8,
    ) -> Vec<Option<Vec<V2>>> {
        let goal = &snap_goal(map, goal, team);
        self.begin(map.block.len());
        let st = self.stamp;
        // Seed every acceptable tile around the goal.
        let r = goal.reach.max(Fx::ONE).floor() + 1;
        for y in goal.area.lo.ty() - r..=goal.area.hi.ty() + r {
            for x in goal.area.lo.tx() - r..=goal.area.hi.tx() + r {
                if map.passable(x, y, team) && goal.accepts_tile(x, y) {
                    let i = map.at(x, y);
                    self.seen[i] = st;
                    self.g[i] = 0;
                    self.from[i] = 255;
                    self.heap.push(Reverse((0, i as u32)));
                }
            }
        }
        let tiles: Vec<(i32, i32)> = starts.iter().map(|p| start_tile(map, *p, team)).collect();
        let mut left: Vec<usize> = tiles.iter().map(|t| map.at(t.0, t.1)).collect();
        left.sort_unstable();
        left.dedup();
        let mut remaining = left.len();
        while let Some(Reverse((g, i))) = self.heap.pop() {
            let i = i as usize;
            if self.done[i] == st {
                continue;
            }
            self.done[i] = st;
            self.work += 1;
            if left.binary_search(&i).is_ok() {
                remaining -= 1;
                if remaining == 0 {
                    break;
                }
            }
            let (x, y) = (i as i32 % map.w, i as i32 / map.w);
            for d in 0..8 {
                let Some((nx, ny)) = Self::step(map, x, y, d, team) else { continue };
                let j = map.at(nx, ny);
                let ng = g + if d >= 4 { 14 } else { 10 };
                if self.done[j] == st || (self.seen[j] == st && self.g[j] <= ng) {
                    continue;
                }
                self.seen[j] = st;
                self.g[j] = ng;
                self.from[j] = d as u8;
                self.heap.push(Reverse((ng, j as u32)));
            }
        }
        starts
            .iter()
            .zip(&tiles)
            .map(|(p, t)| {
                let mut i = map.at(t.0, t.1);
                if self.done[i] != st {
                    return None;
                }
                let mut out = Vec::new();
                while self.from[i] != 255 {
                    let (dx, dy) = DIRS[self.from[i] as usize];
                    i = map.at(i as i32 % map.w - dx, i as i32 / map.w - dy);
                    out.push((i as i32 % map.w, i as i32 / map.w));
                }
                Some(finish(map, *p, out, goal, team))
            })
            .collect()
    }
}

/// The tile a walker counts as standing on, even when nudged into a wall.
fn start_tile(map: &Map, p: V2, team: u8) -> (i32, i32) {
    let x = p.tx().clamp(0, map.w - 1);
    let y = p.ty().clamp(0, map.h - 1);
    map.nearest_open(x, y, team, 6).unwrap_or((x, y))
}

/// Move a point goal that sits inside something solid to the closest open tile.
fn snap_goal(map: &Map, goal: &Goal, team: u8) -> Goal {
    if !goal.is_point() {
        return *goal;
    }
    let p = goal.area.lo;
    if map.passable(p.tx(), p.ty(), team) {
        return *goal;
    }
    match map.nearest_open(p.tx(), p.ty(), team, 24) {
        Some((x, y)) => Goal { area: Aabb::point(V2::tile(x, y)), ..*goal },
        None => *goal,
    }
}

/// Tiles to waypoints, ending on the exact spot asked for.
fn finish(map: &Map, from: V2, tiles: Vec<(i32, i32)>, goal: &Goal, team: u8) -> Vec<V2> {
    let mut pts: Vec<V2> = tiles.iter().map(|t| V2::tile(t.0, t.1)).collect();
    if goal.is_point() {
        pts.pop();
        pts.push(goal.area.lo);
        smooth(map, from, &pts, team)
    } else {
        // The last leg heads for the box itself; the walker stops within reach.
        let mut out = smooth(map, from, &pts, team);
        let last = out.last().copied().unwrap_or(from);
        out.push(goal.area.closest(last));
        out
    }
}

/// Greedy string pulling.
fn smooth(map: &Map, from: V2, pts: &[V2], team: u8) -> Vec<V2> {
    let mut out = Vec::new();
    let mut cur = from;
    let mut i = 0;
    while i < pts.len() {
        let mut j = i;
        while j + 1 < pts.len() && j - i < 40 && line_clear(map, cur, pts[j + 1], team) {
            j += 1;
        }
        out.push(pts[j]);
        cur = pts[j];
        i = j + 1;
    }
    out
}

/// Can a body of ordinary width walk straight from `a` to `b`?
pub fn line_clear(map: &Map, a: V2, b: V2, team: u8) -> bool {
    let d = b - a;
    if d == V2::ZERO {
        return true;
    }
    let side = d.with_len(Fx::milli(260)).perp();
    ray_clear(map, a + side, b + side, team)
        && ray_clear(map, a - side, b - side, team)
        && ray_clear(map, a, b, team)
}

fn ray_clear(map: &Map, a: V2, b: V2, team: u8) -> bool {
    let (mut x, mut y) = (a.tx(), a.ty());
    let (ex, ey) = (b.tx(), b.ty());
    let dx = (b.x.0 - a.x.0) as i64;
    let dy = (b.y.0 - a.y.0) as i64;
    let (sx, sy) = (dx.signum() as i32, dy.signum() as i32);
    // Distances to the next grid line along each axis, cross-multiplied so the
    // comparison stays exact.
    let mut nx = if sx > 0 { ((x as i64 + 1) << 16) - a.x.0 as i64 } else { a.x.0 as i64 - ((x as i64) << 16) };
    let mut ny = if sy > 0 { ((y as i64 + 1) << 16) - a.y.0 as i64 } else { a.y.0 as i64 - ((y as i64) << 16) };
    let (ax, ay) = (dx.abs(), dy.abs());
    let mut guard = 0;
    loop {
        if !map.passable(x, y, team) {
            return false;
        }
        if (x == ex && y == ey) || guard > 700 {
            return true;
        }
        guard += 1;
        let tx = nx * ay;
        let ty = ny * ax;
        if ay == 0 || (ax != 0 && tx < ty) {
            if x == ex && ay == 0 {
                return true;
            }
            x += sx;
            nx += 65536;
        } else if ax == 0 || ty < tx {
            y += sy;
            ny += 65536;
        } else {
            // Exactly through a corner: both neighbours must be open.
            if !map.passable(x + sx, y, team) || !map.passable(x, y + sy, team) {
                return false;
            }
            x += sx;
            y += sy;
            nx += 65536;
            ny += 65536;
        }
        // Overshooting the end tile means the end point lay on a grid line.
        if (sx > 0 && x > ex) || (sx < 0 && x < ex) || (sy > 0 && y > ey) || (sy < 0 && y < ey) {
            return true;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::map::BLOCK_BUILDING;

    fn walled() -> Map {
        let mut m = Map::new(40, 40);
        for y in 0..36 {
            let i = m.at(20, y);
            m.block[i] = BLOCK_BUILDING;
        }
        m
    }
    fn length(from: V2, p: &[V2]) -> f32 {
        let mut c = from;
        let mut l = 0.0;
        for q in p {
            l += c.dist(*q).f32();
            c = *q;
        }
        l
    }

    #[test]
    fn walks_round_a_wall() {
        let m = walled();
        let mut p = Pather::default();
        let from = V2::tile(10, 10);
        let to = V2::tile(30, 10);
        let (path, ok) = p.find(&m, from, &Goal::point(to), 0, 100_000);
        assert!(ok);
        assert_eq!(*path.last().unwrap(), to);
        let l = length(from, &path);
        assert!(l > 50.0 && l < 60.0, "length {l}");
        // Every leg must be walkable by a body, not just by a point.
        let mut c = from;
        for q in &path {
            assert!(line_clear(&m, c, *q, 0), "{c:?} -> {q:?}");
            c = *q;
        }
    }

    #[test]
    fn shared_and_single_agree() {
        let m = walled();
        let mut p = Pather::default();
        let goal = Goal::near(Aabb::tiles(30, 8, 3, 3), Fx::milli(400));
        let starts: Vec<V2> = (0..12).map(|i| V2::tile(4 + i, 5 + i)).collect();
        let shared = p.find_shared(&m, &starts, &goal, 0);
        for (s, path) in starts.iter().zip(shared) {
            let path = path.unwrap();
            let (one, ok) = p.find(&m, *s, &goal, 0, 100_000);
            assert!(ok);
            let (a, b) = (length(*s, &path), length(*s, &one));
            assert!((a - b).abs() < 2.5, "{a} vs {b}");
        }
    }

    #[test]
    fn sealed_goal_gets_close() {
        let mut m = Map::new(30, 30);
        for i in 0..7 {
            for (x, y) in [(12 + i, 12), (12 + i, 18), (12, 12 + i), (18, 12 + i)] {
                let k = m.at(x, y);
                m.block[k] = BLOCK_BUILDING;
            }
        }
        let mut p = Pather::default();
        let (path, ok) = p.find(&m, V2::tile(2, 2), &Goal::point(V2::tile(15, 15)), 0, 100_000);
        assert!(!ok);
        assert!(path.last().unwrap().dist(V2::tile(15, 15)).f32() < 6.5);
    }

    #[test]
    fn rays() {
        let m = walled();
        assert!(!line_clear(&m, V2::tile(10, 10), V2::tile(30, 10), 0));
        assert!(line_clear(&m, V2::tile(10, 38), V2::tile(30, 38), 0));
        assert!(line_clear(&m, V2::tile(5, 5), V2::tile(5, 30), 0));
        assert!(line_clear(&m, V2::tile(18, 30), V2::tile(5, 3), 0));
        // Grazing the wall is not enough room.
        assert!(!line_clear(&m, V2::new(Fx::milli(19900), Fx::int(5)), V2::new(Fx::milli(19900), Fx::int(9)), 0));
    }
}
