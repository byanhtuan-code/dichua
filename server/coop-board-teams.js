/* Co-op leaderboard V2 (spec: reports/SPEC-COOP-LEADERBOARD-V2-20261117.md; owner 17.11: all-time, no seasons, no rewards).
   The board unit is a TEAM: the same set of trainers, whoever hosted. Its row is the team's best ranked run per team size,
   map and difficulty. Everything here is server-derived from the stored roster; the client never sends a team, a season,
   a rank or a result.

   Season and result stay NULL (all-time; no server result source yet).
   Behind COOP_BOARD_V2 (string 'true', OFF by default) and only on top of the ranked path (COOP_BOARD_RANKED): with either
   flag off the finish batch and the reads are exactly the released ones. Schema comes only from migrations/0038. */

/* The V2 rules version (review A P1). The team board orders by team knockouts, then shorter time (V1 ordered time DESC),
   so it has its own version. It is used ONLY on the effective V2 path (ranked AND V2 flags on): with V2 off every row,
   read and metadata keeps the V1 version of server/coop-board-rank.js, byte for byte as before. */
// v2-20261117b: owner answers 17.11 add the result step (win before not-win at equal knockouts), so the order changed again.
export const V2_RULES_VERSION = 'coop-board-v2-20261117b';
export const v2Policy = policy => Object.freeze({ ...policy, rulesVersion: V2_RULES_VERSION });

export function coopBoardV2(env) {
  return !!env && env.COOP_BOARD_V2 === 'true';
}

