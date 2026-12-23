//! INSTAR audio: renders every sound of the game from nothing but arithmetic.
//!
//!     sh tools/audio/run.sh                 everything: effects, ambience, music, manifest
//!     sh tools/audio/run.sh bite mus_menu   only these keys (the manifest is always complete)
//!     sh tools/audio/run.sh --check         measure what is in web/assets/audio
//!     sh tools/audio/run.sh --pics bite     also draw spectrograms into build/audio/
//!     sh tools/audio/run.sh --proof         read the scores for clashes and parallels, render nothing
//!     sh tools/audio/run.sh --stems mus_war also list how loud each part is, section by section
//!     sh tools/audio/run.sh --wav mus_war   also leave the uncompressed piece in build/audio/
//!     sh tools/audio/run.sh --bench         measure the instruments themselves: tuning, decay, level
//!
//! The launch trailer goes its own way: it leaves the game's sounds alone and writes
//! build/film/sound.wav and its stems from build/film/cut.json (see film.rs).
//!     sh tools/audio/run.sh --trailer             play the score, mix the film, measure the result
//!     sh tools/audio/run.sh --trailer --mix       only mix again, with the score as last played
//!     sh tools/audio/run.sh --trailer war fury    play these sections of the score again, then mix
//!     sh tools/audio/run.sh --trailer a/cut.json  another cut list; results go beside it
//!     --stems and --proof work here too
//!
//! Keys and flags combine. A full run takes a few minutes on all cores.
//! The same without a shell: `cargo run --release` inside tools/audio.
//! Needs cargo and an ffmpeg with libopus; there are no crates, samples or
//! downloads. Output goes to web/assets/audio/ (Ogg Opus and manifest.json).

mod amb;
mod bang;
mod bench;
mod dsp;
mod epic;
mod film;
mod inst;
mod kit;
mod music;
mod out;
mod pieces;
mod score;
mod sfx;
mod space;
mod stings;
mod trailer;

use dsp::*;
use out::{say, Stats};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

