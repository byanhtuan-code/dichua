// 1.46 run-clear proof (reports/SPEC-RUN-CLEAR-PROOF-20261118.md, owner-approved defaults 19.11). Server-recorded final-boss
// clears for clan records: fastest win, fastest hard win, best clear streak, and separate co-op wins (count and best KOs).
// Honest limit: the fight runs in the browser, so the server cannot see the boss die. The server owns the run start, the
// boss-phase start and the clock, so a forged clear is never faster than the floors and is single-use per run.
// No currency, item, save or ledger is written anywhere on this path. The existing /api/run upload is not changed.
// Flag RUN_CLEAR_PROOF_ENABLED, default OFF: every route answers 503 'disabled' before any database access.
import { json, soft, body as readBody, gameContext, playerRow, dbError, REGIONS, accountHistoryKey } from './pt-game.js';
import { RUN_CLEAR_CONFIG, runClearEnabled } from './run-clear-config.js';
import { runClearInstalled as installed } from './run-clear-account.js';

export { runClearEnabled };

const SESSION = /^[A-Za-z0-9_-]{1,64}$/, OPEN_ID = /^[A-Za-z0-9_-]{10,40}$/, RUN_ID = /^[0-9a-f]{32}$/;
const LIVE = "state IN ('open','boss')";
const OPS = Object.freeze({
  open: ['sessionId', 'openId', 'region', 'hard', 'owner'],
  pause: ['sessionId', 'runId'], resume: ['sessionId', 'runId'], boss: ['sessionId', 'runId'],
  // 'hard' is accepted on clear and ignored: hard comes only from the stored run (R4).
  clear: ['sessionId', 'runId', 'time_s', 'kills', 'hard'], end: ['sessionId', 'runId', 'outcome']
});
const randomHex = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };

export const runClearInstalled = db => installed(db);

/* Pause counted so far, capped at maxPauseMs (a run cannot be parked to shrink its duration without bound). */
const pausedMs = (row, now, rules) => Math.min(rules.maxPauseMs, row.paused_ms + (row.paused_at != null ? Math.max(0, now - row.paused_at) : 0));
/* Server duration: open -> now, net of the capped pause. */
const netMs = (row, now, rules) => now - row.opened_at - pausedMs(row, now, rules);
const clearFloor = (hard, rules) => hard ? Math.max(rules.minClearMs, rules.minClearMsHard) : rules.minClearMs;

/* Ends this account's live solo run (if any) with the given final state, and resets the streak in the same batch, chained on
   the nonce the end statement wrote: an end that touched no row resets nothing. */
function endStatements(db, account, { state, now, nonce, runId, sessionId, rules }) {
  return [
    db.prepare(`UPDATE run_clears SET state = CASE WHEN ? - opened_at > ? THEN 'expired' ELSE ? END, ended_at = ?, end_nonce = ?
      WHERE account_id = ? AND mode = 'solo' AND ${LIVE} AND run_id = ? AND session_id = ?`).bind(now, rules.maxRunMs, state, now, nonce, account, runId, sessionId),
    db.prepare('UPDATE run_clear_streaks SET current = 0, chain_id = NULL, updated_at = ? WHERE account_id = ? AND EXISTS (SELECT 1 FROM run_clears WHERE end_nonce = ?)')
      .bind(now, account, nonce)
  ];
}

const openUsed = (db, account, openId) => db.prepare("SELECT 1 AS used FROM run_clears WHERE account_id = ? AND mode = 'solo' AND open_id = ?").bind(account, openId).first();
const liveRun = (db, account) => db.prepare(`SELECT * FROM run_clears WHERE account_id = ? AND mode = 'solo' AND ${LIVE}`).bind(account).first();
const receiptReply = (r, repeat) => ({ ok: true, runId: r.run_id, durationMs: r.duration_ms, hard: r.hard === 1, streak: r.chain_pos, repeat });

