/* T041 unified seasons: registry read, the one-time close (freeze), the exactly-once grants and the season board reads.
   Spec ops/specs/SPEC-SEASONS-145-20261117.md. Routes (only while SEASONS_ENABLED is on and migration 0056 is present):
     GET /api/seasons                 the current, previous and next season of the registry (+ server time for the countdown)
     GET /api/seasons/board?board=solo|clans|coop|duel&season=&region=&size=&difficulty=
                                      "This season" standings (live, or settling) or the frozen "Season N final"
   Close: on the first season request after ends_at (+ SEASON_SETTLE_HOURS when the owner picks option B), only once the WHOLE
   pre-cutoff clan/co-op receipt backlog is drained (a request that drains but cannot finish postpones the close to the
   next one); then ONE batch guarded by the state change, so two closers produce one result set.
   The freeze is bounded: every board bucket is an indexed ORDER BY ... LIMIT SEASON_FINAL_TOP; the clan roster is the
   membership AT ends_at (spans), never the roster at request time. A place outside the frozen top is counted on demand
   through the same indexes (capped at RANK_CAP).
   Grants: planned once per season and board from frozen rows only, each insert re-checking that its frozen row still
   exists (an account deleted meanwhile is never re-granted); every closed season with planning or mail left is served,
   not only the latest. Mail goes through the existing gifts table once per canonical account, season and board.
   A later ban never claws back a grant (Clans rule «не уменьшаем»). */
import { json, gameContext, dbError, REGIONS } from './pt-game.js';
import { linkedOut, publicBoard, PUBLIC_BOARD_FROM, PUBLIC_BOARD_WHERE } from './public-ranking.js';
import { personIn } from './sc-event.js';
import { DUEL } from './duel-config.js';
import { COOP_CONFIG } from './coop-config.js';
import { V2_RULES_VERSION, BETTER_SQL } from './coop-board-teams.js';
import { drainClanRunReceipts, clanReceiptOwner } from './pt-clans-weekly.js';
import { seasonsActive, SEASON_SCOPE_PREFIX } from './seasons-sql.js';
import {
  SEASON_FINAL_TOP, SEASON_GRANT_CHUNK, SEASON_BOARDS, seasonSettleMs, CLAN_ELIGIBILITY, REWARD_BOARDS, SEASON_ID_RE,
  seasonRewardsOn, rewardFor, seasonMail, seasonGiftTag
} from './seasons-config.js';

const BOARD_ROWS = 50, RANK_CAP = 1000, SETTLE_PAGE = 25, SETTLE_PAGES = 40;
const CANON = col => `COALESCE((SELECT tg_id FROM account_links WHERE google_id = ${col}), ${col})`;
const COOP_ORDER = `b.kills DESC, CASE WHEN b.result = 'win' THEN 1 ELSE 0 END DESC, b.time_ms ASC, b.finished_at ASC, b.run_id ASC`;
const COOP_VISIBLE = `NOT EXISTS(SELECT 1 FROM coop_team_members t LEFT JOIN players p ON p.account_id = t.uid
  WHERE t.team_key = b.team_key AND (p.account_id IS NULL OR p.nick IS NULL OR p.banned <> 0 OR NOT (${linkedOut('t.uid')})))`;

export const seasonView = r => r ? { id: r.id, no: r.no, startsAt: r.starts_at, endsAt: r.ends_at, claimUntil: r.claim_until,
  state: r.state } : null;

/* The registry around `now`, read once per request (the `memo` map is per request). Bounded: three indexed rows.
   A season past ends_at but not closed yet is `previous` with settling = true (its live standings are still shown). */
export async function currentSeason(db, now, memo = null) {
  if (memo && memo.has('season')) return memo.get('season');
  const started = (await db.prepare('SELECT * FROM seasons WHERE starts_at <= ? ORDER BY starts_at DESC LIMIT 2').bind(now).all()).results || [];
  const next = await db.prepare('SELECT * FROM seasons WHERE starts_at > ? ORDER BY starts_at ASC LIMIT 1').bind(now).first();
  const live = started[0] && started[0].ends_at > now && started[0].state !== 'closed' && started[0].state !== 'closing' ? started[0] : null;
  const previous = live ? started[1] || null : started[0] || null;
  const out = { current: live, previous, next: next || null, phase: live ? 'open' : 'between' };
  if (memo) memo.set('season', out);
  return out;
}

/* ---------- close (freeze) ---------- */
const CLOSING = `EXISTS(SELECT 1 FROM seasons WHERE id = ? AND state = 'closing')`;
const INSERT_RESULT = 'INSERT OR IGNORE INTO season_results(season, board, bucket, entity, place, score, detail, frozen_at)';
export const coopBuckets = () => [2, 3, 4].flatMap(size => COOP_CONFIG.regions.flatMap(region => COOP_CONFIG.difficulties.map(difficulty => `${size}:${region}:${difficulty}`)));
/* The statements that (re)freeze ONE board bucket, every one gated by `gate` ({ sql, args }): the close uses the
   'closing' state, a post-close correction its own unapplied marker. Each reads at most SEASON_FINAL_TOP rows through an
   index (rows_read is asserted in the test). `clear` first deletes the bucket's frozen rows (corrections only). */
