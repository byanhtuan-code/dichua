//! Headless runs of the simulation.
//!
//!   headless match [--seed N] [--map K] [--players N] [--level L] [--minutes M] [--quiet]
//!   headless determinism [--seed N] [--minutes M]
//!   headless survey [--games N] [--seed S] [--level L] [--minutes M] [--map K|any]   how matches go on average
//!   headless duel [--res N] [--age A] [--full]   every kind of soldier against every other, for the same money
//!   headless trial [--seed N] [--map K] [--players N]   state hashes to compare with a browser
//!   headless map [--seed N] [--map K] [--players N]
//!   headless profile|watch|deaths [--seed N] ..   slow ticks; what one army is doing; what killed whom
//!   headless stage [--out DIR] [--games N] [--seed S] [--force]   pick battles for the title screen

use instar_sim::defs::*;
use instar_sim::fx::{Fx, V2};
use instar_sim::map::*;
use instar_sim::player::*;
use instar_sim::world::*;
use instar_sim::{Command, World};
use std::time::Instant;

fn arg(name: &str) -> Option<String> {
    let a: Vec<String> = std::env::args().collect();
    a.iter().position(|x| x == name).and_then(|i| a.get(i + 1)).cloned()
}
fn num(name: &str, d: u64) -> u64 {
    arg(name).and_then(|v| v.parse().ok()).unwrap_or(d)
}
fn flag(name: &str) -> bool {
    std::env::args().any(|a| a == name)
}

fn config(seed: u64) -> MatchConfig {
    let n = num("--players", 2) as usize;
    let level = Difficulty::from_u8(num("--level", 2) as u8);
    let teams = num("--teams", n as u64) as u8;
    MatchConfig {
        seed,
        map: MAP_KINDS[num("--map", 0) as usize % 5],
        size: num("--size", MatchConfig::size_for(n) as u64) as u16,
        players: (0..n)
            .map(|i| PlayerSetup {
                name: format!("Kingdom {}", i + 1),
                faction: Faction::from_index(num("--faction", seed) as usize + i),
                color: i as u8,
                team: i as u8 % teams,
                control: Control::Ai(level),
            })
            .collect(),
        start: MatchConfig::START_LOW,
        start_age: num("--age", 0) as u8,
        pop_cap: num("--pop", 150) as u16,
        standard_victory: true,
        explored: false,
    }
}

fn clock(t: u32) -> String {
    let s = t / TICKS_PER_SEC;
    format!("{:02}:{:02}", s / 60, s % 60)
}

fn summary(w: &World) {
    for p in &w.players {
        let mut kinds = [0; UNIT_KINDS];
        for u in w.owned(p.id) {
            kinds[u.kind as usize] += 1;
        }
        let army: Vec<String> = ALL_UNITS
            .iter()
            .filter(|k| kinds[**k as usize] > 0)
            .map(|k| format!("{}x{}", kinds[*k as usize], k.def().name))
            .collect();
        let blds = w.owned_blds(p.id).filter(|b| b.built).count();
        let idle = w.owned(p.id).filter(|u| u.kind == UnitKind::Forager && u.is_idle()).count();
        println!(
            "  P{} {:<8} {:<9} age {} pop {:>3}/{:<3} idle {:<2} res {:?} blds {} score {} k/l {}/{} | {}",
            p.id,
            p.faction.def().name.split(' ').next().unwrap(),
            if p.alive { "alive" } else { "fallen" },
            p.age + 1,
            p.pop,
            p.pop_room,
            idle,
            p.res,
            blds,
            p.score(),
            p.tally.kills,
            p.tally.units_lost,
            army.join(" ")
        );
    }
}

