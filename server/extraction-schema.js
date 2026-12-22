// Extraction (Amber Ebb) D1 schema. Additive tables only; existing tables, including saves, are never altered.
// WAVE SPLIT (owner batch 1 pending): EXTRACTION_SCHEMA_CORE holds the tables the routed run/session operations use
// (runs, boxes, items, open operations, closed-session tombstones, death facts). EXTRACTION_SCHEMA_ECONOMY (wallet ledger,
// progress, claims, market, dupes, board index) is NOT created by ensureExtractionSchema and is NOT in the migration:
// it stays here, unused, until the owner decides currency, payouts, sale and prices.
// extraction_boxes carries slot/ver and extraction_ops stores operation replies (move/equip, pause/resume) so the SQL
// migration equals this list exactly. extraction_runs carries the pause clock (paused_since, paused_total_ms).
export const EXTRACTION_SCHEMA_CORE = Object.freeze([
  `CREATE TABLE IF NOT EXISTS extraction_deaths(account_id TEXT NOT NULL,event TEXT NOT NULL,run_id INTEGER NOT NULL,session_id TEXT NOT NULL,operation_id TEXT NOT NULL,payload TEXT NOT NULL,event_id TEXT NOT NULL UNIQUE,at INTEGER NOT NULL,PRIMARY KEY(account_id,event,run_id),UNIQUE(account_id,event,operation_id))`,
  `CREATE TABLE IF NOT EXISTS extraction_closed_sessions (account_id TEXT NOT NULL, event TEXT NOT NULL, session_id TEXT NOT NULL, closed_at INTEGER NOT NULL, PRIMARY KEY(account_id,event,session_id))`,
  `CREATE TABLE IF NOT EXISTS extraction_open_operations (account_id TEXT NOT NULL, event TEXT NOT NULL, run_id INTEGER NOT NULL, session_id TEXT NOT NULL, op_id TEXT NOT NULL, payload TEXT NOT NULL, nonce TEXT NOT NULL UNIQUE, box_id TEXT NOT NULL, box_type TEXT NOT NULL, key_item_id INTEGER UNIQUE, key_item_key TEXT, committed_at INTEGER NOT NULL, revision INTEGER NOT NULL, receipt TEXT, proof INTEGER NOT NULL DEFAULT 1 CHECK(proof = 1), PRIMARY KEY(account_id,event,run_id,op_id), UNIQUE(run_id,box_id), UNIQUE(run_id,revision))`,
  `CREATE TABLE IF NOT EXISTS extraction_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL, account_id TEXT NOT NULL, session_id TEXT NOT NULL DEFAULT '', seed INTEGER NOT NULL DEFAULT 0, started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, finished_at INTEGER, status TEXT NOT NULL DEFAULT 'active', window INTEGER NOT NULL DEFAULT 0, value INTEGER NOT NULL DEFAULT 0, stats_json TEXT NOT NULL DEFAULT '{}', evac_started_at INTEGER, evac_window INTEGER NOT NULL DEFAULT 0, finish_receipt TEXT, flags TEXT NOT NULL DEFAULT '', nonce TEXT NOT NULL DEFAULT '', paused_since INTEGER, paused_total_ms INTEGER NOT NULL DEFAULT 0, run_sold_tokens INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS extraction_runs_account ON extraction_runs(account_id, started_at DESC)`,
  `CREATE TABLE IF NOT EXISTS extraction_boxes (run_id INTEGER NOT NULL, box_id TEXT NOT NULL, tier TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, value INTEGER NOT NULL DEFAULT 0, item_key TEXT NOT NULL DEFAULT '', rarity INTEGER NOT NULL DEFAULT 1, state TEXT NOT NULL DEFAULT 'sealed', requires_key INTEGER NOT NULL DEFAULT 0, key_used INTEGER NOT NULL DEFAULT 0, opened_at INTEGER, slot TEXT NOT NULL DEFAULT '', ver INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(run_id, box_id))`,
  `CREATE INDEX IF NOT EXISTS extraction_boxes_state ON extraction_boxes(run_id, state)`,
  `CREATE TABLE IF NOT EXISTS extraction_items (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, event TEXT NOT NULL, item_key TEXT NOT NULL, slot TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'stored', data TEXT NOT NULL DEFAULT '{}', source_ref TEXT, at INTEGER NOT NULL, UNIQUE(account_id, source_ref))`,
  `CREATE INDEX IF NOT EXISTS extraction_items_account ON extraction_items(account_id, state)`
,
  `CREATE TABLE IF NOT EXISTS extraction_ops (op_key TEXT PRIMARY KEY, account_id TEXT NOT NULL, run_id INTEGER NOT NULL, session_id TEXT NOT NULL, action TEXT NOT NULL, payload_hash TEXT NOT NULL, reply_json TEXT NOT NULL, nonce TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS extraction_ops_run ON extraction_ops(run_id)`,
  `CREATE TABLE IF NOT EXISTS extraction_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, event TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE(account_id, event, reason, ref))`,
  `CREATE INDEX IF NOT EXISTS extraction_ledger_account ON extraction_ledger(account_id, event)`,
  `CREATE TABLE IF NOT EXISTS extraction_players (account_id TEXT NOT NULL, event TEXT NOT NULL, earned INTEGER NOT NULL DEFAULT 0, runs INTEGER NOT NULL DEFAULT 0, evacs INTEGER NOT NULL DEFAULT 0, boxes INTEGER NOT NULL DEFAULT 0, vaults INTEGER NOT NULL DEFAULT 0, night_evacs INTEGER NOT NULL DEFAULT 0, best_run_id INTEGER, flags TEXT NOT NULL DEFAULT '', PRIMARY KEY(account_id, event))`,
  `CREATE TABLE IF NOT EXISTS extraction_pickups (run_id INTEGER NOT NULL, pickup_id TEXT NOT NULL, account_id TEXT NOT NULL, tier TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, value INTEGER NOT NULL DEFAULT 0, item_key TEXT NOT NULL DEFAULT '', rarity INTEGER NOT NULL DEFAULT 1, source TEXT NOT NULL DEFAULT 'drop', src_box_id TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'ground' CHECK(state IN ('ground','taken')), taken_box_id TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, taken_at INTEGER, PRIMARY KEY(run_id, pickup_id))`,
  `CREATE INDEX IF NOT EXISTS extraction_pickups_run ON extraction_pickups(run_id, state)`
]);
export const EXTRACTION_SCHEMA_ECONOMY = Object.freeze([
  `CREATE INDEX IF NOT EXISTS extraction_runs_board ON extraction_runs(status, value DESC, finished_at ASC)`,
  `CREATE TABLE IF NOT EXISTS extraction_claims (account_id TEXT NOT NULL, event TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, reward TEXT NOT NULL DEFAULT '{}', at INTEGER NOT NULL, PRIMARY KEY(account_id, event, kind, key))`,
  `CREATE TABLE IF NOT EXISTS extraction_market (account_id TEXT NOT NULL, event TEXT NOT NULL, day TEXT NOT NULL, slot INTEGER NOT NULL, item_key TEXT NOT NULL, price INTEGER NOT NULL, sold INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}', PRIMARY KEY(account_id, event, day, slot))`,
  `CREATE INDEX IF NOT EXISTS extraction_market_account ON extraction_market(account_id, day)`,
  `CREATE TABLE IF NOT EXISTS extraction_market_days (account_id TEXT NOT NULL, event TEXT NOT NULL, day TEXT NOT NULL, refresh_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(account_id, event, day))`,
  `CREATE TABLE IF NOT EXISTS extraction_dupes (account_id TEXT NOT NULL, event TEXT NOT NULL, idem TEXT NOT NULL, token TEXT NOT NULL, dex INTEGER NOT NULL, shiny INTEGER NOT NULL DEFAULT 0, rarity INTEGER NOT NULL, qty INTEGER NOT NULL, stars INTEGER NOT NULL DEFAULT 0, shards INTEGER NOT NULL DEFAULT 0, caches INTEGER NOT NULL DEFAULT 0, day TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', flags TEXT NOT NULL DEFAULT '', rev_before INTEGER NOT NULL DEFAULT 0, rev_after INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, done_at INTEGER, PRIMARY KEY(account_id, event, idem))`,
  `CREATE INDEX IF NOT EXISTS extraction_dupes_day ON extraction_dupes(account_id, event, day)`,
  `CREATE INDEX IF NOT EXISTS extraction_dupes_state ON extraction_dupes(account_id, state)`
]);
// Back-compat name: what ensureExtractionSchema creates.
export const EXTRACTION_SCHEMA = EXTRACTION_SCHEMA_CORE;

