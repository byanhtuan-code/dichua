//! Whole matches over a simulated network with delay, jitter and accidents.

use instar_net::*;
use instar_sim::command::{Command, Formation};
use instar_sim::defs::*;
use instar_sim::fx::{Fx, V2};
use instar_sim::player::*;
use instar_sim::world::World;
use std::collections::BTreeMap;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: u64) -> u64 {
        (self.next() >> 16) % n
    }
}

struct Peer {
    net: Net,
    world: Option<World>,
    log: Vec<NetEvent>,
    alive: bool,
    /// Hash after every checked turn.
    trace: BTreeMap<u32, u64>,
    gives_orders: bool,
    stalled: bool,
}

struct Sim {
    now: f64,
    rng: Rng,
    peers: Vec<Peer>,
    /// (arrival, order, from, to, bytes)
    wire: Vec<(f64, u64, usize, usize, Vec<u8>)>,
    seq: u64,
    last: BTreeMap<(usize, usize), f64>,
    lines: BTreeMap<(usize, usize), bool>,
    delay: f64,
}

/// Link ids: each peer calls the line to peer k "k + 1".
impl Sim {
    fn new(seed: u64, delay: f64) -> Sim {
        Sim { now: 0.0, rng: Rng(seed | 1), peers: vec![], wire: vec![], seq: 0, last: BTreeMap::new(), lines: BTreeMap::new(), delay }
    }
    fn add(&mut self, net: Net) -> usize {
        self.peers.push(Peer { net, world: None, log: vec![], alive: true, trace: BTreeMap::new(), gives_orders: true, stalled: false });
        self.peers.len() - 1
    }
    fn connect(&mut self, guest: usize, host: usize) {
        self.lines.insert((guest, host), true);
        self.lines.insert((host, guest), true);
        self.wire.retain(|w| !((w.2 == guest && w.3 == host) || (w.2 == host && w.3 == guest)));
        self.peers[host].net.open(guest as u32 + 1, Via::Guest);
        self.peers[guest].net.open(host as u32 + 1, Via::Host);
    }
    fn mesh(&mut self, a: usize, b: usize) {
        let (sa, sb) = (self.peers[a].net.me, self.peers[b].net.me);
        self.lines.insert((a, b), true);
        self.lines.insert((b, a), true);
        self.peers[a].net.open(b as u32 + 1, Via::Mesh(sb));
        self.peers[b].net.open(a as u32 + 1, Via::Mesh(sa));
    }
    /// Cut a line. Both ends notice, unless `silent`.
    fn cut(&mut self, a: usize, b: usize, silent: bool) {
        self.lines.remove(&(a, b));
        self.lines.remove(&(b, a));
        if !silent {
            self.peers[a].net.close(b as u32 + 1);
            self.peers[b].net.close(a as u32 + 1);
        }
    }
    fn kill(&mut self, a: usize, silent: bool) {
        self.peers[a].alive = false;
        for b in 0..self.peers.len() {
            if self.lines.contains_key(&(a, b)) {
                self.lines.remove(&(a, b));
                self.lines.remove(&(b, a));
                if !silent {
                    self.peers[b].net.close(a as u32 + 1);
                }
            }
        }
    }

    fn run(&mut self, seconds: f64) {
        let end = self.now + seconds * 1000.0;
        while self.now < end {
            self.now += 10.0;
            // Deliver.
            self.wire.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            while self.wire.first().is_some_and(|w| w.0 <= self.now) {
                let (_, _, from, to, data) = self.wire.remove(0);
                if self.peers[to].alive && self.lines.contains_key(&(from, to)) {
                    self.peers[to].net.recv(from as u32 + 1, &data);
                }
            }
            for i in 0..self.peers.len() {
                if !self.peers[i].alive {
                    continue;
                }
                self.step(i);
                for (l, data) in self.peers[i].net.take_out() {
                    let to = l as usize - 1;
                    if !self.lines.contains_key(&(i, to)) {
                        continue;
                    }
                    let jitter = self.rng.below(1 + self.delay as u64 / 2) as f64;
                    let at = (self.now + self.delay + jitter).max(self.last.get(&(i, to)).copied().unwrap_or(0.0));
                    self.last.insert((i, to), at);
                    self.seq += 1;
                    self.wire.push((at, self.seq, i, to, data));
                }
            }
        }
    }