fn run_match(seed: u64, minutes: u64, quiet: bool) -> (World, f64, f64) {
    let mut w = World::new(config(seed));
    if !quiet {
        println!(
            "seed {seed} map {:?} size {} nodes {} units {}",
            w.cfg.map,
            w.map.w,
            w.nodes.len(),
            w.units.len()
        );
    }
    let t0 = Instant::now();
    let mut worst = 0.0f64;
    let end = minutes as u32 * 60 * TICKS_PER_SEC;
    while w.tick < end && w.winner.is_none() {
        let t = Instant::now();
        w.step(&[]);
        worst = worst.max(t.elapsed().as_secs_f64());
        if !quiet {
            for e in w.events.clone() {
                match e {
                    Event::Moulted { owner, age } => {
                        println!("{} P{owner} moults to {}", clock(w.tick), AGE_NAMES[age as usize])
                    }
                    Event::Built { id } => {
                        let b = w.blds.get(id).unwrap();
                        if !matches!(b.kind, BuildingKind::BroodCell | BuildingKind::FungusGarden) {
                            println!("{} P{} built {}", clock(w.tick), b.owner, b.kind.def().name)
                        }
                    }
                    Event::Razed { kind, owner, .. } if !kind.is_wall() => {
                        println!("{} P{owner} lost {}", clock(w.tick), kind.def().name)
                    }
                    Event::Defeated { owner } => println!("{} P{owner} is defeated", clock(w.tick)),
                    Event::Victory { team } => println!("{} team {team} wins", clock(w.tick)),
                    Event::HeartStored { owner, .. } => {
                        println!("{} P{owner} stored an Amber Heart", clock(w.tick))
                    }
                    _ => {}
                }
            }
            if w.tick % (120 * TICKS_PER_SEC) == 0 {
                println!("--- {}", clock(w.tick));
                summary(&w);
            }
        }
    }
    let total = t0.elapsed().as_secs_f64();
    (w, total, worst)
}

#[derive(Default, Clone)]
struct Seat {
    faction: usize,
    temper: String,
    ages: [u32; 4],
    won: bool,
    fallen: bool,
    gathered: [i32; 4],
    marks: Vec<(i32, i32, i32)>,
    kills: u32,
    razed: u32,
    army: u32,
    /// Soldiers lost, by killer (last column buildings), near the enemy and elsewhere.
    lost: [std::collections::BTreeMap<usize, u32>; 2],
    dealt: [u32; UNIT_KINDS],
    foragers_lost: u32,
}

