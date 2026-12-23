//! One participant: host or guest. Pure state machine.

use crate::frame::{split, Joiner};
use crate::lobby::{clean, Lobby, LobbyEdit, SeatKind, SeatWish};
use crate::{rules, Link, Seat, CHECK_TURNS, TURN_MS};
use instar_sim::command::Command;
use instar_sim::player::MatchConfig;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, VecDeque};

const PROTOCOL: u16 = 1;
/// Turns kept for peers that fall behind or take over.
const KEEP: usize = 1200;
/// The host waits when someone is this many turns behind.
const FAR_BEHIND: u32 = 35;
/// Orders one player may give in one turn.
const MOST_ORDERS: usize = 60;
const PING_EVERY: f64 = 1500.0;
/// Silence after which a link counts as dead.
const SILENT: f64 = 9000.0;
/// How long a lost player keeps their seat before the computer takes it.
pub const GRACE: f64 = 12_000.0;
/// Patience with the others while settling on a new host.
const ELECT: f64 = 4000.0;
/// A line that spoke this recently is healthy.
const LIVELY: f64 = 2600.0;
/// Time allowed for knocking again before carrying on alone.
const REJOIN: f64 = 25_000.0;
/// A peer that holds everyone up this long is dropped.
const STUCK: f64 = 40_000.0;
const SNAP_PIECE: usize = 60_000;

type Orders = Vec<(u8, Command)>;

#[derive(Serialize, Deserialize, Debug)]
enum Msg {
    Hello { protocol: u16, rules: u64, name: String, secret: u64 },
    Welcome { seat: Seat },
    Refuse(String),
    Table(Lobby),
    Wish(SeatWish),
    Chat { from: Seat, team: bool, text: String },
    /// The match begins; the table says who is who.
    Start { table: Lobby, you: Seat },
    /// A returning player: rebuild from the snapshot that follows.
    Resume { table: Lobby, you: Seat },
    Built,
    Orders(Vec<Command>),
    Turn(u32, Orders),
    Got(u32),
    Hash(u32, u64),
    Snap { turn: u32, part: u16, of: u16, data: Vec<u8> },
    Ping(u32),
    Pong(u32),
    Peers(Vec<(Seat, u16, bool)>),
    Hold { on: bool, by: Seat },
    Waiting(Vec<Seat>),
    Spot { from: Seat, x: u16, y: u16 },
    /// Relayed by the host so that guests can connect to each other.
    Signal { peer: Seat, data: String },
    /// The host is gone from where we stand; this is the last turn we have.
    Orphan(u32),
    /// Answer to `Orphan` from someone who still hears the host well.
    HostFine,
    /// The next in line has taken over.
    Crown(Seat),
    Bye,
}

#[derive(Debug, Clone, PartialEq)]
pub enum NetEvent {
    /// The table changed.
    Table,
    Chat { from: Seat, team: bool, text: String },
    Refused(String),
    /// Build this world, then call `built`.
    Start(Box<MatchConfig>),
    /// Replace the world with this state, taken after the given turn.
    Snapshot { turn: u32, data: Vec<u8> },
    /// Call `give_snapshot` with the current state.
    NeedSnapshot,
    /// The states had drifted apart and this peer was corrected.
    Resynced(Seat),
    Left(Seat),
    Back(Seat),
    /// The computer now plays for this seat.
    Replaced(Seat),
    HostLost,
    NewHost(Seat),
    /// Only our own line to the host broke: knock again with the same name.
    Cut,
    Hold { on: bool, by: Seat },
    Spot { from: Seat, x: u16, y: u16 },
    Signal { peer: Seat, data: String },
}

/// What the other end of a new link is to us.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Via {
    /// We are joining and this is the host.
    Host,
    /// We are the host and this is someone new.
    Guest,
    /// A direct line between two guests.
    Mesh(Seat),
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Phase {
    /// Guest, no answer yet.
    Knocking,
    Table,
    /// Building the world.
    Building,
    Playing,
    /// The host is gone; settling who continues.
    Orphaned,
}

struct Peer {
    seat: Option<Seat>,
    join: Joiner,
    heard: f64,
    ping: u16,
    /// Last turn this peer reports to have executed.
    got: u32,
    built: bool,
    /// Turns are held back until this peer has its snapshot.
    snap_due: bool,
    orders: usize,
}

pub struct Net {
    pub lobby: Lobby,
    pub me: Seat,
    pub phase: Phase,
    host: bool,
    name: String,
    secret: u64,
    host_link: Option<Link>,
    peers: BTreeMap<Link, Peer>,
    out: Vec<(Link, Vec<u8>)>,
    events: Vec<NetEvent>,
    now: f64,
    // --- turns
    /// Last turn received (or, on the host, issued).
    turn: u32,
    log: VecDeque<(u32, Orders)>,
    ready: VecDeque<(u32, Orders)>,
    done: u32,
    pool: Orders,
    /// Our own orders that no turn has contained yet.
    pending: VecDeque<Command>,
    next_turn: f64,
    hashes: VecDeque<(u32, u64)>,
    held: Option<Seat>,
    waiting: Vec<Seat>,
    last_ping: f64,
    begun: f64,
    /// Hashes from guests who got there before us.
    claims: Vec<(Link, u32, u64)>,
    snap: Vec<u8>,
    /// Reports of a lost host that reached us before we noticed.
    early: Vec<(Seat, u32)>,
    // --- absences
    gone: BTreeMap<Seat, f64>,
    replaced: Vec<Seat>,
    slow_since: BTreeMap<Seat, f64>,
    orphan: Option<Orphan>,
    /// The host said goodbye, so there is no use in knocking again.
    parted: bool,
}

