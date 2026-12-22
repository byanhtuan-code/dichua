/* Mega 807 Plasma Fists scene hook. Wraps G.MegaSignatureFX (loaded before it, after the other scene hooks) so that, only while
 * G.MEGA_FLAGS.mega807V1 is exactly true, a cast record from js/systems/mega-plasma-fists-807.js is drawn for the 'mega-signature-807'
 * effect id. With the flag off (undefined = off) every call is delegated unchanged; every other effect id is delegated too.
 * Presentation only: positions are read from the record and the live caster, nothing is written to the world.
 * Art: clips baked offline by tools/mega-807-bake.cjs from tools/mega-807-art/ on the pixelfx core with its own blue lightning (MIT):
 * bolt form, the punch zap (lightning/zap-hit), the trail burst (lightning/thunderclap), bolt return, and the dash arc strip. They are
 * placed at the live punch spots in world pixels; the zap and the arc are turned along the dash, and the arc strip is tiled along each
 * span between two foes. The punching caster is its own sprite with a blue flash. The pack is lazy-loaded on the first cast (warm()
 * never fetches it). While the caster is lightning (cast until just after the burst) its normal sprite is hidden (hidesCaster). */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-807', INDEX = 'assets/mega-signatures/signature-807-v1-frames.json', PACK = 'assets/mega-signatures/signature-807-v1-frames.bin';
  const FLASH = '#a8e2ff';
  const PUNCH = 0.07, HIDE_AFTER = 0.06, TRAIL_FADE = 0.4, MID = 20, LUNGE = 12, ARC_L = 96;
  const on = () => G.MEGA_FLAGS?.mega807V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  let records = [], pack = null, loadPromise = null;
  // Fetch the index and bin once, then decode every clip frame off the main thread.
  function load() {
    if (loadPromise) return loadPromise;
    loadPromise = new Promise(resolve => idle(async () => {
      try {
        const [ir, pr] = await Promise.all([fetch(INDEX), fetch(PACK)]);
        if (!ir.ok || !pr.ok) throw new Error('scene asset');
        const index = await ir.json(), bytes = new Uint8Array(await pr.arrayBuffer());
        if (!Array.isArray(index.frames) || !index.frames.length || bytes.length !== index.binBytes) throw new Error('scene pack');
        const bitmaps = await Promise.all(index.frames.map(([off, len]) => createImageBitmap(new Blob([bytes.subarray(off, off + len)], { type: 'image/png' }))));
        pack = { index, bitmaps };
        resolve(pack);
      } catch { loadPromise = null; resolve(null); }
    }));
    return loadPromise;
  }
  const fpsOf = c => c.fps || pack.index.fps;
  const frameOf = (c, age) => Math.floor(age * fpsOf(c) + 1e-6);
  function clip(ctx, key, age, x, y, k = 1) {
    const c = pack?.index.clips[key], f = c ? frameOf(c, age) : -1;
    if (!c || f < 0 || f >= c.count) return;
    const bm = pack.bitmaps[c.first + f];
    if (!bm) return;
    // Clip anchors are the feet (ground level); the clips draw their own heights.
    if (k === 1) ctx.drawImage(bm, Math.round(x - c.ox), Math.round(y - c.oy));
    else ctx.drawImage(bm, Math.round(x - c.ox * k), Math.round(y - c.oy * k), Math.round(c.w * k), Math.round(c.h * k));
  }
  // A clip frame turned to angle ang around its anchor, set at (x, y); sx stretches it along its own x.
  function turned(ctx, key, f, x, y, ang, sx = 1) {
    const c = pack?.index.clips[key];
    if (!c || f < 0 || f >= c.count) return;
    const bm = pack.bitmaps[c.first + f];
    if (!bm) return;
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(ang); ctx.scale(sx, 1);
    ctx.drawImage(bm, -c.ox, -c.oy);
    ctx.restore();
  }
  // One dash span from (x0, y0) to (x1, y1) at body height: the baked arc strip (ARC_L px long) tiled along it, each tile stretched to fit.
  // Frames 0-1 strike white, 2-13 crackle (each tile its own frame, changing every 60 fps step), 14-17 the white overload at the burst.
  function span(ctx, x0, y0, x1, y1, seed, age, burst) {
    const L = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0), n = Math.max(1, Math.round(L / ARC_L)), step = L / n;
    const live = Math.floor(age * 60 + 1e-6);
    for (let i = 0; i < n; i++) {
      const f = burst >= 0 ? 14 + Math.min(3, burst) : live < 2 ? live : 2 + (live + seed * 5 + i * 7) % 12;
      turned(ctx, 'arc', f, x0 + Math.cos(ang) * step * i, y0 + Math.sin(ang) * step * i - MID, ang, step / ARC_L);
    }
  }
  const sprite = (ctx, pl, x, y, alpha) => { try { pl.anim?.draw?.(ctx, x, y, { alpha, flash: true, softFlash: true, color: FLASH }); } catch { /* a missing sheet only skips the punch pose */ } };
  function drawRec(ctx, rec) {
    const T = rec.time, pl = rec.pl, o = rec.origin, ga = ctx.globalAlpha;
    clip(ctx, 'form', T, o.x, o.y);
    // The trail: every reached span stays lit until the burst, flashes white on it (4 frames), then fades out.
    const after = rec.boomed ? T - rec.boom : -1, ta = rec.boomed ? Math.max(0, 1 - after / TRAIL_FADE) : 1, burst = rec.boomed ? Math.floor(after * 60) : -1;
    let px = o.x, py = o.y, ang = 0;
    for (let i = 0; i < rec.hops.length; i++) {
      const h = rec.hops[i];
      if (T < h.t) break;
      const age = T - h.t, moved = Math.abs(h.x - px) > 1 || Math.abs(h.y - py) > 1;
      if (moved) ang = Math.atan2(h.y - py, h.x - px);
      if (ta > 0 && moved) { ctx.globalAlpha = ga * ta; span(ctx, px, py, h.x, h.y, i + 1, age, burst >= 0 && burst < 4 ? burst : -1); }
      ctx.globalAlpha = ga;
      if (!rec.boomed) {
        if (age < PUNCH) sprite(ctx, pl, h.x - Math.cos(ang) * LUNGE, h.y - Math.sin(ang) * LUNGE * 0.5, 1);
        // The library zap, turned to come in along the dash, at the foe's middle.
        const c = pack.index.clips.hit;
        if (c) turned(ctx, 'hit', frameOf(c, age), h.x, h.y - MID, ang);
      }
      px = h.x; py = h.y;
    }
    ctx.globalAlpha = ga;
    if (rec.boomed && rec.spots) {
      const k = rec.R / (pack.index.boomR || rec.R);
      for (const c of rec.spots) clip(ctx, 'boom', after, c.x, c.y, k);
      if (!pl.dead) clip(ctx, 'back', after, pl.x, pl.y);
    }
  }
  function hidesCaster(player) {
    // The caster stays visible until the clip pack is decoded (the first cast loads it): never hidden with nothing drawn.
    return !!base.hidesCaster?.(player) || (!!pack && on() && visible() && !reduced() && records.some(r => r.pl === player && !r.done && r.time < r.boom + HIDE_AFTER));
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost || !options.plasma807) return false;
      records.push(options.plasma807);
      load();
      return true;
    },
    update(dt) {
      base.update(dt);
      records = records.filter(r => !r.done && !r.pl?.dead && !r.pl?.visualDisposed);
    },
    draw(ctx) {
      base.draw(ctx);
      if (!records.length || !pack || !on() || !visible() || reduced()) return;
      ctx.save();
      try {
        ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
        ctx.imageSmoothingEnabled = false;
        for (const rec of records) if (!rec.done) drawRec(ctx, rec);
      } finally { ctx.restore(); }
    },
    clear(owner) { records = owner ? records.filter(r => r.pl !== owner) : []; return base.clear(owner); },
    hidesCaster,
    async warm() { await base.warm(); }
  });
})();
