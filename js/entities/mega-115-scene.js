/* Mega 115 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the C6/C9 rows stay byte-identical; this file wraps G.MegaSignatureFX (loaded before it, including the Mega 65 hook) so that
 * the v43 rock-slide effect (baked into the frame pack below by tools/mega-115-bake.mjs) replaces the baked sheet for the 'mega-signature-115' effect id only. Every other effect id, and the calm / reduced-motion
 * static frame of this one, is delegated to the wrapped object with the arguments it got. The effect plays only when the flag G.MEGA_FLAGS.mega115V1 is exactly true (OFF by default: with it off every call is delegated unchanged) and the existing Mega signature binding casts it. The native damaging cast always runs; this hook only draws on top of it, follows the caster and animates with game time.
 * Presentation only: nothing is read from or written to the world. The baked frames are one painter pixel per image pixel (index scale 1 = one world unit; reference camera scale 3.2); one scene is drawn at most at a time.
 * The 1.2 MB pack is lazy-loaded: warm() never fetches it; the first cast of this effect does (no preload, not in the main bundle).
 * Frames are baked offline (tools/mega-115-bake.mjs, 162 lossless PNG frames at 60 Hz in one pack); nothing is painted at run time. Each frame is decoded off the main thread by
 * createImageBitmap a few frames ahead and drawn with one drawImage, so a slow decode drops an effect frame, never blocks the game. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-115', INDEX = 'assets/mega-signatures/signature-115-v43-frames.json', PACK = 'assets/mega-signatures/signature-115-v43-frames.bin', LOOKAHEAD = 8, FEET_DY = 24;
  const on = () => G.MEGA_FLAGS?.mega115V1 === true || G.MEGA_FLAGS?.mega115C145 === true;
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
      if (!pack || token !== epoch || !on() || !visible() || reduced() || active) return;
      active = { ...pack, origin, caster: player, time: 0, bitmaps: new Map(), failed: false };
    });
    return true;
  }
  function drawScene(ctx, effect) {
    if (reduced() || !visible() || effect.failed) return;
    const last = effect.index.frames.length - 1, n = Math.min(Math.floor(effect.time * effect.index.fps), last);
    for (let k = n; k <= Math.min(last, n + LOOKAHEAD); k++) request(effect, k);
    release(effect, n);
    let frame = n, bitmap = null;
    for (; frame >= Math.max(0, n - 3); frame--) {
      bitmap = effect.bitmaps.get(frame);
      if (bitmap) break;
    }
    if (!bitmap) return;
    const K = effect.index.scale;
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(effect.origin.x), Math.round(effect.origin.y - (G.LIFT ?? 0) + FEET_DY)); // pack origin is the hero feet (bake FEET 640,395), so anchor at feet like the 80/282 hooks
      ctx.scale(1 / K, 1 / K);
      ctx.drawImage(bitmap, -effect.index.originX, -effect.index.originY);
      if (ctx.globalAlpha > 0) rockSlidePaint.set(ctx, { caster: effect.caster, x: effect.origin.x,
        y: effect.origin.y - (G.LIFT ?? 0) + FEET_DY, frame, fps: effect.index.fps });
    } finally { ctx.restore(); }
  }
  const rockSlidePaint = new WeakMap();
  function draw(ctx) {
    rockSlidePaint.delete(ctx);
    base.draw(ctx);
    if (active && on()) drawScene(ctx, active);
  }
  function takeRockSlide115Paint(ctx) {
    const paint = rockSlidePaint.get(ctx);
    rockSlidePaint.delete(ctx);
    return paint;
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost) return false;
      return reduced() ? base.cast(player, move, options) : castScene(player);
    },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0 || !active) return;
      active.time += dt;
      if (G.MEGA_FLAGS?.mega115C145 !== true && active.caster && !active.caster.dead && Number.isFinite(active.caster.x) && Number.isFinite(active.caster.y)) active.origin = { x: active.caster.x, y: active.caster.y };
      if (active.time >= active.index.frames.length / active.index.fps) { for (const v of active.bitmaps.values()) v?.close?.(); active = null; }
    },
    draw, takeRockSlide115Paint,
    clear(owner) { epoch++; if (active) for (const v of active.bitmaps.values()) v?.close?.(); active = null; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
