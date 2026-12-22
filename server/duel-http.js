/* Small HTTP helpers for the duel routes. They are copies of the co-op transport helpers' contract (reply/bad/readBody/
   sameOrigin) rather than imports, so the duel flag, routes and tests never depend on a co-op file that another session
   owns; see workers/coop/common.js for the origin of this pattern. */
export const PROTOCOL = 1;
export const MAX_MESSAGE = 16384;

export const reply = (status, value) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
export const bad = (code, status = 400) => { throw Object.assign(new Error(code), { status, code }); };

export function sameOrigin(request, cfg) {
  if (!cfg || !cfg.enabled) return false;
  if (new URL(request.url).origin !== cfg.origin) return false;
  const origin = request.headers.get('Origin');
  if (origin !== null) return origin === cfg.origin;
  // Browsers omit Origin on same-origin GET; Fetch Metadata cannot be supplied by page script.
  return request.method === 'GET' && request.headers.get('Sec-Fetch-Site') === 'same-origin';
}

export async function readBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_MESSAGE) bad('too-large', 413);
  const reader = request.body?.getReader();
  const chunks = []; let length = 0;
  if (reader) for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    length += value.length; if (length > MAX_MESSAGE) { await reader.cancel(); bad('too-large', 413); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  let body; try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { bad('bad-body'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) bad('bad-body');
  return body;
}

export function version(body, env) {
  const build = env?.DUEL_BUILD || 'duel-v1';
  if (body.v !== build || body.p !== PROTOCOL) bad('version', 409);
}
