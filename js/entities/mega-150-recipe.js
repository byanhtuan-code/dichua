/* Mega 150 force-field wave, procedural recipe (own implementation; the decoded values are recorded in the internal report RECIPE.md).
 * World units relative to the caster's feet at (0,0); the caller applies the camera scale. Deterministic: random values come from a seeded generator.
 * Timeline (s from the cast): the caster glows and energy gathers 0..0.14, the field grows 0.14..0.64 (ease-out cubic) to radius R on an ellipse (y x 0.8) and fades over 0.32 s;
 * every foe the edge touches is lifted for 0.6 s (pink aura, landing mark), then bursts (core, rays, sparks, ring) and hurts its neighbours. Ground points are captured at live contact. */
(() => {
  'use strict';
  const PSI = ['#2b0b52', '#6a2fc4', '#d95cf0', '#ffa6f0', '#ffffff'], PSI2 = ['#2b0b52', '#4a1f9a', '#9b4dff', '#d6b0ff', '#ffffff'], PSIL = ['#b04ae0', '#f08aff', '#ffd0f8', '#ffffff', '#ffffff'];
  const PW = { T0: 0.14, TE: 0.5, FADE: 0.32, AIR: 0.6, ELL: 0.8, H: 46, DRIFT: 34, MAX: 60 };
  const MAPS = { mgSpark4: ['...o...', '...l...', '..olo..', 'ollwllo', '..olo..', '...l...', '...o...'], mgSpark3: ['.o.', 'owo', '.o.'] };
  const SHADE = { o: 0, d: 1, m: 2, l: 3, w: 4 }, TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease3 = v => 1 - Math.pow(1 - clamp(v, 0, 1), 3);
  function rng(seed) { let s = seed >>> 0; const f = (a, b) => { s = (s * 1664525 + 1013904223) >>> 0; return a + (b - a) * (s / 4294967296); }; f.pick = a => a[Math.floor(f(0, a.length))]; return f; }
  const pxR = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  const blob = (g, x, y, r, col, k = 0.62) => { if (!(r > 0.5)) return; g.fillStyle = col; const ry = Math.max(1, r * k); for (let dy = -ry; dy <= ry; dy += 2) { const w = Math.round(r * Math.sqrt(Math.max(0, 1 - (dy / ry) ** 2))); g.fillRect(Math.round(x - w), Math.round(y + dy), w * 2, 2); } };
  const ring = (g, x, y, r, col, s = 2, sq = 0.62) => { if (!(r > 1)) return; const n = Math.max(10, Math.round(r * 6.2832 / 4)); for (let i = 0; i < n; i++) { const a = i / n * 6.2832; pxR(g, x + Math.cos(a) * r, y + Math.sin(a) * r * sq, s, col); } };
  const arcPx = (g, x, y, r, a0, a1, col, s = 2, sq = 0.62, step = 4) => { const n = Math.max(4, Math.round(Math.abs(a1 - a0) * r / step)); for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pxR(g, x + Math.cos(a) * r, y + Math.sin(a) * r * sq, s, col); } };
  function line(g, x0, y0, x1, y1, col, s = 2, step = 2) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step)); g.fillStyle = col; for (let i = 0; i <= n; i++) { const t = i / n; g.fillRect(Math.round(x0 + (x1 - x0) * t - s / 2), Math.round(y0 + (y1 - y0) * t - s / 2), s, s); } }
  // Lift-and-drop height factor for u in 0..1 of the air time: ease-out rise, a brief hang, then an accelerating slam. 0 at both ends, 1 across the middle.
  function liftCurve(u) {
    if (!(u > 0) || !(u < 1)) return 0;
    if (u < 0.35) return 1 - Math.pow(1 - u / 0.35, 3);
    if (u < 0.75) return 1;
    const k = (u - 0.75) / 0.25; return 1 - k * k * k;
  }
  const cache = new Map();
  function pm(g, name, P, x, y, s = 2, rot = 0, alpha = 1) {
    const key = name + P[0] + P[2] + P[4]; let c = cache.get(key);
    if (!c) { const m = MAPS[name], h = m.length, w = Math.max(...m.map(r => r.length)); c = document.createElement('canvas'); c.width = w; c.height = h; const x2 = c.getContext('2d');
      m.forEach((row, j) => [...row].forEach((ch, i) => { if (SHADE[ch] != null) { x2.fillStyle = P[SHADE[ch]]; x2.fillRect(i, j, 1, 1); } })); cache.set(key, c); }
    g.save(); g.globalAlpha *= alpha; g.imageSmoothingEnabled = false; g.translate(Math.round(x), Math.round(y)); if (rot) g.rotate(rot); g.drawImage(c, -c.width * s / 2, -c.height * s / 2, c.width * s, c.height * s); g.restore();
  }

  function* steps(o) {
    const r = rng(o.seed || 150), R = o.R, Re = Math.round(R * 0.22), dt = 1 / 60, steps = 108, parts = [], lifts = [];
    const hit = new Set(); let lifted = 0;
    const spark = (x, y, n, sp, cols, op = {}) => { for (let i = 0; i < n; i++) { const an = r(0, TAU), v = r(sp * 0.3, sp); parts.push({ t: 0, x, y, vx: Math.cos(an) * v, vy: Math.sin(an) * v * 0.8 - (op.up || 0), g: op.g || 0, life: r(0.18, op.life || 0.4), s: r(0, 1) < 0.3 ? 3 : 2, col: r.pick(cols) }); } };
    const flashes = [];
    for (let st = 0; st < steps; st++) {
      const T = st * dt;
      if (T >= PW.T0 && T <= PW.T0 + PW.TE + dt) {
        const rad = R * ease3((T - PW.T0) / PW.TE);
        o.enemies().forEach(({ id, x, y }) => { if (hit.has(id) || lifted >= PW.MAX) return; const dx = x, dy = y;
          const m = o.margin == null ? 6 : o.margin; if (Math.hypot(dx, dy) > rad + m) return;
          if (dx * dx + (dy / PW.ELL) * (dy / PW.ELL) > (rad + m - 6) * (rad + m - 6)) return;
          hit.add(id); spark(x, y - 10, 6, 120, [PSI[3], PSI[4], PSI2[2], PSI[2]], { life: 0.3 }); flashes.push({ x, y: y - 10, t0: T });
          if (lifted < PW.MAX) { lifted++; lifts.push({ id, x, y, t0: T, ux: dx / (Math.hypot(dx, dy) || 1), uy: dy / (Math.hypot(dx, dy) || 1), boom: false, spin: r(0, TAU) }); } });
      }
      for (const L of lifts) {
        const a = T - L.t0; if (a < PW.AIR) { const { x, y } = L; L.lift = liftCurve(a / PW.AIR) * PW.H;
          if (r(0, 1) < dt * 22) parts.push({ t: 0, pm: 'mgSpark3', P: PSIL, x: x + r(-9, 9), y: y - 10 - L.lift + r(-8, 10), vx: 0, vy: r(-30, -8), g: 0, life: 0.35, s: 2, rot: 0 }); }
        else if (!L.boom) { L.boom = true; L.lift = 0; L.tb = T; const { x, y } = L; o.land(x, y, Re);
          spark(x, y - 8, 14, 230, [PSI[3], PSI[4], PSI2[2], PSI[2], PSI2[3]], { g: 220, up: 30, life: 0.5 });
          for (let i = 0; i < 4; i++) { const an = r(0, TAU); parts.push({ t: 0, pm: 'mgSpark3', P: PSIL, x, y: y - 8, vx: Math.cos(an) * r(40, 90), vy: Math.sin(an) * r(40, 80) - 40, g: 200, life: 0.5, s: 2, rot: 0 }); } }
      }
      yield { T, parts, lifts, flashes };
      for (const q of parts) { q.t += dt; q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt; }
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i].t >= parts[i].life) parts.splice(i, 1);
    }
  }

  function drawFrame(g, sim, n) {
    if (n >= sim.frames.length) return;
    const F = sim.frames[n], T = F.T, R = sim.cfg.R, Re = sim.cfg.Re, t = T, cy = -12, ELL = PW.ELL;
    // ground layer: field fill, noise, trailing waves (dg)
    if (T >= PW.T0) {
      const rad = R * ease3((T - PW.T0) / PW.TE), fade = T > PW.T0 + PW.TE ? clamp(1 - (T - PW.T0 - PW.TE) / PW.FADE, 0, 1) : 1;
      if (rad >= 3 && fade > 0) {
        g.globalAlpha = 0.15 * fade; blob(g, 0, 0, rad, PSI[3], ELL); g.globalAlpha = 0.12 * fade; blob(g, 0, 0, rad * 0.8, PSI[2], ELL); g.globalAlpha = 0.1 * fade; blob(g, 0, 0, rad * 0.5, PSI2[2], ELL);
        const f = Math.floor(t * 18), nn = Math.min(150, Math.round(rad * 0.8));
        for (let i = 0; i < nn; i++) {
          const h1 = Math.sin(f * 12.9898 + i * 78.233) * 43758.5453, h2 = Math.sin(f * 4.1414 + i * 12.9898) * 24634.6345, u1 = h1 - Math.floor(h1), u2 = h2 - Math.floor(h2), rr = rad * Math.sqrt(u1) * 0.97, an = u2 * TAU;
          g.globalAlpha = (0.25 + 0.4 * u1) * fade; pxR(g, Math.cos(an) * rr, Math.sin(an) * rr * ELL, i % 5 ? 2 : 4, i % 3 ? PSI[3] : (i % 2 ? PSI2[3] : PSI[4]));
        }
        g.globalAlpha = 0.3 * fade; ring(g, 0, 0, rad * 0.84, PSI[2], 2, ELL); ring(g, 0, 0, rad * 0.66, PSI2[2], 2, ELL); g.globalAlpha = 0.18 * fade; ring(g, 0, 0, rad * 0.48, PSI[3], 2, ELL);
        g.globalAlpha = 1;
      }
    }
    // landing marks and craters of the lifted foes (dg of lift)
    for (const L of F.lifts) {
      const a = T - L.t0, x = L.x, y = L.y; if (x === undefined) continue;
      if (a < PW.AIR) { const u = a / PW.AIR, nn = Math.max(10, Math.round(Re * 0.5)); g.globalAlpha = 0.18 + 0.4 * u; blob(g, x, y, Re * (0.4 + 0.2 * u), PSI[1], 0.62); g.globalAlpha = 0.35 + 0.4 * u;
        for (let j = 0; j < nn; j++) if ((j + Math.floor(a * 14)) % 2) { const an = j / nn * TAU; pxR(g, x + Math.cos(an) * Re, y + Math.sin(an) * Re * 0.62, 2, j % 4 ? PSI[3] : PSI[4]); } g.globalAlpha = 1; continue; }
      const v = a - PW.AIR, fd = clamp(1 - v / 0.4, 0, 1);
      g.globalAlpha = 0.3 * fd; blob(g, x, y, Re * (0.7 + 0.3 * ease3(v / 0.2)), PSI[2], 0.62); g.globalAlpha = 0.45 * fd; blob(g, x, y, Re * 0.55 * ease3(v / 0.15), PSI[3], 0.62);
      if (v < 0.3) { const rr = 4 + Re * 1.15 * ease3(v / 0.22), al = 1 - v / 0.3; g.globalAlpha = al; ring(g, x, y, rr + 1, PSI[0], 6, 0.62); ring(g, x, y, rr, PSI[2], 4, 0.62); ring(g, x, y - 1, Math.max(1, rr - 2), PSI[3], 2, 0.62); }
      g.globalAlpha = 1;
    }
    // caster glow and gathering energy (da)
    if (T < PW.T0 + 0.2) {
      const u0 = T / PW.T0, k0 = T < PW.T0 ? u0 : 1 - (T - PW.T0) / 0.2;
      g.globalAlpha = 0.28 * k0; blob(g, 0, cy, 16 + 22 * (T / (PW.T0 + 0.2)), PSI[2], 1); g.globalAlpha = 0.22 * k0; blob(g, 0, cy, 10 + 12 * (T / (PW.T0 + 0.2)), PSI[4], 1); g.globalAlpha = 1;
      if (T < PW.T0) for (let i = 0; i < 10; i++) { const an = i / 10 * TAU + 0.7 * i, d = 56 * (1 - u0) + 4, c = i % 2 ? PSI[3] : PSI2[3]; pxR(g, Math.cos(an) * d, cy + Math.sin(an) * d * 0.8, 2 + (i % 3 === 0 ? 2 : 0), c); }
    }
    // the edge (da)
    if (T >= PW.T0) {
      const k1 = clamp((T - PW.T0) / PW.TE, 0, 1), fade = T > PW.T0 + PW.TE ? clamp(1 - (T - PW.T0 - PW.TE) / PW.FADE, 0, 1) : 1, rad = R * ease3(k1);
      if (rad >= 3 && fade > 0) {
        const w = Math.round(10 - 4 * k1), sq = ELL; g.globalAlpha = fade;
        ring(g, 0, 0, rad + 2, PSI[0], w + 4, sq); ring(g, 0, 0, rad, PSI[1], w + 1, sq);
        const nn = Math.max(16, Math.round(rad * TAU / 3.5)), seg = 12;
        for (let i = 0; i < nn; i++) { const an = i / nn * TAU, c = Math.floor(an / TAU * seg + t * 4) % 2 ? PSI[3] : PSI2[2]; pxR(g, Math.cos(an) * (rad - 1), Math.sin(an) * (rad - 1) * sq, w - 2, c); }
        ring(g, 0, 0, rad - w * 0.5 + 1, PSI[4], 2, sq);
        arcPx(g, 0, 0, rad - w - 3, Math.PI * 1.08, Math.PI * 1.4, PSI[4], 3, sq, 3); arcPx(g, 0, 0, rad - w - 9, Math.PI * 1.12, Math.PI * 1.27, PSI[3], 2, sq, 3); arcPx(g, 0, 0, rad - w - 3, 0.1 * Math.PI, 0.28 * Math.PI, PSI2[3], 2, sq, 3);
        const f = Math.floor(t * 20);
        for (let i = 0; i < 9; i++) {
          const h = Math.sin(f * 7.7 + i * 31.7) * 9999, u = h - Math.floor(h), an = u * TAU, x0 = Math.cos(an) * rad, y0 = Math.sin(an) * rad * sq, o = (i % 2 ? 1 : -1) * (6 + 10 * u);
          const bx = x0 + Math.cos(an) * o * 0.6 + Math.sin(an) * 7, by = y0 + Math.sin(an) * o * 0.5 - Math.cos(an) * 5; line(g, x0, y0, bx, by, PSI[4], 2, 2); pxR(g, bx, by, 4, PSI[3]);
        }
        g.globalAlpha = 1;
      }
    }
    // lifted foes: aura while flying, burst at landing (da of lift)
    for (const L of F.lifts) {
      const a = T - L.t0, x = L.x; if (x === undefined) continue;
      if (a < PW.AIR) { const c = L.y - 10 - L.lift, rr = 20 * 0.55 + 4;
        g.globalAlpha = 0.2 + 0.1 * Math.sin(t * 20); blob(g, x, c, rr, PSI[2], 1); g.globalAlpha = 0.85;
        for (let i = 0; i < 6; i++) { const an = t * 7 + i / 6 * TAU; pxR(g, x + Math.cos(an) * (rr + 2), c + Math.sin(an) * (rr + 2) * 0.7, i % 2 ? 3 : 2, i % 2 ? PSI[4] : PSI[3]); }
        ring(g, x, c, rr, PSI[3], 2, 1); g.globalAlpha = 1; continue; }
      const v = a - PW.AIR, y = L.y - 8, f = clamp(1 - v / 0.42, 0, 1);
      if (v < 0.24) { const q = 1 - v / 0.24, r0 = (sim.cfg.core || 1) * Re * 0.62 * (0.35 + 0.65 * ease3(v / 0.1)) * (0.5 + 0.5 * q);
        g.globalAlpha = 0.9 * q; blob(g, x, y, r0 + 3, PSI[1], 1); blob(g, x, y, r0, PSI[2], 1); g.globalAlpha = q * (sim.cfg.lite == null ? 1 : sim.cfg.lite); blob(g, x - 1, y - 1, r0 * 0.74, PSI[3], 1); blob(g, x - 1, y - 2, r0 * 0.38, PSI[4], 1); }
      g.globalAlpha = f;
      for (let i = 0; i < 8; i++) { const an = i / 8 * TAU + 0.3, r1 = Re * 0.35 * ease3(v / 0.16), r2 = Re * (0.5 + 0.6 * ease3(v / 0.3)); line(g, x + Math.cos(an) * r1, y + Math.sin(an) * r1 * 0.85, x + Math.cos(an) * r2, y + Math.sin(an) * r2 * 0.85, i % 2 ? PSI[3] : PSI[4], i % 2 ? 2 : 3, 2); }
      if (v < 0.3) pm(g, 'mgSpark4', PSIL, x, y, 4, v * 4, 1 - v / 0.3);
      g.globalAlpha = 1;
    }
    for (const q of F.flashes) { const u = (T - q.t0) / 0.22; if (u < 0 || u >= 1) continue; g.globalAlpha = 1 - u * u; pm(g, 'mgSpark4', PSIL, q.x, q.y, Math.max(1, Math.round(2 * (1.2 - u * 0.6))), u * 0.8); }
    for (const q of F.parts) { g.save(); g.globalAlpha = Math.min(1, (q.life - q.t) / q.life * 1.6); if (q.pm) pm(g, q.pm, q.P, q.x, q.y, q.s, q.rot); else pxR(g, q.x, q.y, q.s, q.col); g.restore(); }
    g.globalAlpha = 1;
  }
  G.Mega150Recipe = Object.freeze({ steps, drawFrame, liftCurve, AIR: PW.AIR, H: PW.H });
})();
