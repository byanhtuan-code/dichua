//! The table before the match: who sits where, and what will be played.

use crate::{Seat, SEATS};
use instar_sim::defs::{Faction, FACTIONS};
use instar_sim::player::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub enum SeatKind {
    Open,
    Closed,
    Human,
    Ai(Difficulty),
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct SeatInfo {
    pub kind: SeatKind,
    pub name: String,
    /// None draws lots when the match starts.
    pub faction: Option<Faction>,
    pub color: u8,
    pub team: u8,
    pub ready: bool,
    pub online: bool,
    /// Milliseconds there and back.
    pub ping: u16,
    /// Fingerprint of the player's secret, for coming back later.
    pub pass: u64,
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct Lobby {
    pub seats: Vec<SeatInfo>,
    pub host: Seat,
    pub map: MapKind,
    /// 0 picks one that suits the number of players.
    pub size: u16,
    /// Index into `START_LEVELS`.
    pub start: u8,
    pub start_age: u8,
    pub pop_cap: u16,
    pub standard_victory: bool,
    pub explored: bool,
    pub seed: u64,
    /// Game speed in tenths.
    pub speed: u8,
    pub started: bool,
}

pub const START_LEVELS: [[i32; 4]; 3] = [MatchConfig::START_LOW, MatchConfig::START_MED, MatchConfig::START_HIGH];

/// What a player may change about their own seat.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub enum SeatWish {
    Name(String),
    Faction(Option<Faction>),
    Color(u8),
    Team(u8),
    Ready(bool),
}

/// What only the host may change.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub enum LobbyEdit {
    Seat(Seat, SeatWish),
    Kind(Seat, SeatKind),
    Map(MapKind),
    Size(u16),
    Start(u8),
    StartAge(u8),
    PopCap(u16),
    Standard(bool),
    Explored(bool),
    Seed(u64),
    Speed(u8),
}

const AI_NAMES: [&str; 8] =
    ["Lão Ngực Sắt", "Nữ Hoàng Ong", "Bọ Vòi Voi", "Tiểu Thư Giáp", "Tu Sĩ Nhộng", "Đội Trưởng Kìm", "Bà Tổ Tơ", "Ấu Trùng Chín"];

pub fn clean(name: &str) -> String {
    let s: String = name.trim().chars().filter(|c| !c.is_control()).take(20).collect();
    if s.is_empty() { "Vô Danh".into() } else { s }
}

impl Lobby {
    pub fn new(host_name: &str, pass: u64, seed: u64) -> Lobby {
        let seats = (0..SEATS)
            .map(|i| SeatInfo {
                kind: if i < 2 { SeatKind::Open } else { SeatKind::Closed },
                name: String::new(),
                faction: None,
                color: i as u8,
                team: i as u8,
                ready: false,
                online: false,
                ping: 0,
                pass: 0,
            })
            .collect();
        let mut l = Lobby {
            seats,
            host: 0,
            map: MapKind::MeadowFloor,
            size: 0,
            start: 0,
            start_age: 0,
            pop_cap: 200,
            standard_victory: true,
            explored: false,
            seed,
            speed: 15,
            started: false,
        };
        l.sit(0, host_name, pass);
        l
    }

    /// The name, with a number if somebody else at the table has the same.
    fn unlike(&self, i: usize, name: &str) -> String {
        let name = clean(name);
        let used = |n: &str| self.seats.iter().enumerate().any(|(o, s)| o != i && s.name == n);
        if !used(&name) {
            return name;
        }
        let short: String = name.chars().take(18).collect();
        (2..).map(|k| format!("{} {k}", short.trim_end())).find(|n| !used(n)).unwrap()
    }

    pub(crate) fn sit(&mut self, i: usize, name: &str, pass: u64) {
        let name = self.unlike(i, name);
        let s = &mut self.seats[i];
        s.kind = SeatKind::Human;
        s.name = name;
        s.ready = false;
        s.online = true;
        s.pass = pass;
    }

    /// Seats that will take part, in order.
    pub fn taken(&self) -> Vec<usize> {
        (0..self.seats.len()).filter(|i| matches!(self.seats[*i].kind, SeatKind::Human | SeatKind::Ai(_))).collect()
    }
    fn free_color(&self, but: usize) -> u8 {
        (0..8).find(|c| !self.taken().iter().any(|i| *i != but && self.seats[*i].color == *c)).unwrap_or(0)
    }

    pub(crate) fn wish(&mut self, i: usize, w: SeatWish) {
        let taken = self.taken();
        if let SeatWish::Name(n) = &w {
            self.seats[i].name = self.unlike(i, n);
        }
        let s = &mut self.seats[i];
        match w {
            SeatWish::Name(_) => {}
            SeatWish::Faction(f) => s.faction = f,
            SeatWish::Team(t) => s.team = t.min(7),
            SeatWish::Ready(r) => s.ready = r,
            SeatWish::Color(c) => {
                let c = c % 8;
                // Taking someone's colour swaps with them.
                let old = s.color;
                if let Some(o) = taken.iter().copied().find(|o| *o != i && self.seats[*o].color == c) {
                    self.seats[o].color = old;
                }
                self.seats[i].color = c;
            }
        }
    }

