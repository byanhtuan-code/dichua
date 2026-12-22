/* Mega 310 lightning-fang effect, procedural recipe (own implementation from the decoded recipe in reports/mega-craft-mf310-20261115/RECIPE.md).
 * World units relative to the caster feet; caller applies camera scale. Deterministic (hash based). T = seconds since cast.
 * cfg: { chain:[{tb,x,y}], bodyH, sprite: Image of the caster (plate pixels, feet at sprite (fx,fy)), fx, fy } */
(() => {
  'use strict';
  const ELB = ['#071636', '#1a4cc0', '#3fa2ff', '#b0e2ff', '#ffffff'], ELY = ['#2a1804', '#b07a0c', '#ffd02a', '#fff59a', '#ffffff'];
  const SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const ZAP = ['...oo', '..olo', '.olo.', 'olwlo', '.olo.', 'olo..', 'oo...'], ZAPB = ZAP.map(r => r.split('').reverse().join(''));
  const FU = ['...ooooooooo...', '..olllmmmmmmo..', '.olmmmmmmmdddo.', 'odddddddddddddo', 'odddddddddddddo', '.o...........o.', '..o...ooo...o..', '..o..o...o..o..', '...oo.....oo...'];
  const FUT = ['...............', '...............', '...............', '...............', '...............', '..wwlwwmwwwll..', '...wll...wwl...', '...wm.....wm...', '...............'];
  const FL = ['....oo...oo....', '...o..o.o..o...', '..o....o....o..', 'oodddddddddddoo', 'odddddddddddddo', '.oommmmmddddoo.', '...ooooooooo...'];
  const FLT = ['...............', '....wm...wm....', '...wwll.wwll...', '...............', '...............', '...............', '...............'];
  const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const out3 = u => 1 - Math.pow(1 - clamp(u), 3);
  function stamp(g, rows, pal, x, y, s, a = 1) { const w = rows[0].length, h = rows.length, x0 = Math.round(x - w * s / 2), y0 = Math.round(y - h * s / 2), a0 = g.globalAlpha; g.globalAlpha = a0 * a; rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = pal[c]; g.fillRect(x0 + i * s, y0 + j * s, s, s); } }); g.globalAlpha = a0; }
  const sq = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function disc(g, x, y, r, col, k = 0.62) { r = Math.round(r); if (r < 1) return; const ry = Math.max(1, r * k); g.fillStyle = col; for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, 2 * w, 2); } }
  function ring(g, x, y, r, col, s, k, dash) { if (r < 2) return; const n = Math.max(16, Math.round(TAU * r * (1 + k) / 2 / (0.8 * s))); g.fillStyle = col; for (let i = 0; i < n; i++) { if (dash && i % dash === 0) continue; const a = i / n * TAU; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * k - s / 2), s, s); } }
  function line(g, x0, y0, x1, y1, col, s) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 2)); g.fillStyle = col; for (let i = 0; i <= n; i++) { const t = i / n; g.fillRect(Math.round(x0 + (x1 - x0) * t - s / 2), Math.round(y0 + (y1 - y0) * t - s / 2), s, s); } }
  function zig(x0, y0, x1, y1, n, amp, seed) { const L = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / L, ny = (x1 - x0) / L, p = [[x0, y0]]; for (let j = 1; j < n; j++) { const o = (j % 2 ? 1 : -1) * amp * (0.55 + 0.45 * hash(seed, j)); p.push([x0 + (x1 - x0) * j / n + nx * o, y0 + (y1 - y0) * j / n + ny * o]); } p.push([x1, y1]); return p; }
  function poly(g, p, col, s, upTo) { for (let j = 0; j + 1 < p.length && j < upTo; j++) { const f = Math.min(1, upTo - j); line(g, p[j][0], p[j][1], p[j][0] + (p[j + 1][0] - p[j][0]) * f, p[j][1] + (p[j + 1][1] - p[j][1]) * f, col, s); } }
  const tints = {}; const spr = (g, cfg, img, x, y, a) => spr0(g, cfg, img, x, y, a, 1);
  function sil(cfg, col) { const k = col; if (tints[k]) return tints[k]; const im = cfg.sprite, c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = col; g.fillRect(0, 0, c.width, c.height); return (tints[k] = c); }
  function spr0(g, cfg, img, x, y, a, sc = 1) { const K = sc / 3.2, w = img.width * K, h = img.height * K, a0 = g.globalAlpha; g.globalAlpha = a0 * a; g.imageSmoothingEnabled = false; g.drawImage(img, x - cfg.fx * K, y - cfg.fy * K, w, h); g.globalAlpha = a0; }
  function jaws(g, x, cy, gap, a, s = 3) { const k = s / 3; g.globalAlpha = a; stamp(g, FL, ELB, x, cy + gap / 2 + 10.5 * k, s); stamp(g, FLT, ELY, x, cy + gap / 2 + 10.5 * k, s); stamp(g, FU, ELB, x, cy - gap / 2 - 13.5 * k, s); stamp(g, FUT, ELY, x, cy - gap / 2 - 13.5 * k, s); g.globalAlpha = 1; }
  // The gameplay mask and the drawn jaws share this exact pose and opaque pixel stamps.
  function bitePose(T, cfg, k) {
    const c = cfg.chain[k], t = T - c.tb;
    const tj = k === cfg.chain.length - 1 && t > 0.17 ? 0.17 + (t - 0.17) * 0.07 / 0.237 : t;
    if (t < 0 || t >= 0.24 + (k === cfg.chain.length - 1 ? 0.167 : 0)) return null;
    return { x: c.x + (tj > 0.07 && tj < 0.15 ? (hash(Math.floor(T * 60), k) - 0.5) * 3 : 0), y: c.y - cfg.bodyH / 2,
      gap: tj < 0.07 ? 18 * (1 - tj / 0.07) + 2 : tj < 0.17 ? 2 : 2 + (tj - 0.17) * 70,
      alpha: tj < 0.17 ? 1 : 1 - (tj - 0.17) / 0.07, scale: cfg.jawS || 3 };
  }
  function biteRects(cfg, k, T) {
    const p = bitePose(T, cfg, k), rects = [];
    if (p && p.alpha > 0) jaws({ globalAlpha: 1, fillRect: (x, y, w, h) => rects.push([x, y, w, h]) }, p.x, p.y, p.gap, p.alpha, p.scale);
    return rects;
  }
  function drawFrame(g, T, cfg) {
    const ch = cfg.chain, N = ch.length, bodyH = cfg.bodyH, cyP = -bodyH / 2;
    const pos = [[0, 0]].concat(ch.map(c => [c.x, c.y])), tEnd = 0.1 + N * 0.155;
    // charge on the caster
    const early = !!(cfg.early && cfg.early.sprite && T < cfg.early.end), off = n => (cfg.off || []).indexOf(n) >= 0; // diagnostic: cfg.off = ['charge','dash','rider'] hides one element
    if (T < 0.22 && !off('charge')) { for (let k = 0; k < 13; k++) { const te = k * 0.22 / 13, a = hash(k, 1) * TAU, age = T - te; if (age < 0 || age > 0.25) continue; sq(g, Math.cos(a) * 20 + Math.cos(a) * 90 * age * 0.5, cyP + Math.sin(a) * bodyH * 0.4 + (Math.sin(a) * 60 - 20) * age * 0.5, 2, ['#fff59a', '#b0e2ff', '#ffffff'][k % 3]); }
      if (T >= (cfg.flashDelay || 0) && !early) { g.globalAlpha = 0.55 * (1 - T / 0.22); spr(g, cfg, sil(cfg, Math.floor(T * 40) % 2 ? '#b0e2ff' : '#fff59a'), 0, 0, 1); g.globalAlpha = 1; } }
    // v14: opening hero dash: down to dashY by f15, held to f23, back to rest by f28 (blue outline, no fade)
    if (cfg.dashY && T < 0.47 && !off('dash') && !early) { const rt = clamp((T - 0.383) / 0.084), dd = cfg.dashDelay || 0, u = T < dd ? 0 : T < 0.25 ? out3(clamp((T - dd) / (0.33 - dd))) : T < 0.383 ? 1 : 1 - rt * rt, dy = cfg.dashY * u, fa = 1; g.globalAlpha = fa; [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([ox, oy]) => spr(g, cfg, sil(cfg, '#3fa2ff'), ox, dy + oy, 1)); spr(g, cfg, cfg.sprite, 0, dy, 1); g.globalAlpha = 1; }
    // v21 prep: cfg.early = { end, sprite, lift: [[T, world units up]] }: one unclipped hero figure instead of flash, dash copy and rider veil for T < end
    if (early) { const E = cfg.early, tr = E.lift; let k = 0; while (k + 1 < tr.length && tr[k + 1][0] <= T) k++; const q = tr[k], w = tr[Math.min(k + 1, tr.length - 1)], up = w[0] > q[0] ? q[1] + (w[1] - q[1]) * clamp((T - q[0]) / (w[0] - q[0])) : q[1]; spr0(g, { fx: E.fx, fy: E.fy }, E.sprite, 0, -up, 1, 1); }
    // bites (ground then air)
    const bites = ch.map((c, k) => ({ k, t: T - c.tb, c })).filter(b => b.t >= 0 && b.t <= 0.8);
    for (const b of bites) { const R = 24, cx = b.c.x, cy = b.c.y + cyP, t = b.t, f = 1 - clamp((t - 0.45) / 0.35);
      g.globalAlpha = 0.45 * f; disc(g, cx, b.c.y, 0.7 * R, '#0c0c18', 0.62); g.globalAlpha = 1;
      const gr = clamp(t / 0.08); for (let i = 0; i < 6; i++) { let a = i / 6 * TAU + (hash(i, b.k) - 0.5) * 0.5, x = cx, y = b.c.y; const len = 0.9 * R * (0.6 + 0.5 * hash(b.k, i)), segs = 3 + (i % 2), pts = [[x, y]]; for (let s = 0; s < segs; s++) { a += (hash(i, s + b.k) - 0.5); x += Math.cos(a) * len / segs; y += Math.sin(a) * len / segs * 0.62; pts.push([x, y]); }
        g.globalAlpha = f * (0.6 + 0.4 * Math.sin(T * 30)); const al = g.globalAlpha; g.globalAlpha = al * 0.85; for (let s = 0; s + 1 < pts.length; s++) line(g, pts[s][0], pts[s][1], pts[s][0] + (pts[s + 1][0] - pts[s][0]) * gr, pts[s][1] + (pts[s + 1][1] - pts[s][1]) * gr, '#071636', s ? 3 : 4); g.globalAlpha = al; for (let s = 0; s + 1 < pts.length; s++) line(g, pts[s][0], pts[s][1], pts[s][0] + (pts[s + 1][0] - pts[s][0]) * gr, pts[s][1] + (pts[s + 1][1] - pts[s][1]) * gr, '#fff59a', 2); g.globalAlpha = 1; }
      if (t < 0.25) { const r = 4 + 1.3 * R * (1 - (1 - t / 0.25) * (1 - t / 0.25)); g.globalAlpha = 1 - t / 0.25; ring(g, cx, b.c.y, r, '#ffffff', 3, 0.62, 3); ring(g, cx, b.c.y, r - 4, '#3fa2ff', 2, 0.62, 4); g.globalAlpha = 1; } }
    // rider position
    let rx = 0, ry = 0, rz = 0, ra = 1, riding = T < 0.1 + 3 * 0.155 + 0.08;
    const dir0 = Math.atan2(pos[1][1], pos[1][0]);
    if (T < 0.1) { const u = T / 0.1; rx = Math.cos(dir0) * (14 + 6) * u; ry = Math.sin(dir0) * (14 + 6) * u * 0.7; ra = u; }
    else { let k = clamp(Math.floor((T - 0.1) / 0.155), 0, N - 1), h0 = 0.1 + k * 0.155, u = (T - h0) / 0.08; const a = k === 0 ? [Math.cos(dir0) * 20, Math.sin(dir0) * 14] : pos[k], bb = pos[k + 1]; const e = out3(u); rx = a[0] + (bb[0] - a[0]) * e; ry = a[1] + (bb[1] - a[1]) * e; rz = u < 1 ? Math.sin(clamp(u) * Math.PI) * 10 : 0; if (T > tEnd) ra = 1 - (T - tEnd) / 0.3; }
    if (T < (cfg.riderHold || 0)) { rx = 0; ry = 0; rz = 0; } // v17: rider stays on the hero until riderHold (diag f1-f9: the moving rider is the early second yellow figure)
    if (cfg.riderTrack && T < (cfg.riderHold || 0)) { const tr = cfg.riderTrack; let k = 0; while (k + 1 < tr.length && tr[k + 1][0] <= T) k++; const q = tr[k], w = tr[Math.min(k + 1, tr.length - 1)]; rz = w[0] > q[0] ? q[1] + (w[1] - q[1]) * clamp((T - q[0]) / (w[0] - q[0])) : q[1]; }
    // bolts, hops
    const hops = [];
    for (let k = 0; k < N; k++) { const h0 = 0.1 + k * 0.155, age0 = T - h0, last = k === N - 1, HOLD = last ? 0.167 : 0; if (age0 < 0 || age0 > 0.3 + HOLD) continue; /* v9: the last hop's bolt is held 10 frames longer (REF chain ends ~f196) */ const age = last && age0 > 0.17 ? 0.17 + (age0 - 0.17) * 0.13 / (0.13 + HOLD) : age0; hops.push({ k, age }); }
    if (riding && ra > 0 && !off('rider') && !early) {
      g.globalAlpha = 0.35; disc(g, rx, ry + 1, clamp(12 - 0.3 * rz, 7, 12), '#000000', 0.5); g.globalAlpha = 0.22 * ra; disc(g, rx, ry, 18, '#3fa2ff', 0.5); g.globalAlpha = 1;
      for (let j = 1; j <= 5; j++) { const tt = T - j * 0.03; if (tt < 0.1) break; /* trail: approximate by lagging along the same hop rule */ }
      const fl = Math.floor(T * 18), S = 2, SC = T < 0.1 ? 1 : 0.45; const spr = (g2, c2, im, x, y, a) => spr0(g2, c2, im, x, y, a, SC);
      const offs = [[-S, 0], [S, 0], [0, -S], [0, S], [-S, -S], [S, -S], [-S, S], [S, S]];
      offs.forEach((o, i) => { if ((i + fl) % 3 === 0) return; g.globalAlpha = 0.95 * ra; spr(g, cfg, sil(cfg, (i + fl) % 2 ? '#ffd02a' : '#ffffff'), rx + o[0], ry - rz + o[1], 1); });
      g.globalAlpha = ra; spr(g, cfg, sil(cfg, '#071636'), rx, ry - rz, 1);
      g.globalAlpha = ra * 0.8; spr(g, cfg, cfg.sprite, rx, ry - rz, 1);
      g.globalAlpha = ra * (0.45 + 0.2 * Math.sin(T * 30)); spr(g, cfg, sil(cfg, '#3fa2ff'), rx, ry - rz, 1); g.globalAlpha = 1;
      for (let q = 0; q < 2; q++) { const hh = hash(fl, q); const x0 = rx - 10 + hh * 20, y0 = ry - rz - bodyH * (0.3 + 0.5 * hh); const p = zig(x0, y0, x0 + (hh - 0.5) * 24, y0 + (hash(q, fl) - 0.5) * 16, 3, 3, fl * 3 + q); poly(g, p, '#071636', 4, 3); poly(g, p, '#ffffff', 2, 3); }
    }
    for (const h of hops) { const a = h.k === 0 ? [Math.cos(dir0) * 20, Math.sin(dir0) * 14] : pos[h.k], bb = pos[h.k + 1], age = h.age; if (age > 0.12 && Math.floor(age * 40) % 3 === 0) continue;
      const L = Math.hypot(bb[0] - a[0], bb[1] - a[1]), n = clamp(Math.round(L / 18), 3, 8), p = zig(a[0], a[1] - 12, bb[0], bb[1] - 12, n, clamp(0.16 * L, 8, 18), h.k * 7 + 1), prog = Math.min(1, age / 0.08) * n, f = Math.sqrt(1 - age / 0.3);
      g.globalAlpha = 0.22 * f; for (let j = 0; j <= Math.min(n, Math.floor(prog)); j++) disc(g, p[j][0], p[j][1], 12, '#b0e2ff', 0.8);
      g.globalAlpha = f; poly(g, p, '#071636', 4, prog); poly(g, p, '#3fa2ff', 3, prog); poly(g, p, '#fff59a', 2, prog); poly(g, p, '#ffffff', 2, prog);
      for (let j = 1; j < n; j++) { if (hash(h.k, j + 9) < 0.5 || prog < j) continue; const ba = hash(j, h.k) * TAU, bl = 8 + 8 * hash(h.k, j), bp = [p[j], [p[j][0] + Math.cos(ba) * bl / 2 + 3, p[j][1] + Math.sin(ba) * bl * 0.35 - 3], [p[j][0] + Math.cos(ba) * bl, p[j][1] + Math.sin(ba) * bl * 0.7]]; poly(g, bp, '#071636', 5, 2); poly(g, bp, '#ffd02a', 3, 2); poly(g, bp, '#ffffff', 1, 2); }
      // v8: bolt-tip head square removed (it read as a gold figure with a white head at f170)
      if (age < 0.06) { stamp(g, ZAP, ELY, a[0] - 6, a[1] - 16, 2); stamp(g, ZAPB, ELY, a[0] + 6, a[1] - 10, 2); }
      g.globalAlpha = 1; }
    for (const b of bites) { const cx = b.c.x, cy = b.c.y + cyP, t = b.t, tj = b.k === N - 1 && t > 0.17 ? 0.17 + (t - 0.17) * 0.07 / 0.237 : t;
      const jaw = bitePose(T, cfg, b.k);
      if (jaw) jaws(g, jaw.x, jaw.y, jaw.gap, jaw.alpha, jaw.scale);
      if (t > 0.06 && t < 0.18) { g.globalAlpha = 1 - (t - 0.06) / 0.12; disc(g, cx, cy, 15, '#fff59a', 0.9); disc(g, cx, cy, 8, '#ffffff', 0.9); g.globalAlpha = 1; }
      if (t > 0.1 && t < 0.7) { const fl = Math.floor(T * 16); for (let s = 0; s < 2; s++) { if (hash(fl, s + b.k) < 0.3) continue; stamp(g, (s + fl) % 2 ? ZAPB : ZAP, ELY, cx + (s ? 12 : -12), cy + (s ? 8 : -8), 2, 0.9); } if (fl % 3 === 0) { const p = zig(cx - 12, cy - 2, cx + 12, cy + 2, 3, 4, fl + b.k); poly(g, p, '#071636', 4, 3); poly(g, p, '#ffffff', 2, 3); } }
      for (let q = 0; q < 10; q++) { const age = t - 0, life = 0.25 + 0.2 * hash(b.k, q), a0 = age; if (a0 > life) continue; g.globalAlpha = 1 - a0 / life; sq(g, cx + (hash(q, b.k) - 0.5) * 260 * a0, cy + (-20 - 120 * hash(b.k, q + 3)) * a0 + 300 * a0 * a0 / 2 * 0, q % 3 === 0 ? 4 : 2, ['#fff59a', '#ffffff', '#b0e2ff'][q % 3]); g.globalAlpha = 1; }
      for (let q = 0; q < 3; q++) { const life = 0.35; if (t > life) continue; const a = hash(q, b.k + 5) * TAU, sp = 40 + 60 * hash(b.k, q + 1); g.globalAlpha = Math.min(1, (life - t) / life * 1.6); stamp(g, hash(q, b.k) < 0.5 ? ZAP : ZAPB, ELY, cx + Math.cos(a) * sp * t, cy + Math.sin(a) * sp * 0.7 * t, 2); g.globalAlpha = 1; }
    }
    g.globalAlpha = 1;
  }
  window.Recipe310 = { drawFrame, biteRects };
})();
