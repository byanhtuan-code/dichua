import { seasonsActive } from './seasons-sql.js';
// DRAFT knobs. No dates are enabled by default; changing a published season requires a new id.
export const PASS_LEVEL_XP = 100;
export const PASS_RUN_XP = 100;
export const PASS_DAILY_XP_CAP = 200;
export const PASS_LEVELS = 28;
export const PASS_REWARDS = Object.freeze(Array.from({ length: PASS_LEVELS }, (_, i) => {
  const level = i + 1;
  return Object.freeze({ dust: 25 * level, t1: Math.ceil(level / 4),
    ...(level % 7 === 0 ? { egg: level >= 21 ? 'rare' : 'common' } : {}),
    ...(level === 14 ? { mon: { dex: 7, shiny: false }, frame: 'type-water' } : {}),
    ...(level >= 27 ? { stone: 1 } : {}),
    ...(level === 28 ? { mon: { dex: 7, shiny: true }, avatar: 7, t10: 1 } : {}) });
}));

export function passWindow(env, requested = null) {
  if (env.SEASON_PASS_ENABLED !== 'true') return null;
  const prefix = requested && requested !== env.SEASON_PASS_ID ? 'SEASON_PASS_PREVIOUS_' : 'SEASON_PASS_';
  const id = env[prefix + 'ID'];
  const parse = text => typeof text === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(text) ? Date.parse(text) : NaN;
  const start = parse(env[prefix + 'START']), end = parse(env[prefix + 'END']);
  if (requested && requested !== id) return null;
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id || '') || !Number.isFinite(start) || !Number.isFinite(end) ||
      end <= start || end - start < 21 * 86400000 || end - start > 28 * 86400000) return null;
  return { id, start, end, claimUntil: end + 7 * 86400000 };
}

/* T041 spec S5 (owner Q2: the pass is the same season): while SEASONS_ENABLED is on and migration 0056 is present, the pass
   window IS the registry season (id 's<N>', 28 days, claims for 7 more days) and SEASON_PASS_ID/START/END are not read.
   With seasons off this is exactly passWindow(env, requested). requested = an earlier season id for its claim window. */
export async function seasonPassWindow(db, env, now, requested = null) {
  if (env.SEASON_PASS_ENABLED !== 'true') return null;
  if (!await seasonsActive(env, db)) return passWindow(env, requested);
  const row = requested
    ? await db.prepare('SELECT * FROM seasons WHERE id = ? AND starts_at <= ?').bind(String(requested), now).first()
    : await db.prepare('SELECT * FROM seasons WHERE starts_at <= ? ORDER BY starts_at DESC LIMIT 1').bind(now).first();
  if (!row) return null;
  return { id: row.id, start: row.starts_at, end: row.ends_at, claimUntil: row.ends_at + 7 * 86400000 };
}
