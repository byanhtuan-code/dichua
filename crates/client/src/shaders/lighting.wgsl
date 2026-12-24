// Surface shading for the lit passes.

@group(0) @binding(1) var smp: sampler;            // linear, clamp
@group(0) @binding(2) var smp_rep: sampler;        // linear, repeat, anisotropic
@group(0) @binding(3) var smp_cmp: sampler_comparison;
@group(0) @binding(4) var shadow_map: texture_depth_2d;
@group(0) @binding(5) var env_map: texture_2d<f32>;    // lat-long, mips = roughness
@group(0) @binding(6) var fow_map: texture_2d<f32>;    // r visible, g explored, b trail, a wetness
@group(0) @binding(7) var height_map: texture_2d<f32>;
@group(0) @binding(8) var dapple_map: texture_2d<f32>;
@group(0) @binding(9) var ssao_map: texture_2d<f32>;

// Height of the ground above sea level, in tiles.
fn height_at(p: vec2f) -> f32 {
    let k = frame.opts.z;
    let q = clamp(p * k, vec2f(0.0), frame.map.xy * k - 0.001);
    let i = vec2i(floor(q));
    let f = fract(q);
    let a = textureLoad(height_map, i, 0).r;
    let b = textureLoad(height_map, i + vec2i(1, 0), 0).r;
    let c = textureLoad(height_map, i + vec2i(0, 1), 0).r;
    let d = textureLoad(height_map, i + vec2i(1, 1), 0).r;
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

fn env_uv(d: vec3f) -> vec2f {
    return vec2f(atan2(d.z, d.x) / TAU + 0.5, acos(clamp(d.y, -1.0, 1.0)) / PI);
}
fn env_spec(d: vec3f, rough: f32) -> vec3f {
    return textureSampleLevel(env_map, smp_rep, env_uv(d), sqrt(rough) * 5.0).rgb;
}
fn irradiance(n: vec3f) -> vec3f {
    let s = &frame.sh;
    var e = (*s)[0].rgb;
    e += (*s)[1].rgb * n.y + (*s)[2].rgb * n.z + (*s)[3].rgb * n.x;
    e += (*s)[4].rgb * n.x * n.y + (*s)[5].rgb * n.y * n.z + (*s)[6].rgb * (3.0 * n.z * n.z - 1.0);
    e += (*s)[7].rgb * n.x * n.z + (*s)[8].rgb * (n.x * n.x - n.y * n.y);
    return max(e, vec3f(0.0));
}

// Sunlight that finds its way through the canopy: overlapping soft discs.
fn dapple(p: vec3f) -> f32 {
    let g = p.xz - frame.sun.xz / max(frame.sun.y, 0.2) * p.y;
    let t = frame.eye.w;
    let sw = vec2f(sin(t * 0.21), cos(t * 0.17)) * 0.012;
    let a = textureSampleLevel(dapple_map, smp_rep, g / 34.0 + sw, 0.0).r;
    let b = textureSampleLevel(dapple_map, smp_rep, g.yx / 21.0 - sw * 1.7 + 0.37, 0.0).r;
    return mix(1.0, clamp(a * 0.75 + b * 0.55, 0.0, 1.0), frame.sun_color.w);
}

fn sun_shadow(p: vec3f, n: vec3f, px: vec2f) -> f32 {
    let ndl = saturate(dot(n, frame.sun.xyz));
    let texel = frame.shadow.y;
    let q = p + n * texel * (1.0 + 2.2 * (1.0 - ndl)) + frame.sun.xyz * texel * 0.6;
    let c = frame.light_vp * vec4f(q, 1.0);
    let uv = c.xy * vec2f(0.5, -0.5) + 0.5;
    if (any(uv < vec2f(0.002)) || any(uv > vec2f(0.998)) || c.z <= 0.0 || c.z >= 1.0) { return 1.0; }
    let a = ign(px) * TAU;
    let rot = mat2x2f(cos(a), sin(a), -sin(a), cos(a));
    if (frame.opts.x < 0.5) {
        let taps = select(2, 4, frame.opts.w > 0.5);
        let rad = frame.shadow.x * select(1.5, 1.8, frame.opts.w > 0.5);
        var lit = 0.0;
        for (var i = 0; i < taps; i++) {
            let r = sqrt((f32(i) + 0.5) / f32(taps));
            let th = f32(i) * 2.39996;
            let o = rot * vec2f(cos(th), sin(th)) * r * rad;
            lit += textureSampleCompareLevel(shadow_map, smp_cmp, uv + o, c.z);
        }
        return lit / f32(taps);
    }
    let size = 1.0 / frame.shadow.x;
    var sum = 0.0;
    var hits = 0.0;
    let search = 0.16 / texel * frame.shadow.x;
    for (var i = 0; i < 6; i++) {
        let r = sqrt((f32(i) + 0.5) / 6.0);
        let th = f32(i) * 2.39996;
        let o = rot * vec2f(cos(th), sin(th)) * r * search;
        let d = textureLoad(shadow_map, clamp(vec2i((uv + o) * size), vec2i(0), vec2i(i32(size) - 1)), 0);
        if (d < c.z) { sum += d; hits += 1.0; }
    }
    if (hits < 0.5) { return 1.0; }
    let gap = (c.z - sum / hits) * frame.shadow.w;
    let rad = clamp(gap * frame.shadow.z, texel * 1.1, 0.45) / texel * frame.shadow.x;
    var lit = 0.0;
    for (var i = 0; i < 9; i++) {
        let r = sqrt((f32(i) + 0.5) / 9.0);
        let th = f32(i) * 2.39996;
        let o = rot * vec2f(cos(th), sin(th)) * r * rad;
        lit += textureSampleCompareLevel(shadow_map, smp_cmp, uv + o, c.z);
    }
    return lit / 9.0;
}

// A single look at the shadow map, for things without a surface.
fn sun_tap(p: vec3f) -> f32 {
    let c = frame.light_vp * vec4f(p, 1.0);
    let uv = c.xy * vec2f(0.5, -0.5) + 0.5;
    if (any(uv < vec2f(0.002)) || any(uv > vec2f(0.998)) || c.z <= 0.0 || c.z >= 1.0) { return 1.0; }
    return textureSampleCompareLevel(shadow_map, smp_cmp, uv, c.z);
}

fn d_ggx(ndh: f32, a: f32) -> f32 {
    let a2 = a * a;
    let d = ndh * ndh * (a2 - 1.0) + 1.0;
    return a2 / (PI * d * d + 1e-7);
}
fn v_smith(ndl: f32, ndv: f32, a: f32) -> f32 {
    let k = a * 0.5;
    return 0.25 / ((ndl * (1.0 - k) + k) * (ndv * (1.0 - k) + k) + 1e-5);
}
fn env_brdf(f0: vec3f, rough: f32, ndv: f32) -> vec3f {
    let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
    let a = min(r.x * r.x, exp2(-9.28 * ndv)) * r.x + r.y;
    let ab = vec2f(-1.04, 1.04) * a + r.zw;
    return f0 * ab.x + ab.y;
}
fn film(c: f32, thick: f32) -> vec3f {
    return 0.5 + 0.5 * cos(TAU * (thick * (0.35 + 0.65 * c) + vec3f(0.0, 0.33, 0.67)));
}

struct Surface {
    pos: vec3f,
    n: vec3f,
    ng: vec3f,       // geometric normal, for shadow offset
    albedo: vec3f,
    rough: f32,
    f0: vec3f,
    ao: f32,
    kind: u32,
    aux: f32,
    px: vec2f,
    contact: f32,    // extra occlusion, 1 = none
}

const CHITIN: u32 = 0u;
const SOFT: u32 = 1u;
const EYE: u32 = 2u;
const WING: u32 = 3u;
const HAIR: u32 = 4u;
const GLOW: u32 = 5u;
const LEAF: u32 = 6u;
const EARTH: u32 = 7u;
const FIBRE: u32 = 8u;
const RESIN: u32 = 9u;
const STONE: u32 = 10u;
const FUNGUS: u32 = 11u;
const METAL: u32 = 12u;
const WAX: u32 = 13u;
const DEW: u32 = 14u;

fn shade(s: Surface) -> vec3f {
    let v = normalize(frame.eye.xyz - s.pos);
    let l = frame.sun.xyz;
    let n = s.n;
    let ndv = max(dot(n, v), 0.02);
    let ndl = dot(n, l);
    let h = normalize(v + l);
    let ndh = saturate(dot(n, h));
    let vdh = saturate(dot(v, h));
    let need_sun = (ndl > -0.05) || (s.kind != EARTH && s.kind != STONE && s.kind != METAL);
    var sh = 0.0;
    if (need_sun) {
        sh = sun_shadow(s.pos, s.ng, s.px) * dapple(s.pos);
    }
    let sun = frame.sun_color.rgb * sh;

    var ao = s.ao * s.contact;
    if (frame.opts.x > 0.5) {
        ao *= textureSampleLevel(ssao_map, smp, s.px * frame.screen.zw, 0.0).r;
    }
    let a = max(s.rough * s.rough, 0.004);
    let r = reflect(-v, n);
    let amb = irradiance(n);

    // --- how light gets into the body
    var wrap = 0.0;
    var thru = vec3f(0.0);
    switch (s.kind) {
        case 1u, 11u, 13u: {   // soft skin, fungus, wax
            wrap = 0.45;
            thru = s.albedo * vec3f(1.0, 0.72, 0.5) * (pow(saturate(dot(v, -l)), 3.0) * 0.8 + saturate(-ndl) * 0.35);
        }
        case 6u: {             // leaf, petal
            wrap = 0.1;
            thru = s.albedo * vec3f(1.15, 1.25, 0.55) * saturate(-ndl) * 0.95;
        }
        case 3u: { thru = s.albedo * saturate(-ndl) * 0.8; }
        case 4u: { wrap = 0.35; thru = s.albedo * pow(saturate(dot(v, -l)), 4.0) * 1.6; }
        case 8u: { wrap = 0.12; }
        case 0u: { thru = s.albedo * vec3f(1.0, 0.45, 0.2) * pow(1.0 - ndv, 2.0) * saturate(dot(v, -l)) * 0.7; }
        default: {}
    }
    let dif = saturate((ndl + wrap) / ((1.0 + wrap) * (1.0 + wrap)));

    if (s.kind == RESIN || s.kind == DEW) {
        // A solid drop: bent view of the surroundings, tinted by depth of material.
        let ior = select(0.68, 0.76, s.kind == DEW);
        let t = refract(-v, n, ior);
        let path = (1.0 - pow(1.0 - ndv, 2.0)) * 1.3 + 0.2;
        let tint = pow(max(s.albedo, vec3f(0.002)), vec3f(path * select(1.0, 0.45, s.kind == DEW)));
        let bent = refract(t, -n, 1.0 / ior);
        var c = env_spec(select(bent, t, dot(bent, bent) < 0.1), 0.12) * tint * mix(0.6, 1.0, ao);
        // The bright caustic opposite the light.
        c += frame.sun_color.rgb * tint * (pow(saturate(dot(t, l)), 6.0) * 1.6 + saturate(-dot(n, l)) * 0.35 + 0.10) * sh;
        c += s.albedo * amb * 0.22 * ao;
        let f = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
        c = mix(c, env_spec(r, s.rough), f);
        c += sun * d_ggx(ndh, max(a, 0.01)) * v_smith(saturate(ndl), ndv, a) * 0.05 * saturate(ndl);
        return c + lamps(s, v);
    }

    let f = s.f0 + (1.0 - s.f0) * pow(1.0 - vdh, 5.0);
    let spec = f * d_ggx(ndh, a) * v_smith(saturate(ndl), ndv, a);
    let metal = s.kind == METAL;
    let kd = select(s.albedo, vec3f(0.0), metal);
    var c = kd / PI * dif * sun * PI * 0.32;       // sun colour is already irradiance-like
    c += thru * frame.sun_color.rgb * sh * 0.32;
    c += min(spec, vec3f(24.0)) * saturate(ndl) * sun;
    // Occlusion lets some coloured bounce through instead of going black.
    let multi = max(vec3f(ao), ((ao * (2.04 * kd - 0.33) + (-4.80 * kd + 0.64)) * ao + (2.76 * kd + 0.69)) * ao);
    c += kd * amb * multi;
    if (s.kind == LEAF || s.kind == WING) { c += kd * irradiance(-n) * 0.35 * ao; }
    let so = saturate(pow(ndv + ao, exp2(-16.0 * a - 1.0)) - 1.0 + ao);
    c += env_spec(r, s.rough) * env_brdf(s.f0, s.rough, ndv) * so;

    if (s.kind == CHITIN || s.kind == EYE) {
        // Waxy outer coat over the pigmented layer.
        let cr = select(0.17, 0.06, s.kind == EYE);
        let cw = select(0.55, 1.0, s.kind == EYE);
        let ca = cr * cr;
        let fc = 0.04 + 0.96 * pow(1.0 - vdh, 5.0);
        c += sun * min(fc * d_ggx(ndh, ca) * v_smith(saturate(ndl), ndv, ca), 30.0) * saturate(ndl) * cw * 0.5;
        c += env_spec(r, cr) * (0.04 + 0.96 * pow(1.0 - ndv, 5.0)) * cw * so;
        if (s.aux > 0.01) {
            let ir = film(ndv, 1.15 + s.aux * 0.5);
            c += (env_spec(r, max(s.rough, 0.2)) * 0.75 + sun * d_ggx(ndh, 0.12) * 0.10 * saturate(ndl)) * ir * s.aux * so;
        }
    }
    return c + lamps(s, v);
}

// Small coloured lights: lanterns, embers, amber.
fn lamps(s: Surface, v: vec3f) -> vec3f {
    var c = vec3f(0.0);
    for (var i = 0u; i < frame.counts.x; i++) {
        let lt = frame.lights[i];
        let d = lt.pos.xyz - s.pos;
        let q = dot(d, d);
        let rr = lt.pos.w * lt.pos.w;
        if (q > rr) { continue; }
        let fall = pow(saturate(1.0 - q / rr), 2.0) / (q + 0.15);
        let l = d / sqrt(q + 1e-4);
        let nl = saturate(dot(s.n, l) * 0.8 + 0.2);
        let hh = normalize(l + v);
        let sp = d_ggx(saturate(dot(s.n, hh)), max(s.rough * s.rough, 0.02)) * 0.03;
        c += lt.color.rgb * fall * nl * (s.albedo * 0.32 + sp);
    }
    return c;
}

// Darkness beyond what your side can see.
fn veil(c: vec3f, p: vec3f) -> vec3f {
    let uv = p.xz * frame.map.zw;
    let w = (vnoise(p.xz * 1.3 + frame.eye.w * 0.05) - 0.5) * 0.7;
    let f = textureSampleLevel(fow_map, smp, uv + w * frame.map.zw, 0.0);
    let edge = min(min(uv.x, 1.0 - uv.x) * frame.map.x, min(uv.y, 1.0 - uv.y) * frame.map.y);
    // Beyond the map lies only half-remembered ground.
    let vis = smoothstep(0.15, 0.85, f.r) * smoothstep(-1.6, 0.4, edge + w);
    let seen = smoothstep(0.1, 0.8, f.g);
    let dim = mix(vec3f(luma(c)) * vec3f(0.80, 0.92, 1.08), c, 0.45) * 0.42;
    let dark = vec3f(0.0035, 0.0045, 0.0050);
    return mix(dark, mix(dim, c, vis), seen);
}

fn haze(c: vec3f, p: vec3f) -> vec3f {
    let d = max(distance(frame.eye.xyz, p) - frame.focus.x * 0.8, 0.0);
    let k = 1.0 - exp(-d * frame.haze.w);
    return mix(c, frame.haze.rgb, k);
}
