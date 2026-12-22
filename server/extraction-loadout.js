// Extraction hub storage and the gear loadout (1.46 S1/S2). Server-authoritative: the client names item ids, slots, the
// versions and the revision it saw; the server decides ownership, eligibility, prices and every state change.
//
// Item lifecycle (owner rules, DECISIONS 13.11 Q27 and 14.11 Q-EVAC-ITEMS): a stored gear item brought into a run becomes
// extraction_items.state 'loadout' with one extraction_loadout row ('in-run'). When the run ends the server settles it:
//   run 'extracted' (successful evacuation, flagged or not) -> the item is 'stored' again, loadout row 'returned';
//   run 'lost' (death, abandon, session close, implicit close at the next start, swarm) -> item 'burned', row 'burned'.
// Settlement is a pure function of the run's terminal status (which never changes again), so it is idempotent and runs lazily
// at the start of every hub contract (prep, storage, start with gear, hub sale). The base finish and loss batches are untouched.
// Item version = the number of loadout rows of the item (grows by one each time it goes into a run); the storage revision is a
// hash over (id, key, state, version) of every stored or in-run row, so any change by any writer changes it.
import { json, soft } from './pt-game.js';
import { EXTRACTION_EVENT } from './extraction-config.js';
import { EXTRACTION_HUB_POLICY, ensureExtractionHubSchema, describeItem, quoteOf, parseData } from './extraction-hub-config.js';

const OPERATION = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : '');
const REVISION = v => (typeof v === 'string' && /^r[0-9a-f]{16}$/.test(v) ? v : '');
const ID = v => (Number.isSafeInteger(v) && v > 0 ? v : 0);
const VERSION = v => (Number.isSafeInteger(v) && v >= 0 ? v : -1);
export const VERSION_SQL = '(SELECT COUNT(*) FROM extraction_loadout l WHERE l.item_id = extraction_items.id)';
async function sha256Hex(text) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');
}

export function settleStatements(db, account, now) {
  const done = `SELECT l.item_id FROM extraction_loadout l JOIN extraction_runs r ON r.id = l.run_id AND r.account_id = l.account_id AND r.event = l.event
    WHERE l.account_id = ? AND l.event = ? AND l.state = 'in-run' AND r.status IN ('extracted','lost')`;
  return [
    db.prepare(`UPDATE extraction_items SET state = CASE (SELECT r.status FROM extraction_loadout l JOIN extraction_runs r ON r.id = l.run_id
        WHERE l.item_id = extraction_items.id AND l.state = 'in-run') WHEN 'extracted' THEN 'stored' ELSE 'burned' END
      WHERE account_id = ? AND event = ? AND state = 'loadout' AND id IN (${done})`).bind(account, EXTRACTION_EVENT, account, EXTRACTION_EVENT),
    db.prepare(`UPDATE extraction_loadout SET state = CASE (SELECT status FROM extraction_runs WHERE id = extraction_loadout.run_id) WHEN 'extracted' THEN 'returned' ELSE 'burned' END,
        settled_at = ?
      WHERE account_id = ? AND event = ? AND state = 'in-run' AND run_id IN (SELECT id FROM extraction_runs WHERE account_id = ? AND event = ? AND status IN ('extracted','lost'))`)
      .bind(now, account, EXTRACTION_EVENT, account, EXTRACTION_EVENT)
  ];
}
export async function settleLoadouts(db, account, now) {
  await ensureExtractionHubSchema(db);
  await db.batch(settleStatements(db, account, now));
}

