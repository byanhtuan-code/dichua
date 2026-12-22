/* Mega 382 water-bolt effect, procedural recipe (own implementation).
 * World units relative to the caster feet; caller applies camera scale. Deterministic. T = seconds since cast.
 * cfg: { R, bodyH, pr, bolts:[{i, x, y, rep}] } (x,y = target position relative to the caster feet at impact) */
(() => {
  'use strict';
  const SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const WAT = ['#04103a', '#1040a8', '#2f86ff', '#a2d8ff', '#ffffff'], CYA = ['#003040', '#0088b0', '#28d8ff', '#aaf4ff', '#ffffff'], SMK = ['#0a2a4a', '#3a6aa8', '#8ab8e8', '#d4ecff', '#ffffff'];
  const M = { drop: ['..o..', '.olo.', 'olwlo', 'omlmo', 'odmdo', '.ooo.'], dropS: ['.o.', 'olo', 'omo', '.o.'], star: ['...o...', '...w...', '..owo..', 'owwwwwo', '..owo..', '...w...', '...o...'], puff: ['..oooo..', '.ommmmo.', 'ommllmmo', 'omlllmmo', 'ommllmdo', '.odmmddo', '..oooo..'],
    crown: ['........o........', '........o........', '....o..olo..o....', '....o.olmlo.o....', '...olollmllolo...', '.oolmllmmmllmloo.', '.ollmlmmmmmlmllo.', 'ollmmmmmmmmmmmllo', 'ommmmdddddddmmmmo', 'odddddddddddddddo', 'ooooooooooooooooo'] };
  const TAU = Math.PI * 2, GLOW = 0.38, GAP = 0.05, TELE = 0.16, DROP = 0.10, TI = TELE + DROP;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const outQ = u => 1 - (1 - clamp(u)) * (1 - clamp(u)), out3 = u => 1 - Math.pow(1 - clamp(u), 3), ev = n => Math.max(2, Math.round(n / 2) * 2);
  function stamp(g, rows, pal, x, y, s, a = 1) { const w = rows[0].length, h = rows.length, a0 = g.globalAlpha; g.globalAlpha = a0 * a; const x0 = Math.round(x - w * s / 2), y0 = Math.round(y - h * s / 2); rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = pal[c]; g.fillRect(x0 + i * s, y0 + j * s, s, s); } }); g.globalAlpha = a0; }
  const sq = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function disc(g, x, y, r, col, k = 0.62) { r = Math.round(r); if (r < 1) return; const ry = Math.max(1, r * k); g.fillStyle = col; for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, 2 * w, 2); } }
  function ring(g, x, y, r, col, s) { if (r < 2) return; const n = Math.max(16, Math.round(TAU * r * 1.62 / 2 / (0.8 * s))); g.fillStyle = col; for (let i = 0; i < n; i++) { const a = i / n * TAU; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * 0.62 - s / 2), s, s); } }
  const part = (te, T, life, x, y, vx, vy, grav, draw) => { const a = T - te; if (a < 0 || a > life) return; draw(x + vx * a, y + vy * a + grav * a * a / 2, a, life); };
  function drawFrame(g, T, cfg) {
    const R = cfg.R, bodyH = cfg.bodyH, pr = cfg.pr, top = -0.8 * bodyH, tt = T;
    // ---- glow actor on the caster (life 0.73)
    if (T < 0.73) {
      for (let j = 0; j < 2; j++) { const u = clamp((T - 0.16 * j) / 0.4); if (u <= 0 || u >= 1) continue; g.globalAlpha = 1 - u; const r = 8 + 40 * outQ(u); ring(g, 0, 0, r, WAT[1], 4); ring(g, 0, 0, r, CYA[3], 2); }
      g.globalAlpha = 0.25 * (1 - clamp((T - GLOW) / 0.3)); disc(g, 0, 0, pr + 16, CYA[2]); g.globalAlpha = 1;
      for (let k = 0; k < 11; k++) part(k * GLOW / 11, T, 0.45, (hash(k, 1) - 0.5) * 32, -hash(k, 2) * 10, (hash(k, 3) - 0.5) * 40, -(60 + 80 * hash(k, 4)), 160, (x, y, a, l) => { g.globalAlpha = Math.min(1, 1.6 * (l - a) / l); stamp(g, M.drop, WAT, x, y, 1); g.globalAlpha = 1; });
      for (let j = 0; j < 3; j++) { const t0 = 0.06 + 0.09 * j, u = (T - t0) / 0.16; if (u < 0 || u > 1.6) continue; const x = (j - 1) * 10, yH = top - 330 * clamp(u), yT = top - 330 * clamp(u - 0.6), fade = u > 1 ? 1 - (u - 1) / 0.6 : 1;
        for (let y = yT; y >= yH; y -= 4) { g.globalAlpha = 0.7 * fade; sq(g, x, y, 8, WAT[1]); g.globalAlpha = fade; sq(g, x, y, 4, CYA[3]); sq(g, x, y, 2, WAT[4]); } g.globalAlpha = 1; if (u < 1) stamp(g, M.star, CYA, x, yH, 2); }
    }
    // ---- bolts
    for (const b of cfg.bolts) {
      const S = GLOW + GAP * b.i, t = T - S, x = b.x, y = b.y, seed = (b.i * 7.3) % 40; if (t < 0 || t > TI + 0.75) continue;
      if (t < TI) { const u = t / TI; g.globalAlpha = 0.2 + 0.25 * u; disc(g, x, y, R * (0.4 + 0.6 * u), WAT[1]); g.globalAlpha = 0.5 + 0.5 * u; ring(g, x, y, R * (1.6 - 0.6 * u), WAT[0], 3); ring(g, x, y, R * (1.6 - 0.6 * u), CYA[3], 2); g.globalAlpha = 1; }
      else { const v = t - TI, fade = 1 - clamp((v - 0.3) / 0.45);
        g.globalAlpha = 0.4 * fade; disc(g, x, y, R * 0.85, WAT[1]); g.globalAlpha = 0.35 * fade; disc(g, x - 2, y - 1, R * 0.55, WAT[2]);
        for (let j = 0; j < 3; j++) { const u = clamp((v - 0.08 * j) / 0.45); if (u <= 0 || u >= 1) continue; const r = 6 + R * 1.25 * out3(u); g.globalAlpha = 1 - u; ring(g, x, y, r + 2, WAT[0], 3); ring(g, x, y, r, j === 0 ? WAT[4] : WAT[3], 2); }
        g.globalAlpha = 0.8 * fade; for (let q = 0; q < 10; q++) { const a = q / 10 * TAU + hash(q, seed) * 0.5, r = R * (0.7 + 0.35 * hash(q + 5, seed)); sq(g, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.62, q % 3 === 0 ? 4 : 2, WAT[4]); } g.globalAlpha = 1; }
      // smoke puffs at impact
      if (t >= TI) for (let q = 0; q < 4; q++) { const v = t - TI, life = 0.35 + 0.15 * hash(q, seed + 1); if (v > life) continue; const u = v / life, a = q / 4 * TAU + (hash(q, seed + 2) - 0.5) * 0.6, vx = Math.cos(a) * 60 * Math.pow(0.15, v) , vy = Math.sin(a) * 20 - 14; g.globalAlpha = 0.5 * Math.min(1, 8 * u) * (1 - u); stamp(g, M.puff, SMK, x + Math.cos(a) * 8 + vx * v * 0.6, y - 4 + vy * v, 1 + (u > 0.55 ? 2 : u > 0.25 ? 1 : 0)); g.globalAlpha = 1; }
      // water column
      if (t >= 0.16 && t < 0.52) { const u = clamp((t - 0.16) / 0.10), head = y - 10 - 320 * (1 - u), topY = y - 330, thin = t > 0.40 ? 1 - (t - 0.40) / 0.12 : 1, w = 16 * thin, fl = Math.floor(tt * 30);
        const layers = [[WAT[0], 4, 0, 0.85, 1], [WAT[1], 0, 0, 1, 1], [WAT[2], 0, 0, 1, 0.7], [CYA[3], 0, -0.18, 1, 0.38], [WAT[4], 0, -0.22, 1, 0.15]];
        for (const [col, add, sh, al, k] of layers) { g.fillStyle = col; g.globalAlpha = al; for (let yy = head; yy >= topY; yy -= 4) { const wob = 1.5 * Math.sin(yy * 0.15 + tt * 40), ww = w * (0.85 + 0.15 * hash(Math.floor(yy), fl)), s = ev(ww * k + add); g.fillRect(Math.round(x + wob + sh * ww - s / 2), Math.round(yy - s / 2), s, s); } }
        g.globalAlpha = 0.9; for (let q = 0; q < 4; q++) sq(g, x + (hash(q + 2, fl) - 0.5) * w * 2.6, head - hash(q, fl) * (head - topY), 2, CYA[4]); g.globalAlpha = 1; disc(g, x, head, ev(w * 0.9), WAT[3], 0.8); disc(g, x, head, ev(w * 0.45), WAT[4], 0.8); }
      if (t >= TI && t < TI + 0.5) { const v = (t - TI) / 0.5, s = v < 0.5 ? 2 : 3, lift = 6 * Math.sin(v * Math.PI); g.globalAlpha = 1 - v * v; stamp(g, M.crown, WAT, x, y - 11 * s / 2 + 2 - lift, s); g.globalAlpha = 1; }
      if (t >= TI) { for (let q = 0; q < 7; q++) { const d = hash(q, seed + 3) * TAU, life = 0.4 + 0.2 * hash(q, seed + 4); part(S + TI, T, life, x + Math.cos(d) * 6, y - 6, Math.cos(d) * (60 + 90 * hash(q, seed + 5)), -(80 + 120 * hash(q, seed + 6)), 520, (px, py, a, l) => { g.globalAlpha = Math.min(1, 1.6 * (l - a) / l); stamp(g, q % 3 ? M.drop : M.dropS, WAT, px, py, 2); g.globalAlpha = 1; }); }
        for (let q = 0; q < 8; q++) part(S + TI, T, 0.4, x + (hash(q, seed + 7) - 0.5) * R, y - 10 * hash(q, seed + 8), (hash(q, seed + 9) - 0.5) * 180, -(40 + 120 * hash(q, seed + 10)), 0, (px, py, a, l) => { g.globalAlpha = (l - a) / l > 0.66 ? 1 : 0.66; sq(g, px, py, q % 3 ? 2 : 4, q % 2 ? WAT[4] : CYA[3]); g.globalAlpha = 1; }); }
    }
    g.globalAlpha = 1;
  }
  window.Recipe382 = { drawFrame };
})();
