/* DuelHall Durable Object (P2). One class, two roles, because the task forbids a second new DO class:
   - the coordinator instance (idFromName('duel-queue-v1')) keeps the 1x1 queue, the invite codes and pairs players;
   - one instance per match (idFromName(matchId)) keeps the accepted snapshots, applies the 30 s exit and the result
     rules, and writes the final row to D1 once through server/duel-store.js.
   The Pages handler (server/pt-duel.js) is the only caller and has already checked the session, the flag and the
   access list; the DO trusts its own bindings. Every request is a JSON POST, and operations on one instance are
   serialized in arrival order so two snapshots cannot interleave their read-modify-write.

   Deployment is NOT part of this package. workers/duel/wrangler.toml.example describes the binding and the migration
   the owner has to approve; until then the object is exercised on the local workerd stand (tools/duel-stand). */
import { DUEL } from '../../server/duel-config.js';
import { validateSnapshot } from '../../server/duel-snapshot.js';
import { resolveMatch, phaseOf, sideState, RETURN_MS, HARD_MS } from '../../server/duel-match.js';
import { finishMatch, createMatchRow } from '../../server/duel-store.js';
import { seasonsActive } from '../../server/seasons-sql.js';

const QUEUE_NAME = 'duel-queue-v1';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (code, status = 400) => json({ error: code }, status);
const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');

function code() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

function overlap(a, b) {
  const set = new Set(Array.isArray(a) ? a : []);
  return (Array.isArray(b) ? b : []).some(id => set.has(id));
}

function newMatch({ a, b, dexA, dexB, mode, rules, now }) {
  return {
    id: hex(16), mode, rules, region: DUEL.regions[Math.floor(Math.random() * DUEL.regions.length)],
    seed: Math.floor(Math.random() * 1000000), createdAt: now, startAt: now + DUEL.startDelayMs,
    a: { uid: a.uid, name: a.name, dex: dexA }, b: { uid: b.uid, name: b.name, dex: dexB },
    snaps: { a: null, b: null }, flags: { a: [], b: [] }, deaths: {}, result: null
  };
}

function view(match, side, now) {
  const other = side === 'a' ? 'b' : 'a';
  const opponent = match[other], mine = match[side];
  const os = match.snaps[other], ms = match.snaps[side];
  const r = match.result;
  const pub = s => s ? { level: s.level, hp: s.hp, hpMax: s.hpMax, time: s.time, alive: s.alive, status: s.alive ? 'alive' : 'down', ageMs: Math.max(0, now - s.recvAt) } : null;
  return {
    matchId: match.id, status: r ? 'done' : 'live', phase: phaseOf(match, side, now),
    startAt: match.startAt, seed: match.seed, region: match.region, rules: match.rules, serverNow: now,
    side, opponent: { name: opponent.name, dex: opponent.dex, ...(pub(os) || { level: 1, hp: 0, hpMax: 0, time: 0, alive: true, status: 'waiting', ageMs: 0 }) },
    you: { name: mine.name, dex: mine.dex,
      continuation: { allowed: !r && sideState(match, side, now).state === 'playing', seq: ms?.seq || 0,
        kills: ms?.kills || 0, bosses: ms?.bosses || 0, coins: ms?.coins || 0, balls: ms?.balls || 0, rifts: ms?.rifts || 0, riftsWon: ms?.riftsWon || 0 }, ...(pub(ms) || { level: 1, hp: 0, hpMax: 0, time: 0, alive: true, status: 'waiting', ageMs: 0 }) },
    result: r ? {
      outcome: r.winner === side ? 'win' : r.winner === 'draw' ? 'draw' : 'loss',
      winner: r.winner, reason: r.reason,
      youPoints: side === 'a' ? r.aPoints : r.bPoints, opponentPoints: side === 'a' ? r.bPoints : r.aPoints,
      youEndT: side === 'a' ? r.aEndT : r.bEndT, opponentEndT: side === 'a' ? r.bEndT : r.aEndT,
      ratingDelta: r.rating && r.rating[side] ? r.rating[side].delta : null
    } : null
  };
}

/* How long a ticket lives without a status poll: an invite host may be away longer than an ordinary search. */
const ttlOf = t => (t && t.invite ? DUEL.inviteHostTtlMs : DUEL.findTtlMs);