type Maker = fn(usize, &Rng) -> Buf;
struct Group {
    key: &'static str,
    n: usize,
    /// How loud it should be in the game, close by, in LUFS (loudest 400 ms).
    level: f64,
    /// Random pitch spread for the player to add.
    pitch: f64,
    /// Tiles at which it has faded out; 0 is heard everywhere.
    range: u32,
    /// Simultaneous voices.
    max: u32,
    make: Maker,
}
#[rustfmt::skip]
const fn g(key: &'static str, n: usize, level: f64, pitch: f64, range: u32, max: u32, make: Maker) -> Group {
    Group { key, n, level, pitch, range, max, make }
}
#[rustfmt::skip]
const GROUPS: &[Group] = &[
    // Unit replies.
    g("sel_worker",   4, -23.0, 0.05, 0, 1, sfx::sel_worker),
    g("ack_worker",   4, -23.0, 0.05, 0, 1, sfx::ack_worker),
    g("sel_infantry", 3, -22.0, 0.05, 0, 1, sfx::sel_infantry),
    g("ack_infantry", 4, -22.0, 0.05, 0, 1, sfx::ack_infantry),
    g("sel_ranged",   3, -23.0, 0.05, 0, 1, sfx::sel_ranged),
    g("ack_ranged",   3, -23.0, 0.05, 0, 1, sfx::ack_ranged),
    g("sel_beetle",   3, -21.5, 0.04, 0, 1, sfx::sel_beetle),
    g("ack_beetle",   3, -21.5, 0.04, 0, 1, sfx::ack_beetle),
    g("sel_siege",    2, -21.0, 0.04, 0, 1, sfx::sel_siege),
    g("ack_siege",    2, -21.0, 0.04, 0, 1, sfx::ack_siege),
    g("sel_priest",   2, -24.0, 0.00, 0, 1, sfx::sel_priest),
    g("ack_priest",   2, -24.0, 0.00, 0, 1, sfx::ack_priest),
    g("sel_hornet",   2, -22.0, 0.04, 0, 1, sfx::sel_hornet),
    g("ack_hornet",   2, -22.0, 0.04, 0, 1, sfx::ack_hornet),
    g("sel_mantis",   2, -22.5, 0.04, 0, 1, sfx::sel_mantis),
    g("ack_mantis",   2, -22.5, 0.04, 0, 1, sfx::ack_mantis),
    g("sel_aphid",    2, -25.0, 0.06, 0, 1, sfx::sel_aphid),
    g("sel_beast",    2, -23.0, 0.05, 0, 1, sfx::sel_beast),
    // Combat.
    g("bite",         5, -23.0, 0.08, 18, 5, sfx::bite),
    g("clash",        5, -23.0, 0.08, 18, 5, sfx::clash),
    g("heavy_hit",    3, -18.5, 0.06, 22, 4, sfx::heavy_hit),
    g("sting",        2, -23.0, 0.07, 16, 3, sfx::sting),
    g("spit",         3, -25.0, 0.08, 18, 5, sfx::spit),
    g("acid_hit",     3, -26.0, 0.08, 16, 4, sfx::acid_hit),
    g("glue",         2, -25.0, 0.08, 16, 4, sfx::glue),
    g("boil_jet",     2, -20.5, 0.05, 24, 3, sfx::boil_jet),
    g("boil_splash",  2, -21.0, 0.06, 22, 3, sfx::boil_splash),
    g("ram",          3, -16.5, 0.05, 28, 3, sfx::ram),
    g("thorn_shot",   3, -25.0, 0.08, 18, 5, sfx::thorn_shot),
    g("thorn_hit",    3, -26.0, 0.08, 16, 5, sfx::thorn_hit),
    g("sing_blast",   2, -12.5, 0.03, 40, 2, sfx::sing_blast),
    g("mend",         2, -26.0, 0.00, 18, 3, stings::mend),
    g("sway",         2, -24.0, 0.00, 20, 2, stings::sway),
    g("swayed",       1, -20.0, 0.00, 0, 1, stings::swayed),
    g("die_small",    5, -24.0, 0.07, 18, 4, sfx::die_small),
    g("die_big",      3, -18.5, 0.05, 24, 3, sfx::die_big),
    // Work.
    g("chop",         5, -28.0, 0.08, 14, 4, sfx::chop),
    g("mine",         4, -29.0, 0.07, 14, 4, sfx::mine),
    g("resin",        3, -30.0, 0.07, 13, 3, sfx::resin),
    g("sip",          3, -31.0, 0.08, 12, 3, sfx::sip),
    g("dig",          3, -29.0, 0.07, 14, 3, sfx::dig),
    g("build",        5, -27.0, 0.07, 16, 4, sfx::build),
    g("deliver",      2, -28.0, 0.06, 14, 3, sfx::deliver),
    g("place",        1, -22.0, 0.03, 0, 1, sfx::place),
    g("built",        1, -20.0, 0.00, 0, 1, stings::built),
    g("collapse_small", 2, -20.0, 0.05, 24, 3, sfx::collapse_small),
    g("collapse_big", 2, -14.5, 0.04, 34, 2, sfx::collapse_big),
    g("gate",         1, -25.0, 0.05, 16, 2, sfx::gate),
    g("dig_in",       1, -20.0, 0.04, 20, 2, sfx::dig_in),
    // Interface.
    g("click",        1, -30.0, 0.02, 0, 2, sfx::click),
    g("hover",        1, -40.0, 0.03, 0, 2, sfx::hover),
    g("error",        1, -24.0, 0.00, 0, 1, stings::error),
    g("train_done",   1, -23.0, 0.00, 0, 2, stings::train_done),
    g("research_done", 1, -20.0, 0.00, 0, 1, stings::research_done),
    g("moult",        1, -15.0, 0.00, 0, 1, stings::moult),
    g("alarm",        1, -16.5, 0.00, 0, 1, sfx::alarm),
    g("bell",         1, -18.0, 0.00, 0, 1, stings::bell),
    g("chat",         1, -26.0, 0.00, 0, 1, stings::chat),
    g("heart",        1, -17.0, 0.00, 0, 1, stings::heart),
    g("victory",      1, -15.0, 0.00, 0, 1, stings::victory),
    g("defeat",       1, -16.0, 0.00, 0, 1, stings::defeat),
    g("ping",         1, -21.0, 0.00, 0, 2, stings::ping),
    g("countdown",    1, -24.0, 0.00, 0, 1, stings::countdown),
];

