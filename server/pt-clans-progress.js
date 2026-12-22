// Clans V2 blocks 5 and 7 (spec §2 B5 Main tab missions/streak, B8 level/trophies/decorations). Read-only: no save, currency,
// reward or counter writes. Gated by CLAN_PROGRESS_ENABLED (default OFF) together with migration 0032 (clan_run_points).
// Every value is derived per request from the clan's own per-run rows (written once by the drain, only for server-accepted runs
// inside a membership span of this clan). Like the board totals (owner 17.11: bans and flags do NOT subtract), the stored rows
// are counted as written; level XP uses the capped UTC-week read below; board totals remain uncapped.
// Mission and streak numbers: owner 17.11 12:40 MSK item 3 (Q1-3 'A and B': count per member AND per clan; Q4 stars = progress;
// Q5 streak from 3 stars) and 17.11 13:07 MSK (confirmed: per-member 3/7/14 runs AND clan-wide 20/60/150), DECISIONS.md.
// Stars are progress only (no grants). Level (B8): owner 17.11 18:43/18:53 MSK - the level NUMBER only, T(L) = 49M*((L-1)/29)^3,
// counted XP capped at 3M per Monday-00:00-UTC week (computed at read; board points stay uncapped), no gameplay or economy bonus,
// no emblem locks. Trophies need seasons (owner Q1: none) and frames/decorations come later with the artist: both answer [].
import { clanCalendar, CLAN_WEEK_TIMEZONE } from './pt-clans-weekly.js';

export const clanProgressEnabled = env => String(env?.CLAN_PROGRESS_ENABLED ?? '').trim().toLowerCase() === 'true';

// Each mission has three ascending thresholds for the member's OWN contribution (personal) and for the clan sum (clan).
// Neither scales with roster size. Personal and clan stars are never summed into each other.
export const CLAN_MISSIONS = Object.freeze({
  version: 2,
  missions: Object.freeze([
    Object.freeze({ id: 'runs', personal: Object.freeze([3, 7, 14]), clan: Object.freeze([20, 60, 150]) }),                         // counted runs (solo + ranked co-op)
    Object.freeze({ id: 'points', personal: Object.freeze([15000, 50000, 120000]), clan: Object.freeze([100000, 500000, 1500000]) }), // clan points
    Object.freeze({ id: 'coopRuns', personal: Object.freeze([1, 2, 4]), clan: Object.freeze([3, 10, 25]) })                         // ranked co-op runs
  ]),
  // Streak: consecutive COMPLETED clan weeks whose CLAN stars total at least minStars (owner Q5: from 3 stars).
  streak: Object.freeze({ approved: true, minStars: 3, maxWeeks: 52 })
});
// Level 1..30 from counted clan XP. thresholds[L-2] = T(L) = round(49,000,000 * ((L-1)/29)^3) for L = 2..30 (T(30) = 49M).
export const CLAN_LEVEL_WEEK_CAP = 3000000;
export const CLAN_LEVELS = Object.freeze({ version: 2, approved: true, maxLevel: 30,
  thresholds: Object.freeze(Array.from({ length: 29 }, (_, i) => Math.round(49000000 * ((i + 1) / 29) ** 3))) });
