-- 1.2: the Discord link (server/discord/link.js, server/pt-discord-link.js). Additive only: no existing table changes;
-- discord_links itself comes from 0005_discord.sql. The Functions and the interactions Worker also create these at
-- first use, so running this file is optional.
CREATE TABLE IF NOT EXISTS discord_link_codes(code_hash TEXT PRIMARY KEY, owner TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, used_by TEXT);
CREATE INDEX IF NOT EXISTS discord_link_codes_owner ON discord_link_codes(owner, created_at);
CREATE TABLE IF NOT EXISTS discord_link_tries(user_id TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS discord_link_tries_by ON discord_link_tries(user_id, at);
CREATE TABLE IF NOT EXISTS discord_link_rewards(discord_user_id TEXT PRIMARY KEY, account_id TEXT UNIQUE NOT NULL, via TEXT UNIQUE NOT NULL, at INTEGER NOT NULL);
