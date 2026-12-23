//! WGSL sources, joined from shared pieces.

const HEAD: &str = "diagnostic(off, derivative_uniformity);\n";
const COMMON: &str = include_str!("shaders/common.wgsl");
const LIGHT: &str = include_str!("shaders/lighting.wgsl");
const MODEL: &str = include_str!("shaders/model.wgsl");
const MODEL_FS: &str = include_str!("shaders/model_fs.wgsl");
const TERRAIN: &str = include_str!("shaders/terrain.wgsl");
const DECAL: &str = include_str!("shaders/decal.wgsl");
const FX: &str = include_str!("shaders/fx.wgsl");
const RAIN: &str = include_str!("shaders/rain.wgsl");
const SSAO: &str = include_str!("shaders/ssao.wgsl");
const TONE: &str = include_str!("shaders/tone.wgsl");
const POST: &str = include_str!("shaders/post.wgsl");
/// Where rain begins, in distances to what is in focus: drops from none to all, then their crowns.
/// A film camera comes so close that whatever splashes before its subject would only hide it.
const CLEAR: &str = if cfg!(feature = "film") { "const CLEAR = vec4f(0.85, 1.05, 1.25, 1.6);\n" } else { "const CLEAR = vec4f(0.25, 0.6, 0.0, 0.01);\n" };
#[cfg(feature = "film")]
const FILM: &str = include_str!("shaders/film.wgsl");

pub fn model() -> String {
    [HEAD, COMMON, LIGHT, MODEL, MODEL_FS].concat()
}
pub fn terrain() -> String {
    [HEAD, COMMON, LIGHT, TERRAIN].concat()
}
pub fn decal() -> String {
    [HEAD, COMMON, LIGHT, TERRAIN, DECAL].concat()
}
pub fn fx() -> String {
    [HEAD, COMMON, LIGHT, FX].concat()
}
pub fn rain() -> String {
    [HEAD, COMMON, LIGHT, TERRAIN, CLEAR, RAIN].concat()
}
pub fn ssao() -> String {
    [HEAD, COMMON, SSAO].concat()
}
pub fn post() -> String {
    [HEAD, COMMON, TONE, POST].concat()
}
#[cfg(feature = "film")]
pub fn film() -> String {
    [HEAD, COMMON, LIGHT, TONE, FILM].concat()
}

pub fn all() -> Vec<(&'static str, String)> {
    vec![
        ("model", model()),
        ("terrain", terrain()),
        ("decal", decal()),
        ("fx", fx()),
        ("rain", rain()),
        ("ssao", ssao()),
        ("post", post()),
        #[cfg(feature = "film")]
        ("film", film()),
    ]
}
