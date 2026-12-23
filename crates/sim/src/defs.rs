//! Static game data: resources, factions, units, buildings and technologies.
//!
//! Times are written in seconds and converted to ticks, distances in
//! thousandths of a tile. `PlayerMods` (see `player.rs`) folds technologies and
//! faction traits over these base numbers.

use crate::fx::Fx;
use serde::{Deserialize, Serialize};

pub const TICKS_PER_SEC: u32 = 20;
pub const TICKS_PER_TURN: u32 = 2;
pub const MAX_PLAYERS: usize = 8;
/// Owner of wildlife and unclaimed things.
pub const GAIA: u8 = 255;

const fn secs(s: u32) -> u32 {
    s * TICKS_PER_SEC
}
/// Tenths of a second to ticks.
const fn tenths(t: u32) -> u16 {
    (t * TICKS_PER_SEC / 10) as u16
}
/// Thousandths of a tile per second to a per-tick step.
const fn speed(milli_per_sec: i32) -> Fx {
    Fx(((milli_per_sec as i64 * 65536) / (1000 * TICKS_PER_SEC as i64)) as i32)
}

#[derive(Copy, Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[repr(u8)]
pub enum Res {
    Nectar,
    Fibre,
    Resin,
    Grit,
}
pub const RES: [Res; 4] = [Res::Nectar, Res::Fibre, Res::Resin, Res::Grit];
impl Res {
    pub fn name(self) -> &'static str {
        ["Mật Hoa", "Sợi Cỏ", "Nhựa Cây", "Sỏi Thạch"][self as usize]
    }
}

/// Amounts in resource order: nectar, fibre, resin, grit.
pub type Cost = [i32; 4];
const fn c(n: i32, f: i32, r: i32, g: i32) -> Cost {
    [n, f, r, g]
}

// ---------------------------------------------------------------- factions

#[derive(Copy, Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum Faction {
    Formic,
    Elytran,
    Vespine,
    Mantid,
}
pub const FACTIONS: [Faction; 4] =
    [Faction::Formic, Faction::Elytran, Faction::Vespine, Faction::Mantid];

pub struct FactionDef {
    pub name: &'static str,
    pub people: &'static str,
    pub blurb: &'static str,
    pub perks: &'static [&'static str],
    pub unique: UnitKind,
    pub unique_tech: Tech,
}

impl Faction {
    pub fn def(self) -> &'static FactionDef {
        &FACTION_DEFS[self as usize]
    }
    pub fn from_index(i: usize) -> Faction {
        FACTIONS[i % FACTIONS.len()]
    }
}

static FACTION_DEFS: [FactionDef; 4] = [
    FactionDef {
        name: "Liên Minh Kiến",
        people: "Kiến",
        blurb: "Đông tay nhiều việc. Liên Minh thu thập vượt trội rồi nghiền nát đối thủ bằng biển bộ binh.",
        perks: &[
            "Kiến Thợ mang thêm 2 đơn vị mọi tài nguyên",
            "Kiến Cắn và Bọ Kẹp rẻ hơn 5%",
            "Buồng Ấp chứa 10 cá thể thay vì 8",
        ],
        unique: UnitKind::BulletAnt,
        unique_tech: Tech::Supercolony,
    },
    FactionDef {
        name: "Hội Cánh Cứng",
        people: "Bọ cánh cứng",
        blurb: "Chậm rãi nhưng cực kỳ bền bỉ. Kỵ sĩ giáp dày và tường thành kiên cố.",
        perks: &[
            "Bọ cánh cứng +1 giáp cận chiến từ giai đoạn Thiếu Trùng",
            "Kỵ Sĩ Kẹp Kìm rẻ hơn 15% Nhựa Cây",
            "Tường, tháp và Tháp Đỉnh tăng 20% độ bền",
            "Thu thập Sỏi Thạch nhanh hơn 15%",
            "Công trình tốn ít hơn 12% Sợi Cỏ",
        ],
        unique: UnitKind::Hercules,
        unique_tech: Tech::LivingRampart,
    },
    FactionDef {
        name: "Triều Đình Ong Bắp Cày",
        people: "Ong bắp cày",
        blurb: "Đánh nhanh rút gọn. Triều Đình áp đảo bằng tốc độ trước khi địch kịp trở tay.",
        perks: &[
            "Quân đánh xa tấn công nhanh hơn 15%",
            "Bọ Hổ và Ong Cướp di chuyển nhanh hơn 10%",
            "Thu thập Sợi Cỏ nhanh hơn 15%",
            "Công trình quân sự xây nhanh hơn 25%",
        ],
        unique: UnitKind::Hornet,
        unique_tech: Tech::VenomCant,
    },
    FactionDef {
        name: "Mật Hội Bọ Ngựa",
        people: "Bọ ngựa",
        blurb: "Kiên nhẫn rồi tung đòn chí mạng. Mật Hội thấu thị mọi nơi mà khó bị phát hiện.",
        perks: &[
            "Mọi đơn vị có tầm nhìn xa thêm 2 ô",
            "Đom Đóm Pháp Sư trị thương và mê hoặc nhanh hơn 25%",
            "Bộ binh +1 tấn công từ giai đoạn Thiếu Trùng",
            "Lột xác rẻ hơn 10%",
        ],
        unique: UnitKind::OrchidMantis,
        unique_tech: Tech::PatientBlade,
    },
];

// ------------------------------------------------------------------- units

#[derive(Copy, Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[repr(u8)]
pub enum UnitKind {
    Forager,
    Biter,
    Pincer,
    Spitter,
    Nasute,
    Courser,
    StagKnight,
    Bombardier,
    Roller,
    Cicada,
    Luminary,
    BulletAnt,
    Hercules,
    Hornet,
    OrchidMantis,
    // Wildlife
    Aphid,
    Woodlouse,
    Hornworm,
    WolfSpider,
}
pub const UNIT_KINDS: usize = 19;
pub const ALL_UNITS: [UnitKind; UNIT_KINDS] = [
    UnitKind::Forager,
    UnitKind::Biter,
    UnitKind::Pincer,
    UnitKind::Spitter,
    UnitKind::Nasute,
    UnitKind::Courser,
    UnitKind::StagKnight,
    UnitKind::Bombardier,
    UnitKind::Roller,
    UnitKind::Cicada,
    UnitKind::Luminary,
    UnitKind::BulletAnt,
    UnitKind::Hercules,
    UnitKind::Hornet,
    UnitKind::OrchidMantis,
    UnitKind::Aphid,
    UnitKind::Woodlouse,
    UnitKind::Hornworm,
    UnitKind::WolfSpider,
];

/// Class bits, used for bonus damage and for technology targeting.
pub mod class {
    pub const WORKER: u32 = 1;
    pub const INFANTRY: u32 = 2;
    pub const RANGED: u32 = 4;
    pub const BEETLE: u32 = 8;
    pub const SIEGE: u32 = 16;
    pub const PRIEST: u32 = 32;
    pub const PINCER: u32 = 64;
    pub const FLYING: u32 = 128;
    pub const UNIQUE: u32 = 256;
    pub const HERD: u32 = 512;
    pub const BEAST: u32 = 1024;
    pub const BUILDING: u32 = 2048;
    pub const WALL: u32 = 4096;
    pub const TOWER: u32 = 8192;
    pub const FORTRESS: u32 = 16384;
    /// Anything a player trains to fight with.
    pub const MILITARY: u32 = INFANTRY | RANGED | BEETLE | SIEGE | PRIEST | UNIQUE;
}
use class::*;

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum Dmg {
    Melee,
    Pierce,
    /// Ignores melee and pierce armour.
    Siege,
}

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum Shot {
    Acid,
    Glue,
    Boil,
    Sonic,
    Thorn,
    Bolt,
}

