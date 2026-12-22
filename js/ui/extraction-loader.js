/* Extraction lazy loader. Inert unless the server says extractionEnabled (cloud.js calls start() only then): with the flag
   off nothing is fetched and nothing is imported. With it on: read js/ext/extraction.manifest.json, accept it only when it was
   built for THIS bundle (manifest.app === our app.min.js?v= build id, so an old cached tab never mixes with a newer module),
   import the one hashed ES module and call install(G): G is handed over as a parameter, never made global. Any failure
   leaves available=false and the game unaffected. */
G.ExtractionLoader = (() => {
  const MANIFEST = 'js/ext/extraction.manifest.json', DIR = 'js/ext/', NAME = /^extraction\.[0-9a-f]{12}\.mjs$/;
  const tag = document.querySelector('script[src*="app.min.js?v="]');
  const mine = tag ? (tag.getAttribute('src').match(/v=([0-9a-f]+)/) || [])[1] : null;
  const abs = path => new URL(path, document.baseURI).href;
  let state = 'off', started = null;
  /* io: injectable for tests only (fetcher, importer); the game never passes it. */
  function start(io = {}) {
    if (started) return started;
    state = 'loading';
    const fetcher = io.fetcher || (u => fetch(u, { cache: 'no-store', credentials: 'omit' }));
    const importer = io.importer || (u => import(u));
    started = (async () => {
      try {
        if (!mine) throw Error('no build id');
        const r = await fetcher(abs(MANIFEST));
        if (!r || !r.ok) throw Error('manifest');
        const m = await r.json();
        if (!m || m.app !== mine || typeof m.module !== 'string' || !NAME.test(m.module)) throw Error('stale or invalid manifest');
        const mod = await importer(abs(DIR + m.module));
        if (!mod || typeof mod.install !== 'function') throw Error('no install');
        mod.install(G);
        state = 'ready';
      } catch (e) { state = 'failed'; }
      return state;
    })();
    return started;
  }
  return { start, get state() { return state; }, get available() { return state === 'ready'; } };
})();
