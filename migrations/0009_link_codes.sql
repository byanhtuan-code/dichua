-- 1.15.1: one-time codes that link a Telegram and a browser account (server/pt-link.js). Additive only: no existing
-- table changes. The Functions also create these at first use, so running this file is optional.
CREATE TABLE IF NOT EXISTS link_codes (code_hash TEXT PRIMARY KEY, owner TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, used_tg TEXT, used_web TEXT);
CREATE INDEX IF NOT EXISTS link_codes_owner ON link_codes(owner, created_at);
CREATE TABLE IF NOT EXISTS link_events (tg_id TEXT PRIMARY KEY, google_id TEXT NOT NULL, keep TEXT NOT NULL, archive_id TEXT NOT NULL, archived_created INTEGER, code_hash TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS link_tries (account_id TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS link_tries_by ON link_tries(account_id, at);
