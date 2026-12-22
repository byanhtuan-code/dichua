import { killCeiling, levelCeiling, MAX_TIME_S } from '../plausible.js';
import { COOP_CONFIG, damagePerActiveS } from '../coop-config.js';

const fields = ['damage', 'kos', 'revives', 'downs', 'activeMs', 'level', 'bestMove'];
const integer = n => Number.isSafeInteger(n) && n >= 0;
const amount = n => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;

// Pure validation/projection; the board emits F8 telemetry only after a successful run commit.
export function validateStats(input, { elapsedMs, rosterSize, previous = null, env = {} }) {
  const reasons = [];
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== fields.length || fields.some(k => !(k in input))) return { ok: false, reasons: ['shape'] };
  if (!amount(input.damage)) reasons.push('damage');
  for (const name of ['kos', 'revives', 'downs', 'activeMs', 'level']) if (!integer(input[name])) reasons.push(name);
  const move = input.bestMove;
  if (!(move === null || (move && Object.keys(move).length === 2 && typeof move.id === 'string' &&
      /^[a-zA-Z0-9_-]{1,64}$/.test(move.id) && amount(move.damage) && move.damage <= input.damage))) reasons.push('best-move');
  if (!integer(elapsedMs) || ![2, 3, 4].includes(rosterSize)) reasons.push('context');
  if (reasons.length) return { ok: false, reasons };
  if (input.activeMs > elapsedMs || input.activeMs > MAX_TIME_S * 1000) reasons.push('time');
  if (input.level < 1) reasons.push('level');
  const spawnScale = 1 + COOP_CONFIG.balance.spawnRatePerExtraPlayer * (rosterSize - 1);
  const teamKillBudget = Math.ceil(killCeiling(input.activeMs / 1000) * spawnScale);
  if (input.kos > teamKillBudget) reasons.push('kill-rate');
  // XP is shared; a participant's own KO count cannot bound their legitimate level.
  if (input.level > levelCeiling(teamKillBudget)) reasons.push('level');
  // Approved revive3s with up to3x acceleration cannot complete more than one per active second.
  if (input.revives > Math.floor(input.activeMs / 1000)) reasons.push('revive-duration');
  if (previous) for (const name of fields.filter(k => !['bestMove', 'level'].includes(k))) {
    if (input[name] < previous[name]) reasons.push('regression-' + name);
  }
  // F8 is OFF without a valid shared config value. Never invent a damage ceiling for old deployments.
  const limit = damagePerActiveS(env);
  const budget = limit === null ? null : Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, Math.ceil(input.activeMs / 1000)) * limit);
  const damage = budget === null ? input.damage : Math.min(input.damage, budget);
  return { ok: reasons.length === 0, reasons, value: reasons.length ? null : {
    damage, kos: input.kos, revives: input.revives, downs: input.downs,
    activeMs: input.activeMs, level: input.level, bestMove: move ? { id: move.id, damage: Math.min(move.damage, damage) } : null
  } };
}

// Caller supplies only rows already accepted by T7; never use this projection as an acceptance check.
export function groupStats(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 4 || new Set(rows.map(r => r.uid)).size !== rows.length) throw Error('stats-roster');
  const damage = rows.reduce((sum, row) => sum + row.stats.damage, 0);
  if (!Number.isFinite(damage) || damage > Number.MAX_SAFE_INTEGER) throw Error('stats-overflow');
  const players = rows.map(({ uid, name = null, stats }) => ({ id: uid, name, ...stats,
    damageShare: damage ? stats.damage / damage : 0,
    dps: stats.activeMs ? stats.damage / (stats.activeMs / 1000) : 0 }));
  return { players, totals: { damage, kos: rows.reduce((n, r) => n + r.stats.kos, 0),
    revives: rows.reduce((n, r) => n + r.stats.revives, 0), downs: rows.reduce((n, r) => n + r.stats.downs, 0),
    activeMs: rows.reduce((n, r) => n + r.stats.activeMs, 0) } };
}
