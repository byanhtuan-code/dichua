/* Mega 94: the existing procedural artwork supplies both the visible rectangles and the hit area.
 * A cast follows the nearest live enemy toward an endpoint 40% farther along the same art path.
 * Flight, flash, lightning, rings and split balls each use the SAME recipe as rendering. There is
 * no native projectile in parallel and no invisible radius or enemy body-radius padding.
 * One DRAFT per-cast budget is shared across all pieces, with at most one hit per enemy. */
G.MegaShadow94 = (() => {
  const ID = 'mega-signature-94', FPS = 30, RANGE = 1.40;
  // One tunable damage constant, in seconds of native DPS. Signature damage already includes x1.10.
  const DPS_WINDOW = 3;
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => e && !e.dead && !e.remote && finite(e.x, e.y);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega94C145 === true;
  let casts = [];

  function cast(pl, m, sig, ghost = false) {
    if (!handles(m) || ghost || !alive(pl) || !alive(sig?.target)) return false;
    const from = { x: pl.x, y: pl.y };
    let target = sig.target, rec;
    const endpoint = () => {
      if (rec?.frame?.burst) return null;
      // A hit can kill the chased enemy before the ball bursts. Continue toward a live enemy,
      // rather than orbiting the dead enemy's last point for the remaining flight lifetime.
      if (!alive(target)) {
        const ball = rec?.frame?.ball;
        const x = from.x + (ball?.x || 0), y = from.y + (ball?.y || 0);
        target = (G.EnemyMgr.all() || []).filter(alive).sort((a, b) =>
          Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0] || null;
        if (rec) rec.target = target;
      }
      return alive(target) ? { x: (target.x - from.x) * RANGE, y: (target.y - from.y) * RANGE } : null;
    };
    const at = endpoint();
    const cfg = { tx: at.x, ty: at.y, fps: FPS, frames: 114, seed: 94, speed: 120, radius: 24, count: 8, target: endpoint };
    const a = Math.atan2(at.y, at.x);
    rec = { pl, m, from, target, t: 0, n: -1, frame: null, hit: new Set(), done: false,
      budget: m.dmg * pl.atk * DPS_WINDOW / Math.max(0.05, m.cd * pl.cdMul),
      iterator: G.Mega94Recipe.steps(cfg), cfg: { hx: Math.cos(a) * 16, hy: Math.sin(a) * 8, Rmax: 36 } };
    rec.remaining = rec.budget;
    casts.push(rec);
    return true;
  }

  // The recipe paints pixel rectangles only. Use its actual calls as the damage footprint, including
  // holes in the rings, gaps between scattered balls and fading pieces. Charge is presentation only.
  function footprint(rec) {
    let alpha = 1;
    const rects = [], ctx = { get globalAlpha() { return alpha; },
      set globalAlpha(v) { alpha = Math.round(Math.max(0, Math.min(1, v)) * 6) / 6; },
      fillStyle: '', fillRect(x, y, w, h) {
      if (Math.round(this.globalAlpha * 6) > 0) rects.push([x, y, w, h]);
    } };
    G.Mega94Recipe.drawFrame(ctx, { frames: [rec.frame], cfg: rec.cfg }, 0);
    return rects;
  }
  function hitFrame(rec) {
    if (rec.frame.T < 0.22 || rec.remaining <= 0) return;
    const rects = rec.rects || (rec.rects = footprint(rec));
    for (const e of G.EnemyMgr.all()) {
      if (!alive(e) || rec.hit.has(e) || !Number.isFinite(e.hp) || e.hp <= 0) continue;
      const x = e.x - rec.from.x, y = e.y - rec.from.y;
      if (!rects.some(([rx, ry, w, h]) => x >= rx && x < rx + w && y >= ry && y < ry + h)) continue;
      rec.hit.add(e);
      const { effective } = G.Combat.packHit(rec.pl, e, rec.budget, rec.m, { damageLimit: rec.remaining });
      rec.remaining = Math.max(0, rec.remaining - effective);
      if (rec.remaining <= 0) break;
    }
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const rec of casts) {
      if (!alive(rec.pl) || !handles(rec.m)) { rec.done = true; continue; }
      rec.t += dt;
      const n = Math.min(113, Math.floor(rec.t * FPS));
      while (rec.n < n) {
        const step = rec.iterator.next();
        if (step.done) { rec.done = true; break; }
        rec.n++; rec.frame = step.value; rec.rects = null;
      }
      // Artwork stays visible between its 30 Hz ticks; collision remains live on every game update.
      if (rec.frame && !rec.done) hitFrame(rec);
      if (rec.t >= 114 / FPS) rec.done = true;
    }
    casts = casts.filter(rec => !rec.done);
  }
  function draw(ctx) {
    if (G.Settings?.get('hideAttacks')) return;
    const alpha = G.Settings?.attackAlpha(true) ?? 1;
    if (!(alpha > 0)) return;
    for (const rec of casts) {
      if (!rec.frame || !handles(rec.m)) continue;
      ctx.save();
      try {
        ctx.translate(rec.from.x, rec.from.y - (G.LIFT ?? 0));
        ctx.imageSmoothingEnabled = false;
        // Match the existing bake's six alpha levels without altering the shared canvas accessor.
        const ink = { get globalAlpha() { return ctx.globalAlpha / alpha; },
          set globalAlpha(v) { ctx.globalAlpha = alpha * Math.round(Math.max(0, Math.min(1, v)) * 6) / 6; },
          set fillStyle(v) { ctx.fillStyle = v; }, fillRect: (...v) => ctx.fillRect(...v) };
        ink.globalAlpha = 1;
        G.Mega94Recipe.drawFrame(ink, { frames: [rec.frame], cfg: rec.cfg }, 0);
      } finally { ctx.restore(); }
    }
  }
  function clear(owner) { casts = owner ? casts.filter(rec => rec.pl !== owner) : []; }
  return Object.freeze({ handles, cast, update, draw, clear, footprint,
    get active() { return casts; }, get range() { return RANGE; }, get dpsWindow() { return DPS_WINDOW; } });
})();
G.MegaGameplay.register({ id: 'mega-signature-94', flag: 'mega94C145', cast: G.MegaShadow94.cast, update: G.MegaShadow94.update, clear: G.MegaShadow94.clear });
