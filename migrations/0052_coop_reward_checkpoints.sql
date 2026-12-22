-- T022: latest authenticated settlement inputs for each participant.
CREATE TABLE IF NOT EXISTS coop_reward_checkpoints (
  run_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  totals TEXT NOT NULL,
  mega INTEGER NOT NULL,
  dex INTEGER NOT NULL,
  observed_at INTEGER NOT NULL,
  final INTEGER NOT NULL CHECK (final IN (0, 1)),
  PRIMARY KEY (run_id, account_id)
);

-- Once the host posts a validated finish, preserve its run and roster while waiting for checkpoints.
CREATE TABLE IF NOT EXISTS coop_reward_pending_finishes (
  run_id TEXT PRIMARY KEY NOT NULL,
  room TEXT NOT NULL,
  run_key TEXT NOT NULL,
  host TEXT NOT NULL,
  observed_at INTEGER NOT NULL,
  evidence TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS coop_reward_pending_finishes_room_key
  ON coop_reward_pending_finishes(room, run_key);
