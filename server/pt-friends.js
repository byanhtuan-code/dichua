// 1.3 friends: add by nick or by the poketide.com/t/<nick> link; the request arrives in Mail and lasts 30 days.
// Up to 100 friends each; 20 outgoing requests a day. A friend list shows avatar, frame, nick, last time in the game and the
// best run of the week, opens profiles and trade offers, and gives the leaderboard a Friends tab. No chat (decision of 19.10).
import { json, soft, body, gameContext, playerRow, attempts, note, dbError, publicPlayer, REGIONS, seasonOf, FRIEND_REQUEST_TTL } from './pt-game.js';

export const FRIEND_RULES = Object.freeze({ max: 100, perDay: 20, ttlMs: FRIEND_REQUEST_TTL });

/* The list version is a staleness token for the co-op lobby, not a state: the same composition of the displayed
   list gives the same version, and any change of composition or of the times below changes it. The canonical text
   is JSON of two sorted groups of [uid, time] pairs: accepted friends carry `since`, open requests `created_at`.
   The groups are separate so that a friend and a request with the same account id can never collide. */
const LIST_VERSION_LEN = 32;
export function friendsListKey(friends = [], requests = []) {
  const pairs = rows => (Array.isArray(rows) ? rows : [])
    .map(r => [String((r && r.uid) || ''), Number(r && r.at) || 0])
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] - y[1]));
  return JSON.stringify({ friends: pairs(friends), requests: pairs(requests) });
}

export async function friendsListVersion(friends = [], requests = []) {
  const text = friendsListKey(friends, requests);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  let hex = '';
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0');
  return hex.slice(0, LIST_VERSION_LEN);
}

const countFriends = async (db, a) => Number((await db.prepare('SELECT COUNT(*) AS n FROM friends WHERE a = ?').bind(a).first() || {}).n) || 0;
const areFriends = async (db, a, b) => !!(await db.prepare('SELECT 1 FROM friends WHERE a = ? AND b = ?').bind(a, b).first());
const link = (db, a, b, now) => [db.prepare('INSERT OR IGNORE INTO friends(a, b, since) VALUES(?, ?, ?)').bind(a, b, now), db.prepare('INSERT OR IGNORE INTO friends(a, b, since) VALUES(?, ?, ?)').bind(b, a, now)];
const closeOld = (db, now) => db.prepare("UPDATE friend_requests SET status = 'expired' WHERE status = 'open' AND created_at < ?").bind(now - FRIEND_RULES.ttlMs).run();

/* GET /api/friends: friends, incoming and outgoing requests.
   POST /api/friends {nick}: send a request (accepted at once when that player already asked us); {remove: nick}: unfriend. */
export async function handleFriends(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    const me = await playerRow(db, account);
    if (!me) return json(409, { error: 'no-nick' });
    await closeOld(db, now);
    if (request.method === 'GET') return json(200, await listFor(db, account, now));
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const b = await body(request); if (!b) return json(400, { error: 'bad-body' });
    const nick = String(b.remove || b.nick || '').slice(0, 32);
    const other = nick && await db.prepare('SELECT * FROM players WHERE nick = ?').bind(nick).first();
    if (!other) return soft('no-player');
    if (b.remove) {
      await db.batch([db.prepare('DELETE FROM friends WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)').bind(account, other.account_id, other.account_id, account),
        db.prepare("UPDATE friend_requests SET status = 'declined' WHERE status = 'open' AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))").bind(account, other.account_id, other.account_id, account)]);
      return json(200, { ok: true });
    }
    if (other.account_id === account) return soft('self');
    if (me.banned) return soft('banned');
    if (await areFriends(db, account, other.account_id)) return soft('already');
    if (await countFriends(db, account) >= FRIEND_RULES.max) return soft('full');
    // They asked first: this request is the answer.
    const theirs = await db.prepare("SELECT id FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'open'").bind(other.account_id, account).first();
    if (theirs) return accept(db, theirs.id, account, other.account_id, now);
    if (await db.prepare("SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'open'").bind(account, other.account_id).first()) return soft('pending');
    if (await attempts(db, account, 'friend', 86400000, now) >= FRIEND_RULES.perDay) return soft('limit');
    await db.batch([db.prepare("INSERT INTO friend_requests(from_id, to_id, created_at, status) VALUES(?, ?, ?, 'open')").bind(account, other.account_id, now), note(db, account, 'friend', now)]);
    return json(200, { ok: true, status: 'sent' });
  } catch (e) { return dbError(e); }
}

async function accept(db, id, account, from, now) {
  if (await countFriends(db, account) >= FRIEND_RULES.max) return soft('full');
  if (await countFriends(db, from) >= FRIEND_RULES.max) return soft('their-full');
  await db.batch([db.prepare("UPDATE friend_requests SET status = 'accepted' WHERE id = ?").bind(id), ...link(db, account, from, now)]);
  return json(200, { ok: true, status: 'friends' });
}

