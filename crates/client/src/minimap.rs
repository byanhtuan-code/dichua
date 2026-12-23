//! The little map: one pixel per tile, turned into a diamond by the page.

use crate::cast::COLORS;
use instar_sim::defs::*;
use instar_sim::map::BLOCK_NODE;
use instar_sim::world::World;

/// In the order of `map::Ground`.
const GROUND: [[f32; 3]; 8] = [
    [96.0, 72.0, 46.0],
    [78.0, 98.0, 40.0],
    [120.0, 84.0, 48.0],
    [168.0, 142.0, 98.0],
    [70.0, 54.0, 38.0],
    [74.0, 110.0, 104.0],
    [30.0, 60.0, 70.0],
    [134.0, 80.0, 44.0],
];
/// Scenery that fills its tiles without standing in their index: the stump's rim.
const RIM: [f32; 3] = [52.0, 40.0, 30.0];

#[derive(Default)]
pub struct Minimap {
    base: Vec<[f32; 3]>,
    rev: u32,
    pub px: Vec<u8>,
}

impl Minimap {
    pub fn draw(&mut self, w: &World, me: u8) {
        let (mw, mh) = (w.map.w, w.map.h);
        let n = (mw * mh) as usize;
        if self.base.len() != n || self.rev != w.map.elev_rev {
            self.rev = w.map.elev_rev;
            self.base = (0..n as i32)
                .map(|i| {
                    let (x, y) = (i % mw, i / mw);
                    let e = |cx, cy| w.map.elev[w.map.corner(cx, cy)] as f32;
                    // Lit from the left, like the world itself.
                    let slope = (e(x, y + 1) - e(x + 1, y)) * 0.03;
                    let k = (0.95 + slope + (e(x, y) - 24.0) * 0.006).clamp(0.55, 1.45);
                    let rim = w.map.block[i as usize] & BLOCK_NODE != 0 && w.map.occ[i as usize].is_none();
                    if rim { RIM } else { GROUND[w.map.ground[i as usize] as usize] }.map(|c| c * k)
                })
                .collect();
        }
        let eyes = if me == GAIA { 0xffu16 } else { w.eyes(me) as u16 };
        let all = me == GAIA;
        self.px.resize(n * 4, 255);
        for i in 0..n {
            let f = w.map.fog[i];
            let k = if all || f & eyes != 0 { 1.0 } else if (f >> 8) & eyes != 0 { 0.52 } else { 0.0 };
            for c in 0..3 {
                self.px[i * 4 + c] = (self.base[i][c] * k + 7.0 * (1.0 - k)) as u8;
            }
            self.px[i * 4 + 3] = 255;
        }
        let known = |x: i32, y: i32| all || w.map.explored(x, y, eyes as u8);
        let visible = |x: i32, y: i32| all || w.map.visible(x, y, eyes as u8);
        let px = &mut self.px;
        let mut put = |x: i32, y: i32, c: [u8; 3]| {
            if x >= 0 && y >= 0 && x < mw && y < mh {
                let o = ((y * mw + x) * 4) as usize;
                px[o..o + 3].copy_from_slice(&c);
            }
        };
        for n in w.nodes.iter() {
            let (x, y) = (n.x as i32, n.y as i32);
            if !known(x, y) {
                continue;
            }
            let c = match n.kind {
                NodeKind::Stalk => [38, 66, 22],
                NodeKind::Blossom => [226, 132, 168],
                NodeKind::ResinBead => [242, 158, 34],
                NodeKind::Pebble => [206, 204, 196],
                NodeKind::Carcass => [180, 90, 70],
                NodeKind::AmberHeart => [255, 236, 120],
                NodeKind::Landmark => [112, 104, 92],
            };
            for j in 0..n.h as i32 {
                for i in 0..n.w as i32 {
                    put(x + i, y + j, c);
                }
            }
            if n.kind == NodeKind::AmberHeart {
                [(1, 0), (-1, 0), (0, 1), (0, -1)].iter().for_each(|d| put(x + d.0, y + d.1, c));
            }
        }
        let color = |o: u8| w.players.get(o as usize).map_or([150, 132, 104], |p| COLORS[p.color as usize % 8].1);
        for b in w.blds.iter() {
            let ours = all || w.team(b.owner) == w.team(me);
            if !(ours || b.started && b.tiles().any(|(x, y)| known(x, y))) {
                continue;
            }
            let c = color(b.owner);
            b.tiles().for_each(|(x, y)| put(x, y, c));
        }
        for u in w.units.iter().filter(|u| u.inside.is_none()) {
            let (x, y) = (u.pos.tx(), u.pos.ty());
            let ours = all || (u.owner != GAIA && w.team(u.owner) == w.team(me));
            if !ours && (!visible(x, y) || u.hidden) {
                continue;
            }
            let c = color(u.owner).map(|v| v.saturating_add(36));
            put(x, y, c);
            if u.owner != GAIA {
                put(x + 1, y, c);
                put(x, y + 1, c);
                put(x + 1, y + 1, c);
            }
        }
    }
}
