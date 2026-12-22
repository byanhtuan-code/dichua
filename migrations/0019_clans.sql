-- Stage 1 clans only. Apply to synthetic local D1 until separately approved.
CREATE TABLE IF NOT EXISTS clans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  icon TEXT NOT NULL,
  leader_account TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  archived_at INTEGER,
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS clan_members (
  -- Draft fresh schema: committed lifetimes are never reused after leave/kick, even at the same timestamp.
  membership_id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL UNIQUE,
  clan_id TEXT NOT NULL REFERENCES clans(id),
  joined_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS clan_members_clan ON clan_members(clan_id);
CREATE TABLE IF NOT EXISTS clan_invites (
  id TEXT PRIMARY KEY,
  clan_id TEXT NOT NULL REFERENCES clans(id),
  to_account TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('open','accepted','declined','closed'))
);
CREATE UNIQUE INDEX IF NOT EXISTS clan_invites_open ON clan_invites(clan_id,to_account) WHERE status='open';
CREATE INDEX IF NOT EXISTS clan_invites_to ON clan_invites(to_account,status);
-- These checks run inside the mutating statement, including across racing requests.
CREATE TRIGGER IF NOT EXISTS clan_members_guard BEFORE INSERT ON clan_members BEGIN
  SELECT RAISE(ABORT,'clans:closed') WHERE NOT EXISTS (SELECT 1 FROM clans WHERE id=NEW.clan_id AND archived_at IS NULL);
  SELECT RAISE(ABORT,'clans:full') WHERE (SELECT COUNT(*) FROM clan_members WHERE clan_id=NEW.clan_id)>=12;
  SELECT RAISE(ABORT,'clans:member') WHERE EXISTS (
    SELECT 1 FROM clan_members m WHERE COALESCE((SELECT tg_id FROM account_links WHERE google_id=m.account_id),m.account_id)
      = COALESCE((SELECT tg_id FROM account_links WHERE google_id=NEW.account_id),NEW.account_id));
END;
-- A transient assertion statement for the shared account-link batch. The trigger
-- ignores successful inserts, leaving no stored check rows. A conflict aborts
-- the complete D1 transaction, including an invitation acceptance that won first.
CREATE TABLE IF NOT EXISTS clan_link_checks (tg TEXT NOT NULL, web TEXT NOT NULL, CHECK(0));
CREATE TRIGGER IF NOT EXISTS clan_link_checks_guard BEFORE INSERT ON clan_link_checks BEGIN
  SELECT RAISE(ABORT,'clans:identity-conflict') WHERE
    (SELECT COUNT(*) FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE c.archived_at IS NULL
      AND COALESCE((SELECT tg_id FROM account_links WHERE google_id=m.account_id),m.account_id)=NEW.tg)>1
    OR (SELECT COUNT(*) FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE c.archived_at IS NULL
      AND COALESCE((SELECT tg_id FROM account_links WHERE google_id=m.account_id),m.account_id)
        =COALESCE((SELECT tg_id FROM account_links WHERE google_id=NEW.web),NEW.web))>1;
  SELECT RAISE(ABORT,'clans:clan-both') WHERE
    NEW.tg<>COALESCE((SELECT tg_id FROM account_links WHERE google_id=NEW.web),NEW.web)
    AND EXISTS(SELECT 1 FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE c.archived_at IS NULL
      AND COALESCE((SELECT tg_id FROM account_links WHERE google_id=m.account_id),m.account_id)=NEW.tg)
    AND EXISTS(SELECT 1 FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE c.archived_at IS NULL
      AND COALESCE((SELECT tg_id FROM account_links WHERE google_id=m.account_id),m.account_id)
        =COALESCE((SELECT tg_id FROM account_links WHERE google_id=NEW.web),NEW.web));
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS clan_members_archive AFTER DELETE ON clan_members BEGIN
  UPDATE clans SET archived_at=OLD.joined_at, revision=revision+1
    WHERE id=OLD.clan_id AND NOT EXISTS(SELECT 1 FROM clan_members WHERE clan_id=OLD.clan_id);
  UPDATE clan_invites SET status='closed' WHERE clan_id=OLD.clan_id AND status='open'
    AND EXISTS(SELECT 1 FROM clans WHERE id=OLD.clan_id AND archived_at IS NOT NULL);
END;
