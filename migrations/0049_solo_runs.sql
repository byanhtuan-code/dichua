-- Additive, opt-in solo checkpoints (1.47 port; was 0031 on R4). Renumbered after 0048 on the 1.46 base; 0047 is unused there.
CREATE TABLE IF NOT EXISTS solo_runs (
  account_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, version INTEGER NOT NULL,
  nonce TEXT NOT NULL, phase TEXT NOT NULL CHECK(phase IN ('active','ended','expired')),
  snapshot TEXT, expires_at INTEGER NOT NULL, operation TEXT NOT NULL,
  digest TEXT NOT NULL, save_rev INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS solo_runs_expiry ON solo_runs(phase, expires_at);
CREATE TABLE IF NOT EXISTS solo_run_receipts (
  account_id TEXT NOT NULL, run_id TEXT NOT NULL, operation TEXT NOT NULL,
  save_rev INTEGER NOT NULL, finished_at INTEGER NOT NULL, history_id INTEGER,
  PRIMARY KEY(account_id,run_id)
);
