// Skinned, instanced models: units, buildings, plants, litter.

struct Inst {
    pos: vec3f,
    scale: f32,
    rot: vec4f,
    anim: vec4u,     // bone matrices of the two frames of the current clip, then of the previous clip
    mixv: vec4f,     // lerp in current, lerp in previous, share of previous, sway multiplier
    tint: vec4f,     // player colour, w: selection / hover glow
    look: vec4f,     // dissolve height above the origin, hurt flash, glow level, soil hue
    mask: vec4u,     // variant mask, flags, random, 0
}
struct Bone { q: vec4f, t: vec3f, s: f32 }

@group(0) @binding(10) var<storage, read> insts: array<Inst>;
@group(0) @binding(11) var<storage, read> bones: array<vec4u>;

struct ModelInfo { lo: vec4f, size: vec4f }     // size.w: animation radius
@group(1) @binding(0) var<uniform> info: ModelInfo;
@group(1) @binding(1) var tex_c: texture_2d<f32>;
@group(1) @binding(2) var tex_n: texture_2d<f32>;

const F_DISSOLVE: u32 = 1u;
const F_GHOST_OK: u32 = 2u;
const F_GHOST_BAD: u32 = 4u;
const F_SHADE: u32 = 8u;

struct VIn {
    @location(0) pos_aux: vec4f,    // unorm16
    @location(1) nrm_tan: vec4f,    // snorm16, octahedral pairs
    @location(2) uv: vec2f,
    @location(3) skin: vec4u,       // bone0, bone1, weight0, material
    @location(4) extra: vec4u,      // variant mask
}
struct VOut {
    @builtin(position) @invariant clip: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) tangent: vec4f,
    @location(3) uv_aux: vec3f,
    @location(4) @interpolate(flat) kind: u32,
    @location(5) @interpolate(flat) inst: u32,
}

fn fetch(base: u32, b: u32) -> Bone {
    let r = bones[base + b];
    let q = vec4f(unpack2x16snorm(r.x), unpack2x16snorm(r.y));
    let t = unpack2x16snorm(r.z);
    let w = unpack2x16snorm(r.w).x;
    return Bone(q, vec3f(t, w) * info.size.w, f32(r.w >> 16u) / 16384.0);
}
fn blend(a: Bone, b: Bone, k: f32) -> Bone {
    let s = select(-1.0, 1.0, dot(a.q, b.q) >= 0.0);
    return Bone(mix(a.q, b.q * s, k), mix(a.t, b.t, k), mix(a.s, b.s, k));
}
fn pose_at(idx: u32, b: u32) -> Bone {
    let anim = insts[idx].anim;
    let mixv = insts[idx].mixv;
    var r = blend(fetch(anim.x, b), fetch(anim.y, b), mixv.x);
    if (mixv.z > 0.001) {
        r = blend(r, blend(fetch(anim.z, b), fetch(anim.w, b), mixv.y), mixv.z);
    }
    let q2 = dot(r.q, r.q);
    r.q = select(vec4f(0.0, 0.0, 0.0, 1.0), r.q * inverseSqrt(max(q2, 1e-8)), q2 > 1e-8);
    return r;
}

struct Placed { world: vec3f, n: vec3f, t: vec3f, hide: bool }

fn place_at(pos_aux: vec4f, nrm_tan: vec4f, skin: vec4u, extra_x: u32, idx: u32) -> Placed {
    let ipos = insts[idx].pos;
    let iscale = insts[idx].scale;
    let irot = insts[idx].rot;
    let imask = insts[idx].mask;
    let sway_k = insts[idx].mixv.w;

    var p = info.lo.xyz + pos_aux.xyz * info.size.xyz;
    var n = oct_decode(nrm_tan.xy);
    var t = oct_decode(nrm_tan.zw);
    if ((imask.y & 256u) != 0u) {
        let w = f32(skin.z) / 255.0;
        let a = pose_at(idx, skin.x);
        var q = quat_rot(a.q, p) * a.s + a.t;
        var nn = quat_rot(a.q, n);
        var tt = quat_rot(a.q, t);
        if (w < 0.996) {
            let b = pose_at(idx, skin.y);
            q = mix(quat_rot(b.q, p) * b.s + b.t, q, w);
            nn = mix(quat_rot(b.q, n), nn, w);
            tt = mix(quat_rot(b.q, t), tt, w);
        }
        p = q; n = nn; t = tt;
    }
    var o: Placed;
    o.world = quat_rot(irot, p * iscale) + ipos;
    let rn = quat_rot(irot, n);
    let rn2 = dot(rn, rn);
    o.n = select(vec3f(0.0, 1.0, 0.0), rn * inverseSqrt(max(rn2, 1e-8)), rn2 > 1e-8);
    o.t = quat_rot(irot, t);
    let kind = skin.w & 127u;
    if (kind == 6u || kind == 4u || kind == 8u) {
        o.world += sway(ipos.xz, o.world - vec3f(0.0, ipos.y, 0.0), pos_aux.w) * sway_k;
    }
    o.hide = extra_x != 0u && (extra_x & imask.x) == 0u;
    return o;
}

@vertex
fn vs_main(v: VIn, @builtin(instance_index) idx: u32) -> VOut {
    let p = place_at(v.pos_aux, v.nrm_tan, v.skin, v.extra.x, idx);
    var o: VOut;
    o.world = p.world;
    o.clip = frame.view_proj * vec4f(p.world, 1.0);
    if (p.hide) { o.clip = vec4f(0.0, 0.0, -2.0, 1.0); }
    o.normal = p.n;
    o.tangent = vec4f(p.t, select(1.0, -1.0, (v.skin.w & 128u) != 0u));
    o.uv_aux = vec3f(v.uv, v.pos_aux.w);
    o.kind = v.skin.w & 127u;
    o.inst = idx;
    return o;
}

// --- depth only
struct DOut {
    @builtin(position) @invariant clip: vec4f,
    @location(0) h: vec3f,       // height over origin, cut-off, noise seed
    @location(1) xz: vec2f,
}
fn depth_out(pos_aux: vec4f, nrm_tan: vec4f, skin: vec4u, extra_x: u32, idx: u32, m: mat4x4f) -> DOut {
    let p = place_at(pos_aux, nrm_tan, skin, extra_x, idx);
    var o: DOut;
    o.clip = m * vec4f(p.world, 1.0);
    // Wings are see-through and stay out of the depth prepass.
    if (p.hide || (skin.w & 127u) == 3u) { o.clip = vec4f(0.0, 0.0, -2.0, 1.0); }
    o.h = vec3f(p.world.y - insts[idx].pos.y, insts[idx].look.x, 0.0);
    o.xz = p.world.xz;
    return o;
}
@vertex
fn vs_depth(v: VIn, @builtin(instance_index) idx: u32) -> DOut {
    return depth_out(v.pos_aux, v.nrm_tan, v.skin, v.extra.x, idx, frame.view_proj);
}
@vertex
fn vs_shadow(v: VIn, @builtin(instance_index) idx: u32) -> DOut {
    return depth_out(v.pos_aux, v.nrm_tan, v.skin, v.extra.x, idx, frame.light_vp);
}
fn dissolved(h: f32, cut: f32, xz: vec2f) -> bool {
    return h > cut + (vnoise(xz * 9.0) - 0.5) * 0.30 + (vnoise(xz * 31.0) - 0.5) * 0.08;
}
@fragment
fn fs_depth_cut(o: DOut) {
    if (dissolved(o.h.x, o.h.y, o.xz)) { discard; }
}