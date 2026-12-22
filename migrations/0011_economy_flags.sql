-- Economy shadow check (TASK-ECONOMY-SERVER): uploads whose growth is above the server ceiling. Additive; the code also
-- creates it with CREATE TABLE IF NOT EXISTS (server/pt-economy.js ECONOMY_SCHEMA, a test keeps the two equal).
CREATE TABLE IF NOT EXISTS economy_flags (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, currency TEXT NOT NULL, delta INTEGER NOT NULL, ceiling INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT 'growth', rev INTEGER NOT NULL, elapsed_s INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS economy_flags_at ON economy_flags(at);
CREATE INDEX IF NOT EXISTS economy_flags_account ON economy_flags(account_id, at);
