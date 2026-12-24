// The parts of the picture, as Spawn wants them: a file for each. build.mjs writes them.
const ONE = 'one', LESS = 'one-minus-src-alpha', over = (src) => ({ color: { srcFactor: src, dstFactor: LESS }, alpha: { srcFactor: ONE, dstFactor: LESS } });
const file = (note, name, n, shader, pipeline, more = '') => `// ${note}\n// Made by spawn/parts.mjs. Do not edit.\n${more}export const schema = { count: "u32" };\nexport const local = true;\nexport const vertexCount = ${n};\nexport const instances = "${name}_count";\nexport const pointerEvents = "none";\n${pipeline ? `export const pipeline = ${JSON.stringify(pipeline)};\n` : ''}export const shader = \`\n${shader.trim()}\n\`;\n`;
const QUIET = '@diagnostic(off, derivative_uniformity) ';
const shape = (from, wings, before, after) => `
struct VertexOutput { at: vec3f, n: vec3f, t: vec4f, uv: vec3f, ids: vec3f }
fn vertex(v: VertexInput, k: Thing, j: u32) -> VertexOutput { let s = in_shape(v.vertexIndex, j + ${from}u, ${wings}u); return VertexOutput(in_seat(s.w), s.n, s.t, s.uv, vec3f(f32(s.kind), f32(s.who), f32(s.skin))); }
${QUIET}fn fragment(c: VertexOutput) -> vec4f { let w = in_home(c.at); ${before ?? ''}return ${after ?? 'vec4f(in_paint(w, c.n, c.t, c.uv, c.ids, c.pixel, c.frontFacing).rgb, 1.0)'}; }`;
const cast = (call) => `
struct VertexOutput { at: vec3f, q: vec2f, cut: vec3f, xz: vec2f }
fn vertex(v: VertexInput, k: Thing, j: u32) -> VertexOutput { let o = ${call}; return VertexOutput(o.at, o.q, o.cut, o.xz); }
fn inCasts(c: VertexOutput) -> bool { return in_casts(c.q, c.cut, c.xz); }
fn fragment(c: VertexOutput) -> vec4f { return vec4f(1.0); }`;
const drops = (vs, fs) => `
struct VertexOutput { at: vec3f, uv: vec2f, m: vec4f }
fn vertex(v: VertexInput, k: Thing, j: u32) -> VertexOutput { let o = ${vs}(v.vertexIndex, j); return VertexOutput(in_seat(o.clip.xyz), o.uv, o.k); }
${QUIET}fn fragment(c: VertexOutput) -> vec4f { return ${fs}(in_ROut(vec4f(c.pixel, 0.0, 1.0), c.uv, c.m, in_home(c.at))); }`;
const paint = 'in_paint(w, c.n, c.t, c.uv, c.ids, c.pixel, c.frontFacing)';
export function parts(PARTS) {
  const at = (k) => PARTS[k][0], glass = { depthWriteEnabled: false, blend: over(ONE) };
  const mark = (w) => `
struct VertexOutput { at: vec3f, uv: vec2f, i: f32 }
fn vertex(v: VertexInput, k: Thing, j: u32) -> VertexOutput { let o = in_mark(v.vertexIndex, j, ${w}u); return VertexOutput(in_seat(o.clip.xyz), o.uv, f32(j)); }
${QUIET}fn fragment(c: VertexOutput) -> vec4f { return in_paint_mark(in_home(c.at), c.uv, c.i, c.pixel, ${w}u); }`;
  return {
    insolid: file('Mounds, plants and insects.', 'insolid', 384, shape(at('solid'), 0)),
    incut: file('What is being built or falls to pieces.', 'incut', 384, shape(at('cut'), 0, 'if (in_gone(c.ids.y, w)) { discard; } ')),
    inlitter: file('Loose litter on the ground.', 'inlitter', 192, shape(at('litter'), 0)),
    inwing: file('Wings, to be looked through.', 'inwing', 384, shape(at('wing'), 1, '', paint), { depthWriteEnabled: false, blend: over('src-alpha') }),
    inghost: file('What might be built here.', 'inghost', 384, shape(at('ghost'), 2, '', paint), { blend: over('src-alpha') }),
    inxray: file('Insects behind something: a wash of their colour, over the finished picture.', 'inxray', 384, `
struct VertexOutput { at: vec3f, n: vec3f, who: f32 }
fn vertex(v: VertexInput, k: Thing, j: u32) -> VertexOutput { let s = in_shape(v.vertexIndex, j + ${at('unit')}u, 0u); return VertexOutput(in_seat(s.w), s.n, f32(s.who)); }
fn overlay(c: VertexOutput) -> vec4f { return in_behind(in_home(c.at), c.n, c.who, c.pixel / mainCamera.resolution, distance(c.at, mainCamera.at)); }`, { depthWriteEnabled: false, depthCompare: 'always' }),
    inland: file('The ground, 64 squares a piece.', 'inland', 384, `
struct VertexOutput { at: vec3f }
fn vertex(v: VertexInput, k: Thing, j: u32) -> VertexOutput { return VertexOutput(in_seat(in_land(v.vertexIndex, j))); }
${QUIET}fn fragment(c: VertexOutput) -> vec4f { return in_paint_land(in_home(c.at), c.pixel); }`),
    inwater: file('Water.', 'inwater', 6, `
struct VertexOutput { at: vec3f }
fn vertex(v: VertexInput, k: Thing, j: u32) -> VertexOutput { return VertexOutput(in_seat(in_vs_water(v.vertexIndex, j).world)); }
${QUIET}fn fragment(c: VertexOutput) -> vec4f { return in_paint_water(in_home(c.at), c.pixel); }`, glass),
    inleaves: file('Fallen leaves.', 'inleaves', 3456, mark(2), glass), inmarks: file('Marks on the ground.', 'inmarks', 384, mark(0), glass), inwides: file('Wide marks on the ground.', 'inwides', 9600, mark(1), glass),
    inmotes: file('Dust, sparks and smoke.', 'inmotes', 6, `
struct VertexOutput { at: vec3f, uv: vec2f, i: f32 }
fn vertex(v: VertexInput, k: Thing, j: u32) -> VertexOutput { let o = in_vs_mote(v.vertexIndex, j); return VertexOutput(in_seat(o.world), o.uv, f32(j)); }
${QUIET}fn fragment(c: VertexOutput) -> vec4f { return in_fs_mote(in_POut(vec4f(c.pixel, 0.0, 1.0), c.uv, in_home(c.at), u32(c.i + 0.5))); }`, glass),
    insplash: file('Where drops land.', 'insplash', 6, drops('in_vs_splash', 'in_fs_splash'), glass), inrain: file('Rain.', 'inrain', 6, drops('in_vs_rain', 'in_fs_rain'), glass),
    inbars: file('Bars over insects and mounds, on the finished picture.', 'inbars', 6, `
struct VertexOutput { at: vec3f, uv: vec2f, i: f32 }
fn vertex(v: VertexInput, k: Thing, j: u32) -> VertexOutput {
  let o = in_vs_bar(v.vertexIndex, j); let t = tan(mainCamera.fov * 0.5); let r = mainCamera.resolution;
  return VertexOutput(mainCamera.at + mainCamera.forward + (mainCamera.up * o.pos.y + mainCamera.right * o.pos.x * r.x / r.y) * t, o.uv, f32(j));
}
fn overlay(c: VertexOutput) -> vec4f { return in_fs_bar(in_BOut(vec4f(c.pixel, 0.0, 1.0), c.uv, u32(c.i + 0.5))); }`, { depthWriteEnabled: false, depthCompare: 'always' }),
    incast: file('Everything that throws a shadow, as the sun sees it.', 'incast', 384, cast(`in_cast_shape(v.vertexIndex, j + ${at('cast')}u)`)),
    incastland: file('The ground, as the sun sees it.', 'incastland', 384, cast('in_cast_land(v.vertexIndex, j)')),
    inmap: `// The little map: a picture the page paints, laid where the page has room for it.
import { over } from "./page/dom.js";
export const schema = { count: "u32", x: "f32", y: "f32", w: "f32", h: "f32" };
export const local = true;
export const vertexCount = 6;
export const instances = "inmap_count";
export const pointerEvents = "none";
export const pipeline = { depthCompare: "always", depthWriteEnabled: false };
export const textures = { inMapPic: { source: over.real } };
export const shader = \`
struct VertexOutput { at: vec3f, uv: vec2f }
fn vertex(v: VertexInput, k: Thing, j: u32) -> VertexOutput {
  var q = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let g = q[v.vertexIndex]; let u = vec2f(inmap_x(k), inmap_y(k)) + (g * 1.06 - 0.03) * vec2f(inmap_w(k), inmap_h(k)); let r = mainCamera.resolution;
  return VertexOutput(mainCamera.at + mainCamera.forward + (mainCamera.up * (1.0 - 2.0 * u.y) + mainCamera.right * (2.0 * u.x - 1.0) * r.x / r.y) * tan(mainCamera.fov * 0.5), g * 1.06 - 0.03);
}
fn overlay(c: VertexOutput) -> vec4f {
  let d = abs(c.uv.x - 0.5) + abs(c.uv.y - 0.5); if (d > 0.53) { return vec4f(0.0); }
  let p = textureSampleLevel(inMapPic, linearSampler, c.uv, 0.0); let on = p.a * step(d, 0.5);
  return vec4f(mix(vec3f(0.024, 0.016, 0.012), p.rgb, on), 1.0);
}
\`;
`,
  };
}
