/* Mega 530 drill run effect, procedural recipe v8 (own implementation from the decoded recipe; retimed to the accepted reference: cones rise at f165 and hold to f215, crater only from f215).
 * World units relative to the caster feet; caller applies the camera scale. Deterministic. T = seconds since cast.
 * cfg.fr[i] = foe positions (caster-relative) at 60 fps from the cast, cfg.N = stop count, cfg.R = radius. */
(() => {
  'use strict';
  const ST = ['#141820', '#4a5262', '#8e98a8', '#d4dae4', '#ffffff'], DI = ['#2a1808', '#5e3c1e', '#8e6036', '#c49058', '#ecc488'];
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), TAU = Math.PI * 2;
  const hsh = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const out3 = u => 1 - Math.pow(1 - clamp(u), 3);
  const SPD = 560;
  // 1.45 preprod: shape scale for the drill, cones and stop/crater radius (contact reads these same painted shapes).
  const S = 1;
  let g;
  const A = a => { g.globalAlpha = clamp(a); };
  const rect = (x, y, w, h, c, a = 1) => { A(a); g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };
  const px = (x, y, s, c, a = 1) => rect(x - s / 2, y - s / 2, s, s, c, a);
  const disc = (x, y, r, c, a = 1, sq = 0.62) => { r = Math.round(r); A(a); g.fillStyle = c; const ry = Math.max(1, sq * r); for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const k = (dy + 1) / ry, w = Math.round(r * Math.sqrt(Math.max(0, 1 - k * k))); g.fillRect(Math.round(x) - w, Math.round(y + dy), w * 2, 2); } };
  const rg = (x, y, r, c, s = 3, a = 1) => { const n = Math.max(16, Math.round(TAU * r * 1.62 / 2 / (0.8 * s))); for (let q = 0; q < n; q++) { const an = q / n * TAU; px(x + Math.cos(an) * r, y + Math.sin(an) * r * 0.62, s, c, a); } };
  const seg = (x0, y0, x1, y1, c, s, a = 1) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / s)); for (let i = 0; i <= n; i++) px(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, s, c, a); };
  const spark = (x, y, c, k, s = 1) => { px(Math.round(x / 2) * 2, Math.round(y / 2) * 2, 2 * s, c, k > 0.66 ? 1 : k > 0.33 ? 0.66 : 0.33); };
  const burst = (x, y, n, vxr, vy0, vy1, life, v, seed, colf, sizef) => { if (v < 0 || v >= life) return; const dr = Math.pow(0.9, 60 * v), tau = (1 - dr) / (-Math.log(0.9) * 60) * 60; for (let s = 0; s < n; s++) { const vx = (hsh(s, seed) * 2 - 1) * vxr, vy = vy0 + (vy1 - vy0) * hsh(s, seed + 1); spark(x + vx * tau / 60, y + vy * tau / 60, colf(s), 1 - v / life, sizef(s)); } };
  function plan(cfg) {
    if (cfg._plan) return cfg._plan;
    const fr = cfg.fr, N = cfg.N || 4, R = cfg.R || 57.5, fa = i => fr[Math.min(fr.length - 1, Math.max(0, i))], F0 = fa(0);
    const skip = new Set(), pts = [[0, 0]], ids = [];
    for (let i = 0; i < N; i++) {
      const cand = F0.map((p, k) => [p, k]).filter(([p, k]) => !skip.has(k) && Math.hypot(p[0], p[1]) <= 300), step = Math.max(1, Math.floor(cand.length / 30));
      let best = -1, bc = -1; for (let j = 0; j < cand.length; j += step) { const c = F0.filter(q => Math.hypot(cand[j][0][0] - q[0], cand[j][0][1] - q[1]) <= 60).length; if (c > bc) { bc = c; best = cand[j][1]; } }
      if (best < 0) { const nr = F0.map((p, k) => [Math.hypot(p[0], p[1]), k]).filter(a => a[0] <= 300).sort((a, b) => a[0] - b[0])[0]; if (!nr) break; best = nr[1]; }
      F0.forEach((p, k) => { if (Math.hypot(p[0] - F0[best][0], p[1] - F0[best][1]) <= 70) skip.add(k); });
      pts.push([F0[best][0], F0[best][1]]); ids.push(best);
    }
    const legs = []; let t0 = 0;
    for (let i = 0; i + 1 < pts.length; i++) { const d = Math.max(0.12, Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) / SPD); legs.push({ t0, dur: d, a: pts[i].slice(), b: pts[i + 1].slice() }); t0 += d; }
    // re-aim: when a leg ends the next stop moves to its enemy's current position (leg duration stays fixed)
    for (let i = 0; i < legs.length; i++) { if (i) legs[i].a = legs[i - 1].b.slice(); const e = fa(Math.round((legs[i].t0) * 60))[ids[i]]; if (i + 1 < legs.length || true) { const ee = fa(Math.round((legs[i].t0 + legs[i].dur) * 60))[ids[i]]; legs[i].b = [ee[0], ee[1]]; void e; } }
    return (cfg._plan = { ids, R, legs, T: t0, last: legs.length ? legs[legs.length - 1].b : [0, 0], rot: legs.map((_, i) => hsh(i, 21)) });
  }
  function pos(P, t) { for (const l of P.legs) if (t < l.t0 + l.dur) { const u = clamp((t - l.t0) / l.dur); return [l.a[0] + (l.b[0] - l.a[0]) * u, l.a[1] + (l.b[1] - l.a[1]) * u, Math.atan2(l.b[1] - l.a[1], l.b[0] - l.a[0])]; } const l = P.legs[P.legs.length - 1]; return [l.b[0], l.b[1], Math.atan2(l.b[1] - l.a[1], l.b[0] - l.a[0])]; }
  function drill(dx, dy, dir, tt) {
    const x = Math.round(dx), y = Math.round(dy) - Math.round(12 * S); disc(dx, dy + 2, 13 * S, '#000000', 0.3);
    const ring = (j, f) => { const w = Math.max(1, Math.round(13 * S * (1 - j / (34 * S)))), cx = x + Math.cos(dir) * (j - 12 * S), cy = y + Math.sin(dir) * (j - 12 * S) * 0.7; f(cx, cy, w); };
    const J = Math.round(32 * S / 2) * 2;
    for (let j = 0; j <= J; j += 2) ring(j, (cx, cy, w) => rect(cx - w - 2, cy - w - 2, 2 * w + 4, 2 * w + 4, ST[0]));
    for (let j = 0; j <= J; j += 2) ring(j, (cx, cy, w) => rect(cx - w, cy - w, 2 * w, 2 * w, Math.floor((j + tt * 160) / (6 * S)) % 2 ? ST[3] : ST[2]));
    for (let j = 0; j <= J; j += 4) ring(j, (cx, cy, w) => rect(cx - w + 1, cy - w + 1, 2, 2, ST[4]));
    for (let q = 0; q < 4; q++) { const b = q * Math.PI / 2 + tt * 20; px(x - Math.cos(dir) * 12 * S + Math.cos(b) * 9 * S - 3, y - Math.sin(dir) * 8 * S + Math.sin(b) * 6 * S - 3, 6 * S, q % 2 ? '#c8323c' : '#8a1f26'); }
  }
  // Collision reads the actual travelling painter; no parallel width or enlarged hit shape.
  function drillRects(P, T) {
    if (T < 0 || T >= P.T) return [];
    const before = g, rects = [];
    g = { globalAlpha: 1, fillRect(x, y, w, h) { if (this.globalAlpha > 0 && w > 0 && h > 0) rects.push([x, y, w, h]); } };
    try { drill(...pos(P, T), T); } finally { g = before; }
    return rects;
  }
  function vortex(c, rr, a, tt) {
    disc(c[0], c[1], rr, DI[2], a); disc(c[0], c[1], 0.75 * rr, DI[1], a); disc(c[0], c[1], 0.35 * rr, DI[0], a);
    [[0.3, 10, 7], [0.58, 14, 5.5], [0.86, 18, 4]].forEach(([k, n, w], r) => { for (let q = 0; q < n; q++) { const an = q / n * TAU + tt * w; rect(c[0] + Math.cos(an) * rr * k - 2, c[1] + Math.sin(an) * rr * k * 0.62 - 1, 4, 2, r === 2 ? DI[4] : DI[3], a); } });
  }
  // The same already-drawn stop ring supplies the live bounce contact envelope.
  function stopRing(P, T, i) {
    const l = P.legs[i], v = T - (l.t0 + l.dur);
    return i < P.legs.length - 1 && v >= 0 && v < 0.4 ? { point: l.b, radius: 8 * S + P.R * S * out3(v / 0.4), alpha: 1 - v / 0.4 } : null;
  }
  function drawFrame(ctx, T, cfg) {
    g = ctx; g.imageSmoothingEnabled = false; g.save();
    const P = plan(cfg), R = P.R * S, tt = T;
    if (!P.legs.length) { g.restore(); return; }
    const tC = (165 - 40) / 60, tGey = (215 - 40) / 60, tSink = tGey, c0 = cfg.anchor || P.last, c = c0; // cones f165-f215; crater starts at f215, on the last enemy stop
    // v7: grey drill cones on dirt pedestals at every stop (REF f165-f210: 4-5 large cones, ring marks), shrink into the ground at the geyser
    P.legs.map((l, i) => [l, i]).sort((p, q) => p[0].b[1] - q[0].b[1]).forEach(([l, i]) => { const v = T - (tC + 0.03 * i); if (v < 0 || T > tGey + 0.3) return;
      const rise = out3(v / 0.14), sink = T > tGey ? 1 - clamp((T - tGey) / 0.3) : 1, k = rise * sink, X = l.b[0], Y = l.b[1], pr = 0.62 * R * clamp(v / 0.1) * (0.6 + 0.4 * sink);
      rg(X, Y, pr * 1.28, ST[3], 3, 0.55 * sink); disc(X, Y, pr, DI[0], sink); disc(X, Y, pr - 3, DI[1], sink); disc(X, Y, pr * 0.8, DI[2], sink); disc(X, Y - 2, pr * 0.55, DI[1], sink);
      const H = 66 * S * k, W = Math.round(27 * S);
      for (let y = 0; y < H; y += 2) { const w = Math.max(1, Math.round(W * (1 - y / H))), band = Math.floor(y / 6) % 2, cc = band ? ST[2] : ST[3];
        rect(X - w - 2, Y - 6 * S - y, 2 * w + 4, 2, ST[0], sink); rect(X - w, Y - 6 * S - y, 2 * w, 2, cc, sink); rect(X - w, Y - 6 * S - y, Math.max(2, Math.round(w * 0.35)), 2, ST[4], 0.55 * sink); }
      for (let q = 0; q < 4; q++) px(X + (-22 + q * 15) * S, Y + 2 + (q % 2) * 3, 4 * S, '#c8323c', sink); });
    // star cracks (ground)
    P.legs.forEach((l, i) => { if (i === P.legs.length - 1) return; const v = T - (l.t0 + l.dur); if (v < 0) return; const f = clamp(1 - (v - 0.6) / 0.8), gg = clamp(v / 0.12);
      for (let q = 0; q < 6; q++) { const b = q * Math.PI / 3 + P.rot[i], L = (0.55 * R + 8 * (q % 2)) * gg, mx = l.b[0] + Math.cos(b) * 0.6 * L, my = l.b[1] + Math.sin(b) * 0.36 * L; seg(l.b[0], l.b[1], mx, my, DI[0], 2, f); seg(mx, my, l.b[0] + Math.cos(b + 0.25) * L, l.b[1] + Math.sin(b + 0.25) * 0.6 * L, DI[1], 2, f); }
      const contact = stopRing(P, T, i); if (contact) rg(contact.point[0], contact.point[1], contact.radius, ST[3], 3, f * contact.alpha); });
    if (T >= tSink && T < tGey + 0.4) { const v = T - tSink, rr = 1.1 * R * clamp(v / 0.25), a = T < tGey ? 1 : 1 - (T - tGey) / 0.4; vortex(c, rr, a, tt);
      if (T < tGey) { px(c[0] - 4, c[1] - 6 + Math.min(4, 8 * v), 8, Math.floor(tt * 30) % 2 ? ST[3] : ST[1]); for (let i = 0; i < 16; i++) { const t0 = tSink + hsh(i, 3) * 0.9, a2 = T - t0; if (a2 < 0 || a2 > 0.4) continue; spark(c[0] + (hsh(i, 4) * 2 - 1) * R, c[1] + (hsh(i, 5) * 2 - 1) * 0.5 * R - (10 + 30 * hsh(i, 6)) * a2, DI[3], 1 - a2 / 0.4); } } }
    if (T >= tGey) { const v = T - tGey, u = v / 0.6; if (v < 0.6) { rg(c[0], c[1], 10 + 1.15 * R * out3(u), DI[4], 3, 1 - u); rg(c[0], c[1], 6 + 0.7475 * R * out3(u), ST[3], 3, 1 - u); }
      for (let s = 0; s < 14; s++) { const an = s / 14 * TAU + (hsh(s, 7) - 0.5) * 0.4, sp = 90 + 120 * hsh(s, 8), vz = 220 + 160 * hsh(s, 9), sz = 2 + (hsh(s, 10) > 0.5 ? 1 : 0); const x = c[0] + Math.cos(an) * sp * v, y = c[1] + Math.sin(an) * sp * 0.55 * v, z = Math.max(0, vz * v - 450 * v * v); disc(x, y, sz + 1, '#000000', 0.25); } }
    // lingering crater scar and rising dust after the geyser (round 2 knob: ground crater plus dust, about 1.6 s)
    if (T >= tGey) { const v = T - tGey, CL = 1.6, fa = v < CL - 0.4 ? 1 : clamp((CL - v) / 0.4);
      if (v < CL) { const rr = 1.25 * R * clamp(0.5 + v / 0.2, 0, 1);
        disc(c[0], c[1], rr, DI[1], fa); disc(c[0], c[1], 0.78 * rr, DI[0], fa); disc(c[0], c[1], 0.45 * rr, '#120a04', fa);
        for (let s = 0; s < 18; s++) { const an = s / 18 * TAU + hsh(s, 51) * 0.3, d = rr * (0.9 + 0.25 * hsh(s, 52)); px(c[0] + Math.cos(an) * d, c[1] + Math.sin(an) * d * 0.62, 2 + (s % 3 === 0 ? 2 : 0), s % 2 ? DI[2] : DI[3], fa); }
        for (let p = 0; p < 56; p++) { const t0 = 0.05 + 0.9 * hsh(p, 61), a = v - t0; if (a < 0 || a > 1.4) continue; const u = a / 1.4, an = hsh(p, 62) * TAU, sp = 18 + 34 * hsh(p, 63), sz = 4 + Math.round(6 * u) * 2;
          px(c[0] + Math.cos(an) * sp * out3(u) * 1.2, c[1] + Math.sin(an) * sp * out3(u) * 0.62 - 30 * u - 8, sz, p % 2 ? '#a89070' : '#c8b08c', (1 - u) * 0.85 * fa); } } }
    // air layer: fly
    if (T < P.T) { const [dx, dy, dir] = pos(P, T);
      for (let k = 17; k >= 0; k--) { const tq = T - (k + 1) / 60; if (tq < 0) continue; const q = pos(P, tq), i = 17 - k; rect(q[0] + Math.cos(tq * 40) * 8 - 1, q[1] - 12 + Math.sin(tq * 40) * 5, 3, 2, i % 2 ? ST[3] : ST[2], i / 18 * 0.9); }
      drill(dx, dy, dir, tt);
      for (let i = 0; i < 30; i++) { const t0 = hsh(i, 11) * T, a = T - t0; if (a > 0.35) continue; const q = pos(P, t0); spark(q[0] + (hsh(i, 12) * 12 - 6) + (hsh(i, 13) * 160 - 80) * a * 0.5, q[1] - 10 + (hsh(i, 14) * 8 - 4) + (-90 + 70 * hsh(i, 15)) * a * 0.5, i % 2 ? ST[3] : ST[2], 1 - a / 0.35); } }
    P.legs.forEach((l, i) => { const v = T - (l.t0 + l.dur); if (i < P.legs.length - 1) burst(l.b[0], l.b[1] - 8, 12, 200, -240, -60, 0.5, v, 31 + i, s => s % 2 ? ST[3] : DI[3], s => s % 3 === 0 ? 2 : 1); });
    if (T >= tGey) { const v = T - tGey;
      if (v < 0.35) { const u = v / 0.35, h = 110 * out3(1.6 * u), w = Math.round(22 * (1 - u)) + 4; rect(c[0] - w / 2 - 3, c[1] - h, w + 6, h, DI[1], 1 - u); rect(c[0] - w / 2, c[1] - h, w, h, DI[3], 1 - u); rect(c[0] - 2, c[1] - h, 3, h, DI[4], 1 - u); }
      for (let s = 0; s < 14; s++) { const an = s / 14 * TAU + (hsh(s, 7) - 0.5) * 0.4, sp = 90 + 120 * hsh(s, 8), vz = 220 + 160 * hsh(s, 9), sz = 2 + (hsh(s, 10) > 0.5 ? 1 : 0); const x = c[0] + Math.cos(an) * sp * v, y = c[1] + Math.sin(an) * sp * 0.55 * v, z = Math.max(0, vz * v - 450 * v * v), bx = Math.round(x) - sz, by = Math.round(y - z) - sz - 1, bw = 2 * sz;
        rect(bx, by, bw, bw, DI[0]); rect(bx + 2, by + 2, bw - 2, bw - 2, s % 3 ? DI[2] : DI[1]); rect(bx + sz, by + sz, sz - 1, 1, DI[4]); }
      burst(c[0], c[1] - 10, 20, 240, -340, -100, 0.6, v, 41, s => s % 3 ? DI[3] : ST[3], s => s % 4 === 0 ? 2 : 1); }
    g.restore();
  }
  // seconds from the cast (reference frame minus 40, 60 fps): drill spin f140-f164, dive f165-f214, geyser f215, scar and dust to about 1.6 s later
  const timing = Object.freeze({ spin: (140 - 40) / 60, dive: (165 - 40) / 60, geyser: (215 - 40) / 60, end: (215 - 40) / 60 + 2.0 });
  // Scene and contact must use the same integer world translation before applying recipe scale.
  const worldOrigin = (origin, lift = 0) => ({ x: Math.round(origin.x), y: Math.round(origin.y - lift + 24) });
  (typeof window !== 'undefined' ? window : globalThis).Recipe530 = { drawFrame, plan, timing, stopRing, worldOrigin, drillRects };
})();