/* POST /api/friends/:id/(accept|decline): answer a request addressed to this player. */
export async function handleFriendAction(request, env, id, action, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    await closeOld(db, now);
    const r = await db.prepare('SELECT * FROM friend_requests WHERE id = ? AND to_id = ?').bind(Number(id), account).first();
    if (!r) return soft('not-found');
    if (r.status !== 'open') return soft('closed');
    if (action === 'decline') { await db.prepare("UPDATE friend_requests SET status = 'declined' WHERE id = ?").bind(r.id).run(); return json(200, { ok: true }); }
    if (action !== 'accept') return json(400, { error: 'action' });
    const me = await playerRow(db, account);
    if (!me || me.banned) return soft('banned');
    return accept(db, r.id, account, r.from_id, now);
  } catch (e) { return dbError(e); }
}

async function listFor(db, account, now) {
  const season = seasonOf(now);
  const friends = (await db.prepare(`SELECT p.*, f.since,
      (SELECT MAX(b.time_s) FROM best_runs b WHERE b.scope = ? AND b.partner = 0 AND b.account_id = p.account_id) AS week_time,
      (SELECT r.partner_dex FROM runs r WHERE r.account_id = p.account_id ORDER BY r.created_at DESC LIMIT 1) AS last_partner
    FROM friends f JOIN players p ON p.account_id = f.b WHERE f.a = ? ORDER BY p.last_seen DESC LIMIT ${FRIEND_RULES.max}`).bind(season, account).all()).results || [];
  const incoming = (await db.prepare(`SELECT r.id, r.created_at AS request_at, p.*, (SELECT x.partner_dex FROM runs x WHERE x.account_id = p.account_id ORDER BY x.created_at DESC LIMIT 1) AS last_partner FROM friend_requests r JOIN players p ON p.account_id = r.from_id
    WHERE r.to_id = ? AND r.status = 'open' ORDER BY r.id DESC LIMIT 50`).bind(account).all()).results || [];
  const outgoing = (await db.prepare(`SELECT r.id, r.created_at, p.nick, p.account_id FROM friend_requests r JOIN players p ON p.account_id = r.to_id
    WHERE r.from_id = ? AND r.status = 'open' ORDER BY r.id DESC LIMIT 50`).bind(account).all()).results || [];
  // Without a chosen avatar the card shows the partner of the latest run, as profiles do.
  // `uid` is the account id the co-op lobby invites by; a nick is display-only and not an identity.
  const card = p => ({ ...publicPlayer(p), uid: p.account_id, lastSeen: p.last_seen || 0, lastPartner: p.last_partner || 0 });
  const rows = friends.map(p => ({ ...card(p), since: p.since, weekTime: p.week_time || 0 }));
  const listVersion = await friendsListVersion(
    friends.map(p => ({ uid: p.account_id, at: p.since })),
    [...incoming.map(p => ({ uid: p.account_id, at: p.request_at })), ...outgoing.map(p => ({ uid: p.account_id, at: p.created_at }))]);
  return {
    ok: true, max: FRIEND_RULES.max, season, listVersion,
    friends: rows,
    incoming: incoming.map(p => ({ id: p.id, at: p.created_at, ...card(p) })),
    outgoing: outgoing.map(p => ({ id: p.id, at: p.created_at, nick: p.nick, uid: p.account_id }))
  };
}

/* GET /api/friends/board?region=&season=current|all: the leaderboard of this player and their friends (never cached). */
export async function handleFriendsBoard(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(200, { signedIn: false, rows: [] });
    const url = new URL(request.url);
    const region = REGIONS.includes(url.searchParams.get('region')) ? url.searchParams.get('region') : 'kanto';
    const scope = url.searchParams.get('season') === 'all' ? 'all' : seasonOf(now);
    const rows = (await db.prepare(`SELECT b.*, r.partner_dex, p.nick, p.avatar_dex, p.avatar_shiny, p.avatar_art, p.frame FROM best_runs b JOIN players p ON p.account_id = b.account_id JOIN runs r ON r.id = b.run_id
      WHERE b.scope = ? AND b.region = ? AND b.partner = 0 AND p.banned = 0 AND (b.account_id = ? OR b.account_id IN (SELECT f.b FROM friends f WHERE f.a = ?))
      ORDER BY b.time_s DESC, b.kills DESC, b.run_id ASC LIMIT ${FRIEND_RULES.max + 1}`).bind(scope, region, account, account).all()).results || [];
    return json(200, { signedIn: true, region, season: scope, friends: true,
      rows: rows.map((r, i) => ({ rank: i + 1, nick: r.nick, avatarDex: r.avatar_dex || 0, avatarShiny: !!r.avatar_shiny, avatarArt: r.avatar_art || '', frame: r.frame || '', partner: r.partner_dex, time: r.time_s, kills: r.kills, level: r.level, run: r.run_id, mine: r.account_id === account })) });
  } catch (e) { return dbError(e); }
}
