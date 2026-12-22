// Extraction pause / resume (SPEC v3.2 s4 contract, kept by v3.3 s6 and v3.4 s4: a paused run survives a hidden tab).
// pause {runId, sessionId, kind: 'backpack'|'map', operationId}   resume {runId, sessionId, operationId}
// Clock model: while a run is paused nothing advances. On resume the run's started_at, expires_at and evac_started_at move
// forward by exactly the paused time, so every existing deadline/window/hold check (all measured from those columns)
// keeps working unchanged and a pause can neither create nor extend an evacuation chance. paused_total_ms adds up the
// intervals. There is NO cap on a pause and NO idle timeout (owner: unlimited pause); a paused run with a live session is
// closed only by start's implicit close, abandon, death, or session close, exactly like an unpaused one.
// Idempotency: key account|session|run|action|operationId in extraction_ops with a payload hash, the same contract as
// move/equip (pt-extraction-move.js): the state change and the stored reply commit in ONE batch.
import { json, soft, body, gameContext, dbError } from './pt-game.js';
import { extractionEnabled, EXTRACTION_EVENT } from './extraction-config.js';
import { ensureExtractionSchema } from './extraction-schema.js';

export const PAUSE_ACTIONS = Object.freeze(['pause', 'resume']);
export const PAUSE_KINDS = Object.freeze(['backpack', 'map']);
export const PAUSE_FIELDS = Object.freeze({
  pause: ['runId', 'kind', 'operationId'],
  resume: ['runId', 'operationId']
});
// Ops the route refuses while the run is paused (the client world is frozen; these are all time- or state-bearing).
export const PAUSED_REFUSED_OPS = Object.freeze(['open', 'evac', 'finish', 'drop', 'move', 'equip', 'unequip', 'take', 'sell']);

const need = (ok, code) => { if (!ok) throw Error(code); };
const RUN_ID = v => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const SESSION = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : '');
const OPERATION = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : '');
const plain = v => v && typeof v === 'object' && !Array.isArray(v);

export function pausePayload(action, args, sessionId) {
  need(PAUSE_ACTIONS.includes(action), 'PAUSE_ACTION');
  need(plain(args) && Object.keys(args).every(k => PAUSE_FIELDS[action].includes(k)), 'FIELDS');
  need(RUN_ID(args.runId) === args.runId, 'RUN_ID');
  need(OPERATION(args.operationId), 'OPERATION_ID');
  if (action === 'pause') need(PAUSE_KINDS.includes(args.kind), 'KIND');
  need(SESSION(sessionId), 'SESSION');
  return { runId: args.runId, sessionId, action, operationId: args.operationId, kind: action === 'pause' ? args.kind : '' };
}

async function sha256Hex(text) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');
}
const opKey = (account, p) => [account, p.sessionId, p.runId, p.action, p.operationId].join('|');
const state = run => ({ paused: run.paused_since != null, pausedSince: run.paused_since == null ? null : Number(run.paused_since), pausedTotalMs: Number(run.paused_total_ms) || 0 });

// The same fences as drop/move: session owns the run, status active, tombstone and death fact absent. Repeated inside the
// winning statement so a concurrent close/death cannot be overtaken.
const FENCE = `id=? AND account_id=? AND event=? AND session_id=? AND status='active'
 AND NOT EXISTS(SELECT 1 FROM extraction_closed_sessions WHERE account_id=? AND event=? AND session_id=?)
 AND NOT EXISTS(SELECT 1 FROM extraction_deaths WHERE account_id=? AND event=? AND run_id=?)`;
const fenceArgs = (p, account) => [p.runId, account, EXTRACTION_EVENT, p.sessionId, account, EXTRACTION_EVENT, p.sessionId, account, EXTRACTION_EVENT, p.runId];
const OPS_INSERT = `INSERT INTO extraction_ops(op_key,account_id,run_id,session_id,action,payload_hash,reply_json,nonce,created_at)
 SELECT ?,?,?,?,?,?,?,(SELECT nonce FROM extraction_runs WHERE id=?),? WHERE changes()=1`;