/* The run this request names, with the shared fences: it exists, it is this account's solo run, it belongs to this session,
   and a live run past maxRunMs is expired now (streak reset) instead of being used. */
async function fencedRun(db, account, b, now, rules) {
  if (!RUN_ID.test(b.runId)) return { error: json(400, { error: 'bad-body' }) };
  const row = await db.prepare("SELECT * FROM run_clears WHERE run_id = ? AND account_id = ? AND mode = 'solo'").bind(b.runId, account).first();
  if (!row) return { error: soft('no-run') };
  if (row.session_id !== b.sessionId) return { error: soft('session') };
  if ((row.state === 'open' || row.state === 'boss') && now - row.opened_at > rules.maxRunMs) {
    await db.batch(endStatements(db, account, { state: 'expired', now, nonce: crypto.randomUUID(), runId: row.run_id, sessionId: row.session_id, rules }));
    return { error: soft('expired') };
  }
  return { row };
}

async function open(db, account, b, now, rules) {
  if (!REGIONS.includes(b.region) || typeof b.hard !== 'boolean' || !OPEN_ID.test(b.openId)) return json(400, { error: 'bad-body' });
  if (b.owner !== undefined && b.owner !== await accountHistoryKey(account)) return soft('identity');
  const answer = (row, repeat) => json(200, { ok: true, runId: row.run_id, hard: row.hard === 1, region: row.region, openedAt: row.opened_at, repeat });
  // A retried open (lost answer) returns the same live run instead of abandoning it and breaking the streak.
  const live = await liveRun(db, account);
  if (live && live.open_id === b.openId && live.session_id === b.sessionId && now - live.opened_at <= rules.maxRunMs) return answer(live, true);
  if (await openUsed(db, account, b.openId)) return soft('open-used');
  if (live && live.session_id !== b.sessionId && now - live.opened_at <= rules.maxRunMs) return soft('active-session');
  const runId = randomHex();
  try {
    await db.batch([
      // Only replace the run checked above. A concurrent open is protected by the one-live-run index.
      ...(live ? endStatements(db, account, { state: 'abandoned', now, nonce: crypto.randomUUID(), runId: live.run_id, sessionId: live.session_id, rules }) : []),
      db.prepare(`INSERT INTO run_clears(run_id, account_id, session_id, open_id, nonce, mode, region, hard, state, opened_at, config_version)
        VALUES(?, ?, ?, ?, ?, 'solo', ?, ?, 'open', ?, ?)`).bind(runId, account, b.sessionId, b.openId, crypto.randomUUID(), b.region, b.hard ? 1 : 0, now, rules.configVersion)
    ]);
  } catch (e) {
    // A racing open won the one-live-run index or the (account, open id) index, so this whole batch rolled back and abandoned
    // nothing: answer the winner when it is this same open, otherwise refuse.
    const won = await liveRun(db, account);
    if (won && won.open_id === b.openId && won.session_id === b.sessionId) return answer(won, true);
    if (await openUsed(db, account, b.openId)) return soft('open-used');
    if (won) return soft(won.session_id === b.sessionId ? 'busy' : 'active-session');
    throw e;
  }
  return answer(await db.prepare('SELECT * FROM run_clears WHERE run_id = ?').bind(runId).first(), false);
}

async function pause(db, account, b, now, rules, resume) {
  const f = await fencedRun(db, account, b, now, rules); if (f.error) return f.error;
  const row = f.row;
  if (row.state !== 'open' && row.state !== 'boss') return soft('ended');
  if (!resume) {
    if (row.paused_at == null) await db.prepare(`UPDATE run_clears SET paused_at = ? WHERE run_id = ? AND account_id = ? AND session_id = ? AND ${LIVE} AND paused_at IS NULL`)
      .bind(now, row.run_id, account, row.session_id).run();
    return json(200, { ok: true, paused: true });
  }
  if (row.paused_at != null) await db.prepare(`UPDATE run_clears SET paused_ms = MIN(?, paused_ms + MAX(0, ? - paused_at)), paused_at = NULL
    WHERE run_id = ? AND account_id = ? AND session_id = ? AND ${LIVE} AND paused_at IS NOT NULL`).bind(rules.maxPauseMs, now, row.run_id, account, row.session_id).run();
  return json(200, { ok: true, paused: false });
}

