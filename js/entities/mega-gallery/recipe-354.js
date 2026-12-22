/* Mega 354 shadow-claw effect, procedural recipe (own implementation from reports/mega-craft-mf354-20261115/RECIPE.md).
 * World units relative to the caster feet; caller applies camera scale. Deterministic. T = seconds since cast.
 * cfg: { claws:[{p0:[x,y],p1:[x,y],ox,i}], R, bodyH } (p0 = target at shadow start, p1 = target at the grab) */
(() => {
  'use strict';
  const SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const GHO = ['#0c0614', '#2e1648', '#5a2e86', '#9a62cc', '#e6d0ff'], DUST = ['#2a2030', '#4e4258', '#7a6c84', '#a89cb2', '#d6cede'];
  const TAL = ['........oo.', '.......oo..', '......omo..', '.....omo...', '....omdo...', '...owmo....', '...ommo....', '..owmdo....', '..owmdo....', '..olmdo....', '.owmmdo....', '.owmmdo....', '.owmmdo....', '.owmmdo....', '.owmmdo....', 'ollmmdo....', 'ollmmddo...', 'ollmmddo...', 'ollmmddo...', 'ommddddo...', 'ommddddo...', 'oooooooo...'];
  const M = { tal: TAL, talM: TAL.map(r => r.split('').reverse().join('')), mark: ['oo...oo', 'olo.olo', '.olwlo.', '..owo..', '.olwlo.', 'olo.olo', 'oo...oo'], chip: ['.oo.', 'olmo', 'omdo', '.oo.'], glint: ['...o...', '...w...', '..olo..', 'owlwlwo', '..olo..', '...w...', '...o...'], puff: ['..oooo..', '.ommmmo.', 'ommllmmo', 'omlllmmo', 'ommllmdo', '.odmmddo', '..oooo..'] };
  const TAU = Math.PI * 2, SQ = 0.62, ZIP = 0.2, RUN = 0.12, GAP = 0.07, RISE = 0.1, GRAB = 0.06, HOLD = 0.16, SINK = 0.2;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const out3 = u => 1 - Math.pow(1 - clamp(u), 3), ease = u => { u = clamp(u); return u * u * (3 - 2 * u); };
  function stamp(g, rows, pal, x, y, s, a = 1, rot = 0) { const w = rows[0].length, h = rows.length, a0 = g.globalAlpha; g.globalAlpha = a0 * a; g.save(); g.translate(Math.round(x), Math.round(y)); if (rot) g.rotate(rot); const x0 = -Math.round(w * s / 2), y0 = -Math.round(h * s / 2); rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = typeof pal === 'string' ? pal : pal[c]; g.fillRect(x0 + i * s, y0 + j * s, s, s); } }); g.restore(); g.globalAlpha = a0; }
  const sq = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function disc(g, x, y, r, col, k = SQ) { r = Math.round(r); if (r < 1) return; const ry = Math.max(1, r * k); g.fillStyle = col; for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, 2 * w, 2); } }
  function line(g, x0, y0, x1, y1, col, s) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 2)); g.fillStyle = col; for (let i = 0; i <= n; i++) { const t = i / n; g.fillRect(Math.round(x0 + (x1 - x0) * t - s / 2), Math.round(y0 + (y1 - y0) * t - s / 2), s, s); } }
  function ring(g, x, y, r, col, s, n) { g.fillStyle = col; n = n || Math.max(16, Math.round(TAU * r * 1.62 / 2 / (0.8 * s))); for (let i = 0; i < n; i++) { const a = i / n * TAU; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * SQ - s / 2), s, s); } }
  function drawFrame(g, T, cfg) {
    const R = cfg.R, N = cfg.claws.length, bodyH = cfg.bodyH, tLast = 0.6 + (N - 1) * GAP;
    const part = (te, life, x, y, vx, vy, grav, draw) => { const a = T - te; if (a < 0 || a > life) return; draw(x + vx * a, y + vy * a + grav * a * a / 2, a, life); };
    // ---- ground pass
    cfg.claws.forEach((c, i) => {
      const t0 = ZIP + GAP * i, tP = t0 + RUN, tR = tP + RUN, tG = tR + RISE, tH = tG + GRAB, tS = tH + HOLD; const gp = T < tH ? [c.p0[0] + (c.p1[0] - c.p0[0]) * clamp((T - t0) / (tH - t0)), c.p0[1] + (c.p1[1] - c.p0[1]) * clamp((T - t0) / (tH - t0))] : c.p1; const tx = gp[0] + c.ox - 11, ty = gp[1] - 14;
      if (T >= t0 && T < tP + 0.2) { const L = Math.hypot(tx, ty), n = Math.max(2, Math.round(L / 6)), hd = (T - t0) / RUN, tl = (T - t0 - 0.072) / 0.25, nx = -ty / (L || 1), ny = tx / (L || 1); g.globalAlpha = 0.85; for (let j = 0; j <= n; j++) { const u = j / n; if (u > hd || u < tl) continue; const w = Math.sin(9 * u + 18 * T + i * 3) * 4, x = tx * u + nx * w, y = ty * u + ny * w * SQ, s = u > hd - 0.08 ? 6 : 4; sq(g, x, y, s + 2, GHO[0]); sq(g, x, y, s - 2, j % 3 === 0 ? GHO[3] : GHO[2]); } g.globalAlpha = 1; }
      if (T >= tP && T < tS + 0.45) {
        const r = R * 0.65 * out3((T - tP) / RUN), fd = 1 - clamp((T - tS - 0.1) / 0.35);
        g.globalAlpha = 0.55 * fd; disc(g, tx, ty, r + 3, GHO[0]); g.globalAlpha = 0.6 * fd; disc(g, tx, ty, 0.75 * r, GHO[1]); disc(g, tx - 2, ty - 1, 0.4 * r, '#05020a');
        g.globalAlpha = 0.8 * fd; for (let q = 0; q < 22; q++) { if (q % 3 === 0) continue; const a = q / 22 * TAU + 10 * T + i; sq(g, tx + Math.cos(a) * (r + 4), ty + Math.sin(a) * (r + 4) * SQ, 2, GHO[3]); }
        if (T >= tR) { const gr = clamp((T - tR) / 0.1); for (let q = 0; q < 6; q++) { let a = q / 6 * TAU + (hash(q, i) - 0.5) * 0.5, x = tx, y = ty; const len = 0.75 * R * (0.6 + 0.45 * hash(i, q)), segs = 3 + (q % 2), pts = [[x, y]]; for (let s = 0; s < segs; s++) { a += (hash(q, s + i) - 0.5) * 0.9; x += Math.cos(a) * len / segs; y += Math.sin(a) * len / segs * SQ; pts.push([x, y]); } g.globalAlpha = 0.64 * fd; for (let s = 0; s + 1 < pts.length; s++) line(g, pts[s][0], pts[s][1], pts[s][0] + (pts[s + 1][0] - pts[s][0]) * gr, pts[s][1] + (pts[s + 1][1] - pts[s][1]) * gr, GHO[0], s ? 3 : 4); g.globalAlpha = 0.8 * fd; for (let s = 0; s + 1 < pts.length; s++) line(g, pts[s][0], pts[s][1], pts[s][0] + (pts[s + 1][0] - pts[s][0]) * gr, pts[s][1] + (pts[s + 1][1] - pts[s][1]) * gr, GHO[2], 2); } }
        if (T >= tH && T < tH + 0.26) { const u = (T - tH) / 0.26, rr = 6 + R * out3(u); g.globalAlpha = 0.7 * (1 - u); ring(g, tx, ty, rr, GHO[0], 3); ring(g, tx, ty, rr, GHO[3], 2); }
        g.globalAlpha = 1;
      }
    });
    // ---- zipper at the mouth (caster)
    if (T < 0.45) { const open = T < ZIP ? out3(T / ZIP) : 1 - clamp((T - 0.3) / 0.15), gap = Math.round(open * 3) * 2, cx = 0, cy = -bodyH * 0.3, W = 16;
      g.globalAlpha = 0.35 * open; disc(g, cx, cy, 16, '#ffd23f', 0.6); g.globalAlpha = 1; g.fillStyle = '#4a3000'; g.fillRect(cx - W / 2 - 2, cy - gap / 2 - 2, W + 4, gap + 4); g.fillStyle = '#ffd23f'; g.fillRect(cx - W / 2, cy - gap / 2, W, gap); if (gap >= 4) { g.fillStyle = '#fffbe0'; g.fillRect(cx - W / 2 + 2, cy - gap / 2 + 2, W - 4, gap - 4); }
      for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#ffe890' : '#a87800'; g.fillRect(cx - 9 + 2 * i, cy - gap / 2 - 4 - (i % 2), 2, 2); g.fillStyle = i % 2 ? '#a87800' : '#ffe890'; g.fillRect(cx - 9 + 2 * i, cy + gap / 2 + 2 + (i % 2), 2, 2); }
      g.globalAlpha = 0.7 * open; for (let q = 0; q < 6; q++) { const a = -Math.PI / 2 + (q - 2.5) * 0.42, L = (8 + 10 * hash(q, Math.floor(T * 10))) * open; for (let s = 6; s <= 6 + L; s += 2) sq(g, cx + Math.cos(a) * s, cy + Math.sin(a) * (3 + (s - 6) * 0.8), 2, '#ffe890'); } g.globalAlpha = 1;
      for (let k = 0; k < 11; k++) { const te = k * 0.32 / 11; part(te, 0.4, (hash(k, 1) - 0.5) * 14, cy - 2, (hash(k, 2) - 0.5) * 52, -24 - 30 * hash(k, 3), 0, (x, y, a, l) => { const u = a / l; g.globalAlpha = 0.6 * Math.min(1, 8 * u) * (1 - u); stamp(g, M.puff, GHO, x, y, u > 0.55 ? 3 : u > 0.25 ? 2 : 1); g.globalAlpha = 1; }); }
      for (let k = 0; k < 6; k++) part(k * 0.2 / 6, 0.3, 0, cy, (hash(k, 4) - 0.5) * 140, -60 + 70 * hash(k, 5), 0, (x, y, a, l) => { g.globalAlpha = 1 - a / l; sq(g, x, y, 2, k % 2 ? '#ffe890' : '#fffbe0'); g.globalAlpha = 1; }); }
    // ---- claws (drawn in the air layer here; y-sort ignored)
    cfg.claws.forEach((c, i) => {
      const t0 = ZIP + GAP * i, tP = t0 + RUN, tR = tP + RUN, tG = tR + RISE, tH = tG + GRAB, tS = tH + HOLD, tx0 = T < tH ? [c.p0[0] + (c.p1[0] - c.p0[0]) * clamp((T - t0) / (tH - t0)), c.p0[1] + (c.p1[1] - c.p0[1]) * clamp((T - t0) / (tH - t0))] : c.p1, gx = Math.round(tx0[0] + c.ox + (T > tH && T < tH + 0.1 ? (hash(Math.floor(T * 60), i) - 0.5) * 2 : 0)), gY = Math.round(tx0[1] - 2 - Math.abs(c.ox) * 0.2);
      if (T >= tR && T < tS + SINK) {
        const rise = T < tS ? out3((T - tR) / RISE) : 1 - ease((T - tS) / SINK), open = T < tG ? 1 : T < tH ? 1 - ease((T - tG) / GRAB) : 0.12, drop = (1 - rise) * 72 + (T > tH ? 3 : 0);
        g.save(); g.beginPath(); g.rect(gx - 70, gY - 140, 140, 140); g.clip(); g.translate(gx, gY); g.scale(0.5, 0.5); g.translate(-gx, -gY);
        const top = gY + drop - 16; for (let y = 0; y < 20; y += 2) { const w = 12 + Math.round(y / 6) * 2 + (y >= 18 ? 2 : 0), wob = Math.round(Math.sin(8 * T + 0.6 * y + i)), yy = top + y; g.fillStyle = GHO[0]; g.fillRect(gx - w / 2 - 2 + wob, yy, w + 4, 2); g.fillStyle = GHO[1]; g.fillRect(gx - w / 2 + wob, yy, w, 2); g.fillStyle = GHO[2]; g.fillRect(gx - w / 2 + wob + 2, yy, Math.round(0.35 * w), 2); if (y % 12 === 0) { g.fillStyle = GHO[3]; g.fillRect(gx - w / 2 + wob + 2, yy, 2, 2); } }
        const py = top - 3, uy = py - 3; disc(g, gx, py, 16, GHO[0], 0.6); disc(g, gx, py, 14, GHO[1], 0.6); disc(g, gx - 3, py - 2, 8, GHO[2], 0.6); sq(g, gx - 7, py - 3, 2, GHO[3]); sq(g, gx - 3, py - 5, 2, GHO[3]);
        const sp = 0.06 + 0.5 * open, lean = (hash(i, 9) - 0.5) * 0.24, sd = i % 2 ? 1 : -1;
        const tal = (map, bx, by, ang) => { const cx = bx + Math.sin(ang) * 22, cy = by - Math.cos(ang) * 22; g.globalAlpha = 0.45; for (const o of [[-2, 0], [2, 0], [0, -2], [0, 2]]) stamp(g, map, '#b07cff', cx + o[0], cy + o[1], 2, 1, ang); g.globalAlpha = 1; stamp(g, map, GHO, cx, cy, 2, 1, ang); };
        tal(M.tal, gx - 10, uy + 2, lean - sp); tal(M.talM, gx + 10, uy + 2, lean + sp); tal(sd > 0 ? M.tal : M.talM, gx, uy - 2, lean + sd * 0.08 * open);
        g.restore();
        if (T > tH - 0.02 && T < tH + 0.1) stamp(g, M.glint, GHO, gx, gY - (gY - uy + 37) * 0.5, 2, 1 - (T - tH + 0.02) / 0.12);
      }
      const sd = i % 2 ? 1 : -1;
      if (T >= tH) { for (let q = 0; q < 8; q++) part(tH, 0.4, gx, gY - 14, (hash(q, i + 30) - 0.5) * 260, -30 - 110 * hash(i, q + 31), 0, (x, y, a, l) => { g.globalAlpha = 1 - a / l; sq(g, x, y, q % 3 === 0 ? 4 : 2, q % 2 ? GHO[4] : GHO[3]); g.globalAlpha = 1; });
        const v = T - tH; if (v < 0.3) { const gr = clamp(v / 0.05), al = 1 - clamp((v - 0.1) / 0.2), dx = 13 * sd, dy = 14, cx = gx, cy = gY - 14; for (let j = -1; j <= 1; j++) { const sx = cx - dx + 7 * j, sy = cy - dy - 4 * j * sd + 3 * Math.abs(j), ex = sx + 2 * dx * gr, ey = sy + 2 * dy * gr; g.globalAlpha = al; line(g, sx, sy, ex, ey, GHO[0], 4); line(g, sx, sy, ex, ey, GHO[3], 2); line(g, sx + (ex - sx) * 0.2, sy + (ey - sy) * 0.2, sx + (ex - sx) * 0.8, sy + (ey - sy) * 0.8, GHO[4], 2); g.globalAlpha = 1; } }
        const mk = T - tH; if (mk < 2.5) { const al = Math.min(1, (2.5 - mk) / 0.4), my = gY - 14 - bodyH - 8 + Math.round(1.5 * Math.sin(5 * T + gx)); g.globalAlpha = 0.35 * al; disc(g, gx, my, 8, GHO[2], 1); g.globalAlpha = al; stamp(g, M.mark, GHO, gx, my, 2); g.globalAlpha = 1; } }
      if (T >= tR) for (let q = 0; q < 5; q++) part(tR, 0.5, gx + (hash(q, i + 50) - 0.5) * 20, gY - 2, (hash(q, i + 51) - 0.5) * 140, -70 - 70 * hash(q, i + 52), 420, (x, y, a, l) => { g.globalAlpha = Math.min(1, 1.6 * (l - a) / l); stamp(g, M.chip, DUST, x, y, 2, 1, hash(q, i) * TAU + (hash(q, i + 5) - 0.5) * 16 * a); g.globalAlpha = 1; });
    });
    g.globalAlpha = 1;
  }
  window.Recipe354 = { drawFrame };
})();
