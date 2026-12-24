// INSTAR on Spawn. Its rules run as they are, and Spawn draws what they ask for. A board speaks up when something breaks.
import { initSync } from "./instar.js";
import { surface, gpuOfTheirs, told, kept, drawn } from "./device.js";
import { tell, afresh } from "./inscene.js";
import { codes, mouse } from "./inkeys.js";
import { plain } from "./page/files.js";
import * as web from "./page/browser.js";
import { heard, over } from "./page/dom.js";
import { sheet } from "./page/css.js";
import { styles, body } from "./page/sheets.js";
// Who is in this room can sit down at one table. Everything drawn belongs to this device alone.
room.maxPlayers = 16;
const board = spawn({ inmine: true, at: [0, 24, 24, 5], style: "position:absolute;z-index:9000;pointer-events:none;right:60px;bottom:8px;padding:8px;font:10px monospace;white-space:pre-wrap;max-width:460px;color:white;text-shadow:0 1px 2px black", text: "INSTAR: waking up" });
const here = [1, 0, 0, 0];
const NAMES = ["inland", "insolid", "incut", "inlitter", "inleaves", "inwater", "inmarks", "inwides", "inghost", "inwing", "inmotes", "insplash", "inrain", "inxray", "inbars"];
const things = Object.fromEntries(NAMES.map((n) => [n, spawn({ at: here, [n]: { count: 0 } })]));
const little = spawn({ at: here, inmap: { count: 0, x: 0, y: 0, w: 0, h: 0 } });
/** Whoever throws a shadow stands where only the sun looks. */
const dark = Object.fromEntries(["incast", "incastland"].map((n) => [n, spawn({ at: [2, 0, 0, 0], [n]: { count: 0 } })]));
const eye = spawn({ camera: 1, at: [1, 0, 30, 0], rotation: [0, 0, 0], ineye: true });
const many = (t, k, n) => { if (t[k]) { if (t[k].count !== n) t[k].count = n; } else t[k] = { count: n }; };
/** Spawn looks from where the game looks. */
function look() {
  const f = kept.frame; if (!f[87]) return;
  eye.at.x = f[48]; eye.at.y = f[49]; eye.at.z = f[50]; eye.rotation.x = Math.asin(Math.max(-1, Math.min(1, f[53]))); eye.rotation.y = Math.atan2(-f[52], -f[54]); eye.rotation.z = 0; eye.camera = 2 * Math.atan(0.5 / f[87]);
}
/** How often each part is drawn, from what the game has asked for. */
function counts() {
  const land = (drawn.quads * drawn.quads) / 64;
  const n = { inland: drawn.land * land, insolid: drawn.solid, incut: drawn.cut, inlitter: drawn.litter, inleaves: drawn.leaves, inwater: drawn.water, inmarks: drawn.marks, inwides: drawn.wides, inghost: drawn.ghost, inwing: drawn.wing, inmotes: drawn.motes, insplash: drawn.splash, inrain: drawn.rain, inxray: drawn.unit, inbars: drawn.bars };
  for (const k of NAMES) many(things[k], k, n[k]); many(dark.incast, "incast", drawn.cast); many(dark.incastland, "incastland", drawn.shade * land);
  const el = web.document.getElementById("mini"), r = el?.getBoundingClientRect(), m = little.inmap, on = r?.width && el.offsetParent ? 1 : 0;
  if (m) { if (m.count !== on) m.count = on; if (on) { const v = { x: r.left / canvas.width, y: r.top / canvas.height, w: r.width / canvas.width, h: r.height / canvas.height }; for (const k in v) if (Math.abs(m[k] - v[k]) > 1e-5) m[k] = v[k]; } }
}
const lines = [];
/** While it wakes the board says how far it is, then only what went wrong. For whoever builds this: `CHATTY`. */
const CHATTY = false, wrong = () => lines.filter((l) => /^!|^PAGE|FAILED/.test(l)).slice(-3);
const say = (s) => { lines.push(s); board.text = (CHATTY ? lines : wrong()).join("\n"); };
const t0 = performance.now(), ms = () => Math.round(performance.now() - t0);
heard.by = (t) => { if (lines.length < 30) say("! " + t); };
let frames = 0, spent = 0, worst = 0, shown = 0;
// ------------------------------------------------------------ The page
sheet(styles); web.document.body.innerHTML = body; web.document.glass = surface; web.navigator.gpu = gpuOfTheirs;
async function start() {
  const text = await files.bytes("instar.wasm.gz.base64.txt"); if (!text) throw new Error("the code did not arrive");
  const code = await new Response(new Blob([plain(text)]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  initSync({ module: await WebAssembly.compile(code) }); say(`code ready at ${ms()} ms`);
  for (let i = 0; i < 40 && !me?.name; i++) await new Promise((r) => setTimeout(r, 100)); // who it is comes a moment later
  await import("./page/main.js"); say(`page came at ${ms()} ms`);
}
on("gpu", () => afresh());
/** The thing of whoever plays here. It comes a moment after the room. */
let mine = null, begun = false;
const own = () => { if (!me) return null; for (const t of having("inkeys", "insave")) if (t.player === me) return t; return null; };
const again = new Map();
let before = 0;
function hands(now) {
  const k = mine.inkeys;
  for (const c of codes) { const b = k[c]; if (!b) continue; if (b.pressed) { again.set(c, now + 0.45); web.key(c, true); } else if (b.held && again.has(c) && now >= again.get(c)) { again.set(c, now + 0.04); web.key(c, true, true); } if (b.released) { again.delete(c); web.key(c, false); } }
  // A click may begin and end between two frames. Then this frame plays its press, and the next one its end.
  let buttons = pointer.buttons | 0; if (!pointer.touch) mouse.forEach((c, i) => { const bit = 1 << i; if (k[c]?.pressed && !((buttons | before) & bit)) buttons |= bit; }); before = buttons;
  web.point({ x: pointer.x, y: pointer.y, touch: pointer.touch, wheel: pointer.wheel, buttons }, pointers, pointer.dx || 0, pointer.dy || 0);
}
on("frame", (now) => {
  // Spawn may lead the player into another room while the page wakes, and then their thing is another one.
  if (!mine?.inkeys?.KeyA || !mine.insave || mine.player !== me) { mine = own(); if (!mine?.inkeys?.KeyA || !mine.insave) { mine = null; return; } web.keeps((t) => { if (mine?.insave) mine.insave.data = t; }, mine.insave.data); }
  web.performance.at(now * 1000);
  const s = canvas.safeArea, r = Math.min(globalThis.devicePixelRatio || 1, 2);
  web.measure(Math.round(canvas.width), Math.round(canvas.height), r, s ? [s[0], s[1], s[2], s[3]] : [0, 0, canvas.width, canvas.height], !!pointer.touch);
  if (!begun) { begun = true; start().catch((e) => say("PAGE: " + (e?.stack || e))); }
  const t = performance.now(); hands(now); web.turn(); look(); counts(); tell();
  const took = performance.now() - t; spent += took; frames++; worst = Math.max(worst, took);
  if (now - shown < 1) return;
  shown = now; const text = CHATTY ? [...lines.slice(-5), `${frames} frames, ${(spent / frames).toFixed(1)} ms on average, ${worst.toFixed(0)} at worst; ${web.told.boxes} boxes`, `lost ${told.lost}; ${Object.entries(drawn).map(([k, v]) => `${k} ${v}`).join(", ")}`, ...web.trace].join("\n") : wrong().join("\n");
  if (board.text !== text) board.text = text; worst = spent = frames = 0;
});