/* Timing fence: boss and clear decide on a snapshot of the pause state, and their write applies only while that snapshot still
   holds (paused_at NULL, paused_ms unchanged). A pause or resume that lands in between makes the write miss; the request is
   then decided once more on the fresh row, and a second miss answers 'busy'. */
async function bossOpen(db, account, b, now, rules, again = true) {
  const f = await fencedRun(db, account, b, now, rules); if (f.error) return f.error;
  const row = f.row;
  if (row.state === 'boss') return json(200, { ok: true, bossOpenedAt: row.boss_opened_at, repeat: true });
  if (row.state !== 'open') return soft('ended');
  if (row.paused_at != null) return soft('paused');
  // R3: the boss phase cannot start before minToBossMs of server time, net of pauses.
  if (netMs(row, now, rules) < rules.minToBossMs) return soft('too-early');
  const r = await db.prepare("UPDATE run_clears SET state = 'boss', boss_opened_at = ? WHERE run_id = ? AND account_id = ? AND session_id = ? AND state = 'open' AND paused_at IS NULL AND paused_ms = ?")
    .bind(now, row.run_id, account, row.session_id, row.paused_ms).run();
  if (!(r.meta && r.meta.changes)) return again ? bossOpen(db, account, b, now, rules, false) : soft('busy');
  return json(200, { ok: true, bossOpenedAt: now, repeat: false });
}

async function clear(db, account, b, now, rules, again = true) {
  if (!RUN_ID.test(b.runId)) return json(400, { error: 'bad-body' });
  if (!Number.isSafeInteger(b.time_s) || b.time_s < 0 || !Number.isSafeInteger(b.kills) || b.kills < 0) return json(400, { error: 'bad-body' });
  // R6: a stored receipt answers every repeat with the same values, whatever this request carries.
  const stored = await db.prepare('SELECT * FROM run_clear_receipts WHERE account_id = ? AND run_id = ?').bind(account, b.runId).first();
  if (stored) return json(200, receiptReply(stored, true));
  const f = await fencedRun(db, account, b, now, rules); if (f.error) return f.error;
  const row = f.row;
  if (row.state !== 'boss') return soft(row.state === 'open' ? 'no-boss' : 'ended');
  if (row.paused_at != null) return soft('paused');
  if (now - row.boss_opened_at < rules.minBossMs) return soft('too-early');
  // R2/R4: the duration is the server's, net of the capped pause; hard comes only from the stored run.
  const duration = netMs(row, now, rules);
  if (duration < clearFloor(row.hard === 1, rules)) return soft('too-early');
  if (now - row.opened_at > rules.maxRunMs) return soft('expired');
  if (b.time_s > duration / 1000 + rules.skewS) return soft('time');
  const nonce = crypto.randomUUID();
  // One batch: final state -> receipt (chained on the nonce of the state change) -> streak (chained on the receipt nonce).
  await db.batch([
    db.prepare(`UPDATE run_clears SET state = 'cleared', cleared_at = ?, duration_ms = ?, end_nonce = ? WHERE run_id = ? AND account_id = ? AND session_id = ?
      AND mode = 'solo' AND state = 'boss' AND paused_at IS NULL AND paused_ms = ?`).bind(now, duration, nonce, row.run_id, account, row.session_id, row.paused_ms),
    db.prepare(`INSERT INTO run_clear_receipts(account_id, run_id, mode, duration_ms, hard, chain_id, chain_pos, nonce, created_at, config_version)
      SELECT c.account_id, c.run_id, 'solo', c.duration_ms, c.hard, CASE WHEN COALESCE(s.current, 0) = 0 THEN c.run_id ELSE s.chain_id END,
        COALESCE(s.current, 0) + 1, ?, ?, c.config_version
      FROM run_clears c LEFT JOIN run_clear_streaks s ON s.account_id = c.account_id WHERE c.end_nonce = ? AND c.state = 'cleared'`).bind(nonce, now, nonce),
    db.prepare(`INSERT INTO run_clear_streaks(account_id, current, chain_id, best, best_at, updated_at)
      SELECT r.account_id, r.chain_pos, r.chain_id, r.chain_pos, r.created_at, r.created_at FROM run_clear_receipts r WHERE r.nonce = ? AND r.mode = 'solo'
      ON CONFLICT(account_id) DO UPDATE SET current = excluded.current, chain_id = excluded.chain_id,
        best_at = CASE WHEN excluded.best > run_clear_streaks.best THEN excluded.best_at ELSE run_clear_streaks.best_at END,
        best = MAX(run_clear_streaks.best, excluded.best), updated_at = excluded.updated_at`).bind(nonce)
  ]);
  const receipt = await db.prepare('SELECT * FROM run_clear_receipts WHERE account_id = ? AND run_id = ?').bind(account, row.run_id).first();
  if (!receipt) return again ? clear(db, account, b, now, rules, false) : soft('busy');
  return json(200, receiptReply(receipt, receipt.nonce !== nonce));
}