struct Orphan {
    /// The host left on purpose.
    parted: bool,
    since: f64,
    excluded: Vec<Seat>,
    /// Last turns reported by the others.
    votes: BTreeMap<Seat, u32>,
    asked: Option<Seat>,
    cut: bool,
}

fn print(secret: u64) -> u64 {
    // One-way enough that the table does not give away anyone's seat.
    let mut h = secret ^ 0xD6E8_FEB8_6659_FD93;
    for _ in 0..3 {
        h = (h ^ (h >> 32)).wrapping_mul(0xD6E8_FEB8_6659_FD93);
    }
    h ^ (h >> 32) | 1
}

impl Net {
    fn new(name: &str, secret: u64, seed: u64, host: bool, now: f64) -> Net {
        Net {
            lobby: Lobby::new(name, print(secret), seed),
            me: 0,
            phase: if host { Phase::Table } else { Phase::Knocking },
            host,
            name: clean(name),
            secret,
            host_link: None,
            peers: BTreeMap::new(),
            out: vec![],
            events: vec![],
            now,
            turn: 0,
            log: VecDeque::new(),
            ready: VecDeque::new(),
            done: 0,
            pool: vec![],
            pending: VecDeque::new(),
            next_turn: 0.0,
            hashes: VecDeque::new(),
            held: None,
            waiting: vec![],
            last_ping: now,
            begun: now,
            claims: vec![],
            snap: vec![],
            early: vec![],
            gone: BTreeMap::new(),
            replaced: vec![],
            slow_since: BTreeMap::new(),
            orphan: None,
            parted: false,
        }
    }
    pub fn host(name: &str, secret: u64, seed: u64, now: f64) -> Net {
        Net::new(name, secret, seed, true, now)
    }
    pub fn join(name: &str, secret: u64, now: f64) -> Net {
        Net::new(name, secret, 0, false, now)
    }

    // ------------------------------------------------------------ state

    pub fn is_host(&self) -> bool {
        self.host
    }
    pub fn held(&self) -> Option<Seat> {
        self.held
    }
    pub fn waiting(&self) -> &[Seat] {
        &self.waiting
    }
    /// Turns received but not yet played.
    pub fn buffered(&self) -> usize {
        self.ready.len()
    }
    pub fn last_done(&self) -> u32 {
        self.done
    }
    pub fn ping(&self) -> u16 {
        self.lobby.seats.get(self.me as usize).map_or(0, |s| s.ping)
    }
    pub fn take_out(&mut self) -> Vec<(Link, Vec<u8>)> {
        std::mem::take(&mut self.out)
    }
    pub fn take_events(&mut self) -> Vec<NetEvent> {
        std::mem::take(&mut self.events)
    }
    /// Guests this guest should hold a direct line to; the lower seat calls.
    pub fn mesh_wanted(&self) -> Vec<Seat> {
        if self.host || self.phase == Phase::Knocking {
            return vec![];
        }
        (0..self.lobby.seats.len() as Seat)
            .filter(|s| {
                let i = &self.lobby.seats[*s as usize];
                *s > self.me && *s != self.lobby.host && i.kind == SeatKind::Human && i.online && !self.linked(*s)
            })
            .collect()
    }
    fn linked(&self, s: Seat) -> bool {
        self.peers.values().any(|p| p.seat == Some(s))
    }

    // ------------------------------------------------------------ sending

    fn send(&mut self, l: Link, m: &Msg) {
        if let Ok(b) = postcard::to_stdvec(m) {
            self.out.extend(split(&b).into_iter().map(|p| (l, p)));
        }
    }
    fn guests(&self) -> Vec<Link> {
        self.peers.iter().filter(|(_, p)| p.seat.is_some()).map(|(l, _)| *l).collect()
    }
    fn all(&mut self, m: &Msg) {
        let Ok(b) = postcard::to_stdvec(m) else { return };
        let pieces = split(&b);
        for l in self.guests() {
            self.out.extend(pieces.iter().map(|p| (l, p.clone())));
        }
    }
    fn to_host(&mut self, m: &Msg) {
        if let Some(l) = self.host_link {
            self.send(l, m);
        }
    }
    fn link_of(&self, s: Seat) -> Option<Link> {
        self.peers.iter().find(|(_, p)| p.seat == Some(s)).map(|(l, _)| *l)
    }
    fn table(&mut self) {
        let m = Msg::Table(self.lobby.clone());
        self.all(&m);
        self.events.push(NetEvent::Table);
    }

