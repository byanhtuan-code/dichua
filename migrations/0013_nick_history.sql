-- D-46: one-time nickname change. Created at runtime by ensureGameSchema (server/nick-history.js NICK_HISTORY_SCHEMA);
-- this file only records the schema history. Not executed by hand.
CREATE TABLE IF NOT EXISTS nick_history (account_id TEXT NOT NULL PRIMARY KEY, old_nick TEXT NOT NULL UNIQUE COLLATE NOCASE, new_nick TEXT NOT NULL COLLATE NOCASE, changed_at INTEGER NOT NULL);
