// Marks draped over the ground. Needs terrain.wgsl for height_at and lift.

struct Decal {
    at: vec4f,        // x, z, half size, turn in radians
    color: vec4f,
    shape: vec4f,     // kind, a, b, seed
}
@group(2) @binding(0) var<storage, read> decals: array<Decal>;
@group(2) @binding(1) var leaf_c: texture_2d_array<f32>;
@group(2) @binding(2) var leaf_n: texture_2d_array<f32>;

struct COut {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) uv: vec2f,
    @location(2) @interpolate(flat) i: u32,
    @location(3) ng: vec3f,
}
fn drape(vi: u32, ii: u32, n: u32, up: f32) -> COut {
    let d = decals[ii];
    let quad = vi / 6u;
    let c6 = vi % 6u;
    let k = vec2u(select(0u, 1u, c6 == 1u || c6 > 3u), select(0u, 1u, c6 == 2u || c6 == 3u || c6 == 5u));
    let g = vec2f(vec2u(quad % n, quad / n) + k) / f32(n) * 2.0 - 1.0;
    let c = cos(d.at.w);
    let s = sin(d.at.w);
    let p = d.at.xy + vec2f(g.x * c - g.y * s, g.x * s + g.y * c) * d.at.z;
    var o: COut;
    var y = height_at(p);
    if (up < 0.02) { y += max(lift(p), 0.0) + 0.006; } else { y += lift(p) * 0.4; }
    // Marks float on water instead of drowning in it.
    if (d.shape.x > 0.5) { y = max(y, frame.opts.y + 0.004); }
    o.world = vec3f(p.x, y + up, p.y);
    let toward = normalize(frame.eye.xyz - o.world) * 0.02;
    o.clip = frame.view_proj * vec4f(o.world + toward, 1.0);
    o.uv = g;
    o.i = ii;
    if (d.shape.x < 0.5 || (d.shape.x > 4.5 && d.shape.x < 6.5)) {
        o.ng = slope_at(p);
    } else {
        o.ng = vec3f(0.0, 1.0, 0.0);
    }
    return o;
}
@vertex
fn vs_mark(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> COut {
    return drape(vi, ii, 8u, 0.012);
}
@vertex
fn vs_wide(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> COut {
    return drape(vi, ii, 24u, 0.02);
}
@vertex
fn vs_leaf(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> COut {
    return drape(vi, ii, 4u, 0.022);
}

@fragment
fn fs_mark(o: COut) -> @location(0) vec4f {
    let d = decals[o.i];
    let r = length(o.uv);
    let w = fwidth(r);
    let dx = dpdx(o.world.xz);
    let dy = dpdy(o.world.xz);
    let col = d.color;
    var a = 0.0;
    var glow = 1.0;
    switch (u32(d.shape.x + 0.5)) {
        case 1u: {          // selection ring; a = thickness in tiles
            let th = max(d.shape.y / d.at.z, w * 1.3);
            let mid = 0.92 - th * 0.5;
            a = 1.0 - smoothstep(th * 0.5 - w, th * 0.5 + w, abs(r - mid));
            a = max(a, 0.16 * smoothstep(0.55, 0.92, r) * step(r, mid));
        }
        case 2u: {          // order marker, shrinking; a = age 0..1
            let k = 1.0 - d.shape.y;
            let ring = 1.0 - smoothstep(0.05, 0.05 + w * 2.0, abs(r - k * 0.9));
            let ang = abs(fract(atan2(o.uv.y, o.uv.x) / TAU * 4.0 + 0.5) - 0.5) * 2.0;
            let arrow = step(r, k * 0.9) * step(k * 0.35, r) * (1.0 - smoothstep(0.10, 0.16, ang * r));
            a = max(ring, arrow) * smoothstep(1.0, 0.75, d.shape.y);
        }
        case 3u: {          // square footprint; a, b = half extents over size
            let e = abs(o.uv) - vec2f(d.shape.y, d.shape.z);
            let m = max(e.x, e.y);
            let q = fwidth(m);
            a = (1.0 - smoothstep(0.0, q * 1.5, m)) * 0.30;
            a = max(a, 1.0 - smoothstep(q, q * 2.5, abs(m + q * 2.0)));
        }
        case 4u: {          // range circle, dashed; a = radius share
            let ring = 1.0 - smoothstep(w, w * 2.4, abs(r - 0.96));
            let dash = smoothstep(0.45, 0.55, abs(fract(atan2(o.uv.y, o.uv.x) / TAU * d.shape.y + frame.eye.w * 0.2) - 0.5) * 2.0);
            a = ring * mix(0.35, 0.9, dash);
        }
        case 5u: {          // spilt fluid; b = age
            let n = vnoise(o.uv * 3.0 + d.shape.w) * 0.55 + vnoise(o.uv * 8.0 + d.shape.w * 3.0) * 0.3;
            a = smoothstep(0.62, 0.40, r - n * 0.42 + 0.12);
            glow = 0.0;
        }
        case 6u: {          // soot and disturbed soil
            let n = vnoise(o.uv * 4.0 + d.shape.w) * 0.5 + vnoise(o.uv * 11.0 + d.shape.w) * 0.35;
            a = smoothstep(0.98, 0.25, r + (n - 0.4) * 0.6) * (0.55 + n * 0.5);
            glow = 0.0;
        }
        case 7u: {          // rally / waypoint dashes along x
            let x = fract(o.uv.x * d.shape.y - frame.eye.w * 0.8);
            a = smoothstep(0.0, 0.1, x) * smoothstep(0.62, 0.5, x) * (1.0 - smoothstep(d.shape.z * 0.6, d.shape.z, abs(o.uv.y)));
        }
        default: {}
    }
    a *= col.a;
    if (a <= 0.003) { discard; }
    if (glow < 0.5) {
        // It soaks into the ground: that keeps its grain, and tips stand out of it dry.
        let g = sample_ground(o.world.xz, dx, dy);
        a *= mix(0.35, 1.0, smoothstep(0.80, 0.42, g.c.a));
        let up = normalize(o.ng);
        let t = normalize(vec3f(1.0, 0.0, 0.0) - up * up.x);
        var tn = vec3f((g.n.xy * 2.0 - 1.0) * 0.8, 0.0);
        tn.z = sqrt(max(1.0 - dot(tn.xy, tn.xy), 0.05));
        var s: Surface;
        s.pos = o.world; s.ng = up; s.n = normalize(t * tn.x + cross(t, up) * tn.y + up * tn.z);
        s.albedo = mix(g.c.rgb * 0.55, col.rgb, 0.45); s.rough = g.n.b * mix(1.0, 0.45, d.shape.z); s.f0 = vec3f(0.04);
        s.ao = g.n.a; s.kind = EARTH; s.aux = 0.0; s.px = o.clip.xy; s.contact = 1.0;
        let c = veil(shade(s), o.world);
        return vec4f(c * a, a);
    }
    return vec4f(col.rgb * a, a * 0.85);
}

@fragment
fn fs_leaf(o: COut) -> @location(0) vec4f {
    let d = decals[o.i];
    let uv = o.uv * 0.5 + 0.5;
    let id = u32(d.shape.y + 0.5);
    let c = textureSample(leaf_c, smp_rep, uv, id);
    let m = textureSample(leaf_n, smp_rep, uv, id);
    let soft = textureSampleLevel(leaf_c, smp, uv + vec2f(0.012, -0.012), id, 3.0).a;
    let a = smoothstep(0.35, 0.65, c.a);
    let sh = (1.0 - a) * soft * 0.45;
    if (max(a, sh) * d.color.a <= 0.01) { discard; }
    let fow = textureSampleLevel(fow_map, smp, o.world.xz * frame.map.zw, 0.0);
    if (fow.g < 0.05) { discard; }
    if (a <= 0.004) {
        return vec4f(0.0, 0.0, 0.0, sh * d.color.a);
    }
    let ng = normalize(o.ng);
    let ca = cos(d.at.w);
    let sa = sin(d.at.w);
    let tx = normalize(vec3f(ca, 0.0, sa) - ng * dot(ng, vec3f(ca, 0.0, sa)));
    let ty = cross(tx, ng);
    var tn = vec3f(m.xy * 2.0 - 1.0, 0.0);
    tn.z = sqrt(max(1.0 - dot(tn.xy, tn.xy), 0.05));
    var s: Surface;
    s.pos = o.world; s.ng = ng;
    s.n = normalize(tx * tn.x + ty * tn.y + ng * tn.z);
    s.albedo = c.rgb * d.color.rgb;
    s.rough = clamp(m.b, 0.1, 1.0);
    s.f0 = vec3f(0.035);
    s.ao = m.a; s.kind = EARTH; s.aux = 0.0; s.px = o.clip.xy; s.contact = 1.0;
    let soaked = bitcast<f32>(frame.counts.z);
    s.albedo *= 1.0 - 0.30 * soaked;
    s.rough = mix(s.rough, s.rough * 0.35 + 0.05, soaked);
    let lit = haze(veil(shade(s), o.world), o.world);
    return vec4f(lit * a, max(a, sh)) * d.color.a;
}
