//! End-to-end checks of the rules, driven only through commands.

use instar_sim::command::{Formation, Verb};
use instar_sim::defs::*;
use instar_sim::fx::{Fx, V2};
use instar_sim::player::*;
use instar_sim::slab::Eid;
use instar_sim::world::*;
use instar_sim::{Command, World};

fn world(age: u8) -> World {
    let p = |i: u8, f: Faction| PlayerSetup {
        name: format!("P{i}"),
        faction: f,
        color: i,
        team: i,
        control: Control::Human,
    };
    World::new(MatchConfig {
        seed: 11,
        map: MapKind::MeadowFloor,
        size: 96,
        players: vec![p(0, Faction::Mantid), p(1, Faction::Mantid)],
        start: MatchConfig::START_HIGH,
        start_age: age,
        pop_cap: 200,
        standard_victory: true,
        explored: true,
    })
}
fn run(w: &mut World, secs: u32) {
    for _ in 0..secs * TICKS_PER_SEC {
        w.step(&[]);
    }
}
fn until(w: &mut World, secs: u32, mut f: impl FnMut(&World) -> bool) -> bool {
    for _ in 0..secs * TICKS_PER_SEC {
        w.step(&[]);
        if f(w) {
            return true;
        }
    }
    false
}
fn mound(w: &World, p: u8) -> Eid {
    w.owned_blds(p).find(|b| b.kind == BuildingKind::GreatMound).unwrap().id
}
fn foragers(w: &World, p: u8) -> Vec<Eid> {
    w.owned(p).filter(|u| u.kind == UnitKind::Forager).map(|u| u.id).collect()
}
fn home(w: &World, p: u8) -> V2 {
    let s = w.players[p as usize].start;
    V2::tile(s.0 as i32, s.1 as i32)
}
/// Somewhere near home a footprint fits.
fn room(w: &World, p: u8, k: BuildingKind) -> (i16, i16) {
    let h = home(w, p);
    for r in 4..20 {
        for y in -r..=r {
            for x in -r..=r {
                if w.can_place(p, k, h.tx() + x, h.ty() + y, false) && (x.abs() > 4 || y.abs() > 5) {
                    return ((h.tx() + x) as i16, (h.ty() + y) as i16);
                }
            }
        }
    }
    panic!("no room for {k:?}");
}
/// Wildlife would make these tests a lottery, and the champions at the start join every fight nearby.
fn hush(w: &mut World) {
    let wild: Vec<Eid> = w.units.iter().filter(|u| u.owner == GAIA || u.kind.is(class::UNIQUE)).map(|u| u.id).collect();
    for id in wild {
        w.units.remove(id);
    }
}
fn put(w: &mut World, k: UnitKind, p: u8, at: V2) -> Eid {
    w.spawn_unit(k, p, at, 0)
}
fn open_field(w: &World) -> V2 {
    // A spot in the middle with nothing solid within six tiles.
    for r in 0..30 {
        for y in -r..=r {
            for x in -r..=r {
                let c = V2::tile(48 + x, 48 + y);
                if (-6..=6).all(|j| (-6..=6).all(|i| w.map.passable(48 + x + i, 48 + y + j, 0))) {
                    return c;
                }
            }
        }
    }
    panic!("no open field");
}

#[test]
fn foragers_bring_every_resource_home() {
    let mut w = world(0);
    let h = home(&w, 0);
    for (kind, res) in [
        (NodeKind::Stalk, Res::Fibre),
        (NodeKind::ResinBead, Res::Resin),
        (NodeKind::Pebble, Res::Grit),
        (NodeKind::Blossom, Res::Nectar),
    ] {
        let node = w
            .nodes
            .iter()
            .filter(|n| n.kind == kind)
            .min_by_key(|n| n.center().dist_sq(h))
            .unwrap()
            .id;
        let before = w.players[0].res[res as usize];
        let units = foragers(&w, 0);
        w.step(&[(0, Command::Smart { units, target: node, queue: false })]);
        assert!(
            until(&mut w, 90, |w| w.players[0].res[res as usize] >= before + 10),
            "{kind:?} never arrived"
        );
    }
}

