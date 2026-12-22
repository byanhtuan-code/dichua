/* Mega 319 torpedo-bite recipe (own implementation; decoded values are recorded in the internal report RECIPE-craft.md).
 * World units relative to the caster's feet at (0,0); the caller applies the camera scale. Deterministic: random values come from a seeded generator.
 * Only the layers the reference preview scene shows are built: ground wake / shadow / puddle / rings, bite jaws, drops, bubbles, puffs and sparks.
 * The torpedo body and the splash crown belong to the middle draw layer, which that scene never draws, so they are left out on purpose.
 * Timeline (s from the cast): torpedo i is created at 0.2 i, charges 0.12 s, then flies a straight run (speed 330 -> 720 px/s) at one of the N nearest foes,
 * bites every foe it crosses (width 12 + foe radius), stops 70 px past its target (run clamped to 150..270) and splashes there. */
(() => {
  'use strict';
  const WAT = ['#05173a', '#14509e', '#2f8fec', '#9cd8ff', '#ffffff'], FOAM = ['#2a5a8a', '#86bce4', '#d4eeff', '#f2fbff', '#ffffff'];
  const TEETH = ['#1a1418', '#8a8090', '#d8d4dc', '#f4f2f6', '#ffffff'], SHK = ['#0a0e1c', '#1e2a48', '#33497a', '#6280b8', '#c4d4f0'];
  const AJ = { GAP: 0.2, CH: 0.12, V0: 330, V1: 720, LEN_PAST: 70, L_MIN: 150, L_MAX: 270, W: 12, KB: 100, Z: 10, R: 29.9, TG_R: 250, START: 20 };
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), out3 = u => 1 - Math.pow(1 - clamp(u, 0, 1), 3);
  function rng(seed) { let s = seed >>> 0; return (a, b) => { s = (s * 1664525 + 1013904223) >>> 0; return a + (b - a) * (s / 4294967296); }; }
  const SHADE = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const MAPS = { dropS: ['.o.', 'olo', 'omo', '.o.'], h5Drop: ['.o.', 'olo', 'owo', 'olo', '.o.'], drop: ['oo', 'ol', 'oo'], puff: ['..oooo..', '.ommmmo.', 'ommllmmo', 'omlllmmo', 'ommllmdo', '.odmmddo', '..oooo..'] };
  const cache = new Map(), DISCS = new Map();
  function pm(g, name, P, x, y, s = 2, rot = 0, alpha = 1) {
    const key = name + P[0] + P[2] + P[3]; let c = cache.get(key);
    if (!c) { const m = MAPS[name], h = m.length, w = Math.max(...m.map(r => r.length)); c = document.createElement('canvas'); c.width = w; c.height = h; const q = c.getContext('2d');
      m.forEach((row, j) => [...row].forEach((ch, i) => { if (SHADE[ch] != null) { q.fillStyle = P[SHADE[ch]]; q.fillRect(i, j, 1, 1); } })); cache.set(key, c); }
    g.save(); g.globalAlpha *= alpha; g.imageSmoothingEnabled = false; g.translate(Math.round(x), Math.round(y)); if (rot) g.rotate(rot); g.drawImage(c, -c.width * s / 2, -c.height * s / 2, c.width * s, c.height * s); g.restore();
  }
  const pxR = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function disc(g, x, y, r, col, sq = 0.62) {
    r = Math.round(r); if (!(r >= 1)) return; const key = r + '|' + sq + '|' + col; let c = DISCS.get(key);
    if (!c) { const ry = Math.max(1, r * sq); c = document.createElement('canvas'); c.width = r * 2; c.height = Math.max(2, Math.ceil(ry) * 2 + 2); const q = c.getContext('2d'); q.fillStyle = col; const mid = c.height / 2;
      for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) q.fillRect(r - w, mid + dy, w * 2, 2); } c.mid = mid; DISCS.set(key, c); }
    g.drawImage(c, Math.round(x) - r, Math.round(y) - c.mid);
  }
  function rg(g, x, y, r, col, s = 3, sq = 0.62, gap = 0) { if (!(r > 1)) return; g.fillStyle = col; const n = Math.max(16, Math.round(TAU * r * (1 + sq) / 2 / (s * 0.8))); for (let i = 0; i < n; i++) { if (gap && i % gap === gap - 1) continue; const a = i / n * TAU; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * sq - s / 2), s, s); } }
  const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, u = l2 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0; return Math.hypot(px - (ax + dx * u), py - (ay + dy * u)); };

  function* steps(o) {
    const r = rng(o.seed || 319), N = o.N, dt = 1 / 60, steps = 150;
    const torps = [], parts = [], bites = [];
    const spark = (x, y, col, vx, vy, life, s) => parts.push({ t: 0, x, y, vx, vy, g: 0, life, s, col });
    const drop = (x, y, name, P, sp, life, g, up = 0) => { const a = r(0, TAU), v = r(sp * 0.4, sp); parts.push({ t: 0, pm: name, P, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - up, g, life, s: 2 }); };
    let launched = 0;
    const launch = (i, tp) => {
      const tL = AJ.GAP * i, dist = Math.hypot(tp[0], tp[1]), an = Math.atan2(tp[1], tp[0]), L = clamp(dist + AJ.LEN_PAST, AJ.L_MIN, AJ.L_MAX), TT = L / ((AJ.V0 + AJ.V1) / 2), tF = tL + AJ.CH;
      const sx = Math.cos(an) * AJ.START, sy = Math.sin(an) * AJ.START - (Math.sin(an) < -0.5 ? 4 : 0), dx = Math.cos(an), dy = Math.sin(an);
      torps.push({ i, tL, tF, TT, tS: tF + TT, an, sx, sy, dx, dy, L, bitten: new Set() });
    };
    const head = (tp, T) => { const u = clamp(T - tp.tF, 0, tp.TT), s = AJ.V0 * u + (AJ.V1 - AJ.V0) * u * u / (2 * tp.TT); return [tp.sx + tp.dx * s, tp.sy + tp.dy * s]; };
    for (let st = 0; st < steps; st++) {
      const T = st * dt, enemies = o.enemies();
      while (launched < N && T + 1e-9 >= AJ.GAP * launched) {
        const near = enemies.filter(enemy => Math.hypot(enemy.x, enemy.y) <= AJ.TG_R)
          .sort((first, second) => Math.hypot(first.x, first.y) - Math.hypot(second.x, second.y));
        // Like the passed Mega 94 retarget: with no foe inside TG_R, run at the nearest live foe instead of skipping the torpedo.
        const pool = near.length ? near : enemies.slice().sort((first, second) => Math.hypot(first.x, first.y) - Math.hypot(second.x, second.y)).slice(0, 1);
        const target = pool[launched % pool.length];
        if (target) launch(launched, [target.x, target.y]);
        launched++;
      }
      for (const tp of torps) {
        if (T >= tp.tL && T < tp.tF && r(0, 1) < dt * 50) { const d = r(0, TAU), rr = r(14, 24); parts.push({ t: 0, pm: 'dropS', P: WAT, x: tp.sx + Math.cos(d) * rr, y: tp.sy + Math.sin(d) * rr * 0.6, vx: -Math.cos(d) * rr * 6, vy: -Math.sin(d) * rr * 4, g: 0, life: 0.12, s: 2 }); }
        if (T >= tp.tF && T < tp.tS) {
          const h = head(tp, T); if (r(0, 1) < dt * 40) parts.push({ t: 0, pm: r(0, 1) < 0.5 ? 'dropS' : 'h5Drop', P: WAT, x: h[0] - tp.dx * 20, y: h[1] - tp.dy * 12 - AJ.Z, vx: r(-30, 30), vy: r(-40, 10), g: 260, life: r(0.3, 0.5), s: r(0, 1) < 0.3 ? 2 : 1 });
          const h0 = head(tp, T - dt);
          enemies.forEach(({ id, x, y, radius }) => { if (tp.bitten.has(id) || segDist(x, y, h0[0], h0[1], h[0], h[1]) > AJ.W + radius) return;
            const p = [x, y];
            tp.bitten.add(id); o.bite(id); bites.push({ t0: T, x: p[0], y: p[1], an: tp.an });
            for (let q = 0; q < 6; q++) spark(p[0], p[1] - 14, q % 2 ? FOAM[2] : '#ffffff', r(-110, 110), -r(20, 110), 0.3, q % 3 ? 1 : 2);
            for (let q = 0; q < 5; q++) drop(p[0], p[1] - 14, 'dropS', WAT, 110, 0.4, 260);
            for (let q = 0; q < 3; q++) drop(p[0], p[1] - 10, 'drop', WAT, 40, 0.35, 260);
          });
        }
        if (!tp.sp && T >= tp.tS) { tp.sp = true; const e = head(tp, tp.tS); tp.ex = e[0]; tp.ey = e[1];
          for (let q = 0; q < 8; q++) drop(e[0], e[1] - 6, 'h5Drop', WAT, 160, r(0.4, 0.6), 420, 60);
          for (let q = 0; q < 4; q++) drop(e[0], e[1] - 6, 'drop', WAT, 160, r(0.4, 0.6), 420, 60);
          for (let q = 0; q < 6; q++) { const a = r(0, TAU); parts.push({ t: 0, pm: 'puff', P: FOAM, x: e[0] + Math.cos(a) * 8, y: e[1] + Math.sin(a) * 4, vx: Math.cos(a) * 30, vy: Math.sin(a) * 14 - 10, g: 0, life: r(0.4, 0.55), s: 1, grow: true }); }
          for (let q = 0; q < 8; q++) spark(e[0], e[1] - 6, q % 2 ? FOAM[2] : '#ffffff', r(-120, 120), -r(20, 110), 0.3, q % 3 ? 1 : 2);
        }
      }
      yield { frames: [{ T, parts, bites }], torps, head };
      for (const q of parts) { q.t += dt; q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt; }
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i].t >= parts[i].life) parts.splice(i, 1);
    }
  }

  function jaw(g, x, y, gap, a) {
    // own jaw shapes: 42 px wide upper and lower jaw (navy, 2 px rows) with a tooth row; opens by `gap` px
    g.save(); g.globalAlpha *= a;
    if (gap > 4) disc(g, x, y, 16, '#2a0612', 0.62);
    for (const up of [false, true]) {
      const dir = up ? -1 : 1, base = y + dir * gap / 2, hgt = up ? 12 : 10;
      for (let j = 0; j < hgt; j += 2) { const w = Math.round(42 - j * 1.6); g.fillStyle = j === hgt - 2 ? SHK[0] : j > hgt - 6 ? SHK[1] : SHK[2]; g.fillRect(Math.round(x - w / 2), Math.round(base + dir * j - (up ? 2 : 0)), w, 2); }
      g.fillStyle = TEETH[3]; for (let k = -18; k <= 18; k += 6) g.fillRect(Math.round(x + k - 1), Math.round(up ? base : base - 2), 3, 2);
    }
    g.restore();
  }

  function drawFrame(g, sim, n) {
    if (n >= sim.frames.length) return;
    const F = sim.frames[n], t = F.T;
    // ground layer: charge disc, wake V + wake discs, flight shadow, puddle, foam glints, splash rings
    for (const tp of sim.torps) {
      if (t >= tp.tL && t < tp.tF) { const u = (t - tp.tL) / AJ.CH; g.globalAlpha = 0.25 * u; disc(g, tp.sx, tp.sy + 2, 10 + 8 * u, WAT[1]); g.globalAlpha = 1; }
      if (t >= tp.tF) {
        const tt = Math.min(t, tp.tS + 0.1);
        for (let k = 0; k < 14; k++) { const tk = tt - k * 0.016 * 3; if (tk < tp.tF || tk > tp.tS) continue; const age = tt - tk; if (age > 0.3) continue; const h = sim.head(tp, tk), fade = 1 - age / 0.3, sp = 4 + 60 * age, nx = -tp.dy, ny = tp.dx;
          g.globalAlpha = 0.85 * fade; for (const sd of [-1, 1]) pxR(g, h[0] + nx * sp * sd, h[1] + ny * sp * sd * 0.62, 3, FOAM[2]);
          if (k % 2 === 0) for (const sd of [-1, 1]) pxR(g, h[0] + nx * sp * 0.5 * sd, h[1] + ny * sp * 0.5 * sd * 0.62, 2, '#ffffff');
          g.globalAlpha = 0.3 * fade; disc(g, h[0], h[1], 6, WAT[1], 0.5); }
        g.globalAlpha = 1;
        if (t < tp.tS) { const h = sim.head(tp, t); g.globalAlpha = 0.35; disc(g, h[0], h[1] + 2, 12, '#000000', 0.45); g.globalAlpha = 1; }
      }
      if (t >= tp.tS) {
        const v = t - tp.tS, R = AJ.R, ex = tp.ex, ey = tp.ey;
        if (v < 1) { const al = v < 0.5 ? 1 : 1 - (v - 0.5) / 0.5; g.globalAlpha = 0.45 * al; disc(g, ex, ey, R * 0.9, WAT[1]); g.globalAlpha = 0.35 * al; disc(g, ex - 3, ey - 1, R * 0.6, WAT[2]);
          g.globalAlpha = 0.8 * al; for (let q = 0; q < 10; q++) if ((q + Math.floor(t * 6)) % 2) { const a = q / 10 * TAU; pxR(g, ex + Math.cos(a) * R * 0.7, ey + Math.sin(a) * R * 0.45, 2, FOAM[3]); } g.globalAlpha = 1; }
        if (v < 0.4) { const u = v / 0.4; g.globalAlpha = 1 - u; rg(g, ex, ey, 6 + 1.25 * R * out3(u), WAT[0], 4); rg(g, ex, ey, 6 + 1.25 * R * out3(u), FOAM[3], 3); rg(g, ex, ey, Math.max(2, 2 + 1.25 * R * out3(u)), WAT[2], 2);
          if (v > 0.1) { const u2 = (v - 0.1) / 0.3; g.globalAlpha = 1 - u2; rg(g, ex, ey, 4 + 0.8 * R * out3(u2), FOAM[2], 2, 0.62, 3); } g.globalAlpha = 1; }
      }
    }
    // air layer: puffs, bite jaws, particles, sparks
    for (const q of F.parts) if (q.pm === 'puff') { g.save(); g.globalAlpha = Math.min(1, (q.life - q.t) / q.life * 1.6) * 0.8; pm(g, 'puff', FOAM, q.x, q.y, 1 + 2 * (q.t / q.life)); g.restore(); }
    for (const b of F.bites) { const v = t - b.t0; if (v > 0.26) continue; const a = v < 0.16 ? 1 : 1 - (v - 0.16) / 0.1, gap = v < 0.06 ? 24 - 22 * v / 0.06 : v < 0.16 ? 2 : 2 + (v - 0.16) * 60;
      jaw(g, b.x, b.y - 14, gap, a); if (v >= 0.05 && v < 0.15) { g.globalAlpha = 0.9; disc(g, b.x, b.y - 14, 12, FOAM[3]); disc(g, b.x, b.y - 14, 6, '#ffffff'); g.globalAlpha = 1; } }
    for (const q of F.parts) { if (q.pm === 'puff') continue; g.save(); g.globalAlpha = Math.min(1, (q.life - q.t) / q.life * 1.6); if (q.pm) pm(g, q.pm, q.P, q.x, q.y, q.s); else pxR(g, q.x, q.y, q.s * 2, q.col); g.restore(); }
    g.globalAlpha = 1;
  }
  G.Mega319Recipe = Object.freeze({ steps, drawFrame });
})();