    // ------------------------------------------------------------ links

    pub fn open(&mut self, l: Link, via: Via) {
        let seat = match via {
            Via::Host => Some(self.lobby.host),
            Via::Guest => None,
            Via::Mesh(s) => Some(s),
        };
        // A renewed line replaces the old one.
        if let (Via::Mesh(_), Some(old)) = (via, seat.and_then(|s| self.link_of(s))) {
            self.peers.remove(&old);
        }
        self.peers.insert(
            l,
            Peer { seat, join: Joiner::default(), heard: self.now, ping: 0, got: 0, built: false, snap_due: false, orders: 0 },
        );
        if via == Via::Host {
            self.host_link = Some(l);
            let hello = Msg::Hello { protocol: PROTOCOL, rules: rules(), name: self.name.clone(), secret: self.secret };
            self.send(l, &hello);
        }
    }

    pub fn close(&mut self, l: Link) {
        let Some(p) = self.peers.remove(&l) else { return };
        if self.host {
            if let Some(s) = p.seat {
                self.lost(s);
            }
        } else if self.host_link == Some(l) {
            self.host_link = None;
            self.orphaned();
        } else if let (Some(o), Some(s)) = (&mut self.orphan, p.seat) {
            o.votes.remove(&s);
        }
    }

    fn lost(&mut self, s: Seat) {
        if self.lobby.started {
            self.lobby.seats[s as usize].online = false;
            self.gone.insert(s, self.now);
        } else {
            let seat = &mut self.lobby.seats[s as usize];
            seat.kind = SeatKind::Open;
            seat.name.clear();
            (seat.online, seat.ready, seat.pass) = (false, false, 0);
        }
        self.events.push(NetEvent::Left(s));
        self.table();
    }

    pub fn recv(&mut self, l: Link, data: &[u8]) {
        let now = self.now;
        let Some(p) = self.peers.get_mut(&l) else { return };
        p.heard = now;
        let seat = p.seat;
        let msg = match p.join.feed(data) {
            Ok(Some(b)) => postcard::from_bytes::<Msg>(&b),
            Ok(None) => return,
            Err(()) => return,
        };
        let Ok(msg) = msg else { return };
        match msg {
            Msg::Ping(t) => return self.send(l, &Msg::Pong(t)),
            Msg::Pong(t) => {
                let ms = (now as u32).wrapping_sub(t).min(60_000) as u16;
                p.ping = if p.ping == 0 { ms } else { ((p.ping as u32 * 3 + ms as u32) / 4) as u16 };
                return;
            }
            _ => {}
        }
        if self.host {
            self.host_recv(l, seat, msg);
        } else {
            self.guest_recv(l, seat, msg);
        }
    }

    // ------------------------------------------------------------ host

    fn host_recv(&mut self, l: Link, seat: Option<Seat>, msg: Msg) {
        let Some(s) = seat else {
            if let Msg::Hello { protocol, rules: r, name, secret } = msg {
                self.greet(l, protocol, r, &name, secret);
            }
            return;
        };
        match msg {
            Msg::Wish(w) if !self.lobby.started => {
                self.lobby.wish(s as usize, w);
                self.table();
            }
            Msg::Chat { team, text, .. } => self.pass_chat(s, team, text),
            Msg::Built => {
                if let Some(p) = self.peers.get_mut(&l) {
                    p.built = true;
                }
            }
            Msg::Orders(list) => {
                let Some(p) = self.peers.get_mut(&l) else { return };
                for c in list {
                    if p.orders >= MOST_ORDERS || matches!(c, Command::HandOver { .. } | Command::TakeBack { .. }) {
                        continue;
                    }
                    p.orders += 1;
                    self.pool.push((s, c));
                }
            }
            Msg::Got(t) => {
                if let Some(p) = self.peers.get_mut(&l) {
                    p.got = p.got.max(t);
                }
            }
            Msg::Hash(t, h) => {
                if t > self.done {
                    if self.claims.len() < 64 {
                        self.claims.push((l, t, h));
                    }
                } else {
                    self.compare(l, t, h);
                }
            }
            Msg::Hold { on, .. } => self.set_hold(on, s),
            Msg::Spot { x, y, .. } => self.pass_spot(s, x, y),
            Msg::Signal { peer, data } => {
                if let Some(to) = self.link_of(peer) {
                    self.send(to, &Msg::Signal { peer: s, data });
                }
            }
            // A peer that had not yet noticed that we took over.
            Msg::Orphan(last) => self.catch_up(l, last),
            Msg::Bye => {
                self.peers.remove(&l);
                self.lost(s);
                // Left on purpose: no need to wait.
                if self.lobby.started {
                    self.gone.insert(s, self.now - GRACE);
                }
            }
            _ => {}
        }
    }

