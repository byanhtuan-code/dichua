//! Random maps. Every kingdom gets the same resources at the same distances;
//! only the angles and the land between them change.

use crate::defs::*;
use crate::fx::{isqrt, sin_turn, Fx, V2};
use crate::map::*;
use crate::player::MapKind;
use crate::rng::{hash2, Rng};
use crate::world::World;

/// Smooth value noise in 0..=65535.
fn noise(x: i32, y: i32, cell: i32, seed: u32) -> i32 {
    let (cx, cy) = (x.div_euclid(cell), y.div_euclid(cell));
    let ease = |t: i64| (t * t >> 16) * (3 * 65536 - 2 * t) >> 16;
    let fx = ease((x.rem_euclid(cell) as i64) * 65536 / cell as i64);
    let fy = ease((y.rem_euclid(cell) as i64) * 65536 / cell as i64);
    let v = |i: i32, j: i32| (hash2(cx + i, cy + j, seed) & 0xFFFF) as i64;
    let top = v(0, 0) * (65536 - fx) + v(1, 0) * fx;
    let bot = v(0, 1) * (65536 - fx) + v(1, 1) * fx;
    (((top >> 16) * (65536 - fy) + (bot >> 16) * fy) >> 16) as i32
}

/// Three octaves, 0..=65535.
fn fractal(x: i32, y: i32, cell: i32, seed: u32) -> i32 {
    (noise(x, y, cell, seed) * 4
        + noise(x, y, (cell / 2).max(2), seed ^ 0xA5A5) * 2
        + noise(x, y, (cell / 4).max(1), seed ^ 0x5A5A))
        / 7
}

fn dist(ax: i32, ay: i32, bx: i32, by: i32) -> i32 {
    isqrt(((ax - bx).pow(2) + (ay - by).pow(2)) as u64) as i32
}

struct Gen {
    size: i32,
    seed: u32,
    kind: MapKind,
    starts: Vec<(i32, i32)>,
    /// Direction from each start towards the middle of the map.
    inward: Vec<u16>,
}

pub fn generate(w: &mut World) {
    let size = w.map.w;
    let mut rng = Rng::new(w.cfg.seed ^ 0x1257_A2);
    let seed = rng.next_u32();
    let n = w.players.len().max(1);

    // Kingdoms sit on a ring, allies side by side.
    let mut seats: Vec<usize> = (0..n).collect();
    rng.shuffle(&mut seats);
    seats.sort_by_key(|p| w.players.get(*p).map_or(0, |p| p.team));
    let turn = rng.turn();
    let c = size / 2;
    let r = Fx::ratio(size * 37, 100);
    let mut starts = vec![(c, c); n];
    let mut inward = vec![0u16; n];
    for (seat, p) in seats.iter().enumerate() {
        let a = turn.wrapping_add((seat * 65536 / n) as u16);
        // Push towards the corners a little, to use a square map well.
        let (co, si) = (sin_turn(a.wrapping_add(16384)), sin_turn(a));
        let stretch = Fx::ONE + Fx((co * si).abs().0 / 4);
        let x = c + (co * r * stretch).round();
        let y = c + (si * r * stretch).round();
        starts[*p] = (x.clamp(13, size - 14), y.clamp(13, size - 14));
        inward[*p] = a.wrapping_add(32768);
    }
    let g = Gen { size, seed, kind: w.cfg.map, starts, inward };
    for (p, s) in w.players.iter_mut().zip(&g.starts) {
        p.start = (s.0 as i16, s.1 as i16);
    }

    raise_land(w, &g);
    flood(w, &g);
    paint(w, &g);
    for p in 0..w.players.len() {
        found_kingdom(w, &g, p, &mut rng);
    }
    scatter_neutral(w, &g, &mut rng);
    grow_grass(w, &g);
    open_paths(w, &g);
    w.map.elev_rev += 1;
    w.map.pass_rev += 1;
}

