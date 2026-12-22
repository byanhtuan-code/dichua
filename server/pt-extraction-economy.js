// Extraction sales (SPEC v3.5 section 3 and v3.6 section 4; PLAN extraction-k1-economy-20261114). OFF twice: the event flag
// and EXTRACTION_PAYOUT_ENABLED. Both sales need a price from rules.salePricesByRarity, which ships EMPTY (AWAITING OWNER,
// rule #10): with the shipped config every sale is refused ('price-unset') before any write. No number lives in this file.
//
//   sell {runId, itemId, version, operationId}   run side: the backpack box becomes 'sold' and the run's sold balance grows;
//                                                the balance is paid only by finish and zeroed by every loss (pt-extraction.js).
//   hubsell {itemId, version, operationId}       hub side: the stored item is removed and the price is paid at once into the one
//                                                wallet, ledger key (account, event, 'hub-sale', operationId).
// Both are one db.batch whose statements chain on changes() (the pattern of move/equip, pt-extraction-move.js:75-113): the
// extraction_ops row (PRIMARY KEY op_key) is written in the same batch, so a replay or a concurrent twin either hits the key and
// rolls the whole batch back, or finds nothing left to change; money and state commit together or not at all.
import { json, soft, body, gameContext, dbError } from './pt-game.js';
import { EXTRACTION_EVENT, isShoreRun, extractionEnabled, extractionPayoutEnabled, extractionRules } from './extraction-config.js';
import { ensureExtractionSchema } from './extraction-schema.js';
import { extractionStorageEnabled, quoteOf, parseData } from './extraction-hub-config.js';
import { settleLoadouts, itemVersion } from './extraction-loadout.js';

export const SELL_FIELDS = Object.freeze(['runId', 'itemId', 'version', 'operationId']);
export const HUBSELL_FIELDS = Object.freeze(['itemId', 'version', 'operationId']);
// 1.46 S2 (EXTRACTION_STORAGE_ENABLED): the client may also quote the price it showed; a different server price is refused.
export const HUBSELL_FIELDS_STORAGE = Object.freeze([...HUBSELL_FIELDS, 'quote']);
const RUN_ID = v => (Number.isSafeInteger(v) && v > 0 ? v : 0);
const SESSION = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : '');
const OPERATION = v => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v) ? v : '');
const BOX = v => (typeof v === 'string' && /^b\d{1,3}$/.test(v) ? v : '');
const ITEM_ID = v => (Number.isSafeInteger(v) && v > 0 ? v : 0);
const VERSION = v => (Number.isSafeInteger(v) && v >= 0 ? v : -1);
const priceOf = (rules, rarity) => {
  const table = rules && rules.salePricesByRarity, p = table && Object.hasOwn(table, rarity) ? table[rarity] : undefined;
  return Number.isSafeInteger(p) && p > 0 ? p : 0;
};
async function sha256Hex(text) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function balance(db, account) {
  const row = await db.prepare('SELECT COALESCE(SUM(delta),0) AS n FROM extraction_ledger WHERE account_id = ? AND event = ?').bind(account, EXTRACTION_EVENT).first();
  return Number(row && row.n) || 0;
}
const stale = e => /UNIQUE|PRIMARY KEY|constraint/i.test(String(e && e.message));

async function open(request, env, now, cfg, fields) {
  if (!extractionEnabled(env)) return { out: json(503, { error: 'disabled' }) };
  if (request.method !== 'POST') return { out: json(405, { error: 'method' }) };
  if (!extractionPayoutEnabled(env)) return { out: soft('payout-disabled') };
  const c = await gameContext(request, env, now, cfg); if (c.error) return { out: c.error };
  if (!c.account) return { out: soft('signed-out') };
  const b = await body(request, 4096);
  if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => ![...fields, 'sessionId'].includes(k))) return { out: json(400, { error: 'bad-request' }) };
  if (!Number.isFinite(now) || now < 0) return { out: json(400, { error: 'clock' }) };
  await ensureExtractionSchema(c.db);
  return { c, b };
}

