import { reply, bad, validId, randomId, codeHash, partner, ROOM_MS, GUEST_MS, HOST_MS, PROTOCOL, MM_TTL_MS, MM_EXPAND_MS } from './common.js';
import { COOP_CONFIG, validRunSettings } from '../../server/coop-config.js';
import { agreeRunVersion } from '../../server/coop-passives.js';

/* The find budget is a second counter next to the shared permit rule, so a status poll cannot spend the allowance that
   config/lobby need. Both figures mirror permit; the search budget itself is the owner's D6 decision, so this object is
   the one place to change them. */
const FIND_RATE = Object.freeze({ max: 60, windowMs: 60000 });
// Match the native host-away window without cancelling a run that can still finish over a direct link.
const RUN_HOST_AWAY_MS = 120000;
/* T025 co-op A1 (spec ops/specs/SPEC-COOP-WORLD-AUTHORITY-A1-DRAFT-20261123.md, server flag COOP_A1_HANDOFF, default OFF).
   The flag only decides whether a NEW ordinary run is committed as an A1 run; a run that already carries run.a1 keeps its
   handler after a rollback. Every member must have declared the protocol on its latest socket connect. */
export const A1_VERSION = 'coop-a1/1';
// A finish claimed by the leader blocks a handover for this long; a claim whose board write never came lets it go again.
const A1_CLOSING_MS = 300000;
// Open-room pages (security review 1.44 F10): the scan resumes after a raw storage key, which can belong to a private
// room. The key leaves the Directory only sealed with AES-GCM under a key that never leaves this object's storage, so
// a page boundary does not reveal a private room ID. Only a sealed cursor is accepted: a raw 'room:<hex>' input would
// let a caller forge keys and binary-search the 100th-from-end room ID from whether `next` is null (Review A P3-1).
// An old tab holding a raw cursor sees a 400 cursor error; the player restarts the list with Find rooms (js/ui/coop-v1.js).
// The key is created only when a cursor is sealed, never while opening one, and the alarm keep-alive ignores
// 'meta:' keys, so a forged cursor cannot keep an idle Directory awake (Review A P3-2). The lone key is retired on sweep.
const RAW_CURSOR = /^room:[a-f0-9]{32}$/, SEALED_CURSOR = /^c1\.[A-Za-z0-9_-]{40,200}$/;
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

/* The directory is the single authority for admission across rooms. It never calls a room DO.
   Matchmaking v1 keeps its queue here instead of in a second object: this class already owns rooms, account leases and
   admission, so a match can create a room and take the leases in one transaction; a separate class would have needed a
   wrangler class migration plus a cross-object reservation. Ticket keys are `ticket:<uid>`, never `queue:` -- that prefix
   belongs to the room object's offline signals (room.js). */
