// T040 region final bosses (ops/specs/SPEC-REGION-FINAL-BOSSES-145-20261117.md, owner OK 24.11 on the recommendations):
// the final-boss defeat record and the permanent, cosmetic regional win mark. No currency, item, save or ledger write.
// Owner: the mark is cosmetic and never feeds clan-win evidence. This module therefore runs its own server run
// (region_final_runs, migration 0055) and never reads or writes the 0045 run-clear tables: a finale win adds no solo receipt,
// no streak step and no clan statistic (T027 keeps sole ownership of /api/run-clear and its receipts).
//
// What the server observes itself, on its own clock, for one region_final_runs run:
//  - open, pauses and resumes, and the boss-phase open no sooner than DRAFT minToBossMs of net run time;
//  - POST /api/region-final/phase: the live moment the boss crossed its phase 2 and phase 3 thresholds, accepted only from the
//    run's own session, while that run is in its server boss phase and unpaused, in order, and no sooner after the boss opened
//    than DRAFT maxDps allows for the HP that phase requires (6000 / 12000 of 18000);
//  - POST /api/region-final/defeat: clears that run in the same batch as the record and the mark, only with both phase marks on
//    record, the region and its boss. Its KO time is an interval (see koIntervalOf), never the arrival time: the KO must not
//    lie after the arrival (bounded skew), must arrive within the DRAFT delivery grace, lie within maxRunMs of the open, be no
//    sooner than the full HP at maxDps, and fit the game time net of pauses, each judged with the benefit of the doubt. A run in its boss phase is never abandoned by a later open: it stays until its defeat is committed, its own
//    client ends it, or time expires it.
//
// What remains forgeable (honest limit; the fight runs in the browser): a modified client that keeps a run open for 30 minutes
// and then sends boss, phase 2, phase 3 and defeat at believable real-time intervals gets a record and a mark without
// defeating the boss. It cannot do so faster than the floors, for another account or session, for a run that ended, more than
// once per run, or by replaying a request. The record is marked evidence = 'server-timed'.
//
// Win mark: one per (account, region), from the first record, in the same batch. Duplicate submissions are idempotent.
// Flag REGION_FINAL_MARK_ENABLED (absent = OFF): every route answers 503 'disabled' before any database access.
// Account delete/link: server/region-final-account.js (wired whatever the flags).
import { regionFinalEnabled } from './region-final-flag.js';
import { json, soft, body as readBody, gameContext, playerRow, dbError } from './pt-game.js';
import { regionFinalTablesInstalled } from './region-final-account.js';

export { regionFinalEnabled };

// The launch regions and their bosses (js/data/boss-final.js; a test keeps them in line).
export const REGION_FINAL_BOSSES = Object.freeze({ kanto: 150, johto: 249, hoenn: 382, sinnoh: 483 });
export const REGION_FINAL_CONFIG = Object.freeze({
  configVersion: 3,
  bossHp: 18000,                    // js/data/boss-final.js tune.hp (DRAFT game value; a test keeps them in line)
  // DRAFT anti-cheat bounds, not balance.
  maxDps: 900,                      // highest believable sustained damage on the finale: KO >= 20 s, phase 2 >= 6.7 s, phase 3 >= 13.3 s
  minToBossMs: 29 * 60 * 1000,      // the finale opens at 30:00 of game time; open -> boss, net of pauses
  maxRunMs: 3 * 3600 * 1000,        // wall time from open to the KO; an older live run is expired
  deliveryGraceMs: 7 * 86400000,    // DRAFT: how long after the KO its defeat may still arrive (offline retry)
  maxPauseMs: 30 * 60 * 1000,       // pause beyond this is not subtracted
  skewMs: 30 * 1000,                // client game clock may run ahead of the server window by this much
  // DRAFT: the largest phase-3 round trip (local crossing -> the server's answer) the KO interval accepts. The KO time is
  // known only to within that round trip; the mark is cosmetic (owner), so the server gives the benefit of the doubt inside it.
  maxP3RttMs: 30 * 1000,
  finaleS: 30 * 60
});
/* The earliest server time after the boss opened at which `lostHp` of the boss can be gone. */
export const minMsFor = (lostHp, rules = REGION_FINAL_CONFIG) => Math.ceil(lostHp / rules.maxDps * 1000);
const phaseHp = (phase, rules) => rules.bossHp * (phase - 1) / 3;

