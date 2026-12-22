-- T022: additive schema for the server-owned co-op reward receipts.
CREATE TABLE IF NOT EXISTS coop_reward_receipts (
  account_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('owed', 'granted', 'closed')),
  totals TEXT NOT NULL,
  mega INTEGER NOT NULL,
  dex INTEGER NOT NULL,
  issued_at INTEGER NOT NULL,
  granted_rev INTEGER,
  granted_write TEXT,
  closed_at INTEGER,
  PRIMARY KEY (account_id, run_id)
);

CREATE INDEX IF NOT EXISTS coop_reward_receipts_account_state
  ON coop_reward_receipts(account_id, state);
