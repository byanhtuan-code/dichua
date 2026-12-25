// Fetches models and textures and hands them to the renderer.

const opts = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

async function fetchOk(url, tries = 2) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      return r;
    } catch (e) {
      lastErr = e;
      if (i + 1 < tries) await new Promise((res) => setTimeout(res, 250 * (i + 1)));
    }
  }
  throw lastErr;
}

async function bitmap(url, size, mobile = false) {
  const r = await fetchOk(url, 2);
  const b = await r.blob();
  if (!size) return createImageBitmap(b, opts);
  const full = await createImageBitmap(b, opts);
  if (full.width <= size && full.height <= size) return full;
  const small = await createImageBitmap(full, {
    ...opts,
    resizeWidth: size,
    resizeHeight: size,
    resizeQuality: mobile ? 'medium' : 'high',
  });
  full.close();
  return small;
}

async function inflateDeflate(url) {
  const r = await fetchOk(url, 2);
  const buf = await r.arrayBuffer();
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Run jobs a few at a time, in order of importance. */
async function pool(jobs, width) {
  let next = 0;
  const run = async () => { while (next < jobs.length) await jobs[next++](); };
  await Promise.all(Array.from({ length: width }, run));
}

const GROUNDS = ['loam', 'moss', 'litter', 'sand', 'mud', 'shallow', 'deep', 'wood'];

/**
 * Load everything. `progress(frac)` receives a strictly increasing 0..1 ratio:
 * 0..0.9 for shapes/ground/leaves (`ready`), 0.9..1.0 for model skins (`all`).
 */
export function loadAll(game, wanted, {
  maxTexture = 0,
  groundMax = 0,
  leafMax = 0,
  mobile = false,
  lowMem = false,
  progress = () => {},
} = {}) {
  let readyDone = 0, skinDone = 0;
  const missing = [];
  const errors = [];
  const readyTotal = Math.max(1, wanted.length + GROUNDS.length * 2 + 12);
  const skinTotal = Math.max(1, wanted.length);
  const report = () => progress(0.9 * (readyDone / readyTotal) + 0.1 * (skinDone / skinTotal));
  const tickReady = () => { readyDone++; report(); };
  const tickSkin = () => { skinDone++; report(); };
  const ids = new Map();

  const noteErr = (label, e) => {
    missing.push(label);
    const msg = `${label}: ${String(e?.message ?? e)}`;
    if (errors.length < 8) errors.push(msg);
    console.warn('[INSTAR asset]', msg);
  };

  const gSize = groundMax || (maxTexture ? Math.min(mobile ? 1024 : 2048, maxTexture * 2) : 0);
  const lSize = leafMax || (lowMem ? Math.min(maxTexture || 512, 256) : maxTexture);

  const shapes = wanted.map((name) => async () => {
    try {
      const bytes = await inflateDeflate(`assets/models/${name}.imdl`);
      ids.set(name, game.add_model(name, bytes));
    } catch (e) {
      noteErr(name, e);
    }
    tickReady();
  });

  const layer = (leaf, name, i, n, part, size) => async () => {
    try {
      const b = await bitmap(`assets/tex/${name}_${part ? 'n' : 'c'}.avif`, size, mobile);
      game.layer(leaf, i, n, part, b);
      b.close();
    } catch (e) {
      noteErr(name, e);
    }
    tickReady();
  };

  const grounds = [0, 1].flatMap((p) => GROUNDS.map((g, i) => layer(false, `ground_${g}`, i, GROUNDS.length, p, gSize)));
  const leaves = [0, 1].flatMap((p) => [0, 1, 2, 3, 4, 5].map((i) => layer(true, `decal_leaf${i}`, i, 6, p, lSize)));

  const skins = wanted.map((name) => async () => {
    if (ids.has(name)) {
      try {
        const c = await bitmap(`assets/tex/${name}_c.avif`, maxTexture, mobile);
        game.model_texture(ids.get(name), 0, c);
        c.close();
        const n = await bitmap(`assets/tex/${name}_n.avif`, maxTexture, mobile);
        game.model_texture(ids.get(name), 1, n);
        n.close();
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, lowMem ? 55 : mobile ? 32 : 14)));
      } catch (e) {
        noteErr(name + ' textures', e);
      }
    }
    tickSkin();
  });

  const readyWidth = lowMem ? 2 : mobile ? 3 : 6;
  const ready = pool([...shapes, ...grounds, ...leaves], readyWidth);
  const all = ready.then(() => pool(skins, mobile ? 1 : 2)).then(() => missing);
  return { ready, all, errors, loadedModels: () => ids.size };
}