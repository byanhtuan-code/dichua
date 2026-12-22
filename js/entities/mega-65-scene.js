/* Mega 65 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the C6/C9 rows stay byte-identical; this file wraps G.MegaSignatureFX (loaded before it) so that
 * the v16 psychic effect (baked frames, tools/mega-65-bake.cjs) replaces the baked sheet for the 'mega-signature-65' effect id only. Every other effect id, and the calm / reduced-motion
 * static frame of this one, is delegated unchanged unless mega65C145 supplies the approved ring layout. That path uses lossless zone crops; reduced motion holds hit keyframes.
 * Presentation only: nothing is read from or written to the world. The effect geometry is screen pixels at camera scale 3.2 (K); one scene is drawn at most at a time.
 * Frames are baked offline (80 palette PNG slots, under 1 MB, in one pack); nothing is painted at run time. The pack is fetched on the FIRST CAST only (never at menu or warm-up,
 * and mega-65-fx.js, the bake source, is not part of the game bundle). Each frame is decoded off the main thread by createImageBitmap a few frames ahead and drawn with one
 * drawImage, so a slow decode drops an effect frame, never blocks the game. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-65', INDEX = 'assets/mega-signatures/signature-65-v16-frames.json', PACK = 'assets/mega-signatures/signature-65-v16-frames.bin', LOOKAHEAD = 8;
  const layered = options => G.MEGA_FLAGS?.mega65C145 === true && options?.psychicLayout;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const closeAll = effect => { for (const v of effect.bitmaps.values()) v?.close?.(); effect.bitmaps.clear(); };
  let active = null, epoch = 0;
  const loads = new Map();
  function load(layers) {
    const key = layers ? 'layers' : 'frames';
    if (loads.has(key)) return loads.get(key);
    const promise = new Promise(resolve => idle(async () => {
      try {
        const [ir, pr] = await Promise.all([fetch(layers ? INDEX.replace('-frames.', '-layers.') : INDEX), fetch(layers ? PACK.replace('-frames.', '-layers.') : PACK)]);
        if (!ir.ok || !pr.ok) throw new Error('scene asset');
        const index = await ir.json(), bytes = new Uint8Array(await pr.arrayBuffer());
        if (!Array.isArray(index.slots) || !Array.isArray(index.frames) || !index.frames.length || bytes.length !== index.binBytes) throw new Error('scene pack');
        resolve({ index, bytes });
      } catch { loads.delete(key); resolve(null); }
    }));
    loads.set(key, promise);
    return promise;
  }
  // Decode a slot once (async, off the main thread); only the slots of the next few frames and the one on screen are kept.
  function request(effect, slot) {
    if (effect.bitmaps.has(slot)) return;
    const [off, len] = effect.index.slots[slot];
    effect.bitmaps.set(slot, null);
    createImageBitmap(new Blob([effect.bytes.subarray(off, off + len)], { type: 'image/png' })).then(bitmap => {
      if (active !== effect || !effect.bitmaps.has(slot)) { bitmap.close?.(); return; }
      effect.bitmaps.set(slot, bitmap);
    }, () => { effect.failed = true; });
  }
  function castScene(player, options) {
    if (!visible() || (reduced() && !layered(options)) || ![player?.x, player?.y].every(Number.isFinite) || active) return false;
    const plan = layered(options), token = epoch, origin = { x: player.x, y: player.y };
    load(!!plan).then(pack => {
      if (!pack || token !== epoch || !visible() || (reduced() && !plan) || active) return;
      active = { ...pack, plan, origin, caster: player, time: 0, bitmaps: new Map(), failed: false, shown: -1 };
    });
    return true;
  }
  function drawLayers(ctx, effect) {
    if (!visible() || effect.failed) return;
    const { index, plan } = effect;
    const phases = [0, 0.55, 41 / 30, 43 / 30, 45 / 30, 47 / 30, 49 / 30];
    const time = reduced() ? phases.filter(t => t <= effect.time).at(-1) : effect.time;
    const n = Math.min(Math.floor(time * index.fps), index.frames.length - 1);
    const want = new Set();
    const parts = slot => index.slots[slot].map((part, i) => ({ part, key: slot + ':' + i }));
    function requestPart(part, key) {
      if (effect.bitmaps.has(key)) return;
      effect.bitmaps.set(key, null);
      const [, , , off, len] = part;
      createImageBitmap(new Blob([effect.bytes.subarray(off, off + len)], { type: 'image/png' })).then(bitmap => {
        if (active !== effect || !effect.bitmaps.has(key)) { bitmap.close?.(); return; }
        effect.bitmaps.set(key, bitmap);
      }, () => { effect.failed = true; });
    }
    for (let k = n; k <= Math.min(index.frames.length - 1, n + LOOKAHEAD); k++) {
      for (const { part, key } of parts(index.frames[k])) { want.add(key); requestPart(part, key); }
    }
    if (parts(index.frames[n]).every(({ key }) => effect.bitmaps.get(key))) effect.shown = index.frames[n];
    if (effect.shown < 0) return;
    const shown = parts(effect.shown), keep = new Set(shown.map(p => p.key));
    for (const [key, bitmap] of effect.bitmaps) if (!want.has(key) && !keep.has(key)) { bitmap?.close?.(); effect.bitmaps.delete(key); }
    for (const { part, key } of shown) {
      const [id, x, y] = part, zone = id === 'A' ? null : plan.pieces[Number(id) + 1];
      const anchor = zone ? plan.centre : { x: effect.origin.x, y: effect.origin.y - (G.LIFT ?? 0) };
      const original = zone ? index.anchors[Number(id)] : [0, 0];
      ctx.save();
      try {
        ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
        ctx.imageSmoothingEnabled = false;
        // All crops share subpixel placement, preserving exact recomposition at zero rotation before the caster moves.
        ctx.translate(anchor.x, anchor.y);
        ctx.scale(1 / index.scale, 1 / index.scale);
        ctx.drawImage(effect.bitmaps.get(key), x - index.originX + (zone ? (zone.x - original[0]) * index.scale : 0),
          y - index.originY + (zone ? (zone.y - original[1]) * index.scale : 0));
      } finally { ctx.restore(); }
    }
  }
  function drawScene(ctx, effect) {
    if (effect.plan) return drawLayers(ctx, effect);
    if (reduced() || !visible() || effect.failed) return;
    const frames = effect.index.frames, last = frames.length - 1, n = Math.min(Math.floor(effect.time * effect.index.fps), last), want = new Set();
    for (let k = n; k <= Math.min(last, n + LOOKAHEAD); k++) want.add(frames[k]);
    for (const slot of want) request(effect, slot);
    if (effect.bitmaps.get(frames[n])) effect.shown = frames[n];
    for (const [slot, v] of effect.bitmaps) if (!want.has(slot) && slot !== effect.shown) { v?.close?.(); effect.bitmaps.delete(slot); }
    const bitmap = effect.shown >= 0 ? effect.bitmaps.get(effect.shown) : null;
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
      return reduced() && !layered(options) ? base.cast(player, move, options) : castScene(player, options);
    },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0 || !active) return;
      active.time += dt;
      if (active.caster && !active.caster.dead && Number.isFinite(active.caster.x) && Number.isFinite(active.caster.y)) active.origin = { x: active.caster.x, y: active.caster.y }; // follows the caster; the frames are caster-centred, not aimed
      if (active.time >= active.index.duration) { closeAll(active); active = null; }
    },
    draw(ctx) { base.draw(ctx); if (active) drawScene(ctx, active); },
    clear(owner) { epoch++; if (active) closeAll(active); active = null; return base.clear(owner); },
    warm() { return base.warm(); } // the frame pack is deliberately NOT fetched here: first cast only
  });
})();
