// 1.3 trades: players swap copies of Pokémon through the mail, asynchronously, only between Google accounts.
// Copies follow the 1.0 hotfix (R14): save.owned[dex] / save.shiny[dex] carry got, out, used and rec, n = got - out - used - rec, entries without
// the fields count as one copy. A side may only offer species with n >= 2, so the last copy never leaves.
// Acceptance runs on the server in one D1 batch (a transaction): both cloud saves are read, checked, changed (out++ on the
// giving side, got++ on the receiving side, recycling ignored) and written with rev + 1, guarded by the revs that were read.
import { json, soft, body, gameContext, playerRow, cloudSave, isAdmin, dbError } from './pt-game.js';
import { archivedLine, archivedReply } from './pt-cloud.js';
import { LEGENDARY } from './legendary.js';
import { envStr } from './env.js';
import { tradeShinyEnabled } from './trade-shiny-policy.js';

export const TRADE_SCHEMA = Object.freeze([
  `CREATE TABLE IF NOT EXISTS trades (id INTEGER PRIMARY KEY AUTOINCREMENT, from_id TEXT, to_id TEXT, give TEXT, want TEXT, status TEXT, parent_id INTEGER, created_at INTEGER, closed_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS trades_to ON trades(to_id, status)`,
  `CREATE INDEX IF NOT EXISTS trades_from ON trades(from_id, status)`
]);
export const TRADE_RULES = Object.freeze({ minAgeMs: 3 * 86400000, minRuns: 10, perDayAccepted: 5, openOutgoing: 10, ttlMs: 3 * 86400000, maxItems: 3 });
const MAX_DEX = 1025;

const ready = new WeakSet();
async function ensure(db) { if (ready.has(db)) return; await db.batch(TRADE_SCHEMA.map(s => db.prepare(s))); ready.add(db); }

/* Free copies of one species (shiny separately): n = got - out - used - rec. Stars and manual recycling spend
   independent counters; neither can be traded again. */
export function copies(save, dex, shiny) {
  const e = save && (shiny ? save.shiny : save.owned) && (shiny ? save.shiny : save.owned)[dex];
  if (!e) return 0;
  const int = (v, d) => (Number.isSafeInteger(v) ? v : d);
  return Math.max(0, int(e.got, 1) - int(e.out, 0) - int(e.used, 0) - int(e.rec, 0));
}
function give1(save, dex, shiny) {
  const box = shiny ? save.shiny : save.owned, e = box[dex];
  e.got = Number.isSafeInteger(e.got) ? e.got : 1; e.out = (Number.isSafeInteger(e.out) ? e.out : 0) + 1;
}
function get1(save, dex, shiny, now) {
  save.owned = save.owned || {}; save.shiny = save.shiny || {};
  const box = shiny ? save.shiny : save.owned;
  // tin counts the copies that came from trades, so the server can recount got later (old saves, admin reverts).
  if (!box[dex]) box[dex] = { at: now, from: 'trade', got: 1, out: 0, tin: 1 };
  else {
    const e = box[dex];
    e.got = (Number.isSafeInteger(e.got) ? e.got : 1) + 1; e.out = Number.isSafeInteger(e.out) ? e.out : 0;
    e.tin = (Number.isSafeInteger(e.tin) ? e.tin : 0) + 1;
  }
  // A shiny copy also counts as owning the species.
  if (shiny && !save.owned[dex]) save.owned[dex] = { at: now, from: 'trade' };
}

/* A clean list of 1-3 distinct {dex, shiny} items, or null. */
function cleanList(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > TRADE_RULES.maxItems) return null;
  const out = [], seen = new Set();
  for (const x of v) {
    if (!x || !Number.isSafeInteger(x.dex) || x.dex < 1 || x.dex > MAX_DEX) return null;
    const k = x.dex + (x.shiny ? 's' : '');
    if (seen.has(k)) return null;
    seen.add(k); out.push({ dex: x.dex, shiny: x.shiny === true });
  }
  return out;
}
/* One id form for every favorite entry (legacy number or numeric string, or the picker's { dex, shiny } object); the species is favorite
   whatever the shiny flag. Anything else normalizes to 0 and matches nothing. Mirrors js/systems/copies.js favoriteId. */