    fn step(&mut self, i: usize) {
        let now = self.now;
        let p = &mut self.peers[i];
        p.net.tick(now);
        loop {
            let events = p.net.take_events();
            if events.is_empty() {
                break;
            }
            for e in events {
                match &e {
                    NetEvent::Start(cfg) => {
                        p.world = Some(World::new((**cfg).clone()));
                        p.net.built();
                    }
                    NetEvent::Snapshot { data, .. } => p.world = Some(World::load(data).expect("snapshot loads")),
                    NetEvent::NeedSnapshot => {
                        let data = p.world.as_ref().unwrap().save();
                        p.net.give_snapshot(&data);
                    }
                    _ => {}
                }
                p.log.push(e);
            }
        }
        let Some(w) = &mut p.world else { return };
        while !p.stalled {
            let Some(orders) = p.net.next_turn() else { break };
            w.step(&orders);
            w.step(&[]);
            if p.net.check_due() {
                let h = w.hash();
                p.trace.insert(p.net.last_done(), h);
                p.net.report(h);
            }
        }
        if p.gives_orders && self.rng.below(25) == 0 {
            let me = p.net.me;
            let units: Vec<_> = w.owned(me).map(|u| u.id).collect();
            if units.is_empty() {
                return;
            }
            let some: Vec<_> = units.into_iter().filter(|_| self.rng.below(3) == 0).collect();
            let to = V2::new(Fx::int(self.rng.below(90) as i32 + 2), Fx::int(self.rng.below(90) as i32 + 2));
            let mut list = vec![Command::Move { units: some, to, form: Formation::Line, attack: self.rng.below(2) == 0, queue: false }];
            if let Some(b) = w.owned_blds(me).find(|b| b.kind == BuildingKind::GreatMound).map(|b| b.id) {
                list.push(Command::Train { building: b, unit: UnitKind::Forager, count: 1 });
            }
            p.net.orders(list);
        }
    }

    fn table(&mut self, guests: usize, ais: usize) {
        for g in 1..=guests {
            if g + ais >= 2 {
                self.peers[0].net.edit(LobbyEdit::Kind(g as u8, SeatKind::Open));
            }
        }
        // One after the other, so that seat and index agree.
        for g in 1..=guests {
            self.connect(g, 0);
            self.run(0.6);
        }
        for a in 0..ais {
            self.peers[0].net.edit(LobbyEdit::Kind((guests + 1 + a) as u8, SeatKind::Ai(Difficulty::Standard)));
        }
        for g in 1..=guests {
            self.peers[g].net.wish(SeatWish::Ready(true));
        }
        self.run(1.0);
        self.peers[0].net.start().unwrap();
        self.run(1.5);
    }

    /// Every living peer agrees wherever their traces overlap.
    fn agree(&self, who: &[usize], after: u32) -> usize {
        let mut n = 0;
        for t in self.peers[who[0]].trace.keys().filter(|t| **t > after) {
            let h = self.peers[who[0]].trace[t];
            for i in &who[1..] {
                if let Some(o) = self.peers[*i].trace.get(t) {
                    assert_eq!(*o, h, "peer {i} differs at turn {t}");
                    n += 1;
                }
            }
        }
        n
    }
    fn saw(&self, i: usize, f: impl Fn(&NetEvent) -> bool) -> bool {
        self.peers[i].log.iter().any(f)
    }
}

fn four(seed: u64, delay: f64) -> Sim {
    let mut s = Sim::new(seed, delay);
    s.add(Net::host("Ada", 11, seed, 0.0));
    s.add(Net::join("Bo", 22, 0.0));
    s.add(Net::join("Cy", 33, 0.0));
    s
}

#[test]
fn three_humans_and_a_computer_stay_in_step() {
    let mut s = four(5, 90.0);
    s.table(2, 1);
    s.run(60.0);
    let done: Vec<u32> = s.peers.iter().map(|p| p.net.last_done()).collect();
    // Speed 1.5: fifteen turns a second.
    assert!(done.iter().all(|d| *d > 800 && *d < 960), "{done:?}");
    assert!(s.agree(&[0, 1, 2], 0) >= 30);
    assert!(!s.saw(0, |e| matches!(e, NetEvent::Resynced(_))));
    let w = s.peers[1].world.as_ref().unwrap();
    assert_eq!(w.players.len(), 4);
    assert!((0..3).all(|p| w.owned(p).count() > 3), "orders from every player had an effect");
    assert!(s.peers[2].net.ping() > 150);
}

#[test]
fn a_drifted_peer_is_put_right() {
    let mut s = four(8, 40.0);
    s.table(2, 0);
    s.run(10.0);
    s.peers[2].world.as_mut().unwrap().players[0].res[0] += 5;
    s.run(12.0);
    assert!(s.saw(0, |e| *e == NetEvent::Resynced(2)));
    let from = s.peers[2].net.last_done();
    s.run(15.0);
    assert!(s.agree(&[0, 1, 2], from) >= 6);
}

