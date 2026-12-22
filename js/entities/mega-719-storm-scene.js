/* Mega 719 Diamond Storm scene hook. Wraps G.MegaSignatureFX (loaded after js/entities/mega-719-scene.js, so it sees the 719 effect id
 * first) so that, only while G.MEGA_FLAGS.mega719V2 is exactly true, a cast record from js/systems/mega-diamond-storm-719.js is drawn for
 * the 'mega-signature-719' effect id. With the flag off (undefined = off) every call is delegated unchanged, so Jewel Rain (mega719V1)
 * and every other effect id keep their own scenes.
 * Presentation only: positions are read from the record and the live caster, nothing is written to the world.
 * The diamonds are own pixel gems (rose and clear, alternating) drawn at run time on the gameplay orbit (2 px cells) and flight path
 * (3 px cells over a glow, a white launch star, a tapered comet trail), with glitter tails on the orbit that grow with the spin. Art clips are own, baked offline by tools/mega-719-bake.cjs from
 * tools/mega-719-art/ (pixelfx core, MIT): the storm aura at the live caster's feet and, per landing point, the hit (two white hero frames
 * and a sparkle burst) over the shatter (its floor ring reaches the 56 px splash radius). The pack is lazy-loaded on the first cast (warm() never fetches it). Calm and reduced motion keep
 * the diamonds and drop the clips. The caster always stays visible. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-719', INDEX = 'assets/mega-signatures/signature-719-v2-frames.json', PACK = 'assets/mega-signatures/signature-719-v2-frames.bin';
  // Own gem: o outline, W white facet, L light, M body, S shade. 7 x 7 cells of 2 world px (14 px), centred on the gameplay point.
  const GEM = ['..ooo..', '.oWLMo.', 'oWLLMMo', 'oMMMSSo', '.oMMSo.', '..oSo..', '...o...'];
  const ROSE = { o: '#5a1450', W: '#ffffff', L: '#ffc2e2', M: '#ff7ac0', S: '#c0408f' };
  const CLEAR = { o: '#16365e', W: '#ffffff', L: '#d8f6ff', M: '#8fdcff', S: '#4a98d0' };
  const on = () => G.MEGA_FLAGS?.mega719V2 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const hsh = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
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
  function clip(ctx, key, f, x, y) {
    const c = pack?.index.clips[key];
    if (!c || f < 0 || f >= c.count) return;
    const bm = pack.bitmaps[c.first + f];
    if (bm) ctx.drawImage(bm, Math.round(x - c.ox), Math.round(y - c.oy));
  }
  // k = world px per gem cell: 2 on the orbit, 3 in flight.
  function gem(ctx, x, y, pal, twinkle, a, k = 2) {
    const h = Math.floor(7 * k / 2), X = Math.round(x) - h, Y = Math.round(y) - h;
    ctx.globalAlpha = a;
    for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
      const key = GEM[r][c];
      if (key === '.') continue;
      ctx.fillStyle = pal[key]; ctx.fillRect(X + c * k, Y + r * k, k, k);
    }
    // a four-point twinkle on the upper-left facet
    if (twinkle) { ctx.fillStyle = '#ffffff'; ctx.fillRect(X + k, Y - k / 2, k, k); ctx.fillRect(X, Y + k / 2, k, k); ctx.fillRect(X + 2 * k, Y + k / 2, k, k); ctx.fillRect(X + k, Y + 1.5 * k, k, k); }
  }
  // Soft round glow under a flying diamond: three stacked translucent pixel discs, one row span per pixel row.
  function halo(ctx, x, y, col, a) {
    const X = Math.round(x), Y = Math.round(y);
    ctx.fillStyle = col;
    for (const [r, k] of [[11, 0.14], [8, 0.2], [5, 0.28]]) {
      ctx.globalAlpha = a * k;
      for (let dy = -r; dy < r; dy++) { const w = Math.round(Math.sqrt(r * r - (dy + 0.5) * (dy + 0.5))); ctx.fillRect(X - w, Y + dy, 2 * w, 1); }
    }
  }
  // A white four-point star (the launch pop at each diamond's start point).
  function star(ctx, x, y, n, a) {
    ctx.globalAlpha = a; ctx.fillStyle = '#ffffff';
    const X = Math.round(x), Y = Math.round(y);
    ctx.fillRect(X - n, Y - 1, 2 * n + 1, 2); ctx.fillRect(X - 1, Y - n, 2, 2 * n + 1); ctx.fillRect(X - 2, Y - 2, 4, 4);
  }
  function drawRec(ctx, rec) {
    const S = G.MegaDiamondStorm719, pl = rec.pl, T = rec.time, ga = ctx.globalAlpha, tick = Math.floor(T * 20);
    if (!S) return;
    if (pack && !reduced()) clip(ctx, 'aura', Math.floor(T * pack.index.fps), pl.x, pl.y);
    if (!rec.launched) {
      // Orbit: tails get longer as the spin speeds up (2 to 10 rad/s).
      const tail = Math.min(4, Math.floor((2 + 8 * T) / 2.5));
      for (const g of rec.gems) {
        const pal = g.pink ? ROSE : CLEAR;
        for (let k = tail; k >= 1; k--) {
          const o = S.orbit(pl, g.i, rec.n, Math.max(0, T - k * 0.022));
          ctx.globalAlpha = ga * (0.7 - k * 0.14); ctx.fillStyle = k === 1 ? pal.L : pal.M; ctx.fillRect(Math.round(o.x) - 1, Math.round(o.y) - 1, 2, 2);
        }
        const o = S.orbit(pl, g.i, rec.n, T);
        gem(ctx, o.x, o.y, pal, hsh(g.i, tick) > 0.8, ga);
      }
    } else if (!rec.landed) {
      // Flight: ease-in over 0.28 s. Each diamond is drawn big (3 px cells) over a glow, with a comet trail of tapered pixel squares
      // (colour edge, white core) behind it and a white star where it left the orbit.
      const u = Math.min(1, (T - rec.launch) / (rec.land - rec.launch)), p = u * u, pop = T - rec.launch;
      for (const g of rec.gems) {
        const pal = g.pink ? ROSE : CLEAR, x = g.x0 + (g.tx - g.x0) * p, y = g.y0 + (g.ty - g.y0) * p;
        if (pop < 0.08) star(ctx, g.x0, g.y0, 6, ga * (1 - pop / 0.08));
        const p0 = Math.max(0, p - 0.45), L = Math.hypot(g.tx - g.x0, g.ty - g.y0) * (p - p0), n = Math.max(1, Math.floor(L / 2));
        for (let j = 0; j < n; j++) {
          const q = p0 + (p - p0) * j / n, w = j / n, tx = g.x0 + (g.tx - g.x0) * q, ty = g.y0 + (g.ty - g.y0) * q, r = 1 + Math.round(3 * w);
          ctx.globalAlpha = ga * (0.15 + 0.55 * w); ctx.fillStyle = pal.M; ctx.fillRect(Math.round(tx) - r, Math.round(ty) - r, 2 * r, 2 * r);
          ctx.globalAlpha = ga * (0.3 + 0.7 * w); ctx.fillStyle = hsh(g.i, j + tick) > 0.75 ? pal.L : '#ffffff'; ctx.fillRect(Math.round(tx) - 1, Math.round(ty) - 1, 2, 2);
        }
        halo(ctx, x, y, pal.L, ga);
        gem(ctx, x, y, pal, true, ga, 3);
      }
    } else if (pack && !reduced()) {
      // Landing: on each landing point (several diamonds on one foe share it) the shatter on the floor and the hit on top: two white
      // hero frames, then a sparkle burst.
      const f = Math.floor((T - rec.land) * pack.index.fps), seen = new Set();
      for (const g of rec.gems) {
        const key = Math.round(g.tx) + ',' + Math.round(g.ty);
        if (seen.has(key)) continue;
        seen.add(key);
        ctx.globalAlpha = ga; clip(ctx, 'shatter', f, g.tx, g.ty); clip(ctx, 'hit', f, g.tx, g.ty);
      }
    } else if (T - rec.land < 0.05) {
      // Calm or reduced motion, or the pack is still loading: one plain white star on each landing point.
      for (const g of rec.gems) star(ctx, g.tx, g.ty, 5, ga * (1 - (T - rec.land) / 0.05));
    }
    ctx.globalAlpha = ga;
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost || !options.storm719) return false;
      records.push(options.storm719);
      load();
      return true;
    },
    update(dt) {
      base.update(dt);
      records = records.filter(r => !r.done && !r.pl?.dead && !r.pl?.visualDisposed);
    },
    draw(ctx) {
      base.draw(ctx);
      if (!records.length || !on() || !visible()) return;
      ctx.save();
      try {
        ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
        ctx.imageSmoothingEnabled = false;
        for (const rec of records) if (!rec.done) drawRec(ctx, rec);
      } finally { ctx.restore(); }
    },
    clear(owner) { records = owner ? records.filter(r => r.pl !== owner) : []; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
