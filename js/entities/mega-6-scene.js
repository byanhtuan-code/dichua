/* Mega 6 scene hook (Blast Burn, D1 module). js/entities/mega-signature-fx.js, js/systems/combat.js and the signature rows stay byte-identical; this file wraps G.MegaSignatureFX (loaded before it) so that,
 * only when the flag G.MEGA_FLAGS.mega6V1 is exactly true AND the effect module has finished loading, the Blast Burn effect for the effect id 'mega-signature-6' is cast, updated, drawn and cleared instead of the baked sheet.
 * The flag is OFF by default (undefined = off): with it off every call is delegated unchanged, and the effect module is never requested. Every other effect id, the calm / reduced-motion static frame, hidden attacks and ghost casts go to the wrapped object.
 * The effect itself is the byte-identical module js/entities/mega-6-effect-d.mjs (createBlastBurnPilot, its own presentation clock 3.5 s); it is imported lazily with import(), never by a script tag.
 * Presentation only: nothing is read from or written to the world except the positions of the nearest living enemies at the cast. A Mega is a power boost, a sprite and animations, never a resource source. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-6', MODULE_PATH = 'js/entities/mega-6-effect-d.mjs', FEET_DY = 24, REACH = 300, MAX_TARGETS = 5, DURATION = 3.5;
  const on = () => G.MEGA_FLAGS?.mega6V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  let pilot = null, createPilot = null, loading = null, failed = false, active = null, gameplay = [];
  const gameplayOn = () => G.MEGA_FLAGS?.mega6C145 === true;
  function newGameplayPilot() {
    return createPilot({ enabled: true, validate: gameplayOn,
      canvasFactory(width, height) { const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas; } });
  }
  function pruneGameplay(owner, clearAll = false) {
    gameplay = gameplay.filter(entry => {
      if (!clearAll && (!owner || entry.record.owner !== owner) && gameplayOn() && G.MegaBlastBurn6?.has(entry.record)) return true;
      entry.pilot?.dispose();
      return false;
    });
  }
  /* Starts the one-time import of the effect module. Resolves to the pilot or null; a failed load is remembered, so every later cast goes to the base path. */
  function load() {
    if (pilot || failed) return Promise.resolve(pilot);
    if (!loading) {
      loading = import(new URL(MODULE_PATH, document.baseURI).href).then(mod => {
        if (typeof mod.createBlastBurnPilot !== 'function') throw new Error('mega6 module interface');
        pilot = mod.createBlastBurnPilot({ enabled: true, validate: on });
        createPilot = mod.createBlastBurnPilot;
        return pilot;
      }).catch(() => { failed = true; return null; });
    }
    return loading;
  }
  function nearTargets(player) {
    const list = G.EnemyMgr?.all?.() ?? [];
    return list.filter(e => e && !e.dead && Number.isFinite(e.x) && Number.isFinite(e.y))
      .map(e => ({ x: e.x, y: e.y, d: Math.hypot(e.x - player.x, e.y - player.y) })).filter(o => o.d < REACH).sort((a, b) => a.d - b.d).slice(0, MAX_TARGETS).map(o => ({ x: o.x, y: o.y }));
  }
  function castScene(player, options) {
    if (options.ghost || !visible() || reduced() || ![player?.x, player?.y].every(Number.isFinite) || active || !pilot) return false;
    const targets = nearTargets(player);
    if (!targets.length) return false;
    active = { origin: { x: player.x, y: player.y - (G.LIFT ?? 0) + FEET_DY }, targets, owner: player, from: { x: player.x, y: player.y }, time: 0 };
    return true;
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (gameplayOn() && move?.megaEffect === SCENE_ID && options.blastBurn) {
        if (reduced() || failed) return base.cast(player, move, options);
        gameplay.push({ record: options.blastBurn, pilot: null });
        if (!createPilot) void load();
        return true;
      }
      if (on() && move?.megaEffect === SCENE_ID && !reduced()) {
        if (!pilot) void load(); // first cast while the module is still loading goes to the base sheet
        else { if (active && !options.ghost) return false; if (castScene(player, options)) return true; }
      }
      return base.cast(player, move, options);
    },
    update(dt) {
      base.update(dt);
      pruneGameplay();
      if (!Number.isFinite(dt) || dt < 0 || !active) return;
      active.time += dt;
      if (active.time >= DURATION) active = null;
    },
    draw(ctx) {
      base.draw(ctx);
      pruneGameplay();
      if (createPilot && gameplayOn() && visible() && !reduced()) {
        const alpha = Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
        for (const entry of gameplay) {
          entry.pilot ??= newGameplayPilot();
          const { record } = entry, { owner } = record;
          const auraOrigin = { x: owner.x, y: owner.y - (G.LIFT ?? 0) + FEET_DY };
          entry.pilot.draw(ctx, record, record.time, { alpha, auraOrigin });
        }
      }
      if (!active || !pilot || !on() || !visible() || reduced()) return;
      const alpha = Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      // The scene follows the live caster: the module keeps its cast-time plan (its simulation restarts when the origin changes), so the whole drawing is shifted by the caster's movement since the cast.
      const p = active.owner, dx = p && !p.dead && Number.isFinite(p.x) ? p.x - active.from.x : 0, dy = p && !p.dead && Number.isFinite(p.y) ? p.y - active.from.y : 0;
      ctx.save();
      try { ctx.translate(dx, dy); if (!pilot.draw(ctx, { origin: active.origin, targets: active.targets }, active.time, { alpha })) active = null; } catch { active = null; } finally { ctx.restore(); }
    },
    clear(owner) { active = null; pruneGameplay(owner, !owner); return base.clear(owner); },
    async warm() { await base.warm(); if ((on() || gameplayOn()) && visible()) await load(); }
  });
})();
