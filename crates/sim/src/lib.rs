//! INSTAR simulation core. See `docs/DESIGN.md` for the rules this crate obeys.

pub mod ai;
pub mod buildings;
pub mod combat;
pub mod command;
pub mod defs;
pub mod fx;
pub mod map;
pub mod mapgen;
pub mod path;
pub mod player;
pub(crate) mod region;
pub mod rng;
pub mod slab;
pub mod units;
pub mod world;

pub use command::Command;
pub use world::World;
