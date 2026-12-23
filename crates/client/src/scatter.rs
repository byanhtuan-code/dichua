//! Loose litter: grains, needles, sprouts and big fallen leaves. Scenery only.

use crate::cast::Cast;
use crate::heights::{hash, noise, Heights};
use crate::render::{Decal, Inst, ModelId, F_SHADE};
use glam::{Quat, Vec3};
use instar_sim::map::{Ground, Map, BLOCK_NODE, WATER_LEVEL};

/// Family, share per tile on each ground, smallest and largest scale.
type Row = (&'static str, [f32; 8], f32, f32);
//                         loam  moss  litter sand  mud  shallow deep  wood
const ROWS: [Row; 14] = [
    ("grain", [1.7, 0.6, 0.8, 2.4, 0.8, 0.5, 0.0, 0.5], 0.7, 1.5),
    ("pebble", [0.32, 0.12, 0.18, 0.8, 0.22, 0.55, 0.0, 0.05], 0.6, 1.5),
    ("needle", [0.40, 0.25, 1.5, 0.12, 0.2, 0.0, 0.0, 0.3], 0.8, 1.3),
    ("twig", [0.09, 0.05, 0.30, 0.03, 0.06, 0.0, 0.0, 0.1], 0.7, 1.4),
    ("leafbit", [0.32, 0.18, 1.35, 0.06, 0.30, 0.0, 0.0, 0.34], 0.7, 1.5),
    ("moss", [0.14, 2.1, 0.22, 0.0, 0.06, 0.0, 0.0, 0.42], 0.7, 1.5),
    ("sprout", [0.12, 0.30, 0.08, 0.01, 0.05, 0.0, 0.0, 0.1], 0.7, 1.3),
    ("clover", [0.05, 0.20, 0.03, 0.0, 0.0, 0.0, 0.0, 0.03], 0.8, 1.2),
    ("blade", [0.16, 0.42, 0.10, 0.02, 0.05, 0.0, 0.0, 0.05], 0.7, 1.4),
    ("seed", [0.07, 0.04, 0.12, 0.06, 0.02, 0.0, 0.0, 0.05], 0.8, 1.2),
    ("bark", [0.05, 0.03, 0.24, 0.01, 0.05, 0.0, 0.0, 0.42], 0.7, 1.4),
    ("petal", [0.03, 0.04, 0.03, 0.0, 0.02, 0.04, 0.02, 0.02], 0.8, 1.2),
    ("duckweed", [0.0, 0.0, 0.0, 0.0, 0.0, 0.5, 0.18, 0.0], 0.7, 1.3),
    ("reed", [0.0, 0.0, 0.0, 0.0, 0.05, 0.16, 0.0, 0.0], 0.8, 1.3),
];

/// How a scrap rests on the ground.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Seat {
    /// Leans with the slope.
    Flat,
    Upright,
    Afloat,
}
impl Seat {
    /// Put a scrap back on ground that has changed under it.
    pub fn settle(self, i: &mut Inst, h: &Heights) {
        if self == Seat::Afloat {
            return;
        }
        i.pos.y = h.at(i.pos.x, i.pos.z);
        if self == Seat::Flat {
            let was = Quat::from_array(i.rot);
            let turn = Quat::from_rotation_arc((was * Vec3::Y).normalize(), h.normal(i.pos.x, i.pos.z, 0.15));
            i.rot = (turn * was).normalize().to_array();
        }
    }
}

pub struct Scrap {
    /// Index of the tile it lies on.
    pub tile: u32,
    pub model: ModelId,
    pub seat: Seat,
    pub inst: Inst,
}

struct Dice(u32);
impl Dice {
    fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(747796405).wrapping_add(2891336453);
        let w = ((self.0 >> ((self.0 >> 28) + 4)) ^ self.0).wrapping_mul(277803737);
        (((w >> 22) ^ w) >> 8) as f32 / 16777216.0
    }
}

