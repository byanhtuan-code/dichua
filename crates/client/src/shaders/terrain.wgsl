// The ground: a displaced grid per chunk, eight materials blended by height.

@group(1) @binding(0) var ground_c: texture_2d_array<f32>;   // albedo, height
@group(1) @binding(1) var ground_n: texture_2d_array<f32>;   // normal xy, roughness, occlusion
@group(1) @binding(2) var ground_id: texture_2d<u32>;
@group(1) @binding(3) var<storage, read> chunks: array<vec4f>;  // origin xz, size, quads per side

const TILE: f32 = 0.25;      // texture repeats per tile
const BUMP: f32 = 0.055;
const EDGE: f32 = 12.0;      // the ground fades out this far beyond the map
const WOOD: u32 = 7u;        // the layer of heartwood

fn slope_at(p: vec2f) -> vec3f {
    let e = 0.22;
    let x = height_at(p + vec2f(e, 0.0)) - height_at(p - vec2f(e, 0.0));
    let z = height_at(p + vec2f(0.0, e)) - height_at(p - vec2f(0.0, e));
    return normalize(vec3f(-x, 2.0 * e, -z));
}

fn beyond(p: vec2f) -> f32 {
    let q = max(-p, p - frame.map.xy);
    let d = length(max(q, vec2f(0.0))) + (vnoise(p * 0.6) - 0.5) * 2.5 * saturate(max(q.x, q.y));
    let k = saturate(1.0 - d / EDGE);
    return k * k * k;
}

struct Cover { id: vec4u, w: vec4f }

// The four tiles around a point and how much each shows, with ragged borders.
fn cover_at(p: vec2f) -> Cover {
    let j = vec2f(vnoise(p * 1.7) + vnoise(p * 5.1) * 0.45, vnoise(p * 1.7 + 41.0) + vnoise(p * 5.1 + 23.0) * 0.45) - 0.72;
    let c = p + j * 1.1 - 0.5;
    let b = floor(c);
    let f = smoothstep(vec2f(0.12), vec2f(0.88), c - b);
    let hi = vec2i(frame.map.xy) - 1;
    let i = vec2i(b);
    var o: Cover;
    o.id = vec4u(
        textureLoad(ground_id, clamp(i, vec2i(0), hi), 0).r,
        textureLoad(ground_id, clamp(i + vec2i(1, 0), vec2i(0), hi), 0).r,
        textureLoad(ground_id, clamp(i + vec2i(0, 1), vec2i(0), hi), 0).r,
        textureLoad(ground_id, clamp(i + vec2i(1, 1), vec2i(0), hi), 0).r);
    o.w = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
    // Merge equal neighbours so each material is sampled once.
    if (o.id.y == o.id.x) { o.w.x += o.w.y; o.w.y = 0.0; }
    if (o.id.z == o.id.x) { o.w.x += o.w.z; o.w.z = 0.0; }
    if (o.id.w == o.id.x) { o.w.x += o.w.w; o.w.w = 0.0; }
    if (o.id.z == o.id.y) { o.w.y += o.w.z; o.w.z = 0.0; }
    if (o.id.w == o.id.y) { o.w.y += o.w.w; o.w.w = 0.0; }
    if (o.id.w == o.id.z) { o.w.z += o.w.w; o.w.w = 0.0; }
    return o;
}
// Two copies at different scale and offset, swapped by slow noise, hide the repeat.
fn swap_at(p: vec2f) -> f32 {
    let n = vnoise(p * 0.23 + 7.0) * 0.7 + vnoise(p * 0.9) * 0.3;
    let e = select(0.012, 0.03, frame.opts.w > 0.5);
    return smoothstep(0.5 - e, 0.5 + e, n);
}
fn second(p: vec2f) -> vec2f {
    return p.yx * vec2f(0.87, -0.87) * TILE + vec2f(0.37, 0.61);
}

