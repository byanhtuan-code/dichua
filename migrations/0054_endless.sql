-- T036 Endless mode best-wave board (ops/specs/SPEC-ENDLESS-145-20261117.md) with scoring v2
-- (ops/specs/SPEC-ENDLESS-SCORING-V2-T036-DRAFT-20261125.md). Additive only: no existing table, save or ledger changes.
-- Dormant behind ENDLESS_145_ENABLED (default OFF). Not applied to any remote database by T036.
-- The server owns the attempt start and the clock; heartbeats are stored with their receive time; one end summary per attempt.
CREATE TABLE IF NOT EXISTS endless_attempts (
  attempt_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, session_id TEXT NOT NULL, open_id TEXT NOT NULL,
  partner_dex INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','lost','quit','abandoned','expired')),
  opened_at INTEGER NOT NULL, ended_at INTEGER,
  -- The last time the server heard the attempt (MAX of beat receive times; expiry), and the number of beats stored: the
  -- finalize compare-and-set checks it, so a beat landing between the end's read and its write makes the write miss and the
  -- summary is validated again with that beat.
  last_seen_at INTEGER NOT NULL, beat_count INTEGER NOT NULL DEFAULT 0,
  -- The result, written once by the end summary: waves, clear time, kills and level at the last wave.
  waves INTEGER NOT NULL DEFAULT 0, clear_ms INTEGER, kills INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1,
  -- 1 when the summary fits the server timeline (and is not suspect): the only results that reach the board.
  ranked INTEGER NOT NULL DEFAULT 0 CHECK(ranked IN (0,1)),
  -- 1 when a wave of the summary failed the plausibility checks: stored, never published; the player is not told.
  suspect INTEGER NOT NULL DEFAULT 0 CHECK(suspect IN (0,1)),
  -- The summary as written (JSON, at most maxSummaryBytes) and its SHA-256: an exact repeat answers the stored result.
  summary_hash TEXT, summary TEXT,
  config_version INTEGER NOT NULL
);
-- One live attempt per account, enforced by the database.
CREATE UNIQUE INDEX IF NOT EXISTS endless_attempts_one_live ON endless_attempts(account_id) WHERE state = 'open';
-- An open id opens at most one attempt per account (a retried open returns the same attempt).
CREATE UNIQUE INDEX IF NOT EXISTS endless_attempts_open_once ON endless_attempts(account_id, open_id);
-- Heartbeats, one row per client beat seq (the first receipt wins) with the server receive time: gaps and pace are computed at
-- the end from the whole set sorted by receive time, so the order beats are committed in cannot change them. Scoring v2.1:
-- any pause reported (paused > 0) leaves the attempt unranked.
CREATE TABLE IF NOT EXISTS endless_beats (
  attempt_id TEXT NOT NULL, seq INTEGER NOT NULL, account_id TEXT NOT NULL, at INTEGER NOT NULL,
  wave INTEGER NOT NULL, paused INTEGER NOT NULL,
  PRIMARY KEY(attempt_id, seq)
);
CREATE INDEX IF NOT EXISTS endless_beats_account ON endless_beats(account_id);
-- The board: one row per account, its best ranked, clean attempt, changed only by an end summary (better-only). neg_waves =
-- -waves, so the board order (more waves, then shorter clear time, then the earlier result, then the attempt id) is one
-- ascending index. last_wave_at holds the attempt's end time.
CREATE TABLE IF NOT EXISTS endless_best (
  account_id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL, partner_dex INTEGER NOT NULL, neg_waves INTEGER NOT NULL,
  clear_ms INTEGER NOT NULL, last_wave_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS endless_best_order ON endless_best(neg_waves, clear_ms, last_wave_at, attempt_id);
