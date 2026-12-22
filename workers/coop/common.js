export const PROTOCOL = 1;
export const ROOM_MS = 2 * 3600 * 1000, GUEST_MS = 45000, HOST_MS = 30000;
/* Matchmaking v1 (owner decisions D2/D6, DECISIONS-MM-OWNER-20261025). Both numbers are the owner's and live here, next
   to the room and slot leases, so nobody has to hunt for them:
   - MM_TTL_MS: the search timer (D6, 30 s). A search that is still running after it gets its own open room (D7), and a
     ticket whose owner stopped polling for as long is gone (no socket exists during a search, so the poll is the only
     heartbeat).
   - MM_EXPAND_MS: own region first, all regions after it (D2). ASSUMPTION pending the owner's playtest, kept under the
     requested 15 s bound so the last two thirds of the 30 s window are region-free. */
export const MM_TTL_MS = 30000, MM_EXPAND_MS = 10000;
export const MAX_MESSAGE = 16384, MAX_QUEUE_BYTES = 65536;
export const reply = (status, value) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
/* `extra` carries additive fields a caller may need on a refusal (the account's own room on `already-in-room`); every
   existing caller keeps ignoring them. */
export const bad = (code, status = 400, extra = null) => { throw Object.assign(new Error(code), { status, code }, extra || {}); };
export const validId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
export function sameOrigin(request, cfg) {
  if (!cfg.enabled || new URL(request.url).origin !== cfg.origin) return false;
  const origin = request.headers.get('Origin');
  if (origin !== null) return origin === cfg.origin;
  // Browsers omit Origin on same-origin GET. Fetch Metadata cannot be supplied by page script.
  return request.method === 'GET' && request.headers.get('Sec-Fetch-Site') === 'same-origin';
}
export const size = value => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)).length;
export const randomId = () => crypto.randomUUID().replaceAll('-', '');
export const codeHash = async code => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))), n => n.toString(16).padStart(2, '0')).join('');
export const partner = b => ({ dex: Number.isSafeInteger(b.dex) && b.dex > 0 && b.dex <= 10000 ? b.dex : 25, shiny: b.shiny === true });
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
  let b; try { b = JSON.parse(new TextDecoder().decode(bytes)); } catch { bad('bad-body'); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) bad('bad-body');
  return b;
}
export async function directory(env, action, body) {
  const stub = env.COOP_DIRECTORY.get(env.COOP_DIRECTORY.idFromName('directory-v1'));
  return stub.fetch('https://service.invalid/' + action, { method: 'POST', body: JSON.stringify(body) });
}
export async function directoryValue(env, action, body) {
  const res = await directory(env, action, body), value = await res.json();
  // A refusal may carry additive fields (the caller's own room on `already-in-room`); the code stays the contract.
  if (!res.ok) { const { error, ...extra } = value && typeof value === 'object' ? value : {}; bad(error || 'room-unavailable', res.status, extra); }
  return value;
}
export function signalData(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d) || size(d) > 14000) return null;
  if (!(Number.isSafeInteger(d.cid) && d.cid > 0) && !(typeof d.cid === 'string' && /^[\w:.-]{1,96}$/.test(d.cid))) return null;
  if (d.rq === 'state-rebuild') {
    if (Object.keys(d).length !== 4 || !Number.isSafeInteger(d.runGen) || d.runGen <= 0 ||
        typeof d.runKey !== 'string' || !/^[\w:.-]{1,96}$/.test(d.runKey)) return null;
    return { rq: 'state-rebuild', cid: d.cid, runGen: d.runGen, runKey: d.runKey };
  }
  if (d.sdp && typeof d.sdp === 'object' && ['offer', 'answer'].includes(d.sdp.type) && typeof d.sdp.sdp === 'string' && d.sdp.sdp.length <= 12000 && Number.isSafeInteger(d.n) && d.n >= 0) {
    return { sdp: { type: d.sdp.type, sdp: d.sdp.sdp }, cid: d.cid, n: d.n, ...(d.r === 1 ? { r: 1 } : {}), ...(d.relay === 1 ? { relay: 1 } : {}) };
  }
  if (d.rq === 'restart') return { rq: 'restart', cid: d.cid, ...(d.relay === 1 ? { relay: 1 } : {}) };
  const c = d.c;
  if (c && typeof c === 'object' && typeof c.candidate === 'string' && c.candidate.length <= 2048 &&
    (c.sdpMid === null || (typeof c.sdpMid === 'string' && c.sdpMid.length <= 64)) &&
    (c.sdpMLineIndex === null || (Number.isSafeInteger(c.sdpMLineIndex) && c.sdpMLineIndex >= 0 && c.sdpMLineIndex < 256)) &&
    (c.usernameFragment === undefined || c.usernameFragment === null || (typeof c.usernameFragment === 'string' && c.usernameFragment.length <= 256))) {
    return { c: { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex, ...(c.usernameFragment != null ? { usernameFragment: c.usernameFragment } : {}) }, cid: d.cid };
  }
  return null;
}
