/* Mega 80 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the signature rows stay byte-identical; this file wraps G.MegaSignatureFX
 * (loaded before it) so that, only when the flag G.MEGA_FLAGS.mega80V70 is exactly true, the Shell Spin effect (js/entities/mega-80-fx.js) is cast, updated,
 * drawn and cleared instead of the baked mega-signature-80 sheet. The flag is OFF by default (undefined = off): with it off every call is delegated unchanged.
 * Presentation only: no damage, resource, drop, save or ownership value is read or written here. A Mega is a power boost, a sprite and animations, never a resource source.
 * The effect geometry is in world units (one art pixel = 2 world units); the caster feet are taken at the same anchor as the baked sheets (y + 24, minus G.LIFT). */
(() => {
  const base = G.MegaSignatureFX;
  if (!base || !G.Mega80FX) return;
  const SCENE_ID = 'mega-signature-80', LAYERS = 'assets/mega-signatures/signature-80-shell-v70.json', FEET_DY = 24;
  const on = () => G.MEGA_FLAGS?.mega80V70 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const idleSoft = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback) : setTimeout(callback, 50);
  let active = [], epoch = 0, layersPromise = null;
  const OPEN_EVERY = 3, casts = new WeakMap();
  function loadLayers() {
    if (layersPromise) return layersPromise;
    layersPromise = new Promise(resolve => idle(async () => {
      try {
        const res = await fetch(LAYERS);
        if (!res.ok) throw new Error('scene layers');
        if (!G.Mega80FX.setShellLayers(await res.json())) throw new Error('scene layers shape');
        resolve(G.Mega80FX.shellLayers);
      } catch { layersPromise = null; resolve(null); }
    }));
    return layersPromise;
  }
  // Pre-bake the effect's frames one per idle slice (never while a cast is playing), so the first cast already replays cached draw calls.
  let baking = false;
  function bakeAhead(layers) {
    if (baking) return;
    baking = true;
    const alpha = curAlpha();
    const step = () => {
      if (!on()) { baking = false; return; }
      let more = false;
      if (!active.length) { try { more = G.Mega80FX.bakeStep(alpha, layers); } catch { more = false; } } else more = true;
      if (more) idleSoft(step); else baking = false;
    };
    idleSoft(step);
  }
  const curAlpha = () => Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
  // First activation: if the layers are not loaded or the frames are not all baked yet, start loading/baking in idle slices and let the baked sheet play
  // (return false = base.cast); the v70 effect starts with the first cast after the bake is complete, so no cast ever pays the ~27 ms/frame cold cost.
  function castScene(player, move, options) {
    if (options.ghost || !visible() || reduced() || ![player?.x, player?.y].every(Number.isFinite)) return false;
    const layers = G.Mega80FX.shellLayers;
    if (!layers) { loadLayers().then(l => { if (l && on()) bakeAhead(l); }); return false; }
    if (!G.Mega80FX.bakedAll(curAlpha(), layers)) { bakeAhead(layers); return false; }
    if (active.length && G.MEGA_FLAGS?.mega80C145 !== true) return true;
    if (G.MEGA_FLAGS?.mega80C145 === true) {
      // Owner 18.11 open phase (picture only): every OPEN_EVERY-th cast draws no shell, so the caster stays uncovered for that cycle
      // (the contact cue in mega-shell-80.js paints the live ring meanwhile). Contact, damage and cadence live in mega-shell-80.js and are unchanged.
      const n = (casts.get(player) || 0) + 1;
      casts.set(player, n);
      active = []; // A gameplay cast at 3 s visibly starts the reference again.
      if (n % OPEN_EVERY === 0) return true;
    }
    // Owner 18.11 cycle (6fa41970): under 1.45 each 3 s cast enters the authored 3.6 s scene MegaShell80.startAge (0.6 s) in, so form, spin, split and fade all play
    // before the next cast (no endless spin). Picture clock only; the contact clock in mega-shell-80.js starts at 0.
    active.push({ feet: { x: player.x, y: player.y - (G.LIFT ?? 0) + FEET_DY }, caster: player, layers, time: G.MEGA_FLAGS?.mega80C145 === true ? (G.MegaShell80?.startAge ?? 0) : 0, lag: G.MEGA_FLAGS?.mega80C145 === true, contact: 0 });
    return true;
  }
  // Contact clock: starts at 0 and adds the same dt sequence as MegaShell80's rec.t, so both select the same reference frame at any frame rate.
  const contactAge = effect => effect.lag ? effect.contact : effect.time;
  function drawScene(ctx, effect) {
    const alpha = Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
    const o = { passScale: ctx.getTransform().a || 3.2, shellLayers: effect.layers, alpha };
    // The ground layer (pool and ring) runs on the contact clock, so the painted ring is the damage footprint at every frame; the shell above
    // keeps the 18.11 cycle clock. Without the cycle offset both are the same plan.
    const plan = G.Mega80FX.planCached(effect.feet, effect.time, o), ring = effect.lag ? G.Mega80FX.planCached(effect.feet, contactAge(effect), o) : plan;
    ctx.save();
    try { ctx.imageSmoothingEnabled = false; ring?.ground(ctx, null); plan?.above(ctx, null); } finally { ctx.restore(); }
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    hasMega80Ring(player) { return !(player?.dead && G.MEGA_FLAGS?.mega80C145 === true) && on() && visible() && !reduced() && active.some(e => e.caster === player && G.Mega80FX.contactFrame(e.feet, contactAge(e)).live); },
    cast(player, move, options = {}) { return on() && move?.megaEffect === SCENE_ID && castScene(player, move, options) ? true : base.cast(player, move, options); },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0) return;
      for (const effect of active) {
        effect.time += dt; effect.contact += dt;
        const c = effect.caster; // follows the caster; the shell is caster-centred, not aimed
        if (c && !c.dead && Number.isFinite(c.x) && Number.isFinite(c.y)) effect.feet = { x: c.x, y: c.y - (G.LIFT ?? 0) + FEET_DY };
      }
      active = active.filter(effect => effect.time < G.Mega80FX.DURATION);
    },
    draw(ctx) { base.draw(ctx); if (on() && visible() && !reduced()) for (const effect of active) if (!(effect.caster?.dead && G.MEGA_FLAGS?.mega80C145 === true)) drawScene(ctx, effect); },
    clear(owner) { epoch++; active = []; return base.clear(owner); },
    async warm() { await base.warm(); if (on() && visible()) { const layers = await loadLayers(); if (layers) bakeAhead(layers); } }
  });
})();
