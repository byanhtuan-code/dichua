-- Clans V2 block 4 (C0 + per-run clan points). Spec: SPEC-CLANS-V2-20261117 §3 (0032 row), §11.1, §11.2.
-- C0: clan_run_outbox is rebuilt with key (kind, run_ref, account_id) and no foreign key, so co-op runs (TEXT run ids,
-- migrations/0023_coop_boards.sql:10) can be queued next to solo runs. Existing solo rows are copied as kind='ordinary-solo'
-- with run_ref = the decimal text of runs.id. Producers append to the run's own accepted batch with INSERT OR IGNORE.
-- account_id is the RAW account the producer received (solo: the session account, server/pt-game.js:482; co-op: the
-- roster uid); the drain canonicalizes it. rules_version is the producer's rules version (co-op coop_runs.rules_version),
-- NULL for solo.
CREATE TABLE clan_run_outbox_c0 (
  kind TEXT NOT NULL CHECK(kind IN ('ordinary-solo','coop')),
  run_ref TEXT NOT NULL CHECK(length(run_ref) BETWEEN 1 AND 128),
  account_id TEXT NOT NULL,
  accepted_at INTEGER NOT NULL,
  rules_version TEXT,
  PRIMARY KEY(kind, run_ref, account_id)
);
INSERT INTO clan_run_outbox_c0(kind, run_ref, account_id, accepted_at, rules_version)
  SELECT 'ordinary-solo', CAST(run_id AS TEXT), account_id, accepted_at, NULL FROM clan_run_outbox;
DROP TABLE clan_run_outbox;
ALTER TABLE clan_run_outbox_c0 RENAME TO clan_run_outbox;
CREATE INDEX IF NOT EXISTS clan_run_outbox_account ON clan_run_outbox(account_id, accepted_at);

-- One row per (kind, run, member), written once by the drain. account_id is the CANONICAL account. clan_id/span_id are
-- the membership span that contains accepted_at (no roster freeze). points is computed on the server from server-held
-- facts only (server/pt-clans-rules.js CLAN_POINTS, version = formula_version). season stays NULL (owner Q1: no seasons).
CREATE TABLE IF NOT EXISTS clan_run_points (
  kind TEXT NOT NULL CHECK(kind IN ('ordinary-solo','coop')),
  run_ref TEXT NOT NULL,
  account_id TEXT NOT NULL,
  clan_id TEXT NOT NULL,
  span_id INTEGER NOT NULL,
  points INTEGER NOT NULL CHECK(points >= 0),
  formula_version INTEGER NOT NULL,
  accepted_at INTEGER NOT NULL,
  season TEXT,
  PRIMARY KEY(kind, run_ref, account_id)
);
CREATE INDEX IF NOT EXISTS clan_run_points_clan ON clan_run_points(clan_id, account_id);

-- Materialized all-time clan total (Review B P2: the board must not sum history per read). The trigger runs inside the
-- statement that inserts the point row, so the row and the total commit or roll back together; INSERT OR IGNORE replays
-- insert nothing and fire nothing.
CREATE TABLE IF NOT EXISTS clan_points_total (
  clan_id TEXT PRIMARY KEY,
  points INTEGER NOT NULL DEFAULT 0 CHECK(points >= 0)
);
CREATE INDEX IF NOT EXISTS clan_points_total_rank ON clan_points_total(points DESC, clan_id);
CREATE TRIGGER IF NOT EXISTS clan_run_points_total AFTER INSERT ON clan_run_points
BEGIN
  INSERT OR IGNORE INTO clan_points_total(clan_id, points) VALUES(NEW.clan_id, 0);
  UPDATE clan_points_total SET points = points + NEW.points WHERE clan_id = NEW.clan_id;
END;

-- Settlement record (Review A C0 A2, 17.11): a receipt leaves the outbox only in the same batch that records its settlement,
-- keyed by the RAW receipt key. outcome 'points' = a point row exists for (kind, run_ref, canonical owner); 'none' = the
-- server wrote no points (no clan, banned, unranked, no member row). A receipt is never lost silently, a replay of the same
-- key is a proven duplicate, and the canonical owner it resolved to at drain time is kept.
CREATE TABLE IF NOT EXISTS clan_run_settled (
  kind TEXT NOT NULL CHECK(kind IN ('ordinary-solo','coop')),
  run_ref TEXT NOT NULL,
  account_id TEXT NOT NULL,
  owner TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK(outcome IN ('points','none')),
  settled_at INTEGER NOT NULL,
  PRIMARY KEY(kind, run_ref, account_id)
);
