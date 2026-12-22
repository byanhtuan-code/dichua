// Extraction rift client (rift proof, flag-gated by the run view's riftProof). Two duties:
// 1. Every rift operation (rift-open, rift-claim, rift-close) is kept until the server gives a final answer. A transport failure or
//    a recoverable refusal ('paused') is retried with the SAME idempotency key: openId for the open, the server encounter id for
//    the claim. A lost acknowledgement therefore reconciles to the stored server reply; it can never mint a second chest.
//    A won fight stays pending until the claim is confirmed or finally refused, so a network gap does not discard the reward.
// 2. The won chest is a server ground pickup (run view riftPickups, map units). The native scene draws it as a chest prop; walking
//    into reach takes it through the existing authenticated take op (stable operationId per pickup, so a retry is a repeat).
// Nothing is granted locally: the backpack changes only from a server take receipt, followed by a view refresh.
import {serverToWorld} from './modules/implementation/ex-full-001-geometry-20261109/geometry.mjs';
export const RIFT_RETRY = Object.freeze({baseMs: 1000, maxMs: 8000});
// Soft refusals that can clear inside the run and encounter fences. Every other soft refusal is final.
const RECOVERABLE = new Set(['paused']);
// When the open itself reached the server late, the server times the fight from the later open. A claim refused as too early for
// that server time is retried only for as long as the open was late (see lateMs); after that, and for an open that was on time
// (including one whose acknowledgement was lost), the refusal is final. The server bounds are unchanged.
const DELAYED_OPEN = new Set(['rift-early', 'rift-elapsed']);
// A transport error is uncertain (retry) unless it is a definite client error: a 4xx other than 408/429, or a disposed transport.
const permanentError = message => /^AUTHENTICATED_TRANSPORT_4(?!08|29)\d\d$/.test(message) || message === 'TRANSPORT_DISPOSED' || /^AUTHENTICATED_(OWNER|RUN)_CHANGED$/.test(message);
const ENCOUNTER = /^[0-9a-f]{32}$/;

