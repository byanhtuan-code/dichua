import { owedStatement, owedItems, prepareRewardWrite } from './coop-reward-receipts.js';
import { mergeIvEv, ivevEnabled } from './ivev-merge.js';
import { extraMegaForms, extraMegaRequestEnv } from './mega-extra-forms.js';
import { megaModeEnabled, megaModeGate, SAVE_ENVELOPE_BYTES } from './mega-mode-gate.js';
import { extractionEnabled, shoreRequested, shoreEnabled } from './extraction-config.js';
import { endlessEnabled, endlessRewardsEnabled } from './endless-config.js';
import { megaRegionPoolsEnabled, megaLevelsEnabled, megaOldStoneLevelsEnabled, megaBannerOpenPoolEnabled, megaLimitedDropsEnabled } from './mega-region-flags.js';
import { a2OwnedFormKeys, projectA2Save, stoneIdentityConflict, unprovenStoneSpend } from './mega-region-server.js';
import { effectiveMegaTypedForms } from './c8-mega-stone-types.js';
import { NEW_MEGA_FORMS } from './mega-new-forms-grant.js';
import { walletSaveFence, walletEnabled, walletRow } from './mega-region-wallet.js';
import { regionFinalEnabled } from './region-final-flag.js';
import { RUN_CLEAR_CONFIG, runClearEnabled } from './run-clear-config.js';
import { SOLO_RUN_SCHEMA, soloRunEnabled, soloRunFence, soloWriterFence } from './solo-run-policy.js';
import { saveGrants, canRebase, settle as settleGrants, heldGrants, genSince, staleGrantsExist, beside as savedBeside, generationOf, echoOf, uploadStatements, generationStatements, seedStatements, forgetStatements, belongs } from './save-grants.js';
import { checkMegaEconomySave } from './c8-save-guard.js';
import { campaignSaveConflict } from './w4-4-campaign-guard.js';
// Google sign-in and cloud saves for Cloudflare Pages Functions (D1 binding DB). WebCrypto only, no dependencies.
//
// Flow: /api/auth/google/start creates state, nonce and a PKCE S256 pair, seals them in an HttpOnly cookie bound to a
// random device id and redirects to Google with scope=openid. /api/auth/google/callback checks the state, exchanges the
// code on the server, verifies the ID token (RS256 against Google's JWKS, iss, aud/azp, exp, iat, nonce, sub), drops the
// access token and keeps only google_<hex HMAC-SHA256('google-sub:' + sub, GOOGLE_ID_SECRET)> as the account id.
// Nothing else from Google (sub, e-mail, name, picture, tokens, responses) is stored, logged or put in error texts.
//
// Variables (entered by the owner in Cloudflare): GOOGLE_LOGIN, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET,
// GOOGLE_ID_SECRET (>= 32 characters, never change it), SESSION_SECRET (>= 32 characters), PUBLIC_ORIGIN.
// Without any of them the feature is off: /api/config answers googleLogin:false and the game stays local.

import { economyShadow, shadowOn } from './pt-economy.js';
import { updateShinyCounter } from './w3-0-shiny-counter.js';
import { passwordSessionAccount, passwordAlias } from './w3-11-password-session.js';
// The limited Mega merge is one shared file: the browser loads it as a script and this module imports it for its
// side effect, so the save route keeps the counter and the receipts under exactly the client's rule.
import '../js/systems/limited-merge.js';
import '../js/data/limited-mega.js';
// Mega A2 save fields share the client's merge in the same way (js/systems/mega-region.js).
import '../js/data/mega-region-pools.js';
import '../js/systems/mega-region.js';
import { socialFollowConfig, socialSaveCompatible } from './social-follow-core.js';

const mergeLimitedMega = (older, newer) => (globalThis.LimitedMerge ? globalThis.LimitedMerge.mergeLimitedMega(older, newer) : null);

export const GOOGLE_ENDPOINTS = Object.freeze({
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  jwks: 'https://www.googleapis.com/oauth2/v3/certs'
});
export const GOOGLE_ISSUERS = Object.freeze(['https://accounts.google.com', 'accounts.google.com']);
export const CALLBACK_PATH = '/api/auth/google/callback';
export const MAX_SAVE_BYTES = 512 * 1024;
export const SCHEMA = Object.freeze([
  'CREATE TABLE IF NOT EXISTS saves(account_id TEXT PRIMARY KEY, save TEXT NOT NULL, rev INTEGER NOT NULL, updated_at INTEGER NOT NULL)'
]);
// 1.15.1: one row per account link made with a code (server/pt-link.js). The saves route reads it for the anchor: the
// link time goes back to every device, and archived_created (save.created of the line that was archived) stops a
// device that never saw the link from writing that line back over the kept progress.
export const LINK_EVENTS_SCHEMA = Object.freeze([
  `CREATE TABLE IF NOT EXISTS link_events (tg_id TEXT PRIMARY KEY, google_id TEXT NOT NULL, keep TEXT NOT NULL, archive_id TEXT NOT NULL, archived_created INTEGER, code_hash TEXT, at INTEGER NOT NULL)`
]);
const OAUTH_TTL_MS = 10 * 60 * 1000, SESSION_TTL_MS = 90 * 24 * 3600 * 1000, DEVICE_TTL_S = 400 * 24 * 3600, CLOCK_SKEW_S = 300;

const enc = new TextEncoder(), dec = new TextDecoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64url = b => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64url = t => {
  if (typeof t !== 'string' || !/^[A-Za-z0-9_-]*$/.test(t)) throw Error('base64url');
  const s = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
};
const random = n => crypto.getRandomValues(new Uint8Array(n));
const sha256 = async v => new Uint8Array(await crypto.subtle.digest('SHA-256', typeof v === 'string' ? enc.encode(v) : v));
const hmacKey = (raw, usage) => crypto.subtle.importKey('raw', enc.encode(raw), { name: 'HMAC', hash: 'SHA-256' }, false, usage);
const hmac = async (key, v) => new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(key, ['sign']), enc.encode(v)));
const flag = v => v === true || String(v ?? '').trim().toLowerCase() === 'true';
const secretOk = v => typeof v === 'string' && v.length >= 32;
const fail = (code, status) => { throw Object.assign(new Error(code), { code, status }); };

