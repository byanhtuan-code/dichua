import { megaLinkStatements } from './c8-mega-link.js';
import { boundedText } from './body-limit.js';
import { walletLinkGuard } from './mega-region-wallet.js';
import { runClearAccountLinkStatements } from './run-clear-account.js';
// 1.15.1: one account in the Telegram Mini App and in the browser. The Mini App and the browser keep separate cookies
// and Google refuses sign-in inside Telegram, so the two accounts are linked with a one-time code:
//   POST /api/link/start            signed in (either side): a code (192 bits, only its SHA-256 is stored, 10 minutes,
//                                   one use) bound to this account, or { linked: true } when it is linked already;
//   GET  /link?c=<code>             the external browser: the code goes into a sealed HttpOnly cookie, never into a URL
//                                   after this, and the player lands on /?link=1 (Google sign-in may come in between);
//   POST /api/link/peek {code?}     both sides of the code (Telegram and browser account) as short summaries;
//                                   /api/link/preview is the same route;
//   POST /api/link/finish {code?, keep: 'tg'|'web'}  the link itself.
// The code comes from the body (Mini App, start_param) or from the /link cookie (browser).
//
// Telegram stays the anchor (tg_<id>), as in server/pt-telegram.js. Progress is never added together:
//   keep 'tg':  account_links(google -> tg) is written; the google_ rows stay in the database as an archive;
//   keep 'web': every tg_<id> row in ACCOUNT_COLUMNS is renamed to arch_tg_<id>_<ts> (kept, never deleted), the
//               google_ rows move to tg_<id>, then the link is written.
// When one account is empty there is no choice: the one with progress stays. Everything happens in one db.batch, so
// a link is all or nothing; the first statements (account_links and link_events primary keys) make a second
// finish of the same pair, a double click or a second tab fail as a whole and answer { already: true }. Gifts (the
// 1.15 mail campaign included), claimed_at, tickets, purchases and stars ride with their own account, so the anchor
// holds the rows of exactly one account afterwards. The anchor's save revision moves past both accounts, so a stale
// tab of either one gets 409 and reconciles instead of writing over the kept progress. link_events keeps save.created of
// the archived line: /api/save refuses that line on the anchor (409 reason 'archived') and tells every device linkedAt.
// Archived and linked Google accounts leave the public and Daily boards (server/public-ranking.js, server/pt-daily.js).
import { clanLinkGate, clanLinkStatements, isClanLinkConflict, clanLinkConflictResponse } from './pt-clans-link.js';
import { rawSessionAccount, seal, unseal, readCookie, sessionCookie, LINK_EVENTS_SCHEMA } from './pt-cloud.js';
import { ensureLinkSchema, ACCOUNT_COLUMNS } from './pt-telegram.js';
import { seasonLinkStatements } from './seasons-sql.js';

export const CODE_TTL_MS = 10 * 60 * 1000;
export const STARTS_PER_WINDOW = 5, TRIES_PER_WINDOW = 30, RATE_WINDOW_MS = 10 * 60 * 1000;
export const LINK_CODES_SCHEMA = Object.freeze([
  `CREATE TABLE IF NOT EXISTS link_codes (code_hash TEXT PRIMARY KEY, owner TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, used_tg TEXT, used_web TEXT)`,
  `CREATE INDEX IF NOT EXISTS link_codes_owner ON link_codes(owner, created_at)`,
  // link_events (server/pt-cloud.js): one row per finished link, the audit trail and the guard that a Telegram anchor
  // is linked once.
  ...LINK_EVENTS_SCHEMA,
  // Failed peek/finish attempts per session account, for the rate limit.
  `CREATE TABLE IF NOT EXISTS link_tries (account_id TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS link_tries_by ON link_tries(account_id, at)`
]);
export const CODE_RE = /^[A-Za-z0-9_-]{32}$/;
export const LINK_RETURN = '/?link=1';
const TG_RE = /^tg_[1-9]\d{0,19}$/, WEB_RE = /^google_[a-f0-9]{64}$/;

const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64url = b => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const codeHash = async code => hex(await crypto.subtle.digest('SHA-256', enc.encode('pt-link-code:' + code)));
export const archiveId = (tg, now) => `arch_${tg}_${now}`;

const ready = new WeakSet();
export async function ensureLinkCodesSchema(db) {
  if (ready.has(db)) return;
  await ensureLinkSchema(db);
  await db.batch(LINK_CODES_SCHEMA.map(s => db.prepare(s)));
  ready.add(db);
}

