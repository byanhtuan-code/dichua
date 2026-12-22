/* Mega 282 moon-light recipe (own implementation; decoded values are recorded in the internal report RECIPE.md, file:line in the reference move source).
 * World units relative to the caster's feet at (0,0); the caller applies the camera scale. Deterministic: random values come from a seeded generator.
 * Timeline (s from the cast): a sky light column falls on a pink sphere that grows through four moon sizes while motes gather (0..0.46); then one orb per beam leaves the sphere
 * every 0.07 s, flies 0.32 s on an arc and lands on a foe with a light column, flash, star burst and a ground ring. Foe ground points come from crowd.json. */
(() => {
  'use strict';
  const MOON = ['#3a0f3a', '#b04a8a', '#ff8acb', '#ffd0ec', '#ffffff'], SKY = ['#1a1440', '#4a3a9a', '#a8a0ff', '#e4e0ff', '#ffffff'];
  const MN = { CH: 0.46, GAP: 0.07, FLY: 0.32, ARC: 56, BOOM: 0.55 };
  // caster silhouette rows [y, x0, x1] in world units from the feet, measured on REF frame 0 (Mega form idle pose, camera 3.2)
  const HERO = [[-47.5,-7.5,6.6],[-45.6,-9.4,8.8],[-43.8,-11.2,10.6],[-41.9,-15.3,14.7],[-37.2,-13.4,12.5],[-33.4,-13.4,12.5],[-26.9,-11.2,10.6],[-25,-9.4,8.8],[-24.1,-13.4,12.5],[-22.2,-15.3,14.7],[-17.5,-17.5,16.6],[-12.8,-15.3,14.7],[-10.9,-13.4,12.5],[-10,-15.3,14.7],[-1.6,-13.4,12.5],[1.2,-11.2,10.6],[3.1,-7.5,6.6]].flatMap((r, i, a) => { const n = i + 1 < a.length ? Math.max(1, Math.round(a[i + 1][0] - r[0])) : 2; return Array.from({ length: n }, (_, k) => [Math.round(r[0]) + k, r[1], r[2]]); });
  const SHADE = { o: 0, d: 1, m: 2, l: 3, w: 4 }, TAU = Math.PI * 2, SY = -61;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), out3 = u => 1 - Math.pow(1 - clamp(u, 0, 1), 3);
  const hsh = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  function rng(seed) { let s = seed >>> 0; return (a, b) => { s = (s * 1664525 + 1013904223) >>> 0; return a + (b - a) * (s / 4294967296); }; }
  const pxR = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  // flattened pixel disc: rows of 2 px (same shape rule as the move's own disc helper)
  function disc(g, x, y, r, col, sq = 0.62) {
    r = Math.round(r); if (!(r >= 1)) return; const ry = Math.max(1, r * sq); g.fillStyle = col;
    for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) g.fillRect(Math.round(x) - w, Math.round(y) + dy, w * 2, 2); }
  }
  function rg(g, x, y, r, col, s = 3, sq = 0.62) {
    if (!(r > 1)) return; g.fillStyle = col; const n = Math.max(16, Math.round(TAU * r * (1 + sq) / 2 / (s * 0.8)));
    for (let i = 0; i < n; i++) { const a = i / n * TAU; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * sq - s / 2), s, s); }
  }
  function line(g, x0, y0, x1, y1, col, s = 2, step = 2) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step)); g.fillStyle = col; for (let i = 0; i <= n; i++) { const t = i / n; g.fillRect(Math.round(x0 + (x1 - x0) * t - s / 2), Math.round(y0 + (y1 - y0) * t - s / 2), s, s); } }
  // ---- pixel maps ----
  function outline(g) {
    const h = g.length, w = g[0].length, E = (x, y) => x < 0 || y < 0 || x >= w || y >= h || g[y][x] === '.', ed = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y][x] !== '.' && (E(x - 1, y) || E(x + 1, y) || E(x, y - 1) || E(x, y + 1))) ed.push([x, y]);
    for (const [x, y] of ed) g[y][x] = 'o';
    return g.map(r => r.join(''));
  }
  function moonMap(r, craters) {
    const n = r * 2 + 3, c = r + 1, g = Array.from({ length: n }, () => Array(n).fill('.')), T = ['d', 'm', 'l', 'w'];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const dx = x - c, dy = y - c; if (dx * dx + dy * dy > (r + 0.6) * (r + 0.6)) continue; const l = (-dx * 0.6 - dy * 0.8) / r; g[y][x] = l > 0.62 ? 'w' : l > 0.12 ? 'l' : l > -0.5 ? 'm' : 'd'; }
    for (const [cx, cy, cr] of craters) {
      const X0 = c + cx * r, Y0 = c + cy * r, R = cr * r;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        if (g[y][x] === '.') continue; const dx = x - X0, dy = y - Y0, dd = dx * dx + dy * dy;
        if (dd <= R * R) g[y][x] = T[Math.max(0, T.indexOf(g[y][x]) - 1)]; else if (dd <= (R + 1) * (R + 1) && dy > 0.3) g[y][x] = T[Math.min(3, T.indexOf(g[y][x]) + 1)];
      }
    }
    return outline(g);
  }
  const MAPS = {
    Moon3: moonMap(3, []), Moon5: moonMap(5, [[0.35, 0.25, 0.3]]), Moon7: moonMap(7, [[0.3, 0.3, 0.26], [-0.35, 0.4, 0.16], [0.05, -0.2, 0.14]]),
    Moon9: moonMap(9, [[0.32, 0.3, 0.24], [-0.4, 0.42, 0.16], [0.05, -0.25, 0.14], [0.5, -0.25, 0.1]]),
    Cres: ['..ooo..', '.ollo..', 'olwo...', 'olo....', 'olo....', 'omlo...', '.ommo..', '..ooo..'],
    Spark: ['...o...', '..olo..', '..olo..', 'oolwloo', '..olo..', '..olo..', '...o...'], starS: ['.o.', 'olo', '.o.']
  };
  const MOONS = ['Moon3', 'Moon5', 'Moon7', 'Moon9'], cache = new Map();
  function pm(g, name, P, x, y, s = 2, rot = 0, alpha = 1) {
    const key = name + P[0] + P[2] + P[4]; let c = cache.get(key);
    if (!c) {
      const m = MAPS[name], h = m.length, w = Math.max(...m.map(r => r.length)); c = document.createElement('canvas'); c.width = w; c.height = h; const x2 = c.getContext('2d');
      m.forEach((row, j) => [...row].forEach((ch, i) => { if (SHADE[ch] != null) { x2.fillStyle = P[SHADE[ch]]; x2.fillRect(i, j, 1, 1); } })); cache.set(key, c);
    }
    g.save(); g.globalAlpha *= alpha; g.imageSmoothingEnabled = false; g.translate(Math.round(x), Math.round(y)); if (rot) g.rotate(rot);
    g.drawImage(c, -c.width * s / 2, -c.height * s / 2, c.width * s, c.height * s); g.restore();
  }
  const trackAt = (tr, f) => {
    if (f <= tr[0][0]) return [tr[0][1], tr[0][2]];
    for (let i = 1; i < tr.length; i++) if (f <= tr[i][0]) { const a = tr[i - 1], b = tr[i], u = (f - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]; }
    const l = tr[tr.length - 1]; return [l[1], l[2]];
  };

  // opts: { R, N, fc (REF frame of the cast), seed, fps, frames, crowd, targets (crowd track ids, nearest first) }
  function simulate(o) {
    const r = rng(o.seed || 282), R = o.R, N = o.N, dt = 1 / 60, steps = Math.round(o.frames / o.fps * 60) + 2, F = [], parts = [], motes = [], tEnd = MN.CH + (N - 1) * MN.GAP;
    const beams = []; for (let i = 0; i < N; i++) beams.push({ i, side: i % 2 ? 1 : -1, id: o.targets[i % o.targets.length], hist: [], hit: false, h0: 0, tx: 0, ty: 0, tcy: 0, puffs: [] });
    const spark = (x, y, col, vx, vy, life, size) => parts.push({ t: 0, x, y, vx, vy, life, col, size, g: 0 });
    const burstPm = (x, y, name, n, sp, life, g) => { for (let i = 0; i < n; i++) { const a = r(0, TAU), v = r(sp * 0.4, sp); parts.push({ t: 0, pm: name, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - (g ? 30 : 0), g, life, rot: r(0, TAU), vr: r(-6, 6) }); } };
    const cyOff = -12;
    for (let st = 0; st < steps; st++) {
      const T = st * dt, f = o.fc + st;
      if (T < MN.CH && motes.length < 26 && r(0, 1) < dt * 50) motes.push({ d: r(0, TAU), r0: r(30, 54), t: 0, life: r(0.2, 0.34), c: r(0, 1) < 0.5 ? 3 : 4 });
      for (let i = motes.length - 1; i >= 0; i--) { motes[i].t += dt; if (motes[i].t >= motes[i].life) motes.splice(i, 1); }
      if (T < MN.CH && r(0, 1) < dt * 14) spark(r(-18, 18), -r(0, 10), MOON[3], r(-6, 6), -r(20, 40), 0.5, 1);
      for (const b of beams) {
        const a = T - (MN.CH + b.i * MN.GAP);
        if (!b.hit) {
          const [x, y] = trackAt(o.crowd.tracks[b.id], f); b.tx = x; b.ty = y; b.tcy = y + cyOff;
          const u = clamp(a / MN.FLY, 0, 1), w = 0.3 * u + 0.7 * u * u, cx = b.tx * 0.25 + b.side * 26, cy = Math.min(SY, b.tcy) - MN.ARC - Math.abs(b.tx) * 0.12;
          b.x = 2 * (1 - w) * w * cx + w * w * b.tx; b.y = (1 - w) * (1 - w) * SY + 2 * (1 - w) * w * cy + w * w * b.tcy;
          b.hist.push([b.x, b.y]); if (b.hist.length > 7) b.hist.shift();
          if (a >= MN.FLY) {
            b.hit = true; b.h0 = T;
            burstPm(b.tx, b.tcy, 'Spark', 6, 120, 0.5, 120); burstPm(b.tx, b.tcy, 'starS', 5, 90, 0.45, 0);
            for (let q = 0; q < 10; q++) spark(b.tx, b.tcy, q % 3 ? MOON[4] : MOON[2], r(-130, 130), -r(30, 150), r(0.3, 0.5), q % 3 ? 1 : 2);
            for (let q = 0; q < 4; q++) { const d = q / 4 * TAU + r(-0.3, 0.3); b.puffs.push({ x: b.tx + Math.cos(d) * 6, y: b.ty - 4, vx: Math.cos(d) * 40, vy: Math.sin(d) * 14 - 10, t: 0, life: r(0.35, 0.5) }); }
          }
        } else { b.x = b.tx; b.y = b.tcy; }
        for (let q = b.puffs.length - 1; q >= 0; q--) { const p = b.puffs[q]; p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.pow(0.15, dt); if (p.t >= p.life) b.puffs.splice(q, 1); }
      }
      if (st % 2 === 1 && F.length < o.frames) F.push({ T, motes: motes.map(q => ({ ...q })), parts: parts.map(q => ({ ...q })), beams: beams.map(b => ({ ...b, hist: b.hist.map(h => h.slice()), puffs: b.puffs.map(p => ({ ...p })) })) });
      for (const q of parts) { q.t += dt; q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt; if (q.vr) q.rot += q.vr * dt; }
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i].t >= parts[i].life) parts.splice(i, 1);
    }
    return { frames: F, cfg: { R, N, tEnd, fc: o.fc } };
  }

  function drawFrame(g, sim, n) {
    if (n >= sim.frames.length) return;
    const F = sim.frames[n], T = F.T, R = sim.cfg.R, tEnd = sim.cfg.tEnd, tt = T, sx = 0, sy = SY;
    // ---- ground layer: caster seal, warning marks, landing rings ----
    {
      const f = Math.min(1, T / 0.12) * (1 - clamp((T - tEnd) / 0.3, 0, 1));
      if (f > 0) {
        g.globalAlpha = 0.22 * f; disc(g, 0, 1, 32, MOON[1]); g.globalAlpha = 0.28 * f; disc(g, 0, 1, 20, MOON[2]); g.globalAlpha = f; rg(g, 0, 0, 27, MOON[0], 4); rg(g, 0, 0, 27, MOON[3], 2);
        for (let i = 0; i < 8; i++) { const d = tt * 1.6 + i * TAU / 8, x = Math.cos(d) * 27, y = Math.sin(d) * 27 * 0.62; pm(g, i % 2 ? 'Spark' : 'Cres', MOON, x, y, 1); }
        g.globalAlpha = 1;
        // the caster stands above its own ground seal: cut the sprite silhouette out of the seal so the live sprite shows through
        g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000000';
        for (const [y, x0, x1] of HERO) g.fillRect(Math.round(x0 + 1), y, Math.round(x1 - x0 - 2), 1);
        g.globalCompositeOperation = 'source-over';
      }
    }
    for (const b of F.beams) {
      if (!b.hit) {
        const a = T - (MN.CH + b.i * MN.GAP), u = clamp(a / MN.FLY, 0, 1); g.globalAlpha = 0.4 * (0.12 + 0.25 * u); disc(g, b.tx, b.ty, 6 + R * 0.4 * u, MOON[2]);
        g.globalAlpha = 0.85 * u; rg(g, b.tx, b.ty, R * (1.15 - 0.15 * u), MOON[3], 2); g.globalAlpha = 1; continue;
      }
      const v = T - b.h0, f = 1 - clamp(v / 0.5, 0, 1); if (f <= 0) continue;
      g.globalAlpha = 0.35 * f; disc(g, b.tx, b.ty, R * 0.8, MOON[2]); g.globalAlpha = 0.4 * f; disc(g, b.tx, b.ty, R * 0.45, MOON[3]);
      const rr = 6 + R * out3(v / 0.35); g.globalAlpha = f; rg(g, b.tx, b.ty, rr + 2, MOON[0], 4); rg(g, b.tx, b.ty, rr, MOON[3], 2); rg(g, b.tx, b.ty, Math.max(2, rr * 0.6), MOON[2], 2);
      for (let q = 0; q < 10; q++) if ((q + Math.floor(tt * 10)) % 3) { const d = q / 10 * TAU + hsh(q, 7), r2 = R * (0.3 + 0.6 * hsh(q, 2)); pxR(g, b.tx + Math.cos(d) * r2, b.ty + Math.sin(d) * r2 * 0.62, 2, q % 2 ? MOON[4] : MOON[3]); }
      g.globalAlpha = 1;
    }
    // ---- air layer: charge (sky column, motes, sphere) ----
    {
      const t = T, fade = 1 - clamp((t - tEnd) / 0.22, 0, 1);
      if (fade > 0) {
        const u = clamp(t / MN.CH, 0, 1), x = sx, y = sy;
        if (t < MN.CH + 0.1) {
          const f = Math.min(1, t / 0.1) * (1 - clamp((t - MN.CH) / 0.1, 0, 1)), w = 4 + Math.round(u * 3) * 2, top = y - 220;
          g.globalAlpha = 0.22 * f; g.fillStyle = SKY[2]; g.fillRect(Math.round(x - w / 2 - 3), top, w + 6, Math.round(y - top));
          g.globalAlpha = 0.45 * f; g.fillStyle = SKY[3]; g.fillRect(Math.round(x - w / 2), top, w, Math.round(y - top));
          g.globalAlpha = 0.8 * f; g.fillStyle = '#ffffff'; g.fillRect(Math.round(x) - 1, top, 2, Math.round(y - top));
          for (let j = 0; j < 6; j++) { const q = (tt * 1.8 + j / 6) % 1; pxR(g, x + (hsh(j, 3) - 0.5) * (w + 6), top + q * (y - top), 2, j % 2 ? SKY[4] : MOON[3]); }
        }
        for (const q of F.motes) {
          const v = q.t / q.life, rr = q.r0 * (1 - out3(v)), xx = x + Math.cos(q.d + v * 1.4) * rr, yy = y + Math.sin(q.d + v * 1.4) * rr * 0.8;
          g.globalAlpha = 0.4 + 0.6 * v; pxR(g, xx, yy, 2, MOON[q.c]); g.globalAlpha *= 0.5; pxR(g, x + Math.cos(q.d + v * 1.4) * (rr + 4), y + Math.sin(q.d + v * 1.4) * (rr + 4) * 0.8, 2, MOON[2]);
        }
        const rel = t > MN.CH ? clamp((t - MN.CH) / (tEnd - MN.CH + MN.GAP), 0, 1) : 0;
        let idx = u < 0.25 ? 0 : u < 0.5 ? 1 : u < 0.8 ? 2 : 3; if (rel > 0) idx = Math.max(0, 3 - Math.floor(rel * 3.2));
        const rr = 4 + idx * 2, pul = Math.sin(tt * 18) > 0 ? 1 : 0, fired = t >= MN.CH && ((t - MN.CH) % MN.GAP) < 0.03;
        g.globalAlpha = 0.18 * fade; disc(g, x, y, rr * 2 + 12 + pul * 2, MOON[1], 0.9); g.globalAlpha = 0.3 * fade; disc(g, x, y, rr * 2 + 6, MOON[2], 0.9); g.globalAlpha = 0.35 * fade; disc(g, x, y, rr * 2 + 2, MOON[3], 0.9);
        g.globalAlpha = fade; pm(g, MOONS[idx], MOON, x, y, 2); if (fired) { g.globalAlpha = 0.8 * fade; disc(g, x, y, rr * 2, '#ffffff', 0.9); }
        for (let j = 0; j < 4; j++) { if (((tt * 8 + j * 1.7) | 0) % 3) continue; const d = j * TAU / 4 + tt * 0.8; g.globalAlpha = fade; pm(g, 'Spark', MOON, x + Math.cos(d) * (rr * 2 + 10), y + Math.sin(d) * (rr * 2 + 8), 2); }
        g.globalAlpha = 1;
      }
    }
    // ---- air layer: beams ----
    for (const b of F.beams) {
      if (!b.hit) {
        if (T < MN.CH + b.i * MN.GAP) continue; // the beam head exists only after its launch
        for (let j = 0; j < b.hist.length; j++) { const h = b.hist[j], q = (j + 1) / b.hist.length, s = 2 + Math.round(q * 2) * 2; g.globalAlpha = 0.35 + 0.5 * q; pxR(g, h[0], h[1], s + 2, MOON[1]); pxR(g, h[0], h[1], s, q > 0.6 ? MOON[4] : MOON[3]); }
        g.globalAlpha = 0.35; disc(g, b.x, b.y, 10, MOON[2], 0.9); g.globalAlpha = 1; pm(g, 'Moon3', MOON, b.x, b.y, 2); if (((tt * 14) | 0) % 2) pm(g, 'Spark', MOON, b.x - 4, b.y - 5, 1);
        continue;
      }
      for (const p of b.puffs) { const u = p.t / p.life; g.globalAlpha = 0.5 * Math.min(1, u * 8) * (1 - u); disc(g, p.x, p.y, 5 + (u > 0.55 ? 4 : u > 0.25 ? 2 : 0), MOON[3], 0.8); }
      g.globalAlpha = 1; const v = T - b.h0;
      if (v < 0.22) {
        const q = 1 - v / 0.22, w = Math.max(2, Math.round(q * 6) * 2), top = b.tcy - 180, h = Math.round(b.ty - top);
        g.globalAlpha = 0.45 * q; g.fillStyle = MOON[2]; g.fillRect(Math.round(b.tx - w / 2 - 3), top, w + 6, h); g.globalAlpha = 0.85 * q; g.fillStyle = MOON[3]; g.fillRect(Math.round(b.tx - w / 2), top, w, h);
        g.globalAlpha = q; g.fillStyle = '#ffffff'; g.fillRect(Math.round(b.tx) - 1, top, 2, h);
      }
      if (v < 0.14) { g.globalAlpha = 1 - v / 0.14; disc(g, b.tx, b.tcy, 16, MOON[3], 0.9); disc(g, b.tx, b.tcy, 8, '#ffffff', 0.9); }
      if (v < 0.2) {
        const k = v / 0.2, rr = (8 + k * 14) * 1.3; g.globalAlpha = Math.max(0, 1 - k);
        for (let i = 0; i < 8; i++) { const an = i / 8 * TAU + 0.2, r2 = i % 2 ? rr * 0.55 : rr; line(g, b.tx, b.tcy, b.tx + Math.cos(an) * r2, b.tcy + Math.sin(an) * r2, MOON[3], 3, 2); }
        disc(g, b.tx, b.tcy, 5 * 1.3 * (1 - k), '#ffffff', 1);
      }
      if (v < 0.5) { g.globalAlpha = 1 - v / 0.5; pm(g, 'Cres', MOON, b.tx + b.side * 6, b.tcy - 14 - v * 40, 2); }
      g.globalAlpha = 1;
    }
    // ---- particles ----
    for (const q of F.parts) { const al = Math.min(1, (q.life - q.t) / q.life * 1.6); if (q.pm) pm(g, q.pm, MOON, q.x, q.y, 2, q.rot, al); else { g.globalAlpha = al; pxR(g, q.x, q.y, q.size * 2, q.col); } }
    g.globalAlpha = 1;
  }
  window.MoonRecipe = { simulate, drawFrame };
})();