    pub(crate) fn edit(&mut self, e: LobbyEdit) {
        match e {
            LobbyEdit::Seat(i, w) => {
                if (i as usize) < self.seats.len() {
                    self.wish(i as usize, w);
                }
            }
            LobbyEdit::Kind(i, k) => {
                let i = i as usize;
                if i >= self.seats.len() || i == self.host as usize || k == SeatKind::Human {
                    return;
                }
                let color = self.free_color(i);
                let s = &mut self.seats[i];
                s.kind = k;
                s.online = false;
                s.pass = 0;
                s.name = String::new();
                if let SeatKind::Ai(_) = k {
                    s.name = AI_NAMES[i % 8].into();
                    s.ready = true;
                    s.color = color;
                }
            }
            LobbyEdit::Map(m) => self.map = m,
            LobbyEdit::Size(s) => self.size = if s == 0 { 0 } else { s.clamp(72, 200) },
            LobbyEdit::Start(s) => self.start = s.min(2),
            LobbyEdit::StartAge(a) => self.start_age = a.min(3),
            LobbyEdit::PopCap(p) => self.pop_cap = p.clamp(50, 300),
            LobbyEdit::Standard(b) => self.standard_victory = b,
            LobbyEdit::Explored(b) => self.explored = b,
            LobbyEdit::Seed(s) => self.seed = s,
            LobbyEdit::Speed(s) => self.speed = s.clamp(5, 40),
        }
    }

    /// Two sides or more, everyone ready?
    pub fn can_start(&self) -> Result<(), String> {
        let t = self.taken();
        if t.len() < 2 {
            return Err("Cần ít nhất hai đàn để bắt đầu.".into());
        }
        if t.iter().all(|i| self.seats[*i].team == self.seats[t[0]].team) {
            return Err("Tất cả đang ở cùng một đội.".into());
        }
        if let Some(i) = t.iter().find(|i| self.seats[**i].kind == SeatKind::Human && **i != self.host as usize && !self.seats[**i].ready) {
            return Err(format!("{} chưa sẵn sàng.", self.seats[*i].name));
        }
        Ok(())
    }

    /// Close the ranks and fix the match. Afterwards seat = player number.
    pub(crate) fn settle(&mut self) -> MatchConfig {
        let host_pass = self.seats[self.host as usize].pass;
        self.seats.retain(|s| matches!(s.kind, SeatKind::Human | SeatKind::Ai(_)));
        self.host = self.seats.iter().position(|s| s.pass == host_pass && s.kind == SeatKind::Human).unwrap_or(0) as Seat;
        let mut lots = self.seed ^ 0x9E37_79B9_7F4A_7C15;
        for s in &mut self.seats {
            lots ^= lots << 13;
            lots ^= lots >> 7;
            lots ^= lots << 17;
            s.faction = Some(s.faction.unwrap_or(FACTIONS[(lots >> 24) as usize % FACTIONS.len()]));
        }
        self.started = true;
        self.config()
    }

    pub fn config(&self) -> MatchConfig {
        let players: Vec<PlayerSetup> = self
            .seats
            .iter()
            .filter(|s| matches!(s.kind, SeatKind::Human | SeatKind::Ai(_)))
            .map(|s| PlayerSetup {
                name: s.name.clone(),
                faction: s.faction.unwrap_or(Faction::Formic),
                color: s.color,
                team: s.team,
                control: match s.kind {
                    SeatKind::Ai(d) => Control::Ai(d),
                    _ => Control::Human,
                },
            })
            .collect();
        MatchConfig {
            seed: self.seed,
            map: self.map,
            size: if self.size == 0 { MatchConfig::size_for(players.len()) } else { self.size },
            players,
            start: START_LEVELS[self.start.min(2) as usize],
            start_age: self.start_age,
            pop_cap: self.pop_cap,
            standard_victory: self.standard_victory,
            explored: self.explored,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn equal_names_get_a_number() {
        let mut l = Lobby::new("Mossjaw", 1, 1);
        l.sit(1, "Mossjaw", 2);
        l.sit(2, " Mossjaw ", 3);
        let names = |l: &Lobby| l.seats[..3].iter().map(|s| s.name.clone()).collect::<Vec<_>>();
        assert_eq!(names(&l), ["Mossjaw", "Mossjaw 2", "Mossjaw 3"]);
        // Sitting down again on the own place changes nothing.
        l.sit(1, "Mossjaw", 2);
        l.wish(2, SeatWish::Name("Fernwing".into()));
        assert_eq!(names(&l), ["Mossjaw", "Mossjaw 2", "Fernwing"]);
        let long = "A name of twenty let";
        l.sit(0, long, 1);
        l.sit(1, long, 2);
        assert_eq!(names(&l)[..2], [long, "A name of twenty l 2"]);
    }
}
