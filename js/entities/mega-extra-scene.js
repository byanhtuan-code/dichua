/* Mega extra-form scenes for dex 319 (wiring M2b; dex 227 is lane A's mega-227-scene.js). js/entities/mega-signature-fx.js and js/systems/combat.js stay unchanged; this file wraps G.MegaSignatureFX
 * (loaded before it) so that, only when the flag G.MEGA_FLAGS.mega<dex>V1 is exactly true (default false), the committed baked frame pack of the effect id 'mega-signature-<dex>' is drawn.
 * With the flag off every call is delegated unchanged. The scene is a drawing on top of the native cast: cast() returns false, so the native damaging cast of the resolved start move
 * runs exactly as before and nothing here deals, changes or reads damage. The scene advances with game time (update(dt)) and is anchored to the live caster each frame (x, y - G.LIFT).
 * Packs: assets/mega-signatures/signature-319-v1-frames.{json,bin} (30 Hz) and signature-227-v1-frames.{json,bin} (60 Hz); both are lazy-loaded on the first cast (never preloaded),
 * decoded off the main thread a few frames ahead (createImageBitmap) and drawn with one drawImage per frame, so a slow decode drops an effect frame, never blocks the game.
 * Frame pixels are reference pixels at camera scale index.scale, anchored at index.originX/originY. Presentation only. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const PACKS = {
    319: { index: 'assets/mega-signatures/signature-319-v1-frames.json', bin: 'assets/mega-signatures/signature-319-v1-frames.bin' }
  };
  const BY_ID = { 'mega-signature-319': 319 };
  const LOOKAHEAD = 8, MAX_PER_DEX = 2;
  const on = dex => G.MEGA_FLAGS?.['mega' + dex + 'V1'] === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const loads = new Map();
  let scenes = [], epoch = 0;
  function load(dex) {
    if (loads.has(dex)) return loads.get(dex);
    const promise = new Promise(resolve => idle(async () => {
      try {
        const [ir, pr] = await Promise.all([fetch(PACKS[dex].index), fetch(PACKS[dex].bin)]);
        if (!ir.ok || !pr.ok) throw new Error('scene asset');
        const index = await ir.json(), bytes = new Uint8Array(await pr.arrayBuffer());
        if (!Array.isArray(index.frames) || !index.frames.length || bytes.length !== index.binBytes) throw new Error('scene pack');
        resolve({ index, bytes });
      } catch { loads.delete(dex); resolve(null); }
    }));
    loads.set(dex, promise);
    return promise;
  }
  const closeAll = s => { for (const v of s.bitmaps.values()) v?.close?.(); s.bitmaps.clear(); };
  function request(s, n) {
    if (n < 0 || n >= s.index.frames.length || s.bitmaps.has(n)) return;
    const [off, len] = s.index.frames[n];
    s.bitmaps.set(n, null);
    createImageBitmap(new Blob([s.bytes.subarray(off, off + len)], { type: 'image/png' })).then(bitmap => {
      if (!scenes.includes(s) || !s.bitmaps.has(n)) { bitmap.close?.(); return; }
      s.bitmaps.set(n, bitmap);
    }, () => { s.failed = true; });
  }
  function castScene(dex, player, options) {
    if (options?.ghost || !visible() || reduced() || ![player?.x, player?.y].every(Number.isFinite)) return;
    if (scenes.filter(s => s.dex === dex).length >= MAX_PER_DEX) return;
    const token = epoch;
    load(dex).then(pack => {
      if (!pack || token !== epoch || !on(dex) || !visible() || reduced() || scenes.filter(s => s.dex === dex).length >= MAX_PER_DEX) return;
      scenes.push({ dex, player, ...pack, time: 0, bitmaps: new Map(), failed: false });
    });
  }
  function drawScene(ctx, s) {
    if (s.failed) return;
    const last = s.index.frames.length - 1, n = Math.min(Math.floor(s.time * s.index.fps), last);
    for (let k = n; k <= Math.min(last, n + LOOKAHEAD); k++) request(s, k);
    for (const [k, v] of s.bitmaps) if (k < n - 2) { v?.close?.(); s.bitmaps.delete(k); }
    let bitmap = null;
    for (let k = n; k >= Math.max(0, n - 3) && !bitmap; k--) bitmap = s.bitmaps.get(k);
    if (!bitmap) return;
    const K = s.index.scale, p = s.player;
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(p.x), Math.round(p.y - (G.LIFT ?? 0)));
      ctx.scale(1 / K, 1 / K);
      ctx.drawImage(bitmap, -s.index.originX, -s.index.originY);
    } finally { ctx.restore(); }
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      const dex = BY_ID[move?.megaEffect];
      if (dex && on(dex)) { if (reduced()) return base.cast(player, move, options); castScene(dex, player, options); return false; }
      return base.cast(player, move, options);
    },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0 || !scenes.length) return;
      for (const s of scenes) s.time += dt;
      const keep = scenes.filter(s => s.time < s.index.frames.length / s.index.fps && !s.player.dead && !s.player.visualDisposed && on(s.dex));
      for (const s of scenes) if (!keep.includes(s)) closeAll(s);
      scenes = keep;
    },
    draw(ctx) { base.draw(ctx); G.MegaAquaJet319?.draw(ctx); if (scenes.length && visible() && !reduced()) for (const s of scenes) drawScene(ctx, s); },
    clear(owner) {
      epoch++;
      for (const s of scenes) if (!owner || s.player === owner) closeAll(s);
      scenes = owner ? scenes.filter(s => s.player !== owner) : [];
      return base.clear(owner);
    },
    async warm() { await base.warm(); }
  });
})();