pub fn litter(map: &Map, h: &Heights, cast: &Cast, seed: u32) -> Vec<Scrap> {
    let rows: Vec<(&Row, &Vec<ModelId>)> =
        ROWS.iter().filter_map(|r| cast.litter.iter().find(|l| l.0 == r.0).map(|l| (r, &l.1))).collect();
    let water = WATER_LEVEL as f32 / 16.0;
    let mut out = vec![];
    for y in 0..map.h {
        for x in 0..map.w {
            let t = map.at(x, y);
            let g = map.ground[t] as usize;
            let mut d = Dice(seed ^ (t as u32).wrapping_mul(0x9E3779B1) ^ 0x5bd1e995);
            d.next();
            // Litter gathers in drifts and thins out in between.
            let clump = noise(x as f32 * 0.23, y as f32 * 0.23, seed) * 1.5 + 0.25;
            let taken = map.block[t] & BLOCK_NODE != 0;
            for (row, models) in &rows {
                let mut n = row.1[g] * clump;
                let tall = matches!(row.0, "blade" | "reed" | "clover" | "sprout");
                if tall && taken {
                    n *= 0.3;
                }
                while n > 0.0 {
                    if d.next() > n {
                        break;
                    }
                    n -= 1.0;
                    let (px, pz) = (x as f32 + d.next(), y as f32 + d.next());
                    let gy = h.at(px, pz);
                    let floats = row.0 == "duckweed" || (row.0 == "petal" && gy < water);
                    let seat = if floats { Seat::Afloat } else if tall { Seat::Upright } else { Seat::Flat };
                    if row.0 == "duckweed" && gy > water - 0.05 {
                        continue;
                    }
                    let py = if floats { water } else { gy };
                    let turn = Quat::from_rotation_y(d.next() * std::f32::consts::TAU);
                    let lean = if seat == Seat::Flat { Quat::from_rotation_arc(Vec3::Y, h.normal(px, pz, 0.15)) } else { Quat::IDENTITY };
                    let s = row.2 + (row.3 - row.2) * d.next() * d.next();
                    // Pale scraps would draw the eye away from the insects.
                    let dim = match row.0 {
                        "leafbit" => 0.50,
                        "petal" | "seed" | "grain" => 0.70,
                        "needle" | "bark" | "twig" => 0.74,
                        _ => 0.86,
                    };
                    let shade = dim * (0.8 + d.next() * 0.4);
                    let i = Inst {
                        pos: Vec3::new(px, py, pz),
                        scale: s,
                        rot: (lean * turn).to_array(),
                        tint: [shade, shade, shade, 0.0],
                        mask: [0, F_SHADE, (d.next() * 65535.0) as u32, 0],
                        ..Default::default()
                    };
                    let model = models[(d.next() * models.len() as f32) as usize % models.len()];
                    out.push(Scrap { tile: t as u32, model, seat, inst: i });
                }
            }
        }
    }
    out
}

/// Whole leaves plastered to the ground.
pub fn leaves(map: &Map, layers: u32, seed: u32) -> Vec<Decal> {
    let mut out = vec![];
    for y in 0..map.h {
        for x in 0..map.w {
            let p = match map.ground[map.at(x, y)] {
                Ground::Litter => 0.20,
                Ground::Loam => 0.022,
                Ground::Moss => 0.012,
                Ground::Mud => 0.05,
                Ground::Wood => 0.03,
                _ => 0.0,
            };
            let r = hash(x, y, seed ^ 77);
            if r >= p {
                continue;
            }
            let v = |k: u32| hash(x, y, seed.wrapping_add(k * 991));
            let size = 0.75 + v(1) * v(2) * 1.9;
            let warm = 0.52 + v(3) * 0.36;
            out.push(Decal {
                at: [x as f32 + v(4), y as f32 + v(5), size, v(6) * std::f32::consts::TAU],
                color: [warm, warm * (0.88 + v(7) * 0.16), warm * (0.82 + v(8) * 0.2), 1.0],
                shape: [0.0, (v(9) * layers as f32).floor().min(layers as f32 - 1.0), 0.0, v(10)],
            });
        }
    }
    // Large ones underneath.
    out.sort_by(|a, b| b.at[2].total_cmp(&a.at[2]));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scraps_follow_the_ground_when_it_is_levelled() {
        let mut m = Map::new(16, 16);
        for (i, e) in m.elev.iter_mut().enumerate() {
            *e = 30 + (i % 17) as u8 * 3;
        }
        let slope = Heights::new(&m);
        let n = slope.normal(8.3, 8.6, 0.15);
        let lie = |h: &Heights, up: Vec3| Inst {
            pos: Vec3::new(8.3, h.at(8.3, 8.6), 8.6),
            rot: (Quat::from_rotation_arc(Vec3::Y, up) * Quat::from_rotation_y(1.0)).to_array(),
            ..Default::default()
        };
        m.elev.iter_mut().for_each(|e| *e = 40);
        let flat = Heights::new(&m);
        let up = flat.normal(8.3, 8.6, 0.15);
        for (seat, before, after) in [(Seat::Flat, n, up), (Seat::Upright, Vec3::Y, Vec3::Y)] {
            let mut i = lie(&slope, before);
            assert!((i.pos.y - flat.at(8.3, 8.6)).abs() > 0.2, "the test ground must move");
            seat.settle(&mut i, &flat);
            assert_eq!(i.pos.y, flat.at(8.3, 8.6));
            assert!((Quat::from_array(i.rot) * Vec3::Y).dot(after) > 0.9999);
        }
        let mut i = lie(&slope, Vec3::Y);
        let was = i.pos;
        Seat::Afloat.settle(&mut i, &flat);
        assert_eq!(i.pos, was);
    }
}