    fn compare(&mut self, l: Link, t: u32, h: u64) {
        if !self.hashes.iter().any(|(n, mine)| *n == t && *mine != h) {
            return;
        }
        // Drifted apart: hand over the truth.
        let Some(p) = self.peers.get_mut(&l) else { return };
        if !p.snap_due {
            p.snap_due = true;
            let seat = p.seat.unwrap_or(0);
            self.events.push(NetEvent::Resynced(seat));
            self.events.push(NetEvent::NeedSnapshot);
        }
    }

    fn greet(&mut self, l: Link, protocol: u16, r: u64, name: &str, secret: u64) {
        if protocol != PROTOCOL || r != rules() {
            return self.send(l, &Msg::Refuse("Phòng này đang chạy phiên bản trò chơi khác. Hãy tải lại trang rồi thử lại.".into()));
        }
        let pass = print(secret);
        if self.lobby.started {
            let known = self.lobby.seats.iter().position(|s| s.kind == SeatKind::Human && s.pass == pass);
            let Some(i) = known else {
                return self.send(l, &Msg::Refuse("Trận đấu này đã bắt đầu rồi.".into()));
            };
            let s = i as Seat;
            if let Some(old) = self.link_of(s) {
                self.peers.remove(&old);
            }
            self.lobby.seats[i].online = true;
            self.gone.remove(&s);
            if let Some(k) = self.replaced.iter().position(|x| *x == s) {
                self.replaced.remove(k);
                self.pool.push((self.me, Command::TakeBack { player: s }));
            }
            let turn = self.turn;
            if let Some(p) = self.peers.get_mut(&l) {
                (p.seat, p.built, p.snap_due, p.got) = (Some(s), true, true, turn);
            }
            self.send(l, &Msg::Resume { table: self.lobby.clone(), you: s });
            self.events.push(NetEvent::Back(s));
            self.events.push(NetEvent::NeedSnapshot);
            self.table();
            return;
        }
        // Same browser again (a reload): give back the old place.
        let free = self
            .lobby
            .seats
            .iter()
            .position(|s| s.pass == pass && s.kind == SeatKind::Human && pass != self.lobby.seats[self.me as usize].pass)
            .or_else(|| self.lobby.seats.iter().position(|s| s.kind == SeatKind::Open));
        let Some(i) = free else {
            return self.send(l, &Msg::Refuse("Phòng đã đủ người.".into()));
        };
        if let Some(old) = self.link_of(i as Seat) {
            self.peers.remove(&old);
        }
        self.lobby.sit(i, name, pass);
        if let Some(p) = self.peers.get_mut(&l) {
            p.seat = Some(i as Seat);
        }
        self.send(l, &Msg::Welcome { seat: i as Seat });
        self.table();
    }

    fn pass_chat(&mut self, from: Seat, team: bool, text: String) {
        let text: String = text.chars().filter(|c| !c.is_control()).take(200).collect();
        if text.trim().is_empty() {
            return;
        }
        let side = |n: &Net, s: Seat| n.lobby.seats.get(s as usize).map(|x| x.team);
        let to: Vec<Link> = self
            .peers
            .iter()
            .filter(|(_, p)| p.seat.is_some_and(|s| !team || side(self, s) == side(self, from)))
            .map(|(l, _)| *l)
            .collect();
        for l in to {
            self.send(l, &Msg::Chat { from, team, text: text.clone() });
        }
        if !team || side(self, from) == side(self, self.me) {
            self.events.push(NetEvent::Chat { from, team, text });
        }
    }
    fn pass_spot(&mut self, from: Seat, x: u16, y: u16) {
        let side = |n: &Net, s: Seat| n.lobby.seats.get(s as usize).map(|x| x.team);
        let to: Vec<Link> =
            self.peers.iter().filter(|(_, p)| p.seat.is_some_and(|s| side(self, s) == side(self, from))).map(|(l, _)| *l).collect();
        for l in to {
            self.send(l, &Msg::Spot { from, x, y });
        }
        if side(self, from) == side(self, self.me) {
            self.events.push(NetEvent::Spot { from, x, y });
        }
    }
    fn set_hold(&mut self, on: bool, by: Seat) {
        if self.held.is_some() == on || self.phase != Phase::Playing {
            return;
        }
        self.held = on.then_some(by);
        self.all(&Msg::Hold { on, by });
        self.events.push(NetEvent::Hold { on, by });
    }

    /// Host only: change the table.
    pub fn edit(&mut self, e: LobbyEdit) {
        if !self.host || self.lobby.started {
            return;
        }
        // Closing a seat shows its guest the door.
        if let LobbyEdit::Kind(s, k) = &e {
            if let (Some(l), true) = (self.link_of(*s), *k != SeatKind::Human) {
                self.send(l, &Msg::Refuse("Chủ phòng đã đóng ghế của bạn.".into()));
                self.peers.remove(&l);
            }
        }
        self.lobby.edit(e);
        self.table();
    }

