/* Mega 254 Solar Blade scene hook. Wraps G.MegaSignatureFX (loaded before it, after the other scene hooks) so that, only while
 * G.MEGA_FLAGS.mega254V1 is exactly true, a cast record from js/systems/mega-solar-blade-254.js is drawn for the 'mega-signature-254'
 * effect id. With the flag off (undefined = off) every call is delegated unchanged; every other effect id is delegated too.
 * Presentation only: positions are read from the record and the live caster, nothing is written to the world.
 * Art: own clips baked offline by tools/mega-254-bake.cjs from tools/mega-254-art/recipe.js (charge, slash in 8 directions, X landing,
 * X waiting, burst, reappear), placed at the live hop positions in world pixels. The dash streak is a few pixel squares and the
 * afterimages are the caster's own sprite, drawn at run time. The pack is lazy-loaded on the first cast (warm() never fetches it).
 * While the caster dashes (cast until just after the burst) its normal sprite is hidden (hidesCaster). */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-254', INDEX = 'assets/mega-signatures/signature-254-v1-frames.json', PACK = 'assets/mega-signatures/signature-254-v1-frames.bin';
  const LEAF = '#a8f0a0', SUN = '#fff4b8', TRAIL = 0.35, STRIKE = 0.07, HIDE_AFTER = 0.06, MARK_Y = 22;
  const on = () => G.MEGA_FLAGS?.mega254V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  let records = [], pack = null, loadPromise = null;
  // Fetch the index and bin once, then decode every clip frame (210 small frames) off the main thread.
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
  function clip(ctx, key, f, x, y, k = 1) {
    const c = pack?.index.clips[key];
    if (!c || f < 0 || f >= c.count) return;
    const bm = pack.bitmaps[c.first + f];
    if (!bm) return;
    // Clip anchors are the feet (ground level); the clips draw their own heights.
    if (k === 1) ctx.drawImage(bm, Math.round(x - c.ox), Math.round(y - c.oy));
    else ctx.drawImage(bm, Math.round(x - c.ox * k), Math.round(y - c.oy * k), Math.round(c.w * k), Math.round(c.h * k));
  }
  function streak(ctx, x0, y0, x1, y1, a) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3));
    for (let i = 0; i <= n; i++) {
      const u = i / n, x = Math.round(x0 + (x1 - x0) * u), y = Math.round(y0 + (y1 - y0) * u - MARK_Y);
      ctx.globalAlpha = a * (0.35 + 0.65 * u); ctx.fillStyle = LEAF; ctx.fillRect(x - 1, y - 1, 2, 2);
      if (i % 2 === 0) { ctx.fillStyle = SUN; ctx.fillRect(x, y, 1, 1); }
    }
  }
  const sprite = (ctx, pl, x, y, alpha, flash) => { try { pl.anim?.draw?.(ctx, x, y, { alpha, flash, softFlash: true, color: '#ffffff' }); } catch { /* a missing sheet only skips the ghost */ } };
  function drawRec(ctx, rec) {
    const T = rec.time, fps = pack.index.fps, pl = rec.pl, o = rec.origin, ga = ctx.globalAlpha;
    if (T < 12 / fps) clip(ctx, 'charge', Math.floor(T * fps), o.x, o.y);
    let px = o.x, py = o.y;
    const seen = new Set();
    for (const h of rec.hops) {
      if (T < h.t) break;
      const age = T - h.t, a = Math.max(0, 1 - age / TRAIL), ang = Math.atan2(h.y - py, h.x - px);
      if (a > 0) {
        streak(ctx, px, py, h.x, h.y, a * ga);
        ctx.globalAlpha = ga;
        for (const [u, k] of [[0.45, 0.3], [0.75, 0.45]]) sprite(ctx, pl, px + (h.x - px) * u, py + (h.y - py) * u, k * a, false);
      }
      if (age < STRIKE) sprite(ctx, pl, h.x - Math.cos(ang) * 14, h.y - Math.sin(ang) * 6, 0.95, true);
      ctx.globalAlpha = ga;
      const dir = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
      clip(ctx, 'slash' + dir, Math.floor(age * fps), h.x, h.y);
      if (!rec.boomed && !seen.has(h.e)) {
        seen.add(h.e);
        const f = Math.floor(age * fps), inN = pack.index.clips.markIn.count;
        if (f < inN) clip(ctx, 'markIn', f, h.x, h.y); else clip(ctx, 'mark', (f - inN) % pack.index.clips.mark.count, h.x, h.y);
      }
      px = h.x; py = h.y;
    }
    if (rec.boomed && rec.marks) {
      const f = Math.floor((T - rec.boom) * fps), k = rec.R / (pack.index.boomR || rec.R);
      for (const c of rec.marks) clip(ctx, 'boom', f, c.x, c.y, k);
      if (!pl.dead) clip(ctx, 'reappear', f, pl.x, pl.y);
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
      if (options.ghost || !options.solar254) return false;
      records.push(options.solar254);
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
