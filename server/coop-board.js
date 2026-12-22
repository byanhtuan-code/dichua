/* Cooperative leaderboards (level A): the server-owned record of a finished co-op run and its two public boards.
   The run is host-authoritative — the server checks the room, the roster, the identities and the stat ceilings, but it
   does not simulate the fight; the boards carry no rewards, prizes or rating. A finished run is written once: the batch
   starts with the coop_runs insert, a repeat rolls the whole batch back and the caller answers from the stored row
   (the same rule as the Duel finish lock). The weekly kill projection is written in that same batch, so a repeated
   finish can never add kills twice. The tables come only from migrations/0023_coop_boards.sql: nothing here creates
   schema, and until the owner applies the migration every route answers 503 boards-not-ready. */
import { cloudConfig, sessionAccount } from './pt-cloud.js';
import { reply, bad, readBody, validId, directoryValue, sameOrigin, PROTOCOL } from '../workers/coop/common.js';
import { validateStats } from './coop-t7/stats.js';
import { COOP_REWARD_WINDOW } from './coop-reward-receipts.js';
import { rewardCheckpoint } from './coop-reward-settlement.js';
import { ivevEnabled } from './ivev-merge.js';
import { MAX_TIME_S } from './plausible.js';
import { seasonOf } from './pt-game.js';
import { ensureLinkSchema } from './pt-telegram.js';
import { linkedOut } from './public-ranking.js';
import { COOP_CONFIG, betaAllowed, betaMode } from './coop-config.js';
import { seasonsActive, openSeasonAt, coopSeasonStatement } from './seasons-sql.js';
import { accountAliases } from './account-access.js';
import { coopBoardRanked, COOP_LB_POLICY, coopRankReady, payloadHash, rankVerdict, livenessObservations,
  recordLivenessBeat, teamKillTotal, teamKillBudget } from './coop-board-rank.js';
import { coopBoardV2, coopTeamsReady, teamKey, teamStatements, BETTER_SQL, v2Policy, resultOf, cleanMoves, cleanItems, upgradesOf } from './coop-board-teams.js';

/* The three tables of migration 0023. Their presence is the whole readiness test: a deploy never writes D1 schema. */
const BOARD_TABLES = ['coop_runs', 'coop_run_members', 'coop_week_kills'];

