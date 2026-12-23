// Bloom chain and the final picture.

@group(1) @binding(0) var src: texture_2d<f32>;
@group(1) @binding(1) var smp_l: sampler;
@group(1) @binding(2) var bloom: texture_2d<f32>;
@group(1) @binding(3) var depth_ms: texture_depth_multisampled_2d;

struct Full { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex
fn vs_full(@builtin(vertex_index) i: u32) -> Full {
    let p = vec2f(f32(i32(i & 1u) * 4 - 1), f32(i32(i >> 1u) * 4 - 1));
    return Full(vec4f(p, 0.0, 1.0), vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5));
}
fn tap(uv: vec2f) -> vec3f { return textureSampleLevel(src, smp_l, uv, 0.0).rgb; }

@fragment
fn fs_bright(o: Full) -> @location(0) vec4f {
    let t = 1.0 / vec2f(textureDimensions(src));
    // Weighted by brightness so single hot pixels do not flicker.
    var c = vec3f(0.0);
    var w = 0.0;
    for (var i = 0; i < 4; i++) {
        let q = min(tap(o.uv + (vec2f(f32(i & 1), f32(i >> 1)) * 2.0 - 1.0) * t), vec3f(40.0));
        let k = 1.0 / (1.0 + luma(q));
        c += q * k;
        w += k;
    }
    c /= w;
    let l = luma(c);
    return vec4f(c * smoothstep(0.75, 2.2, l), 1.0);
}
@fragment
fn fs_down(o: Full) -> @location(0) vec4f {
    let t = 1.0 / vec2f(textureDimensions(src));
    var c = tap(o.uv) * 0.25;
    c += (tap(o.uv + t * vec2f(1, 1)) + tap(o.uv + t * vec2f(-1, 1)) + tap(o.uv + t * vec2f(1, -1)) + tap(o.uv + t * vec2f(-1, -1))) * 0.125;
    c += (tap(o.uv + t * vec2f(2, 0)) + tap(o.uv + t * vec2f(-2, 0)) + tap(o.uv + t * vec2f(0, 2)) + tap(o.uv + t * vec2f(0, -2))) * 0.0625;
    return vec4f(c, 1.0);
}
@fragment
fn fs_up(o: Full) -> @location(0) vec4f {
    let t = 1.0 / vec2f(textureDimensions(src));
    var c = tap(o.uv) * 4.0;
    c += (tap(o.uv + t * vec2f(1, 0)) + tap(o.uv + t * vec2f(-1, 0)) + tap(o.uv + t * vec2f(0, 1)) + tap(o.uv + t * vec2f(0, -1))) * 2.0;
    c += tap(o.uv + t * vec2f(1, 1)) + tap(o.uv + t * vec2f(-1, 1)) + tap(o.uv + t * vec2f(1, -1)) + tap(o.uv + t * vec2f(-1, -1));
    return vec4f(c / 16.0, 1.0);
}

fn view_z(px: vec2i) -> f32 {
    let d = textureLoad(depth_ms, clamp(px, vec2i(0), vec2i(frame.screen.xy) - 1), 0);
    return frame.fwd.w / max(1.0 - d, 1e-6);
}
fn coc(z: f32) -> f32 {
    let f = frame.focus.x;
    let t = (z - f) / z;
    return clamp(abs(t) - 0.02, 0.0, 0.5) * frame.focus.y;
}

@fragment
fn fs_final(o: Full) -> @location(0) vec4f {
    let px = frame.screen.zw;
    var c = tap(o.uv);
    if (frame.focus.y > 0.01) {
        // Macro lens: gather over a disc, never letting sharp things bleed out.
        let z0 = view_z(vec2i(o.pos.xy));
        let c0 = coc(z0);
        let big = frame.focus.y * 0.5;
        var sum = c;
        var w = 1.0;
        let a0 = ign(o.pos.xy) * TAU;
        for (var i = 1; i < 28; i++) {
            let r = sqrt(f32(i) / 28.0) * big;
            let th = f32(i) * 2.39996 + a0;
            let off = vec2f(cos(th), sin(th)) * r;
            let z = view_z(vec2i(o.pos.xy + off));
            let ci = select(min(coc(z), c0), coc(z), z < z0);
            let k = smoothstep(r - 1.0, r + 1.0, max(ci, select(0.0, c0, z >= z0)));
            sum += min(tap(o.uv + off * px), vec3f(12.0)) * k;
            w += k;
        }
        c = sum / w;
    }
    c += textureSampleLevel(bloom, smp_l, o.uv, 0.0).rgb * 0.16;
    c *= frame.focus.z;
    let q = o.uv - 0.5;
    c *= 1.0 - dot(q, q) * 0.42;
    var v = tone(c);
    let g = ign(o.pos.xy + f32(frame.counts.y % 64u) * 5.588) - 0.5;
    v += g * (1.5 / 255.0 + 0.012 * (1.0 - luma(v)) * 0.6);
    return vec4f(v, 1.0);
}

// --- bars over units and buildings
struct Bar { rect: vec4f, color: vec4f, back: vec4f }   // rect: centre px, half size px; back.x: filled share
@group(2) @binding(0) var<storage, read> bars: array<Bar>;
struct BOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) i: u32 }
@vertex
fn vs_bar(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BOut {
    let b = bars[ii];
    let q = vec2f(select(-1.0, 1.0, vi == 1u || vi > 3u), select(-1.0, 1.0, vi == 2u || vi == 3u || vi == 5u));
    let p = b.rect.xy + q * (b.rect.zw + 1.0);
    return BOut(vec4f(p.x * frame.screen.z * 2.0 - 1.0, 1.0 - p.y * frame.screen.w * 2.0, 0.0, 1.0), q, ii);
}
@fragment
fn fs_bar(o: BOut) -> @location(0) vec4f {
    let b = bars[o.i];
    let half = b.rect.zw + 1.0;
    let d = half - abs(o.uv) * half;
    if (min(d.x, d.y) < 1.0) { return vec4f(0.02, 0.02, 0.02, 0.8); }
    let x = o.uv.x * 0.5 + 0.5;
    let hi = 0.85 + 0.3 * step(0.0, -o.uv.y);
    if (x <= b.back.x) { return vec4f(b.color.rgb * hi, 1.0); }
    return vec4f(0.09, 0.05, 0.04, 0.85);
}