export class CoopDirectory {
  constructor(ctx, env) { this.ctx = ctx; this.db = ctx.storage; this.chain = null; this.hostResume = env?.COOP_HOST_RESUME === 'true'; this.a1 = env?.COOP_A1_HANDOFF === 'true'; }
  async cursorKey(create = false) {
    let raw = await this.db.get('meta:cursor-key');
    if (!raw && !create) return null;
    if (!raw) { raw = crypto.getRandomValues(new Uint8Array(32)); await this.db.put('meta:cursor-key', raw); }
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  async sealCursor(key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.cursorKey(true), new TextEncoder().encode(key)));
    const out = new Uint8Array(12 + sealed.length); out.set(iv); out.set(sealed, 12);
    return 'c1.' + b64url(out);
  }
  async openCursor(cursor) {
    if (typeof cursor !== 'string' || !SEALED_CURSOR.test(cursor)) bad('cursor');
    const sealing = await this.cursorKey();
    if (!sealing) bad('cursor');
    let key = null;
    try {
      const bytes = unb64url(cursor.slice(3));
      key = new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, sealing, bytes.slice(12)));
    } catch { bad('cursor'); }
    if (!RAW_CURSOR.test(key)) bad('cursor');
    return key;
  }
  /* Every action of this object runs after the previous one. A real Durable Object already serializes its requests
     (blockConcurrencyWhile + the input gate), but the in-process stand replaces that with `fn => fn()`, and a queue that
     pairs players must not depend on which stand it runs on. Chaining only adds serialization: it can never run two
     matches at once, so no uid can land in two rooms and no room can pass its capacity. */
  serialized(run) {
    const result = (this.chain || Promise.resolve()).then(run);
    this.chain = result.then(() => {}, () => {});
    return result;
  }
  fetch(request) { return this.serialized(() => this.run(request)); }
  async run(request) {
    const b = await request.json(), action = new URL(request.url).pathname.slice(1);
    return this.ctx.blockConcurrencyWhile(async () => {
      return this.ctx.storage.transaction(async transaction => {
      this.db = transaction;
      try {
        const now = Date.now();
        if (action === 'sweep') { await this.sweep(now); return reply(200, { ok: true }); }
        if (action === 'permit') {
          const key = 'rate:' + b.uid, rate = await this.db.get(key) || { at: now, n: 0 };
          if (now - rate.at >= 60000) { rate.at = now; rate.n = 0; }
          if (++rate.n > 60) return reply(429, { error: 'rate-limit' });
          await this.db.put(key, rate); await this.schedule(now); return reply(200, { ok: true });
        }
        /* find*: its own counter (FIND_RATE), deliberately not the permit key, and the same error code as permit. */
        if (action === 'find-rate') {
          const key = 'rate:find:' + b.uid, rate = await this.db.get(key) || { at: now, n: 0 };
          if (now - rate.at >= FIND_RATE.windowMs) { rate.at = now; rate.n = 0; }
          if (++rate.n > FIND_RATE.max) return reply(429, { error: 'rate-limit' });
          await this.db.put(key, rate); await this.schedule(now); return reply(200, { ok: true });
        }
        if (action === 'create') {
          await this.freeAccount(b.uid, now, b.aliases);
          const id = randomId(), code = randomId().slice(0, 12).toUpperCase();
          if (!validRunSettings(b)) bad('settings');
          const room = { id, host: b.uid, v: b.v, p: PROTOCOL, createdAt: now, expiresAt: now + ROOM_MS,
            codeHash: await codeHash(code), invites: [], m: [], capacity: b.phoneHost === true ? 3 : 4,
            public: false, phase: 'lobby', mode: 'normal', region: b.region || 'kanto', difficulty: 'normal', revision: 1, run: null };
          await this.add(room, b, now); await this.save(room); await this.db.put('code:' + room.codeHash, id); await this.schedule(now);
          return reply(201, { ...this.public(room), code });
        }
        if (action === 'lookup') {
          if (typeof b.code !== 'string' || !/^[A-F0-9]{12}$/.test(b.code)) bad('invitation-required', 403);
          const id = await this.db.get('code:' + await codeHash(b.code));
          const room = id && await this.db.get('room:' + id);
          if (!room || room.expiresAt <= now) { if (room) await this.removeRoom(room); bad('invitation-required', 403); }
          return reply(200, { room: id });
        }
        if (action === 'open-rooms') {
          const after = b.cursor == null ? null : await this.openCursor(b.cursor);
          const rows = await this.db.list({ prefix: 'room:', limit: 100, ...(after ? { startAfter: after } : {}) });
          const rooms = [];
          for (const stored of rows.values()) {
            const r = await this.expireMembers(stored, now);
            if (r && r.public === true && r.phase === 'lobby' && r.v === b.v && r.p === b.p && r.m.length < (r.capacity || 4)) {
              rooms.push({ room: r.id, hostName: r.m.find(m => m.uid === r.host)?.name || '',
                mode: r.mode, region: r.region, difficulty: r.difficulty, count: r.m.length, capacity: r.capacity || 4, revision: r.revision });
            }
          }
          return reply(200, { rooms, next: rows.size === 100 ? await this.sealCursor([...rows.keys()].at(-1)) : null });
        }
        /* Search (MM1 contract + matchmaking v1): one ticket per uid under 'ticket:<uid>'. The answer is idempotent -- a
           repeat find returns the same ticket, and a ticket that already owns a room returns that room instead of making
           a second one. The client sends the search mode only; `advanced` is the server's own verdict (server/coop-metric)
           and a body field is never trusted, so entering the advanced queue without the metric is refused here too. */
        if (action === 'find') {
          const mode = b.mode === undefined || b.mode === null ? 'normal' : b.mode;
          if (mode !== 'normal' && mode !== 'advanced') bad('settings');
          const region = b.region ?? 'kanto', difficulty = b.difficulty ?? 'normal';
          if (!validRunSettings({ mode: 'normal', region, difficulty })) bad('settings');
          if (mode === 'advanced' && b.advanced !== true) bad('not-advanced', 409);
          const key = 'ticket:' + b.uid;
          const existing = await this.db.get(key);
          if (existing) {
            await this.settle(existing, now);
            await this.match(now);
            const current = await this.db.get(key);
            if (current) return reply(200, { search: await this.ticketView(current) });
            // The heartbeat window dropped a stale ticket: the click must start a fresh search, never answer idle.
          }
          await this.freeAccount(b.uid, now, b.aliases);
          // Arrival order is a queue counter, not a clock: two finds in the same millisecond must still have a first one.
          const seq = (Number(await this.db.get('mm:seq')) || 0) + 1;
          await this.db.put('mm:seq', seq);
          const created = { id: randomId(), state: 'searching', scope: 'region', v: b.v, p: PROTOCOL, mode, region,
            difficulty, capacity: b.phoneHost === true ? 3 : 4, phoneHost: b.phoneHost === true, seq,
            uid: b.uid, name: b.name, aliases: b.aliases || [b.uid], ...partner(b),
            startedAt: now, seenAt: now, room: null, role: null };
          await this.db.put(key, created);
          // Pairing is decided by this one pass, inside the same transaction that wrote the ticket.
          await this.match(now);
          await this.schedule(now);
          const ticket = await this.db.get(key);
          return reply(200, { search: ticket ? await this.ticketView(ticket) : this.idleView() });
        }
        /* find/status is also the ticket heartbeat (seenAt) and the moment a waiting ticket settles: the search timer
           opens a room (D7), the region scope widens (D2) and a dropped tab leaves the queue. */
        if (action === 'find-status') {
          const key = 'ticket:' + b.uid, ticket = await this.db.get(key);
          if (!ticket) return reply(200, { search: this.idleView() });
          const settled = await this.settle(ticket, now);
          if (!settled) return reply(200, { search: this.idleView() });
          settled.seenAt = now; await this.db.put(key, settled);
          await this.match(now);
          await this.schedule(now);
          const current = await this.db.get(key);
          return reply(200, { search: current ? await this.ticketView(current) : this.idleView() });
        }
        /* Cancelling is idempotent: with no ticket the answer is the same, so it never depends on a race with expiry.
           Deleting the ticket is not the same as "this account owns no room": the search timer can have opened one and
           its answer may never have arrived. The answer therefore also carries this caller's own live room (own role and
           settings, never a partner token), so the client can rejoin it instead of creating a second one. The field is
           absent when no live lease resolves, and absence is only stated after the existing rules were applied. */
        if (action === 'find-cancel') {
          await this.db.delete('ticket:' + b.uid);
          const truth = await this.cancelTruth(b.uid, now);
          return reply(200, Object.assign({ ok: true }, truth));
        }
        if (!validId(b.room)) bad('no-room', 404);
        let room = await this.db.get('room:' + b.room);
        if (!room || room.expiresAt <= now) { if (room) await this.removeRoom(room); bad('no-room', 404); }
        room = await this.expireMembers(room, now);
        if (!room) bad('no-room', 404);
        // A1: internal action of the room object (no client reaches the directory); it is not a member action.
        if (action === 'a1-handoff') return reply(200, await this.a1Handoff(room, b, now));
        if (action === 'a1-finish') return reply(200, await this.a1Finish(room, b, now));
        if (action === 'a1-release') return reply(200, await this.a1Release(room, b));
        if (action === 'a1-stop') return reply(200, await this.a1Stop(room, b));
        if (action === 'a1-enc') return reply(200, await this.a1Enc(room, b, now));
        let member = room.m.find(m => m.uid === b.uid);
        if ((action === 'join' || action === 'quick-join') && member?.released === true) member = null;
        if (action === 'join' || action === 'quick-join') {
          if (b.v !== room.v || b.p !== room.p) bad('version', 409);
          if (!member) {
            if (room.phase !== 'lobby') bad('run-in-progress', 409);
            if (action === 'quick-join') { if (room.public !== true) bad('not-public', 403); }
            else if (!room.invites.includes(b.uid) && (!b.code || await codeHash(b.code) !== room.codeHash)) bad('invitation-required', 403);
            await this.freeAccount(b.uid, now, b.aliases);
            room.m = room.m.filter(m => m.uid !== b.uid || m.released !== true);
            if (room.m.length >= (room.capacity || 4)) bad('full', 409);
            await this.add(room, b, now); room.invites = room.invites.filter(u => u !== b.uid);
            this.changed(room);
          } else {
            member.name = b.name;
            if ((room.phase || 'lobby') === 'lobby' && b.dex !== undefined) {
              const next = partner(b);
              if (member.dex !== next.dex || member.shiny !== next.shiny) { Object.assign(member, next); this.changed(room); }
            }
          }
          await this.save(room); await this.schedule(now); return reply(200, this.public(room));
        }
        if (action === 'state') return reply(200, { ...this.public(room), m: this.members(room) });
        // A released seat keeps its immutable reward fence, but owns no socket or room actions.
        if (action === 'leave' && member?.leaseReleased === true && (!b.token || member.token === b.token)) return reply(200, { ok: true });
        if (action === 'leave' && member?.released === true && (!b.token || member.token === b.token)) return reply(200, { ok: true });
        if (!member || member.released === true || (b.token && member.token !== b.token)) bad('not-member', 403);
        if (action === 'lobby') {
          if (b.v !== undefined && b.v !== room.v) bad('version', 409);
          if (room.phase !== 'lobby') bad('run-in-progress', 409);
          if (b.revision !== room.revision) bad('lobby-stale', 409);
          if (b.public !== undefined || b.mode !== undefined || b.region !== undefined || b.difficulty !== undefined) {
            if (room.host !== b.uid) bad('host-only', 403);
            if (b.public !== undefined && typeof b.public !== 'boolean') bad('public');
            const settings = { mode: b.mode ?? room.mode, region: b.region ?? room.region, difficulty: b.difficulty ?? room.difficulty };
            if (!validRunSettings(settings)) bad('settings');
            Object.assign(room, settings); if (b.public !== undefined) room.public = b.public;
            this.changed(room);
          }
          if (b.ready !== undefined) {
            if (typeof b.ready !== 'boolean') bad('ready');
            member.ready = b.ready;
          }
          await this.save(room); return reply(200, this.public(room));
        }
        if (action === 'abandon-prepare') {
          if (typeof b.key !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(b.key)) bad('start-key');
          if (room.host !== b.uid) bad('host-only', 403);
          if (room.run && (room.run.key !== b.key || room.phase !== 'prepared' || room.run.startedAt !== undefined)) bad('run-mismatch', 409);
          room.run = null; room.phase = 'lobby'; room.m = room.m.filter(m => m.released !== true);
          // Advancing the lobby revision also fences a prepare request still in flight at pagehide.
          this.changed(room); await this.save(room); return reply(200, this.public(room));
        }
        if (action === 'prepare-run') {
          if (typeof b.key !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(b.key)) bad('start-key');
          if (room.host !== b.uid) bad('host-only', 403);
          // Review A H2 / R2: a run keeps one Mega admission version, fixed by its FIRST operation; every later caller of the
          // same run must agree, so coop-mega/1 and coop-mega/2 can never mix inside a run.
          if (room.run) {
            if (room.run.key !== b.key) bad('run-in-progress', 409);
            if (!agreeRunVersion(room.run.mv ?? 'coop-mega/1', b.mv).ok) bad('run-version-mismatch', 409);
            return reply(200, this.public(room));
          }
          // An OFF worker can retry an existing v2 prepare, but cannot create one if it ended during the request.
          if (b.existingOnly === true) bad('mega-schema');
          if (b.revision !== room.revision || b.configVersion !== COOP_CONFIG.version) bad('lobby-stale', 409);
          if (room.m.length < 2 || room.m.some(m => !m.ready || m.until !== null)) bad('not-ready', 409);
          room.run = { id: randomId(), key: b.key, preparedAt: now, revision: room.revision,
            configVersion: COOP_CONFIG.version, roster: room.m.map(m => m.uid).sort() };
          // An absent field identifies the released v1 run and preserves its stored and public shape.
          if (b.mv === 'coop-mega/2') room.run.mv = b.mv;
          room.phase = 'prepared'; await this.save(room); return reply(200, this.public(room));
        }
        if (['commit-run', 'finish-run', 'cancel-run'].includes(action)) {
          if (room.host !== b.uid || room.run?.id !== b.runId) bad('run-mismatch', 409);
          if (!agreeRunVersion(room.run.mv ?? 'coop-mega/1', b.mv).ok) bad('run-version-mismatch', 409);
          if (action === 'commit-run') {
            if (!Number.isSafeInteger(b.startedAt) || b.startedAt < room.run.preparedAt) bad('start-time', 409);
            const firstCommit = room.run.startedAt == null;
            if (room.run.startedAt != null && room.run.startedAt !== b.startedAt) bad('run-mismatch', 409);
            room.run.startedAt = b.startedAt; room.phase = 'playing';
            // 1.42f: a committed run may be resumed by its host after a same-tab reload (server flag, default off; Mega runs are excluded by the client).
            if (this.hostResume) room.run.resumable = true;
            // A1 is fixed at the start: an ordinary run (no Mega binding) whose whole roster speaks coop-a1/1.
            // A retried commit never rewrites the A1 record: the leader generation only grows.
            // Only the first commit decides: a retry never turns a legacy run into an A1 run (the flag may have been turned on since).
            if (this.a1 && firstCommit && !room.run.a1 && /^ord-/.test(room.run.key) && room.run.roster.every(u => room.m.find(m => m.uid === u)?.a1 === A1_VERSION)) {
              room.run.a1 = { v: A1_VERSION, gen: 1, leaders: [room.host], left: [], stopped: false };
            }
          } else {
            if (action === 'cancel-run' && room.phase !== 'prepared') bad('run-in-progress', 409);
            room.run = null; room.phase = 'lobby'; room.m = room.m.filter(m => m.released !== true); this.changed(room);
          }
          await this.save(room); return reply(200, this.public(room));
        }
        if (action === 'release-idle-lease') {
          // Only release this caller's account mapping. Preserve immutable run/roster/reward fences.
          if (room.run?.id !== b.runId || room.revision !== b.revision || !this.inRun(room)) bad('run-mismatch', 409);
          if (!room.m.length || room.m.some(m => m.until === null || !Number.isFinite(m.until) || m.until + RUN_HOST_AWAY_MS > now)) bad('room-in-run', 409);
          await this.release(member); member.leaseReleased = true;
          await this.save(room); return reply(200, { ok: true, leaseReleased: true });
        }
        if (action === 'connect') {
          if (member.leaseReleased === true) bad('not-member', 403);
          if (b.v !== room.v || b.p !== room.p) bad('version', 409);
          member.epoch++; member.until = now + (b.uid === room.host ? HOST_MS : GUEST_MS); member.name = b.name;
          // A1 capability of this member's newest socket; absent for an older client, so the stored shape is unchanged.
          if (b.a1 === A1_VERSION) member.a1 = A1_VERSION; else delete member.a1;
          await this.save(room); return reply(200, { ...this.public(room), self: member });
        }
        if (b.epoch !== undefined && b.epoch !== member.epoch) bad('stale-socket', 403);
        if (action === 'check') return reply(200, { ...this.public(room), self: member, epochs: room.m.map(({ uid, epoch }) => ({ uid, epoch })) });
        if (action === 'invite') {
          if (room.host !== b.uid) bad('host-only', 403);
          if (!room.invites.includes(b.to)) { if (room.invites.length >= 100) bad('invite-limit', 429); room.invites.push(b.to); }
        } else if (action === 'online') member.until = null;
        else if (action === 'offline') member.until = Math.min(member.until ?? Infinity, now + (b.uid === room.host ? HOST_MS : GUEST_MS));
        else if (action === 'info') {
          if (room.phase !== 'lobby') bad('run-in-progress', 409);
          Object.assign(member, partner(b)); this.changed(room);
        }
        else if (action === 'leave') {
          // Stale pages must not change the roster or revision fenced by an unfinished run's reward journal.
          if (this.inRun(room) || room.phase === 'prepared') {
            if (b.uid === room.host || !this.hostAbsent(room, now)) bad('room-in-run', 409);
            // Release only this guest's account lease; keep roster, tokens, epochs and revision for a late finish.
            member.released = true; await this.release(member); await this.save(room);
            return reply(200, { ok: true });
          }
          if (b.uid === room.host) { await this.removeRoom(room); return reply(200, { ok: true, closed: true }); }
          room.m = room.m.filter(m => m.uid !== b.uid); await this.release(member);
          this.changed(room);
        } else bad('action');
        await this.save(room); await this.schedule(now); return reply(200, { ok: true });
      // Additive refusal fields (the caller's own room) travel with the code; other refusals keep their shape.
      } catch (e) { if (!e.status) throw e; const { room } = e; return reply(e.status, { error: e.code, ...(room ? { room } : {}) }); }
      finally { this.db = this.ctx.storage; }
      }).catch(() => reply(503, { error: 'room-unavailable' }));
    });
  }
  /* A1 leadership move, decided here so admission, roster and leader stay one transaction. Called by the room object:
     - reason 'leave': the current leader (or a member) said it leaves the run; a member is only recorded as gone;
     - reason 'absent': the leader's socket slot ran out (the existing HOST_MS window after its socket closed).
     The next leader is the first seat of the original roster that is online and did not leave. Without a usable world
     snapshot the run is stopped: no new leader, no new world, no fabricated finish (the earned-progress paths stay). */
  async a1Handoff(room, b, now) {
    const run = room.run, a1 = run && run.a1;
    if (room.phase !== 'playing' || !a1 || a1.v !== A1_VERSION || run.id !== b.runId) return { changed: false };
    const leader = room.m.find(m => m.uid === room.host);
    if (b.reason === 'leave') {
      if (typeof b.uid !== 'string' || !run.roster.includes(b.uid)) return { changed: false };
      if (!a1.left.includes(b.uid)) a1.left.push(b.uid);
      if (b.uid !== room.host) { await this.save(room); return { changed: true, left: b.uid }; }
    } else if (b.reason !== 'absent' || !leader || !(a1.left.includes(room.host) || (leader.until !== null && leader.until <= now))) return { changed: false };
    if (a1.stopped) return { changed: false, stopped: true };
    // The leader marked a Rift arena or Judgment before it began: the world cannot be carried, the run stops (even if the
    // leader crashed before writing a world that says so).
    if (a1.enc && a1.enc.entered) { a1.stopped = true; a1.stopReason = 'encounter'; a1.stoppedBy = room.host; await this.save(room); return { changed: true, stopped: true }; }
    // A mark whose fight was never confirmed as begun (the leader did not get the answer, or left before it began) is not an encounter.
    if (a1.enc) delete a1.enc;
    // The leader claimed the finish: the run is ending under this generation and no other member takes it over.
    if (a1.closing && now - a1.closing.at < A1_CLOSING_MS) { if (b.reason === 'leave') await this.save(room); return { changed: false, closing: true }; }
    if (b.snapshot !== true) { a1.stopped = true; await this.save(room); return { changed: true, stopped: true }; }
    // A former leader (any generation) comes back only as a member: it is never elected again for this run.
    const eligible = m => m.uid !== room.host && run.roster.includes(m.uid) && !a1.left.includes(m.uid) && !a1.leaders.includes(m.uid) &&
      m.released !== true && m.leaseReleased !== true;
    const next = room.m.find(m => eligible(m) && m.until === null);
    if (!next) {
      // Nobody can ever carry the world: the run stops. Someone who can is only offline: an absence keeps waiting.
      if (!room.m.some(eligible)) { a1.stopped = true; await this.save(room); return { changed: true, stopped: true }; }
      await this.save(room); return { changed: b.reason === 'leave', waiting: true };
    }
    room.host = next.uid; a1.gen++; a1.leaders.push(next.uid); delete a1.closing;
    // The leader slot keeps the leader deadline from now on; the former leader keeps its seat as a member.
    next.until = null;
    await this.save(room);
    return { changed: true, host: next.uid, gen: a1.gen };
  }
  /* A1 finish fence: the board records an A1 run only for the leader of the generation it read, and that claim blocks a
     handover while the record is written. A stopped run, another leader or an older generation is refused. */
  async a1Finish(room, b, now) {
    const run = room.run, a1 = run && run.a1;
    if (room.phase !== 'playing' || !a1 || run.id !== b.runId) bad('run-mismatch', 409);
    if (a1.stopped) bad('run-stopped', 409);
    if (room.host !== b.uid || a1.gen !== b.gen) bad('run-moved', 409);
    if (typeof b.token !== 'string' || !/^[a-f0-9]{32}$/.test(b.token) || typeof b.attempt !== 'string' || !/^[a-f0-9]{32}$/.test(b.attempt)) bad('finish-schema');
    // One lease, one board attempt: while another attempt holds it (inside its 300 s), a second attempt of this or any
    // finish waits; the holder releases it only when its own write definitively failed.
    if (a1.closing && now - a1.closing.at < A1_CLOSING_MS && a1.closing.attempt !== b.attempt) bad('finish-busy', 409);
    a1.closing = { uid: b.uid, gen: a1.gen, at: now, token: b.token, attempt: b.attempt };
    await this.save(room);
    return { ok: true, gen: a1.gen, at: now, until: now + A1_CLOSING_MS };
  }
  // The board write of a claimed finish did not land: the claim is released so a handover can happen again.
  async a1Release(room, b) {
    const a1 = room.run && room.run.a1;
    if (a1 && a1.closing && room.run.id === b.runId && a1.closing.uid === b.uid && a1.closing.gen === b.gen && a1.closing.token === b.token && a1.closing.attempt === b.attempt) {
      delete a1.closing; await this.save(room); return { ok: true, released: true };
    }
    return { ok: true, released: false };
  }
  /* A1 stop recorded by the leader before it leaves: a takeover inside a Rift arena or Judgment (the world cannot carry
     them). The run is stopped for every member and no election resumes it; the earned progress stays with each member. */
  /* The leader marks a Rift arena or Judgment before it starts and clears the mark when it ends. Current leader and
     generation only. A handover while the mark is set stops the run. */
  async a1Enc(room, b, now) {
    const run = room.run, a1 = run && run.a1;
    if (room.phase !== 'playing' || !a1 || run.id !== b.runId) bad('run-mismatch', 409);
    if (a1.stopped) return { ok: true, stopped: true };
    if (room.host !== b.uid || a1.gen !== b.gen) bad('run-moved', 409);
    if (typeof b.attempt !== 'string' || !/^[\w.-]{1,40}$/.test(b.attempt) || ![0, 1, 2].includes(b.on)) bad('enc-schema');
    // Each mark attempt has its own id. on:1 asks to enter, on:2 confirms the fight began, on:0 clears; a confirmation or
    // a clear of another (older) attempt changes nothing.
    if (b.on === 1) a1.enc = { gen: a1.gen, at: now, attempt: b.attempt, entered: false };
    else if (a1.enc && a1.enc.attempt === b.attempt) { if (b.on === 2) a1.enc.entered = true; else delete a1.enc; }
    await this.save(room);
    return { ok: true, enc: !!a1.enc, entered: !!a1.enc?.entered, current: a1.enc?.attempt === b.attempt };
  }
  async a1Stop(room, b) {
    const run = room.run, a1 = run && run.a1;
    if (room.phase !== 'playing' || !a1 || run.id !== b.runId) bad('run-mismatch', 409);
    if (a1.stopped) return { ok: true, stopped: true };
    if (room.host !== b.uid || !['encounter'].includes(b.why)) bad('run-moved', 409);
    a1.stopped = true; a1.stopReason = b.why; a1.stoppedBy = b.uid;
    await this.save(room);
    return { ok: true, stopped: true };
  }
  public(room) { return { room: room.id, host: room.host, v: room.v, p: room.p, expiresAt: room.expiresAt,
    capacity: room.capacity || 4, public: room.public === true, phase: room.phase || 'lobby', mode: room.mode || 'normal',
    region: room.region || 'kanto', difficulty: room.difficulty || 'normal', revision: room.revision || 1,
    run: room.run || null, hostAbsent: this.inRun(room) && this.hostAbsent(room, Date.now()), m: this.members(room).map(({ uid, name, dex, shiny, until, ready }) => ({ uid, name, dex, shiny, on: until === null, ready: ready === true })) }; }
  changed(room) { room.revision = (room.revision || 1) + 1; for (const m of room.m) m.ready = false; }
  /* Every search view is a whitelist like public(): the uid, the stored build, the heartbeat, the account aliases and
     the room code hash never leave the directory. `room.token` is the caller's own membership token (the client needs it
     to connect to the room it was given) and never a partner's. */
  async ticketView(ticket) {
    const view = { id: ticket.id, state: ticket.tail === true ? 'none' : ticket.state, mode: ticket.mode, region: ticket.region,
      difficulty: ticket.difficulty, capacity: ticket.capacity, startedAt: ticket.startedAt,
      // The search deadline is the D6 timer; `null` meant "no decision yet" only while D6 was open.
      expiresAt: ticket.startedAt + MM_TTL_MS, scope: ticket.scope, waiting: await this.waiting(ticket),
      room: null, role: null, reservation: null };
    if (ticket.state === 'found' && ticket.room) {
      const room = await this.db.get('room:' + ticket.room);
      const member = room && room.m.find(m => m.uid === ticket.uid);
      if (member) view.room = { id: room.id, token: member.token, revision: room.revision, role: ticket.role };
      if (member) view.role = ticket.role;
    }
    return view;
  }
  idleView() { return { id: null, state: 'idle', mode: null, region: null, difficulty: null, capacity: null,
    startedAt: null, expiresAt: null, scope: null, waiting: null, room: null, role: null, reservation: null }; }
  /* D4: only a number, never a list of accounts. It counts the tickets still searching in this ticket's queue (the queue
     is build + protocol + search mode + difficulty + capacity, so a phone host's three seats are their own queue), own
     ticket included -- "searching now: N" is the number of people looking right now. */
  async waiting(ticket) {
    const key = t => [t.v, t.p, t.mode, t.difficulty, t.capacity].join(':');
    const rows = await this.db.list({ prefix: 'ticket:' });
    let n = 0;
    for (const other of rows.values()) if (other.state === 'searching' && key(other) === key(ticket)) n++;
    return n;
  }
  /* A ticket settles whenever anything touches it, so no timer of its own is needed:
     - no poll for MM_TTL_MS: the tab is gone (a search has no socket, the poll is the heartbeat) -- the ticket is dropped;
     - the room it was given is gone (the host never connected, or the host left): back to searching;
     - the search timer ran out: its own open room (D7), the player is the host in it;
     - MM_EXPAND_MS passed in the own region: from now on every region is acceptable (D2). */
  async settle(ticket, now) {
    if (!ticket) return null;
    if (now - ticket.seenAt >= MM_TTL_MS) { await this.db.delete('ticket:' + ticket.uid); return null; }
    if (ticket.state === 'found') {
      const room = ticket.room ? await this.db.get('room:' + ticket.room) : null;
      if (room && room.expiresAt > now && room.m.some(m => m.uid === ticket.uid)) return ticket;
      ticket.state = 'searching'; ticket.room = null; ticket.role = null; ticket.tail = false;
      ticket.startedAt = now; ticket.seenAt = now;
      await this.db.put('ticket:' + ticket.uid, ticket);
      return ticket;
    }
    // A queued player who opened or joined a room by hand is not waiting any more.
    if (await this.inRoom(ticket, now)) { await this.db.delete('ticket:' + ticket.uid); return null; }
    if (now - ticket.startedAt >= MM_TTL_MS) return this.openRoomFor(ticket, now);
    if (ticket.scope === 'region' && now - ticket.startedAt >= MM_EXPAND_MS) {
      ticket.scope = 'all'; await this.db.put('ticket:' + ticket.uid, ticket);
    }
    return ticket;
  }
  async openRoomFor(ticket, now) {
    await this.spawn([ticket], now);
    const opened = await this.db.get('ticket:' + ticket.uid);
    // D7: the timer opened the room, not a match, so the client shows "nobody found" with its own open room.
    if (opened) { opened.tail = true; await this.db.put('ticket:' + ticket.uid, opened); }
    return opened;
  }
  /* D5: the server creates the room on behalf of the first searcher, who becomes the host. Nothing about the slot rules
     changes: add() still sets the socket deadline (HOST_MS 30 s for the host, GUEST_MS 45 s for a guest) on every member
     and expireMembers still closes a room whose host slot expired, so a room whose host never connects lives ~30 s and the
     ticket goes back to the queue through settle(). The room is public: the remaining seats (D7: an open room to wait in)
     can be quick-joined. */
  async spawn(group, now) {
    const host = group[0];
    const room = { id: randomId(), host: host.uid, v: host.v, p: host.p, createdAt: now, expiresAt: now + ROOM_MS,
      // No room code is handed out with a match, so the mapping is never written and no one can join by guessing one.
      codeHash: await codeHash(randomId()), invites: [], m: [], capacity: host.capacity, public: true,
      phase: 'lobby', mode: 'normal', region: host.region, difficulty: host.difficulty, revision: 1, run: null };
    for (const ticket of group) await this.add(room, ticket, now);
    await this.save(room);
    for (const ticket of group) {
      ticket.state = 'found'; ticket.room = room.id;
      ticket.role = ticket.uid === room.host ? 'host' : 'guest';
      await this.db.put('ticket:' + ticket.uid, ticket);
    }
    return room;
  }
  /* One deterministic pass: tickets in arrival order (the `seq` of the queue), the oldest is the host of the next room,
     and it takes compatible tickets until its capacity is full. Two matches of the same ticket or a room over capacity
     cannot happen in one transaction, and the transaction is the whole pass. */
  async match(now) {
    const rows = await this.db.list({ prefix: 'ticket:' });
    const queue = [...rows.values()].filter(t => t.state === 'searching')
      .sort((x, y) => (x.seq ?? 0) - (y.seq ?? 0) || (x.uid < y.uid ? -1 : 1));
    const taken = new Set();
    for (const host of queue) {
      if (taken.has(host.uid)) continue;
      if (await this.inRoom(host, now)) { await this.db.delete('ticket:' + host.uid); taken.add(host.uid); continue; }
      const group = [host];
      for (const other of queue) {
        if (group.length >= host.capacity) break;
        if (other.uid === host.uid || taken.has(other.uid) || !this.compatible(host, other)) continue;
        if (await this.inRoom(other, now)) { await this.db.delete('ticket:' + other.uid); taken.add(other.uid); continue; }
        group.push(other);
      }
      if (group.length < 2) continue;
      await this.spawn(group, now);
      for (const ticket of group) taken.add(ticket.uid);
    }
  }
  /* The queue identity is the whole matching contract: build and protocol (a pair never mixes them), the search mode
     (D3: the two queues are separate), the difficulty and the capacity, so a phone host's three seats never land in a
     four-seat room. The region rule is one-sided: a member is placed in the host's region only when it accepts every
     region (scope 'all') or asks for exactly that one. */
  compatible(host, other) {
    if (host.v !== other.v || host.p !== other.p || host.mode !== other.mode) return false;
    if (host.difficulty !== other.difficulty || host.capacity !== other.capacity) return false;
    return other.scope === 'all' || other.region === host.region;
  }
  /* True when any alias of the ticket already holds a live account lease: matching must not give a player a second room,
     the same rule freeAccount() enforces for a single join. */
  async inRoom(ticket, now) {
    for (const alias of ticket.aliases || [ticket.uid]) {
      const lease = await this.db.get('account:' + alias);
      if (!lease) continue;
      const room = await this.db.get('room:' + lease.room);
      if (room && room.expiresAt > now && room.m.some(m => m.token === lease.token)) return true;
    }
    return false;
  }
  /* What a cancellation can prove about this caller's own room. Three outcomes, kept distinct because a client that
     cannot tell absence from doubt would either claim a room nobody has or create one behind a live room:
       - `room`: this account owns a live lobby room (own role and settings only, never a partner token);
       - `absent`: proven absence under the existing rules - no lease, a lease whose room is gone or expired, or a lease
         whose bearer token no longer matches its member;
       - `unknown`: a lease and a room exist but nothing joinable can be offered (the room left its lobby phase), or the
         lookup failed. Nothing may be claimed here. */
  async cancelTruth(uid, now) {
    let lease;
    try { lease = await this.db.get('account:' + uid); } catch (e) { return { unknown: true }; }
    if (!lease || !lease.room) return { absent: true };
    let room;
    try { room = await this.db.get('room:' + lease.room); } catch (e) { return { unknown: true }; }
    if (!room) return { absent: true };
    room = await this.expireMembers(room, now);
    if (!room) return { absent: true };
    const member = room.m.find(m => m.uid === uid && m.token === lease.token);
    if (!member) return { absent: true };
    if ((room.phase || 'lobby') !== 'lobby') return { unknown: true };
    return { room: { id: room.id, revision: room.revision || 1, capacity: room.capacity || 4,
      role: room.host === uid ? 'host' : 'guest', region: room.region || null, difficulty: room.difficulty || null } };
  }

  async freeAccount(uid, now, aliases = [uid]) {
    for (const alias of aliases) {
    const lease = await this.db.get('account:' + alias);
    if (!lease) continue;
    let room = await this.db.get('room:' + lease.room);
    if (room && room.expiresAt > now) room = await this.expireMembers(room, now);
    else if (room) { await this.removeRoom(room); room = null; }
    // The refusal names the caller's own room (the same public view create answers, never the invitation code or a
    // member token), so a page that lost its lobby can offer the way back instead of a generic error.
    if (room && room.m.some(m => m.token === lease.token)) bad('already-in-room', 409, { room: this.public(room) });
    await this.db.delete('account:' + alias);
    }
  }
  async add(room, b, now) {
    const m = { uid: b.uid, aliases: b.aliases || [b.uid], name: b.name, ...partner(b), ready: false, token: randomId(), epoch: 0, until: now + (room.host === b.uid ? HOST_MS : GUEST_MS) };
    room.m.push(m); for (const alias of m.aliases) await this.db.put('account:' + alias, { room: room.id, token: m.token });
  }
  save(room) { return this.db.put('room:' + room.id, room); }
  async release(member) {
    for (const alias of member.aliases || [member.uid]) {
      const lease = await this.db.get('account:' + alias); if (lease?.token === member.token) await this.db.delete('account:' + alias);
    }
  }
  async removeRoom(room) {
    // Fenced deletion protects a newer account lease if old cleanup is retried.
    for (const m of room.m) await this.release(m);
    if (await this.db.get('code:' + room.codeHash) === room.id) await this.db.delete('code:' + room.codeHash);
    await this.db.delete('room:' + room.id);
  }
  /* A run is live from prepare-run (room.run set, phase 'prepared') through commit-run ('playing') until
     finish-run or cancel-run clears both. The phase check alone also counts, so a room that only reports it is live. */
  inRun(room) { return !!room.run || room.phase === 'playing'; }
  hostAbsent(room, now) {
    const host = room.m.find(m => m.uid === room.host);
    return !!host && Number.isFinite(host.until) && host.until + RUN_HOST_AWAY_MS - HOST_MS <= now;
  }
  /* Members as the room shows them. During a run a slot whose socket deadline passed is a network blackout, not a
     departure, so it is presented as online: room.js derives `on` for the socket broadcast from `until`, and the
     stored deadline is left untouched so the slot can expire again as soon as the run ends. */
  members(room) { return this.inRun(room) ? room.m.map(m => ({ ...m, until: null })) : room.m; }
  async expireMembers(room, now) {
    /* The two-hour room lease is an unconditional cap: it closes the room whatever the run state. */
    if (room.expiresAt <= now) { await this.removeRoom(room); return null; }
    /* Active-run invariant: while the run is live, 30 s of socket silence only says that the connection is down.
       Neither a member slot nor the room through a silent host may be freed by it: the client needs its slot,
       token and epoch to come back within its reconnect window. The hold ends with the run itself
       (finish-run/cancel-run) or room.expiresAt; an explicit leave cannot break this hold. Nothing is written here. */
    if (this.inRun(room)) return room;
    if (room.m.some(m => m.uid === room.host && m.until !== null && m.until <= now)) { await this.removeRoom(room); return null; }
    const expired = room.m.filter(m => m.until !== null && m.until <= now);
    for (const m of expired) {
      await this.release(m);
    }
    room.m = room.m.filter(m => m.until === null || m.until > now);
    if (expired.length && (room.phase || 'lobby') === 'lobby') this.changed(room);
    await this.save(room); return room;
  }
  async schedule(now) { const at = await this.db.getAlarm(); if (at === null || at > now + 30000) await this.db.setAlarm(now + 30000); }
  async sweep(now) {
    const rooms = await this.db.list({ prefix: 'room:' });
    for (const room of rooms.values()) await this.expireMembers(room, now);
    // The alarm is the safety net for a client that polls late: the same settle/match pass as find/status runs here too.
    const tickets = await this.db.list({ prefix: 'ticket:' });
    for (const ticket of tickets.values()) await this.settle(ticket, now);
    await this.match(now);
    const rates = await this.db.list({ prefix: 'rate:' });
    for (const [key, rate] of rates) if (now - rate.at >= 60000) await this.db.delete(key);
    // 'meta:cursor-key' is the only 'meta:' key and sorts first, so two keys are enough to see any other live state.
    const remaining = await this.db.list({ limit: 2 });
    if ([...remaining.keys()].some(k => !k.startsWith('meta:'))) await this.db.setAlarm(now + 30000);
    else if (remaining.size === 1 && remaining.has('meta:cursor-key')) await this.db.delete('meta:cursor-key');
  }
  alarm() { return this.serialized(() => this.ctx.blockConcurrencyWhile(() => this.ctx.storage.transaction(async transaction => { this.db = transaction; try { await this.sweep(Date.now()); } finally { this.db = this.ctx.storage; } }))); }
}
