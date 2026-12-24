// What stands in for the parts of INSTAR's picture that Spawn keeps otherwise.
var<uniform> inNums: vec4f;      // where the waters begin, 1 / size of the picture as the game knows it
var<private> info: ModelInfo;
var<private> skin: u32;
var<private> which: u32;
var<storage, read> inClutter: array<Inst>;
var<storage, read> inDecals: array<Decal>;
var<storage, read> inGround: array<u32>;
var<storage, read> inShapes: array<vec4f>;
var<storage, read> inVerts: array<u32>;
var<storage, read> inIndex: array<u32>;
var<storage, read> inPieces: array<vec4u>;
fn inst_of(i: u32) -> Inst { if (i >= 1048576u) { return inClutter[i - 1048576u]; } return insts[i]; }
fn decal_of(i: u32) -> Decal { return inDecals[which * 4096u + i]; }
fn ground_at(p: vec2i) -> u32 { let i = u32(p.y * 256 + p.x); return (inGround[i >> 2u] >> ((i & 3u) * 8u)) & 255u; }

// ---- Pictures. Every size of them is a sheet of its own, and two sizes are mixed by how small a texel is.
fn light_of(c: vec4f) -> vec4f { return vec4f(select(pow((c.rgb + 0.055) / 1.055, vec3f(2.4)), c.rgb / 12.92, c.rgb <= vec3f(0.04045)), c.a); }
fn size_of(dx: vec2f, dy: vec2f, w: f32) -> f32 { return log2(max(sqrt(max(length(dx) * length(dy), max(dot(dx, dx), dot(dy, dy)) * 0.25)) * w, 1e-6)); }
fn skin_c(uv: vec2f) -> vec4f {
  let l = size_of(dpdx(uv), dpdy(uv), 1024.0);
  if (l < 1.0 && skin < 16u) { return light_of(mix(textureSampleLevel(inSkinC1024, repeatSampler, uv, skin, 0.0), textureSampleLevel(inSkinC512, repeatSampler, uv, skin, 0.0), saturate(l))); }
  if (l < 3.0) { return light_of(mix(textureSampleLevel(inSkinC512, repeatSampler, uv, skin, 0.0), textureSampleLevel(inSkinC128, repeatSampler, uv, skin, 0.0), saturate((l - 1.0) * 0.5))); }
  return light_of(mix(textureSampleLevel(inSkinC128, repeatSampler, uv, skin, 0.0), textureSampleLevel(inSkinC32, repeatSampler, uv, skin, 0.0), saturate((l - 3.0) * 0.5)));
}
fn skin_n(uv: vec2f) -> vec4f {
  let l = size_of(dpdx(uv), dpdy(uv), 1024.0);
  if (l < 1.0 && skin < 16u) { return mix(textureSampleLevel(inSkinN1024, repeatSampler, uv, skin, 0.0), textureSampleLevel(inSkinN512, repeatSampler, uv, skin, 0.0), saturate(l)); }
  if (l < 3.0) { return mix(textureSampleLevel(inSkinN512, repeatSampler, uv, skin, 0.0), textureSampleLevel(inSkinN128, repeatSampler, uv, skin, 0.0), saturate((l - 1.0) * 0.5)); }
  return mix(textureSampleLevel(inSkinN128, repeatSampler, uv, skin, 0.0), textureSampleLevel(inSkinN32, repeatSampler, uv, skin, 0.0), saturate((l - 3.0) * 0.5));
}
fn ground_soft(uv: vec2f, id: u32, l: f32) -> vec4f { return light_of(mix(textureSampleLevel(inGroundC256, repeatSampler, uv, id, 0.0), textureSampleLevel(inGroundC64, repeatSampler, uv, id, 0.0), 0.25)); }
fn ground_c_at(uv: vec2f, id: u32, dx: vec2f, dy: vec2f) -> vec4f {
  let l = size_of(dx, dy, 1024.0);
  if (l < 2.0) { return light_of(mix(textureSampleLevel(inGroundC1024, repeatSampler, uv, id, 0.0), textureSampleLevel(inGroundC256, repeatSampler, uv, id, 0.0), saturate(l * 0.5))); }
  return light_of(mix(textureSampleLevel(inGroundC256, repeatSampler, uv, id, 0.0), textureSampleLevel(inGroundC64, repeatSampler, uv, id, 0.0), saturate((l - 2.0) * 0.5)));
}
fn ground_n_at(uv: vec2f, id: u32, dx: vec2f, dy: vec2f) -> vec4f {
  let l = size_of(dx, dy, 1024.0);
  if (l < 2.0) { return mix(textureSampleLevel(inGroundN1024, repeatSampler, uv, id, 0.0), textureSampleLevel(inGroundN256, repeatSampler, uv, id, 0.0), saturate(l * 0.5)); }
  return mix(textureSampleLevel(inGroundN256, repeatSampler, uv, id, 0.0), textureSampleLevel(inGroundN64, repeatSampler, uv, id, 0.0), saturate((l - 2.0) * 0.5));
}
fn leaf_c_at(uv: vec2f, id: u32) -> vec4f { return light_of(mix(textureSampleLevel(inLeafC512, linearSampler, uv, id, 0.0), textureSampleLevel(inLeafC128, linearSampler, uv, id, 0.0), saturate(size_of(dpdx(uv), dpdy(uv), 512.0) * 0.5))); }
fn leaf_n_at(uv: vec2f, id: u32) -> vec4f { return mix(textureSampleLevel(inLeafN512, linearSampler, uv, id, 0.0), textureSampleLevel(inLeafN128, linearSampler, uv, id, 0.0), saturate(size_of(dpdx(uv), dpdy(uv), 512.0) * 0.5)); }
fn leaf_soft(uv: vec2f, id: u32, l: f32) -> vec4f { return textureSampleLevel(inLeafC128, linearSampler, uv, id, 0.0); }
fn fow_at(uv: vec2f, l: f32) -> vec4f { return textureSampleLevel(inSight, linearSampler, clamp(uv * frame.map.xy, vec2f(0.5), frame.map.xy - 0.5) / 256.0, 0.0); }
fn env_one(uv: vec2f, k: u32) -> vec4f {
  switch (k) {
    case 0u: { return textureSampleLevel(inSky0, repeatSampler, uv, 0.0); }
    case 1u: { return textureSampleLevel(inSky1, repeatSampler, uv, 0.0); }
    case 2u: { return textureSampleLevel(inSky2, repeatSampler, uv, 0.0); }
    case 3u: { return textureSampleLevel(inSky3, repeatSampler, uv, 0.0); }
    case 4u: { return textureSampleLevel(inSky4, repeatSampler, uv, 0.0); }
    default: { return textureSampleLevel(inSky5, repeatSampler, uv, 0.0); }
  }
}
fn env_at(uv: vec2f, l0: f32) -> vec4f { let l = clamp(l0, 0.0, 5.0); let k = floor(l); return mix(env_one(uv, u32(k)), env_one(uv, min(u32(k) + 1u, 5u)), l - k); }