const SESSION = /^[A-Za-z0-9_-]{1,64}$/, RUN_ID = /^[0-9a-f]{32}$/, OPEN_ID = /^[A-Za-z0-9_-]{10,40}$/;
const LIVE = "state IN ('open','boss')";
const KEYS = {
  open: ['sessionId', 'openId', 'region'], pause: ['sessionId', 'runId'], resume: ['sessionId', 'runId'], boss: ['sessionId', 'runId'],
  phase: ['sessionId', 'runId', 'phase'], defeat: ['sessionId', 'runId', 'region', 'dex', 'time_s', 'koAfterP3Ms', 'p3RttMs'], end: ['sessionId', 'runId', 'outcome']
};
const randomHex = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };

export const regionFinalInstalled = db => regionFinalTablesInstalled(db);

const pausedMs = (row, now, rules) => Math.min(rules.maxPauseMs, row.paused_ms + (row.paused_at != null ? Math.max(0, now - row.paused_at) : 0));
const netMs = (row, now, rules) => now - row.opened_at - pausedMs(row, now, rules);

const markOf = m => ({ region: m.region, at: m.created_at });
async function marks(db, account) {
  const r = await db.prepare('SELECT region, created_at FROM region_final_marks WHERE account_id = ? ORDER BY created_at ASC, region ASC').bind(account).all();
  return (r.results || []).map(markOf);
}
const defeatReply = async (db, account, d, repeat) => {
  const mark = await db.prepare('SELECT region, created_at FROM region_final_marks WHERE account_id = ? AND region = ?').bind(account, d.region).first();
  return json(200, { ok: true, runId: d.run_id, region: d.region, koMs: d.ko_ms, evidence: d.evidence, mark: mark ? markOf(mark) : null, repeat });
};
/* The account's run that has not reached its boss phase yet (at most one, by index). A run in its boss phase is never displaced
   by a later open: its KO may still be on its way, so it stays until its defeat is committed, its own client ends it, or time
   expires it. */
const openRun = (db, account) => db.prepare("SELECT * FROM region_final_runs WHERE account_id = ? AND state = 'open'").bind(account).first();
const phaseRows = async (db, runId) => Object.fromEntries(((await db.prepare('SELECT phase, at FROM region_final_phases WHERE run_id = ?').bind(runId).all()).results || []).map(r => [r.phase, r.at]));
/* Ends one named live run, or (runId null) the account's pre-boss run, with a final state; expired when too old. */
const endLive = (db, account, { state, now, rules, runId = null }) => db.prepare(`UPDATE region_final_runs SET state = CASE WHEN ? - opened_at > ? THEN 'expired' ELSE ? END,
  ended_at = ? WHERE account_id = ? AND ${runId ? `${LIVE} AND run_id = ?` : "state = 'open'"}`).bind(now, rules.maxRunMs, state, now, account, ...(runId ? [runId] : []));

/* The named run with the shared fences: it exists, it is this account's, it belongs to this session, and a live run is expired
   on arrival only once the request arrives later than maxRunMs + maxP3RttMs after the open. Within that tolerance a late report
   (for example phase 3 of a KO just before the cutoff) is accepted, and the KO window decides (defeatProblem). */
async function fenced(db, account, b, now, rules, { expire = true } = {}) {
  const row = await db.prepare('SELECT * FROM region_final_runs WHERE run_id = ? AND account_id = ?').bind(b.runId, account).first();
  if (!row) return { error: soft('no-run') };
  if (row.session_id !== b.sessionId) return { error: soft('session') };
  if (expire && (row.state === 'open' || row.state === 'boss') && now - row.opened_at > rules.maxRunMs + rules.maxP3RttMs) {
    await endLive(db, account, { state: 'expired', now, rules, runId: row.run_id }).run();
    return { error: soft('expired') };
  }
  return { row };
}