// Tables a deleted cloud save takes with it. extraction_boxes has no account column: it follows extraction_runs.
// extraction_ops (move/pause replies) has an account_id column and is deleted with the rest.
export const EXTRACTION_TABLES = Object.freeze(['extraction_runs', 'extraction_items', 'extraction_open_operations', 'extraction_closed_sessions', 'extraction_deaths', 'extraction_ops', 'extraction_ledger', 'extraction_players', 'extraction_pickups']);

const ready = new WeakSet();
export async function ensureExtractionSchema(db) {
  if (ready.has(db)) return;
  await db.batch(EXTRACTION_SCHEMA_CORE.map(sql => db.prepare(sql)));
  ready.add(db);
}

/* Delete statements for a removed account. Boxes go first because they are found through their runs. Only CORE tables are
   named: a missing table aborts the whole atomic batch, so the list must be exactly what ensureExtractionSchema creates.
   The caller wraps this in try/catch so a database from before the migration still deletes the rest of the account. */
export function extractionDeleteStatements(db, account) {
  return [
    db.prepare('DELETE FROM extraction_boxes WHERE run_id IN (SELECT id FROM extraction_runs WHERE account_id = ?)').bind(account),
    ...EXTRACTION_TABLES.map(table => db.prepare(`DELETE FROM ${table} WHERE account_id = ?`).bind(account))
  ];
}