export class DuelHall {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.storage = state.storage;
    this.op = Promise.resolve();
  }

  // Serialize read-modify-write operations on this instance.
  run(task) {
    const next = this.op.then(task, task);
    this.op = next.catch(() => {});
    return next;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const route = url.pathname.replace(/^\//, '');
    let body = {};
    try { body = await request.json(); } catch { return fail('bad-body'); }
    try {
      switch (route) {
        case 'find': return await this.run(() => this.find(body));
        case 'find/status': return await this.run(() => this.findStatus(body));
        case 'find/cancel': return await this.run(() => this.cancel(body));
        case 'invite': return await this.run(() => this.invite(body));
        case 'invite/join': return await this.run(() => this.join(body));
        case 'init': return await this.run(() => this.init(body));
        case 'snapshot': return await this.run(() => this.snapshot(body));
        case 'state': return await this.run(() => this.stateView(body));
        case 'queue': return json(await this.queueSize());
        default: return fail('not-found', 404);
      }
    } catch (e) {
      console.error('[duel]', route, e && e.message);
      return fail(e && e.code || 'duel-unavailable', e && e.status || 503);
    }
  }

  // ------------- coordinator -------------

  ticketKey(uid) { return 'ticket:' + uid; }

  async readTicket(uid) {
    return await this.storage.get(this.ticketKey(uid)) || null;
  }

  async ticketMatch(uid, ticket) {
    const info = await this.matchInfo(ticket.matchId, uid);
    if (info.phase !== 'over' || info.matchId !== ticket.matchId) return info;
    // A terminal in-memory result is not enough: settlement may still be retrying D1.
    const durable = await this.env.DB.prepare(`SELECT m.id FROM duel_matches m
      JOIN duel_results r ON r.match_id = m.id WHERE m.id = ? AND m.status = 'done'`)
      .bind(ticket.matchId).first();
    if (!durable || durable.id !== ticket.matchId) return info;
    const current = await this.readTicket(uid);
    if (!current || current.matchId !== ticket.matchId) {
      throw Object.assign(new Error('ticket-changed'), { code: 'duel-unavailable', status: 503 });
    }
    await this.storage.delete(this.ticketKey(uid));
    return null;
  }

  async find({ uid, name, dex, aliases = [], mode = DUEL.mode, rules = DUEL.rules }) {
    if (!uid) return fail('no-account', 401);
    const now = Date.now();
    let ticket = await this.readTicket(uid);
    if (ticket && ticket.matchId) {
      const match = await this.ticketMatch(uid, ticket);
      if (match) return json({ status: 'found', ...match });
      ticket = null;
    }
    if (ticket && now - ticket.heartbeat <= DUEL.findTtlMs) {
      return json({ status: 'searching', since: ticket.createdAt, ttlMs: DUEL.findTtlMs });
    }
    ticket = { uid, name, dex, aliases, mode, rules, createdAt: now, heartbeat: now, matchId: null };
    const waiting = await this.waiting(now, uid, aliases, mode, rules);
    if (waiting) {
      const match = newMatch({ a: waiting.ticket, b: ticket, dexA: waiting.ticket.dex, dexB: dex, mode, rules, now });
      await this.storage.put(this.ticketKey(waiting.uid), { ...waiting.ticket, matchId: match.id });
      await this.storage.put(this.ticketKey(uid), { ...ticket, matchId: match.id });
      await this.initMatch(match);
      return json({ status: 'found', ...(await this.matchInfo(match.id, uid)) });
    }
    await this.storage.put(this.ticketKey(uid), ticket);
    return json({ status: 'searching', since: now, ttlMs: DUEL.findTtlMs });
  }

  /* Oldest compatible waiting ticket: same mode and rules, another uid, no shared linked alias, not stale. */
  async waiting(now, uid, aliases, mode, rules) {
    const list = await this.storage.list({ prefix: 'ticket:' });
    let best = null;
    for (const [key, t] of list) {
      if (!t || t.matchId || t.uid === uid) continue;
      // An invite host waits for one friend, not for the queue, and may be away for inviteHostTtl (the phone in a
      // messenger); a guest waiting for an invite host is not in the queue either.
      if (t.invite || t.joinCode) { if (now - t.heartbeat > ttlOf(t)) await this.storage.delete(key); continue; }
      if (now - t.heartbeat > DUEL.findTtlMs) { await this.storage.delete(key); continue; }
      if (t.mode !== mode || t.rules !== rules) continue;
      if (overlap(aliases, t.aliases) || overlap(t.aliases, aliases)) continue;
      if (!best || t.createdAt < best.ticket.createdAt) best = { uid: t.uid, ticket: t };
    }
    return best;
  }

  async findStatus({ uid }) {
    if (!uid) return fail('no-account', 401);
    const now = Date.now();
    const ticket = await this.readTicket(uid);
    if (!ticket) return json({ status: 'none' });
    if (ticket.matchId) {
      const match = await this.ticketMatch(uid, ticket);
      return json(match ? { status: 'found', ...match } : { status: 'none' });
    }
    if (now - ticket.heartbeat > ttlOf(ticket)) { await this.storage.delete(this.ticketKey(uid)); return json({ status: 'expired' }); }
    await this.storage.put(this.ticketKey(uid), { ...ticket, heartbeat: now });   // the poll is the search heartbeat
    if (ticket.invite || ticket.joinCode) {
      const paired = await this.completeInvite(ticket.invite || ticket.joinCode, now);
      if (paired === 'expired') { await this.storage.delete(this.ticketKey(uid)); return json({ status: 'expired' }); }
      if (paired) return json({ status: 'found', ...(await this.matchInfo(paired, uid)) });
    }
    return json({ status: 'searching', since: ticket.createdAt, ttlMs: ttlOf(ticket) });
  }

  /* A cancel with no match proves the ticket absent; a ticket that already has a match answers with that match,
     exactly like matchmaking v1 (the pair cannot be undone by the loser of a race). */
  async cancel({ uid }) {
    if (!uid) return fail('no-account', 401);
    const ticket = await this.readTicket(uid);
    if (!ticket) return json({ absent: true });
    if (ticket.matchId) return json({ absent: false, status: 'found', ...(await this.matchInfo(ticket.matchId, uid)) });
    await this.storage.delete(this.ticketKey(uid));
    return json({ absent: true });
  }

  async invite({ uid, name, dex, aliases = [] }) {
    if (!uid) return fail('no-account', 401);
    const now = Date.now();
    let codeValue, guard = 0;
    do { codeValue = code(); guard++; } while (guard < 5 && await this.storage.get('invite:' + codeValue));
    await this.storage.put('invite:' + codeValue, { code: codeValue, uid, name, dex, aliases, createdAt: now, expiresAt: now + DUEL.inviteTtlMs });
    // The host is also a searching ticket: the ordinary status poll reports the pair as soon as somebody joins.
    await this.storage.put(this.ticketKey(uid), { uid, name, dex, aliases, mode: DUEL.mode, rules: DUEL.rules, createdAt: now, heartbeat: now, matchId: null, invite: codeValue });
    return json({ status: 'waiting', code: codeValue, expiresAt: now + DUEL.inviteTtlMs });
  }

  async join({ uid, name, dex, code: codeValue, aliases = [] }) {
    if (!uid) return fail('no-account', 401);
    const now = Date.now();
    const key = 'invite:' + String(codeValue || '').toUpperCase();
    const room = await this.storage.get(key);
    if (!room) return fail('no-code', 404);
    if (now > room.expiresAt) { await this.storage.delete(key); return fail('code-expired', 410); }
    if (room.uid === uid || overlap(aliases, room.aliases)) return fail('self', 409);
    // The host must still be on the page. The invite made a searching ticket that the host's status poll keeps alive:
    // - polled within invitePresentMs (a few polls): the pair is made now;
    // - quiet for up to inviteHostTtl (a phone sending the code from a messenger pauses the page): the guest waits,
    //   and the pair is made at the first poll with both pages present;
    // - no ticket (the page cancelled it on reload or close), paired elsewhere, or quiet longer: the code is gone.
    // A match is never made while the host is away, so an absent host cannot lose the rating by silence (audit A3 F-1).
    const hostTicket = await this.readTicket(room.uid);
    if (!hostTicket || hostTicket.matchId || hostTicket.invite !== room.code || now - hostTicket.heartbeat > DUEL.inviteHostTtlMs) {
      await this.storage.delete(key);
      return fail('code-expired', 410);
    }
    if (room.guest && room.guest.uid !== uid) {
      const other = await this.readTicket(room.guest.uid);
      if (other && !other.matchId && other.joinCode === room.code && now - other.heartbeat <= DUEL.findTtlMs) return fail('code-taken', 409);
    }
    const guest = { uid, name, dex, aliases, mode: DUEL.mode, rules: DUEL.rules, createdAt: now, heartbeat: now, matchId: null, joinCode: room.code };
    await this.storage.put(this.ticketKey(uid), guest);
    await this.storage.put(key, { ...room, guest: { uid, name, dex, aliases } });
    const paired = await this.completeInvite(room.code, now);
    if (paired && paired !== 'expired') return json({ status: 'found', ...(await this.matchInfo(paired, uid)) });
    return json({ status: 'waiting-host', since: now, ttlMs: DUEL.inviteHostTtlMs });
  }

  /* Makes the invite pair when both pages are present (each polled within invitePresentMs). Returns the match id, null while
     one side is away, or 'expired' when the host is gone or the code ran out (the code and the guest's wait end). */
  async completeInvite(codeValue, now) {
    const key = 'invite:' + codeValue;
    const room = await this.storage.get(key);
    if (!room || !room.guest) return room ? null : 'expired';
    const host = await this.readTicket(room.uid), guest = await this.readTicket(room.guest.uid);
    if (now > room.expiresAt || !host || host.matchId || host.invite !== room.code || now - host.heartbeat > DUEL.inviteHostTtlMs) {
      await this.storage.delete(key);
      if (guest && !guest.matchId && guest.joinCode === room.code) await this.storage.delete(this.ticketKey(room.guest.uid));
      return 'expired';
    }
    if (!guest || guest.matchId || guest.joinCode !== room.code || now - guest.heartbeat > DUEL.findTtlMs) {
      await this.storage.put(key, { ...room, guest: null });
      return null;
    }
    // Present means polled within invitePresentMs (a few polls), not within findTtl: a page that left without a pagehide
    // (Telegram WebView) still counts as searching for findTtl, but must not be paired in that window (Primary T2).
    if (now - host.heartbeat > DUEL.invitePresentMs || now - guest.heartbeat > DUEL.invitePresentMs) return null;
    const a = { ...host, heartbeat: now }, b = { ...guest, heartbeat: now };
    const match = newMatch({ a, b, dexA: room.dex, dexB: room.guest.dex, mode: DUEL.mode, rules: DUEL.rules, now });
    await this.storage.delete(key);
    await this.storage.put(this.ticketKey(a.uid), { ...a, matchId: match.id });
    await this.storage.put(this.ticketKey(b.uid), { ...b, matchId: match.id });
    await this.initMatch(match);
    return match.id;
  }

  async queueSize() {
    const list = await this.storage.list({ prefix: 'ticket:' });
    const now = Date.now();
    let waiting = 0;
    for (const [, t] of list) if (t && !t.matchId && now - t.heartbeat <= DUEL.findTtlMs) waiting++;
    return { waiting };
  }

  matchStub(matchId) { return this.env.DUEL_HALLS.get(this.env.DUEL_HALLS.idFromName(matchId)); }

  async initMatch(match) {
    const res = await this.matchStub(match.id).fetch('https://service.invalid/init', { method: 'POST', body: JSON.stringify(match) });
    if (!res.ok) throw Object.assign(new Error('match-init'), { status: 503, code: 'duel-unavailable' });
  }

  async matchInfo(matchId, uid) {
    const res = await this.matchStub(matchId).fetch('https://service.invalid/state', { method: 'POST', body: JSON.stringify({ uid }) });
    if (!res.ok) throw Object.assign(new Error('match-state'), { status: 503, code: 'duel-unavailable' });
    const v = await res.json();
    return {
      matchId: v.matchId, seed: v.seed, region: v.region, rules: v.rules, startAt: v.startAt,
      side: v.side, opponent: { name: v.opponent.name, dex: v.opponent.dex }, serverNow: v.serverNow,
      phase: v.phase
    };
  }

  // ------------- one match -------------

  async load() { return await this.storage.get('match') || null; }

  async init(match) {
    if (!match || !match.id) return fail('bad-match');
    const existing = await this.load();
    if (existing) return json({ ok: true, matchId: existing.id });
    await this.storage.put('match', match);
    if (this.env.DB) { try { await createMatchRow(this.env.DB, match); } catch (e) { await this.storage.put('outageAt', Date.now()); } }
    await this.schedule(match, Date.now());
    return json({ ok: true, matchId: match.id });
  }

  async snapshot({ uid, snapshot, resume = false }) {
    const match = await this.load();
    if (!match) return fail('no-match', 404);
    const side = match.a.uid === uid ? 'a' : match.b.uid === uid ? 'b' : null;
    if (!side) return fail('not-player', 403);
    if (match.result) return json(view(match, side, Date.now()));
    const now = Date.now();
    // A reload admission may never revive a timed-out or deliberately ended side. Older tabs omit this flag.
    if (resume && sideState(match, side, now).state !== 'playing') { await this.settle(match, now); return fail('resume-expired', 409); }
    // F4: the same holds for an ordinary snapshot. A side that was silent past the return window is out for good; only the
    // honest client sets `resume`, so the server may not rely on that flag. Dead and finished sides are not refused here:
    // a repeated final snapshot is still answered below. A settled match is answered from the stored result above.
    if (sideState(match, side, now).state === 'out') {
      await this.settle(match, now);
      return match.result ? json(view(match, side, now)) : fail('snapshot-expired', 409);
    }
    const checked = validateSnapshot(snapshot, { previous: match.snaps[side], elapsedMs: now - match.startAt, nowMs: now });
    if (!checked.ok) return json({ error: 'snapshot', reasons: checked.reasons }, 400);
    // The first accepted alive:false is the exit moment, and it is final: every later snapshot from this side is
    // ignored before it can add flags, counters or a new time, so a dead snapshot cannot move the result (audit
    // DS21-1). A snapshot with a larger time is already refused by the validator (`death-shift`); this guard covers the
    // accepted repeats and any state written by an older object.
    if (match.deaths && match.deaths[side] != null) return json(view(match, side, now));
    if (checked.flags.length) {
      const flags = new Set([...(match.flags[side] || []), ...checked.flags]);
      match.flags[side] = [...flags];
    }
    if (checked.value.alive === false) match.deaths = { ...(match.deaths || {}), [side]: checked.value.time };
    match.snaps[side] = { ...checked.value, recvAt: now };
    await this.settle(match, now);
    return json(view(match, side, now));
  }

  async stateView({ uid }) {
    const match = await this.load();
    if (!match) return fail('no-match', 404);
    const side = match.a.uid === uid ? 'a' : match.b.uid === uid ? 'b' : null;
    if (!side) return fail('not-player', 403);
    const now = Date.now();
    await this.settle(match, now);
    return json(view(match, side, now));
  }

  /* The result is computed once and stored on the object BEFORE the D1 write (audit DS18-5). A failed write therefore
     only retries the write of the same result, never a new computation on fresher snapshots. When the write turns out to
     be a duplicate (the first batch committed but its answer was lost), the stored D1 row is the truth: the object takes
     its outcome/reason/points/times from there and shows no new rating delta (audit DS18-P1). */
  async settle(match, now) {
    if (match.result && match.persisted) return;
    let result = match.result || resolveMatch(match, now);
    if (!result) { await this.storage.put('match', match); await this.schedule(match, now); return; }
    if (!match.result) {
      match.result = result;
      match.settledAt = now;
      match.persisted = false;
      await this.storage.put('match', match);
    }
    result = match.result;
    try {
      const out = await finishMatch(this.env.DB, { match, result, endedAt: match.settledAt || now, seasons: await seasonsActive(this.env, this.env.DB) });
      if (out.duplicate) {
        if (!out.canonical) throw Object.assign(new Error('duel-canonical'), { code: 'duel-unavailable' });
        match.result = { ...out.canonical, rating: null };
      } else if (out.ratings) {
        match.result = { ...result, rating: out.ratings };
      }
      match.persisted = true;
      await this.storage.put('match', match);
      await this.storage.put('finished', { duplicate: out.duplicate, at: now });
      await this.storage.deleteAlarm();
    } catch (e) {
      // D1 refused the write: the result stays stored, only the write is retried by the next alarm or request.
      match.persisted = false;
      await this.storage.put('match', match);
      await this.storage.put('outageAt', now);
      await this.storage.setAlarm(now + 30000);
    }
  }

  async schedule(match, now) {
    // A settled match still needs its write retried; the alarm at 30 s does exactly that through settle().
    if (match.result) {
      if (!match.persisted) await this.storage.setAlarm(now + 30000);
      return;
    }
    const times = [(match.startAt || now) + HARD_MS, (match.startAt || now) + RETURN_MS + 100];
    for (const side of ['a', 'b']) {
      const s = match.snaps[side];
      if (s && s.alive !== false && s.time < DUEL.settleAtS) times.push(s.recvAt + RETURN_MS + 100);
    }
    const next = Math.min(...times.filter(t => t > now));
    await this.storage.setAlarm(Number.isFinite(next) ? next : now + 1000);
  }

  async alarm() {
    this.op = this.op.then(async () => {
      const match = await this.load();
      if (!match) return;
      const now = Date.now();
      await this.settle(match, now);
      if (!match.result) await this.schedule(match, now);
    });
    return this.op;
  }
}

export { QUEUE_NAME };
