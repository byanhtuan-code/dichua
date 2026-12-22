-- Owner-run deployment step only. No remote execution is part of the local candidate.
-- SQLite/D1 UTC 'now' is constant throughout this single statement.
-- Add current day/month projections without altering runs, players or rewards.
WITH periods(scope, since, until) AS (
  SELECT 'd:' || strftime('%Y-%m-%d', 'now'),
    unixepoch('now', 'start of day') * 1000, unixepoch('now', 'start of day', '+1 day') * 1000
  UNION ALL
  SELECT 'm:' || strftime('%Y-%m', 'now'),
    unixepoch('now', 'start of month') * 1000, unixepoch('now', 'start of month', '+1 month') * 1000
), candidates AS (
  SELECT s.scope, r.*, ROW_NUMBER() OVER (
    PARTITION BY s.scope, r.region, r.account_id ORDER BY r.time_s DESC, r.kills DESC, r.id ASC
  ) AS place
  FROM periods s JOIN runs r ON r.created_at >= s.since AND r.created_at < s.until
  JOIN players p ON p.account_id = r.account_id
  WHERE r.flags = '' AND p.banned = 0
)
INSERT INTO best_runs(scope, region, partner, account_id, time_s, kills, level, run_id, at)
SELECT scope, region, 0, account_id, time_s, kills, level, id, created_at
FROM candidates WHERE place = 1
ON CONFLICT(scope, region, partner, account_id) DO UPDATE SET
  time_s = excluded.time_s, kills = excluded.kills, level = excluded.level,
  run_id = excluded.run_id, at = excluded.at
WHERE excluded.time_s > best_runs.time_s OR (excluded.time_s = best_runs.time_s AND
  (excluded.kills > best_runs.kills OR (excluded.kills = best_runs.kills AND excluded.run_id < best_runs.run_id)));