export function bucketFreeze(db, season, now, board, bucket, gate, clear = false) {
  const id = season.id, end = season.ends_at, top = SEASON_FINAL_TOP, g = gate.sql, ga = gate.args, list = [];
  const del = (b, where, ...args) => clear ? [db.prepare(`DELETE FROM season_results WHERE season = ? AND board = ? AND ${where} AND ${g}`).bind(id, b, ...args, ...ga)] : [];
  if (board === 'solo') {
    list.push(...del('solo', 'bucket = ?', bucket), db.prepare(`${INSERT_RESULT}
      SELECT ?, 'solo', ?, account_id, ROW_NUMBER() OVER (ORDER BY time_s DESC, kills DESC, run_id ASC), time_s,
        json_object('kills', kills, 'run', run_id), ? FROM (
        SELECT b.account_id, b.time_s, b.kills, b.run_id ${PUBLIC_BOARD_FROM} WHERE ${PUBLIC_BOARD_WHERE}
        ORDER BY b.time_s DESC, b.kills DESC, b.run_id ASC LIMIT ${top}) WHERE ${g}`)
      .bind(id, bucket, now, SEASON_SCOPE_PREFIX + id, bucket, 0, ...ga));
  } else if (board === 'clans') {
    // Clans: season points (season_clan_points_rank); members counted AT ends_at from the membership spans; clans archived
    // after the end stay in. The member rows (grant source) are rebuilt with the clan rows.
    list.push(...del('clans', "bucket = ''"), ...del('clans-member', '1 = 1'), db.prepare(`${INSERT_RESULT}
      SELECT ?, 'clans', '', clan_id, ROW_NUMBER() OVER (ORDER BY points DESC, clan_id ASC), points,
        json_object('runs', runs, 'members', (SELECT COUNT(*) FROM clan_member_spans s WHERE s.clan_id = x.clan_id AND s.joined_at <= ?
          AND (s.left_at IS NULL OR s.left_at > ?))), ? FROM (
        SELECT t.clan_id, t.points, t.runs FROM season_clan_points t INDEXED BY season_clan_points_rank JOIN clans c ON c.id = t.clan_id
        WHERE t.season = ? AND t.points > 0 AND (c.archived_at IS NULL OR c.archived_at > ?) ORDER BY t.points DESC, t.clan_id ASC LIMIT ${top}) x WHERE ${g}`)
      .bind(id, end, end, now, id, end, ...ga),
    db.prepare(`${INSERT_RESULT}
      SELECT ?, 'clans-member', clan_id, account_id, ROW_NUMBER() OVER (PARTITION BY clan_id ORDER BY points DESC, account_id ASC), points,
        json_object('runs', runs, 'joinedAt', joined_at, 'clanPlace', clan_place, 'clanPoints', clan_points, 'members', members), ? FROM (
        SELECT f.entity AS clan_id, ${CANON('s.account_id')} AS account_id, COALESCE(sm.points, 0) AS points, COALESCE(sm.runs, 0) AS runs,
          s.joined_at, f.place AS clan_place, f.score AS clan_points, json_extract(f.detail, '$.members') AS members
        FROM season_results f JOIN clan_member_spans s INDEXED BY season_clan_spans ON s.clan_id = f.entity AND s.joined_at <= ? AND (s.left_at IS NULL OR s.left_at > ?)
        JOIN players p ON p.account_id = s.account_id AND p.banned = 0
        LEFT JOIN season_clan_members sm ON sm.season = f.season AND sm.clan_id = f.entity AND sm.account_id = ${CANON('s.account_id')}
        WHERE f.season = ? AND f.board = 'clans' AND f.bucket = '') WHERE ${g}`).bind(id, now, end, end, id, ...ga));
  } else if (board === 'coop') {
    // Co-op V2 teams: one indexed top-N for this team size x map x difficulty (season_coop_best_order, same total order).
    const [size, region, difficulty] = bucket.split(':');
    // Member rows of this bucket only: bucket keys are '<bucket>|<team>', so the PK range ['<bucket>|', '<bucket>}')
    // ('}' follows '|') is read through the primary key; a LIKE would scan every bucket's member rows.
    list.push(...del('coop', 'bucket = ?', bucket), ...del('coop-member', "bucket >= ? || '|' AND bucket < ? || '}'", bucket, bucket), db.prepare(`${INSERT_RESULT}
      SELECT ?, 'coop', ?, team_key, ROW_NUMBER() OVER (ORDER BY kills DESC, CASE WHEN result = 'win' THEN 1 ELSE 0 END DESC, time_ms ASC, finished_at ASC, run_id ASC),
        kills, json_object('run', run_id, 'timeMs', time_ms, 'result', result), ? FROM (
        SELECT b.team_key, b.kills, b.result, b.time_ms, b.finished_at, b.run_id FROM season_coop_best b INDEXED BY season_coop_best_order
        WHERE b.season = ? AND b.team_size = ? AND b.region = ? AND b.difficulty = ? AND b.rules_version = ? AND ${COOP_VISIBLE}
        ORDER BY ${COOP_ORDER} LIMIT ${top}) WHERE ${g}`)
      .bind(id, bucket, now, id, Number(size), region, difficulty, V2_RULES_VERSION, ...ga),
    db.prepare(`${INSERT_RESULT}
      SELECT ?, 'coop-member', f.bucket || '|' || f.entity, ${CANON('t.uid')}, f.place, f.score, json_object('team', f.entity), ?
      FROM season_results f JOIN coop_team_members t ON t.team_key = f.entity
      WHERE f.season = ? AND f.board = 'coop' AND f.bucket = ? AND ${g}`).bind(id, now, id, bucket, ...ga));
  } else if (board === 'duel') {
    list.push(...del('duel', 'bucket = ?', bucket), db.prepare(`${INSERT_RESULT}
      SELECT ?, 'duel', ?, account_id, ROW_NUMBER() OVER (ORDER BY rating DESC, wins DESC, account_id ASC), rating,
        json_object('wins', wins, 'losses', losses, 'draws', draws), ? FROM (
        SELECT r.account_id, r.rating, r.wins, r.losses, r.draws FROM duel_ratings r JOIN players p ON p.account_id = r.account_id
        WHERE r.season = ? AND r.mode = ? AND p.banned = 0 AND ${linkedOut('r.account_id')}
        ORDER BY r.rating DESC, r.wins DESC, r.account_id ASC LIMIT ${top}) WHERE ${g}`).bind(id, bucket, now, id, bucket, ...ga));
  }
  return list;
}
/* The whole close freeze: every bucket of every installed board, gated on 'closing'. */
export function freezeStatements(db, season, now, have) {
  const gate = { sql: CLOSING, args: [season.id] };
  return [
    ...REGIONS.flatMap(region => bucketFreeze(db, season, now, 'solo', region, gate)),
    ...(have.clans ? bucketFreeze(db, season, now, 'clans', '', gate) : []),
    ...(have.coop ? coopBuckets().flatMap(b => bucketFreeze(db, season, now, 'coop', b, gate)) : []),
    ...(have.duel ? bucketFreeze(db, season, now, 'duel', DUEL.mode, gate) : [])
  ];
}
/* ---------- post-close corrections (applied once) ----------
   Writes are never refused or dropped at a season boundary: every row is stored and stamped by its own timestamp. A row
   that lands in a season already closed (a request that read its clock before the end and committed after the freeze, a
   duel write retried after a D1 outage, a co-op finish, a clan receipt drained late, an admin hide) sets a marker in
   season_corrections through the 0056 triggers, in the same statement as the row. The next season request re-freezes
   exactly that bucket from the live season rows (rows timestamped before the end only) in ONE batch gated on the
   unapplied marker, and marks it applied; a parallel applier finds it applied and changes nothing. A later write reopens
   the marker. Grants: the board's plan marker is cleared in the same batch, so accounts that enter the paid places are
   planned once more; grants already planned stay (a later correction never claws a grant back). */
