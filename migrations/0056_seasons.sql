-- T041 unified seasons ("Season 1, Season 2 ..." for every board). Spec: ops/specs/SPEC-SEASONS-145-20261117.md, owner
-- «9. да, делаем» (24.11, spec recommendations taken as the answers). FILE ONLY: not applied to any database by the
-- package; INT applies it on the owner's word, before SEASONS_ENABLED is ever set (never flag before migration).
-- Requires 0017 (duel_ratings), 0020 (clan_member_spans) and 0032 (clan_run_points), present in prod and preprod.
-- Additive only: new tables, one index on clan_member_spans, one on clan_run_outbox, triggers on clan_run_points,
-- best_runs and duel_ratings that fire only for season rows (non-NULL season, scope 'S:s<N>', season 's<N>'; none exist
-- while SEASONS_ENABLED is off), no change to any existing row or column. Legacy week strings (runs.season,
-- best_runs.scope 'YYYY-Www', players.best_rank_season, duel_ratings.season 'YYYY-MM') are not migrated.
-- Rollback: drop the triggers (season_clan_run_points, season_late_*) and the indexes season_clan_spans and season_outbox_order first, then the seven tables below; nothing else references them. best_runs rows with
-- scope 'S:<id>' and duel_ratings rows with season 's<N>' (written only while the flag is on) can then be deleted by
-- those exact prefixes; every legacy scope keeps its own shape.

-- The registry. Rows are written by INT from a reviewed config (tools/seasons-plan.cjs prints the INSERTs), never by
-- players. id is 's1','s2',... and can never have the legacy 'YYYY-Www' / 'YYYY-MM' shape.
CREATE TABLE IF NOT EXISTS seasons (
  id TEXT PRIMARY KEY CHECK (id GLOB 's[1-9]*' AND substr(id, 2) NOT GLOB '*[^0-9]*' AND length(id) <= 6),
  no INTEGER NOT NULL UNIQUE CHECK (no >= 1 AND id = 's' || no),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  claim_until INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'planned' CHECK (state IN ('planned', 'open', 'closing', 'closed')),
  created_at INTEGER NOT NULL,
  CHECK (ends_at > starts_at AND claim_until >= ends_at)
);
CREATE INDEX IF NOT EXISTS seasons_time ON seasons(starts_at, ends_at);

-- Frozen standings, written once by the close batch. board: solo|clans|coop|duel plus the member boards clans-member /
-- coop-member that carry the per-account rows the grants are planned from. bucket: region / team size+map+difficulty /
-- clan id, '' when the board has none. entity: account id, team key or clan id. detail: JSON facts the grant rule reads.
CREATE TABLE IF NOT EXISTS season_results (
  season TEXT NOT NULL,
  board TEXT NOT NULL,
  bucket TEXT NOT NULL DEFAULT '',
  entity TEXT NOT NULL,
  place INTEGER NOT NULL CHECK (place >= 1),
  score INTEGER NOT NULL,
  detail TEXT,
  frozen_at INTEGER NOT NULL,
  PRIMARY KEY (season, board, bucket, entity)
);
CREATE INDEX IF NOT EXISTS season_results_place ON season_results(season, board, bucket, place);
CREATE INDEX IF NOT EXISTS season_results_entity ON season_results(entity);

-- One grant per canonical account, season and board (linked accounts count once). gift_id is NULL until the mail row is
-- written; the mail insert and this update are one batch conditioned on gift_id IS NULL, so a replay mails nothing.
CREATE TABLE IF NOT EXISTS season_grants (
  season TEXT NOT NULL,
  board TEXT NOT NULL,
  account_id TEXT NOT NULL,
  place INTEGER NOT NULL,
  reward TEXT NOT NULL,
  gift_id INTEGER,
  at INTEGER NOT NULL,
  PRIMARY KEY (season, board, account_id)
);
CREATE INDEX IF NOT EXISTS season_grants_pending ON season_grants(season, board, gift_id);
CREATE INDEX IF NOT EXISTS season_grants_account ON season_grants(account_id);
-- Mail still to send per board, across every closed season (payout serves all of them, not only the latest).
CREATE INDEX IF NOT EXISTS season_grants_board_pending ON season_grants(board, gift_id, season);