pub struct UnitDef {
    pub name: &'static str,
    /// Names of the upgraded forms, in order.
    pub tiers: &'static [&'static str],
    pub desc: &'static str,
    pub cost: Cost,
    pub train: u32,
    pub hp: i32,
    pub attack: i32,
    pub dmg: Dmg,
    pub bonus: &'static [(u32, i32)],
    /// Ticks between blows, and from the start of a blow to it landing.
    pub reload: u16,
    pub windup: u16,
    pub range: Fx,
    pub min_range: Fx,
    pub splash: Fx,
    pub armor: [i32; 2],
    pub class: u32,
    pub speed: Fx,
    pub los: i32,
    pub radius: Fx,
    pub shot: Option<Shot>,
    pub shot_speed: Fx,
    pub age: u8,
    pub at: Option<BuildingKind>,
    pub key: char,
}

const BASE_UNIT: UnitDef = UnitDef {
    name: "",
    tiers: &[],
    desc: "",
    cost: c(0, 0, 0, 0),
    train: 0,
    hp: 1,
    attack: 0,
    dmg: Dmg::Melee,
    bonus: &[],
    reload: 40,
    windup: 8,
    range: Fx::ZERO,
    min_range: Fx::ZERO,
    splash: Fx::ZERO,
    armor: [0, 0],
    class: 0,
    speed: speed(1000),
    los: 5,
    radius: Fx::milli(260),
    shot: None,
    shot_speed: speed(9000),
    age: 0,
    at: None,
    key: ' ',
};

impl UnitKind {
    #[inline]
    pub fn def(self) -> &'static UnitDef {
        &UNITS[self as usize]
    }
    pub fn from_u8(v: u8) -> Option<UnitKind> {
        ALL_UNITS.get(v as usize).copied()
    }
    #[inline]
    pub fn is(self, mask: u32) -> bool {
        self.def().class & mask != 0
    }
    pub fn is_military(self) -> bool {
        self.is(MILITARY)
    }
}

static UNITS: [UnitDef; UNIT_KINDS] = [
    UnitDef {
        name: "Kiến Thợ",
        desc: "Thu thập, xây dựng và sửa chữa. Nền móng kinh tế của cả đàn.",
        cost: c(50, 0, 0, 0),
        train: secs(21),
        hp: 28,
        attack: 3,
        bonus: &[(HERD, 4), (BEAST, 5), (BUILDING, 2)],
        armor: [0, 0],
        class: WORKER,
        speed: speed(1000),
        los: 5,
        radius: Fx::milli(230),
        at: Some(BuildingKind::GreatMound),
        key: 'Q',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Kiến Cắn",
        tiers: &["Kiến Cắn", "Vệ Binh Hàm Sắt", "Ác Hàm"],
        desc: "Chiến binh hàm kéo. Rẻ, chắc chắn và phá công trình rất hiệu quả.",
        cost: c(55, 0, 20, 0),
        train: secs(20),
        hp: 46,
        attack: 5,
        bonus: &[(BUILDING, 3), (PINCER, 3)],
        reload: tenths(18),
        windup: tenths(4),
        armor: [0, 1],
        class: INFANTRY,
        speed: speed(1050),
        radius: Fx::milli(280),
        at: Some(BuildingKind::MandiblePit),
        key: 'Q',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Bọ Kẹp",
        tiers: &["Bọ Kẹp", "Kẹp Trấn Thủ"],
        desc: "Bọ đuôi kìm giữ tuyến đầu. Càng sau xuyên thẳng qua lớp giáp bọ cánh cứng.",
        cost: c(35, 30, 0, 0),
        train: secs(20),
        hp: 50,
        attack: 3,
        bonus: &[(BEETLE, 17), (BUILDING, 1)],
        reload: tenths(26),
        windup: tenths(6),
        armor: [0, 0],
        class: INFANTRY | PINCER,
        speed: speed(1080),
        radius: Fx::milli(280),
        age: 1,
        at: Some(BuildingKind::MandiblePit),
        key: 'W',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Kiến Phun Axit",
        tiers: &["Kiến Phun Axit", "Kiến Axit Độc", "Xạ Thủ Ăn Mòn"],
        desc: "Kiến rừng bắn axit formic từ xa. Cực kỳ nguy hiểm khi đi theo đàn.",
        cost: c(0, 28, 42, 0),
        train: secs(27),
        hp: 32,
        attack: 5,
        dmg: Dmg::Pierce,
        bonus: &[(PINCER, 2)],
        reload: tenths(20),
        windup: tenths(6),
        range: Fx::int(5),
        class: RANGED,
        speed: speed(1000),
        los: 7,
        radius: Fx::milli(250),
        shot: Some(Shot::Acid),
        age: 1,
        at: Some(BuildingKind::SpitterGallery),
        key: 'Q',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Mối Phun Keo",
        tiers: &["Mối Phun Keo", "Mối Keo Trưởng Lão"],
        desc: "Mối lính có vòi phun keo trên đầu. Kháng axit tốt và khắc chế quân bắn xa.",
        cost: c(28, 32, 0, 0),
        train: secs(22),
        hp: 33,
        attack: 2,
        dmg: Dmg::Pierce,
        bonus: &[(RANGED, 5), (PINCER, 2)],
        reload: tenths(28),
        windup: tenths(7),
        range: Fx::int(5),
        min_range: Fx::milli(900),
        armor: [0, 4],
        class: RANGED,
        speed: speed(1020),
        los: 7,
        radius: Fx::milli(250),
        shot: Some(Shot::Glue),
        shot_speed: speed(8000),
        age: 1,
        at: Some(BuildingKind::SpitterGallery),
        key: 'W',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Bọ Hổ",
        tiers: &["Bọ Hổ", "Bọ Hổ Thần Tốc"],
        desc: "Kẻ chạy nhanh nhất thảm lá. Thích hợp trinh sát, quấy rối và truy sát Pháp Sư.",
        cost: c(80, 0, 0, 0),
        train: secs(26),
        hp: 58,
        attack: 5,
        bonus: &[(PRIEST, 9), (WORKER, 1)],
        reload: tenths(20),
        windup: tenths(4),
        armor: [0, 2],
        class: BEETLE,
        speed: speed(1720),
        los: 8,
        radius: Fx::milli(320),
        at: Some(BuildingKind::BeetleRun),
        age: 1,
        key: 'Q',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Kỵ Sĩ Kẹp Kìm",
        tiers: &["Kỵ Sĩ Kẹp Kìm", "Quán Quân Kẹp Kìm", "Chí Tôn Kẹp Kìm"],
        desc: "Bọ cánh cứng hạng nặng sừng lớn. Phá vỡ đội hình và chịu đòn cực tốt.",
        cost: c(65, 0, 70, 0),
        train: secs(30),
        hp: 105,
        attack: 11,
        bonus: &[(RANGED, 1)],
        reload: tenths(19),
        windup: tenths(6),
        armor: [2, 2],
        class: BEETLE,
        speed: speed(1450),
        los: 5,
        radius: Fx::milli(400),
        age: 2,
        at: Some(BuildingKind::BeetleRun),
        key: 'W',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Bọ Pháo Sôi",
        tiers: &["Bọ Pháo Sôi", "Bọ Pháo Bỏng Rát"],
        desc: "Bắn tia dịch sôi gây bỏng diện rộng cho cả quân lính lẫn công trình.",
        cost: c(0, 150, 125, 0),
        train: secs(44),
        hp: 60,
        attack: 38,
        dmg: Dmg::Melee,
        bonus: &[(BUILDING, 30), (SIEGE, 12)],
        reload: tenths(58),
        windup: tenths(10),
        range: Fx::int(7),
        min_range: Fx::int(2),
        splash: Fx::milli(1100),
        armor: [0, 6],
        class: SIEGE,
        speed: speed(680),
        los: 9,
        radius: Fx::milli(400),
        shot: Some(Shot::Boil),
        shot_speed: speed(5000),
        age: 2,
        at: Some(BuildingKind::SiegeHollow),
        key: 'W',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Bọ Lăn Phân",
        tiers: &["Bọ Lăn Phân", "Đại Bọ Lăn"],
        desc: "Bọ hung lăn quả cầu đất. Đạn bắn hầu như vô hại, chuyên húc sập công trình.",
        cost: c(0, 145, 65, 0),
        train: secs(34),
        hp: 185,
        attack: 4,
        bonus: &[(BUILDING, 120), (SIEGE, 30)],
        reload: tenths(48),
        windup: tenths(12),
        armor: [-3, 160],
        class: SIEGE,
        speed: speed(620),
        los: 4,
        radius: Fx::milli(470),
        age: 2,
        at: Some(BuildingKind::SiegeHollow),
        key: 'Q',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Ve Sầu Công Thành",
        desc: "Đào hố cố thủ rồi phát sóng âm phá nát tường thành từ xa. Di chuyển rất chậm.",
        cost: c(0, 200, 190, 0),
        train: secs(50),
        hp: 140,
        attack: 170,
        dmg: Dmg::Siege,
        bonus: &[(BUILDING, 60), (WALL, 60)],
        reload: tenths(100),
        windup: tenths(16),
        range: Fx::int(14),
        min_range: Fx::int(4),
        splash: Fx::milli(600),
        armor: [1, 8],
        class: SIEGE,
        speed: speed(780),
        los: 14,
        radius: Fx::milli(450),
        shot: Some(Shot::Sonic),
        shot_speed: speed(7000),
        age: 3,
        at: Some(BuildingKind::SiegeHollow),
        key: 'E',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Đom Đóm Pháp Sư",
        desc: "Trị thương đồng minh, mê hoặc quân địch bằng ánh đèn và mang Trái Tim Hổ Phách về đền.",
        cost: c(0, 0, 100, 0),
        train: secs(46),
        hp: 32,
        attack: 0,
        reload: 20,
        windup: 10,
        range: Fx::int(8),
        class: PRIEST,
        speed: speed(760),
        los: 11,
        radius: Fx::milli(260),
        age: 2,
        at: Some(BuildingKind::GlowShrine),
        key: 'Q',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Kiến Đạn",
        tiers: &["Kiến Đạn", "Kiến Đạn Cổ Lão"],
        desc: "Nọc đốt đau buốt khiến kẻ trúng đòn chậm chạp và đánh yếu hẳn đi.",
        cost: c(65, 0, 40, 0),
        train: secs(14),
        hp: 72,
        attack: 11,
        bonus: &[(BUILDING, 4), (PINCER, 3)],
        reload: tenths(19),
        windup: tenths(4),
        armor: [1, 0],
        class: INFANTRY | UNIQUE,
        speed: speed(1160),
        los: 6,
        radius: Fx::milli(300),
        age: 2,
        at: Some(BuildingKind::Spire),
        key: 'Q',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Bọ Hercules",
        tiers: &["Bọ Hercules", "Hercules Cổ Lão"],
        desc: "Pháo đài di động với sừng khổng lồ. Mỗi cú hất sừng đánh lan cả hàng quân địch.",
        cost: c(165, 0, 95, 0),
        train: secs(28),
        hp: 300,
        attack: 14,
        bonus: &[(BUILDING, 12)],
        reload: tenths(22),
        windup: tenths(8),
        splash: Fx::milli(700),
        armor: [2, 3],
        class: BEETLE | UNIQUE,
        speed: speed(900),
        los: 5,
        radius: Fx::milli(520),
        age: 2,
        at: Some(BuildingKind::Spire),
        key: 'Q',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Ong Cướp Phá",
        tiers: &["Ong Cướp Phá", "Ong Cướp Cổ Lão"],
        desc: "Bay qua tường thành và mặt nước. Chuyên săn lùng Kiến Thợ và máy công thành.",
        cost: c(60, 0, 60, 0),
        train: secs(18),
        hp: 62,
        attack: 9,
        bonus: &[(WORKER, 5), (SIEGE, 4)],
        reload: tenths(17),
        windup: tenths(4),
        armor: [0, 1],
        class: FLYING | UNIQUE,
        speed: speed(1650),
        los: 8,
        radius: Fx::milli(330),
        age: 2,
        at: Some(BuildingKind::Spire),
        key: 'Q',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Bọ Ngựa Hoa Lan",
        tiers: &["Bọ Ngựa Hoa Lan", "Hoa Lan Cổ Lão"],
        desc: "Đứng yên sẽ ngụy trang thành bông hoa. Đòn đánh đầu tiên khi xuất kích gây sát thương chí mạng.",
        cost: c(70, 0, 50, 0),
        train: secs(17),
        hp: 68,
        attack: 13,
        bonus: &[(BEETLE, 4)],
        reload: tenths(20),
        windup: tenths(3),
        range: Fx::milli(500),
        armor: [0, 1],
        class: INFANTRY | UNIQUE,
        speed: speed(1140),
        los: 7,
        radius: Fx::milli(330),
        age: 2,
        at: Some(BuildingKind::Spire),
        key: 'Q',
        ..BASE_UNIT
    },
    UnitDef {
        name: "Rệp Sữa",
        desc: "Vắt Mật Hoa được và tự hồi đầy chậm rãi. Sẽ đi theo phe nào đứng gần nhất.",
        hp: 12,
        class: HERD,
        speed: speed(620),
        los: 3,
        radius: Fx::milli(240),
        ..BASE_UNIT
    },
    UnitDef {
        name: "Rệp Cuộn",
        desc: "Vô hại. Chạy trốn khi bị đánh rồi cuộn tròn thành quả bóng.",
        hp: 10,
        class: BEAST,
        speed: speed(900),
        los: 3,
        radius: Fx::milli(280),
        ..BASE_UNIT
    },
    UnitDef {
        name: "Sâu Sừng",
        desc: "Nguồn Mật Hoa rất lớn nhưng tính khí hung dữ. Hãy kéo đông thợ đi săn.",
        hp: 80,
        attack: 8,
        reload: tenths(20),
        windup: tenths(6),
        class: BEAST,
        speed: speed(780),
        los: 4,
        radius: Fx::milli(400),
        ..BASE_UNIT
    },
    UnitDef {
        name: "Nhện Sói",
        desc: "Săn mồi đơn độc. Tấn công bất kỳ phe nào bén mảng tới gần.",
        hp: 34,
        attack: 5,
        reload: tenths(20),
        windup: tenths(4),
        class: BEAST,
        speed: speed(1120),
        los: 6,
        radius: Fx::milli(340),
        ..BASE_UNIT
    },
];