export function favoriteId(entry) {
  const raw = entry !== null && typeof entry === 'object' ? entry.dex : entry;
  const n = typeof raw === 'string' && /^[0-9]{1,9}$/.test(raw) ? Number(raw) : raw;
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}
/* Favorite by the PC heart or a profile slot. A favorite is never given away in a trade. The partner is not a favorite here. */
export function isFavorite(save, dex) {
  const id = favoriteId(dex);
  if (!id || !save || typeof save !== 'object') return false;
  return !!(save.fav && save.fav[id] && save.fav[id].on) ||
    !!(save.profile && Array.isArray(save.profile.favs) && save.profile.favs.some(f => favoriteId(f) === id));
}
/* Why a list cannot be offered from this save (empty when fine). */
function listProblem(save, list) {
  for (const x of list) {
    if (LEGENDARY.has(x.dex)) return 'legendary';
    if (isFavorite(save, x.dex)) return 'favorite';
    if (copies(save, x.dex, x.shiny) < 2) return 'last-copy';
  }
  return null;
}

// PT_TRADE_TEST=1 (local test server only) waives the account age and run count.
const rulesFor = env => envStr(env, 'PT_TRADE_TEST') === '1' ? { ...TRADE_RULES, minAgeMs: 0, minRuns: 0 } : TRADE_RULES;
async function eligibility(db, p, now, R = TRADE_RULES) {
  if (p.banned) return { error: 'banned' };
  const age = now - (p.created_at || now), runs = await db.prepare("SELECT COUNT(*) AS n FROM runs WHERE account_id = ? AND flags = ''").bind(p.account_id).first();
  const n = Number(runs && runs.n) || 0;
  if (age < R.minAgeMs || n < R.minRuns) {
    return { error: 'too-new', days: Math.max(0, Math.ceil((R.minAgeMs - age) / 86400000)), runs: Math.max(0, R.minRuns - n) };
  }
  return null;
}
const expireOld = (db, now) => db.prepare("UPDATE trades SET status = 'expired', closed_at = ? WHERE status = 'open' AND created_at < ?").bind(now, now - TRADE_RULES.ttlMs).run();

/* POST /api/trade {to: nick, give: [{dex, shiny}], want: [{dex, shiny}], parent?}: a new offer, or a counter-offer to parent. */
export async function handleTradeCreate(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    await ensure(db);
    const me = await playerRow(db, account); if (!me) return soft('no-nick');
    const el = await eligibility(db, me, now, rulesFor(env)); if (el) return json(200, { ok: false, ...el });
    const b = await body(request); if (!b) return json(400, { error: 'bad-body' });
    const give = cleanList(b.give), want = cleanList(b.want);
    if (!give || !want) return soft('bad-list');
    // 1:1 by count, shiny only for shiny: no one-way gifts, no farming accounts.
    if (give.length !== want.length || give.filter(x => x.shiny).length !== want.filter(x => x.shiny).length) return soft('uneven');
    let other;
    if (b.parent) {
      const parent = await db.prepare("SELECT * FROM trades WHERE id = ? AND to_id = ? AND status = 'open'").bind(Number(b.parent), account).first();
      if (!parent) return soft('no-parent');
      other = await db.prepare('SELECT * FROM players WHERE account_id = ?').bind(parent.from_id).first();
    } else other = await db.prepare('SELECT * FROM players WHERE nick = ?').bind(String(b.to || '').slice(0, 32)).first();
    if (!other) return soft('no-player');
    if (other.account_id === account) return soft('self');
    if (other.banned) return soft('banned');
    const open = await db.prepare("SELECT COUNT(*) AS n FROM trades WHERE from_id = ? AND status = 'open' AND created_at >= ?").bind(account, now - TRADE_RULES.ttlMs).first();
    if ((Number(open && open.n) || 0) >= TRADE_RULES.openOutgoing) return soft('too-many-open');
    const mine = await cloudSave(db, account), theirs = await cloudSave(db, other.account_id);
    const p1 = listProblem(mine, give); if (p1) return soft('give-' + p1);
    const p2 = listProblem(theirs, want); if (p2) return soft('want-' + p2);
    const stmts = [db.prepare('INSERT INTO trades(from_id, to_id, give, want, status, parent_id, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)')
      .bind(account, other.account_id, JSON.stringify(give), JSON.stringify(want), 'open', b.parent ? Number(b.parent) : null, now)];
    // A counter-offer closes the offer it answers.
    if (b.parent) stmts.push(db.prepare("UPDATE trades SET status = 'declined', closed_at = ? WHERE id = ? AND status = 'open'").bind(now, Number(b.parent)));
    const r = await db.batch(stmts);
    return json(200, { ok: true, id: r[0].meta && r[0].meta.last_row_id });
  } catch (e) { return dbError(e); }
}

