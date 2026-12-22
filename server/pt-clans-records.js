// Clans V2 block 6 (spec §2 B7): clan records tab. Read-only: no save, currency or reward writes.
// Gated by CLAN_BOARD_ENABLED together with migration 0032 (clan_run_points). Source = the clan's own per-run rows, which the
// drain writes once, only for server-accepted runs inside a membership span of this clan. Current bans and run flags are re-read
// here, so a later ban or flag removes the record holder. "Fastest win" / "fastest hard win" are not offered: the server records no
// run result (spec §0.3 row Win); they are added when a server-checked win exists.
import { pointsSource } from './pt-clans-board.js';

export const RECORD_KINDS = Object.freeze(['bestRun', 'longestRun', 'highestLevel']);

// One row per record: the best value, earliest accepted run wins a tie (stable, cannot be overtaken by a later equal run).
const RECORD_SQL = {
  // Most knockouts in one counted run, solo or co-op (points = capped knockouts, formula §0.1).
  bestRun: `SELECT pr.points AS value,pr.account_id,pr.accepted_at FROM clan_run_points pr
    JOIN players p ON p.account_id=pr.account_id AND p.banned=0
    LEFT JOIN runs r ON pr.kind='ordinary-solo' AND r.id=CAST(pr.run_ref AS INTEGER)
    WHERE pr.clan_id=? AND pr.points>0 AND (pr.kind<>'ordinary-solo' OR r.flags='')
    ORDER BY pr.points DESC,pr.accepted_at ASC,pr.run_ref ASC LIMIT 1`,
  // Longest counted solo run in seconds (co-op rows carry no server duration).
  longestRun: `SELECT r.time_s AS value,pr.account_id,pr.accepted_at FROM clan_run_points pr
    JOIN players p ON p.account_id=pr.account_id AND p.banned=0
    JOIN runs r ON r.id=CAST(pr.run_ref AS INTEGER)
    WHERE pr.clan_id=? AND pr.kind='ordinary-solo' AND r.flags='' AND r.time_s>0
    ORDER BY r.time_s DESC,pr.accepted_at ASC,pr.run_ref ASC LIMIT 1`,
  // Highest level reached in a counted solo run.
  highestLevel: `SELECT r.level AS value,pr.account_id,pr.accepted_at FROM clan_run_points pr
    JOIN players p ON p.account_id=pr.account_id AND p.banned=0
    JOIN runs r ON r.id=CAST(pr.run_ref AS INTEGER)
    WHERE pr.clan_id=? AND pr.kind='ordinary-solo' AND r.flags='' AND r.level>0
    ORDER BY r.level DESC,pr.accepted_at ASC,pr.run_ref ASC LIMIT 1`
};

export async function clanRecords(db, clanId) {
  const src = await pointsSource(db);
  if (!src) return { ok: true, records: null };
  const records = {};
  for (const kind of RECORD_KINDS) {
    const row = await db.prepare(`SELECT x.value,x.accepted_at,pl.nick FROM (${RECORD_SQL[kind]}) x LEFT JOIN players pl ON pl.account_id=x.account_id`).bind(clanId).first();
    records[kind] = row ? { value: Number(row.value) || 0, nick: row.nick || null, at: Number(row.accepted_at) || 0 } : null;
  }
  return { ok: true, records };
}