/* POST /api/extraction/pause|resume through the route. Refusals are soft {ok:false,error}; a key reused with another payload is 409. */
export async function handleExtractionPause(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (!extractionEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c; if (!account) return soft('signed-out');
    const b = await body(request, 4096);
    let p;
    try {
      need(plain(b) && Object.keys(b).every(k => ['sessionId', 'action', ...PAUSE_FIELDS.pause].includes(k)), 'FIELDS');
      const { sessionId, action, ...args } = b;
      p = pausePayload(action, args, sessionId);
    } catch (e) { return json(400, { error: 'pause-request', code: String(e.message) }); }
    if (!Number.isFinite(now) || now < 0) return json(400, { error: 'clock' });
    await ensureExtractionSchema(db);
    const run = await db.prepare('SELECT * FROM extraction_runs WHERE id=? AND account_id=? AND event=?').bind(p.runId, account, EXTRACTION_EVENT).first();
    if (!run || run.session_id !== p.sessionId) return soft('run');
    const key = opKey(account, p), hash = await sha256Hex(JSON.stringify([p.action, p.kind]));
    const stored = await db.prepare('SELECT payload_hash, reply_json FROM extraction_ops WHERE op_key=?').bind(key).first();
    if (stored) return stored.payload_hash === hash ? json(200, { ...JSON.parse(stored.reply_json), repeat: true }) : json(409, { ok: false, error: 'CONFLICT' });
    if (run.status !== 'active') return soft('run');
    if (p.action === 'pause') {
      // A new operationId while already paused is a no-op that reports the stored state: one interval at a time.
      if (run.paused_since != null) return json(200, { ok: true, runId: p.runId, action: 'pause', noop: true, ...state(run) });
      if (now > run.expires_at) return soft('expired');
      const reply = { ok: true, runId: p.runId, action: 'pause', kind: p.kind, paused: true, pausedSince: now, pausedTotalMs: Number(run.paused_total_ms) || 0 };
      const out = await db.batch([
        db.prepare(`UPDATE extraction_runs SET paused_since=? WHERE ${FENCE} AND paused_since IS NULL AND expires_at>=?`).bind(now, ...fenceArgs(p, account), now),
        db.prepare(OPS_INSERT).bind(key, account, p.runId, p.sessionId, p.action, hash, JSON.stringify(reply), p.runId, now)
      ]).catch(async e => { if (await db.prepare('SELECT 1 x FROM extraction_ops WHERE op_key=?').bind(key).first()) return null; throw e; });
      if (out && Number(out[0]?.meta?.changes) === 1 && Number(out[1]?.meta?.changes) === 1) return json(200, reply);
    } else {
      // Not paused: a no-op reply, nothing written.
      if (run.paused_since == null) return json(200, { ok: true, runId: p.runId, action: 'resume', noop: true, ...state(run) });
      const since = Number(run.paused_since), d = Math.max(0, now - since);
      const reply = { ok: true, runId: p.runId, action: 'resume', paused: false, pausedSince: null, pausedTotalMs: (Number(run.paused_total_ms) || 0) + d, shiftedMs: d };
      const out = await db.batch([
        db.prepare(`UPDATE extraction_runs SET started_at=started_at+?, expires_at=expires_at+?,
          evac_started_at=CASE WHEN evac_started_at IS NULL THEN NULL ELSE evac_started_at+? END,
          paused_total_ms=paused_total_ms+?, paused_since=NULL WHERE ${FENCE} AND paused_since=?`).bind(d, d, d, d, ...fenceArgs(p, account), since),
        db.prepare(OPS_INSERT).bind(key, account, p.runId, p.sessionId, p.action, hash, JSON.stringify(reply), p.runId, now)
      ]).catch(async e => { if (await db.prepare('SELECT 1 x FROM extraction_ops WHERE op_key=?').bind(key).first()) return null; throw e; });
      if (out && Number(out[0]?.meta?.changes) === 1 && Number(out[1]?.meta?.changes) === 1) return json(200, reply);
    }
    // The guarded UPDATE changed nothing: a concurrent twin committed first (replay it) or a fence closed the run.
    const raced = await db.prepare('SELECT payload_hash, reply_json FROM extraction_ops WHERE op_key=?').bind(key).first();
    if (raced) return raced.payload_hash === hash ? json(200, { ...JSON.parse(raced.reply_json), repeat: true }) : json(409, { ok: false, error: 'CONFLICT' });
    const fresh = await db.prepare('SELECT * FROM extraction_runs WHERE id=? AND account_id=? AND event=?').bind(p.runId, account, EXTRACTION_EVENT).first();
    if (fresh && fresh.status === 'active' && p.action === 'pause' && fresh.paused_since != null) return json(200, { ok: true, runId: p.runId, action: 'pause', noop: true, ...state(fresh) });
    if (fresh && fresh.status === 'active' && p.action === 'resume' && fresh.paused_since == null) return json(200, { ok: true, runId: p.runId, action: 'resume', noop: true, ...state(fresh) });
    return soft('run');
  } catch (e) { return dbError(e); }
}