/* GET /api/trades: open incoming and outgoing offers and the last 20 closed ones, with nicks. */
export async function handleTradeList(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    await ensure(db);
    const me = await playerRow(db, account); if (!me) return soft('no-nick');
    const rows = (await db.prepare(`SELECT t.*, a.nick AS from_nick, b.nick AS to_nick FROM trades t LEFT JOIN players a ON a.account_id = t.from_id LEFT JOIN players b ON b.account_id = t.to_id
      WHERE (t.from_id = ? OR t.to_id = ?) AND (t.status = 'open' OR t.closed_at > ?) ORDER BY t.id DESC LIMIT 60`).bind(account, account, now - 30 * 86400000).all()).results || [];
    const out = r => ({ id: r.id, from: r.from_nick, to: r.to_nick, give: JSON.parse(r.give), want: JSON.parse(r.want), status: r.status === 'open' && r.created_at < now - TRADE_RULES.ttlMs ? 'expired' : r.status,
      at: r.created_at, closedAt: r.closed_at || 0, mine: r.from_id === account, expires: r.created_at + TRADE_RULES.ttlMs, parent: r.parent_id || 0 });
    const list = rows.map(out);
    const el = await eligibility(db, me, now, rulesFor(env));
    return json(200, { ok: true, incoming: list.filter(t => !t.mine && t.status === 'open'), outgoing: list.filter(t => t.mine && t.status === 'open'),
      history: list.filter(t => t.status !== 'open').slice(0, 20), eligible: !el, ...(el ? { wait: el } : {}),
      ...(tradeShinyEnabled(env) ? { shinyLast: true } : {}) });
  } catch (e) { return dbError(e); }
}

/* GET /api/trade/offerable?nick=: species that player can give (n >= 2, not legendary). Only names and counts leave the server.
   1.41.9c TRADE_SHINY (off by default): a shiny with exactly one free copy is listed too, as last:true, so the
   offer window can show the last-shiny rule instead of hiding the species. It stays unofferable either way. */
export async function handleOfferable(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    const nick = new URL(request.url).searchParams.get('nick') || '';
    const p = await db.prepare('SELECT account_id, nick, banned FROM players WHERE nick = ?').bind(nick.slice(0, 32)).first();
    if (!p || p.banned) return soft('no-player');
    const save = await cloudSave(db, p.account_id);
    const showLast = tradeShinyEnabled(env);
    const list = [];
    for (const shiny of [false, true]) for (const dex of Object.keys((save && (shiny ? save.shiny : save.owned)) || {}).map(Number)) {
      const n = copies(save, dex, shiny);
      if (!LEGENDARY.has(dex) && !isFavorite(save, dex) && (n >= 2 || (showLast && shiny && n === 1))) {
        const item = { dex, shiny, n };
        if (showLast && shiny) item.last = n < 2;        // The receiver's last shiny is not offered, only shown as locked.
        list.push(item);
      }
    }
    return json(200, { ok: true, nick: p.nick, list, ...(showLast ? { shinyLast: true } : {}) });
  } catch (e) { return dbError(e); }
}

