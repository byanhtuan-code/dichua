-- Additive index only. Existing accounts, runs, rewards and best results are preserved.
-- A best_runs change writes one additional index entry; no progress backfill is needed.
CREATE INDEX IF NOT EXISTS best_account_scope ON best_runs(account_id,scope,partner,time_s DESC);
