import { MAX_SAVE_BYTES } from './pt-cloud.js';

// Version 1 is pinned at open. Count actual payments, independently per currency.
const USED = `SELECT COALESCE(MAX(dust), 0) AS dust, COALESCE(MAX(t1), 0) AS t1
  FROM endless_daily_allowance WHERE account_id = ? AND day = ?`;
export async function prepareEndlessReward(db, account, id, waves, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (!waves) return { values: [day, 0, 0, null] };

  const quota = await db.prepare(USED).bind(account, day).first();
  const dust = Math.min(3 * waves, 90 - quota.dust);
  const t1 = Math.min(Math.floor(waves / 5), 6 - quota.t1);
  // Finalize against the quota, beat count and wallet that were read. A miss retries all three.
  const reward = { values: [day, dust, t1, null], guard: ` AND (${USED}) = (?, ?)`, args: [account, day, quota.dust, quota.t1] };
  if (!dust && !t1) return reward;

  const current = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
  const unpaid = reason => ({ ...reward, values: [day, 0, 0, reason] });
  if (!current) {
    reward.guard += ' AND NOT EXISTS (SELECT 1 FROM saves WHERE account_id = ?)';
    reward.args.push(account);
    return unpaid('save-unavailable');
  }
  // A wallet repaired between the read and the finalize gets another chance to receive the reward.
  reward.guard += ' AND EXISTS (SELECT 1 FROM saves WHERE account_id = ? AND rev = ? AND save = ?)';
  reward.args.push(account, current.rev, current.save);
  let save;
  try { save = JSON.parse(current.save); } catch { return unpaid('invalid-wallet'); }
  if (!save || typeof save !== 'object' || Array.isArray(save)) return unpaid('invalid-wallet');
  const coins = save.coins ?? 0, tickets = save.tickets?.t1 ?? 0;
  if (![coins, tickets, coins + dust, tickets + t1].every(v => Number.isSafeInteger(v) && v >= 0) ||
      (save.tickets != null && (typeof save.tickets !== 'object' || Array.isArray(save.tickets)))) return unpaid('invalid-wallet');
  if (dust) save.coins = coins + dust;
  if (t1) { save.tickets ??= { t10: 0 }; save.tickets.t1 = tickets + t1; }
  save.endlessRewardId = id;
  save.updated = Math.max(now, (Number(save.updated) || 0) + 1);
  const encoded = JSON.stringify(save);
  if (new TextEncoder().encode(encoded).length > MAX_SAVE_BYTES) return unpaid('save-too-large');

  // Immediately follows the finalize in the D1 transaction. No other writer can intervene.
  reward.credit = db.prepare('UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND changes() = 1')
    .bind(encoded, now, account);
  // Only the successful credit consumes allowance. An error in either write rolls back the entire batch.
  reward.reserve = db.prepare(`INSERT INTO endless_daily_allowance(account_id, day, dust, t1)
    SELECT ?, ?, ?, ? WHERE changes() = 1
    ON CONFLICT(account_id, day) DO UPDATE SET dust = dust + excluded.dust, t1 = t1 + excluded.t1`)
    .bind(account, day, dust, t1);
  return reward;
}

/* The receipt is derived only from what the finalize stored, so a resend always gets the same answer, whatever the config.
   Version 1: an unranked or suspect attempt is 'unranked'. Version 2 (T115): a suspect attempt is 'unranked'; version 3 is a
   version-2 attempt the finalize stored with no waves proven by beats ('unranked'); other zero payments are 'daily-cap'. */
export function rewardReceipt(row) {
  const unpaid = !row.reward_dust && !row.reward_t1;
  const reason = !row.waves ? 'no-waves'
    : row.suspect || row.reward_version === 3 || (row.reward_version === 1 && !row.ranked) ? 'unranked'
    : unpaid ? 'daily-cap' : 'paid';
  return { attemptId: row.attempt_id, day: row.reward_day, dust: row.reward_dust, t1: row.reward_t1, t10: 0, reason: row.reward_error || reason };
}
