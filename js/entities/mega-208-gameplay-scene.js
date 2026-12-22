/* Accepted 208 v10 bitmap renderer. Painting/decoding is reused; only namespace, private asset paths,
 * target-world origin and authoritative gameplay clock/owner lifetime are adapted. The legacy OFF scene stays untouched. */
(() => {
  const SCENE_ID = 'mega-signature-208', INDEX = 'assets/mega-signatures/signature-208-c145-frames.json', PACK = 'assets/mega-signatures/signature-208-c145-frames.bin', LOOKAHEAD = 8, MAX_SCENES = 3;
  const on = () => G.MEGA_FLAGS?.mega208C145 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const closeAll = effect => { for (const v of effect.bitmaps.values()) v?.close?.(); effect.bitmaps.clear(); };
  let active = [], epoch = 0, loadPromise = null, pending = 0;
  const ownerEpoch = new WeakMap();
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
  function castScene(record) {
    const player = record.pl;
    if (!visible() || ![record.origin.x, record.origin.y].every(Number.isFinite) || active.length + pending >= MAX_SCENES) return false;
    const token = epoch, ownerToken = ownerEpoch.get(player) || 0;
    pending++;
    load().then(pack => {
      if (token === epoch) pending--;
      if (!pack || record.t >= pack.index.frames.length / pack.index.fps || token !== epoch || ownerToken !== (ownerEpoch.get(player) || 0) || !on() || !visible() || active.length >= MAX_SCENES) return;
      const effect = { ...pack, origin: record.origin, clock: record, time: record.t, bitmaps: new Map(), failed: false };
      active.push(effect);
      const frame = Math.floor(effect.time * effect.index.fps);
      for (let n = frame; n <= frame + LOOKAHEAD; n++) request(effect, n);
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
  G.Mega208Paint = Object.freeze({
    cast(record) {
      if (!on() || record?.m?.megaEffect !== SCENE_ID) return false;
      if (reduced()) return G.MegaSignatureFX?.cast({ x: record.origin.x, y: record.origin.y, aim: 0 }, record.m, { ghost: false }) ?? false;
      return castScene(record);
    },
    update(dt) {
      if (!Number.isFinite(dt) || dt < 0) return;
      for (const effect of active) effect.time = effect.clock.t;
      active = active.filter(effect => {
        if (effect.time < effect.index.frames.length / effect.index.fps) return true;
        closeAll(effect); return false;
      });
    },
    draw(ctx) { if (active.length && on() && visible() && !reduced()) for (const effect of active) drawScene(ctx, effect); },
    clear(owner) {
      if (owner) ownerEpoch.set(owner, (ownerEpoch.get(owner) || 0) + 1);
      else { epoch++; pending = 0; }
      active = active.filter(effect => { if (owner && effect.clock.pl !== owner) return true; closeAll(effect); return false; });
    },
    async warm() { return on() ? !!(await load()) : false; },
    get active() { return active; }
  });
})();
