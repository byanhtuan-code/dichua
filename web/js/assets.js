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
 * Load everything. `progress(done, total)` is called as files arrive;
 * `ready` resolves when the shapes and the ground are in, textures may follow.
 */
export function loadAll(game, wanted, { maxTexture = 0, mobile = false, progress = () => {} } = {}) {
  let done = 0;
  const missing = [];
  const total = wanted.length * 2 + GROUNDS.length * 2 + 12;
  const tick = (n = 1) => { done += n; progress(done, total); };
  const ids = new Map();
  const shapes = wanted.map((name) => async () => {
    try {
      const r = await fetch(`assets/models/${name}.imdl`);
      if (!r.ok) throw new Error(r.status);
      const flat = new Response(r.body.pipeThrough(new DecompressionStream('deflate')));
      ids.set(name, game.add_model(name, new Uint8Array(await flat.arrayBuffer())));
    } catch (e) { missing.push(name); }
    tick();
  });
  const layer = (leaf, name, i, n, part, size) => async () => {
    try {
      const b = await bitmap(`assets/tex/${name}_${part ? 'n' : 'c'}.avif`, size);
      game.layer(leaf, i, n, part, b);
      b.close();
    } catch (e) { missing.push(name); }
    tick();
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
        await new Promise((r) => setTimeout(r, mobile ? 24 : 12));
      } catch (e) { missing.push(name + ' textures'); }
    }
    tick();
  });
  const ready = pool([...shapes, ...grounds, ...leaves], 6);
  const all = ready.then(() => pool(skins, mobile ? 1 : 2)).then(() => missing);
  return { ready, all };
}
