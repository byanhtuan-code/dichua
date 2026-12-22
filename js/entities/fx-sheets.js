/* Baked effect sheets (assets/vfx, catalog in data/vfx-sheets.js). Images load on first use; until a sheet is ready,
   draw() reports false so callers can keep their procedural fallback. Each frame is drawn on the art grid with its
   color image normally and its light image additively. */
G.FXSheets = (() => {
  const PX = G.Sprites ? G.Sprites.PX : 2;
  const cache = {};
  let warmQueue = [], warmScheduled = false, warming = null;

  function allowed(name) {
    if (G.FXStage3 && !G.FXStage3.canLoad(name)) return false;
    if (name !== 'levelup' && name !== 'evo') return true;
    try {
      if (G.Settings.get('calm')) return false;
      return name === 'evo' || !(G.Settings.get('reduceMotion') || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches));
    } catch (e) { return true; }
  }
  function dispose(resource) {
    if (!resource) return;
    if (typeof resource.close === 'function') resource.close();
    else resource.removeAttribute?.('src');
  }
  function release(...names) {
    for (const name of names) {
      const entry = cache[name];
      if (!entry) continue;
      delete cache[name];
      entry.cancelled = true;
      clearTimeout(entry.timer);
      entry.cancel?.();
      entry.finish?.();
      for (const key of ['img', 'light', 'mask']) { dispose(entry[key]); entry[key] = null; }
    }
    warmQueue = warmQueue.filter(name => !names.includes(name));
  }
  function image(src, entry) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      const fail = () => { img.onload = img.onerror = null; dispose(img); reject(new Error('Effect image unavailable')); };
      entry.cancel = fail;
      img.onerror = fail;
      img.onload = async () => {
        let resource = img;
        try {
          if (!allowed(entry.name)) throw new Error('Effect image disabled');
          if (typeof img.decode === 'function') await img.decode();
          else if (typeof createImageBitmap === 'function') resource = await createImageBitmap(img);
          if (entry.cancelled || !allowed(entry.name)) { dispose(resource); throw new Error('Effect image cancelled'); }
          img.onload = img.onerror = null;
          entry.cancel = null;
          if (resource !== img) dispose(img);
          resolve(resource);
        } catch (e) { if (resource !== img) dispose(resource); fail(); }
      };
      img.src = src;
    });
  }
  async function load(entry) {
    try {
      for (const [key, src] of [['img', entry.d.src], ['light', entry.d.light], ['mask', entry.d.mask]]) {
        if (entry.cancelled) return;
        if (!allowed(entry.name)) { release(entry.name); return; }
        if (src) entry[key] = await image(src, entry);
      }
      entry.ready = !entry.cancelled;
    } catch (e) {
      for (const key of ['img', 'light', 'mask']) { dispose(entry[key]); entry[key] = null; }
      entry.failedAt = Date.now();
    }
  }

  /* Starts loading a sheet; returns its entry once every image is ready, otherwise null. */
  function get(name) {
    const d = G.VFX_SHEETS && G.VFX_SHEETS[name];
    if (!d || typeof Image !== 'function') return null;
    if (!allowed(name)) { release(name); return null; }
    let entry = cache[name];
    if (entry && entry.failedAt && Date.now() - entry.failedAt >= 5000) { release(name); entry = null; }
    if (!entry) {
      entry = cache[name] = { name, d, ready: false, cancelled: false };
      entry.done = new Promise(resolve => { entry.finish = resolve; });
      entry.timer = setTimeout(() => { if (!entry.cancelled) load(entry).finally(entry.finish); }, 0);
    }
    return entry.ready ? entry : null;
  }
  function preload(...names) { for (const n of names) get(n); }
  function scheduleWarm() {
    if (warmScheduled || warming || !warmQueue.length) return;
    warmScheduled = true;
    const run = async () => {
      warmScheduled = false;
      const name = warmQueue.shift();
      if (name && allowed(name)) {
        warming = name;
        get(name);
        await cache[name]?.done;
        warming = null;
      }
      scheduleWarm();
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1000 });
    else setTimeout(() => run({ didTimeout: true }), 32);
  }
  function warm(...names) {
    for (const name of names) {
      if (!allowed(name)) { release(name); continue; }
      if (name !== warming && !cache[name]?.ready && !warmQueue.includes(name)) warmQueue.push(name);
    }
    scheduleWarm();
  }

  /* Frame count and duration of one pass in seconds. */
  const frames = name => (G.VFX_SHEETS && G.VFX_SHEETS[name] ? G.VFX_SHEETS[name].n : 0);
  const duration = name => { const d = G.VFX_SHEETS && G.VFX_SHEETS[name]; return d ? d.n / d.fps : 0; };
  const frameAt = (name, t) => {
    const d = G.VFX_SHEETS[name], i = Math.floor(t * d.fps);
    return d.loop ? i % d.n : Math.min(d.n - 1, i);
  };

  /* Draws frame i with its anchor at (x, y). Options: back (the layer behind the subject), scale (units per art
     pixel), alpha, flip and light (strength of the additive layer, 0.6 by default; false skips it). Returns false while the sheet is loading. */
  function draw(ctx, name, i, x, y, o = {}) {
    const c = get(name);
    if (!c) return false;
    const d = c.d;
    if (o.back && !d.back) return true;
    const k = (o.back ? d.back : 0) + Math.max(0, Math.min(d.n - 1, i | 0));
    const sx = (k % d.cols) * d.w, sy = Math.floor(k / d.cols) * d.h, s = o.scale || PX;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(x / s) * s, Math.round(y / s) * s);
    if (o.flip) ctx.scale(-1, 1);
    ctx.globalAlpha *= o.alpha == null ? 1 : o.alpha;
    ctx.drawImage(c.img, sx, sy, d.w, d.h, -d.ox * s, -d.oy * s, d.w * s, d.h * s);
    if (c.light && o.light !== false) {
      // Light at 60%: the glow stays moderate over the bright fields.
      ctx.globalAlpha *= o.light == null ? 0.6 : o.light;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(c.light, sx, sy, d.w, d.h, -d.ox * s, -d.oy * s, d.w * s, d.h * s);
    }
    ctx.restore();
    return true;
  }

  return { get, preload, warm, release, draw, frames, duration, frameAt };
})();
