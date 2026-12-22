/* ChatHub Durable Object. One class and one instance ("chat-v1") on purpose: chat is a small, secondary surface, and a
   single object gives the v1 scope three things a channel-per-object design would have to duplicate — one serialized
   write order, one cross-channel rate limiter that a player cannot reset by switching tabs, and one alarm that runs
   the Moments scan and the seven-day prune. Message volume is far below what one object handles; if the game ever
   needs sharding, the storage keys already carry the channel and the class can be instantiated per channel without a
   schema change.

   D1 is the source of truth (server/chat-store.js). The object keeps the last CHAT.history messages of each channel in
   its own storage as a read cache: an ordinary poll therefore costs DO storage reads, not D1 rows. After an eviction
   or a reset the cache is rebuilt from D1 once per channel.

   The Pages handler (server/pt-chat.js) has already checked the flag, the session, the same-origin rule and the
   posting rights; the object trusts its own caller and its own bindings, exactly like the co-op directory and
   DuelHall. Every request is a JSON POST. Every public route requires an admitted account. */
import { CHAT, chatRuntimeEnabled, channelOf } from '../../server/chat-config.js';
import { AVATAR_ART_RE } from '../../server/avatar-art.js';
import { prepareMessage, loadFilterRules } from '../../server/chat-filter.js';
import { collectMoments } from '../../server/chat-moments.js';
import { insertClanMessage } from './clan-access.js';
import {
  recentMessages, insertMessage, insertMoment, messageById, insertGg, pruneMessages, messageId
} from '../../server/chat-store.js';

export const HUB_NAME = 'chat-v1';
const RING = CHAT.history;
// Read-driven validation leaves half of the one-hour propagation budget for polling/delivery.
// It also works if an hourly alarm and a poll happen in the least favorable order.
const VALIDATE_MS = Math.min(CHAT.pruneMs / 2, 30 * 60 * 1000);
const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (code, status = 400, extra = {}) => json({ error: code, ...extra }, status);
// Short stable key of a message text for the duplicate guard (FNV-1a over the case-folded, single-spaced text).
function textKeyOf(text) {
  const s = String(text).toLowerCase().replace(/\s+/g, ' ').trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16) + ':' + s.length;
}
const keyOf = (channel, seq) => `msg:${channel}:${String(seq).padStart(12, '0')}`;
const parsePayload = raw => {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw); } catch { return null; }
};

function avatarStamp(value) {
  if (!value || typeof value !== 'object') return null;
  const { d, s, f, a } = value;
  if (!Number.isInteger(d) || d < 0 || d > 1025 || typeof s !== 'boolean' ||
      typeof f !== 'string' || !/^[a-z0-9-]{0,32}$/.test(f) ||
      typeof a !== 'string' || !AVATAR_ART_RE.test(a) || (!d && !a)) return null;
  return { d, s, f, a };
}

function publicMessage(row) {
  const payload = parsePayload(row.payload);
  const av = row.kind === 'user' ? avatarStamp(payload?.av) : null;
  return {
    id: row.id, channel: row.channel, seq: Number(row.seq), nick: String(row.nick || ''),
    kind: row.kind === 'moment' ? 'moment' : 'user', text: String(row.text || ''),
    payload: row.kind === 'moment' ? payload : null, gg: Number(row.gg) || 0, at: Number(row.created_at || row.at) || 0,
    ...(av ? { av } : {})
  };
}

function withoutAvatar(message) {
  if (!Object.hasOwn(message, 'av')) return message;
  const { av, ...legacy } = message;
  return legacy;
}

/* The seven-day window applies to the cache as well as to D1: a message older than CHAT.retainMs is never served, even
   when the per-channel cap has not pushed it out yet (audit K1). */
const isFresh = (message, now) => Number(message.at) >= now - CHAT.retainMs;

const PRESENCE_META_KEY = 'presence:v1:meta', PRESENCE_PART_KEY = 'presence:v1:', PRESENCE_SALT_KEY = 'presence:v1:salt';
const PRESENCE_FLUSH_MS = 10 * 1000, PRESENCE_BACKOFF_MAX_MS = 5 * 60 * 1000;
// A Durable Object value is limited to 128 KiB; a part is cut by its serialized size with room to spare.
const PRESENCE_PART_BYTES = 96 * 1024;
function presenceChunks(entries) {
  const chunks = [];
  let chunk = [], bytes = 2;
  for (const e of entries) {
    const size = JSON.stringify(e).length + 1;
    if (chunk.length && bytes + size > PRESENCE_PART_BYTES) { chunks.push(chunk); chunk = []; bytes = 2; }
    chunk.push(e); bytes += size;
  }
  if (chunk.length) chunks.push(chunk);
  return chunks;
}
const randomHex = n => { const b = new Uint8Array(n); crypto.getRandomValues(b); return [...b].map(x => x.toString(16).padStart(2, '0')).join(''); };
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}

