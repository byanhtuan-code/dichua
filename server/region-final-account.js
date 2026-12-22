// T040 account ownership of the region-final tables (migration 0055), kept apart so server/pt-telegram.js and server/pt-game.js
// can import it without an import cycle: this module imports nothing. Wired regardless of the flags: rows written while a flag
// was on must still follow the account after it is turned off.
//  - link / whole-account transfer: REGION_FINAL_ACCOUNT_COLUMNS joins ACCOUNT_COLUMNS (server/pt-telegram.js), so
//    linkStatements/moveStatements move the rows like every other account column (only for tables that exist).
//  - save DELETE: regionFinalDeleteLifecycle runs in handleSaveAndGame, and only when 0055 is installed.
export const REGION_FINAL_TABLES = Object.freeze(['region_final_phases', 'region_final_marks', 'region_final_defeats', 'region_final_runs']);
export const REGION_FINAL_ACCOUNT_COLUMNS = Object.freeze(REGION_FINAL_TABLES.map(t => [t, 'account_id']));

export async function regionFinalTablesInstalled(db) {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN (${REGION_FINAL_TABLES.map(() => '?').join(', ')})`)
    .bind(...REGION_FINAL_TABLES).first();
  return Number(row && row.n) === REGION_FINAL_TABLES.length;
}
export function regionFinalDeleteStatements(db, account) {
  return REGION_FINAL_TABLES.map(t => db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(account));
}
/* [] when 0055 is absent (checked explicitly), otherwise the delete statements. */
export async function regionFinalDeleteLifecycle(db, account) {
  return await regionFinalTablesInstalled(db) ? regionFinalDeleteStatements(db, account) : [];
}