#[test]
fn aphids_are_milked_not_eaten() {
    let mut w = world(0);
    let aphid = w.owned(0).find(|u| u.kind == UnitKind::Aphid).unwrap().id;
    let one = vec![foragers(&w, 0)[0]];
    w.step(&[(0, Command::Smart { units: one, target: aphid, queue: false })]);
    run(&mut w, 60);
    let a = w.units.get(aphid).expect("she lives");
    assert!(a.nectar < APHID_NECTAR);
    assert!(w.players[0].tally.gathered[0] > 0);
}

#[test]
fn training_costs_and_hatches() {
    let mut w = world(0);
    let m = mound(&w, 0);
    let n = foragers(&w, 0).len();
    let nectar = w.players[0].res[0];
    w.step(&[(0, Command::Train { building: m, unit: UnitKind::Forager, count: 2 })]);
    assert_eq!(w.players[0].res[0], nectar - 100);
    // Cancel the second and get the money back.
    w.step(&[(0, Command::Cancel { building: m, slot: 1 })]);
    assert_eq!(w.players[0].res[0], nectar - 50);
    run(&mut w, 23);
    assert_eq!(foragers(&w, 0).len(), n + 1);
}

#[test]
fn population_needs_brood_cells() {
    let mut w = world(0);
    let m = mound(&w, 0);
    for _ in 0..3 {
        w.step(&[(0, Command::Train { building: m, unit: UnitKind::Forager, count: 5 })]);
    }
    run(&mut w, 21 * 9);
    let p = &w.players[0];
    assert_eq!(p.pop_room, 10);
    assert_eq!(p.pop, 10, "stops at the limit");
    let (x, y) = room(&w, 0, BuildingKind::BroodCell);
    let units = foragers(&w, 0);
    w.step(&[(0, Command::Build { units, kind: BuildingKind::BroodCell, x, y, rot: false, queue: false })]);
    assert!(until(&mut w, 60, |w| w.players[0].pop_room == 18));
    run(&mut w, 25);
    assert!(w.players[0].pop > 10);
}

#[test]
fn moulting_needs_two_buildings() {
    let mut w = world(0);
    let m = mound(&w, 0);
    let moult = Command::Research { building: m, tech: Tech::MoultNymph };
    w.step(&[(0, moult.clone())]);
    assert!(w.players[0].pending == 0, "refused without buildings");
    for k in [BuildingKind::Nectary, BuildingKind::MandiblePit] {
        let (x, y) = room(&w, 0, k);
        w.place(0, k, x as i32, y as i32, false, true);
    }
    w.step(&[(0, moult)]);
    assert!(w.players[0].is_pending(Tech::MoultNymph));
    run(&mut w, 112);
    assert_eq!(w.players[0].age, 1);
    assert!(w.building_unlocked(0, BuildingKind::SpitterGallery));
}

#[test]
fn commands_cannot_touch_other_kingdoms() {
    let mut w = world(1);
    let theirs = foragers(&w, 1);
    let was = w.units.get(theirs[0]).unwrap().pos;
    let m = mound(&w, 1);
    w.step(&[
        (0, Command::Move { units: theirs.clone(), to: V2::int(48, 48), form: Formation::Box, attack: false, queue: false }),
        (0, Command::Train { building: m, unit: UnitKind::Forager, count: 1 }),
        (0, Command::Delete { ids: vec![m, theirs[1]] }),
        (0, Command::Eject { building: m }),
        (9, Command::Resign),
        (0, Command::Tribute { to: 77, res: Res::Resin, amount: 100 }),
    ]);
    run(&mut w, 2);
    assert!(w.units.get(theirs[0]).unwrap().pos.within(was, Fx::ONE));
    assert!(w.blds.get(m).unwrap().queue.is_empty());
    assert!(w.units.contains(theirs[1]) && w.blds.contains(m));
    assert!(w.players[0].alive && w.players[1].alive);
}