#[test]
fn leaving_and_coming_back() {
    let mut s = four(21, 60.0);
    s.table(2, 0);
    s.run(8.0);
    s.cut(0, 1, false);
    s.peers[1].alive = false;
    s.run(16.0);
    assert!(s.saw(0, |e| *e == NetEvent::Replaced(1)));
    assert!(matches!(s.peers[2].world.as_ref().unwrap().players[1].control, Control::Ai(_)));
    // The same person opens the page again.
    s.peers[1] = Peer { net: Net::join("Bo", 22, s.now), world: None, log: vec![], alive: true, trace: BTreeMap::new(), gives_orders: true, stalled: false };
    s.connect(1, 0);
    s.run(20.0);
    assert!(s.saw(0, |e| *e == NetEvent::Back(1)));
    assert_eq!(s.peers[0].world.as_ref().unwrap().players[1].control, Control::Human);
    assert!(s.agree(&[0, 1, 2], 0) >= 6);
    assert!(!s.peers[1].trace.is_empty());
    // A stranger may not take part any more.
    s.add(Net::join("Eve", 99, s.now));
    s.connect(3, 0);
    s.run(1.0);
    assert!(s.saw(3, |e| matches!(e, NetEvent::Refused(_))));
}

fn host_dies(silent: bool) {
    let mut s = four(33, 70.0);
    s.table(2, 1);
    s.mesh(1, 2);
    s.run(10.0);
    s.kill(0, silent);
    let at = s.peers[1].net.last_done();
    s.run(40.0);
    assert!(s.peers[1].net.is_host(), "the lowest seat takes over");
    assert!(!s.peers[2].net.is_host());
    assert!(s.saw(2, |e| *e == NetEvent::NewHost(1)));
    assert!(s.peers[2].net.last_done() > at + 200, "play goes on");
    assert!(s.agree(&[1, 2], 0) >= 4);
    assert!(matches!(s.peers[2].world.as_ref().unwrap().players[0].control, Control::Ai(_)));
    assert!(!s.saw(1, |e| matches!(e, NetEvent::Resynced(_))), "no turn was lost on the way");
}
#[test]
fn another_peer_continues_when_the_host_quits() {
    host_dies(false);
}
#[test]
fn another_peer_continues_when_the_host_goes_dark() {
    host_dies(true);
}

#[test]
fn the_better_informed_peer_shares_what_it_has() {
    let mut s = four(44, 50.0);
    s.table(2, 0);
    s.mesh(1, 2);
    s.run(6.0);
    // Peer 1 stops hearing the host a moment before peer 2 does.
    s.lines.remove(&(0, 1));
    s.run(0.8);
    s.kill(0, true);
    s.lines.insert((1, 2), true);
    s.peers[2].net.close(1);
    s.peers[1].net.close(1);
    assert!(s.peers[2].net.last_done() > s.peers[1].net.last_done());
    s.run(20.0);
    assert!(s.peers[1].net.is_host());
    assert!(s.agree(&[1, 2], 0) >= 4);
}

#[test]
fn one_broken_line_does_not_split_the_match() {
    let mut s = four(55, 50.0);
    s.table(2, 0);
    s.mesh(1, 2);
    s.run(6.0);
    s.cut(0, 1, false);
    s.run(3.0);
    assert!(s.saw(1, |e| *e == NetEvent::Cut), "peer 2 vouches for the host");
    assert!(!s.peers[1].net.is_host());
    // The page knocks again.
    s.connect(1, 0);
    s.run(15.0);
    assert!(s.saw(0, |e| *e == NetEvent::Back(1)));
    assert!(!s.peers[2].net.is_host() && s.peers[0].net.is_host());
    assert!(s.agree(&[0, 1, 2], 100) >= 6);
}

fn two(seed: u64) -> Sim {
    let mut s = Sim::new(seed, 30.0);
    s.add(Net::host("Ada", 1, 3, 0.0));
    s.add(Net::join("Bo", 2, 0.0));
    s.table(1, 0);
    s.run(5.0);
    s
}

#[test]
fn the_last_one_left_plays_on() {
    // The host says goodbye: no need to wait.
    let mut s = two(3);
    s.peers[0].net.bye();
    s.run(0.5);
    s.kill(0, false);
    s.run(6.0);
    assert!(s.peers[1].net.is_host() && !s.saw(1, |e| *e == NetEvent::Cut));
    let at = s.peers[1].net.last_done();
    s.run(20.0);
    assert!(s.peers[1].net.last_done() > at + 150);

    // The host vanishes: knock again for a while, then go on.
    let mut s = two(4);
    s.kill(0, false);
    s.run(5.0);
    assert!(s.saw(1, |e| *e == NetEvent::Cut) && !s.peers[1].net.is_host());
    s.run(30.0);
    assert!(s.peers[1].net.is_host());

    // Nobody opens: the page need not wait that long.
    let mut s = two(5);
    s.kill(0, false);
    s.run(3.0);
    s.peers[1].net.give_up();
    assert!(s.peers[1].net.is_host());
}

