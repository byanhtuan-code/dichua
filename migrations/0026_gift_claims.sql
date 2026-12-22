-- First-login gift campaigns (P1 #6). FILE ONLY: this migration is not applied to any database by the package;
-- the owner's approval is required before `wrangler d1 migrations apply`. Every statement is idempotent.
-- One row per account and gift id is the exactly-once entitlement: a repeated claim cannot insert a second row.
CREATE TABLE IF NOT EXISTS gift_claims (
  account_id TEXT NOT NULL,
  gift_id    TEXT NOT NULL,
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, gift_id)
);
