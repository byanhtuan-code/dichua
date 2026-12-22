-- Cloud saves: one row per Google account. account_id is google_<hex HMAC-SHA256> of the Google subject;
-- nothing else about the player is stored. Migrations only ever add.
CREATE TABLE IF NOT EXISTS saves (
  account_id TEXT PRIMARY KEY,
  save TEXT NOT NULL,
  rev INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