export class ChatHub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.storage = state.storage;
    this.op = Promise.resolve();
    this.cache = new Map();          // channel -> { seq, ring: [public message] }
    this.persistBroken = false;
    this.presence = new Map();       // salted 12-hex uid hash -> last beat (ms); snapshot in this object's storage only, never returned
    this.bornAt = Date.now();        // start of the presence window (warm-up); restored from a fresh snapshot
    this.presenceReady = null;       // lazy restore promise (ensurePresence)
    this.presenceDirty = false;
    this.presenceSavedAt = 0;        // last snapshot write (ms)
    this.presenceStored = new Map(); // hash -> beat as last written
    this.presenceSalt = null;
    this.presenceTransient = false;  // the stored salt could not be read: no restore, no snapshot from this instance
    this.presenceSaltTag = '';
    this.presenceRetryAt = 0;        // flush backoff after a failed write
    this.presenceFailures = 0;
    this.presenceTimer = null;       // trailing flush
    this.pending = 0;                // requests queued or running in run()
    this.ingress = { start: 0, count: 0 };
    this.budgets = new Map();        // kind:uid -> { start, count }; memory only (F1 admission budget)
  }

  /* F1: per-account admission budget, charged before any queue, storage or D1 work. Returns 0 when admitted, otherwise
     the wait in ms. Entries are kept in window-start order, so the oldest is evicted first when the map is full. */
  admit(kind, uid, now = Date.now()) {
    const A = CHAT.admission;
    const limit = kind === 'gg' ? A.ggMax : kind === 'post' ? A.postMax : A.readMax;
    const key = kind + ':' + (typeof uid === 'string' ? uid : '');
    let b = this.budgets.get(key);
    if (!b || now - b.start >= A.windowMs) {
      this.budgets.delete(key);
      // Expired entries are ordered by window start. Never evict an active budget: doing so resets its quota.
      for (const [oldKey, old] of this.budgets) {
        if (now - old.start < A.windowMs) break;
        this.budgets.delete(oldKey);
      }
      if (this.budgets.size >= A.accountsMax) return A.windowMs;
      b = { start: now, count: 0 };
      this.budgets.set(key, b);

    }
    if (b.count >= limit) return Math.max(1, b.start + A.windowMs - now);
    b.count++;
    return 0;
  }

  /* Public routes are refused before queueing when their budget is spent or the shared queue is full. Internal
     maintenance routes (scan, rebuild, prune, state, alarm) are never refused here. */
  gate(route, body) {
    if (!['post', 'read', 'pulse', 'gg'].includes(route)) return null;
    // Account refusals never consume shared ingress or a queue slot. Posts need this early guard too;
    // their existing persistent limiter still checks successful posting cadence inside the queue.
    const wait = this.admit(route === 'gg' ? 'gg' : route === 'post' ? 'post' : 'read', body && body.uid);
    if (wait) return fail('rate', 429, { retryAfterMs: wait });
    if (this.pending >= CHAT.admission.queueMax) return fail('chat-busy', 503, { retryAfterMs: 1000 });
    const now = Date.now(), A = CHAT.admission;
    if (now - this.ingress.start >= A.windowMs) this.ingress = { start: now, count: 0 };
    if (this.ingress.count >= A.aggregateMax) return fail('chat-busy', 503, { retryAfterMs: Math.max(1, this.ingress.start + A.windowMs - now) });
    this.ingress.count++;
    return null;
  }

  // Read-modify-write operations on this instance are serialized in arrival order.
  run(task) {
    this.pending++;
    const next = this.op.then(task, task);
    const settled = next.catch(() => {}).finally(() => { this.pending--; });
    this.op = settled;
    return next;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const route = url.pathname.replace(/^\//, '');
    let body = {};
    try { body = await request.json(); } catch { return fail('bad-body'); }
    try {
      const refused = this.gate(route, body);
      if (refused) return refused;
      if (route === 'alarm-now') { await this.alarm(); return json({ ok: true }); }
      // Reserve the queue synchronously before the first storage await (including cold alarm setup).
      return await this.run(async () => {
      if (!this.alarmReady) {
        this.alarmReady = true;
        if (!(await this.alarmPlanned())) await this.planAlarm();
      }
      switch (route) {
        case 'post': return await this.post(body);
        case 'read': return await this.read(body);
        case 'pulse': return await this.pulse(body);
        case 'gg': return await this.gg(body);
        case 'scan': return await this.scan({ force: body.force === true });
        case 'rebuild': return await this.rebuildChannel(body);
        case 'prune': return await this.prune();
        case 'state': return await this.stateView();
        default: return fail('not-found', 404);
      }
      });
    } catch (e) {
      console.error('[chat]', route, e && e.message);
      return fail(e && e.code || 'chat-unavailable', e && e.status || 503);
    }
  }

  // ---------- cache ----------

  /* Drop this object's cached window for one channel. chat-delete removed the D1 row already, but the in-object ring
     would serve it until the 30-minute revalidation; the next ensure() rebuilds the ring from D1. */
  async rebuildChannel({ channel = '' } = {}) {
    if (typeof channel !== 'string' || (!channelOf(channel) && !/^clan:[a-zA-Z0-9-]{1,64}$/.test(channel))) return fail('channel', 400);
    this.cache.delete(channel);
    const state = await this.ensure(channel);
    return json({ ok: true, channel, messages: state.ring.length });
  }

  async ensure(channel) {
    const now = Date.now();
    const hit = this.cache.get(channel);
    if (hit) {
      if (this.env.DB && now - hit.validatedAt >= VALIDATE_MS) return this.rebuild(channel);
      if (hit.ring.some(m => !isFresh(m, now))) await this.dropStale(channel, hit, now);
      return hit;
    }
    let seq = Number(await this.storage.get('seq:' + channel)) || 0;
    const list = await this.storage.list({ prefix: 'msg:' + channel + ':' });
    let ring = [...list.values()].sort((a, b) => Number(a.seq) - Number(b.seq));
    // A cold object must validate persisted cache against D1, rather than reset a stale cache's deadline.
    if (this.env.DB) {
      try {
        ring = (await recentMessages(this.env.DB, channel, RING)).map(publicMessage);
        if (ring.length) seq = Math.max(seq, Number(ring[ring.length - 1].seq));
      } catch (e) {
        if (!/no such table/i.test(String(e && e.message))) throw e;
        ring = [];
      }
    }
    const value = { seq, ring, validatedAt: now };
    this.cache.set(channel, value);
    if (ring.some(m => !isFresh(m, now))) {
      await this.dropStale(channel, value, now);
      // If the cache held only expired rows, D1 may still have the fresher window (an earlier best-effort cache write
      // failed); rebuild it here rather than serving an empty channel.
      if (!value.ring.length && this.env.DB) {
        try {
          value.ring = (await recentMessages(this.env.DB, channel, RING)).map(publicMessage).filter(m => isFresh(m, now));
          if (value.ring.length) value.seq = Math.max(value.seq, Number(value.ring[value.ring.length - 1].seq));
        } catch (e) { if (!/no such table/i.test(String(e && e.message))) throw e; }
      }
    }
    return value;
  }

  /* Drops messages older than the retention window from the in-memory ring and from this object's storage. D1 is
     untouched here: the hourly prune owns that delete, and a read must never write to the database. */
  async dropStale(channel, state, now) {
    const stale = state.ring.filter(m => !isFresh(m, now));
    state.ring = state.ring.filter(m => isFresh(m, now));
    try {
      for (const message of stale) await this.storage.delete(keyOf(channel, message.seq));
    } catch { this.persistBroken = true; }
  }

  async saveSeq(channel, seq) {
    try { await this.storage.put('seq:' + channel, seq); } catch { this.persistBroken = true; }
  }

  // Durable response order survives cold objects and orders reads against successful posts.
  // Fail before publishing a response if the order cannot be persisted.
  async responseOrder(channel) {
    const key = 'response-order:' + channel;
    const previous = Number(await this.storage.get(key)) || 0;
    if (!Number.isSafeInteger(previous + 1)) throw new Error('chat-order');
    await this.storage.put(key, previous + 1);
    return previous + 1;
  }

  /* The D1 write happens first (it is the truth); the in-object copy is best effort. A failed cache write only means
     the next read rebuilds from D1, so a posted message is never lost because the cache refused. */
  async remember(channel, state, message) {
    state.ring.push(message);
    state.seq = Math.max(state.seq, message.seq);
    const drop = [];
    while (state.ring.length > RING) drop.push(state.ring.shift());
    try {
      await this.storage.put(keyOf(channel, message.seq), message);
      await this.saveSeq(channel, state.seq);
      for (const old of drop) await this.storage.delete(keyOf(channel, old.seq));
    } catch {
      this.persistBroken = true;
      this.cache.delete(channel);
    }
  }

  // ---------- presence (online counter) ----------

  /* TTL, warm-up and snapshot gap come from CHAT, except on a stand: CHAT_PRESENCE_TTL_MS / _WARM_MS / _FLUSH_MS are honoured only
     when this object's own env says CHAT_STAND === '1'. No deploy config sets either name (tests/chat-stand-env). */
  presenceLimits() {
    const stand = this.env && this.env.CHAT_STAND === '1';
    const pick = (name, fallback) => {
      const n = stand ? Number(this.env[name]) : NaN;
      return Number.isFinite(n) && n > 0 ? n : fallback;
    };
    return { ttl: pick('CHAT_PRESENCE_TTL_MS', CHAT.presenceTtlMs), warm: pick('CHAT_PRESENCE_WARM_MS', CHAT.presenceWarmMs), flush: pick('CHAT_PRESENCE_FLUSH_MS', PRESENCE_FLUSH_MS) };
  }

  // The map is kept in beat order (delete then set), so expired entries are always at the front.
  evictPresence(now, ttl) {
    for (const [uid, at] of this.presence) {
      if (now - at <= ttl) break;
      this.presence.delete(uid);
    }
  }

  /* 1.46 (owner-approved P1 change): presence survives an eviction. The map is keyed by a salted 12-hex SHA-256 of the
     account id (never the id itself) and snapshotted to this object's storage, never D1 and never returned. The salt comes
     from the env secret CHAT_HUB_SALT; without it, one random salt is made once and kept in this object's storage. If that
     stored salt cannot be read, this instance hashes with a transient salt and neither restores nor writes a snapshot,
     so one account is never counted under two salts. */
  async presenceSaltReady() {
    if (this.presenceSalt !== null) return;
    let salt = this.env && typeof this.env.CHAT_HUB_SALT === 'string' ? this.env.CHAT_HUB_SALT : '';
    let transient = false;
    if (!salt) {
      try {
        salt = (await this.storage.get(PRESENCE_SALT_KEY)) || '';
        if (!salt) {
          salt = randomHex(16);
          await this.storage.put(PRESENCE_SALT_KEY, salt);
        }
      } catch { salt = randomHex(16); transient = true; }
    }
    if (this.presenceSalt !== null) return;   // a concurrent caller finished first
    this.presenceSalt = salt;
    this.presenceTransient = transient;
    this.presenceSaltTag = (await sha256Hex('tag|' + salt)).slice(0, 8);
  }

  async presenceKey(uid) {
    await this.presenceSaltReady();
    return (await sha256Hex(this.presenceSalt + '|' + uid)).slice(0, 12);
  }

  /* Restores the last snapshot once per instance. A snapshot younger than the TTL and written under the same salt keeps
     the map and the warm-up start; an older, foreign-salt or missing one starts cold, so a real deploy gap still hides
     the number. */
  ensurePresence(now = Date.now()) {
    if (!this.presenceReady) this.presenceReady = (async () => {
      try {
        await this.presenceSaltReady();
        if (this.presenceTransient) return;
        const meta = await this.storage.get(PRESENCE_META_KEY);
        const { ttl } = this.presenceLimits();
        if (!meta || meta.salt !== this.presenceSaltTag || !(now - Number(meta.savedAt) < ttl) || !Number.isSafeInteger(meta.parts) || meta.parts < 0) return;
        const keys = [...Array(meta.parts).keys()].map(i => PRESENCE_PART_KEY + i);
        const parts = keys.length ? await this.storage.get(keys) : new Map();
        const restored = [];
        for (const key of keys) for (const e of parts.get(key) || []) {
          if (Array.isArray(e) && typeof e[0] === 'string' && Number.isFinite(e[1])) restored.push(e);
        }
        restored.sort((a, b) => a[1] - b[1]);
        const live = new Map();
        for (const [h, at] of restored) { live.set(h, at); this.presenceStored.set(h, at); }
        for (const [h, at] of this.presence) { live.delete(h); live.set(h, at); }   // beats taken during the restore are newer
        this.presence = live;
        this.evictPresence(now, ttl);
        if (Number.isFinite(meta.firstAt) && meta.firstAt < this.bornAt) this.bornAt = meta.firstAt;
        this.presenceSavedAt = Number(meta.savedAt) || 0;
      } catch { /* storage unavailable: memory only, cold as before */ }
    })();
    return this.presenceReady;
  }

  async beat(uid, now = Date.now()) {
    if (typeof uid !== 'string' || !uid) return;
    await this.ensurePresence(now);
    const key = await this.presenceKey(uid);
    const { ttl } = this.presenceLimits();
    this.presence.delete(key);
    this.presence.set(key, now);
    this.evictPresence(now, ttl);
    while (this.presence.size > CHAT.presenceMax) this.presence.delete(this.presence.keys().next().value);
    const stored = this.presenceStored.get(key);
    if (stored === undefined || now - stored > ttl / 3) this.presenceDirty = true;
    await this.flushPresence(now);
  }

  /* Debounced snapshot: at most one write attempt per flush gap, and only when a beat changed something worth keeping.
     A dirty map that the gap holds back gets one trailing flush when the gap ends, so the last beats before an idle
     eviction are kept. A failed write backs off (gap x2 per failure, up to PRESENCE_BACKOFF_MAX_MS). */
  async flushPresence(now = Date.now()) {
    if (!this.presenceDirty || this.presenceTransient) return;
    const wait = Math.max(this.presenceSavedAt + this.presenceLimits().flush, this.presenceRetryAt) - now;
    if (wait > 0) { this.presenceTrailing(wait); return; }
    // Expired beats are never written: a recovery after a long failure must not stamp them with a fresh savedAt, and a
    // map with no live beat ends the retries instead of keeping a timer alive.
    this.evictPresence(now, this.presenceLimits().ttl);
    if (!this.presence.size) { this.presenceDirty = false; this.presenceFailures = 0; this.presenceRetryAt = 0; return; }
    const entries = [...this.presence];
    const chunks = presenceChunks(entries);
    // Parts and meta go in ONE put, which a Durable Object applies atomically: a failed write leaves the previous
    // snapshot whole, so parts under a new salt can never sit behind a meta of the old one.
    const batch = { [PRESENCE_META_KEY]: { savedAt: now, firstAt: this.bornAt, parts: chunks.length, salt: this.presenceSaltTag } };
    chunks.forEach((chunk, i) => { batch[PRESENCE_PART_KEY + i] = chunk; });
    this.presenceSavedAt = now;   // the limiter counts attempts, not successes
    try {
      const old = await this.storage.get(PRESENCE_META_KEY);
      const oldParts = old && Number.isSafeInteger(old.parts) ? old.parts : 0;
      await this.storage.put(batch);
      for (let i = chunks.length; i < oldParts; i++) await this.storage.delete(PRESENCE_PART_KEY + i);   // beyond meta.parts: never read
      this.presenceStored = new Map(entries);
      this.presenceDirty = false;
      this.presenceFailures = 0;
      this.presenceRetryAt = 0;
    } catch {
      this.presenceFailures++;
      const gap = this.presenceLimits().flush;
      this.presenceRetryAt = now + Math.min(PRESENCE_BACKOFF_MAX_MS, gap * 2 ** this.presenceFailures);
      this.presenceTrailing(this.presenceRetryAt - now);
    }
  }

  // One pending trailing flush at a time; it runs through the same queue as every other mutation.
  presenceTrailing(wait) {
    if (this.presenceTimer) return;
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = null;
      this.run(() => this.flushPresence(Date.now())).catch(() => {});
    }, Math.max(1, wait));
  }

  // A bare number. `warm` is false until the presence window is older than the warm-up. The window survives an eviction
  // through a snapshot younger than the TTL; a longer gap (deploy, quiet server) or a lost snapshot starts cold again.
  onlineView(now = Date.now()) {
    const { ttl, warm } = this.presenceLimits();
    this.evictPresence(now, ttl);
    return { online: this.presence.size, warm: now - this.bornAt >= warm };
  }

  /* pulse {uid, online} — one presence beat plus the count and the newest sequence of the shared channels. The Pages
     handler has admitted the account and checked CHAT_ONLINE; the reply carries no account data. */
  async pulse({ uid, online = false } = {}) {
    if (online !== true) return fail('chat-disabled', 503);
    if (!uid) return fail('signed-out', 401);
    const now = Date.now();
    await this.beat(uid, now);
    const newest = {};
    for (const id of ['global', 'moments']) {
      const state = await this.ensure(id);
      const ring = state.ring.filter(m => isFresh(m, now));
      newest[id] = ring.length ? Number(ring[ring.length - 1].seq) : 0;
    }
    return json({ ...this.onlineView(now), newest });
  }

  // ---------- rate limit ----------

  /* One attempt is charged before its text is checked: a refused link still uses the window, so hammering the handler
     is not free. The 3 s gap is checked against the last accepted message and is set only after the D1 write. */
  async rateCharge(uid, now) {
    const key = 'rate:' + uid;
    let r = await this.storage.get(key);
    if (!r || now - Number(r.start) >= CHAT.windowMs) r = { start: now, count: 0, last: 0 };
    if (Number(r.count) >= CHAT.windowMax) {
      throw Object.assign(new Error('rate'), { code: 'rate', status: 429, payload: { retryAfterMs: Math.max(0, Number(r.start) + CHAT.windowMs - now) } });
    }
    if (Number(r.last) && now - Number(r.last) < CHAT.gapMs) {
      throw Object.assign(new Error('rate'), { code: 'rate', status: 429, payload: { retryAfterMs: Number(r.last) + CHAT.gapMs - now } });
    }
    r.count = Number(r.count) + 1;
    // Persist both limits before accepting a message; a storage failure denies the attempt.
    await this.storage.put(key, r);
    return r;
  }

  async rateAccept(uid, now, textKey = '') {
    const key = 'rate:' + uid;
    let r = await this.storage.get(key);
    if (!r || now - Number(r.start) >= CHAT.windowMs) r = { start: now, count: 0, last: 0 };
    r.last = now;
    r.textKey = textKey; r.textAt = now;
    await this.storage.put(key, r);
  }

  // ---------- routes ----------

  /* post {uid, nick, channel, text} — only a writable player channel, and only for a signed-in account the Pages
     handler has already admitted. The attempt is charged before the text is checked, so a link spammer cannot hammer
     the handler for free. */
  async post({ uid, nick, channel = 'global', text, clan = false, clanMembershipId = null, modBot = false, avatars = false, av = null }) {
    if (!uid) return fail('signed-out', 401);
    const info = clan === true && /^clan:[a-zA-Z0-9-]{1,64}$/.test(channel) ? { write:true } : channelOf(channel);
    if (!info) return fail('channel', 400);
    if (!info.write) return fail(info.locked ? 'channel-locked' : 'channel-readonly', 403);
    if (!this.env.DB) return fail('chat-unavailable', 503);
    const now = Date.now();
    try {
      await this.rateCharge(uid, now);
    } catch (e) {
      if (e && e.code === 'rate') return fail('rate', 429, e.payload || {});
      throw e;
    }
    // A3 F2: one source of truth. The Pages handler decides from its env and passes the answer with the post; the hub
    // never reads a flag from its own env, so there is no second switch to mirror or drift. The list itself is D1.
    const rules = modBot === true ? await loadFilterRules(this.env.DB) : [];
    const prepared = prepareMessage(text, rules);
    if (!prepared.ok) return fail(prepared.code, prepared.code === 'too-long' ? 400 : 400);
    // Same normalized text from the same account inside CHAT.duplicateMs is refused; the attempt is already charged.
    const textKey = textKeyOf(prepared.text);
    const seen = await this.storage.get('rate:' + uid);
    if (seen && seen.textKey === textKey && now - Number(seen.textAt) < CHAT.duplicateMs) {
      return fail('duplicate', 429, { retryAfterMs: Number(seen.textAt) + CHAT.duplicateMs - now });
    }
    await this.rateAccept(uid, now, textKey);
    const revision = await this.responseOrder(channel);
    const stamp = avatars === true ? avatarStamp(av) : null;
    const payload = stamp ? JSON.stringify({ av: stamp }) : '';
    const write = async () => {
      const state = await this.ensure(channel);
      const seq = Number(state.seq) + 1;
      const message = {
        id: messageId(channel, seq), channel, seq,
        accountId: uid, nick: String(nick || '').slice(0, 32), kind: 'user',
        text: prepared.text, payload, momentKey: null, filtered: prepared.filtered, gg: 0, at: now
      };
      if (clan === true) {
        if(!await insertClanMessage(this.env.DB,message,clanMembershipId))
          throw Object.assign(new Error('membership-changed'),{code:'membership-changed',status:403});
      } else await insertMessage(this.env.DB, message);
      return { state, message };
    };
    let written;
    try {
      written = await write();
    } catch (e) {
      // A stale object cache after a restart can hand out a taken sequence; reload once from storage/D1 and retry.
      if (!/UNIQUE|PRIMARY KEY|constraint/i.test(String(e && e.message))) throw e;
      this.cache.delete(channel);
      written = await write();
    }
    const pub = publicMessage({ ...written.message, created_at: now });
    await this.remember(channel, written.state, pub);
    return json({ ok: true, message: pub, revision });
  }

  /* read {channel, after, limit} — the cached window; `reset` tells the client its cursor is older than the window. */
  async read({ channel = 'global', after = null, limit = CHAT.readLimit, clan = false, uid = null, online = false, avatars = false } = {}) {
    const info = clan === true && /^clan:[a-zA-Z0-9-]{1,64}$/.test(channel) ? { write:true } : channelOf(channel);
    if (!info) return fail('channel', 400);
    const state = await this.ensure(channel);
    const now = Date.now();
    const n = Math.max(1, Math.min(CHAT.readMax, Math.trunc(Number(limit)) || CHAT.readLimit));
    const ring = state.ring.filter(m => isFresh(m, now));
    state.ring = ring;
    let reset = false, messages;
    if (after !== null && after !== undefined) {
      const cursor = Number(after);
      if (!Number.isFinite(cursor) || cursor < 0) return fail('bad-body', 400);
      if (ring.length && cursor < Number(ring[0].seq) - 1) { reset = true; messages = ring.slice(-n); }
      else messages = ring.filter(m => Number(m.seq) > cursor).slice(0, n);
    } else messages = ring.slice(-n);
    if (avatars !== true) messages = messages.map(withoutAvatar);
    // The authoritative bounded window also removes middle/newest deletions on an already open client.
    // It is independent of the incremental payload limit and remains meaningful for an empty ring.
    // CHAT_ONLINE on (decided by the Pages handler): the read is also a presence beat and carries the count. Off: no change.
    let presence = null;
    if (online === true && typeof uid === 'string' && uid) { await this.beat(uid, now); presence = this.onlineView(now); }
    return json({ channel, messages, revision: await this.responseOrder(channel), window: ring.map(m => m.id), newest: ring.length ? Number(ring[ring.length - 1].seq) : 0,
      oldest: ring.length ? Number(ring[0].seq) : 0, reset, hasMore: messages.length >= n, ...(presence || {}) });
  }

  /* gg {uid, id} — one per account and moment card. It is a reaction, not a message, so it is available to any
     signed-in account, including one that cannot post yet. */
  async gg({ uid, id } = {}) {
    if (!uid) return fail('signed-in-only', 401);
    if (typeof id !== 'string' || !/^(?:global|moments|club|group):\d{1,12}$/.test(id)) return fail('bad-body', 400);
    const channel = id.split(':')[0];
    const state = await this.ensure(channel);
    const local = state.ring.find(m => m.id === id) || null;
    let row = local ? null : (this.env.DB ? await messageById(this.env.DB, id) : null);
    const message = local || (row ? publicMessage(row) : null);
    if (!message) return fail('not-found', 404);
    if (message.kind !== 'moment') return fail('not-moment', 400);
    if (!this.env.DB) return fail('chat-unavailable', 503);
    const result = await insertGg(this.env.DB, { messageId: id, account: uid, now: Date.now() });
    if (local) {
      local.gg = result.count;
      try { await this.storage.put(keyOf(channel, local.seq), local); } catch { this.cache.delete(channel); }
    }
    return json({ ok: true, count: result.count, mine: true, added: result.added });
  }

  /* Moments: the alarm calls this. Each card is deduped twice — the leader map stops a repeated scan of the same
     number one, and chat_moments stops a card that survived a restart or a retried scan. */
  async scan({ force = false } = {}) {
    // A switched-off chat generates nothing, whichever door the scan came through (alarm, internal action, a manual
    // call). chatRuntimeEnabled also closes allowlist mode without a valid list.
    if (!chatRuntimeEnabled(this.env)) return json({ posted: 0, disabled: true });
    if (!this.env.DB) return json({ posted: 0, skipped: 'no-db' });
    const now = Date.now();
    const last = Number(await this.storage.get('lastMomentAt')) || 0;
    if (!force && last && now - last < CHAT.momentMinGapMs) return json({ posted: 0, skipped: 'gap' });
    const state = (await this.storage.get('momentState')) || {};
    const result = await collectMoments(this.env.DB, state, now);
    let posted = 0;
    for (const moment of result.moments) {
      const target = await this.ensure('moments');
      const seq = Number(target.seq) + 1;
      const card = {
        id: messageId('moments', seq), channel: 'moments', seq, accountId: moment.accountId || '',
        nick: String(moment.nick || '').slice(0, 32), kind: 'moment', text: '', payload: moment.payload,
        momentKey: moment.momentKey, filtered: false, gg: 0, at: moment.at
      };
      const written = await insertMoment(this.env.DB, card);
      if (!written.inserted) continue;
      await this.remember('moments', target, publicMessage({ ...card, created_at: moment.at }));
      posted++;
      await this.storage.put('lastMomentAt', now);
      // One card per CHAT.momentMinGapMs would stretch a batch of region claims over hours; the scan cap and the
      // short gap are enough for a channel that is read, not chatted in.
      if (!force && posted >= CHAT.momentPerScan) break;
    }
    await this.storage.put('momentState', result.state);
    return json({ posted });
  }

  /* Rebuilds one channel's cache from D1 after a prune. The moderator SQL rule (delete the row in D1) reaches the
     players at the next prune: the ring is dropped and the surviving rows are read again, so a deleted message cannot
     stay in this object's storage (audit K1). The sequence counter never goes backwards. */
  async rebuild(channel) {
    const now = Date.now();
    const previous = this.cache.get(channel) || { seq: Number(await this.storage.get('seq:' + channel)) || 0, ring: [] };
    let ring = [];
    if (this.env.DB) {
      try { ring = (await recentMessages(this.env.DB, channel, RING)).map(publicMessage).filter(m => isFresh(m, now)); }
      catch (e) { if (!/no such table/i.test(String(e && e.message))) throw e; ring = []; }
    }
    const seq = Math.max(Number(previous.seq) || 0, ...ring.map(m => Number(m.seq) || 0));
    const value = { seq, ring, validatedAt: now };
    this.cache.set(channel, value);
    try {
      const list = await this.storage.list({ prefix: 'msg:' + channel + ':' });
      for (const key of list.keys()) await this.storage.delete(key);
      for (const message of ring) await this.storage.put(keyOf(channel, message.seq), message);
      await this.saveSeq(channel, seq);
    } catch {
      this.persistBroken = true;
      this.cache.delete(channel);          // the next read rebuilds from D1, which is the truth
    }
    return value;
  }

  async prune() {
    if (!this.env.DB) return json({ pruned: false });
    const now = Date.now();
    await pruneMessages(this.env.DB, now);
    // D1 is the truth: after the age delete every channel cache is rebuilt from it, which is also how a moderator's
    // DELETE in D1 reaches the players (within one prune interval, at most an hour).
    for (const info of CHAT.channels) await this.rebuild(info.id);
    // Only admitted clan channels can enter this cache. They obey the same retention/invalidation contract.
    for (const channel of this.cache.keys()) if (channel.startsWith('clan:')) await this.rebuild(channel);
    // Rate records are small but unbounded over time; anything two windows old has no effect.
    try {
      const list = await this.storage.list({ prefix: 'rate:' });
      for (const [key, value] of list) {
        if (!value || now - Number(value.start) > CHAT.windowMs * 2) await this.storage.delete(key);
      }
    } catch { /* Cache cleanup is best effort. */ }
    await this.storage.put('lastPruneAt', now);
    return json({ pruned: true });
  }

  async stateView() {
    const channels = {};
    for (const info of CHAT.channels) {
      const state = await this.ensure(info.id);
      channels[info.id] = { seq: state.seq, cached: state.ring.length };
    }
    return json({ channels, boot: (await this.storage.get('momentState'))?.boot === true, persistBroken: this.persistBroken });
  }

  // ---------- alarm ----------

  async alarmPlanned() {
    if (typeof this.storage.getAlarm === 'function') {
      try { return Number(await this.storage.getAlarm()) || 0; } catch { return 0; }
    }
    return Number(await this.storage.get('alarmAt')) || 0;
  }

  async planAlarm(now = Date.now()) {
    const at = now + CHAT.momentScanMs;
    try {
      await this.storage.setAlarm(at);
      if (typeof this.storage.getAlarm !== 'function') await this.storage.put('alarmAt', at);
    } catch { /* The next request plans again. */ }
  }

  async alarm() {
    // The runtime calls this entry directly; it must share the same order as fetch mutations.
    return this.run(() => this.alarmTick());
  }

  async alarmTick() {
    // Chat is off (or allowlist mode has no valid list): the alarm does no work and does not reschedule itself.
    // A Pages request after the feature returns plans the alarm again (fetch -> alarmReady -> planAlarm).
    if (!chatRuntimeEnabled(this.env)) return;
    const now = Date.now();
    try {
      const lastScan = Number(await this.storage.get('lastScanAt')) || 0;
      // The alarm is the scan tick; a manual or forced scan does not change its cadence.
      if (now - lastScan >= CHAT.momentScanMs - 1000) {
        await this.scan({ force: false });
        await this.storage.put('lastScanAt', now);
      }
      const lastPrune = Number(await this.storage.get('lastPruneAt')) || 0;
      if (now - lastPrune >= CHAT.pruneMs) await this.prune();
    } catch (e) {
      console.error('[chat] alarm', e && e.message);
    } finally {
      await this.planAlarm(now);
    }
  }
}
