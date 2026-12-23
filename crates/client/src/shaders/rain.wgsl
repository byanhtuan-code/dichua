// Rain. Every drop is worked out from its number and the time; nothing is stored.
// A raindrop is as big as an ant's head, so there are few of them and they are fat.

struct ROut {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
    @location(1) @interpolate(flat) k: vec4f,   // strength, age, seed
    @location(2) world: vec3f,
}
fn corner(vi: u32) -> vec2f {
    return vec2f(select(-1.0, 1.0, vi == 1u || vi > 3u), select(-1.0, 1.0, vi == 2u || vi == 3u || vi == 5u));
}
fn focus_point() -> vec3f {
    return frame.eye.xyz + frame.fwd.xyz * frame.focus.x;
}
// Wrapped around the picture, yet fixed to the world while the view moves.
fn around(h: vec2f, at: vec2f, span: f32) -> vec2f {
    return at + (fract(h - at / span) - 0.5) * span;
}

@vertex
fn vs_rain(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> ROut {
    let f = f32(ii);
    let h = hash22(vec2f(f * 0.731, 1.7));
    let g = hash22(vec2f(f * 0.417, 8.3));
    let at = focus_point();
    let fall = normalize(vec3f(0.10, -1.0, 0.06));
    let wide = frame.focus.x * 1.7;
    let high = 5.0 + frame.focus.x * 0.75;
    let speed = 30.0 + 12.0 * g.x;
    let y = fract(g.y - frame.eye.w * speed / high) * high;
    var p = vec3f(0.0, at.y - 0.5 + y, 0.0);
    let xz = around(h, at.xz, wide) + fall.xz * (high - y);
    p.x = xz.x;
    p.z = xz.y;
    let q = corner(vi);
    let v = normalize(p - frame.eye.xyz);
    let r = normalize(cross(fall, v));
    let near = distance(p, frame.eye.xyz);
    let w = 0.012 + near * 0.00042;
    let world = p + r * q.x * w + fall * q.y * (0.30 + 0.25 * g.x);
    // Drops right in front of the lens would only be smears.
    let fade = smoothstep(CLEAR.x, CLEAR.y, near / frame.focus.x);
    return ROut(frame.view_proj * vec4f(world, 1.0), q, vec4f(fade * (0.35 + 0.4 * h.y), 0.0, h), world);
}
@fragment
fn fs_rain(o: ROut) -> @location(0) vec4f {
    let a = (1.0 - o.uv.x * o.uv.x) * (1.0 - o.uv.y * o.uv.y) * o.k.x * bitcast<f32>(frame.counts.w) * 0.42;
    let c = irradiance(vec3f(0.0, 1.0, 0.0)) * 0.42 + frame.sun_color.rgb * 0.10;
    return vec4f(veil(c, vec3f(o.world.x, 0.0, o.world.z)) * a, a * 0.55);
}

// The crown a drop throws up where it lands.
@vertex
fn vs_splash(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> ROut {
    let f = f32(ii);
    let h = hash22(vec2f(f * 0.913, 3.1));
    let t = frame.eye.w * (1.5 + h.x) + h.y * 10.0;
    let slot = floor(t);
    let age = fract(t) * 2.2;
    let at = focus_point();
    let xz = around(hash22(vec2f(f * 1.37 + 0.5, slot * 0.618)), at.xz, frame.focus.x * 1.4);
    let y = max(height_at(xz), frame.opts.y);
    let q = corner(vi);
    let right = normalize(cross(frame.fwd.xyz, vec3f(0.0, 1.0, 0.0)));
    let size = 0.26 + 0.14 * h.x;
    let world = vec3f(xz.x, y, xz.y) + right * q.x * size + vec3f(0.0, (q.y * 0.5 + 0.5) * size * 1.3, 0.0);
    let fade = smoothstep(CLEAR.z, CLEAR.w, distance(world, frame.eye.xyz) / frame.focus.x);
    var o = ROut(frame.view_proj * vec4f(world, 1.0), q, vec4f(fade, age, h), world);
    if (age > 1.0) { o.clip = vec4f(0.0, 0.0, -2.0, 1.0); }
    return o;
}
@fragment
fn fs_splash(o: ROut) -> @location(0) vec4f {
    let age = o.k.y;
    let p = vec2f(o.uv.x, o.uv.y * 0.5 + 0.5);
    var a = 0.0;
    for (var i = 0; i < 6; i++) {
        let s = hash22(o.k.zw * 71.0 + f32(i) * 3.7);
        let x = (f32(i) / 5.0 * 2.0 - 1.0) * (0.35 + 0.55 * s.x) * age;
        let y = age * (1.0 - age) * (2.4 + 1.4 * s.y);
        let d = length((p - vec2f(x, y)) * vec2f(1.0, 0.9));
        a += smoothstep(0.06, 0.02, d) * 0.7;
    }
    // Low mist around the foot.
    a += 0.30 * smoothstep(0.5 * age + 0.15, 0.0, length(p * vec2f(1.0, 2.6)));
    a = saturate(a) * (1.0 - age * age) * o.k.x * bitcast<f32>(frame.counts.w) * 0.55;
    if (a < 0.004) { discard; }
    let c = irradiance(vec3f(0.0, 1.0, 0.0)) * 0.50 + frame.sun_color.rgb * 0.12;
    return vec4f(veil(c, o.world) * a, a * 0.7);
}
