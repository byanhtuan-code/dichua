/* Runtime Mega signature scenes. Wraps G.MegaSignatureFX (loaded before it) the way the baked scene hooks do, but draws a procedural recipe
 * live instead of a prerecorded frame pack: the recipe is evaluated every frame from the game clock (G.MegaSignatureFX.update dt) and
 * from the live caster and target positions, so the scene follows them.
 * Presentation only: nothing is read from or written to the world except positions, and the native damaging cast in combat.js always runs
 * (G.MegaSignatureFX.cast is called by combat.run and its result is ignored there). One scene per effect id plays at a time.
 * A scene is enabled only when its flag in G.MEGA_FLAGS is exactly true (undefined or any other value = off, every call is delegated unchanged).
 * Recipe units are reference pixels at camera scale 3.2 (K reference pixels per world unit; spec.k overrides it), anchored at the caster feet
 * (player x, y minus G.LIFT plus 24, the same anchor as the baked hooks). */
G.MegaLiveScene = (() => {
  const K = 3.2, FEET_DY = 24, REACH = 260;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const fin = (...v) => v.every(Number.isFinite);
  /* Nearest living enemies around the caster, kept as live references with their last known position. */
  function targets(player, max, reach = REACH) {
    const all = G.EnemyMgr?.all?.() || [];
    return all.filter(e => e && !e.dead && fin(e.x, e.y)).map(e => ({ e, d: Math.hypot(e.x - player.x, e.y - player.y) }))
      .filter(t => t.d <= reach).sort((a, b) => a.d - b.d).slice(0, max).map(t => ({ e: t.e, x: t.e.x, y: t.e.y }));
  }
  function track(t) { if (t.e && !t.e.dead && fin(t.e.x, t.e.y)) { t.x = t.e.x; t.y = t.e.y; } return t; }
  /* spec: { id, flag, duration (seconds, or a function of the scene state), recipe(), targets (count), freezeAnchorAt?, begin(player, targets) -> state, cfg(state, T, live) -> recipe input, draw(recipe, ctx, T, input, state) } */
  function install(spec) {
    const base = G.MegaSignatureFX;
    if (!base) return;
    const on = () => G.MEGA_FLAGS?.[spec.flag] === true;
    let active = null;
    function feet(a) { return { x: a.anchor.x, y: a.anchor.y - (G.LIFT ?? 0) + FEET_DY }; }
    G.MegaSignatureFX = Object.freeze({
      ...base,
      cast(player, move, options = {}) {
        if (!on() || move?.megaEffect !== spec.id) return base.cast(player, move, options);
        if (options.ghost || !visible() || reduced() || active || !fin(player?.x, player?.y)) return false;
        const recipe = spec.recipe();
        if (!recipe) return false;
        const tg = targets(player, spec.targets || 0, spec.reach || REACH);
        active = { player, time: 0, recipe, targets: tg, anchor: { x: player.x, y: player.y }, frozen: false, state: null };
        active.state = spec.begin(player, tg, recipe);
        return true;
      },
      update(dt) {
        base.update(dt);
        if (!Number.isFinite(dt) || dt < 0 || !active) return;
        const a = active;
        a.time += dt;
        if (a.player.dead || a.player.visualDisposed || a.time >= (typeof spec.duration === 'function' ? spec.duration(a.state) : spec.duration)) { active = null; return; }
        if (!a.frozen && fin(a.player.x, a.player.y)) {
          if (spec.freezeAnchorAt !== undefined && a.time >= spec.freezeAnchorAt) a.frozen = true;
          else a.anchor = { x: a.player.x, y: a.player.y };
        }
        for (const t of a.targets) track(t);
      },
      draw(ctx) {
        base.draw(ctx);
        if (!active || !on() || !visible() || reduced()) return;
        const a = active, f = feet(a);
        const k = spec.k || K, live = a.targets.map(t => ({ x: (t.x - a.anchor.x) * k, y: (t.y - a.anchor.y) * k, alive: !!t.e && !t.e.dead }));
        ctx.save();
        try {
          ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
          ctx.imageSmoothingEnabled = false;
          ctx.translate(Math.round(f.x), Math.round(f.y));
          ctx.scale(1 / k, 1 / k);
          spec.draw(a.recipe, ctx, a.time, spec.cfg(a.state, a.time, live, a.player, a.anchor), a.state);
        } finally { ctx.restore(); }
      },
      clear(owner) { if (!owner || !active || active.player === owner) active = null; return base.clear(owner); },
      async warm() { await base.warm(); }
    });
  }
  return Object.freeze({ install, targets, K });
})();
