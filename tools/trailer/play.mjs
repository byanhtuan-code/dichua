// Photographs the ordinary game as it is played, interface and all.
//   node tools/trailer/play.mjs [--port 8860] [--still 0,1.5] [--jobs 2] [clip…]
// The matches come from `film.mjs --keep`; the game is the one in web/, unchanged.

import { launch } from './browser.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..', '..');
const args = process.argv.slice(2);
const value = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args.splice(i, 2)[1]; };
const port = +value('--port', 8860), still = value('--still'), jobs = +value('--jobs', 1), FPS = 30;

/** Runs in the page: the match, a clock of our own, a pointer that can be seen. */
function stagehand() {
  window.requestAnimationFrame = () => 0;
  performance.now = () => 0;
  const pointer = document.createElement('div');
  pointer.innerHTML = '<svg width="30" height="38" viewBox="0 0 30 38"><path d="M3 2 L3 29 L10 23 L15 35 L20 33 L15 21 L25 21 Z" fill="#f6e2b8" stroke="#2a1608" stroke-width="2.4" stroke-linejoin="round"/></svg>';
  Object.assign(pointer.style, { position: 'fixed', left: 0, top: 0, zIndex: 99, pointerEvents: 'none', filter: 'drop-shadow(0 2px 3px rgb(0 0 0 / .6))', display: 'none' });
  document.body.append(pointer);
  const lerp = (a, b, t) => a + (b - a) * t, ease = (t) => { t = Math.min(Math.max(t, 0), 1); return t * t * (3 - 2 * t); };
  window.kit = {
    lerp, ease,
    /** From a to b while t runs from t0 to t1. */
    ramp: (t, t0, t1, a, b) => lerp(a, b, ease((t - t0) / (t1 - t0))),
    async open(name, me) {
      const w = new Uint8Array(await (await fetch(`/sets/${name}.world`)).arrayBuffer());
      game.quick(0, 1, 0, 2, 0); step(1);
      const d = new Uint8Array(9 + w.length);
      d.set(game.save().subarray(0, 9)); d[0] = me; d.set(w, 9);
      game.load(d);
      game.option('speed', 1);
      step(2);
    },
    /** The pointer at a pixel; `down`, `up` and `right` as on a mouse. */
    mouse(x, y, what) {
      pointer.style.display = '';
      pointer.style.transform = `translate(${x - 3}px, ${y - 2}px)`;
      game.pointer(0, x, y, 0);
      if (what) game.pointer({ down: 1, up: 2, right: 3 }[what], x, y, 0);
    },
    once: (() => { const done = new Set(); return (key, f) => { if (!done.has(key)) { done.add(key); f(); } }; })(),
    at: (x, y) => [...game.where_is(x, y)],
    /** Whoever of a colony is closest to a place. */
    fighter(owner, x, y) { const all = Array.from({ length: 220 }, (_, n) => [...game.unit_at(owner, n)]).filter((u) => u.length); return all.sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y))[3]; },
  };
}

const wide = { size: [1600, 900], scale: 2.4 }, small = { size: [1600, 900], scale: 0.6 };
/** Eight pairs of eyes on one match: seat, at home or in the thick of it, how near. */
const eyes = [[0, 1, 0.44, 0.52], [1, 0, 0.42, 0.46], [2, 1, 0.58, 0.66], [3, 0, 0.5, 0.55], [4, 0, 0.36, 0.42], [5, 1, 0.66, 0.74], [6, 0, 0.42, 0.5], [7, 1, 0.50, 0.58]];
const clips = {
  colony: { set: 'colony', me: 0, ...wide, time: 2.4,
    each(t) {
      const { ramp, mouse, once, at } = kit;
      game.look_now(ramp(t, -0.6, 2.4, 47.4, 48.2), ramp(t, -0.6, 2.4, 43.0, 47.5), ramp(t, -0.6, 2.4, 0.34, 0.47));
      const a = [700, 420], b = [1040, 210];
      if (t < 0.45) mouse(...a);
      else if (t < 1.0) { once('down', () => mouse(...a, 'down')); mouse(ramp(t, 0.45, 0.95, a[0], b[0]), ramp(t, 0.45, 0.95, a[1], b[1])); }
      else { once('up', () => mouse(...b, 'up')); const c = at(37, 31); if (c.length) { mouse(ramp(t, 1.05, 1.5, b[0], c[0]), ramp(t, 1.05, 1.5, b[1], c[1])); if (t > 1.55) once('right', () => mouse(c[0], c[1], 'right')); } }
    } },
  front: { set: 'front', me: 1, ...wide, time: 2.4,
    each(t) {
      const { ramp, mouse, once } = kit;
      game.look_now(ramp(t, 0, 2.6, 47.6, 48.6), ramp(t, 0, 2.6, 46.2, 45.4), ramp(t, 0, 2.6, 0.46, 0.60));
      const a = [430, 240], b = [1180, 520];
      if (t < 0.2) mouse(...a);
      else if (t < 0.75) { once('down', () => mouse(...a, 'down')); mouse(ramp(t, 0.2, 0.7, a[0], b[0]), ramp(t, 0.2, 0.7, a[1], b[1])); }
      else { once('up', () => mouse(...b, 'up')); mouse(ramp(t, 0.8, 1.2, b[0], 820), ramp(t, 0.8, 1.2, b[1], 640)); if (t > 1.25) once('right', () => mouse(820, 640, 'right')); }
    } },
  dive: { set: 'front', me: 1, ...wide, time: 2.4, before: 1.5,
    each(t) { const u = kit.ease(t / 1.25); game.look_now(48, kit.lerp(46, 45.2, u), kit.lerp(0.02, 1.0, u)); } },
};
eyes.forEach(([me, war, z0, z1], i) => {
  const a = (me + 0.5) / 8 * Math.PI * 2, home = [72 + Math.cos(a) * 49, 72 + Math.sin(a) * 49 - 5];
  clips[`eye${i}`] = { set: 'eight', me, ...small, time: 2.4, before: (i % 4) * 0.4, each: `(t) => { window.spot ??= ${war} ? kit.fighter(${me}, 72, 72) : [${home.map((v) => v.toFixed(1))}]; game.look_now(spot[0] + t * 0.5, spot[1], kit.lerp(${z0}, ${z1}, t / 2.4)); }` };
});

