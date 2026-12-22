-- Extraction rift proof (SPEC-EXTRACTION-RIFT-PROOF-20261118): server-issued rift encounters (at most one open per run) and
-- one receipt per consumed encounter. Additive only; no existing table or save is touched. Number 0046 assigned by team 19.11.
-- Must equal EXTRACTION_SCHEMA_RIFT in server/extraction-rift-config.js (tests/extraction-rift-proof.node.mjs compares them).
-- Written only while EXTRACTION_RIFT_PROOF_ENABLED is on; the runtime also creates the tables then.
CREATE TABLE IF NOT EXISTS extraction_rift_encounters (run_id INTEGER NOT NULL, encounter_id TEXT NOT NULL, account_id TEXT NOT NULL, session_id TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','won','lost','expired')), opened_at INTEGER NOT NULL, paused_ms_at_open INTEGER NOT NULL, won_at INTEGER, x INTEGER NOT NULL, y INTEGER NOT NULL, PRIMARY KEY(run_id, encounter_id));
CREATE UNIQUE INDEX IF NOT EXISTS extraction_rift_one_open ON extraction_rift_encounters(run_id) WHERE state='open';
CREATE TABLE IF NOT EXISTS extraction_rift_receipts (account_id TEXT NOT NULL, run_id INTEGER NOT NULL, encounter_id TEXT NOT NULL, pickup_id TEXT NOT NULL, nonce TEXT NOT NULL UNIQUE, fight_ms INTEGER NOT NULL, config_version INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(account_id, run_id, encounter_id));
