// Shared by every pass. Bind group 0 in the lit passes.

const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;

struct Light {
    pos: vec4f,   // w: radius
    color: vec4f,
}

struct Frame {
    view_proj: mat4x4f,
    inv_view_proj: mat4x4f,
    light_vp: mat4x4f,
    eye: vec4f,        // w: time in seconds
    fwd: vec4f,        // camera forward, w: near plane
    sun: vec4f,        // towards the sun
    sun_color: vec4f,  // w: dapple strength
    screen: vec4f,     // width, height, 1/width, 1/height
    map: vec4f,        // size in tiles, 1/size
    wind: vec4f,       // direction xz, strength, phase
    shadow: vec4f,     // 1/resolution, tiles per texel, softness, depth range in tiles
    opts: vec4f,       // ssao, water level, height samples per tile, quality 0..2
    focus: vec4f,      // focus distance, blur strength, exposure, vignette
    haze: vec4f,       // colour, density
    sh: array<vec4f, 9>,
    lights: array<Light, 12>,
    counts: vec4u,     // lights, frame index, bits of: wetness, rain
}

@group(0) @binding(0) var<uniform> frame: Frame;

fn quat_rot(q: vec4f, v: vec3f) -> vec3f {
    let t = 2.0 * cross(q.xyz, v);
    return v + q.w * t + cross(q.xyz, t);
}
fn quat_mul(a: vec4f, b: vec4f) -> vec4f {
    return vec4f(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz));
}
fn oct_decode(e: vec2f) -> vec3f {
    var n = vec3f(e, 1.0 - abs(e.x) - abs(e.y));
    let t = max(-n.z, 0.0);
    n.x += select(t, -t, n.x >= 0.0);
    n.y += select(t, -t, n.y >= 0.0);
    return normalize(n);
}
fn hash21(p: vec2f) -> f32 {
    var q = fract(vec3f(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
fn hash22(p: vec2f) -> vec2f {
    var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.xx + q.yz) * q.zy);
}
fn vnoise(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2f(1, 0)), u.x), mix(hash21(i + vec2f(0, 1)), hash21(i + vec2f(1, 1)), u.x), u.y);
}
fn fbm2(p: vec2f) -> f32 {
    return vnoise(p) * 0.5 + vnoise(p * 2.03 + 17.1) * 0.27 + vnoise(p * 4.11 + 5.3) * 0.15 + vnoise(p * 8.3 + 2.9) * 0.08;
}
// Interleaved gradient noise, for rotating sample patterns per pixel.
fn ign(p: vec2f) -> f32 {
    return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}
fn luma(c: vec3f) -> f32 {
    return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}

// Sway of leaves and blades. `flex` grows from 0 at the root to 1 at a tip.
fn sway(root: vec2f, p: vec3f, flex: f32) -> vec3f {
    if (flex <= 0.0) { return vec3f(0.0); }
    let t = frame.eye.w;
    let along = dot(root, frame.wind.xy);
    let gust = 0.45 + 0.55 * vnoise(root * 0.13 - frame.wind.xy * t * 1.1);
    let slow = sin(t * 1.5 - along * 0.7 + root.y * 0.3);
    let quick = sin(t * 4.7 + root.x * 2.1 + root.y * 1.7 + p.y * 2.0);
    let k = flex * flex * frame.wind.z * gust;
    let d = frame.wind.xy * (0.55 + 0.45 * slow) + vec2f(-frame.wind.y, frame.wind.x) * quick * 0.22;
    let h = length(p.xz - root) + p.y * 0.3;
    return vec3f(d.x * k, -k * k * 0.35 * h, d.y * k);
}