#[test]
fn pincers_beat_stags_for_their_price() {
    let mut w = world(2);
    hush(&mut w);
    let c = open_field(&w);
    let stags: Vec<Eid> = (0..4)
        .map(|i| put(&mut w, UnitKind::StagKnight, 0, c + V2::int(-5, i - 2)))
        .collect();
    // Same total cost.
    let pins: Vec<Eid> = (0..8)
        .map(|i| put(&mut w, UnitKind::Pincer, 1, c + V2::int(4 + i / 4, i % 4 - 2)))
        .collect();
    w.step(&[
        (0, Command::Move { units: stags, to: c, form: Formation::Line, attack: true, queue: false }),
        (1, Command::Move { units: pins, to: c, form: Formation::Line, attack: true, queue: false }),
    ]);
    run(&mut w, 45);
    let left = |k: UnitKind| w.units.iter().filter(|u| u.kind == k).count();
    assert_eq!(left(UnitKind::StagKnight), 0);
    assert!(left(UnitKind::Pincer) >= 1);
}

#[test]
fn bullet_ants_leave_agony_and_orchids_vanish() {
    let mut w = world(2);
    hush(&mut w);
    let c = open_field(&w);
    let ant = put(&mut w, UnitKind::BulletAnt, 0, c);
    let foe = put(&mut w, UnitKind::Hercules, 1, c + V2::int(2, 0));
    let orchid = put(&mut w, UnitKind::OrchidMantis, 1, c + V2::int(-5, 5));
    w.units.get_mut(orchid).unwrap().stance = Stance::Passive;
    w.step(&[(0, Command::Do { units: vec![ant], verb: Verb::Attack, target: foe, queue: false })]);
    assert!(until(&mut w, 10, |w| w.units.get(foe).unwrap().agony > 0));
    assert!(until(&mut w, 8, |w| w.units.get(orchid).unwrap().hidden));
    assert!(!w.can_target(0, orchid) && w.can_target(1, orchid));
}

#[test]
fn luminaries_mend_sway_and_carry_hearts() {
    let mut w = world(2);
    hush(&mut w);
    let c = open_field(&w);
    let lum = put(&mut w, UnitKind::Luminary, 0, c);
    let friend = put(&mut w, UnitKind::Biter, 0, c + V2::int(1, 0));
    w.units.get_mut(friend).unwrap().hp = 5;
    run(&mut w, 25);
    assert!(w.units.get(friend).unwrap().hp > 40);
    let foe = put(&mut w, UnitKind::StagKnight, 1, c + V2::int(5, 0));
    w.units.get_mut(foe).unwrap().stance = Stance::Passive;
    w.units.get_mut(friend).unwrap().stance = Stance::Passive;
    w.step(&[(0, Command::Do { units: vec![lum], verb: Verb::Sway, target: foe, queue: false })]);
    assert!(until(&mut w, 15, |w| w.units.get(foe).unwrap().owner == 0));
    let (x, y) = room(&w, 0, BuildingKind::GlowShrine);
    let shrine = w.place(0, BuildingKind::GlowShrine, x as i32, y as i32, false, true);
    let h = V2::tile(x as i32, y as i32);
    let heart = w
        .nodes
        .iter()
        .filter(|n| n.kind == NodeKind::AmberHeart)
        .min_by_key(|n| n.center().dist_sq(h))
        .unwrap()
        .id;
    w.step(&[(0, Command::Smart { units: vec![lum], target: heart, queue: false })]);
    let mut trace = Vec::new();
    let home = until(&mut w, 260, |w| {
        if w.tick % 200 == 0 {
            let u = w.units.get(lum).unwrap();
            trace.push(format!("{} {:?} heart {} {:?} arrived {} path {}", w.tick, u.pos, u.heart, u.orders, u.arrived, u.path.len()));
        }
        w.blds.get(shrine).unwrap().hearts == 1
    });
    assert!(home, "heart never came home\n{}", trace.join("\n"));
    let resin = w.players[0].res[2];
    run(&mut w, 20);
    assert!(w.players[0].res[2] >= resin + 8);
}

