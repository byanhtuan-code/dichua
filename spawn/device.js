// A graphics card that is not there. INSTAR talks to it as to the real one. What it is told is kept where Spawn can draw it from.
import { skins, totals } from "./page/files.js";
export const told = { calls: 0, draws: 0, lost: 0 };
export const limits = { maxTextureDimension1D: 8192, maxTextureDimension2D: 8192, maxTextureDimension3D: 2048, maxTextureArrayLayers: 256, maxBindGroups: 4, maxBindGroupsPlusVertexBuffers: 24, maxBindingsPerBindGroup: 1000, maxDynamicUniformBuffersPerPipelineLayout: 8, maxDynamicStorageBuffersPerPipelineLayout: 4, maxSampledTexturesPerShaderStage: 16, maxSamplersPerShaderStage: 16, maxStorageBuffersPerShaderStage: 8, maxStorageTexturesPerShaderStage: 4, maxUniformBuffersPerShaderStage: 12, maxUniformBufferBindingSize: 65536, maxStorageBufferBindingSize: 134217728, minUniformBufferOffsetAlignment: 256, minStorageBufferOffsetAlignment: 256, maxVertexBuffers: 8, maxBufferSize: 268435456, maxVertexAttributes: 16, maxVertexBufferArrayStride: 2048, maxInterStageShaderVariables: 16, maxColorAttachments: 8, maxColorAttachmentBytesPerSample: 32, maxComputeWorkgroupStorageSize: 16384, maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 256, maxComputeWorkgroupSizeY: 256, maxComputeWorkgroupSizeZ: 256, maxComputeWorkgroupsPerDimension: 65535, maxImmediateSize: 0 };