/* POST /api/trade/<id>/accept {created} | decline. Accept is atomic and re-checks both saves; a changed save makes the offer stale. */
export async function handleTradeAction(request, env, id, action, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    await ensure(db);
    const t = await db.prepare('SELECT * FROM trades WHERE id = ?').bind(Number(id)).first();
    if (!t || (t.to_id !== account && !(action === 'decline' && t.from_id === account))) return soft('no-trade');
    if (t.status !== 'open') return soft('closed');
    if (t.created_at < now - TRADE_RULES.ttlMs) { await expireOld(db, now); return soft('expired'); }
    if (action === 'decline') {
      await db.prepare("UPDATE trades SET status = 'declined', closed_at = ? WHERE id = ? AND status = 'open'").bind(now, t.id).run();
      return json(200, { ok: true, status: 'declined' });
    }
    if (action !== 'accept') return json(404, { error: 'action' });
    // 1.15.1 (P2-3): an accept from the line a link archived leaves the trade open for the kept line.
    const b = await body(request), gone = await archivedLine(db, account, b && b.created);
    if (gone) return json(409, archivedReply(gone));
    const me = await playerRow(db, account), them = await playerRow(db, t.from_id);
    if (!me || !them || them.banned) return soft('no-player');
    const el = await eligibility(db, me, now, rulesFor(env)); if (el) return json(200, { ok: false, ...el });
    for (const who of [account, t.from_id]) {
      const n = await db.prepare("SELECT COUNT(*) AS n FROM trades WHERE status = 'accepted' AND closed_at > ? AND (from_id = ? OR to_id = ?)").bind(now - 86400000, who, who).first();
      if ((Number(n && n.n) || 0) >= TRADE_RULES.perDayAccepted) return soft(who === account ? 'daily-limit' : 'their-daily-limit');
    }
    // One statement reads the trade status and both saves in the same snapshot. A second accept that arrives
    // after the winner commits therefore sees either open with pre-trade revs (its guarded writes then do nothing)
    // or accepted with post-trade revs (it stops here), so it cannot apply the swap twice even in the same millisecond.
    const pair = await db.prepare(`SELECT t.status AS trade_status, f.save AS from_save, f.rev AS from_rev, z.save AS to_save, z.rev AS to_rev
      FROM trades t LEFT JOIN saves f ON f.account_id = t.from_id LEFT JOIN saves z ON z.account_id = t.to_id WHERE t.id = ?`).bind(t.id).first();
    if (!pair || pair.trade_status !== 'open') return soft('closed');
    const give = JSON.parse(t.give), want = JSON.parse(t.want);
    const sFrom = pair.from_save && JSON.parse(pair.from_save), sTo = pair.to_save && JSON.parse(pair.to_save);
    // The saves may have changed since the offer: without the copies it is stale for both.
    if (!sFrom || !sTo || listProblem(sFrom, give) || listProblem(sTo, want)) {
      await db.prepare("UPDATE trades SET status = 'stale', closed_at = ? WHERE id = ? AND status = 'open'").bind(now, t.id).run();
      return soft('stale');
    }
    for (const x of give) { give1(sFrom, x.dex, x.shiny); get1(sTo, x.dex, x.shiny, now); }
    for (const x of want) { give1(sTo, x.dex, x.shiny); get1(sFrom, x.dex, x.shiny, now); }
    sFrom.updated = now; sTo.updated = now;
    const revFrom = pair.from_rev, revTo = pair.to_rev;
    // The status flips first and only if both revs are still the ones read; the save writes follow only if it flipped.
    const flipped = 'EXISTS (SELECT 1 FROM trades WHERE id = ? AND status = \'accepted\' AND closed_at = ?)';
    await db.batch([
      db.prepare(`UPDATE trades SET status = 'accepted', closed_at = ? WHERE id = ? AND status = 'open'
        AND (SELECT rev FROM saves WHERE account_id = ?) = ? AND (SELECT rev FROM saves WHERE account_id = ?) = ?`).bind(now, t.id, t.from_id, revFrom, t.to_id, revTo),
      db.prepare(`UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND ${flipped}`).bind(JSON.stringify(sFrom), now, t.from_id, revFrom, t.id, now),
      db.prepare(`UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND ${flipped}`).bind(JSON.stringify(sTo), now, t.to_id, revTo, t.id, now)
    ]);
    const done = await db.prepare('SELECT status FROM trades WHERE id = ?').bind(t.id).first();
    if (!done || done.status !== 'accepted') return soft('busy');        // A save moved meanwhile; the player can try again.
    return json(200, { ok: true, status: 'accepted', rev: revTo + 1 });
  } catch (e) { return dbError(e); }
}

