// The film studio: builds the sets of shots.js, moves the camera and sends the
// pictures to serve.mjs. Driven by film.mjs, or by hand from the console.

import init, { Game } from '../pkg/instar.js';
import { loadAll } from '../js/assets.js';
import * as kit from './kit.js';
import matches from './matches.js';

const FX = 65536;
export const fx = (v) => Math.round(v * FX);
const sign = document.getElementById('sign');
let game, shots = {}, light = '';

export async function open(w = 1920, h = 1080) {
  await init();
  const canvas = document.getElementById('view');
  game = await Game.boot(canvas, w, h, w, h, 2, 0, 7);
  const { ready, all } = loadAll(game, Game.wanted());
  await Promise.all([ready, game.awake()]);
  const missing = await all;
  window.game = game;
  sign.textContent = missing.length ? `Missing: ${missing}` : 'Ready.';
  return missing;
}

/** The set as shots.js sees it. */
export class Set {
  constructor(game) { this.game = game; this.ids = {}; this.cues = []; }
  do(...steps) { return [...this.game.film_do(JSON.stringify(steps.flat()))]; }
  unit(kind, owner, x, y, face = 0, more = {}) { return this.do({ op: 'unit', kind, owner, x, y, face, ...more })[0]; }
  /** A block of soldiers, `files` abreast, looking along `face`. */
  block(kind, owner, x, y, face, count, files, gap, more = {}) {
    const a = face * Math.PI / 180, f = [Math.cos(a), Math.sin(a)], s = [-f[1], f[0]], rnd = kit.dice(count * 7 + x * 13 + y * 5);
    return this.do(Array.from({ length: count }, (_, i) => {
      const r = Math.floor(i / files), c = i % files - (Math.min(files, count - r * files) - 1) / 2, j = more.loose ?? 0.12;
      const u = -r * gap + (rnd() - 0.5) * j * 2, v = c * gap + (rnd() - 0.5) * j * 2;
      return { op: 'unit', kind, owner, x: x + f[0] * u + s[0] * v, y: y + f[1] * u + s[1] * v, face: face + (rnd() - 0.5) * 14, ...more };
    }));
  }
  building(kind, owner, x, y, more = {}) { return this.do({ op: 'building', kind, owner, x, y, ...more })[0]; }
  order(owner, cmd) { this.do({ op: 'order', owner, cmd }); }
  move(owner, units, x, y, { attack = true, form = 'Line', queue = false } = {}) { this.order(owner, { Move: { units, to: { x: fx(x), y: fx(y) }, form, attack, queue } }); }
  attack(owner, units, target) { this.order(owner, { Do: { units, verb: 'Attack', target, queue: false } }); }
  stance(owner, units, stance) { this.order(owner, { Stance: { units, stance } }); }
  smart(owner, units, target) { this.order(owner, { Smart: { units, target, queue: false } }); }
  tell(id, what) { this.do({ op: 'tell', id, ...what }); }
  where(id) { const w = this.game.film_where(id); return w.length ? { x: w[0], h: w[1], y: w[2], face: w[3], act: w[5], hp: w[6] } : null; }
  /** A point on somebody's body: so far ahead of the middle, so high. */
  on(id, ahead, h) { const w = this.where(id), a = w.face * Math.PI / 180; return [w.x + Math.cos(a) * ahead, w.y + Math.sin(a) * ahead, w.h + h]; }
  /** Whoever of a kind stands closest to a place. */
  near(owner, kind, x, y) { return this.units().filter((u) => u[2] === owner && u[1] === kind).sort((a, b) => Math.hypot(a[3] - x, a[4] - y) - Math.hypot(b[3] - x, b[4] - y))[0]?.[0]; }
  /** How far the first of an army have come along x; the tenth to have passed counts. */
  front(owner, sign) { const x = this.units().filter((u) => u[2] === owner).map((u) => u[3] * sign).sort((a, b) => b - a); return (x[Math.min(6, x.length - 1)] ?? 48 * sign) * sign; }
  ground(x, y) { return this.game.film_ground(x, y); }
  units() { return JSON.parse(this.game.film_units()); }
  buildings() { return JSON.parse(this.game.film_buildings()); }
  run(seconds) { this.game.film_run(seconds); }
}

