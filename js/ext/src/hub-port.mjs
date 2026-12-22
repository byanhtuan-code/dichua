// Hub tab data port (caller-owned pre-read; extraction-game-ui.js:119 calls ports.readHub). Two same-origin GETs against the
// real read-only routes (functions/api/extraction/state.js, board.js -> server/pt-extraction.js:151, :744). A failed read is
// reported in the shape extraction-hub-model.js already understands ({ok:false,error}), never as invented data.
export function createHubPort({ fetch: fetchPort, origin } = {}) {
  if (typeof fetchPort !== 'function' || !/^https?:\/\/[^/]+$/.test(origin || '')) throw Error('HUB_PORT_SAME_ORIGIN_FETCH_REQUIRED');
  async function read(path) {
    try {
      const response = await fetchPort(origin + path, { method: 'GET', credentials: 'same-origin', redirect: 'error', headers: { Accept: 'application/json' } });
      if (!response.ok) return { ok: false, error: 'http-' + response.status };
      return await response.json();
    } catch (error) { return { ok: false, error: 'network' }; }
  }
  return Object.freeze({ readHub: async () => { const [state, board] = await Promise.all([read('/api/extraction/state?me=1'), read('/api/extraction/board?me=1')]); return { state, board }; } });
}