export async function coopBoardsReady(db) {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN (${BOARD_TABLES.map(() => '?').join(',')})`)
    .bind(...BOARD_TABLES).first();
  return Number(row && row.n) === BOARD_TABLES.length;
}

const BOARD_SIZE = 100, RANK_CAP = 1000;

/* Monday 00:00 UTC after `ms`, the weekly reset the solo board uses. */
export function weekReset(ms = Date.now()) {
  const d = new Date(ms), day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 7);
}

const profileOf = (db, uid) => db.prepare('SELECT nick, banned FROM players WHERE account_id = ?').bind(uid).first();

/* The roster of the run as it was prepared at the start (`run.roster`), not the room as it looks at the finish: a
   teammate who leaves after the start does not shrink the team on the board, and a member who joined later is not in
   it. Every entry must be a player with a nick, not banned, inside the stat ceilings for the finished run. */
async function rosterCheck(db, expected, body, elapsed, env) {
  const ids = Array.isArray(expected) ? expected.filter(uid => typeof uid === 'string') : [];
  if (ids.length < 2 || ids.length > 4 || new Set(ids).size !== ids.length) bad('roster', 409);
  const roster = Array.isArray(body.roster) ? body.roster : null;
  if (!roster || roster.length !== ids.length || new Set(roster.map(r => r && r.uid)).size !== ids.length ||
      !roster.every(r => r && ids.includes(r.uid))) bad('roster', 409);
  const rows = [];
  for (const entry of roster) {
    const profile = await profileOf(db, entry.uid);
    if (!profile || !profile.nick || profile.banned) bad('account-ineligible', 403);
    const stats = validateStats(entry.stats, { elapsedMs: elapsed, rosterSize: ids.length, env });
    if (!stats.ok) bad('stats-' + stats.reasons[0], 422);
    rows.push({ uid: entry.uid, stats: stats.value });
  }
  return rows;
}

/* A native co-op run is claimed by its host at the end of the fight, and that claim clears the run from the Directory
   (server/c7-coop-finalization.js). The accepted host admission is the durable proof that this room, this run and this
   roster finished: it carries the start time, the region and the roster prepared at the start, and it is written by the
   server, never by the client. A line without the C8 tables has no native runs, so the lookup simply finds nothing. */
async function acceptedRun(db, roomId, runId, uid) {
  let row = null;
  try {
    /* The accepted claim row carries the moment the server took the run as finished; the board needs it to keep a late
       caller from stretching the time (review H4). It is written in the same transaction as the admission's acceptance. */
    row = await db.prepare(`SELECT a.region AS region, b.native_json AS fence, f.accepted_at AS acceptedAt
      FROM c8_mega_admissions a JOIN c8_coop_admission_bindings b
        ON b.admission = a.id AND b.account_id = a.account_id AND b.original_subject = a.original_subject
      LEFT JOIN c8_coop_finalizations f ON f.room = b.room AND f.run = b.run
      WHERE a.account_id = ? AND a.original_subject = ? AND a.mode = 'coop-host' AND a.state = 'accepted'
        AND b.room = ? AND b.run = ?`).bind(uid, uid, roomId, runId).first();
  } catch (e) { return null; }
  if (!row) return null;
  let fence = null;
  try { fence = JSON.parse(row.fence); } catch (e) { return null; }
  if (!fence || typeof fence !== 'object' || fence.room !== roomId || fence.run !== runId || fence.host !== uid ||
      !Number.isSafeInteger(fence.startedAt) || !Array.isArray(fence.members)) return null;
  const acceptedAt = Number.isSafeInteger(row.acceptedAt) ? row.acceptedAt : null;
  return { startedAt: fence.startedAt, roster: fence.members.map(m => m && m.uid), region: row.region, key: fence.runKey,
    acceptedAt, live: false };
}

/* Whether the native claim of this run exists; if it does, that claim owns the Directory cleanup and this module must
   not clear the run underneath it. */
async function nativeOwnsRun(db, roomId, runId) {
  try {
    return !!(await db.prepare('SELECT 1 AS owned FROM c8_coop_admission_bindings WHERE room = ? AND run = ?')
      .bind(roomId, runId).first());
  } catch (e) { return false; }
}

/* The finished run this body names. A run the Directory still holds is the direct answer; a run the claim already
   cleared is answered from its accepted admission. Region and difficulty stay server-owned: an unknown region is a
   refusal, not a silent kanto (the same rule the lobby applies to the room settings). */
async function finishedRun(db, view, roomId, runId, uid) {
  const live = view.run;
  // T025: a stopped A1 run is not a finished one; no result may be written for it.
  if (live && live.id === runId && view.phase === 'playing' && live.a1?.stopped !== true) {
    return { startedAt: live.startedAt, roster: live.roster, region: view.region, difficulty: view.difficulty, key: live.key, live: true };
  }
  const row = await acceptedRun(db, roomId, runId, uid);
  if (!row) return null;
  return { ...row, difficulty: view.difficulty };
}

const runAnswer = row => ({
  runId: row.run_id, composition: row.composition, region: row.region, difficulty: row.difficulty,
  timeMs: row.time_ms, kills: row.kills, finishedAt: row.finished_at
});

/* The replay verdict of a stored row, used by BOTH replay branches (the lookup before the Directory read and the recovery
   after a failed batch). With the flag OFF the released finish-id rule is unchanged. On the ranked path the payload hash is
   the only key (review B1): a changed payload is a conflict whatever finish id it carries, and a row stored without a hash
   (written before the ranked path existed) cannot prove the payload, so the ranked path refuses it as a conflict instead of
   acknowledging it. */
function replayed(stored, body, hash, ranked) {
  if (!ranked) return stored.finish_id === body.finishId;
  return typeof stored.payload_hash === 'string' && stored.payload_hash === hash;
}

/* [partner_dex, partner_shiny] of one member as the Directory lists it (validated by workers/coop/common.js partner()). */
function seatPartner(view, uid) {
  const seat = view && Array.isArray(view.m) ? view.m.find(m => m && m.uid === uid) : null;
  if (!seat || !Number.isSafeInteger(seat.dex) || seat.dex < 1 || seat.dex > 10000) return [null, null];
  return [seat.dex, seat.shiny === true ? 1 : 0];
}

// MAIN default, not confirmed: a member without evidence receives no receipt after this deadline.
const MISSING_REWARD_CHECKPOINT_WINDOW = COOP_REWARD_WINDOW;
const FINAL_REWARD_CHECKPOINT_GRACE_MS = 120_000;
// T025 A1: a claimed finish must start its D1 write at least this long before the Directory claim runs out.
const A1_WRITE_MARGIN_MS = 240_000;

const unfinishedRewardMembers = `SELECT 1 FROM coop_run_members AS member
  LEFT JOIN coop_reward_receipts AS receipt ON receipt.run_id = member.run_id AND receipt.account_id = member.uid
  LEFT JOIN coop_reward_checkpoints AS checkpoint ON checkpoint.run_id = member.run_id AND checkpoint.account_id = member.uid
  WHERE member.run_id = ? AND (receipt.run_id IS NULL OR
    (receipt.state = 'owed' AND receipt.granted_write IS NULL AND checkpoint.final = 0))`;

function issueCheckpointReceipt(db, runId, account, now, onlyPending = false) {
  return db.prepare(`INSERT INTO coop_reward_receipts
    (account_id, run_id, state, totals, mega, dex, issued_at)
    SELECT account_id, run_id, 'owed', totals, mega, dex, ? FROM coop_reward_checkpoints
    WHERE run_id = ? AND account_id = ? ${onlyPending ? `AND EXISTS (
      SELECT 1 FROM coop_reward_pending_finishes AS pending JOIN coop_run_members AS member USING (run_id)
      WHERE pending.run_id = ? AND pending.observed_at > ? AND member.uid = ?)` : ''}
    ON CONFLICT(account_id, run_id) ${onlyPending ? `DO UPDATE SET totals = excluded.totals
      WHERE coop_reward_receipts.state = 'owed' AND coop_reward_receipts.granted_write IS NULL
        AND EXISTS (SELECT 1 FROM coop_reward_checkpoints AS checkpoint
          JOIN coop_reward_pending_finishes AS pending USING (run_id)
          WHERE checkpoint.run_id = excluded.run_id AND checkpoint.account_id = excluded.account_id
            AND checkpoint.final = 1 AND pending.observed_at > ?)` : 'DO NOTHING'}`)
    .bind(now, runId, account, ...(onlyPending ? [runId, now - MISSING_REWARD_CHECKPOINT_WINDOW, account, now - FINAL_REWARD_CHECKPOINT_GRACE_MS] : []));
}

async function checkpoint(request, env, cfg, now) {
  if (env.COOP_ENABLED !== 'true' || !env.COOP_BUILD) bad('coop-disabled', 503);
  const uid = await sessionAccount(cfg, request.headers.get('Cookie'), now);
  if (!uid) bad('signed-out', 401);
  const body = await readBody(request);
  if (body.v !== env.COOP_BUILD || body.p !== PROTOCOL) bad('version', 409);
  const namedRun = validId(body.runId);
  // Ordinary transport keys use generation:seed and differ from the directory key used for lookup.
  const validRunKey = typeof body.runKey === 'string' && body.runKey.length <= 64 &&
    (/^[a-zA-Z0-9_-]+$/.test(body.runKey) || (namedRun && /^\d+:\d+$/.test(body.runKey)));
  if (!validId(body.room) || !validRunKey ||
      !body.totals || typeof body.totals !== 'object' ||
      Array.isArray(body.totals) || !Number.isFinite(body.totals.time) || body.totals.time < 0) bad('checkpoint-schema');
  if (body.member !== undefined && body.member !== uid) bad('checkpoint-member', 403);
  const db = cfg.db;
  const ticket = await (namedRun
    ? db.prepare('SELECT * FROM coop_reward_pending_finishes WHERE run_id = ?').bind(body.runId)
    : db.prepare('SELECT * FROM coop_reward_pending_finishes WHERE room = ? AND run_key = ? ORDER BY observed_at DESC LIMIT 1').bind(body.room, body.runKey)).first();
  if (ticket && (ticket.room !== body.room || (!namedRun && ticket.run_key !== body.runKey))) bad('run-mismatch', 409);
  if (!ticket) {
    const finished = await db.prepare(`SELECT run.run_id FROM coop_runs AS run JOIN coop_run_members AS member USING (run_id)
      WHERE run.${namedRun ? 'run_id' : 'start_key'} = ? AND run.room = ? AND member.uid = ?`)
      .bind(namedRun ? body.runId : body.runKey, body.room, uid).first();
    if (finished) return reply(200, { ok: true, runId: finished.run_id });
  }
  const stored = ticket && JSON.parse(ticket.evidence);
  const view = stored ? stored.view : await directoryValue(env, 'state', { room: body.room, uid });
  const runId = ticket?.run_id || body.runId || view.run?.id;
  if (!validId(runId)) bad('run-mismatch', 409);
  const run = stored?.run || await finishedRun(db, view, body.room, runId, view.host);
  if (!run || (!body.runId && run.key !== body.runKey) || !run.roster.includes(uid) || !COOP_CONFIG.regions.includes(run.region)) bad('run-mismatch', 409);
  const deadlineCutoff = now - MISSING_REWARD_CHECKPOINT_WINDOW;
  if (ticket && ticket.observed_at <= deadlineCutoff) bad('checkpoint-expired', 410);
  const [partner] = seatPartner(view, uid);
  if (!partner) bad('checkpoint-partner', 409);
  const { totals, dex, mega } = await rewardCheckpoint(body.totals, {
    age: Math.max(0, Math.min(now, ticket?.observed_at ?? now, run.acceptedAt ?? now) - run.startedAt),
    rosterSize: run.roster.length,
    partner, mega: !run.live || await nativeOwnsRun(db, body.room, runId), evRegion: ivevEnabled(env) ? run.region : null
  });
  const final = body.final === true ? 1 : 0;
  const finalCutoff = now - FINAL_REWARD_CHECKPOINT_GRACE_MS;
  // After finish, only a missing receipt or the first final checkpoint for an unpaid receipt can accept new evidence.
  await db.batch([
    db.prepare(`INSERT INTO coop_reward_checkpoints(run_id, account_id, totals, mega, dex, observed_at, final)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM coop_runs WHERE run_id = ?)
        OR EXISTS (SELECT 1 FROM coop_reward_pending_finishes AS pending
          LEFT JOIN coop_reward_receipts AS receipt ON receipt.run_id = pending.run_id AND receipt.account_id = ?
          LEFT JOIN coop_reward_checkpoints AS checkpoint ON checkpoint.run_id = pending.run_id AND checkpoint.account_id = ?
          WHERE pending.run_id = ? AND pending.observed_at > ? AND (receipt.run_id IS NULL OR
            (? = 1 AND pending.observed_at > ? AND receipt.state = 'owed'
              AND receipt.granted_write IS NULL AND checkpoint.final = 0)))
      ON CONFLICT(run_id, account_id) DO UPDATE SET totals=excluded.totals, observed_at=excluded.observed_at, final=excluded.final,
        mega=excluded.mega, dex=excluded.dex
      WHERE excluded.final >= coop_reward_checkpoints.final
        AND json_extract(excluded.totals, '$.time') >= json_extract(coop_reward_checkpoints.totals, '$.time')
        AND excluded.observed_at >= coop_reward_checkpoints.observed_at`)
      .bind(runId, uid, JSON.stringify(totals), mega ? 1 : 0, dex, now, final,
        runId, uid, uid, runId, deadlineCutoff, final, finalCutoff),
    issueCheckpointReceipt(db, runId, uid, now, true),
    db.prepare(`DELETE FROM coop_reward_pending_finishes WHERE run_id = ? AND NOT EXISTS (${unfinishedRewardMembers})`)
      .bind(runId, runId)
  ]);
  return reply(200, { ok: true, runId });
}

/* POST /api/coop-board/finish: the host records the run once. */
async function finish(request, env, cfg, now, { ranked = false, v2 = false, policy = COOP_LB_POLICY } = {}) {
  if (env.COOP_ENABLED !== 'true' || !env.COOP_BUILD) bad('coop-disabled', 503);
  if (!sameOrigin(request, cfg)) bad('origin', 403);
  const uid = await sessionAccount(cfg, request.headers.get('Cookie'), now);
  if (!uid) bad('signed-out', 401);
  const profile = await profileOf(cfg.db, uid);
  if (!profile || !profile.nick || profile.banned) bad('profile-required', 403);
  const body = await readBody(request);
  if (body.v !== env.COOP_BUILD || body.p !== PROTOCOL) bad('version', 409);
  if (!validId(body.room) || !validId(body.runId) || !validId(body.finishId)) bad('finish-schema');
  const db = cfg.db;
  /* A repeated finish is answered before the Directory is read: the real Directory clears the run on finish-run, so the
     stored row, not the room, is what makes the retry of a lost 201 a success. On the ranked path the payload the host
     sent is the replay key (INV-6): a page reload loses the in-memory finish id, so an identical payload must still be a
     repeat, while a CHANGED payload must be a conflict whatever finish id it carries (review B1). */
  const hash = ranked ? await payloadHash(body, { v2 }) : null;
  const storedFinish = () => db.prepare('SELECT * FROM coop_runs WHERE run_id = ? AND host = ?').bind(body.runId, uid).first();
  async function storedAnswer(stored) {
    // Replays use the stored row's contract across flag/version transitions. V1 ignored result, V2 accepted it.
    const replayHash = ranked && (stored.team_key != null) !== v2
      ? await payloadHash(body, { v2: stored.team_key != null }) : hash;
    if (!replayed(stored, body, replayHash, ranked)) bad('finish-conflict', 409);
    return reply(200, { ...runAnswer(stored), ...(ranked ? { status: stored.status } : {}), repeat: true });
  }
  const stored = await storedFinish();
  if (stored) return storedAnswer(stored);
  let view;
  try { view = await directoryValue(env, 'check', { room: body.room, uid }); }
  catch (e) {
    const winner = cfg.coopRewardReceipts && await storedFinish();
    if (winner) return storedAnswer(winner);
    throw e;
  }
  if (view.host !== uid) bad('host-only', 403);
  const run = await finishedRun(db, view, body.room, body.runId, uid);
  if (!run || !Number.isSafeInteger(run.startedAt)) {
    const winner = cfg.coopRewardReceipts && await storedFinish();
    if (winner) return storedAnswer(winner);
    bad('run-mismatch', 409);
  }
  const requested = body.elapsedMs;
  if (!Number.isSafeInteger(requested) || requested < 0 || requested > MAX_TIME_S * 1000 || requested > now - run.startedAt) bad('elapsed', 400);
  /* The elapsed comes from the host's clock, so a host that calls the board late could stretch it. The accepted C8 claim
     is the last moment this run provably existed: on that path the board takes at most accepted_at - startedAt and never
     the delayed value (review H4). A run the Directory still holds has no accepted claim and keeps the server bounds. */
  const elapsed = !run.live && Number.isSafeInteger(run.acceptedAt)
    ? Math.min(requested, Math.max(0, run.acceptedAt - run.startedAt)) : requested;
  if (!COOP_CONFIG.regions.includes(run.region)) bad('region', 400);
  if (!COOP_CONFIG.difficulties.includes(run.difficulty)) bad('difficulty', 400);
  const rows = await rosterCheck(db, run.roster, body, elapsed, env);
  if (!rows.some(r => r.uid === uid)) bad('roster', 409);
  for (const row of rows) {
    if (!betaAllowed(env, row.uid, await accountAliases(db, row.uid))) bad('beta-closed', 403);
  }
  const kills = rows.reduce((n, r) => n + r.stats.kos, 0);
  /* INV-8 on every finish (security review F9): each member passes the per-member bound on its own, so without this a
     roster could claim roster-size times the team budget on the unranked path. Same budget and code as the ranked path. */
  if (teamKillTotal(rows) > teamKillBudget(rows)) bad('team-kills', 422);
  /* The ranked path decides, from server data only, whether the row may be ranked: the owner's policy gates, the server's
     own liveness evidence (INV-9) and the team kill bound (INV-8). `incomplete` (the evidence cannot prove the claimed time,
     review B4) is always stored unranked, never dropped, so the replay semantics keep working and the boards never show it;
     a policy gate the owner set ('partial') follows the owner's host-loss policy; the team bound is a refusal, because it is
     a claim no legal play produces. */
  let status = 'ranked';
  if (ranked) {
    const verdict = rankVerdict({ rows, elapsedMs: elapsed, observations: await livenessObservations(db, body.runId), policy });
    if (verdict.reasons.includes('team-kills')) bad('team-kills', 422);
    if (!verdict.ranked) {
      if (verdict.incomplete) status = 'incomplete';
      else if (policy.hostLossPolicy === 'drop') bad('run-unranked', 409);
      else status = 'partial';
    }
    /* F-2: the host-loss path (js/net/coop.js endOrphanedHostRun) posts the run after its own page lost the run, with the
       guests' rows reduced to what the host still held (zeros when the run was not resumable). That run is not a claim the
       host watched to the end, so the poster marks it and the row is stored unranked (TZ 7.4/9.4: 'partial', never deleted,
       replay semantics unchanged). The marker can only LOWER a row: it never ranks, scores, refuses or rewrites anything,
       and it is not part of the payload hash, so a retry of the same numbers with or without it is still a repeat. */
    if (body.partial === true && status === 'ranked') {
      if (policy.hostLossPolicy === 'drop') bad('run-unranked', 409);
      status = 'partial';
    }
  }
  /* V2 (COOP_BOARD_V2, only on the ranked path): the team is the server's sorted stored roster. Every ranked or unranked
     row records its team_key; only a 'ranked' row adds the team's members and may replace the team's best run, in this
     same batch, so a repeated finish (which rolls back on the coop_runs insert) can never write the team twice. */
  const team = ranked && v2 ? await teamKey(rows.map(r => r.uid)) : null;
  // Owner 17.11: win / not win (server/coop-board-teams.js resultOf): the host's end-reason claim, 'win' kept only when the
  // server's own bounded elapsed time reached the run limit.
  const result = team ? resultOf(body.result, elapsed, MAX_TIME_S * 1000) : null;
  // T041: seasons (SEASONS_ENABLED + 0056) stamp the V2 row with the open season and keep the team's season best.
  const seasonOn = !!team && await seasonsActive(env, db);
  const startKey = typeof run.key === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(run.key) ? run.key : body.runId;
  const rewardRows = cfg.coopRewardReceipts ? rows.map(({ uid: member }) =>
    issueCheckpointReceipt(db, body.runId, member, now)) : [];
  const pendingReward = cfg.coopRewardReceipts ? [db.prepare(`INSERT INTO coop_reward_pending_finishes
    (run_id, room, run_key, host, observed_at, evidence)
    SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (${unfinishedRewardMembers})`)
    .bind(body.runId, body.room, startKey, uid, now, JSON.stringify({ run, view: { m: view.m } }), body.runId)] : [];
  const stmts = [
    team
      ? seasonOn
        ? db.prepare(`INSERT INTO coop_runs(run_id,room,host,start_key,region,difficulty,composition,started_at,finished_at,time_ms,kills,accepted_at,finish_id,payload_hash,status,rules_version,team_key,result,season)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,${openSeasonAt('?')})`).bind(body.runId, body.room, uid, startKey, run.region, run.difficulty, rows.length,
          run.startedAt, now, elapsed, kills, now, body.finishId, hash, status, policy.rulesVersion, team, result, now, now)
        : db.prepare(`INSERT INTO coop_runs(run_id,room,host,start_key,region,difficulty,composition,started_at,finished_at,time_ms,kills,accepted_at,finish_id,payload_hash,status,rules_version,team_key,result)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(body.runId, body.room, uid, startKey, run.region, run.difficulty, rows.length,
        run.startedAt, now, elapsed, kills, now, body.finishId, hash, status, policy.rulesVersion, team, result)
      : ranked
      ? db.prepare(`INSERT INTO coop_runs(run_id,room,host,start_key,region,difficulty,composition,started_at,finished_at,time_ms,kills,accepted_at,finish_id,payload_hash,status,rules_version)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(body.runId, body.room, uid, startKey, run.region, run.difficulty, rows.length,
        run.startedAt, now, elapsed, kills, now, body.finishId, hash, status, policy.rulesVersion)
      : db.prepare(`INSERT INTO coop_runs(run_id,room,host,start_key,region,difficulty,composition,started_at,finished_at,time_ms,kills,accepted_at,finish_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(body.runId, body.room, uid, startKey, run.region, run.difficulty, rows.length,
        run.startedAt, now, elapsed, kills, now, body.finishId),
    ...rewardRows,
    ...rows.map(r => team
      /* V2 also keeps each member's partner for the board icons (display only, migration 0040): the partner that member
         chose for themselves in the lobby, read from the server's Directory view, never from the host body. NULL when the
         Directory no longer lists the member. */
      ? db.prepare('INSERT INTO coop_run_members(run_id,uid,kos,damage,downs,revives,active_ms,partner_dex,partner_shiny) VALUES(?,?,?,?,?,?,?,?,?)')
        .bind(body.runId, r.uid, r.stats.kos, r.stats.damage, r.stats.downs, r.stats.revives, r.stats.activeMs, ...seatPartner(view, r.uid))
      : db.prepare('INSERT INTO coop_run_members(run_id,uid,kos,damage,downs,revives,active_ms) VALUES(?,?,?,?,?,?,?)')
        .bind(body.runId, r.uid, r.stats.kos, r.stats.damage, r.stats.downs, r.stats.revives, r.stats.activeMs)),
    ...pendingReward,
    /* The weekly projection counts ranked runs only: an unranked row contributes nothing, so a partial or incomplete run
       cannot appear in the weekly table either and a later void needs no subtraction (TZ 7.4). The ranked READ does not use
       this table at all (review B2): see weeklyBoard(). */
    ...(status === 'ranked' ? rows.map(r => db.prepare(`INSERT INTO coop_week_kills(period,account_id,kills,runs,updated_at) VALUES(?,?,?,1,?)
      ON CONFLICT(period,account_id) DO UPDATE SET kills = kills + excluded.kills, runs = runs + 1, updated_at = excluded.updated_at`)
      .bind(seasonOf(now), r.uid, r.stats.kos, now)) : []),
    ...(team && status === 'ranked' ? teamStatements(db, { key: team, runId: body.runId, uids: rows.map(r => r.uid), size: rows.length,
      region: run.region, difficulty: run.difficulty, kills, timeMs: elapsed, finishedAt: now, rulesVersion: policy.rulesVersion, result }) : []),
    ...(seasonOn && status === 'ranked' ? [coopSeasonStatement(db, { key: team, runId: body.runId, size: rows.length, region: run.region,
      difficulty: run.difficulty, kills, timeMs: elapsed, finishedAt: now, rulesVersion: policy.rulesVersion, result, betterSql: BETTER_SQL })] : [])
  ];
  /* T025 A1: the leader that read this view must still lead this generation when the record is written; the claim also
     blocks a handover while it is written. A finish authorized before a handover is refused after it. */
  let a1Claim = null;
  // T025: every board attempt holds the lease under its own nonce; only that attempt can release it, and only after its
  // write definitively did not land.
  const a1Attempt = crypto.randomUUID().replaceAll('-', '');
  const a1Release = () => directoryValue(env, 'a1-release', { room: body.room, uid, runId: body.runId, gen: a1Claim.gen, token: body.finishId, attempt: a1Attempt }).catch(() => { /* the lease runs out */ });
  if (run.live && view.run?.a1) {
    a1Claim = await directoryValue(env, 'a1-finish', { room: body.room, uid, runId: body.runId, gen: view.run.a1.gen, token: body.finishId, attempt: a1Attempt });
    // The lease holds A1_CLOSING_MS (300 s) on the Directory clock; the write must start well inside it, so a delayed
    // write can never land after the lease ran out and a handover was allowed again.
    if (!Number.isSafeInteger(a1Claim.until) || Date.now() > a1Claim.until - A1_WRITE_MARGIN_MS) { await a1Release(); bad('run-moved', 409); }
  }
  try {
    await db.batch(stmts);
  } catch (e) {
    const after = await storedFinish();
    // A D1 batch is atomic: no row after the failure means this attempt definitively wrote nothing.
    if (a1Claim && !after) await a1Release();
    if (!after) {
      /* A unique-constraint failure with no row for this run id is a start key this host already used in another room:
         the key is client text and not identity (INV-2), so the refusal must be a stable code, not a 503 (F-6). */
      if (ranked) {
        const reused = await db.prepare('SELECT run_id FROM coop_runs WHERE host = ? AND start_key = ?').bind(uid, startKey).first();
        if (reused) bad('run-key-reused', 409);
      }
      throw e;
    }
    return storedAnswer(after);
  }
  // One aggregate metric from the winning commit only: validation, preview, refusal and replay emit nothing.
  const clampedRows = rows.flatMap((row, i) => {
    const posted = body.roster[i].stats;
    return posted.damage > row.stats.damage ? [{ damage: posted.damage, budget: row.stats.damage,
      excess: posted.damage - row.stats.damage, activeMs: row.stats.activeMs }] : [];
  });
  if (clampedRows.length) console.info(JSON.stringify({
    metric: 'coop_damage_clamped', route: '/api/coop-board/finish', runId: body.runId, rows: clampedRows
  }));
  /* The record is durable; a failing directory cleanup must not turn an accepted run into an error. Only a run the
     Directory still holds is cleared here, and never one a native claim owns: clearing that run would fail the claim
     that is still in flight and would lose the run's rewards. */
  if (run.live && !await nativeOwnsRun(db, body.room, body.runId)) {
    try { await directoryValue(env, 'finish-run', { room: body.room, uid, runId: body.runId, ...(view.run?.mv ? { mv: view.run.mv } : {}) }); } catch { /* the run is recorded */ }
  }
  return reply(201, { runId: body.runId, composition: rows.length, region: run.region, difficulty: run.difficulty, timeMs: elapsed, kills, finishedAt: now,
    ...(ranked ? { status } : {}) });
}