// ---- The sun's picture: Spawn's own way of keeping depth, from what the game says lies there.
fn cast_seat(p: vec4f) -> vec3f { return vec3f(p.xy, 0.95 - 1.9 * saturate(p.z)); }
fn lit_seat(p: vec4f) -> vec4f {
  if (p.z <= 0.0 || p.z >= 1.0) { return vec4f(p.xy, 2.0, 1.0); }
  return vec4f(p.xy, project(cast_seat(p), inShade_camera).z, 1.0);
}

// ---- Shapes, read from the game's own memory
struct Seen { w: vec3f, n: vec3f, t: vec4f, uv: vec3f, kind: u32, who: u32, skin: u32, cut: vec3f, on: bool }
fn corner_of(o: u32) -> VIn {
  let a = inVerts[o + 5u]; let b = inVerts[o + 6u];
  return VIn(vec4f(unpack2x16unorm(inVerts[o]), unpack2x16unorm(inVerts[o + 1u])), vec4f(unpack2x16snorm(inVerts[o + 2u]), unpack2x16snorm(inVerts[o + 3u])), unpack2x16unorm(inVerts[o + 4u]),
    vec4u(a & 255u, (a >> 8u) & 255u, (a >> 16u) & 255u, a >> 24u), vec4u(b & 255u, (b >> 8u) & 255u, (b >> 16u) & 255u, b >> 24u));
}
fn turn_of(i: u32) -> u32 { return (inIndex[i >> 1u] >> ((i & 1u) * 16u)) & 0xffffu; }
// wings: 0 none of them, 1 nothing else, 2 all
fn shape(k: u32, j: u32, wings: u32) -> Seen {
  let p = inPieces[j]; let n = p.w & 1023u; let row = (p.w >> 10u) & 255u;
  var r: Seen;
  r.w = frame.eye.xyz;
  if (k >= n) { return r; }
  let v = corner_of((turn_of(p.x + k) + p.y) * 7u);
  let first = inVerts[(turn_of(p.x + k - k % 3u) + p.y) * 7u + 5u] >> 24u;
  let kind = first & 127u;
  if ((wings == 0u && kind == 3u) || (wings == 1u && kind != 3u)) { return r; }
  info = ModelInfo(inShapes[row * 3u], inShapes[row * 3u + 1u]);
  let i = inst_of(p.z);
  let q = place(v, i);
  if (q.hide) { return r; }
  r.w = q.world; r.n = q.n; r.t = vec4f(q.t, select(1.0, -1.0, (first & 128u) != 0u)); r.uv = vec3f(v.uv, v.pos_aux.w);
  r.kind = kind; r.who = p.z; r.skin = u32(inShapes[row * 3u + 2u].x + 0.5); r.cut = vec3f(q.world.y - i.pos.y, i.look.x, f32((p.w >> 30u) & 1u)); r.on = true;
  return r;
}
fn paint(w: vec3f, n: vec3f, t: vec4f, uv: vec3f, ids: vec3f, px: vec2f, front: bool) -> vec4f {
  skin = u32(ids.z + 0.5);
  let who = u32(ids.y + 0.5);
  return picture(VOut(vec4f(px, 0.0, 1.0), w, n, t, uv, u32(ids.x + 0.5), who), front).color;
}
fn gone(who: f32, w: vec3f) -> bool { let i = inst_of(u32(who + 0.5)); return dissolved(w.y - i.pos.y, i.look.x, w.xz); }
struct Cast { at: vec3f, q: vec2f, cut: vec3f, xz: vec2f }
fn cast_shape(k: u32, j: u32) -> Cast {
  let s = shape(k, j, 0u);
  if (!s.on) { return Cast(vec3f(3.0, 3.0, 0.0), vec2f(3.0), vec3f(0.0), vec2f(0.0)); }
  let p = frame.light_vp * vec4f(s.w, 1.0);
  return Cast(cast_seat(p), p.xy, s.cut, s.w.xz);
}
fn casts(q: vec2f, cut: vec3f, xz: vec2f) -> bool { return all(abs(q) <= vec2f(1.0)) && !(cut.z > 0.5 && dissolved(cut.x, cut.y, xz)); }

