/* Mega 94 gameplay recipe: copied from tools/mega-94-reference/recipe.js; geometry, palette and particle code unchanged.
 * The incremental iterator supplies live targets; simulate() retains the deterministic baked-reference path.
 * Mega 94 shadow-ball effect, procedural recipe (own implementation; the recipe source is recorded in the internal report).
 * World units relative to the caster's feet; the caller applies the camera scale. Deterministic: random values come from a seeded generator.
 * Timeline (s): charge 0..0.22 in front of the caster, ball flies and grows from 0.22, bursts on arrival (or at 0.22 + 2.6),
 * burst: rings 0.5 s, flash 0.14 s, bolts 0.3 s, eight small balls radiating for 0.55 s, smoke up to 0.9 s. */
(() => {
  'use strict';
  const SHD = ['#05020c', '#2e0e52', '#6a2aa8', '#b06aff', '#f0d8ff'];
  const ELE = ['#240a44', '#7a2ad0', '#c58aff', '#ead2ff', '#ffffff'];
  const SHADE = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const PUFF = ['..oooo..', '.ommmmo.', 'ommllmmo', 'omlllmmo', 'ommllmdo', '.odmmddo', '..oooo..'];
  const TWINKLE = ['..w..', '..l..', 'wlwlw', '..l..', '..w..'];
  const SHARD = ['.o.', 'olo', 'owo', 'olo', '.o.'];
  const TAU = Math.PI * 2, PI = Math.PI, CH = 0.22;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), outQ = u => { u = clamp(u, 0, 1); return 1 - (1 - u) * (1 - u); };
  const hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  function rng(seed) { let s = seed >>> 0; return (a, b) => { s = (s * 1664525 + 1013904223) >>> 0; return a + (b - a) * (s / 4294967296); }; }

  function stamp(g, rows, pal, x, y, s, alpha = 1) {
    const w = Math.max(...rows.map(r => r.length)), h = rows.length, x0 = Math.round(x - w * s / 2), y0 = Math.round(y - h * s / 2), a0 = g.globalAlpha;
    g.globalAlpha = a0 * alpha;
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = SHADE[r[i]]; if (c === undefined) continue; g.fillStyle = pal[Math.min(c, pal.length - 1)]; g.fillRect(x0 + i * s, y0 + j * s, s, s); } });
    g.globalAlpha = a0;
  }
  const dot = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function disc(g, x, y, r, col, sq = 0.62) {
    r = Math.round(r); if (!(r >= 1)) return; const ry = Math.max(1, r * sq); g.fillStyle = col;
    for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, 2 * w, 2); }
  }
  function ring(g, x, y, r, col, s = 3, sq = 0.62) {
    if (!(r > 1)) return; g.fillStyle = col; const n = Math.max(16, Math.round(TAU * r * (1 + sq) / 2 / (s * 0.8)));
    for (let i = 0; i < n; i++) { const a = i / n * TAU; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * sq - s / 2), s, s); }
  }
  function arc(g, x, y, r, a0, a1, col, s = 2, sq = 0.62, step = 4) { const n = Math.max(4, Math.round(Math.abs(a1 - a0) * r / step)); for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; dot(g, x + Math.cos(a) * r, y + Math.sin(a) * r * sq, s, col); } }
  function seg(g, x0, y0, x1, y1, col, s = 2, step = 2) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step)); for (let i = 0; i <= n; i++) { const t = i / n; dot(g, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, s, col); } }
  // Lightning: a 4-segment zigzag (thick dark violet under a thin light line) ending in a white pixel.
  function bolt(g, x0, y0, x1, y1, seed) {
    const N = 4, dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, pts = [[x0, y0]];
    for (let j = 1; j < N; j++) { const u = j / N, off = (hash(seed, j) - 0.5) * L * 0.55; pts.push([x0 + dx * u + nx * off, y0 + dy * u + ny * off]); }
    pts.push([x1, y1]);
    for (let j = 0; j < N; j++) seg(g, pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1], ELE[1], 4, 2);
    for (let j = 0; j < N; j++) seg(g, pts[j][0], pts[j][1], pts[j + 1][0], pts[j + 1][1], ELE[3], 2, 2);
    dot(g, x1, y1, 4, ELE[4]);
  }
  // Ball: ragged smoke rim, dark body, pulsing violet core, highlight; with bolts and twinkles on the big ball.
  function shadowBall(g, x, y, r, t, bolts) {
    const nW = Math.round(7 + r * 0.45), a0 = g.globalAlpha;
    g.globalAlpha = a0 * 0.85;
    for (let i = 0; i < nW; i++) { const d = i / nW * TAU + t * 1.7, rr = r * (1.02 + 0.2 * Math.sin(t * 6 + i * 2.3)); stamp(g, PUFF, SHD, x + Math.cos(d) * rr, y + Math.sin(d) * rr * 0.92, 1); }
    g.globalAlpha = a0;
    disc(g, x, y, r + 2, SHD[0], 1); disc(g, x, y, r, '#230a42', 1); disc(g, x - r * 0.08, y - r * 0.1, r * 0.84, '#34125f', 1);
    const pul = 1 + 0.12 * Math.sin(t * 11);
    disc(g, x, y, r * 0.56 * pul, SHD[2], 1); disc(g, x, y, r * 0.36 * pul, SHD[3], 1); disc(g, x, y, r * 0.16 * pul, SHD[4], 1);
    arc(g, x, y, r * 0.9, PI * 1.05, PI * 1.6, SHD[3], 2, 1, 3);
    dot(g, x - r * 0.52, y - r * 0.56, Math.max(2, Math.round(r * 0.14) * 2), SHD[4]);
    if (bolts) {
      const bk = Math.floor(t * 16);
      for (let i = 0; i < 4; i++) { const d = hash(bk, i) * TAU, r0 = r * 0.2, r1 = r * (1.05 + hash(i, bk) * 0.5); bolt(g, x + Math.cos(d) * r0, y + Math.sin(d) * r0, x + Math.cos(d) * r1, y + Math.sin(d) * r1, bk * 7 + i); }
      for (let i = 0; i < 3; i++) { const d = t * 3 + i * 2.1; stamp(g, TWINKLE, ELE, x + Math.cos(d) * r * 0.95, y + Math.sin(d) * r * 0.95, 1, 0.5 + 0.5 * Math.sin(t * 20 + i)); }
    }
  }

  // Simulate once at the frame rate; the ball heads for the target (ground point) and bursts on arrival after 0.3 s, or at 2.6 s.
  function* steps({ tx, ty, fps = 30, frames = 51, seed = 94, speed = 120, radius = 16, count = 8, target = null }) {
    const r = rng(seed), dt = 1 / fps, a0 = Math.atan2(ty, tx), hx = Math.cos(a0) * 16, hy = Math.sin(a0) * 8, Rmax = radius * 1.5, r0 = 8, LIFE = 2.6;
    const st = { x: hx, y: hy, vx: Math.cos(a0) * speed, vy: Math.sin(a0) * speed, r: r0, z: 16, bt: -1, burst: null }, sm = [], px = [], parts = [], balls = [], puffs = [], out = [];
    const spark = (x, y, col, vx, vy, life = 0.4, size = 1) => px.push({ x, y, col, vx, vy, life, size, t: 0 });
    const burstParts = (x, y, n, sp, life) => { for (let i = 0; i < n; i++) { const a = r(0, TAU), v = r(sp * 0.4, sp); parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7, life, t: 0 }); } };
    for (let f = 0; f < frames; f++) {
      const T = f * dt, bt = T - CH;
      if (target) { const at = target(); if (at) { tx = at.x; ty = at.y; } }
      if (T < CH && r(0, 1) < dt * 45) { const d = r(0, TAU), rr = r(16, 30); spark(hx + Math.cos(d) * rr, hy - 16 + Math.sin(d) * rr * 0.7, r(0, 1) < 0.5 ? SHD[3] : ELE[3], -Math.cos(d) * 90, -Math.sin(d) * 60, 0.22); }
      if (bt >= 0 && !st.burst) {
        const cur = Math.atan2(st.vy, st.vx); let d = Math.atan2(ty - st.y, tx - st.x) - cur; d = ((d + PI) % TAU + TAU) % TAU - PI;
        const nd = cur + clamp(d, -3 * dt, 3 * dt); st.vx = Math.cos(nd) * speed; st.vy = Math.sin(nd) * speed;
        st.x += st.vx * dt; st.y += st.vy * dt;
        const k = clamp(bt / LIFE, 0, 1); st.r = r0 + (Rmax - r0) * k; st.z = 12 + st.r * 0.6;
        const dir = Math.atan2(st.vy, st.vx);
        if (r(0, 1) < dt * 22 && sm.length < 16) sm.push({ x: st.x - Math.cos(dir) * st.r * 0.9 + r(-3, 3), y: st.y - st.z + r(-st.r * 0.6, st.r * 0.6), vx: r(-8, 8), vy: r(-12, 2), life: 0.55, t: 0, P: SHD });
        if (r(0, 1) < dt * 30) spark(st.x + r(-st.r, st.r), st.y - st.z + r(-st.r, st.r), r(0, 1) < 0.5 ? ELE[3] : ELE[2], r(-30, 30), r(-30, 30), 0.3);
        if (bt >= LIFE - 0.02 || (bt > 0.3 && Math.hypot(tx - st.x, ty - st.y) < st.r + 10)) {
          const R = Math.max(st.r, Rmax * 0.85), bx = st.x, by = st.y - st.z, gy = st.y; st.burst = { t0: T, bx, by, gy, R };
          burstParts(bx, by, 8, 130, 0.5);
          for (let q = 0; q < 7; q++) { const dd = r(0, TAU); puffs.push({ x: bx + Math.cos(dd) * R * 0.6, y: by + Math.sin(dd) * R * 0.5, vx: Math.cos(dd) * 45, vy: Math.sin(dd) * 32, life: r(0.6, 0.85), t: 0, P: SHD }); }
          for (let q = 0; q < 14; q++) spark(bx, by, q % 2 ? ELE[3] : ELE[4], r(-150, 150), r(-120, 100), 0.45, q % 3 ? 1 : 2);
          const bs = dir + PI / count;
          for (let i = 0; i < count; i++) { const d2 = bs + i / count * TAU; balls.push({ i, d: d2, x: bx, y: gy, z: gy - by, vx: Math.cos(d2) * 250, vy: Math.sin(d2) * 250 * 0.85, t: 0, fin: false }); }
        }
      }
      for (const b of balls) { if (b.t >= 0.55) continue; b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt; if (r(0, 1) < dt * 24) spark(b.x, b.y - b.z, ELE[3], r(-20, 20), r(-20, 20), 0.25);
        if (b.t >= 0.53 && !b.fin) { b.fin = true; burstParts(b.x, b.y - b.z, 3, 70, 0.35); for (let q = 0; q < 4; q++) spark(b.x, b.y - b.z, ELE[3], r(-60, 60), r(-60, 60), 0.3); } }
      for (const L of [sm, puffs]) for (let i = L.length - 1; i >= 0; i--) { const q = L[i]; q.t += dt; q.x += q.vx * dt; q.y += q.vy * dt; if (q.t >= q.life) L.splice(i, 1); }
      for (const L of [px, parts]) for (let i = L.length - 1; i >= 0; i--) { const q = L[i]; q.t += dt; q.x += q.vx * dt; q.y += q.vy * dt; if (q.t >= q.life) L.splice(i, 1); }
      yield { T, ball: st.burst ? null : { ...st }, burst: st.burst, balls: balls.map(b => ({ ...b })), sm: sm.map(q => ({ ...q })), puffs: puffs.map(q => ({ ...q })), px: px.map(q => ({ ...q })), parts: parts.map(q => ({ ...q })) };
    }

  }
  function simulate(cfg) {
    const a = Math.atan2(cfg.ty, cfg.tx);
    return { frames: Array.from(steps(cfg)), cfg: { hx: Math.cos(a) * 16, hy: Math.sin(a) * 8, Rmax: cfg.radius * 1.5 } };
  }
  function smoke(g, list, amax) { for (const q of list) { const u = q.t / q.life; g.globalAlpha = amax * Math.min(1, u * 8) * (1 - u); stamp(g, PUFF, q.P, q.x, q.y, Math.min(3, 1 + (u > 0.55 ? 2 : u > 0.25 ? 1 : 0))); } g.globalAlpha = 1; }
  function drawFrame(g, sim, n) {
    if (n >= sim.frames.length) return;
    const F = sim.frames[n], c = sim.cfg, T = F.T;
    // charge in front of the caster
    if (T < CH) { const u = T / CH; g.globalAlpha = 0.25 + 0.2 * u; disc(g, c.hx, c.hy, 14, SHD[0], 0.5); g.globalAlpha = 1; shadowBall(g, c.hx, c.hy - 16, 3 + u * 5, T, u > 0.4); }
    // flying ball: ground shadow, halo, ball, smoke trail
    if (F.ball && T >= CH) { const b = F.ball, x = b.x, y = b.y - b.z, t = T - CH;
      g.globalAlpha = 0.32; disc(g, b.x, b.y + 4, b.r * 0.95, '#000000', 0.5); g.globalAlpha = 0.18; disc(g, b.x, b.y + 4, b.r * 1.25, SHD[2], 0.5);
      smoke(g, F.sm, 0.55); g.globalAlpha = 0.18; disc(g, x, y, b.r * 1.6, SHD[2], 0.95); g.globalAlpha = 1; shadowBall(g, x, y, b.r, t, true); }
    if (F.burst) { const B = F.burst, t = T - B.t0, u = t / 0.5;
      if (u < 1) { g.globalAlpha = 1 - u; const rr = B.R + 8 + outQ(u) * 54; ring(g, B.bx, B.gy, rr, SHD[4], 3); ring(g, B.bx, B.gy, Math.max(2, rr - 4), SHD[3], 3); ring(g, B.bx, B.gy, Math.max(2, rr - 8), SHD[2], 2); }
      smoke(g, F.puffs, 0.55);
      if (u < 1) { g.globalAlpha = (1 - u) * 0.9; const rr = B.R + 6 + outQ(u) * 48; ring(g, B.bx, B.by, rr, ELE[3], 3, 0.85); ring(g, B.bx, B.by, Math.max(2, rr - 4), ELE[1], 2, 0.85); }
      if (t < 0.14) { g.globalAlpha = 1 - t / 0.14; disc(g, B.bx, B.by, B.R * (1.1 + t * 5), SHD[3], 1); g.globalAlpha = (1 - t / 0.14) * 0.9; disc(g, B.bx, B.by, B.R * 0.8, '#ffffff', 1); }
      if (t < 0.3) { g.globalAlpha = 1; const bk = Math.floor(t * 30); for (let i = 0; i < 5; i++) { const d = hash(bk, i) * TAU, L = B.R * (1.2 + hash(i, bk) * 1.2); bolt(g, B.bx, B.by, B.bx + Math.cos(d) * L, B.by + Math.sin(d) * L, bk * 5 + i); } }
      g.globalAlpha = 1;
      for (const b of F.balls) { if (b.t >= 0.55) continue; const x = b.x, y = b.y - b.z, an = Math.atan2(b.vy, b.vx);
        g.globalAlpha = 0.28; disc(g, b.x, b.y + 3, 7, '#000000', 0.5);
        for (let j = 3; j >= 1; j--) { g.globalAlpha = 0.5 - j * 0.1; dot(g, x - Math.cos(an) * j * 6, y - Math.sin(an) * j * 5, 8 - j * 2, SHD[2]); }
        g.globalAlpha = 1; shadowBall(g, x, y, 6, b.t * 2 + b.d, false);
        const k = Math.floor(b.t * 18); if (hash(k, b.i) > 0.4) { const dd = hash(k, b.i + 3) * TAU; bolt(g, x, y, x + Math.cos(dd) * 12, y + Math.sin(dd) * 12, k + b.i); } }
    }
    for (const q of F.parts) { g.globalAlpha = 1 - q.t / q.life; stamp(g, SHARD, ELE, q.x, q.y, 2); }
    for (const q of F.px) { g.globalAlpha = 1 - q.t / q.life; dot(g, q.x, q.y, q.size * 2, q.col); }
    g.globalAlpha = 1;
  }
  G.Mega94Recipe = Object.freeze({ steps, simulate, drawFrame });
})();