function json(status, body, cookies = [], extra = {}) {
  const h = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  for (const c of cookies) h.append('Set-Cookie', c);
  return new Response(JSON.stringify(body), { status, headers: h });
}
const originOf = request => { try { return new URL(request.url).origin; } catch { return ''; } };
const linkCookieName = cfg => (cfg.secure ? '__Host-pt_link' : 'pt_link');
const linkCookie = (cfg, value, maxAge) => `${linkCookieName(cfg)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${cfg.secure ? '; Secure' : ''}`;
const clearLink = cfg => linkCookie(cfg, '', 0);
export const linkOn = cfg => !!((cfg.googleEnabled ?? cfg.enabled) && cfg.telegramLogin && cfg.linkCodes);

/* Checks shared by the three POST routes: feature, method, origin, size, session. */
async function gate(request, cfg, now) {
  if (!linkOn(cfg)) return { error: json(404, { error: 'disabled' }) };
  if (request.method !== 'POST') return { error: json(405, { error: 'method' }) };
  if (originOf(request) !== cfg.origin || request.headers.get('Origin') !== cfg.origin) return { error: json(403, { error: 'origin' }) };
  const text = await boundedText(request, 2000);
  if (text === null || text.length > 2000) return { error: json(413, { error: 'too-large' }) };
  let body = {}; try { body = text ? JSON.parse(text) : {}; } catch { body = null; }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: json(400, { error: 'bad-request' }) };
  const cookie = request.headers.get('Cookie');
  const raw = await rawSessionAccount(cfg, cookie, now);
  if (!raw) return { error: json(401, { error: 'signed-out' }) };
  try { await ensureLinkCodesSchema(cfg.db); } catch { return { error: json(503, { error: 'unavailable' }) }; }
  return { body, raw, cookie, db: cfg.db };
}

const linkOf = (db, web) => db.prepare('SELECT tg_id FROM account_links WHERE google_id = ?').bind(web).first();
const anchorOf = (db, tg) => db.prepare('SELECT google_id FROM account_links WHERE tg_id = ? LIMIT 1').bind(tg).first();

/* POST /api/link/start: { ok, code, expiresAt } or { ok, linked: true }. */
export async function handleLinkStart(request, cfg, { now = Date.now() } = {}) {
  const g = await gate(request, cfg, now);
  if (g.error) return g.error;
  const { raw, db } = g;
  try {
    if (WEB_RE.test(raw) ? await linkOf(db, raw) : await anchorOf(db, raw)) return json(200, { ok: true, linked: true });
    const r = await db.prepare('SELECT COUNT(*) AS n FROM link_codes WHERE owner = ? AND created_at > ?').bind(raw, now - RATE_WINDOW_MS).first();
    if ((Number(r && r.n) || 0) >= STARTS_PER_WINDOW) return json(429, { error: 'rate' });
    const code = b64url(crypto.getRandomValues(new Uint8Array(24)));
    await db.prepare('INSERT INTO link_codes(code_hash, owner, created_at, expires_at) VALUES(?, ?, ?, ?)').bind(await codeHash(code), raw, now, now + CODE_TTL_MS).run();
    return json(200, { ok: true, code, expiresAt: now + CODE_TTL_MS });
  } catch { return json(503, { error: 'unavailable' }); }
}

/* GET /link?c=<code>: keeps the code in a sealed cookie and opens the game on /?link=1 (no code in the address). */
export async function handleLinkPage(request, cfg, { now = Date.now() } = {}) {
  const head = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' };
  const go = (path, cookies = []) => { const h = new Headers({ ...head, Location: path }); for (const c of cookies) h.append('Set-Cookie', c); return new Response(null, { status: 302, headers: h }); };
  if (!linkOn(cfg) || originOf(request) !== cfg.origin) return go('/');
  const code = new URL(request.url).searchParams.get('c') || '';
  if (!CODE_RE.test(code)) return go(LINK_RETURN, [clearLink(cfg)]);
  const sealed = await seal(cfg.sessionSecret, 'link', { c: code, e: now + CODE_TTL_MS });
  return go(LINK_RETURN, [linkCookie(cfg, sealed, CODE_TTL_MS / 1000)]);
}

async function tooMany(db, raw, now) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM link_tries WHERE account_id = ? AND at > ?').bind(raw, now - RATE_WINDOW_MS).first();
  return (Number(r && r.n) || 0) >= TRIES_PER_WINDOW;
}
const noteTry = (db, raw, now) => db.prepare('INSERT INTO link_tries(account_id, at) VALUES(?, ?)').bind(raw, now).run().catch(() => null);

/* The two accounts of this request's code: { tg, web, hash } or { already } or { error: Response }. Every failure is
   counted for the rate limit. reason is a detail for logs and tests; error keeps the client's short codes. */
