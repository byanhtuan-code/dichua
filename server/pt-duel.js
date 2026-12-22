/* Duel v1 Pages Functions handler (P2/P5/P7). Same-origin only, identity from the session cookie only (one session,
   one player, body fields never choose a uid), the flag and access list checked before any queue work. The transport is
   HTTP polling: a snapshot every 10 s and a status poll every 2 s during a search, no WebSocket and no P2P.
   Routes (all under /api/duel/):
     GET  config                      flag, access, rules, partner pool, shop-free metadata
     POST match   {v,p,mode,dex,code?} enter the 1x1 queue or join a room code
     POST find    {v,p,mode,dex}       alias of match without a code (P7)
     POST find/status {v,p}            searching | found {matchId, seed, startAt, opponent} | expired | none
     POST find/cancel {v,p}            absent:true only when the ticket is certainly gone
     POST invite  {v,p,dex}            room code for a friend (10 min TTL)
     POST invite/join {v,p,dex,code}   join a room code
     POST snapshot {v,p,matchId,snapshot}
     GET  match/:id                    live state from DuelHall (finished fallback: D1 row)
     GET  board?period=week|season     weekly/season table + own place
   Every route answers JSON with Cache-Control: no-store. Errors are stable codes ({error:'signed-out'} etc.). */
import { cloudConfig, sessionAccount } from './pt-cloud.js';
import { DUEL, buildOf, duelAllowed, duelEnabled, duelMode, samePartner } from './duel-config.js';
import { reply, bad, readBody, sameOrigin, version, PROTOCOL } from './duel-http.js';
import { duelBoard, matchFromD1 } from './duel-store.js';

export function duelConfigValue(env, cfg, { signedIn = false, allowed = false, reason = null } = {}) {
  return {
    enabled: duelEnabled(env), build: buildOf(env), rules: DUEL.rules, mode: DUEL.mode,
    signedIn, allowed, access: duelMode(env), reason,
    snapshotSeconds: DUEL.snapshotSeconds, returnSeconds: DUEL.returnSeconds, settleAtS: DUEL.settleAtS,
    startDelayMs: DUEL.startDelayMs, partners: DUEL.partners, regions: DUEL.regions,
    board: { periods: ['week', 'season'] }
  };
}

async function aliasesOf(db, uid) {
  const aliases = [uid];
  if (uid.startsWith('tg_')) {
    try {
      const links = await db.prepare('SELECT google_id FROM account_links WHERE tg_id = ? LIMIT 101').bind(uid).all();
      if (links.results.length > 100) bad('account-unavailable', 503);
      aliases.push(...links.results.map(r => r.google_id).filter(id => /^google_[a-f0-9]{64}$/.test(id)));
    } catch (e) { if (!/no such table/i.test(String(e?.message))) throw e; }
  }
  return aliases;
}

async function identity(request, env, cfg, { beta = true } = {}) {
  if (!duelEnabled(env)) bad('duel-disabled', 503);
  if (!sameOrigin(request, cfg)) bad('origin', 403);
  const uid = await sessionAccount(cfg, request.headers.get('Cookie'));
  if (!uid) bad('signed-out', 401);
  const profile = await cfg.db.prepare('SELECT nick, banned FROM players WHERE account_id = ?').bind(uid).first();
  if (!profile?.nick || profile.banned) bad('profile-required', 403);
  const aliases = await aliasesOf(cfg.db, uid);
  if (beta && !duelAllowed(env, uid, aliases)) bad('beta-closed', 403);
  return { uid, name: String(profile.nick).slice(0, 32), aliases };
}

const hall = (env, name) => env.DUEL_HALLS.get(env.DUEL_HALLS.idFromName(name));
const QUEUE = 'duel-queue-v1';

async function hallJson(env, name, action, body) {
  const res = await hall(env, name).fetch('https://service.invalid/' + action, { method: 'POST', body: JSON.stringify(body) });
  const value = await res.json();
  if (!res.ok) {
    const code = value.error || 'duel-unavailable';
    throw Object.assign(new Error(code), { code, status: res.status, payload: value });
  }
  return value;
}

function validPartner(dex) {
  if (!Number.isSafeInteger(dex) || !samePartner(dex)) bad('partner', 400);
  return dex;
}