impl Gen {
    fn home_dist(&self, x: i32, y: i32) -> i32 {
        self.starts.iter().map(|s| dist(x, y, s.0, s.1)).min().unwrap_or(999)
    }
    /// Radius of the great stump in tiles.
    fn rim(&self) -> i32 {
        self.size * 23 / 200
    }
    /// Whether a tile lies on the stump's ragged heartwood.
    fn on_stump(&self, x: i32, y: i32) -> bool {
        let c = self.size * 8;
        let wob = fractal(x, y, 5, self.seed ^ 0x55) * 40 / 65536 - 20;
        self.kind == MapKind::TheStump && dist(x * 16 + 8, y * 16 + 8, c, c) + wob < self.rim() * 16 + 10
    }
    /// Signed distance from the brook's centre line, in 1/16 tiles.
    fn brook(&self, x: i32, y: i32) -> i32 {
        // Runs across the line joining the first two kingdoms.
        let a = self.inward[0].wrapping_add(16384);
        let d = V2::from_angle(a);
        let c = self.size / 2;
        let p = V2::int(x - c, y - c);
        let along = p.dot(d).floor();
        let across = p.cross(d);
        let bend = sin_turn((along * 900 + (self.seed & 0x7FFF) as i32) as u16) * Fx::int(5)
            + sin_turn((along * 2300) as u16) * Fx::int(2);
        ((across + bend).0 >> 12).abs()
    }
}

fn raise_land(w: &mut World, g: &Gen) {
    let s = g.size;
    let c = s / 2;
    for y in 0..=s {
        for x in 0..=s {
            let mut e = 14 + fractal(x, y, 22, g.seed) * 30 / 65536;
            match g.kind {
                MapKind::TheStump => {
                    // A broad terraced rise with a flat crown.
                    let d = dist(x, y, c, c) * 100 / c;
                    let hill = ((62 - d) * 2).clamp(0, 44);
                    e = 16 + fractal(x, y, 22, g.seed) * 14 / 65536 + hill;
                }
                MapKind::DryCreek => {
                    let d = g.brook(x, y);
                    e = e * d.clamp(20, 90) / 90 + 4;
                    e = e.max(6);
                }
                MapKind::RainPuddles => e = 15 + fractal(x, y, 18, g.seed) * 22 / 65536,
                _ => {}
            }
            // Kingdoms start on level ground.
            for (i, h) in g.starts.iter().enumerate() {
                let d = dist(x, y, h.0, h.1);
                let level = 24 + (i as i32 % 2);
                if d < 16 {
                    let t = ((d - 7).max(0) * 100 / 9).min(100);
                    e = (level * (100 - t) + e * t) / 100;
                }
            }
            let k = w.map.corner(x, y);
            w.map.elev[k] = e.clamp(2, 96) as u8;
        }
    }
}

fn flood(w: &mut World, g: &Gen) {
    let s = g.size;
    let ford_gap = s / 3;
    for y in 0..s {
        for x in 0..s {
            let home = g.home_dist(x, y);
            // Depth 0 is dry, 1 shallow, 2 deep.
            let depth = match g.kind {
                MapKind::DryCreek => {
                    let d = g.brook(x, y);
                    if d < 36 && home > 11 {
                        // Fords at regular intervals along the stream.
                        let a = V2::from_angle(g.inward[0].wrapping_add(16384));
                        let along = V2::int(x - s / 2, y - s / 2).dot(a).floor();
                        let ford = (along + s).rem_euclid(ford_gap) < 6;
                        if d > 27 || ford {
                            1
                        } else {
                            2
                        }
                    } else {
                        0
                    }
                }
                MapKind::RainPuddles => {
                    let v = fractal(x, y, 15, g.seed ^ 0x77);
                    if home <= 12 {
                        0
                    } else if v > 45200 {
                        2
                    } else if v > 42600 {
                        1
                    } else {
                        0
                    }
                }
                MapKind::TheStump => 0,
                _ => {
                    let v = fractal(x, y, 17, g.seed ^ 0x77);
                    if home <= 14 {
                        0
                    } else if v > 50800 {
                        2
                    } else if v > 48800 {
                        1
                    } else {
                        0
                    }
                }
            };
            if depth == 0 {
                continue;
            }
            let k = w.map.at(x, y);
            w.map.ground[k] = if depth == 2 { Ground::Deep } else { Ground::Shallow };
            if depth == 2 {
                w.map.block[k] |= BLOCK_WATER;
            } else {
                w.map.block[k] |= RESERVED;
            }
            let bed = if depth == 2 { 3 } else { WATER_LEVEL - 2 };
            for (cx, cy) in [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)] {
                let c = w.map.corner(cx, cy);
                w.map.elev[c] = w.map.elev[c].min(bed);
            }
        }
    }
    // Ease the banks: no corner stands far above a wet neighbour, and no dry
    // hollow dips below the waterline.
    for _ in 0..14 {
        for y in 0..=s {
            for x in 0..=s {
                let k = w.map.corner(x, y);
                let mut low = 255;
                for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                    let (nx, ny) = (x + dx, y + dy);
                    if nx >= 0 && ny >= 0 && nx <= s && ny <= s {
                        low = low.min(w.map.elev[w.map.corner(nx, ny)] as i32);
                    }
                }
                w.map.elev[k] = (w.map.elev[k] as i32).min(low + 5) as u8;
            }
        }
    }
    for y in 0..=s {
        for x in 0..=s {
            let wet = [(x - 1, y - 1), (x, y - 1), (x - 1, y), (x, y)].iter().any(|(tx, ty)| {
                w.map.inside(*tx, *ty)
                    && matches!(w.map.ground[w.map.at(*tx, *ty)], Ground::Shallow | Ground::Deep)
            });
            let k = w.map.corner(x, y);
            if !wet {
                w.map.elev[k] = w.map.elev[k].max(WATER_LEVEL + 3);
            }
        }
    }
}

