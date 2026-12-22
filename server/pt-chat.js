/* Chat v1 Pages Functions handler. Routes (all under /api/chat/, JSON, Cache-Control: no-store):
     GET  config                       flag, channels, limits, the caller's posting rights and public nick
     GET  messages?channel=&after=&limit=  the cached history window of a channel; reading requires admission
     POST post   {v, channel, text}    a player message in the writable channel
     POST report {id, reason}          one report per account and message
     POST gg     {id}                  one GG per account and server moment card
   There is no personal chat, no direct message and no route that accepts a uid from the body: identity comes from the
   session cookie only, exactly like the cloud save and co-op. Reading requires an admitted session; writing additionally
   requires a nick and CHAT.minRuns completed runs. The flag and both bindings must be present, otherwise the feature
   answers enabled:false and every other route is 503. */
import { socialAllowed } from './social-access.js';
import { cloudConfig, sessionAccount } from './pt-cloud.js';
import { CHAT, chatEnabled, chatOnline, chatAvatars, chatConfigValue, channelOf, postReason, chatModBot } from './chat-config.js';
import { chatRights, chatAvatarSnapshot, mutedValue, runCount, messageById, insertReport, reportCount } from './chat-store.js';
import { boundedText } from './body-limit.js';

const json = (status, value) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
});
const fail = (code, status = 400, extra = {}) => json(status, { error: code, ...extra });

/* Same-origin rule of the cloud routes. A browser omits Origin on a same-origin GET; Fetch Metadata cannot be set by
   page script, so a same-origin GET with no Origin is accepted only with Sec-Fetch-Site: same-origin. */
function sameOrigin(request, cfg) {
  if (!cfg.enabled || !cfg.origin) return false;
  const origin = request.headers.get('Origin');
  if (origin !== null) return origin === cfg.origin;
  return request.method === 'GET' && request.headers.get('Sec-Fetch-Site') === 'same-origin';
}