export async function handleExtractionSell(request, env, { now = Date.now(), cfg = null, rules: overrides } = {}) {
  try {
    const o = await open(request, env, now, cfg, SELL_FIELDS); if (o.out) return o.out;
    const { db, account } = o.c, b = o.b, rules = extractionRules(overrides);
    const runId = RUN_ID(b.runId), itemId = BOX(b.itemId), operationId = OPERATION(b.operationId), version = VERSION(b.version), sessionId = SESSION(b.sessionId);
    if (!runId || !itemId || !operationId || version < 0 || !sessionId) return json(400, { error: 'sell-request' });
    const run = await db.prepare('SELECT * FROM extraction_runs WHERE id = ? AND account_id = ? AND event = ?').bind(runId, account, EXTRACTION_EVENT).first();
    if (!run || run.session_id !== sessionId) return soft('run');
    const key = [account, sessionId, runId, 'sell', operationId].join('|'), hash = await sha256Hex(JSON.stringify([itemId, version]));
    const same = async repeat => {
      const stored = await db.prepare('SELECT payload_hash, reply_json FROM extraction_ops WHERE op_key = ?').bind(key).first();
      if (!stored) return null;
      const sold = Number((await db.prepare('SELECT run_sold_tokens FROM extraction_runs WHERE id = ?').bind(runId).first()).run_sold_tokens);
      return stored.payload_hash === hash ? json(200, { ...JSON.parse(stored.reply_json), repeat, runSold: sold }) : soft('op-conflict');
    };
    const prior = await same(true); if (prior) return prior;
    if (run.status !== 'active' || now > run.expires_at) return soft('run');
    const box = await db.prepare('SELECT state, ver, rarity FROM extraction_boxes WHERE run_id = ? AND box_id = ?').bind(runId, itemId).first();
    // A twin of this very operation may have committed between the pre-read above and this read (real D1 runs requests truly
    // concurrently): the box is then 'sold', and the right answer is the stored reply, not a refusal.
    if (!box || box.state !== 'carried' || box.ver !== version) return (await same(true)) || soft('item');
    const price = isShoreRun(run) ? 0 : priceOf(rules, box.rarity);
    if (!price) return soft('price-unset');
    const reply = { ok: true, runId, itemId, price, version: version + 1 };
    let mine = false;
    try {
      const out = await db.batch([
        db.prepare(`UPDATE extraction_boxes SET state = 'sold', ver = ver + 1 WHERE run_id = ? AND box_id = ? AND state = 'carried' AND ver = ?
          AND EXISTS (SELECT 1 FROM extraction_runs WHERE id = ? AND account_id = ? AND event = ? AND session_id = ? AND status = 'active' AND expires_at >= ? AND paused_since IS NULL)
          AND NOT EXISTS (SELECT 1 FROM extraction_closed_sessions WHERE account_id = ? AND event = ? AND session_id = ?)
          AND NOT EXISTS (SELECT 1 FROM extraction_deaths WHERE account_id = ? AND event = ? AND run_id = ?)`)
          .bind(runId, itemId, version, runId, account, EXTRACTION_EVENT, sessionId, now, account, EXTRACTION_EVENT, sessionId, account, EXTRACTION_EVENT, runId),
        db.prepare(`INSERT INTO extraction_ops(op_key, account_id, run_id, session_id, action, payload_hash, reply_json, nonce, created_at)
          SELECT ?, ?, ?, ?, 'sell', ?, ?, (SELECT nonce FROM extraction_runs WHERE id = ?), ? WHERE changes() = 1`)
          .bind(key, account, runId, sessionId, hash, JSON.stringify(reply), runId, now),
        db.prepare(`UPDATE extraction_runs SET run_sold_tokens = run_sold_tokens + ? WHERE id = ? AND account_id = ? AND event = ? AND status = 'active' AND changes() = 1`)
          .bind(price, runId, account, EXTRACTION_EVENT)
      ]);
      mine = Number(out && out[1] && out[1].meta && out[1].meta.changes) === 1;   // this batch wrote the op row
    } catch (e) {
      // A concurrent request with the same key committed first: the PRIMARY KEY rolled this whole batch back.
      if (stale(e)) { const again = await same(true); if (again) return again; }
      throw e;
    }
    return (await same(!mine)) || soft('sell-refused');
  } catch (e) { return dbError(e); }
}

