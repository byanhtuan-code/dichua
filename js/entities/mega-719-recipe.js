/* Mega 719 jewel-rain effect (closest-type reference move: the crystal-rain recipe, recoloured; own code). Origin: Mega 208 crystal-rain effect, procedural recipe (own implementation; decode notes: reports/megasrc-208-recipe-20261115/RECIPE.md).
 * World units relative to the caster's feet at (0,0); the caller applies the camera scale. Deterministic: random values come from a seeded generator.
 * Timeline (s): crystals rise into a spinning ring around the caster (0..0.42), leave one after another every 0.028 s in a fan, fly 0.3 s along an arc,
 * stick into the ground for 3 s (crater, cracks, cold glow, dotted ring), then break into shards. */
(() => {
  'use strict';
  const CRY = ['#4a1048', '#c050b0', '#ff9ad8', '#ffe0f4', '#ffffff']; // 719: pink jewel palette (recoloured from the 208 crystal-rain recipe, closest reference move by type)
  const DUST = ['#3a2a18', '#6e5a3e', '#a8926c', '#d4c19a', '#f0e4c6'];
  const SHADE = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const TAU = Math.PI * 2, PI = Math.PI;
  const CR = { T_ORB: 0.42, GAP: 0.028, T_FLY: 0.3, FLY: 128, STUCK: 3, ARC: 26 };
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const outQ = u => { u = clamp(u, 0, 1); return 1 - (1 - u) * (1 - u); };
  const out3 = u => 1 - Math.pow(1 - clamp(u, 0, 1), 3);
  function rng(seed) { let s = seed >>> 0; return (a, b) => { s = (s * 1664525 + 1013904223) >>> 0; return a + (b - a) * (s / 4294967296); }; }
  const hsh = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

  // ---- pixel maps (five tones: o outline, d dark, m mid, l light, w bright) ----
  const blank = (w, h) => Array.from({ length: h }, () => Array(w).fill('.'));
  function outline(g) {
    const h = g.length, w = g[0].length, E = (x, y) => x < 0 || y < 0 || x >= w || y >= h || g[y][x] === '.', ed = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y][x] !== '.' && (E(x - 1, y) || E(x + 1, y) || E(x, y - 1) || E(x, y + 1))) ed.push([x, y]);
    for (const [x, y] of ed) g[y][x] = 'o';
    return g.map(r => r.join(''));
  }
  // six-sided prism, light from the left, bright long highlight, a light edge between faces, carved tip and base
  function crystalMap(w, h, tip, bot) {
    const g = blank(w, h), hw = w / 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const yy = y + 0.5, xx = x + 0.5, half = yy < tip ? hw * yy / tip + 0.6 : yy > h - bot ? hw * (h - yy) / bot + 0.6 : hw, u = (xx - hw) / hw;
      if (Math.abs(xx - hw) > half) continue;
      let t;
      if (yy < tip) t = u < -0.1 ? 'w' : u < 0.3 ? 'l' : 'm';
      else if (yy > h - bot) t = u < 0.05 ? 'm' : 'd';
      else t = u < -0.38 ? 'l' : u < 0.2 ? 'm' : 'd';
      if (yy >= tip && yy < h * 0.6 && u > -0.8 && u < -0.5) t = 'w';
      if (yy >= tip + 1 && yy < h - bot && Math.abs(u - 0.2) < 0.12) t = 'l';
      g[y][x] = t;
    }
    return outline(g);
  }
  const PM = {
    crystal: crystalMap(9, 19, 5, 4), crystalB: crystalMap(7, 15, 4, 3), crystalS: crystalMap(5, 9, 3, 2),
    shard: ['.o.', 'owo', 'olo', 'omo', '.o.'],
    glint: ['...o...', '...w...', '..olo..', 'owlwlwo', '..olo..', '...w...', '...o...'],
    mound: ['...oooooo...', '.oolmmmmloo.', 'odmmllmmmmdo', 'oddmmmmmmddo', '.oooooooooo.'],
    rockS: ['.oo.', 'omlo', 'odmo', '.oo.'],
    puff: ['..oooo..', '.ommmmo.', 'ommllmmo', 'omlllmmo', 'ommllmdo', '.odmmddo', '..oooo..']
  };
  const cache = new Map();
  function img(name, P) {
    const key = name + P[0] + P[2] + P[4]; let c = cache.get(key); if (c) return c;
    const m = PM[name], h = m.length, w = Math.max(...m.map(r => r.length));
    c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
    m.forEach((row, j) => [...row].forEach((ch, i) => { const k = SHADE[ch]; if (k !== undefined) { x.fillStyle = P[k]; x.fillRect(i, j, 1, 1); } }));
    cache.set(key, c); return c;
  }
  function pm(g, name, P, x, y, s = 2, rot = 0, alpha = 1) {
    const c = img(name, P); g.save(); g.globalAlpha *= alpha; g.imageSmoothingEnabled = false;
    g.translate(Math.round(x), Math.round(y)); if (rot) g.rotate(rot);
    g.drawImage(c, -c.width * s / 2, -c.height * s / 2, c.width * s, c.height * s); g.restore();
  }
  const pxR = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function line(g, x0, y0, x1, y1, col, s = 2, step = 2) {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step)); g.fillStyle = col;
    for (let i = 0; i <= n; i++) { const t = i / n; g.fillRect(Math.round(x0 + (x1 - x0) * t - s / 2), Math.round(y0 + (y1 - y0) * t - s / 2), s, s); }
  }
  // flattened pixel disc: rows of 2 px
  function disc(g, x, y, r, col, sq = 0.62) {
    r = Math.round(r); if (!(r >= 1)) return; const ry = Math.max(1, r * sq); g.fillStyle = col;
    for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, w * 2, 2); }
  }
  function rg(g, x, y, r, col, s = 3, sq = 0.62) {
    if (!(r > 1)) return; g.fillStyle = col; const n = Math.max(16, Math.round(TAU * r * (1 + sq) / 2 / (s * 0.8)));
    for (let i = 0; i < n; i++) { const a = i / n * TAU; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * sq - s / 2), s, s); }
  }
  function makeCracks(r, R, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      let a = i / n * TAU + r(-0.25, 0.25), x = 0, y = 0; const L = R * r(0.6, 1.1), segs = 3 + (r(0, 1) * 2 | 0), pts = [[0, 0]];
      for (let j = 0; j < segs; j++) { a += r(-0.45, 0.45); x += Math.cos(a) * L / segs; y += Math.sin(a) * L / segs; pts.push([x, y]); }
      out.push(pts);
    }
    return out;
  }
  function cracksDraw(g, x, y, cr, grow, al, P) {
    if (al <= 0) return;
    for (const pts of cr) {
      const n = (pts.length - 1) * clamp(grow, 0, 1);
      for (let i = 1; i <= Math.ceil(n) && i < pts.length; i++) {
        const f = Math.min(1, n - (i - 1)), a = pts[i - 1], b = pts[i], ex = a[0] + (b[0] - a[0]) * f, ey = a[1] + (b[1] - a[1]) * f;
        g.globalAlpha = al * 0.8; line(g, x + a[0], y + a[1] * 0.62, x + ex, y + ey * 0.62, P[0], i < 2 ? 4 : 3, 2);
        g.globalAlpha = al; line(g, x + a[0], y + a[1] * 0.62, x + ex, y + ey * 0.62, P[1], 2, 2);
      }
    }
    g.globalAlpha = 1;
  }

  /* Simulate the whole cast at the frame rate. Parameters (decoded): count N, radius HR (data radius times the area upgrade), orbit radius rO from the
   * caster body radius + 14, orbit height zC from the body height; a0 and dir are the two random draws of the cast (start angle and spin direction).
   * stuck = seconds a crystal stays in the ground (decoded 3). */
  function simulate({ fps = 30, frames = 132, seed = 208, N = 10, HR = 18.4, rO = 43, bodyH = 24, a0 = 1.42, dir = -1, stuck = CR.STUCK, orbitShown = true, hold = Infinity, middle = true, live = false, targetPoint = null }) {
    const r = rng(seed), dt = 1 / fps, zC = Math.min(bodyH * 0.45, 34), spinA = t => dir * (2.4 * t + 10 * t * t), out = [];
    const px = [], parts = [], cs = [];
    const spark = (x, y, col, vx, vy, life = 0.4, size = 1) => px.push({ x, y, col, vx, vy, life, size, t: 0 });
    const shards = (x, y, n, sp) => { for (let q = 0; q < n; q++) { const d = r(0, TAU), v = r(sp * 0.4, sp); parts.push({ pm: r(0, 1) < 0.6 ? 'shard' : 'crystalS', P: CRY, x, y, vx: Math.cos(d) * v, vy: Math.sin(d) * v * 0.6 - 60, g: 380, life: r(0.35, 0.55), t: 0, rot: r(0, TAU), vr: r(-10, 10), s: 2 }); } };
    for (let i = 0; i < N; i++) cs.push({ i, tL: CR.T_ORB + i * CR.GAP, map: i % 2 ? 'crystalB' : 'crystal', seed: r(0, 99), x: 0, y: 0, gx: 0, gy: 0, z: 0, rot: 0, th: 0, hist: [], pf: [], land: false, broke: false, fl: false, tilt: 0, cr: null, poke: null, sx: 0, sy: 0, sz: 0, ex: 0, ey: 0 });
    function frame(f) {
      const T = f * dt;
      if (T < CR.T_ORB && r(0, 1) < dt * 26) spark(r(-rO, rO), -r(0, bodyH), r(0, 1) < 0.5 ? CRY[3] : CRY[4], r(-6, 6), -r(30, 60), 0.5);
      for (const a of cs) {
        const t = T, i = a.i, tL = a.tL;
        for (let q = a.pf.length - 1; q >= 0; q--) { const p = a.pf[q]; p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.pow(0.15, dt); if (p.t >= p.life) a.pf.splice(q, 1); }
        if (t < tL) {
          const th = a0 + i / N * TAU + spinA(t), pop = out3(t / 0.16), rr = 4 + (rO - 4) * pop;
          a.th = th; a.gx = Math.cos(th) * rr; a.gy = Math.sin(th) * rr * 0.55; a.z = zC * pop + 4 + Math.sin(t * 9 + i) * 2; a.rot = th + PI / 2; a.x = a.gx; a.y = a.gy - a.z;
          if (r(0, 1) < dt * 8) spark(a.x, a.y, CRY[4], r(-15, 15), r(-15, 15), 0.3);
        } else if (t < tL + CR.T_FLY) {
          if (!a.fl) {
            a.fl = true; a.th = a0 + i / N * TAU + spinA(tL); a.sx = a.gx; a.sy = a.gy; a.sz = a.z; a.ex = a.sx + Math.cos(a.th) * CR.FLY; a.ey = a.sy + Math.sin(a.th) * CR.FLY;
            for (let q = 0; q < 3; q++) spark(a.x, a.y, CRY[3], Math.cos(a.th) * r(60, 120), Math.sin(a.th) * r(40, 90), 0.3);
          }
          // Gameplay may supply a live enemy endpoint. The original unbound recipe is unchanged.
          const point = targetPoint?.(i, T);
          if (point) { a.ex = point.x; a.ey = point.y; }
          const u = (t - tL) / CR.T_FLY, k2 = outQ(u), px0 = a.x, py0 = a.y;
          a.gx = a.sx + (a.ex - a.sx) * k2; a.gy = a.sy + (a.ey - a.sy) * k2; a.z = a.sz * (1 - u) + Math.sin(u * PI) * CR.ARC; a.x = a.gx; a.y = a.gy - a.z;
          a.rot = Math.atan2(a.y - py0, a.x - px0) + PI / 2; a.hist.push([a.x, a.y, a.rot]); if (a.hist.length > 4) a.hist.shift();
          if (r(0, 1) < dt * 30) spark(a.x, a.y, r(0, 1) < 0.5 ? CRY[3] : CRY[4], r(-20, 20), r(-20, 20), 0.28);
        } else {
          if (!a.land) {
            const point = targetPoint?.(i, T);
            if (point) { a.ex = point.x; a.ey = point.y; }
            a.land = true; a.hist.length = 0; a.x = a.gx = a.ex; a.y = a.gy = a.ey; a.z = 0; a.tilt = clamp(Math.cos(a.th) * 0.55, -0.55, 0.55) + r(-0.12, 0.12); a.cr = makeCracks(r, HR * 1.2, 5);
            shards(a.gx, a.gy - 6, 5, 110);
            parts.push({ pm: 'rockS', P: DUST, x: a.gx, y: a.gy - 3, vx: r(-60, 60), vy: -r(60, 120), g: 420, life: 0.45, t: 0, rot: r(0, TAU), vr: r(-8, 8), s: 2 });
            for (let q = 0; q < 5; q++) { const d = q / 5 * TAU + r(-0.3, 0.3); if (a.pf.length < 18) a.pf.push({ x: a.gx + Math.cos(d) * 5, y: a.gy - 2, vx: Math.cos(d) * 50, vy: Math.sin(d) * 20 - 5, t: 0, life: r(0.35, 0.5), s0: 1 }); }
          }
          const ts = t - tL - CR.T_FLY;
          if (ts >= stuck && !a.broke) {
            a.broke = true; shards(a.gx, a.gy - 12, 8, 120);
            for (let q = 0; q < 6; q++) spark(a.gx, a.gy - 12, q % 2 ? CRY[4] : CRY[3], r(-90, 90), -r(30, 120), 0.4, q % 3 ? 1 : 2);
          }
        }
      }
      const snapshot = { T, spin: spinA(T), cs: cs.map(a => ({ ...a, hist: a.hist.map(h => h.slice()), pf: a.pf.map(p => ({ ...p })) })), px: px.map(q => ({ ...q })), parts: parts.map(q => ({ ...q })) };
      for (let q = px.length - 1; q >= 0; q--) { const p = px[q]; p.t += dt; if (p.t >= p.life) { px.splice(q, 1); continue; } p.x += p.vx * dt; p.y += p.vy * dt; const k = Math.pow(0.9, dt * 60); p.vx *= k; p.vy *= k; }
      for (let q = parts.length - 1; q >= 0; q--) { const p = parts[q]; p.t += dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; if (p.t >= p.life) parts.splice(q, 1); }
      return snapshot;
    }
    const sim = { frames: out, cfg: { N, HR, rO, bodyH, zC, stuck, orbitShown, hold, middle } };
    if (live) sim.advance = () => { if (out.length < frames) out.push(frame(out.length)); return out[out.length - 1]; };
    else for (let f = 0; f < frames; f++) out.push(frame(f));
    return sim;
  }

  // The impact collider uses the exact pixel rows of the cold glow drawn below, never an enlarged invisible circle.
  function impactRects(sim, n, i) {
    const a = sim.frames[n]?.cs[i], rects = [];
    if (a?.land) disc({ fillRect: (x, y, w, h) => rects.push([x, y, w, h]) }, a.gx, a.gy, sim.cfg.HR + 4, CRY[2]);
    return rects;
  }

  const step3 = k => k > 0.66 ? 1 : k > 0.33 ? 0.66 : 0.33;
  function drawFrame(g, sim, n) {
    if (n >= sim.frames.length) return;
    const F = sim.frames[n], c = sim.cfg, T = F.T, HR = c.HR, rO = c.rO, STK = c.stuck;
    // 1) ground: caster glow ring, then each crystal's shadow / crater / cracks / glow / dotted ring
    { const f = Math.min(1, T / 0.1) * (1 - clamp((T - CR.T_ORB) / 0.3, 0, 1));
      if (f > 0) {
        g.globalAlpha = 0.24 * f; disc(g, 0, 1, rO + 12, CRY[1]); g.globalAlpha = 0.3 * f; disc(g, 0, 1, rO, CRY[2]);
        g.globalAlpha = f; rg(g, 0, 0, rO + 6, CRY[0], 4); rg(g, 0, 0, rO + 6, CRY[2], 2);
        for (let i = 0; i < 6; i++) { const d = F.spin * 0.5 + i * TAU / 6; pxR(g, Math.cos(d) * (rO + 6), Math.sin(d) * (rO + 6) * 0.62, 4, CRY[0]); pxR(g, Math.cos(d) * (rO + 6), Math.sin(d) * (rO + 6) * 0.62, 2, CRY[4]); }
      } }
    g.globalAlpha = 1;
    for (const a of F.cs) {
      if (!a.land) { const rr = clamp(9 - a.z * 0.12, 3, 9); g.globalAlpha = 0.3; disc(g, a.gx, a.gy + 2, rr, '#000000', 0.5); g.globalAlpha = 1; continue; }
      const ts = T - a.tL - CR.T_FLY, fade = 1 - clamp((ts - STK) / 0.35, 0, 1); if (fade <= 0) continue;
      g.globalAlpha = 0.35 * fade; disc(g, a.gx, a.gy, HR * 0.9, '#0a0e18');
      cracksDraw(g, a.gx, a.gy, a.cr, ts / 0.12, 0.9 * fade, DUST);
      const pul = 0.5 + 0.5 * Math.sin(T * 5 + a.seed);
      g.globalAlpha = (0.16 + 0.1 * pul) * fade; disc(g, a.gx, a.gy, HR + 4, CRY[2]);
      if (ts < 0.3) { const u = ts / 0.3; g.globalAlpha = 1 - u; rg(g, a.gx, a.gy, 4 + HR * 1.4 * outQ(u), CRY[3], 3); rg(g, a.gx, a.gy, Math.max(2, 1 + HR * 1.4 * outQ(u) - 3), CRY[1], 2); }
      g.globalAlpha = 0.55 * fade;
      for (let q = 0; q < 10; q++) if ((q + Math.floor(T * 6)) % 2) { const d = q / 10 * TAU; pxR(g, a.gx + Math.cos(d) * HR, a.gy + Math.sin(d) * HR * 0.62, 2, CRY[3]); }
      g.globalAlpha = 1;
    }
    // 2) crystals (ordered by ground y)
    if (c.middle) for (const a of F.cs.slice().sort((p, q) => p.gy - q.gy)) {
      const map = a.map;
      if (!a.land) {
        if (!a.fl && !c.orbitShown) continue;
        const al = Math.min(1, T / 0.08);
        for (let j = 0; j < a.hist.length - 1; j++) { const h = a.hist[j]; g.globalAlpha = 0.12 + 0.1 * j; pm(g, map, CRY, h[0], h[1], 2, h[2]); }
        g.globalAlpha = 0.22 * al; disc(g, a.x, a.y, 12, CRY[2], 1);
        g.globalAlpha = al; pm(g, map, CRY, a.x, a.y, 2, a.rot);
        if (((T * 10 + a.i) | 0) % 5 === 0) pm(g, 'glint', CRY, a.x - 3, a.y - 6, 1);
        g.globalAlpha = 1; continue;
      }
      const ts = T - a.tL - CR.T_FLY, fade = (1 - clamp((ts - STK) / 0.35, 0, 1)) * (1 - clamp((ts - c.hold) / 0.1, 0, 1)); if (fade <= 0) continue;
      const shake = ts < 0.12 ? (1 - ts / 0.12) * 3 : 0;
      const hh = PM[map].length * 2, jx = shake ? (hsh(n, a.i) * 2 - 1) * shake : 0, cx = a.gx + Math.sin(a.tilt) * hh * 0.28 + jx, cy = a.gy - Math.cos(a.tilt) * hh * 0.3;
      const sink = ts < 0.08 ? (1 - ts / 0.08) * -10 : 0;
      g.globalAlpha = fade;
      const side = a.tilt < 0 ? -1 : 1;
      pm(g, 'crystalS', CRY, a.gx - side * 8, a.gy - 6 + sink * 0.5, 2, -side * 0.45);
      pm(g, map, CRY, cx, cy + sink, 2, a.tilt);
      const gl = (T * 0.9 + a.seed) % 1.6;
      if (gl < 0.3) pm(g, 'glint', CRY, cx + Math.sin(a.tilt) * (gl / 0.3 - 0.5) * hh * 0.7, cy - Math.cos(a.tilt) * (gl / 0.3 - 0.5) * hh * 0.7, 2, 0, 1 - gl / 0.3);
      pm(g, 'mound', DUST, a.gx, a.gy + 1, 2);
      if (ts > STK - 0.35) { const u = (ts - (STK - 0.35)) / 0.35; g.globalAlpha = fade * u; line(g, cx - 2, cy - hh * 0.3, cx + 3, cy, CRY[4], 2, 2); line(g, cx + 3, cy, cx - 1, cy + hh * 0.2, CRY[4], 2, 2); }
      g.globalAlpha = 1;
    }
    // 3) dust puffs, thrown shards, sparks
    for (const a of F.cs) for (const q of a.pf) { const u = q.t / q.life; g.globalAlpha = 0.55 * Math.min(1, u * 8) * (1 - u); pm(g, 'puff', DUST, q.x, q.y, Math.min(3, q.s0 + (u > 0.55 ? 2 : u > 0.25 ? 1 : 0))); }
    for (const q of F.parts) { g.globalAlpha = Math.min(1, (q.life - q.t) / q.life * 1.6); pm(g, q.pm, q.P, q.x, q.y, q.s, q.rot); }
    for (const q of F.px) { g.globalAlpha = step3(1 - q.t / q.life); g.fillStyle = q.col; g.fillRect(Math.round(q.x / 2) * 2, Math.round(q.y / 2) * 2, q.size * 2, q.size * 2); }
    g.globalAlpha = 1;
  }
  window.CrystalRainRecipe = { simulate, drawFrame, impactRects, CR, PM };
})();
