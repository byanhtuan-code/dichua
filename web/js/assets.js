// Fetches models and textures and hands them to the renderer.

const opts = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

async function bitmap(url, size) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const b = await r.blob();
  if (!size) return createImageBitmap(b, opts);
  const full = await createImageBitmap(b, opts);
  if (full.width <= size) return full;
  const small = await createImageBitmap(full, { ...opts, resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
  full.close();
  return small;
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
export function loadAll(game, wanted, { maxTexture = 0, mobile = false, progress = () => {} } = {}) {
  let readyDone = 0, skinDone = 0;
  const missing = [];
  const readyTotal = Math.max(1, wanted.length + GROUNDS.length * 2 + 12);
  const skinTotal = Math.max(1, wanted.length);
  const report = () => progress(0.9 * (readyDone / readyTotal) + 0.1 * (skinDone / skinTotal));
  const tickReady = () => { readyDone++; report(); };
  const tickSkin = () => { skinDone++; report(); };
  const ids = new Map();

  const shapes = wanted.map((name) => async () => {
    try {
      const r = await fetch(`assets/models/${name}.imdl`);
      if (!r.ok) throw new Error(r.status);
      const flat = new Response(r.body.pipeThrough(new DecompressionStream('deflate')));
      ids.set(name, game.add_model(name, new Uint8Array(await flat.arrayBuffer())));
    } catch (e) { missing.push(name); }
    tickReady();
  });
  const layer = (leaf, name, i, n, part, size) => async () => {
    try {
      const b = await bitmap(`assets/tex/${name}_${part ? 'n' : 'c'}.avif`, size);
      game.layer(leaf, i, n, part, b);
      b.close();
    } catch (e) { missing.push(name); }
    tickReady();
  };
  const grounds = [0, 1].flatMap((p) => GROUNDS.map((g, i) => layer(false, `ground_${g}`, i, GROUNDS.length, p, maxTexture ? maxTexture * 2 : 0)));
  const leaves = [0, 1].flatMap((p) => [0, 1, 2, 3, 4, 5].map((i) => layer(true, `decal_leaf${i}`, i, 6, p, maxTexture)));
  const skins = wanted.map((name) => async () => {
    if (ids.has(name)) {
      try {
        const [c, n] = await Promise.all([bitmap(`assets/tex/${name}_c.avif`, maxTexture), bitmap(`assets/tex/${name}_n.avif`, maxTexture)]);
        game.model_texture(ids.get(name), 0, c);
        game.model_texture(ids.get(name), 1, n);
        c.close(); n.close();
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, mobile ? 36 : 16)));
      } catch (e) { missing.push(name + ' textures'); }
    }
    tickSkin();
  });
  const ready = pool([...shapes, ...grounds, ...leaves], 6);
  const all = ready.then(() => pool(skins, mobile ? 1 : 2)).then(() => missing);
  return { ready, all };
}