// --------------------------------------------------------------- buildings

#[derive(Copy, Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[repr(u8)]
pub enum BuildingKind {
    GreatMound,
    BroodCell,
    Nectary,
    FibreYard,
    QuarryPress,
    FungusGarden,
    MandiblePit,
    SpitterGallery,
    BeetleRun,
    SiegeHollow,
    ChitinForge,
    GlowShrine,
    Exchange,
    ScentArchive,
    StingTower,
    ThornWall,
    ThornGate,
    GritWall,
    GritGate,
    Spire,
    AmberMonument,
}
pub const BUILDING_KINDS: usize = 21;
pub const ALL_BUILDINGS: [BuildingKind; BUILDING_KINDS] = [
    BuildingKind::GreatMound,
    BuildingKind::BroodCell,
    BuildingKind::Nectary,
    BuildingKind::FibreYard,
    BuildingKind::QuarryPress,
    BuildingKind::FungusGarden,
    BuildingKind::MandiblePit,
    BuildingKind::SpitterGallery,
    BuildingKind::BeetleRun,
    BuildingKind::SiegeHollow,
    BuildingKind::ChitinForge,
    BuildingKind::GlowShrine,
    BuildingKind::Exchange,
    BuildingKind::ScentArchive,
    BuildingKind::StingTower,
    BuildingKind::ThornWall,
    BuildingKind::ThornGate,
    BuildingKind::GritWall,
    BuildingKind::GritGate,
    BuildingKind::Spire,
    BuildingKind::AmberMonument,
];

