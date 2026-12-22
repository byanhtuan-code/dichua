/* Account ownership of the duel rows (Primary P3): a Telegram/browser link must move them with the rest of the account,
   and deleting the cloud save must delete them. The module owns the statement list; the two common files take it through
   the sidecar docs/duel-v1/account.patch:
     - server/pt-telegram.js: ACCOUNT_COLUMNS gains ...DUEL_ACCOUNT_COLUMNS, so linkStatements/moveStatements rename the
       columns like every other account column;
     - server/pt-game.js: handleSaveAndGame's DELETE branch runs duelDeleteStatements in its own try/catch, so a database
       that never applied migration 0017 keeps deleting the rest of the account instead of failing the whole delete.
   A match belongs to two accounts, so both columns a and b are moved; its duel_results lock has no account column and
   follows the match only when the account is deleted. */
export const DUEL_ACCOUNT_COLUMNS = Object.freeze([
  ['duel_week', 'account_id'],
  ['duel_ratings', 'account_id'],
  ['duel_period_final', 'account_id'],
  ['duel_matches', 'a'],
  ['duel_matches', 'b']
]);

/* The statements of one account deletion. The result locks of the account's matches go first, then the shared match rows,
   then the personal tables. Callers run this in a try/catch: the tables exist only after migration 0017. */
export function duelDeleteStatements(db, account) {
  return [
    db.prepare('DELETE FROM duel_results WHERE match_id IN (SELECT id FROM duel_matches WHERE a = ? OR b = ?)').bind(account, account),
    db.prepare('DELETE FROM duel_matches WHERE a = ? OR b = ?').bind(account, account),
    db.prepare('DELETE FROM duel_week WHERE account_id = ?').bind(account),
    db.prepare('DELETE FROM duel_ratings WHERE account_id = ?').bind(account),
    db.prepare('DELETE FROM duel_period_final WHERE account_id = ?').bind(account)
  ];
}
