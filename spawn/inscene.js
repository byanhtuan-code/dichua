// Shared by everything of INSTAR that Spawn draws: its memory, its pictures and its paint.
import { side } from "./inshade.js";
import { drawn, kept, pics, fresh, pieces, PARTS } from "./device.js";
/** Where the waters begin among the ground's pieces, and how large the game thinks its picture is. */
const nums = new Float32Array(4);
export const buffers = { in_frame: kept.frame, in_insts: kept.instances, inClutter: kept.clutter, in_bones: kept.bones, in_chunks: kept.chunks, inDecals: kept.decals, in_motes: kept.motes, in_bars: kept.bars, inVerts: kept.verts, inIndex: kept.index, inShapes: kept.shapes, inGround: kept.ground, inPieces: pieces, inNums: nums };
const sky = (k) => ({ source: pics.sky[k], size: [256 >> k, 128 >> k], format: "rgba16float" });
export const textures = {
  /*SHEETS*/
  inHeight: { source: pics.heights, size: [1024, 1024], format: "r32float" }, inSight: { source: pics.sight, size: [256, 256], format: "rgba8unorm" }, inDapple: { source: pics.dapple, size: [512, 512], format: "rgba8unorm" },
  inSky0: sky(0), inSky1: sky(1), inSky2: sky(2), inSky3: sky(3), inSky4: sky(4), inSky5: sky(5),
};
const OF = { instances: kept.instances, clutter: kept.clutter, bones: kept.bones, chunks: kept.chunks, decals: kept.decals, motes: kept.motes, bars: kept.bars, verts: kept.verts, index: kept.index, shapes: kept.shapes, ground: kept.ground };
const dpr = () => globalThis.devicePixelRatio || 1;
/** Every frame, after the game has drawn. */
export function tell() {
  const f = kept.frame;
  if (fresh.has("frame")) {
    nums[0] = drawn.waterAt; nums[1] = f[66]; nums[2] = f[67];
    f[64] = canvas.width * dpr(); f[65] = canvas.height * dpr(); f[66] = 1 / f[64]; f[67] = 1 / f[65];
    f[77] *= 1 / f[76] / side; f[76] = 1 / side; // the sun's picture is ours, and of another size
    gpu.writeBuffer(f); gpu.writeBuffer(nums);
  }
  for (const [k, [a, b]] of fresh) if (OF[k] && b > a) gpu.writeBuffer(OF[k], a, b - a);
  if (fresh.has("heights")) gpu.writeTexture(pics.heights, [0, 0, 0], [1024, 1024, 1]);
  if (fresh.has("sight")) gpu.writeTexture(pics.sight, [0, 0, 0], [256, 256, 1]);
  if (fresh.has("dapple")) gpu.writeTexture(pics.dapple, [0, 0, 0], [512, 512, 1]);
  if (fresh.has("sky")) pics.sky.forEach((p, k) => gpu.writeTexture(p, [0, 0, 0], [256 >> k, 128 >> k, 1]));
  fresh.clear();
  for (const k in PARTS) if (drawn[k]) gpu.writeBuffer(pieces, PARTS[k][0] * 4, drawn[k] * 4);
}
/** All of it once more, for a graphics card that has only just come. */
export function afresh() { for (const k of Object.keys(OF)) fresh.set(k, [0, OF[k].length]); for (const k of ["heights", "sight", "dapple", "sky"]) fresh.set(k, [0, 1]); }
// Spawn's camera may be of another frame than the game's numbers. So everything is put before Spawn's camera
// where it lies before the game's: in_seat. in_home is the way back, for whoever asks where in the world that is.
export const shader = `/*INSTAR*/
fn in_wide() -> f32 { return tan(mainCamera.fov * 0.5) * in_frame.focus.w * 2.0; }
fn in_seat(p: vec3f) -> vec3f {
  let d = p - in_frame.eye.xyz; let r = normalize(cross(in_frame.fwd.xyz, vec3f(0.0, 1.0, 0.0))); let u = cross(r, in_frame.fwd.xyz);
  return mainCamera.at + (mainCamera.right * dot(d, r) + mainCamera.up * dot(d, u)) * in_wide() + mainCamera.forward * dot(d, in_frame.fwd.xyz);
}
fn in_home(p: vec3f) -> vec3f {
  let d = p - mainCamera.at; let r = normalize(cross(in_frame.fwd.xyz, vec3f(0.0, 1.0, 0.0))); let u = cross(r, in_frame.fwd.xyz);
  return in_frame.eye.xyz + (r * dot(d, mainCamera.right) + u * dot(d, mainCamera.up)) / in_wide() + in_frame.fwd.xyz * dot(d, mainCamera.forward);
}
fn tonemap(c: vec3f) -> vec3f { let k = max(c, vec3f(0.0)); return k / (1.0 + k); }
fn post(c: vec3f, uv: vec2f) -> vec3f { return in_finish(c, uv); }
fn bloom(c: vec3f) -> vec3f { return in_glows(c); }
`;