// Read-time weekly cap, with index seeks instead of summing an already-saturated week's entire history.
// Migration 0037's additive partial expression index excludes zero rows and orders positive rows by week / points.
// Enumerate occupied UTC weeks by a seek past the preceding week, then visit descending points until the cap is reached.
// Each visited positive integer adds at least one XP: at most cap rows per occupied week, regardless of extra receipts
// after saturation. Calendar history still adds one seek per occupied week; no table, counter or job is introduced.
const XP_WEEK = 'CAST((accepted_at - 345600000) / 604800000 AS INTEGER)';
const COUNTED_XP_SQL = `WITH RECURSIVE weeks(w) AS (
  SELECT (SELECT ${XP_WEEK} FROM clan_run_points INDEXED BY clan_run_points_level
    WHERE clan_id=?1 AND points>0 ORDER BY ${XP_WEEK} LIMIT 1)
  UNION ALL
  SELECT (SELECT ${XP_WEEK} FROM clan_run_points INDEXED BY clan_run_points_level
    WHERE clan_id=?1 AND points>0 AND ${XP_WEEK}>weeks.w ORDER BY ${XP_WEEK} LIMIT 1)
  FROM weeks WHERE w IS NOT NULL
), tally(w,neg,kind,ref,acc,n) AS (
  SELECT weeks.w,-p.points,p.kind,p.run_ref,p.account_id,p.points FROM weeks
  JOIN clan_run_points p ON p.rowid=(SELECT rowid FROM clan_run_points INDEXED BY clan_run_points_level
    WHERE clan_id=?1 AND points>0 AND ${XP_WEEK}=weeks.w
    ORDER BY -points,kind,run_ref,account_id LIMIT 1)
  UNION ALL
  -- Separate scalar ranges let SQLite seek every index key; a row-value comparison on -points rescans equal-point prefixes.
  SELECT t.w,-p.points,p.kind,p.run_ref,p.account_id,t.n+p.points FROM tally t
  JOIN clan_run_points p ON p.rowid=COALESCE(
    (SELECT rowid FROM clan_run_points INDEXED BY clan_run_points_level
      WHERE clan_id=?1 AND points>0 AND ${XP_WEEK}=t.w AND -points=t.neg AND kind=t.kind AND run_ref=t.ref AND account_id>t.acc
      ORDER BY account_id LIMIT 1),
    (SELECT rowid FROM clan_run_points INDEXED BY clan_run_points_level
      WHERE clan_id=?1 AND points>0 AND ${XP_WEEK}=t.w AND -points=t.neg AND kind=t.kind AND run_ref>t.ref
      ORDER BY run_ref,account_id LIMIT 1),
    (SELECT rowid FROM clan_run_points INDEXED BY clan_run_points_level
      WHERE clan_id=?1 AND points>0 AND ${XP_WEEK}=t.w AND -points=t.neg AND kind>t.kind
      ORDER BY kind,run_ref,account_id LIMIT 1),
    (SELECT rowid FROM clan_run_points INDEXED BY clan_run_points_level
      WHERE clan_id=?1 AND points>0 AND ${XP_WEEK}=t.w AND -points>t.neg
      ORDER BY -points,kind,run_ref,account_id LIMIT 1))
  WHERE t.n<?2
) SELECT COALESCE(SUM(MIN(?2,n)),0) AS xp FROM (SELECT MAX(n) AS n FROM tally GROUP BY w)`;
// Old 0037 installations fail closed for level metadata until its idempotent read-index statements are reapplied.
async function levelIndexInstalled(db) {
  return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='clan_run_points_level'").first();
}
export async function countedXpMany(db, ids, cap = CLAN_LEVEL_WEEK_CAP) {
  if (!ids.length || !await levelIndexInstalled(db)) return new Map();
  const unique = [...new Set(ids)];
  const results = await db.batch(unique.map(id => db.prepare(COUNTED_XP_SQL).bind(id,cap)));
  return new Map(unique.map((id,i) => [id,Number(results[i].results[0]?.xp)||0]));
}
export async function countedXp(db, clanId, cap = CLAN_LEVEL_WEEK_CAP) {
  if (!await levelIndexInstalled(db)) return null;
  return Number((await db.prepare(COUNTED_XP_SQL).bind(clanId,cap).first())?.xp)||0;
}

const validStars = s => Array.isArray(s) && s.length === 3 && s.every((v, i) => Number.isSafeInteger(v) && v > 0 && (i === 0 || v > s[i - 1]));
export function levelsApproved(cfg = CLAN_LEVELS) {
  const t = cfg.thresholds;
  return cfg.approved === true && Array.isArray(t) && t.length === cfg.maxLevel - 1 && t.every((v, i) => Number.isSafeInteger(v) && v > 0 && (i === 0 || v > t[i - 1]));
}
export const starsFor = (value, stars) => stars.filter(t => value >= t).length;
export function levelFor(xp, cfg = CLAN_LEVELS) {
  if (!levelsApproved(cfg)) return null;
  const reached = cfg.thresholds.filter(t => xp >= t).length;
  return { level: 1 + reached, next: reached < cfg.thresholds.length ? cfg.thresholds[reached] : null };
}

// Stored point rows of one clan in [from, to) (completed weeks for the streak; index clan_run_points_clan).
const WEEK_SQL = `SELECT COUNT(*) AS runs,COALESCE(SUM(points),0) AS points,COALESCE(SUM(kind='coop'),0) AS coop_runs
  FROM clan_run_points WHERE clan_id=? AND accepted_at>=? AND accepted_at<?`;

async function pointsInstalled(db) {
  const n = await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('clan_run_points','clan_points_total')").first();
  return Number(n?.n) === 2;
}
async function weekTotals(db, clanId, startsAt, endsAt) {
  const r = await db.prepare(WEEK_SQL).bind(clanId, startsAt, endsAt).first();
  return { runs: Number(r?.runs) || 0, points: Number(r?.points) || 0, coopRuns: Number(r?.coop_runs) || 0 };
}
// One row per mission: value, stars (0..3, or null when that mission's thresholds are missing/malformed), thresholds, next target.
function missionRows(totals, cfg, side) {
  return cfg.missions.map(m => {
    const t = validStars(m[side]) ? [...m[side]] : null, stars = t ? starsFor(totals[m.id], t) : null;
    return { id: m.id, value: totals[m.id], stars, thresholds: t, next: t && stars < 3 ? t[stars] : null };
  });
}
const total = rows => rows.every(m => m.stars !== null) ? rows.reduce((a, m) => a + m.stars, 0) : null;
const streakOn = cfg => cfg.streak.approved === true && Number.isSafeInteger(cfg.streak.minStars) && cfg.streak.minStars > 0
  && cfg.missions.every(m => validStars(m.clan));