/// Many matches at once, spread over all cores; how do they go on average?
fn survey() {
    let games = num("--games", 32);
    let first = num("--seed", 1);
    let minutes = num("--minutes", 70);
    let any_map = arg("--map").is_none_or(|m| m == "any");
    let next = std::sync::atomic::AtomicU64::new(0);
    let done = std::sync::Mutex::new(Vec::new());
    std::thread::scope(|s| {
        for _ in 0..num("--jobs", 12) {
            s.spawn(|| loop {
                let g = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                if g >= games {
                    break;
                }
                let seed = first + g;
                let mut cfg = config(seed);
                if any_map {
                    cfg.map = MAP_KINDS[g as usize % 5];
                }
                // All pairings of factions, in both orders.
                let n = cfg.players.len();
                for i in 0..n {
                    let f = if n == 2 { [g % 4, (g / 4) % 4][i] } else { g + i as u64 };
                    cfg.players[i].faction = Faction::from_index(f as usize);
                }
                let mut w = World::new(cfg);
                let mut seats = vec![Seat::default(); n];
                let end = minutes as u32 * 60 * TICKS_PER_SEC;
                let mut how = "none";
                while w.tick < end && w.winner.is_none() {
                    if w.tick % (600 * TICKS_PER_SEC) == 0 {
                        for (i, p) in w.players.iter().enumerate() {
                            let f = w.owned(p.id).filter(|u| u.kind == UnitKind::Forager).count() as i32;
                            let a = w.owned(p.id).filter(|u| u.kind.is_military()).count() as i32;
                            seats[i].marks.push((f, a, p.tally.gathered.iter().sum()));
                        }
                    }
                    w.step(&[]);
                }
                if let Some(t) = w.winner {
                    let rivals = w.players.iter().filter(|p| p.team != t && p.alive).count();
                    let monument = w.blds.iter().any(|b| b.kind == BuildingKind::AmberMonument && b.built && w.players[b.owner as usize].team == t);
                    how = if rivals == 0 { "conquest" } else if monument { "monument" } else { "hearts" };
                }
                for (owner, kind, by, at, _) in &w.autopsy {
                    let Some(q) = seats.get_mut(*owner as usize) else { continue };
                    if *kind == UnitKind::Forager {
                        q.foragers_lost += 1;
                    }
                    if !kind.is_military() {
                        continue;
                    }
                    let home = w.players[*owner as usize].start;
                    let d = |s: (i16, i16)| V2::tile(s.0 as i32, s.1 as i32).dist(*at).floor();
                    let away = w.players.iter().any(|p| p.id != *owner && d(p.start) < d(home));
                    *q.lost[!away as usize].entry(*by).or_default() += 1;
                    q.dealt[*kind as usize] += 1;
                }
                for (i, p) in w.players.iter().enumerate() {
                    let q = &mut seats[i];
                    q.faction = p.faction as usize;
                    q.temper = w.ai[i].as_ref().map_or(String::new(), |a| format!("{:?}", a.temper));
                    q.ages = p.tally.age_ticks;
                    q.won = w.winner == Some(p.team);
                    q.fallen = !p.alive;
                    q.gathered = p.tally.gathered;
                    q.kills = p.tally.kills;
                    q.razed = p.tally.razed;
                    q.army = p.tally.peak_army;
                }
                println!(
                    "seed {seed:>3} {:<11} {} {:<8} {}",
                    format!("{:?}", w.cfg.map),
                    clock(w.tick),
                    how,
                    seats
                        .iter()
                        .map(|q| format!(
                            "{}{:<4} {:<7} {} army {:>2} k {:>3} razed {:>2}",
                            if q.won { "*" } else if q.fallen { "x" } else { " " },
                            &format!("{:?}", FACTIONS[q.faction])[..4],
                            q.temper,
                            q.ages[1..].iter().map(|t| if *t == 0 { " -".into() } else { format!("{:>2}", t / 1200) }).collect::<Vec<_>>().join("/"),
                            q.army,
                            q.kills,
                            q.razed
                        ))
                        .collect::<Vec<_>>()
                        .join(" | ")
                );
                done.lock().unwrap().push((w.tick / TICKS_PER_SEC, how, seats));
            });
        }
    });
    let done = done.into_inner().unwrap();
    let all: Vec<&Seat> = done.iter().flat_map(|d| &d.2).collect();
    println!();
    for how in ["conquest", "hearts", "monument", "none"] {
        let t: Vec<u32> = done.iter().filter(|d| d.1 == how).map(|d| d.0).collect();
        if !t.is_empty() {
            println!("{how:<9} {:>3}   mean end {}", t.len(), clock(t.iter().sum::<u32>() / t.len() as u32 * TICKS_PER_SEC));
        }
    }
    let rate = |name: &str, q: Vec<&&Seat>| {
        if q.is_empty() {
            return;
        }
        let mean_age = |a: usize| {
            let v: Vec<u32> = q.iter().map(|s| s.ages[a]).filter(|t| *t > 0).collect();
            if v.is_empty() { "  -  ".to_string() } else { clock(v.iter().sum::<u32>() / v.len() as u32) }
        };
        let mark = |k: usize| {
            let v: Vec<_> = q.iter().filter_map(|s| s.marks.get(k)).collect();
            if v.is_empty() {
                return String::new();
            }
            let n = v.len() as i32;
            format!("{:>3}f {:>2}a {:>6}", v.iter().map(|m| m.0).sum::<i32>() / n, v.iter().map(|m| m.1).sum::<i32>() / n, v.iter().map(|m| m.2).sum::<i32>() / n)
        };
        println!(
            "{name:<9} won {:>3} of {:<3} ages {} {} {} | at 10, 20, 30, 40 min: {} | {} | {} | {}",
            q.iter().filter(|s| s.won).count(),
            q.len(),
            mean_age(1),
            mean_age(2),
            mean_age(3),
            mark(1),
            mark(2),
            mark(3),
            mark(4)
        );
    };
    for i in 0..done.first().map_or(0, |d| d.2.len()) {
        rate(&format!("seat {i}"), done.iter().map(|d| &d.2[i]).collect::<Vec<_>>().iter().collect());
    }
    for f in 0..4 {
        rate(&format!("{:?}", FACTIONS[f]), all.iter().filter(|s| s.faction == f).collect());
    }
    let sum = |f: &dyn Fn(&Seat) -> u32| all.iter().map(|s| f(s)).sum::<u32>() / games as u32;
    println!("foragers killed per match: {}", sum(&|s| s.foragers_lost));
    for (i, name) in ["attacking", "defending"].iter().enumerate() {
        println!("soldiers lost {name} per match: {}", sum(&|s| s.lost[i].values().sum()));
        for k in 0..200 {
            let n = sum(&|s| s.lost[i].get(&k).copied().unwrap_or(0));
            if n > 0 {
                let who = if k >= 100 { ALL_BUILDINGS.get(k - 100).map_or("?", |b| b.def().name) } else { ALL_UNITS[k].def().name };
                print!("  {who} {n}");
            }
        }
        println!();
    }
    print!("dead soldiers:");
    for k in ALL_UNITS {
        let n = sum(&|s| s.dealt[k as usize]);
        if n > 0 {
            print!("  {} {n}", k.def().name);
        }
    }
    println!();
    for t in ["Rusher", "Boomer", "Marshal"] {
        rate(t, all.iter().filter(|s| s.temper == t).collect());
    }
}

