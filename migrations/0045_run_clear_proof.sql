-- 1.46 run-clear proof (reports/SPEC-RUN-CLEAR-PROOF-20261118.md §3.3). Additive only: no existing table, save or ledger
-- changes. Dormant behind RUN_CLEAR_PROOF_ENABLED (default OFF). Number 0045 assigned by team v20 (19.11).
-- The server owns the run start, the boss-phase start and the clock; a clear is single-use per run.
CREATE TABLE IF NOT EXISTS run_clears (
  run_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, session_id TEXT NOT NULL, open_id TEXT NOT NULL,
  nonce TEXT NOT NULL UNIQUE, mode TEXT NOT NULL CHECK(mode IN ('solo','coop')), region TEXT NOT NULL,
  hard INTEGER NOT NULL CHECK(hard IN (0,1)),
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','boss','cleared','lost','abandoned','expired')),
  opened_at INTEGER NOT NULL, boss_opened_at INTEGER, cleared_at INTEGER, ended_at INTEGER,
  paused_at INTEGER, paused_ms INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER,
  -- The nonce of the request that moved the run to a final state; later statements of the same batch chain on it.
  end_nonce TEXT UNIQUE, config_version INTEGER NOT NULL
);
-- R5: one live solo run per account, enforced by the database. Co-op rows are keyed by room run and never block a solo run.
CREATE UNIQUE INDEX IF NOT EXISTS run_clears_one_live ON run_clears(account_id) WHERE mode = 'solo' AND state IN ('open','boss');
CREATE INDEX IF NOT EXISTS run_clears_account ON run_clears(account_id, opened_at);
-- An open id opens at most one solo run per account: of two racing retries of one open, the losing batch rolls back whole and
-- abandons nothing. Co-op rows are keyed by room run and are not covered. Two accounts may hold the same open id; an account
-- link merges them (server/run-clear-account.js renames the discarded line's colliding rows) instead of failing on this index.
CREATE UNIQUE INDEX IF NOT EXISTS run_clears_open_once ON run_clears(account_id, open_id) WHERE mode = 'solo';
-- One receipt per (account, run). chain_id/chain_pos place a solo clear inside its streak, so a clan can count the part of a
-- streak that falls inside a membership span from receipts alone. Co-op receipts carry chain_pos 0 and never join a streak.
-- kills: a co-op win receipt keeps that member's own server-accepted KOs (co-op records = win count + best KOs); solo keeps 0.
CREATE TABLE IF NOT EXISTS run_clear_receipts (
  account_id TEXT NOT NULL, run_id TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('solo','coop')),
  duration_ms INTEGER NOT NULL, hard INTEGER NOT NULL CHECK(hard IN (0,1)), chain_id TEXT, chain_pos INTEGER NOT NULL,
  kills INTEGER NOT NULL DEFAULT 0, nonce TEXT NOT NULL, created_at INTEGER NOT NULL, config_version INTEGER NOT NULL,
  PRIMARY KEY(account_id, run_id)
);
CREATE INDEX IF NOT EXISTS run_clear_receipts_records ON run_clear_receipts(account_id, mode, created_at);
CREATE TABLE IF NOT EXISTS run_clear_streaks (
  account_id TEXT PRIMARY KEY, current INTEGER NOT NULL DEFAULT 0, chain_id TEXT, best INTEGER NOT NULL DEFAULT 0,
  best_at INTEGER, updated_at INTEGER NOT NULL
);
