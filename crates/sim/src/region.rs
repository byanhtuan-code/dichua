//! Connected walkable regions, per team because gates open for friends.
//!
//! Labels are a pure function of the map, so caching them cannot make peers
//! disagree. Only equality between labels is ever used.

use crate::fx::V2;
use crate::map::Map;
use crate::path::Goal;

#[derive(Clone, Default)]
pub(crate) struct Regions {
    rev: u32,
    teams: Vec<(u8, Vec<u16>)>,
    stack: Vec<u32>,
}

impl Regions {
    pub fn refresh(&mut self, map: &Map, teams: impl Iterator<Item = u8>) {
        if self.rev == map.pass_rev {
            return;
        }
        self.rev = map.pass_rev;
        self.teams.clear();
        for t in teams {
            if !self.teams.iter().any(|x| x.0 == t) {
                let l = self.label(map, t);
                self.teams.push((t, l));
            }
        }
    }

    fn label(&mut self, map: &Map, team: u8) -> Vec<u16> {
        let mut out = vec![0u16; map.block.len()];
        let mut next = 0u16;
        for s in 0..out.len() {
            let (x, y) = (s as i32 % map.w, s as i32 / map.w);
            if out[s] != 0 || !map.passable(x, y, team) {
                continue;
            }
            next = next.saturating_add(1);
            out[s] = next;
            self.stack.push(s as u32);
            while let Some(i) = self.stack.pop() {
                let (x, y) = (i as i32 % map.w, i as i32 / map.w);
                for (dx, dy) in [(1, 0), (0, 1), (-1, 0), (0, -1)] {
                    let (nx, ny) = (x + dx, y + dy);
                    if map.passable(nx, ny, team) {
                        let j = map.at(nx, ny);
                        if out[j] == 0 {
                            out[j] = next;
                            self.stack.push(j as u32);
                        }
                    }
                }
            }
        }
        out
    }

    /// Label of a tile, 0 when solid or unknown.
    #[inline]
    pub fn at(&self, map: &Map, x: i32, y: i32, team: u8) -> u16 {
        if !map.inside(x, y) {
            return 0;
        }
        match self.teams.iter().find(|t| t.0 == team).or(self.teams.first()) {
            Some(t) => t.1[map.at(x, y)],
            None => 0,
        }
    }

    /// Label of the closest open ground to a point.
    pub fn near(&self, map: &Map, p: V2, team: u8) -> u16 {
        match map.nearest_open(p.tx(), p.ty(), team, 6) {
            Some((x, y)) => self.at(map, x, y, team),
            None => 0,
        }
    }

    /// Does any acceptable tile of this goal lie in region `reg`?
    pub fn touches(&self, map: &Map, goal: &Goal, reg: u16, team: u8) -> bool {
        if goal.is_point() {
            let p = goal.area.lo;
            return self.near(map, p, team) == reg;
        }
        let r = goal.reach.floor() + 1;
        for y in goal.area.lo.ty() - r..=goal.area.hi.ty() + r {
            for x in goal.area.lo.tx() - r..=goal.area.hi.tx() + r {
                if self.at(map, x, y, team) == reg && goal.accepts_tile(x, y) {
                    return true;
                }
            }
        }
        false
    }

    /// The tile of region `reg` nearest to a point.
    pub fn closest(&self, map: &Map, p: V2, reg: u16, team: u8) -> Option<(i32, i32)> {
        let (cx, cy) = (p.tx(), p.ty());
        for r in 0..map.w.max(map.h) {
            let mut best: Option<(i32, i32, i32)> = None;
            for d in -r..=r {
                for (x, y) in [(cx + d, cy - r), (cx + d, cy + r), (cx - r, cy + d), (cx + r, cy + d)] {
                    if self.at(map, x, y, team) == reg {
                        let k = ((x - cx).pow(2) + (y - cy).pow(2), y, x);
                        if best.is_none_or(|b| k < b) {
                            best = Some(k);
                        }
                    }
                }
            }
            if let Some((_, y, x)) = best {
                return Some((x, y));
            }
        }
        None
    }
}
