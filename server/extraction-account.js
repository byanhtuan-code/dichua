// 1.46 Extraction account hooks for the account link, the automatic Telegram transfer and the password-provider transfer.
// Kept apart from pt-extraction.js so the account modules (pt-telegram.js, pt-link.js, w3-11-password-provider.js) can import it
// without an import cycle: this module imports only extraction-config.js and pt-extraction-terminal.js (no pt-game.js).
//
// Policy = the reviewed run-clear account link policy (server/run-clear-account.js, reports/RUN-CLEAR-PROOF-146-20261119):
//   - every Extraction row of the source account moves to the target INSIDE THE CALLER'S BATCH (one D1 transaction with the
//     account move itself: either the whole account moved with its Extraction rows, or nothing did);
//   - `keep` (required) names the line that continues: 'source' or 'target'. The discarded line's live run is ended first, as
//     an abandon (the shared loss statements: status lost, its pocket copied once), so a stale tab of that line can never finish,
//     sell or open in it after the link, and its brought gear settles as burned. The kept line's live run stays live;
//   - history of both lines stays (runs, boxes, receipts, ledger, items, deaths, open operations, rift receipts, loadout rows);
//     balance and Storage are the rows of both lines (each row moves once, never copied). Totals (extraction_players) are
//     added together because the runs they count are now on one account; best_run_id keeps the better run;
//   - per-account unique keys never collide on the target: a discarded-line row whose key the kept line also holds gets a
//     server-only key ('linked:<rowid>:' + key; ':' never passes a client id check), and the discarded line's per-day market
//     receipts (ledger 'market-buy'/'market-refresh', bought items 'buy:...') are renamed the same way, so they cannot block the
//     kept line's own offers of the same day. The discarded line's offers (extraction_market, extraction_market_days) are
//     dropped: no money or item lives in them. Pending operation receipts of the kept line are re-keyed to the target account,
//     so its in-flight retries (same operationId) still find their stored reply after the link.
// A table that does not exist (migration not applied) is skipped; callers pass the set of existing table names.
import { EXTRACTION_EVENT } from './extraction-config.js';
import { lostStatements } from './pt-extraction-terminal.js';

/* Every Extraction table that holds an account id (extraction_boxes follows its run by run_id). */
export const EXTRACTION_ACCOUNT_TABLES = Object.freeze([
  'extraction_runs', 'extraction_items', 'extraction_open_operations', 'extraction_closed_sessions', 'extraction_deaths', 'extraction_ops',
  'extraction_ledger', 'extraction_players', 'extraction_pickups', 'extraction_rift_encounters', 'extraction_rift_receipts',
  'extraction_loadout', 'extraction_market', 'extraction_market_days', 'extraction_claims', 'extraction_dupes'
]);