async function sides(g, cfg, now) {
  const { body, raw, cookie, db } = g;
  if (await tooMany(db, raw, now)) return { error: json(429, { error: 'rate' }) };
  const bad = async (status, error, reason) => { await noteTry(db, raw, now); return { error: json(status, { error, reason }) }; };
  let code = typeof body.code === 'string' && body.code ? body.code : '';
  if (!code) { const s = await unseal(cfg.sessionSecret, 'link', readCookie(cookie, linkCookieName(cfg)), now); code = s && typeof s.c === 'string' ? s.c : ''; }
  if (!code) return bad(400, 'code', 'missing');
  if (!CODE_RE.test(code)) return bad(400, 'code', 'format');
  const hash = await codeHash(code);
  const row = await db.prepare('SELECT owner, expires_at, used_at, used_tg, used_web FROM link_codes WHERE code_hash = ?').bind(hash).first();
  if (!row) return bad(400, 'code', 'not-found');
  if (row.owner === raw) return bad(400, 'code', 'own');
  const pair = [row.owner, raw], tg = pair.find(x => TG_RE.test(x)), web = pair.find(x => WEB_RE.test(x));
  if (!tg || !web) return bad(400, 'code', 'same-type');
  if (row.used_at) return row.used_tg === tg && row.used_web === web ? { already: true, tg, web } : bad(400, 'used', 'used');
  if (!(row.expires_at > now)) return bad(400, 'expired', 'expired');
  const link = await linkOf(db, web);
  if (link) return link.tg_id === tg ? { already: true, tg, web } : bad(409, 'linked', 'web-linked');
  if (await anchorOf(db, tg)) return bad(409, 'linked', 'tg-linked');
  return { tg, web, hash };
}

/* save.created of an account's cloud copy (the identity of its save line), or null. */
async function createdOf(db, account) {
  const row = await db.prepare('SELECT save FROM saves WHERE account_id = ?').bind(account).first().catch(() => null);
  let c = null; try { c = row ? Number(JSON.parse(row.save).created) : null; } catch { c = null; }
  return Number.isSafeInteger(c) && c > 0 ? c : null;
}

/* What the confirmation screen shows of one account. empty follows the client's hasProgress (js/core/cloud.js). */
async function summary(db, account) {
  const row = await db.prepare('SELECT save FROM saves WHERE account_id = ?').bind(account).first().catch(() => null);
  const p = await db.prepare('SELECT nick FROM players WHERE account_id = ?').bind(account).first().catch(() => null);
  let s = null; try { s = row ? JSON.parse(row.save) : null; } catch { s = null; }
  const st = (s && s.stats) || {}, n = v => (Number.isFinite(+v) ? +v : 0);
  const progress = !!(s && (s.partner || n(st.runs) > 0 || Object.keys(s.owned || {}).length));
  return { nick: (p && p.nick) || '', level: n(st.bestLevel), stars: n(s && s.stars), dust: n(s && s.coins), caught: Object.keys((s && s.owned) || {}).length,
           runs: n(st.runs), bestTime: n(st.bestTime), bestLevel: n(st.bestLevel), empty: !progress };
}

/* The session of the anchor for a browser that is still signed in as the Google account, and the cleared code cookie. */
async function settle(cfg, raw, tg, now) {
  const out = [clearLink(cfg)];
  if (raw !== tg) out.push(await sessionCookie(cfg, tg, now));
  return out;
}

/* POST /api/link/peek (and /api/link/preview): { ok, tg, web } or { ok, already: true }. */
export async function handleLinkPeek(request, cfg, { now = Date.now() } = {}) {
  const g = await gate(request, cfg, now);
  if (g.error) return g.error;
  try {
    const s = await sides(g, cfg, now);
    if (s.error) return s.error;
    if (s.already) return json(200, { ok: true, already: true });
    const clanError = await clanLinkGate(g.db, {tg:s.tg,web:s.web}); if(clanError)return clanError;
    return json(200, { ok: true, tg: await summary(g.db, s.tg), web: await summary(g.db, s.web) });
  } catch { return json(503, { error: 'unavailable' }); }
}