async function open(db, account, b, now, rules) {
  if (!Object.hasOwn(REGION_FINAL_BOSSES, b.region) || typeof b.openId !== 'string' || !OPEN_ID.test(b.openId)) return json(400, { error: 'bad-body' });
  const answer = (row, repeat) => json(200, { ok: true, runId: row.run_id, region: row.region, openedAt: row.opened_at, repeat });
  // A retried open (lost answer) returns the same live run.
  const same = await db.prepare(`SELECT * FROM region_final_runs WHERE account_id = ? AND open_id = ? AND session_id = ? AND ${LIVE}`).bind(account, b.openId, b.sessionId).first();
  if (same && now - same.opened_at <= rules.maxRunMs) return answer(same, true);
  const used = () => db.prepare('SELECT 1 AS used FROM region_final_runs WHERE account_id = ? AND open_id = ?').bind(account, b.openId).first();
  if (await used()) return soft('open-used');
  const runId = randomHex();
  try {
    // Only a run that never reached its boss phase is abandoned by the next open (nothing of it can still be won).
    await db.batch([endLive(db, account, { state: 'abandoned', now, rules }),
      db.prepare(`INSERT INTO region_final_runs(run_id, account_id, session_id, open_id, region, state, opened_at) VALUES(?, ?, ?, ?, ?, 'open', ?)`)
        .bind(runId, account, b.sessionId, b.openId, b.region, now)]);
  } catch (e) {
    const won = await openRun(db, account);
    if (won && won.open_id === b.openId && won.session_id === b.sessionId) return answer(won, true);
    if (await used()) return soft('open-used');
    if (won) return soft('busy');
    throw e;
  }
  return answer(await db.prepare('SELECT * FROM region_final_runs WHERE run_id = ?').bind(runId).first(), false);
}

async function pause(db, account, b, now, rules, resume) {
  const f = await fenced(db, account, b, now, rules); if (f.error) return f.error;
  const row = f.row;
  if (row.state !== 'open' && row.state !== 'boss') return soft('ended');
  if (!resume) {
    await db.prepare(`UPDATE region_final_runs SET paused_at = ? WHERE run_id = ? AND ${LIVE} AND paused_at IS NULL`).bind(now, row.run_id).run();
    return json(200, { ok: true, paused: true });
  }
  await db.prepare(`UPDATE region_final_runs SET paused_ms = MIN(?, paused_ms + MAX(0, ? - paused_at)), paused_at = NULL
    WHERE run_id = ? AND ${LIVE} AND paused_at IS NOT NULL`).bind(rules.maxPauseMs, now, row.run_id).run();
  return json(200, { ok: true, paused: false });
}

async function bossOpen(db, account, b, now, rules) {
  const f = await fenced(db, account, b, now, rules); if (f.error) return f.error;
  const row = f.row;
  if (row.state === 'boss') return json(200, { ok: true, bossOpenedAt: row.boss_opened_at, repeat: true });
  if (row.state !== 'open') return soft('ended');
  if (row.paused_at != null) return soft('paused');
  if (netMs(row, now, rules) < rules.minToBossMs) return soft('too-early');
  const r = await db.prepare("UPDATE region_final_runs SET state = 'boss', boss_opened_at = ? WHERE run_id = ? AND state = 'open' AND paused_at IS NULL")
    .bind(now, row.run_id).run();
  if (!(r.meta && r.meta.changes)) return soft('busy');
  return json(200, { ok: true, bossOpenedAt: now, repeat: false });
}

async function end(db, account, b, now, rules) {
  if (b.outcome !== 'lost' && b.outcome !== 'quit') return json(400, { error: 'bad-body' });
  const f = await fenced(db, account, b, now, rules); if (f.error) return f.error;
  const row = f.row, state = b.outcome === 'lost' ? 'lost' : 'abandoned';
  if (row.state === state) return json(200, { ok: true, state, repeat: true });
  if (row.state !== 'open' && row.state !== 'boss') return soft('ended');
  await endLive(db, account, { state, now, rules, runId: row.run_id }).run();
  return json(200, { ok: true, state, repeat: false });
}

/* The live phase mark. Repeats of an accepted mark answer the stored time. */
async function phase(db, account, b, now, rules) {
  if (b.phase !== 2 && b.phase !== 3) return json(400, { error: 'bad-body' });
  const f = await fenced(db, account, b, now, rules); if (f.error) return f.error;
  const row = f.row, have = await phaseRows(db, row.run_id);
  if (have[b.phase] != null) return json(200, { ok: true, phase: b.phase, at: have[b.phase], repeat: true });
  if (row.state !== 'boss' || !Number.isSafeInteger(row.boss_opened_at)) return soft('no-boss');
  if (row.paused_at != null) return soft('paused');
  if (b.phase === 3 && have[2] == null) return soft('order');
  if (now - row.boss_opened_at < minMsFor(phaseHp(b.phase, rules), rules)) return soft('too-fast');
  await db.prepare(`INSERT OR IGNORE INTO region_final_phases(run_id, phase, account_id, at)
    SELECT run_id, ?, account_id, ? FROM region_final_runs WHERE run_id = ? AND account_id = ? AND session_id = ? AND state = 'boss' AND paused_at IS NULL`)
    .bind(b.phase, now, row.run_id, account, row.session_id).run();
  const at = (await phaseRows(db, row.run_id))[b.phase];
  return at == null ? soft('busy') : json(200, { ok: true, phase: b.phase, at, repeat: at !== now });
}