struct Place {
    key: &'static str,
    channels: usize,
    kbps: u32,
    /// Tiles at which it has faded out; 0 is heard everywhere.
    range: u32,
    /// How loud it should be in the game, in LUFS.
    level: f64,
    make: fn(&Rng) -> Stereo,
}
#[rustfmt::skip]
const PLACES: &[Place] = &[
    Place { key: "amb_day",   channels: 2, kbps: 52, range: 0,  level: -28.0, make: amb::day },
    Place { key: "amb_dusk",  channels: 2, kbps: 52, range: 0,  level: -28.0, make: amb::dusk },
    Place { key: "amb_rain",  channels: 2, kbps: 60, range: 0,  level: -28.0, make: amb::rain },
    Place { key: "amb_water", channels: 1, kbps: 44, range: 12, level: -28.0, make: amb::water },
    Place { key: "amb_fire",  channels: 1, kbps: 44, range: 9,  level: -28.0, make: amb::fire },
];

fn render_place(p: &Place) {
    let x = (p.make)(&Rng::named(p.key, 0));
    // The same on both sides if mono: measured and written as one channel.
    let ch = &[x.l, x.r][..p.channels];
    let refs = |c: &[Buf]| -> f64 { loudness(&c.iter().map(|c| &c[..]).collect::<Vec<_>>()).i };
    // Limiter and codec take a little off, so the level is set by what comes out.
    let mut k = p.level - refs(ch);
    for _ in 0..3 {
        let mut y = ch.to_vec();
        y.iter_mut().for_each(|c| scale(c, db(k)));
        limit(&mut y.iter_mut().collect::<Vec<_>>(), db(CEIL), 0.05);
        out::save_loop(&y.iter().map(|c| &c[..]).collect::<Vec<_>>(), p.kbps, p.key);
        let off = p.level - refs(&out::decode(&out::assets().join(format!("{}.ogg", p.key)), p.channels));
        if off.abs() < 0.15 {
            break;
        }
        k += off;
    }
}

/// Runs the jobs on most of the machine's cores.
fn parallel<T: Sync>(jobs: &[T], f: impl Fn(&T) + Sync) {
    let next = AtomicUsize::new(0);
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get().saturating_sub(2).max(2));
    std::thread::scope(|s| {
        for _ in 0..threads.min(jobs.len()) {
            s.spawn(|| {
                while let Some(j) = jobs.get(next.fetch_add(1, Ordering::Relaxed)) {
                    f(j)
                }
            });
        }
    });
}

/// Nominal rates; the encoder spends about a sixth more on this music.
const MUSIC_KBPS: u32 = 71;
const EFFECT_KBPS: u32 = 50;
/// Peaks before encoding; the codec adds a little.
const CEIL: f64 = -1.9;

