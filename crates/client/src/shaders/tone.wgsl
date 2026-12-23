// AgX-style curve (sixth-order fit published by Benjamin Wrensch, MIT), then our own grade.
fn tone(x: vec3f) -> vec3f {
    let m = mat3x3f(0.842, 0.042, 0.042, 0.078, 0.878, 0.079, 0.080, 0.080, 0.879);
    var v = m * x;
    v = clamp((log2(max(v, vec3f(1e-6))) + 11.6) / 15.4, vec3f(0.0), vec3f(1.0));
    let v2 = v * v;
    let v4 = v2 * v2;
    v = 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
    // Grade: deeper, warmer, a little more colour than reality.
    let l = luma(v);
    v = pow(max(v, vec3f(0.0)), vec3f(1.12, 1.12, 1.16));
    v = mix(vec3f(luma(v)), v, 1.24);
    let inv = mat3x3f(1.197, -0.053, -0.055, -0.098, 1.152, -0.098, -0.099, -0.099, 1.153);
    return saturate(inv * v);
}