async function end(db, account, b, now, rules) {
  if (b.outcome !== 'lost' && b.outcome !== 'quit') return json(400, { error: 'bad-body' });
  const f = await fencedRun(db, account, b, now, rules); if (f.error) return f.error;
  const row = f.row, state = b.outcome === 'lost' ? 'lost' : 'abandoned';
  if (row.state === state) return json(200, { ok: true, state, repeat: true });
  if (row.state !== 'open' && row.state !== 'boss') return soft('ended');
  await db.batch(endStatements(db, account, { state, now, nonce: crypto.randomUUID(), runId: row.run_id, sessionId: row.session_id, rules }));
  return json(200, { ok: true, state, repeat: false });
}

/* POST /api/run-clear/{open|pause|resume|boss|clear|end}. */
export async function handleRunClear(request, env, { now = Date.now(), cfg: given = null, rules = RUN_CLEAR_CONFIG } = {}) {
  if (!runClearEnabled(env)) return json(503, { error: 'disabled' });
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const op = new URL(request.url).pathname.replace(/^\/api\/run-clear\/?/, '').replace(/\/$/, '');
    if (!Object.hasOwn(OPS, op)) return json(404, { error: 'op' });
    const c = await gameContext(request, env, now, given); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    if (!await installed(db)) return json(503, { error: 'not-installed' });
    if (!await playerRow(db, account)) return json(409, { error: 'no-nick' });
    const b = await readBody(request, 4096);
    if (!b || Object.keys(b).some(k => !OPS[op].includes(k)) || typeof b.sessionId !== 'string' || !SESSION.test(b.sessionId)) return json(400, { error: 'bad-body' });
    if (op === 'open') return await open(db, account, b, now, rules);
    if (op === 'pause' || op === 'resume') return await pause(db, account, b, now, rules, op === 'resume');
    if (op === 'boss') return await bossOpen(db, account, b, now, rules);
    if (op === 'clear') return await clear(db, account, b, now, rules);
    return await end(db, account, b, now, rules);
  } catch (e) { return dbError(e); }
}

// ---------- co-op (hooks for the co-op host finalization; wired by the co-op mechanic owner) ----------
// DORMANT (team 19.11): the boss-mark pair below is kept for a later co-op boss phase and is not wired; see coopWinStatements.
// It is the hook for a future "fastest co-op clear": on this base every co-op win lasts exactly the run limit, so no co-op
// record is timed (owner 19.11: co-op records are a win count plus best KOs).
const coopRunId = runId => 'coop:' + runId;

