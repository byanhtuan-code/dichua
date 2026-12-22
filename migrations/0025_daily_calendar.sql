-- 0025_daily_calendar.sql — daily reward calendar (server/daily-calendar.js): one claim per account and UTC day.
-- 0024 belongs to the first-login gift of the same release, so this file takes the next free number.
-- Additive and file-only: this package does not apply it to any database and the code never installs it at runtime.
-- Apply only with the owner's explicit rollout approval, after DAILY_CALENDAR_ENABLED is planned for the deployment.
-- No backfill: earlier days were never claimable and are not credited retroactively.
CREATE TABLE IF NOT EXISTS daily_calendar_claims (
  account_id TEXT NOT NULL,
  day TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  cycle INTEGER NOT NULL,
  reward TEXT NOT NULL,
  save_created INTEGER NOT NULL,
  rev_after INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (account_id, day)
);
