/* Ranked co-op board rules (spec: reports/COOP-LEADERBOARD-TZ-144-20261116.md). The released co-op board records a HOST
   CLAIM: the server checks the room, the roster and the stat ceilings, but it cannot observe the play. This module adds the
   part of that contract the server can own without inventing a policy: the client payload becomes the replay key (INV-6),
   the server derives the team bound itself (INV-8), a row records the rules version it was accepted under (INV-11), and the
   server keeps its own liveness evidence per run so a later owner decision on INV-9 needs no new trust in the client.

   Everything here is behind COOP_BOARD_RANKED, OFF by default (TZ section 8.4): with the flag off the handler keeps the
   released path byte for byte, the beat route does not exist and the boards do not filter by status or rules version.

   OPEN-POLICY values (TZ section 9) are NOT decided here. Every number the owner has not decided is 0 (off) and marked
   TODO(owner) in COOP_LB_POLICY, the single place that has to change when the decision arrives. No score formula is added:
   the ordering stays exactly the released one, computed by the server from validated member rows and the server clock. */
import { codeHash } from '../workers/coop/common.js';
import { killCeiling } from './plausible.js';
import { COOP_CONFIG } from './coop-config.js';

/* The one flag of the ranked path. A string comparison like every other co-op flag, so an unset variable is OFF. */
export function coopBoardRanked(env) {
  return !!env && env.COOP_BOARD_RANKED === 'true';
}

/* The single configuration object of the ranked board. TODO(owner): the TZ marks the marked values OPEN-POLICY; until the
   owner answers section 9 they stay neutral (0 / off) and the ranked path behaves exactly like today's path plus INV-6,
   INV-8, INV-10, INV-11. Changing a value here is the whole product decision: no other file needs an edit. */
export const COOP_LB_POLICY = Object.freeze({
  // The rules version stored on every row and the version the boards rank (INV-11). Bump it when validation or ordering
  // changes; rows of another version stay stored but are not mixed into the board.
  rulesVersion: 'coop-board-v1-20261116',
  // TODO(owner, TZ 9.2 / F-7): minimum duration in ms for a RANKED row. 0 = no minimum, today's acceptance.
  minRankedMs: 0,
  // TODO(owner, TZ 9.2): minimum roster size that may rank. 0 = every legal roster (2..4).
  minParticipants: 0,
  // TODO(owner, TZ 9.2 / F-1): minimum activeMs per member for a ranked row. 0 = no activity requirement.
  minActiveMs: 0,
  // TODO(owner, TZ 9.3): tolerated gap in ms between the server's own liveness observations of a member. 0 = the
  // server-observed liveness requirement (INV-9) is NOT enforced; the evidence is still recorded and kept.
  livenessGapMs: 0,
  // TODO(owner, TZ 9.3): how many roster members the server must observe alive for a ranked row. 0 = none required.
  livenessMembers: 0,
  // TODO(owner, TZ 9.4 / F-2): 'partial' stores a host-loss or reload run as an unranked row (replay semantics keep
  // working), 'drop' refuses it. Both answers are the owner's; this one only decides which of the two is used.
  hostLossPolicy: 'partial',
  // INV-8 team bound (TZ section 4) on/off. The bound uses the existing killCeiling constants, so switching it on
  // invents no number; the owner may still tune it with TZ 9.5.
  teamKillCeiling: true,
  // Storage rate bound, not a policy number: beats closer than this to the previous one add no observation, so a client
  // cannot inflate the evidence table by calling the route in a loop.
  beatMinIntervalMs: 1000
});

/* The three columns 0031 adds to coop_runs plus the liveness table. Their presence is the readiness test of the ranked
   path: a deploy never writes D1 schema, and with 0031 missing the ranked routes answer 503 boards-not-ready like the
   released board does before 0023 (TZ section 8). */