const CORRECTION_CHUNK = 5;
const PLAN_VERSION_BUMP = `INSERT INTO season_results(season, board, bucket, entity, place, score, detail, frozen_at) SELECT ?, 'grant-plan', ?, 'version', 1, 1, NULL, ?`;
export async function applyCorrections(db, now) {
  if (!await tableExists(db, 'season_corrections')) return 0;
  const due = (await db.prepare(`SELECT c.season, c.board, c.bucket, s.ends_at, s.id FROM season_corrections c INDEXED BY season_corrections_pending
    JOIN seasons s ON s.id = c.season AND s.state = 'closed' WHERE c.applied_at IS NULL ORDER BY c.at LIMIT ?`).bind(CORRECTION_CHUNK).all()).results || [];
  let applied = 0;
  for (const c of due) {
    const gate = { sql: 'EXISTS(SELECT 1 FROM season_corrections WHERE season = ? AND board = ? AND bucket = ? AND applied_at IS NULL)', args: [c.season, c.board, c.bucket] };
    // The board's plan version moves with every applied correction; a plan that read older frozen rows cannot mark
    // itself done (planGrants CAS), so the next plan sees this correction.
    const plan = REWARD_BOARDS.includes(c.board) ? [
      db.prepare(`DELETE FROM season_results WHERE season = ? AND board = 'grant-plan' AND bucket = ? AND entity = 'done' AND ${gate.sql}`).bind(c.season, c.board, ...gate.args),
      db.prepare(`${PLAN_VERSION_BUMP} WHERE ${gate.sql} ON CONFLICT(season, board, bucket, entity) DO UPDATE SET score = score + 1, frozen_at = excluded.frozen_at`)
        .bind(c.season, c.board, now, ...gate.args)] : [];
    const out = await db.batch([
      ...bucketFreeze(db, { id: c.season, ends_at: c.ends_at }, now, c.board, c.bucket, gate, true),
      ...plan,
      db.prepare('UPDATE season_corrections SET applied_at = ? WHERE season = ? AND board = ? AND bucket = ? AND applied_at IS NULL').bind(now, c.season, c.board, c.bucket)
    ]);
    applied += Number(out[out.length - 1].meta && out[out.length - 1].meta.changes) || 0;
  }
  return applied;
}
async function tableExists(db, name) {
  return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").bind(name).first();
}
/* Late-settling clan/co-op point receipts: drain the pre-end outbox backlog (rows keep their season through the
   in-statement stamp). Keyset pages over the outbox order (accepted_at, kind, run_ref, account_id) through the index
   season_outbox_order: every page reads at most SETTLE_PAGE rows after the cursor, never a recount of the whole backlog;
   at most SETTLE_PAGES pages per request. Each page drains the distinct owners of its rows through the clan code.
   A drain error or a refusal (clans off) is an error: it is logged and returned, never swallowed.
   Returns { drained, errors, pages }: drained = no pre-end receipt is left (one indexed LIMIT 1 probe at the end). */