fn render_group(g: &Group) {
    let mut takes: Vec<Buf> = (0..g.n).map(|i| (g.make)(i, &Rng::named(g.key, i))).collect();
    let m: Vec<f64> = takes.iter().map(|x| loudness(&[x]).m).collect();
    // As loud as the spikiest take allows when 2.5 dB may be shaved off its peaks.
    let target = takes.iter().zip(&m).map(|(x, m)| m + CEIL - to_db(true_peak(x)) + 2.5).fold(-15.0, f64::min);
    for (i, x) in takes.iter_mut().enumerate() {
        for _ in 0..2 {
            let g = target - loudness(&[x]).m;
            scale(x, db(g));
            limit(&mut [x], db(CEIL), 0.04);
        }
        out::save(&[x], EFFECT_KBPS, &format!("{}_{i}", g.key));
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let flag = |f: &str| args.iter().any(|a| a == f);
    let keys: Vec<&String> = args.iter().filter(|a| !a.starts_with("--")).collect();
    let want = |k: &str| keys.is_empty() || keys.iter().any(|w| w.as_str() == k);
    if flag("--trailer") {
        if flag("--proof") {
            return trailer::proof(&want);
        }
        film::step_back();
        // A cut list may be named; everything else is a section of the score.
        let (lists, names): (Vec<&String>, Vec<&String>) = keys.iter().partition(|k| k.ends_with(".json"));
        if let Some(n) = names.iter().find(|n| !trailer::PLAN.iter().any(|s| s.name == n.as_str())) {
            return say(&format!("no section \"{n}\"; there are {}", trailer::PLAN.iter().map(|s| s.name).collect::<Vec<_>>().join(", ")));
        }
        let again = |k: &str| !flag("--mix") && names.is_empty() || names.iter().any(|n| n.as_str() == k);
        trailer::perform_all(&again, flag("--stems"));
        return film::mix(&out::root().join(lists.first().map_or("build/film/cut.json", |l| l.as_str())));
    }
    std::fs::create_dir_all(out::assets()).unwrap();
    std::fs::create_dir_all(out::work()).unwrap();

    if flag("--bench") {
        return bench::run(&want);
    }
    if !flag("--check") {
        let groups: Vec<&Group> = GROUPS.iter().filter(|g| want(g.key)).collect();
        parallel(&groups, |g| render_group(g));
        let places: Vec<&Place> = PLACES.iter().filter(|p| want(p.key)).collect();
        parallel(&places, |p| render_place(p));
    }

    for make in pieces::all() {
        let p = make();
        if !want(p.key) || flag("--check") {
            continue;
        }
        if flag("--proof") {
            music::proof(&p);
            continue;
        }
        let (x, note) = music::render(&p, flag("--stems"));
        say(&format!("{} \"{}\": {note}", p.key, p.title));
        if flag("--wav") {
            out::write_wav(&out::work().join(format!("{}.wav", p.key)), &[&x.l, &x.r]);
        }
        if p.looped {
            out::save_loop(&[&x.l, &x.r], MUSIC_KBPS, p.key);
        } else {
            out::save(&[&x.l, &x.r], MUSIC_KBPS, p.key);
        }
    }
    if !flag("--proof") {
        report(&want, flag("--pics"));
    }
}

/// One file on disk and what it measures.
struct Row {
    key: &'static str,
    file: String,
    s: Stats,
    /// What is wrong with it, if anything.
    bad: String,
}
enum Kind {
    Effect,
    Loop,
    Music,
}

/// Measures everything that was written, prints a table and writes the manifest.
fn report(want: &(dyn Fn(&str) -> bool + Sync), pics: bool) {
    let pieces: Vec<music::Piece> = pieces::all().iter().map(|f| f()).collect();
    let mut jobs: Vec<(&'static str, String, usize, Kind)> = vec![];
    for g in GROUPS {
        jobs.extend((0..g.n).map(|i| (g.key, format!("{}_{i}", g.key), 1, Kind::Effect)));
    }
    jobs.extend(PLACES.iter().map(|p| (p.key, p.key.to_string(), p.channels, Kind::Loop)));
    jobs.extend(pieces.iter().map(|p| (p.key, p.key.to_string(), 2, if p.looped { Kind::Loop } else { Kind::Music })));
    let rows = Mutex::new(vec![]);
    parallel(&(0..jobs.len()).collect::<Vec<_>>(), |i| {
        let (key, file, channels, kind) = &jobs[*i];
        let path = out::assets().join(format!("{file}.ogg"));
        if !path.exists() {
            return;
        }
        let (s, x) = out::stats(&path, *channels);
        let mut bad = String::new();
        let mut flag = |on: bool, what: &str| if on { bad += what };
        flag(s.peak > -1.0, " PEAK");
        flag(s.dc > -60.0, " DC");
        flag(s.ends > -50.0 && !matches!(kind, Kind::Loop), " CLICK");
        match kind {
            Kind::Effect => {
                flag(s.lead > 12.0, " LEAD");
                flag(s.trail > 120.0, " TRAIL");
            }
            Kind::Loop => {
                let (bend, click) = out::seam(&x);
                flag(bend > 2.0 || click > 3.0, &format!(" SEAM({bend:.1}, {click:+.1} dB)"));
            }
            Kind::Music => {
                flag(s.lead > 400.0, " LEAD");
                flag(s.trail > 2500.0, " TRAIL");
            }
        }
        if pics && want(key) {
            out::picture(&path, file, if *channels == 1 { "500x360" } else { "1500x500" }, false);
        }
        rows.lock().unwrap().push((*i, Row { key, file: file.clone(), s, bad }));
    });
    let mut rows = rows.into_inner().unwrap();
    rows.sort_by_key(|r| r.0);
    let mut rows: Vec<Row> = rows.into_iter().map(|r| r.1).collect();
    // Takes of one effect must be equally loud.
    for g in GROUPS {
        let m: Vec<f64> = rows.iter().filter(|r| r.key == g.key).map(|r| r.s.loud.m).collect();
        if m.iter().copied().fold(f64::MIN, f64::max) - m.iter().copied().fold(f64::MAX, f64::min) > 3.0 {
            rows.iter_mut().filter(|r| r.key == g.key).for_each(|r| r.bad += " SPREAD");
        }
    }
    say("file                  sec   peak     dc   ends   lead  trail  LUFS-M  LUFS-I  centre  corr     kB");
    for r in rows.iter().filter(|r| want(r.key)) {
        let s = &r.s;
        say(&format!(
            "{:18} {:6.2} {:6.2} {:6.0} {:6.0} {:6.1} {:6.1} {:7.1} {:7.1} {:7.0} {:5.2} {:6.1}{}",
            r.file, s.sec, s.peak, s.dc, s.ends, s.lead, s.trail, s.loud.m, s.loud.i, s.centre, s.corr, s.bytes as f64 / 1024.0, r.bad
        ));
    }
    let total: u64 = rows.iter().map(|r| r.s.bytes).sum();
    let faults = rows.iter().filter(|r| !r.bad.is_empty()).count();
    say(&format!("{} of {} files, {:.2} MB, {faults} with faults", rows.len(), jobs.len(), total as f64 / 1e6));
    manifest(&rows, &pieces);
}

fn manifest(rows: &[Row], pieces: &[music::Piece]) {
    let of = |key: &str| rows.iter().filter(|r| r.key == key).collect::<Vec<_>>();
    // Effects are stored loud; the gain brings them to their place in the game.
    let gain = |level: f64, now: f64| (db(level - now).min(1.0) * 100.0).round() / 100.0;
    let mut sfx = vec![];
    for g in GROUPS {
        let r = of(g.key);
        if r.is_empty() {
            continue;
        }
        let files: Vec<String> = r.iter().map(|r| format!("\"{}.ogg\"", r.file)).collect();
        let now = r.iter().map(|r| r.s.loud.m).sum::<f64>() / r.len() as f64;
        sfx.push(format!("\"{}\": {{\"files\": [{}], \"gain\": {}, \"pitch\": {}, \"range\": {}, \"max\": {}}}", g.key, files.join(", "), gain(g.level, now), g.pitch, g.range, g.max));
    }
    let mut loops = vec![];
    for p in PLACES {
        for r in of(p.key) {
            loops.push(format!(
                "\"{}\": {{\"file\": \"{}.ogg\", \"gain\": {}, \"range\": {}, \"stereo\": {}, \"seconds\": {:.2}}}",
                p.key, r.file, gain(p.level, r.s.loud.i), p.range, p.channels == 2, r.s.sec
            ));
        }
    }
    let mut mus = vec![];
    for p in pieces {
        for r in of(p.key) {
            mus.push(format!(
                "\"{}\": {{\"file\": \"{}.ogg\", \"title\": \"{}\", \"mood\": \"{}\", \"loop\": {}, \"gain\": 1, \"seconds\": {:.2}, \"key\": \"{}\", \"bpm\": {}}}",
                p.key, r.file, p.title, p.mood, p.looped, r.s.sec, p.tonic, p.bpm
            ));
        }
    }
    let block = |v: Vec<String>| v.join(",\n    ");
    let text = format!("{{\n  \"sfx\": {{\n    {}\n  }},\n  \"loops\": {{\n    {}\n  }},\n  \"music\": {{\n    {}\n  }}\n}}\n", block(sfx), block(loops), block(mus));
    std::fs::write(out::assets().join("manifest.json"), text).unwrap();
}
