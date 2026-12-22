// 1.46 run-clear proof bounds (reports/SPEC-RUN-CLEAR-PROOF-20261118.md §3). DRAFT: every number here is a placeholder until the
// owner's playtest clears set the floors (spec Q4). They are anti-cheat bounds, not rewards: no currency or item depends on them.
// The final boss opens at 30:00 of run time (js/systems/judgment.js:3), so the floors sit just under that.
import { envStr } from './env.js';

export const runClearEnabled = env => envStr(env, 'RUN_CLEAR_PROOF_ENABLED').toLowerCase() === 'true';

export const RUN_CLEAR_CONFIG = Object.freeze({
  configVersion: 1,
  minToBossMs: 29 * 60 * 1000,      // DRAFT: open -> boss-open, net of pauses
  minBossMs: 20 * 1000,             // DRAFT: boss-open -> clear
  minClearMs: 29 * 60 * 1000 + 20 * 1000,     // DRAFT: open -> clear, net of pauses (normal)
  minClearMsHard: 29 * 60 * 1000 + 30 * 1000, // DRAFT: open -> clear, net of pauses (hard); never below minClearMs
  maxRunMs: 3 * 3600 * 1000,        // DRAFT: wall time from open; a live run older than this is expired
  maxPauseMs: 30 * 60 * 1000,       // DRAFT: total pause that is subtracted; more pause is not subtracted
  skewS: 30                         // DRAFT: client time_s may exceed the server duration by this much
});