// ---- The ground, 64 squares a piece
fn land(k: u32, j: u32) -> vec3f {
  let n = u32(chunks[0].w); let per = n * n / 64u;
  let q = (j % per) * 64u + k / 6u; let x = q % n; let y = q / n; let a = y * (n + 1u) + x; let b = a + n + 1u;
  var even = array<u32, 6>(a, b, a + 1u, a + 1u, b, b + 1u);
  var odd = array<u32, 6>(a, b, b + 1u, a, b + 1u, a + 1u);
  return ground_pos(select(odd[k % 6u], even[k % 6u], (x + y) % 2u == 0u), j / per);
}
fn cast_land(k: u32, j: u32) -> Cast { let p = frame.light_vp * vec4f(land(k, j), 1.0); return Cast(cast_seat(p), p.xy, vec3f(0.0), vec2f(0.0)); }
fn paint_land(w: vec3f, px: vec2f) -> vec4f { return fs_ground(TOut(vec4f(px, 0.0, 1.0), w)); }
fn paint_water(w: vec3f, px: vec2f) -> vec4f { return fs_water(WOut(vec4f(px, 0.0, 1.0), w)); }
fn mark(k: u32, j: u32, w: u32) -> COut { which = w; if (w == 0u) { return vs_mark(k, j); } if (w == 1u) { return vs_wide(k, j); } return vs_leaf(k, j); }
fn paint_mark(w: vec3f, uv: vec2f, i: f32, px: vec2f, list: u32) -> vec4f { which = list; let o = COut(vec4f(px, 0.0, 1.0), w, uv, u32(i + 0.5)); if (list == 2u) { return fs_leaf(o); } return fs_mark(o); }