pub struct BuildingDef {
    pub name: &'static str,
    pub desc: &'static str,
    pub cost: Cost,
    pub time: u32,
    pub hp: i32,
    pub armor: [i32; 2],
    pub size: (i32, i32),
    pub class: u32,
    pub age: u8,
    pub needs: Option<BuildingKind>,
    pub pop: i32,
    pub los: i32,
    pub garrison: usize,
    pub attack: i32,
    pub arrows: i32,
    pub range: Fx,
    pub reload: u16,
    /// Bitmask over `Res` that may be dropped off here.
    pub accepts: u8,
    pub key: char,
    /// Page of the build menu: 0 economy, 1 military.
    pub page: u8,
}

const BASE_BLD: BuildingDef = BuildingDef {
    name: "",
    desc: "",
    cost: c(0, 0, 0, 0),
    time: secs(30),
    hp: 600,
    armor: [0, 7],
    size: (2, 2),
    class: BUILDING,
    age: 0,
    needs: None,
    pop: 0,
    los: 5,
    garrison: 0,
    attack: 0,
    arrows: 0,
    range: Fx::ZERO,
    reload: 40,
    accepts: 0,
    key: ' ',
    page: 0,
};
const N: u8 = 1;
const F: u8 = 2;
const R: u8 = 4;
const G: u8 = 8;

impl BuildingKind {
    #[inline]
    pub fn def(self) -> &'static BuildingDef {
        &BUILDINGS[self as usize]
    }
    pub fn from_u8(v: u8) -> Option<BuildingKind> {
        ALL_BUILDINGS.get(v as usize).copied()
    }
    pub fn is(self, mask: u32) -> bool {
        self.def().class & mask != 0
    }
    pub fn is_gate(self) -> bool {
        matches!(self, BuildingKind::ThornGate | BuildingKind::GritGate)
    }
    pub fn is_wall(self) -> bool {
        self.is(WALL)
    }
    /// Footprint once rotated. Only gates rotate.
    pub fn footprint(self, rot: bool) -> (i32, i32) {
        let (w, h) = self.def().size;
        if rot {
            (h, w)
        } else {
            (w, h)
        }
    }
    /// Buildings whose loss matters for the conquest condition.
    pub fn is_productive(self) -> bool {
        matches!(
            self,
            BuildingKind::GreatMound
                | BuildingKind::MandiblePit
                | BuildingKind::SpitterGallery
                | BuildingKind::BeetleRun
                | BuildingKind::SiegeHollow
                | BuildingKind::GlowShrine
                | BuildingKind::Spire
        )
    }
    /// Who shoots from inside, and how many of them find a window. Foragers
    /// man mounds and towers; a Spire's slits are for soldiers.
    pub fn gunners(self) -> (u32, i32) {
        match self {
            BuildingKind::GreatMound => (WORKER | RANGED | INFANTRY, 9),
            BuildingKind::StingTower => (WORKER | RANGED | INFANTRY, 4),
            BuildingKind::Spire => (RANGED | INFANTRY, 10),
            _ => (0, 0),
        }
    }
    /// Counts towards the two buildings a moult asks for.
    pub fn counts_for_moult(self) -> bool {
        !self.is_wall()
            && !matches!(
                self,
                BuildingKind::BroodCell | BuildingKind::FungusGarden | BuildingKind::GreatMound
            )
    }
}

static BUILDINGS: [BuildingDef; BUILDING_KINDS] = [
    BuildingDef {
        name: "Đại Ổ Kiến",
        desc: "Trung tâm vương quốc. Ấp Kiến Thợ, nhận mọi tài nguyên, nơi lột xác và trú được 15 con (tối đa 9 con bắn ra ngoài).",
        cost: c(0, 275, 0, 100),
        time: secs(140),
        hp: 2400,
        armor: [3, 5],
        size: (4, 4),
        age: 2,
        pop: 10,
        los: 9,
        garrison: 15,
        attack: 5,
        arrows: 0,
        range: Fx::int(6),
        accepts: N | F | R | G,
        key: 'T',
        ..BASE_BLD
    },
    BuildingDef {
        name: "Buồng Ấp",
        desc: "Tăng thêm 8 chỗ trú cho đàn.",
        cost: c(0, 40, 0, 0),
        time: secs(24),
        hp: 550,
        size: (2, 2),
        pop: 8,
        los: 3,
        key: 'Q',
        ..BASE_BLD
    },
    BuildingDef {
        name: "Kho Mật",
        desc: "Điểm tập kết Mật Hoa và nghiên cứu cải tiến Vườn Nấm.",
        cost: c(0, 90, 0, 0),
        time: secs(32),
        size: (2, 2),
        accepts: N,
        key: 'W',
        ..BASE_BLD
    },
    BuildingDef {
        name: "Bãi Sợi",
        desc: "Điểm tập kết Sợi Cỏ. Nên đặt sát bụi cỏ cao.",
        cost: c(0, 90, 0, 0),
        time: secs(32),
        size: (2, 2),
        accepts: F,
        key: 'E',
        ..BASE_BLD
    },
    BuildingDef {
        name: "Xưởng Nhựa & Sỏi",
        desc: "Điểm tập kết Nhựa Cây và Sỏi Thạch.",
        cost: c(0, 90, 0, 0),
        time: secs(32),
        size: (2, 2),
        accepts: R | G,
        key: 'R',
        ..BASE_BLD
    },
    BuildingDef {
        name: "Vườn Nấm",
        desc: "Bã lá nuôi nấm giàu Mật Hoa. Cần 1 Kiến Thợ chăm sóc; gieo lại tốn Sợi Cỏ.",
        cost: c(0, 60, 0, 0),
        time: secs(14),
        hp: 300,
        armor: [0, 0],
        size: (3, 3),
        needs: Some(BuildingKind::Nectary),
        los: 1,
        key: 'A',
        ..BASE_BLD
    },
    BuildingDef {
        name: "Hố Luyện Hàm",
        desc: "Huấn luyện bộ binh.",
        cost: c(0, 170, 0, 0),
        time: secs(48),
        hp: 1200,
        size: (3, 3),
        garrison: 10,
        key: 'Q',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Hành Lang Phun",
        desc: "Huấn luyện quân đánh xa.",
        cost: c(0, 175, 0, 0),
        time: secs(48),
        hp: 1200,
        size: (3, 3),
        age: 1,
        needs: Some(BuildingKind::MandiblePit),
        garrison: 10,
        key: 'W',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Đường Bọ Chạy",
        desc: "Huấn luyện kỵ binh bọ cánh cứng.",
        cost: c(0, 175, 0, 0),
        time: secs(48),
        hp: 1200,
        size: (3, 3),
        age: 1,
        needs: Some(BuildingKind::MandiblePit),
        garrison: 10,
        key: 'E',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Hang Công Thành",
        desc: "Tạo Bọ Lăn Phân, Bọ Pháo Sôi và Ve Sầu Công Thành.",
        cost: c(0, 200, 0, 0),
        time: secs(42),
        hp: 1500,
        size: (3, 3),
        age: 2,
        needs: Some(BuildingKind::ChitinForge),
        garrison: 10,
        key: 'R',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Lò Rèn Kitin",
        desc: "Nâng cấp sát thương, tầm bắn và giáp cho toàn quân.",
        cost: c(0, 150, 0, 0),
        time: secs(40),
        hp: 1300,
        size: (3, 3),
        age: 1,
        key: 'A',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Đền Ánh Sáng",
        desc: "Huấn luyện Đom Đóm Pháp Sư. Giữ Trái Tim Hổ Phách tại đây sẽ tự sinh Nhựa Cây.",
        cost: c(0, 175, 0, 0),
        time: secs(42),
        hp: 1500,
        size: (3, 3),
        age: 2,
        garrison: 10,
        key: 'S',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Chợ Trao Đổi",
        desc: "Mua bán tài nguyên và gửi cống nạp cho đồng minh.",
        cost: c(0, 175, 0, 0),
        time: secs(44),
        hp: 1500,
        size: (3, 3),
        age: 1,
        needs: Some(BuildingKind::Nectary),
        key: 'S',
        ..BASE_BLD
    },
    BuildingDef {
        name: "Tàng Thư Mùi",
        desc: "Nơi lưu giữ kỹ thuật cổ. Tăng độ bền công trình và bắn đón đầu.",
        cost: c(0, 200, 0, 0),
        time: secs(44),
        hp: 1500,
        size: (3, 3),
        age: 2,
        key: 'D',
        ..BASE_BLD
    },
    BuildingDef {
        name: "Tháp Gai",
        desc: "Tháp canh bắn gai phòng thủ. Chứa tối đa 5 lính để bắn thêm nhiều mũi gai.",
        cost: c(0, 25, 0, 125),
        time: secs(58),
        hp: 950,
        armor: [1, 7],
        size: (1, 1),
        class: BUILDING | TOWER,
        age: 1,
        los: 10,
        garrison: 5,
        attack: 5,
        arrows: 1,
        range: Fx::int(8),
        key: 'D',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Hàng Rào Gai",
        desc: "Cản bước quân địch. Kéo chuột để dựng thành đường.",
        cost: c(0, 3, 0, 0),
        time: secs(5),
        hp: 240,
        armor: [2, 5],
        size: (1, 1),
        class: BUILDING | WALL,
        los: 2,
        key: 'Z',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Cổng Gai",
        desc: "Tự mở cho phe ta. Rộng 3 ô; nhấn phím xoay để đổi hướng.",
        cost: c(0, 30, 0, 0),
        time: secs(24),
        hp: 420,
        armor: [2, 5],
        size: (3, 1),
        class: BUILDING | WALL,
        los: 3,
        key: 'X',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Tường Sỏi",
        desc: "Tường đá thạch anh kiên cố. Kéo chuột để dựng thành đường.",
        cost: c(0, 0, 0, 5),
        time: secs(8),
        hp: 1500,
        armor: [8, 10],
        size: (1, 1),
        class: BUILDING | WALL,
        age: 1,
        los: 2,
        key: 'C',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Cổng Sỏi",
        desc: "Tự mở cho phe ta. Rộng 3 ô; nhấn phím xoay để đổi hướng.",
        cost: c(0, 0, 0, 30),
        time: secs(50),
        hp: 2300,
        armor: [6, 10],
        size: (3, 1),
        class: BUILDING | WALL,
        age: 1,
        los: 4,
        key: 'V',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Tháp Đỉnh",
        desc: "Pháo đài đầu đàn. Tạo đơn vị tinh nhuệ của bộ tộc và bắn mưa gai phòng thủ.",
        cost: c(0, 0, 0, 600),
        time: secs(170),
        hp: 4600,
        armor: [8, 11],
        size: (4, 4),
        class: BUILDING | FORTRESS,
        age: 2,
        pop: 15,
        los: 11,
        garrison: 20,
        attack: 11,
        arrows: 5,
        range: Fx::int(8),
        key: 'F',
        page: 1,
        ..BASE_BLD
    },
    BuildingDef {
        name: "Đài Hổ Phách",
        desc: "Xây xong và bảo vệ vững chắc trong 10 phút để giành chiến thắng tuyệt đối.",
        cost: c(0, 1000, 1000, 1000),
        time: secs(900),
        hp: 4800,
        armor: [3, 10],
        size: (5, 5),
        age: 3,
        los: 8,
        key: 'F',
        ..BASE_BLD
    },
];

