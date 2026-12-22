-- Mega access A2 (spec SPEC-MEGA-ACCESS-A2-20261117.md section 7): the server-paid region pull and its Mega stones.
-- Additive only; nothing reads these tables while MEGA_REGION_POOLS is off. Same statements as
-- server/mega-region-server.js MEGA_REGION_SCHEMA (the route also creates them if absent).
CREATE TABLE IF NOT EXISTS mega_region_counter (
  account_id TEXT NOT NULL,
  region TEXT NOT NULL,
  pulls INTEGER NOT NULL DEFAULT 0,   -- region pulls the server paid (lifetime, counted only by the server)
  drops INTEGER NOT NULL DEFAULT 0,   -- stones dropped (stone sequence number)
  miss INTEGER NOT NULL DEFAULT 0,    -- non-target stones in a row (pity)
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, region)
);
CREATE TABLE IF NOT EXISTS mega_region_receipt (
  id TEXT PRIMARY KEY,                -- the stone id written into the save
  account_id TEXT NOT NULL,
  region TEXT NOT NULL,
  form TEXT NOT NULL,
  shiny INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  created INTEGER NOT NULL,
  UNIQUE (account_id, region, seq)
);
CREATE TABLE IF NOT EXISTS mega_region_op (
  account_id TEXT NOT NULL,
  id TEXT NOT NULL,                   -- the page's idempotency key
  state TEXT NOT NULL,                -- committed | rejected
  intent TEXT NOT NULL,               -- {id, created, gen, n, use}; a replay must match it
  receipt TEXT,                       -- committed: results and stones, returned again on a replay
  error TEXT,                         -- rejected: the durable reason
  at INTEGER NOT NULL,
  PRIMARY KEY (account_id, id)
);