fn ascii(w: &World) {
    let m = &w.map;
    for y in 0..m.h {
        let mut line = String::new();
        for x in 0..m.w {
            let k = m.at(x, y);
            let o = m.occ[k];
            let c = if let Some(n) = w.nodes.get(o) {
                match n.kind {
                    NodeKind::Stalk => 'Y',
                    NodeKind::Blossom => '*',
                    NodeKind::ResinBead => 'o',
                    NodeKind::Pebble => '%',
                    NodeKind::Carcass => 'c',
                    NodeKind::AmberHeart => '$',
                    NodeKind::Landmark => '#',
                }
            } else if o.is_building() {
                'M'
            } else {
                match m.ground[k] {
                    _ if m.block[k] & instar_sim::map::BLOCK_NODE != 0 => '=',
                    Ground::Wood => ',',
                    Ground::Deep => '~',
                    Ground::Shallow => '-',
                    _ => {
                        let mut c = '.';
                        w.near(V2::tile(x, y), Fx::milli(600), |u| {
                            c = u.kind.def().name.to_lowercase().chars().next().unwrap()
                        });
                        c
                    }
                }
            };
            line.push(c);
        }
        println!("{line}");
    }
}

/// Equal resources of two unit kinds, head to head on open ground.
fn duel(a: UnitKind, b: UnitKind, res: i32, age: u8) -> (i32, i32) {
    let mut cfg = config(7);
    cfg.players.truncate(2);
    for p in cfg.players.iter_mut() {
        p.control = Control::Human;
        p.faction = Faction::Mantid;
    }
    cfg.start_age = age;
    cfg.explored = true;
    let mut w = World::new(cfg);
    if flag("--full") {
        // Everything researched that is open to every faction.
        for p in w.players.iter_mut() {
            p.techs = ALL_TECHS.iter().filter(|t| t.def().faction.is_none()).fold(0, |m, t| m | 1 << *t as u64);
            p.rebuild();
        }
    }
    let mid = V2::int(w.map.w / 2, w.map.h / 2);
    let far: Vec<_> = w.units.iter().map(|u| u.id).collect();
    for id in far {
        w.units.remove(id);
    }
    let mut ids = [Vec::new(), Vec::new()];
    for (side, k) in [(0u8, a), (1, b)] {
        let cost: i32 = k.def().cost.iter().sum();
        let n = (res / cost.max(1)).max(1);
        for i in 0..n {
            let x = if side == 0 { -7 } else { 7 };
            let p = mid + V2::new(Fx::int(x) + Fx::milli((i / 8) * 800 * x.signum()), Fx::milli((i % 8) * 800 - 2800));
            if w.map.passable(p.tx(), p.ty(), side) || k.is(class::FLYING) {
                ids[side as usize].push(w.spawn_unit(k, side, p, if side == 0 { 0 } else { 32768 }));
            }
        }
    }
    let go = |units: &Vec<instar_sim::slab::Eid>, to: V2| Command::Move {
        units: units.clone(),
        to,
        form: instar_sim::command::Formation::Line,
        attack: true,
        queue: false,
    };
    let cmds = [(0u8, go(&ids[0], mid + V2::int(6, 0))), (1u8, go(&ids[1], mid - V2::int(6, 0)))];
    w.step(&cmds);
    for _ in 0..90 * TICKS_PER_SEC {
        w.step(&[]);
        let left = [0u8, 1].map(|p| w.owned(p).count());
        if left[0] == 0 || left[1] == 0 {
            break;
        }
    }
    let worth = |p: u8| {
        w.owned(p)
            .map(|u| {
                u.kind.def().cost.iter().sum::<i32>() * u.hp
                    / w.mods(p).units[u.kind as usize].hp.max(1)
            })
            .sum::<i32>()
    };
    (worth(0) * 100 / res, worth(1) * 100 / res)
}

