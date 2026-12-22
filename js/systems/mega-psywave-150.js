G.MegaPsywave150 = (() => {
  const ID = 'mega-signature-150', FLAG = 'mega150C145', RADIUS = 264.5, RATE = 60;
  const live = enemy => enemy && !enemy.dead && !enemy.remote && Number.isFinite(enemy.x) && Number.isFinite(enemy.y);
  // Ghost (replayed) casts see replica foes too; they only animate, never hit.
  const shown = enemy => enemy && !enemy.dead && Number.isFinite(enemy.x) && Number.isFinite(enemy.y);
  const centre = player => ({ x: player.x, y: player.y });
  const inside = (origin, enemy) => Math.hypot(enemy.x - origin.x, (enemy.y - origin.y) / 0.8) <= RADIUS;
  const cfg = Object.freeze({ R: RADIUS, Re: Math.round(RADIUS * 0.22), core: 0.7, lite: 0.7 });
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  // Opacity of one record: a replayed (ghost) cast is a teammate's attack and follows the ally setting; a local cast keeps the own setting.
  const alphaOf = cast => G.Settings?.attackAlpha(true, cast.ghost === true) ?? 1;
  // Reduced-motion replay cue: one still frame of the field at full radius, held for one lift airtime, with no foe and no lift.
  const STILL_STEP = 38;
  let casts = [], still = null;
  function stillFrame() {
    if (still) return still;
    const iterator = G.Mega150Recipe.steps({ ...cfg, enemies: () => [], land() {} });
    for (let index = 0; index <= STILL_STEP; index++) { const step = iterator.next(); if (step.done) break; still = step.value; }
    return still;
  }
  function cast(player, move, aim, ghost) {
    if (ghost) return replay(player);
    // The local co-op caster hits this client's foes (replicas on a guest forward hits to the host); solo is unchanged.
    const foe = G.MegaSignatures?.coopCaster?.(player, move) ? shown : live;
    if (!live(player) || !foe(aim?.target)) return false;
    const origin = centre(player), hit = new Set();
    const budget = move.dmg * player.atk * Math.max(1, move.count | 0) * 3 / Math.max(0.05, move.cd * player.cdMul);
    const iterator = G.Mega150Recipe.steps({ ...cfg,
      enemies: () => (G.EnemyMgr.all() || []).filter(foe).map(enemy => ({ id: enemy.id ?? enemy, x: enemy.x - origin.x, y: enemy.y - origin.y })),
      land(x, y, radius) {
        for (const enemy of G.EnemyMgr.all() || []) {
          if (!foe(enemy) || hit.has(enemy) || Math.hypot(enemy.x - origin.x - x, (enemy.y - origin.y - y) / 0.62) > radius) continue;
          hit.add(enemy);
          G.Combat.packHit(player, enemy, budget, move);
        }
      }
    });
    casts.push({ player, origin, iterator, age: 0, frameIndex: -1, frame: null });
    if (G.Settings?.get('calm') || G.Settings?.get('reduceMotion')) G.MegaSignatureFX?.cast(player, move, { ghost: false, target: aim.target });
    return true;
  }
  // Co-op parity without a new message: the existing cast replay ('c' -> Combat.ghostCast) starts the same deterministic recipe on the other client,
  // from the caster position at that moment over its replica foes (same ids), so the lift curve matches; land() is a no-op (damage stays host-side).
  function replay(player) {
    if (!shown(player)) return false;
    const origin = centre(player);
    // Calm / reduced motion: the caster sees its static cue (line above), so the teammate gets a static draw-only cue too; it never hits.
    if (reduced()) { casts.push({ player, origin, frame: stillFrame(), age: 0, ghost: true, cue: true }); return false; }
    const iterator = G.Mega150Recipe.steps({ ...cfg,
      enemies: () => (G.EnemyMgr.all() || []).filter(shown).map(enemy => ({ id: enemy.id ?? enemy, x: enemy.x - origin.x, y: enemy.y - origin.y })),
      land() {}
    });
    casts.push({ player, origin, iterator, age: 0, frameIndex: -1, frame: null, ghost: true });
    return false;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    casts = casts.filter(cast => {
      if (G.MEGA_FLAGS?.[FLAG] !== true || !(cast.ghost ? shown : live)(cast.player)) return false;
      cast.age += dt;
      if (cast.cue) return cast.age < G.Mega150Recipe.AIR;
      while (cast.frameIndex < Math.floor(cast.age * RATE)) {
        const step = cast.iterator.next();
        if (step.done) return false;
        cast.frame = step.value;
        cast.frameIndex++;
      }
      return true;
    });
  }
  function draw(ctx) {
    if (G.MEGA_FLAGS?.[FLAG] !== true || G.Settings?.get('hideAttacks')) return;
    // Reduced motion draws only the static replay cues; normal motion draws only the animated casts.
    const calm = reduced();
    for (const cast of casts) {
      if (!cast.frame || !!cast.cue !== calm) continue;
      const opacity = alphaOf(cast);
      if (!(opacity > 0)) continue;
      ctx.save();
      try {
        ctx.translate(cast.origin.x, cast.origin.y);
        const ink = new Proxy(ctx, {
          get(target, key) { const value = target[key]; return key === 'globalAlpha' ? value / opacity : typeof value === 'function' ? value.bind(target) : value; },
          set(target, key, value) { target[key] = key === 'globalAlpha' ? value * opacity : value; return true; }
        });
        ink.globalAlpha = 1;
        G.Mega150Recipe.drawFrame(ink, { frames: [cast.frame], cfg }, 0);
      } finally { ctx.restore(); }
    }
  }
  // Visual lift of a hit foe in world units (render offset only; position, collision, damage and timing are untouched).
  function liftOf(enemy) {
    if (!enemy || G.MEGA_FLAGS?.[FLAG] !== true || G.Settings?.get('hideAttacks') || G.Settings?.get('calm') || G.Settings?.get('reduceMotion')) return 0;
    const R = G.Mega150Recipe;
    const key = enemy.id ?? enemy;
    let best = 0;
    for (const cast of casts) if (!cast.ghost || alphaOf(cast) > 0) for (const L of cast.frame?.lifts || []) if (L.id === key) best = Math.max(best, R.liftCurve((cast.frame.T - L.t0) / R.AIR) * R.H);
    return best;
  }
  function clear(owner) { casts = owner ? casts.filter(cast => cast.player !== owner) : []; }
  // Render hook (enemy.js is byte-pinned): while a hit foe is lifted, its sprite is drawn higher and its shadow shrinks. Nothing in the world is changed.
  const proto = G.Enemy?.prototype, sprites = G.Sprites;
  if (proto && sprites && typeof proto.drawSimulationPose === 'function' && typeof proto.drawVisuals === 'function' && typeof sprites.drawShadow === 'function') {
    const pose = proto.drawSimulationPose, visuals = proto.drawVisuals, shadow = sprites.drawShadow.bind(sprites);
    let shrink = 0, raise = 0;
    // One shared function (no per-draw closure), installed as an own property only for the duration of one lifted draw.
    const lifted = function (c, x, y, opts) { return visuals.call(this, c, x, y - raise, opts); };
    proto.drawSimulationPose = function (ctx) {
      const lift = !casts.length || this.dead ? 0 : liftOf(this);
      if (!(lift > 0)) return pose.call(this, ctx);
      const was = this.drawVisuals, prev = shrink, prevRaise = raise;
      shrink = 0.45 * Math.min(1, lift / G.Mega150Recipe.H); raise = lift;
      this.drawVisuals = lifted;
      try { return pose.call(this, ctx); } finally { shrink = prev; raise = prevRaise; if (was === visuals) delete this.drawVisuals; else this.drawVisuals = was; }
    };
    sprites.drawShadow = (ctx, dex, x, y, scale = 1) => shadow(ctx, dex, x, y, shrink ? scale * (1 - shrink) : scale);
  }
  G.MegaGameplay.register({ id: ID, flag: FLAG, cast, update, clear });
  return Object.freeze({ centre, inside, draw, liftOf });
})();
