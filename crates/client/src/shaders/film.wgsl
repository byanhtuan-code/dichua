// The film camera: what lies behind the last plant, light in the air, the sum
// of many looks, and the development of the picture.

struct Film {
    right: vec4f,   // half the picture's width at distance 1; w: number of this look
    up: vec4f,      // half its height; w: looks per picture
    shift: vec4f,   // where this spot on the lens bends the view; w: blur left for one look, px
    air: vec4f,     // density, forward scattering, thinning with height, reach
    beam: vec4f,    // colour of the shafts, w: share of the sky's light
    back: vec4f,    // behind it all: brightness, gaps, cells per turn, seed
    tint: vec4f,    // its colour, w: height of the undergrowth
    dev: vec4f,     // exposure, glow, vignette, fringe
    lift: vec4f,    // colour in the shadows, w: contrast
    gain: vec4f,    // colour in the lights, w: saturation
    lens: vec4f,    // how wide a far point is spread, as an angle
}
@group(1) @binding(0) var<uniform> reel: Film;
@group(2) @binding(0) var scene_c: texture_2d<f32>;
@group(2) @binding(1) var depth_ms: texture_depth_multisampled_2d;
@group(2) @binding(2) var sum_t: texture_2d<f32>;
@group(2) @binding(3) var glow_t: texture_2d<f32>;

struct Full { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex
fn vs_full(@builtin(vertex_index) i: u32) -> Full {
    let p = vec2f(f32(i32(i & 1u) * 4 - 1), f32(i32(i >> 1u) * 4 - 1));
    return Full(vec4f(p, 0.0, 1.0), vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5));
}
// As far away as anything can be.
@vertex
fn vs_far(@builtin(vertex_index) i: u32) -> Full {
    let p = vec2f(f32(i32(i & 1u) * 4 - 1), f32(i32(i >> 1u) * 4 - 1));
    return Full(vec4f(p, 1.0, 1.0), vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5));
}
fn ray_at(uv: vec2f) -> vec3f {
    return frame.fwd.xyz + reel.shift.xyz + reel.right.xyz * (uv.x * 2.0 - 1.0) + reel.up.xyz * (1.0 - uv.y * 2.0);
}

// --------------------------------------------------------------- backdrop

