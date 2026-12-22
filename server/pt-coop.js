import { releaseIdleCoopLease } from './coop-idle-lease.js';
import { cloudConfig, sessionAccount } from './pt-cloud.js';
import { reply, bad, readBody, validId, directoryValue, PROTOCOL, sameOrigin } from '../workers/coop/common.js';
import { metricsEnabled } from './coop-metrics.js';
import { accountListAllowed } from './account-access.js';
import { COOP_CONFIG, betaMode, betaAllowed, coopPublic, damagePerActiveS } from './coop-config.js';
import { advancedVerdict } from './coop-metric.js';
import { validateStats, groupStats } from './coop-t7/stats.js';
import { MAX_TIME_S } from './plausible.js';
import { handleCoopMega, captureCoopParticipation } from './c7-coop-mega-binding.js';
import {prepareCoopFinalization,replayCoopFinalization,completeCoopFinalization} from './c7-coop-finalization.js';
import {coopMegaJournalAvailable,startCoopMegaAdmission,issueCoopMegaEncounter,prepareCoopMegaClaim,commitPreparedCoopMegaClaim,
  admitCoopMegaParticipant,readCoopMegaParticipantEvidence,cancelCoopMegaHostAdmission,abandonCoopMegaHostStart} from './c8-coop-claims.js';
import {claimCoopMegaParticipant,cancelCoopMegaParticipant} from './c8-coop-member-claims.js';
import { coopPassivesConfig } from './coop-passives.js';

// Delegated claim routes already charged one native permit before C8 calls back into native readers.
const delegatedClaimRequests=new WeakSet();

async function identity(request, env, cfg, { beta = true, permit = true } = {}) {
  if (env.COOP_ENABLED !== 'true' || !env.COOP_BUILD || !env.COOP_DIRECTORY || !env.COOP_ROOMS) bad('coop-disabled', 503);
  if (!sameOrigin(request, cfg)) bad('origin', 403);
  const uid = await sessionAccount(cfg, request.headers.get('Cookie'));
  if (!uid) bad('signed-out', 401);
  const profile = await cfg.db.prepare('SELECT nick, banned FROM players WHERE account_id = ?').bind(uid).first();
  if (!profile?.nick || profile.banned) bad('profile-required', 403);
  const aliases = [uid];
  if (uid.startsWith('tg_')) {
    // Account links must not open a second room through a different sign-in provider.
    let links;
    try { links = await cfg.db.prepare('SELECT google_id FROM account_links WHERE tg_id = ? LIMIT 101').bind(uid).all(); }
    catch (e) { if (!/no such table/i.test(String(e?.message))) throw e; links = { results: [] }; }
    if (links.results.length > 100) bad('account-unavailable', 503);
    aliases.push(...links.results.map(r => r.google_id).filter(id => /^google_[a-f0-9]{64}$/.test(id)));
  }
  // Beta-0 access list: checked after the profile and the linked aliases, before the shared rate limit.
  if (beta && !betaAllowed(env, uid, aliases)) bad('beta-closed', 403);
  // find* is charged by the directory's own find budget, so those routes skip the shared permit allowance.
  if (permit && !delegatedClaimRequests.has(request)) await directoryValue(env, 'permit', { uid });
  return { uid, name: String(profile.nick).slice(0, 32), aliases };
}

