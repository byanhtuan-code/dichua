// Billboards: dust, spray, sparks, spores, smoke.

struct Mote {
    pos: vec3f,
    size: f32,
    vel: vec3f,       // for stretched sprites
    spin: f32,
    color: vec4f,
    kind: vec4f,      // shape, additive share, seed, shine or age
}
@group(1) @binding(0) var<storage, read> motes: array<Mote>;

struct POut {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
    @location(1) world: vec3f,
    @location(2) @interpolate(flat) i: u32,
}
@vertex
fn vs_mote(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> POut {
    let m = motes[ii];
    let q = vec2f(select(-1.0, 1.0, vi == 1u || vi > 3u), select(-1.0, 1.0, vi == 2u || vi == 3u || vi == 5u));
    let f = normalize(m.pos - frame.eye.xyz);
    var r = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
    var u = cross(r, f);
    var sx = 1.0;
    if (m.kind.x > 1.5 && m.kind.x < 2.5) {
        // Droplet or spark: drawn out along its motion.
        let v = m.vel - f * dot(m.vel, f);
        let l = length(v);
        if (l > 1e-3) { r = v / l; u = cross(r, f); }
        sx = 1.0 + min(l * 0.22, 5.0);
    } else {
        let c = cos(m.spin);
        let s = sin(m.spin);
        let r0 = r;
        r = r * c + u * s;
        u = u * c - r0 * s;
    }
    var o: POut;
    o.world = m.pos + (r * q.x * sx + u * q.y) * m.size;
    o.clip = frame.view_proj * vec4f(o.world, 1.0);
    o.uv = q;
    o.i = ii;
    return o;
}
@fragment
fn fs_mote(o: POut) -> @location(0) vec4f {
    let r = length(o.uv);
    if (r >= 0.99) { discard; }
    let m = motes[o.i];
    var a = 0.0;
    var c = m.color.rgb;
    let k = u32(m.kind.x + 0.5);
    if (k == 0u) {          // dust, smoke, steam
        let z = sqrt(1.0 - r * r);
        let q = o.uv * 1.25 + m.kind.z * vec2f(37.0, 91.0);
        let hi = frame.opts.x > 0.5;
        var w = vec2f(0.0);
        var b = 0.0;
        if (hi) {
            w = vec2f(vnoise(q * 1.7 + 3.1), vnoise(q * 1.7 + 11.7)) - 0.5;
            b = fbm2(q * 1.9 + w * 1.5);
        } else {
            let n1 = vnoise(q * 1.9 + 3.1);
            b = n1 * 0.65 + vnoise(q * 4.1 + n1 * 1.1 + 7.3) * 0.35;
            w = vec2f(n1 - 0.5, b - 0.5) * 0.6;
        }
        let thick = saturate((z - 0.12) * 1.2 - (0.92 - b) * mix(0.55, 1.75, m.kind.w));
        a = 1.0 - exp(-thick * 2.6);
        if (a * m.color.a < 0.008) { discard; }
        let f = normalize(m.pos - frame.eye.xyz);
        let side = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
        let cs = cos(m.spin);
        let sn = sin(m.spin);
        let p = vec2f(o.uv.x * cs - o.uv.y * sn, o.uv.x * sn + o.uv.y * cs);
        let n = normalize(side * p.x + cross(side, f) * p.y - f * z + vec3f(w.x, 0.0, w.y));
        var sun = 0.8;
        if (hi) {
            sun = sun_tap(o.world) * dapple(o.world);
        } else if (frame.opts.w > 0.5) {
            sun = sun_tap(o.world);
        }
        let lit = saturate(dot(n, frame.sun.xyz) * 0.55 + 0.45) * mix(1.0, 0.62, thick);
        c *= irradiance(select(vec3f(0.0, 1.0, 0.0), n, hi)) * 0.36 + frame.sun_color.rgb * 0.24 * lit * sun;
        if (hi) {
            a *= smoothstep(-0.25, 0.5, (o.world.y - height_at(o.world.xz)) / max(m.size, 0.001));
        }
    } else if (k == 1u) {   // crumb
        a = smoothstep(1.0, 0.8, r);
        let nz = sqrt(max(1.0 - r * r, 0.0));
        c *= irradiance(vec3f(0.0, 1.0, 0.0)) * 0.3 + frame.sun_color.rgb * 0.3 * saturate(o.uv.y * 0.6 + nz * 0.5);
    } else if (k == 2u) {   // droplet, spark
        a = smoothstep(1.0, 0.3, r);
        let g = smoothstep(0.45, 0.0, length(o.uv - vec2f(0.0, 0.35)));
        c = c * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.4 + 0.25) + vec3f(g) * m.kind.w;
    } else {                // glow
        a = pow(saturate(1.0 - r), 2.2);
    }
    a *= m.color.a;
    if (a < 0.004) { discard; }
    var v = c;
    if (m.kind.y < 0.5) { v = veil(c, o.world); }
    return vec4f(v * a, a * (1.0 - m.kind.y));
}
