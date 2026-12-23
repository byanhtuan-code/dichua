//! Reference data for the page: the field guide, tooltips, the final tally.

use crate::cast::COLORS;
use crate::ui::AGES;
use instar_sim::defs::*;
use instar_sim::fx::V2;
use instar_sim::map::Ground;
use instar_sim::player::*;
use instar_sim::world::{World, DIG_TICKS};
use serde_json::{json, Value};

pub fn all() -> Value {
    let units: Vec<Value> = ALL_UNITS
        .iter()
        .map(|k| {
            let d = k.def();
            json!({
                "id": *k as u8, "name": d.name, "tiers": d.tiers, "desc": d.desc, "cost": d.cost, "time": d.train / TICKS_PER_SEC, "hp": d.hp, "attack": d.attack,
                "armor": d.armor, "range": d.range.f32(), "speed": d.speed.f32() * TICKS_PER_SEC as f32, "age": d.age, "at": d.at.map(|b| b as u8),
                "unique": k.is(class::UNIQUE), "class": klass(*k),
            })
        })
        .collect();
    let blds: Vec<Value> = ALL_BUILDINGS
        .iter()
        .map(|k| {
            let d = k.def();
            json!({
                "id": *k as u8, "name": d.name, "desc": d.desc, "cost": d.cost, "time": d.time / TICKS_PER_SEC, "hp": d.hp, "age": d.age, "page": d.page,
                "needs": d.needs.map(|b| b as u8), "size": [d.size.0, d.size.1],
            })
        })
        .collect();
    let techs: Vec<Value> = ALL_TECHS
        .iter()
        .map(|t| {
            let d = t.def();
            json!({
                "id": *t as u8, "name": d.name, "desc": d.desc, "cost": d.cost, "time": d.time / TICKS_PER_SEC, "at": d.at as u8, "age": d.age,
                "needs": d.needs.map(|n| n as u8), "faction": d.faction.map(|f| f as u8), "glyph": glyph(d.fx),
            })
        })
        .collect();
    let factions: Vec<Value> = FACTIONS
        .iter()
        .map(|f| {
            let d = f.def();
            json!({"id": *f as u8, "name": d.name, "people": d.people, "blurb": d.blurb, "perks": d.perks, "unique": d.unique as u8, "tech": d.unique_tech as u8})
        })
        .collect();
    let maps: Vec<Value> = MAP_KINDS.iter().map(|m| json!({"id": *m as u8, "name": m.name(), "desc": about(*m)})).collect();
    json!({
        "units": units, "buildings": blds, "techs": techs, "factions": factions, "maps": maps, "ages": AGES,
        "colors": COLORS.iter().map(|c| json!({"name": c.0, "rgb": c.1})).collect::<Vec<_>>(),
        "res": RES.iter().map(|r| r.name()).collect::<Vec<_>>(), "moods": crate::sky::MOODS,
    })
}

fn about(m: MapKind) -> &'static str {
    match m {
        MapKind::MeadowFloor => "Đất mùn thoáng với cỏ rải rác. Dễ dàn trận, ít chỗ ẩn nấp.",
        MapKind::TallGrass => "Rừng cỏ dày đan xen vài lối nhỏ. Nhiều Sợi Cỏ và dễ phục kích.",
        MapKind::RainPuddles => "Nhiều vũng nước sau mưa. Các dải đất hẹp là điểm nóng giao tranh.",
        MapKind::DryCreek => "Một dòng suối uốn lượn chia cắt bản đồ với vài bãi cạn qua sông.",
        MapKind::TheStump => "Gốc cây khổng lồ với vòng vỏ như thành trì. Nhựa Cây và Sỏi Thạch tụ ở trung tâm.",
    }
}

fn klass(k: UnitKind) -> &'static str {
    match k {
        UnitKind::Forager => "Thợ",
        k if k.is(class::FLYING) => "Quân bay",
        k if k.is(class::INFANTRY) => "Bộ binh",
        k if k.is(class::RANGED) => "Đánh xa",
        k if k.is(class::BEETLE) => "Bọ giáp",
        k if k.is(class::SIEGE) => "Công thành",
        k if k.is(class::PRIEST) => "Pháp sư",
        k if k.is(class::HERD) => "Vật nuôi",
        _ => "Hoang dã",
    }
}