/* POST /api/coop-board/beat: a roster member tells the server the run is still being played. The answer is the server's own
   timestamp, and only the server clock is stored: the client's number never enters the evidence (TZ section 3, T2). The
   route exists only on the ranked path; with the flag off nothing changes for the released client. */
async function beat(request, env, cfg, now, { policy = COOP_LB_POLICY } = {}) {
  if (env.COOP_ENABLED !== 'true') bad('coop-disabled', 503);
  if (!sameOrigin(request, cfg)) bad('origin', 403);
  const uid = await sessionAccount(cfg, request.headers.get('Cookie'), now);
  if (!uid) bad('signed-out', 401);
  const body = await readBody(request);
  if (body.v !== env.COOP_BUILD || body.p !== PROTOCOL) bad('version', 409);
  if (!validId(body.room)) bad('beat-schema');
  const view = await directoryValue(env, 'check', { room: body.room, uid });
  const live = view.run;
  /* The run identity is the server's (TZ section 3, T1): the ordinary co-op start never learns the directory run id, so a
     beat may name the room only and the server records the live run it holds. A body that does name a run must still name
     this one, and the record is always the directory's id, never the client's. */
  if (!live || !validId(live.id) || view.phase !== 'playing' || (body.runId !== undefined && live.id !== body.runId)) bad('run-mismatch', 409);
  if (!Array.isArray(live.roster) || !live.roster.includes(uid)) bad('roster', 409);
  await recordLivenessBeat(cfg.db, { runId: live.id, uid, at: now, minIntervalMs: policy.beatMinIntervalMs });
  return reply(200, { ok: true, runId: live.id, observedAt: now });
}

