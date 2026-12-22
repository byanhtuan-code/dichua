/* Mega 381 sweeping-beam effect, procedural recipe (own implementation from reports/mega-craft-mf381-20261115/RECIPE.md).
 * World units relative to the caster feet; caller applies camera scale. Deterministic. T = seconds since cast.
 * cfg: { a0, dir, W, bodyH, pr } */
(() => {
  'use strict';
  const SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const LUS = ['#0c0a36', '#2a3ab0', '#5f8cff', '#c2d8ff', '#ffffff'], PK = '#ffc4f0';
  const STAR = ['...o...', '...w...', '..owo..', 'owwwwwo', '..owo..', '...w...', '...o...'];
  const CHG = 0.42, SWEEP = 0.55, ARC = 0.95, L = 260, TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const ev = s => Math.max(2, Math.round(s / 2) * 2), smooth = u => { u = clamp(u); return u * u * (3 - 2 * u); };
  function stamp(g, rows, pal, x, y, s, a = 1) { const w = rows[0].length, h = rows.length, a0 = g.globalAlpha; g.globalAlpha = a0 * a; const x0 = Math.round(x - w * s / 2), y0 = Math.round(y - h * s / 2); rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = pal[c]; g.fillRect(x0 + i * s, y0 + j * s, s, s); } }); g.globalAlpha = a0; }
  const sq = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function disc(g, x, y, r, col, k = 0.62) { r = Math.round(r); if (r < 1) return; const ry = Math.max(1, r * k); g.fillStyle = col; for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, 2 * w, 2); } }
  function line(g, x0, y0, x1, y1, col, s, step = 2) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step)); g.fillStyle = col; for (let i = 0; i <= n; i++) { const t = i / n; g.fillRect(Math.round(x0 + (x1 - x0) * t - s / 2), Math.round(y0 + (y1 - y0) * t - s / 2), s, s); } }
  function arcPx(g, x, y, r, a0, a1, col, s, k, step) { const n = Math.max(4, Math.round(Math.abs(a1 - a0) * r / step)); g.fillStyle = col; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * k - s / 2), s, s); } }
  const hsh = (a, b) => hash(a, b);
  function angleAt(T, cfg) { const s = T - CHG; if (s < 0) return cfg.a0; const j = Math.min(1, Math.floor(s / SWEEP)), u = smooth((s - j * SWEEP) / SWEEP), sd = (j % 2 ? -1 : 1) * cfg.dir; return cfg.a0 + sd * (-ARC / 2 + ARC * u); }
  function org(a, cfg) { const r = cfg.pr + 6, cyP = -cfg.bodyH * 0.5; return [Math.cos(a) * r, cyP + Math.sin(a) * r * 0.7 + (Math.sin(a) < 0 ? Math.sin(a) * 6 : 0)]; }
  const wkOf = s => s < 0.06 ? 0.35 + 0.65 * s / 0.06 : s > 1.1 ? Math.max(0, 1 - (s - 1.1) / 0.2) : 1;
  // The gameplay hook uses the exact outer beam cells that this recipe draws, rather than an expanded invisible lane.
  function beamCells(T, cfg) {
    const s = T - CHG;
    if (s < 0 || s >= 1.3) return [];
    const a = angleAt(T, cfg), [ox, oy] = org(a, cfg), ca = Math.cos(a), sa = Math.sin(a), Wb = cfg.W * wkOf(s), fl = Math.floor(T * 30);
    const cells = [], n = Math.round((L - (cfg.pr + 6)) / 3) + 1;
    for (let i = 0; i < n; i++) {
      const d = i * 3, w = Wb * Math.min(1, 0.45 + d / 50) * (1 + 0.09 * Math.sin(0.2 * d - 38 * T) + (hsh(fl, i) - 0.5) * 0.18);
      const size = Math.max(2, Math.round((w + 6) / 2) * 2), jitter = (hsh(i, fl + 3) - 0.5) * 2;
      cells.push([Math.round(ox + ca * d - sa * jitter - size / 2), Math.round(oy + sa * d * 0.9 + ca * jitter - size / 2), size, size]);
    }
    return cells;
  }
  function groundPoint(k, cfg) {
    const a = angleAt(CHG + k * 0.04, cfg);
    return { x: Math.cos(a) * L + (hsh(k, 1) - 0.5) * 8, y: Math.sin(a) * L * 0.62 + (hsh(k, 2) - 0.5) * 6 };
  }
  function hitCells(T, cfg) {
    const cells = beamCells(T, cfg);
    if (!cells.length) return cells;
    const a = angleAt(T, cfg), [ox, oy] = org(a, cfg), distance = L - (cfg.pr + 6);
    const x = ox + Math.cos(a) * distance, y = oy + Math.sin(a) * distance * 0.9;
    const r = Math.round(cfg.W * wkOf(T - CHG) * (0.55 + 0.12 * Math.sin(50 * T)) + 4);
    // The dark impact disc uses exactly the same two-pixel rows as disc() above.
    for (let dy = -Math.floor(r / 2) * 2; dy < r; dy += 2) {
      const width = Math.round(r * Math.sqrt(Math.max(0, 1 - ((dy + 1) / r) ** 2)));
      if (width > 0) cells.push([Math.round(x) - width, Math.round(y) + dy, width * 2, 2]);
    }
    return cells;
  }
  function drawFrame(g, T, cfg) {
    const W = cfg.W, s = T - CHG, a0 = cfg.a0, pr = cfg.pr, firing = s >= 0 && s < 1.3, a = angleAt(T, cfg), wk = firing ? wkOf(s) : 0;
    // ---- ground layer
    if (firing || T < 0.7) { for (let k = 0; k < 24; k++) { const te = CHG + k * 0.04, age = T - te; if (te > CHG + 1.1 || age < 0 || age > 0.6 || s < 0) continue; const mark = cfg.groundMarks?.[k]; if (cfg.groundMarks && !mark) continue; const u = age / 0.6, aa = angleAt(te, cfg), tx = mark ? mark.x : Math.cos(aa) * L + (hsh(k, 1) - 0.5) * 8, ty = mark ? mark.y : Math.sin(aa) * L * 0.62 + (hsh(k, 2) - 0.5) * 6; g.globalAlpha = 0.4 * (1 - u); sq(g, tx, ty, 6, '#1a1440'); g.globalAlpha = 0.7 * (1 - u) * (1 - u); sq(g, tx, ty, 4, u < 0.3 ? '#ffffff' : LUS[2]); g.globalAlpha = 1; } }
    if (T < CHG) { const u = T / CHG; g.globalAlpha = 0.35 * u; for (const e of [-1, 1]) { const ea = a0 + e * ARC / 2; for (let d = 30; d <= L; d += 12) sq(g, Math.cos(ea) * d, Math.sin(ea) * d * 0.62, 2, LUS[3]); } g.globalAlpha = 0.5 * u; arcPx(g, 0, 0, L * 0.55, a0 - ARC / 2, a0 + ARC / 2, LUS[2], 2, 1, 6); g.globalAlpha = 0.18 * u; disc(g, 0, 0, pr + 14, LUS[2]); g.globalAlpha = 1; }
    if (firing && s < 1.3) { const off = (T * 160) % 10; for (let d = pr + 6 + off; d <= L; d += 10) { g.globalAlpha = 0.3 * wk * (0.4 + 0.6 * (1 - d / L)); sq(g, Math.cos(a) * d, Math.sin(a) * d * 0.62, 4, LUS[3]); } g.globalAlpha = 0.1 * wk; disc(g, Math.cos(a) * L, Math.sin(a) * L * 0.62, ev(0.9 * W), LUS[2]); g.globalAlpha = 1; }
    // ---- air layer: charge orb
    if (T < CHG + 0.06) {
      const u = clamp(T / CHG), r = 3 + 7 * (1 - Math.pow(1 - u, 3)) + 0.8 * Math.sin(40 * T), al = T < CHG ? 1 : 1 - (T - CHG) / 0.06, [ox, oy] = org(a0, cfg);
      g.globalAlpha = 0.3 * al; disc(g, ox, oy, r * 2.4, LUS[2], 1); g.globalAlpha = al; disc(g, ox, oy, r + 2, LUS[0], 1); disc(g, ox, oy, r, LUS[2], 1); disc(g, ox, oy, 0.7 * r, LUS[3], 1); disc(g, ox, oy, Math.max(1, 0.4 * r), '#ffffff', 1);
      for (let j = 0; j < 10; j++) { const f = (2.6 * T + j / 10) % 1, d = 48 * (1 - f), an = 2.4 * j + 3 * T, x = ox + Math.cos(an) * d, y = oy + Math.sin(an) * d * 0.8, s2 = f > 0.7 ? 2 : 4; g.globalAlpha = al * Math.min(1, 2.5 * f); sq(g, x, y, s2 + 2, LUS[1]); sq(g, x, y, s2, j % 3 === 0 ? PK : LUS[3]); if (f < 0.7) sq(g, x + Math.cos(an) * 5, y + Math.sin(an) * 4, 2, LUS[2]); }
      g.globalAlpha = al; for (let j = 0; j < 4; j++) { const an = 5 * T + j * Math.PI / 2; sq(g, ox + Math.cos(an) * (r + 6), oy + Math.sin(an) * (r + 6) * 0.8, 2, '#ffffff'); }
      if (u > 0.5 && Math.floor(T * 12) % 3 === 0) stamp(g, STAR, LUS, ox, oy, 2, al); g.globalAlpha = 1;
      for (let k = 0; k < 13; k++) { const te = k * CHG / 13, age = T - te; if (age < 0 || age > 0.3) continue; const an = hsh(k, 5) * TAU, d = 26 + 20 * hsh(k, 6), f = age / 0.3; g.globalAlpha = f < 0.33 ? 1 : f < 0.66 ? 0.66 : 0.33; sq(g, ox + Math.cos(an) * d * (1 - f), oy + Math.sin(an) * d * 0.8 * (1 - f), 2, hsh(k, 7) < 0.6 ? LUS[3] : PK); g.globalAlpha = 1; }
    }
    // ---- beam
    if (firing && wk > 0) {
      const [ox, oy] = org(a, cfg), Lb = L - (pr + 6), Wb = W * wk, al = wk, ca = Math.cos(a), sa = Math.sin(a), nx = -sa, ny = ca, fl = Math.floor(T * 30), n = Math.round(Lb / 3) + 1;
      const layers = [['#0c0a36', w => w + 6, 0.85, true], [LUS[1], w => w + 2, 1, true], [LUS[2], w => 0.78 * w, 1, false], [LUS[3], w => 0.5 * w, 1, false], ['#ffffff', w => 0.24 * w, 1, false]];
      g.fillStyle = '#0c0a36'; g.globalAlpha = 0.85 * al; for (const cell of beamCells(T, cfg)) g.fillRect(...cell);
      for (const [col, sz, aa, jit] of layers.slice(1)) { g.fillStyle = col; g.globalAlpha = aa * al; for (let i = 0; i < n; i++) { const d = i * 3, w = Wb * Math.min(1, 0.45 + d / 50) * (1 + 0.09 * Math.sin(0.2 * d - 38 * T) + (jit ? (hsh(fl, i) - 0.5) * 0.18 : 0)), s2 = Math.max(2, Math.round(sz(w) / 2) * 2), jj = jit ? (hsh(i, fl + 3) - 0.5) * 2 : 0; g.fillRect(Math.round(ox + ca * d + nx * jj - s2 / 2), Math.round(oy + sa * d * 0.9 + ny * jj - s2 / 2), s2, s2); } }
      g.globalAlpha = 1;
      for (let r = 0; r < 7; r++) { const d = (520 * T + 52 * r) % (Lb + 52); if (d < 8 || d > Lb) continue; const w = Wb * Math.min(1, 0.45 + d / 50); for (let q = 0; q < 14; q++) { const th = q / 14 * TAU, front = Math.sin(th) > 0; g.globalAlpha = al * (0.5 + 0.5 * Math.cos(th)); sq(g, ox + ca * d + nx * Math.cos(th) * 0.75 * w * 0.5 + ca * Math.sin(th) * 0.25 * 0.75 * w, oy + sa * d * 0.9 + ny * Math.cos(th) * 0.75 * w * 0.5 + sa * Math.sin(th) * 0.25 * 0.75 * w, 2, front ? '#ffffff' : PK); } } g.globalAlpha = 1;
      for (let q = 0; q < 8; q++) { const d = hsh(fl, q) * Lb, side = (hsh(q, fl + 9) - 0.5) * 1.6 * Wb; g.globalAlpha = 0.9 * al; sq(g, ox + ca * d + nx * side, oy + sa * d * 0.9 + ny * side, 2, q % 3 === 0 ? PK : '#ffffff'); } g.globalAlpha = 1;
      const m = 0.55 * Wb; line(g, ox - nx * 1.3 * m, oy - ny * 1.3 * m, ox + nx * 1.3 * m, oy + ny * 1.3 * m, LUS[3], 4); line(g, ox - ca * 0.8 * m, oy - sa * 0.8 * m, ox + ca * 0.8 * m, oy + sa * 0.8 * m, '#ffffff', 4); disc(g, ox, oy, ev(0.42 * Wb), '#ffffff', 1);
      const tx = ox + ca * Lb, ty = oy + sa * Lb * 0.9, rr = Wb * (0.55 + 0.12 * Math.sin(50 * T));
      for (let q = 0; q < 8; q++) { const an = q * Math.PI / 4 + (fl % 2 ? 0.2 : 0), len = rr * (q % 2 ? 1.1 : 1.8) * (0.8 + 0.4 * hsh(fl, q)); g.globalAlpha = al; line(g, tx, ty, tx + Math.cos(an) * len, ty + Math.sin(an) * len * 0.85, LUS[1], 6); line(g, tx, ty, tx + Math.cos(an) * len * 0.9, ty + Math.sin(an) * len * 0.9 * 0.85, LUS[3], 2); }
      g.globalAlpha = al; disc(g, tx, ty, rr + 4, LUS[0], 1); disc(g, tx, ty, rr + 2, LUS[2], 1); disc(g, tx, ty, 0.75 * rr, LUS[3], 1); disc(g, tx - 2, ty - 2, 0.4 * rr, '#ffffff', 1);
      for (let q = 0; q < 6; q++) { const an = q * Math.PI / 3 + 7 * T, d = 2 * rr + hsh(q, fl) * 10; sq(g, tx + Math.cos(an) * d, ty + Math.sin(an) * d * 0.8, q % 2 ? 2 : 4, q % 2 ? PK : '#ffffff'); } g.globalAlpha = 1;
    }
    g.globalAlpha = 1;
  }
  window.Recipe381 = Object.freeze({ drawFrame, angleAt, origin: org, widthAt: wkOf, beamCells, hitCells, groundPoint,
    geometry: Object.freeze({ charge: CHG, sweep: SWEEP, arc: ARC, length: L, firing: 1.3 }) });
})();