/* The statements of one link, in one batch. tables: the tables that exist (a missing table would fail the batch). */
export function linkStatements(db, { tg, web, keep, hash, now, tables, archivedCreated = null }) {
  const arch = keep === 'web' ? archiveId(tg, now) : web;
  // Credential ownership follows the canonical identity, never the discarded gameplay line.
  const authTables = new Set(['password_credentials', 'password_transfers']);
  const cols = ACCOUNT_COLUMNS.filter(([t]) => tables.has(t) && !authTables.has(t));
  const list = [
    walletLinkGuard(db,[tg,web],tables.has('a2_wallet')),
    // Plain INSERTs: a second finish of the same Google or Telegram account fails here and the whole batch rolls back.
    db.prepare('INSERT INTO account_links(google_id, tg_id, linked_at) VALUES(?, ?, ?)').bind(web, tg, now),
    db.prepare('INSERT INTO link_events(tg_id, google_id, keep, archive_id, archived_created, code_hash, at) VALUES(?, ?, ?, ?, ?, ?, ?)').bind(tg, web, keep, arch, archivedCreated, hash, now),
    db.prepare('UPDATE link_codes SET used_at = ?, used_tg = ?, used_web = ? WHERE code_hash = ? AND used_at IS NULL').bind(now, tg, web, hash)
  ];
  if (keep === 'web') {
    for (const [t, c] of cols) list.push(db.prepare(`UPDATE ${t} SET ${c} = ? WHERE ${c} = ?`).bind(arch, tg));
    for (const [t, c] of cols) list.push(db.prepare(`UPDATE ${t} SET ${c} = ? WHERE ${c} = ?`).bind(tg, web));
  }
  // T041: unclaimed season mail and season grants of the archived side follow the kept account (no-op before 0056).
  list.push(...seasonLinkStatements(db, { tg, from: keep === 'web' ? arch : web, tables }));
  if (tables.has('run_clear_streaks')) {
    list.push(...runClearAccountLinkStatements(db, { target: tg, source: web, keep: keep === 'web' ? 'source' : 'target', now }));
  }
  // Plain UPDATE: two password owners are an explicit conflict, so the entire link rolls back.
  for (const table of authTables) {
    if (tables.has(table)) list.push(db.prepare(`UPDATE ${table} SET account_id = ? WHERE account_id = ?`).bind(tg, web));
  }
  // The anchor's revision moves past both accounts' revisions (stale tabs of either one get 409).
  if (tables.has('saves')) {
    list.push(db.prepare('UPDATE saves SET rev = MAX(rev, COALESCE((SELECT s.rev FROM saves s WHERE s.account_id = ?), 0)) + 1 WHERE account_id = ?').bind(arch, tg));
  }
  const clans=clanLinkStatements(db,{tg,web,tables});
  const mega=megaLinkStatements(db,{canonical:tg,chosen:keep==='web'?web:tg,loser:keep==='web'?tg:web,archive:arch,now,tables,proof:{kind:'tg',id:hash}});
  return { list:[...mega.before,...clans.before,...list,...clans.after,...mega.after], arch };
}

/* POST /api/link/finish {code?, keep}: { ok, keep } or { ok, already: true }. */
export async function handleLinkFinish(request, cfg, { now = Date.now() } = {}) {
  const g = await gate(request, cfg, now);
  if (g.error) return g.error;
  const { db, raw, body } = g;
  try {
    const s = await sides(g, cfg, now);
    if (s.error) return s.error;
    if (s.already) return json(200, { ok: true, already: true }, await settle(cfg, raw, s.tg, now));
    const clanError = await clanLinkGate(db, {tg:s.tg,web:s.web}); if(clanError)return clanError;
    if (body.keep !== 'tg' && body.keep !== 'web') return json(400, { error: 'keep' });
    // With one empty account there is no choice: the account with progress stays (both empty: the Telegram anchor).
    const [t, w] = [await summary(db, s.tg), await summary(db, s.web)];
    const keep = t.empty && w.empty ? 'tg' : t.empty !== w.empty ? (t.empty ? 'web' : 'tg') : body.keep;
    const tables = new Set(((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results || []).map(r => r.name));
    // The archived line is recognised by its save.created; when both lines share it (one save once copied into both
    // accounts) nothing is recorded, since that value would also match the kept progress.
    const [lost, kept] = keep === 'web' ? [await createdOf(db, s.tg), await createdOf(db, s.web)] : [await createdOf(db, s.web), await createdOf(db, s.tg)];
    const archivedCreated = lost != null && lost !== kept ? lost : null;
    const { list } = linkStatements(db, { ...s, keep, now, tables, archivedCreated });
    try { await db.batch(list); }
    catch (e) {
      // A parallel finish (double click, second tab) won the primary keys: answer from the state it left.
      const again = await sides(g, cfg, now);
      if (again.already) return json(200, { ok: true, already: true }, await settle(cfg, raw, again.tg, now));
      if (isClanLinkConflict(e)) return clanLinkConflictResponse();
      if (again.error) return again.error;
      throw e;
    }
    return json(200, { ok: true, keep }, await settle(cfg, raw, s.tg, now));
  } catch { return json(503, { error: 'unavailable' }); }
}