export async function coopRankReady(db) {
  const tables = await db.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'
    AND name IN ('coop_runs', 'coop_run_liveness')`).first();
  const columns = await db.prepare(`SELECT COUNT(*) AS n FROM pragma_table_info('coop_runs')
    WHERE name IN ('payload_hash', 'status', 'rules_version')`).first();
  return Number(tables && tables.n) === 2 && Number(columns && columns.n) === 3;
}

/* INV-6 replay key: the payload the host sent for this run, hashed by the server. The in-memory finish id is not the key
   any more (F-3), so a host whose page reloaded between the write and the answer is recognised by what it sent, and a
   changed payload for a recorded run is a conflict instead of a second row.

   The hash is over the ACCEPTED fields only, in a fixed order, with the roster sorted by uid (review B: an equivalent
   payload reordered after a reload must not conflict). Anything the accepted record does not keep — extra properties,
   client keys, member order — is dropped before hashing, so it can neither fake a match nor a mismatch. It is never used
   as a score and never replaces validation. */
const HASH_STATS = ['damage', 'kos', 'revives', 'downs', 'activeMs', 'level', 'bestMove'];
export async function payloadHash(body, { v2 = false } = {}) {
  const roster = (Array.isArray(body.roster) ? body.roster : [])
    .filter(entry => entry && typeof entry === 'object')
    .map(entry => {
      const stats = entry.stats && typeof entry.stats === 'object' ? entry.stats : {};
      const move = stats.bestMove && typeof stats.bestMove === 'object'
        ? { id: stats.bestMove.id ?? null, damage: stats.bestMove.damage ?? null } : null;
      const fixed = Object.fromEntries(HASH_STATS.map(key => [key, key === 'bestMove' ? move : (stats[key] ?? null)]));
      return { uid: entry.uid ?? null, stats: fixed };
    })
    .sort((a, b) => String(a.uid).localeCompare(String(b.uid)));
  // The V2 result claim joins the replay key only when it is sent, so every earlier payload keeps its hash.
  const result = v2 && body.result !== undefined ? { result: body.result } : {};
  return codeHash(JSON.stringify({ room: body.room ?? null, runId: body.runId ?? null, elapsedMs: body.elapsedMs ?? null, roster, ...result }));
}

/* INV-8: the sum of the members' kos is bounded by the team kill budget of the longest member at this roster size. The
   per-member bound in validateStats uses the same budget, so a roster of cheaters could otherwise reach roster-size times
   it. The constants are the released ones; no number is invented here. */
export function teamKillTotal(rows) {
  return rows.reduce((n, row) => n + row.stats.kos, 0);
}
export function teamKillBudget(rows) {
  const longest = rows.reduce((n, row) => Math.max(n, row.stats.activeMs), 0);
  const spawnScale = 1 + COOP_CONFIG.balance.spawnRatePerExtraPlayer * (rows.length - 1);
  return Math.ceil(killCeiling(longest / 1000) * spawnScale);
}

/* The server's own liveness evidence of one run: one row per member, server-clock first/last observation. Nothing here
   comes from the client, so it is T2 evidence in the trust model of TZ section 3. */
export async function livenessObservations(db, runId) {
  try {
    return (await db.prepare('SELECT uid, first_at, last_at, beats FROM coop_run_liveness WHERE run_id = ?').bind(runId).all()).results || [];
  } catch (e) { return null; }   // a missing table is "no evidence", never a silent pass below
}

/* One observation of one member. The server clock decides the time; a repeat inside beatMinIntervalMs adds nothing. */
export async function recordLivenessBeat(db, { runId, uid, at, minIntervalMs }) {
  const gap = Number.isSafeInteger(minIntervalMs) && minIntervalMs > 0 ? minIntervalMs : 0;
  await db.prepare(`INSERT INTO coop_run_liveness(run_id,uid,first_at,last_at,beats) VALUES(?,?,?,?,1)
    ON CONFLICT(run_id,uid) DO UPDATE SET
      last_at = CASE WHEN excluded.last_at > last_at THEN excluded.last_at ELSE last_at END,
      beats = beats + CASE WHEN excluded.last_at - last_at >= ? THEN 1 ELSE 0 END`).bind(runId, uid, at, at, gap).run();
}

/* The liveness half of INV-9 (review B4). The stored evidence is one first_at/last_at/beats row per member: it says the
   member was seen at least twice, it does NOT say the run was observed continuously — a run with two beats at its ends
   would look "covered" although the middle was never seen. This revision therefore never credits a duration from that
   span. Two things stay separate:
   - how many members the server observed (checkable from the rows), and
   - whether the claimed time is COVERED (not measurable until interval/gap state exists, TODO(owner, TZ 9.3)).
   With the shipped policy (both owner values 0) nothing is required and the released behaviour stands. As soon as the
   owner asks for any liveness evidence, the coverage part is reported as `not-measured` and the run is stored
   `incomplete` instead of being ranked on an inference. */
export const LIVENESS_COVERAGE = 'not-measured';   // 'not-measured' | 'interval' (a future schema, owner decision)
export function livenessVerdict(observations, { policy, elapsedMs }) {
  const required = !!(policy && (policy.livenessMembers > 0 || policy.livenessGapMs > 0));
  const seen = (Array.isArray(observations) ? observations : []).filter(o => o &&
    Number.isSafeInteger(o.first_at) && Number.isSafeInteger(o.last_at) && o.last_at >= o.first_at);
  const observed = seen.length;
  if (!required) return { required: false, satisfied: true, coverage: 'not-required', observed, members: 0, creditedMs: elapsedMs };
  const members = Number.isSafeInteger(policy.livenessMembers) ? Math.max(0, policy.livenessMembers) : 0;
  // Participants observed alive is the only part the stored evidence can answer; coverage is explicitly not measured.
  return { required: true, satisfied: false, coverage: LIVENESS_COVERAGE, observed, members, creditedMs: 0 };
}

/* The whole ranking decision the server makes before it writes a row: the owner-policy gates of TZ section 9 and the
   liveness requirement, all evaluated on server data. `incomplete` means "we know the evidence cannot prove the claimed
   time" (review B4): such a run is always stored, never dropped, and never ranked, so the replay semantics keep working and
   the boards stay honest. `partial` keeps the host-loss meaning of the owner's policy (TZ 9.4); the team bound is a
   refusal, because it is a claim no legal play produces. */
export function rankVerdict({ rows, elapsedMs, observations, policy = COOP_LB_POLICY }) {
  const reasons = [];
  if (policy.minRankedMs > 0 && elapsedMs < policy.minRankedMs) reasons.push('short');
  if (policy.minParticipants > 0 && rows.length < policy.minParticipants) reasons.push('participants');
  if (policy.minActiveMs > 0 && rows.some(r => r.stats.activeMs < policy.minActiveMs)) reasons.push('activity');
  const live = livenessVerdict(observations, { policy, elapsedMs });
  if (live.required && !live.satisfied) reasons.push('liveness-coverage');
  const kills = teamKillTotal(rows);
  if (policy.teamKillCeiling && kills > teamKillBudget(rows)) reasons.push('team-kills');
  const incomplete = reasons.includes('liveness-coverage');
  return { ranked: reasons.length === 0, incomplete, reasons, kills, observed: live.observed, coverage: live.coverage,
    creditedMs: live.creditedMs };
}
