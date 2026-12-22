-- Clans V2 block 3: founding receipts (CLAN_FOUNDING_V2_ENABLED). Additive only. One row per paid founding; the debit,
-- this receipt and the new clan are written in one D1 batch (server/pt-clans-founding.js). Not refunded on disband.
CREATE TABLE IF NOT EXISTS clans_founding (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  op_key TEXT NOT NULL,
  clan_id TEXT NOT NULL UNIQUE,   -- no FK: the receipt is inserted before the clan row in the same batch; clans are archived, never deleted
  cost INTEGER NOT NULL CHECK(cost>0),
  nonce TEXT NOT NULL,
  rev_before INTEGER NOT NULL,
  rev_after INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  config_version INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS clans_founding_op ON clans_founding(account_id, op_key);