fn lift(p: vec2f) -> f32 {
    let c = cover_at(p);
    let k = swap_at(p);
    var h = 0.0;
    for (var i = 0; i < 4; i++) {
        if (c.w[i] < 0.02) { continue; }
        let a = textureSampleLevel(ground_c, smp_rep, p * TILE, c.id[i], 2.5).a;
        let b = textureSampleLevel(ground_c, smp_rep, second(p), c.id[i], 2.5).a;
        h += (mix(a, b, k) - 0.5) * c.w[i];
    }
    return h * BUMP;
}
fn ground_pos(vi: u32, ci: u32) -> vec3f {
    let c = chunks[ci];
    let n = u32(c.w);
    let g = vec2f(f32(vi % (n + 1u)), f32(vi / (n + 1u))) / c.w;
    let p = c.xy + g * c.z;
    return vec3f(p.x, height_at(p) + lift(p), p.y);
}

struct TOut {
    @builtin(position) @invariant clip: vec4f,
    @location(0) world: vec3f,
    @location(1) ng: vec3f,
}
@vertex
fn vs_ground(@builtin(vertex_index) vi: u32, @builtin(instance_index) ci: u32) -> TOut {
    let p = ground_pos(vi, ci);
    return TOut(frame.view_proj * vec4f(p, 1.0), p, slope_at(p.xz));
}
@vertex
fn vs_ground_shadow(@builtin(vertex_index) vi: u32, @builtin(instance_index) ci: u32) -> @builtin(position) vec4f {
    let c = chunks[ci];
    let n = u32(c.w);
    let g = vec2f(f32(vi % (n + 1u)), f32(vi / (n + 1u))) / c.w;
    let p = c.xy + g * c.z;
    return frame.light_vp * vec4f(p.x, height_at(p), p.y, 1.0);
}

struct Ground { c: vec4f, n: vec4f, wood: f32 }

fn sample_ground(p: vec2f, dx: vec2f, dy: vec2f) -> Ground {
    let cv = cover_at(p);
    let k = swap_at(p);
    var acc_c = vec4f(0.0);
    var acc_n = vec4f(0.0);
    var total = 0.0;
    var wood = 0.0;
    var cs: array<vec4f, 4>;
    var ns: array<vec4f, 4>;
    var top = -9.0;
    var sc = vec4f(-9.0);
    let u2 = second(p);
    let dx2 = dx.yx * vec2f(0.87, -0.87);
    let dy2 = dy.yx * vec2f(0.87, -0.87);
    let cut = select(0.18, 0.10, frame.opts.w > 0.5);
    for (var i = 0; i < 4; i++) {
        if (cv.w[i] < cut) { continue; }
        let id = cv.id[i];
        var c = vec4f(0.0);
        var n = vec4f(0.0);
        if (k < 0.99) {
            c += textureSampleGrad(ground_c, smp_rep, p * TILE, id, dx * TILE, dy * TILE) * (1.0 - k);
            n += textureSampleGrad(ground_n, smp_rep, p * TILE, id, dx * TILE, dy * TILE) * (1.0 - k);
        }
        if (k > 0.01) {
            c += textureSampleGrad(ground_c, smp_rep, u2, id, dx2 * TILE, dy2 * TILE) * k;
            // This copy is turned a quarter and mirrored: undo that for its normals.
            // u = 0.87 z, v = -0.87 x: +x in the picture is +z, picture-up is +x.
            let m = textureSampleGrad(ground_n, smp_rep, u2, id, dx2 * TILE, dy2 * TILE);
            n += vec4f(m.y, 1.0 - m.x, m.zw) * k;
        }
        cs[i] = c;
        ns[i] = n;
        sc[i] = cv.w[i] + (c.a - 0.5) * 0.55 * saturate(cv.w[i] * 4.0);
        top = max(top, sc[i]);
    }
    for (var i = 0; i < 4; i++) {
        let w = max(sc[i] - (top - 0.16), 0.0);
        if (w > 0.0) {
            acc_c += cs[i] * w;
            acc_n += ns[i] * w;
            total += w;
            wood += select(0.0, w, cv.id[i] == WOOD);
        }
    }
    return Ground(acc_c / total, acc_n / total, wood / total);
}

