// The shots of the trailer. Places are map tiles, heights are tiles above the
// ground, angles are degrees on the map: 0 looks along +x, 90 along +y.

/** The sun, seen from a camera that looks along `cam`: `o` to the side, `el` high. */
const sun = (cam, o, el) => ({ az: cam + o, el });
const gold = (cam, o = 35, el = 18, more = {}) => ({ mood: 2, sun: sun(cam, o, el), fog: 0.003, light: 1.35, ...more });
const dawn = (cam, o = 35, el = 20, more = {}) => ({ mood: 0, sun: sun(cam, o, el), fog: 0.003, light: 1.4, ...more });
const stock = (more = {}) => ({ air: [0.03, 0.72, 0.35, 40], beam: [1, 1, 1, 0.5], back: [0.55, 2.2, 60, 3], tint: [1, 1, 1, 0.09], dev: [1.1, 0.28, 0.75, 0.003], lift: [0, 0.003, 0.010, 0.38], gain: [1.01, 1, 0.98, 1.14], ...more });

const RED = 1, BLUE = 0, GREEN = 2, YELLOW = 3, TEAL = 4, PINK = 5, WHITE = 6, ORANGE = 7;
const LEAGUE = { faction: 0, color: RED }, ORDER = { faction: 1, color: BLUE }, COURT = { faction: 2, color: YELLOW }, SYNOD = { faction: 3, color: PINK };

const clear = (s, r, x = 48, y = 48) => s.do({ op: 'clear', x, y, r, what: 'all' });
/** No loose twigs or seedlings here: they would lie in front of the lens. */
const sweep = (s, r, x, y) => s.do({ op: 'sweep', x, y, r });
/** Even ground; water stands at height 1. */
const level = (s, r, h = 1.6, x = 48, y = 48, soft = 4) => s.do({ op: 'level', x, y, r, h, soft });
const all = (s, owner, dx, dy, more = { attack: false }) => s.units().forEach(([id, , o, x, y]) => o === owner && s.move(owner, [id], x + dx, y + dy, more));
const plant = (s, kind, spots) => s.do(spots.map(([x, y, v]) => ({ op: 'node', kind, x: Math.round(x), y: Math.round(y), amount: 100, variant: v })));
/** Plants strewn over a ring sector, thinner where `keep` says no. */
function thicket(s, k, { x = 48, y = 48, r0, r1, a0 = 0, a1 = 360, share = 0.5, kinds = [0, 1, 2, 3, 6, 7], seed = 1, keep = () => true, kind = 'Stalk' }) {
  const rnd = k.dice(seed), out = [];
  for (let j = Math.floor(y - r1); j <= y + r1; j++) for (let i = Math.floor(x - r1); i <= x + r1; i++) {
    const d = Math.hypot(i + 0.5 - x, j + 0.5 - y), a = ((Math.atan2(j + 0.5 - y, i + 0.5 - x) * 180 / Math.PI - a0) % 360 + 360) % 360, p = rnd(), v = kinds[Math.floor(rnd() * kinds.length)];
    if (d >= r0 && d < r1 && a <= a1 - a0 && p < share && keep(i, j)) out.push([i, j, v]);
  }
  return plant(s, kind, out);
}
/** A trail of walkers along a line, each going on in the same direction. */
function trail(s, k, kind, owner, [x0, y0], [x1, y1], { n, wide = 0.5, seed = 5, go = 14, load = 0.0, more = {} }) {
  const rnd = k.dice(seed), d = Math.hypot(x1 - x0, y1 - y0), u = [(x1 - x0) / d, (y1 - y0) / d], face = Math.atan2(u[1], u[0]) * 180 / Math.PI, res = ['Fibre', 'Fibre', 'Fibre', 'Fibre', 'Resin', 'Nectar'];
  const all = [];
  for (let i = 0; i < n; i++) {
    const t = (i + rnd() * 0.7) / n * d, v = (rnd() - 0.5) * 2 * wide, x = x0 + u[0] * t - u[1] * v, y = y0 + u[1] * t + u[0] * v;
    const id = s.unit(kind, owner, x, y, face, { stance: 'Passive', ...(rnd() < load ? { load: 10, res: res[Math.floor(rnd() * res.length)] } : {}), ...more });
    all.push({ id, to: [x + u[0] * go, y + u[1] * go] });
  }
  return all;
}
const march = (s, owner, all) => all.forEach((a) => s.move(owner, [a.id], a.to[0], a.to[1], { attack: false }));

/** A whole colony: mound, castle, wall with a gate towards -y, workers and guards. */
function city(s, k, owner, cx, cy, { r = 13, seed = 3, guards = 'Biter', walls = true } = {}) {
  clear(s, r + 7, cx, cy);
  const b = (kind, x, y, more) => s.building(kind, owner, cx + x, cy + y, more);
  const c = { mound: b('GreatMound', -2, -1), spire: b('Spire', -2, 7), b: [] };
  for (const [kind, x, y] of [['ChitinForge', 5, 1], ['GlowShrine', -8, 2], ['Exchange', 6, -5], ['ScentArchive', -9, 7], ['BeetleRun', 6, 7], ['MandiblePit', -9, -4], ['SpitterGallery', 10, 3],
    ['BroodCell', 3, -8], ['BroodCell', 6, -9], ['BroodCell', 9, -8], ['BroodCell', 10, -1], ['BroodCell', -5, -9], ['BroodCell', -8, -8], ['BroodCell', -11, -7], ['BroodCell', -12, -1], ['BroodCell', 3, 5], ['BroodCell', -5, 5],
    ['Nectary', -5, -4], ['FungusGarden', 9, 11], ['FungusGarden', -9, 11], ['FungusGarden', -12, 3], ['Nectary', 6, 11]]) c.b.push(b(kind, x, y));
  if (walls) {
    for (let x = -r; x <= r; x++) if (Math.abs(x) > 1) b(x % 6 === 0 ? 'StingTower' : 'GritWall', x, -r);
    c.gate = b('GritGate', -1, -r);
    for (let y = -r + 1; y <= r; y++) { b(y % 7 === 0 ? 'StingTower' : 'GritWall', -r, y); b(y % 7 === 0 ? 'StingTower' : 'GritWall', r, y); }
  }
  const rnd = k.dice(seed);
  c.t = trail(s, k, 'Forager', owner, [cx, cy - r - 9], [cx, cy - 2.4], { n: 46, wide: 0.45, load: 0.8, go: 9, seed });
  c.u = trail(s, k, 'Forager', owner, [cx + 1.6, cy - 3], [cx + 1.5, cy - r - 8], { n: 30, wide: 0.35, load: 0, go: 9, seed: seed + 1 });
  c.g = [];
  for (let i = 0; i < 40; i++) c.g.push(s.unit('Forager', owner, cx + (rnd() - 0.5) * 2 * (r - 2), cy + (rnd() - 0.5) * 2 * (r - 2), rnd() * 360));
  c.s = [...s.block(guards, owner, cx - 4.2, cy - 5.5, 270, 24, 4, 0.8), ...s.block(guards, owner, cx + 5.8, cy - 1.5, 270, 12, 4, 0.8)];
  return c;
}

/** Two armies on the stump: red (0) comes from +x, blue (1) from -x, `gap` tiles between them. */
function hosts(s, k, gap, { depth = 5, files = 14, x = 48, y = 48, red = ['Biter', 'BulletAnt', 'Pincer', 'Biter', 'Spitter'], blue = ['StagKnight', 'StagKnight', 'Biter', 'Hercules', 'Spitter'], loose = 0.2, stance } = {}) {
  const wide = { Hercules: 1.5, StagKnight: 1.12, Roller: 1.5 }, more = { loose, ...(stance ? { stance } : {}) };
  for (const [owner, kinds, side] of [[0, red, 1], [1, blue, -1]]) {
    let u = gap / 2;
    for (let i = 0; i < depth; i++) {
      const kind = kinds[i % kinds.length], g = wide[kind] ?? 0.88, n = Math.floor(files * 0.88 / g);
      s.block(kind, owner, x + side * u, y + (i % 2 ? g / 2 : 0), side > 0 ? 180 : 0, n * 2, n, g, more);
      u += g * 2.1;
    }
  }
}
const fight = (s, d = 24) => { all(s, 0, -d, 0, { attack: true }); all(s, 1, d, 0, { attack: true }); };
const STUMP = { seed: 11, map: 4, players: [LEAGUE, ORDER] };
/** Low sun, dust and smoke. */
const war = (cam, o = 40, el = 16, more = {}) => ({ mood: 2, sun: sun(cam, o, el), fog: 0.0025, light: [9.6, 5.2, 2.3], zenith: [0.62, 0.78, 1.3], horizon: [1.7, 1.0, 0.5], haze: [0.36, 0.24, 0.14], ...more });
const warfilm = (more = {}) => stock({ air: [0.016, 0.74, 0.3, 50], back: [0.34, 1.0, 60, 27], tint: [1.05, 0.95, 0.85, 0.09], dev: [1.05, 0.26, 0.85, 0.003], lift: [0, 0.003, 0.012, 0.52], gain: [1.02, 0.99, 0.95, 1.14], ...more });
/** A blow through the camera at time 0, dying away. */
const jolt = (t, size = 0.05, k = 6) => (t > 0 ? Math.exp(-t * k) * size * Math.sin(t * 74) : 0);

