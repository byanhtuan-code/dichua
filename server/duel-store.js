/* D1 persistence for Duel v1 (migration 0017_duel.sql). Two write paths only:
   - createMatchRow: INSERT OR IGNORE at match creation, so an abandoned match is visible to the operator;
   - finishMatch: one batch whose FIRST statement is the duel_results lock, exactly like the design's V1 rule. A repeated
     finish violates the primary key, the whole batch rolls back, and the caller answers from the stored row.
   The batch also creates the rating/week rows with ON CONFLICT DO NOTHING and then changes them with relative updates
   (rating = rating + ?, wins = wins + ?), never with absolute values, so two parallel finals cannot lose each other's
   change. A player whose snapshots raised a plausibility flag is not rated and is not written into the week/season
   tables at all (design §3.6); the match row keeps the flags for a later manual review.
   Periods follow the match start time, not its end (design V3): a match that starts before midnight belongs to the
   previous week and month exactly once. */
import { duelSeasonStatements } from './seasons-sql.js';
import { DUEL } from './duel-config.js';
import { linkedOut } from './public-ranking.js';
import { ensureLinkSchema } from './pt-telegram.js';

/* ISO-8601 week label in UTC, e.g. 2026-W44; the Thursday of the week decides its year. */
export function isoWeek(ms) {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7;                       // Monday = 0
  const thu = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const firstThu = new Date(Date.UTC(thu.getUTCFullYear(), 0, 4));
  const fday = (firstThu.getUTCDay() + 6) % 7;
  firstThu.setUTCDate(firstThu.getUTCDate() - fday + 3);
  const week = 1 + Math.round((thu - firstThu) / (7 * 86400000));
  return `${thu.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function seasonOf(ms) { return new Date(ms).toISOString().slice(0, 7); }

const MATCH_COLUMNS = 'id, mode, rules, region, seed, a, b, a_dex, b_dex, a_name, b_name, created_at, start_at, status, winner, reason, a_end_t, b_end_t, a_points, b_points, flags, outage_at, ended_at';

export async function createMatchRow(db, match) {
  if (!db) return;
  await db.prepare(`INSERT OR IGNORE INTO duel_matches(id, mode, rules, region, seed, a, b, a_dex, b_dex, a_name, b_name, created_at, start_at, status)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'live')`).bind(match.id, match.mode, match.rules, match.region, match.seed,
    match.a.uid, match.b.uid, match.a.dex, match.b.dex, match.a.name, match.b.name, match.createdAt || Date.now(), match.startAt).run();
}

/* result: {winner, reason, aEndT, bEndT, aPoints, bPoints, flags:{a,b}} from server/duel-match.js resolveMatch. */
/* seasons (T041): true only when the caller saw SEASONS_ENABLED on and migration 0056 present; adds the 's<N>' rating rows. */
export async function finishMatch(db, { match, result, endedAt = Date.now(), seasons = false }) {
  if (!db) throw new Error('duel-db');
  const week = isoWeek(match.startAt), season = seasonOf(match.startAt), mode = match.mode;
  const stmts = [
    // Lock first, exactly as the design says: a second finish of the same match breaks this primary key and D1 rolls the
    // whole batch back. The match row is only ensured after the lock, so a duplicate can never update it.
    db.prepare('INSERT INTO duel_results(match_id, outcome, reason, at) VALUES(?,?,?,?)').bind(match.id, result.winner, result.reason, endedAt),
    db.prepare(`INSERT OR IGNORE INTO duel_matches(id, mode, rules, region, seed, a, b, a_dex, b_dex, a_name, b_name, created_at, start_at, status)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'live')`).bind(match.id, match.mode, match.rules, match.region, match.seed,
      match.a.uid, match.b.uid, match.a.dex, match.b.dex, match.a.name, match.b.name, match.createdAt || endedAt, match.startAt),
    db.prepare(`UPDATE duel_matches SET status='done', winner=?, reason=?, a_end_t=?, b_end_t=?, a_points=?, b_points=?, flags=?, ended_at=? WHERE id=?`)
      .bind(result.winner, result.reason, result.aEndT, result.bEndT, result.aPoints, result.bPoints,
        JSON.stringify(result.flags || {}), endedAt, match.id)
  ];
  const outcomeOf = side => result.winner === side ? 'win' : result.winner === 'draw' ? 'draw' : 'loss';
  const deltaOf = side => {
    const o = outcomeOf(side);
    return o === 'win' ? DUEL.rating.win : o === 'draw' ? DUEL.rating.draw : DUEL.rating.loss;
  };
  const ratings = { a: null, b: null };
  for (const side of ['a', 'b']) {
    if ((result.flags?.[side] || []).length) continue;         // suspect: no rating, no week/season row
    const uid = match[side].uid, out = outcomeOf(side);
    ratings[side] = { outcome: out, delta: deltaOf(side) };
    stmts.push(db.prepare('INSERT INTO duel_week(period, mode, account_id, wins, losses, draws, points) VALUES(?,?,?,0,0,0,0) ON CONFLICT DO NOTHING').bind(week, mode, uid));
    stmts.push(db.prepare('INSERT INTO duel_ratings(season, mode, account_id, rating, wins, losses, draws) VALUES(?,?,?,?,0,0,0) ON CONFLICT DO NOTHING').bind(season, mode, uid, DUEL.rating.start));
    stmts.push(db.prepare('UPDATE duel_week SET wins=wins+?, losses=losses+?, draws=draws+?, points=points+? WHERE period=? AND mode=? AND account_id=?')
      .bind(out === 'win' ? 1 : 0, out === 'loss' ? 1 : 0, out === 'draw' ? 1 : 0,
        side === 'a' ? result.aPoints : result.bPoints, week, mode, uid));
    stmts.push(db.prepare('UPDATE duel_ratings SET rating=rating+?, wins=wins+?, losses=losses+?, draws=draws+? WHERE season=? AND mode=? AND account_id=?')
      .bind(deltaOf(side), out === 'win' ? 1 : 0, out === 'loss' ? 1 : 0, out === 'draw' ? 1 : 0, season, mode, uid));
    if (seasons) stmts.push(...duelSeasonStatements(db, { mode, uid, start: DUEL.rating.start, delta: deltaOf(side), out, endedAt }));
  }
  try {
    await db.batch(stmts);
    return { duplicate: false, week, season, result, ratings };
  } catch (e) {
    const stored = await storedResult(db, match.id);
    if (stored) {
      // Duplicate: the D1 rows are the only truth. Return them as the canonical result (no computed deltas, no new
      // rating change) so the object can replace whatever it had computed (audit DS18-P1).
      const row = await matchFromD1(db, match.id);
      const canonical = row && row.result ? {
        winner: row.result.outcome,
        reason: row.result.reason,
        aEndT: row.a_end_t,
        bEndT: row.b_end_t,
        aPoints: row.a_points,
        bPoints: row.b_points,
        flags: (() => { try { return JSON.parse(row.flags || '{}'); } catch { return { a: [], b: [] }; } })(),
        rating: null
      } : null;
      return { duplicate: true, week, season, stored, canonical, ratings: null };
    }
    throw e;
  }
}

export async function storedResult(db, matchId) {
  if (!db) return null;
  try {
    const row = await db.prepare('SELECT match_id, outcome, reason, at FROM duel_results WHERE match_id = ?').bind(matchId).first();
    return row || null;
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return null;
    throw e;
  }
}

/* Final row of a match as the result screen reads it when the Durable Object is unreachable (a finished match only). */
export async function matchFromD1(db, matchId) {
  const row = await db.prepare(`SELECT ${MATCH_COLUMNS} FROM duel_matches WHERE id = ?`).bind(matchId).first();
  if (!row) return null;
  const result = row.status === 'done' ? await db.prepare('SELECT outcome, reason, at FROM duel_results WHERE match_id = ?').bind(matchId).first() : null;
  return { ...row, result: result || null };
}

/* Frozen weekly table (design V3a): the period lock and the one INSERT ... SELECT with ROW_NUMBER run in the same batch,
   so a period is written completely or not at all. The beta-0 client does not call it; the owner's seasonal rewards
   decision needs a stable snapshot, and this is the statement it will read. A season final is not built: the season
   table is read live and beta-0 has no rewards, so there is nothing to freeze yet. */
export async function finalizeWeek(db, { period, mode = DUEL.mode, at = Date.now() }) {
  const stmts = [
    db.prepare('INSERT INTO duel_period_lock(period, mode, at) VALUES(?,?,?)').bind(period, mode, at),
    db.prepare(`INSERT INTO duel_period_final(period, mode, account_id, place, wins, losses, rating, at)
      SELECT period, mode, account_id, ROW_NUMBER() OVER (ORDER BY wins DESC, points DESC, account_id ASC), wins, losses, points, ?
      FROM duel_week WHERE period = ? AND mode = ?`).bind(at, period, mode)
  ];
  try { await db.batch(stmts); return { ok: true, period, mode }; }
  catch (e) {
    if (/UNIQUE|PRIMARY KEY/i.test(String(e && e.message))) return { ok: false, error: 'counted', period, mode };
    throw e;
  }
}

/* Week by wins (then match points), season by rating. One query each; no window functions, so the statement is the same
   on D1 and on the local node:sqlite stand. The public boards hide archived lines (arch_…) and Google ids linked to a
   Telegram anchor, exactly like PUBLIC_BOARD_WHERE in server/public-ranking.js, and banned players (Primary P3). */
export async function duelBoard(db, { period = 'week', mode = DUEL.mode, uid = null, now = Date.now(), limit = 50 } = {}) {
  const at = period === 'season' ? seasonOf(now) : period === 'week' ? isoWeek(now) : null;
  if (!at) throw Object.assign(new Error('period'), { status: 400, code: 'period' });
  await ensureLinkSchema(db);
  const visible = `p.banned = 0 AND p.account_id IS NOT NULL AND ${linkedOut('w.account_id')}`;
  const visibleR = `p.banned = 0 AND p.account_id IS NOT NULL AND ${linkedOut('r.account_id')}`;
  const rows = period === 'week'
    ? await db.prepare(`SELECT w.account_id AS account_id, p.nick AS name, w.wins AS wins, w.losses AS losses, w.draws AS draws, w.points AS points
        FROM duel_week w JOIN players p ON p.account_id = w.account_id
        WHERE w.period = ? AND w.mode = ? AND ${visible} ORDER BY w.wins DESC, w.points DESC, w.account_id ASC LIMIT ?`).bind(at, mode, limit).all()
    : await db.prepare(`SELECT r.account_id AS account_id, p.nick AS name, r.wins AS wins, r.losses AS losses, r.draws AS draws, r.rating AS points
        FROM duel_ratings r JOIN players p ON p.account_id = r.account_id
        WHERE r.season = ? AND r.mode = ? AND ${visibleR} ORDER BY r.rating DESC, r.wins DESC, r.account_id ASC LIMIT ?`).bind(at, mode, limit).all();
  const list = (rows.results || []).map((r, i) => ({ ...r, place: i + 1 }));
  let me = null;
  if (uid) {
    me = list.find(r => r.account_id === uid) || null;
    if (!me) {
      const row = period === 'week'
        ? await db.prepare('SELECT w.account_id AS account_id, p.nick AS name, w.wins, w.losses, w.draws, w.points FROM duel_week w LEFT JOIN players p ON p.account_id = w.account_id WHERE w.period = ? AND w.mode = ? AND w.account_id = ?').bind(at, mode, uid).first()
        : await db.prepare('SELECT r.account_id AS account_id, p.nick AS name, r.wins, r.losses, r.draws, r.rating AS points FROM duel_ratings r LEFT JOIN players p ON p.account_id = r.account_id WHERE r.season = ? AND r.mode = ? AND r.account_id = ?').bind(at, mode, uid).first();
      if (row) {
        const place = period === 'week'
          ? (await db.prepare('SELECT COUNT(*) AS n FROM duel_week WHERE period = ? AND mode = ? AND (wins > ? OR (wins = ? AND points > ?))').bind(at, mode, row.wins, row.wins, row.points).first())?.n
          : (await db.prepare('SELECT COUNT(*) AS n FROM duel_ratings WHERE season = ? AND mode = ? AND rating > ?').bind(at, mode, row.points).first())?.n;
        me = { ...row, place: Number(place || 0) + 1 };
      }
    }
  }
  return { period, mode, at, rows: list, me, now };
}
