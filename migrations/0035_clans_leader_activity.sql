-- Clans V2 block 2: audit of automatic leader handovers (CLAN_MEMBERS_V2_ENABLED). Additive only; no existing row changes.
CREATE TABLE IF NOT EXISTS clan_leader_handovers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clan_id TEXT NOT NULL REFERENCES clans(id),
  from_acc TEXT NOT NULL,
  to_acc TEXT NOT NULL,
  revision INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK(reason='inactive-7d'),
  at INTEGER NOT NULL,
  nonce TEXT NOT NULL UNIQUE,
  UNIQUE(clan_id, revision)
);
CREATE INDEX IF NOT EXISTS clan_leader_handovers_clan ON clan_leader_handovers(clan_id, at);
-- Leader activity reads the latest run through the existing runs_account(account_id, created_at DESC) index.
