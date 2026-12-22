/* Mega 362 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the signature rows stay byte-identical; this file wraps G.MegaSignatureFX
 * (loaded before it) so that, only when the flag G.MEGA_FLAGS.mega362V37 is exactly true, the Blizzard effect for the effect id 'mega-signature-362' is cast, updated, drawn
 * and cleared. The flag is OFF by default (undefined = off): with it off every call is delegated unchanged. No signature row binds this id yet, so nothing casts it until one does.
 * Presentation only: nothing is read from or written to the world. The smooth plate is drawn live by js/entities/mega-362-fx.js (same code as the stand, part 'plate'); the detail layer
 * (cracks, dots, flakes, arcs, rim, glows) is baked offline (tools/mega-362-bake.cjs + tools/mega-362-pack.py, 76 palette PNG frames at 30 Hz in one pack, about 1.3 MB), fetched on the first cast only,
 * decoded off the main thread a few frames ahead and drawn with one drawImage per frame, so a slow decode drops a detail frame, never blocks the game.
 * Geometry is screen pixels at camera scale 3.2 (K); the caster feet use the baked-sheet anchor (y + 24, minus G.LIFT). */
(() => {
  const base = G.MegaSignatureFX;
  if (!base || !G.Mega362FX) return;
  const SCENE_ID = 'mega-signature-362', INDEX = 'assets/mega-signatures/signature-362-v37-frames.json', PACK = 'assets/mega-signatures/signature-362-v37-frames.bin', LOOKAHEAD = 8, FEET_DY = 24, K = 3.2;
  const on = () => G.MEGA_FLAGS?.mega362V37 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  let active = null, epoch = 0, loadPromise = null;
  function load() {
    if (loadPromise) return loadPromise;
    loadPromise = new Promise(resolve => idle(async () => {
      try {
        const [ir, pr] = await Promise.all([fetch(INDEX), fetch(PACK)]);
        if (!ir.ok || !pr.ok) throw new Error('scene asset');
        const index = await ir.json(), bytes = new Uint8Array(await pr.arrayBuffer());
        if (!Array.isArray(index.frames) || !index.frames.length || bytes.length !== index.binBytes) throw new Error('scene pack');
        resolve({ index, bytes });
      } catch { loadPromise = null; resolve(null); }
    }));
    return loadPromise;
  }
  function request(effect, n) {
    if (n < 0 || n >= effect.index.frames.length || effect.bitmaps.has(n)) return;
    const [off, len] = effect.index.frames[n], token = effect;
    effect.bitmaps.set(n, null);
    createImageBitmap(new Blob([effect.bytes.subarray(off, off + len)], { type: 'image/png' })).then(bitmap => {
      if (active !== token || !effect.bitmaps.has(n)) { bitmap.close?.(); return; }
      effect.bitmaps.set(n, bitmap);
    }, () => { effect.failed = true; });
  }
  function release(effect, n) { for (const [k, v] of effect.bitmaps) if (k < n - 2) { v?.close?.(); effect.bitmaps.delete(k); } }
  function closeAll(effect) { for (const v of effect.bitmaps.values()) v?.close?.(); }
  function castScene(player, options) {
    if (options.ghost || !visible() || reduced() || ![player?.x, player?.y].every(Number.isFinite) || active) return false;
    const token = epoch, feet = { x: Math.round(player.x), y: Math.round(player.y - (G.LIFT ?? 0) + FEET_DY) };
    load().then(pack => {
      if (token !== epoch || !visible() || reduced() || active) return;
      // pack missing (fetch, size or parse failure): still play the live plate only, so a cast that returned true is never silent; the next cast retries the pack
      active = pack ? { ...pack, feet, caster: player, time: 0, bitmaps: new Map(), failed: false } : { index: null, bytes: null, feet, caster: player, time: 0, bitmaps: new Map(), failed: true };
    });
    return true;
  }
  function drawScene(ctx, effect) {
    const alpha = Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
    // smooth plate, live (same code as the stand): the effect centre is (feet.x, feet.y + 2)
    const plate = G.Mega362FX.plan({ x: effect.feet.x, y: effect.feet.y, mx: effect.feet.x - 12, my: effect.feet.y + 2 }, effect.time, { passScale: K, part: 'plate', alpha });
    if (plate) { ctx.save(); try { ctx.imageSmoothingEnabled = false; plate.ground(ctx); } finally { ctx.restore(); } }
    if (effect.failed) return;
    const last = effect.index.frames.length - 1, n = Math.min(Math.floor(effect.time * effect.index.fps), last);
    for (let k = n; k <= Math.min(last, n + LOOKAHEAD); k++) request(effect, k);
    release(effect, n);
    let bitmap = null;
    for (let k = n; k >= Math.max(0, n - 3) && !bitmap; k--) bitmap = effect.bitmaps.get(k);
    if (!bitmap) return;
    ctx.save();
    try {
      ctx.globalAlpha *= alpha; ctx.imageSmoothingEnabled = false;
      ctx.translate(effect.feet.x, effect.feet.y + 2); ctx.scale(1 / K, 1 / K);
      ctx.drawImage(bitmap, -effect.index.originX, -effect.index.originY);
    } finally { ctx.restore(); }
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) { return on() && move?.megaEffect === SCENE_ID && castScene(player, options) ? true : base.cast(player, move, options); },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0 || !active) return;
      active.time += dt;
      { const c = active.caster; if (c && !c.dead && Number.isFinite(c.x) && Number.isFinite(c.y)) active.feet = { x: Math.round(c.x), y: Math.round(c.y - (G.LIFT ?? 0) + FEET_DY) }; } // follows the caster; the blizzard is caster-centred, not aimed
      if (active.time >= G.Mega362FX.DURATION) { closeAll(active); active = null; }
    },
    draw(ctx) { base.draw(ctx); if (active && on() && visible() && !reduced()) drawScene(ctx, active); },
    clear(owner) { epoch++; if (active) closeAll(active); active = null; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
