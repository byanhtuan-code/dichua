-- Clans V2 progress (Review A s1 A1): personal weekly stars are bound to the clan of the account's first counted row in the
-- clan week. This read index serves that lookup (account_id, accepted_at range, ordered) without scanning clan_run_points.
-- Additive only; no row changes.
CREATE INDEX IF NOT EXISTS clan_run_points_account_time ON clan_run_points(account_id, accepted_at);

-- B8 read-cost measurement (Review A 9481d093 A1): cap-saturating history must not be summed on every level read.
-- Spec section 3 reserves 0037 for measured progress read costs. Index-only and idempotent; no projection or counter.
-- Databases that already applied the earlier 0037 must reapply these CREATE INDEX IF NOT EXISTS statements before B8 ON.
CREATE INDEX IF NOT EXISTS clan_run_points_level ON clan_run_points(
  clan_id, CAST((accepted_at - 345600000) / 604800000 AS INTEGER), -points, kind, run_ref, account_id
) WHERE points>0;
