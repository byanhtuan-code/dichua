// C8 assembles the exact native C2 parent tables and typed tables in reserved unreleased0021.
export const DAILY_CLAIM_SCHEMA=Object.freeze([
`CREATE TABLE IF NOT EXISTS c2_daily_training_attempts (
  account_id TEXT NOT NULL, request_id TEXT NOT NULL, attempt_id TEXT NOT NULL,
  created INTEGER NOT NULL, day TEXT NOT NULL, started_at INTEGER NOT NULL, config_json TEXT NOT NULL,
  finished_at INTEGER, cancelled_at INTEGER, time_s INTEGER, kills INTEGER, level INTEGER,
  flags TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(account_id, request_id), UNIQUE(account_id, attempt_id)
);`,
`CREATE TABLE IF NOT EXISTS c2_daily_finishes (
  mode TEXT NOT NULL CHECK(mode IN ('daily-ranked','daily-training')),
  parent_id TEXT NOT NULL, account_id TEXT NOT NULL, created INTEGER NOT NULL,
  day TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER NOT NULL,
  finish_id TEXT NOT NULL, admission_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
  fingerprint TEXT NOT NULL, config_json TEXT NOT NULL, nonce TEXT NOT NULL UNIQUE,
  accepted INTEGER NOT NULL CHECK(accepted=1), flags TEXT NOT NULL CHECK(flags=''),
  PRIMARY KEY(mode, account_id, parent_id), UNIQUE(mode, account_id, finish_id)
);`,
`CREATE TABLE IF NOT EXISTS c8_daily_admission_bindings(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,mode TEXT NOT NULL,parent_id TEXT NOT NULL,day TEXT NOT NULL,started_at INTEGER NOT NULL,config_json TEXT NOT NULL,delivery_protocol TEXT,UNIQUE(account_id,mode,parent_id));`,
`CREATE TABLE IF NOT EXISTS c8_daily_claim_receipts(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,mode TEXT NOT NULL,parent_id TEXT NOT NULL,finish_id TEXT NOT NULL,payload_hash TEXT NOT NULL,native_fingerprint TEXT NOT NULL,native_nonce TEXT NOT NULL,receipt TEXT NOT NULL,source_earned INTEGER NOT NULL DEFAULT 0,accepted_at INTEGER NOT NULL,UNIQUE(account_id,finish_id),UNIQUE(account_id,mode,parent_id));`
]);
