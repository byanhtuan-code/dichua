/* Mega 359 crescent-fan effect, procedural recipe (own implementation from reports/mega-craft-mf359-20261115/RECIPE.md).
 * World units relative to the caster feet; caller applies camera scale. Deterministic. T = seconds since cast.
 * cfg: { a0, N, R, bodyH, pr, cuts:[{t,x,y,ad,crit}] } */
(() => {
  'use strict';
  const SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const NSL = ['#050208', '#1c0c2a', '#4a2470', '#b48ae0', '#fbf4ff'], NSG = ['#1a0a2a', '#3a1a5a', '#7a40b0', '#b07ae0', '#e8d0ff'], CRT = ['#3a1a06', '#9a4a10', '#ff9a3a', '#ffd09a', '#ffffff'];
  const CRES = ['ooo........', '.owoo......', '..olwo.....', '...ollo....', '...olllo...', '....omlwo..', '....omllo..', '.....omllo.', '.....ommlo.', '.....ommlwo', '.....ommllo', '.....odmllo', '.....odmmlo', '.....odmmlo', '.....odmmlo', '.....odmllo', '.....ommllo', '.....ommlwo', '.....ommlo.', '.....omllo.', '....omllo..', '....omlwo..', '...olllo...', '...ollo....', '..olwo.....', '.owoo......', 'ooo........'];
  const GLINT = ['...o...', '...w...', '..olo..', 'owlwlwo', '..olo..', '...w...', '...o...'];
  const TAU = Math.PI * 2, CH = 0.22, GAP = 0.03, FLY = 0.34, SQ = 0.62;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const out3 = u => 1 - Math.pow(1 - clamp(u), 3), outQ = u => 1 - (1 - clamp(u)) * (1 - clamp(u));
  function stamp(g, rows, pal, x, y, s, a = 1, rot = 0) { const w = rows[0].length, h = rows.length, a0 = g.globalAlpha; g.globalAlpha = a0 * a; g.save(); g.translate(Math.round(x), Math.round(y)); if (rot) g.rotate(rot); const x0 = -Math.round(w * s / 2), y0 = -Math.round(h * s / 2); rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = pal[c]; g.fillRect(x0 + i * s, y0 + j * s, s, s); } }); g.restore(); g.globalAlpha = a0; }
  const sq = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function disc(g, x, y, r, col, k = SQ) { r = Math.round(r); if (r < 1) return; const ry = Math.max(1, r * k); g.fillStyle = col; for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, 2 * w, 2); } }
  function line(g, x0, y0, x1, y1, col, s) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 2)); g.fillStyle = col; for (let i = 0; i <= n; i++) { const t = i / n; g.fillRect(Math.round(x0 + (x1 - x0) * t - s / 2), Math.round(y0 + (y1 - y0) * t - s / 2), s, s); } }
  const spark = (g, te, T, life, x, y, vx, vy, s, col, drag = true) => { const a = T - te; if (a < 0 || a > life) return; const k = drag ? (1 - Math.pow(0.9, a * 60)) / (-Math.log(0.9) / 1) / 60 * 60 : a; g.globalAlpha = (life - a) / life > 0.66 ? 1 : (life - a) / life > 0.33 ? 0.66 : 0.33; sq(g, x + vx * k / 60 * 60 * 0.0 + vx * a * 0.6, y + vy * a * 0.6, s, col); g.globalAlpha = 1; };
  function order(N) { const mid = (N - 1) / 2, idx = [...Array(N).keys()].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b); const d = []; idx.forEach((i, r) => { d[i] = CH + Math.floor(r / 2) * GAP; }); return d; }
  function drawFrame(g, T, cfg) {
    const N = cfg.N, R = cfg.R, a0 = cfg.a0, bodyH = cfg.bodyH, pr = cfg.pr, step = Math.min(0.18, 2.6 / (N - 1)), dl = order(N);
    // wings + horn actor (life 0.52)
    if (T < 0.52) {
      const fg = Math.min(1, T / 0.08) * (1 - clamp((T - 0.22) / 0.25)), fa = 1 - clamp((T - 0.22) / 0.25), u = clamp(T / CH), op = out3(u);
      g.globalAlpha = 0.3 * fg; disc(g, 0, 1, 26 + 8 * outQ(u), NSG[1]); g.globalAlpha = 0.8 * fg; for (let q = 0; q < 26; q++) { if ((q + Math.floor(-T * 16)) % 3 === 0) continue; const a = q / 26 * TAU, r = 30 + 6 * outQ(u); sq(g, Math.cos(a) * r, Math.sin(a) * r * SQ, 2, NSG[3]); } g.globalAlpha = 1;
      for (const s of [-1, 1]) for (let j = 0; j < 5; j++) { const ox = 8 * s, oy = -0.42 * bodyH, d = (s > 0 ? 0 : Math.PI) - s * (0.1 + 0.3 * j) * (0.3 + 0.7 * op), L = (16 + ((j === 1 || j === 2) ? 6 : 0) + 2 * j) * (0.45 + 0.55 * op), ex = ox + Math.cos(d) * L, ey = oy + Math.sin(d) * L * 0.85; g.globalAlpha = 0.85 * fa; line(g, ox, oy, ex, ey, NSG[0], 5); line(g, ox, oy, ex, ey, j % 2 ? NSG[2] : NSG[1], 3); sq(g, ex, ey, 2, NSG[4]); g.globalAlpha = 1; }
      const hx = 4 * Math.cos(a0), hy = -0.72 * bodyH; g.globalAlpha = (0.3 + 0.2 * Math.sin(T * 30)) * fa; disc(g, hx, hy, 6 + 6 * u, NSG[3], 1); g.globalAlpha = fa; stamp(g, GLINT, NSL, hx, hy, T < CH && u > 0.5 ? 3 : 2, 1, T * 3); g.globalAlpha = 1;
      for (let k = 0; k < 9; k++) { const te = k * CH / 9, a = hash(k, 1) * TAU, r = 18 + 12 * hash(k, 2), age = T - te; if (age < 0 || age > 0.18) continue; const f = 1 - age / 0.18; g.globalAlpha = f > 0.66 ? 1 : f > 0.33 ? 0.66 : 0.33; sq(g, hx + Math.cos(a) * r * (1 - age / 0.18 * 0.9), hy + Math.sin(a) * r * (1 - age / 0.18 * 0.9), 2, k % 2 ? NSG[4] : NSG[3]); g.globalAlpha = 1; }
    }
    // crescents
    for (let i = 0; i < N; i++) {
      const t = T - dl[i], ad = a0 + (i - (N - 1) / 2) * step; if (t < 0 || t > FLY + 0.05) continue;
      const u = t / FLY, d = R * (0.55 * u + 0.45 * (1 - (1 - clamp(u)) * (1 - clamp(u)))), Rr = pr + 6, z = 0.35 * bodyH + (Math.sin(ad) < -0.3 ? 6 : 0), f = Math.min(1, t / 0.04) * (1 - clamp((u - 0.78) / 0.22));
      const pos = tt => { const uu = clamp(tt / FLY), dd = R * (0.55 * uu + 0.45 * (1 - (1 - uu) * (1 - uu))); return [Math.cos(ad) * (Rr + dd), Math.sin(ad) * Rr * SQ + Math.sin(ad) * dd]; };
      if (f > 0) {
        const [gx, gy] = pos(t); g.globalAlpha = 0.25 * (1 - clamp((u - 0.8) / 0.2)); disc(g, gx, gy, 14, '#000000', 0.45); g.globalAlpha = 1;
        for (let k = 3; k >= 1; k--) { const p = pos(Math.max(0, t - k * 0.016)); stamp(g, CRES, NSG, p[0], p[1] - z, 2, f * [0, 0.32, 0.22, 0.12][k], ad); }
        stamp(g, CRES, NSG, gx - Math.cos(ad) * 2, gy - z - Math.sin(ad) * 2, 3, 0.28 * f, ad); stamp(g, CRES, NSL, gx, gy - z, 2, f, ad);
        if (Math.floor(T * 12 + i) % 4 === 0) stamp(g, GLINT, NSL, gx + Math.cos(ad) * 8, gy - z + Math.sin(ad) * 8, 1, f);
        for (let k = 0; k < 14; k++) { const te = dl[i] + k * FLY / 14, age = T - te; if (age < 0 || age > 0.25) continue; const p = pos(te - dl[i]), side = hash(k, i) < 0.5 ? -1 : 1, off = 22 * hash(i, k + 3); g.globalAlpha = 1 - age / 0.25 > 0.66 ? 1 : 0.66; sq(g, p[0] - Math.sin(ad) * off * side - Math.cos(ad) * 6 - Math.cos(ad) * 40 * age, p[1] - z + Math.cos(ad) * off * side * 0.8 - Math.sin(ad) * 40 * age, 2, k % 2 ? NSG[3] : NSL[2]); g.globalAlpha = 1; }
      }
    }
    // cuts (marks follow the enemy position at the cut time)
    for (const c of cfg.cuts) { const age = T - c.t; if (age < 0) continue; const life = c.crit ? 0.32 : 0.22, uu = age / life, cx = c.x + (c.crit ? cfg.critDx || 0 : 0), cy = c.y - 0.5 * bodyH + (c.crit ? cfg.critDy || 0 : 0);
      for (let q = 0; q < (c.crit ? 8 : 4); q++) { const a = age; if (a > 0.3) break; const vx = Math.cos(c.ad) * (60 + 100 * hash(q, c.t * 100)) + (hash(q, 7) - 0.5) * 80, vy = Math.sin(c.ad) * (40 + 80 * hash(q, 9)) - (10 + 50 * hash(q, 11)); g.globalAlpha = 1 - a / 0.3 > 0.66 ? 1 : 0.66; sq(g, cx + vx * a * 0.6, cy + vy * a * 0.6, 2, q % 2 ? '#ff9a3a' : '#ffffff'); g.globalAlpha = 1; }
      if (uu <= 1) { const L = (c.crit ? 22 : 16) * (1 - 0.5 * uu), px = -Math.sin(c.ad), py = Math.cos(c.ad); g.globalAlpha = 1 - uu; line(g, cx - px * L, cy - py * L, cx + px * L, cy + py * L, NSL[0], 5); line(g, cx - px * L, cy - py * L, cx + px * L, cy + py * L, NSL[3], 3); line(g, cx - px * L * 0.6, cy - py * L * 0.6, cx + px * L * 0.6, cy + py * L * 0.6, NSL[4], 2); g.globalAlpha = 1;
        if (c.crit) { const r = (8 + 14 * uu) * 1.65; g.globalAlpha = (1 - uu) * (1 - uu); for (let k = 0; k < 8; k++) { const a = k / 8 * TAU + 0.2, rr = k % 2 ? r * 0.55 : r; line(g, cx, cy, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, CRT[3], 3); } disc(g, cx, cy, 5.5 * (1 - uu), '#ffffff', 1); stamp(g, GLINT, CRT, cx + 6, cy - 8, 3); g.globalAlpha = 1; } } }
    g.globalAlpha = 1;
  }
  window.Recipe359 = { drawFrame };
})();