async function readBody(request, limit = 8192) {
  if (Number(request.headers.get('Content-Length') || 0) > limit) throw Object.assign(new Error('too-large'), { code: 'too-large', status: 413 });
  // Bounded read (security review 1.44 F7): a body without (or with a false) Content-Length is not buffered past the bound.
  const text = await boundedText(request, limit);
  if (text === null || text.length > limit) throw Object.assign(new Error('too-large'), { code: 'too-large', status: 413 });
  let body;
  try { body = JSON.parse(text); } catch { throw Object.assign(new Error('bad-body'), { code: 'bad-body', status: 400 }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Object.assign(new Error('bad-body'), { code: 'bad-body', status: 400 });
  return body;
}

function version(body) {
  if (body && body.v !== undefined && body.v !== CHAT.version) throw Object.assign(new Error('version'), { code: 'version', status: 409 });
}

function hub(env) {
  const ns = env.CHAT_HUB;
  return ns.get(ns.idFromName(CHAT.hubName));
}

async function hubCall(env, action, body) {
  const res = await hub(env).fetch('https://service.invalid/' + action, { method: 'POST', body: JSON.stringify(body) });
  const value = await res.json().catch(() => null);
  if (!res.ok) {
    const code = (value && value.error) || 'chat-unavailable';
    throw Object.assign(new Error(code), { code, status: res.status, payload: value });
  }
  return value;
}

async function sessionUid(request, cfg) {
  try { return await sessionAccount(cfg, request.headers.get('Cookie')); }
  catch { throw Object.assign(new Error('unavailable'), { code: 'unavailable', status: 503 }); }
}

/* The posting gate: session, public nick, existing ban, chat mute from site_flags, and at least CHAT.minRuns runs. */
async function rightsOf(uid, env, cfg) {
  const avatars = chatAvatars(env);
  const row = uid ? await chatRights(cfg.db, uid, { avatars }) : null;
  const profile = row ? { nick: row.nick, banned: !!row.banned, muted: mutedValue(row.mute) } : null;
  const runs = row && row.runs !== undefined ? Number(row.runs) || 0 : (uid ? await runCount(cfg.db, uid) : 0);
  return { uid, profile, runs, reason: postReason({ uid, profile, runs }), ...(avatars ? { avatars, av: chatAvatarSnapshot(row) } : {}) };
}

export async function handleChat(request, env, { cfg = cloudConfig(env) } = {}) {
  const url = new URL(request.url);
  const route = url.pathname.replace(/^\/api\/chat\/?/, '');
  const method = request.method;
  try {
    // Config is the one route that answers with the flag off; the client needs enabled:false to hide every entry
    // without a second request or a console error.
    // A GET without the cv marker comes from a cached older tab. With chat on it is answered here, before the session,
    // the database and the hub are touched: config says disabled (the old client then stops polling), data routes 410.
    const current = url.searchParams.get('cv') === CHAT.clientMarker;
    if (route === 'config' && method === 'GET') {
      if (!chatEnabled(env)) return json(200, chatConfigValue(env));
      if (!current) return json(200, { enabled: false, version: CHAT.version, protocol: CHAT.protocol });
      if (!sameOrigin(request, cfg)) return json(200, { enabled: false, version: CHAT.version, protocol: CHAT.protocol });
      const uid = await sessionUid(request, cfg);
      if (!await socialAllowed(env, 'CHAT', uid)) return json(200, { enabled: false, version: CHAT.version, protocol: CHAT.protocol });
      const row = await chatRights(cfg.db, uid);
      const profile = row ? { nick: row.nick, banned: !!row.banned, muted: mutedValue(row.mute) } : null;
      const runs = Number(row && row.runs) || 0;
      const reason = postReason({ uid, profile, runs });
      return json(200, chatConfigValue(env, { signedIn: true, nick: (profile && profile.nick) || '', runs, canPost: !reason, reason, online: chatOnline(env) }));
    }

    if (!chatEnabled(env)) return fail('chat-disabled', 503);
    if (method === 'GET' && !current) return fail('chat-legacy', 410);
    if (!sameOrigin(request, cfg)) return fail('origin', 403);
    const admittedUid = await sessionUid(request, cfg);
    if (!admittedUid) return fail('signed-out', 401);
    if (!await socialAllowed(env, 'CHAT', admittedUid)) return fail('access-denied', 403);

    if (route === 'messages' && method === 'GET') {
      const channel = url.searchParams.get('channel') || 'global';
      if (!channelOf(channel)) return fail('channel', 400);
      const v = url.searchParams.get('v');
      if (v !== null && v !== CHAT.version) return fail('version', 409);
      const afterRaw = url.searchParams.get('after');
      const after = afterRaw === null || afterRaw === '' ? null : Number(afterRaw);
      if (after !== null && (!Number.isSafeInteger(after) || after < 0)) return fail('bad-body', 400);
      const limitRaw = url.searchParams.get('limit');
      const limit = limitRaw === null || limitRaw === '' ? CHAT.readLimit : Number(limitRaw);
      if (!Number.isSafeInteger(limit) || limit < 1) return fail('bad-body', 400);
      return json(200, await hubCall(env, 'read', { channel, after, limit, uid: admittedUid, online: chatOnline(env), ...(chatAvatars(env) ? { avatars: true } : {}) }));
    }

    /* GET pulse: presence beat plus the online count and the newest sequence of the shared channels, one call. */
    if (route === 'pulse' && method === 'GET') {
      if (!chatOnline(env)) return fail('chat-disabled', 503);
      const v = url.searchParams.get('v');
      if (v !== null && v !== CHAT.version) return fail('version', 409);
      return json(200, await hubCall(env, 'pulse', { uid: admittedUid, online: true }));
    }

    if (route === 'post' && method === 'POST') {
      const who = await rightsOf(admittedUid, env, cfg);
      if (who.reason) {
        const extra = who.reason === 'runs-required' ? { runs: who.runs, need: CHAT.minRuns } : {};
        return fail(who.reason, who.reason === 'signed-out' ? 401 : 403, extra);
      }
      const body = await readBody(request);
      version(body);
      const channel = typeof body.channel === 'string' ? body.channel : 'global';
      return json(200, await hubCall(env, 'post', { uid: who.uid, nick: who.profile.nick, channel, text: body.text, modBot: chatModBot(env), ...(who.avatars ? { avatars: true, av: who.av } : {}) }));
    }

    if (route === 'report' && method === 'POST') {
      const uid = admittedUid;
      const body = await readBody(request);
      version(body);
      const id = typeof body.id === 'string' ? body.id : '';
      if (!/^(?:global|moments|club|group):\d{1,12}$/.test(id)) return fail('bad-body', 400);
      const reason = typeof body.reason === 'string' ? body.reason : '';
      if (!CHAT.reportReasons.includes(reason)) return fail('bad-reason', 400);
      const now = Date.now();
      if (await reportCount(cfg.db, uid, now - 3600000) >= CHAT.reportsPerHour) return fail('rate', 429);
      const message = await messageById(cfg.db, id);
      if (!message) return fail('not-found', 404);
      if (message.created_at < now - CHAT.reportMaxAgeMs) return fail('too-old', 410);
      if (message.account_id === uid) return fail('self-report', 409);
      const inserted = await insertReport(cfg.db, { message, reporter: uid, reason, now, quota: { since: now - 3600000, max: CHAT.reportsPerHour } });
      if (inserted === null) return fail('rate', 429);
      return json(200, { ok: true, duplicate: !inserted });
    }

    if (route === 'gg' && method === 'POST') {
      const uid = admittedUid;
      const body = await readBody(request);
      version(body);
      return json(200, await hubCall(env, 'gg', { uid, id: body.id }));
    }

    return fail('not-found', 404);
  } catch (e) {
    const out = { error: e.code || 'chat-unavailable' };
    if (e.payload && Number.isFinite(e.payload.retryAfterMs)) out.retryAfterMs = e.payload.retryAfterMs;
    return json(e.status || 503, out);
  }
}
