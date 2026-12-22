// T036 Endless: account hooks. Kept apart from server/endless.js so server/pt-game.js can import them without an import cycle:
// this module imports nothing. All statements touch only the three Endless tables of migration 0054.

/* Migration 0054 is installed (the same check the Endless routes use). */
export async function endlessInstalled(db) {
  return !!await db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'endless_best'").first();
}

export function endlessAccountDeleteStatements(db, account) {
  return ['endless_best', 'endless_beats', 'endless_attempts'].map(t => db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(account));
}

/* Save DELETE (account deletion): removes the account's attempts, heartbeats and board row; nothing when 0054 is absent. */
export async function endlessAccountDelete(db, account) {
  if (!await endlessInstalled(db)) return false;
  await db.batch(endlessAccountDeleteStatements(db, account));
  return true;
}
