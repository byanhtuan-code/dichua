/* Strict anonymous aggregate ingress. No request metadata reaches storage or logs. */
export const DAY = 86400000;
export function validMetrics(value) {
  const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
  return exact(value, ['v', 'bins']) && value.v === 1 && Array.isArray(value.bins) && value.bins.length >= 1 && value.bins.length <= 2 &&
    value.bins.every(b => exact(b, ['turn', 'state', 'rtt', 'n']) && typeof b.turn === 'boolean' && b.n === 1 &&
      Number.isInteger(b.state) && b.state >= 0 && b.state <= 6 && Number.isInteger(b.rtt) && b.rtt >= 0 && b.rtt <= 6) &&
    new Set(value.bins.map(b => b.turn)).size === value.bins.length;
}
export const metricsEnabled = env => env?.COOP_METRICS_ENABLED === 'true' && Number.isFinite(Number(env.COOP_METRICS_UNTIL)) && Date.now() < Number(env.COOP_METRICS_UNTIL);
export const empty = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
export async function readMetrics(request) {
  if (!request.body || !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) return null;
  const reader = request.body.getReader(), parts = []; let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      bytes += value.byteLength;
      if (bytes > 512) { await reader.cancel(); return null; }
      parts.push(value);
    }
    const data = new Uint8Array(bytes); let offset = 0;
    for (const part of parts) { data.set(part, offset); offset += part.byteLength; }
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    return validMetrics(value) ? value : null;
  } catch (e) { return null; }
}
export async function handleMetrics(request, env) {
  if (!metricsEnabled(env) || !env.COOP_METRICS) return empty(503);
  const url = new URL(request.url);
  if (request.method !== 'POST' || url.search || url.pathname !== '/api/coop-metrics') return empty(400);
  if (!env.PUBLIC_ORIGIN || url.origin !== env.PUBLIC_ORIGIN || request.headers.get('Origin') !== env.PUBLIC_ORIGIN) return empty(403);
  const value = await readMetrics(request); if (!value) return empty(400);
  try {
    const day = Math.floor(Date.now() / DAY);
    return await env.COOP_METRICS.get(env.COOP_METRICS.idFromName(String(day))).fetch('https://service.invalid/' + day, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  } catch (e) { return empty(503); }
}