// Noise on a cylinder: x wraps after `per` cells.
fn hoop(p: vec2f, per: f32, s: f32) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let x0 = i.x - per * floor(i.x / per);
    let x1 = i.x + 1.0 - per * floor((i.x + 1.0) / per);
    let o = vec2f(s * 17.31, s * 5.77);
    return mix(mix(hash21(vec2f(x0, i.y) + o), hash21(vec2f(x1, i.y) + o), u.x), mix(hash21(vec2f(x0, i.y + 1.0) + o), hash21(vec2f(x1, i.y + 1.0) + o), u.x), u.y);
}
// Points of light where the canopy has holes. They are drawn as the discs a
// lens makes of them, smoother than any number of looks could.
fn sparks(p: vec2f, per: f32, s: f32, share: f32) -> f32 {
    let i = floor(p);
    let blur = min(reel.lens.x / TAU * per, 1.5);
    let far = i32(ceil(blur + 0.2));
    var sum = 0.0;
    for (var y = -far; y <= far; y++) {
        for (var x = -far; x <= far; x++) {
            let c = i + vec2f(f32(x), f32(y));
            let k = vec2f(c.x - per * floor(c.x / per), c.y) + vec2f(s * 7.13, s * 3.31);
            let on = hash21(k + 0.5);
            if (on > share) { continue; }
            let at = c + 0.15 + 0.7 * vec2f(hash21(k + 11.7), hash21(k + 23.9));
            let r = 0.05 + 0.08 * hash21(k + 31.3);
            let v = hash21(k + 47.1);
            let wide = max(blur, r);
            let d = length(p - at) / wide;
            if (d > 1.2) { continue; }
            // Brighter towards the rim, as in glass.
            let disc = smoothstep(1.0 + 0.06 + 0.25 * r / wide, 1.0 - 0.06 - 0.25 * r / wide, d) * mix(0.8, 1.25, d * d);
            sum += disc * (0.12 + v * v * v * 2.2) * (r * r) / (wide * wide + 0.002) * smoothstep(0.0, 0.16, blur);
        }
    }
    return sum;
}
// Out-of-focus undergrowth, its stems, and the sky between them.
fn backdrop(d: vec3f) -> vec3f {
    let az = atan2(d.z, d.x) / TAU + 0.5;
    let el = asin(clamp(d.y, -1.0, 1.0)) / TAU;
    let n = floor(reel.back.z);
    let p = vec2f(az, el) * n;
    let s = reel.back.w;
    let big = hoop(p * 0.25, n * 0.25, s) * 0.6 + hoop(p * 0.5, n * 0.5, s + 1.0) * 0.4;
    let mid = hoop(p, n, s + 2.0);
    let rise = smoothstep(-0.02, reel.tint.w, el);
    var c = env_spec(normalize(vec3f(d.x, max(d.y, -0.1) + 0.12, d.z)), 0.35) * mix(0.16, 0.9, rise);
    c *= mix(0.35, 1.5, big * 0.7 + mid * 0.3);
    c = mix(c, c * vec3f(0.62, 1.0, 0.42), 0.6 * (1.0 - rise * 0.6));
    // Stems lean this way and that.
    let lean = p.x + el * n * (hoop(vec2f(p.x * 0.5, 0.0), n * 0.5, s + 5.0) - 0.5) * 1.6;
    let stem = smoothstep(0.62, 0.80, hoop(vec2f(lean * 2.0, el * 4.0), n * 2.0, s + 6.0)) * (1.0 - smoothstep(0.05, 0.12, el));
    c *= 1.0 - 0.55 * stem;
    let sun = pow(saturate(dot(normalize(d * vec3f(1, 0.6, 1)), normalize(frame.sun.xyz * vec3f(1, 0.6, 1))) * 0.5 + 0.5), 3.0);
    let gap = sparks(p * 1.6, n * 1.6, s + 3.0, 0.16 + 0.34 * big) + 0.7 * sparks(p * 3.2 + 0.4, n * 3.2, s + 4.0, 0.06 + 0.24 * mid);
    c += gap * (1.0 - 0.8 * stem) * reel.back.y * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.7 + frame.sun_color.rgb * sun * 1.6) * (0.10 + rise) * 2.2;
    c *= reel.back.x * reel.tint.rgb;
    return mix(c, frame.haze.rgb, saturate(frame.haze.w * 26.0));
}
@fragment
fn fs_far(o: Full) -> @location(0) vec4f {
    return vec4f(backdrop(normalize(ray_at(o.uv) - reel.shift.xyz)), 1.0);
}

// --------------------------------------------------------------- air