// ------------------------------------------------------------ technologies

#[derive(Copy, Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[repr(u8)]
pub enum Tech {
    MoultNymph,
    MoultChrysalid,
    MoultImago,
    HardenedCuticle,
    LeafSledges,
    TrailHighways,
    KeenAntennae,
    SporeBeds,
    RichCompost,
    CropSymbiosis,
    SerratedShears,
    SawEdgeShears,
    TwinSaw,
    ResinTapping,
    AmberDraughts,
    GritCleaving,
    QuartzLevers,
    MandibleGuard,
    DreadMandible,
    PincerWarden,
    ForcedMarch,
    BreachDrill,
    VitriolSpitter,
    CausticMarksman,
    ElderNasute,
    PressedGlands,
    SwiftCourser,
    StagChampion,
    StagParagon,
    BroodVigour,
    TarsalGrip,
    ScaldingBombardier,
    GreatRoller,
    HonedChitin,
    BarbedChitin,
    ObsidianEdge,
    LayeredCuticle,
    ScleritePlates,
    FullCarapace,
    ElytraLacquer,
    ElytraRibbing,
    ElytraBulwark,
    StrongAcid,
    RefinedAcid,
    AquaVitriol,
    WaxCoat,
    SilkLining,
    SilkWeave,
    DeeperGlow,
    QuickLanterns,
    FerventLight,
    LeadTheMark,
    PackedWalls,
    VaultedGalleries,
    WardenTower,
    BastionTower,
    BoilingPoint,
    LevySwarm,
    EliteChampion,
    Supercolony,
    LivingRampart,
    VenomCant,
    PatientBlade,
}
pub const TECHS: usize = 63;

/// What a technology does. Applied in order when `PlayerMods` is rebuilt.
#[derive(Copy, Clone, Debug)]
pub enum Fxn {
    Age(u8),
    Attack(u32, i32),
    /// Class mask, melee, pierce.
    Armor(u32, i32, i32),
    Hp(u32, i32),
    HpPct(u32, i32),
    SpeedPct(u32, i32),
    /// Thousandths of a tile.
    Range(u32, i32),
    ReloadPct(u32, i32),
    Los(u32, i32),
    Bonus(u32, u32, i32),
    /// Raise a unit line by one form and add hp, attack, melee, pierce.
    Line(UnitKind, i32, i32, i32, i32),
    GatherPct(Res, i32),
    Carry(i32),
    Garden(i32),
    BldHpPct(u32, i32),
    BldArmor(u32, i32, i32),
    BldAttack(u32, i32),
    BldArrows(u32, i32),
    BldRange(u32, i32),
    TrainPct(BuildingKind, i32),
    Ballistics,
    GlowRange(i32),
    GlowRecharge(i32),
    AgonyUp,
    AmbushUp,
}

pub struct TechDef {
    pub name: &'static str,
    pub desc: &'static str,
    pub cost: Cost,
    pub time: u32,
    pub at: BuildingKind,
    pub age: u8,
    pub needs: Option<Tech>,
    pub faction: Option<Faction>,
    pub fx: &'static [Fxn],
    pub key: char,
}

impl Tech {
    #[inline]
    pub fn def(self) -> &'static TechDef {
        &TECH_DEFS[self as usize]
    }
    pub fn from_u8(v: u8) -> Option<Tech> {
        if (v as usize) < TECHS {
            Some(ALL_TECHS[v as usize])
        } else {
            None
        }
    }
    pub fn is_moult(self) -> bool {
        matches!(self, Tech::MoultNymph | Tech::MoultChrysalid | Tech::MoultImago)
    }
}

macro_rules! techs {
    ($($id:ident { $name:expr, $desc:expr, $cost:expr, $time:expr, $at:ident, $age:expr,
        $needs:expr, $faction:expr, $key:expr, $fx:expr })*) => {
        pub const ALL_TECHS: [Tech; TECHS] = [$(Tech::$id),*];
        static TECH_DEFS: [TechDef; TECHS] = [$(TechDef {
            name: $name, desc: $desc, cost: $cost, time: secs($time), at: BuildingKind::$at,
            age: $age, needs: $needs, faction: $faction, key: $key, fx: $fx,
        }),*];
    };
}

use Fxn::*;
use Tech as T;
const ANY_BLD: u32 = BUILDING | WALL | TOWER | FORTRESS;