/* Admin: list trades (optionally for one nick) and revert an accepted one (out and got back on both sides). */
export async function adminTrades(db, b, now) {
  await ensure(db);
  if (b.revert) {
    // The trade row and both saves come from one snapshot: a concurrent revert cannot undo the same accepted
    // trade twice, and the revs below are the pre-revert ones its guarded writes must still match.
    const pair = await db.prepare(`SELECT t.*, f.save AS from_save, f.rev AS from_rev, z.save AS to_save, z.rev AS to_rev
      FROM trades t LEFT JOIN saves f ON f.account_id = t.from_id LEFT JOIN saves z ON z.account_id = t.to_id WHERE t.id = ?`).bind(Number(b.revert)).first();
    if (!pair || pair.status !== 'accepted') return { ok: false, error: 'not-accepted' };
    const t = pair;
    if (!pair.from_save || !pair.to_save) return { ok: false, error: 'no-save' };
    const sA = JSON.parse(pair.from_save), sZ = JSON.parse(pair.to_save);
    const undoOut = (s, x) => { const e = (x.shiny ? s.shiny : s.owned || {})[x.dex]; if (e && e.out > 0) e.out--; };
    const undoGot = (s, x) => {
      const e = (x.shiny ? s.shiny : s.owned || {})[x.dex];
      if (e && (e.got ?? 1) > 0) e.got = (e.got ?? 1) - 1;
      if (e && e.tin > 0) e.tin--;
    };
    for (const x of JSON.parse(t.give)) { undoOut(sA, x); undoGot(sZ, x); }
    for (const x of JSON.parse(t.want)) { undoOut(sZ, x); undoGot(sA, x); }
    sA.updated = now; sZ.updated = now;
    const flipped = "EXISTS (SELECT 1 FROM trades WHERE id = ? AND status = 'reverted' AND closed_at = ?)";
    await db.batch([
      db.prepare(`UPDATE trades SET status = 'reverted', closed_at = ? WHERE id = ? AND status = 'accepted'
        AND (SELECT rev FROM saves WHERE account_id = ?) = ? AND (SELECT rev FROM saves WHERE account_id = ?) = ?`).bind(now, t.id, t.from_id, pair.from_rev, t.to_id, pair.to_rev),
      db.prepare(`UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND ${flipped}`).bind(JSON.stringify(sA), now, t.from_id, pair.from_rev, t.id, now),
      db.prepare(`UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND ${flipped}`).bind(JSON.stringify(sZ), now, t.to_id, pair.to_rev, t.id, now)
    ]);
    const done = await db.prepare('SELECT status FROM trades WHERE id = ?').bind(t.id).first();
    return done && done.status === 'reverted' ? { ok: true } : { ok: false, error: 'busy' };
  }
  const where = b.nick ? 'WHERE a.nick = ? OR z.nick = ?' : '';
  const q = db.prepare(`SELECT t.id, t.give, t.want, t.status, t.created_at, t.closed_at, a.nick AS from_nick, z.nick AS to_nick FROM trades t
    LEFT JOIN players a ON a.account_id = t.from_id LEFT JOIN players z ON z.account_id = t.to_id ${where} ORDER BY t.id DESC LIMIT 200`);
  return { ok: true, trades: (await (b.nick ? q.bind(String(b.nick), String(b.nick)) : q).all()).results || [] };
}
/* Every uploaded save passes here (PUT /api/save). The accepted trades in the table are the truth for traded copies:
   - out = copies given away in trades (nothing else gives copies away);
   - tin = copies received in trades; got is moved by the difference between the save's tin and the table.
   So an old save from another device can neither keep a copy it traded away nor lose one it received, and a trade
   reverted by an admin is undone on every device. Returns [dex, shiny, got, out, tin] for each changed entry. */
