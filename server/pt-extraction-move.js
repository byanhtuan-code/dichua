// Extraction move/equip/unequip (SPEC v3.1 section 6 G8 + section 8 operation contract). OFF by default.
// One conditional UPDATE moves one item between backpack, pocket and worn; the stored reply (extraction_ops) is written in
// the SAME db.batch, so mutation and reply commit together or not at all. Fences copy the existing drop
// (pt-extraction.js:1017-1022): signed session, active run, expiry, closed-session tombstone, death fact.
import { json, soft, body, gameContext, dbError } from './pt-game.js';
import { EXTRACTION_EVENT } from './extraction-config.js';
import { ensureExtractionSchema } from './extraction-schema.js';
import { EXTRACTION_MOVE_CONFIG as CFG, ZONE_STATE, STATE_ZONE, extractionMoveEnabled, validSlot, zoneCap } from './extraction-move-config.js';

export { extractionMoveEnabled };
export const MOVE_ACTIONS = Object.freeze(['move', 'equip', 'unequip']);
// Wire allowlist delta, merged by the route ONLY when the flag is on (route.mjs).
export const MOVE_FIELDS = Object.freeze({
  move: ['runId', 'itemId', 'from', 'to', 'version', 'operationId', 'qty'],
  equip: ['runId', 'itemId', 'from', 'to', 'version', 'operationId', 'qty'],
  unequip: ['runId', 'itemId', 'from', 'to', 'version', 'operationId', 'qty']
});

// The ops table and the slot/ver columns are part of EXTRACTION_SCHEMA_CORE; kept as a named export for callers.
export async function ensureMoveSchema(db) { await ensureExtractionSchema(db); }

const need = (ok, code) => { if (!ok) throw Error(code); };
const RUN_ID = v => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const SESSION = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : '');
const OPERATION = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : '');
const ITEM = v => (typeof v === 'string' && /^b\d{1,3}$/.test(v) ? v : '');
const plain = v => v && typeof v === 'object' && !Array.isArray(v);

/* Shared validation for the run-service port and the native handler. Returns the normalised payload or throws a code.
   equip = move with to.zone='worn'; unequip = move with from.zone='worn' and (default) to.zone='backpack'. */
export function movePayload(action, args, sessionId) {
  need(MOVE_ACTIONS.includes(action), 'MOVE_ACTION');
  need(RUN_ID(args.runId) === args.runId, 'RUN_ID');
  need(ITEM(args.itemId), 'ITEM_ID');
  need(OPERATION(args.operationId), 'OPERATION_ID');
  need(Number.isSafeInteger(args.version) && args.version >= 0, 'VERSION');
  need(args.qty === undefined || args.qty === 1, 'QTY');
  need(plain(args.from) && plain(args.to === undefined && action === 'unequip' ? {} : args.to), 'ZONES');
  const from = { zone: args.from.zone, slot: args.from.slot === undefined ? '' : args.from.slot };
  const to = { zone: args.to?.zone ?? (action === 'unequip' ? 'backpack' : undefined), slot: args.to?.slot };
  for (const z of [from, to]) need(Object.hasOwn(ZONE_STATE, z.zone), 'ZONE');
  need(Object.keys(args.from).every(k => ['zone', 'slot'].includes(k)) && Object.keys(args.to || {}).every(k => ['zone', 'slot'].includes(k)), 'ZONE_FIELDS');
  need(from.slot === '' || validSlot(from.zone, from.slot), 'FROM_SLOT');
  need(to.slot === undefined || validSlot(to.zone, to.slot), 'TO_SLOT');
  if (action === 'equip') need(to.zone === 'worn', 'EQUIP_TARGET');
  if (action === 'unequip') need(from.zone === 'worn', 'UNEQUIP_SOURCE');
  need(to.zone !== 'worn' || to.slot !== undefined, 'WORN_SLOT_REQUIRED');
  need(!(from.zone === to.zone && from.slot === to.slot), 'NOOP');
  return { runId: args.runId, sessionId, action, itemId: args.itemId, from, to, version: args.version, operationId: args.operationId };
}

