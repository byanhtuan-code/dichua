/* Mega 701 Flying Press scene hook. Wraps G.MegaSignatureFX (loaded before it, after the other scene hooks) so that, only while
 * G.MEGA_FLAGS.mega701V1 is exactly true, a cast record from js/systems/mega-flying-press-701.js is drawn for the 'mega-signature-701'
 * effect id. With the flag off (undefined = off) every call is delegated unchanged; every other effect id is delegated too.
 * Presentation only: positions are read from the record and the live foes, nothing is written to the world. The caster's animator
 * facing is turned for the spin while it is drawn and put back right after.
 * Art: own clips baked offline by tools/mega-701-bake.cjs from tools/mega-701-art (the cape tornado as a back half and a front half,
 * the wind cut on each foe a tick hits, the landing) are placed at the record's live positions in world pixels; the landing is
 * scaled to the level's landing radius. Between the tornado halves the caster's own sprite spins (three turns a second). Drawn at run
 * time: the tornado's floor shadow, wind streaks on the foes it drags, the leap with its shadow and afterimages, and the caster
 * on the landing spot until its own sprite comes back. The pack is lazy-loaded on the first cast (warm() never fetches it).
 * While the tornado and the leap play (cast until 2.55 s) the caster's normal sprite is hidden (hidesCaster). */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-701', INDEX = 'assets/mega-signatures/signature-701-v1-frames.json', PACK = 'assets/mega-signatures/signature-701-v1-frames.bin';
  const WIND = '#dbe6ff', SKY = '#9bb8ff', CAPE = '#ff8a6a', SHADOW = '#1a1016', LIFT = 14, PULL_R = 110, SPIN_RATE = 24;
  const on = () => G.MEGA_FLAGS?.mega701V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  let records = [], pack = null, loadPromise = null;
  // Fetch the index and bin once, then decode every clip frame (113 small frames) off the main thread.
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
    if (k === 1) ctx.drawImage(bm, Math.round(x - c.ox), Math.round(y - c.oy));
    else ctx.drawImage(bm, Math.round(x - c.ox * k), Math.round(y - c.oy * k), Math.round(c.w * k), Math.round(c.h * k));
  }
  // A squashed disc in 2 px rows.
  function blob(ctx, x, y, r, sq) {
    const ry = r * sq;
    for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) {
      const k = (dy + 1) / ry, w = Math.round(r * Math.sqrt(Math.max(0, 1 - k * k)));
      if (w > 0) ctx.fillRect(Math.round(x) - w, Math.round(y + dy), w * 2, 2);
    }
  }
  // The caster's own sprite at (x, y) facing row dir; the animator's facing is restored after the draw.
  function sprite(ctx, pl, x, y, dir, alpha, flash) {
    const anim = pl.anim;
    if (!anim?.draw) return;
    const keep = anim.dir;
    try { if (dir !== null) anim.dir = dir; anim.draw(ctx, x, y, { alpha, flash, softFlash: true, color: '#ffffff' }); }
    catch { /* a missing sheet only skips the sprite */ }
    finally { anim.dir = keep; }
  }
  function streaks(ctx, rec, ga) {
    const T = rec.time;
    ctx.fillStyle = WIND;
    for (const e of G.EnemyMgr?.all?.() || []) {
      if (!e || e.dead || !Number.isFinite(e.x)) continue;
      const dx = rec.x - e.x, dy = rec.y - e.y, d = Math.hypot(dx, dy);
      if (d >= PULL_R || d < 8) continue;
      const ux = dx / d, uy = dy / d;
      for (let i = 0; i < 4; i++) {
        const u = ((T * 3 + i * 0.25) % 1), px = e.x + ux * u * Math.min(d, 26), py = e.y - 10 + uy * u * Math.min(d, 26) + (i % 2 ? 3 : -3);
        ctx.globalAlpha = ga * 0.7 * (1 - u);
        ctx.fillRect(Math.round(px) - 1, Math.round(py), 3, 1);
      }
    }
  }
  function drawRec(ctx, rec, ga) {
    const P = G.MegaFlyingPress701, T = rec.time, fps = pack.index.fps, pl = rec.pl;
    if (T < P.SPIN) {
      // floor shadow, back half of the tornado, the spinning caster, front half
      ctx.globalAlpha = ga * 0.35; ctx.fillStyle = SHADOW; blob(ctx, rec.x, rec.y, 22, 0.4);
      ctx.globalAlpha = ga;
      const loop = pack.index.clips.twistBack.count, f = Math.floor(T * fps) % loop;
      clip(ctx, 'twistBack', f, rec.x, rec.y);
      sprite(ctx, pl, rec.x, rec.y - LIFT, Math.floor(T * SPIN_RATE) % 8, 0.85, false);
      ctx.globalAlpha = ga;
      clip(ctx, 'twistFront', f, rec.x, rec.y);
      streaks(ctx, rec, ga);
    } else if (T < P.SPIN + P.LEAP) {
      // the leap: shadow shrinking under the arc, warm afterimages trailing the body
      const h = P.height(T), k = 1 - h / 90;
      ctx.globalAlpha = ga * 0.4 * k; ctx.fillStyle = SHADOW; blob(ctx, rec.ex, rec.ey, 12 * k, 0.5);
      ctx.globalAlpha = ga;
      for (const [lag, a] of [[0.06, 0.25], [0.03, 0.4]]) sprite(ctx, pl, rec.ex, rec.ey - P.height(Math.max(P.SPIN, T - lag)), 0, a, true);
      sprite(ctx, pl, rec.ex, rec.ey - h, 0, 1, false);
      if (T > P.SPIN + P.LEAP * 0.5) {
        // falling: speed lines above the body
        ctx.fillStyle = CAPE;
        for (let i = -2; i <= 2; i++) { ctx.globalAlpha = ga * 0.7; ctx.fillRect(Math.round(rec.ex + i * 6), Math.round(rec.ey - h - 40 - Math.abs(i) * 4), 1, 10); }
      }
    }
    ctx.globalAlpha = ga;
    for (const g of rec.gusts) clip(ctx, 'gust', Math.floor((T - g.t) * fps), g.x, g.y);
    if (rec.slammed) {
      const q = T - rec.slamAt;
      clip(ctx, 'slam', Math.floor(q * fps), rec.ex, rec.ey, rec.slamR / (pack.index.slamR || rec.slamR));
      // pressed flat on the floor until the caster's own sprite comes back (2.55 s), so it is never drawn twice
      if (T < rec.hide) { ctx.globalAlpha = ga; sprite(ctx, pl, rec.ex, rec.ey, 0, 1, q < 0.08); }
      if (q < 0.1) { ctx.globalAlpha = ga * (1 - q / 0.1) * 0.5; ctx.fillStyle = SKY; blob(ctx, rec.ex, rec.ey, rec.R * 0.8, 0.62); }
    }
  }
  function hidesCaster(player) {
    // The caster stays visible until the clip pack is decoded (the first cast loads it): never hidden with nothing drawn.
    return !!base.hidesCaster?.(player) || (!!pack && on() && visible() && !reduced() && records.some(r => r.pl === player && !r.done && r.time < r.hide));
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost || !options.press701) return false;
      records.push(options.press701);
      load();
      return true;
    },
    update(dt) {
      base.update(dt);
      records = records.filter(r => !r.done && !r.pl?.dead && !r.pl?.visualDisposed);
    },
    draw(ctx) {
      base.draw(ctx);
      if (!records.length || !pack || !on() || !visible() || reduced() || !G.MegaFlyingPress701) return;
      ctx.save();
      try {
        const ga = ctx.globalAlpha * Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
        ctx.imageSmoothingEnabled = false;
        for (const rec of records) if (!rec.done) drawRec(ctx, rec, ga);
      } finally { ctx.restore(); }
    },
    clear(owner) { records = owner ? records.filter(r => r.pl !== owner) : []; return base.clear(owner); },
    hidesCaster,
    async warm() { await base.warm(); }
  });
})();
