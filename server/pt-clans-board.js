// Clans V2 block 1: all-time clan board and directory search. Read-only: no save, currency or reward writes.
// Owner 17.11 (DECISIONS Q1): no seasons yet, every board is ALL-TIME. Gated by CLAN_BOARD_ENABLED (default OFF).
import { socialAllowed } from './social-access.js';
import { drainClanRunReceipts } from './pt-clans-weekly.js';
import { countedXpMany, levelFor } from './pt-clans-progress.js';

export const clanBoardEnabled = env => String(env?.CLAN_BOARD_ENABLED ?? '').trim().toLowerCase() === 'true';
const canonical = column => `COALESCE((SELECT tg_id FROM account_links WHERE google_id=${column}),${column})`;
export const BOARD_LIMIT = 50;
export const DIRECTORY_PAGE = 20;
export const DIRECTORY_FILTERS = Object.freeze(['all', 'open', 'request', 'free']);

async function tableExists(db, name) {
  return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").bind(name).first();
}
// Source of clan points (block 4, migration 0032): per-run rows in clan_run_points, all-time, written once by the drain; the clan
// total is the materialized clan_points_total (trigger, same statement). Without 0032 there is NO points source: the old
// day-count source summed all history per read (Review B P2) and was removed; the board then lists no points.
export async function pointsSource(db) {
  if (await tableExists(db, 'clan_run_points') && await tableExists(db, 'clan_points_total'))
    return { sql: 'points_rows AS (SELECT clan_id,span_id,account_id,points FROM clan_run_points WHERE clan_id IN (SELECT value FROM json_each(?)))', clanScoped: true, totals: true, mode: 'runs' };
  return null;
}
const order = 'ORDER BY points DESC,clan_id ASC';
export const TOTAL_ROW = `SELECT t.clan_id,c.name,c.icon,t.points,(SELECT COUNT(*) FROM clan_members m WHERE m.clan_id=t.clan_id) AS members
  FROM clan_points_total t INDEXED BY clan_points_total_rank JOIN clans c ON c.id=t.clan_id`;

// Best member: the member of the CURRENT roster with the most all-time points earned for this clan.
async function bestMembers(db, src, ids) {
  if (!ids.length) return new Map();
  // Clan-scoped: reads only the listed clans' rows through clan_run_points_clan (clan_id, account_id).
  const rows = (await db.prepare(`WITH ${src.sql}, per AS (
      SELECT pr.clan_id,pr.account_id,SUM(pr.points) AS points FROM points_rows pr
      WHERE EXISTS(SELECT 1 FROM clan_members m WHERE m.clan_id=pr.clan_id AND ${canonical('m.account_id')}=pr.account_id)
      GROUP BY pr.clan_id,pr.account_id
    ), top AS (SELECT per.*,ROW_NUMBER() OVER(PARTITION BY clan_id ORDER BY points DESC,account_id) AS o FROM per)
    SELECT top.clan_id,top.points,pl.nick FROM top LEFT JOIN players pl ON pl.account_id=top.account_id WHERE o=1`).bind(JSON.stringify(ids)).all()).results || [];
  return new Map(rows.map(r => [r.clan_id, { nick: r.nick || null, points: r.points }]));
}