fn paint(w: &mut World, g: &Gen) {
    let s = g.size;
    for y in 0..s {
        for x in 0..s {
            let k = w.map.at(x, y);
            if matches!(w.map.ground[k], Ground::Shallow | Ground::Deep) {
                continue;
            }
            let near_water = (-2..=2).any(|dy| {
                (-2..=2).any(|dx| {
                    w.map.inside(x + dx, y + dy)
                        && matches!(
                            w.map.ground[w.map.at(x + dx, y + dy)],
                            Ground::Shallow | Ground::Deep
                        )
                })
            });
            let moist = fractal(x, y, 19, g.seed ^ 0x3131);
            let leafy = fractal(x, y, 13, g.seed ^ 0x9292);
            w.map.ground[k] = if near_water {
                if moist > 34000 {
                    Ground::Mud
                } else {
                    Ground::Sand
                }
            } else if moist < 44500 && leafy < 45500 && g.on_stump(x, y) {
                Ground::Wood
            } else if moist > 39500 {
                Ground::Moss
            } else if leafy > 40000 {
                Ground::Litter
            } else if moist < 22500 {
                Ground::Sand
            } else {
                Ground::Loam
            };
        }
    }
}

fn free(w: &World, x: i32, y: i32) -> bool {
    w.map.inside(x - 1, y - 1)
        && w.map.inside(x + 1, y + 1)
        && w.map.block[w.map.at(x, y)] == 0
        && w.map.occ[w.map.at(x, y)].is_none()
}

/// Grow a compact blob of `count` nodes around a point.
fn clump(w: &mut World, rng: &mut Rng, kind: NodeKind, cx: i32, cy: i32, count: usize, amount: i32) {
    let mut open = vec![(cx, cy)];
    let mut placed = 0;
    let mut tried: Vec<(i32, i32)> = Vec::new();
    while placed < count && !open.is_empty() {
        // Prefer tiles near the middle, so patches stay round.
        let i = (0..open.len().min(6))
            .map(|_| rng.below(open.len() as u32) as usize)
            .min_by_key(|i| (open[*i].0 - cx).pow(2) + (open[*i].1 - cy).pow(2))
            .unwrap();
        let (x, y) = open.swap_remove(i);
        if free(w, x, y) {
            let v = rng.below(256) as u8;
            w.spawn_node(kind, x, y, amount, v);
            placed += 1;
        }
        for (dx, dy) in [(1, 0), (0, 1), (-1, 0), (0, -1)] {
            let t = (x + dx, y + dy);
            if dist(t.0, t.1, cx, cy) < 9 && !tried.contains(&t) {
                tried.push(t);
                open.push(t);
            }
        }
    }
}

