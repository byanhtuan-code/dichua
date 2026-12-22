/* Mega 491 Nightmare scene hook. Wraps G.MegaSignatureFX (loaded before it, after the other scene hooks) so that, only while
 * G.MEGA_FLAGS.mega491V1 is exactly true, a cast record from js/systems/mega-nightmare-491.js is drawn for the 'mega-signature-491'
 * effect id. With the flag off (undefined = off) every call is delegated unchanged; every other effect id is delegated too.
 * Presentation only: positions are read from the record and the live foes, nothing is written to the world.
 * Art: the ink pool is drawn at run time in 2 px rows (it follows the record's live radius): a near-black void with a thin deep
 * violet rim, wobbling lobes and a few lilac glints, fading over its last 0.6 s. It lies on the floor under the units: when the flag is
 * exactly true at load, G.FX.drawUnder (drawn after the ground fields, before the units) is wrapped to lay the pools down; without
 * that layer the pool is drawn, lighter, with the clips. Own clips baked offline by tools/mega-491-bake.cjs from
 * tools/mega-491-art (the spill at the caster's feet, the spectral hands on each grabbed foe, the dread mark over each marked foe)
 * are placed at live positions in world pixels. The pack is lazy-loaded on the first cast (warm() never fetches it). */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-491', INDEX = 'assets/mega-signatures/signature-491-v1-frames.json', PACK = 'assets/mega-signatures/signature-491-v1-frames.bin';
  const INK = '#030106', RIM = '#2e1660', HEART = '#371a70', EDGE = '#5a34a6', GLINT = '#c4a4f4', SQ = 0.62, LOBES = 18, FADE = 0.6, MARK_UP = 10;
  const FLOOR_ALPHA = 0.94, AIR_ALPHA = 0.6;
  const on = () => G.MEGA_FLAGS?.mega491V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  let records = [], dread = new Set(), pack = null, loadPromise = null;
  // Fetch the index and bin once, then decode every clip frame (128 small frames) off the main thread.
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
  // One reusable offscreen layer for the ink sheet; null where no canvas exists (the sheet is then drawn straight on the frame).
  let sheet = null;
  function surface(w, h) {
    if (!sheet) {
      if (typeof OffscreenCanvas === 'function') sheet = new OffscreenCanvas(w, h);
      else if (typeof document !== 'undefined' && document.createElement) sheet = document.createElement('canvas');
      else return null;
    }
    if (sheet.width < w) sheet.width = w;
    if (sheet.height < h) sheet.height = h;
    return sheet;
  }
  // A squashed disc in 2 px rows.
  function blob(ctx, x, y, r) {
    const ry = r * SQ;
    for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) {
      const k = (dy + 1) / ry, w = Math.round(r * Math.sqrt(Math.max(0, 1 - k * k)));
      if (w > 0) ctx.fillRect(Math.round(x) - w, Math.round(y + dy), w * 2, 2);
    }
  }
  // The ink's shape: a body and 18 lobes round the edge that swell and shrink; inset shrinks every piece by that many px.
  function shape(g, x, y, r, T, seed, inset) {
    blob(g, x, y, r * 0.95 - inset);
    for (let i = 0; i < LOBES; i++) {
      const a = i / LOBES * Math.PI * 2, k = 0.86 + 0.12 * Math.sin(3 * i + 2.3 * T + seed);
      blob(g, x + Math.cos(a) * r * k * 0.86, y + Math.sin(a) * r * k * 0.86 * SQ, r * 0.19 - inset);
    }
  }
  function pool(ctx, rec, ga, alpha) {
    const t = rec.time, r = G.MegaNightmare491.radiusAt(rec, t), f = Math.max(0, Math.min(1, (rec.life - t) / FADE)), T = G.MegaNightmare491.clock;
    if (r < 2 || f <= 0) return;
    // The ink sheet is painted opaque on one layer and laid down once, so overlapping lobes never stack up: the whole shape in deep
    // violet, then the same shape 4 px smaller in near-black, which leaves a thin violet rim round a black void.
    const E = Math.ceil(r * 1.25) + 4, w = E * 2, h = Math.ceil(E * SQ) * 2 + 4, layer = surface(w, h), g = layer ? layer.getContext('2d') : ctx;
    const x = layer ? E : rec.x, y = layer ? h / 2 : rec.y;
    if (layer) g.clearRect(0, 0, w, h); else ctx.globalAlpha = ga * alpha * f;
    g.fillStyle = RIM; shape(g, x, y, r, T, rec.seed, 0);
    g.fillStyle = INK; shape(g, x, y, r, T, rec.seed, Math.min(5, r * 0.1));
    // the void's heart where it was cast: a dim violet well, so a dark caster standing there keeps its outline
    for (const [k, c] of [[0.32, RIM], [0.2, HEART]]) { g.fillStyle = c; blob(g, x, y, Math.min(r * 0.9, 120 * k + 4)); }
    if (layer) { ctx.globalAlpha = ga * alpha * f; ctx.drawImage(layer, 0, 0, w, h, Math.round(rec.x - E), Math.round(rec.y - h / 2), w, h); }
    // a dotted violet edge and a few lilac glints drifting up out of the void
    const n = Math.min(220, Math.max(24, Math.round(r * 0.9)));
    ctx.fillStyle = EDGE;
    for (let q = 0; q < n; q++) {
      if ((q + Math.floor(T * 20)) % 4 === 0) continue;
      const a = q / n * Math.PI * 2;
      ctx.globalAlpha = ga * 0.55 * f; ctx.fillRect(Math.round(rec.x + Math.cos(a) * r - 1), Math.round(rec.y + Math.sin(a) * r * SQ - 1), 2, 2);
    }
    ctx.fillStyle = GLINT;
    for (let i = 0; i < 10; i++) {
      const h1 = Math.abs(Math.sin(i * 12.9898 + rec.seed * 78.2)) % 1, h2 = Math.abs(Math.sin(i * 39.346 + rec.seed * 11.1)) % 1;
      const life = (T * 0.8 + h1) % 1, a = h2 * Math.PI * 2, d = Math.sqrt(h1) * r * 0.8;
      ctx.globalAlpha = ga * f * (1 - life) * 0.7;
      ctx.fillRect(Math.round(rec.x + Math.cos(a) * d), Math.round(rec.y + Math.sin(a) * d * SQ - life * 14), 2, 2);
    }
  }
  function drawRec(ctx, rec, ga) {
    const fps = pack.index.fps;
    if (!floor) pool(ctx, rec, ga, AIR_ALPHA);
    ctx.globalAlpha = ga;
    clip(ctx, 'spill', Math.floor(rec.time * fps), rec.x, rec.y);
    for (const g of rec.grabs) {
      clip(ctx, 'hands', Math.floor((rec.time - g.t) * fps), g.x, g.y);
      if (g.sunk) dread.add(g.e);
    }
  }
  function drawDread(ctx, ga) {
    const c = pack.index.clips.mark, f = Math.floor(G.MegaNightmare491.clock * pack.index.fps) % c.count;
    ctx.globalAlpha = ga;
    for (const e of dread) {
      if (e.dead || !G.MegaNightmare491.marked(e)) { dread.delete(e); continue; }
      clip(ctx, 'mark', f, e.x, e.y - (e.bodyH || 24) - MARK_UP);
    }
  }
  // The floor layer: wrapped only when the flag is on at load, so with the flag off G.FX is untouched.
  const ok = () => (records.length > 0 && !!pack && on() && visible() && !reduced() && !!G.MegaNightmare491);
  const under = on() && typeof G.FX?.drawUnder === 'function' ? G.FX.drawUnder : null;
  const floor = !!under;
  if (floor) G.FX.drawUnder = function (ctx) {
    under.call(this, ctx);
    if (!ok()) return;
    ctx.save();
    try {
      const ga = ctx.globalAlpha * Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      for (const rec of records) if (!rec.done) pool(ctx, rec, ga, FLOOR_ALPHA);
    } finally { ctx.restore(); }
  };
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost || !options.nightmare491) return false;
      records.push(options.nightmare491);
      load();
      return true;
    },
    update(dt) {
      base.update(dt);
      records = records.filter(r => !r.done && !r.pl?.dead && !r.pl?.visualDisposed);
    },
    draw(ctx) {
      base.draw(ctx);
      if ((!records.length && !dread.size) || !pack || !on() || !visible() || reduced() || !G.MegaNightmare491) return;
      ctx.save();
      try {
        const ga = ctx.globalAlpha * Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
        ctx.imageSmoothingEnabled = false;
        for (const rec of records) if (!rec.done) drawRec(ctx, rec, ga);
        drawDread(ctx, ga);
      } finally { ctx.restore(); }
    },
    clear(owner) {
      records = owner ? records.filter(r => r.pl !== owner) : [];
      if (!owner) dread.clear();
      return base.clear(owner);
    },
    async warm() { await base.warm(); }
  });
})();