/* The KO on the server clock, as an interval. The client reports koAfterP3Ms, measured from its LOCAL phase 3 crossing to
   the KO, and p3RttMs, the time from that crossing to the server's phase 3 answer. The server stamped phase 3 when the report
   arrived, somewhere inside that round trip, so the real KO lies in [stamp + offset - rtt, stamp + offset].
   Tolerance (documented, DRAFT, cosmetic mark): every bound is judged with the benefit of the doubt inside that interval:
   the deadlines (maxRunMs from the open, a pause start, the game-time lower bound) against the EARLY end, the damage-rate
   floor, the delivery grace and the game-time upper bound against the LATE end. The interval is at most maxP3RttMs wide. */
export const koIntervalOf = (phases, b) => { const late = phases[3] + b.koAfterP3Ms; return { early: late - b.p3RttMs, late }; };
/* Pause total at the KO: a pause that started after the KO does not count. */
const pausedAtKo = (row, koAt, rules) => Math.min(rules.maxPauseMs, row.paused_ms + (row.paused_at != null && row.paused_at < koAt ? koAt - row.paused_at : 0));

/* Pure check of the boss-phase row, the server phase marks and the claimed KO, at arrival `now`; an error code or null. */
export function defeatProblem(row, phases, b, now, rules = REGION_FINAL_CONFIG) {
  if (row.state !== 'boss' || !Number.isSafeInteger(row.boss_opened_at)) return 'no-boss';
  if (row.region !== b.region) return 'region';
  const p2 = phases[2], p3 = phases[3];
  if (p2 == null || p3 == null) return 'no-phases';
  if (b.p3RttMs > rules.maxP3RttMs) return 'rtt';
  const { early, late } = koIntervalOf(phases, b);
  if (!(row.boss_opened_at <= p2 && p2 <= p3 && p3 <= late)) return 'timeline';
  // The KO cannot lie after its own arrival (bounded clock skew), nor arrive later than the delivery grace.
  if (early > now + rules.skewMs) return 'timeline';
  if (now - late > rules.deliveryGraceMs) return 'late';
  // Expiry is by time from the run's open to the KO, never by another run: within the deadline if the early end is.
  if (early - row.opened_at > rules.maxRunMs) return 'expired';
  // The run was not paused before the earliest possible KO.
  if (row.paused_at != null && row.paused_at < early) return 'paused';
  // The damage-rate floor is cleared if the late end clears it.
  if (late - row.boss_opened_at < minMsFor(rules.bossHp, rules)) return 'too-fast';
  // Like with like: game time excludes pauses, so the boss window is taken net of the run's server-recorded pause (which also
  // holds pauses before the boss, so this never asks for more than the honest fight time). Beyond the cap it is skipped.
  const pausedEarly = pausedAtKo(row, early, rules), pausedLate = pausedAtKo(row, late, rules);
  if (pausedEarly < rules.maxPauseMs && b.time_s < rules.finaleS + Math.floor(Math.max(0, early - row.boss_opened_at - pausedEarly) / 1000) - Math.ceil(rules.skewMs / 1000)) return 'time';
  if (b.time_s > (late - row.opened_at - pausedLate) / 1000 + rules.skewMs / 1000) return 'time';
  return null;
}