// ---- The last steps, from what Spawn has drawn
fn tap(uv: vec2f) -> vec3f { return scene(uv).rgb; }
fn ray_of(uv: vec2f) -> vec3f {
  let side = normalize(cross(frame.fwd.xyz, vec3f(0.0, 1.0, 0.0))); let up = cross(side, frame.fwd.xyz);
  let q = (uv - 0.5) * vec2f(frame.screen.x * frame.screen.w, -1.0) / frame.focus.w;
  return frame.fwd.xyz + side * q.x + up * q.y;
}
fn view_z(px: vec2i) -> f32 { let uv = (vec2f(px) + 0.5) * frame.screen.zw; return depth(uv) / length(ray_of(uv)); }
fn world_at(uv: vec2f) -> vec3f { return frame.eye.xyz + normalize(ray_of(uv)) * min(depth(uv), 4000.0); }
fn bright_at(uv: vec2f) -> f32 { let l = luma(max(tap(uv), vec3f(0.0))) * frame.focus.z; return sqrt(l / (1.0 + l)); }
// How much of the light from all sides finds its way into nooks, as the game measures it. Here it darkens the finished light a little.
fn shade_of(uv: vec2f) -> f32 {
  if (frame.opts.x < 0.5) { return 1.0; }
  return mix(1.0, nook(uv), 0.62);
}
fn nook(uv: vec2f) -> f32 {
  let e = frame.screen.zw * 1.5; let p = world_at(uv);
  let r = world_at(uv + vec2f(e.x, 0.0)) - p; let l = p - world_at(uv - vec2f(e.x, 0.0)); let d = world_at(uv + vec2f(0.0, e.y)) - p; let u = p - world_at(uv - vec2f(0.0, e.y));
  let dx = select(l, r, dot(r, r) < dot(l, l)); let dy = select(u, d, dot(d, d) < dot(u, u));
  let n = normalize(cross(dy, dx)); let dist = distance(frame.eye.xyz, p);
  let px = clamp(0.55 * frame.focus.w * frame.screen.y / dist, 6.0, 160.0); let rnd = ign(uv * frame.screen.xy);
  var occ = 0.0;
  for (var i = 0; i < 4; i++) {
    let a = (f32(i) + rnd) * PI / 4.0; let dir = vec2f(cos(a), sin(a));
    for (var side = -1.0; side < 2.0; side += 2.0) {
      var top = 0.10;
      for (var s = 0; s < 4; s++) {
        let k = (f32(s) + 0.35 + 0.65 * fract(rnd * 7.13 + f32(i) * 0.37)) / 4.0;
        let w = world_at(uv + dir * side * px * k * k * frame.screen.zw) - p; let len = length(w);
        let fall = saturate(1.0 - len / 0.77); let was = top;
        top = max(top, dot(w, n) / max(len, 1e-4) * fall + 0.10 * (1.0 - fall));
        occ += max(top - was, 0.0);
      }
    }
  }
  return saturate(1.0 - occ / 4.0 * 0.72);
}
// Edges without steps: along each border between light and dark, the picture is read a little to the side,
// as far as the step it belongs to asks (after Timothy Lottes' FXAA).
fn smoothed(uv: vec2f) -> vec3f {
  let e = frame.screen.zw; let m = bright_at(uv);
  let n = bright_at(uv - vec2f(0.0, e.y)); let s = bright_at(uv + vec2f(0.0, e.y)); let w = bright_at(uv - vec2f(e.x, 0.0)); let o = bright_at(uv + vec2f(e.x, 0.0));
  let hi = max(m, max(max(n, s), max(w, o))); let span = hi - min(m, min(min(n, s), min(w, o)));
  if (span < max(0.03, hi * 0.11)) { return tap(uv); }
  let nw = bright_at(uv - e); let se = bright_at(uv + e); let no = bright_at(uv + vec2f(e.x, -e.y)); let sw = bright_at(uv + vec2f(-e.x, e.y));
  let flat_ = abs(n + s - 2.0 * m) * 2.0 + abs(no + se - 2.0 * o) + abs(nw + sw - 2.0 * w) >= abs(w + o - 2.0 * m) * 2.0 + abs(nw + no - 2.0 * n) + abs(sw + se - 2.0 * s);
  let l1 = select(w, n, flat_); let l2 = select(o, s, flat_); let first = abs(l1 - m) >= abs(l2 - m);
  let off = select(vec2f(e.x, 0.0), vec2f(0.0, e.y), flat_) * select(1.0, -1.0, first);
  let half = 0.5 * (m + select(l2, l1, first)); let steep = 0.25 * max(abs(l1 - m), abs(l2 - m));
  let along = select(vec2f(0.0, e.y), vec2f(e.x, 0.0), flat_); let at = uv + off * 0.5;
  var a = 0.0; var b = 0.0; var da = 0.0; var db = 0.0; var ea = false; var eb = false;
  for (var i = 0; i < 10; i++) {
    let go = select(select(1.0, 2.0, i > 3), 4.0, i > 7);
    if (!ea) { a += go; da = bright_at(at - along * a) - half; ea = abs(da) >= steep; }
    if (!eb) { b += go; db = bright_at(at + along * b) - half; eb = abs(db) >= steep; }
    if (ea && eb) { break; }
  }
  let good = (select(db, da, a < b) < 0.0) != (m - half < 0.0);
  let shift = select(0.0, 0.5 - min(a, b) / (a + b), good);
  let mean = (2.0 * (n + s + w + o) + nw + no + sw + se) / 12.0; let q = smoothstep(0.0, 1.0, saturate(abs(mean - m) / span));
  return tap(uv + off * max(shift, q * q * 0.6));
}
var<private> glow: vec3f;
// `c` is the picture with Spawn's glow around what is bright, folded into 0 to 1 (see `tonemap`). The game's own last step does the rest.
fn finish(c: vec3f, uv: vec2f) -> vec3f {
  let k = min(c, vec3f(0.995));
  glow = max(k / (1.0 - k) - tap(uv), vec3f(0.0)) * 4.0;
  return light_of(vec4f(fs_final(Full(vec4f(uv * frame.screen.xy, 0.0, 1.0), uv)).rgb, 1.0)).rgb;
}
fn glows(c: vec3f) -> vec3f { return c * smoothstep(0.75, 2.2, luma(c)); }
const CLEAR = vec4f(0.25, 0.6, 0.0, 0.01);
// An insect behind something. What hides it has to stand well before it, or it is only its own other side.
fn behind(w: vec3f, n: vec3f, who: f32, uv: vec2f, far: f32) -> vec4f {
  let gap = far - depth(uv);
  if (gap < 0.9 || w.y < height_at(w.xz) + 0.05) { return vec4f(0.0); }
  let i = inst_of(u32(who + 0.5)); let rim = pow(1.0 - abs(dot(normalize(frame.eye.xyz - w), normalize(n))), 1.5);
  return vec4f(pow(min(i.tint.rgb * (0.30 + rim * 0.7), vec3f(1.0)), vec3f(1.0 / 2.2)), 0.30 * smoothstep(0.9, 1.3, gap));
}
