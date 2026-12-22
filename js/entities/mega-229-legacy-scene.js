/* Mega 229 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the C6/C9 rows stay byte-identical; this file wraps G.MegaSignatureFX (loaded before it, including the Mega 65 hook) so that
 * the v42 fire effect (baked into the frame pack below by tools/mega-229-bake.cjs) replaces the baked sheet for the 'mega-signature-229' effect id only. Every other effect id, and the calm / reduced-motion
 * static frame of this one, is delegated to the wrapped object with the arguments it got. No flag is touched: the effect plays only when the existing Mega signature binding casts it.
 * Presentation only: nothing is read from or written to the world. The effect geometry is screen pixels at camera scale 3.2 (K); one scene is drawn at most at a time.
 * The 0.9 MB pack is lazy-loaded: warm() never fetches it; the first cast of this effect does (no preload, not in the main bundle).
 * Frames are baked offline (tools/mega-229-bake.cjs, 80 lossless PNG frames at 60 Hz in one pack); nothing is painted at run time. Each frame is decoded off the main thread by
 * createImageBitmap a few frames ahead and drawn with one drawImage, so a slow decode drops an effect frame, never blocks the game. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-229', INDEX = 'assets/mega-signatures/signature-229-v42-frames.json', PACK = 'assets/mega-signatures/signature-229-v42-frames.bin', LOOKAHEAD = 8;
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
  // Decode frame n once (async, off the main thread); keep only a small window of bitmaps.
  function request(effect, n) {
    if (n < 0 || n >= effect.index.frames.length || effect.bitmaps.has(n)) return;
    const [off, len] = effect.index.frames[n], token = effect;
    effect.bitmaps.set(n, null);
    createImageBitmap(new Blob([effect.bytes.subarray(off, off + len)], { type: 'image/png' })).then(bitmap => {
      if (active !== token || !effect.bitmaps.has(n)) { bitmap.close?.(); return; }
      effect.bitmaps.set(n, bitmap);
    }, () => { effect.failed = true; });
  }
  function release(effect, n) {
    for (const [k, v] of effect.bitmaps) if (k < n - 2) { v?.close?.(); effect.bitmaps.delete(k); }
  }
  function castScene(player) {
    if (!visible() || reduced() || ![player?.x, player?.y].every(Number.isFinite) || active) return false;
    const token = epoch, origin = { x: player.x, y: player.y };
    load().then(pack => {
      if (!pack || token !== epoch || !visible() || reduced() || active) return;
      active = { ...pack, origin, caster: player, time: 0, bitmaps: new Map(), failed: false };
    });
    return true;
  }
  function drawScene(ctx, effect) {
    if (reduced() || !visible() || effect.failed) return;
    const last = effect.index.frames.length - 1, n = Math.min(Math.floor(effect.time * effect.index.fps), last);
    for (let k = n; k <= Math.min(last, n + LOOKAHEAD); k++) request(effect, k);
    release(effect, n);
    let bitmap = null;
    for (let k = n; k >= Math.max(0, n - 3) && !bitmap; k--) bitmap = effect.bitmaps.get(k);
    if (!bitmap) return;
    const K = effect.index.scale;
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(effect.origin.x), Math.round(effect.origin.y - (G.LIFT ?? 0)));
      ctx.scale(1 / K, 1 / K);
      ctx.drawImage(bitmap, -effect.index.originX, -effect.index.originY);
    } finally { ctx.restore(); }
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost) return false;
      return reduced() ? base.cast(player, move, options) : castScene(player);
    },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0 || !active) return;
      active.time += dt;
      if (active.caster && !active.caster.dead && Number.isFinite(active.caster.x) && Number.isFinite(active.caster.y)) active.origin = { x: active.caster.x, y: active.caster.y }; // follows the caster; the frames are caster-centred, not aimed
      if (active.time >= active.index.frames.length / active.index.fps) { for (const v of active.bitmaps.values()) v?.close?.(); active = null; }
    },
    draw(ctx) { base.draw(ctx); if (active) drawScene(ctx, active); },
    clear(owner) { epoch++; if (active) for (const v of active.bitmaps.values()) v?.close?.(); active = null; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
