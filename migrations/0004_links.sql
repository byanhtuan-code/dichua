-- 1.7: Google accounts linked to their Telegram anchor (server/pt-telegram.js). Create-if-missing only; the Functions
-- also create it at first use, so running this file is optional.
CREATE TABLE IF NOT EXISTS account_links (google_id TEXT PRIMARY KEY, tg_id TEXT NOT NULL, linked_at INTEGER);
CREATE INDEX IF NOT EXISTS account_links_tg ON account_links(tg_id);
