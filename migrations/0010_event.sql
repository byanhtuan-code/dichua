-- 1.15 Halloween event (server/pt-event.js): event runs, per-player progress and exactly-once claims.
-- Additive only: create-if-missing, no change to existing tables, no backfill. The Functions also create these tables at
-- the first event request (ensureEventSchema), and only while an event window is configured, so running this file is
-- optional. Owner-run deployment step; not applied by the event branch.
CREATE TABLE IF NOT EXISTS event_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT, account_id TEXT, started_at INTEGER, finished_at INTEGER, floors INTEGER DEFAULT 0, floor_time_s INTEGER DEFAULT 0, time_s INTEGER DEFAULT 0, kills INTEGER DEFAULT 0, level INTEGER DEFAULT 0, no_heal INTEGER DEFAULT 0, lit INTEGER DEFAULT 0, candles INTEGER DEFAULT 0, flags TEXT DEFAULT '', nonce TEXT);
CREATE INDEX IF NOT EXISTS event_runs_account ON event_runs(account_id, event, started_at DESC);
-- One row per player and event: lifetime candles, today's ordinary-run candles, the board best and achievement counters.
CREATE TABLE IF NOT EXISTS event_players (event TEXT, account_id TEXT, candles INTEGER DEFAULT 0, today_day TEXT DEFAULT '', today_n INTEGER DEFAULT 0, best_floors INTEGER DEFAULT 0, best_time_s INTEGER DEFAULT 0, best_at INTEGER DEFAULT 0, best_run INTEGER DEFAULT 0, no_heal INTEGER DEFAULT 0, lit INTEGER DEFAULT 0, PRIMARY KEY(event, account_id));
CREATE INDEX IF NOT EXISTS event_board ON event_players(event, best_floors DESC, best_time_s ASC, best_at ASC);
-- The primary key makes every claim (book tier, achievement, place prize) exactly once per account.
CREATE TABLE IF NOT EXISTS event_claims (event TEXT, account_id TEXT, kind TEXT, key TEXT, reward TEXT, at INTEGER, PRIMARY KEY(event, account_id, kind, key));