async function sha256Hex(text) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');
}
const payloadHash = p => sha256Hex(JSON.stringify([p.itemId, p.from.zone, p.from.slot, p.to.zone, p.to.slot ?? null, p.version]));
const opKey = (account, p) => [account, p.sessionId, p.runId, p.action, p.operationId].join('|');

const MOVE_SQL = `UPDATE extraction_boxes SET state=?, slot=?, ver=ver+1
 WHERE run_id=? AND box_id=? AND state=? AND slot=? AND ver=?
 AND (? <> 'worn' OR item_key LIKE ?)
 AND (SELECT COUNT(*) FROM extraction_boxes c WHERE c.run_id=? AND c.state=? AND c.box_id<>?) < ?
 AND NOT EXISTS(SELECT 1 FROM extraction_boxes o WHERE o.run_id=? AND o.state=? AND o.slot=? AND o.box_id<>? AND o.item_key<>(SELECT item_key FROM extraction_boxes WHERE run_id=? AND box_id=?))
 AND (SELECT COUNT(*) FROM extraction_boxes o WHERE o.run_id=? AND o.state=? AND o.slot=? AND o.box_id<>?) < ?
 AND EXISTS(SELECT 1 FROM extraction_runs WHERE id=? AND account_id=? AND event=? AND session_id=? AND status='active' AND expires_at>=?)
 AND NOT EXISTS(SELECT 1 FROM extraction_closed_sessions WHERE account_id=? AND event=? AND session_id=?)
 AND NOT EXISTS(SELECT 1 FROM extraction_deaths WHERE account_id=? AND event=? AND run_id=?)`;

function firstFreeSlot(zone, rows) {
  const used = new Set(rows.filter(r => r.state === ZONE_STATE[zone]).map(r => r.slot));
  for (let i = 0; i < zoneCap(zone); i += 1) if (!used.has(String(i))) return String(i);
  return null;
}

