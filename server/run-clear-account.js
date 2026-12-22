// 1.46 run-clear proof: account hooks for the account link, whole-account transfer and save DELETE owners. Kept apart from
// server/run-clear.js so the account modules (pt-telegram.js, pt-link.js, pt-game.js) can import it without an import cycle:
// this module imports nothing. All statements touch only the three run-clear tables of migration 0045.
const LIVE = "state IN ('open','boss')";

/* Migration 0045 is installed (the same check the run-clear routes use). */
export async function runClearInstalled(db) {
  return !!await db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'run_clear_streaks'").first();
}

export function runClearAccountDeleteStatements(db, account) {
  return ['run_clear_receipts', 'run_clear_streaks', 'run_clears'].map(t => db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(account));
}
/* For the save DELETE lifecycle batch: [] only when migration 0045 is absent (checked explicitly), otherwise the delete
   statements, so a failure in them rolls back and refuses the whole account delete instead of being ignored. */
export async function runClearAccountDeleteLifecycle(db, account) {
  return await runClearInstalled(db) ? runClearAccountDeleteStatements(db, account) : [];
}

/* Account link or whole-account transfer: the source account's run-clear rows move to the target inside the caller's batch.
   `keep` (required) names the save line that stays: 'source' or 'target'. The discarded line's live solo run is ended as
   abandoned first, so a stale tab of that line can never clear it after the link; the kept line's live run stays live on the
   target. Historical receipts of both lines stay (a co-op receipt both accounts hold stays once). The streak keeps the higher
   best of both and continues only the kept line's current chain, so two chains are never joined. Open ids are reserved per
   account, so both lines may hold the same one: the discarded line's colliding solo rows get a server-only open id (':' never
   passes the open-id check; unique by run id) before the move, so the link merges instead of failing on run_clears_open_once.
   The kept line keeps its open ids (its retry identity), and every open id of both lines stays reserved on the target. Callers
   pass these only when migration 0045 is installed. */
export function runClearAccountLinkStatements(db, { target, source, keep, now }) {
  if (keep !== 'source' && keep !== 'target') throw new Error('run-clear link: keep must be source or target');
  const [kept, lost] = keep === 'source' ? [source, target] : [target, source];
  const nonce = crypto.randomUUID();
  return [
    db.prepare(`UPDATE run_clears SET state = 'abandoned', ended_at = ?, end_nonce = ? WHERE account_id = ? AND mode = 'solo' AND ${LIVE}`).bind(now, nonce, lost),
    db.prepare(`UPDATE run_clears SET open_id = 'linked:' || run_id || ':' || open_id WHERE account_id = ? AND mode = 'solo'
      AND open_id IN (SELECT open_id FROM run_clears WHERE account_id = ? AND mode = 'solo')`).bind(lost, kept),
    db.prepare('UPDATE run_clears SET account_id = ? WHERE account_id = ?').bind(target, source),
    db.prepare('UPDATE OR IGNORE run_clear_receipts SET account_id = ? WHERE account_id = ?').bind(target, source),
    db.prepare('DELETE FROM run_clear_receipts WHERE account_id = ?').bind(source),
    db.prepare(`INSERT INTO run_clear_streaks(account_id, current, chain_id, best, best_at, updated_at)
      SELECT ?, COALESCE(k.current, 0), k.chain_id, m.best, m.best_at, ?
      FROM (SELECT best, best_at FROM run_clear_streaks WHERE account_id IN (?, ?) ORDER BY best DESC, best_at ASC LIMIT 1) m
      LEFT JOIN run_clear_streaks k ON k.account_id = ? WHERE 1
      ON CONFLICT(account_id) DO UPDATE SET current = excluded.current, chain_id = excluded.chain_id, best = excluded.best,
        best_at = excluded.best_at, updated_at = excluded.updated_at`).bind(target, now, target, source, kept),
    db.prepare('DELETE FROM run_clear_streaks WHERE account_id = ?').bind(source)
  ];
}
