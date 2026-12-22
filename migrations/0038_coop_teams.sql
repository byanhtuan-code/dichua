-- 0038_coop_teams.sql — co-op leaderboard V2: team identity and each team's best run (spec:
-- reports/SPEC-COOP-LEADERBOARD-V2-20261117.md, owner decisions 17.11: all-time boards, no seasons, no rewards).
-- Additive only and NOT applied by this source change: the owner applies it (INT is the sole Live writer). Until then the
-- V2 routes answer 503 boards-not-ready and the released/ranked v1 board keeps working from 0023 + 0031.
-- No backfill: rows written before V2 carry no team_key and are not on the V2 board (new rules version).
--
-- team_key: sha256 hex of the sorted member account ids joined by ',', computed by the server from the stored roster.
--   The same set of trainers is the same team whatever the host or the order. The client never sends it.
-- season: nullable and unused today. Every board is all-time; the column exists so a future shared season system needs
--   no rebuild of coop_runs.
ALTER TABLE coop_runs ADD COLUMN team_key TEXT;
ALTER TABLE coop_runs ADD COLUMN season TEXT;
-- result: nullable; clear/defeat has no server source yet (report block 0, Q3), so it stays NULL and is not part of the order.
ALTER TABLE coop_runs ADD COLUMN result TEXT;

-- One row per (team size, map, difficulty, team): that team's ALL-TIME best ranked run. When seasons arrive, a later
-- migration adds a key that includes season; until then season is always NULL. difficulty is the run's own difficulty
-- ('normal' today); Hard/Nightmare rows slot in under their own value when those modes exist.
-- The row is replaced only by a run that comes first in the board order: more kills, then shorter time, then the earlier
-- finish, then the smaller run id (result is NULL until a server source exists, so it is not part of the order yet).
-- Exception: a stored row of ANOTHER rules version is replaced by the next ranked run of the active version whatever its
-- score (rows of different rules are not comparable); see server/coop-board-teams.js teamStatements.
CREATE TABLE IF NOT EXISTS coop_team_best (
  team_size INTEGER NOT NULL, region TEXT NOT NULL, difficulty TEXT NOT NULL, team_key TEXT NOT NULL, season TEXT,
  run_id TEXT NOT NULL, kills INTEGER NOT NULL, result TEXT, time_ms INTEGER NOT NULL, finished_at INTEGER NOT NULL,
  rules_version TEXT NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY(team_size, region, difficulty, team_key)
);
CREATE INDEX IF NOT EXISTS coop_team_best_order
  ON coop_team_best(team_size, region, difficulty, rules_version, kills DESC, time_ms ASC, finished_at ASC, run_id ASC);

-- Members of a team, so "your best team" and read-time eligibility need no JSON parsing. Written once per team
-- (INSERT OR IGNORE) in the same finish batch as the run.
CREATE TABLE IF NOT EXISTS coop_team_members (
  team_key TEXT NOT NULL, uid TEXT NOT NULL,
  PRIMARY KEY(team_key, uid)
);
CREATE INDEX IF NOT EXISTS coop_team_members_uid ON coop_team_members(uid, team_key);