/* Every stored or in-run row of the account, oldest first, with its version and (for in-run rows) the run. */
async function rowsOf(db, account) {
  return (await db.prepare(`SELECT id, item_key, state, data, ${VERSION_SQL} AS ver,
      (SELECT l.run_id FROM extraction_loadout l WHERE l.item_id = extraction_items.id AND l.state = 'in-run') AS run_id
    FROM extraction_items WHERE account_id = ? AND event = ? AND state IN ('stored','loadout') ORDER BY id`).bind(account, EXTRACTION_EVENT).all()).results || [];
}
export async function revisionOf(rows) {
  return 'r' + (await sha256Hex(JSON.stringify(rows.map(r => [Number(r.id), r.item_key, r.state, Number(r.ver)])))).slice(0, 16);
}
export async function itemVersion(db, account, itemId) {
  const row = await db.prepare(`SELECT ${VERSION_SQL} AS ver FROM extraction_items WHERE id = ? AND account_id = ? AND event = ?`).bind(itemId, account, EXTRACTION_EVENT).first();
  return row ? Number(row.ver) : -1;
}

/* The storage snapshot behind the 'storage' and 'prep' reads (call settleLoadouts first). gearOnly: S1 lists gear only. */
export async function storageSnapshot(db, account, { gearOnly = false, priorityId, policy = EXTRACTION_HUB_POLICY } = {}) {
  const rows = await rowsOf(db, account), revision = await revisionOf(rows);
  const items = [];
  for (const r of rows) {
    const data = parseData(r.data), d = describeItem(r.item_key, data);
    if (gearOnly && !d.slot) continue;
    items.push({ itemId: Number(r.id), itemKey: r.item_key, category: d.category, rarity: d.rarity, slot: d.slot, version: Number(r.ver),
      state: r.state === 'stored' ? 'stored' : 'in-run', runId: r.state === 'stored' ? null : Number(r.run_id) || null,
      quote: r.state === 'stored' ? quoteOf(data, policy) : null });
  }
  if (priorityId && items.length > policy.listMax) {
    const index = items.findIndex(item => item.itemId === priorityId);
    if (index >= policy.listMax) items.unshift(...items.splice(index, 1));
  }
  return { revision, truncated: items.length > policy.listMax, items: items.slice(0, policy.listMax) };
}

/* ---------- gear on start (S1) ----------
   start {sessionId, gear?: [{slot, itemId, version}], revision?, operationId?}.
   Legacy start: no gear (or an empty list) AND neither revision nor operationId: today's start, unchanged.
   Versioned start: any gear, or a revision or an operationId: revision and operationId are both required, also for an empty
   loadout. The batch opens with ONE claim statement: the operation receipt row is inserted only if the start limits pass, the
   operation has no receipt yet AND the account's whole stored/in-run inventory is still exactly the rows behind the confirmed
   revision (id, key, state and version of every row; the selected gear is among them, checked stored/owned/eligible/current before).
   Every later statement of the batch (implicit close, run, boxes, loadout rows, item flip) is chained on that claim, the claim gets
   the run's reply as the batch's last-but-one statement, and an unfinished claim is removed by the last one. So either all of it
   commits or none of it does, and a refused start leaves the previous run active and every item unchanged. */
export function parseGear(b, policy = EXTRACTION_HUB_POLICY) {
  const empty = b.gear === undefined || (Array.isArray(b.gear) && b.gear.length === 0);
  if (empty && b.revision === undefined && b.operationId === undefined) return { gear: [], legacy: true };
  if (b.gear !== undefined && (!Array.isArray(b.gear) || b.gear.length > policy.slots.length)) return { bad: true };
  const gear = [], slots = new Set(), ids = new Set();
  for (const g of b.gear || []) {
    if (!g || typeof g !== 'object' || Array.isArray(g) || Object.keys(g).some(k => !['slot', 'itemId', 'version'].includes(k))) return { bad: true };
    const itemId = ID(g.itemId), version = VERSION(g.version);
    if (!policy.slots.includes(g.slot) || !itemId || version < 0 || slots.has(g.slot) || ids.has(itemId)) return { bad: true };
    slots.add(g.slot); ids.add(itemId); gear.push({ slot: g.slot, itemId, version });
  }
  const revision = REVISION(b.revision), operationId = OPERATION(b.operationId);
  if (!revision || !operationId) return { bad: true };
  gear.sort((a, z) => (a.slot < z.slot ? -1 : a.slot > z.slot ? 1 : 0));
  return { gear, revision, operationId };
}

