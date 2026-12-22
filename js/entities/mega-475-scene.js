/* Mega 475 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the C6/C9 rows stay byte-identical; this file wraps G.MegaSignatureFX (loaded before it, after the other scene hooks) so that,
 * only when the flag G.MEGA_FLAGS.mega475V1 is exactly true, the reference effect (baked into the frame pack below by tools/mega-475-reference-bake.cjs) replaces the baked sheet
 * for the 'mega-signature-475' effect id only. The flag is OFF by default (undefined = off): with it off every call is delegated unchanged. Every other effect id, and the calm / reduced-motion
 * static frame of this one, is delegated to the wrapped object with the arguments it got.
 * Presentation only: nothing is read from or written to the world. The baked frames are reference pixels at camera scale 3.2 (index scale 3.2 = reference pixels per world unit), anchored at the caster
 * (player x, y minus G.LIFT, the same anchor as the baked sheet); one scene is drawn at most at a time.
 * The small pack is lazy-loaded: warm() never fetches it; the first cast of this effect does (no preload, not in the main bundle).
 * Frames are baked offline (102 PNG frames at 30 Hz in one pack); nothing is painted at run time. Each frame is decoded off the main thread by createImageBitmap a few frames ahead
 * and drawn with one drawImage, so a slow decode drops an effect frame, never blocks the game. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-475', INDEX = 'assets/mega-signatures/signature-475-v10-frames.json', PACK = 'assets/mega-signatures/signature-475-v10-frames.bin', LOOKAHEAD = 8;
  const on = () => G.MEGA_FLAGS?.mega475V1 === true;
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
      active = { ...pack, origin, owner: player, time: 0, bitmaps: new Map(), failed: false };
    });
    return true;
  }
  // The scene follows the live caster (position read every draw, game time drives the frames); the cast-time origin is the fallback if the caster is gone.
  const followed = effect => { const p = effect.owner; return p && !p.dead && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : effect.origin; };
  function drawScene(ctx, effect) {
    if (effect.failed) return;
    const o = followed(effect);
    const last = effect.index.frames.length - 1, n = Math.min(Math.floor(effect.time * effect.index.fps), last);
    for (let k = n; k <= Math.min(last, n + LOOKAHEAD); k++) request(effect, k);
    release(effect, n);
    // The field dim of this move is not part of the pack frames; it is drawn here from the baked alpha table (over the sprites: the hook runs in the effect pass).
    const dim = effect.index.dim, da = dim ? dim.alpha[n] || 0 : 0;
    if (da > 0) {
      ctx.save();
      try {
        ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1)) * da;
        ctx.fillStyle = dim.color;
        ctx.fillRect(Math.round(o.x) + dim.rect[0], Math.round(o.y - (G.LIFT ?? 0)) + dim.rect[1], dim.rect[2], dim.rect[3]);
      } finally { ctx.restore(); }
    }
    let bitmap = null;
    for (let k = n; k >= Math.max(0, n - 3) && !bitmap; k--) bitmap = effect.bitmaps.get(k);
    if (!bitmap) return;
    const K = effect.index.scale;
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(o.x), Math.round(o.y - (G.LIFT ?? 0)));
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
      if (active.time >= active.index.frames.length / active.index.fps) { closeAll(active); active = null; }
    },
    draw(ctx) { base.draw(ctx); if (active && on() && visible() && !reduced()) drawScene(ctx, active); },
    clear(owner) { epoch++; if (active) closeAll(active); active = null; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