techs! {
    MoultNymph { "Lột xác: Thiếu Trùng", "Mở khóa quân đánh xa, Bọ Hổ, Lò Rèn, Tháp Gai và Tường Sỏi.",
        c(500, 0, 0, 0), 110, GreatMound, 0, None, None, 'A', &[Age(1)] }
    MoultChrysalid { "Lột xác: Nhộng", "Mở khóa Kỵ Sĩ Kẹp Kìm, Công thành, Pháp Sư, Tàng Thư Mùi và Tháp Đỉnh.",
        c(800, 0, 200, 0), 140, GreatMound, 1, Some(T::MoultNymph), None, 'A', &[Age(2)] }
    MoultImago { "Lột xác: Thành Trùng", "Mở khóa cấp tiến hóa cuối, Ve Sầu Công Thành và Đài Hổ Phách.",
        c(1000, 0, 800, 0), 170, GreatMound, 2, Some(T::MoultChrysalid), None, 'A', &[Age(3)] }

    HardenedCuticle { "Vỏ Cứng", "Kiến Thợ +15 máu, +1 giáp cận chiến, +1 giáp bắn.",
        c(0, 0, 50, 0), 25, GreatMound, 0, None, None, 'S', &[Hp(WORKER, 15), Armor(WORKER, 1, 1)] }
    LeafSledges { "Xe Trượt Lá", "Kiến Thợ mang thêm 3 tài nguyên và đi nhanh hơn 10%.",
        c(175, 50, 0, 0), 70, GreatMound, 1, None, None, 'D', &[Carry(3), SpeedPct(WORKER, 10)] }
    TrailHighways { "Đường Mùi Cao Tốc", "Kiến Thợ mang thêm 7 tài nguyên và đi nhanh hơn 10%.",
        c(300, 200, 0, 0), 55, GreatMound, 2, Some(T::LeafSledges), None, 'D', &[Carry(7), SpeedPct(WORKER, 10)] }
    KeenAntennae { "Râu Nhạy", "Công trình có tầm nhìn xa thêm 3 ô.",
        c(75, 0, 0, 0), 25, GreatMound, 0, None, None, 'F', &[Los(ANY_BLD, 3)] }

    SporeBeds { "Luống Bào Tử", "Vườn Nấm chứa thêm 75 Mật Hoa.",
        c(75, 75, 0, 0), 20, Nectary, 1, None, None, 'Q', &[Garden(75)] }
    RichCompost { "Phân Ủ Giàu Dưỡng", "Vườn Nấm chứa thêm 125 Mật Hoa.",
        c(125, 125, 0, 0), 40, Nectary, 2, Some(T::SporeBeds), None, 'Q', &[Garden(125)] }
    CropSymbiosis { "Cộng Sinh Nấm", "Vườn Nấm thêm 175 Mật Hoa và thu hoạch nhanh hơn 10%.",
        c(250, 250, 0, 0), 70, Nectary, 3, Some(T::RichCompost), None, 'Q', &[Garden(175), GatherPct(Res::Nectar, 10)] }

    SerratedShears { "Hàm Răng Cưa", "Thu thập Sợi Cỏ nhanh hơn 20%.",
        c(100, 50, 0, 0), 25, FibreYard, 1, None, None, 'Q', &[GatherPct(Res::Fibre, 20)] }
    SawEdgeShears { "Lưỡi Cưa Kép", "Thu thập Sợi Cỏ nhanh hơn 20%.",
        c(150, 100, 0, 0), 50, FibreYard, 2, Some(T::SerratedShears), None, 'Q', &[GatherPct(Res::Fibre, 20)] }
    TwinSaw { "Song Cưa", "Thu thập Sợi Cỏ nhanh hơn 12%.",
        c(300, 200, 0, 0), 90, FibreYard, 3, Some(T::SawEdgeShears), None, 'Q', &[GatherPct(Res::Fibre, 12)] }

    ResinTapping { "Khơi Nhựa", "Thu thập Nhựa Cây nhanh hơn 15%.",
        c(100, 75, 0, 0), 30, QuarryPress, 1, None, None, 'Q', &[GatherPct(Res::Resin, 15)] }
    AmberDraughts { "Chiết Nhựa Hổ Phách", "Thu thập Nhựa Cây nhanh hơn 15%.",
        c(200, 150, 0, 0), 70, QuarryPress, 2, Some(T::ResinTapping), None, 'Q', &[GatherPct(Res::Resin, 15)] }
    GritCleaving { "Tách Đá", "Thu thập Sỏi Thạch nhanh hơn 15%.",
        c(100, 75, 0, 0), 30, QuarryPress, 1, None, None, 'W', &[GatherPct(Res::Grit, 15)] }
    QuartzLevers { "Đòn Bẩy Thạch Anh", "Thu thập Sỏi Thạch nhanh hơn 15%.",
        c(200, 150, 0, 0), 70, QuarryPress, 2, Some(T::GritCleaving), None, 'W', &[GatherPct(Res::Grit, 15)] }

    MandibleGuard { "Vệ Binh Hàm Sắt", "Nâng Kiến Cắn thành Vệ Binh Hàm Sắt.",
        c(100, 0, 50, 0), 40, MandiblePit, 1, None, None, 'A', &[Line(UnitKind::Biter, 14, 3, 0, 0)] }
    DreadMandible { "Ác Hàm", "Nâng Vệ Binh Hàm Sắt thành Ác Hàm.",
        c(300, 0, 150, 0), 70, MandiblePit, 2, Some(T::MandibleGuard), None, 'A', &[Line(UnitKind::Biter, 14, 4, 1, 0)] }
    PincerWarden { "Kẹp Trấn Thủ", "Nâng Bọ Kẹp thành Kẹp Trấn Thủ.",
        c(215, 0, 90, 0), 50, MandiblePit, 2, None, None, 'S', &[Line(UnitKind::Pincer, 14, 1, 0, 0), Bonus(PINCER, BEETLE, 14)] }
    ForcedMarch { "Hành Quân Thần Tốc", "Bộ binh di chuyển nhanh hơn 10%.",
        c(100, 0, 40, 0), 40, MandiblePit, 2, None, None, 'D', &[SpeedPct(INFANTRY, 10)] }
    BreachDrill { "Mũi Khoan Phá Tường", "Bộ binh gây thêm +5 sát thương lên công trình.",
        c(150, 50, 0, 0), 30, MandiblePit, 2, None, None, 'F', &[Bonus(INFANTRY, BUILDING, 5)] }

    VitriolSpitter { "Kiến Axit Độc", "Nâng Kiến Phun Axit thành Kiến Axit Độc.",
        c(125, 0, 75, 0), 35, SpitterGallery, 2, None, None, 'A', &[Line(UnitKind::Spitter, 5, 1, 0, 0)] }
    CausticMarksman { "Xạ Thủ Ăn Mòn", "Nâng Kiến Axit Độc thành Xạ Thủ Ăn Mòn.",
        c(350, 0, 300, 0), 80, SpitterGallery, 3, Some(T::VitriolSpitter), None, 'A', &[Line(UnitKind::Spitter, 7, 2, 0, 1)] }
    ElderNasute { "Mối Keo Trưởng Lão", "Nâng Mối Phun Keo thành Mối Keo Trưởng Lão.",
        c(0, 230, 130, 0), 45, SpitterGallery, 2, None, None, 'S', &[Line(UnitKind::Nasute, 5, 1, 0, 1), Bonus(RANGED, RANGED, 1)] }
    PressedGlands { "Tuyến Nén Áp", "Quân đánh xa bắn nhanh hơn 12%.",
        c(150, 0, 125, 0), 45, SpitterGallery, 3, None, None, 'D', &[ReloadPct(RANGED, -12)] }

    SwiftCourser { "Bọ Hổ Thần Tốc", "Nâng Bọ Hổ thành Bọ Hổ Thần Tốc.",
        c(150, 0, 50, 0), 45, BeetleRun, 2, None, None, 'A', &[Line(UnitKind::Courser, 16, 2, 0, 0)] }
    StagChampion { "Quán Quân Kẹp Kìm", "Nâng Kỵ Sĩ Kẹp Kìm thành Quán Quân Kẹp Kìm.",
        c(300, 0, 300, 0), 90, BeetleRun, 3, None, None, 'S', &[Line(UnitKind::StagKnight, 25, 2, 0, 0)] }
    StagParagon { "Chí Tôn Kẹp Kìm", "Nâng Quán Quân Kẹp Kìm thành Chí Tôn Kẹp Kìm.",
        c(900, 0, 600, 0), 130, BeetleRun, 3, Some(T::StagChampion), None, 'S', &[Line(UnitKind::StagKnight, 35, 2, 0, 1)] }
    BroodVigour { "Sinh Lực Bọ Giáp", "Bọ cánh cứng +20 máu.",
        c(250, 0, 100, 0), 45, BeetleRun, 1, None, None, 'D', &[Hp(BEETLE, 20)] }
    TarsalGrip { "Móng Bám Chặt", "Bọ cánh cứng di chuyển nhanh hơn 10%.",
        c(250, 0, 100, 0), 45, BeetleRun, 2, None, None, 'F', &[SpeedPct(BEETLE, 10)] }

    ScaldingBombardier { "Bọ Pháo Bỏng Rát", "Nâng cấp Bọ Pháo Sôi mạnh hơn và bắn xa hơn.",
        c(400, 0, 300, 0), 70, SiegeHollow, 3, None, None, 'S', &[Line(UnitKind::Bombardier, 20, 18, 0, 1), Range(SIEGE, 1000)] }
    GreatRoller { "Đại Bọ Lăn", "Nâng Bọ Lăn Phân thành Đại Bọ Lăn.",
        c(300, 0, 200, 0), 60, SiegeHollow, 3, None, None, 'A', &[Line(UnitKind::Roller, 70, 1, 0, 10), Bonus(SIEGE, BUILDING, 25)] }

    HonedChitin { "Mài Sắc Kitin", "Bộ binh, bọ cánh cứng và ong +1 tấn công.",
        c(150, 0, 0, 0), 45, ChitinForge, 1, None, None, 'Q', &[Attack(INFANTRY | BEETLE | FLYING, 1)] }
    BarbedChitin { "Kitin Gai Ngược", "Bộ binh, bọ cánh cứng và ong +1 tấn công.",
        c(220, 0, 120, 0), 70, ChitinForge, 2, Some(T::HonedChitin), None, 'Q', &[Attack(INFANTRY | BEETLE | FLYING, 1)] }
    ObsidianEdge { "Lưỡi Hắc Diệu Thạch", "Bộ binh, bọ cánh cứng và ong +2 tấn công.",
        c(275, 0, 225, 0), 90, ChitinForge, 3, Some(T::BarbedChitin), None, 'Q', &[Attack(INFANTRY | BEETLE | FLYING, 2)] }
    LayeredCuticle { "Giáp Xếp Lớp", "Bộ binh và quân bay +1 giáp cận chiến, +1 giáp bắn.",
        c(100, 0, 0, 0), 40, ChitinForge, 1, None, None, 'W', &[Armor(INFANTRY | FLYING, 1, 1)] }
    ScleritePlates { "Phiến Kitin Cứng", "Bộ binh và quân bay +1 giáp cận chiến, +1 giáp bắn.",
        c(200, 0, 100, 0), 55, ChitinForge, 2, Some(T::LayeredCuticle), None, 'W', &[Armor(INFANTRY | FLYING, 1, 1)] }
    FullCarapace { "Giáp Toàn Thân", "Bộ binh và quân bay +1 giáp cận chiến, +2 giáp bắn.",
        c(300, 0, 150, 0), 70, ChitinForge, 3, Some(T::ScleritePlates), None, 'W', &[Armor(INFANTRY | FLYING, 1, 2)] }
    ElytraLacquer { "Sơn Mài Cánh Cứng", "Bọ cánh cứng +1 giáp cận chiến, +1 giáp bắn.",
        c(150, 0, 0, 0), 45, ChitinForge, 1, None, None, 'E', &[Armor(BEETLE, 1, 1)] }
    ElytraRibbing { "Gân Cánh Gia Cố", "Bọ cánh cứng +1 giáp cận chiến, +1 giáp bắn.",
        c(250, 0, 150, 0), 60, ChitinForge, 2, Some(T::ElytraLacquer), None, 'E', &[Armor(BEETLE, 1, 1)] }
    ElytraBulwark { "Thành Lũy Cánh Cứng", "Bọ cánh cứng +1 giáp cận chiến, +2 giáp bắn.",
        c(350, 0, 200, 0), 75, ChitinForge, 3, Some(T::ElytraRibbing), None, 'E', &[Armor(BEETLE, 1, 2)] }
    StrongAcid { "Axit Mạnh", "Quân đánh xa, tháp và đại ổ +1 sát thương, +1 tầm.",
        c(100, 0, 50, 0), 35, ChitinForge, 1, None, None, 'A', &[Attack(RANGED, 1), Range(RANGED, 1000), BldAttack(ANY_BLD, 1), BldRange(ANY_BLD, 1000)] }
    RefinedAcid { "Axit Tinh Luyện", "Quân đánh xa, tháp và đại ổ +1 sát thương, +1 tầm.",
        c(200, 0, 100, 0), 40, ChitinForge, 2, Some(T::StrongAcid), None, 'A', &[Attack(RANGED, 1), Range(RANGED, 1000), BldAttack(ANY_BLD, 1), BldRange(ANY_BLD, 1000)] }
    AquaVitriol { "Cường Toan", "Quân đánh xa, tháp và đại ổ +1 sát thương, +1 tầm.",
        c(300, 0, 200, 0), 50, ChitinForge, 3, Some(T::RefinedAcid), None, 'A', &[Attack(RANGED, 1), Range(RANGED, 1000), BldAttack(ANY_BLD, 1), BldRange(ANY_BLD, 1000)] }
    WaxCoat { "Áo Sáp", "Quân đánh xa +1 giáp cận chiến, +1 giáp bắn.",
        c(100, 0, 0, 0), 40, ChitinForge, 1, None, None, 'S', &[Armor(RANGED, 1, 1)] }
    SilkLining { "Lót Tơ", "Quân đánh xa +1 giáp cận chiến, +1 giáp bắn.",
        c(150, 0, 150, 0), 55, ChitinForge, 2, Some(T::WaxCoat), None, 'S', &[Armor(RANGED, 1, 1)] }
    SilkWeave { "Vải Tơ Dệt Dày", "Quân đánh xa +1 giáp cận chiến, +2 giáp bắn.",
        c(250, 0, 250, 0), 70, ChitinForge, 3, Some(T::SilkLining), None, 'S', &[Armor(RANGED, 1, 2)] }

    DeeperGlow { "Quầng Sáng Sâu", "Đom Đóm Pháp Sư mê hoặc xa thêm 3 ô.",
        c(0, 0, 200, 0), 50, GlowShrine, 2, None, None, 'A', &[GlowRange(3000)] }
    QuickLanterns { "Hồi Đèn Nhanh", "Đom Đóm Pháp Sư hồi năng lượng nhanh hơn 50%.",
        c(0, 0, 120, 0), 50, GlowShrine, 2, None, None, 'S', &[GlowRecharge(50)] }
    FerventLight { "Ánh Sáng Rực Cháy", "Đom Đóm Pháp Sư +15 máu và đi nhanh hơn 15%.",
        c(0, 0, 140, 0), 45, GlowShrine, 2, None, None, 'D', &[Hp(PRIEST, 15), SpeedPct(PRIEST, 15)] }

    LeadTheMark { "Bắn Đón Đầu", "Quân đánh xa, tháp và ổ tự tính toán hướng di chuyển mục tiêu.",
        c(0, 280, 170, 0), 55, ScentArchive, 2, None, None, 'Q', &[Ballistics] }
    PackedWalls { "Đầm Tường", "Công trình +15% độ bền, +1 giáp.",
        c(100, 0, 0, 120), 45, ScentArchive, 2, None, None, 'W', &[BldHpPct(ANY_BLD, 15), BldArmor(ANY_BLD, 1, 1)] }
    VaultedGalleries { "Hành Lang Vòm", "Công trình +15% độ bền, +1 giáp.",
        c(200, 0, 0, 220), 65, ScentArchive, 3, Some(T::PackedWalls), None, 'W', &[BldHpPct(ANY_BLD, 15), BldArmor(ANY_BLD, 1, 1)] }
    WardenTower { "Tháp Canh Giác", "Tăng máu và sát thương cho Tháp Gai.",
        c(100, 200, 0, 0), 35, ScentArchive, 2, None, None, 'E', &[BldHpPct(TOWER, 30), BldAttack(TOWER, 1)] }
    BastionTower { "Pháo Đài Gai", "Tăng mạnh máu, sát thương và bắn 2 mũi gai cùng lúc.",
        c(400, 350, 0, 0), 70, ScentArchive, 3, Some(T::WardenTower), None, 'E', &[BldHpPct(TOWER, 40), BldAttack(TOWER, 1), BldArrows(TOWER, 1)] }
    BoilingPoint { "Điểm Sôi", "Đơn vị công thành gây thêm +15 sát thương lên công trình.",
        c(0, 300, 200, 0), 60, ScentArchive, 3, None, None, 'R', &[Bonus(SIEGE, BUILDING, 15)] }

    LevySwarm { "Tổng Động Viên", "Hố Luyện Hàm, Hành Lang Phun và Đường Bọ Chạy tạo quân nhanh hơn 30%.",
        c(200, 0, 200, 0), 50, Spire, 2, None, None, 'S', &[TrainPct(BuildingKind::MandiblePit, -30), TrainPct(BuildingKind::SpitterGallery, -30), TrainPct(BuildingKind::BeetleRun, -30)] }
    EliteChampion { "Tinh Nhuệ Cổ Lão", "Đơn vị tinh nhuệ của bộ tộc tiến hóa lên cấp Cổ Lão.",
        c(700, 0, 500, 0), 75, Spire, 3, None, None, 'A', &[
            Line(UnitKind::BulletAnt, 20, 3, 1, 0), Line(UnitKind::Hercules, 90, 4, 1, 1),
            Line(UnitKind::Hornet, 16, 3, 1, 1), Line(UnitKind::OrchidMantis, 18, 4, 0, 1)] }

    Supercolony { "Siêu Quần Thể", "Bộ binh +8 máu. Hiệu ứng đau buốt kéo dài gấp đôi.",
        c(300, 0, 250, 0), 50, Spire, 2, None, Some(Faction::Formic), 'D', &[Hp(INFANTRY, 8), AgonyUp] }
    LivingRampart { "Thành Lũy Sống", "Bọ cánh cứng +20% máu.",
        c(400, 0, 300, 0), 55, Spire, 2, None, Some(Faction::Elytran), 'D', &[HpPct(BEETLE, 20)] }
    VenomCant { "Nọc Độc Mài Sắc", "Quân đánh xa và Ong Cướp +2 tấn công.",
        c(300, 0, 300, 0), 50, Spire, 2, None, Some(Faction::Vespine), 'D', &[Attack(RANGED | FLYING, 2)] }
    PatientBlade { "Nhát Chém Kiên Nhẫn", "Bọ Ngựa Hoa Lan đánh úp gây gấp 3 sát thương thay vì gấp đôi.",
        c(250, 0, 250, 0), 50, Spire, 2, None, Some(Faction::Mantid), 'D', &[AmbushUp] }
}