const startOpKey = (account, operationId) => [account, 'start-loadout', operationId].join('|');
const startHash = p => sha256Hex(JSON.stringify([p.gear.map(g => [g.slot, g.itemId, g.version]), p.revision]));
/* The stored answer of a versioned start: the reply (repeat), 'op-conflict' (other payload or session), or null (no receipt). */
async function startReceipt(db, { account, sessionId, p }) {
  const stored = await db.prepare('SELECT session_id, payload_hash, reply_json FROM extraction_ops WHERE op_key = ? AND run_id <> 0').bind(startOpKey(account, p.operationId)).first();
  if (!stored) return null;
  if (stored.payload_hash !== await startHash(p) || stored.session_id !== sessionId) return soft('op-conflict');
  return json(200, { ...JSON.parse(stored.reply_json), repeat: true });
}
/* After the event window closed: a committed versioned start still answers its stored receipt (read-only: no settlement, no
   schema write); anything else is null and the caller answers 'closed' as before. */
export async function replayClosedStart(db, { account, sessionId, body: b, policy = EXTRACTION_HUB_POLICY }) {
  const p = parseGear(b, policy);
  if (p.bad || p.legacy) return null;
  try { return await startReceipt(db, { account, sessionId, p }); } catch { return null; }
}

/* The inventory rows behind a revision, as the claim compares them in SQL: 'id|key|state|version' (revisionOf hashes the same). */
const FENCE_ROW = `i.id || '|' || i.item_key || '|' || i.state || '|' || (SELECT COUNT(*) FROM extraction_loadout l WHERE l.item_id = i.id)`;
const fenceRow = r => `${Number(r.id)}|${r.item_key}|${r.state}|${Number(r.ver)}`;