const server = spawn(process.execPath, [join(here, 'serve.mjs'), '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => server.stdout.once('data', ok));
const b = await launch({ port: port + 1000, profile: join(tmpdir(), `instar-film-${port}`), size: [1600, 900] });
let bad = 0;
const film = async (name) => {
  const c = clips[name], p = await b.page();
  await p.send('Emulation.setDeviceMetricsOverride', { width: c.size[0], height: c.size[1], deviceScaleFactor: c.scale, mobile: false });
  await p.go(`http://localhost:${port}/index.html?dev&still`);
  await p.until('window.step && window.loaded', 60000);
  await p.run(`(${stagehand})()`);
  await p.run(`(async () => { await kit.open('${c.set}', ${c.me}); window.each = (${typeof c.each === 'string' ? c.each : 'function ' + c.each.toString().replace(/^each/, '')}); each(0); step(3); for (let i = 0; i < ${Math.round((c.before ?? 0) * FPS)}; i++) step(1, 1000 / ${FPS}); })()`);
  const picture = async () => Buffer.from((await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 96, optimizeForSpeed: true })).data, 'base64');
  const n = Math.round(c.time * FPS), times = still?.split(',').map((t) => Math.round(+t * FPS));
  mkdirSync(join(root, 'build/film/takes'), { recursive: true });
  const reel = times ? null : spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(FPS), '-i', '-', '-vf', `scale=${c.scale > 1 ? '1920:1080' : '960:540'}:flags=lanczos:out_range=full:out_color_matrix=bt709,format=yuv444p10le`, '-c:v', 'libx265', '-preset', 'veryfast', '-crf', '8',
    '-x265-params', 'log-level=error:range=full:colorprim=bt709:transfer=bt709:colormatrix=bt709', '-color_range', 'pc', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', join(root, `build/film/takes/play_${name}.mkv`)], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = reel && new Promise((ok) => reel.on('close', ok));
  const cues = [];
  for (let i = 0; i <= (times ? Math.max(...times) : n - 1); i++) {
    await p.run(`each(${i / FPS}); step(1, 1000 / ${FPS})`);
    if (times?.includes(i)) writeFileSync(join(root, `build/film/stills/play_${name}_${(i / FPS).toFixed(2)}.jpg`), await picture());
    if (reel && !reel.stdin.write(await picture())) await new Promise((ok) => reel.stdin.once('drain', ok));
  }
  if (reel) { reel.stdin.end(); await done; writeFileSync(join(root, `build/film/takes/play_${name}.json`), JSON.stringify({ name, time: c.time, fps: FPS, cues })); }
  const l = p.log.filter((x) => /^(error|EXC)/.test(x) && !/favicon/.test(x));
  console.log(name, 'done', l.slice(0, 5).join('\n'));
  await p.close();
};
try {
  const queue = args.length ? [...args] : Object.keys(clips);
  await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) { const n = queue.shift(); try { await film(n); } catch (e) { bad++; console.log(n, 'FAILED', e.message); } } }));
} finally { await b.close(); server.kill(); }
process.exit(bad ? 1 : 0);
