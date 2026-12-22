import { envStr } from './env.js';

// T036 Endless mode board bounds (ops/specs/SPEC-ENDLESS-145-20261117.md, owner «ок» 24.11) with scoring v2
// (ops/specs/SPEC-ENDLESS-SCORING-V2-T036-DRAFT-20261125.md, owner «все три да» 25.11).
// DRAFT: every number here is a placeholder for the first playtest (owner's knobs, one at a time). They are anti-cheat bounds
// and board limits. Reward-enabled attempts must pass these same checks before settlement.
export const ENDLESS_CONFIG = Object.freeze({
  configVersion: 3,                                  // scoring v2.1: a ranked attempt has no pause
  waveMs: 60 * 1000,            // DRAFT: one wave is 60 s of game time (spec Q2); game time never runs faster than wall time
  hbMs: 10 * 1000,              // DRAFT: heartbeat interval
  maxGapMs: 30 * 1000,          // DRAFT: a longer gap between beats leaves the attempt playable but unranked (owner Q1); a
                                //   summary within this long of the last beat is a live end
  maxGapTotalMs: 120 * 1000,    // DRAFT: total of the gap parts over hbMs before the attempt is unranked
  skewMs: 3 * 1000,             // DRAFT: request latency allowed against the timeline
  maxRunMs: 3 * 3600 * 1000,    // DRAFT: wall time from open; a live attempt older than this is expired
  submitGraceMs: 10 * 60 * 1000, // DRAFT: a summary is accepted up to this long after the last beat (owner Q2: next page load)
  maxSummaryBytes: 32 * 1024,   // DRAFT: request body bound (the end summary carries every wave)
  maxWave: 10000,               // DRAFT: format bound for a wave number
  boardSize: 50                 // DRAFT: rows on the public best-wave board
});

// Absent = OFF; only the exact text 'true' (any case, trimmed) turns the routes and the public config bit on.
export const endlessRewardsEnabled = env => envStr(env, 'ENDLESS_REWARDS_ENABLED').toLowerCase() === 'true';
export const endlessEnabled = env => envStr(env, 'ENDLESS_145_ENABLED').toLowerCase() === 'true';
