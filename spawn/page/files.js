// The game's own files. They lie in Spawn's store, and a list made by build.mjs says where.
import { at, names, count, packs, wide } from "./manifest.js";
export const skins = names, totals = count;
/** Pictures that boxes show by themselves. */
export const pictures = Object.fromEntries(Object.entries(wide).map(([f, [w, h]]) => [f, { url: at[f].replace("https://www.spawn.co/", ""), w, h }]));
const letters = new Uint8Array(256).fill(255);
[..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"].forEach((c, i) => (letters[c.charCodeAt(0)] = i));
/** Base64 back into bytes. */
export function plain(text) {
  const out = new Uint8Array((text.length * 3) >> 2); let n = 0, have = 0, bits = 0;
  for (let i = 0; i < text.length; i++) { const v = letters[text[i]]; if (v === 255) continue; bits = ((bits << 6) | v) & 0xffffff; have += 6; if (have >= 8) { have -= 8; out[n++] = (bits >> have) & 255; } }
  return out.slice(0, n);
}
const near = (u) => u.replace("https://www.spawn.co", "");
/** One file from the store. A line that breaks off gets two more chances. */
async function get(u) {
  for (let i = 0; ; i++) {
    try { const b = await files.bytes(near(u)); if (b) return new Uint8Array(b.buffer ?? b, b.byteOffset ?? 0, b.byteLength); } catch (e) { if (i > 1) throw e; }
    if (i > 1) throw new Error("did not arrive: " + u); await new Promise((r) => setTimeout(r, 400 << i));
  }
}
let shapes = null;
/** All shapes lie in a few packs: name, length, bytes, and again. */
const unpack = () => (shapes ??= Promise.all(packs.map(async (u) => {
  const b = plain(await get(u)), v = new DataView(b.buffer), l = []; let i = 0;
  while (i < b.length) { const n = v.getUint32(i, true), m = v.getUint32(i + 4, true); i += 8; l.push([new TextDecoder().decode(b.subarray(i, i + n)), b.slice(i + n, i + n + m)]); i += n + m; }
  return l;
})).then((l) => new Map(l.flat())));
/** -> bytes, or null for what there is not. */
export async function bytes(name) {
  const m = /^assets\/models\/(.+)\.imdl$/.exec(name); if (m) return (await unpack()).get(m[1]) ?? null;
  const u = at[name]; if (!u) return null; const b = await get(u); return u.endsWith(".txt") ? plain(b) : b;
}
/** How large the game may take a picture to be. Spawn has the real ones. */
export const sizes = (name) => (/ground_/.test(name) ? 1024 : /decal_/.test(name) ? 512 : skins.indexOf(name.replace(/^.*\/|_[cn]\.avif$/g, "")) < 16 ? 1024 : 512);