// ------------------------------------------------------------ map objects

#[derive(Copy, Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum NodeKind {
    /// Tall grass, clover, fern: the "trees".
    Stalk,
    Blossom,
    ResinBead,
    Pebble,
    Carcass,
    AmberHeart,
    /// Immovable landmarks: pinecone scales, bottle caps, twigs.
    Landmark,
}

impl NodeKind {
    pub fn res(self) -> Option<Res> {
        match self {
            NodeKind::Stalk => Some(Res::Fibre),
            NodeKind::Blossom | NodeKind::Carcass => Some(Res::Nectar),
            NodeKind::ResinBead => Some(Res::Resin),
            NodeKind::Pebble => Some(Res::Grit),
            NodeKind::AmberHeart | NodeKind::Landmark => None,
        }
    }
    pub fn blocks(self) -> bool {
        !matches!(self, NodeKind::Carcass | NodeKind::AmberHeart)
    }
    pub fn name(self) -> &'static str {
        match self {
            NodeKind::Stalk => "Cỏ cao",
            NodeKind::Blossom => "Hoa rụng",
            NodeKind::ResinBead => "Giọt nhựa",
            NodeKind::Pebble => "Sỏi thạch anh",
            NodeKind::Carcass => "Xác côn trùng",
            NodeKind::AmberHeart => "Trái Tim Hổ Phách",
            NodeKind::Landmark => "Địa vật",
        }
    }
}