-- Live season standings of the clan board, materialised by the trigger below in the same statement as the point row.
CREATE TABLE IF NOT EXISTS season_clan_points (
  season TEXT NOT NULL,
  clan_id TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
  runs INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (season, clan_id)
);
CREATE INDEX IF NOT EXISTS season_clan_points_rank ON season_clan_points(season, points DESC, clan_id);
CREATE TABLE IF NOT EXISTS season_clan_members (
  season TEXT NOT NULL,
  clan_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
  runs INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (season, clan_id, account_id)
);
CREATE INDEX IF NOT EXISTS season_clan_members_account ON season_clan_members(account_id);
CREATE TRIGGER IF NOT EXISTS season_clan_run_points AFTER INSERT ON clan_run_points WHEN NEW.season IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO season_clan_points(season, clan_id, points, runs) VALUES(NEW.season, NEW.clan_id, 0, 0);
  UPDATE season_clan_points SET points = points + NEW.points, runs = runs + 1 WHERE season = NEW.season AND clan_id = NEW.clan_id;
  INSERT OR IGNORE INTO season_clan_members(season, clan_id, account_id, points, runs) VALUES(NEW.season, NEW.clan_id, NEW.account_id, 0, 0);
  UPDATE season_clan_members SET points = points + NEW.points, runs = runs + 1
    WHERE season = NEW.season AND clan_id = NEW.clan_id AND account_id = NEW.account_id;
END;

-- Co-op team bests per season (same order and rules version as coop_team_best, which stays all-time).
CREATE TABLE IF NOT EXISTS season_coop_best (
  season TEXT NOT NULL,
  team_size INTEGER NOT NULL, region TEXT NOT NULL, difficulty TEXT NOT NULL, team_key TEXT NOT NULL,
  run_id TEXT NOT NULL, kills INTEGER NOT NULL, result TEXT, time_ms INTEGER NOT NULL, finished_at INTEGER NOT NULL,
  rules_version TEXT NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (season, team_size, region, difficulty, team_key)
);
-- The full board order (win before not-win is an expression), so a top-N read stops after N index entries.
CREATE INDEX IF NOT EXISTS season_coop_best_order
  ON season_coop_best(season, team_size, region, difficulty, rules_version, kills DESC, (CASE WHEN result = 'win' THEN 1 ELSE 0 END) DESC,
    time_ms ASC, finished_at ASC, run_id ASC);

-- The clan roster AT a season's end comes from the membership spans (0020); this index reads one clan's spans.
CREATE INDEX IF NOT EXISTS season_clan_spans ON clan_member_spans(clan_id, joined_at);
-- Keyset pages over the pre-end clan/co-op receipt backlog at a season's close (cursor = this full order).
CREATE INDEX IF NOT EXISTS season_outbox_order ON clan_run_outbox(accepted_at, kind, run_ref, account_id);

-- Post-close corrections (Review A cycle 3). A season boundary never refuses or drops a write: every row is stored and
-- stamped by its own timestamp. A season row that changes after its season is closed (a request that read its clock
-- before the end and committed after the freeze, a duel result retried after a D1 outage, a co-op finish, a clan receipt
-- drained late, an admin hide) marks that frozen bucket here, in the same statement as the row. server/seasons.js
-- applyCorrections re-freezes the bucket once from the live season rows and sets applied_at; a later change reopens it.
CREATE TABLE IF NOT EXISTS season_corrections (
  season TEXT NOT NULL,
  board TEXT NOT NULL,
  bucket TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  applied_at INTEGER,
  PRIMARY KEY (season, board, bucket)
);
CREATE INDEX IF NOT EXISTS season_corrections_pending ON season_corrections(applied_at, at);
CREATE TRIGGER IF NOT EXISTS season_late_solo_insert AFTER INSERT ON best_runs WHEN NEW.scope GLOB 'S:s[1-9]*' AND NEW.partner = 0
BEGIN
  INSERT INTO season_corrections(season, board, bucket, at, applied_at)
    SELECT substr(NEW.scope, 3), 'solo', NEW.region, CAST(strftime('%s','now') AS INTEGER) * 1000, NULL WHERE EXISTS(SELECT 1 FROM seasons WHERE id = substr(NEW.scope, 3) AND state = 'closed')
    ON CONFLICT(season, board, bucket) DO UPDATE SET applied_at = NULL, at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS season_late_solo_update AFTER UPDATE ON best_runs WHEN NEW.scope GLOB 'S:s[1-9]*' AND NEW.partner = 0
