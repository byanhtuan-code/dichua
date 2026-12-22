-- Weekly competition is additive and dormant behind CLANS_ENABLED.
CREATE TABLE IF NOT EXISTS clan_week_meta (id INTEGER PRIMARY KEY CHECK(id=1), installed_at INTEGER NOT NULL);
INSERT OR IGNORE INTO clan_week_meta(id,installed_at) VALUES(1,CAST(strftime('%s','now') AS INTEGER)*1000);
CREATE TABLE IF NOT EXISTS clan_member_spans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clan_id TEXT NOT NULL REFERENCES clans(id),
  account_id TEXT NOT NULL, joined_at INTEGER NOT NULL, left_at INTEGER
);
CREATE INDEX IF NOT EXISTS clan_spans_week ON clan_member_spans(joined_at,left_at,clan_id);
CREATE INDEX IF NOT EXISTS clan_spans_account ON clan_member_spans(account_id,clan_id,left_at);
INSERT INTO clan_member_spans(clan_id,account_id,joined_at)
  SELECT m.clan_id,m.account_id,m.joined_at FROM clan_members m WHERE NOT EXISTS(
    SELECT 1 FROM clan_member_spans s WHERE s.clan_id=m.clan_id AND s.left_at IS NULL
    AND COALESCE((SELECT tg_id FROM account_links WHERE google_id=s.account_id),s.account_id)
      =COALESCE((SELECT tg_id FROM account_links WHERE google_id=m.account_id),m.account_id));
CREATE TRIGGER IF NOT EXISTS clan_spans_join AFTER INSERT ON clan_members BEGIN
  INSERT INTO clan_member_spans(clan_id,account_id,joined_at) VALUES(NEW.clan_id,NEW.account_id,NEW.joined_at);
END;
-- The normal leave/kick path records the authenticated server timestamp before DELETE.
CREATE TRIGGER IF NOT EXISTS clan_spans_leave BEFORE DELETE ON clan_members BEGIN
  UPDATE clan_member_spans SET left_at=CAST(strftime('%s','now') AS INTEGER)*1000+CAST(substr(strftime('%f','now'),4,3) AS INTEGER)
    WHERE clan_id=OLD.clan_id AND left_at IS NULL
    AND COALESCE((SELECT tg_id FROM account_links WHERE google_id=account_id),account_id)
      =COALESCE((SELECT tg_id FROM account_links WHERE google_id=OLD.account_id),OLD.account_id);
END;
CREATE TABLE IF NOT EXISTS clan_week_seals (
  week TEXT PRIMARY KEY, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, nonce TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS clan_week_roster (
  week TEXT NOT NULL REFERENCES clan_week_seals(week), clan_id TEXT NOT NULL REFERENCES clans(id),
  span_id INTEGER NOT NULL REFERENCES clan_member_spans(id), account_id TEXT NOT NULL,
  PRIMARY KEY(week,span_id)
);
CREATE INDEX IF NOT EXISTS clan_roster_clan ON clan_week_roster(week,clan_id);
CREATE TABLE IF NOT EXISTS clan_week_runs (
  run_id INTEGER PRIMARY KEY, account_id TEXT NOT NULL, accepted_at INTEGER NOT NULL,
  week TEXT NOT NULL, day TEXT NOT NULL, clan_id TEXT NOT NULL, span_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind='ordinary-solo'),
  FOREIGN KEY(week,span_id) REFERENCES clan_week_roster(week,span_id)
);
CREATE INDEX IF NOT EXISTS clan_week_runs_week ON clan_week_runs(week,clan_id,day);
-- The integrator appends its producer to the SAME accepted-run batch. A failed
-- post-commit callback leaves this receipt available for bounded action-driven retry.
CREATE TABLE IF NOT EXISTS clan_run_outbox (
  run_id INTEGER PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL, accepted_at INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind='ordinary-solo')
);