export async function settleReceipts(db, env, season) {
  if (!await tableExists(db, 'clan_run_outbox')) return { drained: true, errors: [], pages: 0 };
  const errors = [];
  let cursor = null, pages = 0;
  for (; pages < SETTLE_PAGES; pages++) {
    const after = cursor ? 'AND (o.accepted_at, o.kind, o.run_ref, o.account_id) > (?, ?, ?, ?)' : '';
    const rows = (await db.prepare(`SELECT o.accepted_at, o.kind, o.run_ref, o.account_id
      FROM clan_run_outbox o INDEXED BY season_outbox_order WHERE o.accepted_at < ? ${after}
      ORDER BY o.accepted_at, o.kind, o.run_ref, o.account_id LIMIT ?`)
      .bind(season.ends_at, ...(cursor ? [cursor.accepted_at, cursor.kind, cursor.run_ref, cursor.account_id] : []), SETTLE_PAGE).all()).results || [];
    if (!rows.length) break;
    // The owner exactly as the native drain resolves it (password aliases, then account links): clanReceiptOwner.
    const owners = new Set();
    for (const r of rows) { try { owners.add(await clanReceiptOwner(db, r.account_id)); } catch (e) { errors.push('owner: ' + String(e && e.message || e).slice(0, 80)); } }
    for (const owner of owners) {
      try {
        const r = await drainClanRunReceipts({ ...env, DB: db }, { account: owner, limit: 10 });
        if (!r || r.ok !== true) errors.push(r && r.disabled ? 'clans-disabled' : 'drain-refused');
      } catch (e) { errors.push(String(e && e.message || e).slice(0, 120)); }
    }
    cursor = rows[rows.length - 1];
  }
  const left = await db.prepare('SELECT 1 AS x FROM clan_run_outbox INDEXED BY season_outbox_order WHERE accepted_at < ? LIMIT 1').bind(season.ends_at).first();
  if (errors.length) console.error(`[seasons] ${season.id}: pre-end receipt drain errors (${errors.length}): ${[...new Set(errors)].join('; ')}`);
  return { drained: !left, errors, pages };
}
/* Closes a season once ends_at (+ settle option) has passed and ONLY when its pre-end receipt backlog is fully drained
   without errors; otherwise it stays open (logged) and the next request retries. The closing UPDATE itself
   refuses while any pre-end receipt exists (one that committed after the drain above). A pre-end write that commits
   after the freeze is still stored and stamped and corrects the frozen bucket once (applyCorrections). One batch: planned/open -> closing, every freeze gated on 'closing', -> closed.
   A second closer finds 'closed' and changes nothing. Boards whose source tables are not installed are skipped. */
export async function closeSeason(db, season, now, env = {}) {
  const settle = seasonSettleMs(env);
  if (!season || season.state === 'closed' || now < season.ends_at + settle) return false;
  const drained = await settleReceipts(db, env, season);
  if (!drained.drained || drained.errors.length) {
    console.error(`[seasons] ${season.id}: close postponed (backlog ${drained.drained ? 'drained' : 'left'}, ${drained.errors.length} errors)`);
    return false;
  }
  const have = {
    clans: await tableExists(db, 'clans') && await tableExists(db, 'clan_member_spans') && await tableExists(db, 'season_clan_points'),
    coop: await tableExists(db, 'coop_team_members'),
    duel: await tableExists(db, 'duel_ratings')
  };
  const outbox = await tableExists(db, 'clan_run_outbox');
  const out = await db.batch([
    db.prepare(`UPDATE seasons SET state = 'closing' WHERE id = ? AND state IN ('planned', 'open') AND ends_at <= ?
      ${outbox ? 'AND NOT EXISTS(SELECT 1 FROM clan_run_outbox INDEXED BY season_outbox_order WHERE accepted_at < ?)' : 'AND ? IS NOT NULL'}`)
      .bind(season.id, now - settle, season.ends_at),
    ...freezeStatements(db, season, now, have),
    db.prepare(`UPDATE seasons SET state = 'closed' WHERE id = ? AND state = 'closing'`).bind(season.id)
  ]);
  return (Number(out[0] && out[0].meta && out[0].meta.changes) || 0) === 1;
}

/* ---------- grants (exactly once) ---------- */
export function eligibleClanMember(row) {
  let d = {}; try { d = JSON.parse(row.detail || '{}'); } catch { d = {}; }
  const avg = Number(d.members) > 0 ? Number(d.clanPoints) / Number(d.members) : 0;
  const e = CLAN_ELIGIBILITY;
  return Number(d.joinedAt) <= row.ends_at - e.joinedDaysBeforeEnd * 86400000 && Number(d.runs) >= e.minRuns &&
    row.score >= e.minPoints && row.score >= avg * e.minShareOfAverage && Number(d.clanPlace) >= 1;
}
const SOURCE = { clans: 'clans-member', coop: 'coop-member', duel: 'duel' };
async function planRows(db, season, board) {
  if (board === 'clans') {
    const rows = (await db.prepare(`SELECT r.entity AS account_id, r.score, r.detail, ? AS ends_at FROM season_results r
      WHERE r.season = ? AND r.board = 'clans-member' AND CAST(json_extract(r.detail, '$.clanPlace') AS INTEGER) <= 50
      ORDER BY CAST(json_extract(r.detail, '$.clanPlace') AS INTEGER), r.place LIMIT 5000`).bind(season.ends_at, season.id).all()).results || [];
    return rows.filter(eligibleClanMember).map(r => ({ account: r.account_id, place: Number(JSON.parse(r.detail).clanPlace) }));
  }
  const rows = (await db.prepare(`SELECT entity AS account_id, MIN(place) AS place FROM season_results
    WHERE season = ? AND board = ? AND place <= 50 GROUP BY entity ORDER BY place, entity LIMIT 5000`).bind(season.id, SOURCE[board]).all()).results || [];
  return rows.map(r => ({ account: r.account_id, place: r.place }));
}
/* Plan: from the frozen rows only; INSERT OR IGNORE on (season, board, account), a NOT EXISTS over every alias of the
   person (linked accounts count once) and an EXISTS on the person's frozen row AT INSERT TIME, so a plan read before an
   account deletion can never recreate that account's grant. Versioned (Review A cycle 3): the plan reads the board's
   plan version (bumped by every applied correction) BEFORE the frozen rows, and the 'done' marker is written only if the
   version is still the same (compare-and-set in the marker's own statement). A correction in between leaves the plan
   not done, and it is planned again on the new frozen rows (here up to PLAN_TRIES times, else on the next request).
   EVERY grant insert carries the same version check in its own statement (cycle 3 recheck): a pass that read older
   frozen rows writes no grant at all once a correction has landed, so a stale planner can never pre-empt the correct
   amounts. Grants committed BEFORE a correction stay exactly as they are (place and amount), mailed or not: a later
   correction never claws back, lowers or raises a committed grant, and INSERT OR IGNORE keeps it; only accounts with no
   grant yet are added by the re-plan. */