#[test]
fn towers_shoot_and_garrisons_help() {
    let mut w = world(2);
    hush(&mut w);
    let (x, y) = room(&w, 0, BuildingKind::StingTower);
    let t = w.place(0, BuildingKind::StingTower, x as i32, y as i32, false, true);
    let at = V2::tile(x as i32, y as i32) + V2::int(5, 0);
    let foe = put(&mut w, UnitKind::Hercules, 1, at);
    w.units.get_mut(foe).unwrap().stance = Stance::Passive;
    let hp = w.units.get(foe).unwrap().hp;
    run(&mut w, 8);
    let alone = hp - w.units.get(foe).unwrap().hp;
    assert!(alone > 0);
    let units = foragers(&w, 0);
    w.step(&[(0, Command::Do { units, verb: Verb::Enter, target: t, queue: false })]);
    assert!(until(&mut w, 30, |w| w.blds.get(t).unwrap().garrison.len() == 3));
    let hp = w.units.get(foe).unwrap().hp;
    run(&mut w, 8);
    assert!(hp - w.units.get(foe).unwrap().hp > alone * 2);
    w.step(&[(0, Command::Eject { building: t })]);
    assert!(foragers(&w, 0).iter().all(|f| w.units.get(*f).unwrap().inside.is_none()));
}

#[test]
fn walls_hold_and_gates_choose() {
    let mut w = world(1);
    hush(&mut w);
    let c = open_field(&w);
    let (cx, cy) = (c.tx(), c.ty());
    // A closed ring with one gate on the near side.
    for i in -4..=4 {
        for (x, y) in [(cx + i, cy - 4), (cx + i, cy + 4), (cx - 4, cy + i), (cx + 4, cy + i)] {
            let gate = y == cy + 4 && (x - cx).abs() <= 1;
            if !gate && w.can_place(0, BuildingKind::GritWall, x, y, false) {
                w.place(0, BuildingKind::GritWall, x, y, false, true);
            }
        }
    }
    let g = w.place(0, BuildingKind::GritGate, cx - 1, cy + 4, false, true);
    let friend = put(&mut w, UnitKind::Courser, 0, V2::tile(cx, cy + 6));
    let foe = put(&mut w, UnitKind::Courser, 1, V2::tile(cx - 6, cy));
    for id in [friend, foe] {
        w.units.get_mut(id).unwrap().stance = Stance::Passive;
    }
    let go = |id| Command::Move { units: vec![id], to: c, form: Formation::Box, attack: false, queue: false };
    w.step(&[(0, go(friend)), (1, go(foe))]);
    run(&mut w, 15);
    assert!(w.units.get(friend).unwrap().pos.within(c, Fx::ONE), "friend walks in");
    assert!(!w.units.get(foe).unwrap().pos.within(c, Fx::int(4)), "foe is kept out");
    // Locked, it stops friends as well.
    let out = V2::tile(cx, cy + 6);
    w.step(&[
        (0, Command::GateLock { building: g, locked: true }),
        (0, Command::Move { units: vec![friend], to: out, form: Formation::Box, attack: false, queue: false }),
    ]);
    run(&mut w, 8);
    assert!(!w.units.get(friend).unwrap().pos.within(out, Fx::ONE));
}