    /// Host only: begin.
    pub fn start(&mut self) -> Result<(), String> {
        if !self.host || self.lobby.started {
            return Err("Chỉ chủ phòng mới bắt đầu được.".into());
        }
        self.lobby.can_start()?;
        // Seats close up, so remember who had which.
        let before: Vec<(Link, u64)> =
            self.peers.iter().filter_map(|(l, p)| p.seat.map(|s| (*l, self.lobby.seats[s as usize].pass))).collect();
        let cfg = self.lobby.settle();
        self.me = self.lobby.host;
        for (l, pass) in before {
            let i = self.lobby.seats.iter().position(|s| s.kind == SeatKind::Human && s.pass == pass);
            let Some(i) = i else { continue };
            if let Some(p) = self.peers.get_mut(&l) {
                (p.seat, p.built, p.got) = (Some(i as Seat), false, 0);
            }
            self.send(l, &Msg::Start { table: self.lobby.clone(), you: i as Seat });
        }
        self.reset_turns();
        self.phase = Phase::Building;
        self.begun = self.now;
        self.events.push(NetEvent::Start(Box::new(cfg)));
        Ok(())
    }

    fn reset_turns(&mut self) {
        self.turn = 0;
        self.done = 0;
        self.log.clear();
        self.ready.clear();
        self.pool.clear();
        self.pending.clear();
        self.hashes.clear();
        self.held = None;
        self.waiting.clear();
    }

    /// The world has been built.
    pub fn built(&mut self) {
        if self.host {
            self.phase = Phase::Playing;
            self.next_turn = self.now + 200.0;
            self.begun = self.now;
        } else {
            self.to_host(&Msg::Built);
            if self.phase == Phase::Building {
                self.phase = Phase::Playing;
            }
        }
    }

    fn remember(&mut self, n: u32, o: Orders) {
        self.log.push_back((n, o.clone()));
        if self.log.len() > KEEP {
            self.log.pop_front();
        }
        self.ready.push_back((n, o));
    }

    fn issue(&mut self) {
        self.turn += 1;
        let orders = std::mem::take(&mut self.pool);
        for p in self.peers.values_mut() {
            p.orders = 0;
        }
        let n = self.turn;
        let m = Msg::Turn(n, orders.clone());
        let to: Vec<Link> = self.peers.iter().filter(|(_, p)| p.seat.is_some() && !p.snap_due).map(|(l, _)| *l).collect();
        for l in to {
            self.send(l, &m);
        }
        self.remember(n, orders);
    }

    fn host_tick(&mut self) {
        if self.now - self.last_ping > PING_EVERY {
            self.last_ping = self.now;
            self.ping_all();
            let me = self.me as usize;
            for (s, ms) in self.peers.values().filter_map(|p| p.seat.map(|s| (s as usize, p.ping))).collect::<Vec<_>>() {
                self.lobby.seats[s].ping = ms;
            }
            if let Some(s) = self.lobby.seats.get_mut(me) {
                s.ping = 0;
            }
            let list = self.lobby.seats.iter().enumerate().map(|(i, s)| (i as Seat, s.ping, s.online)).collect();
            self.all(&Msg::Peers(list));
        }
        if self.phase != Phase::Playing {
            return;
        }
        // The computer takes over from those who stay away.
        let away: Vec<Seat> = self.gone.iter().filter(|(_, t)| self.now - **t >= GRACE).map(|(s, _)| *s).collect();
        for s in away {
            self.gone.remove(&s);
            self.replaced.push(s);
            self.pool.push((self.me, Command::HandOver { player: s }));
            self.events.push(NetEvent::Replaced(s));
        }
        // Wait for those still building, and for those far behind.
        let slow: Vec<Seat> = self
            .peers
            .values()
            .filter(|p| !p.snap_due && (!p.built || self.turn.saturating_sub(p.got) > FAR_BEHIND))
            .filter_map(|p| p.seat)
            .collect();
        self.slow_since.retain(|s, _| slow.contains(s));
        for s in &slow {
            let since = *self.slow_since.entry(*s).or_insert(self.now);
            if self.now - since > STUCK {
                if let Some(l) = self.link_of(*s) {
                    return self.close(l);
                }
            }
        }
        if slow != self.waiting {
            self.waiting = slow.clone();
            self.all(&Msg::Waiting(slow));
        }
        if self.held.is_some() || !self.waiting.is_empty() || self.ready.len() > 12 {
            self.next_turn = self.next_turn.max(self.now);
            return;
        }
        let step = TURN_MS * 10.0 / self.lobby.speed.max(1) as f64;
        if self.now - self.next_turn > 1500.0 {
            // After a stall, carry on rather than race.
            self.next_turn = self.now;
        }
        while self.now >= self.next_turn {
            self.next_turn += step;
            self.issue();
        }
    }