const PLAN_TRIES = 3;
const PLAN_VERSION = `COALESCE((SELECT score FROM season_results WHERE season = ? AND board = 'grant-plan' AND bucket = ? AND entity = 'version'), 0)`;
export async function planGrants(db, season, board, now) {
  if (!rewardFor(board, 1)) return { planned: 0, draft: true };      // DRAFT amounts: nothing is ever planned
  let planned = 0;
  for (let attempt = 0; attempt < PLAN_TRIES; attempt++) {
    const state = await db.prepare(`SELECT EXISTS(SELECT 1 FROM season_results WHERE season = ? AND board = 'grant-plan' AND bucket = ? AND entity = 'done') AS done,
      ${PLAN_VERSION} AS version`).bind(season.id, board, season.id, board).first();
    if (state && state.done) return { planned, done: true };
    const version = Number(state && state.version) || 0;
    const pass = await planPass(db, season, board, now, version);
    planned += pass.planned;
    if (pass.done) return { planned, done: true };
  }
  return { planned, done: false };
}
async function planPass(db, season, board, now, version) {
  const plan = (await planRows(db, season, board)).map(p => ({ ...p, reward: rewardFor(board, p.place) })).filter(p => p.reward);
  const stmts = plan.map(p => {
    const who = personIn('account_id', p.account);
    return db.prepare(`INSERT OR IGNORE INTO season_grants(season, board, account_id, place, reward, gift_id, at)
      SELECT ?, ?, ${CANON('?')}, ?, ?, NULL, ? WHERE NOT EXISTS(SELECT 1 FROM season_grants WHERE season = ? AND board = ? AND ${who.sql})
        AND EXISTS(SELECT 1 FROM season_results INDEXED BY season_results_entity WHERE entity = ? AND season = ? AND board = ?)
        AND ${PLAN_VERSION} = ?`)
      .bind(season.id, board, p.account, p.account, p.place, JSON.stringify(p.reward), now, season.id, board, ...who.args, p.account, season.id, SOURCE[board],
        season.id, board, version);
  });
  stmts.push(db.prepare(`INSERT OR IGNORE INTO season_results(season, board, bucket, entity, place, score, detail, frozen_at)
    SELECT ?, 'grant-plan', ?, 'done', 1, ?, NULL, ? WHERE ${PLAN_VERSION} = ?`).bind(season.id, board, plan.length, now, season.id, board, version));
  let out = [];
  for (let i = 0; i < stmts.length; i += 50) out = await db.batch(stmts.slice(i, i + 50));
  const marked = Number(out[out.length - 1] && out[out.length - 1].meta && out[out.length - 1].meta.changes) || 0;
  return { planned: plan.length, done: marked === 1 };
}
/* Delivery: per grant ONE batch = the mail row (only while the grant exists without a gift) and the gift id (only when
   that insert happened, changes() = 1). A replay, a parallel delivery or a deleted account mails nothing. */
export async function deliverGrants(db, season, board, now, limit = SEASON_GRANT_CHUNK) {
  // Never to an archived line or a Google id linked under a Telegram anchor: the link moves or merges those grants first.
  const rows = (await db.prepare(`SELECT account_id, reward FROM season_grants WHERE season = ? AND board = ? AND gift_id IS NULL
    AND ${linkedOut('season_grants.account_id')} ORDER BY account_id LIMIT ?`).bind(season.id, board, limit).all()).results || [];
  let sent = 0;
  for (const g of rows) {
    const out = await db.batch([
      db.prepare(`INSERT INTO gifts(account_id, reward, message, from_admin, created_at)
        SELECT ?, ?, ?, ?, ? WHERE EXISTS(SELECT 1 FROM season_grants WHERE season = ? AND board = ? AND account_id = ? AND gift_id IS NULL)
        AND ${linkedOut('?')}`)
        .bind(g.account_id, g.reward, seasonMail(board), seasonGiftTag(season.id, board), now, season.id, board, g.account_id, g.account_id, g.account_id),
      db.prepare(`UPDATE season_grants SET gift_id = last_insert_rowid() WHERE season = ? AND board = ? AND account_id = ? AND gift_id IS NULL AND changes() = 1`)
        .bind(season.id, board, g.account_id)
    ]);
    sent += Number(out[1] && out[1].meta && out[1].meta.changes) || 0;
  }
  return { sent, pending: rows.length - sent };
}
/* Runs on season requests: close every season past its settle window (oldest first, at most three), drain late receipts
   of seasons still settling, then for each board whose reward flag is on: plan every closed season not planned yet and
   mail every closed season with grants left (bounded per request). Nothing here can grant twice. */