/// A clear spot at roughly this bearing and distance from home, nudged
/// sideways until it fits.
fn site(w: &World, g: &Gen, p: usize, bearing: i32, d: i32, room: i32) -> (i32, i32) {
    let (sx, sy) = g.starts[p];
    for k in 0..48 {
        let swing = (k + 1) / 2 * if k % 2 == 0 { 1 } else { -1 } * 1100;
        let a = g.inward[p].wrapping_add((bearing + swing) as u16);
        let dd = d + k / 16;
        let v = V2::from_angle(a);
        let x = sx + (v.x * Fx::int(dd)).round();
        let y = sy + (v.y * Fx::int(dd)).round();
        let ok = (-room..=room).all(|j| (-room..=room).all(|i| free(w, x + i, y + j)));
        // Never in a rival's back yard.
        let mine = g.home_dist(x, y) == dist(x, y, sx, sy);
        if ok && mine {
            return (x, y);
        }
    }
    let a = g.inward[p].wrapping_add(bearing as u16);
    let v = V2::from_angle(a);
    let m = g.size - 3;
    (
        (sx + (v.x * Fx::int(d)).round()).clamp(2, m),
        (sy + (v.y * Fx::int(d)).round()).clamp(2, m),
    )
}

fn found_kingdom(w: &mut World, g: &Gen, p: usize, _rng: &mut Rng) {
    let (sx, sy) = g.starts[p];
    let owner = p as u8;
    // Everyone draws from the same stream, so layouts match turn for turn.
    let mut rng = Rng::new(g.seed as u64 ^ 0xBA5E);
    let deg = |d: i32| d * 65536 / 360;

    w.place(owner, BuildingKind::GreatMound, sx - 2, sy - 2, false, true);
    for i in 0..3 {
        let at = V2::new(Fx::milli(sx * 1000 - 1500 + i * 1000), Fx::milli(sy * 1000 + 3200));
        w.spawn_unit(UnitKind::Forager, owner, at, 16384);
    }
    w.spawn_unit(
        UnitKind::Courser,
        owner,
        V2::new(Fx::milli(sx * 1000 + 3300), Fx::milli(sy * 1000 + 500)),
        0,
    );
    // Each people brings its champion, so that no two colonies look alike from the start.
    w.spawn_unit(
        w.players[p].faction.def().unique,
        owner,
        V2::new(Fx::milli(sx * 1000 + 3300), Fx::milli(sy * 1000 + 2200)),
        0,
    );
    // Starting instars later than the first come with something to defend.
    for i in 0..w.players[p].age as i32 * 2 {
        let at = V2::new(Fx::milli(sx * 1000 - 3300), Fx::milli(sy * 1000 - 1500 + i * 700));
        w.spawn_unit(UnitKind::Biter, owner, at, 32768);
    }

    let spin = rng.range(0, 359);
    let at = |i: i32| deg(spin + i);
    // Aphids: four at the door, two pairs a short walk away.
    for i in 0..4 {
        let a = V2::from_angle(at(i * 90 + 45) as u16);
        let pos = V2::tile(sx, sy) + a.scale(Fx::milli(4200));
        w.spawn_unit(UnitKind::Aphid, owner, pos, rng.turn());
    }
    for i in 0..2 {
        let (x, y) = site(w, g, p, at(120 + i * 170), 12 + i, 1);
        for j in 0..2 {
            w.spawn_unit(UnitKind::Aphid, GAIA, V2::tile(x + j, y), rng.turn());
        }
    }
    let (x, y) = site(w, g, p, at(200), 8, 1);
    clump(w, &mut rng, NodeKind::Blossom, x, y, 6, 125);
    let (x, y) = site(w, g, p, at(75), 9, 1);
    clump(w, &mut rng, NodeKind::ResinBead, x, y, 7, 800);
    let (x, y) = site(w, g, p, at(290), 10, 1);
    clump(w, &mut rng, NodeKind::Pebble, x, y, 5, 350);
    // Further out, worth walling in or fighting over.
    let (x, y) = site(w, g, p, deg(-35), 19, 1);
    clump(w, &mut rng, NodeKind::ResinBead, x, y, 4, 800);
    let (x, y) = site(w, g, p, deg(40), 20, 1);
    clump(w, &mut rng, NodeKind::Pebble, x, y, 4, 350);
    let (x, y) = site(w, g, p, deg(150), 17, 1);
    clump(w, &mut rng, NodeKind::ResinBead, x, y, 4, 800);
    // Hunting.
    let (x, y) = site(w, g, p, at(330), 14, 1);
    for j in 0..3 {
        w.spawn_unit(UnitKind::Woodlouse, GAIA, V2::tile(x + j % 2, y + j / 2), rng.turn());
    }
    for i in 0..2 {
        let (x, y) = site(w, g, p, at(20 + i * 130), 16, 1);
        w.spawn_unit(UnitKind::Hornworm, GAIA, V2::tile(x, y), rng.turn());
    }
    // Stands of tall grass on three sides, plus a few loose stalks.
    for i in 0..3 {
        let (x, y) = site(w, g, p, at(i * 118 + 30), 13, 1);
        clump(w, &mut rng, NodeKind::Stalk, x, y, 30, 100);
    }
    for i in 0..4 {
        let (x, y) = site(w, g, p, at(i * 83 + 10), 7, 0);
        if free(w, x, y) {
            let v = rng.below(256) as u8;
            w.spawn_node(NodeKind::Stalk, x, y, 100, v);
        }
    }
}