// ------------------------------------------------------------ The game's memory
const VERTEX = 28, INST = 28, DECAL = 12;
/** How many of each there is room for. */
export const ROOM = { instances: 16384, clutter: 262144, decals: 4096, motes: 8192, bars: 4096, chunks: 4096 };
export const kept = {
  frame: new Float32Array(228), instances: new Uint32Array(ROOM.instances * INST), clutter: new Uint32Array(ROOM.clutter * INST), bones: new Uint32Array((totals.bones + 16) * 4),
  chunks: new Float32Array(ROOM.chunks * 4), decals: new Float32Array(3 * ROOM.decals * DECAL), motes: new Float32Array(ROOM.motes * 16), bars: new Float32Array(ROOM.bars * 12),
  verts: new Uint32Array((totals.vertices + 512) * (VERTEX / 4)), index: new Uint32Array((totals.indices + 2048) / 2),
  /** Of each shape: its lower corner, its size, and where its picture lies. */
  shapes: new Float32Array(256 * 12), ground: new Uint32Array(256 * 256 / 4),
};
export const pics = {
  heights: new Float32Array(1024 * 1024), sight: new Uint8Array(256 * 256 * 4), dapple: new Uint8Array(512 * 512 * 4),
  sky: [0, 1, 2, 3, 4, 5].map((k) => new Uint16Array((256 >> k) * (128 >> k) * 4)),
};
/** What has changed since Spawn last heard: name -> [from, to) in the items of its array. */
export const fresh = new Map();
const soil = (name, from, to) => { const f = fresh.get(name); if (f) { f[0] = Math.min(f[0], from); f[1] = Math.max(f[1], to); } else fresh.set(name, [from, to]); };
const bytesOf = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
const raw = Object.fromEntries(Object.entries(kept).map(([k, a]) => [k, bytesOf(a)]));
/** Name of a buffer of the game's -> which array of ours, and from which byte. */
const SEATS = { frame: ["frame", 0], instances: ["instances", 0], clutter: ["clutter", 0], bones: ["bones", 0], chunks: ["chunks", 0], motes: ["motes", 0], bars: ["bars", 0], marks: ["decals", 0, 1], wides: ["decals", ROOM.decals * DECAL * 4, 1], leaves: ["decals", 2 * ROOM.decals * DECAL * 4, 1] };
const shapes = new Map(); let corners = 0, turns = 0, latest = null;
function newBuffer({ label, size, usage }) {
  const own = { label, size, usage, to: null, shape: null }, seat = SEATS[label]; if (seat) { own.to = seat[0]; own.at = seat[1]; own.end = seat[2] ? seat[1] + ROOM.decals * DECAL * 4 : raw[seat[0]].length; return own; }
  if (usage & 0x20) { // corners of a shape
    let s = shapes.get(label); if (!s) { s = { name: label, row: shapes.size, first: turns, base: corners, wings: new Map() }; shapes.set(label, s); corners += Math.ceil(size / VERTEX); const o = s.row * 12; kept.shapes[o + 8] = Math.max(0, skins.indexOf(label)); soil("shapes", o, o + 12); }
    latest = s; own.shape = s; own.to = "verts"; own.at = s.base * VERTEX; own.end = raw.verts.length;
  } else if (usage & 0x10 && shapes.has(label)) { const s = shapes.get(label); if (s.first === turns) turns += Math.ceil(size / 2); own.shape = s; own.to = "index"; own.at = s.first * 2; own.end = raw.index.length; }
  else if (label === "model info" && latest) { own.to = "shapes"; own.at = latest.row * 48; own.end = own.at + 32; }
  return own;
}
function keepBuffer(b, at, data, from = 0, size) {
  if (!b.to) return; const unit = data.BYTES_PER_ELEMENT ?? 1, src = ArrayBuffer.isView(data) ? bytesOf(data).subarray(from * unit) : new Uint8Array(data, from);
  const start = b.at + at, n = Math.min(size === undefined ? src.length : size * unit, b.end - start); if (n <= 0) { if (src.length) told.lost++; return; }
  raw[b.to].set(src.subarray(0, n), start); soil(b.to, start >> 2, (start + n + 3) >> 2);
}
const span = (s) => (Array.isArray(s) || ArrayBuffer.isView(s) ? [s[0], s[1] ?? 1] : [s.width, s.height ?? 1]);
function keepPicture({ texture, mipLevel = 0 }, data, layout, size) {
  const [w, h] = span(size), src = bytesOf(data).subarray(layout?.offset ?? 0), l = texture.label;
  if (l === "heights") { const o = bytesOf(pics.heights); for (let y = 0; y < h; y++) o.set(src.subarray(y * w * 4, (y + 1) * w * 4), y * 4096); soil("heights", 0, h); }
  else if (l === "sight") { for (let y = 0; y < h; y++) { pics.sight.set(src.subarray(y * w * 4, (y + 1) * w * 4), y * 1024); } soil("sight", 0, h); }
  else if (l === "ground id") { if (w * h > 1) for (let y = 0; y < h; y++) raw.ground.set(src.subarray(y * w, (y + 1) * w), y * 256); soil("ground", 0, kept.ground.length); }
  else if (l === "surroundings") { bytesOf(pics.sky[mipLevel]).set(src.subarray(0, w * h * 8)); soil("sky", 0, 6); }
  else if (l === "dapple") { for (let i = 0; i < w * h; i++) pics.dapple[i * 4] = src[i]; soil("dapple", 0, h); }
}
// ------------------------------------------------------------ What it draws
/** Shapes are drawn in pieces: first index, first corner, whose, and how many corners + which shape * 1024 (+ a flag for what grows or falls). */
export const PIECE = 384, SCRAP = 192, LITTER = 1 << 20, CUT = 1 << 30;
export const PARTS = { solid: [0, 49152], cut: [49152, 16384], ghost: [65536, 2048], wing: [67584, 8192], litter: [75776, 40960], cast: [116736, 65536], unit: [182272, 32768] };
export const pieces = new Uint32Array(215040 * 4);
export const drawn = { solid: 0, cut: 0, ghost: 0, wing: 0, litter: 0, cast: 0, unit: 0, land: 0, water: 0, waterAt: 0, marks: 0, wides: 0, leaves: 0, motes: 0, splash: 0, rain: 0, bars: 0, instances: 0, quads: 32, shade: 0 };
const clear = () => { for (const k in drawn) if (!/^(instances|quads|waterAt)$/.test(k)) drawn[k] = 0; };
function put(part, s, first, n, base, who, flag, step) {
  const [from, room] = PARTS[part];
  for (let i = 0; i < n; i += step) {
    if (drawn[part] >= room) { told.lost++; return; }
    const o = (from + drawn[part]++) * 4; pieces[o] = s.first + first + i; pieces[o + 1] = s.base + base; pieces[o + 2] = who; pieces[o + 3] = (Math.min(step, n - i) + s.row * 1024 + flag) >>> 0;
  }
}
/** Whether a piece has something of a wing in it: those are drawn a second time, to be looked through. */
function winged(s, first, n, base) {
  const key = first + base * 4194304; let l = s.wings.get(key); if (l) return l; l = [];
  for (let i = 0; i < n; i += PIECE) { for (let k = i; k < Math.min(n, i + PIECE); k++) { const at = s.first + first + k, v = s.base + base + ((kept.index[at >> 1] >>> ((at & 1) * 16)) & 0xffff); if (((kept.verts[v * 7 + 5] >>> 24) & 127) === 3) { l.push([i, Math.min(PIECE, n - i)]); break; } } }
  s.wings.set(key, l); return l;
}
const NAMES = { mark: "marks", "wide mark": "wides", "fallen leaf": "leaves", mote: "motes", splash: "splash", rain: "rain", bar: "bars" };
function keepDraw(t, k, a) {
  const p = t.pipe?.label ?? "", many = a[1] ?? 1;
  if (k === "draw") { const n = NAMES[p]; if (n) drawn[n] = many; else if (p === "water") { drawn.water = many; drawn.waterAt = a[3] ?? 0; } return; }
  const [n, , first = 0, base = 0, from = 0] = a;
  if (p === "shadow ground") { drawn.shade = many; return; }
  if (p === "ground") { drawn.land = many; drawn.quads = Math.round(Math.sqrt(n / 6)); return; }
  const s = t.shape; if (!s) return; const litter = t.litter ? LITTER : 0;
  if (t.label === "shadow") { const cut = p === "shadow cut" ? CUT : 0; for (let i = 0; i < many; i++) put("cast", s, first, n, base, from + i + litter, cut, PIECE); return; }
  if (t.label !== "scene") return;
  if (p === "x-ray") { for (let i = 0; i < many; i++) put("unit", s, first, n, base, from + i, 0, PIECE); return; }
  if (litter) { for (let i = 0; i < many; i++) put("litter", s, first, n, base, from + i + LITTER, 0, SCRAP); return; }
  const part = p === "ghost" ? "ghost" : p === "model cut" ? "cut" : "solid", wings = part === "solid" ? winged(s, first, n, base) : [];
  for (let i = 0; i < many; i++) { put(part, s, first, n, base, from + i, 0, PIECE); for (const [w, m] of wings) put("wing", s, first + w, m, base, from + i, 0, PIECE); }
}
/** Answers to every method; what is made by one is another such thing. */
function thing(own = {}) {
  const made = new Map();
  return new Proxy(own, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "then" || typeof k === "symbol") return undefined;
      let f = made.get(k); if (f) return f;
      f = (...a) => {
        told.calls++;
        switch (k) {
          case "writeBuffer": keepBuffer(...a); if (a[0].label === "instances") drawn.instances = Math.floor((a[4] ?? a[2].byteLength) / 112); return;
          case "writeTexture": keepPicture(...a); return;
          case "createBuffer": return thing(newBuffer(a[0]));
          case "createBindGroup": return thing({ label: a[0].label ?? "", litter: [...a[0].entries].some((e) => e.resource?.buffer?.label === "clutter") });
          case "beginRenderPass": { const label = a[0].label ?? ""; if (label === "shadow") clear(); return thing({ label }); }
          case "setPipeline": t.pipe = a[0]; return;
          case "setBindGroup": if (a[0] === 0) t.litter = a[1]?.litter ?? false; return;
          case "setVertexBuffer": t.shape = a[1]?.shape ?? null; return;
          case "draw": case "drawIndexed": told.draws++; keepDraw(t, k, a); return;
          case "createView": return thing({ label: t.label });
          case "createTexture": { const [w, h] = span(a[0].size); return thing({ label: a[0].label ?? "", width: w, height: h, format: a[0].format }); }
          case "getMappedRange": return new ArrayBuffer(a[1] ?? t.size ?? 0);
          case "mapAsync": case "onSubmittedWorkDone": case "popErrorScope": return Promise.resolve(null);
          case "getCompilationInfo": return Promise.resolve({ messages: [] });
          case "createRenderPipelineAsync": return Promise.resolve(thing({ label: a[0].label ?? "" }));
          case "getCurrentTexture": return thing({ label: "glass", width: 1, height: 1 });
        }
        if (/^(create|begin|finish|getBindGroupLayout)/.test(k)) return thing({ size: a[0]?.size, label: a[0]?.label ?? "" });
      };
      made.set(k, f); return f;
    },
  });
}
const device = thing({ queue: thing(), limits, features: new Set(), lost: new Promise(() => {}), label: "" });
const adapter = thing({ limits, features: new Set(), info: { vendor: "", architecture: "", device: "", description: "" }, requestDevice: async () => device });
export const gpuOfTheirs = { requestAdapter: async () => adapter, getPreferredCanvasFormat: () => "bgra8unorm", wgslLanguageFeatures: new Set() };
export const surface = () => thing();
/** What the game's code takes for the browser. */
export const page = { Window: class {}, navigator: { gpu: gpuOfTheirs } };
