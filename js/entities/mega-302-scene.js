/* Mega 302 scene hook (live version, 17.11): the accepted gem-beam art (js/entities/mega-302-recipe.js, port of tools/mega-302-reference/recipe.js) drawn against the
 * LIVE enemies chosen at the cast: each beam is aimed at a real enemy and bounces from enemy to enemy; impacts, rings and shards stay at the world
 * point where they landed (they never follow the caster); only the gem glow and the first beam end follow the caster. Replaces the baked frame pack for this effect id.
 * Only when G.MEGA_FLAGS.mega302V1 is exactly true; with it off every call is delegated unchanged. The calm / reduced-motion static frame is delegated to the wrapped object.
 * Presentation only: positions are read, never written. The gameplay module owns damage/cadence when a shared record is supplied. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-302';
  const on = () => G.MEGA_FLAGS?.mega302V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  let active = [], canvas = null, g = null;
  function surface(w, h) {
    if (!canvas) canvas = document.createElement('canvas');
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; g = null; }
    if (!g) {
      g = canvas.getContext('2d');
      // alpha in steps of 1/12 (pixel-art look of the accepted art); defined once, a resized canvas keeps its own accessor
      const ga = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'globalAlpha');
      if (!Object.prototype.hasOwnProperty.call(g, 'globalAlpha')) Object.defineProperty(g, 'globalAlpha', { get() { return ga.get.call(this); }, set(v) { ga.set.call(this, Math.round(Math.max(0, Math.min(1, v)) * 12) / 12); } });
    }
    return g;
  }
  function drawOne(ctx, effect) {
    const b = effect.sim.bounds(), w = Math.min(2048, b.x1 - b.x0), h = Math.min(2048, b.y1 - b.y0);
    // Invalid bounds coerce the scratch canvas to zero pixels; skip only that frame.
    if (!(w >= 1 && h >= 1)) return;
    const x2 = surface(w, h);
    x2.setTransform(1, 0, 0, 1, 0, 0); x2.clearRect(0, 0, w, h); x2.globalAlpha = 1; x2.imageSmoothingEnabled = false;
    x2.translate(-b.x0, -b.y0);
    effect.sim.draw(x2);
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(canvas, 0, 0, w, h, b.x0, b.y0, w, h);
    } finally { ctx.restore(); }
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost) return false;
      if (reduced()) return base.cast(player, move, options);
      if (!visible() || !window.GemLive || player?.dead || !Number.isFinite(player?.x) || !Number.isFinite(player?.y)) return false;
      // Gameplay supplies its GemLive simulation; standalone previews construct a visual-only simulation.
      const targets = (G.EnemyMgr?.all?.() || []).filter(e => e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y) && Math.hypot(e.x-player.x,e.y-player.y) <= window.GemLive.GM.TG_R)
        .sort((a,b) => Math.hypot(a.x-player.x,a.y-player.y)-Math.hypot(b.x-player.x,b.y-player.y)).slice(0,7);
      if (!targets.length || (!options.gem302 && active.some(e => e.owner === player))) return false;
      const sim = options.gem302?.sim || window.GemLive.create({ origin: () => ({ x: player.x, y: player.y-(G.LIFT??0) }), ground: e => ({ x:e.x, y:e.y-(G.LIFT??0) }), enemies: () => G.EnemyMgr?.all?.() || [] }, 7, targets);
      if (options.gem302) sim.rendered = true; // gameplay holds each strike until this scene has drawn its impact flash
      active.push({ sim, owner: player, shared: !!options.gem302 });
      return true;
    },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0) return;
      for (const e of active) if (!e.shared) e.sim.step(dt);
      active = active.filter(e => !e.sim.done && !e.owner.dead && !e.owner.visualDisposed);
    },
    draw(ctx) { base.draw(ctx); if (active.length && on() && visible() && !reduced()) for (const e of active) drawOne(ctx, e); },
    clear(owner) { active = owner ? active.filter(e => e.owner !== owner) : []; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