/// Gather speed in thousandths of a resource per tick.
pub fn base_gather_rate(src: GatherSrc) -> i32 {
    let per_sec = match src {
        GatherSrc::Fibre => 440,
        GatherSrc::Blossom => 400,
        GatherSrc::Aphid => 420,
        GatherSrc::Carcass => 520,
        GatherSrc::Garden => 400,
        GatherSrc::Resin => 420,
        GatherSrc::Grit => 400,
    };
    per_sec / TICKS_PER_SEC as i32
}

#[derive(Copy, Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum GatherSrc {
    Fibre,
    Blossom,
    Aphid,
    Carcass,
    Garden,
    Resin,
    Grit,
}
impl GatherSrc {
    pub fn res(self) -> Res {
        match self {
            GatherSrc::Fibre => Res::Fibre,
            GatherSrc::Resin => Res::Resin,
            GatherSrc::Grit => Res::Grit,
            _ => Res::Nectar,
        }
    }
}

pub const BASE_CARRY: i32 = 10;
pub const GARDEN_NECTAR: i32 = 200;
pub const APHID_NECTAR: i32 = 100;
/// A resting aphid refills one nectar every this many ticks.
pub const APHID_REGROW: u32 = 24 * TICKS_PER_SEC;
pub const AGE_NAMES: [&str; 4] = ["Ấu Trùng", "Thiếu Trùng", "Nhộng", "Thành Trùng"];

pub fn can_afford(have: &[i32; 4], cost: &Cost) -> bool {
    (0..4).all(|i| have[i] >= cost[i])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tables_line_up() {
        for (i, k) in ALL_UNITS.iter().enumerate() {
            assert_eq!(*k as usize, i);
            assert!(!k.def().name.is_empty() && !k.def().desc.is_empty());
        }
        for (i, k) in ALL_BUILDINGS.iter().enumerate() {
            assert_eq!(*k as usize, i);
            assert!(!k.def().name.is_empty() && !k.def().desc.is_empty());
        }
        for (i, t) in ALL_TECHS.iter().enumerate() {
            assert_eq!(*t as usize, i);
            if let Some(n) = t.def().needs {
                assert!((n as usize) < i, "{:?} needs a later tech", t);
                assert!(n.def().age <= t.def().age);
            }
        }
    }

    #[test]
    fn hotkeys_do_not_clash() {
        // Units and techs share a building's command card. A tech chain may
        // reuse a key because only one link is on offer at a time.
        for b in ALL_BUILDINGS {
            for fac in FACTIONS {
                let mut seen: Vec<(char, String)> = Vec::new();
                for u in ALL_UNITS.iter().filter(|u| u.def().at == Some(b)) {
                    if u.is(class::UNIQUE) && fac.def().unique != *u {
                        continue;
                    }
                    seen.push((u.def().key, u.def().name.into()));
                }
                for t in ALL_TECHS.iter().filter(|t| t.def().at == b) {
                    if t.def().faction.is_some_and(|f| f != fac) || t.def().needs.is_some() {
                        continue;
                    }
                    seen.push((t.def().key, t.def().name.into()));
                }
                for i in 0..seen.len() {
                    for j in 0..i {
                        assert_ne!(seen[i].0, seen[j].0, "{b:?}: {} / {}", seen[i].1, seen[j].1);
                    }
                }
            }
        }
        for page in 0..2 {
            let mut keys: Vec<char> = ALL_BUILDINGS
                .iter()
                .filter(|b| b.def().page == page)
                .map(|b| b.def().key)
                .collect();
            keys.sort();
            let n = keys.len();
            keys.dedup();
            assert_eq!(n, keys.len(), "build page {page}");
        }
    }
}