// levels: B8 clan level per row (CLAN_PROGRESS_ENABLED); OFF -> no level field, the answer is unchanged.
export async function clanAllTimeBoard(env, { account, clanId = null, levels = false }) {
  if (!await socialAllowed(env, 'CLANS', account)) return { ok: false, disabled: true };
  const db = env.DB;
  let pendingReceipts = 0;
  try { const synced = await drainClanRunReceipts(env, { account }); pendingReceipts = synced.pending || 0; } catch { pendingReceipts = 0; }
  const src = await pointsSource(db);
  const base = { ok: true, scope: 'all', clanCount: 0, top: [], own: null, pendingReceipts };
  const count = await db.prepare('SELECT COUNT(*) AS n FROM clans WHERE archived_at IS NULL').first();
  base.clanCount = Number(count?.n) || 0;
  if (!src) return base;
  let top, own = null;
  {
    // Bounded read: walks clan_points_total_rank (points DESC, clan_id) and stops after BOARD_LIMIT live clans.
    top = (await db.prepare(`${TOTAL_ROW} WHERE t.points>0 AND c.archived_at IS NULL ORDER BY t.points DESC,t.clan_id ASC LIMIT ${BOARD_LIMIT}`).all()).results || [];
    if (clanId) own = await db.prepare(`SELECT c.id AS clan_id,c.name,c.icon,COALESCE(t.points,0) AS points,(SELECT COUNT(*) FROM clan_members m WHERE m.clan_id=c.id) AS members,
      (SELECT COUNT(*)+1 FROM clan_points_total o JOIN clans oc ON oc.id=o.clan_id WHERE oc.archived_at IS NULL AND (o.points>COALESCE(t.points,0) OR (o.points=COALESCE(t.points,0) AND o.points>0 AND o.clan_id<c.id))) AS rank
      FROM clans c LEFT JOIN clan_points_total t ON t.clan_id=c.id WHERE c.id=? AND c.archived_at IS NULL`).bind(clanId).first();
  }
  const leader = top[0] ? top[0].points : 0;
  const ids = [...new Set([...top.map(r => r.clan_id), ...(own ? [own.clan_id] : [])])];
  const best = await bestMembers(db, src, ids);
  const xp = levels ? await countedXpMany(db, ids) : null;
  const shape = (r, rank) => ({ rank, name: r.name, icon: r.icon, members: r.members, points: r.points, gap: Math.max(0, leader - r.points),
    best: best.get(r.clan_id)?.nick || null, mine: !!clanId && r.clan_id === clanId, ...(xp ? { level: xp.has(r.clan_id) ? levelFor(xp.get(r.clan_id))?.level ?? null : null } : {}) });
  base.top = top.map((r, i) => shape(r, i + 1));
  if (own) base.own = shape(own, own.rank);
  return base;
}

// Directory query from the request URL. No q = browse. A supplied q must be 2..16 letters, digits, spaces, '_' or '-'
// (Unicode letters allowed, no control characters); filter must be one of the chips; cursor "<created_at>:<id>" with a safe integer.
// An invalid supplied value is rejected (400 bad-query), never widened into a browse.
const Q_CHARS = /^[\p{L}\p{N}_ -]+$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function directoryQuery(url, levels = false) {
  const p = url.searchParams;
  const raw = p.has('q') ? p.get('q') : '';
  // Control characters are refused in the RAW value, before trimming (Re-check B 17.11): trim would hide a leading tab or a trailing LF/CRLF.
  if (/\p{Cc}/u.test(raw)) return { error: 'bad-query' };
  const q = raw.trim();
  if (raw !== '' && (q.length < 2 || q.length > 16 || !Q_CHARS.test(q))) return { error: 'bad-query' };
  const filter = p.has('filter') ? p.get('filter') : 'all';
  if (!DIRECTORY_FILTERS.includes(filter)) return { error: 'bad-query' };
  let cursor = null;
  if (p.has('cursor')) {
    const m = /^(\d{1,16}):(.+)$/.exec(p.get('cursor'));
    const at = m ? Number(m[1]) : NaN;
    if (!m || !Number.isSafeInteger(at) || !UUID.test(m[2])) return { error: 'bad-query' };
    cursor = { at, id: m[2] };
  }
  const minLevel = levels && p.has('minLevel') ? Number(p.get('minLevel')) : 1;
  if (levels && (!/^(?:[1-9]|[12][0-9]|30)$/.test(String(p.get('minLevel') ?? '1')))) return { error: 'bad-query' };
  return { q, filter, cursor, ...(levels ? { minLevel } : {}) };
}
const likeEscape = s => s.replace(/[\\%_]/g, c => '\\' + c);