const defaults = { fps: 30, shutter: 0.5, looks: 48, pace: 1, sun: 0.7, reach: 16, near: 0.03, fov: 26, aperture: 0.03 };

/** Build a shot's set. Returns what is needed to photograph it. */
export async function prepare(name, over = {}) {
  const shot = { ...defaults, ...shots[name], ...over };
  const set = new Set(game);
  game.film_set(JSON.stringify({ seed: 1, map: 0, size: 96, age: 3, players: [{ faction: 0, color: 0 }, { faction: 1, color: 1 }], ...shot.world }));
  if (shot.load) game.film_load(new Uint8Array(await (await fetch(shot.load)).arrayBuffer()));
  shot.dress?.(set, kit);
  game.film_ready();
  shine(shot, 0);
  // Models that arrived a moment ago need one picture to be cast.
  game.film_run(0.05);
  shot.action?.(set, kit);
  if (shot.before) game.film_run(shot.before);
  game.film_cues();
  return { shot, set };
}

/** The light may change with time. */
function shine(shot, t) {
  const l = JSON.stringify((typeof shot.light === 'function' ? shot.light(t, kit) : shot.light) ?? {});
  if (l !== light) { game.film_light(l); light = l; }
}
const camera = (shot, set, t, u) => {
  const c = { fov: shot.fov, roll: 0, aperture: shot.aperture, reach: shot.reach, near: shot.near, ...shot.camera(t, set, kit, u) };
  const d = Math.hypot(c.at[0] - c.eye[0], c.at[1] - c.eye[1], c.at[2] - c.eye[2]);
  // Sharp where the target is, or in the plane through another point.
  const p = c.sharp ?? c.at, depth = [0, 1, 2].reduce((a, i) => a + (p[i] - c.eye[i]) * (c.at[i] - c.eye[i]), 0) / d;
  return { ...c, focus: Math.max(c.focus ?? depth, 0.05) };
};
/** [x, y, height] on the map to the renderer's order. */
const flip = (p) => [p[0], p[2], p[1]];

function expose(shot, set, t, looks) {
  const n = looks, step = 1 / shot.fps, open = step * shot.shutter;
  const pace = typeof shot.pace === 'function' ? shot.pace(t) : shot.pace;
  shine(shot, t);
  game.film_stock(JSON.stringify(stock(shot, t)));
  game.film_open(n);
  for (let k = 0; k < n; k++) {
    const s = t + open * (k / n);
    const c = camera(shot, set, s, s / shot.time);
    game.film_look(k ? open / n * pace : 0, new Float32Array([...flip(c.eye), ...flip(c.at), c.roll * Math.PI / 180, c.fov, c.focus, c.aperture, c.reach, c.near]), shot.sun);
  }
  return { rest: (step - open * (n - 1) / n) * pace, pace };
}
const stock = (shot, t) => (typeof shot.stock === 'function' ? shot.stock(t, kit) : shot.stock) ?? {};
/** How many looks make a picture: near things need more. */
const looks = (shot, t) => (typeof shot.looks === 'function' ? shot.looks(t) : shot.looks);

