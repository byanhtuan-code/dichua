//! Lockstep over peer-to-peer links.
//!
//! One browser is the host. Everyone sends orders to it; it bundles them into
//! numbered turns and sends every turn to everyone. All peers run the same
//! deterministic simulation over the same turns, so nothing else has to be
//! transmitted. Peers compare state hashes, a peer that ever differs is given
//! a snapshot, and when the host disappears another peer carries on from the
//! last turn anyone received.
//!
//! This crate neither opens connections nor reads clocks: bytes and times go
//! in, bytes and events come out. Links must be reliable and ordered.

mod frame;
mod lobby;
mod peer;

pub use lobby::{Lobby, LobbyEdit, SeatInfo, SeatKind, SeatWish, START_LEVELS};
pub use peer::{Net, NetEvent, Phase, Via};

/// Chosen by whoever opens the connection.
pub type Link = u32;
/// Place at the table, and player number once the match runs.
pub type Seat = u8;

pub const SEATS: usize = 8;
/// Milliseconds of game time per turn at normal speed, and simulation ticks in it.
pub const TURN_MS: f64 = 100.0;
pub const TURN_TICKS: u32 = 2;
/// Hashes are compared this often.
pub const CHECK_TURNS: u32 = 50;

pub fn rules() -> u64 {
    env!("INSTAR_RULES").parse().unwrap_or(0)
}