/// How much there is to see where the fighting is thickest, and where that is.
fn spectacle(w: &World) -> (i32, V2) {
    let hot: Vec<(V2, UnitKind)> = w
        .units
        .iter()
        .filter(|u| u.owner != GAIA && u.last_hit > 0 && w.tick - u.last_hit < 60)
        .map(|u| (u.pos, u.kind))
        .collect();
    let worth = |k: UnitKind| match k {
        UnitKind::Forager => 0,
        UnitKind::Hercules => 9,
        UnitKind::OrchidMantis | UnitKind::StagKnight | UnitKind::Hornet | UnitKind::Roller => 6,
        UnitKind::BulletAnt | UnitKind::Bombardier | UnitKind::Pincer => 4,
        _ => 3,
    };
    let mut best = (0, V2::int(w.map.w / 2, w.map.h / 2));
    for (p, _) in &hot {
        let near = hot.iter().filter(|q| p.dist(q.0) < Fx::milli(4500));
        let (mut sum, mut kinds) = (0, 0u32);
        for (_, k) in near {
            sum += worth(*k);
            kinds |= 1 << *k as u32;
        }
        let score = sum * (4 + kinds.count_ones() as i32);
        if score > best.0 {
            best = (score, *p);
        }
    }
    best
}

/// Matches between two colonies each, saved just before their best moment.
fn stage(dir: &str) {
    let rules = instar_net::rules().to_le_bytes();
    let good = |i: usize| std::fs::read(format!("{dir}/{i}.sav")).is_ok_and(|b| b.starts_with(&rules));
    if !flag("--force") && (0..5).all(good) {
        println!("the title's battles still fit the rules");
        return;
    }
    let games = num("--games", 32);
    let first = num("--seed", 1);
    let setup = |seed: u64| MatchConfig {
        map: MAP_KINDS[seed as usize % 5],
        start: [2000, 2000, 1200, 1200],
        start_age: 2,
        pop_cap: 140,
        standard_victory: false,
        explored: true,
        players: (0..2)
            .map(|i| PlayerSetup {
                name: format!("Colony {}", i + 1),
                faction: Faction::from_index(seed as usize / 5 + i * (1 + seed as usize % 3)),
                color: ((seed * 3 + i as u64 * 5) % 8) as u8,
                team: i as u8,
                control: Control::Ai(Difficulty::Hard),
            })
            .collect(),
        ..config(seed)
    };
    let next = std::sync::atomic::AtomicU64::new(first);
    let found = std::sync::Mutex::new(vec![]);
    std::thread::scope(|s| {
        for _ in 0..num("--jobs", 7) {
            s.spawn(|| loop {
                let seed = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                if seed >= first + games {
                    break;
                }
                let mut w = World::new(setup(seed));
                let mut best = (0, V2::int(0, 0), 0);
                while w.tick < 40 * 60 * TICKS_PER_SEC {
                    w.step(&[]);
                    if w.tick % 10 == 0 && w.tick > 5 * 60 * TICKS_PER_SEC {
                        let (n, p) = spectacle(&w);
                        if n > best.0 {
                            best = (n, p, w.tick);
                        }
                    }
                }
                found.lock().unwrap().push((best, seed));
            });
        }
    });
    let mut found = found.into_inner().unwrap();
    found.sort_by_key(|f| (-f.0 .0, f.1));
    // One battle from each kind of ground.
    let mut seen = vec![];
    found.retain(|f| {
        let k = f.1 % 5;
        !seen.contains(&k) && {
            seen.push(k);
            true
        }
    });
    std::fs::create_dir_all(dir).expect("output folder");
    for (i, ((score, at, tick), seed)) in found.iter().enumerate() {
        let mut w = World::new(setup(*seed));
        while w.tick < tick - 40 {
            w.step(&[]);
        }
        w.events.clear();
        let mut out = rules.to_vec();
        for v in [at.x, at.y] {
            out.extend((v.0 as f32 / 65536.0).to_le_bytes());
        }
        out.extend(w.save());
        let file = format!("{dir}/{i}.sav");
        std::fs::write(&file, &out).expect("write");
        println!("{file}: seed {seed} {:?} at {} score {score}, {} KiB", MAP_KINDS[*seed as usize % 5], clock(*tick), out.len() / 1024);
    }
}