BEGIN
  INSERT INTO season_corrections(season, board, bucket, at, applied_at)
    SELECT substr(NEW.scope, 3), 'solo', NEW.region, CAST(strftime('%s','now') AS INTEGER) * 1000, NULL WHERE EXISTS(SELECT 1 FROM seasons WHERE id = substr(NEW.scope, 3) AND state = 'closed')
    ON CONFLICT(season, board, bucket) DO UPDATE SET applied_at = NULL, at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS season_late_solo_delete AFTER DELETE ON best_runs WHEN OLD.scope GLOB 'S:s[1-9]*' AND OLD.partner = 0
BEGIN
  INSERT INTO season_corrections(season, board, bucket, at, applied_at)
    SELECT substr(OLD.scope, 3), 'solo', OLD.region, CAST(strftime('%s','now') AS INTEGER) * 1000, NULL WHERE EXISTS(SELECT 1 FROM seasons WHERE id = substr(OLD.scope, 3) AND state = 'closed')
    ON CONFLICT(season, board, bucket) DO UPDATE SET applied_at = NULL, at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS season_late_clans AFTER INSERT ON clan_run_points WHEN NEW.season IS NOT NULL
BEGIN
  INSERT INTO season_corrections(season, board, bucket, at, applied_at)
    SELECT NEW.season, 'clans', '', CAST(strftime('%s','now') AS INTEGER) * 1000, NULL WHERE EXISTS(SELECT 1 FROM seasons WHERE id = NEW.season AND state = 'closed')
    ON CONFLICT(season, board, bucket) DO UPDATE SET applied_at = NULL, at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS season_late_coop_insert AFTER INSERT ON season_coop_best
BEGIN
  INSERT INTO season_corrections(season, board, bucket, at, applied_at)
    SELECT NEW.season, 'coop', NEW.team_size || ':' || NEW.region || ':' || NEW.difficulty, CAST(strftime('%s','now') AS INTEGER) * 1000, NULL WHERE EXISTS(SELECT 1 FROM seasons WHERE id = NEW.season AND state = 'closed')
    ON CONFLICT(season, board, bucket) DO UPDATE SET applied_at = NULL, at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS season_late_coop_update AFTER UPDATE ON season_coop_best
BEGIN
  INSERT INTO season_corrections(season, board, bucket, at, applied_at)
    SELECT NEW.season, 'coop', NEW.team_size || ':' || NEW.region || ':' || NEW.difficulty, CAST(strftime('%s','now') AS INTEGER) * 1000, NULL WHERE EXISTS(SELECT 1 FROM seasons WHERE id = NEW.season AND state = 'closed')
    ON CONFLICT(season, board, bucket) DO UPDATE SET applied_at = NULL, at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS season_late_duel_insert AFTER INSERT ON duel_ratings WHEN NEW.season GLOB 's[1-9]*'
BEGIN
  INSERT INTO season_corrections(season, board, bucket, at, applied_at)
    SELECT NEW.season, 'duel', NEW.mode, CAST(strftime('%s','now') AS INTEGER) * 1000, NULL WHERE EXISTS(SELECT 1 FROM seasons WHERE id = NEW.season AND state = 'closed')
    ON CONFLICT(season, board, bucket) DO UPDATE SET applied_at = NULL, at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS season_late_duel_update AFTER UPDATE ON duel_ratings WHEN NEW.season GLOB 's[1-9]*'
BEGIN
  INSERT INTO season_corrections(season, board, bucket, at, applied_at)
    SELECT NEW.season, 'duel', NEW.mode, CAST(strftime('%s','now') AS INTEGER) * 1000, NULL WHERE EXISTS(SELECT 1 FROM seasons WHERE id = NEW.season AND state = 'closed')
    ON CONFLICT(season, board, bucket) DO UPDATE SET applied_at = NULL, at = excluded.at;
END;