#[test]
fn hornets_cross_water() {
    let mut w = world(2);
    hush(&mut w);
    let c = open_field(&w);
    for y in 0..96 {
        for x in c.tx() - 1..=c.tx() + 1 {
            let k = w.map.at(x, y);
            w.map.block[k] |= instar_sim::map::BLOCK_WATER;
        }
    }
    w.map.pass_rev += 1;
    let fly = put(&mut w, UnitKind::Hornet, 0, c + V2::int(-4, 0));
    let walk = put(&mut w, UnitKind::Biter, 0, c + V2::int(-4, 2));
    let to = c + V2::int(4, 0);
    for id in [fly, walk] {
        w.step(&[(0, Command::Move { units: vec![id], to, form: Formation::Box, attack: false, queue: false })]);
    }
    run(&mut w, 12);
    assert!(w.units.get(fly).unwrap().pos.within(to, Fx::ONE));
    assert!(w.units.get(walk).unwrap().pos.x < c.x);
}

#[test]
fn groups_arrive_together_without_stacking() {
    let mut w = world(1);
    hush(&mut w);
    let c = open_field(&w);
    let ids: Vec<Eid> =
        (0..24).map(|i| put(&mut w, UnitKind::Biter, 0, c + V2::int(i % 6 - 3, i / 6 - 5))).collect();
    let to = home(&w, 0) + V2::int(0, 9);
    w.step(&[(0, Command::Move { units: ids.clone(), to, form: Formation::Box, attack: false, queue: false })]);
    run(&mut w, 70);
    for a in &ids {
        let p = w.units.get(*a).unwrap().pos;
        assert!(p.within(to, Fx::int(7)), "{p:?} did not reach {to:?}");
        for b in &ids {
            if a < b {
                assert!(!p.within(w.units.get(*b).unwrap().pos, Fx::milli(300)), "stacked");
            }
        }
    }
}

#[test]
fn losing_everything_ends_the_match() {
    let mut w = world(0);
    w.step(&[(1, Command::Resign)]);
    run(&mut w, 2);
    assert_eq!(w.winner, Some(0));
    assert!(!w.players[1].alive);
    assert_eq!(w.owned(1).count(), 0);
}

#[test]
fn the_bell_sends_everyone_in_and_back_to_work() {
    let mut w = world(0);
    let h = home(&w, 0);
    let node =
        w.nodes.iter().filter(|n| n.kind == NodeKind::Stalk).min_by_key(|n| n.center().dist_sq(h)).unwrap().id;
    let units = foragers(&w, 0);
    w.step(&[(0, Command::Smart { units: units.clone(), target: node, queue: false })]);
    run(&mut w, 6);
    w.step(&[(0, Command::Bell { on: true })]);
    let m = mound(&w, 0);
    assert!(until(&mut w, 30, |w| w.blds.get(m).unwrap().garrison.len() == units.len()));
    w.step(&[(0, Command::Bell { on: false })]);
    run(&mut w, 1);
    for u in &units {
        let u = w.units.get(*u).unwrap();
        assert!(u.inside.is_none());
        assert!(matches!(u.orders.front(), Some(Order::Gather { .. })));
    }
}

#[test]
fn trails_form_where_foragers_walk() {
    let mut w = world(0);
    let h = home(&w, 0);
    let node =
        w.nodes.iter().filter(|n| n.kind == NodeKind::ResinBead).min_by_key(|n| n.center().dist_sq(h)).unwrap().id;
    let units = foragers(&w, 0);
    w.step(&[(0, Command::Smart { units, target: node, queue: false })]);
    run(&mut w, 240);
    assert!(w.map.trail.iter().filter(|t| **t > 20).count() >= 4);
}

#[test]
fn every_colony_starts_with_its_champion() {
    for f in FACTIONS {
        for age in 0..4 {
            let mut cfg = world(age).cfg.clone();
            cfg.players[0].faction = f;
            let w = World::new(cfg);
            let own: Vec<UnitKind> = w.owned(0).map(|u| u.kind).filter(|k| k.is(class::UNIQUE)).collect();
            assert_eq!(own, [f.def().unique]);
        }
    }
}