// The face of the great stump: growth rings round the middle of the map, split
// along the rays. x: late wood, y: crack, zw: slope of both.
fn growth(p: vec2f, h: f32, px: f32) -> vec4f {
    let q = p - frame.map.xy * 0.5;
    let l = max(length(q), 0.05);
    let d = q / l;
    let a = atan2(q.y, q.x);
    // Never quite round, tight in lean years.
    let r = l * (1.0 + 0.045 * sin(a * 2.0 + 0.7) + 0.030 * sin(a * 5.0 + 2.1) + 0.012 * sin(a * 11.0))
          + (vnoise(p * 0.55) - 0.5) * 0.7 + (vnoise(p * 3.1) - 0.5) * 0.10;
    let t = r * 1.75 + sin(r * 0.83) * 0.9 + sin(r * 2.1 + 1.0) * 0.35;
    let wide = px * 2.3;
    let s = fract(t);
    let sharp = saturate(1.35 - wide * 2.2);
    let edge = max(0.06, wide);
    let late = (smoothstep(0.45, 0.94, s) * (1.0 - smoothstep(1.0 - edge, 1.0, s)) - 0.26) * sharp;
    // Rays: a few long splits that open towards the bark, between them short ones.
    var crack = 0.0;
    var lean = 0.0;
    for (var k = 0; k < 2; k++) {
        let n = select(19.0, 47.0, k == 1);
        let u = (a / 6.2831853 + 0.5) * n;
        let c = floor(u);
        let e = hash22(vec2f(c, f32(k) * 13.0 + 3.0));
        let off = (u - c - 0.3 - 0.4 * e.x) * 6.2831853 / n * l + (vnoise(p * 1.3 + e * 9.0) - 0.5) * 0.45 + (vnoise(p * 7.0) - 0.5) * 0.05;
        let r0 = select(2.0 + e.y * 5.0, 1.0 + e.y * 9.0, k == 1);
        let r1 = select(99.0, r0 + 1.0 + e.x * 2.5, k == 1);
        let open = select(0.010 + 0.0075 * (l - r0), 0.028, k == 1) * smoothstep(r0, r0 + 1.2, l) * (1.0 - smoothstep(r1 - 0.8, r1, l));
        let q = abs(off) + (h - 0.5) * 0.03;
        let soft = 0.006 + px;
        crack = max(crack, (1.0 - smoothstep(open - soft, open + soft, q)) * smoothstep(0.0, 0.010 + px * 0.5, open));
        lean += sign(off) * (1.0 - smoothstep(open, open + 0.07, q)) * smoothstep(0.0, 0.012, open);
    }
    let rise = (smoothstep(0.45, 0.9, s) - 2.0 * smoothstep(1.0 - edge, 1.0, s)) * sharp;
    return vec4f(late, crack, d * rise * 0.16 - vec2f(-d.y, d.x) * lean * 0.75);
}

fn ripple(p: vec2f) -> f32 {
    let t = frame.eye.w;
    return vnoise(p * 1.3 + vec2f(t * 0.35, t * 0.12)) * 0.6 + vnoise(p * 2.9 - vec2f(t * 0.25, -t * 0.42)) * 0.28
         + vnoise(p * 6.7 + vec2f(-t * 0.6, t * 0.5)) * 0.12;
}
fn ripple_n(p: vec2f) -> vec2f {
    let e = 0.06;
    let h = ripple(p);
    return vec2f(h - ripple(p + vec2f(e, 0.0)), h - ripple(p + vec2f(0.0, e))) / e;
}
// Rings where raindrops hit standing water, as a slope.
fn rings(p: vec2f) -> vec2f {
    let rain = bitcast<f32>(frame.counts.w);
    var s = vec2f(0.0);
    if (rain <= 0.0) { return s; }
    for (var k = 0; k < 3; k++) {
        let q = p * (1.5 + f32(k) * 0.35) + f32(k) * vec2f(0.37, 0.71);
        let cell = floor(q);
        let h = hash22(cell + f32(k) * 17.0);
        let t = frame.eye.w * (0.8 + h.x * 0.5) + h.y * 7.0;
        let age = fract(t);
        let d = q - cell - 0.25 - 0.5 * hash22(cell * 1.7 + floor(t) * 0.618);
        let l = length(d);
        let e = (l - age * 0.62) * 15.0;
        s += d / max(l, 1e-3) * sin(e * 2.4) * exp(-e * e) * (1.0 - age) * (1.0 - age);
    }
    return s * rain;
}
fn caustic(p: vec2f) -> f32 {
    let t = frame.eye.w * 0.45;
    let w = vec2f(vnoise(p * 1.1 + t), vnoise(p * 1.1 - t + 9.0)) * 1.1;
    let a = 1.0 - abs(vnoise(p * 1.9 + w + t * 0.7) * 2.0 - 1.0);
    let b = 1.0 - abs(vnoise(p * 2.3 - w - t * 0.6 + 31.0) * 2.0 - 1.0);
    return pow(a * b, 5.0) * 3.2;
}