/* POST {runId, sessionId, action, itemId, from, to, version, operationId}. Refusals are soft {ok:false,error}; CONFLICT is 409. */
export async function handleExtractionMove(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (!extractionMoveEnabled(env)) return json(503, { error: 'disabled' });
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c; if (!account) return soft('signed-out');
    const b = await body(request, 4096);
    let p;
    try {
      need(plain(b) && Object.keys(b).every(k => ['runId', 'sessionId', 'action', ...MOVE_FIELDS.move].includes(k)), 'FIELDS');
      need(SESSION(b.sessionId), 'SESSION');
      p = movePayload(b.action, b, b.sessionId);
    } catch (e) { return json(400, { error: 'move-request', code: String(e.message) }); }
    if (!Number.isFinite(now) || now < 0) return json(400, { error: 'clock' });
    await ensureExtractionSchema(db); await ensureMoveSchema(db);
    // Same pre-read fences as drop (pt-extraction.js:1018): signed session must own the run; status active; not expired.
    const run = await db.prepare('SELECT * FROM extraction_runs WHERE id=? AND account_id=? AND event=?').bind(p.runId, account, EXTRACTION_EVENT).first();
    if (!run || run.session_id !== p.sessionId) return soft('run');
    const key = opKey(account, p), hash = await payloadHash(p);
    const stored = await db.prepare('SELECT payload_hash, reply_json FROM extraction_ops WHERE op_key=?').bind(key).first();
    if (stored) return stored.payload_hash === hash ? json(200, { ...JSON.parse(stored.reply_json), repeat: true }) : json(409, { ok: false, error: 'CONFLICT' });
    if (run.status !== 'active' || now > run.expires_at) return soft('run');
    // Target slot: explicit, else the first free cell (backpack/pocket). The SQL guard below re-checks it.
    const rows = (await db.prepare('SELECT box_id, state, slot FROM extraction_boxes WHERE run_id=?').bind(p.runId).all()).results;
    const toSlot = p.to.slot ?? firstFreeSlot(p.to.zone, rows);
    if (toSlot === null) return soft(p.to.zone === 'backpack' ? 'backpack-full' : p.to.zone + '-full');
    const fromState = ZONE_STATE[p.from.zone], toState = ZONE_STATE[p.to.zone], cap = zoneCap(p.to.zone);
    const reply = { ok: true, runId: p.runId, itemId: p.itemId, action: p.action, from: { zone: p.from.zone, slot: p.from.slot }, to: { zone: p.to.zone, slot: toSlot }, version: p.version + 1 };
    const out = await db.batch([
      db.prepare(MOVE_SQL).bind(toState, toSlot, p.runId, p.itemId, fromState, p.from.slot, p.version, toState, 'gear-' + toSlot + '-%',
        p.runId, toState, p.itemId, cap, p.runId, toState, toSlot, p.itemId, p.runId, p.itemId, p.runId, toState, toSlot, p.itemId, CFG.stackCap,
        p.runId, account, EXTRACTION_EVENT, p.sessionId, now, account, EXTRACTION_EVENT, p.sessionId, account, EXTRACTION_EVENT, p.runId),
      db.prepare('INSERT INTO extraction_ops(op_key,account_id,run_id,session_id,action,payload_hash,reply_json,nonce,created_at) SELECT ?,?,?,?,?,?,?,(SELECT nonce FROM extraction_runs WHERE id=?),? WHERE changes()=1')
        .bind(key, account, p.runId, p.sessionId, p.action, hash, JSON.stringify(reply), p.runId, now)
    ]).catch(async e => {
      // A concurrent request with the same key committed first: the PRIMARY KEY rolled this whole batch back.
      const again = await db.prepare('SELECT payload_hash FROM extraction_ops WHERE op_key=?').bind(key).first();
      if (again) return null;
      throw e;
    });
    if (out && Number(out[0]?.meta?.changes) === 1 && Number(out[1]?.meta?.changes) === 1) return json(200, reply);
    const raced = await db.prepare('SELECT payload_hash, reply_json FROM extraction_ops WHERE op_key=?').bind(key).first();
    if (raced) return raced.payload_hash === hash ? json(200, { ...JSON.parse(raced.reply_json), repeat: true }) : json(409, { ok: false, error: 'CONFLICT' });
    return soft(await refusalReason(db, account, p, toState, toSlot, cap, now));
  } catch (e) { return dbError(e); }
}

/* Diagnostics only (after the guarded UPDATE changed nothing). Never writes. */
async function refusalReason(db, account, p, toState, toSlot, cap, now) {
  const run = await db.prepare('SELECT session_id, status, expires_at FROM extraction_runs WHERE id=? AND account_id=? AND event=?').bind(p.runId, account, EXTRACTION_EVENT).first();
  if (!run || run.session_id !== p.sessionId || run.status !== 'active' || now > run.expires_at) return 'run';
  if (await db.prepare('SELECT 1 x FROM extraction_closed_sessions WHERE account_id=? AND event=? AND session_id=?').bind(account, EXTRACTION_EVENT, p.sessionId).first()) return 'closed';
  if (await db.prepare('SELECT 1 x FROM extraction_deaths WHERE account_id=? AND event=? AND run_id=?').bind(account, EXTRACTION_EVENT, p.runId).first()) return 'death';
  const box = await db.prepare('SELECT state, slot, ver, item_key FROM extraction_boxes WHERE run_id=? AND box_id=?').bind(p.runId, p.itemId).first();
  if (!box || box.state !== ZONE_STATE[p.from.zone] || box.slot !== p.from.slot || box.ver !== p.version) return 'stale';
  if (toState === 'worn' && !box.item_key.startsWith('gear-' + toSlot + '-')) return 'wrong-slot';
  const n = (await db.prepare('SELECT COUNT(*) n FROM extraction_boxes WHERE run_id=? AND state=? AND box_id<>?').bind(p.runId, toState, p.itemId).first()).n;
  if (n >= cap) return p.to.zone === 'backpack' ? 'backpack-full' : p.to.zone + '-full';
  return 'slot-occupied';
}

export { STATE_ZONE };
