/* Mega 691 Poison Powder scene hook. Wraps G.MegaSignatureFX (loaded before it, after the other scene hooks) so that, only while
 * G.MEGA_FLAGS.mega691V1 is exactly true, a cast record from js/systems/mega-poison-powder-691.js is drawn for the 'mega-signature-691'
 * effect id. With the flag off (undefined = off) every call is delegated unchanged; every other effect id is delegated too.
 * Presentation only: positions are read from the record, the live caster and the live foes, nothing is written to the world.
 * Art: own clips baked offline by tools/mega-691-bake.cjs from tools/mega-691-art/ (cloud gather, storm cloud loop, acid downpour hit,
 * drop splash, poison bubbles; pixelfx core, MIT), drawn at the live caster and scaled by the move radius. The acid rain streaks and the
 * purple floor wash under the cloud are a few pixel rows drawn at run time from a fixed hash of the cast, on the effect's game clock.
 * The caster stays visible. The pack is lazy-loaded on the first cast (warm() never fetches it). */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-691', INDEX = 'assets/mega-signatures/signature-691-v1-frames.json', PACK = 'assets/mega-signatures/signature-691-v1-frames.bin';
  const HIGH = 110, BELLY = 22, SQ = 0.62, DROPS = 70, FALL = 2.2, STREAK = 12, FADE = 0.6;
  const WASH = '#9845bb', RIM = '#c27ade', RAIN = '#e5b8f5', TAIL = '#9845bb', HEAD = '#d9ff8c';
  const on = () => G.MEGA_FLAGS?.mega691V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const hsh = (a, b, c) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };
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
  function clip(ctx, key, f, x, y, k = 1) {
    const c = pack?.index.clips[key];
    if (!c || f < 0 || f >= c.count) return;
    const bm = pack.bitmaps[c.first + f];
    if (!bm) return;
    if (k === 1) ctx.drawImage(bm, Math.round(x - c.ox), Math.round(y - c.oy));
    else ctx.drawImage(bm, Math.round(x - c.ox * k), Math.round(y - c.oy * k), Math.round(c.w * k), Math.round(c.h * k));
  }
  const loopFrame = (key, T) => { const c = pack.index.clips[key]; return c ? Math.floor(T * pack.index.fps) % c.count : -1; };
  // The purple wash on the floor under the cloud: a see-through ellipse R x 0.62 R in 2 px rows, its two ends a little brighter.
  function wash(ctx, x, y, R, a) {
    const ry = R * SQ;
    for (let dy = -ry; dy < ry; dy += 2) {
      const hw = Math.round(R * Math.sqrt(Math.max(0, 1 - (dy / ry) ** 2)));
      if (hw < 1) continue;
      ctx.globalAlpha = a * 0.16; ctx.fillStyle = WASH; ctx.fillRect(Math.round(x - hw), Math.round(y + dy), hw * 2, 2);
      ctx.globalAlpha = a * 0.5; ctx.fillStyle = RIM; ctx.fillRect(Math.round(x - hw), Math.round(y + dy), 2, 2); ctx.fillRect(Math.round(x + hw - 2), Math.round(y + dy), 2, 2);
    }
  }
  // Acid rain: 70 drops at fixed spots inside the floor ellipse, each falling from the cloud's belly to the floor 2.2 times a second.
  function rain(ctx, rec, x, y, k, a, ga) {
    const top = HIGH - BELLY * k, T = rec.time;
    for (let i = 0; i < DROPS; i++) {
      const ang = hsh(rec.seed, i, 1) * Math.PI * 2, d = Math.sqrt(hsh(rec.seed, i, 2)), s = hsh(rec.seed, i, 3);
      const gx = Math.round(x + Math.cos(ang) * d * rec.R), gy = Math.round(y + Math.sin(ang) * d * rec.R * SQ);
      const p = (T * FALL + s) % 1, head = gy - top + top * p;
      // A 2 px wide streak: a purple tail, a pale body and a lime-hot head.
      ctx.globalAlpha = ga * a * 0.75; ctx.fillStyle = TAIL; ctx.fillRect(gx, Math.round(head - STREAK), 2, 5);
      ctx.globalAlpha = ga * a; ctx.fillStyle = RAIN; ctx.fillRect(gx, Math.round(head - STREAK + 5), 2, STREAK - 6);
      ctx.fillStyle = HEAD; ctx.fillRect(gx, Math.round(head - 1), 2, 2);
      // The splash of the drop that landed last (it lands every 1 / 2.2 s).
      const age = p / FALL;
      if (T - age > rec.build) { ctx.globalAlpha = ga * a; clip(ctx, 'splash', Math.floor(age * pack.index.fps), gx, gy); }
    }
  }
  function drawRec(ctx, rec, ga) {
    const T = rec.time, pl = rec.pl, x = pl.dead ? rec.x : pl.x, y = pl.dead ? rec.y : pl.y, k = rec.R / (pack.index.radius || rec.R);
    const a = Math.max(0, Math.min(1, (rec.life - T) / FADE));
    if (T >= rec.build) { wash(ctx, x, y, rec.R, a * ga); ctx.globalAlpha = ga; }
    for (const h of rec.hitAt) { const f = Math.floor((T - h) * pack.index.fps); ctx.globalAlpha = ga; clip(ctx, 'pulse', f, x, y, k); }
    if (T > rec.build && T < rec.rainEnd) rain(ctx, rec, x, y, k, a, ga);
    ctx.globalAlpha = ga * (T < rec.build ? 1 : 0.92 * a);
    if (T < rec.build) clip(ctx, 'gather', Math.floor(T * pack.index.fps), x, y - HIGH, k);
    else clip(ctx, 'storm', loopFrame('storm', T - rec.build), x, y - HIGH, k);
    ctx.globalAlpha = ga;
  }
  // Bubbles over every foe that is poisoned now (each foe once, however many casts poisoned it).
  function bubbles(ctx, ga) {
    const S = G.MegaPoisonPowder691;
    if (!S) return;
    const f = loopFrame('bubbles', S.clock);
    ctx.globalAlpha = ga;
    for (const e of S.poisonedFoes) if (!e.dead) clip(ctx, 'bubbles', f, e.x, e.y - (e.bodyH || G.Sprites?.bodyHeight?.(e) || 24));
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost || !options.powder691) return false;
      records.push(options.powder691);
      load();
      return true;
    },
    update(dt) {
      base.update(dt);
      records = records.filter(r => !r.done && !r.pl?.visualDisposed);
    },
    draw(ctx) {
      base.draw(ctx);
      if (!pack || !on() || !visible() || reduced()) return;
      const poisoned = G.MegaPoisonPowder691?.poisonedFoes?.length;
      if (!records.length && !poisoned) return;
      ctx.save();
      try {
        const ga = ctx.globalAlpha * Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
        ctx.imageSmoothingEnabled = false;
        for (const rec of records) if (!rec.done) drawRec(ctx, rec, ga);
        if (poisoned) bubbles(ctx, ga);
      } finally { ctx.restore(); }
    },
    clear(owner) { records = owner ? records.filter(r => r.pl !== owner) : []; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