/// Landmarks from this variant on are pieces of the great stump: 32 headings for each shape.
pub const STUMP: u8 = 40;

/// The rim of a rotten stump stands round the middle in pieces. One gate looks
/// at every kingdom; what lies between them repeats, so that all have the same way in.
fn raise_stump(w: &mut World, g: &Gen, rng: &mut Rng) {
    let (n, r, c) = (w.players.len().max(1) as i32, g.rim(), g.size / 2);
    // Along the rim, everything is measured in sixteenths of a tile.
    let sector = r * 16 * 6283 / 1000 / n;
    let base = g.inward[0].wrapping_add(32768);
    let mut gates = vec![(0, 52)];
    if sector > 26 * 16 {
        gates.push((sector * 58 / 100, 44));
    }
    gates.push((sector, 52));
    let mut pieces = vec![];
    let mut last = 9;
    for k in 1..gates.len() {
        let (from, to) = (gates[k - 1].0 + gates[k - 1].1, gates[k].0 - gates[k].1);
        let count = (to - from + 34) / 70;
        for i in 0..count {
            let mut shape = [0, 0, 0, 1, 1, 1, 2, 2][rng.below(8) as usize];
            if shape == last {
                shape = (shape + 1) % 3;
            }
            last = shape;
            let at = from + (to - from) * (2 * i + 1) / (2 * count);
            pieces.push((shape, at, rng.range(-6, 6)));
            if i % 2 == 0 {
                pieces.push((3, at + rng.range(-14, 14), 46));
            }
        }
    }
    for s in 0..n {
        for (shape, at, out) in &pieces {
            let a = base.wrapping_add(((s * sector + at) as i64 * 65536 / (n * sector) as i64) as u16);
            let turn = (a as i32 + 1024) / 2048 % 32;
            let to = V2::from_angle((turn * 2048) as u16);
            let mid = V2::int(c, c) + V2::from_angle(a).scale(Fx::ratio(r * 16 + out, 16));
            let (x, y) = (mid.tx(), mid.ty());
            if !free(w, x, y) {
                continue;
            }
            w.spawn_node_sized(NodeKind::Landmark, x, y, 1, 1, 1, STUMP + (shape * 32 + turn) as u8);
            // Half its length and depth, inwards and outwards.
            let (half, inner, outer) = if *shape == 3 { (Fx::ratio(1, 2), 40, 24) } else { (Fx::ratio(12, 5), 12, 16) };
            for j in -3..=3 {
                for i in -3..=3 {
                    let d = V2::int(i, j);
                    let (u, v) = (d.dot(to), d.cross(to));
                    if v.abs() <= half && u <= Fx::ratio(outer, 16) && u >= -Fx::ratio(inner, 16) && free(w, x + i, y + j) {
                        let k = w.map.at(x + i, y + j);
                        w.map.block[k] |= BLOCK_NODE;
                    }
                }
            }
        }
    }
}