/* World-pixel props for the rift ground pickups of a run view (empty without riftProof). */
export function riftPickupProps(view) {
  if (view?.riftProof !== true || !Array.isArray(view.riftPickups)) return [];
  const out = [];
  for (const p of view.riftPickups) {
    if (typeof p?.id !== 'string' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    try { out.push(Object.freeze({id: p.id, ...serverToWorld(p.x, p.y)})); } catch { /* outside the valley: not drawable, still on the server */ }
  }
  return out;
}

export function createRiftClient({transport, runId, now, toServer, notify = () => {}, log = () => {}, retry = RIFT_RETRY} = {}) {
  if (typeof transport?.call !== 'function' || !Number.isSafeInteger(runId) || typeof now !== 'function' || typeof toServer !== 'function') throw Error('RIFT_CLIENT_PORTS');
  const records = [], items = new Map(), takes = new Map();
  let opens = 0, inflight = false, disposed = false;
  const backoff = attempts => Math.min(retry.maxMs, retry.baseMs * 2 ** Math.max(0, attempts - 1));
  const live = () => records.find(r => !r.final);
  // The fight the native arena is running: only the newest record, while it has no result.
  const fighting = () => { const r = records[records.length - 1]; return r && !r.final && !r.win && !r.lost ? r : null; };
  // Upper bound of the server time now: the transport clock's lower bound plus its calibration uncertainty (null if uncalibrated).
  const serverUpper = () => { try { return transport.clock.read() + (Number(transport.clock.inspect().uncertaintyMs) || 0); } catch { return null; } };
  const pausedTotal = view => Number(view?.pausedTotalMs) || 0;
  // A lower bound of how much later than the arena entry the server opened the encounter, in server fight time (run pauses
  // excluded, as the server excludes them). Two independent bounds, each never above the true value; the larger is kept:
  //  - openedAt minus the server-time upper bound recorded at the entry (covers one slow request that the server accepted late);
  //  - openedAt minus the server time of the answering request, plus how long after the entry that request was sent (covers retries).
  // A lost acknowledgement retried later returns the stored, earlier openedAt, so it never makes an on-time open look late.
  function lateMs(entry, reply, e, sent) {
    const opened = Number(reply.openedAt); if (!entry || !Number.isFinite(opened)) return 0;
    let late = Number.isFinite(entry.server) ? opened - entry.server : -Infinity;
    if (Number.isFinite(e?.now) && Number.isFinite(sent)) late = Math.max(late, opened - e.now + (sent - entry.local));
    // Pause accrued after the entry (current view total, never below the true total at the open, minus the total known at the entry).
    late -= Math.max(0, pausedTotal(e?.run || transport.run?.()) - entry.paused);
    return Number.isFinite(late) ? Math.max(0, late) : 0;
  }

  function onRift(kind, info = {}) {
    if (disposed) return;
    if (kind === 'open') {
      if (!Number.isFinite(info.x) || !Number.isFinite(info.y)) return;
      // An earlier arena that ended without a result reaching us is closed (nothing granted), so it cannot block the queue.
      for (const r of records) if (!r.final && !r.win) r.lost = true;
      const n = ++opens, at = toServer(info.x, info.y);
      const entry = {local: now(), server: serverUpper(), paused: pausedTotal(transport.run?.())};
      records.push({n, openId: 'rift-' + runId + '-' + n, x: at.x, y: at.y, encounterId: null, entry, lateMs: 0, wonAt: null, win: null, lost: false, final: null, attempts: 0, nextAt: 0, pickupId: null});
    } else if (kind === 'won') {
      const r = fighting(); if (!r) return;
      r.win = {elapsedMs: info.elapsedMs, kills: info.kills, bossHp: info.bossHp}; r.wonAt = now();
    } else if (kind === 'lost') {
      const r = fighting(); if (!r) return;
      r.lost = true;
    } else return;
    void pump();
  }

  function next(r) {
    if (!r.encounterId) return ['rift-open', {runId, openId: r.openId, x: r.x, y: r.y}];
    if (r.win) return ['rift-claim', {runId, encounterId: r.encounterId, ...r.win}];
    if (r.lost) return ['rift-close', {runId, encounterId: r.encounterId}];
    return null; // open on the server, the fight is still running
  }

  function settle(r, op, reply, e, sent) {
    r.attempts = 0; r.nextAt = 0;
    if (op === 'rift-open') {
      if (!ENCOUNTER.test(reply.encounterId || '')) return finish(r, 'refused', 'rift-open-reply');
      r.encounterId = reply.encounterId; r.lateMs = lateMs(r.entry, reply, e, sent); return;
    }
    if (op === 'rift-claim') {
      r.pickupId = reply.pickupId || null;
      if (r.pickupId) items.set(r.pickupId, reply.itemKey || '');
      return finish(r, 'won');
    }
    return finish(r, 'lost');
  }
  function finish(r, outcome, code) {
    r.final = outcome;
    if (outcome === 'refused') { log('refused', code); notify('rift-refused', {code}); }
    if (outcome === 'won') notify('rift-won', {pickupId: r.pickupId});
  }
  function later(r, code) {
    r.attempts++; r.nextAt = now() + backoff(r.attempts); log('retry', code);
  }

  // One operation in flight at a time, records in arena order. Called after each rift event and from the run tick.
  async function pump() {
    if (disposed || inflight) return;
    const r = live(); if (!r || now() < r.nextAt) return;
    const step = next(r); if (!step) return;
    const [op, args] = step;
    inflight = true;
    try {
      let e; const sent = now();
      try { e = await transport.call(op, args); } catch (error) {
        const code = String(error?.message || 'RIFT_TRANSPORT');
        if (permanentError(code)) finish(r, 'refused', code); else later(r, code);
        return;
      }
      const reply = e?.reply;
      if (reply?.ok === true) settle(r, op, reply, e, sent);
      else if (!reply || RECOVERABLE.has(reply.error) || op === 'rift-claim' && DELAYED_OPEN.has(reply.error) && now() < r.wonAt + r.lateMs) later(r, reply?.error || 'RIFT_NO_REPLY');
      else if (op === 'rift-close') finish(r, 'lost'); // nothing to grant; the server ends a stale open encounter on its own
      else finish(r, 'refused', reply.error || 'rift-refused');
    } finally { inflight = false; }
    if (!disposed && live() && now() >= live().nextAt) void pump();
  }

  // Take the nearest rift pickup within reach (world px). Same operationId for every attempt on one pickup.
  async function takeNear(player, reach) {
    if (disposed || !player) return null;
    let best = null, distance = Infinity;
    for (const p of riftPickupProps(transport.run())) {
      const d = Math.hypot(player.x - p.x, player.y - p.y);
      if (d < distance) { distance = d; best = p; }
    }
    for (const [id, t] of takes) if (t.blocked && (!best || best.id !== id || distance > reach)) t.blocked = false; // left reach: may try again
    if (!best || distance > reach) return null;
    let t = takes.get(best.id); if (!t) takes.set(best.id, t = {inflight: false, blocked: false, attempts: 0, nextAt: 0});
    if (t.inflight || t.blocked || now() < t.nextAt) return null;
    t.inflight = true;
    try {
      let e;
      try { e = await transport.call('take', {runId, pickupId: best.id, to: 'backpack', operationId: 'rift-take-' + runId + '-' + best.id}); } catch (error) {
        const code = String(error?.message || 'TAKE_TRANSPORT');
        if (permanentError(code)) { t.blocked = true; log('take-refused', code); notify('take-refused', {code}); }
        else { t.attempts++; t.nextAt = now() + backoff(t.attempts); log('take-retry', code); }
        return null;
      }
      const reply = e?.reply;
      if (reply?.ok === true) { t.attempts = 0; notify('taken', {pickupId: best.id, itemKey: items.get(best.id) || '', itemId: reply.itemId}); return reply; }
      if (!reply || RECOVERABLE.has(reply.error)) { t.attempts++; t.nextAt = now() + backoff(t.attempts); log('take-retry', reply?.error || 'TAKE_NO_REPLY'); return null; }
      t.blocked = true; log('take-refused', reply.error); notify('take-refused', {code: reply.error});
      return null;
    } finally { t.inflight = false; }
  }

  function inspect() {
    return Object.freeze({pending: records.filter(r => !r.final).length, inflight,
      records: records.map(r => Object.freeze({n: r.n, encounterId: r.encounterId, win: !!r.win, lost: r.lost, final: r.final, attempts: r.attempts, pickupId: r.pickupId}))});
  }
  return Object.freeze({onRift, pump, takeNear, inspect, dispose() { disposed = true; }});
}
