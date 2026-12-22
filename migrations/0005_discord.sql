-- Additive Discord outbox. Apply to the existing game DB only after owner review.
CREATE TABLE IF NOT EXISTS discord_interactions(id TEXT PRIMARY KEY, kind INTEGER, ack TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS discord_rate_limits(user_id TEXT PRIMARY KEY, last_at INTEGER NOT NULL, recent TEXT NOT NULL, last_interaction TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS discord_bugs(id INTEGER PRIMARY KEY AUTOINCREMENT, interaction_id TEXT UNIQUE NOT NULL, discord_user_id TEXT NOT NULL, submitted_nick TEXT NOT NULL, category TEXT NOT NULL, summary TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'New', closed_at INTEGER, delivery_state TEXT NOT NULL DEFAULT 'pending', thread_id TEXT, last_error_code TEXT);
CREATE TABLE IF NOT EXISTS discord_bug_events(id INTEGER PRIMARY KEY AUTOINCREMENT, bug_id INTEGER NOT NULL, interaction_id TEXT UNIQUE NOT NULL, actor TEXT NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS discord_links(account_id TEXT PRIMARY KEY, discord_user_id TEXT UNIQUE NOT NULL, verified_at INTEGER NOT NULL, verified_by TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS discord_jobs(key TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, lease_owner TEXT, lease_until INTEGER NOT NULL DEFAULT 0, remote_id TEXT, last_error TEXT, uncertain INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS discord_jobs_due ON discord_jobs(state,next_at,lease_until);
CREATE UNIQUE INDEX IF NOT EXISTS discord_status_inflight ON discord_jobs(json_extract(payload,'$.id')) WHERE kind='status' AND state IN ('pending','retry','running','blocked','needs_review');
CREATE TABLE IF NOT EXISTS discord_state(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS discord_news_cursor(article_id TEXT PRIMARY KEY, hash TEXT NOT NULL, revision TEXT NOT NULL, message_id TEXT, skipped INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS discord_season_roles(season TEXT NOT NULL, account_id TEXT NOT NULL, discord_user_id TEXT NOT NULL DEFAULT '', role_id TEXT NOT NULL, desired INTEGER NOT NULL, current INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'pending', PRIMARY KEY(season,account_id,role_id));
CREATE INDEX IF NOT EXISTS discord_bug_retention ON discord_bugs(closed_at);