    /// Host: the state right after `last_done()`.
    pub fn give_snapshot(&mut self, data: &[u8]) {
        let turn = self.done;
        let to: Vec<Link> = self.peers.iter().filter(|(_, p)| p.snap_due).map(|(l, _)| *l).collect();
        let of = data.len().div_ceil(SNAP_PIECE) as u16;
        for l in to {
            for (i, c) in data.chunks(SNAP_PIECE).enumerate() {
                self.send(l, &Msg::Snap { turn, part: i as u16, of, data: c.to_vec() });
            }
            // Everything since, then live turns again.
            let later: Vec<(u32, Orders)> = self.log.iter().filter(|(n, _)| *n > turn).cloned().collect();
            for (n, o) in later {
                self.send(l, &Msg::Turn(n, o));
            }
            if let Some(p) = self.peers.get_mut(&l) {
                p.snap_due = false;
                p.got = turn;
            }
        }
    }

    // ------------------------------------------------------------ guest

    fn guest_recv(&mut self, l: Link, seat: Option<Seat>, msg: Msg) {
        let from_host = self.host_link == Some(l);
        match msg {
            Msg::Orphan(last) => {
                let Some(s) = seat else { return };
                if let Some(o) = &mut self.orphan {
                    // Pass on what they lack, so nobody waits for the slowest.
                    o.votes.insert(s, last);
                    let missing: Vec<(u32, Orders)> = self.log.iter().filter(|(n, _)| *n > last).cloned().collect();
                    missing.into_iter().for_each(|(n, o)| self.send(l, &Msg::Turn(n, o)));
                } else if self.lively() {
                    self.send(l, &Msg::HostFine);
                } else {
                    self.early.push((s, last));
                }
                return;
            }
            Msg::HostFine => {
                if let Some(o) = &mut self.orphan {
                    if !o.cut {
                        (o.cut, o.since) = (true, self.now);
                        self.events.push(NetEvent::Cut);
                    }
                }
                return;
            }
            Msg::Crown(host) => {
                if seat != Some(host) || (self.orphan.is_none() && self.lively()) {
                    return;
                }
                if let Some(old) = self.host_link.take() {
                    self.peers.remove(&old);
                }
                let old = self.lobby.host as usize;
                if let Some(x) = self.lobby.seats.get_mut(old) {
                    x.online = false;
                }
                self.host_link = Some(l);
                self.lobby.host = host;
                self.phase = Phase::Playing;
                self.orphan = None;
                self.early.clear();
                self.held = None;
                let last = self.turn;
                self.send(l, &Msg::Orphan(last));
                // Orders that died with the old host go to the new one.
                let again: Vec<Command> = self.pending.iter().cloned().collect();
                if !again.is_empty() {
                    self.send(l, &Msg::Orders(again));
                }
                self.events.push(NetEvent::NewHost(host));
                return;
            }
            Msg::Turn(n, o) if !from_host && self.phase == Phase::Orphaned => {
                // Missing turns from a better informed peer.
                self.take_turn_in(n, o);
                return;
            }
            Msg::Bye if !from_host => {
                self.close(l);
                return;
            }
            _ => {}
        }
        if !from_host {
            return;
        }
        match msg {
            Msg::Welcome { seat } => {
                self.me = seat;
                self.phase = Phase::Table;
            }
            Msg::Refuse(why) => {
                self.events.push(NetEvent::Refused(why));
                self.peers.remove(&l);
                self.host_link = None;
            }
            Msg::Table(t) => {
                if t.seats.len() > 8 || t.host as usize >= t.seats.len() {
                    return;
                }
                self.lobby = t;
                if let Some(p) = self.peers.get_mut(&l) {
                    p.seat = Some(self.lobby.host);
                }
                self.events.push(NetEvent::Table);
            }
            Msg::Chat { from, team, text } => self.events.push(NetEvent::Chat { from, team, text }),
            Msg::Start { table, you } => {
                // Direct lines follow their owners to the new seat numbers.
                let old = std::mem::replace(&mut self.lobby, table);
                self.me = you;
                for (k, p) in self.peers.iter_mut() {
                    let pass = p.seat.and_then(|s| old.seats.get(s as usize)).map(|s| s.pass);
                    p.seat = if *k == l {
                        Some(self.lobby.host)
                    } else {
                        self.lobby.seats.iter().position(|s| Some(s.pass) == pass && s.pass != 0).map(|i| i as Seat)
                    };
                }
                self.reset_turns();
                self.phase = Phase::Building;
                self.events.push(NetEvent::Start(Box::new(self.lobby.config())));
            }
            Msg::Resume { table, you } => {
                self.lobby = table;
                self.me = you;
                if let Some(p) = self.peers.get_mut(&l) {
                    p.seat = Some(self.lobby.host);
                }
                self.reset_turns();
                self.phase = Phase::Building;
            }
            Msg::Turn(n, o) => self.take_turn_in(n, o),
            Msg::Snap { turn, part, of, data } => {
                if part == 0 {
                    self.snap.clear();
                }
                self.snap.extend_from_slice(&data);
                if part + 1 == of {
                    let data = std::mem::take(&mut self.snap);
                    self.ready.retain(|(n, _)| *n > turn);
                    self.log.retain(|(n, _)| *n > turn);
                    self.done = turn;
                    self.turn = self.ready.back().map_or(turn, |r| r.0);
                    self.phase = Phase::Playing;
                    self.events.push(NetEvent::Snapshot { turn, data });
                }
            }
            Msg::Peers(list) => {
                for (s, ping, online) in list {
                    if let Some(x) = self.lobby.seats.get_mut(s as usize) {
                        (x.ping, x.online) = (ping, online);
                    }
                }
            }
            Msg::Hold { on, by } => {
                self.held = on.then_some(by);
                self.events.push(NetEvent::Hold { on, by });
            }
            Msg::Waiting(w) => self.waiting = w,
            Msg::Spot { from, x, y } => self.events.push(NetEvent::Spot { from, x, y }),
            Msg::Signal { peer, data } => self.events.push(NetEvent::Signal { peer, data }),
            Msg::Bye => {
                self.parted = true;
                self.close(l);
            }
            _ => {}
        }
    }