/* The host's server boss-phase mark for a room run. `startedAt` is the server Directory start of the run, never a client value.
   Returns { error } when the boss phase is too early, otherwise statements for the caller's batch (idempotent per run). */
export function coopBossOpenStatements(db, { runId, host, region, startedAt, now, rules = RUN_CLEAR_CONFIG }) {
  if (!Number.isSafeInteger(startedAt) || now - startedAt < rules.minToBossMs) return { error: 'too-early' };
  return { statements: [db.prepare(`INSERT OR IGNORE INTO run_clears(run_id, account_id, session_id, open_id, nonce, mode, region, hard, state, opened_at, boss_opened_at, config_version)
    VALUES(?, ?, 'coop', ?, ?, 'coop', ?, 0, 'boss', ?, ?, ?)`).bind(coopRunId(runId), host, runId, crypto.randomUUID(), region, startedAt, now, rules.configVersion)] };
}

/* The room clear, added to the host finalization batch: only a run that passed the server boss mark, only by its host, only
   inside the time bounds. Each server roster member gets one receipt (mode 'coop'); co-op never touches a solo streak. */
export function coopClearStatements(db, { runId, host, uids, now, rules = RUN_CLEAR_CONFIG }) {
  const nonce = crypto.randomUUID();
  return [
    db.prepare(`UPDATE run_clears SET state = 'cleared', cleared_at = ?, duration_ms = ? - opened_at, end_nonce = ?
      WHERE run_id = ? AND mode = 'coop' AND account_id = ? AND state = 'boss' AND ? - boss_opened_at >= ? AND ? - opened_at BETWEEN ? AND ?`)
      .bind(now, now, nonce, coopRunId(runId), host, now, rules.minBossMs, now, rules.minClearMs, rules.maxRunMs),
    ...[...new Set(uids)].map(uid => db.prepare(`INSERT OR IGNORE INTO run_clear_receipts(account_id, run_id, mode, duration_ms, hard, chain_id, chain_pos, nonce, created_at, config_version)
      SELECT ?, run_id, 'coop', duration_ms, 0, NULL, 0, ?, ?, config_version FROM run_clears WHERE end_nonce = ? AND state = 'cleared'`).bind(uid, nonce, now, nonce))
  ];
}

/* team default 19.11: co-op records come from the co-op server's existing 'win' (server/coop-board-teams.js resultOf: the
   host's claim kept only when the server's own bounded elapsed time reached the co-op run limit). The boss-mark hook above stays
   dormant. The co-op finalization adds these statements to its own batch for a ranked V2 row whose server result is 'win', so a
   repeated finish (rolled back on the coop_runs insert) never records twice. `durationMs` is the server-bounded elapsed time the
   co-op board stores, never a raw client value. Each roster member gets one receipt; co-op never touches a solo streak.
   `kos` maps a roster uid to that member's own KOs as the co-op finish accepted them (per-member and team kill bounds already
   applied there); a missing or non-integer value records 0. */
export function coopWinStatements(db, { runId, host, uids, kos = {}, region, startedAt, durationMs, now, rules = RUN_CLEAR_CONFIG }) {
  if (![startedAt, durationMs, now].every(Number.isSafeInteger) || durationMs < rules.minClearMs || durationMs > rules.maxRunMs
    || durationMs > now - startedAt) return [];
  const nonce = crypto.randomUUID();
  return [
    db.prepare(`INSERT OR IGNORE INTO run_clears(run_id, account_id, session_id, open_id, nonce, mode, region, hard, state, opened_at, cleared_at, duration_ms, end_nonce, config_version)
      VALUES(?, ?, 'coop', ?, ?, 'coop', ?, 0, 'cleared', ?, ?, ?, ?, ?)`).bind(coopRunId(runId), host, runId, nonce, region, startedAt, now, durationMs, nonce, rules.configVersion),
    ...[...new Set(uids)].map(uid => db.prepare(`INSERT OR IGNORE INTO run_clear_receipts(account_id, run_id, mode, duration_ms, hard, chain_id, chain_pos, kills, nonce, created_at, config_version)
      SELECT ?, run_id, 'coop', duration_ms, 0, NULL, 0, ?, ?, ?, config_version FROM run_clears WHERE end_nonce = ? AND state = 'cleared'`)
      .bind(uid, Object.hasOwn(kos, uid) && Number.isSafeInteger(kos[uid]) && kos[uid] >= 0 ? kos[uid] : 0, nonce, now, nonce))
  ];
}

