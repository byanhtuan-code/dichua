// Clans V2: the one place that says which clan rules this build applies, so the "How clans work" text can only describe them.
// Clan points per run (spec §0.3 PROPOSAL): weights are present but DISABLED until the owner says yes (`approved`), and a source
// also needs a server-recorded, bounded field (`recorded`). Until block 4 switches the board to per-run points, the board scores
// one point per frozen-roster member per day (`mode:'days'`). Block 4: the served mode comes from the database (pt-clans.js,
// pointsSource): per-run points once migration 0032 is applied; before it the rules answer approved:false (no points).
import { CLAN_FOUNDING, CLAN_CAPACITY_V2, expansionConfigV2 } from './pt-clans-founding.js';

export const CLAN_POINTS = Object.freeze({
  version: 2, approved: true, mode: 'runs', // owner 17.11: §0.3 table accepted (1 per knockout, cap 60,000)
  proposal: Object.freeze({ knockout: 1, guardian: 100, alpha: 20, legendary: 200, win: 1000, cap: 60000, difficulty: 1 }),
  // Server-recorded with a bound today: solo runs.kills after the plausibility gate. Guardians are client JSON; alphas,
  // legendaries and wins are not recorded at all (spec §0.1/§0.3).
  recorded: Object.freeze({ knockout: true, guardian: false, alpha: false, legendary: false, win: false })
});
export const POINT_SOURCES = Object.freeze(['knockout', 'guardian', 'alpha', 'legendary', 'win']);
export function effectiveWeights(cfg = CLAN_POINTS) {
  const on = cfg.approved === true;
  return Object.fromEntries(POINT_SOURCES.map(k => [k, on && cfg.recorded[k] === true ? cfg.proposal[k] : 0]));
}

// Public, read-only rules summary for the client. Every number comes from server config.
export function clanRules({ cap2 = false, v1 = null, membersV2 = false, founding = false, points = CLAN_POINTS, foundingCfg = CLAN_FOUNDING, capacityCfg = CLAN_CAPACITY_V2 } = {}) {
  const weights = effectiveWeights(points);
  const bank = cap2 ? expansionConfigV2(capacityCfg) : null;
  return {
    points: { mode: points.mode, weights, cap: points.approved ? points.proposal.cap : 0 },
    founding: founding ? { cost: foundingCfg.dustCost, days: foundingCfg.distinctDays, wins: foundingCfg.winsEnforced && foundingCfg.winsSource ? foundingCfg.wins : 0 } : null,
    // v1 (before migration 0034): `v1` is the live expansion config (null while CLANS_EXPANSION_ENABLED is off).
    seats: cap2 ? { initial: capacityCfg.initialCapacity, step: bank ? capacityCfg.capacityStep : 0, max: bank ? capacityCfg.maxCapacity : 0 }
      : v1 ? { initial: v1.initialCapacity, step: v1.capacityStep, max: v1.maxCapacity } : null,
    handoverDays: membersV2 ? 7 : 0,
    missions: false, level: false
  };
}
