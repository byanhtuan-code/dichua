// Extraction take: move a server-created ground pickup into the backpack or the pocket (SPEC v3.3 section 3). OFF by default.
// Same contract shape as move (pt-extraction-move.js:75-136): signed cookie account, run session from the sealed token,
// operation key in extraction_ops (action 'take'), three statements in ONE db.batch, each conditional on the previous one's
// changes(): (1) pickup ground->taken under every fence and the count/slot guards, (2) the new carried/pocket box row,
// (3) the stored reply. A pickup of an ended run can never be taken: the SQL requires an active, unpaused run, so no
// terminal batch has to touch pickups. No ledger, price or economy statement exists here.
import { json, soft, body, gameContext, dbError } from './pt-game.js';
import { EXTRACTION_EVENT } from './extraction-config.js';
import { ensureExtractionSchema } from './extraction-schema.js';
import { ZONE_STATE, zoneCap } from './extraction-move-config.js';
import { extractionTakeEnabled, PICKUP_ID, boxIdForPickup, TAKE_FIELDS } from './extraction-take-config.js';

const need = (ok, code) => { if (!ok) throw Error(code); };
const RUN_ID = v => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const SESSION = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : '');
const OPERATION = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : '');
const plain = v => v && typeof v === 'object' && !Array.isArray(v);

/* Shared validation for the run-service port and the native handler. Returns the normalised payload or throws a code. */
export function takePayload(args, sessionId) {
  need(plain(args) && Object.keys(args).every(k => ['runId', 'sessionId', 'action', ...TAKE_FIELDS.take].includes(k)) && (args.action === undefined || args.action === 'take'), 'TAKE_FIELDS');
  need(RUN_ID(args.runId) === args.runId, 'RUN_ID');
  need(typeof args.pickupId === 'string' && PICKUP_ID.test(args.pickupId), 'PICKUP_ID');
  need(args.to === 'backpack' || args.to === 'pocket', 'TAKE_TARGET');
  need(OPERATION(args.operationId), 'OPERATION_ID');
  need(SESSION(sessionId), 'SESSION');
  return { runId: args.runId, sessionId, action: 'take', pickupId: args.pickupId, to: args.to, operationId: args.operationId };
}

async function sha256Hex(text) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');
}
const payloadHash = p => sha256Hex(JSON.stringify([p.pickupId, p.to]));
const opKey = (account, p) => [account, p.sessionId, p.runId, 'take', p.operationId].join('|');

function firstFreeSlot(zone, rows) {
  const used = new Set(rows.filter(r => r.state === ZONE_STATE[zone]).map(r => r.slot));
  for (let i = 0; i < zoneCap(zone); i += 1) if (!used.has(String(i))) return String(i);
  return null;
}

const TAKE_SQL = `UPDATE extraction_pickups SET state='taken', taken_box_id=?, taken_at=?
 WHERE run_id=? AND pickup_id=? AND account_id=? AND state='ground'
 AND EXISTS(SELECT 1 FROM extraction_runs WHERE id=? AND account_id=? AND event=? AND session_id=? AND status='active' AND expires_at>=? AND paused_since IS NULL)
 AND NOT EXISTS(SELECT 1 FROM extraction_closed_sessions WHERE account_id=? AND event=? AND session_id=?)
 AND NOT EXISTS(SELECT 1 FROM extraction_deaths WHERE account_id=? AND event=? AND run_id=?)
 AND (SELECT COUNT(*) FROM extraction_boxes WHERE run_id=? AND state=?) < ?
 AND NOT EXISTS(SELECT 1 FROM extraction_boxes WHERE run_id=? AND state=? AND slot=?)
 AND NOT EXISTS(SELECT 1 FROM extraction_boxes WHERE run_id=? AND box_id=?)`;

const BOX_SQL = `INSERT INTO extraction_boxes(run_id, box_id, tier, x, y, value, item_key, rarity, state, requires_key, key_used, opened_at, slot, ver)
 SELECT run_id, ?, tier, x, y, value, item_key, rarity, ?, 0, 0, ?, ?, 1 FROM extraction_pickups
 WHERE run_id=? AND pickup_id=? AND state='taken' AND taken_box_id=? AND changes()=1`;