// ---------- account hooks (wired by the account link / save DELETE owners; server/run-clear-account.js, no import cycle) ----------
export { runClearAccountDeleteStatements, runClearAccountDeleteLifecycle, runClearAccountLinkStatements } from './run-clear-account.js';

// ---------- clan records read (B7; wired by the clan records owner) ----------
// Records read only server receipts inside the member's span of this clan; current bans are re-read. No client value is read.
const IN_SPAN = `JOIN clan_member_spans s ON s.account_id = r.account_id AND s.clan_id = ? AND r.created_at >= s.joined_at AND (s.left_at IS NULL OR r.created_at < s.left_at)
  JOIN players p ON p.account_id = r.account_id AND p.banned = 0`;
const FASTEST = where => `SELECT r.duration_ms AS value, r.account_id, r.created_at AS at FROM run_clear_receipts r ${IN_SPAN}
  WHERE ${where} ORDER BY r.duration_ms ASC, r.created_at ASC, r.run_id ASC LIMIT 1`;
export const RUN_CLEAR_RECORD_SQL = Object.freeze({
  fastestWin: FASTEST("r.mode = 'solo'"),
  fastestHardWin: FASTEST("r.mode = 'solo' AND r.hard = 1"),
  // Owner 19.11: co-op records are not timed (every co-op win lasts the run limit). coopWins: the member with the most co-op
  // wins while in the clan (ties: who reached it first). bestCoopKos: the most KOs one member scored in one co-op win.
  coopWins: `SELECT x.n AS value, x.account_id, x.at FROM (SELECT r.account_id, COUNT(*) AS n, MAX(r.created_at) AS at FROM run_clear_receipts r ${IN_SPAN}
    WHERE r.mode = 'coop' GROUP BY r.account_id) x ORDER BY x.n DESC, x.at ASC, x.account_id ASC LIMIT 1`,
  bestCoopKos: `SELECT r.kills AS value, r.account_id, r.created_at AS at FROM run_clear_receipts r ${IN_SPAN}
    WHERE r.mode = 'coop' ORDER BY r.kills DESC, r.created_at ASC, r.run_id ASC, r.account_id ASC LIMIT 1`,
  // Owner 19.11: best clear streak counted only while in the clan: consecutive solo clears of one chain inside one span.
  bestStreak: `SELECT x.n AS value, x.account_id, x.at FROM (SELECT r.account_id, COUNT(*) AS n, MAX(r.created_at) AS at FROM run_clear_receipts r ${IN_SPAN}
    WHERE r.mode = 'solo' GROUP BY r.account_id, s.id, r.chain_id) x ORDER BY x.n DESC, x.at ASC LIMIT 1`
});
export const RUN_CLEAR_RECORD_KINDS = Object.freeze(Object.keys(RUN_CLEAR_RECORD_SQL));

export async function runClearRecords(db, clanId, env) {
  if (!runClearEnabled(env) || !await installed(db)) return null;
  const records = {};
  for (const kind of RUN_CLEAR_RECORD_KINDS) {
    const row = await db.prepare(`SELECT x.value, x.at, pl.nick FROM (${RUN_CLEAR_RECORD_SQL[kind]}) x LEFT JOIN players pl ON pl.account_id = x.account_id`).bind(clanId).first();
    records[kind] = row ? { value: Number(row.value) || 0, nick: row.nick || null, at: Number(row.at) || 0 } : null;
  }
  return records;
}
