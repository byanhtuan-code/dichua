-- Ghost Night board: the pokemon a listed event run was played with (PLAN-C4-GENGAR-BOARD-AVATARS, D-176). Created at
-- runtime by ensureEventSchema (server/pt-event.js EVENT_SCHEMA), like the other event tables; this file only records the
-- schema history. Additive only, no backfill: runs finished before this table existed have no row.
CREATE TABLE IF NOT EXISTS event_run_mon (run_id INTEGER PRIMARY KEY, dex INTEGER NOT NULL, shiny INTEGER NOT NULL DEFAULT 0);
