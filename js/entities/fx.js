/* Pixel-art particles, damage numbers and presentation effects. Render on the shared art grid using square particles, dotted rings, block-built beams and G.VFX sprites. Effects do not directly apply combat outcomes. */
G.FX = (() => {
  const PX = G.Sprites.PX;
  // Effect limits follow low, medium or high graphics quality.
  const CAP_PARTS = [350, 800, 1400], CAP_SPRITES = [110, 210, 320], CAP_TEXTS = [25, 45, 70], DENS = [0.35, 0.65, 1];
  // Hit numbers visible at the same time; the largest win (idea from the MIT-licensed reference game).
  const DMG_VISIBLE = 8;
  const q = () => G.Settings.fx;
  // Baked sheet effects (fx-sheets.js): at most this many at once per quality, and per sheet name when listed.
  const CAP_SHEETS = [8, 18, 32], CAP_SHEET = { crit: [0, 4, 8], strong: [0, 3, 6], popxp: [2, 4, 6], popcoin: [2, 4, 6], zap: [2, 6, 10], darkburst: [1, 2, 3] };
  let parts = [], sprites = [], texts = [], rings = [], slashes = [], beams = [], sheets = [], bolts = [], pulses = [];
  // Effects created while the local player's attacks run are marked so "Hide my attacks" can skip them.
  // Damage numbers are never marked.
  let own = false, ally = false;
  function withAlly(value, fn) {
    const previous = ally; ally = !!value;
    try { return fn(); } finally { ally = previous; }
  }
  const effectAlpha = effect => effect.ally
    ? G.Settings.attackAlpha(effect.own || G.Settings.get('allyAttackOpacity') !== 'inherit', true)
    : G.Settings.attackAlpha(effect.own);
  function owned(v) { own = !!v; }

  function clear() { parts = []; sprites = []; texts = []; rings = []; slashes = []; beams = []; sheets = []; bolts = []; pulses = []; G.MegaPack2Moves?.clear(); }

  const snap = v => Math.round(v / PX) * PX;

  // Particles.

  /* Square particle options: vx, vy, life, art-pixel size, gravity and drag. */
  function px(x, y, color, o = {}) {
    if (parts.length >= CAP_PARTS[q()]) return;
    parts.push({ own, ally, x, y, vx: o.vx || 0, vy: o.vy || 0, t: 0, life: o.life || 0.4, color,
                 s: (o.size || 1) * PX, grav: o.grav || 0, drag: o.drag == null ? 0.9 : o.drag });
  }

  function burst(x, y, color, n = 8, power = 110) {
    n = Math.max(1, Math.round(n * DENS[q()]));
    for (let i = 0; i < n; i++) {
      const a = G.U.fxRandom() * 6.2832, s = G.U.fxRand(power * 0.35, power);
      px(x, y, color, { vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: G.U.fxRand(0.22, 0.5), size: G.U.fxRandom() < 0.35 ? 2 : 1 });
    }
  }

  function spark(x, y, color, dirX, dirY, n = 4) {
    n = Math.max(1, Math.round(n * DENS[q()]));
    const base = Math.atan2(dirY, dirX);
    for (let i = 0; i < n; i++) {
      const a = base + G.U.fxRand(-0.9, 0.9), s = G.U.fxRand(60, 170);
      px(x, y, color, { vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: G.U.fxRand(0.14, 0.32) });
    }
  }

  /* Independent effect sprite. Options: vx, vy, life, scale, angle, spin, grav, frameRate and fade. */
  function sp(shape, pal, x, y, o = {}) {
    if (sprites.length >= CAP_SPRITES[q()]) return;
    sprites.push({ own, ally, shape, pal, x, y, vx: o.vx || 0, vy: o.vy || 0, t: 0, life: o.life || 0.4,
                   scale: o.scale || 1, angle: o.angle || 0, spin: o.spin || 0, grav: o.grav || 0,
                   fr: o.frameRate || 10, fade: o.fade !== false });
  }

  /* Shiny sparkle: a pixel cross that grows and fades. */
  function twinkle(x, y) {
    if (sprites.length >= CAP_SPRITES[q()]) return;
    sprites.push({ own, ally, twinkle: true, x, y, vx: 0, vy: -8, t: 0, life: G.U.fxRand(0.45, 0.7) });
  }

  /* Material-specific projectile trail particles. */
  function trail(kind, pal, x, y, vx, vy) {
    if (G.U.fxRandom() > DENS[q()]) return;          // Reduce trails at low quality.
    const P = G.VFX.PAL[pal] || G.VFX.PAL.normal;
    const back = Math.atan2(-vy, -vx);
    const j = () => G.U.fxRand(-3, 3);
    switch (kind) {
      case 'ember':   px(x + j(), y + j(), P[G.U.fxRandom() < 0.5 ? 3 : 2], { vx: Math.cos(back) * 30, vy: -40, life: 0.35 }); break;
      case 'drip':    px(x + j(), y + j(), P[3], { vx: Math.cos(back) * 20, vy: 10, grav: 260, life: 0.35 }); break;
      case 'spark':   px(x + j() * 2, y + j() * 2, G.U.fxRandom() < 0.5 ? P[4] : P[3], { vx: G.U.fxRand(-60, 60), vy: G.U.fxRand(-60, 60), life: 0.16 }); break;
      case 'bubbles': px(x + j(), y + j(), P[3], { vy: -35, life: 0.45, size: G.U.fxRandom() < 0.3 ? 2 : 1 }); break;
      case 'dirt':    px(x + j(), y + j(), P[G.U.fxRandom() < 0.5 ? 2 : 1], { vx: Math.cos(back) * 25, vy: -20, grav: 300, life: 0.35 }); break;
      case 'wisp':    px(x + j() * 2, y + j() * 2, P[G.U.fxRandom() < 0.5 ? 1 : 2], { vy: -30, life: 0.5, size: 2 }); break;
    }
  }

  function dmgText(x, y, value, color = '#ffffff', big = false, o = null) {
    // Limit ordinary damage labels to70 for readability,
    // while retaining important notices and boss labels.
    // The damage-number setting hides numeric labels but keeps text notices. 1.3.1: Key keeps critical hits, big hits
    // (bosses, super effective) and damage to the player; None hides them all; saved true and false mean All and None.
    const mode = G.Settings.get('dmgNumbers');
    if (typeof value === 'number' || /^-\d/.test(value)) {
      if (mode === false || mode === 'none') return;
      if (mode === 'key' && typeof value === 'number' && !big && !(o && o.crit)) return;
    }
    if (texts.length >= CAP_TEXTS[q()]) { if (!big) return; texts.shift(); }
    texts.push({ x: x + G.U.fxRand(-6, 6), y, vy: -46, t: 0, life: big ? 0.95 : 0.62, s: value, color, big, crit: !!(o && o.crit), num: typeof value === 'number' });
  }

  /* Shockwave ring made of pixel dots. */
  function ring(x, y, r0, r1, color, life = 0.3, width = 3) {
    rings.push({ own, ally, x, y, r0, r1, color, life, t: 0, width });
  }

  /* Melee strike. fx contains pal and melee; see G.VFX.forMove. */
  function slash(x, y, angle, radius, arc, color, fx = {}) {
    const pal = fx.pal || 'normal';
    slashes.push({ own, ally, x, y, angle, radius, arc, pal, t: 0, life: 0.22 });
    const mx = x + Math.cos(angle) * radius * 0.7, my = y + Math.sin(angle) * radius * 0.7;
    switch (fx.melee) {
      case 'impact': sp('impact', pal, mx, my, { life: 0.2, scale: 1.5, frameRate: 12, fade: false }); break;
      case 'jaws':   sp('jaws', pal, mx, my, { life: 0.24, scale: 1.5, frameRate: 9, fade: false }); break;
      case 'claw':   sp('claw', pal, mx, my, { life: 0.2, scale: 1.5, angle: angle - Math.PI / 4 }); break;
      case 'vine':
      case 'feather':
        for (let i = 0; i < 4; i++) {
          const a = angle + G.U.fxRand(-arc / 2, arc / 2), r = radius * G.U.fxRand(0.5, 1);
          sp('leaf', fx.melee === 'feather' ? 'flying' : pal, x + Math.cos(a) * r, y + Math.sin(a) * r,
             { vx: Math.cos(a) * 40, vy: Math.sin(a) * 40 + 20, life: 0.45, spin: G.U.fxRand(-8, 8), grav: 60 });
        }
        break;
    }
  }

  /* Straight beam with a traveling shape or lightning treatment from its palette. */
  function beam(x, y, angle, len, width, color, fx = {}) {
    beams.push({ own, ally, x, y, angle, len, width, pal: fx.pal || 'normal', shape: fx.beam || null, t: 0, life: 0.2, seed: G.U.fxRandom() * 100 });
    sp('impact', fx.pal || 'normal', x + Math.cos(angle) * 10, y + Math.sin(angle) * 10, { life: 0.12, scale: 1 });
    sp('impact', fx.pal || 'normal', x + Math.cos(angle) * len, y + Math.sin(angle) * len, { life: 0.18, scale: 1.5 });
  }

  /* Baked sheet effect anchored at a world point (see fx-sheets.js). Options: follow (an entity it tracks), dy, flip,
     light (strength of its glow), key (replaces the running effect with the same key) and label (text held above it,
     with labelDy). Skipped while the sheet is still loading or when its quality cap is full. */
  function sheet(name, x, y, o = {}) {
    const S = G.FXSheets;
    if (!S || !S.get(name)) { if (S) S.preload(name); return false; }
    const cap = CAP_SHEET[name];
    if (cap && sheets.filter(s => s.name === name).length >= cap[q()]) return false;
    if (o.key) sheets = sheets.filter(s => s.key !== o.key);
    if (sheets.length >= CAP_SHEETS[q()]) return false;
    sheets.push({ own, ally, name, x, y, t: 0, life: S.duration(name), follow: o.follow || null, dy: o.dy || 0,
                  flip: !!o.flip, light: o.light, key: o.key || null, label: o.label || null, labelDy: o.labelDy || 40 });
    return true;
  }

  /* Top-down lightning bolt between two points: a jagged pixel path with one side branch, redrawn every few frames. */
  function bolt(x0, y0, x1, y1, pal = 'electric') {
    bolts.push({ own, ally, x0, y0, x1, y1, pal, t: 0, life: 0.3, seed: G.U.fxRandom() * 1000 });
  }

  /* Dark wave that leaves the caster with a nova's shots: a dotted band at the shots' radius. */
  function pulse(x, y, speed, life, pal = 'dark') {
    pulses.push({ own, ally, x, y, speed, life, pal, t: 0 });
  }

  // Effect update.

  function update(dt) {
    G.MegaPack2Moves?.update(dt);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.t += dt;
      if (p.t >= p.life) { parts.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const k = Math.pow(p.drag, dt * 60);
      p.vx *= k; p.vy *= k;
    }
    for (let i = sprites.length - 1; i >= 0; i--) {
      const s = sprites[i];
      s.t += dt;
      if (s.t >= s.life) { sprites.splice(i, 1); continue; }
      s.vy += (s.grav || 0) * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.spin) s.angle += s.spin * dt;
    }
    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.t += dt;
      if (t.t >= t.life) { texts.splice(i, 1); continue; }
      t.y += t.vy * dt; t.vy *= 0.94;
    }
    for (let i = sheets.length - 1; i >= 0; i--) {
      const s = sheets[i];
      s.t += dt;
      if (s.t >= s.life || (s.follow && s.follow.dead)) { sheets.splice(i, 1); continue; }
      if (s.follow) { s.x = s.follow.x; s.y = s.follow.y; }
    }
    for (const arr of [rings, slashes, beams, bolts, pulses]) {
      for (let i = arr.length - 1; i >= 0; i--) {
        arr[i].t += dt;
        if (arr[i].t >= arr[i].life) arr.splice(i, 1);
      }
    }
  }

  // Rendering.

  // Step transparency through1,0.66and0.33 to retain a pixel-art appearance.
  const step = k => k > 0.66 ? 1 : k > 0.33 ? 0.66 : 0.33;

  function drawBeam(ctx, b) {
    const k = 1 - b.t / b.life;
    const P = G.VFX.PAL[b.pal] || G.VFX.PAL.normal;
    const a = Math.round(b.angle / (Math.PI / 16)) * (Math.PI / 16);
    ctx.save();
    ctx.translate(snap(b.x), snap(b.y));
    ctx.rotate(a);
    ctx.globalAlpha = step(k) * effectAlpha(b);
    const seg = PX * 2, now = performance.now() / 1000;

    if (b.shape === 'lightning') {
      // Redraw the lightning zigzag each frame.
      let py = 0;
      for (let d = 0; d < b.len; d += seg) {
        const ny = d + seg >= b.len ? 0 : snap((G.U.hash(d | 0, (now * 30) | 0, b.seed | 0) - 0.5) * b.width);
        const lo = Math.min(py, ny), hi = Math.max(py, ny);
        ctx.fillStyle = P[3]; ctx.fillRect(d - PX, lo - PX * 2, seg + PX * 2, hi - lo + PX * 4);
        ctx.fillStyle = P[4]; ctx.fillRect(d, lo - PX, seg, hi - lo + PX * 2);
        py = ny;
      }
    } else {
      // Block-built beam body with a vibrating edge.
      for (let d = 0; d < b.len; d += seg) {
        const wob = 0.7 + 0.3 * Math.sin(d * 0.18 + now * 30 + b.seed);
        const hw = Math.max(PX, snap(b.width / 2 * wob * (0.6 + 0.4 * k)));
        ctx.fillStyle = P[1]; ctx.fillRect(d, -hw - PX, seg, hw * 2 + PX * 2);
        ctx.fillStyle = P[2]; ctx.fillRect(d, -hw, seg, hw * 2);
        ctx.fillStyle = P[3]; ctx.fillRect(d, -snap(hw * 0.55), seg, snap(hw * 0.55) * 2);
        ctx.fillStyle = P[4]; ctx.fillRect(d, -PX, seg, PX * 2);
      }
      // Traveling flame, droplet, crystal or wave sprites along the beam.
      if (b.shape) {
        const gap = 26, off = (now * 420) % gap;
        for (let d = off; d < b.len - 6; d += gap) {
          const yo = Math.sin(d * 0.3 + b.seed) * b.width * 0.18;
          G.VFX.draw(ctx, b.shape, b.pal, d, yo, { angle: 0.0001, scale: 1.5, frame: (d / gap + now * 12) | 0 });
        }
      }
    }
    ctx.restore();
  }

  function drawSlash(ctx, s) {
    const k = 1 - s.t / s.life;
    const P = G.VFX.PAL[s.pal] || G.VFX.PAL.normal;
    const half = Math.min(s.arc, 6.2832) / 2;
    const r = s.radius * (0.72 + 0.28 * (1 - k));
    const n = Math.max(8, Math.ceil(r * half * 2 / PX));
    ctx.globalAlpha = step(k) * effectAlpha(s);
    for (let i = 0; i <= n; i++) {
      const u = i / n, a = s.angle - half + u * half * 2;
      const thick = Math.round(Math.sin(Math.PI * u) * 3 * k);      // Thickness in art pixels.
      for (let j = -1; j <= thick; j++) {
        const rr = r - j * PX;
        ctx.fillStyle = j < 0 ? P[1] : j === thick ? P[4] : j > thick / 2 ? P[3] : P[2];
        ctx.fillRect(snap(s.x + Math.cos(a) * rr), snap(s.y + Math.sin(a) * rr), PX, PX);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawRing(ctx, r) {
    const k = r.t / r.life;
    const rad = G.U.lerp(r.r0, r.r1, k);
    const n = Math.max(10, Math.ceil(rad * 6.2832 / (PX * 2)));
    const size = r.width >= 4 ? PX * 2 : PX;
    ctx.globalAlpha = step(1 - k) * effectAlpha(r);
    ctx.fillStyle = r.color;
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.2832;
      ctx.fillRect(snap(r.x + Math.cos(a) * rad), snap(r.y + Math.sin(a) * rad * 0.9), size, size);
    }
    ctx.globalAlpha = 1;
  }

  // Jagged path from (x0, y0) to (x1, y1) in art-pixel steps; the seed fixes the shape for a few frames.
  function boltPath(b, seed) {
    const len = Math.hypot(b.x1 - b.x0, b.y1 - b.y0), n = Math.max(3, Math.round(len / 14));
    const nx = -(b.y1 - b.y0) / (len || 1), ny = (b.x1 - b.x0) / (len || 1), amp = Math.min(14, len * 0.14);
    const pts = [[b.x0, b.y0]];
    for (let i = 1; i < n; i++) {
      const u = i / n, o = (G.U.hash(i, seed, 7) - 0.5) * 2 * amp;
      pts.push([b.x0 + (b.x1 - b.x0) * u + nx * o, b.y0 + (b.y1 - b.y0) * u + ny * o]);
    }
    pts.push([b.x1, b.y1]);
    // One fork off a middle joint, two short hops angled away from the main line.
    const at = pts[1 + (Math.floor(G.U.hash(seed, 3, 1) * (n - 1)))], side = G.U.hash(seed, 5, 2) < 0.5 ? -1 : 1;
    const a = Math.atan2(b.y1 - b.y0, b.x1 - b.x0) + side * (0.6 + 0.5 * G.U.hash(seed, 9, 4));
    const f1 = [at[0] + Math.cos(a) * 12, at[1] + Math.sin(a) * 12], f2 = [f1[0] + Math.cos(a - side * 0.5) * 9, f1[1] + Math.sin(a - side * 0.5) * 9];
    return { pts, fork: [at, f1, f2] };
  }
  function stroke(ctx, pts, size) {
    const h = Math.floor(size / 2) * PX;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / PX));
      for (let k = 0; k <= n; k++) ctx.fillRect(snap(ax + (bx - ax) * k / n) - h, snap(ay + (by - ay) * k / n) - h, size * PX, size * PX);
    }
  }
  function drawBolt(ctx, b) {
    const k = 1 - b.t / b.life, P = G.VFX.PAL[b.pal] || G.VFX.PAL.electric;
    const { pts, fork } = boltPath(b, (b.seed + Math.floor(b.t * 30 / 2)) | 0);
    ctx.save();
    ctx.globalAlpha = effectAlpha(b) * (k > 0.4 ? 1 : 0.66);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha *= 0.22; ctx.fillStyle = P[2]; stroke(ctx, pts, 5);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = effectAlpha(b) * (k > 0.4 ? 1 : 0.66);
    ctx.fillStyle = P[0]; stroke(ctx, pts, 3); if (k > 0.3) stroke(ctx, fork, 3);
    ctx.fillStyle = P[3]; stroke(ctx, pts, 1); if (k > 0.3) stroke(ctx, fork, 1);
    if (k > 0.55) { ctx.fillStyle = P[4]; stroke(ctx, pts.slice(0, Math.ceil(pts.length * 0.6)), 1); }
    ctx.restore();
  }

  function drawPulse(ctx, p) {
    const u = p.t / p.life, rad = 3 + p.speed * p.t, P = G.VFX.PAL[p.pal] || G.VFX.PAL.dark;
    const n = Math.max(12, Math.ceil(rad * 6.2832 / PX)), turn = Math.floor(p.t * 24);
    ctx.globalAlpha = step(1 - u) * effectAlpha(p) * (u < 0.08 ? 0.66 : 1);
    // Outline outside, dark body, a lighter inner edge that breaks into dashes as the wave travels.
    const bands = [[1, P[0]], [0, P[1]], [-1, P[2]], [-2, P[2]], [-3, P[3]], [-4, P[4]]];
    for (const [j, col] of bands) {
      const r = rad + j * PX;
      if (r <= PX) continue;
      ctx.fillStyle = col;
      for (let i = 0; i < n; i++) {
        if (j < -3 && (i + turn) % 5 > 1) continue;
        if (u > 0.55 && (i + turn) % 7 === 0) continue;
        const a = i / n * 6.2832;
        ctx.fillRect(snap(p.x + Math.cos(a) * r), snap(p.y + Math.sin(a) * r * 0.9), PX, PX);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawSheet(ctx, s, back) {
    G.FXSheets.draw(ctx, s.name, Math.floor(s.t * 30), s.x, s.y + s.dy, { back, flip: s.flip, light: s.light, alpha: effectAlpha(s) });
    if (back || !s.label) return;
    // Label held above the effect: pops in, then fades before the end.
    const a = s.t < 0.35 ? 0 : Math.min(1, (s.t - 0.35) / 0.1, (s.life - 0.25 - s.t) / 0.4);
    if (a <= 0) return;
    const pop = s.t < 0.6 ? 1 + (0.6 - s.t) * 1.2 : 1;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = '700 ' + Math.round(18 * pop) + 'px Pixelify,"Segoe UI",sans-serif';
    ctx.textAlign = 'center'; ctx.lineJoin = 'round'; ctx.lineWidth = 4 / Math.max(0.5, G.Camera.scale);
    ctx.strokeStyle = '#141028'; ctx.fillStyle = '#ffd21a';
    ctx.strokeText(s.label, s.x, s.y - s.labelDy); ctx.fillText(s.label, s.x, s.y - s.labelDy);
    ctx.restore();
  }

  /* Back layers of sheet effects, drawn under the entities (before them in the frame). */
  function drawUnder(ctx) {
    if (!sheets.length || !G.FXSheets) return;
    const hide = G.Settings.get('hideAttacks');
    for (const s of sheets) if (!(hide && s.own)) drawSheet(ctx, s, true);
  }

  function draw(ctx) {
    G.MegaPack2Moves?.draw(ctx);
    const hide = G.Settings.get('hideAttacks');
    for (const b of beams) if (!(hide && b.own)) drawBeam(ctx, b);
    for (const s of slashes) if (!(hide && s.own)) drawSlash(ctx, s);
    for (const r of rings) if (!(hide && r.own)) drawRing(ctx, r);
    for (const p of pulses) if (!(hide && p.own)) drawPulse(ctx, p);
    for (const b of bolts) if (!(hide && b.own)) drawBolt(ctx, b);

    for (const p of parts) {
      if (hide && p.own) continue;
      ctx.globalAlpha = step(1 - p.t / p.life) * effectAlpha(p);
      ctx.fillStyle = p.color;
      ctx.fillRect(snap(p.x), snap(p.y), p.s, p.s);
    }
    ctx.globalAlpha = 1;

    for (const s of sprites) {
      if (hide && s.own) continue;
      const k = 1 - s.t / s.life;
      if (s.twinkle) {
        ctx.save(); ctx.globalAlpha *= effectAlpha(s);
        G.Icons.twinkle(ctx, s.x, s.y, s.t / s.life, PX); ctx.restore(); continue;
      }
      G.VFX.draw(ctx, s.shape, s.pal, s.x, s.y, {
        angle: s.angle, scale: s.scale, alpha: (s.fade ? step(k) : 1) * effectAlpha(s),
        frame: Math.floor(s.t * s.fr)
      });
    }
    if (G.FXSheets) for (const s of sheets) if (!(hide && s.own)) drawSheet(ctx, s, false);

    // Damage numbers: 2 px outline; critical hits are yellow, 20% larger and carry a spark.
    // At most 8 hit numbers show at once, the largest first; text notices always show.
    let shown = null;
    const hits = texts.filter(t => t.num);
    if (hits.length > DMG_VISIBLE) shown = new Set(hits.sort((a, b) => b.s - a.s).slice(0, DMG_VISIBLE));
    const line = 4 / Math.max(0.5, G.Camera.scale);
    for (const t of texts) {
      if (shown && t.num && !shown.has(t)) continue;
      const k = 1 - t.t / t.life;
      const size = (t.big ? 20 : t.crit ? 16 : 13) * ((t.num || /^-\d/.test(t.s)) ? G.Settings.get('damageNumberSize') / 100 : 1);
      ctx.save();
      ctx.globalAlpha = Math.min(1, k * 2.2);
      ctx.font = '700 ' + size + 'px Pixelify,"Segoe UI",sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = line;
      ctx.strokeStyle = '#141028';
      ctx.strokeText(t.s, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.s, t.x, t.y);
      if (t.crit) {
        // Small four-point spark at the upper right of the number.
        const sx = snap(t.x + ctx.measureText(String(t.s)).width / 2 + 3), sy = snap(t.y - size * 0.8), p = PX / 2;
        ctx.fillStyle = '#141028'; ctx.fillRect(sx - p * 3, sy - p, p * 6, p * 3); ctx.fillRect(sx - p, sy - p * 3, p * 3, p * 6);
        ctx.fillStyle = '#FFFFFF'; ctx.fillRect(sx - p * 2, sy, p * 4, p); ctx.fillRect(sx, sy - p * 2, p, p * 4);
      }
      ctx.restore();
    }
  }

  return { owned, withAlly, clear, px, burst, spark, sp, twinkle, trail, dmgText, ring, slash, beam, sheet, bolt, pulse,
           update, draw, drawUnder, get count() { return parts.length + sprites.length + texts.length; } };
})();