#[test]
fn a_broken_line_between_two_is_mended() {
    let mut s = two(6);
    s.cut(0, 1, false);
    s.run(4.0);
    assert!(s.saw(1, |e| *e == NetEvent::Cut));
    s.connect(1, 0);
    s.run(15.0);
    assert!(s.peers[0].net.is_host() && !s.peers[1].net.is_host());
    assert!(s.saw(0, |e| *e == NetEvent::Back(1)) && !s.saw(0, |e| *e == NetEvent::Replaced(1)));
    assert!(s.agree(&[0, 1], 100) >= 3);
}

#[test]
fn everyone_waits_for_a_slow_machine() {
    let mut s = four(66, 30.0);
    s.table(2, 0);
    s.run(4.0);
    s.peers[2].stalled = true;
    s.run(12.0);
    assert_eq!(s.peers[0].net.waiting(), &[2]);
    assert_eq!(s.peers[1].net.waiting(), &[2]);
    let stuck = s.peers[0].net.last_done();
    s.run(2.0);
    assert_eq!(s.peers[0].net.last_done(), stuck);
    s.peers[2].stalled = false;
    s.run(8.0);
    assert!(s.peers[0].net.waiting().is_empty());
    assert!(s.agree(&[0, 1, 2], 0) >= 4);
}

#[test]
fn table_manners() {
    let mut s = four(77, 20.0);
    s.peers[0].net.edit(LobbyEdit::Kind(2, SeatKind::Open));
    s.connect(1, 0);
    s.run(0.5);
    s.connect(2, 0);
    s.run(0.5);
    assert_eq!((s.peers[1].net.me, s.peers[2].net.me), (1, 2));
    assert!(s.peers[0].net.start().is_err(), "nobody is ready");
    // Taking a colour swaps it, and guests cannot touch the map.
    s.peers[1].net.wish(SeatWish::Color(0));
    s.peers[1].net.wish(SeatWish::Faction(Some(Faction::Vespine)));
    s.peers[1].net.edit(LobbyEdit::PopCap(50));
    s.run(1.0);
    let l = &s.peers[2].net.lobby;
    assert_eq!((l.seats[0].color, l.seats[1].color), (1, 0));
    assert_eq!(l.seats[1].faction, Some(Faction::Vespine));
    s.peers[1].net.chat(false, "hello\u{7} there");
    s.run(1.0);
    assert!(s.saw(2, |e| *e == NetEvent::Chat { from: 1, team: false, text: "hello there".into() }));
    // A closed seat turns its guest away; seats close up at the start.
    s.peers[0].net.edit(LobbyEdit::Kind(1, SeatKind::Closed));
    s.run(1.0);
    assert!(s.saw(1, |e| matches!(e, NetEvent::Refused(_))));
    s.peers[2].net.wish(SeatWish::Ready(true));
    s.run(1.0);
    s.peers[0].net.start().unwrap();
    s.run(3.0);
    assert_eq!(s.peers[2].net.me, 1);
    assert_eq!(s.peers[2].world.as_ref().unwrap().players[1].name, "Cy");
}

#[test]
fn pausing_stops_the_clock_for_all() {
    let mut s = four(88, 30.0);
    s.table(2, 0);
    s.run(3.0);
    s.peers[2].net.hold(true);
    s.run(1.0);
    let t = s.peers[1].net.last_done();
    assert_eq!(s.peers[1].net.held(), Some(2));
    s.run(5.0);
    assert_eq!(s.peers[1].net.last_done(), t);
    s.peers[1].net.hold(false);
    s.run(3.0);
    assert!(s.peers[1].net.last_done() > t + 20);
}

#[test]
fn garbage_is_ignored() {
    let mut rng = Rng(12345);
    for host in [true, false] {
        let mut n = if host { Net::host("A", 1, 1, 0.0) } else { Net::join("A", 1, 0.0) };
        n.open(1, if host { Via::Guest } else { Via::Host });
        n.open(2, Via::Mesh(3));
        for k in 0..60_000 {
            let len = rng.below(40) as usize;
            let mut data: Vec<u8> = (0..len).map(|_| rng.next() as u8).collect();
            if let Some(b) = data.first_mut() {
                *b %= 3;
            }
            n.recv(1 + (k % 2) as u32, &data);
            if k % 64 == 0 {
                n.tick(k as f64 * 0.1);
                n.take_out();
                n.take_events();
                n.next_turn();
            }
        }
    }
}
