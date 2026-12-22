-- 1.7: admin bot journal, dialog state, site flags (maintenance), hourly server error counters and the admin message queue.
-- Create-if-missing only; the Functions and the Cron worker also create these at first use (server/admin-core.js).
CREATE TABLE IF NOT EXISTS admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT, action TEXT, payload TEXT, result TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS admin_state (key TEXT PRIMARY KEY, value TEXT, expires_at INTEGER);
CREATE TABLE IF NOT EXISTS site_flags (key TEXT PRIMARY KEY, value TEXT, updated_at INTEGER, updated_by TEXT);
CREATE TABLE IF NOT EXISTS server_events (hour TEXT, kind TEXT, n INTEGER DEFAULT 0, PRIMARY KEY(hour, kind));
CREATE TABLE IF NOT EXISTS admin_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT, created_at INTEGER, sent_at INTEGER);
