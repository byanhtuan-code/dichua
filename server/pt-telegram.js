// Sign-in through Telegram (1.7, T1): POST /api/tg/login {initData}. The Mini App's signed initData is checked on the
// server with Telegram's algorithm (key = HMAC_SHA256("WebAppData", TG_BOT_TOKEN)); initDataUnsafe never decides
// anything. The account is tg_<user.id> and gets the same sealed session cookie as a Google account, so nick,
// leaderboard, mail and promo codes work unchanged.
//
// Google link: when this browser is already signed in with Google, the Google account is linked to the Telegram one in
// account_links (Telegram is the anchor; a later Google sign-in of that account opens tg_<id>). Progress is never added
// together: an empty Telegram account takes over the whole Google account; otherwise only the link is written and the
// browser's usual cloud reconcile (js/core/cloud.js) lets the player choose between this device's save and the cloud one.
//
// Variable: TG_BOT_TOKEN (the game bot, Cloudflare secret). Without it /api/config answers telegramLogin:false.
import { rawSessionAccount, seal, LINK_EVENTS_SCHEMA } from './pt-cloud.js';
import { envStr } from './env.js';
import { DUEL_ACCOUNT_COLUMNS } from './duel-account.js';
import { SEASON_ACCOUNT_COLUMNS } from './seasons-sql.js';
import { REGION_FINAL_ACCOUNT_COLUMNS } from './region-final-account.js';
import { megaLinkStatements } from './c8-mega-link.js';
import { walletLinkGuard, walletExists } from './mega-region-wallet.js';
import { runClearInstalled, runClearAccountLinkStatements } from './run-clear-account.js';

export const INIT_DATA_MAX_AGE_S = 3600, INIT_DATA_SKEW_S = 300;
export const LINK_SCHEMA = Object.freeze([
  `CREATE TABLE IF NOT EXISTS account_links (google_id TEXT PRIMARY KEY, tg_id TEXT NOT NULL, linked_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS account_links_tg ON account_links(tg_id)`
]);
// Every column that holds an account id; used to hand an entire Google account to an empty Telegram account.
export const ACCOUNT_COLUMNS = Object.freeze([
  ['password_credentials', 'account_id'], ['password_transfers', 'account_id'],
  ['saves', 'account_id'], ['players', 'account_id'], ['runs', 'account_id'], ['best_runs', 'account_id'], ['promo_redemptions', 'account_id'],
  ['gifts', 'account_id'], ['reports', 'reporter'], ['attempts', 'account_id'], ['friends', 'a'], ['friends', 'b'],
  ['friend_requests', 'from_id'], ['friend_requests', 'to_id'], ['daily_runs', 'account_id'], ['trades', 'from_id'], ['trades', 'to_id'],
  // 1.15 event (server/pt-event.js): runs, progress and claims move with the account like everything else.
  ['event_runs', 'account_id'], ['event_players', 'account_id'], ['event_claims', 'account_id'],
  // 1.2: the Discord link, its first-link reward ledger and the Season Top role ledger travel with the account.
  ['discord_links', 'account_id'], ['discord_link_rewards', 'account_id'], ['discord_season_roles', 'account_id'],
  // D-46: the one-time nick change (server/nick-history.js) moves together with players.
  ['nick_history', 'account_id'],
  // Duel v1 (server/duel-account.js): week, season and frozen period rows, plus both sides of a match.
  ...DUEL_ACCOUNT_COLUMNS,
  // T041 seasons (migration 0056): frozen own rows, grants and per-member clan season rows move with the account.
  ...SEASON_ACCOUNT_COLUMNS,
  // T040 region final bosses (server/region-final-account.js): defeat records, phase marks and win marks.
  ...REGION_FINAL_ACCOUNT_COLUMNS
]);
const SESSION_TTL_MS = 90 * 24 * 3600 * 1000;
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const hmacRaw = async (key, msg) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', typeof key === 'string' ? enc.encode(key) : key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(msg)));
const fail = code => { throw Object.assign(new Error(code), { code }); };
export const tokenOk = t => typeof t === 'string' && /^\d{3,20}:[A-Za-z0-9_-]{20,}$/.test(t);