// Streak over COMPLETED weeks only (the running week cannot break it), newest first, bounded by maxWeeks reads.
// A week that ends before the clan was founded stops the count.
async function streakOf(db, clanId, createdAt, cal, cfg) {
  if (!streakOn(cfg)) return null;
  let weeks = 0, end = cal.startsAt;
  for (let i = 0; i < cfg.streak.maxWeeks; i++) {
    const prev = clanCalendar(end - 1);
    if (prev.endsAt <= createdAt) break;
    if (total(missionRows(await weekTotals(db, clanId, prev.startsAt, prev.endsAt), cfg, 'clan')) < cfg.streak.minStars) break;
    weeks++; end = prev.startsAt;
  }
  return weeks;
}

// Review A s1 A1: personal weekly stars belong to ONE clan per canonical account and clan week - the clan of the account's first
// counted row in that week (earliest accepted_at, then kind, run_ref). Point rows are written once per (kind, run_ref, account)
// (migrations/0032_clans_points.sql PK) and never rewritten, so this binding is exactly-once without a new write: after a same-week
// leave/join the second clan answers personal:null, personalElsewhere:true. The clan sum is unaffected.
// Review A aa6f86b7 A1: the binding, the personal totals and the clan totals come from ONE SQL statement, i.e. one consistent D1
// snapshot, so no request interleaving can pair an old binding with newer personal rows.
const WEEK_SNAPSHOT_SQL = `SELECT
  (SELECT clan_id FROM clan_run_points WHERE account_id=?1 AND accepted_at>=?2 AND accepted_at<?3 ORDER BY accepted_at,kind,run_ref LIMIT 1) AS bound,
  (SELECT COUNT(*) FROM clan_run_points WHERE clan_id=?4 AND account_id=?1 AND accepted_at>=?2 AND accepted_at<?3) AS p_runs,
  (SELECT COALESCE(SUM(points),0) FROM clan_run_points WHERE clan_id=?4 AND account_id=?1 AND accepted_at>=?2 AND accepted_at<?3) AS p_points,
  (SELECT COALESCE(SUM(kind='coop'),0) FROM clan_run_points WHERE clan_id=?4 AND account_id=?1 AND accepted_at>=?2 AND accepted_at<?3) AS p_coop,
  (SELECT COUNT(*) FROM clan_run_points WHERE clan_id=?4 AND accepted_at>=?2 AND accepted_at<?3) AS c_runs,
  (SELECT COALESCE(SUM(points),0) FROM clan_run_points WHERE clan_id=?4 AND accepted_at>=?2 AND accepted_at<?3) AS c_points,
  (SELECT COALESCE(SUM(kind='coop'),0) FROM clan_run_points WHERE clan_id=?4 AND accepted_at>=?2 AND accepted_at<?3) AS c_coop`;
// account = the caller's canonical account (clan_run_points.account_id is canonical); null -> no personal section.
export async function clanProgress(db, { clanId, account = null, now, missions = CLAN_MISSIONS, levels = CLAN_LEVELS }) {
  const clan = await db.prepare('SELECT created_at FROM clans WHERE id=? AND archived_at IS NULL').bind(clanId).first();
  if (!clan) return { ok: false, error: 'no-clan' };
  const base = { ok: true, foundedAt: Number(clan.created_at) || 0, timezone: CLAN_WEEK_TIMEZONE, trophies: [], decorations: [] };
  if (!await pointsInstalled(db)) return { ...base, week: null, missions: null, streak: null, xp: null, level: null };
  const cal = clanCalendar(now);
  const who = typeof account === 'string' && account ? account : null;
  const snap = await db.prepare(WEEK_SNAPSHOT_SQL).bind(who ?? '', cal.startsAt, cal.endsAt, clanId).first();
  const n = k => Number(snap?.[k]) || 0;
  const clanRows = missionRows({ runs: n('c_runs'), points: n('c_points'), coopRuns: n('c_coop') }, missions, 'clan');
  const elsewhere = !!who && !!snap?.bound && snap.bound !== clanId;
  const personal = who && !elsewhere ? missionRows({ runs: n('p_runs'), points: n('p_points'), coopRuns: n('p_coop') }, missions, 'personal') : null;
  const xp = await countedXp(db, clanId);
  return { ...base, week: { week: cal.week, startsAt: cal.startsAt, endsAt: cal.endsAt },
    missions: { clan: clanRows, personal, clanStars: total(clanRows), personalStars: personal ? total(personal) : null, personalElsewhere: elsewhere },
    streak: await streakOf(db, clanId, Number(clan.created_at) || 0, cal, missions), xp, level: xp===null?null:levelFor(xp, levels) };
}
