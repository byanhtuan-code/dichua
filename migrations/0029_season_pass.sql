-- Prepared only: runtime never installs this schema. All numbers are DRAFT.
CREATE TABLE IF NOT EXISTS season_pass_xp (
  account_id TEXT NOT NULL, season TEXT NOT NULL, source TEXT NOT NULL,
  day TEXT NOT NULL, xp INTEGER NOT NULL CHECK(xp >= 0), at INTEGER NOT NULL,
  PRIMARY KEY(account_id, season, source)
);
CREATE INDEX IF NOT EXISTS season_pass_xp_day ON season_pass_xp(account_id, season, day);
CREATE TABLE IF NOT EXISTS season_pass_claims (
  account_id TEXT NOT NULL, season TEXT NOT NULL, level INTEGER NOT NULL CHECK(level BETWEEN 1 AND 28),
  reward TEXT NOT NULL CHECK(json_valid(reward)), at INTEGER NOT NULL,
  PRIMARY KEY(account_id, season, level)
);
CREATE TABLE IF NOT EXISTS season_pass_slots (
  account_id TEXT NOT NULL, provenance TEXT NOT NULL, kind TEXT NOT NULL,
  reward TEXT NOT NULL CHECK(json_valid(reward)), at INTEGER NOT NULL,
  PRIMARY KEY(account_id, provenance)
);
