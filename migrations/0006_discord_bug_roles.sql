-- Lifetime awards survive report retention. No backfill of historical statuses.
CREATE TABLE IF NOT EXISTS discord_bug_roles(discord_user_id TEXT PRIMARY KEY, role_id TEXT NOT NULL, bug_id INTEGER NOT NULL, interaction_id TEXT NOT NULL, actor TEXT NOT NULL, earned_at INTEGER NOT NULL, current INTEGER NOT NULL DEFAULT 0 CHECK (current IN (0,1)), state TEXT NOT NULL DEFAULT 'pending');
