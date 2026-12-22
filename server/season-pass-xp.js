// Leaf module: invoked inside the native accepted-run transaction, never from a client XP endpoint.
import { seasonPassWindow, PASS_RUN_XP, PASS_DAILY_XP_CAP } from './season-pass-config.js';
import { passSchemaAvailable } from './season-pass-schema.js';
export async function passRunStatements(db, env, account, nonce, now) {
  const w = await seasonPassWindow(db, env, now);
  if (!w || now < w.start || now >= w.end || !nonce) return [];
  if (!await passSchemaAvailable(db)) return [];
  const day = new Date(now).toISOString().slice(0, 10);
  return [db.prepare(`INSERT INTO season_pass_xp(account_id, season, source, day, xp, at)
    SELECT ?, ?, 'run:' || id, ?, MAX(0, MIN(?, ? - COALESCE((SELECT SUM(xp) FROM season_pass_xp
      WHERE account_id = ? AND season = ? AND day = ?), 0))), ?
    FROM runs WHERE account_id = ? AND flags = '' AND created_at = ? AND json_extract(build, '$.nonce') = ?
    ON CONFLICT(account_id, season, source) DO NOTHING`)
    .bind(account, w.id, day, PASS_RUN_XP, PASS_DAILY_XP_CAP, account, w.id, day, now, account, now, nonce)];
}