const TEAM_ELIGIBLE = `NOT EXISTS(SELECT 1 FROM coop_run_members m JOIN players p ON p.account_id = m.uid
  WHERE m.run_id = r.run_id AND (p.nick IS NULL OR p.banned <> 0))
  AND NOT EXISTS(SELECT 1 FROM coop_run_members m WHERE m.run_id = r.run_id AND NOT (${linkedOut('m.uid')}))`;
const BEST_SELECT = `SELECT r.*, (SELECT json_group_array(nick) FROM (SELECT p.nick FROM coop_run_members m JOIN players p ON p.account_id = m.uid WHERE m.run_id = r.run_id ORDER BY m.uid)) AS team
  FROM coop_runs r WHERE r.composition = ? AND r.region = ? AND r.difficulty = ? AND ${TEAM_ELIGIBLE}`;

function teamOf(value) {
  try { const list = JSON.parse(value || '[]'); return Array.isArray(list) ? list.filter(n => typeof n === 'string') : []; }
  catch { return []; }
}

async function best(request, cfg, now, { ranked = false, v2 = false, policy = COOP_LB_POLICY } = {}) {
  const url = new URL(request.url);
  const composition = Number(url.searchParams.get('composition') || 2);
  const region = url.searchParams.get('region'), difficulty = url.searchParams.get('difficulty') || 'normal';
  if (![2, 3, 4].includes(composition) || !COOP_CONFIG.regions.includes(region) || !COOP_CONFIG.difficulties.includes(difficulty)) bad('board-filter');
  if (v2) return teamBoard(request, cfg, now, url, { composition, region, difficulty, policy });
  /* The ranked path ranks stored 'ranked' rows of the active rules version only (INV-10/INV-11); the ordering is exactly
     the released one (time, then kills), computed by the server from validated rows and its own clock. */
  const rankSuffix = ranked ? ` AND r.status = 'ranked' AND r.rules_version = ?` : '';
  const rankArgs = ranked ? [policy.rulesVersion] : [];
  const rows = (await cfg.db.prepare(BEST_SELECT + rankSuffix + ' ORDER BY r.time_ms DESC, r.kills DESC, r.run_id ASC LIMIT ?')
    .bind(composition, region, difficulty, ...rankArgs, BOARD_SIZE).all()).results || [];
  const expose = (r, rank) => ({ rank, runId: r.run_id, composition: r.composition, region: r.region, difficulty: r.difficulty,
    team: teamOf(r.team), timeMs: r.time_ms, kills: r.kills });
  let me = null, lastRun = null;
  const account = await sessionAccount(cfg, request.headers.get('Cookie'), now).catch(() => null);
  if (account && ranked) {
    /* The caller's own most recent stored run in this filter, with the status the server gave it (review B5). The client
       explains "saved but not ranked" from this record, never from the absence of a rank row. */
    const row = await cfg.db.prepare(`SELECT r.status, r.rules_version, r.time_ms, r.kills, r.finished_at FROM coop_runs r
      WHERE r.composition = ? AND r.region = ? AND r.difficulty = ?
        AND EXISTS(SELECT 1 FROM coop_run_members m WHERE m.run_id = r.run_id AND m.uid = ?)
      ORDER BY r.finished_at DESC, r.run_id DESC LIMIT 1`).bind(composition, region, difficulty, account).first();
    if (row) lastRun = { status: row.status, rulesVersion: row.rules_version, timeMs: row.time_ms, kills: row.kills, finishedAt: row.finished_at };
  }
  if (account) {
    const mine = await cfg.db.prepare(BEST_SELECT + rankSuffix + ' AND EXISTS(SELECT 1 FROM coop_run_members m WHERE m.run_id = r.run_id AND m.uid = ?) ORDER BY r.time_ms DESC, r.kills DESC, r.run_id ASC LIMIT 1')
      .bind(composition, region, difficulty, ...rankArgs, account).first();
    if (mine) {
      const better = await cfg.db.prepare(`SELECT COUNT(*) AS n FROM (${BEST_SELECT}${rankSuffix} AND (r.time_ms > ? OR (r.time_ms = ? AND (r.kills > ? OR (r.kills = ? AND r.run_id < ?)))) LIMIT ${RANK_CAP})`)
        .bind(composition, region, difficulty, ...rankArgs, mine.time_ms, mine.time_ms, mine.kills, mine.kills, mine.run_id).first();
      me = expose(mine, Math.min(RANK_CAP, (Number(better && better.n) || 0) + 1));
    }
  }
  /* `ranked` is additive: the released client ignores it, and a client that understands it knows the boards rank stored
     rows only. `lastRun` is the caller's own most recent stored run for this filter with its status, so the client explains
     a saved-but-not-ranked run from the record and never from the absence of a rank (review B5). */
  return reply(200, { composition, region, difficulty, rows: rows.map((r, i) => expose(r, i + 1)), me,
    ...(ranked ? { ranked: true, lastRun } : {}) });
}

