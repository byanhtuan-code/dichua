/* Snapshot validation for Duel v1 (DUEL-READINESS §4 and DRAFT-TZ-DUEL-V1 §2). The client simulates the run, so the
   server can only check that a snapshot is plausible: it cannot replay the world. A snapshot is split in two verdicts:
   - hard reasons refuse it with 400 (shape, the sequence, the clock running backwards, HP above its maximum, a level or a
     counter outside its range, and a snapshot from a player whose own earlier snapshot already said alive:false);
   - soft flags accept it but mark the match suspect for that player (game time ahead of real time, a jump faster than
     real time, more kills/balls/rifts/bosses than the measured pace allows).
   The ceilings come from server/plausible.js, the same ones ordinary runs use; the ball/rift/boss paces are ASSUMPTIONs
   for the owner's playtest and were not measured on the duel balance yet. A suspect player is not rated (server
   duel-store); the player is never told which check failed. */
import { killCeiling, levelCeiling, MAX_TIME_S } from './plausible.js';
import { DUEL } from './duel-config.js';

export const SNAPSHOT_FIELDS = Object.freeze(['matchId', 'seq', 'at', 'time', 'level', 'hp', 'hpMax', 'kills', 'bosses',
  'coins', 'balls', 'rifts', 'riftsWon', 'alive', 'visible', 'score']);

const int = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const MOVE_SLACK_S = 5;      // a snapshot may arrive up to 5 s late without looking like a fast-forward
const CLOCK_SLACK_S = 30;    // the Daily challenge uses the same grace for game time against real time
// ASSUMPTION ceilings, deliberately loose: they only raise a suspicion, they never refuse an honest run.
const ballsCeiling = t => 3 + Math.ceil(t / 60 * 3);
const riftsCeiling = t => 1 + Math.floor(t / 300);
const bossesCeiling = t => 2 + Math.ceil(t / 120);

/* previous: the last accepted snapshot of this player ({seq,time,...}) or null; elapsedMs: server time since startAt. */
export function validateSnapshot(input, { previous = null, elapsedMs = 0, nowMs = null } = {}) {
  const reasons = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reasons: ['shape'], flags: [], value: null };
  const keys = Object.keys(input);
  if (keys.some(k => !SNAPSHOT_FIELDS.includes(k))) return { ok: false, reasons: ['shape'], flags: [], value: null };
  for (const k of ['matchId', 'seq', 'at', 'time', 'level', 'hp', 'hpMax', 'kills', 'bosses', 'coins', 'balls', 'rifts', 'riftsWon', 'alive', 'visible'])
    if (!(k in input)) return { ok: false, reasons: ['shape'], flags: [], value: null };
  if (typeof input.matchId !== 'string' || !/^[a-f0-9]{32}$/.test(input.matchId)) reasons.push('match');
  if (!int(input.seq, 1, 1_000_000)) reasons.push('seq');
  if (!int(input.at, 0, Number.MAX_SAFE_INTEGER)) reasons.push('at');
  if (!int(input.time, 0, MAX_TIME_S)) reasons.push('time');
  if (!int(input.level, 1, 200)) reasons.push('level-range');
  if (!int(input.hp, 0, 100_000) || !int(input.hpMax, 1, 100_000) || input.hp > input.hpMax) reasons.push('hp');
  for (const k of ['kills', 'bosses', 'coins', 'balls', 'rifts', 'riftsWon'])
    if (!int(input[k], 0, 10_000_000)) reasons.push('counter');
  if (typeof input.alive !== 'boolean' || typeof input.visible !== 'boolean') reasons.push('alive');
  if (input.score !== undefined && !int(input.score, 0, Number.MAX_SAFE_INTEGER)) reasons.push('score');
  if (reasons.length) return { ok: false, reasons, flags: [], value: null };

  if (previous) {
    // A player who once reported alive:false is out for good: the first death time is final, so a later dead snapshot
    // with a larger game time may not move the exit moment (audit DS21-1), and the side can never come back to life
    // (DS18-1). Repeating the same final state is accepted; the object ignores every post-death snapshot.
    if (previous.alive === false && input.alive !== false) reasons.push('alive-back');
    if (previous.alive === false && input.alive === false && input.time > previous.time) reasons.push('death-shift');
    if (input.seq <= previous.seq) reasons.push('seq');
    if (input.time < previous.time) reasons.push('time-back');
    for (const k of ['kills', 'bosses', 'coins', 'balls', 'rifts', 'riftsWon'])
      if (input[k] < previous[k]) reasons.push('counter-back');
    if (input.level < previous.level) reasons.push('level-back');
    if (reasons.length) return { ok: false, reasons, flags: [], value: null };
  }

  const flags = [];
  const realS = Math.max(0, elapsedMs / 1000);
  if (input.time > realS + CLOCK_SLACK_S) flags.push('clock');
  // The jump flag is measured on the server clock: a client-supplied 'at' can be inflated to hide a fast-forward, which is
  // exactly what the audit probe did (DS18-6). older snapshots without recvAt (unit fixtures) keep the client interval.
  if (previous) {
    const interval = nowMs != null && Number.isFinite(previous.recvAt)
      ? (nowMs - previous.recvAt) / 1000
      : (input.at - previous.at) / 1000;
    if (input.time - previous.time > Math.max(0, interval) + MOVE_SLACK_S) flags.push('jump');
  }
  if (input.kills > killCeiling(input.time)) flags.push('kill-rate');
  if (input.level > levelCeiling(input.kills)) flags.push('level');
  if (input.balls > ballsCeiling(input.time)) flags.push('balls');
  if (input.rifts > riftsCeiling(input.time)) flags.push('rifts');
  if (input.bosses > bossesCeiling(input.time)) flags.push('bosses');

  return {
    ok: true, reasons: [], flags,
    value: {
      matchId: input.matchId, seq: input.seq, at: input.at, time: input.time, level: input.level,
      hp: input.hp, hpMax: input.hpMax, kills: input.kills, bosses: input.bosses, coins: input.coins,
      balls: input.balls, rifts: input.rifts, riftsWon: input.riftsWon, alive: input.alive, visible: input.visible,
      score: input.score === undefined ? null : input.score
    }
  };
}

/* The opponent window gets the survival facts and the coarse HP bar, never the exact position or counters that would let
   a player follow the other run (decision 3). */
export function publicSnapshot(snapshot) {
  if (!snapshot) return null;
  return { level: snapshot.level, hp: snapshot.hp, hpMax: snapshot.hpMax, time: snapshot.time, alive: snapshot.alive,
    at: snapshot.at, status: snapshot.alive ? 'alive' : 'down' };
}

export function snapshotIntervalMs() { return DUEL.snapshotSeconds * 1000; }