/* Checks Telegram Mini App initData. Returns { id, user, authDate, startParam } or throws with code
   'format' | 'duplicate' | 'hash' | 'old' | 'user'. */
export async function verifyInitData(initData, botToken, { now = Date.now() } = {}) {
  if (typeof initData !== 'string' || !initData || initData.length > 8192) fail('format');
  const fields = new Map();
  for (const part of initData.split('&')) {
    const i = part.indexOf('=');
    if (i <= 0) fail('format');
    let k, v;
    try { k = decodeURIComponent(part.slice(0, i).replace(/\+/g, ' ')); v = decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' ')); } catch { fail('format'); }
    if (fields.has(k)) fail('duplicate');                    // A repeated field could make the signed and the read value differ.
    fields.set(k, v);
  }
  const hash = fields.get('hash');
  if (!/^[a-f0-9]{64}$/.test(hash || '')) fail('hash');
  fields.delete('hash');
  const check = [...fields.keys()].sort().map(k => `${k}=${fields.get(k)}`).join('\n');
  const secret = await hmacRaw('WebAppData', botToken);
  const want = hex(await hmacRaw(secret, check));
  let d = 0; for (let i = 0; i < 64; i++) d |= want.charCodeAt(i) ^ hash.charCodeAt(i);
  if (d !== 0) fail('hash');
  const authDate = Number(fields.get('auth_date'));
  const nowS = Math.floor(now / 1000);
  if (!Number.isSafeInteger(authDate) || nowS - authDate > INIT_DATA_MAX_AGE_S || authDate > nowS + INIT_DATA_SKEW_S) fail('old');
  let user = null; try { user = JSON.parse(fields.get('user') || 'null'); } catch { user = null; }
  if (!user || typeof user !== 'object' || !Number.isSafeInteger(user.id) || user.id <= 0) fail('user');
  return { id: user.id, user, authDate, startParam: fields.get('start_param') || '' };
}

const ready = new WeakSet();
export async function ensureLinkSchema(db) { if (ready.has(db)) return; await db.batch([...LINK_SCHEMA,...LINK_EVENTS_SCHEMA].map(s => db.prepare(s))); ready.add(db); }

async function hasRow(db, table, account) {
  try { return !!(await db.prepare(`SELECT 1 FROM ${table} WHERE account_id = ? LIMIT 1`).bind(account).first()); } catch { return false; }
}
/* The whole hand-over of `from` to `to` (to must be empty) as one batch, so one D1 transaction: a plain UPDATE for every
   account column of the tables that exist (a fresh database may not have them all yet), then the link itself. Either
   every row moved and the link is written, or nothing changed and a later sign-in starts again from the same state; a
   crash halfway can no longer leave part of the account on the Google id. A batch is one query against the D1
   per-invocation limit; each statement binds two values.
   The core rows (save, player, nick change) move with a plain UPDATE: the caller checked that `to` has none of them, so a
   conflict there is a broken invariant and rolls everything back. Every other table keeps UPDATE OR IGNORE as before:
   tg_ may already hold its own row under the same unique key (a Discord link made before any save, say), and that row
   stays while the Google row stays behind, exactly as the old per-table loop did, instead of failing every sign-in. */
