// Ambient occlusion from the depth prepass, at half resolution.

@group(1) @binding(0) var depth_ms: texture_depth_multisampled_2d;
@group(1) @binding(1) var ao_in: texture_2d<f32>;

@vertex
fn vs_full(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    return vec4f(f32(i32(i & 1u) * 4 - 1), f32(i32(i >> 1u) * 4 - 1), 0.0, 1.0);
}
fn depth_at(p: vec2i) -> f32 {
    return textureLoad(depth_ms, clamp(p, vec2i(0), vec2i(frame.screen.xy) - 1), 0);
}
fn world_at(p: vec2i) -> vec3f {
    let d = depth_at(p);
    let uv = (vec2f(p) + 0.5) * frame.screen.zw;
    let h = frame.inv_view_proj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d, 1.0);
    return h.xyz / h.w;
}
@fragment
fn fs_ssao(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let c = vec2i(at.xy) * 2;
    let p = world_at(c);
    let r = world_at(c + vec2i(2, 0)) - p;
    let l = p - world_at(c - vec2i(2, 0));
    let d = world_at(c + vec2i(0, 2)) - p;
    let u = p - world_at(c - vec2i(0, 2));
    let dx = select(l, r, dot(r, r) < dot(l, l));
    let dy = select(u, d, dot(d, d) < dot(u, u));
    let n = normalize(cross(dy, dx));
    let v = frame.eye.xyz - p;
    let dist = length(v);
    // Radius of 0.55 tiles, in pixels.
    let world_r = 0.55;
    let per_tile = frame.focus.w * frame.screen.y / dist;
    let px = clamp(world_r * per_tile, 6.0, 160.0);
    let rnd = ign(at.xy);
    var occ = 0.0;
    let dirs = 3;
    let steps = 4;
    for (var i = 0; i < dirs; i++) {
        let a = (f32(i) + rnd) * PI / f32(dirs);
        let dir = vec2f(cos(a), sin(a));
        for (var side = -1.0; side < 2.0; side += 2.0) {
            var top = 0.10;
            for (var s = 0; s < steps; s++) {
                let k = (f32(s) + 0.35 + 0.65 * fract(rnd * 7.13 + f32(i) * 0.37)) / f32(steps);
                let q = world_at(c + vec2i(dir * side * px * k * k));
                let w = q - p;
                let len = length(w);
                let e = dot(w, n) / max(len, 1e-4);
                let fall = saturate(1.0 - len / (world_r * 1.4));
                let was = top;
                top = max(top, e * fall + 0.10 * (1.0 - fall));
                occ += max(top - was, 0.0);
            }
        }
    }
    let ao = saturate(1.0 - occ / f32(dirs) * 0.72);
    return vec4f(ao, 0.0, 0.0, 1.0);
}
@fragment
fn fs_blur(@builtin(position) at: vec4f) -> @location(0) vec4f {
    let c = vec2i(at.xy);
    let hi = vec2i(textureDimensions(ao_in)) - 1;
    let lin = frame.fwd.w;
    let z0 = lin / max(1.0 - depth_at(c * 2), 1e-6);
    var sum = 0.0;
    var w = 0.0;
    for (var y = -2; y < 2; y++) {
        for (var x = -2; x < 2; x++) {
            let q = clamp(c + vec2i(x, y), vec2i(0), hi);
            let z = lin / max(1.0 - depth_at(q * 2), 1e-6);
            let k = exp(-abs(z - z0) * 5.0) + 1e-4;
            sum += textureLoad(ao_in, q, 0).r * k;
            w += k;
        }
    }
    return vec4f(sum / w, 0.0, 0.0, 1.0);
}
