/* Mega 248 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the C6/C9 rows stay byte-identical; this file wraps G.MegaSignatureFX (loaded before it, including the Mega 65 hook) so that
 * the v46 crunch effect (baked into the frame pack below by tools/mega-248-bake.cjs) replaces the baked sheet for the 'mega-signature-248' effect id only. Every other effect id, and the calm / reduced-motion
 * static frame without an aimed gameplay point, is delegated to the wrapped object with the arguments it got. The scene requires G.MEGA_FLAGS.mega248V2 === true; undefined is OFF and delegates unchanged.
 * Presentation only: nothing is read from or written to the world. The effect geometry is screen pixels at camera scale 3.2 (K); one scene is drawn at most at a time.
 * The 1.05 MB pack is lazy-loaded: warm() never fetches it; the first cast of this effect does (no preload, not in the main bundle).
 * Frames are baked offline (tools/mega-248-bake.cjs, 80 lossless PNG frames at 60 Hz in one pack); nothing is painted at run time. Each frame is decoded off the main thread by
 * createImageBitmap a few frames ahead and drawn with one drawImage, so a slow decode drops an effect frame, never blocks the game. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-248', INDEX = 'assets/mega-signatures/signature-248-v46-frames.json', PACK = 'assets/mega-signatures/signature-248-v46-frames.bin', LOOKAHEAD = 8;
  const on = () => G.MEGA_FLAGS?.mega248V2 === true;
  // 1.45 (MAIN 17.11 option B, the owner's rule "aim by type"): with the gameplay flag mega248C145 exactly true and a bite point from the cast, the
  // same frames are anchored so the jaws' centre (pack (107, 65) = (-104, -105) world from the anchor point) lands on the bite point and stay
  // there (no caster follow). Art bytes unchanged; flag off or no point: the placement is exactly as before.
  const aimed = options => G.MEGA_FLAGS?.mega248C145 === true && Number.isFinite(options?.x) && Number.isFinite(options?.y);
  const JAW_DX = 104, JAW_DY = 105;
  const staticAimed = options => reduced() && aimed(options);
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
  function castScene(player, options = {}) {
    if (!on() || !visible() || (reduced() && !aimed(options)) || ![player?.x, player?.y].every(Number.isFinite) || active) return false;
    const at = aimed(options), token = epoch, origin = at ? { x: options.x + JAW_DX, y: options.y + JAW_DY } : { x: player.x, y: player.y };
    load().then(pack => {
      if (!pack || token !== epoch || !on() || !visible() || (reduced() && !at) || active) return;
      active = { ...pack, origin, caster: at ? null : player, staticPose: staticAimed(options), time: 0, bitmaps: new Map(), failed: false };
    });
    return true;
  }
  function drawScene(ctx, effect) {
    if (!on() || (reduced() && !effect.staticPose) || !visible() || effect.failed) return;
    const age = effect.staticPose ? (effect.time < 0.8 ? 0.5 : 0.8) : effect.time;
    const last = effect.index.frames.length - 1, n = Math.min(Math.floor(age * effect.index.fps), last);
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
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost) return false;
      return reduced() && !aimed(options) ? base.cast(player, move, options) : castScene(player, options);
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