export async function fixTradedCopies(db, account, save, previous = null) {
  await ensure(db);
  const rows = (await db.prepare("SELECT from_id, give, want FROM trades WHERE status = 'accepted' AND (from_id = ? OR to_id = ?)").bind(account, account).all()).results || [];
  const given = new Map(), got = new Map();
  const add = (m, x) => { const k = x.dex + (x.shiny ? 's' : ''); m.set(k, (m.get(k) || 0) + 1); };
  for (const t of rows) {
    const mine = t.from_id === account;
    for (const x of JSON.parse(mine ? t.give : t.want)) add(given, x);
    for (const x of JSON.parse(mine ? t.want : t.give)) add(got, x);
  }
  const fixed = [], now = Date.now();
  save.owned = save.owned && typeof save.owned === 'object' ? save.owned : {};
  save.shiny = save.shiny && typeof save.shiny === 'object' ? save.shiny : {};
  for (const shiny of [false, true]) {
    const box = shiny ? save.shiny : save.owned, sfx = shiny ? 's' : '';
    const keys = new Set(Object.keys(box));
    for (const k of [...given.keys(), ...got.keys()]) if (k.endsWith('s') === shiny) keys.add(String(parseInt(k, 10)));
    for (const d of keys) {
      const wantOut = given.get(d + sfx) || 0, wantIn = got.get(d + sfx) || 0;
      let e = box[d];
      if (!e || typeof e !== 'object') {
        if (!wantIn) continue;
        e = box[d] = { at: now, from: 'trade', got: 0, out: 0, tin: 0 };       // Received in a trade this save never saw.
        if (shiny && !save.owned[d]) save.owned[d] = { at: now, from: 'trade' };
      }
      const out = Number.isSafeInteger(e.out) ? e.out : 0, tin = Number.isSafeInteger(e.tin) ? e.tin : 0;
      if (out === wantOut && tin === wantIn) continue;
      e.got = Math.max(0, (Number.isSafeInteger(e.got) ? e.got : 1) + wantIn - tin);
      e.out = wantOut; e.tin = wantIn;
      fixed.push([Number(d), shiny, e.got, e.out, e.tin]);
    }
  }
  // Reject incompatible clients rather than silently restoring counters next to already-awarded dust.
  for (const coll of ['owned', 'shiny']) {
    for (const d of new Set([...Object.keys(save[coll] || {}), ...Object.keys(previous && previous[coll] || {})])) {
      const e = save[coll][d], old = previous && previous[coll] && previous[coll][d];
      const before = old && Number.isSafeInteger(old.rec) && old.rec >= 0 ? old.rec : 0;
      const rec = e && e.rec != null ? e.rec : 0;
      const increasing = rec > before;
      // Star investment is a spend like recycling: it must not take the last copy. The previous gate only looked
      // at saves that had recycled before, so a device could invest a copy already given away in a trade.
      const usedBefore = old && Number.isSafeInteger(old.used) && old.used >= 0 ? old.used : 0;
      const usedNow = e && Number.isSafeInteger(e.used) && e.used >= 0 ? e.used : 0;
      const spentStars = usedNow > usedBefore;
      const protectedDex = String(save.partner) === d || isFavorite(save, d);
      if (!Number.isSafeInteger(rec) || rec < before || rec < 0 ||
          (increasing && (save.pcVersion !== 1 || protectedDex)) ||
          ((increasing || spentStars) && copies(save, +d, coll === 'shiny') < 1)) {
        throw Object.assign(new Error('PC client update required'), { pcConflict: true });
      }
    }
  }
  return fixed;
}

export { isAdmin };