/** Photograph a shot. `every` takes only each n-th picture, for contact sheets. */
export async function film(name, { over = {}, every = 1, from = 0, to = 1e9, id = name } = {}) {
  const { shot, set } = await prepare(name, over);
  const frames = Math.min(Math.round(shot.time * shot.fps), to), cues = [];
  const marks = Object.entries(shot.at ?? {}).map(([t, f]) => [+t, f]).sort((a, b) => a[0] - b[0]);
  let world = 0, sent = 0;
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) {
    const t = i / shot.fps;
    while (marks.length && marks[0][0] <= t + 1e-6) marks.shift()[1](set, kit);
    shot.each?.(t, set, kit);
    let rest;
    if (i >= from && (i - from) % every === 0) {
      const e = expose(shot, set, t, looks(shot, t));
      rest = e.rest;
      const px = await game.film_develop();
      const r = await fetch(`/frame?id=${encodeURIComponent(id)}&i=${sent++}&w=${innerW}&h=${innerH}&fps=${shot.fps}`, { method: 'POST', body: px });
      if (!r.ok) throw new Error(await r.text());
    } else rest = (typeof shot.pace === 'function' ? shot.pace(t) : shot.pace) / shot.fps;
    // What is heard, where and when.
    const c = camera(shot, set, t, t / shot.time);
    const pace = typeof shot.pace === 'function' ? shot.pace(t) : shot.pace;
    for (const [key, gain, x, y] of JSON.parse(game.film_cues())) cues.push({ t: +t.toFixed(4), key, gain: +gain.toFixed(3), pace, ...(x === undefined ? {} : place(c, x, y)) });
    if (rest > 0) game.film_run(rest);
    sign.textContent = `${name}: ${i + 1} of ${frames}`;
  }
  const r = await fetch(`/done?id=${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ name, time: shot.time, fps: shot.fps, cues }) });
  if (!r.ok) throw new Error(await r.text());
  return { frames: sent, seconds: (performance.now() - t0) / 1000, cues: cues.length };
}
/** Set up a match for play.mjs, let it run for a moment and store it. */
export async function keep(name) {
  shots[name] = matches[name];
  await prepare(name);
  const w = game.film_save();
  const r = await fetch(`/set?id=${encodeURIComponent(name)}`, { method: 'POST', body: w });
  if (!r.ok) throw new Error(await r.text());
  return w.length;
}
/** Single pictures at the given moments. */
export async function snap(name, times, over = {}) {
  const { shot, set } = await prepare(name, over);
  // A number asks for that many, evenly spread.
  if (typeof times === 'number') times = Array.from({ length: times }, (_, i) => Math.round(i * (shot.time * shot.fps - 1) / Math.max(times - 1, 1)) / shot.fps);
  const marks = Object.entries(shot.at ?? {}).map(([t, f]) => [+t, f]).sort((a, b) => a[0] - b[0]), step = 1 / shot.fps, out = [];
  const last = Math.max(...times);
  for (let i = 0; i / shot.fps <= last + 1e-6; i++) {
    const t = i / shot.fps;
    while (marks.length && marks[0][0] <= t + 1e-6) marks.shift()[1](set, kit);
    shot.each?.(t, set, kit);
    let rest = (typeof shot.pace === 'function' ? shot.pace(t) : shot.pace) * step;
    if (times.some((x) => Math.abs(x - t) < step / 2)) {
      const t0 = performance.now();
      ({ rest } = expose(shot, set, t, looks(shot, t)));
      const px = await game.film_develop();
      out.push(Math.round(performance.now() - t0));
      const r = await fetch(`/still?id=${encodeURIComponent(name)}_${t.toFixed(2)}&w=${innerW}&h=${innerH}`, { method: 'POST', body: px });
      if (!r.ok) throw new Error(await r.text());
    }
    if (rest > 0) game.film_run(rest);
  }
  return out;
}
// Distance from the camera, and left or right.
const place = (c, x, y) => {
  const dx = x - c.eye[0], dy = y - c.eye[1], fx = c.at[0] - c.eye[0], fy = c.at[1] - c.eye[1], n = Math.hypot(fx, fy) || 1, d = Math.hypot(dx, dy, c.eye[2] - 1);
  return { dist: +d.toFixed(2), pan: +((dy * fx - dx * fy) / n / Math.max(d, 0.5)).toFixed(3) };
};

let innerW = 1920, innerH = 1080;
export const size = (w, h) => { innerW = w; innerH = h; };
export const reload = async () => { shots = (await import(`./shots.js?${Date.now()}`)).default; return Object.keys(shots); };
Object.assign(window, { open_: open, film, snap, keep, prepare, reload, size, kit, Set });
window.studio = true;