fn hg(c: f32, g: f32) -> f32 {
    return (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * c, 1e-3), 1.5);
}
fn dist_at(px: vec2i, s: i32) -> f32 {
    let d = textureLoad(depth_ms, clamp(px, vec2i(0), vec2i(frame.screen.xy) - 1), s);
    return min(frame.fwd.w / max(1.0 - d, 1e-7), 1e4);
}
@fragment
fn fs_air(o: Full) -> @location(0) vec4f {
    let px = vec2i(o.pos.xy);
    var c = textureLoad(scene_c, px, 0).rgb;
    if (reel.air.x <= 0.0) { return vec4f(c, 1.0); }
    let look = i32(reel.right.w);
    let ray = ray_at(o.uv);
    let len = length(ray);
    let far = min(dist_at(px, look & 3), reel.air.w);
    let j = fract(ign(o.pos.xy) + reel.right.w * 0.61803399);
    const STEPS: i32 = 8;
    var thick = 0.0;
    var lit = 0.0;
    var sky = 0.0;
    for (var i = 0; i < STEPS; i++) {
        let a = (f32(i) + j) / f32(STEPS);
        let p = frame.eye.xyz + ray * far * a;
        let h = max(p.y - 1.0, 0.0);
        let puff = 0.55 + 0.9 * vnoise(p.xz * 0.35 + vec2f(p.y * 0.5, frame.eye.w * 0.12));
        let k = reel.air.x * exp(-h * reel.air.z) * puff * far * len / f32(STEPS);
        let t = exp(-thick);
        let gap = dapple(p);
        lit += t * k * sun_tap(p) * gap * gap;
        sky += t * k;
        thick += k;
    }
    let cosv = dot(ray / len, frame.sun.xyz);
    let ph = 0.30 + 0.70 * hg(cosv, reel.air.y);
    c = c * exp(-thick) + frame.sun_color.rgb * reel.beam.rgb * lit * ph * 0.16 + irradiance(vec3f(0.0, 1.0, 0.0)) * reel.beam.w * sky * 0.3;
    return vec4f(c, 1.0);
}

// --------------------------------------------------------------- the sum

fn coc(z: f32) -> f32 {
    return min(abs(z - frame.focus.x) / z * reel.shift.w, 48.0);
}
@fragment
fn fs_add(o: Full) -> @location(0) vec4f {
    let px = vec2i(o.pos.xy);
    var c = min(textureLoad(scene_c, px, 0).rgb, vec3f(80.0));
    // A little blur of its own closes the gaps between the looks.
    let r0 = coc(dist_at(px, 0));
    if (r0 > 0.4) {
        var w = 1.0;
        let a0 = (ign(o.pos.xy) + reel.right.w * 0.754877) * TAU;
        let n = i32(clamp(r0 * 1.2, 12.0, 30.0));
        for (var i = 1; i < n; i++) {
            let r = sqrt(f32(i) / f32(n)) * r0;
            let th = f32(i) * 2.39996 + a0;
            let off = vec2f(cos(th), sin(th)) * r;
            let q = o.pos.xy + off;
            let k = smoothstep(r - 1.0, r + 0.5, coc(dist_at(vec2i(q), 0)));
            c += min(textureSampleLevel(scene_c, smp, q * frame.screen.zw, 0.0).rgb, vec3f(80.0)) * k;
            w += k;
        }
        c /= w;
    }
    return vec4f(textureLoad(sum_t, px, 0).rgb + c, 1.0);
}
@fragment
fn fs_mean(o: Full) -> @location(0) vec4f {
    return vec4f(textureLoad(sum_t, vec2i(o.pos.xy), 0).rgb / reel.up.w, 1.0);
}

// --------------------------------------------------------------- development

@fragment
fn fs_develop(o: Full) -> @location(0) vec4f {
    let q = o.uv - 0.5;
    let fr = reel.dev.w * dot(q, q);
    var c = vec3f(
        textureSampleLevel(scene_c, smp, 0.5 + q * (1.0 + fr), 0.0).r,
        textureSampleLevel(scene_c, smp, o.uv, 0.0).g,
        textureSampleLevel(scene_c, smp, 0.5 + q * (1.0 - fr), 0.0).b);
    c += textureSampleLevel(glow_t, smp, o.uv, 0.0).rgb * reel.dev.y;
    c *= frame.focus.z * reel.dev.x;
    c *= max(1.0 - dot(q, q) * reel.dev.z, 0.0);
    var v = tone(c);
    // Contrast about a middle grey, then colour for shadows and lights.
    v = mix(v, v * v * (3.0 - 2.0 * v), reel.lift.w);
    v = v * reel.gain.rgb + reel.lift.rgb * (1.0 - v) * (1.0 - v);
    v = mix(vec3f(luma(v)), v, reel.gain.w);
    return vec4f(saturate(v), 1.0);
}