    fn take_turn_in(&mut self, n: u32, o: Orders) {
        if n != self.turn + 1 {
            return;
        }
        self.turn = n;
        for (_, c) in o.iter().filter(|(s, _)| *s == self.me) {
            if let Some(i) = self.pending.iter().position(|p| p == c) {
                self.pending.drain(..=i);
            }
        }
        self.remember(n, o);
    }

    // ------------------------------------------------------------ succession

    /// Have we heard from the host just now?
    fn lively(&self) -> bool {
        self.host_link.and_then(|l| self.peers.get(&l)).is_some_and(|p| self.now - p.heard < LIVELY)
    }

    fn orphaned(&mut self) {
        match self.phase {
            Phase::Playing | Phase::Building if self.lobby.started => {}
            Phase::Orphaned => return,
            _ => {
                self.events.push(NetEvent::Refused("Chủ phòng đã rời đi.".into()));
                return;
            }
        }
        let old = self.lobby.host;
        self.waiting.clear();
        self.phase = Phase::Orphaned;
        let votes = std::mem::take(&mut self.early).into_iter().collect();
        self.orphan = Some(Orphan { parted: std::mem::take(&mut self.parted), since: self.now, excluded: vec![old], votes, asked: None, cut: false });
        self.events.push(NetEvent::HostLost);
        // Tell everyone we can still reach how far we got.
        let last = self.turn;
        for l in self.guests() {
            self.send(l, &Msg::Orphan(last));
        }
    }

    /// Players still at the table, apart from hosts that failed us.
    fn heirs(&self, linked: bool) -> Vec<Seat> {
        let Some(o) = &self.orphan else { return vec![] };
        (0..self.lobby.seats.len() as Seat)
            .filter(|s| {
                let i = &self.lobby.seats[*s as usize];
                i.kind == SeatKind::Human && i.online && !o.excluded.contains(s) && (*s == self.me || !linked || self.linked(*s))
            })
            .collect()
    }

    fn orphan_tick(&mut self) {
        let heirs = self.heirs(true);
        let known = self.heirs(false).len();
        let me = self.me;
        let Some(o) = &mut self.orphan else { return };
        let waited = self.now - o.since;
        if o.cut {
            // The page is knocking again; give that a chance.
            if waited > REJOIN {
                self.crown(vec![]);
            }
            return;
        }
        if heirs.len() == 1 && (known > 1 || !o.parted) {
            // Others may play on, but we have no line to any of them.
            (o.cut, o.since) = (true, self.now);
            self.events.push(NetEvent::Cut);
            return;
        }
        let first = heirs.first().copied().unwrap_or(me);
        if first != me {
            if waited > ELECT * 2.0 {
                o.excluded.push(first);
                o.since = self.now;
            }
            return;
        }
        let others: Vec<Seat> = heirs.into_iter().filter(|s| *s != me).collect();
        if !others.iter().all(|s| o.votes.contains_key(s)) && waited < ELECT {
            return;
        }
        // Whoever has more than us is already sending it.
        let best = o.votes.values().copied().max().unwrap_or(0);
        if best > self.turn && waited < ELECT * 1.4 {
            let from = o.votes.iter().find(|(_, t)| **t == best).map(|(s, _)| *s);
            if o.asked != from {
                o.asked = from;
                let last = self.turn;
                if let Some(l) = from.and_then(|s| self.link_of(s)) {
                    self.send(l, &Msg::Orphan(last));
                }
            }
            return;
        }
        self.crown(others);
    }

    /// Knocking again was no use: play on alone.
    pub fn give_up(&mut self) {
        if self.orphan.as_ref().is_some_and(|o| o.cut) {
            self.crown(vec![]);
        }
    }

