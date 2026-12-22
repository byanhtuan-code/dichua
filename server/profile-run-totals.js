export const PROFILE_ORDINARY_SQL = `SELECT COUNT(*) AS runs, COALESCE(SUM(kills),0) AS kills FROM runs WHERE account_id = ? AND flags NOT IN ('hidden')`;

// Probe the existing (day, account_id) primary key once per calendar day. Cost grows with
// calendar history, not the number of players; no account-wide table scan or new index.
// Both lifetime totals use all matching rows before the recent-history limit.
export const PROFILE_DAILY_SQL = `WITH RECURSIVE days(day, last) AS (
  SELECT (SELECT MIN(day) FROM daily_runs), (SELECT MAX(day) FROM daily_runs)
  UNION ALL SELECT date(day, '+1 day'), last FROM days WHERE day < last
) SELECT d.*, COUNT(*) OVER () AS total, COALESCE(SUM(d.kills) OVER (), 0) AS total_kills FROM days CROSS JOIN daily_runs d
  ON d.day = days.day AND d.account_id = ?
  WHERE d.finished_at IS NOT NULL AND d.flags = ''
  ORDER BY d.finished_at DESC, d.day DESC LIMIT 10`;
