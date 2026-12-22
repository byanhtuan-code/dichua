import { parseAccountList, accountListMode, accountListAllowed } from './account-access.js';
/* Duel v1 constants and the flag/access gate. The points and rating numbers are the owner-approved values of 31.10
   (TASK DS-21): the formula and the place points are fixed, not assumptions. The timings remain starting values for the
   owner's playtest; the decisions of DUEL-READINESS §4 (30 s window, HP bar and level, survival first, seasonal reset,
   no rewards in beta-0) are unchanged. The module is imported by the Pages handler and by the DuelHall Durable Object, so
   it must stay free of Node APIs. */

export const DUEL = Object.freeze({
  rules: 1,                       // rules version; a client with another value is refused like an old co-op build
  build: 'duel-v1',               // protocol/build label; DUEL_BUILD may override it in the environment
  mode: 'normal',                 // the only queue in v1: equal conditions, starter partners, no Lab and no upgrades
  snapshotSeconds: 10,            // ASSUMPTION (DUEL-READINESS §4.2): one snapshot every 10 s, a tuning knob
  returnSeconds: 30,              // decision 5: a player who is silent for 30 s is out
  startDelayMs: 10000,            // both pages start their run on this server-side start time
  sentenceAtS: 30 * 60,           // G.Judgment starts at 30:00 of game time
  settleAtS: 35 * 60,             // decision 4: after the +5 min of the Sentence the match is settled by points
  hardLimitMs: 50 * 60 * 1000,    // ASSUMPTION: real-time ceiling, a match cannot hang forever
  findTtlMs: 30000,               // D6 of matchmaking v1: a search ticket lives 30 s without a heartbeat
  inviteTtlMs: 10 * 60 * 1000,    // a room code is valid for ten minutes
  inviteHostTtlMs: 3 * 60 * 1000, // an invite host may leave the page this long (a phone sending the code from a messenger)
  invitePresentMs: 6000,          // an invite pair is made only with both pages polled this recently (3 polls of 2 s)
  findPollMs: 2000,
  // Owner-approved 31.10 (DS-21): points = 100*level + 25*balls + 150*rifts + 300*bosses + 5*kills + 2*seconds.
  points: Object.freeze({ level: 100, balls: 25, rifts: 150, bosses: 300, kills: 5, seconds: 2 }),
  // Owner-approved 31.10 (DS-21): win +25, draw +10; owner decision 01.11 (D-1): a loss takes 5 points away. A season is
  // a calendar month and starts at 1000; no Elo, no opponent-rating term and no floor were added.
  rating: Object.freeze({ start: 1000, win: 25, draw: 10, loss: -5 }),
  // Same starter pool as the Daily challenge (server/pt-daily.js DAILY_PARTNERS; a test keeps the lists equal).
  partners: Object.freeze([1, 4, 7, 152, 155, 158, 252, 255, 258, 387, 390, 393, 495, 498, 501, 650, 653, 656, 722, 725,
    728, 810, 813, 816, 906, 909, 912, 54, 79]),
  // Only open regions: a duel seed is reset in one of them on both clients.
  regions: Object.freeze(['kanto', 'johto', 'hoenn', 'sinnoh', 'unova'])
});

/* Points of one accepted snapshot (the formula proposed in the report). Time is included as a knob because the two
   players can reach the Sentence at different real moments; at 35:00 both have the same game time, so it only breaks
   ties between a run that ended early and a survivor. Counters are the server's own accepted values, never the client's
   score field. */
export function duelPoints(snapshot) {
  const p = DUEL.points;
  if (!snapshot) return 0;
  return snapshot.level * p.level + snapshot.balls * p.balls + snapshot.rifts * p.rifts +
    snapshot.bosses * p.bosses + snapshot.kills * p.kills + Math.floor(snapshot.time) * p.seconds;
}

export function samePartner(dex) { return DUEL.partners.includes(dex); }

// ---------- flag and access list ----------
/* Fail-closed access list, kept separate so the duel flag never depends on a co-op variable. The beta is list-only by
   the owner's decision of 31.10: an absent DUEL_ALLOWLIST closes the mode exactly like an empty or unusable one (nobody
   is admitted). The enablement checklist states this before DUEL_ENABLED is turned on. */
export const parseDuelAllowlist = parseAccountList;
export function duelMode(env = {}) { return accountListMode(env?.DUEL_ALLOWLIST); }
export function duelAllowed(env, uid, aliases = []) {
  return accountListAllowed(env?.DUEL_ALLOWLIST, uid, aliases);
}

export function duelEnabled(env) {
  return env?.DUEL_ENABLED === 'true' && !!env.DUEL_HALLS;
}

export function buildOf(env) { return env?.DUEL_BUILD || DUEL.build; }