export { all, city, clear, fight, hosts, level, march, plant, thicket, trail };

export default {
  // ------------------------------------------------ I. Beneath the leaves
  eye: {
    time: 4.7, looks: 96, fov: 21, aperture: 0.016, reach: 9, near: 0.02, before: 1.2,
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    light: gold(20, 24, 15), stock: stock({ air: [0.035, 0.72, 0.35, 40] }),
    dress: (s, k) => {
      clear(s, 13);
      thicket(s, k, { r0: 10, r1: 13, a0: -35, a1: 75, share: 0.35, seed: 4 });
      s.a = s.unit('Biter', 0, 48, 48, 200);
      s.t = trail(s, k, 'Forager', 0, [53.5, 40.6], [48.1, 55.6], { n: 60, wide: 0.45, load: 0.8, go: 12 });
    },
    action: (s) => march(s, 0, s.t),
    at: { 2.9: (s) => s.move(0, [s.a], 41, 47.6, { attack: false }) },
    camera: (t, s, k) => {
      const g = s.ground(48, 48), u = k.smoother((t - 3.2) / 1.3), f = k.lerp(0.62, 3.5, u);
      return { eye: [48 - 0.98 + 0.10 * k.smooth(t / 5), 48 - 0.62 + 0.03 * t, g + 0.20 + 0.012 * t + 0.10 * u], at: [48.0 - 0.18, 48 - 0.08, g + 0.27 + 0.02 * u], focus: f, aperture: k.lerp(0.012, 0.035, u) };
    },
  },
  trail: {
    time: 4.4, looks: 128, fov: 30, aperture: 0.028, reach: 14, before: 1,
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    light: gold(20, 14, 16, { light: 1.35 }), stock: stock({ air: [0.034, 0.75, 0.35, 40] }),
    dress: (s, k) => {
      clear(s, 15);
      thicket(s, k, { r0: 0, r1: 15, share: 0.45, seed: 9, keep: (x, y) => { const u = x + 0.5 - 48, v = y + 0.5 - 48; return Math.abs(v - 0.2 * u) > 1.9 + Math.max(u, 0) * 0.16; } });
      s.t = trail(s, k, 'Forager', 0, [66, 51.6], [40, 46.6], { n: 96, wide: 0.6, load: 0.85 });
    },
    action: (s) => march(s, 0, s.t),
    camera: (t, s, k) => {
      const x = 45.4 + t * 0.42, g = s.ground(x, 46.2);
      return { eye: [x, 46.0 + 0.06 * t, g + 0.30 + 0.035 * t], at: [x + 2.6, 48.1 + 0.05 * t, g + 0.30], focus: 2.9 };
    },
  },
  timber: {
    time: 4.4, looks: 128, fov: 50, aperture: 0.010, reach: 14, before: 1.5,
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    light: gold(75, -22, 26, { light: 1.45 }), stock: stock({ air: [0.035, 0.72, 0.3, 40], back: [0.5, 1.6, 60, 3] }),
    dress: (s, k) => {
      clear(s, 14);
      thicket(s, k, { r0: 5, r1: 14, a0: -40, a1: 190, share: 0.5, seed: 21, kinds: [0, 1, 2, 3, 6, 7] });
      s.tree = plant(s, 'Stalk', [[48, 48, 2]])[0];
      s.g = [[47.5, 47.7, 40], [48.0, 47.35, 80], [48.6, 47.3, 100], [49.1, 47.7, 140], [49.4, 48.4, 180]].map(([x, y, f]) => s.unit('Forager', 0, x, y, f));
      s.game.film_lean(-58);
    },
    action: (s) => s.smart(0, s.g, s.tree),
    at: { 0.6333: (s) => { s.do({ op: 'fell', id: s.tree }); s.g.forEach((u, i) => s.move(0, [u], 48.5 + [-5, -4, -4, -5, -2][i], 48.5 + [1, -2, -3, -4, 6][i], { attack: false })); } },
    camera: (t, s, k) => {
      const g = s.ground(47.8, 45.4), hit = t - 2.1333, sh = hit > 0 ? Math.exp(-hit * 6) * 0.05 : 0, h = k.hand(t, 0.010, 3), u = k.smooth((t - 1.2) / 1.2);
      return { eye: [47.5 + h[0] + 0.05 * t, 45.1 + h[1], g + 0.15 + sh * Math.sin(hit * 70)], at: [48.8 + h[0] + 0.55 * u, 48 - 0.5 * u, g + 1.45 - 0.85 * u + sh * Math.sin(hit * 60 + 1)], focus: 2.8 - 0.5 * u };
    },
  },
  /** The fallen stalk goes home, piece by piece. */
  haul: {
    time: 1.4, looks: 144, fov: 25, aperture: 0.016, reach: 10, near: 0.03, before: 1.2,
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    light: gold(90, 27, 17, { light: 1.75 }), stock: stock({ air: [0.034, 0.74, 0.33, 40] }),
    dress: (s, k) => {
      clear(s, 13);
      thicket(s, k, { r0: 3.5, r1: 13, a0: 20, a1: 160, share: 0.5, seed: 14, kinds: [0, 1, 2, 3, 6, 7] });
      sweep(s, 1.2, 47.6, 46.7);
      s.t = trail(s, k, 'Forager', 0, [60.0, 48.1], [42.8, 47.9], { n: 26, wide: 0.12, load: 1, seed: 8, go: 12 });
      s.v = trail(s, k, 'Forager', 0, [58, 50.0], [42, 49.8], { n: 20, wide: 0.3, load: 0.9, seed: 12, go: 12 });
    },
    action: (s) => { march(s, 0, s.t); march(s, 0, s.v); },
    camera: (t, s, k) => {
      const x = 48.2 - 0.5 * t, g = s.ground(x, 46.6), h = k.hand(t, 0.008, 6);
      return { eye: [x + h[0], 46.35 + h[1], g + 0.17 + 0.02 * t], at: [x - 0.12 + h[0], 48, g + 0.33], focus: 1.72 };
    },
  },
  rise: {
    time: 4.4, looks: 96, fov: 40, aperture: 0.05, reach: 18, pace: 7, before: 2,
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    light: (t) => gold(55, -75 + t * 34, 14 + t * 6.5, { light: 1.35, dapple: 0.4 }), stock: stock({ air: [0.022, 0.72, 0.3, 40] }),
    dress: (s, k) => {
      clear(s, 17);
      thicket(s, k, { r0: 13, r1: 17, a0: -30, a1: 160, share: 0.5, seed: 31 });
      s.h = [['Spire', 47, 50, 0.4, 3.3], ['BroodCell', 44, 47, 0.0, 1.3], ['BroodCell', 52, 47, 0.7, 2.0], ['MandiblePit', 53, 51, 1.2, 3.0], ['BroodCell', 43, 51, 1.5, 2.8], ['StingTower', 46, 45, 1.9, 3.2], ['StingTower', 51, 45, 2.2, 3.5]].map(([kind, x, y, a, b]) => ({ id: s.building(kind, 0, x, y, { built: false }), a, b }));
      s.t = trail(s, k, 'Forager', 0, [30, 45.8], [47, 45.8], { n: 90, wide: 0.6, load: 0.9, go: 30, seed: 3 });
      s.u = trail(s, k, 'Forager', 0, [70, 44.4], [48, 44.4], { n: 90, wide: 0.6, load: 0.2, go: 30, seed: 4 });
      const rnd = k.dice(6);
      s.g = s.h.flatMap((h, j) => Array.from({ length: j ? 5 : 16 }, () => ({ h: h.id, u: s.unit('Forager', 0, 46 + rnd() * 6, 44 + rnd() * 3, 90) })));
    },
    action: (s) => { march(s, 0, s.t); march(s, 0, s.u); s.g.forEach((g) => s.smart(0, [g.u], g.h)); },
    each: (t, s, k) => s.h.forEach((h) => { const u = (t - h.a) / (h.b - h.a); s.do({ op: 'building_set', id: h.id, share: k.clamp(u, 0.02, 1) }); }),
    camera: (t, s, k) => {
      const a = 238 + t * 6, g = s.ground(49, 48);
      return { eye: k.off([49, 50, g], a, 9.2 - t * 0.35, 0.55 + t * 0.22), at: [49, 50.5, g + 1.7 + 0.15 * t], focus: 8.2 };
    },
  },
  kingdom: {
    time: 4.6, looks: 96, fov: 42, aperture: 0.05, reach: 24, before: 3,
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    light: gold(90, 28, 20, { light: 1.25 }), stock: stock({ air: [0.015, 0.74, 0.22, 60], back: [0.5, 1.2, 60, 3] }),
    dress: (s, k) => { s.c = city(s, k, 0, 48, 50); thicket(s, k, { x: 48, y: 50, r0: 19, r1: 24, a0: 10, a1: 170, share: 0.6, seed: 12 }); },
    action: (s) => { march(s, 0, s.c.t); march(s, 0, s.c.u); s.c.g.forEach((u, i) => s.move(0, [u], 38 + (i * 7) % 21, 40 + (i * 11) % 20, { attack: false })); },
    camera: k0(),
  },

  // ------------------------------------------------ II. Four colonies
  formic_a: {
    time: 2.4, looks: 160, fov: 24, aperture: 0.020, reach: 9, before: 1.0, pace: (t) => (t < 0.5 || t > 1.1 ? 1 : 1.12),
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    light: gold(200, 34, 17, { light: 1.6 }), stock: stock({ air: [0.034, 0.75, 0.35, 40], back: [0.45, 2.4, 60, 9] }),
    dress: (s, k) => {
      clear(s, 13); level(s, 8); sweep(s, 0.8, 49.5, 48.5);
      thicket(s, k, { r0: 7, r1: 13, a0: 150, a1: 262, share: 0.5, seed: 14 });
      s.a = s.unit('BulletAnt', 0, 48, 48, 0, { stance: 'Passive' });
      s.b = s.block('Biter', 0, 45.4, 48, 3, 20, 5, 0.9, { stance: 'Passive' });
    },
    // It rears up on the second beat and comes down on the third.
    at: { 0.33: (s) => s.do({ op: 'pose', id: s.a, act: 'Attack' }) },
    camera: (t, s, k) => { const g = s.ground(48, 48), a = 20 + 5 * t; return { eye: k.off([48.35, 48, g], a, 1.55 - 0.24 * t, 0.15), at: [48.34, 48.02, g + 0.27], sharp: s.on(s.a, 0.47, 0.33) }; },
  },
  formic_b: {
    time: 2.4, looks: 96, fov: 19, aperture: 0.06, reach: 24, before: 1.5, sun: 0.6,
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    light: gold(8, 38, 17, { light: 1.7, fog: 0.0015 }), stock: stock({ air: [0.006, 0.72, 0.35, 60], back: [0.45, 1.4, 60, 12], lift: [0, 0.002, 0.008, 0.5] }),
    dress: (s, k) => {
      clear(s, 30); level(s, 26, 1.6, 50);
      thicket(s, k, { x: 46, r0: 0, r1: 34, share: 0.5, seed: 17, keep: (x, y) => Math.abs(y + 0.5 - 48) > 6.4 && x > 34 });
      for (let i = 0; i < 9; i++) s.block(i % 3 === 1 ? 'Pincer' : 'Biter', 0, 44.5 + i * 3.6, 48 + (i % 2 ? 0.3 : -0.3), 180, 48, 12, 0.86, { loose: 0.08 });
    },
    action: (s) => all(s, 0, -30, 0),
    camera: (t, s, k) => { const g = s.ground(34, 47); return { eye: [33.2 + 0.2 * t, 46.0 + 0.35 * t, g + 2.5 - 0.42 * t], at: [42.6, 48.0, g + 0.2], sharp: [42.4 - 0.7 * t, 48, g + 0.3] }; },
  },
  elytran_a: {
    time: 2.4, looks: 160, fov: 25, aperture: 0.014, reach: 9, before: 1.0, pace: (t) => (t < 0.62 ? 1.9 : 0.2),
    world: { seed: 3, map: 0, players: [ORDER, LEAGUE] },
    // Lightning at the cut, and again on the next beat as the horn goes up.
    light: (t) => { const f = Math.exp(-t * 9) * 0.8 + (t > 0.5 ? Math.exp(-(t - 0.5) * 3.2) * 1.15 : 0); return { mood: 5, sun: sun(212, 30, 34), fog: 0.004, rain: 0.5, light: [4.6 + 5 * f, 5.2 + 6 * f, 6.4 + 8 * f], zenith: 0.95, horizon: 0.9, haze: 0.3, exposure: 1.0 }; },
    stock: stock({ air: [0.010, 0.6, 0.3, 40], back: [0.12, 1.1, 60, 5], tint: [0.75, 0.95, 1.15, 0.09], dev: [0.95, 0.24, 0.85, 0.003], lift: [0.0, 0.005, 0.014, 0.55], gain: [0.95, 1, 1.06, 1.05] }),
    dress: (s, k) => {
      clear(s, 13); level(s, 8); s.do({ op: 'ground', x: 48, y: 48, r: 9, kind: 4 });
      thicket(s, k, { r0: 7, r1: 13, a0: 165, a1: 265, share: 0.45, seed: 24 });
      s.a = s.unit('Hercules', 0, 48, 48, 10, { stance: 'Passive' });
    },
    at: { 0: (s) => s.do({ op: 'pose', id: s.a, act: 'Attack' }) },
    camera: (t, s, k) => { const g = s.ground(48, 48), a = 40 - 7 * t; return { eye: k.off([48.3, 48, g], a, 2.55 - 0.16 * t, 0.17), at: [48.13, 48.27, g + 0.56], sharp: [48.75, 48.1, g + 0.5] }; },
  },
  elytran_b: {
    time: 2.4, looks: 128, fov: 30, aperture: 0.020, reach: 14, before: 1.0,
    world: { seed: 3, map: 0, players: [ORDER, LEAGUE] },
    // First how many they are, then how big.
    light: { mood: 5, sun: sun(16, 24, 22), fog: 0.004, rain: 0.6, light: [6.4, 7.4, 9.4], zenith: 0.8, horizon: 0.7, haze: 0.3, exposure: 0.95 },
    stock: stock({ air: [0.012, 0.6, 0.3, 40], back: [0.14, 1.1, 60, 5], tint: [0.75, 0.95, 1.15, 0.09], dev: [0.95, 0.24, 0.85, 0.003], lift: [0.0, 0.005, 0.014, 0.55], gain: [0.95, 1, 1.06, 1.05] }),
    dress: (s, k) => {
      clear(s, 26); level(s, 20, 1.5); sweep(s, 4, 45.5, 48);
      s.do({ op: 'ground', x: 47, y: 48, r: 16, kind: 4 });
      thicket(s, k, { x: 50, r0: 0, r1: 24, share: 0.5, seed: 27, keep: (x) => x > 62 });
      for (let i = 0; i < 8; i++) s.block('StagKnight', 0, 48.2 + i * 1.3, 48 + (i % 2 ? 0.55 : 0), 180, 13, 13, 1.1, { loose: 0.07, stance: 'Passive' });
    },
    action: (s) => all(s, 0, -34, 0),
    camera: (t, s, k) => { const g = s.ground(46, 48), h = k.hand(t, 0.010, 2), u = k.smooth(t / 1.7), x = 43.7 - 0.62 * t; return { eye: [x, 47.55 + h[0], g + k.lerp(1.25, 0.19, u) + h[1]], at: [x + 4, 48.05 + h[2], g + k.lerp(0.12, 0.40, u)], roll: 1.5 - t, sharp: [Math.max(s.front(0, -1) + 0.1, x + 0.9), 48, g + 0.4] }; },
  },
  vespine_a: {
    time: 2.4, looks: 160, fov: 25, aperture: 0.024, reach: 10, before: 1.0, shutter: 0.22,
    world: { seed: 3, map: 0, players: [COURT, LEAGUE] },
    light: { mood: 1, sun: sun(200, 60, 40), fog: 0.002, light: 1.7 }, stock: stock({ air: [0.022, 0.7, 0.3, 40], back: [0.7, 2.6, 60, 15], tint: [1.05, 1.0, 0.75, 0.09], gain: [1.03, 1, 0.94, 1.2] }),
    dress: (s, k) => {
      clear(s, 13);
      thicket(s, k, { r0: 5, r1: 13, a0: 140, a1: 262, share: 0.55, seed: 34, kinds: [7, 7, 6, 3, 5] });
      s.a = s.unit('Hornet', 0, 48, 48, 0);
      s.b = [[46.2, 46.6], [45.8, 49.6], [44.6, 48.4]].map(([x, y]) => s.unit('Hornet', 0, x, y, 8));
    },
    camera: (t, s, k) => { const g = s.ground(48, 48), a = 22 - 9 * t; return { eye: k.off([48.2, 48, g], a, 2.1 - 0.3 * t, 0.82 + 0.05 * t), at: [48.12, 48, g + 1.02], focus: 1.75 - 0.3 * t }; },
  },
  vespine_b: {
    time: 2.4, looks: 128, fov: 52, aperture: 0.02, reach: 18, before: 1.6, pace: 2.6,
    world: { seed: 3, map: 0, players: [COURT, LEAGUE] },
    light: { mood: 1, sun: sun(0, 35, 34), fog: 0.003, light: 1.6 }, stock: stock({ air: [0.022, 0.7, 0.3, 50], back: [0.7, 1.8, 60, 15], tint: [1.05, 1.0, 0.75, 0.09], gain: [1.03, 1, 0.94, 1.2] }),
    dress: (s, k) => {
      clear(s, 40);
      const mid = (x) => 48 + Math.sin(x * 0.22) * 2.2;
      thicket(s, k, { r0: 0, r1: 40, share: 0.62, seed: 37, kinds: [0, 1, 2, 3, 5, 6, 7], keep: (x, y) => { const d = Math.abs(y + 0.5 - mid(x)); return d > 1.7 && d < 9; } });
      s.mid = mid;
      s.l = [[0, 0], [-1.1, 0.7], [-1.2, -0.7], [-2.4, 0.1], [-3.3, 0.9], [-3.5, -0.8]].map(([a, b]) => s.unit('Hornet', 0, 20 + a, mid(20 + a) + b, 0, { more: 0 }));
    },
    action: (s) => s.l.forEach((u, i) => { for (let x = 23; x < 80; x += 3) s.move(0, [u], x, s.mid(x) + [0, 0.7, -0.7, 0.1, 0.9, -0.8][i], { attack: false, queue: x > 23 }); }),
    camera: (t, s, k) => {
      const w = s.where(s.l[3]) ?? { x: 48, y: 48 }, x = w.x - 1.5, y = s.mid(x), g = s.ground(x, y), h = k.hand(t, 0.03, 4);
      return { eye: [x, y + h[0], g + 1.55 + h[1]], at: [x + 4, s.mid(x + 4) * 0.6 + y * 0.4, g + 1.0], roll: (s.mid(x + 3) - y) * -7, focus: 2.9 };
    },
  },
  mantid_a: {
    time: 2.4, looks: 160, fov: 24, aperture: 0.026, reach: 9, before: 1.4,
    world: { seed: 3, map: 0, players: [SYNOD, LEAGUE] },
    light: { mood: 0, sun: sun(200, -42, 26), fog: 0.002, light: [8.4, 5.6, 5.0], zenith: [1.0, 0.9, 1.8], horizon: [1.6, 1.0, 1.2] }, stock: stock({ air: [0.018, 0.7, 0.35, 40], back: [0.5, 2.2, 60, 21], tint: [1.05, 0.86, 1.05, 0.09], gain: [1.03, 0.99, 1.02, 1.18], lift: [0.004, 0.0, 0.010, 0.48] }),
    dress: (s, k) => {
      clear(s, 13); level(s, 9);
      thicket(s, k, { r0: 1.6, r1: 9, a0: 120, a1: 300, share: 0.42, seed: 43, kind: 'Blossom', kinds: [3, 3, 1, 0] });
      thicket(s, k, { r0: 9, r1: 13, a0: 130, a1: 290, share: 0.5, seed: 44, kinds: [4, 3, 1] });
      s.a = s.unit('OrchidMantis', 0, 48, 48, 355, { stance: 'Passive' });
    },
    camera: (t, s, k) => { const g = s.ground(48, 48), a = 28 - 7 * t; return { eye: k.off([48.25, 48, g], a, 1.95 - 0.28 * t, 0.46 + 0.03 * t), at: [48.15, 48, g + 0.58], focus: 1.72 - 0.28 * t }; },
  },
  mantid_b: {
    time: 2.4, looks: 160, fov: 27, aperture: 0.020, reach: 9, before: 1.45, pace: (t) => (t < 1.1 ? 1 : 0.22),
    world: { seed: 3, map: 0, players: [SYNOD, LEAGUE] },
    light: { mood: 0, sun: sun(180, -44, 26), fog: 0.002, light: [8.4, 5.6, 5.0], zenith: [1.0, 0.9, 1.8], horizon: [1.6, 1.0, 1.2] }, stock: stock({ air: [0.018, 0.7, 0.35, 40], back: [0.5, 1.8, 60, 21], tint: [1.05, 0.86, 1.05, 0.09], gain: [1.03, 0.99, 1.02, 1.18], lift: [0.004, 0.0, 0.010, 0.48] }),
    dress: (s, k) => {
      clear(s, 13); level(s, 9);
      thicket(s, k, { x: 47, r0: 1.5, r1: 9, a0: 95, a1: 265, share: 0.45, seed: 53, kind: 'Blossom', kinds: [3, 3, 1, 0] });
      thicket(s, k, { r0: 9, r1: 13, a0: 100, a1: 260, share: 0.5, seed: 54, kinds: [4, 3, 1] });
      s.a = s.unit('OrchidMantis', 0, 47.3, 48.2, 0, { stance: 'Passive' });
      s.x = s.unit('Forager', 1, 50.6, 48.25, 180, { stance: 'Passive', load: 10, res: 'Resin', hp: 0.1 });
    },
    action: (s) => s.move(1, [s.x], 48.45, 48.22, { attack: false }),
    at: { 0.74: (s) => s.attack(0, [s.a], s.x) },
    camera: (t, s, k) => { const g = s.ground(48, 48); return { eye: [50.2 - 0.14 * t, 47.62 + 0.03 * t, g + 0.44], at: [47.5, 48.2, g + 0.46], sharp: [47.72, 48.2, g + 0.6] }; },
  },
  // ------------------------------------------------ III. The armies meet
  standoff: {
    time: 2.6, looks: 96, fov: 34, aperture: 0.05, reach: 20, before: 0.5,
    world: STUMP, light: war(90, 8, 13, { light: [7.2, 4.6, 2.9] }), stock: warfilm({ air: [0.034, 0.74, 0.5, 50] }),
    dress: (s, k) => { clear(s, 9.4); hosts(s, k, 3.4, { stance: 'Passive', loose: 0.1 }); },
    camera: (t, s, k) => { const g = s.ground(48, 44); return { eye: [48.2 - 0.08 * t, 41.6 + 0.2 * t, g + 0.5 + 0.1 * t], at: [48, 48.5, g + 0.62], sharp: [48, 45.6, g] }; },
  },
  face_red: {
    time: 1.4, looks: 160, fov: 20, aperture: 0.013, reach: 9, before: 0.7,
    world: STUMP, light: war(20, 30, 15), stock: warfilm({ air: [0.03, 0.74, 0.4, 40] }),
    dress: (s, k) => { clear(s, 9.4); hosts(s, k, 5.0, { stance: 'Passive', loose: 0.1, depth: 3, red: ['BulletAnt', 'Biter', 'Biter'] }); s.a = s.near(0, 'BulletAnt', 50.6, 48); },
    camera: (t, s, k) => { const w = s.where(s.a); return { eye: k.off([w.x, w.y, w.h], w.face + 24, 1.35 - 0.12 * t, 0.24), at: s.on(s.a, 0.32, 0.25), sharp: s.on(s.a, 0.5, 0.33) }; },
  },
  face_blue: {
    time: 1.4, looks: 160, fov: 22, aperture: 0.016, reach: 9, before: 0.7,
    world: STUMP, light: war(200, -30, 15), stock: warfilm({ air: [0.03, 0.74, 0.4, 40] }),
    dress: (s, k) => { clear(s, 9.4); hosts(s, k, 5.0, { stance: 'Passive', loose: 0.1, depth: 3 }); s.a = s.near(1, 'StagKnight', 45.4, 48); },
    camera: (t, s, k) => { const w = s.where(s.a); return { eye: k.off([w.x, w.y, w.h], w.face - 20, 2.1 - 0.16 * t, 0.26), at: s.on(s.a, 0.42, 0.32), sharp: s.on(s.a, 0.62, 0.3) }; },
  },
  charge_red: {
    time: 1.4, looks: 96, fov: 38, aperture: 0.022, reach: 14, before: 1.0, pace: 2.1,
    world: STUMP, light: war(0, 26, 15), stock: warfilm(),
    dress: (s, k) => { clear(s, 9.4); hosts(s, k, 13, { depth: 4, red: ['BulletAnt', 'Biter', 'Biter', 'Pincer'] }); sweep(s, 1.5, 53.0, 47.4); },
    action: (s) => fight(s),
    camera: (t, s, k) => { const x = s.front(0, -1) - 1.35 + 0.35 * t, h = k.hand(t * 2.2, 0.035, 5), g = s.ground(x, 47.4); return { eye: [x, 47.3 + h[0], g + 0.24 + h[1] * 0.6], at: [x + 3, 48.1 + h[2], g + 0.34], roll: 3 + h[0] * 40, sharp: [x + 1.5, 48, g] }; },
  },
  charge_blue: {
    time: 1.4, looks: 128, fov: 36, aperture: 0.022, reach: 14, before: 0.8, pace: 1.7,
    world: STUMP, light: war(180, -26, 15), stock: warfilm(),
    dress: (s, k) => { clear(s, 9.4); hosts(s, k, 14, { depth: 4 }); sweep(s, 1.6, 43.6, 48.4); },
    action: (s) => fight(s),
    camera: (t, s, k) => { const x = s.front(1, 1) + 1.35 - 0.3 * t, h = k.hand(t * 2.2, 0.03, 9), g = s.ground(x, 48.6); return { eye: [x, 48.6 + h[0], g + 0.25 + h[1] * 0.5], at: [x - 3, 47.9 + h[2], g + 0.30], roll: -3 + h[0] * 40, sharp: [x - 1.0, 48, g] }; },
  },
  closing: {
    time: 1.2, looks: 64, fov: 40, aperture: 0.03, reach: 18, before: 0.9, pace: 1.6,
    world: STUMP, light: war(90, 30, 18), stock: warfilm(),
    dress: (s, k) => { clear(s, 9.4); hosts(s, k, 11, {}); },
    action: (s) => fight(s),
    camera: (t, s, k) => { const g = s.ground(48, 48); return { eye: [48, 41.5 + t, g + 8.6 - 1.2 * t], at: [48, 47.6, g], roll: 4 * t }; },
  },
  // ------------------------------------------------ IV. War
  clash: {
    time: 2.4, looks: 144, fov: 36, aperture: 0.024, reach: 16, before: 1.75, pace: (t) => (t < 0.2 ? 1.7 : t < 1.25 ? 0.42 : 1.0),
    world: STUMP, light: war(90, -28, 14, { light: [11.5, 6.0, 2.6] }), stock: warfilm({ air: [0.022, 0.74, 0.3, 50] }),
    dress: (s, k) => { clear(s, 9.4); hosts(s, k, 5.4, { depth: 5 }); sweep(s, 1.6, 48.4, 44.9); s.rnd = k.dice(4); },
    action: (s) => fight(s),
    each: (t, s) => { const r = () => s.rnd() - 0.5; if (t < 0.3) for (let i = 0; i < 4; i++) s.do({ op: 'puff', x: 48.7 + r() * 0.8, y: 46 + s.rnd() * 6, h: 0.15, n: 3, r: 1.3, size: 0.34, a: 0.42, c: [0.50, 0.34, 0.20] }, { op: 'puff', what: 'crumbs', x: 48.7 + r() * 0.6, y: 45.6 + s.rnd() * 3, h: 0.2, n: 9, r: 2.8, size: 0.05, c: [0.24, 0.13, 0.07] }); },
    camera: (t, s, k) => { const g = s.ground(48.4, 43.6), h = k.hand(t, 0.03, 1); return { eye: [48.2 + 0.25 * t + h[0], 43.5 + 0.3 * t, g + 0.46 + h[1] * 0.4 + jolt(t, 0.08)], at: [48.5 + 0.1 * t, 48, g + 0.52 + jolt(t + 0.01, 0.08)], sharp: [48.4, 46.0, g] }; },
  },
  thick: {
    time: 1.6, looks: 128, fov: 44, aperture: 0.024, reach: 12, before: 4.5, pace: 1.1,
    world: STUMP, light: war(60, -34, 15, { light: [11, 5.8, 2.5] }), stock: warfilm(),
    dress: (s, k) => { clear(s, 9.4); hosts(s, k, 3.2, {}); },
    action: (s) => fight(s),
    camera: (t, s, k) => { const g = s.ground(47.6, 45.4), h = k.hand(t * 2.4, 0.05, 11); return { eye: [47.0 + 0.7 * t + h[0], 44.9 + 0.5 * t, g + 0.72 + h[1]], at: [48.0 + 0.4 * t, 48.4 + h[2], g + 0.32], roll: h[0] * 60, sharp: [47.8, 46.9, g] }; },
  },
  duel: {
    time: 2.4, looks: 160, fov: 30, aperture: 0.024, reach: 11, before: 1.0, pace: (t) => (t < 0.45 ? 1.2 : 0.3),
    world: STUMP, light: war(110, -30, 16, { light: [12, 6.2, 2.7] }), stock: warfilm(),
    dress: (s, k) => {
      clear(s, 9.4); hosts(s, k, 3.2, { y: 51.5, files: 9 });
      sweep(s, 1.2, 48.4, 45.6); s.a = s.unit('StagKnight', 1, 47.45, 47.0, 0, { stance: 'StandGround' }); s.b = s.unit('BulletAnt', 0, 48.55, 47.05, 180, { stance: 'StandGround' });
    },
    action: (s) => { fight(s); s.attack(1, [s.a], s.b); s.attack(0, [s.b], s.a); },
    at: { 0: (s) => s.do({ op: 'pose', id: s.a, act: 'Attack' }, { op: 'pose', id: s.b, act: 'Attack' }) },
    camera: (t, s, k) => { const g = s.ground(48, 47), h = k.hand(t, 0.012, 7); return { eye: [48.7 - 0.12 * t + h[0], 44.95 + 0.16 * t, g + 0.34 + h[1]], at: [48.0, 47.05, g + 0.38], sharp: [48.0, 46.9, g + 0.3] }; },
  },
  volley: {
    time: 2.2, looks: 96, fov: 40, aperture: 0.03, reach: 14, before: 0.35, pace: 0.9,
    world: STUMP, light: war(168, -22, 15, { light: [11, 5.8, 2.5] }), stock: warfilm({ air: [0.02, 0.74, 0.3, 50] }),
    dress: (s, k) => {
      clear(s, 9.4);
      s.a = s.block('Spitter', 0, 50.8, 48, 180, 39, 13, 0.72, { stance: 'StandGround' });
      s.b = s.block('Biter', 1, 46.6, 48, 0, 72, 12, 0.85);
    },
    action: (s) => { const r = s.b; s.a.forEach((u, i) => s.attack(0, [u], r[(i * 5) % 24])); s.move(1, s.b, 56, 48); },
    camera: (t, s, k) => { const g = s.ground(52, 45), h = k.hand(t, 0.02, 3); return { eye: [52.3 - 0.3 * t, 45.6 + 0.2 * t + h[0], g + 0.5 + 0.1 * t], at: [47, 48.0, g + 0.72], sharp: [50.7, 46.4, g + 0.4] }; },
  },
  rollers: {
    time: 2.0, looks: 96, fov: 42, aperture: 0.022, reach: 12, before: 1.9, pace: 3.4,
    world: STUMP, light: war(180, 32, 16, { light: [11, 5.8, 2.5] }), stock: warfilm(),
    dress: (s, k) => {
      clear(s, 9.4);
      sweep(s, 1.7, 48.9, 48.6);
      s.a = [[45.0, 48.1], [44.3, 46.4], [44.0, 49.9], [42.8, 47.3], [42.5, 49.0]].map(([x, y]) => s.unit('Roller', 1, x, y, 0, { stance: 'Passive' }));
      s.b = [...s.block('Biter', 0, 48.8, 46.9, 180, 10, 5, 0.8, { stance: 'Passive', hp: 0.2 }), ...s.block('Spitter', 0, 49.6, 49.4, 180, 8, 4, 0.8, { stance: 'Passive', hp: 0.2 })];
    },
    action: (s) => { s.a.forEach((u) => { const w = s.where(u); s.move(1, [u], w.x + 20, w.y, { attack: false }); }); s.b.forEach((u) => { const w = s.where(u); s.move(0, [u], w.x + 9, w.y + (w.y - 48) * 1.5, { attack: false }); }); },
    camera: (t, s, k) => { const g = s.ground(50, 48), h = k.hand(t * 2.5, 0.02 + 0.02 * t, 6); return { eye: [49.75 + 0.05 * t, 48.7 + h[0], g + 0.20 + h[1] * 0.3], at: [46, 48.15 + h[2], g + 0.62], roll: h[1] * 50, sharp: [Math.min(s.where(s.a[0])?.x + 0.75, 49.7), 48.1, g + 0.5] }; },
  },
  boil: {
    time: 2.2, looks: 128, fov: 34, aperture: 0.022, reach: 12, before: 0.55, pace: 0.8,
    world: STUMP, light: war(140, -24, 17, { light: [12, 6.6, 3.0] }), stock: warfilm({ air: [0.02, 0.74, 0.3, 50] }),
    dress: (s, k) => {
      clear(s, 9.4); sweep(s, 0.95, 50.6, 45.3);
      s.a = [[49.6, 46.6], [49.9, 47.9], [50.2, 49.3]].map(([x, y]) => s.unit('Bombardier', 0, x, y, 180, { stance: 'StandGround' }));
      s.b = s.block('Biter', 1, 45.8, 48, 0, 40, 10, 0.85, { hp: 0.5 });
    },
    action: (s) => { s.a.forEach((u, i) => s.attack(0, [u], s.b[3 + i * 2])); s.move(1, s.b, 56, 48); },
    camera: (t, s, k) => { const g = s.ground(50, 45), h = k.hand(t, 0.02, 8); return { eye: [51.1 - 0.12 * t, 44.7 + 0.1 * t + h[0], g + 0.42 + h[1] * 0.5], at: [48.4, 47.4, g + 0.46], sharp: [49.6, 46.5, g + 0.35] }; },
  },
  dive: {
    time: 2.0, looks: 128, fov: 58, aperture: 0.014, reach: 14, before: 0.75, pace: 2.6, shutter: 0.35,
    world: { ...STUMP, players: [COURT, ORDER] }, light: war(0, 24, 22, { light: [11, 6.2, 2.9] }), stock: warfilm({ back: [0.4, 1.2, 60, 27] }),
    dress: (s, k) => {
      clear(s, 9.4); const r = k.dice(5);
      s.a = Array.from({ length: 34 }, (_, i) => s.unit('Hornet', 0, 53.2 + r() * 9, 48 + (r() - 0.5) * 6.0, 180, { stance: 'Passive' }));
      s.b = s.block('Biter', 1, 45.5, 48, 0, 44, 11, 0.85, { stance: 'Passive' });
    },
    action: (s) => s.a.forEach((u) => { const w = s.where(u); s.move(0, [u], 30, w.y, { attack: false }); }),
    camera: (t, s, k) => { const g = s.ground(48.6, 48), h = k.hand(t * 2.4, 0.03, 2); return { eye: [48.4, 47.9 + h[0], g + 0.34], at: [52.4 - 0.9 * t, 48 + h[1], g + 1.75 + 0.1 * t], roll: h[2] * 60, focus: 3.4 }; },
  },
  reap: {
    time: 1.6, looks: 160, fov: 34, aperture: 0.022, reach: 11, before: 0.6, pace: 0.9,
    world: { ...STUMP, players: [SYNOD, LEAGUE] }, light: war(70, -30, 16, { light: [12, 6.4, 3.0] }), stock: warfilm({ air: [0.024, 0.76, 0.3, 50] }),
    dress: (s, k) => {
      clear(s, 9.4); hosts(s, k, 3.2, { x: 47.4, y: 51.2, files: 9, red: ['OrchidMantis', 'OrchidMantis', 'Biter'], blue: ['Biter', 'BulletAnt', 'Biter'] });
      s.a = s.unit('OrchidMantis', 0, 47.9, 46.9, 180, { stance: 'StandGround' });
      s.b = [[47.0, 46.85, 0], [46.95, 47.7, 340], [47.3, 46.0, 40], [46.0, 47.2, 0], [46.2, 46.2, 15]].map(([x, y, f]) => s.unit('Biter', 1, x, y, f, { hp: 0.4 }));
    },
    action: (s) => { fight(s); s.attack(0, [s.a], s.b[0]); s.attack(1, s.b, s.a); },
    at: { 0.2: (s) => s.do({ op: 'pose', id: s.a, act: 'Attack' }) },
    camera: (t, s, k) => { const g = s.ground(47.4, 46.6), h = k.hand(t * 2, 0.02, 7); return { eye: k.off([47.45, 46.9, g], 246 + 10 * t, 2.1 - 0.15 * t, 0.42 + h[1]), at: [47.55, 46.95 + h[0], g + 0.55], sharp: [47.7, 46.8, g + 0.5] }; },
  },
  legs: {
    time: 1.2, looks: 128, fov: 62, aperture: 0.006, reach: 12, before: 0.9, pace: 2.0, shutter: 0.35,
    world: STUMP, light: war(0, 16, 14), stock: warfilm(),
    dress: (s, k) => { clear(s, 9.4); hosts(s, k, 6, { depth: 4, red: ['BulletAnt', 'Biter', 'Biter', 'Pincer'], blue: ['Biter'] }); s.do({ op: 'clear', x: 45, y: 48, r: 3.4, what: 'units' }); sweep(s, 1.5, 49.9, 48.1); },
    action: (s) => all(s, 0, -20, 0),
    camera: (t, s, k) => { const x = 49.2, g = s.ground(x, 48), h = k.hand(t * 3, 0.02, 5); return { eye: [x, 48.2, g + 0.075 + Math.abs(h[1]) * 0.6], at: [x + 2, 48.1 + h[2], g + 0.32], roll: -5 + h[0] * 60, focus: 1.0 }; },
  },
  tower: {
    time: 1.6, looks: 96, fov: 58, aperture: 0.016, reach: 14, before: 2.4, pace: 1.2,
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] }, light: war(270, 40, 20), stock: warfilm({ back: [0.3, 0.8, 60, 33] }),
    dress: (s, k) => {
      clear(s, 24); level(s, 20, 1.7);
      for (let x = 34; x <= 62; x++) s.building([42, 48, 54].includes(x) ? 'StingTower' : 'GritWall', 1, x, 50);
      s.building('Spire', 1, 44, 56);
      s.l = [...s.block('Biter', 0, 47, 48.6, 90, 132, 22, 0.8, { loose: 0.3 }), ...s.block('BulletAnt', 0, 47, 43.0, 90, 40, 14, 1.0, { loose: 0.3 })];
      s.w = s.block('Spitter', 1, 46, 51.4, 270, 40, 20, 0.8, { stance: 'StandGround' });
      thicket(s, k, { r0: 16, r1: 24, a0: 200, a1: 340, share: 0.5, seed: 92 });
    },
    action: (s) => { s.l.forEach((u) => { const w = s.where(u); s.move(0, [u], w.x, 49.7, { attack: true }); }); s.w.forEach((u, i) => s.attack(1, [u], s.l[(i * 7) % 70])); },
    camera: (t, s, k) => { const g = s.ground(45, 50), h = k.hand(t * 2, 0.03, 9); return { eye: [44.4 + h[0], 51.6 - 0.25 * t, g + 1.75 + h[1]], at: [45.4 + 0.4 * t, 47.8, g + 0.35], roll: -4, sharp: [45.2, 49.2, g + 0.2] }; },
  },
  titan: {
    time: 2.4, looks: 192, fov: 34, aperture: 0.022, reach: 11, before: 2.2, pace: (t) => (t < 0.85 ? 1.3 : 0.25),
    world: STUMP, light: war(75, -30, 15, { light: [13, 6.6, 2.8] }), stock: warfilm({ air: [0.024, 0.76, 0.3, 50] }),
    dress: (s, k) => {
      clear(s, 9.4); hosts(s, k, 3.4, { x: 46.6, y: 51.4, files: 9 });
      sweep(s, 1.0, 47.3, 44.9); s.a = s.unit('Hercules', 1, 46.0, 46.6, 0, { stance: 'StandGround' });
      s.b = [[47.35, 46.35, 185], [47.3, 47.3, 210], [46.85, 48.0, 240], [48.2, 46.8, 180], [48.4, 47.7, 190], [45.6, 48.1, 280], [48.3, 45.8, 170]].map(([x, y, f], i) => s.unit(i % 3 ? 'Biter' : 'Pincer', 0, x, y, f));
    },
    action: (s) => { fight(s); s.attack(0, s.b, s.a); s.attack(1, [s.a], s.b[0]); },
    at: { 0: (s) => s.do({ op: 'pose', id: s.a, act: 'Attack' }) },
    camera: (t, s, k) => { const g = s.ground(46.4, 46.4); return { eye: k.off([46.4, 46.6, g], 300 + 8 * t, 2.05 - 0.1 * t, 0.40), at: [46.4, 46.6, g + 0.52 + 0.06 * t], sharp: s.on(s.a, 0.45, 0.5) }; },
  },
  siege: {
    time: 2.4, looks: 96, fov: 44, aperture: 0.03, reach: 20, before: 1.6, pace: (t) => (t < 1.07 ? 1.15 : 1.9),
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    // Lightning, and once more when the gate gives way.
    light: (t) => { const f = Math.exp(-t * 8) * 0.8 + (t > 0.2 ? Math.exp(-(t - 0.2) * 5) * 0.7 : 0) + (t > 1.07 ? Math.exp(-(t - 1.07) * 5) * 1.0 : 0); return { mood: 5, sun: sun(90, -34, 30), fog: 0.004, rain: 0.45, light: [3.4 + 7 * f, 4.1 + 8 * f, 5.4 + 10 * f], zenith: 0.5, horizon: 0.44, haze: 0.4, exposure: 1.05 }; },
    stock: stock({ air: [0.016, 0.6, 0.3, 50], back: [0.2, 0.9, 60, 5], tint: [0.7, 0.95, 1.2, 0.09], dev: [1.0, 0.3, 0.85, 0.003], lift: [0.0, 0.004, 0.014, 0.52], gain: [0.97, 1, 1.06, 1.1] }),
    dress: (s, k) => {
      clear(s, 24); level(s, 22, 1.6);
      for (let x = 34; x <= 62; x++) if (Math.abs(x - 48) > 1) s.building([38, 45, 51, 58].includes(x) ? 'StingTower' : 'GritWall', 1, x, 50);
      s.gate = s.building('GritGate', 1, 47, 50);
      s.building('Spire', 1, 46, 57); s.building('BeetleRun', 1, 39, 55); s.building('ChitinForge', 1, 54, 55);
      s.w = s.block('Spitter', 1, 48, 51.8, 270, 44, 22, 0.9, { stance: 'StandGround' });
      s.l = [...s.block('Biter', 0, 48, 46.7, 90, 108, 18, 0.8, { loose: 0.25, stance: 'Passive' }), ...s.block('BulletAnt', 0, 48, 42.0, 90, 28, 14, 1.0, { loose: 0.25, stance: 'Passive' })];
      s.r = [[47.2, 48.2], [48.9, 48.1]].map(([x, y]) => s.unit('Roller', 0, x, y, 90, { stance: 'StandGround' }));
    },
    action: (s) => { s.attack(0, s.r, s.gate); s.w.forEach((u, i) => s.attack(1, [u], s.l[(i * 7) % 60])); },
    at: { 1.0667: (s) => {
      s.order(1, { Delete: { ids: [s.gate] } });
      for (let i = 0; i < 6; i++) s.do({ op: 'puff', x: 47.3 + i * 0.5, y: 50.3, h: 0.5, n: 14, r: 1.6, size: 0.42, a: 0.55, c: [0.34, 0.33, 0.33] }, { op: 'puff', what: 'crumbs', x: 47.3 + i * 0.5, y: 50.0, h: 0.8, n: 26, r: 3.4, size: 0.07, c: [0.2, 0.17, 0.14] });
    }, 1.2: (s) => s.l.forEach((u) => { const w = s.where(u); if (w) s.move(0, [u], 48 + (w.x - 48) * 0.2, w.y + 9, { attack: false }); }) },
    camera: (t, s, k) => { const g = s.ground(48, 43), h = k.hand(t * 1.6, 0.03, 4); return { eye: [47.2 + 0.25 * t + h[0], 43.9 + 0.75 * t, g + 0.92 + h[1] + jolt(t - 1.07, 0.09, 5)], at: [48.0, 50.5, g + 1.05 + jolt(t - 1.08, 0.09, 5)], sharp: [48, 48.8, g + 0.3] }; },
  },
  glow: {
    time: 2.4, looks: 128, fov: 32, aperture: 0.03, reach: 12, before: 3.0,
    world: { seed: 3, map: 0, players: [SYNOD, LEAGUE] },
    light: { mood: 3, sun: sun(70, -30, 24), fog: 0.004, light: 2.2, exposure: 1.35, fireflies: true }, stock: stock({ air: [0.03, 0.7, 0.35, 40], back: [0.8, 1.4, 60, 41], dev: [1.0, 0.5, 0.8, 0.003], lift: [0, 0.004, 0.014, 0.4], gain: [0.98, 1, 1.05, 1.15] }),
    dress: (s, k) => {
      clear(s, 14); level(s, 10);
      thicket(s, k, { r0: 7, r1: 14, a0: -20, a1: 160, share: 0.5, seed: 71, kinds: [4, 4, 3, 1, 5] });
      s.a = [[46.6, 48.3, 350], [47.0, 49.5, 335], [47.2, 47.2, 5], [45.9, 49.1, 345]].map(([x, y, f]) => s.unit('Luminary', 0, x, y, f, { stance: 'Passive' }));
      s.b = [[50.4, 48.1, 180], [50.9, 49.3, 190], [50.6, 47.0, 170], [51.8, 48.5, 180]].map(([x, y, f]) => s.unit('StagKnight', 1, x, y, f, { stance: 'Passive' }));
    },
    action: (s) => s.a.forEach((u, i) => s.do({ op: 'order', owner: 0, cmd: { Do: { units: [u], verb: 'Sway', target: s.b[i], queue: false } } })),
    camera: (t, s, k) => { const g = s.ground(48, 46); return { eye: [46.2 + 0.25 * t, 44.8 + 0.1 * t, g + 0.5], at: [47.25 + 0.15 * t, 48.5, g + 0.55], sharp: [46.8, 47.4, g + 0.4] }; },
  },
  heart: {
    time: 2.2, looks: 160, fov: 28, aperture: 0.024, reach: 11, before: 1.2, pace: 1.5,
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    light: { mood: 3, sun: sun(0, 34, 22), fog: 0.004, light: 2.4, exposure: 1.3, fireflies: true }, stock: stock({ air: [0.03, 0.7, 0.35, 40], back: [0.8, 1.4, 60, 33], dev: [1.0, 0.5, 0.8, 0.003], lift: [0, 0.003, 0.012, 0.42], gain: [1.0, 1, 1.03, 1.15] }),
    dress: (s, k) => {
      clear(s, 18); level(s, 15);
      thicket(s, k, { r0: 0, r1: 18, share: 0.5, seed: 81, kinds: [4, 0, 3, 1, 5, 2], keep: (x, y) => Math.abs(y + 0.5 - 48) > 2.6 });
      s.a = s.unit('Luminary', 0, 53.2, 48, 180, { stance: 'Passive' }); s.tell(s.a, { heart: true });
      s.b = [[52.6, 47.0], [52.4, 49.0], [54.3, 47.2], [54.5, 48.9], [55.6, 48.0]].map(([x, y], i) => s.unit(i % 2 ? 'Biter' : 'BulletAnt', 0, x, y, 180, { stance: 'Passive' }));
    },
    action: (s) => all(s, 0, -26, 0),
    camera: (t, s, k) => { const w = s.where(s.a), h = k.hand(t * 1.5, 0.02, 3), g = w.h; return { eye: [w.x - 2.5 + 0.12 * t, 47.5 + h[0], g + 0.34 + h[1] * 0.5], at: [w.x + 0.2, 48.0, g + 0.42], sharp: [w.x - 0.2, 48, g + 0.4] }; },
  },
  fall: {
    time: 2.4, looks: 96, fov: 46, aperture: 0.03, reach: 18, before: 2.0, pace: (t) => (t < 0.55 ? 1 : 0.55),
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    light: war(90, -30, 18, { light: [11, 5.8, 2.6] }), stock: warfilm({ air: [0.016, 0.74, 0.3, 50] }),
    dress: (s, k) => {
      clear(s, 18); level(s, 15);
      thicket(s, k, { r0: 11, r1: 18, a0: 20, a1: 160, share: 0.5, seed: 91 });
      s.t = s.building('Spire', 1, 46, 50); s.do({ op: 'building_set', id: s.t, hp: 0.2 });
      s.building('BroodCell', 1, 42, 52); s.building('BroodCell', 1, 52, 53); s.building('MandiblePit', 1, 54, 49);
      s.l = [...s.block('Biter', 0, 48, 48.0, 90, 40, 14, 0.85, { stance: 'Passive' }), ...s.block('BulletAnt', 0, 48, 45.4, 90, 8, 8, 1.0, { stance: 'Passive' })];
      s.r = [[45.0, 47.6], [51.4, 47.7]].map(([x, y]) => s.unit('Roller', 0, x, y, 90));
      s.rnd = k.dice(8);
    },
    action: (s) => s.attack(0, [...s.l, ...s.r], s.t),
    at: { 0.5333: (s) => { s.order(1, { Delete: { ids: [s.t] } }); s.l.forEach((u) => { const w = s.where(u); if (w) s.move(0, [u], 48 + (w.x - 48) * 2.2, w.y - 6, { attack: false }); }); } },
    // It goes down into its own dust, which then rolls over the camera.
    each: (t, s) => {
      const q = t - 0.5333; if (q < 0 || q > 2.2) return;
      const r = () => s.rnd() - 0.5, low = Math.min(q / 1.4, 1), steps = [];
      for (let i = 0; i < 3; i++) steps.push({ op: 'puff', x: 48 + r() * 3.4, y: 51.4 + r() * 2.6, h: 3.6 * (1 - low) * s.rnd() + 0.3, n: 2, r: 1.6, size: 0.8 + 0.6 * low, a: 0.42, c: [0.46, 0.33, 0.21] });
      for (let i = 0; i < 3; i++) steps.push({ op: 'puff', x: 48 + r() * 5.0, y: 49.6 - q * 1.5 + r() * 1.2, h: 0.25, n: 2, r: 2.4, size: 0.7 + 0.4 * q, a: 0.36, c: [0.44, 0.31, 0.20] });
      if (q < 1.2) for (let i = 0; i < 4; i++) steps.push({ op: 'puff', what: 'crumbs', x: 48 + r() * 3, y: 50.6 + r(), h: 3.4 * (1 - low) * s.rnd() + 0.4, n: 7, r: 2.6, size: 0.09, c: [0.20, 0.12, 0.07] });
      s.do(steps);
    },
    camera: (t, s, k) => { const g = s.ground(48, 44), q = Math.max(t - 0.55, 0), sh = q > 0 ? 0.05 * Math.exp(-q * 1.1) : 0; return { eye: [46.7 + 0.15 * t, 43.6 + 0.1 * t + sh * Math.sin(q * 61), g + 0.6 + sh * Math.sin(q * 83)], at: [48.0, 52, g + 2.7 - 0.45 * k.smooth(q / 1.6) + sh * Math.sin(q * 70 + 1)], sharp: [48, 50, g + 1] }; },
  },
  // ------------------------------------------------ VI. All of it
  everything: {
    time: 8.8, looks: (t) => (t < 4 ? 144 : t < 5.2 ? 96 : 56), fov: 38, aperture: 0.03, reach: 14, before: 3.4, pace: 1.0,
    world: { seed: 11, map: 4, size: 96, players: [LEAGUE, ORDER, COURT, SYNOD].map((p, i) => ({ ...p, team: i % 2 })) },
    light: war(110, -36, 18, { light: [10.5, 6.0, 2.9], fog: 0.0030 }), stock: (t, k) => warfilm({ air: [k.lerp(0.018, 0.010, k.smooth(t / 5)), 0.74, 0.25, 70], back: [0.34, 0.8, 60, 27] }),
    dress: (s, k) => {
      clear(s, 44); level(s, 18, 2.2, 48, 56, 26); s.do({ op: 'ground', x: 48, y: 56, r: 30, kind: 7 }); sweep(s, 1.5, 47.4, 45.6);
      thicket(s, k, { x: 48, y: 52, r0: 31, r1: 38, a0: 30, a1: 160, share: 0.6, seed: 111, kinds: [2, 4, 5, 6, 3] });
      const gap = { Hercules: 1.5, StagKnight: 1.12, OrchidMantis: 1.1, Hornet: 1.0, Bombardier: 1.1, Courser: 0.95 };
      // Two hosts, side by side with their friends, twenty ranks deep.
      s.rows = [];
      const rows = (side, list) => { let u = 0; for (const [kind, o, deep] of list) { const g = gap[kind] ?? 0.86, m = Math.floor(35 / g); s.rows.push({ o, u, ids: s.block(kind, o, 48 + side * (1.7 + u), 55, side > 0 ? 180 : 0, m * deep, m, g, { loose: 0.3 }) }); u += g * deep + 0.35; } };
      // The slow in front, or gaps would open.
      rows(1, [['Biter', 0, 3], ['Pincer', 0, 2], ['Biter', 2, 3], ['BulletAnt', 0, 2], ['Biter', 0, 4], ['Pincer', 2, 3], ['BulletAnt', 0, 3], ['Biter', 2, 5], ['Courser', 0, 3], ['Hornet', 2, 3]]);
      rows(-1, [['StagKnight', 1, 1], ['Biter', 1, 2], ['Hercules', 1, 1], ['Biter', 3, 3], ['OrchidMantis', 3, 2], ['Biter', 1, 4], ['StagKnight', 1, 2], ['Biter', 3, 4], ['OrchidMantis', 3, 2], ['Biter', 1, 4], ['Courser', 3, 3]]);
      // What they fight for, far off in the haze.
      s.building('Spire', 0, 58, 77); s.building('Spire', 1, 34, 77); s.building('AmberMonument', 2, 45, 80);
      for (const [o, x, y] of [[0, 54, 75], [0, 64, 78], [0, 67, 74], [1, 41, 76], [1, 31, 75], [1, 27, 79]]) s.building('StingTower', o, x, y);
      s.fly = Array.from({ length: 26 }, (_, i) => s.unit('Hornet', 2, 58 + i * 1.3, 40 + (i * 5) % 14, 180, { stance: 'Passive' }));
      s.rnd = k.dice(9);
      s.go = (from, to) => s.rows.forEach((r) => { if (r.u >= from && r.u < to) r.ids.forEach((id) => { const w = s.where(id); if (w) s.move(r.o, [id], w.x + (r.o % 2 ? 14 : -14), w.y, { attack: true }); }); });
    },
    action: (s) => { s.go(0, 99); s.fly.forEach((u) => { const w = s.where(u); s.move(2, [u], 14, w.y, { attack: false }); }); },
    each: (t, s) => s.do(Array.from({ length: 2 }, () => ({ op: 'puff', x: 40 + s.rnd() * 16, y: 48 + s.rnd() * 26, h: 0.3, n: 3, r: 1.2, size: 0.6, a: 0.28, c: [0.5, 0.36, 0.23] }))),
    camera: (t, s, k) => {
      const g = s.ground(48, 47), u = k.smoother(t / 8.6), d = 1.7 * Math.pow(8.4, u), el = k.lerp(9, 19, k.smooth(t / 7.5)) * Math.PI / 180, az = 292 - 24 * u, h = k.hand(t, 0.02 * d / 3, 5);
      return { eye: k.add(k.off([48, 47.2, g + 0.35 * (1 - u)], az, d * Math.cos(el), d * Math.sin(el)), h), at: [48, 47.2 + 4.4 * u, g + 0.35 * (1 - u) + 1.1 * u], reach: Math.min(6 + d * 2.4, 46), aperture: 0.02 + d * 0.0025, near: 0.03 + d * 0.01 };
    },
  },
  // ------------------------------------------------ After the logo
  spider: {
    time: 3.9, looks: 128, fov: 30, aperture: 0.020, reach: 11, before: 0.6, pace: (t) => (t < 2.4 ? 1 : 1.35),
    world: { seed: 3, map: 0, players: [LEAGUE, ORDER] },
    // Moonlight from behind; when it leaps, light falls on its face.
    light: (t) => (t < 2.4 ? { mood: 3, sun: sun(90, 34, 30), fog: 0.004, light: 2.1, exposure: 1.2 } : { mood: 3, sun: sun(90, 158, 32), fog: 0.004, light: 2.6 + 8 * Math.exp(-(t - 2.4) * 7), leaf: 0.3, exposure: 1.1 }),
    stock: (t) => stock({ air: [0.034, 0.7, 0.35, 40], back: [0.5, 0.5, 60, 52], ...(t < 2.4 ? { dev: [0.95, 0.4, 1.0, 0.003], lift: [0, 0.002, 0.010, 0.5], gain: [0.97, 1, 1.05, 1.02] } : { dev: [1.0, 0.25, 1.35, 0.007], lift: [0, 0.0, 0.006, 0.72], gain: [1.02, 0.98, 1.05, 0.62] }) }),
    dress: (s, k) => {
      clear(s, 14); level(s, 10); sweep(s, 1.2, 47.7, 45.6); sweep(s, 1.4, 48.6, 48.2);
      thicket(s, k, { r0: 3.2, r1: 14, a0: 20, a1: 160, share: 0.55, seed: 101, kinds: [4, 0, 4, 1, 5] });
      s.a = s.unit('Forager', 0, 49.5, 47.6, 180, { stance: 'Passive', load: 10, res: 'Resin' });
      s.x = s.unit('WolfSpider', 255, 48.0, 52.0, 270, { stance: 'Passive' });
    },
    action: (s) => s.move(0, [s.a], 47.9, 47.6, { attack: false }),
    at: { 1.75: (s) => s.tell(s.a, { face: 120 }), 2.4: (s) => { s.do({ op: 'clear', x: 48, y: 47.6, r: 0.5, what: 'units' }); s.do({ op: 'pose', id: s.x, act: 'Attack' }); } },
    each: (t, s) => { if (t >= 2.39) s.tell(s.x, { face: 268 }); },
    camera: (t, s, k) => { const g = s.ground(48, 46), q = Math.max(t - 2.4, 0), u = k.out(q / 0.2, 3), w = s.where(s.x); return { eye: [k.lerp(48.05, w.x - 0.12, u), k.lerp(44.9 + 0.1 * t, w.y - 1.12 + 0.2 * q, u), g + k.lerp(0.34, 0.26, u)], at: [k.lerp(48.0, w.x, u), k.lerp(52, w.y, u), g + k.lerp(0.42, 0.33, u) + jolt(q, 0.06, 3)], roll: 40 * jolt(q, 0.05, 3), fov: k.lerp(30, 52, u), aperture: k.lerp(0.02, 0.008, u), sharp: u > 0.02 ? [w.x, w.y - 0.45, g] : [48, 47.5, g] }; },
  },
};
function k0() {
  return (t, s, k) => {
    const p = k.path([0, 48.9, 32.6, 0.5, 48.3, 40, 1.0], [1.2, 48.8, 33.6, 1.5, 48.2, 42, 1.6], [2.6, 48.4, 34.0, 4.6, 48, 46, 2.0], [4.6, 47.6, 33.0, 8.4, 48, 50, 1.6])(t), g = s.ground(48, 36);
    return { eye: [p[0], p[1], g + p[2]], at: [p[3], p[4], g + p[5]], focus: Math.max(7 + t * 2.4, 7) };
  };
}