const CORE_TABLES = new Set(['saves', 'players', 'nick_history', 'password_credentials']);
export async function moveStatements(db, from, to, now) {
  const have = new Set(((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results || []).map(r => r.name));
  return [
    walletLinkGuard(db,[from,to],have.has('a2_wallet')),
    ...ACCOUNT_COLUMNS.filter(([table]) => have.has(table)).map(([table, col]) =>
      db.prepare(`UPDATE ${CORE_TABLES.has(table) ? '' : 'OR IGNORE '}${table} SET ${col} = ? WHERE ${col} = ?`).bind(to, from)),
    ...(have.has('run_clear_streaks') ? runClearAccountLinkStatements(db, { target: to, source: from, keep: 'source', now }) : []),
    // Plain INSERT: a second sign-in racing this one fails here and the whole batch rolls back.
    db.prepare('INSERT INTO account_links(google_id, tg_id, linked_at) VALUES(?, ?, ?)').bind(from, to, now)
  ];
}

const json = (status, body, cookies = []) => {
  const h = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  for (const c of cookies) h.append('Set-Cookie', c);
  return new Response(JSON.stringify(body), { status, headers: h });
};
const originOf = request => { try { return new URL(request.url).origin; } catch { return ''; } };

/* POST /api/tg/login {initData}. Answers { ok, linked, moved } with the session cookie, or 401 with a short reason. */
export async function handleTgLogin(request, cfg, env, { now = Date.now() } = {}) {
  if (!(cfg.googleEnabled ?? cfg.enabled) || !tokenOk(envStr(env, 'TG_BOT_TOKEN'))) return json(404, { error: 'disabled' });
  if (request.method !== 'POST') return json(405, { error: 'method' });
  if (originOf(request) !== cfg.origin || request.headers.get('Origin') !== cfg.origin) return json(403, { error: 'origin' });
  const text = await request.text();
  if (text.length > 10000) return json(413, { error: 'too-large' });
  let body = null; try { body = JSON.parse(text); } catch { body = null; }
  let tg;
  try { tg = await verifyInitData(body && body.initData, envStr(env, 'TG_BOT_TOKEN'), { now }); }
  catch (e) { return json(401, { error: e.code || 'hash' }); }
  const account = 'tg_' + tg.id, db = cfg.db;
  let linked = false, moved = false;
  try {
    await ensureLinkSchema(db);
    // Signed in with Google in this browser already: link that account to this Telegram one.
    // The cookie's own account: since 1.15.1 sessionAccount opens the anchor of a linked Google account.
    const google = await rawSessionAccount(cfg, request.headers.get('Cookie'), now);
    if (google && google.startsWith('google_')) {
      const was = await db.prepare('SELECT tg_id FROM account_links WHERE google_id = ?').bind(google).first();
      if (!was) {
        const empty = !(await hasRow(db, 'saves', account)) && !(await hasRow(db, 'players', account)) && !(await hasRow(db, 'nick_history', account));
        if (empty) {
          try {
            const tables=new Set(((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results||[]).map(r=>r.name));
            const proof='auto_'+crypto.randomUUID(),archive=`arch_${account}_${now}`;
            const mega=megaLinkStatements(db,{canonical:account,chosen:google,loser:account,archive,now,tables,proof:{kind:'tg',id:proof}});
            // The authenticated automatic choice is Google; its native receipt and C8 ownership commit together.
            await db.batch([...mega.before,...await moveStatements(db,google,account,now),
              db.prepare("INSERT INTO link_events(tg_id,google_id,keep,archive_id,archived_created,code_hash,at) VALUES(?,?,'web',?,NULL,?,?)").bind(account,google,archive,proof,now),
              ...mega.after]);
            moved = true;
          }
          catch (e) {
            // Rolled back as a whole. A sign-in that linked this pair first is a success here; anything else is a 503.
            const raced = await db.prepare('SELECT tg_id FROM account_links WHERE google_id = ?').bind(google).first();
            if (!raced || raced.tg_id !== account) throw e;
          }
        } else {
          const installed = await runClearInstalled(db);
          const link = db.prepare(`INSERT ${installed ? '' : 'OR IGNORE '}INTO account_links(google_id, tg_id, linked_at) VALUES(?, ?, ?)`).bind(google, account, now);
          const guard = walletLinkGuard(db,[google,account],await walletExists(db));
          try {
            await db.batch([guard, link, ...(installed ? runClearAccountLinkStatements(db, { target: account, source: google, keep: 'target', now }) : [])]);
          } catch (e) {
            if (!installed) throw e;
            const raced = await db.prepare('SELECT tg_id FROM account_links WHERE google_id = ?').bind(google).first();
            if (!raced || raced.tg_id !== account) throw e;
          }
        }
        linked = true;
      } else linked = was.tg_id === account;
    }
  } catch { return json(503, { error: 'unavailable' }); }
  const session = await seal(cfg.sessionSecret, 'session', { a: account, e: now + SESSION_TTL_MS });
  const name = cfg.secure ? '__Host-pt_session' : 'pt_session';
  return json(200, { ok: true, linked, moved }, [`${name}=${session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${cfg.secure ? '; Secure' : ''}`]);
}
