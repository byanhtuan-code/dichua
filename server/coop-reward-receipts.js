import { validId } from '../workers/coop/common.js';
import { applyCoopReward } from './coop-reward-settlement.js';

export const COOP_REWARD_WINDOW = 40 * 24 * 60 * 60 * 1000;

export function owedStatement(db, account, now) {
  return db.prepare(`SELECT run_id, totals, mega, dex, granted_write FROM coop_reward_receipts
    WHERE account_id = ? AND state = 'owed' AND issued_at > ? ORDER BY issued_at, run_id`)
    .bind(account, now - COOP_REWARD_WINDOW);
}

const owedItem = row => ({ key: row.run_id, totals: JSON.parse(row.totals), mega: row.mega === 1, dex: row.dex });

export function owedItems(result) {
  return result.results.map(owedItem);
}

export async function prepareRewardWrite(db, account, save, previous, rev, now, claim, ivev = false) {
  const write = crypto.randomUUID();
  const cutoff = now - COOP_REWARD_WINDOW;
  const { results: active } = await db.prepare(`SELECT run_id, state, granted_rev FROM coop_reward_receipts
    WHERE account_id = ? AND state = 'granted' AND issued_at > ?`).bind(account, cutoff).all();
  const markers = Object.fromEntries(active.filter(row =>
    save.coopCredited?.[row.run_id]?.rev === row.granted_rev && row.granted_rev > 0)
    .map(row => [row.run_id, { rev: row.granted_rev }]));
  // Preserve the already-paid legacy journal markers on this save. Receipt markers always have an object value.
  for (const [key, marker] of Object.entries(save.coopCredited || {})) {
    if (Number.isSafeInteger(marker) && marker > 0 && previous?.coopCredited?.[key] === marker) {
      Object.defineProperty(markers, key, { value: marker, enumerable: true, configurable: true });
    }
  }
  const granted = [];
  if (Array.isArray(claim) && claim.length <= 16 && claim.every(validId) && new Set(claim).size === claim.length) {
    const wanted = new Set(claim);
    const { results } = await owedStatement(db, account, now).all();
    for (const row of results) {
      if (!wanted.has(row.run_id)) continue;
      await applyCoopReward(save, owedItem(row), now, ivev && row.granted_write === null);
      markers[row.run_id] = { rev };
      granted.push({ key: row.run_id, totals: row.totals });
    }
  }
  save._w = write;
  if (Object.keys(markers).length) save.coopCredited = markers;
  else delete save.coopCredited;
  const exact = `EXISTS (SELECT 1 FROM saves WHERE account_id = ? AND rev = ? AND json_extract(save,'$._w') = ?)`;
  const fence = [account, rev, write];
  // A late final can revise a receipt without changing the save revision. Fence the inputs used by the reducer too.
  const claimFence = granted.length ? {
    sql: ` AND NOT EXISTS (SELECT 1 FROM json_each(?) AS input WHERE NOT EXISTS (
      SELECT 1 FROM coop_reward_receipts AS receipt WHERE receipt.account_id = ?
        AND receipt.run_id = json_extract(input.value, '$.key') AND receipt.state = 'owed'
        AND receipt.totals = json_extract(input.value, '$.totals')))`,
    args: [JSON.stringify(granted), account]
  } : { sql: '', args: [] };
  const statements = [
    db.prepare(`UPDATE coop_reward_receipts SET state = 'closed', closed_at = ?
      WHERE account_id = ? AND state != 'closed' AND issued_at <= ? AND ${exact}`)
      .bind(now, account, cutoff, ...fence),
    // Reopen legacy reward recovery only; the retained write id keeps EV claimed and fences late finals.
    db.prepare(`UPDATE coop_reward_receipts SET state = 'owed', granted_rev = NULL
      WHERE account_id = ? AND state = 'granted' AND issued_at > ? AND ${exact}
      AND NOT EXISTS (SELECT 1 FROM json_each(?) WHERE key = run_id AND type = 'object')`)
      .bind(account, cutoff, ...fence, JSON.stringify(markers)),
    db.prepare(`UPDATE coop_reward_receipts SET state = 'granted', granted_rev = ?, granted_write = ?
      WHERE account_id = ? AND state = 'owed' AND issued_at > ? AND ${exact}
      AND run_id IN (SELECT value FROM json_each(?))`)
      .bind(rev, write, account, cutoff, ...fence, JSON.stringify(granted.map(item => item.key))),
    owedStatement(db, account, now)
  ];
  return { claimFence, statements };
}
