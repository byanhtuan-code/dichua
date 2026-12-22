-- Extraction hub contracts for U1 (1.46, SPEC-EXTRACTION-U1-146-20261119 S1-S3): the gear loadout a run brings from Storage, and the
-- daily market offers (extraction_market, extraction_market_days: byte-identical to EXTRACTION_SCHEMA_ECONOMY in server/extraction-schema.js,
-- which no migration created before). Additive only; no existing table, column or save is touched. Number 0048: next free after 0047.
-- Must equal EXTRACTION_SCHEMA_HUB in server/extraction-hub-config.js (tests/extraction-hub-contracts.node.mjs compares them).
-- Written only while EXTRACTION_PREP_ENABLED / EXTRACTION_STORAGE_ENABLED / EXTRACTION_MARKET_ENABLED is on; the runtime also creates the tables then.
CREATE TABLE IF NOT EXISTS extraction_loadout (account_id TEXT NOT NULL, event TEXT NOT NULL, run_id INTEGER NOT NULL, item_id INTEGER NOT NULL, slot TEXT NOT NULL, item_key TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'in-run' CHECK(state IN ('in-run','returned','burned')), applied_at INTEGER NOT NULL, settled_at INTEGER, PRIMARY KEY(run_id, slot), UNIQUE(run_id, item_id));
CREATE UNIQUE INDEX IF NOT EXISTS extraction_loadout_live ON extraction_loadout(item_id) WHERE state='in-run';
CREATE INDEX IF NOT EXISTS extraction_loadout_account ON extraction_loadout(account_id, event, state);
CREATE TABLE IF NOT EXISTS extraction_market (account_id TEXT NOT NULL, event TEXT NOT NULL, day TEXT NOT NULL, slot INTEGER NOT NULL, item_key TEXT NOT NULL, price INTEGER NOT NULL, sold INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}', PRIMARY KEY(account_id, event, day, slot));
CREATE INDEX IF NOT EXISTS extraction_market_account ON extraction_market(account_id, day);
CREATE TABLE IF NOT EXISTS extraction_market_days (account_id TEXT NOT NULL, event TEXT NOT NULL, day TEXT NOT NULL, refresh_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(account_id, event, day));
