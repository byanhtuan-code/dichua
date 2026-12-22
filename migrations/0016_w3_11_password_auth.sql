-- File-only delivery. Apply only with the owner's explicit rollout approval.
CREATE TABLE password_credentials (
  login_key TEXT PRIMARY KEY,
  account_id TEXT NOT NULL UNIQUE,
  scheme TEXT NOT NULL,
  iterations INTEGER NOT NULL,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  recovery_hash TEXT NOT NULL,
  generation INTEGER NOT NULL DEFAULT 1,
  auth_epoch INTEGER NOT NULL DEFAULT 1,
  needs_recovery INTEGER NOT NULL DEFAULT 1,
  request_id TEXT UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE password_transfers (
  transfer_id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE,
  account_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  committed_at INTEGER NOT NULL
);
CREATE TABLE password_rate (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE password_aliases (
  source TEXT PRIMARY KEY,
  target TEXT NOT NULL,
  archived_created INTEGER,
  linked_at INTEGER NOT NULL
);
CREATE TABLE password_provider_receipts (
  token TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  target TEXT NOT NULL,
  auth_epoch INTEGER NOT NULL,
  committed_at INTEGER NOT NULL
);
-- A failed assertion aborts the entire enclosing D1 batch, including prior writes.
CREATE TABLE password_assertions (token TEXT PRIMARY KEY, valid INTEGER NOT NULL CHECK(valid = 1));
