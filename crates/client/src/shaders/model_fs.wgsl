// Fragment side of model.wgsl (needs lighting.wgsl).

struct Looked { s: Surface, a: f32 }

fn surface(o: VOut, front: bool, px: vec2f) -> Looked {
    let i = insts[o.inst];
    let c = textureSample(tex_c, smp_rep, o.uv_aux.xy);
    let m = textureSample(tex_n, smp_rep, o.uv_aux.xy);
    var ng = normalize(o.normal);
    let two = o.kind == LEAF || o.kind == WING || o.kind == HAIR || o.kind == FIBRE;
    if (two && !front) { ng = -ng; }
    let t_raw = o.tangent.xyz - ng * dot(ng, o.tangent.xyz);
    let t_len2 = dot(t_raw, t_raw);
    let fallback_axis = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(ng.x) > 0.9);
    let tx = select(normalize(fallback_axis - ng * dot(ng, fallback_axis)), t_raw * inverseSqrt(max(t_len2, 1e-6)), t_len2 > 1e-6);
    let bx = cross(ng, tx) * o.tangent.w;
    var tn = vec3f(m.xy * 2.0 - 1.0, 0.0);
    tn.z = sqrt(max(1.0 - dot(tn.xy, tn.xy), 0.04));
    var s: Surface;
    s.pos = o.world;
    s.ng = ng;
    s.n = normalize(tx * tn.x + bx * tn.y + ng * tn.z);
    s.albedo = c.rgb;
    s.rough = clamp(m.b, 0.05, 1.0);
    s.ao = m.a;
    s.kind = o.kind;
    s.aux = o.uv_aux.z;
    s.px = px;
    s.contact = 1.0;
    s.f0 = vec3f(0.04);
    if ((i.mask.y & F_SHADE) != 0u) {
        s.albedo = mix(vec3f(luma(s.albedo)), s.albedo, 0.86) * i.tint.rgb;
    } else if (o.kind != WING) {
        // Paint keeps some of the shading of what it covers.
        let k = c.a * 0.94;
        s.albedo = mix(s.albedo, i.tint.rgb * (0.72 + 0.5 * luma(c.rgb)), k);
        s.f0 = mix(s.f0, vec3f(0.05), k);
    }
    switch (o.kind) {
        case 0u, 2u: { s.f0 = vec3f(0.045); }
        case 7u, 8u: {
            // Each people builds from its own soil.
            let h = i.look.w;
            let t = select(vec3f(1.0), select(vec3f(1.16, 0.93, 0.80), select(vec3f(0.82, 0.86, 0.92), select(vec3f(1.12, 1.10, 1.02), vec3f(0.94, 1.08, 0.86), h > 3.5), h > 2.5), h > 1.5), h > 0.5);
            s.albedo *= mix(t, vec3f(1.0), c.a);
            s.f0 = vec3f(0.028);
        }
        case 12u: { s.f0 = s.albedo; }
        case 4u: { s.rough = max(s.rough, 0.5); }
        default: {}
    }
    let soaked = bitcast<f32>(frame.counts.z);
    if (soaked > 0.0 && o.kind != WING && o.kind != GLOW) {
        // Whatever faces the sky is wet; porous stuff darkens as well.
        let up = saturate(s.n.y * 0.7 + 0.4) * soaked;
        let drinks = select(0.10, 0.36, o.kind == EARTH || o.kind == FIBRE || o.kind == STONE || o.kind == HAIR);
        s.albedo *= 1.0 - drinks * up;
        s.rough = mix(s.rough, s.rough * 0.40 + 0.05, up * 0.85);
    }
    return Looked(s, c.a);
}

struct FOut { @location(0) color: vec4f }

fn picture(o: VOut, front: bool) -> FOut {
    let i = insts[o.inst];
    let seen = surface(o, front, o.clip.xy);
    let s = seen.s;
    var c = shade(s);
    var alpha = 1.0;
    if (o.kind == GLOW) {
        let fl = 1.0 - s.aux * 0.5 * (0.5 + 0.5 * sin(frame.eye.w * 9.0 + s.pos.x * 7.0 + sin(frame.eye.w * 5.3) * 2.0));
        c = c * 0.3 + s.albedo * i.look.z * 7.0 * fl;
    }
    if (o.kind == WING) {
        let v = normalize(frame.eye.xyz - s.pos);
        c += film(abs(dot(v, s.n)), 1.6) * 0.10 * luma(c);
        alpha = saturate(seen.a + pow(1.0 - abs(dot(v, s.n)), 4.0) * 0.4);
    }
    // A blow landed: a short, slight blush.
    c = mix(c, c * 1.30 + vec3f(0.10, 0.02, 0.012), i.look.y * 0.45);
    let rim = pow(1.0 - saturate(dot(normalize(frame.eye.xyz - s.pos), s.n)), 3.0);
    c += i.tint.rgb * i.tint.w * (rim * 1.1 + 0.05);
    if ((i.mask.y & (F_GHOST_OK | F_GHOST_BAD)) != 0u) {
        let g = select(vec3f(1.0, 0.16, 0.08), vec3f(0.35, 1.0, 0.45), (i.mask.y & F_GHOST_OK) != 0u);
        c = mix(c, g * (0.35 + luma(c)), 0.55) + g * rim * 0.6;
        alpha = 0.62;
        return FOut(vec4f(c, alpha));
    }
    c = haze(veil(c, s.pos), s.pos);
    return FOut(vec4f(c, alpha));
}

@fragment
fn fs_main(o: VOut, @builtin(front_facing) front: bool) -> FOut {
    return picture(o, front);
}
@fragment
fn fs_cut(o: VOut, @builtin(front_facing) front: bool) -> FOut {
    let i = insts[o.inst];
    if (dissolved(o.world.y - i.pos.y, i.look.x, o.world.xz)) { discard; }
    return picture(o, front);
}

// Units hidden behind grass and buildings show as a faint wash of their colour.
@fragment
fn fs_xray(o: VOut) -> FOut {
    // What is dug into the ground is not hidden behind anything.
    if (o.world.y < height_at(o.world.xz) + 0.05) { discard; }
    let i = insts[o.inst];
    let v = normalize(frame.eye.xyz - o.world);
    let rim = pow(1.0 - abs(dot(v, normalize(o.normal))), 1.5);
    return FOut(vec4f(i.tint.rgb * (0.30 + rim * 0.7), 1.0) * 0.55);
}
