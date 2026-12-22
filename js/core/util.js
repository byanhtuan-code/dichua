/* Shared utility helpers. */
if (typeof window !== 'undefined') window.G = window.G || {};

/* Height of airborne projectiles and effects above the ground plane. */
G.LIFT = 18;

/* hash() runs once per map tile and per tile variant, so its arithmetic must not go through a property-name lookup
   that the production build can route through its encoded string table (see the build note in tools/build.js). Keeping
   the multiplication on a direct binding keeps the hot path at the raw V8 intrinsic. */
const IMUL = Math.imul;

// Presentation has its own stream only under the explicit1.45 flag; never swap the shared Math.random binding.
let presentationRandom145 = 0x51f15e;
G.U = {
  fxRandom() {
    if (G.MEGA_FLAGS?.megaPresentationRng145 !== true) return Math.random();
    presentationRandom145 = (IMUL(presentationRandom145, 1664525) + 1013904223) >>> 0;
    return presentationRandom145 / 4294967296;
  },
  fxRand(a, b) { return G.MEGA_FLAGS?.megaPresentationRng145 !== true ? G.U.rand(a, b) : a + G.U.fxRandom() * (b - a); },
  fxPick(arr) { return G.MEGA_FLAGS?.megaPresentationRng145 !== true ? G.U.pick(arr) : arr[Math.floor(G.U.fxRandom() * arr.length)]; },
  fxPickN(arr, n) {
    const c = arr.slice(), out = [];
    while (out.length < n && c.length) out.push(c.splice(Math.floor(G.U.fxRandom() * c.length), 1)[0]);
    return out;
  },
  clamp(v, a, b) { return v < a ? a : v > b ? b : v; },
  lerp(a, b, t) { return a + (b - a) * t; },
  rand(a, b) { return a + Math.random() * (b - a); },
  randInt(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); },
  pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; },

  /* Choose n distinct random elements. */
  pickN(arr, n) {
    const c = arr.slice();
    const out = [];
    while (out.length < n && c.length) out.push(c.splice(Math.floor(Math.random() * c.length), 1)[0]);
    return out;
  },

  dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); },
  dist2(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; },

  /* Normalize a vector; return [0,0] for a zero vector. */
  norm(x, y) { const m = Math.hypot(x, y); return m > 1e-6 ? [x / m, y / m] : [0, 0]; },

  /* Frame-rate-independent interpolation. */
  damp(a, b, rate, dt) { return b + (a - b) * Math.exp(-rate * dt); },

  /* Deterministic2D hash in[0,1), used for repeatable map generation. */
  hash(x, y, seed = 0) {
    // Use 32-bit integer Math.imul operations for this hot map-building function
    // so V8 can keep it on the optimized path.
    let h = IMUL(x | 0, 374761393) ^ IMUL(y | 0, 668265263) ^ IMUL(seed | 0, 2246822519);
    h = IMUL(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  },

  /* Format seconds as minutes and seconds. */
  mmss(s) {
    const m = Math.floor(s / 60);
    return m + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  },

  /* Type colors used by projectiles, labels and effects. */
  TYPE_COLOR: {
    normal: '#b0a99f', fire: '#ff7b3d', water: '#4b9bff', grass: '#5fcb6a',
    electric: '#ffd33d', ice: '#7fe0e0', fighting: '#e0533d', poison: '#b45ec4',
    ground: '#d6b25c', flying: '#9bb8ff', psychic: '#ff5f9e', bug: '#a3c43d',
    rock: '#bfa96b', ghost: '#7a6bc4', dragon: '#6b58ff', dark: '#6b5c52',
    steel: '#a8b8c4', fairy: '#ff9ed8'
  },

  TYPE_NAME: {}
};
