/* Duel v1 result rules (DUEL-READINESS §4.4/§4.5, DRAFT-TZ-DUEL-V1 §2). Pure functions only: the Durable Object stores
   the accepted snapshots and calls resolveMatch after every snapshot, state read and alarm.

   Decisions implemented here:
   - survival first: the player who stayed alive longer wins; a player who reached the Sentence (+5 min, 35:00 game
     time) alive beats anyone who fell before it;
   - a tie in survival time goes to points (§ duelPoints in server/duel-config.js), equal points are a draw;
   - 30 s of silence is an exit; two players silent in the same window are a draw (decision 5);
   - a real-time ceiling closes a match that never settles (a paused tab, a stuck page).
   The match is never void here: the outage rule of design v4 needs a server-failure detector that the beta-0 stand
   cannot exercise honestly; it is listed as a known gap in the report instead of being faked. */
import { DUEL, duelPoints } from './duel-config.js';

export const SETTLE_S = DUEL.settleAtS;
export const RETURN_MS = DUEL.returnSeconds * 1000;
export const HARD_MS = DUEL.hardLimitMs;

/* Where one side stands at `now`. recvAt is the server time of the last accepted snapshot, never the client clock.
   match.deaths[side] is the game time of the FIRST accepted alive:false snapshot; it never moves afterwards, so a later
   dead snapshot with a larger time cannot improve the exit time (audit DS21-1). */
export function sideState(match, side, now) {
  const snap = match.snaps?.[side] || null;
  if (!snap) {
    const waited = now - (match.startAt || now);
    return { state: waited > RETURN_MS ? 'out' : 'playing', endT: 0, recvAt: match.startAt || now, snap: null };
  }
  if (snap.alive === false) {
    const frozen = match.deaths?.[side];
    return { state: 'dead', endT: Number.isFinite(frozen) ? frozen : snap.time, recvAt: snap.recvAt, snap };
  }
  if (snap.time >= SETTLE_S) return { state: 'done', endT: SETTLE_S, recvAt: snap.recvAt, snap };
  if (now - snap.recvAt > RETURN_MS) return { state: 'out', endT: snap.time, recvAt: snap.recvAt, snap };
  return { state: 'playing', endT: snap.time, recvAt: snap.recvAt, snap };
}

function pointsOf(match, side) {
  const snap = match.snaps?.[side];
  return snap ? duelPoints(snap) : 0;
}

function outcome(match, winner, reason) {
  const a = match.snaps?.a || null, b = match.snaps?.b || null;
  const endT = side => {
    const frozen = match.deaths?.[side];
    return Number.isFinite(frozen) ? frozen : (match.snaps?.[side]?.time || 0);
  };
  return {
    winner, reason,
    aEndT: endT('a'), bEndT: endT('b'),
    aPoints: pointsOf(match, 'a'), bPoints: pointsOf(match, 'b'),
    flags: { a: [...(match.flags?.a || [])], b: [...(match.flags?.b || [])] }
  };
}

function bySurvivalOrPoints(match, a, b, now) {
  if (a.endT > b.endT) return outcome(match, 'a', 'survived');
  if (b.endT > a.endT) return outcome(match, 'b', 'survived');
  const pa = pointsOf(match, 'a'), pb = pointsOf(match, 'b');
  if (pa > pb) return outcome(match, 'a', 'points');
  if (pb > pa) return outcome(match, 'b', 'points');
  return outcome(match, 'draw', 'draw');
}

/* Returns null while the match is still open, otherwise the final result. */
export function resolveMatch(match, now) {
  if (match.result) return match.result;
  const a = sideState(match, 'a', now), b = sideState(match, 'b', now);
  const deadline = now >= (match.startAt || 0) + HARD_MS;

  if (deadline) {
    // The real-time ceiling: whoever has not settled is out at the game time of the last accepted snapshot, exactly
    // like an exit, and the ordinary rules pick the winner. The state is 'ended' rather than 'out' so a late snapshot
    // is not mistaken for the "both silent in one window" draw.
    const ae = a.state === 'playing' ? 'ended' : a.state, be = b.state === 'playing' ? 'ended' : b.state;
    const as = { ...a, state: ae }, bs = { ...b, state: be };
    return settle(match, as, bs, now, 'deadline');
  }

  if (a.state === 'playing' && b.state === 'playing') return null;

  if (a.state === 'playing' || b.state === 'playing') {
    const liveSide = a.state === 'playing' ? 'a' : 'b';
    const other = liveSide === 'a' ? b : a;
    const live = liveSide === 'a' ? a : b;
    if (other.state === 'done') return null;                       // wait for the live side to reach the Sentence or fall
    // A dead or exited opponent is beaten as soon as the live side's own game time passes the moment of that exit.
    if (live.snap && live.snap.alive && live.snap.time > other.endT) return outcome(match, liveSide, 'survived');
    return null;
  }

  return settle(match, a, b, now, null);
}

function settle(match, a, b, now, forcedReason) {
  const final = r => { if (forcedReason) r.reason = forcedReason; return r; };
  // Two players silent inside the same 30 s window: the server cannot tell whose side failed (decision 5, draw).
  if (a.state === 'out' && b.state === 'out' && Math.abs(a.recvAt - b.recvAt) <= RETURN_MS) {
    return final(outcome(match, 'draw', 'disconnect'));
  }
  if (a.state === 'done' && b.state === 'done') {
    const pa = pointsOf(match, 'a'), pb = pointsOf(match, 'b');
    if (pa > pb) return final(outcome(match, 'a', 'points'));
    if (pb > pa) return final(outcome(match, 'b', 'points'));
    return final(outcome(match, 'draw', 'draw'));
  }
  if (a.state === 'done' && b.state !== 'done') return final(outcome(match, 'a', 'survived'));
  if (b.state === 'done' && a.state !== 'done') return final(outcome(match, 'b', 'survived'));
  return final(bySurvivalOrPoints(match, a, b, now));
}

/* The client-facing phase: found (before start), live, sentence (past 30:00 for a player still alive), over. */
export function phaseOf(match, side, now) {
  if (match.result) return 'over';
  const snap = match.snaps?.[side];
  if (!match.startAt || now < match.startAt) return 'found';
  if (snap && snap.alive && snap.time >= SETTLE_S) return 'sentence';
  return 'live';
}
