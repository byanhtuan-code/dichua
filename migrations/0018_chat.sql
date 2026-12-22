-- Chat v1 schema (TASK DS-25). FILE ONLY: this migration is not applied to any database by this package; the owner's
-- "yes" is required before `wrangler d1 migrations apply`. Every test of the store runs it on in-memory node:sqlite.
--
-- 0017 is reserved by the duel branch (DS-18). This file does not depend on it, so it can be applied before or after
-- the duel migration; numbering it 0018 avoids a collision when both branches integrate.
--
-- D1 is the source of truth for the last messages of each channel (seven days, at most CHAT.history per channel). The
-- ChatHub Durable Object keeps a cache of the same window and rebuilds it from here after an eviction.

CREATE TABLE IF NOT EXISTS chat_messages (
  id          TEXT PRIMARY KEY,              -- "<channel>:<seq>"
  channel     TEXT NOT NULL,                 -- global | moments | club | group
  seq         INTEGER NOT NULL,              -- monotonic per channel
  account_id  TEXT NOT NULL,                 -- internal only, never returned to a browser
  nick        TEXT NOT NULL,                 -- public nick snapshot at post time
  kind        TEXT NOT NULL,                 -- user | moment
  text        TEXT NOT NULL DEFAULT '',      -- plain text, escaped by the client, never HTML
  payload     TEXT NOT NULL DEFAULT '',      -- JSON for a server moment card
  moment_key  TEXT,                          -- dedupe lock for server moments
  filtered    INTEGER NOT NULL DEFAULT 0,    -- the profanity list replaced at least one word
  gg          INTEGER NOT NULL DEFAULT 0,    -- GG count of a moment card
  created_at  INTEGER NOT NULL,
  UNIQUE(channel, seq)
);

-- A repeated moment_key must roll the whole batch back instead of publishing a second card.
CREATE UNIQUE INDEX IF NOT EXISTS chat_messages_moment ON chat_messages(moment_key) WHERE moment_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_messages_channel ON chat_messages(channel, seq DESC);
CREATE INDEX IF NOT EXISTS chat_messages_created ON chat_messages(created_at);

-- One row per published server event, the durable half of the moment dedupe (the leader map lives in the object).
CREATE TABLE IF NOT EXISTS chat_moments (
  moment_key TEXT PRIMARY KEY,
  channel    TEXT NOT NULL,
  at         INTEGER NOT NULL
);

-- One report per reporter and message. The message snapshot keeps the report reviewable after the seven-day
-- retention has removed the original; status is for the owner's SQL/admin review, no new admin UI is part of v1.
CREATE TABLE IF NOT EXISTS chat_reports (
  message_id   TEXT NOT NULL,
  reporter     TEXT NOT NULL,
  channel      TEXT NOT NULL,
  reason       TEXT NOT NULL,                -- spam | abuse | link | other
  message_nick TEXT NOT NULL DEFAULT '',
  message_text TEXT NOT NULL DEFAULT '',
  message_at   INTEGER NOT NULL DEFAULT 0,
  at           INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open',
  PRIMARY KEY(message_id, reporter)
);
CREATE INDEX IF NOT EXISTS chat_reports_open ON chat_reports(status, at DESC);

-- One GG per account and moment card; the counter on chat_messages is the cached total.
CREATE TABLE IF NOT EXISTS chat_gg (
  message_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  at         INTEGER NOT NULL,
  PRIMARY KEY(message_id, account_id)
);
