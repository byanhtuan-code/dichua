// 1.46 banner Mega, decision D5 (gdd/SPEC-A2-BANNER-MEGA-146-20261119.md section 4, MAIN 19.11): the A2 rows of an
// account (mega_region_counter, mega_region_receipt, mega_region_spend, mega_region_op; migrations 0042-0043) follow the
// account on every identity path that moves a save, inside the caller's one link batch. The account modules
// (server/pt-link.js, server/pt-telegram.js, server/w3-11-password-provider.js) call this through the glue patch
// mega-region-account-hooks.patch, applied after the run-clear and Extraction account patches. This module imports
// nothing, so those modules can import it without a cycle.
//
// Policy (same keep/discard rule as the reviewed run-clear link, server/run-clear-account.js):
//   - receipts and spends of the source move to the target; stone ids are global keys, so nothing collides there. The
//     receipt sequence is unique per (account, region): the DISCARDED line's receipts of a region the kept line also has
//     are renumbered after the kept line's highest sequence (two steps through negative numbers, so no row ever meets
//     another mid-update). The kept line keeps every sequence its save knows, so its stones stay provable;
//   - counters: pulls and drops are summed per banner, so the next stone sequence is past both lines; the target pity
//     (miss) is the kept line's, never joined with the discarded line's (no new guarantee from a link);
//   - operation rows stay under the source id as history, with immutable replay copies at the target. A conflicting ID
//     refuses the entire link rather than overwrite either purchase. Automatic moves advance the kept save revision,
//     so an unsent pre-move intent cannot charge through a cookie that now resolves to the target.
// Account delete (D5): nothing here. Receipts, spends and operations are immutable financial records (same precedent as
// the Mega issuance receipts kept by server/pt-game.js), and the counters are kept so a new save on the same id continues
// the stone sequence and keeps its pity; the stones lived in the deleted save, so the new save starts with none.
export const MEGA_REGION_ACCOUNT_TABLES = Object.freeze(['mega_region_counter', 'mega_region_receipt', 'mega_region_spend', 'mega_region_op']);

/* The A2 tables that exist (a fresh database may have none). */
export async function megaRegionAccountTables(db) {
  const rows = (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'mega_region_%'").all()).results || [];
  return new Set(rows.map(r => r.name).filter(name => MEGA_REGION_ACCOUNT_TABLES.includes(name)));
}

/* Statements for the caller's batch. `keep`: 'source' or 'target', the save line that stays. `tables`: the caller's
   discovered inventory (any superset is fine). Missing tables contribute no moves, but that snapshot is fenced inside
   the transaction: concurrent first issuance/spend either precedes the whole carry or refuses and rolls back the link. */
export function megaRegionAccountLinkStatements(db, { target, source, keep, now, tables, advanceRevision = false }) {
  if (keep !== 'source' && keep !== 'target') throw new Error('mega-region link: keep must be source or target');
  if (typeof target !== 'string' || typeof source !== 'string' || !target || target === source) throw new Error('mega-region link: accounts');
  const has = name => !!tables && tables.has(name);
  const [kept, lost] = keep === 'source' ? [source, target] : [target, source];
  const inventory = MEGA_REGION_ACCOUNT_TABLES.map(name => `EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '${name}') = ?`).join(' AND ');
  const list = [db.prepare(`SELECT json(CASE WHEN ${inventory} THEN '{}' ELSE 'mega-region-account-schema-changed' END)`)
    .bind(...MEGA_REGION_ACCOUNT_TABLES.map(name => has(name) ? 1 : 0))];
  if (has('mega_region_receipt')) {
    const shared = 'EXISTS(SELECT 1 FROM mega_region_receipt k WHERE k.account_id = ? AND k.region = mega_region_receipt.region)';
    list.push(
      db.prepare(`UPDATE mega_region_receipt SET seq = -seq WHERE account_id = ? AND ${shared}`).bind(lost, kept),
      db.prepare(`UPDATE mega_region_receipt SET seq = -seq + (SELECT MAX(k.seq) FROM mega_region_receipt k WHERE k.account_id = ? AND k.region = mega_region_receipt.region)
        WHERE account_id = ? AND seq < 0`).bind(kept, lost),
      db.prepare('UPDATE mega_region_receipt SET account_id = ? WHERE account_id = ?').bind(target, source));
  }
  if (has('mega_region_spend')) list.push(db.prepare('UPDATE mega_region_spend SET account_id = ? WHERE account_id = ?').bind(target, source));
  if (has('mega_region_counter')) {
    list.push(
      db.prepare(`INSERT INTO mega_region_counter(account_id, region, pulls, drops, miss, updated_at)
        SELECT ?, region, pulls, drops, miss, ? FROM (SELECT region, SUM(pulls) AS pulls, SUM(drops) AS drops,
          COALESCE(MAX(CASE WHEN account_id = ? THEN miss END), 0) AS miss FROM mega_region_counter WHERE account_id IN (?, ?) GROUP BY region) WHERE true
        ON CONFLICT(account_id, region) DO UPDATE SET pulls = excluded.pulls, drops = excluded.drops, miss = excluded.miss, updated_at = excluded.updated_at`)
        .bind(target, now, kept, target, source),
      db.prepare('DELETE FROM mega_region_counter WHERE account_id = ?').bind(source));
  }
  if (has('mega_region_op')) {
    list.push(
      db.prepare(`SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM mega_region_op s JOIN mega_region_op t ON t.account_id = ? AND t.id = s.id
        WHERE s.account_id = ? AND (s.state IS NOT t.state OR s.intent IS NOT t.intent OR s.receipt IS NOT t.receipt OR s.error IS NOT t.error))
        THEN '{}' ELSE 'mega-region-operation-collision' END)`).bind(target, source),
      db.prepare(`INSERT INTO mega_region_op(account_id, id, state, intent, receipt, error, at)
        SELECT ?, id, state, intent, receipt, error, at FROM mega_region_op WHERE account_id = ? AND true
        ON CONFLICT(account_id, id) DO NOTHING`).bind(target, source));
  }
  // The caller has already moved the kept save. Manual/password paths provide their own revision fence.
  if (advanceRevision) list.push(db.prepare('UPDATE saves SET rev = rev + 1 WHERE account_id = ?').bind(target));
  return list;
}