/// Picture symbol for a study, and whom it is for.
fn glyph(fx: &[Fxn]) -> [Value; 2] {
    let who = |m: u32| -> Value {
        let u = [
            (class::WORKER, 0u8),
            (class::INFANTRY, 1),
            (class::RANGED, 3),
            (class::BEETLE, 6),
            (class::SIEGE, 7),
            (class::PRIEST, 10),
        ];
        u.iter().find(|x| m & x.0 != 0).map_or(Value::Null, |x| json!(format!("u{}", x.1)))
    };
    match fx.first() {
        Some(Fxn::Age(a)) => [json!("age"), json!(a)],
        Some(Fxn::Line(k, ..)) => [json!("up"), json!(format!("u{}", *k as u8))],
        Some(Fxn::Attack(m, _) | Fxn::Bonus(m, ..)) => [json!("attack"), who(*m)],
        Some(Fxn::Armor(m, ..)) => [json!("armor"), who(*m)],
        Some(Fxn::Hp(m, _) | Fxn::HpPct(m, _)) => [json!("hp"), who(*m)],
        Some(Fxn::SpeedPct(m, _)) => [json!("speed"), who(*m)],
        Some(Fxn::Range(m, _)) => [json!("range"), who(*m)],
        Some(Fxn::ReloadPct(m, _)) => [json!("reload"), who(*m)],
        Some(Fxn::Los(..)) => [json!("eye"), json!("b0")],
        Some(Fxn::GatherPct(r, _)) => [json!("more"), json!(format!("r{}", *r as u8))],
        Some(Fxn::Carry(_)) => [json!("load"), json!("u0")],
        Some(Fxn::Garden(_)) => [json!("more"), json!("b5")],
        Some(Fxn::BldHpPct(m, _)) => [json!("armor"), json!(if *m & class::TOWER != 0 && *m & class::WALL == 0 { "b14" } else { "b17" })],
        Some(Fxn::Ballistics) => [json!("range"), json!("u3")],
        Some(Fxn::GlowRange(_)) => [json!("glow"), json!("u10")],
        Some(Fxn::GlowRecharge(_)) => [json!("reload"), json!("u10")],
        Some(Fxn::TrainPct(b, _)) => [json!("reload"), json!(format!("b{}", *b as u8))],
        Some(Fxn::AgonyUp) => [json!("hp"), json!("u11")],
        Some(Fxn::AmbushUp) => [json!("attack"), json!("u14")],
        _ => [json!("up"), Value::Null],
    }
}

pub fn result(w: &World, me: u8) -> Value {
    let players: Vec<Value> = w
        .players
        .iter()
        .map(|p| {
            let t = &p.tally;
            json!({
                "name": p.name, "color": p.color, "team": p.team, "faction": p.faction.def().name, "score": p.score(), "alive": p.alive, "age": p.age,
                "won": w.winner == Some(p.team), "gathered": t.gathered, "made": t.units_made, "lost": t.units_lost, "kills": t.kills, "razed": t.razed,
                "built": t.buildings_made, "bLost": t.buildings_lost, "techs": t.techs, "swayed": t.swayed, "hearts": t.hearts, "explored": t.explored * 100 / (w.map.w * w.map.h).max(1) as u32,
                "ages": t.age_ticks.map(|x| x / TICKS_PER_SEC), "peakForagers": t.peak_foragers, "peakArmy": t.peak_army, "timeline": t.timeline,
            })
        })
        .collect();
    json!({"players": players, "me": me, "winner": w.winner, "time": w.tick / TICKS_PER_SEC, "map": w.cfg.map.name(), "standard": w.cfg.standard_victory})
}

/// Every unit and building of every faction in rows on flat ground.
pub fn parade() -> World {
    let p = |i: u8| PlayerSetup {
        name: FACTIONS[i as usize].def().people.into(),
        faction: FACTIONS[i as usize],
        color: i,
        team: 0,
        control: Control::Human,
    };
    let mut w = World::new(MatchConfig {
        seed: 4,
        map: MapKind::MeadowFloor,
        size: 112,
        players: (0..4).map(p).collect(),
        start: [9000; 4],
        start_age: 3,
        pop_cap: 300,
        standard_victory: false,
        explored: true,
    });
    let ids: Vec<_> = w.nodes.iter().map(|n| n.id).collect();
    ids.into_iter().for_each(|i| drop(w.nodes.remove(i)));
    let ids: Vec<_> = w.units.iter().map(|n| n.id).collect();
    ids.into_iter().for_each(|i| drop(w.units.remove(i)));
    let ids: Vec<_> = w.blds.iter().map(|n| n.id).collect();
    ids.into_iter().for_each(|i| drop(w.blds.remove(i)));
    w.map.elev.iter_mut().for_each(|e| *e = 24);
    w.map.ground.iter_mut().for_each(|g| {
        if g.wet() {
            *g = Ground::Loam
        }
    });
    w.map.block.iter_mut().for_each(|b| *b = 0);
    w.map.occ.iter_mut().for_each(|o| *o = Default::default());
    w.map.elev_rev += 1;
    w.map.pass_rev += 1;
    let (mut x, mut y) = (14, 14);
    for k in ALL_BUILDINGS {
        let (bw, _) = k.def().size;
        if x + bw > 72 {
            x = 14;
            y += 8;
        }
        w.place(0, k, x, y, false, true);
        x += bw + 3;
    }
    for (i, k) in ALL_UNITS.iter().enumerate() {
        for o in 0..4u8 {
            let owner = if k.is(class::BEAST) { GAIA } else { o };
            let id = w.spawn_unit(*k, owner, V2::tile(16 + i as i32 * 3, 52 + o as i32 * 4), 8192);
            if *k == UnitKind::Cicada && o > 1 {
                w.units.get_mut(id).unwrap().dig = DIG_TICKS;
            }
        }
    }
    // Long enough for everybody to look around.
    (0..12).for_each(|_| w.step(&[]));
    w
}
