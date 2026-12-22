import { DAY, empty, metricsEnabled, readMetrics } from '../../server/coop-metrics.js';

/* One object per UTC day. Only the fixed histogram and its expiry are persisted. */
export class CoopMetrics {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch(request) {
    if (!metricsEnabled(this.env)) return empty(503);
    if (request.method !== 'POST') return empty(405);
    const value = await readMetrics(request); if (!value) return empty(400);
    const now = Date.now(), day = Math.floor(now / DAY);
    if (new URL(request.url).pathname !== '/' + day) return empty(410);
    return this.state.blockConcurrencyWhile(async () => {
      const saved = await this.state.storage.get('histogram');
      if (saved && saved.day !== day) return empty(410);
      const h = saved || { day, requests: 0, cells: Array(98).fill(0) };
      if (h.requests >= 10000) return empty(429);
      for (const b of value.bins) h.cells[Number(b.turn) * 49 + b.state * 7 + b.rtt]++;
      h.requests++;
      // Install expiry before writing, so failed alarm setup cannot leave immortal data.
      await this.state.storage.setAlarm((day + 7) * DAY);
      await this.state.storage.put('histogram', h);
      return empty(204);
    }).catch(() => empty(503));
  }
  async alarm() { await this.state.storage.deleteAll(); }
}