fn scatter_neutral(w: &mut World, g: &Gen, rng: &mut Rng) {
    if g.kind == MapKind::TheStump {
        raise_stump(w, g, rng);
    }
    let s = g.size;
    let pick = |w: &World, rng: &mut Rng, min_home: i32, room: i32| -> Option<(i32, i32)> {
        for _ in 0..200 {
            let x = rng.range(5, s - 6);
            let y = rng.range(5, s - 6);
            if g.home_dist(x, y) >= min_home
                && (-room..=room).all(|j| (-room..=room).all(|i| free(w, x + i, y + j)))
            {
                return Some((x, y));
            }
        }
        None
    };
    let area = s * s;
    let n = w.players.len().max(1);
    let deg = |d: i32| d * 65536 / 360;
    // Whatever is worth fighting over lies at the same bearing and distance
    // from every kingdom. Amber Hearts: one in the middle, one or more each.
    let mut held = 0;
    let c = s / 2;
    'middle: for k in 0..160 {
        let v = V2::from_angle((k * 9400) as u16);
        let r = k / 12;
        let (x, y) = (c + (v.x * Fx::int(r)).round(), c + (v.y * Fx::int(r)).round());
        if (-1..=1).all(|j| (-1..=1).all(|i| free(w, x + i, y + j))) {
            w.spawn_node(NodeKind::AmberHeart, x, y, 1, 0);
            held += 1;
            break 'middle;
        }
    }
    let each = if n < 4 { 2 } else { 1 };
    for ring in 0..each {
        // To one side of the line that joins a kingdom to the middle, then the other.
        let side = if rng.chance(1, 2) { 1 } else { -1 } * (1 - ring * 2);
        let bearing = deg(side * (rng.range(38, 62) + ring * 24));
        let d = 21 + rng.range(0, s / 24);
        for p in 0..w.players.len() {
            let (x, y) = site(w, g, p, bearing, d, 1);
            if free(w, x, y) {
                w.spawn_node(NodeKind::AmberHeart, x, y, 1, 0);
                held += 1;
            }
        }
    }
    w.hearts_total = held;

    if g.kind == MapKind::TheStump {
        for i in 0..6 {
            let v = V2::from_angle((i * 65536 / 6) as u16);
            let r = Fx::int(g.rim() - 5);
            let (x, y) = (c + (v.x * r).round(), c + (v.y * r).round());
            let kind = if i % 3 == 2 { NodeKind::Pebble } else { NodeKind::ResinBead };
            clump(w, rng, kind, x, y, 6, if i % 3 == 2 { 350 } else { 800 });
        }
    }
    let share = (area / 1300 / n as i32).max(2);
    for i in 0..share {
        let (kind, many, amount) = match i % 3 {
            0 => (NodeKind::ResinBead, 4, 800),
            1 => (NodeKind::Pebble, 4, 350),
            _ => (NodeKind::Blossom, 5, 125),
        };
        // Alternate sides, a little further out each time.
        let bearing = deg((i % 2 * 2 - 1) * rng.range(12, 105));
        let d = 22 + i * (s / 2 - 24).max(3) / share + rng.range(0, 3);
        for p in 0..w.players.len() {
            let (x, y) = site(w, g, p, bearing, d, 1);
            if g.home_dist(x, y) >= 16 {
                clump(w, rng, kind, x, y, many, amount);
            }
        }
    }
    // Landmarks: things that fell from the world above.
    for i in 0..(area / 1500).max(4) {
        let v = i % 5;
        let (lw, lh) = [(3, 3), (2, 2), (4, 1), (3, 3), (2, 2)][v as usize];
        if let Some((x, y)) = pick(w, rng, 15, 2) {
            w.spawn_node_sized(NodeKind::Landmark, x - 1, y - 1, lw, lh, 1, (v * 8 + rng.range(0, 7)) as u8);
        }
    }
    for _ in 0..area / 1900 {
        if let Some((x, y)) = pick(w, rng, 23, 0) {
            w.spawn_unit(UnitKind::WolfSpider, GAIA, V2::tile(x, y), rng.turn());
        }
    }
    for _ in 0..area / 2600 {
        if let Some((x, y)) = pick(w, rng, 20, 1) {
            for j in 0..3 {
                w.spawn_unit(UnitKind::Woodlouse, GAIA, V2::tile(x + j % 2, y + j / 2), rng.turn());
            }
        }
    }
}