fn main() {
    let mode = std::env::args().nth(1).unwrap_or_default();
    match mode.as_str() {
        "match" => {
            let n = num("--games", 1);
            for g in 0..n {
                let (w, total, worst) =
                    run_match(num("--seed", 1) + g, num("--minutes", 40), flag("--quiet"));
                println!(
                    "seed {} ended {} winner {:?} | {} ticks in {:.1}s, mean {:.3} ms, worst {:.2} ms",
                    num("--seed", 1) + g,
                    clock(w.tick),
                    w.winner,
                    w.tick,
                    total,
                    total * 1000.0 / w.tick as f64,
                    worst * 1000.0
                );
                summary(&w);
            }
        }
        "survey" => survey(),
        "watch" => {
            // What are the soldiers of one side doing, second by second?
            let mut w = World::new(config(num("--seed", 1)));
            let (at, len, p) = (num("--at", 20) as u32 * 60, num("--for", 60) as u32, num("--player", 1) as u8);
            while w.tick < (at + len) * TICKS_PER_SEC {
                w.step(&[]);
                if w.tick < at * TICKS_PER_SEC || w.tick % (num("--every", 5) as u32 * TICKS_PER_SEC) != 0 {
                    continue;
                }
                let mut by = std::collections::BTreeMap::new();
                for u in w.owned(p).filter(|u| u.kind.is_military()) {
                    let on = |e: instar_sim::slab::Eid| {
                        w.blds.get(e).map(|b| format!("{}({})", b.kind.def().name, b.hp)).or_else(|| w.units.get(e).map(|t| t.kind.def().name.to_string())).unwrap_or("-".into())
                    };
                    let order = match u.orders.front() {
                        None => "idle".to_string(),
                        Some(Order::AttackMove { to, .. }) => format!("march {:.0},{:.0}", to.x.0 as f32 / 65536.0, to.y.0 as f32 / 65536.0),
                        Some(Order::Attack { target }) => format!("attack {}", on(*target)),
                        Some(Order::Move { .. }) => "walk".into(),
                        Some(o) => format!("{o:?}").split(' ').next().unwrap().to_string(),
                    };
                    let state = format!("{} | {} | {:?}", order, on(u.engaged), u.act);
                    *by.entry(state).or_insert(0) += 1;
                }
                println!("{} {}", clock(w.tick), w.ai[p as usize].as_ref().map_or(String::new(), |a| a.mood()));
                for (k, n) in by {
                    println!("     {n:>3} {k}");
                }
            }
        }
        "deaths" => {
            // Minute by minute: what each side has, and what killed its soldiers.
            let mut w = World::new(config(num("--seed", 1)));
            for m in 0..num("--minutes", 70) as u32 {
                let from = w.autopsy.len();
                for _ in 0..60 * TICKS_PER_SEC {
                    if w.winner.is_none() {
                        w.step(&[]);
                    }
                }
                let mut line = format!("{:>2}", m + 1);
                for p in 0..w.players.len() as u8 {
                    let mut by = std::collections::BTreeMap::new();
                    for a in w.autopsy[from..].iter().filter(|a| a.0 == p && a.1.is_military()) {
                        *by.entry(a.2).or_insert(0) += 1;
                    }
                    let army = w.owned(p).filter(|u| u.kind.is_military()).count();
                    let engines = w.owned(p).filter(|u| matches!(u.kind, UnitKind::Roller | UnitKind::Cicada)).count();
                    let hands = w.owned(p).filter(|u| u.kind == UnitKind::Forager).count();
                    let count = |k: BuildingKind| w.owned_blds(p).filter(|b| b.kind == k && b.built).count();
                    let who: Vec<String> = by
                        .iter()
                        .map(|(k, n)| format!("{}{n}", if *k >= 100 { ALL_BUILDINGS.get(*k - 100).map_or("RUIN".into(), |b| b.def().name.to_uppercase()) } else { ALL_UNITS[*k].def().name.into() }.split(' ').next_back().unwrap()))
                        .collect();
                    line += &format!(
                        " | {:<10} {hands:>2}f {army:>2}a {engines}e t{} s{} m{} {:<44}",
                        w.ai[p as usize].as_ref().map_or(String::new(), |a| a.mood()),
                        count(BuildingKind::StingTower),
                        count(BuildingKind::Spire),
                        count(BuildingKind::GreatMound),
                        who.join(" ")
                    );
                }
                println!("{line}");
                if w.winner.is_some() {
                    println!("team {:?} wins", w.winner);
                    break;
                }
            }
        }
        "trial" => {
            let map = MAP_KINDS[num("--map", 0) as usize % 5];
            let mut w = World::new(MatchConfig::trial(num("--seed", 1), map, num("--players", 2) as usize));
            for i in 0..=10 {
                println!("{} {:016x}", w.tick, w.hash());
                (0..if i < 10 { 2000 } else { 0 }).for_each(|_| w.step(&[]));
            }
        }
        "determinism" => {
            let seed = num("--seed", 3);
            let ticks = num("--minutes", 15) as u32 * 60 * TICKS_PER_SEC;
            let mut a = World::new(config(seed));
            let mut b = World::new(config(seed));
            assert_eq!(a.hash(), b.hash(), "generation differs");
            for t in 0..ticks {
                a.step(&[]);
                b.step(&[]);
                if t % 50 == 0 {
                    assert_eq!(a.hash(), b.hash(), "diverged at tick {t}");
                }
                if t == ticks / 2 {
                    // A peer joining from a snapshot must stay in step too.
                    let bytes = a.save();
                    println!("snapshot at {}: {} KiB", clock(t), bytes.len() / 1024);
                    b = World::load(&bytes).expect("snapshot loads");
                    assert_eq!(a.hash(), b.hash(), "snapshot differs");
                }
            }
            println!("identical for {ticks} ticks, final hash {:016x}", a.hash());
        }
        "duel" => {
            let ks: Vec<UnitKind> = ALL_UNITS.iter().copied().filter(|k| k.def().attack > 0 && k.def().at.is_some() && !matches!(k, UnitKind::Roller | UnitKind::Cicada)).collect();
            let res = num("--res", 1200) as i32;
            let age = num("--age", 2) as u8;
            print!("{:<14}", "");
            for b in &ks {
                print!("{:>8}", &b.def().name[..b.def().name.len().min(7)]);
            }
            println!();
            for a in &ks {
                print!("{:<14}", a.def().name);
                for b in &ks {
                    let (x, y) = duel(*a, *b, res, age);
                    print!("{:>8}", x - y);
                }
                println!();
            }
        }
        "profile" => {
            // Where do slow ticks come from?
            let mut w = World::new(config(num("--seed", 1)));
            let mut rows: Vec<(f64, u32, u32, usize, usize, [f32; 8])> = Vec::new();
            let mut sums = [0.0f64; 8];
            let mut total = 0u64;
            for _ in 0..num("--minutes", 40) as u32 * 60 * TICKS_PER_SEC {
                let asks = w.units.iter().filter(|u| u.need_path).count();
                let t = Instant::now();
                w.step(&[]);
                total += w.path_work() as u64;
                rows.push((t.elapsed().as_secs_f64() * 1000.0, w.tick, w.path_work(), asks, w.units.len(), w.prof));
                for i in 0..8 {
                    sums[i] += w.prof[i] as f64;
                }
                if w.winner.is_some() {
                    break;
                }
            }
            println!("path nodes per tick: {:.0}", total as f64 / rows.len() as f64);
            let names = ["grid", "ai", "blds", "units", "paths", "motion", "shots", "sight"];
            for i in 0..8 {
                print!("{} {:.4}  ", names[i], sums[i] / rows.len() as f64);
            }
            println!();
            rows.sort_by(|a, b| b.0.total_cmp(&a.0));
            for r in rows.iter().take(12) {
                println!("{:.2} ms at {} work {} asks {} units {} {:.1?}", r.0, clock(r.1), r.2, r.3, r.4, r.5);
            }
        }
        "stage" => stage(&arg("--out").unwrap_or("web/assets/title".into())),
        "map" => ascii(&{
            let mut w = World::new(config(num("--seed", 1)));
            w.step(&[]);
            w
        }),
        _ => println!("usage: headless match|survey|duel|determinism|trial|map|stage|profile|watch|deaths [options], see README.md"),
    }
}