export async function handleDuel(request, env, { cfg = cloudConfig(env) } = {}) {
  try {
    const url = new URL(request.url);
    const route = url.pathname.replace(/^\/api\/duel\/?/, '');
    const method = request.method;

    // The config route answers a refused or signed-out account too: the client needs `enabled`/`allowed` to hide the entry.
    if (route === 'config' && method === 'GET') {
      if (!duelEnabled(env)) return reply(200, duelConfigValue(env, cfg));
      const uid = await sessionAccount(cfg, request.headers.get('Cookie')).catch(() => null);
      if (!uid) return reply(200, duelConfigValue(env, cfg, { signedIn: false, reason: 'signed-out' }));
      const profile = await cfg.db.prepare('SELECT nick, banned FROM players WHERE account_id = ?').bind(uid).first().catch(() => null);
      const aliases = await aliasesOf(cfg.db, uid);
      const allowed = !!profile?.nick && !profile.banned && duelAllowed(env, uid, aliases);
      const reason = !profile?.nick || profile.banned ? 'profile-required' : allowed ? null : 'beta-closed';
      return reply(200, duelConfigValue(env, cfg, { signedIn: true, allowed, reason }));
    }

    const me = await identity(request, env, cfg);

    if ((route === 'match' || route === 'find') && method === 'POST') {
      const b = await readBody(request); version(b, env);
      const dex = validPartner(b.dex);
      if (b.mode !== undefined && b.mode !== DUEL.mode) bad('mode', 400);
      const code = route === 'match' && typeof b.code === 'string' ? b.code.trim().toUpperCase() : null;
      const action = code ? 'invite/join' : 'find';
      const value = await hallJson(env, QUEUE, action, { ...me, dex, code });
      return reply(200, { ...value, build: buildOf(env), rules: DUEL.rules });
    }

    if (route === 'find/status' && method === 'POST') {
      const b = await readBody(request); version(b, env);
      return reply(200, await hallJson(env, QUEUE, 'find/status', { uid: me.uid }));
    }

    if (route === 'find/cancel' && method === 'POST') {
      const b = await readBody(request); version(b, env);
      return reply(200, await hallJson(env, QUEUE, 'find/cancel', { uid: me.uid }));
    }

    if (route === 'invite' && method === 'POST') {
      const b = await readBody(request); version(b, env);
      const dex = validPartner(b.dex);
      const value = await hallJson(env, QUEUE, 'invite', { ...me, dex });
      return reply(200, { ...value, build: buildOf(env), rules: DUEL.rules, ttlMs: DUEL.inviteTtlMs });
    }

    if (route === 'invite/join' && method === 'POST') {
      const b = await readBody(request); version(b, env);
      const dex = validPartner(b.dex);
      const code = typeof b.code === 'string' ? b.code.trim().toUpperCase() : '';
      if (!/^[A-Z2-9]{6}$/.test(code)) bad('code', 400);
      const value = await hallJson(env, QUEUE, 'invite/join', { ...me, dex, code });
      return reply(200, { ...value, build: buildOf(env), rules: DUEL.rules });
    }

    if (route === 'snapshot' && method === 'POST') {
      const b = await readBody(request); version(b, env);
      if (typeof b.matchId !== 'string' || !/^[a-f0-9]{32}$/.test(b.matchId)) bad('match', 400);
      const snapshot = b.snapshot;
      if (!snapshot || snapshot.matchId !== b.matchId) bad('snapshot', 400);
      const value = await hallJson(env, b.matchId, 'snapshot', { uid: me.uid, snapshot, resume: b.resume === true });
      return reply(200, value);
    }

    const matchRoute = /^match\/([a-f0-9]{32})$/.exec(route);
    if (matchRoute && method === 'GET') {
      const id = matchRoute[1];
      const v = url.searchParams.get('v');
      if (v !== null && v !== buildOf(env)) bad('version', 409);
      try {
        const value = await hallJson(env, id, 'state', { uid: me.uid });
        return reply(200, value);
      } catch (e) {
        if (e.status !== 503) throw e;
        // The object is unreachable: a finished match can still be read from D1, a live one cannot.
        const row = await matchFromD1(cfg.db, id);
        if (!row || (row.a !== me.uid && row.b !== me.uid)) throw e;
        return reply(200, {
          matchId: row.id, status: row.status === 'done' ? 'done' : 'offline',
          phase: row.status === 'done' ? 'over' : 'offline', startAt: row.start_at, seed: row.seed, region: row.region,
          rules: row.rules, side: row.a === me.uid ? 'a' : 'b', opponent: null,
          result: row.result ? { outcome: row.result.outcome === (row.a === me.uid ? 'a' : 'b') ? 'win' : row.result.outcome === 'draw' ? 'draw' : 'loss',
            reason: row.result.reason, youPoints: row.a === me.uid ? row.a_points : row.b_points, opponentPoints: row.a === me.uid ? row.b_points : row.a_points } : null
        });
      }
    }

    if (route === 'board' && method === 'GET') {
      const period = url.searchParams.get('period') || 'week';
      const mode = url.searchParams.get('mode') || DUEL.mode;
      if (!['week', 'season'].includes(period) || mode !== DUEL.mode) bad('period', 400);
      return reply(200, await duelBoard(cfg.db, { period, mode, uid: me.uid }));
    }

    bad('not-found', 404);
  } catch (e) {
    const out = { error: e.code || 'duel-unavailable' };
    if (e.payload && Array.isArray(e.payload.reasons)) out.reasons = e.payload.reasons;
    return reply(e.status || 503, out);
  }
}

export { PROTOCOL };
