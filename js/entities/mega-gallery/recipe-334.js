/* Mega 334 sound-wave effect, procedural recipe (own implementation from reports/mega-craft-mf334-20261115/RECIPE.md).
 * World units relative to the caster feet; caller applies camera scale. Deterministic. T = seconds since cast. cfg: { N, R, bodyH, pr } */
(() => {
  'use strict';
  const SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const ALT = ['#173a70', '#3a7cd4', '#7ccaff', '#c8ecff', '#ffffff'], CLD = ['#3e4e78', '#9aaed6', '#dfe8f8', '#f6f9ff', '#ffffff'], NOTE = ['#6a2050', '#b04a8a', '#ff8acb', '#ffc4e6', '#ffffff'];
  const M = {
    note: ['.........', '....oooo.', '....owloo', '....owolo', '....olomo', '....olmoo', '....oloo.', '....olo..', '.oooolo..', 'oowmmlo..', 'owwmmlo..', 'ommmmmo..', 'oodddoo..', '.ooooo...'],
    note2: ['....ooooooooo', '....owwwwwwwo', '....olllllllo', '....owooooowo', '....olo...olo', '....olo...olo', '....olo...olo', '....olo...olo', '.oooolooooolo', 'oowmmloowmmlo', 'owwmmlowwmmlo', 'ommmmmommmmmo', 'oodddooodddoo', '.ooooo.ooooo.'],
    plume: ['...ooo...', '...olo...', '.ooolooo.', '.owllmdo.', '.owllmdo.', 'oowllmdoo', 'owwllmddo', 'owwllmddo', 'oowllmdoo', '.owllmdo.', '.oollmoo.', '..oomoo..', '...odo...'],
    cloud: ['......oooo......', '.....owwwlo.....', '...oowwllllooo..', '..owwllllmmwllo.', '.owllllmmmllllo.', '.ollmmlllmllmmo.', '.ommmmlmmmmmmmo.', '..omddmmmdmmddo.', '...ooooooooooo..'],
    cloudS: ['.....ooo..', '..ooowwlo.', '.owwwlllo.', 'owllmlmmlo', 'olmmmmmmmo', '.ommdmmmdo', '..ooooooo.'],
    puff: ['..oooo..', '.ommmmo.', 'ommllmmo', 'omlllmmo', 'ommllmdo', '.odmmddo', '..oooo..'], twinkle: ['..w..', '..l..', 'wlwlw', '..l..', '..w..']
  };
  const TAU = Math.PI * 2, GAP = 0.22, CH = 0.22, WT = 0.5, SQ = 0.62;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  function stamp(g, rows, pal, x, y, s, a = 1, rot = 0) { const w = rows[0].length, h = rows.length, a0 = g.globalAlpha; g.globalAlpha = a0 * a; g.save(); g.translate(Math.round(x), Math.round(y)); if (rot) g.rotate(rot); const x0 = -Math.round(w * s / 2), y0 = -Math.round(h * s / 2); rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = pal[c]; g.fillRect(x0 + i * s, y0 + j * s, s, s); } }); g.restore(); g.globalAlpha = a0; }
  function ring(g, x, y, r, col, s, k, dash, rot) { if (r < 2) return; const n = Math.max(16, Math.round(TAU * r * (1 + k) / 2 / (0.8 * s))); g.fillStyle = col; for (let i = 0; i < n; i++) { if (dash && i % dash === 0) continue; const a = i / n * TAU + (rot || 0); g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * k - s / 2), s, s); } }
  function arc(g, x, y, r, a0, a1, col, s) { const n = Math.max(4, Math.round(Math.abs(a1 - a0) * r / 3)); g.fillStyle = col; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r - s / 2), s, s); } }
  function disc(g, x, y, r, col) { r = Math.round(r); g.fillStyle = col; for (let dy = -r; dy < r; dy += 2) { const w = Math.round(Math.sqrt(Math.max(0, r * r - (dy + 1) * (dy + 1)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, 2 * w, 2); } }
  function drawFrame(g, T, cfg) {
    const N = cfg.N, R = cfg.R, bodyH = cfg.bodyH, pr = cfg.pr, r0 = pr + 6, cy = -bodyH * 0.5, hy = -bodyH * 0.72, dirC = cfg.dir || 1;
    const life = CH + N * GAP + 0.7, f = Math.min(1, T / 0.1) * (1 - clamp((T - 1.7 - (N - 5) * GAP) / 0.25));
    const waves = []; for (let w = 0; w < N; w++) { const t = T - CH - w * GAP; if (t >= 0 && t <= WT + 0.01) waves.push({ w, t }); }
    // ground pass
    for (const W of waves) { const u = W.t / WT, r = r0 + (R - r0) * Math.min(1, u), fg = 1 - u * u; g.globalAlpha = 0.3 * fg; ring(g, 0, 0, r, ALT[1], 4, SQ, 0); g.globalAlpha = 0.45 * fg; ring(g, 0, 0, Math.max(2, r - 6), ALT[3], 2, SQ, 4); g.globalAlpha = 1; }
    // charge actor (wings, smoke, glow, mouth arcs)
    if (T < life && f > 0) {
      for (let k = 0; k < 7; k++) { const te = k * 0.22 / 7, age = T - te; if (age < 0 || age > 0.3) continue; const s = hash(k, 1) < 0.5 ? -1 : 1, rr = 26 + 14 * hash(k, 2), u = age / 0.3, x = s * rr - s * rr * 3 * (1 - Math.pow(0.15, age)) / 1.9, y = cy + (hash(k, 3) * 16 - 10) + (hash(k, 4) - 0.5) * 16 * age; g.globalAlpha = 0.75 * Math.min(1, 8 * u) * (1 - u); stamp(g, M.puff, CLD, x, y, u > 0.55 ? 3 : u > 0.25 ? 2 : 1); g.globalAlpha = 1; }
      const open = 1 - Math.pow(1 - clamp(T / CH), 3);
      for (const s of [-1, 1]) { g.globalAlpha = 0.95 * f; stamp(g, M.cloud, CLD, s * (pr + 8 + 8 * open), cy + 2 + 2 * Math.sin(T * 6 + s), 2); stamp(g, M.cloudS, CLD, s * (pr + 20 + 12 * open), cy - 8 + 2 * Math.sin(T * 5 + 2 * s), 2); }
      if (T < CH) { const u = T / CH; g.globalAlpha = f * u; disc(g, 0, cy - 2, 6 + 6 * u, ALT[3]); stamp(g, M.twinkle, CLD, 0, cy - 2, 2); }
      const tw = T - CH; if (tw >= 0 && Math.floor(tw / GAP) < N) { const ph = (tw / GAP) % 1; for (const s of [-1, 1]) for (let j = 0; j < 3; j++) { const rr = 8 + 6 * j + 10 * ph; g.globalAlpha = f * (1 - ph) * (1 - 0.2 * j); const cx = s * 0.4 * pr, a0 = s > 0 ? -0.75 : Math.PI - 0.75, a1 = s > 0 ? 0.75 : Math.PI + 0.75; arc(g, cx, hy, rr, a0, a1, ALT[0], 4); arc(g, cx, hy, rr, a0, a1, j === 0 ? '#ffffff' : ALT[3], 2); } }
      g.globalAlpha = 1;
    }
    // air rings and notes
    for (const W of waves) {
      const u = W.t / WT, r = r0 + (R - r0) * Math.min(1, u), fa = u < 0.75 ? 1 : clamp((1 - u) / 0.25), y = -18 * (0.4 + 0.6 * Math.min(1, 3 * u)), rot = dirC * (W.w % 2 ? -1 : 1) * 0 + dirC * u * 0.6;
      const rg = (a, rr, col, s, dash, ro, yy) => { g.globalAlpha = a * fa; ring(g, 0, yy === undefined ? y : yy, rr, col, s, SQ, dash, ro); };
      rg(0.95, r + 2, ALT[0], 6, 5, rot); rg(1, r + 2, ALT[3], 4, 5, rot); rg(1, r + 2, '#ffffff', 2, 5, rot, y - 1); rg(0.85, Math.max(2, r - 8), ALT[0], 5, 3, -rot); rg(0.85, Math.max(2, r - 8), ALT[2], 3, 3, -rot); rg(0.6, Math.max(2, r - 16), CLD[2], 2, 2, 2 * rot);
      g.globalAlpha = fa; const a0 = hash(W.w, 77) * TAU;
      for (let q = 0; q < 6; q++) { const d = a0 + q / 6 * TAU + (hash(W.w, q) - 0.5) * 0.4 + rot, b = hash(W.w, q + 20) * TAU, x = Math.cos(d) * r, yy = y + Math.sin(d) * r * SQ; stamp(g, q % 3 === 0 ? M.note2 : M.note, NOTE, x, yy - 6 - 4 * Math.abs(Math.sin(T * 10 + b)), 2); stamp(g, M.cloudS, CLD, Math.cos(d + 0.5) * r, y + Math.sin(d + 0.5) * r * SQ, 1); }
      g.globalAlpha = 1;
    }
    // flying particles, every 0.03 s while wave t < 0.425
    for (const W of waves.concat([])) { }
    for (let w = 0; w < N; w++) for (let k = 0; k * 0.06 < 0.425; k++) {
      const te = CH + w * GAP + k * 0.06, age = T - te; if (age < 0) continue; const life2 = 0.35 + 0.2 * hash(w * 50 + k, 5); if (age > life2) continue;
      const rr = r0 + (R - r0) * (k * 0.06 / WT), d = hash(w * 50 + k, 1) * TAU, plume = hash(w * 50 + k, 2) < 0.6, v = 60 + 50 * hash(w * 50 + k, 3);
      const x = Math.cos(d) * rr + Math.cos(d) * v * age, y = Math.sin(d) * rr * SQ - 18 + (Math.sin(d) * 40 - 20 - 30 * hash(w * 50 + k, 4)) * age + 60 * age * age / 2;
      g.globalAlpha = Math.min(1, 1.6 * (life2 - age) / life2); stamp(g, plume ? M.plume : M.note, plume ? CLD : NOTE, x, y, 2, 1, d + Math.PI / 2 + (hash(w * 50 + k, 6) - 0.5) * 8 * age); g.globalAlpha = 1;
    }
  }
  window.Recipe334 = { drawFrame };
})();
