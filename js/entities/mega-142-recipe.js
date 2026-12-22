/* Mega 142 rock-blast effect, procedural recipe (own implementation of values decoded in reports/megasrc-142-recipe-20261115/RECIPE.md).
 * World units relative to the caster's feet; the caller applies the camera scale. Deterministic: random values come from a seeded generator.
 * Six spiked rocks leave 0.08 s apart at 420 px/s, hit up to three foes each (bounce with an arc, speed x0.86), and shatter after the last hit.
 * Input: recipe.paths = per rock [[tSeconds, x, y], ...] (launch point, then each hit point) replayed from the reference foe track. */
(() => {
  'use strict';
  const STONE = ['#1f1a19', '#4a4340', '#7f776e', '#b9b1a4', '#f0eadb'], DUST = ['#8a7f6b', '#b0a58f', '#d2c8b2', '#ebe3d0', '#fffaf0'];
  const SPK = ['#ffffff', '#ffe9a0', '#ffc04a', '#f08a2a'], FLASH = ['#7a3a00', '#d9781a', '#ffc04a', '#ffe9a0', '#ffffff'];
  const TAU = Math.PI * 2, CH = 'odmlw', clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease3 = v => 1 - Math.pow(1 - clamp(v, 0, 1), 3);
  const mulberry = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  function rockMap(w, h, seed, o) {
    const R = mulberry(seed), n = o.n, rx = w / 2 - 0.2, ry = h / 2 - 0.2, V = [], rot = R() * TAU;
    for (let i = 0; i < n; i++) { const a = rot + i / n * TAU + (R() - 0.5) * 0.45, rr = i % 2 ? o.notch + R() * 0.12 : 0.92 + R() * 0.1; V.push({ x: Math.cos(a) * rr * rx, y: Math.sin(a) * rr * ry, a }); }
    const g = Array.from({ length: h }, () => Array(w).fill('.')), LA = Math.atan2(-0.75, -0.55);
    const inTri = (px, py, a, b) => { const d = a.x * b.y - a.y * b.x; if (Math.abs(d) < 1e-6) return -1; const u = (px * b.y - py * b.x) / d, v = (a.x * py - a.y * px) / d; return (u >= -0.001 && v >= -0.001 && u + v <= 1.001) ? u + v : -1; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2;
      for (let i = 0; i < n; i++) {
        const a = V[i], b = V[(i + 1) % n], f = inTri(px, py, a, b); if (f < 0) continue;
        const am = Math.atan2(Math.sin(a.a) + Math.sin(b.a), Math.cos(a.a) + Math.cos(b.a)), sf = Math.cos(am - LA), d2n = (px / rx) ** 2 + (py / ry) ** 2, nz = Math.sqrt(Math.max(0, 1 - d2n * 0.8));
        const s = 0.6 * sf + 0.4 * (-0.5 * (px / rx) - 0.62 * (py / ry) + 0.6 * nz) + o.bright; let t = s > 0.62 ? 4 : s > 0.26 ? 3 : s > -0.14 ? 2 : 1; if (t === 4 && f > 0.78) t = 3; g[y][x] = CH[Math.min(4, t)]; break;
      }
    }
    const empty = (x, y) => x < 0 || y < 0 || x >= w || y >= h || g[y][x] === '.', edge = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y][x] !== '.' && (empty(x - 1, y) || empty(x + 1, y) || empty(x, y - 1) || empty(x, y + 1))) edge.push([x, y]);
    for (const [x, y] of edge) g[y][x] = 'o';
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (g[y][x] !== 'o' && g[y][x] !== '.' && g[y + 1][x] === 'o' && g[y][x + 1] === 'o') g[y][x] = 'd';
    for (let c = 0; c < o.shine; c++) { const x = 1 + Math.floor(R() * (w - 2)), y = 1 + Math.floor(R() * (h * 0.5)); if (g[y][x] === 'l') g[y][x] = 'w'; }
    return g.map(r => r.join(''));
  }
  const MAPS = { A: rockMap(13, 13, 31, { n: 8, notch: 0.45, shine: 2, bright: 0.3 }), B: rockMap(13, 13, 44, { n: 10, notch: 0.48, shine: 2, bright: 0.3 }), C: rockMap(11, 11, 62, { n: 6, notch: 0.42, shine: 1, bright: 0.3 }),
    chip: rockMap(4, 4, 3, { n: 5, notch: 0.5, shine: 0, bright: 0 }), chipB: rockMap(3, 3, 8, { n: 4, notch: 0.5, shine: 0, bright: 0 }), stoneB: rockMap(8, 7, 19, { n: 7, notch: 0.5, shine: 1, bright: 0 }) };
  const SPIKES = ['A', 'B', 'C'], STAR = ['...o...', '...l...', '..olo..', 'ollwllo', '..olo..', '...l...', '...o...'], IDX = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const cache = {};
  function img(rows, pal, key) {
    if (cache[key]) return cache[key]; const c = document.createElement('canvas'); c.width = rows[0].length; c.height = rows.length; const x = c.getContext('2d');
    rows.forEach((r, j) => [...r].forEach((ch, i) => { if (IDX[ch] != null) { x.fillStyle = pal[IDX[ch]]; x.fillRect(i, j, 1, 1); } })); return (cache[key] = c);
  }
  function pm(g, rows, pal, key, x, y, s, rot) {
    const c = img(rows, pal, key); g.save(); g.imageSmoothingEnabled = false; g.translate(Math.round(x), Math.round(y)); if (rot) g.rotate(rot);
    g.drawImage(c, -c.width * s / 2, -c.height * s / 2, c.width * s, c.height * s); g.restore();
  }
  function blob(g, x, y, r, col, k = 0.62) { if (r <= 0.5) return; g.fillStyle = col; const ry = Math.max(1, r * k); for (let dy = -ry; dy <= ry; dy += 2) { const w = Math.round(r * Math.sqrt(Math.max(0, 1 - (dy / ry) ** 2))); g.fillRect(Math.round(x - w), Math.round(y + dy), w * 2, 2); } }
  const px = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };

  const STAR_EVERY = 3; // one flash star per three hits (decoded: one per hit, mega-moves-2.js:419); v3 knob from the visual review
  const TRAIL = 16; // px of travel per trail puff. Decoded value is 8 (mega-moves-2.js:386); v2 knob from the visual review (REF trail is about half as dense)
  function simulate(rc) {
    const R = mulberry(rc.seed || 142), rnd = (a, b) => a + R() * (b - a), pick = a => a[Math.floor(R() * a.length)];
    let starN = 0;
    const ev = { puffs: [], chips: [], sparks: [], stars: [], rocks: [] };
    const puff = (t, x, y, o) => ev.puffs.push(Object.assign({ t, x, y, vx: 0, vy: -12, r0: 3, r1: 8, life: 0.5, al: 0.7 }, o));
    const chips = (t, x, y, n, sp, up) => { for (let i = 0; i < n; i++) { const an = rnd(0, TAU), v = rnd(sp * 0.35, sp), vy = -rnd(up * 0.45, up), g = 560; ev.chips.push({ t, x: x + rnd(-3, 3), y: y - 3, vx: Math.cos(an) * v, vy, g, life: Math.max(0.2, 2 * -vy / g * 0.92), rot: rnd(0, TAU), vr: rnd(-12, 12), m: pick(['chip', 'chipB', 'chip', 'stoneB']) }); } };
    const sparks = (t, x, y, n, sp, o) => { for (let i = 0; i < n; i++) { const an = o.an != null ? o.an + rnd(-1, 1) : rnd(0, TAU), v = rnd(sp * 0.3, sp); ev.sparks.push({ t, x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v * 0.8 - (o.up || 0), g: o.g || 0, life: rnd(0.18, o.life || 0.4), s: R() < 0.3 ? 3 : 2, c: pick(SPK) }); } };
    rc.paths.forEach((p, i) => {
      const rock = { i, map: SPIKES[i % 3], vr: (i % 2 ? 1 : -1) * rnd(13, 18), rot0: rnd(0, TAU), p, end: p[p.length - 1][0] };
      for (let k = 0; k < p.length; k++) {
        const [t, x, y] = p[k];
        if (k === 0) { const an = Math.atan2(p[1][2] - y, p[1][1] - x); for (let j = 0; j < 3; j++) puff(t, x, y, { vx: Math.cos(an) * rnd(30, 70) + rnd(-20, 20), vy: rnd(-30, 10), r0: 2, r1: 6, life: 0.3 }); sparks(t, x, y, 3, 120, { an, life: 0.2 }); continue; }
        const [t0, x0, y0] = p[k - 1], L = Math.hypot(x - x0, y - y0), n = Math.floor(L / TRAIL);
        for (let m = 1; m <= n; m++) { const u = m * TRAIL / L, tt = t0 + (t - t0) * u, qx = x0 + (x - x0) * u + rnd(-2, 2), qy = y0 + (y - y0) * u + rnd(-2, 2); puff(tt, qx, qy, { vx: rnd(-8, 8), vy: rnd(-10, 6), r0: 2, r1: rnd(4, 6), life: rnd(0.25, 0.38), al: 0.55 }); if (R() < 0.3) ev.chips.push({ t: tt, x: qx, y: qy, vx: rnd(-25, 25), vy: rnd(-20, 5), g: 300, life: 0.35, rot: rnd(0, TAU), vr: rnd(-8, 8), m: 'chipB' }); }
        if (starN++ % STAR_EVERY === 0) ev.stars.push({ t, x, y }); sparks(t, x, y, 5, 150, { g: 260, up: 30 }); chips(t, x, y + 4, 5, 120, 160);
        for (let j = 0; j < 3; j++) { const b = rnd(0, TAU); puff(t, x + Math.cos(b) * 4, y + 8 + Math.sin(b) * 2, { vx: Math.cos(b) * rnd(30, 55), vy: rnd(-20, 5), r0: 2, r1: rnd(5, 7), life: 0.35 }); }
        if (k === p.length - 1) { chips(t, x, y + 6, 7, 130, 170); sparks(t, x, y, 4, 120, { g: 250, up: 20 }); for (let j = 0; j < 3; j++) puff(t, x + rnd(-4, 4), y + rnd(-2, 4), { vx: rnd(-35, 35), vy: rnd(-25, 0), r0: 2, r1: rnd(5, 8), life: 0.4 }); }
      }
      ev.rocks.push(rock);
    });
    return ev;
  }
  function state(r, t) {
    const p = r.p; let k = 1; while (k < p.length - 1 && t > p[k][0]) k++;
    const [t0, x0, y0] = p[k - 1], [t1, x1, y1] = p[k], u = clamp((t - t0) / Math.max(1e-6, t1 - t0), 0, 1), d0 = Math.hypot(x1 - x0, y1 - y0), arc = k > 1 ? Math.min(26, 8 + d0 * 0.16) : 0;
    const sx = x0 + (x1 - x0) * u, sy = y0 + (y1 - y0) * u;
    return { sx, sy, x: sx, y: sy - (arc ? Math.sin(u * Math.PI) * arc : 0), rot: r.rot0 + r.vr * (t - p[0][0]), hop: k > 1 };
  }
  function at(r, t) {
    if (r.sample) return r.sample(t); // Live gameplay supplies world-space actor history; painting below is unchanged.
    if (t < r.p[0][0] || t > r.end) return null; const q = state(r, t); q.hist = [];
    for (let j = 4; j >= 1; j--) { const tt = t - j / 60; if (tt >= r.p[0][0]) { const h = state(r, tt); q.hist.push([h.x, h.y, h.rot]); } }
    return q;
  }
  function drawFrame(g, ev, n, fps = 30) {
    const t = n / fps, a0 = g.globalAlpha;
    for (const r of ev.rocks) { const q = at(r, t); if (!q) continue; g.globalAlpha = 0.3; blob(g, q.sx, q.sy + (q.hop ? 14 : 16) + 2, 5, '#000', 0.5); }
    for (const q of ev.puffs) {
      const d = t - q.t; if (d < 0 || d >= q.life) continue;
      const u = d / q.life, k1 = -Math.log(0.04), k2 = -Math.log(0.2), x = q.x + q.vx * (1 - Math.exp(-k1 * d)) / k1, y = q.y + q.vy * (1 - Math.exp(-k2 * d)) / k2, r = q.r0 + (q.r1 - q.r0) * ease3(u);
      g.globalAlpha = q.al * (1 - u) * (1 - u * 0.3); blob(g, x, y, r + 1.5, DUST[1], 0.78); blob(g, x, y, r, DUST[2], 0.78); blob(g, x - r * 0.28, y - r * 0.28, r * 0.62, DUST[3], 0.75); if (r > 8) px(g, x - r * 0.45, y - r * 0.4, 2, DUST[4]);
    }
    for (const r of ev.rocks) {
      const q = at(r, t); if (!q) continue;
      q.hist.forEach((h, j) => { g.globalAlpha = 0.1 + 0.08 * j; pm(g, MAPS[r.map], STONE, 'r' + r.map, h[0], h[1], 2, h[2]); });
      g.globalAlpha = 1; pm(g, MAPS[r.map], STONE, 'r' + r.map, q.x, q.y, 2, q.rot);
    }
    for (const q of ev.chips) { const d = t - q.t; if (d < 0 || d >= q.life) continue; g.globalAlpha = Math.min(1, (q.life - d) / q.life * 1.6); pm(g, MAPS[q.m], STONE, 'c' + q.m, q.x + q.vx * d, q.y + q.vy * d + 0.5 * q.g * d * d, 2, q.rot + q.vr * d); }
    for (const q of ev.sparks) { const d = t - q.t; if (d < 0 || d >= q.life) continue; g.globalAlpha = Math.min(1, (q.life - d) / q.life * 1.6); px(g, q.x + q.vx * d, q.y + q.vy * d + 0.5 * q.g * d * d, q.s, q.c); }
    for (const q of ev.stars) { const d = t - q.t; if (d < 0 || d >= 0.2) continue; const u = d / 0.2; g.globalAlpha = 1 - u * u; pm(g, STAR, FLASH, 'star', q.x, q.y, Math.max(1, Math.round(2 * (1.2 - u * 0.6))), u * 0.8); }
    g.globalAlpha = a0;
  }
  // Reuse the accepted emitters at real gameplay events. No drawing primitive, map or palette changes.
  function event(kind, t, x, y, seed, last = false) {
    let paths;
    if (kind === 'launch') paths = [[[t, x, y], [t + 10, x, y]]];
    else if (kind === 'trail') paths = [[[t - 0.5, x - 16, y], [t + 0.5, x + 16, y]]];
    else paths = [last ? [[t - 10, x, y], [t, x, y]] : [[t - 10, x, y], [t, x, y], [t + 10, x, y]]];
    const ev = simulate({ seed, paths });
    for (const key of ['puffs', 'chips', 'sparks', 'stars']) ev[key] = ev[key].filter(q => Math.abs(q.t - t) < 1e-8);
    ev.rocks = []; return ev;
  }
  G.Mega142Recipe = { simulate, drawFrame, event, maps: MAPS };

})();
