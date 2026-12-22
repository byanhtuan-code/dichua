/* T041 unified seasons: the statements the existing writers append to their OWN batches while SEASONS_ENABLED is on.
   No import of the route modules (pt-game, coop-board, duel), so every writer can use it without an import cycle.
   The season is resolved INSIDE each statement from the row's own timestamp (runs.created_at, clan_run_points via the
   run/receipt time, coop_runs.accepted_at, the duel's settle time): no extra read; 1 ms before ends_at counts, 1 ms after
   goes to the next season. A season boundary never refuses or drops a write: a row for a season that is already closed
   is stored and stamped too, and the 0056 triggers mark that frozen bucket for one post-close correction.*/
import { seasonsEnabled } from './seasons-config.js';

export const SEASON_SCOPE_PREFIX = 'S:';
/* The season containing a time expression `at` (any state; closed seasons are corrected after the fact) (a column or a bound '?'), or NULL. Bounded by seasons_time. */
export const openSeasonAt = at => `(SELECT s.id FROM seasons s WHERE s.starts_at <= ${at} AND s.ends_at > ${at}
  ORDER BY s.starts_at DESC LIMIT 1)`;

/* Schema presence of migration 0056, cached per binding. Absent = the flag behaves as OFF (never a schema write). */
const ready = new WeakMap();
export async function seasonsInstalled(db) {
  if (!db) return false;
  if (ready.get(db) === true) return true;
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN
    ('seasons', 'season_results', 'season_grants', 'season_clan_points', 'season_clan_members', 'season_coop_best', 'season_corrections')`).first();
  const ok = Number(row && row.n) === 7;
  if (ok) ready.set(db, true);
  return ok;
}
/* Flag on AND migration present: the only condition under which any writer adds a season statement. */
export async function seasonsActive(env, db) {
  if (!seasonsEnabled(env)) return false;
  try { return await seasonsInstalled(db); } catch { return false; }
}

const BETTER_SOLO = 'excluded.time_s > best_runs.time_s OR (excluded.time_s = best_runs.time_s AND (excluded.kills > best_runs.kills OR (excluded.kills = best_runs.kills AND excluded.run_id < best_runs.run_id)))';
/* Solo: the run this batch just inserted (same MAX(id) rule as pt-game projectInsertedRun) also projects into the
   season scope 'S:<id>' of its region, partner 0. A run outside every open season writes nothing. */
export const soloSeasonStatement = (db, account) => db.prepare(
  `INSERT INTO best_runs(scope, region, partner, account_id, time_s, kills, level, run_id, at)
   SELECT '${SEASON_SCOPE_PREFIX}' || ${openSeasonAt('r.created_at')}, r.region, 0, r.account_id, r.time_s, r.kills, r.level, r.id, r.created_at
   FROM runs r WHERE r.id = (SELECT MAX(id) FROM runs) AND r.account_id = ? AND r.flags = '' AND ${openSeasonAt('r.created_at')} IS NOT NULL
   ON CONFLICT(scope, region, partner, account_id) DO UPDATE SET time_s = excluded.time_s, kills = excluded.kills, level = excluded.level,
     run_id = excluded.run_id, at = excluded.at WHERE ${BETTER_SOLO}`).bind(account);
/* Solo rebuild after an admin hides a run: every season scope of the account from its visible runs (any season state;
   the frozen results of a closed season are separate and never touched). */
export const soloSeasonRebuild = (db, account) => db.prepare(
  `INSERT INTO best_runs(scope, region, partner, account_id, time_s, kills, level, run_id, at)
   SELECT '${SEASON_SCOPE_PREFIX}' || s.id, r.region, 0, r.account_id, r.time_s, r.kills, r.level, r.id, r.created_at
   FROM runs r JOIN players p ON p.account_id = r.account_id JOIN seasons s ON s.starts_at <= r.created_at AND s.ends_at > r.created_at
   WHERE r.account_id = ? AND r.flags = '' AND p.banned = 0 AND true
   ON CONFLICT(scope, region, partner, account_id) DO UPDATE SET time_s = excluded.time_s, kills = excluded.kills, level = excluded.level,
     run_id = excluded.run_id, at = excluded.at WHERE ${BETTER_SOLO}`).bind(account);

/* Clans: the season value of a clan_run_points insert (replaces the literal NULL; the trigger of 0056 does the rest). */
export const clanSeasonValue = kind => kind === 'ordinary-solo' ? openSeasonAt('r.created_at') : openSeasonAt('c.accepted_at');

/* Co-op V2: the team best of the open season, same order and same idempotent upsert as coop_team_best. */
export function coopSeasonStatement(db, { key, runId, size, region, difficulty, kills, timeMs, finishedAt, rulesVersion, result, betterSql }) {
  return db.prepare(`INSERT INTO season_coop_best(season, team_size, region, difficulty, team_key, run_id, kills, result, time_ms, finished_at, rules_version, updated_at)
    SELECT ${openSeasonAt('?')}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${openSeasonAt('?')} IS NOT NULL
    ON CONFLICT(season, team_size, region, difficulty, team_key) DO UPDATE SET run_id = excluded.run_id, kills = excluded.kills,
      result = excluded.result, time_ms = excluded.time_ms, finished_at = excluded.finished_at, rules_version = excluded.rules_version, updated_at = excluded.updated_at
    WHERE season_coop_best.rules_version <> excluded.rules_version OR ${betterSql('excluded', 'season_coop_best')}`)
    .bind(finishedAt, finishedAt, size, region, difficulty, key, runId, kills, result, timeMs, finishedAt, rulesVersion, finishedAt, finishedAt, finishedAt);
}

/* Duel: the season rating row 's<N>' next to the calendar-month row, same start value and the same relative update. */
export function duelSeasonStatements(db, { mode, uid, start, delta, out, endedAt }) {
  return [
    db.prepare(`INSERT INTO duel_ratings(season, mode, account_id, rating, wins, losses, draws)
      SELECT ${openSeasonAt('?')}, ?, ?, ?, 0, 0, 0 WHERE ${openSeasonAt('?')} IS NOT NULL ON CONFLICT DO NOTHING`)
      .bind(endedAt, endedAt, mode, uid, start, endedAt, endedAt),
    db.prepare(`UPDATE duel_ratings SET rating = rating + ?, wins = wins + ?, losses = losses + ?, draws = draws + ?
      WHERE season = ${openSeasonAt('?')} AND mode = ? AND account_id = ?`)
      .bind(delta, out === 'win' ? 1 : 0, out === 'loss' ? 1 : 0, out === 'draw' ? 1 : 0, endedAt, endedAt, mode, uid)
  ];
}

/* Account deletion: the account's own season rows. Grants go too: the frozen rows they are planned from go in the same
   batch, so a re-created account with the same id can never be planned again for a closed season. */
export const seasonDeleteStatements = (db, account) => [
  db.prepare('DELETE FROM season_results WHERE entity = ?').bind(account),
  db.prepare('DELETE FROM season_grants WHERE account_id = ?').bind(account),
  db.prepare('DELETE FROM season_clan_members WHERE account_id = ?').bind(account)
];
/* Account link (server/pt-link.js linkStatements): `from` is the archived side (keep 'web': the old tg rows renamed to
   arch; keep 'tg': the Google id); `tg` is the kept canonical account. Appended after the account-column moves, in the same
   batch. Season grants MERGE: one grant per kept identity, season and board; nothing is ever mailed to the archived id.
   1. both pending: the kept grant takes the better (lower) place of the two; the archived one is dropped;
   2. kept pending, archived already mailed: the kept pending grant is dropped (that person was mailed once already);
   3. kept mailed, archived pending: the archived pending grant is dropped;
   4. only the archived side has a grant: it moves to the kept account;
   5. the archived side's unclaimed season mail moves to the kept account (both mailed before the link: two mails were
      already sent to two then-separate accounts; that history is kept). */
export function seasonLinkStatements(db, { tg, from, tables }) {
  if (!tables.has('season_grants')) return [];   // before 0056 there is no season mail: the link batch is unchanged
  const pair = `a.season = k.season AND a.board = k.board`;
  return [
    db.prepare(`UPDATE season_grants AS k SET place = a.place, reward = a.reward FROM season_grants AS a
      WHERE k.account_id = ? AND a.account_id = ? AND ${pair} AND k.gift_id IS NULL AND a.gift_id IS NULL AND a.place < k.place`).bind(tg, from),
    db.prepare(`DELETE FROM season_grants AS k WHERE k.account_id = ? AND k.gift_id IS NULL
      AND EXISTS(SELECT 1 FROM season_grants a WHERE a.account_id = ? AND ${pair} AND a.gift_id IS NOT NULL)`).bind(tg, from),
    db.prepare(`DELETE FROM season_grants AS a WHERE a.account_id = ? AND a.gift_id IS NULL
      AND EXISTS(SELECT 1 FROM season_grants k WHERE k.account_id = ? AND ${pair})`).bind(from, tg),
    db.prepare('UPDATE OR IGNORE season_grants SET account_id = ? WHERE account_id = ?').bind(tg, from),
    ...(tables.has('gifts') ? [db.prepare("UPDATE gifts SET account_id = ? WHERE account_id = ? AND claimed_at IS NULL AND from_admin LIKE 'season:%'").bind(tg, from)] : [])
  ];
}
/* Account link/move (server/pt-telegram.js ACCOUNT_COLUMNS): the account-id columns of the season tables. */
export const SEASON_ACCOUNT_COLUMNS = Object.freeze([
  ['season_results', 'entity'], ['season_grants', 'account_id'], ['season_clan_members', 'account_id']
]);
