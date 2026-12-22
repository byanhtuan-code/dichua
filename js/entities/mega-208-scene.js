/* Mega 208 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the C6/C9 rows stay byte-identical; this file wraps G.MegaSignatureFX (loaded before it, after the other scene hooks) so that,
 * only when the flag G.MEGA_FLAGS.mega208V1 is exactly true, the v1 crystal-rain effect (baked into the frame pack below by tools/mega-208-reference-bake.cjs) replaces the baked sheet
 * for the 'mega-signature-208' effect id only. The flag is OFF by default (undefined = off): with it off every call is delegated unchanged. Every other effect id, and the calm / reduced-motion
 * static frame of this one, is delegated to the wrapped object with the arguments it got.
 * Presentation only: nothing is read from or written to the world. The baked frames are world pixels (index scale 1), anchored at the caster's feet (player x, y: the effect's ground is the player's ground line).
 * The effect lasts 4.4 s and the move recharges every 2.4 s, so up to three scenes overlap (each cast keeps its own origin and time).
 * The pack is lazy-loaded: warm() never fetches it; the first cast of this effect does (no preload, not in the main bundle).
 * Frames are baked offline (132 palette PNG frames at 30 Hz in one pack); nothing is painted at run time. Each frame is decoded off the main thread by createImageBitmap a few frames ahead
 * and drawn with one drawImage, so a slow decode drops an effect frame, never blocks the game. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-208', INDEX = 'assets/mega-signatures/signature-208-v1-frames.json', PACK = 'assets/mega-signatures/signature-208-v1-frames.bin', LOOKAHEAD = 8, MAX_SCENES = 3;
  const on = () => G.MEGA_FLAGS?.mega208V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const closeAll = effect => { for (const v of effect.bitmaps.values()) v?.close?.(); effect.bitmaps.clear(); };
  let active = [], epoch = 0, loadPromise = null, pending = 0;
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
      if (!active.includes(effect) || !effect.bitmaps.has(n)) { bitmap.close?.(); return; }
      effect.bitmaps.set(n, bitmap);
    }, () => { effect.failed = true; });
  }
  function release(effect, n) {
    for (const [k, v] of effect.bitmaps) if (k < n - 2) { v?.close?.(); effect.bitmaps.delete(k); }
  }
  function castScene(player) {
    if (!visible() || reduced() || ![player?.x, player?.y].every(Number.isFinite) || active.length + pending >= MAX_SCENES) return false;
    const token = epoch, origin = { x: player.x, y: player.y };
    pending++;
    load().then(pack => {
      if (token === epoch) pending--;
      if (!pack || token !== epoch || !on() || !visible() || reduced() || active.length >= MAX_SCENES) return;
      active.push({ ...pack, origin, caster: player, time: 0, bitmaps: new Map(), failed: false });
    });
    return true;
  }
  function drawScene(ctx, effect) {
    if (effect.failed) return;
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
      ctx.translate(Math.round(effect.origin.x), Math.round(effect.origin.y));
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
      if (!Number.isFinite(dt) || dt < 0 || !active.length) return;
      for (const effect of active) {
        effect.time += dt;
        if (effect.caster && !effect.caster.dead && Number.isFinite(effect.caster.x) && Number.isFinite(effect.caster.y)) effect.origin = { x: effect.caster.x, y: effect.caster.y };
      }
      active = active.filter(effect => {
        if (effect.time < effect.index.frames.length / effect.index.fps) return true;
        closeAll(effect); return false;
      });
    },
    draw(ctx) { base.draw(ctx); if (active.length && on() && visible() && !reduced()) for (const effect of active) drawScene(ctx, effect); },
    clear(owner) { epoch++; pending = 0; for (const effect of active) closeAll(effect); active = []; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