export async function maintainSeasons(db, env, now, memo = null) {
  const due = (await db.prepare(`SELECT * FROM seasons WHERE ends_at <= ? AND state <> 'closed' ORDER BY starts_at ASC LIMIT 3`).bind(now).all()).results || [];
  for (const row of due) {
    if (now >= row.ends_at + seasonSettleMs(env)) await closeSeason(db, row, now, env);
    else await settleReceipts(db, env, row);   // option B: drain while settling
  }
  if (due.length && memo) memo.delete('season');
  await applyCorrections(db, now);
  for (const board of REWARD_BOARDS) {
    if (!seasonRewardsOn(env, board) || !rewardFor(board, 1)) continue;
    const unplanned = (await db.prepare(`SELECT s.* FROM seasons s WHERE s.state = 'closed' AND NOT EXISTS(SELECT 1 FROM season_results r
      WHERE r.season = s.id AND r.board = 'grant-plan' AND r.bucket = ? AND r.entity = 'done') ORDER BY s.starts_at ASC LIMIT 3`).bind(board).all()).results || [];
    for (const s of unplanned) await planGrants(db, s, board, now);
    let budget = SEASON_GRANT_CHUNK;
    const pending = (await db.prepare(`SELECT DISTINCT g.season FROM season_grants g INDEXED BY season_grants_board_pending
      WHERE g.board = ? AND g.gift_id IS NULL LIMIT 3`).bind(board).all()).results || [];
    for (const { season } of pending) {
      if (budget <= 0) break;
      const r = await deliverGrants(db, { id: season }, board, now, budget);
      budget -= r.sent + r.pending;
    }
  }
  return currentSeason(db, now, memo);
}

