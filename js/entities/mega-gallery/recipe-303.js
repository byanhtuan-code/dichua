/* Mega 303 jaw-pair effect, procedural recipe (own implementation from the decoded recipe in reports/mega-craft-mf303-20261115/RECIPE.md).
 * World units relative to the caster feet; caller applies camera scale. Deterministic (hash based). T = seconds since cast. */
(() => {
  'use strict';
  const SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const P = { MAW: ['#08070a', '#26222c', '#45404e', '#6c6878', '#a09cae'], TEETH: ['#3a3020', '#b8ac90', '#f0e8d0', '#fffaf0', '#ffffff'], CLOUD: ['#5a3a4a', '#c8a0b0', '#f4dce4', '#fff4f8', '#ffffff'], DUST: ['#4a3420', '#9a7a5a', '#d8c0a0', '#f4e8d4', '#ffffff'], STAR: ['#4a3000', '#c89a10', '#ffd23f', '#fff0a0', '#ffffff'], HEART: ['#5a0a2a', '#c82a6a', '#ff7ab0', '#ffd0e4', '#ffffff'] };
  const M = { puff: ['..oooo..', '.ommmmo.', 'ommllmmo', 'omlllmmo', 'ommllmdo', '.odmmddo', '..oooo..'], star: ['...o...', '..olo..', 'oolwloo', 'omlllmo', '.ommmo.', '.om.mo.', 'oo...oo'], heart: ['.oo.oo.', 'olwomlo', 'ollmmmo', '.ommmo.', '..omo..', '...o...'], swirl: ['..ooo..', '.o...o.', 'o..o..o', 'o.o.o.o', 'o..oo.o', '.o....o', '..oooo.'], pow: ['o...o...o', '.o..o..o.', '..olllo..', '.olwwwlo.', 'oolwwwloo', '.olwwwlo.', '..olllo..', '.o..o..o.', 'o...o...o'] };
  const R = 55, FIGHT = 0.78, TB = FIGHT / 3, TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  function stamp(g, rows, pal, x, y, s, a = 1) { const w = rows[0].length, h = rows.length, x0 = Math.round(x - w * s / 2), y0 = Math.round(y - h * s / 2), a0 = g.globalAlpha; g.globalAlpha = a0 * a; rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = pal[c]; g.fillRect(x0 + i * s, y0 + j * s, s, s); } }); g.globalAlpha = a0; }
  function disc(g, x, y, r, col, sq = 0.62) { r = Math.round(r); if (r < 1) return; const ry = Math.max(1, r * sq); g.fillStyle = col; for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, 2 * w, 2); } }
  const sqr = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  // Jaw: rounded half-ellipse body (21 px wide at scale 2) plus fangs. up=true draws the upper jaw with fangs pointing down, centred at (cx,cy).
  function jaw(g, cx, cy, up) {
    const W = 21, H = up ? 11 : 9, s = 2, FL = 6, fangs = up ? [[3.5, 1.7, 4], [8, 1.5, 5], [13, 1.5, 5], [17.5, 1.7, 4]] : [[5.5, 1.7, 4], [10.5, 1.5, 4], [15.5, 1.7, 4]];
    const tot = H + 7, x0 = Math.round(cx - W * s / 2), y0 = Math.round(cy - tot * s / 2);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const dx = (i + 0.5 - W / 2) / (W / 2), dy = up ? (H - j - 0.5) / H : (j + 0.5) / H, e = dx * dx * 0.92 + dy * dy;
      if (e > 1) continue;
      const lit = (i + 0.5) / W < 0.5 && j < H / 2; g.fillStyle = e > 0.78 ? P.MAW[0] : lit ? P.MAW[3] : P.MAW[(i + j) % 7 === 0 ? 1 : 2];
      g.fillRect(x0 + i * s, y0 + (up ? j : tot - H + j) * s, s, s);
    }
    for (const [fx, hw, len] of fangs) for (let k = 0; k < len; k++) {
      const w = hw * (1 - k / (len + 1));
      for (let i = Math.round(fx - w); i <= Math.round(fx + w); i++) { g.fillStyle = k === len - 1 ? P.TEETH[2] : P.TEETH[4]; g.fillRect(x0 + i * s, y0 + (up ? H + k : tot - H - 1 - k) * s, s, s); }
    }
  }
  function maw(g, x, y, gap) {
    if (gap > 3) { disc(g, x, y, 18, '#2a0418', clamp(Math.round(gap / 30 * 10) / 10, 0.2, 1)); disc(g, x, y + gap * 0.15, 9, '#7a1a44', clamp(Math.round(gap / 44 * 10) / 10, 0.2, 1)); }
    jaw(g, x, y + gap / 2 + 13, false); jaw(g, x, y - gap / 2 - 16, true);
  }
  const bez = (a, b, c, u) => (1 - u) * (1 - u) * a + 2 * (1 - u) * u * b + u * u * c;
  const gapAt = w => w < 0.143 ? 22 * (u => u * u * (3 - 2 * u))(w / 0.143) : w < 0.182 ? 22 * (1 - (w - 0.143) / 0.039) : 0;
  function drawFrame(g, T, cfg) {
    const maws = cfg.centers.map((c, i) => ({ i, side: i ? 1 : -1, t: T - i * 0.09, cx: c[0], cy: c[1] })).filter(m => m.t >= 0 && m.t <= 1.18);
    for (const m of maws) { // ground layer
      const v = m.t - 0.2, fg = clamp(v / 0.08) * (1 - clamp((v - 0.78) / 0.25)); if (v <= 0 || fg <= 0) continue;
      g.globalAlpha = 0.3 * fg; disc(g, m.cx, m.cy + 2, 47, '#000000', 0.5);
      g.globalAlpha = 0.5 * fg; g.fillStyle = P.DUST[1]; const r = R * 1.15, n = 200;
      for (let k = 0; k < n; k++) { const a = k / n * TAU; g.fillRect(Math.round(m.cx + Math.cos(a) * r) - 1, Math.round(m.cy + Math.sin(a) * r * 0.62) - 1, 2, 2); }
      g.globalAlpha = 1;
    }
    for (const m of maws) { // v2: ambient dust puffs (16/s on a 33x19 ellipse) and the 8 pop puffs, stateless via hash
      const v0 = 0.2 + m.i * 0.09, tn = T - v0; if (tn < 0 || tn > 0.98 + 0.5) continue;
      const puff = (te, life, ex, ey, vx, vy, key, pal) => { const age = T - te; if (age < 0 || age > life) return; const u = age / life; g.globalAlpha = 0.7 * Math.min(1, u * 8) * (1 - u); stamp(g, M.puff, pal, m.cx + ex + vx * age, m.cy - 14 + ey + vy * age, 2 + (u > 0.5 ? 1 : 0)); g.globalAlpha = 1; };
      for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; puff(v0, 0.35 + 0.15 * hash(k, m.i), Math.cos(a) * R * 0.5, Math.sin(a) * R * 0.3, Math.cos(a) * 90, Math.sin(a) * 40, k, k % 2 ? P.CLOUD : P.DUST); }
      for (let k = 0, n = Math.floor(0.78 * 16); k < n; k++) { const te = v0 + k / 16, a = hash(k, 3 + m.i) * TAU; puff(te, 0.3 + 0.15 * hash(k, 9), Math.cos(a) * R * 0.6, Math.sin(a) * R * 0.35, Math.cos(a) * 50, Math.sin(a) * 20 - 10, k, hash(k, 5) < 0.5 ? P.DUST : P.CLOUD); }
    }
    for (const m of maws) { // air layer
      const v = m.t - 0.2, fc = clamp(v / 0.06) * (1 - clamp((v - 0.78) / 0.22)), cly = m.cy - 14, hx = m.side * 7, hy = -cfg.bodyH * 0.8;
      const fr = Math.floor(T * 14), popS = v < 0.08 ? 0.6 + v * 5 : 1, rx = R * 0.6, ry = R * 0.32;
      let jx, jy, gap;
      if (m.t < 0.2) { const u = 1 - Math.pow(1 - m.t / 0.2, 3); jx = bez(hx, (hx + m.cx) / 2 + m.side * 90, m.cx, u); jy = bez(hy, Math.min(hy, cly) - 40, cly - 6, u); gap = 4 + 18 * u; }
      else if (m.t < 0.98) { const a = m.side * (v / TB) * TAU * 0.9 + m.i * 1.3; jx = m.cx + Math.cos(a) * R * 0.55; jy = cly - 6 + Math.sin(a) * R * 0.3; gap = gapAt(((v % TB) + TB) % TB); }
      else { const u = clamp((m.t - 0.98) / 0.2), k = u * u * (3 - 2 * u), a = m.side * (FIGHT / TB) * TAU * 0.9 + m.i * 1.3, sx = m.cx + Math.cos(a) * R * 0.55, sy = cly - 6 + Math.sin(a) * R * 0.3; jx = sx + (hx - sx) * k; jy = sy + (hy - sy) * k - Math.sin(u * Math.PI) * 24; gap = 6 * (1 - k); }
      let since = 9; for (let k = 0; k < 3; k++) { const d = m.t - (0.2 + k * TB + 0.7 * TB); if (d >= 0 && d < since) since = d; }
      if (fc > 0) {
        g.globalAlpha = 0.95 * fc;
        for (let j = 0; j < 13; j++) { const out = j < 9, a = out ? j / 9 * TAU + v * 1.5 * m.side : (j - 9) / 4 * TAU + 0.6, rr = out ? 1 : 0.4; stamp(g, M.puff, j % 3 === 0 ? P.DUST : P.CLOUD, m.cx + Math.cos(a) * rx * rr * popS + (hash(fr, j + m.i * 20) - 0.5) * 6, cly + Math.sin(a) * ry * rr * popS + (hash(j, fr + m.i * 20) - 0.5) * 5, out ? 3 : 2); }
        g.globalAlpha = fc; const f6 = Math.floor(T * 6);
        for (let j = 0; j < 3; j++) { const a = hash(f6, j + 7 * m.i) * TAU, d = Math.sqrt(hash(j, f6 + 3)); stamp(g, M.swirl, P.MAW, m.cx + Math.cos(a) * rx * 0.45 * d, cly + Math.sin(a) * ry * 0.45 * d, 2); }
        const f8 = Math.floor(T * 8);
        for (let j = 0; j < 4; j++) { if ((fr + j) % 4 > 1) continue; const a = hash(f8, j + 5 * m.i) * TAU; stamp(g, M.star, P.STAR, m.cx + Math.cos(a) * rx * 1.05, cly + Math.sin(a) * ry * 1.15, 2); }
        for (let h = 0; h < 2; h++) { const q = ((v * 1.6 + h * 0.5) % 1 + 1) % 1; stamp(g, M.heart, P.HEART, m.cx + (h ? 1 : -1) * rx * 0.55, cly - ry - q * 22, 2, fc * (1 - q)); }
        g.globalAlpha = 1;
      }
      // v4: per-bite stars/hearts/sparks and ambient flying stars/hearts (stateless, hash seeded)
      const fly = (te, life, x0, y0, vx, vy, grav, heart, pal, rot) => { const a = T - te; if (a < 0 || a > life) return; g.globalAlpha = Math.min(1, (life - a) / life * 1.6); stamp(g, heart ? M.heart : M.star, pal, x0 + vx * a, y0 + vy * a + grav * a * a / 2, 2); g.globalAlpha = 1; };
      for (let k = 0; k < 3; k++) {
        const tb = m.i * 0.09 + 0.2 + k * TB + 0.7 * TB, bx = m.cx + Math.cos(m.side * ((0.7 + k) * TB / TB) * TAU * 0.9 + m.i * 1.3) * R * 0.55, by = cly - 6;
        for (let q = 0; q < 2; q++) { const a = hash(k, q + 11 * m.i) * TAU, sp = 56 + 84 * hash(q, k + 3); fly(tb, 0.55, bx, by, Math.cos(a) * sp, Math.sin(a) * sp * 0.8 - 40, 260, false, P.STAR); }
        for (let q = 0; q < 2; q++) { const a = hash(k + 5, q + 11 * m.i) * TAU, sp = 32 + 48 * hash(q, k + 9); fly(tb, 0.6, bx, by, Math.cos(a) * sp, Math.sin(a) * sp * 0.8 - 30, -40, true, P.HEART); }
        for (let q = 0; q < 6; q++) { const a = T - tb; if (a < 0 || a > 0.3) continue; const vx = (hash(k, q + 40) - 0.5) * 240, vy = -20 - 100 * hash(q, k + 41), z = q === 0 || q === 3 ? 4 : 2; g.globalAlpha = 1 - a / 0.3; sqr(g, bx + vx * a, by + vy * a, z, q % 2 ? '#fffaf0' : '#ffffff'); g.globalAlpha = 1; }
      }
      for (let k = 0, n = Math.floor(0.78 * 9); k < n; k++) { const te = 0.2 + m.i * 0.09 + k / 9, a = -hash(k, 21 + m.i) * Math.PI, heart = hash(k, 22) >= 0.65, pal = hash(k, 23) < 0.65 ? P.STAR : P.HEART, sp = 60 + 70 * hash(k, 24); fly(te, 0.6, m.cx + Math.cos(a) * R * 0.5, cly + Math.sin(a) * R * 0.3, Math.cos(a) * sp, -80 - 80 * hash(k, 25), 320, heart, pal); }
      if (since < 0.16) { g.globalAlpha = 1 - since / 0.16; stamp(g, M.pow, P.STAR, jx + m.side * 10, jy - 12, 3); g.globalAlpha = 1; }
      const L = Math.hypot(jx - hx, jy - hy), n = Math.max(2, Math.floor(L / 6)), nx = -(jy - hy) / (L || 1), ny = (jx - hx) / (L || 1);
      for (let k = 0; k <= n; k++) { const q = k / n, w = 3 * Math.sin(q * Math.PI) * Math.sin(q * 9 + T * 16 + k), x = hx + (jx - hx) * q + nx * w, y = hy + (jy - hy) * q + ny * w; sqr(g, x, y, 5, P.MAW[0]); sqr(g, x, y, 3, k % 2 ? P.MAW[2] : P.MAW[1]); }
      maw(g, since < 0.08 ? jx + (hash(fr, m.i) - 0.5) * 4 : jx, jy, gap);
    }
    g.globalAlpha = 1;
  }
  window.Recipe303 = { drawFrame };
})();