// C8's server admission caller persists this native binding before issuing an encounter.
export async function readNativeCoopParticipation(request,env,{room,runId,cfg=cloudConfig(env)}) {
  return captureCoopParticipation(request,env,{room,runId,cfg,identity});
}
export async function prepareNativeCoopFinalization(request,env,intent,{claimContext,cfg=cloudConfig(env)}) {
  return prepareCoopFinalization(request,env,intent,{claimContext,cfg,identity});
}
export async function replayNativeCoopFinalization(request,env,selectors,{claimContext,cfg=cloudConfig(env)}) {
  return replayCoopFinalization(request,env,selectors,{claimContext,cfg,identity});
}
export async function completeNativeCoopFinalization(request,env,selectors,{claimContext,cfg=cloudConfig(env)}) {
  return completeCoopFinalization(request,env,selectors,{claimContext,cfg,identity});
}
export async function handleCoop(request, env, { cfg = cloudConfig(env), fetchImpl = globalThis.fetch } = {}) {
  try {
    const url = new URL(request.url), route = url.pathname.replace(/^\/api\/coop\/?/, ''), method = request.method;
    // The three find routes carry their own budget, so they are routed before the shared permit call below.
    const findRoute = ['find', 'find/status', 'find/cancel'].includes(route) && method === 'POST';
    // The config route answers a refused account too: the client needs beta.allowed to hide the co-op button.
    const me = await identity(request, env, cfg, { beta: !(route === 'config' && method === 'GET'), permit: !findRoute });
    if (route==='mega-host' && method==='POST') {
      const b=await readBody(request);
      const fields={start:['room','runId','requestId','created'],issue:['admission','entryId','kind','nativeSlot','spawnSimTimeMs'],
        finish:['room','runId','finishId','admissionId','elapsedMs','defeats'],cancel:['admission'],
        'abandon-start':['room','runId','key','created']}[b.op];
      if (!fields || Object.keys(b).length!==fields.length+3 || !['v','p','op',...fields].every(k=>Object.hasOwn(b,k))) bad('coop-claim-schema');
      if (b.v!==env.COOP_BUILD || b.p!==PROTOCOL) bad('version',409);
      // Native co-op Mega switch (fails closed): no NEW admission or encounter while off. Finish, cancel and abandon-start stay open,
      // so an admission taken before the switch flipped is still claimable once and its host lock is still released.
      if ((b.op==='start' || b.op==='issue') && env.COOP_MEGA_NATIVE!=='true') bad('coop-mega-off',409);
      const input=Object.fromEntries(fields.map(k=>[k,b[k]]));
      delegatedClaimRequests.add(request);
      try {
        if (b.op==='start') return reply(200,await startCoopMegaAdmission(request,env,input));
        if (b.op==='issue') return reply(200,await issueCoopMegaEncounter(request,env,input));
        if (b.op==='cancel') return reply(200,await cancelCoopMegaHostAdmission(request,env,input));
        if (b.op==='abandon-start') return reply(200,{...await abandonCoopMegaHostStart(request,env,input),self:{uid:me.uid}});
        const prepared=await prepareCoopMegaClaim(request,env,input);
        return reply(200,await commitPreparedCoopMegaClaim(prepared));
      } finally {delegatedClaimRequests.delete(request);}
    }
    if (route==='mega-member' && method==='POST') {
      const b=await readBody(request);
      const fields={start:['room','runId','requestId','created'],evidence:['admission'],claim:['admission'],cancel:['admission']}[b.op];
      if (!Array.isArray(fields) || Object.keys(b).length!==fields.length+3 || !['v','p','op',...fields].every(k=>Object.hasOwn(b,k))) bad(b.op==='start'?'admission':'participant-selector');
      if (b.v!==env.COOP_BUILD || b.p!==PROTOCOL) bad('version',409);
      if (b.op==='start' && env.COOP_MEGA_NATIVE!=='true') bad('coop-mega-off',409);   // no new participant admission while off; evidence, claim, cancel stay open
      const input=Object.fromEntries(fields.map(k=>[k,b[k]]));
      delegatedClaimRequests.add(request);
      try {
        if (b.op==='start') return reply(200,await admitCoopMegaParticipant(request,env,input));
        if (b.op==='evidence') return reply(200,await readCoopMegaParticipantEvidence(request,env,input));
        if (b.op==='claim') return reply(200,await claimCoopMegaParticipant(request,env,input));
        return reply(200,await cancelCoopMegaParticipant(request,env,input));
      } finally {delegatedClaimRequests.delete(request);}
    }
    const mega = /^room\/([a-f0-9]{32})\/mega$/.exec(route);
    if (mega) return await handleCoopMega(request,env,{room:mega[1],me,cfg,identity});
    const match = /^room\/([a-f0-9]{32})(?:\/(join|invite|leave))?$/.exec(route);
    if (route === 'config' && method === 'GET') {
      const mode = betaMode(env);
      // Balance numbers come from COOP_CONFIG only; beta and turn are booleans and never carry the list or the keys.
      // Native co-op Mega is off unless COOP_MEGA_NATIVE is 'true' (owner decision 13.11): no megaVersion means every client
      // takes the plain co-op start (no prepare/commit-run, no journal). Turning it on again needs no client release.
      const megaAvailable = env.COOP_MEGA_NATIVE === 'true' && await coopMegaJournalAvailable(cfg.db, me.uid);
      const metricsAvailable = metricsEnabled(env) && accountListAllowed(env.COOP_BETA_ALLOWLIST, me.uid, me.aliases);
      const passives = coopPassivesConfig(env);
      return reply(200, { ...COOP_CONFIG, ...(metricsAvailable ? { metrics: true } : {}), ...(passives ? { megaPassives: passives } : {}), ...(megaAvailable ? { megaVersion: 'coop-mega/1' } : {}), ...(env.COOP_BOARD_RANKED === 'true' ? { boardRanked: true } : {}), ...(env.COOP_BOARD_RANKED === 'true' && env.COOP_BOARD_V2 === 'true' ? { boardTeams: true } : {}), ...(env.COOP_RELAY_8HZ === 'true' ? { relay8hz: true } : {}), ...(env.COOP_HOST_DOWN_CONTINUE === 'false' ? { hostDownContinue: false } : {}), ...(env.COOP_HUD_MARKERS === 'true' ? { hudMarkers: true } : {}), ...(env.COOP_A1_HANDOFF === 'true' ? { a1Handoff: true } : {}), ...(damagePerActiveS(env) ? { damagePerActiveS: damagePerActiveS(env) } : {}), build: env.COOP_BUILD, beta: { enabled: coopPublic(env) || mode !== 'off', allowed: betaAllowed(env, me.uid, me.aliases) },
        turn: { available: !!(env.TURN_KEY_ID && env.TURN_KEY_TOKEN) } });
    }
    if (['open-rooms', 'quick-join'].includes(route) && method === 'POST') {
      const b = await readBody(request);
      if (b.v !== env.COOP_BUILD || b.p !== PROTOCOL) bad('version', 409);
      return reply(200, await directoryValue(env, route, { ...b, ...me }));
    }
    if (findRoute) {
      // D8: matchmaking is off unless the owner turns it on, and then only for the beta access list. The check sits on
      // the find routes alone: open-rooms, quick-join, rooms, join, lobby and the socket behave exactly as before.
      if (env.COOP_MM_ENABLED !== 'true') bad('coop-disabled', 503);
      // A search with no access list configured is refused rather than opened to everyone: the beta is defined by its list,
      // and an unset or unusable variable must close the queue, not widen it. Existing code, no new reason string.
      // COOP_PUBLIC opens the queue to every signed-in account; COOP_MM_ENABLED above stays the separate switch.
      if (!coopPublic(env) && betaMode(env) !== 'list') bad('beta-closed', 403);
      // Charged before the body is read, exactly like permit on the other routes: every request that reaches a find
      // route costs one unit, including a foreign build, broken JSON and a body over the limit.
      await directoryValue(env, 'find-rate', { uid: me.uid });
      const b = await readBody(request);
      if (b.v !== env.COOP_BUILD || b.p !== PROTOCOL) bad('version', 409);
      const action = route === 'find' ? 'find' : route === 'find/status' ? 'find-status' : 'find-cancel';
      // D3: the client sends the search mode only. The verdict is the server's, from the cloud save, and it is always
      // written explicitly after the body so a body field of the same name can never stand in for it.
      const advanced = action === 'find' ? await advancedVerdict(cfg.db, me.uid, b.mode) : false;
      if (action === 'find' && b.mode === 'advanced' && !advanced) bad('not-advanced', 409);
      return reply(200, await directoryValue(env, action, { ...b, ...me, advanced }));
    }
    const lobby = /^room\/([a-f0-9]{32})\/lobby$/.exec(route);
    if (lobby && method === 'POST') {
      const b = await readBody(request);
      if (b.v !== env.COOP_BUILD || b.p !== PROTOCOL) bad('version', 409);
      const value = await directoryValue(env, 'lobby', { ...b, ...me, room: lobby[1] });
      await env.COOP_ROOMS.get(env.COOP_ROOMS.idFromName(lobby[1])).fetch('https://service.invalid/refresh');
      return reply(200, value);
    }
    if (route === 'rooms' && method === 'POST') {
      const b = await readBody(request); if (b.v !== env.COOP_BUILD || b.p !== PROTOCOL) bad('version', 409);
      if (b.mode && b.mode !== 'normal') bad('normal-runs-only');
      return reply(201, await directoryValue(env, 'create', { ...b, ...me }));
    }
    if (route === 'join' && method === 'POST') {
      const b = await readBody(request); if (b.v !== env.COOP_BUILD || b.p !== PROTOCOL) bad('version', 409);
      const code = typeof b.code === 'string' ? b.code.trim().toUpperCase() : '';
      const { room } = await directoryValue(env, 'lookup', { code });
      return reply(200, await directoryValue(env, 'join', { ...b, ...me, room, code }));
    }
    if (match) {
      const room = match[1], action = match[2];
      if (!action && method === 'GET' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
        const v = url.searchParams.get('v'), p = Number(url.searchParams.get('p'));
        if (v !== env.COOP_BUILD || p !== PROTOCOL) bad('version', 409);
        // T025 A1: the socket declares the client's co-op A1 protocol; the directory keeps only the exact value.
        const a1 = env.COOP_A1_HANDOFF === 'true' && url.searchParams.get('a1') === 'coop-a1/1' ? { a1: 'coop-a1/1' } : {};
        const ticket = await directoryValue(env, 'connect', { room, ...me, v, p, ...a1 });
        const stub = env.COOP_ROOMS.get(env.COOP_ROOMS.idFromName(room));
        // Awaited so a failed room call answers through the catch below instead of escaping as a dropped socket.
        return await stub.fetch('https://service.invalid/socket', { headers: { Upgrade: 'websocket', 'X-Coop-Ticket': JSON.stringify(ticket) } });
      }
      if (!action && method === 'GET') { const value = await directoryValue(env, 'check', { room, ...me }); delete value.self; delete value.epochs; return reply(200, value); }
      if (action && method === 'POST') {
        const b = await readBody(request);
        if (action === 'join') {
          if (b.v !== env.COOP_BUILD || b.p !== PROTOCOL) bad('version', 409);
          return reply(200, await directoryValue(env, 'join', { ...b, room, ...me }));
        }
        if (action === 'invite') {
          const to = b.uid;
          if (typeof to !== 'string' || to === me.uid || !await cfg.db.prepare('SELECT 1 FROM friends WHERE a = ? AND b = ?').bind(me.uid, to).first()) bad('friend-required', 403);
          return reply(200, await directoryValue(env, 'invite', { room, ...me, to }));
        }
        let value;
        try { value = await directoryValue(env, 'leave', { room, ...me }); }
        catch (e) {
          if (e.code !== 'room-in-run') throw e;
          value = await releaseIdleCoopLease(env, cfg.db, me, room);
        }
        await env.COOP_ROOMS.get(env.COOP_ROOMS.idFromName(room)).fetch('https://service.invalid/refresh');
        return reply(200, value);
      }
      bad('method', 405);
    }
    if (route === 'hoststats' && method === 'POST') {
      const b = await readBody(request);
      if (!validId(b.room)) bad('no-room', 404);
      const value = await directoryValue(env, 'check', { room: b.room, uid: me.uid });
      if (value.host !== me.uid) bad('not-host', 403);
      const members = new Map((Array.isArray(value.m) ? value.m : []).map(m => [m.uid, m.name]));
      const roster = b.roster;
      const exact = Array.isArray(roster) && roster.length >= 2 && roster.length <= 4 && roster.length === members.size &&
        new Set(roster.map(e => e?.uid)).size === roster.length && roster.every(e => typeof e?.uid === 'string' && members.has(e.uid));
      if (!exact) bad('roster', 409);
      if (!Number.isSafeInteger(b.elapsedMs) || b.elapsedMs < 0 || b.elapsedMs > MAX_TIME_S * 1000) {
        return reply(400, { error: 'hoststats-invalid', reasons: ['elapsed-ms'] });
      }
      const reasons = [], rows = [];
      for (const entry of roster) {
        const checked = validateStats(entry.stats, { elapsedMs: b.elapsedMs, rosterSize: roster.length, env });
        if (checked.ok) rows.push({ uid: entry.uid, name: members.get(entry.uid), stats: checked.value });
        else for (const reason of checked.reasons) if (!reasons.includes(reason)) reasons.push(reason);
      }
      if (reasons.length) return reply(400, { error: 'hoststats-invalid', reasons });
      // host-final: the host's own numbers. The server does not confirm them and credits nothing from them (no write,
      // no reward, no T7 row) — the same input always returns the same answer.
      const { players, totals } = groupStats(rows);
      return reply(200, { mode: 'beta0-host', status: 'host-final', acceptedByServer: false,
        configVersion: COOP_CONFIG.version, elapsedMs: b.elapsedMs, players, totals });
    }
    if (route === 'turn' && (method === 'GET' || method === 'POST')) {
      if (method === 'POST') await readBody(request);
      const room = url.searchParams.get('room'); if (!validId(room)) bad('no-room', 404);
      const ticket = await directoryValue(env, 'check', { room, ...me });
      if (!env.TURN_KEY_ID || !env.TURN_KEY_TOKEN) bad('turn-unavailable', 503);
      const endpoint = 'https://rtc.live.cloudflare.com/v1/turn/keys/' + encodeURIComponent(env.TURN_KEY_ID) + '/credentials/generate-ice-servers';
      let result;
      try { result = await fetchImpl(endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + env.TURN_KEY_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 3600 }), signal: AbortSignal.timeout(8000) }); } catch { bad('turn-unavailable', 503); }
      if (!result.ok) bad('turn-unavailable', 503);
      let value; try { value = await result.json(); } catch { bad('turn-unavailable', 503); }
      if (!Array.isArray(value.iceServers) || value.iceServers.length < 1 || value.iceServers.length > 8) bad('turn-unavailable', 503);
      const iceServers = value.iceServers.map(s => {
        const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
        if (!urls.length || urls.length > 12 || urls.some(u => typeof u !== 'string' || !/^(stun|turn|turns):(?:stun|turn)\.cloudflare\.com:\d+(?:\?transport=(udp|tcp))?$/.test(u))) bad('turn-unavailable', 503);
        const relay = urls.some(u => /^turns?:/.test(u));
        if (relay && (typeof s.username !== 'string' || typeof s.credential !== 'string' || s.username.length > 1024 || s.credential.length > 1024 || !s.username || !s.credential)) bad('turn-unavailable', 503);
        return { urls, ...(relay ? { username: s.username, credential: s.credential } : {}) };
      });
      if (!iceServers.some(s => s.urls.some(u => /^turns?:/.test(u)))) bad('turn-unavailable', 503);
      // Membership can change while the external service is issuing credentials.
      await directoryValue(env, 'check', { room, uid: me.uid, token: ticket.self.token });
      return reply(200, { iceServers, expiresAt: Date.now() + 3600000 });
    }
    bad('not-found', 404);
  } catch (e) { return reply(e.status || 503, { error: e.code || 'coop-unavailable', ...(e.room ? { room: e.room } : {}) }); }
}
