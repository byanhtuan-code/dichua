//! INSTAR client: rendering, input, interface and session.

#[cfg(target_arch = "wasm32")]
pub mod app;
pub mod camera;
pub mod cast;
pub mod codex;
#[cfg(feature = "film")]
pub mod film;
pub mod gpu;
pub mod heights;
pub mod minimap;
pub mod model;
pub mod particles;
pub mod render;
pub mod scatter;
pub mod scene;
pub mod session;
pub mod shaders;
pub mod sky;
pub mod title;
pub mod ui;