// ---------- configuration ----------
/* endpoints: only for local tests with a loopback stand-in for Google; production always uses GOOGLE_ENDPOINTS. */
export function cloudConfig(env = {}, { endpoints = null } = {}) {
  // Values pasted into the Cloudflare dashboard can carry a trailing newline or spaces; Google rejects such a client_id.
  env = Object.fromEntries(Object.entries(env || {}).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
  const origin = String(env.PUBLIC_ORIGIN || '');
  let originOk = false;
  try {
    const u = new URL(origin);
    originOk = u.origin === origin && (u.protocol === 'https:' || (endpoints && u.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(u.hostname)));
  } catch { originOk = false; }
  const ends = endpoints ? { ...GOOGLE_ENDPOINTS, ...endpoints } : GOOGLE_ENDPOINTS;
  for (const v of Object.values(ends)) {
    if (!/^https:\/\/(accounts\.google\.com|oauth2\.googleapis\.com|www\.googleapis\.com)\//.test(v) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(v)) throw Error('endpoints');
  }
  const googleEnabled = flag(env.GOOGLE_LOGIN) && !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET &&
    secretOk(env.GOOGLE_ID_SECRET) && secretOk(env.SESSION_SECRET) && originOk && !!env.DB;
  const passwordEnabled = flag(env.PASSWORD_LOGIN) && secretOk(env.SESSION_SECRET) && originOk && !!env.DB;
  return {
    enabled: googleEnabled || passwordEnabled, googleEnabled, passwordEnabled, origin, secure: origin.startsWith('https://'), endpoints: ends,
    megaModeEnabled: megaModeEnabled(env),
    coopRewardReceipts: env.COOP_REWARD_RECEIPTS === 'true',
    megaExtraForms: extraMegaForms(env).map(form => form.dex),
    // Extraction (flag OFF by default): the client learns it here and loads its module lazily; absent when off.
    extractionEnabled: shoreRequested(env) ? shoreEnabled(env) : extractionEnabled(env),
    extractionShoreEnabled: shoreEnabled(env),
    // Mega access A2 (flags OFF by default): present in the public answer only when on.
    megaRegionPools: megaRegionPoolsEnabled(env), megaLevels: megaLevelsEnabled(env), megaOldStoneLevels: megaOldStoneLevelsEnabled(env), a2ServerWallet: walletEnabled(env),
    megaBannerOpenPool: megaBannerOpenPoolEnabled(env), megaLimitedDrops: megaLimitedDropsEnabled(env),
    soloRunSaveEnabled: soloRunEnabled(env),
    // T040: the regional final-boss win mark (REGION_FINAL_MARK_ENABLED, default OFF); absent when off.
    regionFinalMark: regionFinalEnabled(env),
    runClearProof: runClearEnabled(env),
    // T036 Endless board (flag ENDLESS_145_ENABLED, OFF by default): present in the public answer only when on.
    endless145: endlessEnabled(env), endlessRewards: endlessRewardsEnabled(env),
    clientId: env.GOOGLE_CLIENT_ID || null, clientSecret: env.GOOGLE_CLIENT_SECRET || null,
    idSecret: env.GOOGLE_ID_SECRET || null, sessionSecret: env.SESSION_SECRET || null,
    redirectUri: originOk ? origin + CALLBACK_PATH : null, db: env.DB || null,
    // Until the owner sets ADMIN_ACCOUNT_IDS, each sign-in prints its account id to the log (wrangler pages deployment tail).
    logAccount: !String(env.ADMIN_ACCOUNT_IDS || '').trim(),
    // 1.7: Telegram Mini App sign-in (server/pt-telegram.js) needs the game bot token.
    telegramLogin: googleEnabled && /^\d{3,20}:[A-Za-z0-9_-]{20,}$/.test(String(env.TG_BOT_TOKEN || '')),
    // 1.15.1: Telegram/browser link codes (server/pt-link.js); on with both sign-ins, ACCOUNT_LINK=false turns it off.
    linkCodes: String(env.ACCOUNT_LINK ?? '').toLowerCase() !== 'false',
    // 1.2: the Discord link (server/pt-discord-link.js); off until DISCORD_LINK=true.
    discordLink: flag(env.DISCORD_LINK),
    socialFollow: socialFollowConfig(env)
  };
}
/* Google's redirect_uri and the host-only cookies belong to PUBLIC_ORIGIN; any other host (a *.pages.dev mirror) has no button. */
export const onOrigin = (cfg, requestOrigin) => !!cfg.enabled && requestOrigin === cfg.origin;
export const publicConfig = (cfg, requestOrigin) => ({ googleLogin: onOrigin(cfg, requestOrigin) && (cfg.googleEnabled ?? cfg.enabled), telegramLogin: onOrigin(cfg, requestOrigin) && !!cfg.telegramLogin,
  ...(onOrigin(cfg, requestOrigin) && cfg.coopRewardReceipts ? { coopRewardReceipts: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.megaModeEnabled === true ? { megaModeEnabled: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.megaExtraForms?.length ? { megaExtraForms: cfg.megaExtraForms } : {}),
  ...(requestOrigin === cfg.origin && cfg.extractionEnabled === true ? { extractionEnabled: true, ...(cfg.extractionShoreEnabled ? { extractionShoreEnabled: true } : {}) } : {}),
  ...(requestOrigin === cfg.origin && cfg.megaRegionPools === true ? { megaRegionPools: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.megaBannerOpenPool === true ? { megaBannerOpenPool: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.megaLimitedDrops === true ? { megaLimitedDrops: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.megaRegionPools === true && cfg.a2ServerWallet === true ? { a2ServerWallet: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.megaLevels === true ? { megaLevels: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.megaOldStoneLevels === true ? { megaOldStoneLevels: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.soloRunSaveEnabled === true ? { soloRunSaveEnabled: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.regionFinalMark === true ? { regionFinalMark: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.runClearProof === true
    ? { runClearProof: true, runClearMaxRunMs: RUN_CLEAR_CONFIG.maxRunMs } : {}),
  ...(requestOrigin === cfg.origin && cfg.endless145 === true ? { endless145: true } : {}),
  ...(requestOrigin === cfg.origin && cfg.endless145 && cfg.endlessRewards ? { endlessRewards: true } : {}),
  linkEnabled: onOrigin(cfg, requestOrigin) && !!cfg.telegramLogin && !!cfg.linkCodes,
  ...(onOrigin(cfg, requestOrigin) && cfg.passwordEnabled ? { passwordLogin: true } : {}),
  // 1.2: only present when on, so the answer of a server without it stays as it was.
  ...(onOrigin(cfg, requestOrigin) && cfg.discordLink ? { discordLink: true } : {}),
  ...(onOrigin(cfg, requestOrigin) && cfg.socialFollow ? { socialFollow: cfg.socialFollow } : {}) });
/* 1.15.1: the only page a Google sign-in may return to besides the game's start page. */
export const RETURN_PATHS = Object.freeze(['/?link=1']);
const returnPath = v => (RETURN_PATHS.includes(v) ? v : '/');

// ---------- identity and tokens ----------
export async function googleIdentity(sub, secret) {
  if (typeof sub !== 'string' || !sub || sub.length > 255) fail('token', 401);
  if (!secretOk(secret)) fail('disabled', 503);
  return 'google_' + hex(await hmac(secret, 'google-sub:' + sub));
}
export async function pkcePair() { const verifier = b64url(random(32)); return { verifier, challenge: b64url(await sha256(verifier)) }; }

const jwksCache = new Map();
export const resetKeyCache = () => jwksCache.clear();
async function googleKeys(url, fetchImpl, { refresh = false, now = Date.now() } = {}) {
  const c = jwksCache.get(url);
  if (c && !refresh && c.until > now) return c.keys;
  if (c && refresh && c.fetchedAt > now - 60000) return c.keys;      // At most one forced refresh a minute.
  const r = await fetchImpl(url, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!r || !r.ok) fail('unavailable', 502);
  const body = await r.json().catch(() => null);
  const keys = Array.isArray(body?.keys) ? body.keys.filter(k => k?.kty === 'RSA' && typeof k.n === 'string' && typeof k.e === 'string' && typeof k.kid === 'string') : [];
  const age = Number(/max-age=(\d+)/.exec(r.headers.get('cache-control') || '')?.[1]);
  jwksCache.set(url, { keys, fetchedAt: now, until: now + Math.min(86400, Number.isFinite(age) ? age : 3600) * 1000 });
  return keys;
}
/* Verify a Google ID token and return only its sub. Every failure is the same short code. */
export async function verifyIdToken(idToken, { clientId, nonce, jwksUrl = GOOGLE_ENDPOINTS.jwks, fetchImpl = globalThis.fetch, now = Date.now() }) {
  const bad = () => fail('token', 401);
  if (typeof idToken !== 'string' || idToken.length > 8192) bad();
  const parts = idToken.split('.'); if (parts.length !== 3) bad();
  let header, claims, sig;
  try { header = JSON.parse(dec.decode(fromB64url(parts[0]))); claims = JSON.parse(dec.decode(fromB64url(parts[1]))); sig = fromB64url(parts[2]); } catch { bad(); }
  if (header?.alg !== 'RS256' || typeof header.kid !== 'string' || header.crit !== undefined) bad();
  let jwk = (await googleKeys(jwksUrl, fetchImpl, { now })).find(k => k.kid === header.kid);
  if (!jwk) jwk = (await googleKeys(jwksUrl, fetchImpl, { refresh: true, now })).find(k => k.kid === header.kid);
  if (!jwk) bad();
  let ok = false;
  try {
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, enc.encode(parts[0] + '.' + parts[1]));
  } catch { ok = false; }
  if (!ok) bad();
  const nowS = Math.floor(now / 1000), aud = Array.isArray(claims?.aud) ? claims.aud : [claims?.aud];
  if (!GOOGLE_ISSUERS.includes(claims?.iss)) bad();
  if (!clientId || !aud.includes(clientId) || (aud.length > 1 && claims.azp !== clientId)) bad();
  if (claims.azp !== undefined && claims.azp !== clientId) bad();
  if (!Number.isFinite(claims.exp) || claims.exp <= nowS - 30) bad();
  if (!Number.isFinite(claims.iat) || claims.iat > nowS + CLOCK_SKEW_S) bad();
  if (typeof nonce !== 'string' || !nonce || claims.nonce !== nonce) bad();
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) bad();
  return claims.sub;
}
async function exchangeCode(cfg, code, verifier, fetchImpl) {
  const r = await fetchImpl(cfg.endpoints.token, {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: 'authorization_code', code_verifier: verifier }).toString()
  }).catch(() => null);
  if (!r) fail('unavailable', 502);
  if (!r.ok) fail(r.status >= 500 ? 'unavailable' : 'token', r.status >= 500 ? 502 : 401);
  const body = await r.json().catch(() => null);
  if (typeof body?.id_token !== 'string') fail('token', 401);
  return body.id_token;                                     // Access and refresh tokens are discarded here.
}

/* 1.7: a Google account linked to Telegram opens its Telegram anchor (account_links, server/pt-telegram.js).
   1.15.1: a failed read throws (code 'unavailable') instead of opening the raw, possibly archived account. */
export async function linkedAccount(db, account) {
  if (!db) return account;
  let link;
  try { link = await db.prepare('SELECT tg_id FROM account_links WHERE google_id = ?').bind(account).first(); }
  catch (e) {
    if (/no such table/i.test(String(e && e.message))) return account;    // No link table yet: nothing is linked.
    throw Object.assign(new Error('unavailable'), { code: 'unavailable', status: 503 });
  }
  return link && /^tg_[1-9]\d{0,19}$/.test(link.tg_id) ? link.tg_id : account;
}

// ---------- sealed cookies ----------
export async function seal(secret, purpose, payload) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  return body + '.' + b64url(await hmac(secret, `pt-${purpose}:${body}`));
}
export async function unseal(secret, purpose, value, now = Date.now()) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  const [body, mac] = value.split('.');
  if (!body || !mac) return null;
  let ok = false;
  try { ok = await crypto.subtle.verify('HMAC', await hmacKey(secret, ['verify']), fromB64url(mac), enc.encode(`pt-${purpose}:${body}`)); } catch { ok = false; }
  if (!ok) return null;
  try { const p = JSON.parse(dec.decode(fromB64url(body))); return p && p.e > now ? p : null; } catch { return null; }
}
const cookieName = (cfg, base) => cfg.secure ? `__Host-${base}` : base;
export function readCookie(header, name) {
  for (const part of String(header || '').split(/;\s*/)) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1); }
  return null;
}
const setCookie = (cfg, base, value, maxAge) => `${cookieName(cfg, base)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${cfg.secure ? '; Secure' : ''}`;
const clearCookie = (cfg, base) => setCookie(cfg, base, '', 0);

/* Account id written in a valid session cookie, or null. */
export async function rawSessionAccount(cfg, cookieHeader, now = Date.now()) {
  if (!cfg.enabled) return null;
  const s = await unseal(cfg.sessionSecret, 'session', readCookie(cookieHeader, cookieName(cfg, 'pt_session')), now);
  if (s && (s.p === true || /^pwd_[a-f0-9]{32}$/.test(s.a || ''))) return cfg.passwordEnabled ? passwordSessionAccount(cfg.db, s) : null;
  if (cfg.passwordEnabled && s?.a) {
    const link = await cfg.db.prepare('SELECT linked_at FROM password_aliases WHERE source=?').bind(s.a).first();
    if (link && s.e - SESSION_TTL_MS <= link.linked_at) return null;
  }
  return s && typeof s.a === 'string' && /^(google_[a-f0-9]{64}|tg_[1-9]\d{0,19})$/.test(s.a) ? s.a : null;
}
/* Account id of a valid session cookie, or null. 1.15.1: a Google session issued before its account was linked
   (another device, an older tab) opens the Telegram anchor as well, so it never writes into the archived account. */
export async function sessionAccount(cfg, cookieHeader, now = Date.now()) {
  const a = await rawSessionAccount(cfg, cookieHeader, now);
  const canonical = a && a.startsWith('google_') ? await linkedAccount(cfg.db, a) : a;
  return cfg.passwordEnabled && canonical ? passwordAlias(cfg.db, canonical) : canonical;
}
/* A fresh session cookie for account (used after a link to move the browser onto the anchor). */
export async function sessionCookie(cfg, account, now = Date.now(), passwordEpoch = null) {
  return setCookie(cfg, 'pt_session', await seal(cfg.sessionSecret, 'session', { a: account, e: now + SESSION_TTL_MS, ...(passwordEpoch === null ? {} : { p: true, v: passwordEpoch }) }), SESSION_TTL_MS / 1000);
}

// ---------- responses ----------
function respond(status, body, cookies = [], extra = {}) {
  const h = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  for (const c of cookies) h.append('Set-Cookie', c);
  if (body === null) return new Response(null, { status, headers: h });
  h.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(body), { status, headers: h });
}
const back = (params, cookies = [], path = '/') => respond(302, null, cookies, { Location: path + (path.includes('?') ? '&' : '?') + new URLSearchParams({ login: 'google', ...params }).toString() });
const originOf = request => { try { return new URL(request.url).origin; } catch { return ''; } };

// ---------- routes ----------
/* maint: the maintenance flag ({ on, until } or null, read by functions/api/config.js). Since the online update the game
   page itself no longer runs a Function (each page load would count against the daily request limit), so the client
   learns about maintenance here and shows its own screen (js/core/maintenance.js). */
export async function handleConfig(request, cfg, maint = null) {
  const out = publicConfig(cfg, originOf(request));
  if (maint && maint.on) out.maintenance = { until: Number(maint.until) || 0 };
  return respond(200, out);
}

async function startImpl(request, cfg, { now = Date.now() } = {}) {
  if (!(cfg.googleEnabled ?? cfg.enabled)) return back({ status: 'error', reason: 'disabled' });
  if (!onOrigin(cfg, originOf(request))) return back({ status: 'error', reason: 'origin' });
  const cookie = request.headers.get('Cookie');
  const { passwordLinkIntent } = await import('./w3-11-password-provider.js');
  const passwordIntent = await passwordLinkIntent(request, cfg, now);
  if (passwordIntent === false) return back({ status: 'error', reason: 'session' });
  let device = readCookie(cookie, cookieName(cfg, 'pt_device'));
  const cookies = [];
  if (!/^[a-f0-9]{64}$/.test(device || '')) { device = hex(random(32)); cookies.push(setCookie(cfg, 'pt_device', device, DEVICE_TTL_S)); }
  const state = b64url(random(32)), nonce = b64url(random(16)), { verifier, challenge } = await pkcePair();
  const r = returnPath(new URL(request.url).searchParams.get('return'));
  const sealed = await seal(cfg.sessionSecret, 'oauth', { s: state, v: verifier, n: nonce, d: hex(await sha256('pt-device:' + device)), e: now + OAUTH_TTL_MS, ...(r !== '/' ? { r } : {}), ...(passwordIntent ? { p: passwordIntent } : {}) });
  cookies.push(setCookie(cfg, 'pt_oauth', sealed, OAUTH_TTL_MS / 1000));
  const target = new URL(cfg.endpoints.auth);
  for (const [k, v] of Object.entries({ client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: 'code', scope: 'openid', state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' })) target.searchParams.set(k, v);
  return respond(302, null, cookies, { Location: target.toString() });
}

async function callbackImpl(request, cfg, { fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  if (!(cfg.googleEnabled ?? cfg.enabled)) return back({ status: 'error', reason: 'disabled' });
  const clear = clearCookie(cfg, 'pt_oauth'), error = reason => back({ status: 'error', reason }, [clear]);
  if (!onOrigin(cfg, originOf(request))) return error('origin');
  const url = new URL(request.url), cookie = request.headers.get('Cookie');
  const saved = await unseal(cfg.sessionSecret, 'oauth', readCookie(cookie, cookieName(cfg, 'pt_oauth')), now);
  if (!saved) return error('state');
  // 1.15.1: back to the page the sign-in started from (only RETURN_PATHS), on success and on failure.
  const to = returnPath(saved.r), failTo = reason => back({ status: 'error', reason }, [clear], to);
  const state = url.searchParams.get('state') || '';
  if (state.length !== saved.s.length || state !== saved.s) return failTo('state');
  const device = readCookie(cookie, cookieName(cfg, 'pt_device')) || '';
  if (saved.d !== hex(await sha256('pt-device:' + device))) return failTo('state');
  if (url.searchParams.get('error')) return failTo(url.searchParams.get('error') === 'access_denied' ? 'denied' : 'token');
  const code = url.searchParams.get('code');
  if (!code || code.length > 2048) return failTo('token');
  let account;
  try {
    const idToken = await exchangeCode(cfg, code, saved.v, fetchImpl);
    const sub = await verifyIdToken(idToken, { clientId: cfg.clientId, nonce: saved.n, jwksUrl: cfg.endpoints.jwks, fetchImpl, now });
    account = await googleIdentity(sub, cfg.idSecret);
  } catch (e) { return failTo(e.code === 'unavailable' ? 'unavailable' : 'token'); }
  try { account = await linkedAccount(cfg.db, account); } catch { return failTo('unavailable'); }
  if (saved.p) {
    try {
      const { passwordProviderCookie } = await import('./w3-11-password-provider.js');
      return back({ status: 'password-link' }, [clear, await passwordProviderCookie(cfg, saved.p, account, now)]);
    } catch { return failTo('session'); }
  }
  if (cfg.logAccount) console.log('PokéTide sign-in account id: ' + account);
  const session = await seal(cfg.sessionSecret, 'session', { a: account, e: now + SESSION_TTL_MS });
  return back({ status: 'ok' }, [clear, setCookie(cfg, 'pt_session', session, SESSION_TTL_MS / 1000)], to);
}

/* Unexpected failures in the redirect routes still send the player back to the game with reason=server. */
export async function handleStart(request, cfg, opts) {
  try { return await startImpl(request, cfg, opts); } catch { return back({ status: 'error', reason: 'server' }, [clearCookie(cfg, 'pt_oauth')]); }
}
export async function handleCallback(request, cfg, opts) {
  try { return await callbackImpl(request, cfg, opts); } catch { return back({ status: 'error', reason: 'server' }, [clearCookie(cfg, 'pt_oauth')]); }
}

export async function handleLogout(request, cfg) {
  if (request.method !== 'POST') return respond(405, { error: 'method' });
  if (!sameOrigin(request, cfg)) return respond(403, { error: 'origin' });
  return respond(200, { ok: true }, [clearCookie(cfg, 'pt_session')]);
}

// ---------- saves ----------
const schemaReady = new WeakSet();
async function ensureSchema(db) { if (schemaReady.has(db)) return; await db.batch([...SCHEMA, ...LINK_EVENTS_SCHEMA].map(s => db.prepare(s))); schemaReady.add(db); }
/* 1.15.1: the code link of an anchor account, or null. */
async function linkState(db, account) {
  if (!account.startsWith('tg_')) return null;
  const r = await db.prepare('SELECT at, archived_created FROM link_events WHERE tg_id = ?').bind(account).first();
  return r ? { at: Number(r.at) || 0, archivedCreated: r.archived_created == null ? null : Number(r.archived_created) } : null;
}
/* 1.15.1 (P2-3): the line a link archived, recognised by the client's save.created. Every route that marks a reward
   given and leaves it to the client to apply (gift claim, promo, Daily start/finish, trade accept; the event claim
   next) asks this before it marks anything. On a match it answers 409 archivedReply(link) with nothing marked: the
   device takes the anchor's copy (as for PUT /api/save) and the player claims again on the kept line. Without
   created, or with another line, it returns null and the route works as before. */
export async function archivedLine(db, account, created) {
  const n = typeof created === 'number' ? created : typeof created === 'string' && created.trim() ? Number(created) : NaN;
  if (!account || !Number.isFinite(n)) return null;
  let link;
  try { link = await linkState(db, account); } catch (e) { if (/no such table/i.test(String(e && e.message))) return null; throw e; }
  return link && link.archivedCreated != null && n === link.archivedCreated ? link : null;
}
export const archivedReply = link => ({ error: 'conflict', reason: 'archived', linkedAt: link.at });
function sameOrigin(request, cfg) { const o = request.headers.get('Origin'); return !o || o === cfg.origin; }
const dbError = e => /limit|quota|exceeded/i.test(String(e && e.message)) ? respond(503, { error: 'quota' }) : respond(503, { error: 'unavailable' });

export async function handleSave(request, cfg, { now = Date.now(), fix = null, env = null, prepareDelete = null, soloWrite = null } = {}) {
  const modeGate = await megaModeGate(request, { MEGA_MODE_ENABLED: cfg.megaModeEnabled });
  if (modeGate) return modeGate;
  if (!cfg.enabled) return respond(404, { error: 'disabled' });
  if (!onOrigin(cfg, originOf(request))) return respond(403, { error: 'origin' });
  const modeProof = request.method === 'GET' && new URL(request.url).searchParams.get('megaModeProof') === '1';
  if (modeProof && (!cfg.megaModeEnabled || (!cfg.megaRegionPools && !cfg.megaLevels))) return respond(404, { error: 'disabled' });
  let account;
  try { account = await sessionAccount(cfg, request.headers.get('Cookie'), now); } catch (e) { return dbError(e); }
  // A signed-out read is an ordinary answer (no 401), so the browser console stays clean for guests.
  if (!account) return request.method === 'GET' ? respond(200, { signedIn: false, save: null, rev: 0, updatedAt: 0 }) : respond(401, { error: 'signed-out' });
  const db = cfg.db, rewards = cfg.coopRewardReceipts === true;
  let coopRewardOwner;
  async function saveReply(status, body) {
    if (rewards && request.method === 'PUT') {
      try {
        body.coopOwed = owedItems(await owedStatement(db, account, now).all());
        body.coopRewardOwner = coopRewardOwner;
      } catch { /* D1 may be unavailable. */ }
    }
    return respond(status, body);
  }
  try {
    if (modeProof) {
      const row = await db.prepare('SELECT save FROM saves WHERE account_id = ?').bind(account).first();
      const created = row && JSON.parse(row.save)?.created;
      if (!Number.isSafeInteger(created) || created < 0) return respond(409, { error: 'no-save-line' });
      const forms = effectiveMegaTypedForms(extraMegaRequestEnv(request, env || {})).map(form => form.formKey);
      const owned = await a2OwnedFormKeys(db, account, created, forms.concat(NEW_MEGA_FORMS.map(form => form.key)));
      const owner = hex(await sha256('pt-history:v1:' + account)).slice(0, 32);
      return respond(200, { owner, created, owned: [...owned] });
    }
    if (rewards && ['GET', 'PUT'].includes(request.method)) {
      coopRewardOwner = hex(await crypto.subtle.digest('SHA-256', enc.encode('pt-coop-reward-owner:v1:' + account))).slice(0, 32);
    }
    await ensureSchema(db);
    // 1.15.1: every answer of a linked anchor carries linkedAt, so a device that did not make the link learns of it.
    const link = request.method === 'DELETE' ? null : await linkState(db, account);
    const linked = link ? { linkedAt: link.at } : {};
    if (request.method === 'GET') {
      const query = db.prepare('SELECT save, rev, updated_at FROM saves WHERE account_id = ?').bind(account);
      let row, receipts = {};
      if (rewards) {
        const [view, owed] = await db.batch([query, owedStatement(db, account, now)]);
        row = view.results[0];
        receipts = { coopOwed: owedItems(owed), coopRewardOwner };
      } else row = await query.first();
      if (!row) return respond(200, { signedIn: true, save: null, rev: 0, updatedAt: 0, ...linked, ...receipts });
      let save = null; try { save = JSON.parse(row.save); } catch { save = null; }
      if (rewards && save) delete save._w;
      // T117: grants the server holds for this line (server/save-grants.js); the page applies them once synced.
      let held = [], upload = null, gen = genSince(save);
      if (save && Number.isSafeInteger(save.created)) { try { held = await heldGrants(db, account, save); } catch { held = []; } }
      // The stored save's generation and the last upload it took (server/save-grants.js beside): the page keeps `gen` with its sync mark.
      try { const kept = await savedBeside(db, account); gen = generationOf(kept, save); upload = echoOf(kept, gen, row.rev); } catch { upload = null; }
      return respond(200, { signedIn: true, save, rev: row.rev, updatedAt: row.updated_at, ...(gen ? { gen } : {}), ...(held.length ? { grants: held } : {}), ...(upload ? { upload } : {}), ...linked, ...receipts });
    }
    if (!sameOrigin(request, cfg)) return saveReply(403, { error: 'origin' });
    if (cfg.soloRunSaveEnabled) await db.prepare(SOLO_RUN_SCHEMA).run();
    const soloFence = soloWrite ? await soloWrite({ db, account, now }) : request.method==='PUT' && request.headers.has('X-PT-Solo-Run')
      ? await soloWriterFence(db,account,request.headers.get('X-PT-Solo-Run'),now) : await soloRunFence(db, account,now);
    if (soloFence.pending) return saveReply(409, { error: 'conflict', reason: 'solo-run-active' });
    if (request.method === 'DELETE') {
      if (await walletRow(db,account)) return saveReply(409,{error:'update-required',updateRequired:true,messageKey:'megaRegion.updateRequired'});
      const lifecycle = prepareDelete ? await prepareDelete(db, account, now) : [];
      if (lifecycle instanceof Response) return lifecycle;
      await db.batch([...lifecycle, db.prepare(`DELETE FROM saves WHERE account_id = ? AND ${soloFence.sql}`).bind(account, ...soloFence.args), ...await forgetStatements(db, account)]);
      return respond(200, { ok: true }, [clearCookie(cfg, 'pt_session')]);
    }
    if (request.method !== 'PUT') return saveReply(405, { error: 'method' });
    const declared = Number(request.headers.get('Content-Length') || 0);
    // #1755 P2: the request is the save plus its envelope (server/mega-mode-gate.js SAVE_ENVELOPE_BYTES; the middleware gate applies
    // the same limit). The save itself is still held to MAX_SAVE_BYTES below, after the merges.
    if (declared > MAX_SAVE_BYTES + SAVE_ENVELOPE_BYTES) return saveReply(413, { error: 'too-large' });
    const text = await request.text();
    if (enc.encode(text).length > MAX_SAVE_BYTES + SAVE_ENVELOPE_BYTES) return saveReply(413, { error: 'too-large' });
    let body = null; try { body = JSON.parse(text); } catch { body = null; }
    let save = body && body.save;
    let expected = body && Number.isSafeInteger(body.rev) ? body.rev : -1;
    const claimsRewards = rewards && body && Object.hasOwn(body, 'coopClaim');
    if (expected < 0 || (!claimsRewards && (!save || typeof save !== 'object' || Array.isArray(save)))) return saveReply(400, { error: 'bad-save' });
    // A settlement proposal carries receipt keys only. Its base is the stored revision, even if a caller sends a snapshot.
    const saveQuery = () => db.prepare('SELECT save, rev, updated_at FROM saves WHERE account_id = ?').bind(account).first();
    const claimBase = claimsRewards && expected > 0 ? await saveQuery() : null;
    if (claimsRewards && (!claimBase || claimBase.rev !== expected)) {
      const current = claimBase || await saveQuery();
      return saveReply(409, { error: 'conflict', rev: current?.rev || 0, ...linked });
    }
    if (claimsRewards) {
      save = JSON.parse(claimBase.save);
      save.updated = now;
    }
    delete save.megaModePending;
    // The archived line of a link never comes back onto the anchor (another line, such as guest progress, still may).
    if (link && link.archivedCreated != null && Number(save.created) === link.archivedCreated) {
      const row = await db.prepare('SELECT rev FROM saves WHERE account_id = ?').bind(account).first();
      return saveReply(409, { error: 'conflict', reason: 'archived', rev: row ? row.rev : 0, ...linked });
    }
    // Server-side corrections (1.3: copies given in trades); the browser applies the same ones to its copy.
    const prior = claimBase || (expected > 0 ? await saveQuery() : null);
    // T117: server-held grants of this save line (server/save-grants.js). `base` is the revision the upload descends from; an
    // upload is rebased over revisions that only grant producers wrote (rule 1) and settled against the grants (rules 2-3).
    const base = expected, storedCopy = prior ? JSON.parse(prior.save) : null, storedLine = storedCopy?.created;
    const kept = claimsRewards ? null : await savedBeside(db, account);
    // Review A on 084ec62a: only rows tied to the stored save count (server/save-grants.js belongs): none above its revision, and a
    // row is bridged or held only when it is surely the stored save's (issued since the server knows this save) or wrote its revision.
    const knownSince = Number.isSafeInteger(kept?.since) ? kept.since : Number.isSafeInteger(storedCopy?.c8Gen?.since) ? storedCopy.c8Gen.since : null;
    const grants = prior && !claimsRewards && Number.isSafeInteger(storedLine) && save?.created === storedLine
      ? belongs(await saveGrants(db, account, storedLine, genSince(storedCopy)), prior.rev, knownSince, prior.updated_at) : null;
    const uploadId = !claimsRewards && typeof body.uploadId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.uploadId) ? body.uploadId : null;
    // #1755 P1-1: only an upload that names the stored save's generation is rebased. Deleting the save and uploading again starts
    // the revisions over, so the same revision numbers exist in both saves; a page that sends no generation counts as 0.
    const storedGen = generationOf(kept, storedCopy), sentGen = Number.isSafeInteger(body.gen) ? body.gen : 0;
    // Review A on 084ec62a P2-1: a current page (it sends an upload id) that names another generation holds a copy of a deleted save.
    // It is refused on any revision, the matching one included; the page reads the cloud again and the player chooses. The name-only
    // recovery (deviceChoice) keeps the stored progress and is not an upload of that copy.
    if (prior && uploadId && body.deviceChoice !== true && sentGen !== storedGen) return saveReply(409, { error: 'conflict', rev: prior.rev, ...linked });
    if (grants && prior.rev !== expected && body.deviceChoice !== true && sentGen === storedGen && canRebase(grants, expected, prior.rev)) expected = prior.rev;
    if (prior && prior.rev !== expected) return saveReply(409, { error: 'conflict', rev: prior.rev, ...linked });
    const previous = prior ? JSON.parse(prior.save) : null;
    // Conflict recovery carries only a display name. All economic results, receipts and history stay together.
    // This is an explicit recovery operation, not a wallet merge or a proof of arbitrary legacy uploads.
    const deviceChoice = !claimsRewards && body.deviceChoice === true;
    if (deviceChoice) {
      if (!prior) return saveReply(409, { error: 'conflict', ...linked });
      const name = save.name;
      save = JSON.parse(prior.save);
      if (typeof name === 'string' && name.trim() && name.length <= 80) save.name = name;
      save.updated = now;
    }
    if ((Object.hasOwn(save, 'coins') || (prior && Object.hasOwn(JSON.parse(prior.save), 'coins'))) &&
        (!Number.isSafeInteger(save.coins) || save.coins < 0)) return saveReply(400, { error: 'bad-save' });
    // A cached tab must read the credited wallet before uploading over that revision.
    if (prior && save.endlessRewardId !== previous.endlessRewardId) return saveReply(409, { error: 'conflict', reason: 'endless-reward-refresh', rev: prior?.rev || 0, ...linked });
    if (!socialSaveCompatible(prior ? JSON.parse(prior.save) : null, save)) return saveReply(409, { error: 'conflict', reason: 'social-follow-refresh', rev: prior ? prior.rev : 0, ...linked });
    // T117: reward state never refuses an upload for good. c8Economy (server-written markers) and unlockedMega (legacy evidence)
    // are server-owned: the stored copy is kept, a copy without a stored one carries none. A Limited target the banner no longer
    // admits falls back to the stored one (same line) or is dropped. Pending Daily deliveries and typed unlocks no longer fence
    // the save: they are grants (server/save-grants.js), settled below. An unreadable limitedMega still refuses.
    for (const k of ['c8Economy', 'unlockedMega', 'c8Gen']) { if (previous && Object.hasOwn(previous, k)) save[k] = structuredClone(previous[k]); else delete save[k]; }
    // A first upload over grant rows of the same line (a deleted save) starts a new generation (server/save-grants.js).
    if (!previous && Number.isSafeInteger(save.created) && await staleGrantsExist(db, account, save.created)) save.c8Gen = { since: now };
    // Review A #1749 P1-3: the page's upload id is kept beside the save (server/save-grants.js beside) with the revision it
    // becomes, so the page can tell its own write after grant producers changed the save (a lost answer, then another Daily).
    delete save.c8Upload;
    if (save.limitedMega && typeof save.limitedMega === 'object' && !Array.isArray(save.limitedMega) && save.limitedMega.selected != null && !globalThis.LimitedTargetPolicy.allows(previous, save)) {
      const kept = previous && Number(previous.created) === Number(save.created) ? previous.limitedMega?.selected : null;
      if (kept != null) save.limitedMega.selected = kept; else delete save.limitedMega.selected;
    }
    if (!checkMegaEconomySave(previous, save)) return saveReply(409, { error: 'conflict', reason: 'mega-economy', rev: prior ? prior.rev : 0, ...linked });
    if (await campaignSaveConflict(db, account, save, prior ? JSON.parse(prior.save) : null)) {
      return saveReply(409, { error: 'conflict', reason: 'pc-update', campaignReceipt: true, rev: prior ? prior.rev : 0, ...linked });
    }
    let fixed;
    try { fixed = fix ? await fix(db, account, save, prior ? JSON.parse(prior.save) : null) : []; }
    catch (e) {
      if (e.pcConflict) return saveReply(409, { error: 'conflict', reason: 'pc-update', rev: prior ? prior.rev : 0, ...linked });
      throw e;
    }
    // An older client can omit the additive target state; omission is not an explicit reset.
    const sameLine = !!previous && Number(previous.created) === Number(save.created);
    // Fusion entitlements/claim markers are issued only by the atomic event claim route.
    if (['scForms','scClaims','scStyle'].some(k => Object.hasOwn(save,k) || (previous && Object.hasOwn(previous,k)))) {
      for (const k of ['scForms','scClaims']) {
        if (sameLine && previous[k]) save[k] = previous[k]; else delete save[k];
      }
      if (!sameLine) delete save.scStyle;
      else if (!Object.hasOwn(save,'scStyle') && previous.scStyle) save.scStyle = previous.scStyle;
      if (sameLine && Object.hasOwn(save,'scStyle')) {
        const styles = {}, forms = {'571':'571/f/0001','646':null};
        for (const dex of Object.keys(forms)) {
          const value = save.scStyle?.[dex], ent = previous.scForms?.[value?.form];
          if (value && typeof value === 'object' && typeof value.shiny === 'boolean' &&
              (dex === '571' ? value.form === forms[dex] : ['646/f/0001','646/f/0002'].includes(value.form)) &&
              Object.hasOwn(save.owned || {},dex) && ent && Number.isSafeInteger(ent.at) && ent.at >= 0 &&
              typeof ent.shiny === 'boolean' && (!value.shiny || ent.shiny)) styles[dex] = {form:value.form,shiny:value.shiny};
        }
        save.scStyle = styles;
      }
    }
    // Clan expansion dust ledger is server-owned (server/pt-clans-expansion.js): an upload can neither author nor lower it, and a copy
    // that still holds an older ledger (stale dust from before a clan debit/refund) is refused. The final UPDATE re-checks the seq.
    const ledgerSeq = previous && previous.clanLedger && Number.isSafeInteger(previous.clanLedger.seq) ? previous.clanLedger.seq : 0;
    if (ledgerSeq > 0) {
      const claimed = save.clanLedger;
      if (!claimed || !Number.isSafeInteger(claimed.seq) || claimed.seq < ledgerSeq) return saveReply(409, { error: 'conflict', reason: 'clan-economy', rev: prior ? prior.rev : 0, ...linked });
      save.clanLedger = previous.clanLedger;
    } else delete save.clanLedger;
    if (previous && !Object.prototype.hasOwnProperty.call(save, 'target') && sameLine && previous.target) save.target = previous.target;
    // An old tab omits this additive preference map; keep it only within the same save line.
    if (sameLine && !Object.prototype.hasOwnProperty.call(save, 'megaStyle') && previous.megaStyle) save.megaStyle = previous.megaStyle;
    // T039: an old tab omits the profile showcase Mega slots (profile.megas), or the whole profile. Within the same save line an
    // omitted profile keeps the whole stored profile (favourites, title, slots: the Goals editor reads profile.favs), and a
    // profile without megas keeps the stored slots. A copy that has the field, even an empty list, decides for the slots only.
    const ownField = (o, k) => !!o && typeof o === 'object' && !Array.isArray(o) && Object.prototype.hasOwnProperty.call(o, k);
    if (sameLine && ownField(previous.profile, 'megas')) {
      if (!ownField(save, 'profile')) save.profile = previous.profile;
      else if (save.profile && typeof save.profile === 'object' && !Array.isArray(save.profile) && !ownField(save.profile, 'megas')) save.profile.megas = previous.profile.megas;
    }
    // Limited Mega: a copy that never opened the banner, or an older client that does not know the field, must not
    // erase the lifetime counter, an unused choice or the stone, and a stored pull must not pay twice after a reload.
    // The rule is the client's (js/systems/limited-merge.js); only an older copy of the same save line is merged.
    if (sameLine && !deviceChoice) {
      let kept;
      try { kept = globalThis.LimitedMerge.mergeLimitedSave(previous.limitedMega, save.limitedMega, save.created, globalThis.LIMITED_MEGA); }
      catch { return saveReply(409, { error: 'conflict', reason: 'limited-regional-spend', rev: prior.rev, ...linked }); }
      if (kept) save.limitedMega = kept;
    }
    // Mega A2: an old tab omits megaRegion/megaLevel and must not erase a stone, a spend or a level; a stale copy must
    // not re-open a spent stone. Not gated by the flags, so turning them off later keeps what was earned. A save that
    // never had the fields is left untouched (tests/mega-a2-identity.node.mjs).
    if (await stoneIdentityConflict(db, account, save))
      return saveReply(409, { error: 'conflict', reason: 'mega-region-identity', rev: prior ? prior.rev : 0, ...linked });
    // 1.46 (flag on only): a server-issued stone is spent only by /api/mega-region/spend; an upload that shows any other
    // spend is refused before the save changes, so no page can grant itself an unlock, a level or the overflow dust.
    if (await unprovenStoneSpend(db, account, save))
      return saveReply(409, { error: 'conflict', reason: 'mega-region-spend-unproven', rev: prior ? prior.rev : 0, ...linked });
    if (sameLine && !deviceChoice) {
      try { globalThis.MegaRegion.mergeInto(save, previous); }
      catch (e) {
        if (e.megaRegionConflict) return saveReply(409, { error: 'conflict', reason: e.megaRegionConflict, rev: prior.rev, ...linked });
        throw e;
      }
    }
    // Mega A2, every flag state (Review A F1/F2): stones, their use and the levels are the projection of the server rows
    // (server/mega-region-server.js projectA2Save). An uploaded or previously accepted copy is never a grant, the upload
    // rolls nothing, reads no pull count and pays no dust. A save without the fields is untouched.
    await projectA2Save(db, account, save);
    const sentIvEv = ivevEnabled(env) ? JSON.stringify([save.ivm, save.evs]) : null;
    mergeIvEv(save, sameLine ? previous : null);
    const mergedIvEv = sentIvEv !== null && sentIvEv !== JSON.stringify([save.ivm, save.evs]) ? { ivm: save.ivm, evs: save.evs } : null;
    const finalPaidFence=await walletSaveFence(db,account,save,previous,{updated:body.a2===2});
    if (finalPaidFence) return saveReply(409,{...finalPaidFence,rev:prior?.rev||0,...linked});
    // Normal uploads keep their progress. Only the explicit claim path treats client reward effects as a proposal.
    // Both paths reconcile supplied journal markers against the authoritative receipts before writing.
    const receipt = rewards ? await prepareRewardWrite(db, account, save, previous, expected + 1, now,
      claimsRewards ? body.coopClaim : null, ivevEnabled(env)) : null;
    const settled = grants ? settleGrants(db, account, grants, save, base) : null;
    const json = JSON.stringify(save);
    if (enc.encode(json).length > MAX_SAVE_BYTES) return saveReply(413, { error: 'too-large' });
    // Economy shadow check (TASK-ECONOMY-SERVER): the copy this upload replaces, read only when the check is on.
    // It never changes the answer; a failed read only skips the check.
    let prev = null;
    if (env && expected > 0 && shadowOn(env)) { try { prev = await db.prepare('SELECT save, updated_at FROM saves WHERE account_id = ? AND rev = ?').bind(account, expected).first(); } catch { prev = null; } }
    const write = expected === 0
      ? db.prepare(`INSERT INTO saves(account_id, save, rev, updated_at) SELECT ?, ?, 1, ? WHERE ${soloFence.sql} ON CONFLICT(account_id) DO NOTHING`).bind(account, json, now, ...soloFence.args)
      : db.prepare(`UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND COALESCE(json_extract(save,'$.clanLedger.seq'),0)=? AND ${soloFence.sql}${claimsRewards ? ' AND save = ?' : ''}${receipt?.claimFence.sql ?? ''}`)
        .bind(json, now, account, expected, ledgerSeq, ...soloFence.args, ...(claimsRewards ? [prior.save] : []), ...(receipt?.claimFence.args ?? []));
    const after = expected > 0 && soloFence.after ? soloFence.after(expected + 1) : [];
    // A first upload of a current page (it sends an upload id) makes a new generation, kept beside the save with the echo; later
    // uploads stay in the stored one. Requests without an upload id (older pages) write no row and get the answer they always got.
    const names = !!uploadId && !claimsRewards, makes = names && expected === 0 && kept.table;
    const gen = !names ? null : expected === 0 ? (makes ? now : genSince(save)) : storedGen;
    const grantWrites = [...(settled ? settled.statements(expected + 1, json, now) : []), ...(makes ? generationStatements(db, kept, account, now, json) : []),
      ...(names && expected > 0 ? seedStatements(db, kept, account, expected + 1, json, now) : []),
      ...(uploadId && !claimsRewards ? uploadStatements(db, kept, account, uploadId, expected + 1, gen, json, now) : [])];
    const results = rewards || after.length || grantWrites.length ? await db.batch([write, ...after, ...grantWrites, ...(receipt?.statements ?? [])]) : [await write.run()];
    const changes = Number(results[0].meta?.changes) || 0;
    if (changes !== 1) {
      const row = await db.prepare('SELECT rev FROM saves WHERE account_id = ?').bind(account).first();
      return saveReply(409, { error: 'conflict', rev: row ? row.rev : 0, ...linked });
    }
    await updateShinyCounter(db, account, save, expected + 1, json);
    if (prev) await economyShadow(db, account, prev, save, expected + 1, now, { env });
    if (rewards) delete save._w;
    const receipts = rewards ? { coopOwed: owedItems(results.at(-1)), coopMarkers: save.coopCredited || null, coopRewardOwner } : {};
    return respond(200, { rev: expected + 1, updatedAt: now, ...(fixed.length ? { copies: fixed } : {}),
      ...(deviceChoice || claimsRewards ? { resolvedSave: save } : {}), ...(settled && settled.held(expected + 1).length ? { grants: settled.held(expected + 1) } : {}), ...(uploadId && !claimsRewards ? { upload: { id: uploadId, rev: expected + 1 } } : {}), ...(gen === null ? {} : { gen }), ...(mergedIvEv ? { ivev: mergedIvEv } : {}), ...linked, ...receipts });
  } catch (e) {
    const response = dbError(e);
    return rewards && request.method === 'PUT' ? saveReply(response.status, await response.json()) : response;
  }
}