// Requirement columns arrive with the founding block; until then every clan has no join requirement.
async function requirementColumns(db) {
  const cols = (await db.prepare('PRAGMA table_info(clans)').all()).results || [];
  return { reqLevel: cols.some(c => c.name === 'req_level'), reqWins: cols.some(c => c.name === 'req_wins'), tag: cols.some(c => c.name === 'tag'), description: cols.some(c => c.name === 'description') };
}

export async function clanDirectory(db, { q, filter, cursor, levels = false, minLevel = 1 }) {
  const cols = await requirementColumns(db);
  const reqFree = cols.reqLevel && cols.reqWins ? '(COALESCE(c.req_level,0)=0 AND COALESCE(c.req_wins,0)=0)' : '1';
  const search = q ? (cols.tag ? "(c.name LIKE ? ESCAPE '\\' OR c.tag LIKE ? ESCAPE '\\')" : "c.name LIKE ? ESCAPE '\\'") : '1';
  const searchBinds = q ? (cols.tag ? [likeEscape(q) + '%', likeEscape(q) + '%'] : [likeEscape(q) + '%']) : [];
  const where = `c.archived_at IS NULL AND c.join_mode IN ('open','request') AND ${search}`;
  const counts = await db.prepare(`SELECT COUNT(*) AS all_n,SUM(c.join_mode='open') AS open_n,SUM(c.join_mode='request') AS request_n,SUM(${reqFree}) AS free_n FROM clans c WHERE ${where}`).bind(...searchBinds).first();
  const chip = { all: '1', open: "c.join_mode='open'", request: "c.join_mode='request'", free: reqFree }[filter];
  const page = cursor ? 'AND (c.created_at<? OR (c.created_at=? AND c.id>?))' : '';
  const pageBinds = cursor ? [cursor.at, cursor.at, cursor.id] : [];
  const extra = [cols.tag ? 'c.tag' : 'NULL AS tag', cols.description ? 'c.description' : 'NULL AS description', cols.reqLevel ? 'c.req_level' : '0 AS req_level', cols.reqWins ? 'c.req_wins' : '0 AS req_wins'].join(',');
  const rows = (await db.prepare(`SELECT c.id,c.name,c.icon,c.join_mode,c.capacity,c.created_at,${extra},(SELECT COUNT(*) FROM clan_members WHERE clan_id=c.id) AS members
    FROM clans c WHERE ${where} AND ${chip} ${page} ORDER BY c.created_at DESC,c.id LIMIT ${DIRECTORY_PAGE + 1}`).bind(...searchBinds, ...pageBinds).all()).results || [];
  const more = rows.length > DIRECTORY_PAGE; if (more) rows.pop();
  const src = await pointsSource(db);
  let points = new Map();
  if (src && rows.length) {
    const marks = rows.map(() => '?').join(',');
    const pts = (await db.prepare(`SELECT clan_id,points FROM clan_points_total WHERE clan_id IN (${marks})`).bind(...rows.map(r => r.id)).all()).results || [];
    points = new Map(pts.map(r => [r.clan_id, r.points]));
  }
  const last = rows[rows.length - 1];
  const xp = levels && src ? await countedXpMany(db,rows.map(r=>r.id)) : null;
  const level = r => xp?.has(r.id) ? levelFor(xp.get(r.id)).level : null;
  // Level filtering keeps the raw-page cursor: even an empty filtered page can continue without skipping matches.
  const visible = levels && minLevel>1 ? rows.filter(r=>level(r)!==null && level(r)>=minLevel) : rows;
  return {
    ok: true, q, filter,
    counts: { all: Number(counts?.all_n) || 0, open: Number(counts?.open_n) || 0, request: Number(counts?.request_n) || 0, free: Number(counts?.free_n) || 0 },
    clans: visible.map(r => ({ id: r.id, name: r.name, icon: r.icon, tag: r.tag || null, description: r.description || null, joinMode: r.join_mode, members: r.members, capacity: r.capacity,
      full: r.members >= r.capacity, points: points.get(r.id) || 0, reqLevel: Number(r.req_level) || 0, reqWins: Number(r.req_wins) || 0, ...(levels ? {level:level(r)} : {}) })),
    next: more && last ? last.created_at + ':' + last.id : null
  };
}