/* POST {runId, sessionId, pickupId, to, operationId}. Refusals are soft {ok:false,error}; CONFLICT is 409. */
export async function handleExtractionTake(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (!extractionTakeEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c; if (!account) return soft('signed-out');
    const b = await body(request, 4096);
    let p;
    try { need(plain(b), 'FIELDS'); p = takePayload(b, b.sessionId); } catch (e) { return json(400, { error: 'take-request', code: String(e.message) }); }
    if (!Number.isFinite(now) || now < 0) return json(400, { error: 'clock' });
    await ensureExtractionSchema(db);
    const run = await db.prepare('SELECT * FROM extraction_runs WHERE id=? AND account_id=? AND event=?').bind(p.runId, account, EXTRACTION_EVENT).first();
    if (!run || run.session_id !== p.sessionId) return soft('run');
    const key = opKey(account, p), hash = await payloadHash(p);
    const stored = await db.prepare('SELECT payload_hash, reply_json FROM extraction_ops WHERE op_key=?').bind(key).first();
    if (stored) return stored.payload_hash === hash ? json(200, { ...JSON.parse(stored.reply_json), repeat: true }) : json(409, { ok: false, error: 'CONFLICT' });
    if (run.status !== 'active' || now > run.expires_at) return soft('run');
    if (run.paused_since != null) return soft('paused');
    const state = ZONE_STATE[p.to], cap = zoneCap(p.to), boxId = boxIdForPickup(p.pickupId);
    const rows = (await db.prepare('SELECT box_id, state, slot FROM extraction_boxes WHERE run_id=?').bind(p.runId).all()).results;
    const slot = firstFreeSlot(p.to, rows);
    if (slot === null) return soft(p.to === 'backpack' ? 'backpack-full' : 'pocket-full');
    const reply = { ok: true, runId: p.runId, pickupId: p.pickupId, itemId: boxId, to: { zone: p.to, slot }, version: 1 };
    const out = await db.batch([
      db.prepare(TAKE_SQL).bind(boxId, now, p.runId, p.pickupId, account,
        p.runId, account, EXTRACTION_EVENT, p.sessionId, now, account, EXTRACTION_EVENT, p.sessionId, account, EXTRACTION_EVENT, p.runId,
        p.runId, state, cap, p.runId, state, slot, p.runId, boxId),
      db.prepare(BOX_SQL).bind(boxId, state, now, slot, p.runId, p.pickupId, boxId),
      db.prepare('INSERT INTO extraction_ops(op_key,account_id,run_id,session_id,action,payload_hash,reply_json,nonce,created_at) SELECT ?,?,?,?,?,?,?,(SELECT nonce FROM extraction_runs WHERE id=?),? WHERE changes()=1')
        .bind(key, account, p.runId, p.sessionId, 'take', hash, JSON.stringify(reply), p.runId, now)
    ]).catch(async e => {
      // A concurrent request with the same key committed first: the PRIMARY KEY rolled this whole batch back.
      const again = await db.prepare('SELECT payload_hash FROM extraction_ops WHERE op_key=?').bind(key).first();
      if (again) return null;
      throw e;
    });
    if (out && Number(out[0]?.meta?.changes) === 1 && Number(out[1]?.meta?.changes) === 1 && Number(out[2]?.meta?.changes) === 1) return json(200, reply);
    const raced = await db.prepare('SELECT payload_hash, reply_json FROM extraction_ops WHERE op_key=?').bind(key).first();
    if (raced) return raced.payload_hash === hash ? json(200, { ...JSON.parse(raced.reply_json), repeat: true }) : json(409, { ok: false, error: 'CONFLICT' });
    return soft(await refusalReason(db, account, p, state, cap, boxId, now));
  } catch (e) { return dbError(e); }
}

/* Diagnostics only (after the guarded UPDATE changed nothing). Never writes. */
async function refusalReason(db, account, p, state, cap, boxId, now) {
  const run = await db.prepare('SELECT session_id, status, expires_at, paused_since FROM extraction_runs WHERE id=? AND account_id=? AND event=?').bind(p.runId, account, EXTRACTION_EVENT).first();
  if (!run || run.session_id !== p.sessionId || run.status !== 'active' || now > run.expires_at) return 'run';
  if (await db.prepare('SELECT 1 x FROM extraction_closed_sessions WHERE account_id=? AND event=? AND session_id=?').bind(account, EXTRACTION_EVENT, p.sessionId).first()) return 'closed';
  if (await db.prepare('SELECT 1 x FROM extraction_deaths WHERE account_id=? AND event=? AND run_id=?').bind(account, EXTRACTION_EVENT, p.runId).first()) return 'death';
  if (run.paused_since != null) return 'paused';
  const pickup = await db.prepare('SELECT state FROM extraction_pickups WHERE run_id=? AND pickup_id=? AND account_id=?').bind(p.runId, p.pickupId, account).first();
  if (!pickup || pickup.state !== 'ground') return 'gone';
  if (await db.prepare('SELECT 1 x FROM extraction_boxes WHERE run_id=? AND box_id=?').bind(p.runId, boxId).first()) return 'id-collision';
  const n = (await db.prepare('SELECT COUNT(*) n FROM extraction_boxes WHERE run_id=? AND state=?').bind(p.runId, state).first()).n;
  if (n >= cap) return p.to === 'backpack' ? 'backpack-full' : 'pocket-full';
  return 'slot-occupied';
}