@fragment
fn fs_ground(o: TOut) -> @location(0) vec4f {
    let dx = dpdx(o.world.xz);
    let dy = dpdy(o.world.xz);
    let bey = beyond(o.world.xz);
    if (bey <= 0.001) { return vec4f(0.0, 0.0, 0.0, 1.0); }
    let fow_uv = o.world.xz * frame.map.zw;
    let fow = textureSampleLevel(fow_map, smp, fow_uv, 0.0);
    if (fow.g < 0.02) {
        let w_fow = (vnoise(o.world.xz * 1.3 + frame.eye.w * 0.05) - 0.5) * 0.7;
        let f2 = textureSampleLevel(fow_map, smp, fow_uv + w_fow * frame.map.zw, 0.0);
        if (f2.g <= 0.1) {
            return vec4f(haze(vec3f(0.0035, 0.0045, 0.0050), o.world) * bey, 1.0);
        }
    }
    var p = o.world.xz;
    let level = frame.opts.y;
    let depth = level - o.world.y;
    if (depth > 0.0) {
        let v = normalize(o.world - frame.eye.xyz);
        p += ripple_n(p) * min(depth, 0.7) * 0.10 - v.xz * min(depth, 0.7) * 0.28;
    }
    let g = sample_ground(p, dx, dy);
    var ring = vec4f(0.0);
    if (g.wood > 0.0) {
        ring = growth(p, g.c.a, max(length(dx), length(dy))) * g.wood;
    }

    let ng = normalize(o.ng);
    var tn = vec3f(g.n.xy * 2.0 - 1.0, 0.0);
    let trail = smoothstep(0.12, 0.75, fow.b + (g.c.a - 0.5) * 0.3) * select(0.0, 1.0, depth < 0.0);
    tn = vec3f(tn.xy * (1.0 - trail * 0.55), 0.0);
    tn.z = sqrt(max(1.0 - dot(tn.xy, tn.xy), 0.05));
    let t = normalize(vec3f(1.0, 0.0, 0.0) - ng * ng.x);
    let b = cross(t, ng);
    var s: Surface;
    s.pos = o.world;
    s.ng = ng;
    s.n = normalize(t * tn.x + b * tn.y + ng * tn.z);
    s.albedo = g.c.rgb;
    if (g.wood > 0.0) {
        s.n = normalize(s.n - vec3f(ring.z, 0.0, ring.w));
        s.albedo *= mix(vec3f(1.0), vec3f(0.30, 0.21, 0.15), ring.x);
        s.albedo = mix(s.albedo, vec3f(0.012, 0.007, 0.004), ring.y * 0.9);
    }
    let drift = vnoise(o.world.xz * 0.09);
    s.albedo *= mix(vec3f(0.80, 0.84, 0.80), vec3f(1.20, 1.12, 1.02), drift);
    s.albedo = mix(s.albedo, vec3f(luma(s.albedo)) * vec3f(1.42, 1.18, 0.90) + 0.012, trail * 0.6);
    s.rough = g.n.z;
    s.ao = mix(g.n.w, 1.0, trail * 0.5) * (1.0 - ring.y * 0.7);
    s.kind = EARTH;
    s.aux = 0.0;
    s.f0 = vec3f(0.03);
    s.px = o.clip.xy;
    s.contact = 1.0;
    let wet = smoothstep(0.34, 0.03, -depth + (g.c.a - 0.5) * 0.12);
    s.albedo *= mix(1.0, 0.52, wet);
    s.rough = mix(s.rough, 0.22, wet * 0.8);
    s.f0 = mix(s.f0, vec3f(0.045), wet);
    let soaked = bitcast<f32>(frame.counts.z);
    if (soaked > 0.0 && depth < 0.0) {
        let low = g.c.a + (fbm2(o.world.xz * 0.40 + 3.0) - 0.5) * 1.7;
        let pool = smoothstep(0.36, 0.22, low) * smoothstep(0.93, 0.995, ng.y) * smoothstep(0.35, 0.9, soaked);
        s.albedo *= mix(mix(1.0, 0.60, soaked), 0.46, pool);
        s.rough = mix(mix(s.rough, max(s.rough * 0.48, 0.15), soaked), 0.05, pool);
        let rg = rings(o.world.xz);
        s.n = normalize(mix(s.n, normalize(ng + vec3f(rg.x, 0.0, rg.y) * 0.35), pool));
        s.f0 = mix(s.f0, vec3f(0.022), pool);
        s.ao = mix(s.ao, 1.0, pool * 0.7);
    }
    var c = shade(s);
    if (depth > 0.0) {
        c += s.albedo * frame.sun_color.rgb * caustic(o.world.xz) * saturate(depth * 4.0) * exp(-depth * 1.2) * dapple(s.pos) * 0.35;
        let far = depth / max(normalize(frame.eye.xyz - o.world).y, 0.3) + depth;
        c = c * exp(-far * vec3f(1.35, 0.62, 0.95)) + vec3f(0.018, 0.034, 0.022) * irradiance(vec3f(0.0, 1.0, 0.0)) * (1.0 - exp(-far * 1.1));
    }
    return vec4f(haze(veil(c, s.pos), s.pos) * bey, 1.0);
}

