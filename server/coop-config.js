import { parseAccountList, accountListMode, accountListAllowed } from './account-access.js';
export { ALLOWLIST_MAX, ALLOWLIST_MAX_LENGTH } from './account-access.js';
// Versioned starting assumptions from the owner-approved v1 scope; not playtest acceptance.
export const COOP_CONFIG = Object.freeze({
  version: 'coop-v1-20261024-1', assumption: true, mode: 'normal',
  regions: Object.freeze(['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea']),
  difficulties: Object.freeze(['normal']),
  balance: Object.freeze({
    enemyHpPerExtraPlayer: 0, spawnRatePerExtraPlayer: 0.75, enemyCapPerExtraPlayer: 10,
    xpDivisorPerExtraPlayer: 0.25, groupBossHp: 1.5, groupRiftLegendHp: 1.3,
    groupJudgmentHp: 1.5, wildLegendHpPerExtraPlayer: 0.15,
    isolatedDistance: 500, isolatedIncomingDamage: Object.freeze({ 2: 1.1, 3: 1.2, 4: 1.4 }),
    healerMaxTargets: 5, healerExcludeBosses: true, healerExcludeShielded: true,
    relocateUnseenAfterSeconds: 6
  }),
  lifecycle: Object.freeze({ lossGraceSeconds: 45, rewardCheckpointSeconds: 120, afkSeconds: 300 })
});

/* 1.45 security F8 (reports/SPEC-COOP-F8-CLIENT-145-20261117.md): the anti-cheat damage ceiling D per started active second of
   one member, a deployment value (COOP_DAMAGE_PER_ACTIVE_S, measured on a stand: p99.9 peak x 2). Absent or invalid -> null,
   and nothing changes. Sent to the client in /api/coop/config so posted rows are capped with the server's own formula. */
export const DAMAGE_PER_ACTIVE_S_MAX = 1e12;
export function damagePerActiveS(env) {
  const raw = env && env.COOP_DAMAGE_PER_ACTIVE_S;
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,12}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n <= DAMAGE_PER_ACTIVE_S_MAX ? n : null;
}

export function validRunSettings({ mode = 'normal', region = 'kanto', difficulty = 'normal' } = {}) {
  return mode === COOP_CONFIG.mode && COOP_CONFIG.regions.includes(region) && COOP_CONFIG.difficulties.includes(difficulty);
}

// ---------- beta-0 access list (owner-supplied environment variable, no migration) ----------
// Keep the existing off/list/closed contract and linked-account matching.
export const parseAllowlist = parseAccountList;
export function betaMode(env = {}) { return accountListMode(env?.COOP_BETA_ALLOWLIST, 'off'); }
// Co-op out of beta (owner order 17.11): COOP_PUBLIC='true' admits every signed-in account and ignores the list.
// Only the exact string 'true' opens it; absent or any other value keeps the list rules above unchanged.
export function coopPublic(env = {}) { return env?.COOP_PUBLIC === 'true'; }
export function betaAllowed(env, uid, aliases = []) {
  if (coopPublic(env)) return typeof uid === 'string' && uid.length > 0;
  return accountListAllowed(env?.COOP_BETA_ALLOWLIST, uid, aliases, 'off');
}
