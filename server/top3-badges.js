/* C10: top-3 leaderboard badges.
   The place is derived on the server from the live best_runs projection of the current daily/weekly/monthly/all-time
   regional boards (partner 0). Nothing is stored on the player row: the badge disappears on the next read once the
   player falls out of the top three, and a read-only lookup never writes a save or a player row. */
import { PUBLIC_BOARD_FROM, PUBLIC_BOARD_WHERE } from './public-ranking.js';

const PLACE_MIN = 1, PLACE_MAX = 3, TOP_LIMIT = 3;
const PERIOD_ORDER = { w: 0, d: 1, m: 2, a: 3 };

export const top3Place = value => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= PLACE_MIN && n <= PLACE_MAX ? n : 0;
};

/* boards: [{ period: 'd'|'w'|'m'|'a', scope: 'd:...'|'2026-W..'|'m:...'|'all', regions: [...] }].
   Returns every current top-3 place of the account, one entry per (scope, region). */
export async function top3Places(db, account, boards) {
  if (!account || !Array.isArray(boards) || !boards.length) return [];
  const byScope = new Map();
  for (const board of boards) {
    if (board && typeof board.scope === 'string' && board.scope && Array.isArray(board.regions) && PERIOD_ORDER[board.period] !== undefined) {
      byScope.set(board.scope, board);
    }
  }
  if (!byScope.size) return [];
  const scopes = [...byScope.keys()];
  const marks = scopes.map(() => '?').join(',');
  const mine = (await db.prepare(
    `SELECT scope, region FROM best_runs WHERE account_id = ? AND partner = 0 AND scope IN (${marks})`
  ).bind(account, ...scopes).all()).results || [];
  const candidates = mine.filter(row => byScope.get(row.scope)?.regions.includes(row.region));
  if (!candidates.length) return [];
  const tops = await db.batch(candidates.map(row => db.prepare(
      `SELECT b.account_id ${PUBLIC_BOARD_FROM} WHERE ${PUBLIC_BOARD_WHERE} ORDER BY b.time_s DESC, b.kills DESC, b.run_id ASC LIMIT ${TOP_LIMIT}`
    ).bind(row.scope, row.region, 0)));
  const places = [];
  for (const [index, row] of candidates.entries()) {
    const board = byScope.get(row.scope);
    const top = tops[index].results || [];
    const at = top.findIndex(x => x && x.account_id === account);
    if (at >= 0) places.push({ place: at + 1, period: board.period, region: row.region, scope: row.scope });
  }
  return places;
}

/* Best current place for profile/lobby surfaces: lowest place wins; a weekly place wins a tie, then daily, monthly,
   all-time. No place is persisted, so the same rule re-derives the answer on every request. */
export function bestTop3(places) {
  const list = (Array.isArray(places) ? places : []).filter(x => x && top3Place(x.place));
  list.sort((a, b) => a.place - b.place
    || (PERIOD_ORDER[a.period] ?? 9) - (PERIOD_ORDER[b.period] ?? 9)
    || String(a.region).localeCompare(String(b.region)));
  return list[0] || null;
}

export async function top3Badge(db, account, boards) {
  return bestTop3(await top3Places(db, account, boards));
}