// --- water surface
struct WOut {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
}
@vertex
fn vs_water(@builtin(vertex_index) vi: u32, @builtin(instance_index) ci: u32) -> WOut {
    let c = chunks[ci];
    let q = vec2f(select(0.0, 1.0, vi == 1u || vi > 3u), select(0.0, 1.0, vi == 2u || vi == 3u || vi == 5u));
    let p = c.xy + q * c.z;
    let w = vec3f(p.x, frame.opts.y, p.y);
    return WOut(frame.view_proj * vec4f(w, 1.0), w);
}
@fragment
fn fs_water(o: WOut) -> @location(0) vec4f {
    let depth = frame.opts.y - height_at(o.world.xz);
    if (depth <= 0.0) { discard; }
    let fow = textureSampleLevel(fow_map, smp, o.world.xz * frame.map.zw, 0.0);
    if (fow.g < 0.02) { discard; }
    let v = normalize(frame.eye.xyz - o.world);
    let calm = smoothstep(0.0, 0.25, depth);
    let r2 = ripple_n(o.world.xz) * 0.11 * calm + rings(o.world.xz) * 0.30 * smoothstep(0.0, 0.06, depth);
    let edge = exp(-depth * 26.0);
    var shore = vec2f(0.0);
    if (depth < 0.22) {
        shore = slope_at(o.world.xz).xz;
    }
    let n = normalize(vec3f(r2.x, 1.0, r2.y) + vec3f(shore.x, 0.0, shore.y) * edge * 1.6);
    let ndv = max(dot(n, v), 0.03);
    let f = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    let r = reflect(-v, n);
    var c = env_spec(vec3f(r.x, abs(r.y), r.z), 0.03) * f * 1.15;
    let h = normalize(v + frame.sun.xyz);
    let sh = sun_shadow(o.world, vec3f(0.0, 1.0, 0.0), o.clip.xy) * dapple(o.world);
    c += frame.sun_color.rgb * min(d_ggx(saturate(dot(n, h)), 0.012) * 0.02, 12.0) * sh;
    let scum = edge * smoothstep(0.45, 0.75, vnoise(o.world.xz * 7.0)) * 0.35;
    c = mix(c, vec3f(0.40, 0.36, 0.22) * irradiance(n) * 0.35, scum);
    let a = saturate(f + scum);
    let fade = smoothstep(0.0, 0.012, depth);
    let vis = veil(c, o.world);
    return vec4f(haze(vis, o.world) * beyond(o.world.xz), a) * fade;
}
