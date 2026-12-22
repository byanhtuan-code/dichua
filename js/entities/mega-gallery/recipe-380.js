/* Mega 380 mist-ball effect, procedural recipe (own implementation from reports/mega-craft-mf380-20261115/RECIPE.md).
 * World units relative to the caster feet; caller applies camera scale. Deterministic. T = seconds since cast.
 * cfg: { R, bodyH, pr, balls:[{i, wait, a, path:[[x,y]...] (ground points at 60 Hz from launch), burstT}] } */
(() => {
  'use strict';
  const SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const MST = ['#4a2a5a', '#a46ab8', '#f0b0d8', '#ffe0f0', '#ffffff'], FEA = ['#5a3a6a', '#c08ad0', '#f2d8f0', '#fff4fc', '#ffffff'];
  const M = { puff: ['..oooo..', '.ommmmo.', 'ommllmmo', 'omlllmmo', 'ommllmdo', '.odmmddo', '..oooo..'], tw: ['..w..', '..l..', 'wlwlw', '..l..', '..w..'], fea: ['..o..', '.olo.', '.owlo', 'olwlo', 'olwmo', 'olwmo', 'omwmo', '.omdo', '.omo.', '..o..', '..o..'] };
  const TAU = Math.PI * 2, CH = 0.24, GAP = 0.16, SQ = 0.62;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const out3 = u => 1 - Math.pow(1 - clamp(u), 3);
  function stamp(g, rows, pal, x, y, s, a = 1, rot = 0) { const w = rows[0].length, h = rows.length, a0 = g.globalAlpha; g.globalAlpha = a0 * a; g.save(); g.translate(Math.round(x), Math.round(y)); if (rot) g.rotate(rot); const x0 = -Math.round(w * s / 2), y0 = -Math.round(h * s / 2); rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = pal[c]; g.fillRect(x0 + i * s, y0 + j * s, s, s); } }); g.restore(); g.globalAlpha = a0; }
  const sq = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function disc(g, x, y, r, col, k = SQ) { r = Math.round(r); if (r < 1) return; const ry = Math.max(1, r * k); g.fillStyle = col; for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, 2 * w, 2); } }
  function ring(g, x, y, r, col, s) { const n = Math.max(16, Math.round(TAU * r * (1 + SQ) / 2 / (0.8 * s))); g.fillStyle = col; for (let i = 0; i < n; i++) { const a = i / n * TAU; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * SQ - s / 2), s, s); } }
  function line(g, x0, y0, x1, y1, col, s) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 2)); g.fillStyle = col; for (let i = 0; i <= n; i++) { const t = i / n; g.fillRect(Math.round(x0 + (x1 - x0) * t - s / 2), Math.round(y0 + (y1 - y0) * t - s / 2), s, s); } }
  const stepA = f => f > 0.66 ? 1 : f > 0.33 ? 0.66 : 0.33;
  function drawFrame(g, T, cfg) {
    const R = cfg.R, bodyH = cfg.bodyH, pr = cfg.pr;
    for (const b of cfg.balls) {
      const t = T - b.wait; if (t < 0) continue; const launch = CH, tf = t - launch, ok = b.path && b.path.length;
      const z0 = bodyH * 0.35 + (Math.sin(b.a) < -0.3 ? 6 : 0), ex = Math.cos(b.a) * (pr + 6), ey = Math.sin(b.a) * (pr + 6) * SQ;
      if (t < launch) { // charge at the body edge
        const r = Math.max(2, Math.round(9 * out3(t / CH))), y = ey - z0; disc(g, ex, y, r + 1, MST[1], 1); disc(g, ex, y, r, MST[2], 1); disc(g, ex - 1, y - 1, Math.max(1, r - 3), MST[3], 1);
        for (let k = 0; k < 14; k++) { const te = k * CH / 14, age = t - te; if (age < 0 || age > 0.2) continue; const a = hash(k, b.i) * TAU, d = 16 + 16 * hash(b.i, k), u = age / 0.2; g.globalAlpha = stepA(1 - u); sq(g, ex + Math.cos(a) * d * (1 - u), y + Math.sin(a) * d * (1 - u), 2, k % 2 ? MST[4] : MST[2]); g.globalAlpha = 1; }
        continue;
      }
      if (tf < b.burstT && ok) {
        const idx = Math.min(b.path.length - 1, Math.floor(tf * 60)), [gx, gy] = b.path[idx], zk = clamp(idx / Math.max(1, b.path.length - 1)), z = z0 + (Math.max(6, bodyH * 0.5) - z0) * zk, x = gx, y = gy - z, r = 9, pul = 0.5 + 0.5 * Math.sin(T * 14 + b.i);
        g.globalAlpha = 0.28; disc(g, gx, gy + 1, 9, '#000000', 0.45); g.globalAlpha = 0.2; disc(g, gx, gy + 1, 14, MST[2], 0.5); g.globalAlpha = 1;
        for (let k = 0; k < 14; k++) { const te = launch + b.wait + Math.max(0, tf - 0.5) + k * 0.03, age = T - (b.wait + launch + k * (tf / 14)); if (age < 0.0 || age > 0.5) continue; const kk = Math.floor((tf - age) * 60), p = b.path[Math.max(0, Math.min(b.path.length - 1, kk))]; if (!p) continue; const u = age / 0.45; g.globalAlpha = 0.5 * Math.min(1, 8 * u) * (1 - clamp(u)); stamp(g, M.puff, MST, p[0] + (hash(k, b.i) - 0.5) * 8, p[1] - z - 8 * age, 1 + (u > 0.25) + (u > 0.55)); g.globalAlpha = 1; }
        for (let j = 1; j <= 6; j++) { const p = b.path[Math.max(0, idx - j * 2)]; g.globalAlpha = 0.12 + 0.08 * (6 - j); disc(g, p[0], p[1] - z, Math.max(2, r - j), MST[2], 1); } g.globalAlpha = 1;
        g.globalAlpha = 0.22 + 0.1 * pul; disc(g, x, y, r + 8, MST[2], 1); g.globalAlpha = 0.35; disc(g, x, y, r + 4, MST[3], 1); g.globalAlpha = 1;
        disc(g, x, y, r + 1, MST[1], 1); disc(g, x, y, r, MST[2], 1); disc(g, x - 1, y - 1, r - 3, MST[3], 1); disc(g, x - 2, y - 3, 3, '#ffffff', 1);
        for (let q = 0; q < 10; q++) { const a = (b.i * 1.7) + T * 9 + q / 10 * TAU, front = Math.sin(a) > 0; g.globalAlpha = front ? 1 : 0.5; sq(g, x + Math.cos(a) * (r + 4), y + Math.sin(a) * (r + 4) * 0.35 - 1, 2, front ? '#ffffff' : MST[3]); } g.globalAlpha = 1;
        if (Math.floor(T * 8 + b.i) % 3 === 0) stamp(g, M.tw, MST, x + r, y - r, 2);
      }
      const tb = tf - b.burstT; // burst
      if (ok && tb >= 0 && tb < 1.3) {
        const [bx0, by] = b.path[b.path.length - 1], bx = bx0 - 12.5, z = Math.max(6, bodyH * 0.5), cy = by - z, f = 1 - clamp((tb - 0.5) / 0.6);
        if (tb < 1.1) { g.globalAlpha = 0.22 * f; disc(g, bx, by, R * 0.95, MST[2]); g.globalAlpha = 0.18 * f; disc(g, bx, by, R * 0.55, '#ffffff'); g.globalAlpha = 1;
          const gr = clamp(tb / 0.12); for (let q = 0; q < 5; q++) { let a = q / 5 * TAU + (hash(q, b.i) - 0.5) * 0.5, x = bx, y = by; const len = R * 0.5 * (0.6 + 0.45 * hash(b.i, q)), segs = 3 + (q % 2), pts = [[x, y]]; for (let s = 0; s < segs; s++) { a += (hash(q, s + b.i) - 0.5) * 0.9; x += Math.cos(a) * len / segs; y += Math.sin(a) * len / segs * SQ; pts.push([x, y]); } g.globalAlpha = 0.4 * f; for (let s = 0; s + 1 < pts.length; s++) line(g, pts[s][0], pts[s][1], pts[s][0] + (pts[s + 1][0] - pts[s][0]) * gr, pts[s][1] + (pts[s + 1][1] - pts[s][1]) * gr, MST[1], s ? 2 : 3); g.globalAlpha = 0.5 * f; for (let s = 0; s + 1 < pts.length; s++) line(g, pts[s][0], pts[s][1], pts[s][0] + (pts[s + 1][0] - pts[s][0]) * gr, pts[s][1] + (pts[s + 1][1] - pts[s][1]) * gr, MST[3], 2); } g.globalAlpha = 1;
          if (tb < 0.32) { const rr = 6 + R * out3(tb / 0.32); g.globalAlpha = 1 - tb / 0.32; ring(g, bx, by, rr + 2, MST[1], 4); ring(g, bx, by, rr, '#ffffff', 3); ring(g, bx, by, Math.max(2, rr - 4), MST[2], 2); g.globalAlpha = 1; }
          g.globalAlpha = f; for (let q = 0; q < 7; q++) { if (Math.sin(T * 8 + q * 2.3) <= 0.4) continue; const a = hash(q, b.i + 5) * TAU, d = R * (0.2 + 0.7 * hash(b.i, q + 6)); stamp(g, M.tw, MST, bx + Math.cos(a) * d, by + Math.sin(a) * d * SQ, 1); } g.globalAlpha = 1; }
        if (tb < 0.1) { g.globalAlpha = 1 - tb / 0.1; disc(g, bx, cy, Math.round(R * 0.45 + 6), MST[3], 0.9); disc(g, bx, cy, R * 0.25, '#ffffff', 0.9); g.globalAlpha = 1; }
        if (tb < 1.1) { const u = tb / 0.45, fa = 1 - clamp((tb - 0.35) / 0.75);
          for (let q = 0; q < 10; q++) { const d = q / 10 * TAU + (hash(q, b.i) - 0.5) * 0.4, r0 = 0.15 + 0.15 * hash(q, 3), r1 = 0.7 + 0.25 * hash(q, 4), rr = R * (r0 + (r1 - r0) * out3(u)), h = 14 * hash(q, 5); g.globalAlpha = 0.75 * fa; stamp(g, M.puff, MST, bx + Math.cos(d) * rr, by + Math.sin(d) * rr * SQ - h - 6 - tb * 10, q % 3 ? 3 : 2); }
          g.globalAlpha = 0.8 * fa; stamp(g, M.puff, MST, bx, cy - tb * 12, 3); g.globalAlpha = fa; stamp(g, M.puff, FEA, bx - 10, cy + 4 - tb * 8, 2); stamp(g, M.puff, FEA, bx + 12, cy + 2 - tb * 9, 2); g.globalAlpha = 1; }
        for (let q = 0; q < 12; q++) { const life = 0.9 + 0.35 * hash(q, 11 + b.i); if (tb > life) continue; const ang = hash(q, 12 + b.i) * TAU, v0 = 90 + 100 * hash(q, 13), lift = 40 + 50 * hash(q, 14), ph = hash(q, 15) * TAU, rot0 = (hash(q, 16) - 0.5) * 1.2; let vx = Math.cos(ang) * v0, vy = Math.sin(ang) * v0 * 0.6 - lift, x = bx, y = cy; const n = Math.floor(tb * 60); for (let s = 0; s < n; s++) { const k = Math.pow(0.04, 1 / 60); vx *= k; vy *= k; vy += 3; vy = Math.min(vy, 34); x += (vx + Math.sin(s / 60 * 7 + ph) * 30) / 60; y += vy / 60; } g.globalAlpha = Math.min(1, (life - tb) / 0.35); stamp(g, M.fea, FEA, x, y, 2, 1, rot0 + Math.sin(tb * 7 + ph) * 0.6); g.globalAlpha = 1; }
        for (let q = 0; q < 10; q++) { if (tb > 0.45) break; const a = tb; g.globalAlpha = stepA(1 - a / 0.45); sq(g, bx + (hash(q, b.i + 20) - 0.5) * 300 * a * 0.6, cy + (-30 - 120 * hash(q, b.i + 21)) * a * 0.6, q % 3 ? 2 : 4, q % 2 ? '#ffffff' : MST[3]); g.globalAlpha = 1; }
      }
    }
    g.globalAlpha = 1;
  }
  window.Recipe380 = { drawFrame };
})();
