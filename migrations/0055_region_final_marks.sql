-- T040 region final bosses (ops/specs/SPEC-REGION-FINAL-BOSSES-145-20261117.md, owner OK 24.11 on the recommendations;
-- Owner: the regional win mark is cosmetic and never feeds clan-win evidence).
-- Additive only, and self-contained: no existing table, save, wallet or ledger changes, and nothing in the 0045 run-clear
-- tables (run_clears, run_clear_receipts, run_clear_streaks) is read or written, so a finale win never adds a solo receipt,
-- a streak step or a clan statistic. Dormant behind REGION_FINAL_MARK_ENABLED (absent = OFF).
-- Numbered 0055: 0053 (T027) and 0054 (endless) are taken by open rows.
-- region_final_runs: this module's own server run of an ordinary solo region run: open, pauses, boss phase, clear, all on the
-- server clock. At most one pre-boss run per account (a new open abandons it); runs in their boss phase are never displaced by
-- another open and stay until their defeat is committed, their own client ends them, or time expires them. An open id opens at
-- most one run per account.
CREATE TABLE IF NOT EXISTS region_final_runs (
  run_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, session_id TEXT NOT NULL, open_id TEXT NOT NULL, region TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','boss','cleared','lost','abandoned','expired')),
  opened_at INTEGER NOT NULL, boss_opened_at INTEGER, paused_at INTEGER, paused_ms INTEGER NOT NULL DEFAULT 0,
  cleared_at INTEGER, duration_ms INTEGER, ended_at INTEGER, end_nonce TEXT UNIQUE
);
CREATE UNIQUE INDEX IF NOT EXISTS region_final_runs_one_open ON region_final_runs(account_id) WHERE state = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS region_final_runs_open_once ON region_final_runs(account_id, open_id);
-- region_final_phases: the server's own clock reading when the live client reported the boss crossing its phase 2 and phase 3
-- thresholds, accepted only while the run is in its server boss phase, unpaused, in order, and no sooner after the boss opened
-- than the DRAFT damage-rate bound allows. One row per (run, phase).
CREATE TABLE IF NOT EXISTS region_final_phases (
  run_id TEXT NOT NULL, phase INTEGER NOT NULL CHECK(phase IN (2, 3)), account_id TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY(run_id, phase)
);
CREATE INDEX IF NOT EXISTS region_final_phases_account ON region_final_phases(account_id);
-- region_final_defeats: the final-boss defeat record of one region_final_runs run. Every time in it is the server's. evidence
-- 'server-timed': a client-reported KO whose timeline the server observed live and bounded; NOT a server-observed defeat
-- (the fight runs in the browser; see server/region-final.js for what remains forgeable).
CREATE TABLE IF NOT EXISTS region_final_defeats (
  run_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, region TEXT NOT NULL, dex INTEGER NOT NULL,
  boss_ms INTEGER NOT NULL, phase2_ms INTEGER NOT NULL, phase3_ms INTEGER NOT NULL, ko_ms INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL, time_s INTEGER NOT NULL, evidence TEXT NOT NULL CHECK(evidence IN ('server-timed')),
  nonce TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, config_version INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS region_final_defeats_account ON region_final_defeats(account_id, region, created_at);
-- region_final_marks: the permanent, cosmetic regional win mark. One per (account, region), from its first defeat record; later
-- wins add defeat records only. No currency, item, resource or clan statistic is attached.
CREATE TABLE IF NOT EXISTS region_final_marks (
  account_id TEXT NOT NULL, region TEXT NOT NULL, run_id TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL,
  PRIMARY KEY(account_id, region)
);