export async function handleExtractionHubSell(request, env, { now = Date.now(), cfg = null, rules: overrides } = {}) {
  try {
    // 1.46 S2: with EXTRACTION_STORAGE_ENABLED the price is SELL_PCT of the server-recorded item value (extraction-hub-config.js),
    // the item version is required and guarded in the delete, and a returned loadout is settled first. OFF: the base path below.
    const hub = extractionStorageEnabled(env);
    const o = await open(request, env, now, cfg, hub ? HUBSELL_FIELDS_STORAGE : HUBSELL_FIELDS); if (o.out) return o.out;
    const { db, account } = o.c, b = o.b, rules = extractionRules(overrides);
    if (b.sessionId !== undefined && !SESSION(b.sessionId)) return json(400, { error: 'hubsell-request' });
    const itemId = ITEM_ID(b.itemId), operationId = OPERATION(b.operationId), version = b.version === undefined ? (hub ? -1 : 0) : VERSION(b.version);
    if (!itemId || !operationId || version < 0) return json(400, { error: 'hubsell-request' });
    if (hub && b.quote !== undefined && !(Number.isSafeInteger(b.quote) && b.quote > 0)) return json(400, { error: 'hubsell-request' });
    if (hub) await settleLoadouts(db, account, now);
    // `version` is accepted for the wire contract but extraction_items has no version column: the guard is id + state 'stored'
    // (a stored item row only ever changes by being removed), and it is not part of the payload hash.
    const key = [account, 'hub-sale', operationId].join('|'), hash = await sha256Hex(JSON.stringify([itemId]));
    const same = async repeat => {
      const stored = await db.prepare('SELECT payload_hash, reply_json FROM extraction_ops WHERE op_key = ?').bind(key).first();
      if (!stored) return null;
      return stored.payload_hash === hash ? json(200, { ...JSON.parse(stored.reply_json), repeat, balance: await balance(db, account) }) : soft('op-conflict');
    };
    const prior = await same(true); if (prior) return prior;
    const item = await db.prepare('SELECT item_key, state, data FROM extraction_items WHERE id = ? AND account_id = ? AND event = ?').bind(itemId, account, EXTRACTION_EVENT).first();
    if (!item || item.state !== 'stored') return soft('item');
    const data = parseData(item.data);
    const price = data.route === 'shore' ? 0 : hub ? quoteOf(data) || 0 : priceOf(rules, Number(data.rarity));
    if (!price) return soft('price-unset');
    if (hub && (await itemVersion(db, account, itemId)) !== version) return soft('stale');
    if (hub && b.quote !== undefined && b.quote !== price) return soft('stale-quote');
    const reply = { ok: true, itemId, price };
    let mine = false;
    try {
      const out = await db.batch([
        hub
          ? db.prepare(`DELETE FROM extraction_items WHERE id = ? AND account_id = ? AND event = ? AND state = 'stored'
              AND (SELECT COUNT(*) FROM extraction_loadout l WHERE l.item_id = extraction_items.id) = ?`).bind(itemId, account, EXTRACTION_EVENT, version)
          : db.prepare(`DELETE FROM extraction_items WHERE id = ? AND account_id = ? AND event = ? AND state = 'stored'`).bind(itemId, account, EXTRACTION_EVENT),
        db.prepare(`INSERT INTO extraction_ops(op_key, account_id, run_id, session_id, action, payload_hash, reply_json, nonce, created_at)
          SELECT ?, ?, 0, '', 'hubsell', ?, ?, '', ? WHERE changes() = 1`).bind(key, account, hash, JSON.stringify(reply), now),
        // No ON CONFLICT here on purpose: a ledger key clash must abort the batch (the delete rolls back) rather than skip the payout.
        db.prepare(`INSERT INTO extraction_ledger(account_id, event, delta, reason, ref, at) SELECT ?, ?, ?, 'hub-sale', ?, ? WHERE changes() = 1`)
          .bind(account, EXTRACTION_EVENT, price, operationId, now)
      ]);
      mine = Number(out && out[1] && out[1].meta && out[1].meta.changes) === 1;   // this batch wrote the op row
    } catch (e) {
      if (stale(e)) { const again = await same(true); if (again) return again; }
      throw e;
    }
    return (await same(!mine)) || soft('item');
  } catch (e) { return dbError(e); }
}