fn grow_grass(w: &mut World, g: &Gen) {
    let s = g.size;
    let (threshold, clearing) = match g.kind {
        MapKind::TallGrass => (33000, 15),
        MapKind::RainPuddles => (43500, 15),
        MapKind::TheStump => (42500, 17),
        MapKind::DryCreek => (42500, 16),
        MapKind::MeadowFloor => (44500, 17),
    };
    for y in 1..s - 1 {
        for x in 1..s - 1 {
            let v = fractal(x, y, 14, g.seed ^ 0xF0F0);
            let edge = x.min(y).min(s - 1 - x).min(s - 1 - y);
            // Thicker towards the rim, where the meadow closes in.
            let t = threshold - (6 - edge.min(6)) * 2200;
            if v < t || g.home_dist(x, y) < clearing || !free(w, x, y) {
                continue;
            }
            // Leave breathing room round anything worth reaching.
            let crowded = (-1..=1).any(|j| {
                (-1..=1).any(|i| {
                    let o = w.map.occ[w.map.at(x + i, y + j)];
                    o.is_node() && w.nodes.get(o).is_some_and(|n| n.kind != NodeKind::Stalk)
                })
            });
            if crowded || (g.kind == MapKind::TheStump && dist(x, y, s / 2, s / 2) < g.rim() + 4) {
                continue;
            }
            let h = hash2(x, y, g.seed);
            if h % 100 < 88 {
                w.spawn_node(NodeKind::Stalk, x, y, 100, (h >> 8) as u8);
            }
        }
    }
}

/// Every kingdom must be able to walk to every other one.
fn open_paths(w: &mut World, g: &Gen) {
    let n = g.starts.len();
    for i in 0..n {
        let j = (i + 1) % n;
        if i == j {
            continue;
        }
        let lanes: &[i32] = if g.kind == MapKind::TallGrass { &[0, -9, 9] } else { &[0] };
        for bow in lanes {
            carve(w, g, g.starts[i], g.starts[j], *bow, *bow != 0 || !linked(w, g.starts[i], g.starts[j]));
        }
    }
    // The middle too, since that is where the interesting things are.
    let c = (g.size / 2, g.size / 2);
    for i in 0..n {
        if !linked(w, g.starts[i], c) {
            carve(w, g, g.starts[i], c, 0, true);
        }
    }
}

fn linked(w: &World, a: (i32, i32), b: (i32, i32)) -> bool {
    let m = &w.map;
    let Some(from) = m.nearest_open(a.0, a.1 + 3, 253, 8) else { return false };
    let Some(to) = m.nearest_open(b.0, b.1 + 3, 253, 8) else { return false };
    let mut seen = vec![false; m.block.len()];
    let mut stack = vec![from];
    seen[m.at(from.0, from.1)] = true;
    while let Some((x, y)) = stack.pop() {
        if (x, y) == to {
            return true;
        }
        for (dx, dy) in [(1, 0), (0, 1), (-1, 0), (0, -1)] {
            let (nx, ny) = (x + dx, y + dy);
            if m.passable(nx, ny, 253) && !seen[m.at(nx, ny)] {
                seen[m.at(nx, ny)] = true;
                stack.push((nx, ny));
            }
        }
    }
    false
}

/// Cut a winding lane three tiles wide, fording water on the way.
fn carve(w: &mut World, g: &Gen, a: (i32, i32), b: (i32, i32), bow: i32, needed: bool) {
    if !needed {
        return;
    }
    let steps = dist(a.0, a.1, b.0, b.1).max(1);
    let dir = V2::int(b.0 - a.0, b.1 - a.1).normalized();
    let side = dir.perp();
    for k in 0..=steps {
        let t = Fx::ratio(k, steps);
        let arch = sin_turn((t.0 / 2) as u16) * Fx::int(bow);
        let wob = sin_turn((k * 2600 + (g.seed & 0xFFFF) as i32) as u16) * Fx::int(2);
        let mid = V2::int(a.0, a.1) + dir.scale(Fx::int(k)) + side.scale(arch + wob * sin_turn((t.0 / 2) as u16));
        for j in -1..=1 {
            for i in -1..=1 {
                let (x, y) = (mid.tx() + i, mid.ty() + j);
                if !w.map.inside(x, y) {
                    continue;
                }
                let m = w.map.at(x, y);
                let o = w.map.occ[m];
                if o.is_node() && w.nodes.get(o).is_some_and(|n| n.kind == NodeKind::Stalk) {
                    w.remove_node(o);
                }
                if w.map.ground[m] == Ground::Deep {
                    w.map.ground[m] = Ground::Shallow;
                    w.map.block[m] = (w.map.block[m] & !BLOCK_WATER) | RESERVED;
                    for (cx, cy) in [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)] {
                        let c = w.map.corner(cx, cy);
                        w.map.elev[c] = w.map.elev[c].max(WATER_LEVEL - 2);
                    }
                }
            }
        }
    }
}