/* V2 team board (COOP_BOARD_V2): one row per team = its all-time best ranked run of the active rules version, ranked by
   the shared order (kills, shorter time, earlier finish, run id). Eligibility is the released rule applied to the members of
   that run (nick, not banned, not linked-out), at read time. Everything returned is server-stored: nicks, per-member
   knockouts, the team total, the server-bounded time and the server finish time. Result and zone are not recorded server-side
   (report block 0), so the answer carries neither. */
const TEAM_ORDER = `b.kills DESC, CASE WHEN b.result = 'win' THEN 1 ELSE 0 END DESC, b.time_ms ASC, b.finished_at ASC, b.run_id ASC`; // = ORDER_SQL on alias b
const TEAM_ELIGIBLE_B = TEAM_ELIGIBLE.replace(/r\.run_id/g, 'b.run_id');
const TEAM_SELECT = `SELECT b.run_id, b.kills, b.result, b.time_ms, b.finished_at, b.team_key,
  (SELECT json_group_array(json_array(nick, kos, dex, shiny)) FROM (SELECT p.nick AS nick, m.kos AS kos, m.partner_dex AS dex, m.partner_shiny AS shiny FROM coop_run_members m
    JOIN players p ON p.account_id = m.uid WHERE m.run_id = b.run_id ORDER BY m.kos DESC, m.uid)) AS members
  FROM coop_team_best b WHERE b.team_size = ? AND b.region = ? AND b.difficulty = ? AND b.rules_version = ? AND ${TEAM_ELIGIBLE_B}`;

