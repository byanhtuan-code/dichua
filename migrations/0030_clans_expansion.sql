-- Clans expansion and join modes. Additive; apply to synthetic local D1 until separately approved.
-- Existing clans backfill to capacity 20, closed (invite-only) join mode and no officers. No member is removed.
ALTER TABLE clans ADD COLUMN capacity INTEGER NOT NULL DEFAULT 20 CHECK(capacity BETWEEN 20 AND 40);
ALTER TABLE clans ADD COLUMN capacity_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE clans ADD COLUMN join_mode TEXT NOT NULL DEFAULT 'closed' CHECK(join_mode IN ('open','request','closed'));
ALTER TABLE clan_members ADD COLUMN is_officer INTEGER NOT NULL DEFAULT 0 CHECK(is_officer IN (0,1));
CREATE TRIGGER IF NOT EXISTS clans_capacity_monotonic BEFORE UPDATE OF capacity ON clans WHEN NEW.capacity<OLD.capacity BEGIN
  SELECT RAISE(ABORT,'clans:capacity-shrink');
END;
DROP TRIGGER IF EXISTS clan_members_guard;
CREATE TRIGGER clan_members_guard BEFORE INSERT ON clan_members BEGIN
  SELECT RAISE(ABORT,'clans:closed') WHERE NOT EXISTS (SELECT 1 FROM clans WHERE id=NEW.clan_id AND archived_at IS NULL);
  SELECT RAISE(ABORT,'clans:full') WHERE (SELECT COUNT(*) FROM clan_members WHERE clan_id=NEW.clan_id)>=(SELECT capacity FROM clans WHERE id=NEW.clan_id);
  SELECT RAISE(ABORT,'clans:member') WHERE EXISTS (
    SELECT 1 FROM clan_members m WHERE COALESCE((SELECT tg_id FROM account_links WHERE google_id=m.account_id),m.account_id)
      = COALESCE((SELECT tg_id FROM account_links WHERE google_id=NEW.account_id),NEW.account_id));
END;
CREATE TABLE IF NOT EXISTS clan_requests (
  id TEXT PRIMARY KEY,
  clan_id TEXT NOT NULL REFERENCES clans(id),
  account_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('open','approved','declined','cancelled','closed')),
  decision_nonce TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS clan_requests_open_clan ON clan_requests(clan_id,account_id) WHERE status='open';
CREATE UNIQUE INDEX IF NOT EXISTS clan_requests_open_account ON clan_requests(account_id) WHERE status='open';
CREATE TRIGGER IF NOT EXISTS clan_members_close_requests AFTER INSERT ON clan_members BEGIN
  UPDATE clan_requests SET status='closed' WHERE status='open'
    AND COALESCE((SELECT tg_id FROM account_links WHERE google_id=account_id),account_id)
      = COALESCE((SELECT tg_id FROM account_links WHERE google_id=NEW.account_id),NEW.account_id);
END;
CREATE TABLE IF NOT EXISTS clan_expansions (
  id TEXT PRIMARY KEY,
  clan_id TEXT NOT NULL REFERENCES clans(id),
  opener TEXT NOT NULL,
  op_key TEXT NOT NULL,
  from_capacity INTEGER NOT NULL,
  to_capacity INTEGER NOT NULL CHECK(to_capacity<=40 AND to_capacity>from_capacity),
  expected_capacity_revision INTEGER NOT NULL,
  price INTEGER NOT NULL CHECK(price>0),
  step INTEGER NOT NULL CHECK(step>0),
  config_version INTEGER NOT NULL,
  pooled INTEGER NOT NULL DEFAULT 0 CHECK(pooled>=0 AND pooled<=price),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  closed_at INTEGER,
  state TEXT NOT NULL CHECK(state IN ('open','completed','cancelled','failed')),
  pool_only INTEGER NOT NULL DEFAULT 0 CHECK(pool_only IN (0,1)),
  reason TEXT,
  cancel_key TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS clan_expansions_open ON clan_expansions(clan_id) WHERE state='open';
CREATE UNIQUE INDEX IF NOT EXISTS clan_expansions_op ON clan_expansions(opener,op_key);
CREATE TABLE IF NOT EXISTS clan_expansion_contributions (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES clan_expansions(id),
  payer TEXT NOT NULL,
  idem_key TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>0),
  fingerprint TEXT NOT NULL,
  nonce TEXT NOT NULL,
  rev_before INTEGER NOT NULL,
  rev_after INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('escrowed','consumed','refunded')),
  refund_id TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS clan_expansion_contrib_key ON clan_expansion_contributions(payer,idem_key);
CREATE INDEX IF NOT EXISTS clan_expansion_contrib_campaign ON clan_expansion_contributions(campaign_id,state);
CREATE TABLE IF NOT EXISTS clan_expansion_refunds (
  id TEXT PRIMARY KEY,
  contribution_id TEXT NOT NULL UNIQUE REFERENCES clan_expansion_contributions(id),
  payer TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>0),
  rev_before INTEGER NOT NULL,
  rev_after INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
-- Transient assertion statement for D1 batches: ok<>1 aborts the whole batch; successful inserts store nothing.
CREATE TABLE IF NOT EXISTS clan_exp_assert (ok INTEGER, tag TEXT);
CREATE TRIGGER IF NOT EXISTS clan_exp_assert_guard BEFORE INSERT ON clan_exp_assert BEGIN
  SELECT RAISE(ABORT,'clanexp:assert') WHERE NEW.ok IS NOT 1;
  SELECT RAISE(IGNORE);
END;