export async function prepareLoadout(db, { account, sessionId, body: b, now, policy = EXTRACTION_HUB_POLICY }) {
  const p = parseGear(b, policy);
  if (p.bad) return { out: json(400, { error: 'gear-request' }) };
  if (p.legacy) return { gear: [], legacy: true };
  await settleLoadouts(db, account, now);
  const opKey = startOpKey(account, p.operationId), hash = await startHash(p);
  const replay = () => startReceipt(db, { account, sessionId, p });
  const prior = await replay(); if (prior) return { out: prior };
  // Precise refusals before any write (a change after this point is caught by the claim's inventory fence in the batch).
  let fence = null;
  const check = async () => {
    const rows = await rowsOf(db, account);
    if ((await revisionOf(rows)) !== p.revision) return 'stale';
    const byId = new Map(rows.map(r => [Number(r.id), r]));
    for (const g of p.gear) {
      const r = byId.get(g.itemId);
      if (!r) {
        const any = await db.prepare('SELECT 1 FROM extraction_items WHERE id = ? AND account_id = ? AND event = ?').bind(g.itemId, account, EXTRACTION_EVENT).first();
        return any ? 'gear-unavailable' : 'gear-unowned';
      }
      if (r.state !== 'stored') return 'gear-unavailable';
      if (describeItem(r.item_key, parseData(r.data)).slot !== g.slot) return 'gear-ineligible';
      if (Number(r.ver) !== g.version) return 'gear-stale';
      g.itemKey = r.item_key;
    }
    fence = rows.map(fenceRow);
    return '';
  };
  const refusal = await check(); if (refusal) return { out: soft(refusal) };
  const loadout = p.gear.map(g => ({ slot: g.slot, itemId: g.itemId, itemKey: g.itemKey }));
  const fenceJson = JSON.stringify(fence), fenceCount = fence.length;
  const RUN = "SELECT id FROM extraction_runs WHERE account_id = ? AND event = ? AND nonce = ? AND status = 'active'";
  // The claim: the caller's start limits + no receipt yet + exactly the inventory of the confirmed revision.
  const claim = (nonce, startGuard, startBind) => db.prepare(`INSERT INTO extraction_ops(op_key, account_id, run_id, session_id, action, payload_hash, reply_json, nonce, created_at)
      SELECT ?, ?, 0, ?, 'start-loadout', ?, '{}', ?, ? WHERE ${startGuard}
        AND NOT EXISTS (SELECT 1 FROM extraction_ops WHERE op_key = ?)
        AND (SELECT COUNT(*) FROM extraction_items i WHERE i.account_id = ? AND i.event = ? AND i.state IN ('stored','loadout')) = ?
        AND (SELECT COUNT(*) FROM extraction_items i WHERE i.account_id = ? AND i.event = ? AND i.state IN ('stored','loadout')
          AND ${FENCE_ROW} IN (SELECT value FROM json_each(?))) = ?`)
    .bind(opKey, account, sessionId, hash, nonce, now, ...startBind, opKey, account, EXTRACTION_EVENT, fenceCount, account, EXTRACTION_EVENT, fenceJson, fenceCount);
  // Appended to the WHERE of the implicit close and of the run INSERT: both happen only under this batch's claim.
  const chainSql = `
          AND EXISTS (SELECT 1 FROM extraction_ops WHERE op_key = ? AND nonce = ?)`;
  const chainBind = nonce => [opKey, nonce];
  const statements = nonce => [
    ...p.gear.map(g => db.prepare(`INSERT INTO extraction_loadout(account_id, event, run_id, item_id, slot, item_key, state, applied_at)
      SELECT ?, ?, id, ?, ?, ?, 'in-run', ? FROM extraction_runs WHERE account_id = ? AND event = ? AND nonce = ? AND status = 'active'`)
      .bind(account, EXTRACTION_EVENT, g.itemId, g.slot, g.itemKey, now, account, EXTRACTION_EVENT, nonce)),
    ...(p.gear.length ? [db.prepare(`UPDATE extraction_items SET state = 'loadout' WHERE account_id = ? AND event = ? AND state = 'stored'
      AND id IN (SELECT item_id FROM extraction_loadout WHERE state = 'in-run' AND run_id = (${RUN}))`).bind(account, EXTRACTION_EVENT, account, EXTRACTION_EVENT, nonce)] : []),
    db.prepare(`UPDATE extraction_ops SET
        reply_json = (SELECT json_object('ok', json('true'), 'runId', id, 'startedAt', started_at, 'expiresAt', expires_at, 'loadout', json(?), 'operationId', ?)
          FROM extraction_runs WHERE account_id = ? AND event = ? AND nonce = ? AND status = 'active'),
        run_id = (${RUN})
      WHERE op_key = ? AND nonce = ? AND EXISTS (${RUN})`)
      .bind(JSON.stringify(loadout), p.operationId, account, EXTRACTION_EVENT, nonce, account, EXTRACTION_EVENT, nonce, opKey, nonce, account, EXTRACTION_EVENT, nonce),
    db.prepare('DELETE FROM extraction_ops WHERE op_key = ? AND nonce = ? AND run_id = 0').bind(opKey, nonce)
  ];
  // After a refused run INSERT: a twin of this operation committed first (stored reply), or the inventory changed (precise
  // refusal), or the base start limits refused it ('too-often', the caller's own answer).
  const after = async () => { const again = await replay(); if (again) return again; const why = await check(); return why ? soft(why) : null; };
  return { gear: p.gear, loadout, claim, chainSql, chainBind, statements, after, operationId: p.operationId };
}

/* The run view's brought gear (only while EXTRACTION_PREP_ENABLED). */
export async function loadoutOf(db, runId) {
  return ((await db.prepare('SELECT slot, item_id, item_key, state FROM extraction_loadout WHERE run_id = ? ORDER BY slot').bind(runId).all()).results || [])
    .map(r => ({ slot: r.slot, itemId: Number(r.item_id), itemKey: r.item_key, state: r.state }));
}
