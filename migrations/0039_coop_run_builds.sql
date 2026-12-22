-- 0039_coop_run_builds.sql - co-op leaderboard V2 build view (owner 17.11, DECISIONS: "build view (a): self-reported
-- moves, items and our species upgrades, labelled as self-reported; client data never affects rank or points").
-- Additive, NOT applied by this source change. One row per (run, member), written once (INSERT OR IGNORE) by that member's
-- own POST /api/coop-board/build within 15 minutes of the run's server finish time; never by the host for others.
-- moves_json / items_json: what the member's client reported (sanitised). upgrades_json: the species upgrade levels of
-- the member's lobby partner read by the SERVER from that member's own cloud save (saves.save speciesUpg) at post time.
-- Display only: nothing here is read by ranking, the team best, the weekly board or clan points.
CREATE TABLE IF NOT EXISTS coop_run_builds (
  run_id TEXT NOT NULL, uid TEXT NOT NULL, partner_dex INTEGER,
  moves_json TEXT NOT NULL, items_json TEXT NOT NULL, upgrades_json TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source = 'self'), submitted_at INTEGER NOT NULL,
  PRIMARY KEY(run_id, uid)
);
