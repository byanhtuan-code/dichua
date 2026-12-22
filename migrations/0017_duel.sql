-- Duel v1 schema (TASK DS-18, P3). FILE ONLY: this migration is not applied to any database by this package; the owner's
-- "yes" is required before `wrangler d1 migrations apply`. Every test of the store runs it on in-memory node:sqlite.
--
-- Periods follow the match start time (design V3). A match is written once: the duel_results primary key is the finish
-- lock, so a repeated or parallel final cannot add rating twice (design V1).

CREATE TABLE IF NOT EXISTS duel_matches (
  id         TEXT PRIMARY KEY,              -- 32 hex characters
  mode       TEXT NOT NULL,                 -- 'normal'
  rules      INTEGER NOT NULL,              -- rules version of the match
  region     TEXT NOT NULL,
  seed       INTEGER NOT NULL,
  a          TEXT NOT NULL,                 -- account id of side a
  b          TEXT NOT NULL,
  a_dex      INTEGER NOT NULL,
  b_dex      INTEGER NOT NULL,
  a_name     TEXT,
  b_name     TEXT,
  created_at INTEGER NOT NULL,
  start_at   INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'live',  -- live | done (void is reserved for the outage rule, not built in beta-0)
  winner     TEXT,                          -- 'a' | 'b' | 'draw'
  reason     TEXT,                          -- survived | points | disconnect | deadline | draw
  a_end_t    INTEGER,                       -- game seconds of side a at the final snapshot
  b_end_t    INTEGER,
  a_points   INTEGER,                       -- server-computed match points (server/duel-config.js duelPoints)
  b_points   INTEGER,
  flags      TEXT,                          -- JSON {"a":[...],"b":[...]} plausibility flags for a manual review
  outage_at  INTEGER,                       -- best-effort mark of a failed write, design V4a
  ended_at   INTEGER
);

CREATE TABLE IF NOT EXISTS duel_results (
  match_id TEXT PRIMARY KEY,                -- finish lock: insert without OR IGNORE, a repeat rolls the batch back
  outcome  TEXT NOT NULL,
  reason   TEXT NOT NULL,
  at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS duel_week (
  period     TEXT NOT NULL,                 -- ISO week from start_at, e.g. 2026-W44
  mode       TEXT NOT NULL,
  account_id TEXT NOT NULL,
  wins       INTEGER NOT NULL DEFAULT 0,
  losses     INTEGER NOT NULL DEFAULT 0,
  draws      INTEGER NOT NULL DEFAULT 0,
  points     INTEGER NOT NULL DEFAULT 0,    -- sum of the player's own match points
  PRIMARY KEY (period, mode, account_id)
);

CREATE TABLE IF NOT EXISTS duel_ratings (
  season     TEXT NOT NULL,                 -- calendar month from start_at, e.g. 2026-10; a new month is the reset
  mode       TEXT NOT NULL,
  account_id TEXT NOT NULL,
  rating     INTEGER NOT NULL DEFAULT 1000,  -- season points: win/draw/loss places, relative updates only
  wins       INTEGER NOT NULL DEFAULT 0,
  losses     INTEGER NOT NULL DEFAULT 0,
  draws      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (season, mode, account_id)
);

-- Frozen period result, written by one INSERT ... SELECT under the period lock (design V3a). Unused by the beta-0 client,
-- ready for the owner's seasonal rewards decision.
CREATE TABLE IF NOT EXISTS duel_period_final (
  period     TEXT NOT NULL,
  mode       TEXT NOT NULL,
  account_id TEXT NOT NULL,
  place      INTEGER NOT NULL,
  wins       INTEGER NOT NULL,
  losses     INTEGER NOT NULL,
  rating     INTEGER NOT NULL,
  at         INTEGER NOT NULL,
  PRIMARY KEY (period, mode, account_id)
);

CREATE TABLE IF NOT EXISTS duel_period_lock (
  period TEXT NOT NULL,
  mode   TEXT NOT NULL,
  at     INTEGER NOT NULL,
  PRIMARY KEY (period, mode)
);

-- Reserved for P6. The beta-0 client issues no rewards, and no server code writes this table; it exists so a later P6
-- migration does not have to renumber the schema. Dropping it is safe until P6 starts.
CREATE TABLE IF NOT EXISTS duel_rewards (
  period     TEXT NOT NULL,
  account_id TEXT NOT NULL,
  kind       TEXT NOT NULL,
  key        TEXT NOT NULL,
  reward     TEXT NOT NULL,
  at         INTEGER NOT NULL,
  PRIMARY KEY (period, account_id, kind, key)
);

CREATE INDEX IF NOT EXISTS duel_matches_a ON duel_matches(a);
CREATE INDEX IF NOT EXISTS duel_matches_b ON duel_matches(b);
CREATE INDEX IF NOT EXISTS duel_week_order ON duel_week(period, mode, wins DESC, points DESC);
CREATE INDEX IF NOT EXISTS duel_ratings_order ON duel_ratings(season, mode, rating DESC);
