/* Mega 302 gem beams, live recipe (own implementation; port of tools/mega-302-reference/recipe.js constants and drawing, decoded values in the internal report RECIPE.md).
 * Unlike the baked recipe this one runs against the LIVE enemies: every beam is aimed at a real enemy, the bounce chain jumps from enemy to enemy
 * (nearest enemy this beam has not hit within BOUNCE_R of the last hit), and every impact is stored at the world point where it landed.
 * World units; y is screen y (entity y minus G.LIFT). Timeline (s from the cast): the gem lights up for CH, then N beams fire GAP apart (grow GROW, show SHOW, fade FADE).
 * HOPS = enemies a single beam strikes in a chain: 2, exactly the reference move (owner 17.11: bounces between enemies, reproduced 1:1, rule 9). One value. */
(() => {
  'use strict';
  const GEM = ['#2a0410', '#8a0a24', '#e0203a', '#ff8a8a', '#ffffff'], GEMV = ['#12081e', '#3a1a5a', '#7a4ab0', '#c8a8f0', '#ffffff'];
  const GM = { CH: 0.34, GAP: 0.07, GROW: 0.05, VIS: 0.03, SHOW: 0.1, FADE: 0.12, BOUNCE_R: 170, HOPS: 2, TG_R: 270, W: 9, GX: 0, GY: -25, OFF: 24, CY: -31, BY: -10 };
  const SHADE = { o: 0, d: 1, m: 2, l: 3, w: 4 }, TAU = Math.PI * 2, PI = Math.PI, PART_CAP = 400;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = u => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); }, out3 = u => 1 - Math.pow(1 - clamp(u, 0, 1), 3);
  const hsh = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const blankMap = (w, h) => Array.from({ length: h }, () => Array(w).fill('.'));
  function outline(g) {
    const h = g.length, w = g[0].length, E = (x, y) => x < 0 || y < 0 || x >= w || y >= h || g[y][x] === '.', ed = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (g[y][x] !== '.' && (E(x - 1, y) || E(x + 1, y) || E(x, y - 1) || E(x, y + 1))) ed.push([x, y]);
    for (const [x, y] of ed) g[y][x] = 'o';
    return g.map(r => r.join(''));
  }
  function gemMap(w, h) {
    const g = blankMap(w, h), cx = (w - 1) / 2, cy = (h - 1) / 2, T = ['d', 'm', 'l', 'w'];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x - cx) / (w / 2), v = (y - cy) / (h / 2), rr = u * u + v * v; if (rr > 1.02) continue;
      if (rr < 0.16) { g[y][x] = u + v < -0.15 ? 'w' : 'l'; continue; }
      if (rr < 0.26) { g[y][x] = u + v < 0 ? 'l' : 'm'; continue; }
      const sec = Math.floor((Math.atan2(v, u) + PI) / (TAU / 8)) % 8, lit = -(u + v);
      let ti = (lit > 0.35 ? 2 : lit > -0.35 ? 1 : 0) + (sec % 2 ? 0 : 1);
      if (rr > 0.78) ti -= 1;
      g[y][x] = T[clamp(ti, 0, 3)];
    }
    return outline(g);
  }
  const MAPS = {
    m4Spark: ['...o...', '..olo..', '..olo..', 'oolwloo', '..olo..', '..olo..', '...o...'],
    m4Glint: ['....o....', '....w....', '....w....', '...olo...', 'owwlwlwwo', '...olo...', '....w....', '....w....', '....o....'],
    m4GemS: gemMap(7, 5), m4Shard: ['.o.', 'owo', 'olo', 'omo', 'odo', '.o.'], m4ShardB: ['oo..', 'olo.', '.olo', '..oo'], starS: ['.o.', 'olo', '.o.']
  };
  const cache = new Map(), DISCS = new Map();
  function pm(g, name, P, x, y, s = 2, rot = 0, alpha = 1) {
    const key = name + P[0] + P[2] + P[4]; let c = cache.get(key);
    if (!c) { const m = MAPS[name], h = m.length, w = Math.max(...m.map(r => r.length)); c = document.createElement('canvas'); c.width = w; c.height = h; const x2 = c.getContext('2d');
      m.forEach((row, j) => [...row].forEach((ch, i) => { if (SHADE[ch] != null) { x2.fillStyle = P[SHADE[ch]]; x2.fillRect(i, j, 1, 1); } })); cache.set(key, c); }
    g.save(); g.globalAlpha *= alpha; g.imageSmoothingEnabled = false; g.translate(Math.round(x), Math.round(y)); if (rot) g.rotate(rot); g.drawImage(c, -c.width * s / 2, -c.height * s / 2, c.width * s, c.height * s); g.restore();
  }
  const pxR = (g, x, y, s, c) => { g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  function line(g, x0, y0, x1, y1, col, s = 2, step = 2) { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step)); g.fillStyle = col; for (let i = 0; i <= n; i++) { const t = i / n; g.fillRect(Math.round(x0 + (x1 - x0) * t - s / 2), Math.round(y0 + (y1 - y0) * t - s / 2), s, s); } }
  function disc(g, x, y, r, col, sq = 0.62) {
    r = Math.round(r); if (!(r >= 1)) return; const key = r + '|' + sq + '|' + col; let c = DISCS.get(key);
    if (!c) { const ry = Math.max(1, r * sq); c = document.createElement('canvas'); c.width = r * 2; c.height = Math.max(2, Math.ceil(ry) * 2 + 2); const q = c.getContext('2d'); q.fillStyle = col; const mid = c.height / 2;
      for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const yc = dy + 1, w = Math.round(r * Math.sqrt(Math.max(0, 1 - (yc / ry) * (yc / ry)))); if (w > 0) q.fillRect(r - w, mid + dy, w * 2, 2); } c.mid = mid; DISCS.set(key, c); }
    g.drawImage(c, Math.round(x) - r, Math.round(y) - c.mid);
  }
  function rg(g, x, y, r, col, s = 3, sq = 0.62) { if (!(r > 1)) return; g.fillStyle = col; const n = Math.max(16, Math.round(TAU * r * (1 + sq) / 2 / (s * 0.8))); for (let i = 0; i < n; i++) { const a = i / n * TAU; g.fillRect(Math.round(x + Math.cos(a) * r - s / 2), Math.round(y + Math.sin(a) * r * sq - s / 2), s, s); } }
  const alive = e => !!e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);

  /* env: { origin() -> {x,y} caster point (screen y), ground(e) -> {x,y} enemy ground point (screen y), enemies() -> live enemy list,
            random(), onHit(hit) optional }. targets: the enemies chosen at the cast, in beam order (nearest first). */
  function create(env, N, targets) {
    const rnd = env.random || Math.random, r = (a, b) => a + (b - a) * rnd();
    const c = { t: 0, N, tEnd: GM.CH + (N - 1) * GM.GAP + GM.GROW, beams: [], parts: [], fires: [], done: false, shown: false };
    for (let i = 0; i < N; i++) c.beams.push({ i, t0: GM.CH + i * GM.GAP, segs: [], hits: new Set(), n: 0, go: false, dead: false });
    const spark = (x, y, col, vx, vy, life, s) => c.parts.push({ t: 0, x, y, vx, vy, g: 0, life, s: s * 2, col });
    const burstPm = (x, y, name, P, n, sp, life, g) => { for (let i = 0; i < n; i++) { const a = r(0, TAU), v = r(sp * 0.4, sp); c.parts.push({ t: 0, pm: name, P, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - (g ? 30 : 0), g, life, s: 2, rot: r(0, TAU), vr: r(-6, 6) }); } };
    const body = e => { const p = env.ground(e); return { x: p.x, y: p.y + GM.BY }; };
    const addSeg = (b, x0, y0, e, first) => { const p = body(e); b.segs.push({ first, rx: x0, ry: y0, x0, y0, x1: p.x, y1: p.y, e, t0: c.t, hit: false }); };
    function strike(b, s) {
      s.hit = true;
      if (alive(s.e)) { const p = body(s.e); s.x1 = p.x; s.y1 = p.y; }
      const gx = s.x1, gy = s.y1 - GM.BY, enemies = env.enemies() || [];
      b.hits.add(s.e); b.n++;
      burstPm(s.x1, s.y1, 'm4Shard', GEM, 4, 120, 0.45, 260); burstPm(s.x1, s.y1, 'm4GemS', GEM, 2, 90, 0.4, 260);
      for (let q = 0; q < 6; q++) spark(s.x1, s.y1, q % 2 ? GEM[4] : GEM[3], r(-110, 110), -r(20, 110), 0.3, q % 3 ? 1 : 2);
      // enemies crossed by the segment: visual shards only here (damage, if any, is the owner module's seam via onHit)
      const dx = s.x1 - s.x0, dy = s.y1 - s.y0, l2 = dx * dx + dy * dy, passed = [];
      for (const o of enemies) {
        if (!alive(o) || o === s.e || b.hits.has(o)) continue;
        const p = env.ground(o), u = l2 ? clamp(((p.x - s.x0) * dx + (p.y + GM.BY - s.y0) * dy) / l2, 0, 1) : 0;
        if (Math.hypot(p.x - (s.x0 + dx * u), p.y + GM.BY - (s.y0 + dy * u)) > (GM.W + 1) / 2) continue;
        b.hits.add(o); passed.push(o); burstPm(p.x, p.y + GM.BY, 'm4ShardB', GEM, 2, 70, 0.35, 220);
      }
      env.onHit?.({ beam: b.i, hop: b.n, target: s.e, passed, x: s.x1, y: s.y1, dir: Math.atan2(dy, dx) });
      if (b.n >= GM.HOPS) return;
      let best = null, bd = GM.BOUNCE_R * GM.BOUNCE_R;
      for (const o of enemies) { if (!alive(o) || b.hits.has(o)) continue; const p = env.ground(o), dd = (p.x - gx) ** 2 + (p.y - gy) ** 2; if (dd < bd) { bd = dd; best = o; } }
      if (best) addSeg(b, s.x1, s.y1, best, false);
    }
    /* the drawn head reaches the target and the impact flash starts at VIS, before the damage tick at GROW */
    c.impactAt = s => s.t0 + GM.VIS; c.strikeAt = s => s.t0 + GM.GROW;
    /* render-keyed lead: while a renderer owns this sim (c.rendered), a segment strikes only on an update after a draw that actually showed
       its impact flash (s.drawn), whatever the update or draw rate. If no draw arrives (hidden tab, settings changed mid-cast) damage
       still lands LATE seconds after GROW, so damage never depends on rendering. Without a renderer the strike is at GROW. */
    const LATE = 0.1; c.rendered = false;
    c.step = dt => {
      if (!(dt > 0)) return;
      dt = Math.min(dt, 0.05); c.t += dt;
      const O = env.origin();
      if (c.t - dt < GM.CH && r(0, 1) < dt * 30) { const d = r(0, TAU), rr = r(26, 40); c.parts.push({ t: 0, pm: r(0, 1) < 0.5 ? 'm4Shard' : 'starS', P: r(0, 1) < 0.7 ? GEM : GEMV, x: O.x + GM.GX + Math.cos(d) * rr, y: O.y + GM.GY + Math.sin(d) * rr * 0.8, vx: -Math.cos(d) * rr * 3.2, vy: -Math.sin(d) * rr * 2.6, life: 0.28, rot: d, vr: 0, s: 1, g: 0 }); }
      for (const b of c.beams) {
        if (c.t < b.t0 || b.dead) continue;
        if (!b.go) {
          b.go = true; c.fires.push(b.t0);
          let e = targets.length ? targets[b.i % targets.length] : null;
          if (!alive(e)) { e = null; let bd = (GM.TG_R + 40) ** 2; for (const o of env.enemies() || []) { if (!alive(o)) continue; const p = env.ground(o), d = (p.x - O.x) ** 2 + (p.y - O.y) ** 2; if (d < bd) { bd = d; e = o; } } }
          if (!e) { b.dead = true; continue; }
          // beam leaves the gem centre straight toward the target body: no radial offset, no skew
          const p = body(e), an = Math.atan2(p.y - (O.y + GM.GY), p.x - (O.x + GM.GX)), ox = GM.GX, oy = GM.GY;
          addSeg(b, ox, oy, e, true);
          for (let q = 0; q < 3; q++) spark(O.x + ox, O.y + oy, q % 2 ? GEM[4] : GEM[3], Math.cos(an) * r(60, 120), Math.sin(an) * r(40, 90), 0.25, 1);
        }
        for (const s of b.segs.slice()) {
          if (s.first) { s.x0 = O.x + s.rx; s.y0 = O.y + s.ry; }
          if (!s.hit) { if (alive(s.e)) { const p = body(s.e); s.x1 = p.x; s.y1 = p.y; } const v = c.t - s.t0; if (v >= GM.GROW && (!c.rendered || s.drawn || v >= GM.GROW + LATE)) strike(b, s); }
        }
      }
      for (const q of c.parts) { q.t += dt; q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt; if (q.vr) q.rot += q.vr * dt; }
      c.parts = c.parts.filter(q => q.t < q.life).slice(-PART_CAP);
      let last = 0; for (const b of c.beams) for (const s of b.segs) last = Math.max(last, s.t0 + GM.GROW + GM.SHOW + GM.FADE);
      const pending = c.beams.some(b => !b.dead && (!b.go || b.segs.some(s => !s.hit)));
      c.done = !pending && c.t > Math.max(c.tEnd + 0.3, last + 0.1) && !c.parts.length;
    };
    /* bounding box of everything drawn, for the caller's scratch canvas */
    c.bounds = () => {
      const O = env.origin(); let x0 = O.x - 60, y0 = O.y - 80, x1 = O.x + 60, y1 = O.y + 40;
      for (const b of c.beams) for (const s of b.segs) for (const [x, y] of [[s.x0, s.y0], [s.x1, s.y1]]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      for (const q of c.parts) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
      return { x0: Math.floor(x0 - 40), y0: Math.floor(y0 - 40), x1: Math.ceil(x1 + 40), y1: Math.ceil(y1 + 40) };
    };
    /* g: context whose origin is the world origin of the bounds' top-left (caller translated). Everything is drawn in world units. */
    c.draw = g => {
      const O = env.origin(), t = c.t, tEnd = c.tEnd, gx = O.x + GM.GX, gy = O.y + GM.GY;
      { const f = Math.min(1, t / 0.1) * (1 - clamp((t - tEnd) / 0.25, 0, 1));
        if (f > 0) { g.globalAlpha = 0.28 * f; disc(g, O.x, O.y + 1, 30, GEM[1]); g.globalAlpha = 0.2 * f; disc(g, O.x, O.y + 1, 18, GEM[2]); g.globalAlpha = 1; } }
      { const u = clamp(t / GM.CH, 0, 1), fade = 1 - clamp((t - tEnd) / 0.22, 0, 1);
        if (fade > 0) {
          const L = 10 + 18 * ease(u);
          for (let j = 0; j < 8; j++) { const d = j / 8 * TAU + t * 1.2, ll = j % 2 ? L * 0.6 : L; g.globalAlpha = 0.85 * fade; line(g, gx + Math.cos(d) * 10, gy + Math.sin(d) * 8, gx + Math.cos(d) * (10 + ll), gy + Math.sin(d) * (8 + ll * 0.8), j % 2 ? GEM[3] : GEM[2], j % 2 ? 2 : 3, 3); }
          g.globalAlpha = (0.1 + 0.15 * u) * fade; disc(g, gx, gy, 22 + Math.round(u * 3) * 2, GEM[3], 1);
          g.globalAlpha = (0.2 + 0.25 * u) * fade; disc(g, gx, gy, 13, GEM[3], 1);
          g.globalAlpha = fade; disc(g, gx, gy, 5 + Math.round(u * 2), '#ffffff', 1);
          const sw = (t * 2.2) % 1; g.globalAlpha = fade * (1 - sw); pm(g, 'm4Glint', GEM, gx + 2, gy + 14 - sw * 30, 2);
          if (((t * 9) | 0) % 3 === 0) { g.globalAlpha = fade; pm(g, 'm4Spark', GEMV, gx - 9, gy - 8, 2); }
          g.globalAlpha = 1;
        } }
      for (const b of c.beams) for (const s of b.segs) {
        const v = t - s.t0, q = clamp(v / GM.VIS, 0, 1), al = 1 - clamp((v - GM.GROW - GM.SHOW) / GM.FADE, 0, 1); if (al <= 0 || v < 0) continue;
        const hx = s.x0 + (s.x1 - s.x0) * q, hy = s.y0 + (s.y1 - s.y0) * q, w = al > 0.66 ? 3 : al > 0.33 ? 2 : 1;
        g.globalAlpha = 0.85; line(g, s.x0, s.y0, hx, hy, GEM[0], 4 + w * 2, 3);
        g.globalAlpha = 1; line(g, s.x0, s.y0, hx, hy, GEM[1], 2 + w * 2, 2); line(g, s.x0, s.y0, hx, hy, GEM[2], w * 2, 2); if (w >= 2) line(g, s.x0, s.y0, hx, hy, '#ffffff', 2, 2);
        const L = Math.hypot(hx - s.x0, hy - s.y0), nn = Math.floor(L / 16), nx = -(hy - s.y0) / (L || 1), ny = (hx - s.x0) / (L || 1);
        for (let j = 1; j <= nn; j++) { if ((j + Math.floor(t * 24)) % 3) continue; const f = j / (nn + 1), off = (hsh(j, s.t0 * 10) - 0.5) * 10; pxR(g, s.x0 + (hx - s.x0) * f + nx * off, s.y0 + (hy - s.y0) * f + ny * off, 2, j % 2 ? GEM[4] : GEMV[3]); }
        if (q < 1) { pm(g, 'm4Glint', GEM, hx, hy, 2); continue; }
        s.drawn = true;
        const u = clamp((v - GM.VIS) / 0.22, 0, 1);
        if (u < 1) {
          g.globalAlpha = 1 - u; pm(g, 'm4Glint', u < 0.5 ? GEM : GEMV, s.x1, s.y1, 2 + (u < 0.3 ? 1 : 0));
          rg(g, s.x1, s.y1, 6 + 16 * out3(u), GEM[3], 2, 0.8); rg(g, s.x1, s.y1, Math.max(2, 3 + 10 * out3(u)), GEMV[3], 2, 0.8);
          if (u < 0.4) { g.globalAlpha = 1 - u / 0.4; disc(g, s.x1, s.y1, 9, '#ffffff', 0.9); }
        }
        g.globalAlpha = 1;
      }
      for (const q of c.parts) { g.save(); g.globalAlpha = Math.min(1, (q.life - q.t) / q.life * 1.6); if (q.pm) pm(g, q.pm, q.P, q.x, q.y, q.s, q.rot); else pxR(g, q.x, q.y, q.s, q.col); g.restore(); }
      g.globalAlpha = 1;
    };
    return c;
  }
  window.GemLive = { create, GM };
})();