/* ---------- board reads ---------- */
const membersJson = value => { try { const v = JSON.parse(value || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; } };
/* Rank from the capped count of rows ahead: 1..RANK_CAP, or { place: null, over: true } (shown as "1000+") when at
   least RANK_CAP rows are ahead. Never a false #1000. */
const capped = n => { n = Number(n) || 0; return n >= RANK_CAP ? { place: null, over: true } : { place: n + 1 }; };
/* The caller's own place on the season's live rows, counted through the board index. Used live, and for a finished
   season when the caller is outside the frozen top (the season rows no longer change after the close). For a finished
   season the clan is the one the caller belonged to AT ends_at (spans), and clans archived after the end still count. */
async function ownPlace(db, season, board, q, account, final = false) {
  const id = season.id;
  if (board === 'solo') {
    const scope = SEASON_SCOPE_PREFIX + id;
    const mine = await db.prepare(`SELECT b.*, p.nick ${PUBLIC_BOARD_FROM} WHERE ${PUBLIC_BOARD_WHERE} AND b.account_id = ?`).bind(scope, q.region, 0, account).first();
    if (!mine) return null;
    const ahead = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 ${PUBLIC_BOARD_FROM} WHERE ${PUBLIC_BOARD_WHERE} AND b.time_s >= ?
      AND (b.time_s > ? OR (b.time_s = ? AND (b.kills > ? OR (b.kills = ? AND b.run_id < ?)))) LIMIT ${RANK_CAP})`)
      .bind(scope, q.region, 0, mine.time_s, mine.time_s, mine.time_s, mine.kills, mine.kills, mine.run_id).first();
    return { ...capped(ahead && ahead.n), name: mine.nick, score: mine.time_s, kills: mine.kills };
  }
  if (board === 'clans') {
    const end = season.ends_at;
    const own = final
      ? await db.prepare(`SELECT s.clan_id, c.name, c.icon, COALESCE(t.points, 0) AS points FROM clan_member_spans s INDEXED BY clan_spans_account
          JOIN clans c ON c.id = s.clan_id LEFT JOIN season_clan_points t ON t.season = ? AND t.clan_id = s.clan_id
          WHERE s.account_id IN (SELECT ? UNION SELECT google_id FROM account_links WHERE tg_id = ?) AND s.joined_at <= ? AND (s.left_at IS NULL OR s.left_at > ?)
          ORDER BY s.joined_at DESC LIMIT 1`).bind(id, account, account, end, end).first()
      : await db.prepare(`SELECT m.clan_id, c.name, c.icon, COALESCE(t.points, 0) AS points FROM clan_members m JOIN clans c ON c.id = m.clan_id
          LEFT JOIN season_clan_points t ON t.season = ? AND t.clan_id = m.clan_id WHERE ${CANON('m.account_id')} = ? LIMIT 1`).bind(id, account).first();
    if (!own) return null;
    const live = final ? '(c.archived_at IS NULL OR c.archived_at > ?)' : 'c.archived_at IS NULL AND ? = ?';
    const ahead = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM season_clan_points t INDEXED BY season_clan_points_rank JOIN clans c ON c.id = t.clan_id
      WHERE t.season = ? AND ${live} AND (t.points > ? OR (t.points = ? AND t.clan_id < ?)) LIMIT ${RANK_CAP})`)
      .bind(id, ...(final ? [end] : [0, 0]), own.points, own.points, own.clan_id).first();
    return { ...(own.points > 0 ? capped(ahead && ahead.n) : { place: null }), name: own.name, icon: own.icon, score: own.points, clan: own.clan_id };
  }
  if (board === 'coop') {
    const args = [id, q.size, q.region, q.difficulty, V2_RULES_VERSION];
    const mine = await db.prepare(`SELECT b.*, (SELECT json_group_array(p.nick) FROM coop_team_members t JOIN players p ON p.account_id = t.uid WHERE t.team_key = b.team_key) AS team
      FROM season_coop_best b WHERE b.season = ? AND b.team_size = ? AND b.region = ? AND b.difficulty = ? AND b.rules_version = ? AND ${COOP_VISIBLE}
      AND EXISTS(SELECT 1 FROM coop_team_members t WHERE t.team_key = b.team_key AND t.uid = ?) ORDER BY ${COOP_ORDER} LIMIT 1`).bind(...args, account).first();
    if (!mine) return null;
    const ahead = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM season_coop_best b INDEXED BY season_coop_best_order,
      (SELECT ? AS kills, ? AS result, ? AS time_ms, ? AS finished_at, ? AS run_id) x
      WHERE b.season = ? AND b.team_size = ? AND b.region = ? AND b.difficulty = ? AND b.rules_version = ? AND ${COOP_VISIBLE} AND ${BETTER_SQL('b', 'x')} LIMIT ${RANK_CAP})`)
      .bind(mine.kills, mine.result, mine.time_ms, mine.finished_at, mine.run_id, ...args).first();
    return { ...capped(ahead && ahead.n), team: membersJson(mine.team), score: mine.kills, timeMs: mine.time_ms, result: mine.result || null };
  }
  const row = await db.prepare(`SELECT r.account_id, p.nick, r.rating, r.wins, r.losses, r.draws FROM duel_ratings r LEFT JOIN players p ON p.account_id = r.account_id
    WHERE r.season = ? AND r.mode = ? AND r.account_id = ?`).bind(id, DUEL.mode, account).first();
  if (!row) return null;
  // The same total order and visibility as the board and the frozen top (rating, then wins, then account id): equal
  // ratings never share a place, so the 101st of 101 equal ratings is #101, exactly where the frozen top stops.
  const ahead = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM duel_ratings r JOIN players p ON p.account_id = r.account_id
    WHERE r.season = ? AND r.mode = ? AND p.banned = 0 AND ${linkedOut('r.account_id')}
      AND (r.rating > ? OR (r.rating = ? AND (r.wins > ? OR (r.wins = ? AND r.account_id < ?)))) LIMIT ${RANK_CAP})`)
    .bind(id, DUEL.mode, row.rating, row.rating, row.wins, row.wins, row.account_id).first();
  return { ...capped(ahead && ahead.n), name: row.nick, score: row.rating, wins: row.wins, losses: row.losses, draws: row.draws };
}
async function liveBoard(db, season, board, q, account) {
  const id = season.id;
  let list;
  if (board === 'solo') {
    const rows = await publicBoard(db, SEASON_SCOPE_PREFIX + id, q.region, 0, BOARD_ROWS);
    list = rows.map((r, i) => ({ place: i + 1, name: r.nick, score: r.time_s, kills: r.kills, partner: r.partner_dex }));
  } else if (board === 'clans') {
    const rows = (await db.prepare(`SELECT t.clan_id, c.name, c.icon, t.points FROM season_clan_points t INDEXED BY season_clan_points_rank
      JOIN clans c ON c.id = t.clan_id WHERE t.season = ? AND c.archived_at IS NULL AND t.points > 0
      ORDER BY t.points DESC, t.clan_id ASC LIMIT ?`).bind(id, BOARD_ROWS).all()).results || [];
    list = rows.map((r, i) => ({ place: i + 1, name: r.name, icon: r.icon, score: r.points, clan: r.clan_id }));
  } else if (board === 'coop') {
    const rows = (await db.prepare(`SELECT b.team_key, b.kills, b.result, b.time_ms,
      (SELECT json_group_array(p.nick) FROM coop_team_members t JOIN players p ON p.account_id = t.uid WHERE t.team_key = b.team_key) AS team
      FROM season_coop_best b INDEXED BY season_coop_best_order WHERE b.season = ? AND b.team_size = ? AND b.region = ? AND b.difficulty = ? AND b.rules_version = ?
      AND ${COOP_VISIBLE} ORDER BY ${COOP_ORDER} LIMIT ?`).bind(id, q.size, q.region, q.difficulty, V2_RULES_VERSION, BOARD_ROWS).all()).results || [];
    list = rows.map((r, i) => ({ place: i + 1, team: membersJson(r.team), score: r.kills, timeMs: r.time_ms, result: r.result || null }));
  } else {
    const rows = (await db.prepare(`SELECT r.account_id, p.nick, r.rating, r.wins, r.losses, r.draws FROM duel_ratings r JOIN players p ON p.account_id = r.account_id
      WHERE r.season = ? AND r.mode = ? AND p.banned = 0 AND ${linkedOut('r.account_id')} ORDER BY r.rating DESC, r.wins DESC, r.account_id ASC LIMIT ?`)
      .bind(id, DUEL.mode, BOARD_ROWS).all()).results || [];
    list = rows.map((r, i) => ({ place: i + 1, name: r.nick, score: r.rating, wins: r.wins, losses: r.losses, draws: r.draws }));
  }
  return { rows: list, me: account ? await ownPlace(db, season, board, q, account) : null };
}
async function finalBoard(db, season, board, q, account) {
  const bucket = board === 'solo' ? q.region : board === 'coop' ? `${q.size}:${q.region}:${q.difficulty}` : board === 'duel' ? DUEL.mode : '';
  const name = board === 'clans'
    ? `(SELECT json_object('name', c.name, 'icon', c.icon) FROM clans c WHERE c.id = r.entity)`
    : board === 'coop' ? `(SELECT json_group_array(p.nick) FROM coop_team_members t JOIN players p ON p.account_id = t.uid WHERE t.team_key = r.entity)`
    : `(SELECT p.nick FROM players p WHERE p.account_id = r.entity)`;
  const rows = (await db.prepare(`SELECT r.entity, r.place, r.score, r.detail, ${name} AS label FROM season_results r INDEXED BY season_results_place
    WHERE r.season = ? AND r.board = ? AND r.bucket = ? ORDER BY r.place LIMIT ?`).bind(season.id, board, bucket, BOARD_ROWS).all()).results || [];
  const view = r => {
    let d = {}; try { d = JSON.parse(r.detail || '{}'); } catch { d = {}; }
    const base = { place: r.place, score: r.score };
    if (board === 'clans') { let c = {}; try { c = JSON.parse(r.label || '{}'); } catch { c = {}; } return { ...base, name: c.name || '—', icon: c.icon || '', clan: r.entity }; }
    if (board === 'coop') return { ...base, team: membersJson(r.label), timeMs: d.timeMs, result: d.result || null };
    if (board === 'duel') return { ...base, name: r.label || '—', wins: d.wins, losses: d.losses, draws: d.draws };
    return { ...base, name: r.label || '—', kills: d.kills };
  };
  let me = null;
  if (account) {
    const own = board === 'clans'
      ? await db.prepare(`SELECT r.entity, r.place, r.score, r.detail, (SELECT json_object('name', c.name, 'icon', c.icon) FROM clans c WHERE c.id = r.entity) AS label
          FROM season_results m JOIN season_results r ON r.season = m.season AND r.board = 'clans' AND r.bucket = '' AND r.entity = m.bucket
          WHERE m.season = ? AND m.board = 'clans-member' AND m.entity = ? LIMIT 1`).bind(season.id, account).first()
      : board === 'coop'
      ? await db.prepare(`SELECT r.entity, r.place, r.score, r.detail, ${name} AS label FROM season_results m
          JOIN season_results r ON r.season = m.season AND r.board = 'coop' AND r.bucket = ? AND r.entity = substr(m.bucket, length(?) + 2)
          WHERE m.season = ? AND m.board = 'coop-member' AND m.entity = ? AND m.bucket >= ? || '|' AND m.bucket < ? || '}' ORDER BY r.place LIMIT 1`)
          .bind(bucket, bucket, season.id, account, bucket, bucket).first()
      : await db.prepare(`SELECT r.entity, r.place, r.score, r.detail, ${name} AS label FROM season_results r WHERE r.season = ? AND r.board = ? AND r.bucket = ? AND r.entity = ?`)
          .bind(season.id, board, bucket, account).first();
    // Outside the frozen top: the final place is counted on demand from the (no longer changing) season rows.
    me = own ? view(own) : await ownPlace(db, season, board, q, account, true);
    if (me && !own) me.outsideTop = true;
    const grant = await db.prepare('SELECT place, reward, gift_id FROM season_grants WHERE season = ? AND board = ? AND account_id = ?').bind(season.id, board, account).first();
    if (grant) me = { ...(me || {}), reward: JSON.parse(grant.reward), mailed: grant.gift_id !== null };
  }
  return { rows: rows.map(view), me };
}

