/* Mega 150 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the C6/C9 rows stay byte-identical; this file wraps G.MegaSignatureFX (loaded before it, after the other scene hooks) so that,
 * only when the flag G.MEGA_FLAGS.mega150V1 is exactly true, the v1 force-field wave effect (baked into the frame pack below by tools/mega-150-bake.cjs and tools/mega-150-pack.py) replaces the baked sheet
 * for the 'mega-signature-150' effect id only. The flag is OFF by default (undefined = off): with it off every call is delegated unchanged. Every other effect id, and the calm / reduced-motion
 * static frame of this one, is delegated to the wrapped object with the arguments it got.
 * Presentation only: nothing is read from or written to the world. The baked frames are reference pixels at camera scale 3.2 (index scale 3.2 = reference pixels per world unit), anchored at the caster
 * (player x, y minus G.LIFT, the same anchor as the baked sheet); one scene is drawn at most at a time.
 * The 0.5 MB pack is lazy-loaded: warm() never fetches it; the first cast of this effect does (no preload, not in the main bundle).
 * Frames are baked offline (51 palette PNG frames at 30 Hz in one pack); nothing is painted at run time. Each frame is decoded off the main thread by createImageBitmap a few frames ahead
 * and drawn with one drawImage, so a slow decode drops an effect frame, never blocks the game. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-150', INDEX = 'assets/mega-signatures/signature-150-v1-frames.json', PACK = 'assets/mega-signatures/signature-150-v1-frames.bin', LOOKAHEAD = 8, FEET_DY = 24;
  const on = () => G.MEGA_FLAGS?.mega150V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const closeAll = effect => { for (const v of effect.bitmaps.values()) v?.close?.(); effect.bitmaps.clear(); };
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
    const [off, len] = effect.index.frames[n];
    effect.bitmaps.set(n, null);
    createImageBitmap(new Blob([effect.bytes.subarray(off, off + len)], { type: 'image/png' })).then(bitmap => {
      if (active !== effect || !effect.bitmaps.has(n)) { bitmap.close?.(); return; }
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
  const TINT_ALPHA_CAP = 0.35; // one knob (Controller v6: blend <= 0.35): solid white (1.0) hid the caster eyes and outline; the reference caster stays detailed
  const TINT_END_FRAME = 60;
  function tintCaster(ctx, effect) {
    const caster = effect.caster, anim = caster?.anim;
    if (!anim || typeof anim.draw !== 'function' || !Number.isFinite(caster.x) || !Number.isFinite(caster.y)) return;
    const frame = 24 + effect.time * 60;
    const decay = Math.min(1, Math.max(0, (TINT_END_FRAME - frame) / (TINT_END_FRAME - 40)));
    const a = Math.min(1, Math.max(0, (frame - 34) / 6)) * decay * TINT_ALPHA_CAP * Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
    if (a <= 0) return;
    anim.draw(ctx, caster.x, caster.y, { flash: true, alpha: a, color: '#ffffff' });
  }
  function drawScene(ctx, effect) {
    if (effect.failed) return;
    const last = effect.index.frames.length - 1, n = Math.min(Math.floor(effect.time * effect.index.fps), last);
    for (let k = n; k <= Math.min(last, n + LOOKAHEAD); k++) request(effect, k);
    release(effect, n);
    tintCaster(ctx, effect);
    let bitmap = null;
    for (let k = n; k >= Math.max(0, n - 3) && !bitmap; k--) bitmap = effect.bitmaps.get(k);
    if (!bitmap) return;
    const K = effect.index.scale;
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(effect.origin.x), Math.round(effect.origin.y - (G.LIFT ?? 0) + FEET_DY)); // pack origin is the hero feet (plate 640,400): anchor at feet like the 80/282/115 hooks
      ctx.scale(1 / K, 1 / K);
      ctx.drawImage(bitmap, -effect.index.originX, -effect.index.originY);
    } finally { ctx.restore(); }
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
      if (active.caster && !active.caster.dead && Number.isFinite(active.caster.x) && Number.isFinite(active.caster.y)) active.origin = { x: active.caster.x, y: active.caster.y };
      if (active.time >= active.index.frames.length / active.index.fps) { closeAll(active); active = null; }
    },
    draw(ctx) { base.draw(ctx); G.MegaPsywave150?.draw(ctx); if (active && on() && visible() && !reduced()) drawScene(ctx, active); },
    clear(owner) { epoch++; if (active) closeAll(active); active = null; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
