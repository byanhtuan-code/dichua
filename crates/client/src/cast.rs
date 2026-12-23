//! Which model plays which part.

use crate::render::{ModelId, Renderer};
use instar_sim::defs::*;

pub const UNIT_MODELS: [&str; UNIT_KINDS] = [
    "forager", "biter", "pincer", "spitter", "nasute", "courser", "stag_knight", "bombardier", "roller", "cicada",
    "luminary", "bullet_ant", "hercules", "hornet", "orchid_mantis", "aphid", "woodlouse", "hornworm", "wolf_spider",
];
pub const BUILDING_MODELS: [&str; BUILDING_KINDS] = [
    "great_mound", "brood_cell", "nectary", "fibre_yard", "quarry_press", "fungus_garden", "mandible_pit",
    "spitter_gallery", "beetle_run", "siege_hollow", "chitin_forge", "glow_shrine", "exchange", "scent_archive",
    "sting_tower", "thorn_wall", "thorn_gate", "grit_wall", "grit_gate", "spire", "amber_monument",
];

/// Clip numbers of a model, looked up once.
#[derive(Clone, Copy, Default, Debug)]
pub struct Roles {
    pub idle: Option<u16>,
    pub walk: Option<u16>,
    pub carry: Option<u16>,
    pub attack: Option<u16>,
    pub work: Option<u16>,
    pub death: Option<u16>,
    /// dig, sway, camo, curl or open
    pub extra: Option<u16>,
    /// sing or mend
    pub other: Option<u16>,
}

#[derive(Default)]
pub struct Cast {
    pub units: [Option<ModelId>; UNIT_KINDS],
    pub blds: [Option<ModelId>; BUILDING_KINDS],
    pub spider_stand_in: Option<ModelId>,
    pub stalk: Vec<ModelId>,
    pub stump: Option<ModelId>,
    pub blossom: Vec<ModelId>,
    pub resin: Vec<ModelId>,
    pub pebble: Vec<ModelId>,
    pub landmark: Vec<ModelId>,
    pub heart: Option<ModelId>,
    pub scaffold: [Option<ModelId>; 5],
    pub rubble: [Option<ModelId>; 5],
    pub shot_acid: Option<ModelId>,
    pub shot_thorn: Option<ModelId>,
    pub shot_glue: Option<ModelId>,
    pub shot_chip: Option<ModelId>,
    pub rally: Option<ModelId>,
    pub egg: Option<ModelId>,
    pub roles: Vec<Roles>,
    /// Loose litter by family, e.g. every `c_twigN`.
    pub litter: Vec<(String, Vec<ModelId>)>,
}

impl Cast {
    /// Look everything up again; cheap enough to run after each model arrives.
    pub fn new(r: &Renderer) -> Cast {
        let find = |n: &str| r.models.iter().position(|m| m.name == n).map(|i| i as ModelId);
        let series = |base: &str| (0..12).filter_map(|i| find(&format!("{base}_{i}"))).collect::<Vec<_>>();
        let roles = r
            .models
            .iter()
            .map(|m| {
                let c = |names: &[&str]| names.iter().find_map(|n| m.clip(n)).map(|i| i as u16);
                Roles {
                    idle: c(&["idle"]),
                    walk: c(&["walk"]),
                    carry: c(&["carry", "walk"]),
                    attack: c(&["attack"]),
                    work: c(&["work", "attack", "idle"]),
                    death: c(&["death"]),
                    extra: c(&["dig", "sway", "camo", "curl", "open"]),
                    other: c(&["sing", "mend"]),
                }
            })
            .collect();
        let mut litter: Vec<(String, Vec<ModelId>)> = vec![];
        for (i, m) in r.models.iter().enumerate() {
            if let Some(n) = m.name.strip_prefix("c_") {
                let base = n.trim_end_matches(|c: char| c.is_ascii_digit()).to_string();
                match litter.iter_mut().find(|l| l.0 == base) {
                    Some(l) => l.1.push(i as ModelId),
                    None => litter.push((base, vec![i as ModelId])),
                }
            }
        }
        Cast {
            units: UNIT_MODELS.map(find),
            blds: BUILDING_MODELS.map(find),
            spider_stand_in: find("assassin_bug"),
            stalk: series("stalk"),
            stump: find("stalk_stump"),
            blossom: series("blossom"),
            resin: series("resin"),
            pebble: series("pebble"),
            landmark: series("landmark"),
            heart: find("amber_heart"),
            scaffold: std::array::from_fn(|i| find(&format!("scaffold_{}", i + 1))),
            rubble: std::array::from_fn(|i| find(&format!("rubble_{}", i + 1))),
            shot_acid: find("shot_acid"),
            shot_thorn: find("shot_thorn"),
            shot_glue: find("shot_glue"),
            shot_chip: find("shot_chip"),
            rally: find("rally"),
            egg: find("ant_egg"),
            roles,
            litter,
        }
    }
}

/// Every model the game wants, in the order in which bare clay would strike the eye.
pub fn wanted() -> Vec<String> {
    let mut v: Vec<String> = UNIT_MODELS.iter().map(|s| s.to_string()).collect();
    let mut add = |s: &str| v.push(s.to_string());
    for (base, n) in [("stalk", 8), ("blossom", 4)] {
        (0..n).for_each(|i| add(&format!("{base}_{i}")));
    }
    for (base, n) in [
        ("grain", 3), ("pebble", 3), ("needle", 2), ("twig", 3), ("leafbit", 4), ("moss", 3), ("sprout", 2), ("clover", 1),
        ("blade", 3), ("seed", 2), ("bark", 2), ("petal", 1), ("duckweed", 1), ("reed", 1),
    ] {
        (0..n).for_each(|i| add(&format!("c_{base}{i}")));
    }
    for (base, n) in [("landmark", 9), ("resin", 3), ("pebble", 3)] {
        (0..n).for_each(|i| add(&format!("{base}_{i}")));
    }
    BUILDING_MODELS.iter().for_each(|s| add(s));
    for i in 1..=5 {
        add(&format!("scaffold_{i}"));
        add(&format!("rubble_{i}"));
    }
    ["amber_heart", "stalk_stump", "shot_acid", "shot_thorn", "shot_glue", "shot_chip", "rally", "ant_egg", "assassin_bug"]
        .iter()
        .for_each(|s| add(s));
    v
}

/// Player colours: names and sRGB, natural pigments kept far apart.
pub const COLORS: [(&str, [u8; 3]); 8] = [
    ("Xanh Hoa", [42, 92, 214]),
    ("Đỏ Anh Túc", [205, 38, 30]),
    ("Xanh Dương Xỉ", [44, 140, 48]),
    ("Vàng Mao Lương", [236, 190, 28]),
    ("Xanh Giọt Sương", [40, 176, 188]),
    ("Tím Chuông", [170, 60, 176]),
    ("Trắng Bạch Dương", [206, 204, 192]),
    ("Cam Vạn Thọ", [232, 112, 22]),
];
pub fn linear(c: [u8; 3]) -> [f32; 3] {
    c.map(|v| {
        let v = v as f32 / 255.0;
        if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
    })
}
