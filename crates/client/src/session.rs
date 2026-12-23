//! Runs a match: alone against the computer, or in step with other browsers.

use instar_net::{Net, TURN_TICKS};
use instar_sim::command::Command;
use instar_sim::defs::TICKS_PER_SEC;
use instar_sim::world::World;

pub struct Session {
    pub w: World,
    pub me: u8,
    pub speed: f32,
    pub paused: bool,
    /// Fraction of a tick that has passed since the last one.
    pub alpha: f32,
    /// Orders not yet handed to the network.
    pub outbox: Vec<Command>,
    pub online: bool,
    /// Ticks of the current turn still to play.
    owed: u32,
    /// Smoothed count of turns waiting, to keep a steady small reserve.
    reserve: f32,
    dry: f32,
}

impl Session {
    pub fn new(w: World, me: u8, online: bool) -> Session {
        Session { w, me, speed: 1.0, paused: false, alpha: 0.0, outbox: vec![], online, owed: 0, reserve: 1.0, dry: 0.0 }
    }

    /// Give an order. Alone it takes effect at once, even while paused.
    pub fn order(&mut self, c: Command) {
        if self.online {
            self.outbox.push(c);
        } else {
            self.w.apply(self.me, &c);
        }
    }

    /// A snapshot has replaced the world.
    pub fn replace(&mut self, w: World) {
        self.w = w;
        self.owed = 0;
        self.alpha = 0.0;
    }

    /// Advance by `dt` seconds of real time; `seen` runs after every tick.
    pub fn advance(&mut self, dt: f32, net: Option<&mut Net>, mut seen: impl FnMut(&World)) {
        if !self.w.events.is_empty() {
            // Left over from orders applied between ticks.
            seen(&self.w);
            self.w.events.clear();
        }
        match net {
            Some(net) if self.online => self.follow(dt, net, seen),
            _ => {
                if self.paused {
                    return;
                }
                self.alpha += dt * TICKS_PER_SEC as f32 * self.speed;
                let mut budget = 14;
                while self.alpha >= 1.0 && budget > 0 {
                    self.alpha -= 1.0;
                    budget -= 1;
                    self.w.step(&[]);
                    seen(&self.w);
                    self.w.events.clear();
                }
                self.alpha = self.alpha.clamp(0.0, 1.0);
            }
        }
    }

    fn follow(&mut self, dt: f32, net: &mut Net, mut seen: impl FnMut(&World)) {
        if !self.outbox.is_empty() {
            net.orders(std::mem::take(&mut self.outbox));
        }
        let waiting = net.buffered() as f32 + self.owed as f32 / TURN_TICKS as f32;
        self.reserve += (waiting - self.reserve) * (dt * 2.5).min(1.0);
        // A guest that ran dry lately keeps a larger cushion for a while.
        self.dry = (self.dry - dt * 0.05).max(0.0);
        let want = if net.is_host() { 0.6 } else { 1.0 + self.dry };
        let pace = 1.0 + ((self.reserve - want) * 0.09).clamp(-0.12, 0.6);
        self.alpha += dt * TICKS_PER_SEC as f32 * self.speed * pace;
        // Far behind, after a hidden tab or a rejoin: run as fast as we can.
        let mut budget = if waiting > 12.0 {
            self.alpha = self.alpha.max(24.0);
            24
        } else {
            10
        };
        while self.alpha >= 1.0 && budget > 0 {
            budget -= 1;
            if self.owed == 0 {
                let Some(orders) = net.next_turn() else {
                    if net.held().is_none() && net.waiting().is_empty() {
                        self.dry = (self.dry + dt * 2.0).min(2.0);
                    }
                    break;
                };
                self.owed = TURN_TICKS;
                self.w.step(&orders);
            } else {
                self.w.step(&[]);
            }
            self.owed -= 1;
            self.alpha -= 1.0;
            seen(&self.w);
            self.w.events.clear();
            if self.owed == 0 && net.check_due() {
                net.report(self.w.hash());
            }
        }
        self.alpha = self.alpha.clamp(0.0, 1.0);
    }
}
