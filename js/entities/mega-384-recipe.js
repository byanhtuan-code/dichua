/* Mega 384 dragon-comet effect, procedural recipe (own implementation from the team recipe notes).
 * World units relative to the caster feet; caller applies the camera scale. Deterministic (hash based). T = seconds since cast. */
(() => {
  'use strict';
  const PAL = { DRA: ['#03200c', '#0c6a2a', '#2cc256', '#9cf5a8', '#f2fff0'], YEL: ['#3a2a00', '#a87a00', '#ffd23f', '#fff09a', '#ffffff'], DUST: ['#3a2a18', '#6e5a3e', '#a8926c', '#d4c19a', '#f0e4c6'] };
  const SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const MAPS = {
    flameA: ['...o...', '..odo..', '..odo..', '.odmdo.', '.odmdo.', 'odmlmdo', 'odmlmdo', 'omlwlmo', 'omlwlmo', '.omlmo.', '..ooo..'],
    flameB: ['....o...', '...odo..', '..odmdo.', '..odmdo.', '.odmlmdo', '.odmlmdo', 'odmlwlmo', 'omlwwlmo', 'omlwlmo.', '.omlmo..', '..ooo...'],
    flameC: ['...o....', '..odo...', '.odmdo..', '.odmdo..', 'odmlmdo.', 'odmlmdo.', 'omlwlmdo', 'omlwwlmo', '.omlwlmo', '..omlmo.', '...ooo..'],
    puff: ['..oooo..', '.ommmmo.', 'ommllmmo', 'omlllmmo', 'ommllmdo', '.odmmddo', '..oooo..'],
    rock: ['..ooo..', '.ollmo.', 'olmmmdo', 'ommmddo', '.oddoo.', '..oo...'],
    rockS: ['.oo.', 'omlo', 'odmo', '.oo.'],
    star: ['...o...', '...w...', '..owo..', 'owwwwwo', '..owo..', '...w...', '...o...']
  };
  const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const hsh = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const out3 = u => 1 - Math.pow(1 - clamp(u), 3), outQ = u => 1 - Math.pow(1 - clamp(u), 2);
  const AS = { UP: 0.34, AIR: 0.28, FALL: 0.24, H: 300, SIDE: 110 }, T_IMP0 = AS.UP + AS.AIR + AS.FALL;
  let g;
  const A = a => { g.globalAlpha = clamp(a); };
  const rect = (x, y, w, h, c, a = 1) => { A(a); g.fillStyle = c; g.fillRect(Math.round(x - w / 2), Math.round(y - h / 2), w, h); };
  const disc = (x, y, r, c, sq = 0.62, a = 1) => { A(a); g.fillStyle = c; const ry = r * sq; for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const k = (dy + 1) / ry, w = Math.round(r * Math.sqrt(Math.max(0, 1 - k * k))); g.fillRect(Math.round(x) - w, Math.round(y) + dy, 2 * w, 2); } };
  const ring = (x, y, r, c, s = 3, sq = 0.62, a = 1, rot = 0, dashed = false) => { const n = Math.max(16, Math.round(TAU * r * (1 + sq) / 2 / (0.8 * s))); for (let q = 0; q < n; q++) { if (dashed && Math.floor(q / n * 24) % 2) continue; const an = q / n * TAU + rot; rect(x + Math.cos(an) * r, y + Math.sin(an) * r * sq, s, s, c, a); } };
  function stamp(rows, pal, x, y, s, a = 1, rot = 0) { const w = rows[0].length, h = rows.length; A(a); g.save(); g.translate(Math.round(x), Math.round(y)); g.rotate(rot); rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = pal[c]; g.fillRect(Math.round((i - w / 2) * s), Math.round((j - h / 2) * s), s, s); } }); g.restore(); }
  function drawFrame(ctx, T, cfg) {
    const T_IMP = T_IMP0 - (cfg.impAdv || 0); // v17: cfg.impAdv (s) lands the beam and dome earlier, fall phase shortened
    g = ctx; g.imageSmoothingEnabled = false;
    const R = cfg.R || 132, bh = 60, side = cfg.side || 1, tx = cfg.tx, ty = cfg.ty, x0 = 0, y0 = 0, tt = T + (cfg.tt0 || 0), hr = 37;
    const D = PAL.DRA, Y = PAL.YEL, U = PAL.DUST, FL = [MAPS.flameA, MAPS.flameB, MAPS.flameC];
    g.save();
    const dk = T < 0.3 ? 0.32 * T / 0.3 : (T < T_IMP ? 0.32 : 0.32 * (1 - (T - T_IMP) / 0.5));
    // cfg.noDim: no full-field darken rectangle (in game it shows as a translucent box over the field).
    if (dk > 0 && !cfg.noDim) { A(dk); g.fillStyle = '#04140d'; g.fillRect(-700 + Math.min(0, tx), -500 + Math.min(0, ty), Math.abs(tx) + 1400, Math.abs(ty) + 1000); }
    const puff = (px, py, vx, vy, life, t0) => { const a = T - t0; if (a < 0 || a > life) return; const u = a / life, vxd = vx * (1 - Math.pow(0.15, a)) / (-Math.log(0.15)); const sc = u > 0.55 ? 3 : u > 0.25 ? 2 : 1; stamp(MAPS.puff, U, px + vxd, py + vy * a, 2 * sc, 0.55 * Math.min(1, 8 * u) * (1 - u)); };
    for (let i = 0; i < 8; i++) { const an = i / 8 * TAU; puff(10 * Math.cos(an), 5 * Math.sin(an), Math.cos(an) * 110, Math.sin(an) * 40, 0.35 + 0.15 * hsh(i, 1), 0); }
    for (let i = 0; i < 12; i++) { const an = hsh(i, 2) * TAU; puff(tx + Math.cos(an) * 0.3 * R, ty + Math.sin(an) * 0.18 * R, Math.cos(an) * (110 + 60 * hsh(i, 3)), Math.sin(an) * (40 + 20 * hsh(i, 4)) - 6, 0.5 + 0.2 * hsh(i, 5), T_IMP); }
    if (T < 0.59) { const u = clamp(T / 0.3); disc(x0, y0, Math.max(3, 16 * (1 - u)), '#000000', 0.5, 0.35 * (1 - u)); const r = 10 + 46 * outQ(u); ring(x0, y0, r, D[0], 4, 0.62, 1 - u); ring(x0, y0, r, D[3], 2, 0.62, 1 - u); disc(x0, y0, 22, D[2], 0.62, 0.25 * (1 - u)); }
    if (T >= AS.UP && T < T_IMP) { const u = (T - AS.UP) / 0.52; disc(tx, ty, Math.max(4, 0.55 * R * u), '#000000', 0.55, 0.25 + 0.3 * u); ring(tx, ty, R, D[0], 6, 0.62, 0.6 + 0.4 * u, 2.5 * tt, true); ring(tx, ty, R, Math.floor(tt * 10) % 2 ? D[4] : D[3], 3, 0.62, 0.6 + 0.4 * u, 2.5 * tt, true); ring(tx, ty, R * (1 - 0.6 * u), D[2], 2, 0.62, 0.5 * u); disc(tx, ty, R, D[2], 0.62, (0.12 + 0.12 * Math.sin(18 * tt)) * (cfg.fillK === undefined ? 1 : cfg.fillK)); for (let q = 0; q < 4; q++) { const an = q * Math.PI / 2 + tt; rect(tx + Math.cos(an) * R, ty + Math.sin(an) * R * 0.62, 4, 4, D[4], 0.8 * u); } }
    // v16: dome clock dv = time since impact + cfg.domeLead; the dome may start before the beam lands (the target peak is 3-6 f before our impact)
    const dv = T - T_IMP + (cfg.domeLead || 0), domeDraw = (q) => disc(tx, ty + (cfg.domeDy === undefined ? 6 : cfg.domeDy), cfg.dome, '#f0fff4', 0.66, 0.85 * (q < (cfg.domeHold || 0.12) ? 1 : 1 - (q - (cfg.domeHold || 0.12)) / ((cfg.domeEnd || 0.3) - (cfg.domeHold || 0.12))));
    if (cfg.dome && cfg.domeLead && T < T_IMP && dv >= 0) domeDraw(dv);
    if (T >= T_IMP) {
      const v = T - T_IMP, rc = 0.5 * R, fade = 1 - clamp((v - 0.85) / 0.45);
      if (v < 0.1) disc(tx, ty, 0.9 * R * (cfg.flashK === undefined ? 1 : cfg.flashK), D[4], 0.62, 1 - v / 0.1);
      if (cfg.dome && dv < (cfg.domeEnd || 0.3)) domeDraw(dv);
      disc(tx, ty, rc + 6, '#0e140a', 0.62, 0.5 * fade); disc(tx + 2, ty + 1, 0.7 * rc, '#1c2814', 0.62, 0.55 * fade); disc(tx, ty, 0.45 * rc, D[2], 0.62, 0.3 * fade * (0.6 + 0.4 * Math.sin(9 * tt)));
      const gl = 1 - v / 0.8, cc = gl > 0.6 ? D[3] : gl > 0.2 ? D[2] : U[2], gr = clamp(v / 0.12);
      for (let c = 0; c < 8; c++) {
        const len = 0.95 * R * (0.6 + 0.5 * hsh(c, 7)) * gr, segs = 3 + (c % 2); let px = tx, py = ty, an = c / 8 * TAU + 0.5 * (hsh(c, 8) - 0.5);
        for (let s = 0; s < segs; s++) { an += 0.9 * (hsh(c, 9 + s) - 0.5); const nx = px + Math.cos(an) * len / segs, ny = py + Math.sin(an) * 0.62 * len / segs; for (let k = 0; k < 6; k++) { const f = k / 6; rect(px + (nx - px) * f, py + (ny - py) * f, s ? 3 : 4, s ? 3 : 4, '#0a120a', 0.85 * fade); } for (let k = 0; k < 6; k++) { const f = k / 6; rect(px + (nx - px) * f, py + (ny - py) * f, 2, 2, cc, fade); } px = nx; py = ny; }
      }
      for (let q = 0; q < 14; q++) { const an = q / 14 * TAU + 0.3 * hsh(q, 11); stamp(q % 3 === 0 ? MAPS.rock : MAPS.rockS, U, tx + Math.cos(an) * (rc + 4), ty - 2 + Math.sin(an) * (rc + 4) * 0.62, 2, fade); }
      if (v < 0.45) { const u = v / 0.45, r = 10 + 1.15 * R * out3(u); ring(tx, ty, r + 3, D[0], 4, 0.62, 1 - u); ring(tx, ty, r, D[3], 3, 0.62, 1 - u); ring(tx, ty, r - 6, U[3], 3, 0.62, 1 - u); ring(tx, ty, 0.7 * r, D[2], 2, 0.62, 1 - u); }
    }
    if (cfg.comet !== false && T >= 0.62 && T < T_IMP) {
      const u = (T - 0.62) / (T_IMP - 0.62), k2 = u * u, mx = tx + side * AS.SIDE * (1 - k2), z = AS.H * (1 - k2), cy = ty - z - hr, mA = Math.atan2(300, -side * 110), bx = -Math.cos(mA), by = -Math.sin(mA);
      for (let j = 14; j >= 1; j--) disc(mx + bx * (0.4 * hr + 12 * j), cy + by * (0.4 * hr + 12 * j), Math.max(3, Math.round(hr * (1 - j / 16) / 2) * 2), j < 4 ? D[3] : j < 9 ? D[2] : D[1], 1, 0.25 + 0.5 * (1 - j / 14));
      for (let j = 9; j >= 0; j--) { const sd = (j % 2 ? 1 : -1) * (4 + 2.5 * j) * (0.7 + 0.6 * hsh(j, 3)), px = mx + bx * (0.6 * hr + 11 * j) - by * sd, py = cy + by * (0.6 * hr + 11 * j) + bx * sd; stamp(FL[Math.floor(tt * 14 + j) % 3], D, px, py, j < 3 ? 3 : 2, 1 - 0.11 * j, mA - Math.PI / 2); }
      disc(mx, cy, hr + 12, D[2], 1, 0.3); disc(mx, cy, hr + 2, D[0], 1); disc(mx, cy, hr, D[1], 1); disc(mx - bx * 0.18 * hr, cy - by * 0.18 * hr, 0.78 * hr, D[2], 1); disc(mx - bx * 0.35 * hr, cy - by * 0.35 * hr, 0.5 * hr, D[3], 1); disc(mx - bx * 0.5 * hr, cy - by * 0.5 * hr, 0.24 * hr, D[4], 1);
      for (let q = 0; q < 6; q++) { const an = mA + Math.PI + (q - 2.5) * 0.35, d = hr + 4 + 4 * hsh(q, 4); rect(mx + Math.cos(an) * d, cy + Math.sin(an) * d, q % 2 ? 2 : 4, q % 2 ? 2 : 4, q % 2 ? D[4] : D[3]); }
    }
    if (T < 0.46) {
      const f = T < 0.34 ? 1 : 1 - (T - 0.34) / 0.12;
      for (let r = 0; r < 3; r++) { const rad = (0.5 * bh + 12 * r) * (0.35 + 0.65 * out3(T / 0.34)), cy = y0 - 0.55 * bh + 4 * r, spin = (r % 2 ? -5 : 5) * tt;
        for (let q = 0; q < 22; q++) { if (q % 8 >= 6) continue; const an = q / 22 * TAU + spin, px = x0 + Math.cos(an) * rad, py = cy + Math.sin(an) * rad * 0.42; rect(px + 1, py + 1, 4, 4, Y[0], f); rect(px, py, 4, 4, Y[2], f); rect(px, py, 2, 2, q % 3 ? Y[3] : Y[4], f); } }
    }
    if (T < 0.59) {
      const u = clamp(T / 0.59), fade = T < 0.34 ? 1 : 1 - (T - 0.34) / 0.25, w0 = 30 * (1 - 0.35 * u), top = y0 - 480, ev = n => Math.max(2, Math.round(n / 2) * 2);
      [[1, D[1], 0.45], [0.66, D[2], 0.6], [0.4, D[3], 0.8], [0.16, D[4], 1]].forEach(([k, c, a]) => { g.globalAlpha = a * fade; g.fillStyle = c; const w = ev(w0 * k); g.fillRect(Math.round(x0 - w / 2), top, w, 472); });
      for (let y = y0 - 8; y > top; y -= 4) { const s = Math.sin(0.08 * y + 16 * tt) * 0.6 * w0; rect(x0 + s, y, 4, 4, Y[3], fade); rect(x0 - s, y, 4, 4, D[4], fade); }
    }
    if (T < 0.64) {
      const u = Math.min(1, T / AS.UP), zt = 300 * u * u, fade = T < 0.34 ? 1 : 1 - (T - 0.34) / 0.3;
      for (let y = y0 - 6; y > y0 - zt; y -= 4) { const f = (y0 - y) / Math.max(1, zt), w = 4 + 14 * f, jx = (hsh(Math.floor(y / 4), Math.floor(tt * 30)) - 0.5) * 3; rect(x0 + jx, y, Math.round(w + 4), 4, D[1], 0.55 * fade); rect(x0 + jx, y, Math.round(0.6 * w), 4, D[3], 0.8 * fade); rect(x0 + jx, y, 2, 4, D[4], fade); }
    }
    if (T >= AS.UP && T < 0.62) stamp(MAPS.star, D, tx + side * AS.SIDE, ty - 300 + 20 * ((T - AS.UP) / 0.28), 3, 0.6 + 0.4 * Math.sin(30 * tt));
    if (T >= T_IMP) {
      const v = T - T_IMP;
      [[0.09, Y[0], Y[2]], [0.18, D[0], D[4]]].forEach(([dl, o, i]) => { const vv = v - dl; if (vv < 0 || vv > 0.5) return; const r = 12 + 1.3 * R * out3(vv / 0.5); ring(tx, ty, r, o, 4, 0.62, 1 - vv / 0.5); ring(tx, ty, r, i, 3, 0.62, 1 - vv / 0.5); });
      if (v < 0.35) { const u = v / 0.35, hgt = 300 * (1 - 0.4 * u); for (let y = ty; y > ty - hgt; y -= 4) { const f = (ty - y) / hgt, hk = cfg.beamHold ? (u < 0.7 ? 1 : (1 - u) / 0.3) : (1 - u), w = Math.round((46 - 24 * f) * (cfg.beamW || 1) * hk / 2) * 2; if (w < 2) continue; rect(tx, y, w + 6, 4, D[2], Math.min(1, 0.5 * (cfg.beamA || 1)) * hk); if (cfg.coreK !== 0) rect(tx, y, Math.max(2, Math.round(0.5 * w / 2) * 2), 4, D[4], 0.9 * (1 - u) * (cfg.coreK === undefined ? 1 : cfg.coreK)); } }
      if (v < 0.7) { const ph = v / 0.7; for (let q = 0; q < 9; q++) { const an = q / 9 * TAU; stamp(FL[Math.floor(tt * 12 + q) % 3], D, tx + Math.cos(an) * 0.55 * R, ty + Math.sin(an) * 0.55 * R * 0.62 - 10 - 14 * ph, ph < 0.4 ? 2 : 1, 1 - ph); } }
      for (let i = 0; i < 8; i++) { if (v > 0.7) break; const sp = 80 + 120 * hsh(i, 20), an = hsh(i, 21) * TAU; stamp(MAPS.rock, U, tx + Math.cos(an) * sp * v, ty + Math.sin(an) * sp * 0.7 * v - 30 * v + 210 * v * v, 2, Math.min(1, 1.6 * (0.7 - v) / 0.7), v * 12 * (hsh(i, 22) - 0.5)); }
      for (let i = 0; i < 18; i++) { const life = 0.4 + 0.3 * hsh(i, 30); if (v > life) continue; const s = i < 5 ? 4 : 2; rect(tx + (hsh(i, 33) - 0.5) * 20 + (hsh(i, 31) - 0.5) * 200 * v, ty - 20 * hsh(i, 34) + (-30 - 100 * hsh(i, 32)) * v, s, s, i < 12 ? D[4] : Y[3], Math.floor((1 - v / life) * 4) / 4); }
    }
    if (T < 0.34) for (let i = 0; i < 17; i++) { const t0 = i / 17 * 0.34, a = T - t0; if (a < 0 || a > 0.35) continue; const s = hsh(i, 40) < 0.3 ? 4 : 2; rect(x0 + (hsh(i, 41) - 0.5) * 24 + (hsh(i, 42) - 0.5) * 40 * a, y0 - 300 * (t0 / 0.34) ** 2 + 30 * hsh(i, 43) + (60 + 100 * hsh(i, 44)) * a, s, s, i % 2 ? D[3] : D[4], 1 - a / 0.35); }
    g.restore(); g.globalAlpha = 1;
  }
  const api = { drawFrame, PAL, T_IMP: T_IMP0 };
  if (typeof module !== 'undefined') module.exports = api; else window.Recipe384 = api;
})();
