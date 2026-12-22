-- 0023_coop_boards.sql — co-op leaderboards. Additive only; the owner applies it. No backfill: there are no older
-- cooperative run records to project. This migration is the ONLY place these objects are created: no request path and
-- no deploy writes D1 schema. Until it is applied, /api/coop-board/* answers 503 boards-not-ready, the window shows a
-- neutral "soon" note, and a finished co-op run is unaffected (its own Directory cleanup runs as before).
--
-- One row per finished co-op run, written by the host through POST /api/coop-board/finish. The primary key and the
-- finish_id uniqueness make a repeated finish a no-op: the batch rolls back and the stored row is answered instead.
-- coop_week_kills is the weekly per-player projection, updated in that same batch, so kills are counted once.
CREATE TABLE IF NOT EXISTS coop_runs (
  run_id TEXT PRIMARY KEY, room TEXT NOT NULL, host TEXT NOT NULL, start_key TEXT NOT NULL,
  region TEXT NOT NULL, difficulty TEXT NOT NULL, composition INTEGER NOT NULL,
  started_at INTEGER NOT NULL, finished_at INTEGER NOT NULL, time_ms INTEGER NOT NULL,
  kills INTEGER NOT NULL, accepted_at INTEGER NOT NULL, finish_id TEXT NOT NULL,
  UNIQUE(host, start_key), UNIQUE(run_id, finish_id)
);
CREATE TABLE IF NOT EXISTS coop_run_members (
  run_id TEXT NOT NULL, uid TEXT NOT NULL, kos INTEGER NOT NULL, damage INTEGER NOT NULL,
  downs INTEGER NOT NULL, revives INTEGER NOT NULL, active_ms INTEGER NOT NULL,
  PRIMARY KEY(run_id, uid)
);
CREATE TABLE IF NOT EXISTS coop_week_kills (
  period TEXT NOT NULL, account_id TEXT NOT NULL, kills INTEGER NOT NULL DEFAULT 0,
  runs INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
  PRIMARY KEY(period, account_id)
);
CREATE INDEX IF NOT EXISTS coop_runs_board ON coop_runs(composition, region, difficulty, time_ms DESC, kills DESC, run_id);
CREATE INDEX IF NOT EXISTS coop_week_kills_order ON coop_week_kills(period, kills DESC, runs DESC, account_id);