function boardQuery(url) {
  const p = url.searchParams, board = p.get('board');
  if (!SEASON_BOARDS.includes(board)) return null;
  const regions = board === 'coop' ? COOP_CONFIG.regions : REGIONS;
  const region = regions.includes(p.get('region')) ? p.get('region') : 'kanto';
  const size = [2, 3, 4].includes(Number(p.get('size'))) ? Number(p.get('size')) : 2;
  const difficulty = COOP_CONFIG.difficulties.includes(p.get('difficulty')) ? p.get('difficulty') : COOP_CONFIG.difficulties[0];
  const season = p.get('season');
  if (season !== null && !SEASON_ID_RE.test(season)) return null;
  return { board, region, size, difficulty, season };
}

export async function handleSeasons(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg);
    if (c.error) return c.error;
    if (!await seasonsActive(env, c.db)) return json(404, { error: 'seasons-disabled' });
    const url = new URL(request.url), route = url.pathname.replace(/^\/api\/seasons\/?/, '');
    const memo = new Map();
    const s = await maintainSeasons(c.db, env, now, memo);
    if (route === '') return json(200, { ok: true, now, current: seasonView(s.current), previous: seasonView(s.previous), next: seasonView(s.next) });
    if (route !== 'board') return json(404, { error: 'not-found' });
    const q = boardQuery(url);
    if (!q) return json(400, { error: 'board' });
    const season = q.season
      ? await c.db.prepare('SELECT * FROM seasons WHERE id = ? AND starts_at <= ?').bind(q.season, now).first()
      : s.current || s.previous;
    if (!season) return json(200, { ok: true, now, season: null, board: q.board, rows: [], me: null });
    const final = season.state === 'closed', settling = !final && season.ends_at <= now;
    const result = final ? await finalBoard(c.db, season, q.board, q, c.account) : await liveBoard(c.db, season, q.board, q, c.account);
    return json(200, { ok: true, now, season: seasonView(season), final, ...(settling ? { settling: true } : {}), board: q.board,
      ...(q.board === 'solo' ? { region: q.region } : q.board === 'coop' ? { size: q.size, region: q.region, difficulty: q.difficulty } : {}),
      rewards: q.board !== 'solo' && seasonRewardsOn(env, q.board) && !!rewardFor(q.board, 1), ...result });
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return json(503, { error: 'seasons-not-installed' });
    return dbError(e);
  }
}

/* /api/me (flag on only): the current season for the header countdown. One indexed read; absent field when off. */
export async function meSeasonField(env, db, now) {
  if (!await seasonsActive(env, db)) return {};
  try {
    const s = await currentSeason(db, now);
    return { seasonInfo: s.current ? { id: s.current.id, no: s.current.no, endsAt: s.current.ends_at, now } : null };
  } catch { return {}; }
}