/* Partner icon data for one member: only a valid stored dex, else nothing (older rows, Directory gone). */
const partnerOf = (dex, shiny) => Number.isSafeInteger(dex) && dex > 0 && dex <= 10000 ? { dex, shiny: shiny === 1 } : {};

function membersOf(value) {
  try {
    const list = JSON.parse(value || '[]');
    return Array.isArray(list) ? list.filter(x => Array.isArray(x) && typeof x[0] === 'string' && Number.isSafeInteger(x[1]))
      .map(([nick, kills, dex, shiny]) => ({ nick, kills, ...partnerOf(dex, shiny) })) : [];
  } catch { return []; }
}

async function teamBoard(request, cfg, now, url, { composition, region, difficulty, policy }) {
  const args = [composition, region, difficulty, policy.rulesVersion];
  const rows = (await cfg.db.prepare(`${TEAM_SELECT} ORDER BY ${TEAM_ORDER} LIMIT ?`)
    .bind(...args, BOARD_SIZE).all()).results || [];
  const top = rows.length ? rows[0].kills : null;
  const expose = (r, rank) => ({ rank, runId: r.run_id, members: membersOf(r.members), team: membersOf(r.members).map(m => m.nick),
    kills: r.kills, result: r.result || null, timeMs: r.time_ms, finishedAt: r.finished_at, gap: top === null ? 0 : Math.max(0, top - r.kills) });
  let me = null, lastRun = null;
  const account = await sessionAccount(cfg, request.headers.get('Cookie'), now).catch(() => null);
  if (account) {
    /* The caller's own most recent stored run in this filter with its server status (review B P2, same record as the V1
       board's lastRun), so the view can still explain a newer run that was saved but not ranked. */
    const last = await cfg.db.prepare(`SELECT r.status, r.rules_version, r.time_ms, r.kills, r.finished_at FROM coop_runs r
      WHERE r.composition = ? AND r.region = ? AND r.difficulty = ?
        AND EXISTS(SELECT 1 FROM coop_run_members m WHERE m.run_id = r.run_id AND m.uid = ?)
      ORDER BY r.finished_at DESC, r.run_id DESC LIMIT 1`).bind(composition, region, difficulty, account).first();
    if (last) lastRun = { status: last.status, rulesVersion: last.rules_version, timeMs: last.time_ms, kills: last.kills, finishedAt: last.finished_at };
    // The caller's best team in this filter: the first of their teams in the board order.
    const mine = await cfg.db.prepare(`${TEAM_SELECT} AND EXISTS(SELECT 1 FROM coop_team_members t WHERE t.team_key = b.team_key AND t.uid = ?)
      ORDER BY ${TEAM_ORDER} LIMIT 1`).bind(...args, account).first();
    if (mine) {
      // Rank = 1 + the eligible teams that come first in the shared order (BETTER_SQL against the caller's row `x`).
      const better = await cfg.db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM coop_team_best b,
        (SELECT ? AS kills, ? AS result, ? AS time_ms, ? AS finished_at, ? AS run_id) x
        WHERE b.team_size = ? AND b.region = ? AND b.difficulty = ? AND b.rules_version = ? AND ${TEAM_ELIGIBLE_B} AND ${BETTER_SQL('b', 'x')}
        LIMIT ${RANK_CAP})`).bind(mine.kills, mine.result, mine.time_ms, mine.finished_at, mine.run_id, ...args).first();
      const n = Number(better && better.n) || 0;
      me = { ...expose(mine, Math.min(RANK_CAP, n + 1)), over: n >= RANK_CAP };
    }
  }
  return reply(200, { composition, region, difficulty, rows: rows.map((r, i) => expose(r, i + 1)), me, ranked: true, teams: true,
    signedIn: !!account, lastRun });
}

/* GET /api/coop-board/run?id=: the detail of one ranked V2 run. Only server-stored fields: team knockouts, time, date and per
   member nick, knockouts and damage. Unranked rows, rows of another rules version and teams that fail eligibility answer
   not-found, the same rule the board applies, so the detail can never show a run the board would hide. */
async function runDetail(request, cfg, now, url, { policy }) {
  const id = url.searchParams.get('id');
  if (!validId(id)) bad('run-filter');
  const r = await cfg.db.prepare(`SELECT r.run_id, r.composition, r.region, r.difficulty, r.kills, r.result, r.time_ms, r.finished_at FROM coop_runs r
    WHERE r.run_id = ? AND r.status = 'ranked' AND r.rules_version = ? AND r.team_key IS NOT NULL AND ${TEAM_ELIGIBLE}`)
    .bind(id, policy.rulesVersion).first();
  if (!r) bad('not-found', 404);
  /* Builds (owner 17.11 (a)) are self-reported and shown with that label; a member who hides builds on the profile
     (players.hide_builds, the solo boards' switch, server/pt-game.js:591) shows none to other viewers. */
  const viewer = await sessionAccount(cfg, request.headers.get('Cookie'), now).catch(() => null);
  const members = (await cfg.db.prepare(`SELECT p.nick, p.hide_builds, m.uid, m.kos, m.damage, m.partner_dex, m.partner_shiny,
      b.moves_json, b.items_json, b.upgrades_json, b.partner_dex AS build_dex
    FROM coop_run_members m JOIN players p ON p.account_id = m.uid LEFT JOIN coop_run_builds b ON b.run_id = m.run_id AND b.uid = m.uid
    WHERE m.run_id = ? ORDER BY m.kos DESC, m.uid`).bind(id).all()).results || [];
  const parse = (text, fallback) => { try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : fallback; } catch { return fallback; } };
  const buildOf = m => (m.moves_json === null || m.moves_json === undefined || (m.hide_builds && m.uid !== viewer)) ? null
    : { selfReported: true, moves: parse(m.moves_json, []), items: parse(m.items_json, {}), upgrades: parse(m.upgrades_json, {}),
      ...(Number.isSafeInteger(m.build_dex) ? { dex: m.build_dex } : {}) };
  // damageSource: per-member damage is the host's report, validated for shape and clamped when F8 config is set (server/coop-t7/stats.js).
  return reply(200, { runId: r.run_id, composition: r.composition, region: r.region, difficulty: r.difficulty, kills: r.kills,
    result: r.result || null, timeMs: r.time_ms, finishedAt: r.finished_at, damageSource: 'host',
    members: members.map(m => ({ nick: m.nick, kills: m.kos, damage: m.damage, ...partnerOf(m.partner_dex, m.partner_shiny), build: buildOf(m) })) });
}

/* POST /api/coop-board/build: a roster member stores ITS OWN build of the exact named run in this room, once, within
   BUILD_WINDOW_MS of the run's server finish time (owner 17.11 (a)). Moves and items are the member's report (sanitised,
   display only); upgrades are read here from the member's own cloud save for its lobby partner. Nothing is accepted for
   another member, and nothing here is read by ranking, team best, weekly or clan points. 409 build-run-pending while the
   host's finish is not stored yet (the client retries); a repeat answers the stored row unchanged. */
const BUILD_WINDOW_MS = 15 * 60000;
async function postBuild(request, env, cfg, now) {
  if (env.COOP_ENABLED !== 'true' || !env.COOP_BUILD) bad('coop-disabled', 503);
  const uid = await sessionAccount(cfg, request.headers.get('Cookie'), now);
  if (!uid) bad('signed-out', 401);
  const body = await readBody(request);
  if (body.v !== env.COOP_BUILD || body.p !== PROTOCOL) bad('version', 409);
  if (!validId(body.room) || !validId(body.runId) || !body.build || typeof body.build !== 'object' || Array.isArray(body.build)) bad('build-schema');
  const db = cfg.db;
  const run = await db.prepare(`SELECT r.run_id, r.finished_at, m.partner_dex FROM coop_runs r JOIN coop_run_members m ON m.run_id = r.run_id AND m.uid = ?
    WHERE r.room = ? AND r.run_id = ? AND r.finished_at >= ? AND r.finished_at <= ?`).bind(uid, body.room, body.runId, now - BUILD_WINDOW_MS, now).first();
  if (!run) bad('build-run-pending', 409);
  let save = null;
  try { const row = await db.prepare('SELECT save FROM saves WHERE account_id = ?').bind(uid).first(); save = row ? JSON.parse(row.save) : null; }
  catch { save = null; }
  const dex = Number.isSafeInteger(run.partner_dex) ? run.partner_dex : null;
  const moves = cleanMoves(body.build.moves), items = cleanItems(body.build.items), upgrades = dex ? upgradesOf(save, dex) : {};
  await db.prepare(`INSERT OR IGNORE INTO coop_run_builds(run_id, uid, partner_dex, moves_json, items_json, upgrades_json, source, submitted_at)
    VALUES(?,?,?,?,?,?,'self',?)`).bind(run.run_id, uid, dex, JSON.stringify(moves), JSON.stringify(items), JSON.stringify(upgrades), now).run();
  const stored = await db.prepare('SELECT run_id, moves_json, items_json, upgrades_json FROM coop_run_builds WHERE run_id = ? AND uid = ?').bind(run.run_id, uid).first();
  return reply(200, { runId: stored.run_id, selfReported: true, moves: JSON.parse(stored.moves_json), items: JSON.parse(stored.items_json),
    upgrades: JSON.parse(stored.upgrades_json) });
}

/* The ranked weekly board is derived from the runs themselves, not read from the legacy projection (review B2): only
   `status='ranked'` rows of the ACTIVE rules version count, and the period is the ISO week of the server finish time, so a
   legacy row written before the flag, a run of another rules version, or a later voided/partial run can never be mixed in.
   The released board keeps reading coop_week_kills when the flag is off. */
function weekBounds(now) {
  const end = weekReset(now);
  return { start: end - 7 * 86400000, end };
}

const weeklyDerived = `SELECT m.uid AS account_id, p.nick AS nick, SUM(m.kos) AS kills, COUNT(*) AS runs
  FROM coop_run_members m JOIN coop_runs r ON r.run_id = m.run_id JOIN players p ON p.account_id = m.uid
  WHERE r.status = 'ranked' AND r.rules_version = ? AND r.finished_at >= ? AND r.finished_at < ?
    AND p.banned = 0 AND ${linkedOut('m.uid')}
  GROUP BY m.uid, p.nick`;

async function kills(request, cfg, now, { ranked = false, policy = COOP_LB_POLICY } = {}) {
  const url = new URL(request.url);
  const period = url.searchParams.get('period') || 'week';
  if (period !== 'week') bad('board-filter');
  const week = seasonOf(now);
  const account = await sessionAccount(cfg, request.headers.get('Cookie'), now).catch(() => null);
  const expose = (r, rank) => ({ rank, nick: r.nick, kills: r.kills, runs: r.runs });
  if (ranked) {
    const bounds = weekBounds(now), filter = [policy.rulesVersion, bounds.start, bounds.end];
    const derived = (await cfg.db.prepare(`${weeklyDerived} ORDER BY kills DESC, runs DESC, account_id ASC LIMIT ?`)
      .bind(...filter, BOARD_SIZE).all()).results || [];
    let me = null;
    if (account) {
      const mine = (await cfg.db.prepare(`${weeklyDerived} HAVING m.uid = ?`).bind(...filter, account).all()).results?.[0] || null;
      if (mine) {
        // Rank = 1 + the members whose derived totals beat this one under the released ordering.
        const better = await cfg.db.prepare(`SELECT COUNT(*) AS n FROM (${weeklyDerived}) w
          WHERE w.kills > ? OR (w.kills = ? AND (w.runs > ? OR (w.runs = ? AND w.account_id < ?))) LIMIT ${RANK_CAP}`)
          .bind(...filter, mine.kills, mine.kills, mine.runs, mine.runs, mine.account_id).first();
        me = { ...expose(mine, Math.min(RANK_CAP, (Number(better && better.n) || 0) + 1)), period: week };
      }
    }
    return reply(200, { period: week, resetsAt: weekReset(now), rows: derived.map((r, i) => expose(r, i + 1)), me, ranked: true });
  }
  const visible = `k.period = ? AND p.banned = 0 AND ${linkedOut('k.account_id')}`;
  const rows = (await cfg.db.prepare(`SELECT k.account_id, p.nick, k.kills, k.runs FROM coop_week_kills k JOIN players p ON p.account_id = k.account_id
    WHERE ${visible} ORDER BY k.kills DESC, k.runs DESC, k.account_id ASC LIMIT ?`).bind(week, BOARD_SIZE).all()).results || [];
  let me = null;
  if (account) {
    const mine = await cfg.db.prepare(`SELECT k.account_id, p.nick, k.kills, k.runs FROM coop_week_kills k JOIN players p ON p.account_id = k.account_id
      WHERE ${visible} AND k.account_id = ?`).bind(week, account).first();
    if (mine) {
      const better = await cfg.db.prepare(`SELECT COUNT(*) AS n FROM coop_week_kills k JOIN players p ON p.account_id = k.account_id
        WHERE ${visible} AND (k.kills > ? OR (k.kills = ? AND (k.runs > ? OR (k.runs = ? AND k.account_id < ?)))) LIMIT ${RANK_CAP}`)
        .bind(week, mine.kills, mine.kills, mine.runs, mine.runs, mine.account_id).first();
      me = { ...expose(mine, Math.min(RANK_CAP, (Number(better && better.n) || 0) + 1)), period: week };
    }
  }
  return reply(200, { period: week, resetsAt: weekReset(now), rows: rows.map((r, i) => expose(r, i + 1)), me });
}

export async function handleCoopBoard(request, env, { cfg = cloudConfig(env), now = Date.now(), policy = COOP_LB_POLICY } = {}) {
  try {
    const route = new URL(request.url).pathname.replace(/^\/api\/coop-board\/?/, '');
    const db = cfg.db;
    if (!db) bad('disabled', 503);
    if (!sameOrigin(request, cfg)) bad('origin', 403);
    // The ranked path (flag OFF by default) needs migration 0031; with the flag off nothing below changes.
    const ranked = coopBoardRanked(env);
    // V2 team boards (flag OFF by default) live only on the ranked path and need migration 0038.
    const v2 = ranked && coopBoardV2(env);
    // Historical public boards stay readable with the feature off, as in the released client.
    if (env.COOP_ENABLED === 'true' && (route === 'finish' || route === 'beat' ||
        route === 'reward-checkpoint' && cfg.coopRewardReceipts || betaMode(env) !== 'off')) {
      const uid = await sessionAccount(cfg, request.headers.get('Cookie'), now);
      if (!uid) bad('signed-out', 401);
      if (!betaAllowed(env, uid, await accountAliases(db, uid))) bad('beta-closed', 403);
    }
    await ensureLinkSchema(db);
    // No DDL on a request path: the owner applies 0023, and until then the boards are not available yet.
    if (!await coopBoardsReady(db)) bad('boards-not-ready', 503);
    // Migration 0031 is the same rule for the ranked objects: absent means 503, never a silent schema write.
    if (ranked && !await coopRankReady(db)) bad('boards-not-ready', 503);
    if (v2 && !await coopTeamsReady(db)) bad('boards-not-ready', 503);
    // The V2 rules version is selected here and only here, for every V2 route (review A P1); V1 keeps the shared policy.
    if (v2) policy = v2Policy(policy);
    if (route === 'finish' && request.method === 'POST') return await finish(request, env, cfg, now, { ranked, v2, policy });
    if (route === 'reward-checkpoint' && request.method === 'POST' && cfg.coopRewardReceipts) return await checkpoint(request, env, cfg, now);
    if (route === 'best' && request.method === 'GET') return await best(request, cfg, now, { ranked, v2, policy });
    // The run detail exists only on the V2 path.
    if (route === 'run' && request.method === 'GET') {
      if (!v2) bad('not-found', 404);
      return await runDetail(request, cfg, now, new URL(request.url), { policy });
    }
    // The member's own self-reported build (owner 17.11 (a)) exists only on the V2 path.
    if (route === 'build' && request.method === 'POST') {
      if (!v2) bad('not-found', 404);
      return await postBuild(request, env, cfg, now);
    }
    if (route === 'kills' && request.method === 'GET') return await kills(request, cfg, now, { ranked, policy });
    // The liveness route is part of the ranked path only: with the flag off it does not exist.
    if (route === 'beat' && request.method === 'POST') {
      if (!ranked) bad('ranked-off', 404);
      return await beat(request, env, cfg, now, { policy });
    }
    bad('not-found', 404);
  } catch (e) {
    // A refused request carries its own status and code; an internal failure (D1, storage) never leaks its message.
    return reply(e.status || 503, { error: e.status ? e.code : 'coop-board-unavailable' });
  }
}