    fn crown(&mut self, others: Vec<Seat>) {
        self.orphan = None;
        self.host = true;
        self.host_link = None;
        self.lobby.host = self.me;
        self.phase = Phase::Playing;
        self.held = None;
        self.next_turn = self.now + 150.0;
        self.begun = self.now;
        self.pool = self.pending.drain(..).map(|c| (self.me, c)).collect();
        for s in 0..self.lobby.seats.len() as Seat {
            let seat = &mut self.lobby.seats[s as usize];
            if seat.kind == SeatKind::Human && s != self.me && !others.contains(&s) {
                seat.online = false;
                if !self.replaced.contains(&s) {
                    self.gone.entry(s).or_insert(self.now);
                }
            }
        }
        // Lines to people who are not coming along are of no use.
        self.peers.retain(|_, p| p.seat.is_some_and(|s| others.contains(&s)));
        let (host, turn) = (self.me, self.turn);
        for p in self.peers.values_mut() {
            // They answer with their last turn and are brought up to date.
            (p.built, p.got) = (true, turn);
        }
        self.all(&Msg::Crown(host));
        self.events.push(NetEvent::NewHost(host));
        self.table();
    }

    /// Send a peer every turn after `last`, or a snapshot if that is too old.
    fn catch_up(&mut self, l: Link, last: u32) {
        let first = self.log.front().map_or(self.turn + 1, |x| x.0);
        if let Some(p) = self.peers.get_mut(&l) {
            p.got = last;
            p.built = true;
            if last + 1 < first {
                p.snap_due = true;
                self.events.push(NetEvent::NeedSnapshot);
                return;
            }
        }
        let missing: Vec<(u32, Orders)> = self.log.iter().filter(|(n, _)| *n > last).cloned().collect();
        for (n, o) in missing {
            self.send(l, &Msg::Turn(n, o));
        }
    }

    // ------------------------------------------------------------ everyone

    fn ping_all(&mut self) {
        let t = self.now as u32;
        for l in self.peers.keys().copied().collect::<Vec<_>>() {
            self.send(l, &Msg::Ping(t));
        }
    }

    /// Call often, at least every 50 ms while playing.
    pub fn tick(&mut self, now: f64) {
        self.now = now;
        let dead: Vec<Link> = self.peers.iter().filter(|(_, p)| now - p.heard > SILENT).map(|(l, _)| *l).collect();
        dead.into_iter().for_each(|l| self.close(l));
        if self.host {
            self.host_tick();
        } else {
            if now - self.last_ping > PING_EVERY {
                self.last_ping = now;
                self.ping_all();
            }
            if self.phase == Phase::Orphaned {
                self.orphan_tick();
            }
        }
    }

    pub fn wish(&mut self, w: SeatWish) {
        if self.host {
            self.edit(LobbyEdit::Seat(self.me, w));
        } else {
            self.to_host(&Msg::Wish(w));
        }
    }
    pub fn chat(&mut self, team: bool, text: &str) {
        if self.host {
            self.pass_chat(self.me, team, text.to_string());
        } else {
            self.to_host(&Msg::Chat { from: self.me, team, text: text.to_string() });
        }
    }
    pub fn spot(&mut self, x: u16, y: u16) {
        if self.host {
            self.pass_spot(self.me, x, y);
        } else {
            self.to_host(&Msg::Spot { from: self.me, x, y });
        }
    }
    pub fn hold(&mut self, on: bool) {
        if self.host {
            self.set_hold(on, self.me);
        } else {
            self.to_host(&Msg::Hold { on, by: self.me });
        }
    }
    pub fn signal(&mut self, peer: Seat, data: String) {
        if self.host {
            return;
        }
        self.to_host(&Msg::Signal { peer, data });
    }
    /// Leave politely.
    pub fn bye(&mut self) {
        for l in self.peers.keys().copied().collect::<Vec<_>>() {
            self.send(l, &Msg::Bye);
        }
    }

    pub fn orders(&mut self, list: Vec<Command>) {
        if list.is_empty() {
            return;
        }
        if self.host {
            self.pool.extend(list.into_iter().map(|c| (self.me, c)));
            return;
        }
        self.pending.extend(list.iter().cloned());
        if self.phase == Phase::Playing {
            self.to_host(&Msg::Orders(list));
        }
    }

    /// The next turn to play, if it has arrived.
    pub fn next_turn(&mut self) -> Option<Orders> {
        if !matches!(self.phase, Phase::Playing | Phase::Orphaned) {
            return None;
        }
        let (n, o) = self.ready.pop_front()?;
        self.done = n;
        if !self.host && n % 5 == 0 {
            self.to_host(&Msg::Got(n));
        }
        Some(o)
    }
    /// Whether the state after the turn just played should be hashed.
    pub fn check_due(&self) -> bool {
        self.done > 0 && self.done.is_multiple_of(CHECK_TURNS)
    }
    pub fn report(&mut self, hash: u64) {
        if self.host {
            let turn = self.done;
            self.hashes.push_back((turn, hash));
            if self.hashes.len() > 12 {
                self.hashes.pop_front();
            }
            let (due, later) = std::mem::take(&mut self.claims).into_iter().partition(|c| c.1 <= turn);
            self.claims = later;
            due.into_iter().for_each(|(l, t, h): (Link, u32, u64)| self.compare(l, t, h));
        } else {
            let turn = self.done;
            self.to_host(&Msg::Hash(turn, hash));
        }
    }
}
