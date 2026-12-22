-- 0031_coop_board_ranked.sql — the ranked co-op board record (spec: reports/COOP-LEADERBOARD-TZ-144-20261116.md). Additive
-- only and NOT applied by this source change: the owner applies it, INT is the sole Live writer, and until then the ranked
-- routes answer 503 boards-not-ready while the released board keeps working from 0023 alone.
--
-- payload_hash: the server-side hash of the payload the host sent (INV-6). A retry of the same payload from the same host is
--   a repeat whatever finish id it carries, so a page reload between the write and the answer no longer conflicts with its
--   own recorded run (F-3).
-- status: ranked | partial | incomplete (INV-10). Every row stays stored; the boards read only 'ranked', so an invalidated,
--   under-evidenced or later-voided run is never deleted and can never be recorded a second time under the same run id.
--   partial = the owner's host-loss policy stored a run that failed a policy gate; incomplete = the server's liveness
--   evidence cannot prove the claimed time (review B4), so the run is recorded but deliberately not ranked.
-- rules_version: the rules the row was accepted under (INV-11). A board ranks only the active version, so a later change of
--   validation or ordering cannot silently re-rank history. The ranked weekly board derives its totals from these rows and
--   their status/version, never from the legacy coop_week_kills projection (review B2).
ALTER TABLE coop_runs ADD COLUMN payload_hash TEXT;
ALTER TABLE coop_runs ADD COLUMN status TEXT NOT NULL DEFAULT 'ranked';
ALTER TABLE coop_runs ADD COLUMN rules_version TEXT NOT NULL DEFAULT '';

-- The server's own liveness evidence of a run (T2, INV-9): one row per member, the server clock only. The thresholds that
-- turn this evidence into a ranking requirement are the owner's (server/coop-board-rank.js, COOP_LB_POLICY) and are 0 until
-- that decision arrives, so this table records evidence without changing which row ranks.
CREATE TABLE IF NOT EXISTS coop_run_liveness (
  run_id TEXT NOT NULL, uid TEXT NOT NULL,
  first_at INTEGER NOT NULL, last_at INTEGER NOT NULL, beats INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(run_id, uid)
);
CREATE INDEX IF NOT EXISTS coop_runs_ranked ON coop_runs(status, rules_version, composition, region, difficulty, time_ms DESC);
-- The ranked weekly board aggregates ranked rows of the active version by their server finish time (review B2).
CREATE INDEX IF NOT EXISTS coop_runs_ranked_week ON coop_runs(status, rules_version, finished_at);