/* sha256 hex of the sorted account ids joined by ','. Same trainers = same key, whatever the host or roster order. */
export async function teamKey(uids) {
  if (!Array.isArray(uids) || uids.length < 2 || uids.length > 4 || new Set(uids).size !== uids.length ||
      !uids.every(u => typeof u === 'string' && u.length > 0 && !u.includes(','))) throw Error('team-roster');
  const text = [...uids].sort().join(',');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* Migrations 0038 + 0039 + 0040 present (0039 = coop_run_builds): both tables, the three coop_runs columns (team_key, season, result) and the two
   coop_run_members partner columns. Absent means 503, never a schema write. */
export async function coopTeamsReady(db) {
  const tables = await db.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'
    AND name IN ('coop_team_best', 'coop_team_members')`).first();
  const columns = await db.prepare(`SELECT COUNT(*) AS n FROM pragma_table_info('coop_runs') WHERE name IN ('team_key', 'season', 'result')`).first();
  const partner = await db.prepare(`SELECT COUNT(*) AS n FROM pragma_table_info('coop_run_members') WHERE name IN ('partner_dex', 'partner_shiny')`).first();
  const builds = await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'coop_run_builds'").first();
  return Number(tables && tables.n) === 2 && Number(columns && columns.n) === 3 && Number(partner && partner.n) === 2 && Number(builds && builds.n) === 1;
}

/* The board order, one total order used both to pick a team's best run and to rank teams (owner 17.11):
   (1) more team knockouts; (2) win before not-win; (3) shorter time; (4) earlier server finish; (5) smaller run id.
   `a` beats `b` when this returns true. WIN_RANK maps the stored result to 1 (win) / 0 (anything else, also NULL). */
const WIN_RANK = t => `(CASE WHEN ${t}.result = 'win' THEN 1 ELSE 0 END)`;
export const BETTER_SQL = (a, b) => `(${a}.kills > ${b}.kills OR (${a}.kills = ${b}.kills AND (${WIN_RANK(a)} > ${WIN_RANK(b)} OR
  (${WIN_RANK(a)} = ${WIN_RANK(b)} AND (${a}.time_ms < ${b}.time_ms OR
  (${a}.time_ms = ${b}.time_ms AND (${a}.finished_at < ${b}.finished_at OR (${a}.finished_at = ${b}.finished_at AND ${a}.run_id < ${b}.run_id))))))))`;
export const ORDER_SQL = `kills DESC, CASE WHEN result = 'win' THEN 1 ELSE 0 END DESC, time_ms ASC, finished_at ASC, run_id ASC`;

/* Result of a co-op run (owner 17.11: "win / not win" from the existing game end condition). The game ends a co-op run as a
   team finish when the host's game clock reaches RUN_MAX_S = 3600 s (js/game.js:16, :1137-1141, G.Coop.over why 'time'
   at :576-578); every other end (all players down, js/game.js:1228-1233; host gone; abandoned) is not a win. The host
   reports which end it saw ('win' | 'not-win'); the server keeps 'win' only when its OWN bounded elapsed time reached
   MAX_TIME_S (game time <= wall time, so a real win can never be shorter), otherwise it stores 'not-win'. A missing or
   unknown claim (older client, host-loss post) stores NULL, shown as '-'. */
export function resultOf(claim, elapsedMs, maxMs) {
  if (claim === 'win') return Number.isSafeInteger(elapsedMs) && elapsedMs >= maxMs ? 'win' : 'not-win';
  if (claim === 'not-win') return 'not-win';
  return null;
}

/* Self-reported build of one member (owner 17.11 (a)). The same move shape and limits as the solo board's cleanBuild
   (server/pt-game.js:330-333); items as {id: stack}. Malformed entries are dropped, never trusted for anything but display. */
export function cleanMoves(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 12).map(m => ({ id: String(m && m.id || '').slice(0, 32), lvl: Number.isSafeInteger(m && m.lvl) && m.lvl >= 0 && m.lvl <= 99 ? m.lvl : 0,
    evo: !!(m && m.evo) })).filter(m => /^[a-z0-9-]+$/.test(m.id));
}
export function cleanItems(items) {
  if (!items || typeof items !== 'object' || Array.isArray(items)) return {};
  const out = {};
  for (const id of Object.keys(items).slice(0, 40)) {
    const n = items[id];
    if (/^[a-z0-9-]{1,32}$/.test(id) && Number.isSafeInteger(n) && n > 0 && n <= 99) out[id] = n;
  }
  return out;
}
/* Species upgrade levels of one partner from the member's own cloud save (js/core/db.js:312 save.speciesUpg), clamped to
   the per-upgrade maximums of js/data/species-upgrades.js:6-17. Read by the server; the client does not send them. */
export const UPGRADE_MAX = Object.freeze({ hp: 10, atk: 10, spd: 8, cd: 8, def: 8, regen: 5, magnet: 6, xp: 8, coins: 8, crit: 10 });
export function upgradesOf(save, dex) {
  const levels = save && save.speciesUpg && typeof save.speciesUpg === 'object' ? save.speciesUpg[String(dex)] : null;
  if (!levels || typeof levels !== 'object' || Array.isArray(levels)) return {};
  const out = {};
  for (const id of Object.keys(UPGRADE_MAX)) {
    const n = levels[id];
    if (Number.isSafeInteger(n) && n > 0) out[id] = Math.min(n, UPGRADE_MAX[id]);
  }
  return out;
}

/* Statements appended to the SAME finish batch as the coop_runs insert, for a run stored with status 'ranked' only. The
   batch starts with the coop_runs insert, so a repeated finish rolls all of this back with it (exactly-once by run id);
   the upsert itself is idempotent: an equal or worse run leaves the stored best untouched.
   Mixed versions (review A note): a stored best of ANOTHER rules version is replaced by the next ranked run of the active
   version whatever its score, because rows of different rules are not comparable and the board reads the active version
   only. A future version change or rollback therefore restarts the team bests of that version; it must ship with its own
   version string and is not a silent re-rank. */
export function teamStatements(db, { key, runId, uids, size, region, difficulty, kills, timeMs, finishedAt, rulesVersion, result = null }) {
  return [
    ...uids.map(uid => db.prepare('INSERT OR IGNORE INTO coop_team_members(team_key, uid) VALUES(?, ?)').bind(key, uid)),
    db.prepare(`INSERT INTO coop_team_best(team_size, region, difficulty, team_key, run_id, kills, result, time_ms, finished_at, rules_version, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(team_size, region, difficulty, team_key) DO UPDATE SET run_id = excluded.run_id, kills = excluded.kills,
        result = excluded.result, time_ms = excluded.time_ms, finished_at = excluded.finished_at, rules_version = excluded.rules_version, updated_at = excluded.updated_at
      WHERE coop_team_best.rules_version <> excluded.rules_version OR ${BETTER_SQL('excluded', 'coop_team_best')}`)
      .bind(size, region, difficulty, key, runId, kills, result, timeMs, finishedAt, rulesVersion, finishedAt)
  ];
}