async function defeat(db, account, b, now, rules) {
  if (!Object.hasOwn(REGION_FINAL_BOSSES, b.region) || b.dex !== REGION_FINAL_BOSSES[b.region] || !Number.isSafeInteger(b.time_s) || b.time_s < 0 ||
      !Number.isSafeInteger(b.koAfterP3Ms) || b.koAfterP3Ms < 0 || !Number.isSafeInteger(b.p3RttMs) || b.p3RttMs < 0) return json(400, { error: 'bad-body' });
  // A stored record answers every repeat with the same values (idempotent), whatever this request carries.
  const stored = await db.prepare('SELECT * FROM region_final_defeats WHERE run_id = ?').bind(b.runId).first();
  if (stored) return stored.account_id === account ? defeatReply(db, account, stored, true) : soft('no-run');
  // A delayed defeat is judged by its KO time (below), not by its arrival, so the arrival-time expiry fence is not applied here.
  const f = await fenced(db, account, b, now, rules, { expire: false }); if (f.error) return f.error;
  const row = f.row, phases = await phaseRows(db, row.run_id);
  const problem = defeatProblem(row, phases, b, now, rules);
  if (problem) return soft(problem);
  // Stored KO: the late end clipped to the deadline, so a record never shows a KO past the cutoff it was accepted under.
  const { early, late } = koIntervalOf(phases, b), koAt = Math.max(early, Math.min(late, row.opened_at + rules.maxRunMs));
  const nonce = crypto.randomUUID(), duration = koAt - row.opened_at - pausedAtKo(row, koAt, rules);
  // One batch: the clear (guarded on the exact boss-phase row it was decided on), the record (chained on the clear's nonce and
  // both server phase marks), then the mark (chained on the record's nonce). Every time column is computed from server rows.
  await db.batch([
    db.prepare(`UPDATE region_final_runs SET state = 'cleared', cleared_at = ?, duration_ms = ?, end_nonce = ?, ended_at = ?
      WHERE run_id = ? AND account_id = ? AND session_id = ? AND state = 'boss' AND paused_ms = ? AND (paused_at IS NULL OR paused_at >= ?)`)
      .bind(koAt, duration, nonce, now, row.run_id, account, row.session_id, row.paused_ms, koAt),
    db.prepare(`INSERT OR IGNORE INTO region_final_defeats(run_id, account_id, region, dex, boss_ms, phase2_ms, phase3_ms, ko_ms, duration_ms, time_s, evidence, nonce, created_at, config_version)
      SELECT c.run_id, c.account_id, c.region, ?, c.cleared_at - c.boss_opened_at, p2.at - c.boss_opened_at, p3.at - c.boss_opened_at,
        c.cleared_at - c.boss_opened_at, c.duration_ms, ?, 'server-timed', ?, ?, ?
      FROM region_final_runs c
      JOIN region_final_phases p2 ON p2.run_id = c.run_id AND p2.phase = 2 AND p2.account_id = c.account_id
      JOIN region_final_phases p3 ON p3.run_id = c.run_id AND p3.phase = 3 AND p3.account_id = c.account_id
      WHERE c.end_nonce = ? AND c.state = 'cleared' AND c.region = ?`)
      .bind(b.dex, b.time_s, nonce, now, rules.configVersion, nonce, b.region),
    db.prepare(`INSERT OR IGNORE INTO region_final_marks(account_id, region, run_id, created_at)
      SELECT account_id, region, run_id, created_at FROM region_final_defeats WHERE nonce = ?`).bind(nonce)
  ]);
  const d = await db.prepare('SELECT * FROM region_final_defeats WHERE run_id = ?').bind(b.runId).first();
  if (!d || d.account_id !== account) return soft('busy');
  return defeatReply(db, account, d, d.nonce !== nonce);
}

/* POST /api/region-final/{open|pause|resume|boss|phase|defeat|end}, GET /api/region-final/marks. */
export async function handleRegionFinal(request, env, { now = Date.now(), cfg: given = null, rules = REGION_FINAL_CONFIG } = {}) {
  if (!regionFinalEnabled(env)) return json(503, { error: 'disabled' });
  try {
    const op = new URL(request.url).pathname.replace(/^\/api\/region-final\/?/, '').replace(/\/$/, '');
    if (op !== 'marks' && !Object.hasOwn(KEYS, op)) return json(404, { error: 'op' });
    if (request.method !== (op === 'marks' ? 'GET' : 'POST')) return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, given); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    if (!await regionFinalInstalled(db)) return json(503, { error: 'not-installed' });
    if (op === 'marks') return json(200, { ok: true, marks: await marks(db, account) });
    if (!await playerRow(db, account)) return json(409, { error: 'no-nick' });
    const b = await readBody(request, 2048);
    if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).some(k => !KEYS[op].includes(k)) ||
        typeof b.sessionId !== 'string' || !SESSION.test(b.sessionId) || (op !== 'open' && (typeof b.runId !== 'string' || !RUN_ID.test(b.runId)))) return json(400, { error: 'bad-body' });
    if (op === 'open') return await open(db, account, b, now, rules);
    if (op === 'pause' || op === 'resume') return await pause(db, account, b, now, rules, op === 'resume');
    if (op === 'boss') return await bossOpen(db, account, b, now, rules);
    if (op === 'phase') return await phase(db, account, b, now, rules);
    if (op === 'end') return await end(db, account, b, now, rules);
    return await defeat(db, account, b, now, rules);
  } catch (e) { return dbError(e); }
}
