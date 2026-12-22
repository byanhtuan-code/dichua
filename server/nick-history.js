// One-time nickname change (D-46). A row in nick_history means the account has used its change; the old nick stays
// reserved for that account forever, and old /t/<nick> links resolve to the current profile. Invariant: a history row
// exists only while the players row of the same account exists (rename inserts from players, save deletion and account
// moves handle both rows in one batch). No imports, so pt-game.js and pt-telegram.js can both use it without a cycle.

// NOT NULL on account_id lets the guard statement of the rename batch abort it (SQLite allows NULL in a TEXT primary key).
export const NICK_HISTORY_SCHEMA = Object.freeze([
  `CREATE TABLE IF NOT EXISTS nick_history (account_id TEXT NOT NULL PRIMARY KEY, old_nick TEXT NOT NULL UNIQUE COLLATE NOCASE, new_nick TEXT NOT NULL COLLATE NOCASE, changed_at INTEGER NOT NULL)`
]);

/* The rename as one D1 batch (one transaction, statements run in order). Success is exactly changes [1, 1, 0]:
   (a) the history row appears only when the nick still equals the one the player saw, the account is not banned and
       the new nick is not reserved; a second change of the same account fails on the primary key;
   (b) the players row changes only when (a) inserted this very row, with the same conditions repeated in the statement;
   (c) the guard nulls the key, and so aborts the whole batch, when (a) inserted a row but (b) did not change the nick. */
export function renameStatements(db, account, from, nick, now) {
  return [
    db.prepare(`INSERT INTO nick_history(account_id, old_nick, new_nick, changed_at)
      SELECT account_id, nick, ?, ? FROM players
      WHERE account_id = ? AND nick = ? AND banned = 0 AND NOT EXISTS (SELECT 1 FROM nick_history WHERE old_nick = ?)`)
      .bind(nick, now, account, from, nick),
    db.prepare(`UPDATE players SET nick = ?
      WHERE account_id = ? AND banned = 0
        AND EXISTS (SELECT 1 FROM nick_history WHERE account_id = ? AND new_nick = ? AND changed_at = ?)
        AND NOT EXISTS (SELECT 1 FROM nick_history WHERE old_nick = ?)`)
      .bind(nick, account, account, nick, now, nick),
    db.prepare(`UPDATE nick_history SET account_id = NULL
      WHERE account_id = ? AND changed_at = ? AND NOT EXISTS (SELECT 1 FROM players WHERE account_id = ? AND nick = ?)`)
      .bind(account, now, account, nick)
  ];
}

export const changesOf = results => (Array.isArray(results) ? results : []).map(r => Number(r && r.meta && r.meta.changes) || 0);
export const renamed = results => changesOf(results).join(',') === '1,1,0';

/* Read-only fallback for public lookups: the players row of the account that used to be called `nick`. */
export const formerOwner = (db, nick, extra = '') => db.prepare(
  `SELECT p.* FROM nick_history h JOIN players p ON p.account_id = h.account_id WHERE h.old_nick = ?${extra} LIMIT 1`).bind(nick);
