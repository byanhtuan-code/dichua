-- The finalized attempt is its own immutable reward receipt (attempt_id PRIMARY KEY).
-- Existing attempts and opens with the flag off have no reward version.
ALTER TABLE endless_attempts ADD COLUMN reward_version INTEGER;
ALTER TABLE endless_attempts ADD COLUMN reward_day TEXT;
ALTER TABLE endless_attempts ADD COLUMN reward_dust INTEGER NOT NULL DEFAULT 0 CHECK(reward_dust BETWEEN 0 AND 90);
ALTER TABLE endless_attempts ADD COLUMN reward_t1 INTEGER NOT NULL DEFAULT 0 CHECK(reward_t1 BETWEEN 0 AND 6);
ALTER TABLE endless_attempts ADD COLUMN reward_error TEXT CHECK(reward_error IN ('save-unavailable', 'invalid-wallet', 'save-too-large'));

-- Keep only charged amounts here. Removing a cloud save and its attempts must preserve the day's usage.
CREATE TABLE endless_daily_allowance (
  account_id TEXT NOT NULL,
  day TEXT NOT NULL,
  dust INTEGER NOT NULL CHECK(dust BETWEEN 0 AND 90),
  t1 INTEGER NOT NULL CHECK(t1 BETWEEN 0 AND 6),
  PRIMARY KEY(account_id, day)
);
