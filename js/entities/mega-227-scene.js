/* Mega 227 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the C6/C9 rows stay byte-identical; this file wraps G.MegaSignatureFX (loaded before it, including the Mega 65 hook) so that
 * the v1 blade-whirlwind effect (baked into the frame pack below by tools/mega-227-bake.cjs) replaces the baked sheet for the 'mega-signature-227' effect id only. Every other effect id, and the calm / reduced-motion
 * static frame of this one, is delegated to the wrapped object with the arguments it got. Only G.MEGA_FLAGS.mega227V1 exactly true enables this candidate; native form eligibility is unchanged.
 * Presentation only: nothing is read from or written to the world. The effect geometry is screen pixels at camera scale 3.2 (K); one scene is drawn at most at a time.
 * The 1.4 MB pack is lazy-loaded: warm() never fetches it; the first cast of this effect does (no preload, not in the main bundle).
 * Frames are baked offline (tools/mega-227-bake.cjs, 94 palette PNG frames at 60 Hz in one pack); nothing is painted at run time. Each frame is decoded off the main thread by
 * createImageBitmap a few frames ahead and drawn with one drawImage, so a slow decode drops an effect frame, never blocks the game. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-227', INDEX = 'assets/mega-signatures/signature-227-v1-frames.json', PACK = 'assets/mega-signatures/signature-227-v1-frames.bin', LOOKAHEAD = 8;
  const DASH_TIME = 0.14, RESTORE_TIME = 1.2;
  const on = () => G.MEGA_FLAGS?.mega227V1 === true;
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
  function castScene(player, whirlwind) {
    if (!visible() || reduced() || ![player?.x, player?.y].every(Number.isFinite) || active) return false;
    const token = epoch, origin = whirlwind?.origin ?? { x: player.x, y: player.y };
    load().then(pack => {
      if (!pack || token !== epoch || !on() || !visible() || reduced() || active) return;
      active = { ...pack, origin, start: whirlwind?.start, caster: player, time: 0, bitmaps: new Map(), failed: false };
      for (let index = 0; index < LOOKAHEAD; index++) request(active, index);
    });
    return true;
  }
  function hidesCaster(player) {
    return base.hidesCaster?.(player) || (!!active?.start && active.caster === player && !player.dead && !player.visualDisposed && on() && visible() && !reduced() && !active.failed && active.time < RESTORE_TIME && (active.time < DASH_TIME || active.painted));
  }
  function drawScene(ctx, effect) {
    if (reduced() || !visible() || effect.failed) return;
    if (effect.start && effect.time < DASH_TIME) {
      const progress = 1 - (1 - effect.time / DASH_TIME) ** 2;
      const x = effect.start.x + (effect.origin.x - effect.start.x) * progress;
      const y = effect.start.y + (effect.origin.y - effect.start.y) * progress;
      effect.caster.anim?.draw?.(ctx, x, y, { alpha: 1, flash: false });
      return;
    }
    const last = effect.index.frames.length - 1, n = Math.min(Math.floor(effect.time * effect.index.fps), last);
    for (let k = n; k <= Math.min(last, n + LOOKAHEAD); k++) request(effect, k);
    release(effect, n);
    let frame = n, bitmap = null;
    for (; frame >= Math.max(0, n - 3); frame--) {
      bitmap = effect.bitmaps.get(frame);
      if (bitmap) break;
    }
    effect.painted = !!bitmap;
    if (!bitmap) return;
    const K = effect.index.scale;
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(effect.origin.x), Math.round(effect.origin.y - (G.LIFT ?? 0)));
      ctx.scale(1 / K, 1 / K);
      ctx.drawImage(bitmap, -effect.index.originX, -effect.index.originY);
      if (ctx.globalAlpha > 0) tornadoPaint.set(ctx, { caster: effect.caster, origin: effect.origin, age: frame / effect.index.fps });
    } finally { ctx.restore(); }
  }
  const tornadoPaint = new WeakMap();
  function draw(ctx) {
    tornadoPaint.delete(ctx);
    base.draw(ctx);
    if (active && on()) drawScene(ctx, active);
  }
  function takeWhirlwind227Paint(ctx) {
    const paint = tornadoPaint.get(ctx);
    tornadoPaint.delete(ctx);
    return paint;
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost) return false;
      return reduced() ? base.cast(player, move, options) : castScene(player, options.whirlwind);
    },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0 || !active) return;
      active.time += dt;
      if (active.caster.dead || active.caster.visualDisposed || active.time >= active.index.frames.length / active.index.fps) { for (const v of active.bitmaps.values()) v?.close?.(); active = null; }
    },
    draw, takeWhirlwind227Paint,
    clear(owner) { if (!owner || active?.caster === owner || !active) { epoch++; if (active) for (const bitmap of active.bitmaps.values()) bitmap?.close?.(); active = null; } return base.clear(owner); },
    hidesCaster,
    async warm() { await base.warm(); }
  });
})();
