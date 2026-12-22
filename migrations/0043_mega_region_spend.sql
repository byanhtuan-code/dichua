-- Mega access A2, 1.46 (spec gdd/SPEC-A2-MEGA-ACQUISITION-146-20261119.md): one row per consumed region Mega stone.
-- Additive only; nothing reads or writes it while MEGA_REGION_POOLS and MEGA_LEVELS are off. Same statement as
-- server/mega-region-spend.js MEGA_REGION_SPEND_SCHEMA (the route also creates it if absent while a flag is on).
CREATE TABLE IF NOT EXISTS mega_region_spend (
  account_id TEXT NOT NULL,
  stone_id TEXT NOT NULL,             -- the server-issued stone (mega_region_receipt.id); consumed once
  op TEXT NOT NULL,                   -- the operation id that spent it (mega_region_op.id)
  use TEXT NOT NULL,                  -- unlock | shiny | level | dust
  form TEXT NOT NULL,
  dust INTEGER NOT NULL DEFAULT 0,    -- 3000 for an overflow stone, else 0
  at INTEGER NOT NULL,
  PRIMARY KEY (account_id, stone_id)
);