/* The existing tables, for callers that do not already hold that set. */
export async function extractionAccountTables(db) {
  return new Set(((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results || []).map(r => r.name));
}

const LINKED = col => `'linked:' || rowid || ':' || ${col}`;

export function extractionAccountLinkStatements(db, { target, source, keep, now, tables }) {
  if (keep !== 'source' && keep !== 'target') throw new Error('extraction link: keep must be source or target');
  if (!source || !target || source === target) throw new Error('extraction link: source and target must differ');
  if (!(tables instanceof Set)) throw new Error('extraction link: tables required');
  const [kept, lost] = keep === 'source' ? [source, target] : [target, source];
  const has = t => tables.has(t), out = [];
  const add = (sql, ...bind) => out.push(db.prepare(sql).bind(...bind));
  // 1. The discarded line's live run ends as an abandon (same loss statements as /abandon; the link counts no progress for it).
  if (has('extraction_runs') && has('extraction_items') && has('extraction_boxes')) {
    out.push(...lostStatements(db, { account: lost, nonce: 'link-' + crypto.randomUUID().replace(/-/g, ''), now, withWindow: false, payout: false,
      where: "account_id = ? AND event = ? AND status = 'active'", bind: [lost, EXTRACTION_EVENT] }));
  }
  // 2. Discarded-line keys that would collide on the target, and its per-day market receipts, get server-only keys.
  if (has('extraction_items')) {
    add(`UPDATE extraction_items SET source_ref = ${LINKED('source_ref')} WHERE account_id = ? AND source_ref IS NOT NULL
      AND (substr(source_ref, 1, 4) = 'buy:' OR source_ref IN (SELECT source_ref FROM extraction_items WHERE account_id = ? AND source_ref IS NOT NULL))`, lost, kept);
  }
  if (has('extraction_ledger')) {
    add(`UPDATE extraction_ledger SET ref = ${LINKED('ref')} WHERE account_id = ?
      AND (reason IN ('market-buy','market-refresh') OR EXISTS (SELECT 1 FROM extraction_ledger k WHERE k.account_id = ? AND k.event = extraction_ledger.event
        AND k.reason = extraction_ledger.reason AND k.ref = extraction_ledger.ref))`, lost, kept);
  }
  if (has('extraction_deaths')) {
    add(`UPDATE extraction_deaths SET operation_id = ${LINKED('operation_id')} WHERE account_id = ?
      AND EXISTS (SELECT 1 FROM extraction_deaths k WHERE k.account_id = ? AND k.event = extraction_deaths.event AND k.operation_id = extraction_deaths.operation_id)`, lost, kept);
  }
  if (has('extraction_dupes')) {
    add(`UPDATE extraction_dupes SET idem = ${LINKED('idem')} WHERE account_id = ?
      AND EXISTS (SELECT 1 FROM extraction_dupes k WHERE k.account_id = ? AND k.event = extraction_dupes.event AND k.idem = extraction_dupes.idem)`, lost, kept);
  }
  // 3. Offers: the kept line's stay, the discarded line's go.
  for (const t of ['extraction_market', 'extraction_market_days']) if (has(t)) add(`DELETE FROM ${t} WHERE account_id = ?`, lost);
  // 4. Totals of both lines on the target.
  if (has('extraction_players')) {
    add(`INSERT INTO extraction_players(account_id, event, earned, runs, evacs, boxes, vaults, night_evacs, best_run_id, flags)
      SELECT ?, event, earned, runs, evacs, boxes, vaults, night_evacs, best_run_id, flags FROM extraction_players WHERE account_id = ? AND true
      ON CONFLICT(account_id, event) DO UPDATE SET earned = earned + excluded.earned, runs = runs + excluded.runs, evacs = evacs + excluded.evacs,
        boxes = boxes + excluded.boxes, vaults = vaults + excluded.vaults, night_evacs = night_evacs + excluded.night_evacs,
        best_run_id = CASE WHEN COALESCE((SELECT value FROM extraction_runs WHERE id = excluded.best_run_id), -1)
            > COALESCE((SELECT value FROM extraction_runs WHERE id = extraction_players.best_run_id), -1) THEN excluded.best_run_id ELSE extraction_players.best_run_id END,
        flags = CASE WHEN ? = 'source' THEN COALESCE(NULLIF(excluded.flags, ''), extraction_players.flags) ELSE COALESCE(NULLIF(extraction_players.flags, ''), excluded.flags) END`,
    target, source, keep);
    add('DELETE FROM extraction_players WHERE account_id = ?', source);
  }
  // 5. Tombstones and claims mean the same on either account: one row is enough.
  for (const t of ['extraction_closed_sessions', 'extraction_claims']) {
    if (!has(t)) continue;
    add(`UPDATE OR IGNORE ${t} SET account_id = ? WHERE account_id = ?`, target, source);
    add(`DELETE FROM ${t} WHERE account_id = ?`, source);
  }
  // 6. Operation receipts: the kept source line's keys follow the account; the discarded line's stay as they were (orphaned).
  if (has('extraction_ops')) {
    if (kept === source) {
      const rekey = `? || substr(op_key, ?)`, own = `substr(op_key, 1, ?) = ?`, rk = [target + '|', source.length + 2], ow = [source.length + 1, source + '|'];
      // A discarded target receipt under the same key steps aside first, so the kept one takes the key (plain UPDATE, no IGNORE).
      add(`UPDATE extraction_ops SET op_key = ${LINKED('op_key')} WHERE account_id = ?
        AND op_key IN (SELECT ${rekey} FROM extraction_ops WHERE account_id = ? AND ${own})`, target, ...rk, source, ...ow);
      add(`UPDATE extraction_ops SET op_key = ${rekey} WHERE account_id = ? AND ${own}`, ...rk, source, ...ow);
    }
    add('UPDATE extraction_ops SET account_id = ? WHERE account_id = ?', target, source);
  }
  // 7. Everything else moves as it is (plain UPDATE: a conflict left after step 2 is a broken invariant and refuses the whole link).
  for (const t of ['extraction_runs', 'extraction_items', 'extraction_open_operations', 'extraction_deaths', 'extraction_ledger', 'extraction_pickups',
    'extraction_rift_encounters', 'extraction_rift_receipts', 'extraction_loadout', 'extraction_market', 'extraction_market_days', 'extraction_dupes']) {
    if (has(t)) add(`UPDATE ${t} SET account_id = ? WHERE account_id = ?`, target, source);
  }
  return out;
}
