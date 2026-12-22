-- 1.2: players, runs, promo codes, gifts, reports, admin log and rate-limit attempts. Create-if-missing only; the
-- Functions also create these at first use (server/pt-game.js ensureGameSchema), so running this file is optional.
CREATE TABLE IF NOT EXISTS players (account_id TEXT PRIMARY KEY, nick TEXT UNIQUE COLLATE NOCASE, avatar_dex INTEGER DEFAULT 0, avatar_shiny INTEGER DEFAULT 0, frame TEXT DEFAULT '', created_at INTEGER, last_seen INTEGER, banned INTEGER DEFAULT 0, hide_builds INTEGER DEFAULT 0, best_rank INTEGER DEFAULT 0, best_rank_season TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT, season TEXT, region TEXT, partner_dex INTEGER, time_s INTEGER, kills INTEGER, level INTEGER, build TEXT, rules INTEGER, flags TEXT DEFAULT '', created_at INTEGER);
CREATE INDEX IF NOT EXISTS runs_account ON runs(account_id, created_at DESC);
-- Leaderboards: one best row per player for each (season or 'all', region, partner or 0).
CREATE TABLE IF NOT EXISTS best_runs (scope TEXT, region TEXT, partner INTEGER, account_id TEXT, time_s INTEGER, kills INTEGER, level INTEGER, run_id INTEGER, at INTEGER, PRIMARY KEY(scope, region, partner, account_id));
CREATE INDEX IF NOT EXISTS best_board ON best_runs(scope, region, partner, time_s DESC, kills DESC);
CREATE TABLE IF NOT EXISTS promo_codes (code TEXT PRIMARY KEY, reward TEXT, max_uses INTEGER, uses INTEGER DEFAULT 0, expires_at INTEGER, created_by TEXT, created_at INTEGER, note TEXT);
CREATE TABLE IF NOT EXISTS promo_redemptions (code TEXT, account_id TEXT, at INTEGER, PRIMARY KEY(code, account_id));
CREATE TABLE IF NOT EXISTS gifts (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT, reward TEXT, message TEXT, from_admin TEXT, created_at INTEGER, claimed_at INTEGER);
CREATE INDEX IF NOT EXISTS gifts_account ON gifts(account_id, claimed_at);
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER, reporter TEXT, reason TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY AUTOINCREMENT, admin TEXT, action TEXT, payload TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS attempts (account_id TEXT, kind TEXT, at INTEGER);
CREATE INDEX IF NOT EXISTS attempts_by ON attempts(account_id, kind, at);
