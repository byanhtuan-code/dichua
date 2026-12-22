-- Gengar code-create replay ledger (request_id -> stored answer). Create-if-missing; the handler also creates it.
CREATE TABLE IF NOT EXISTS gengar_requests (request_id TEXT PRIMARY KEY, actor TEXT NOT NULL, op TEXT NOT NULL, code TEXT NOT NULL, status INTEGER NOT NULL, answer TEXT NOT NULL, at INTEGER NOT NULL);
