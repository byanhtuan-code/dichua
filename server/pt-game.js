import { PROFILE_ORDINARY_SQL, PROFILE_DAILY_SQL } from './profile-run-totals.js';
export { PROFILE_DAILY_SQL } from './profile-run-totals.js';
import { socialCode } from './social-follow-core.js';
import { scWindow, chargeStatements as scChargeStatements } from './sc-event.js';
import { prepareMegaClaim, megaClaimStatements, answerMegaClaim } from './c8-mega-claims.js';
import { c8MegaEnabled, c8MegaDisabled } from './c8-release-policy.js';
import { megaModeGate, megaModeTagged } from './mega-mode-gate.js';
import { dailyCalendarEnabled } from './daily-calendar-policy.js';
import { soloHistoryFence, soloRunEnabled, soloHistoryNeedsQuarantine, soloAccountUsed } from './solo-run-policy.js';
import { retainSoloHistory, SOLO_HISTORY_MAX_BYTES, SOLO_HISTORY_MAX_CHARS } from './solo-history-quarantine.js';
import { clanAccountDeleteStatements } from './pt-clans-account.js';
import { clanRunReceiptStatements, drainClanRunReceipts } from './pt-clans-weekly.js';
import { materializedShinyBoard } from './w3-0-shiny-board.js';
// Players, runs, leaderboard, profiles, mail (gifts), promo codes and the admin page for Cloudflare Pages Functions (D1 binding DB).
// Uses the Google session from server/pt-cloud.js; the account id always comes from the session, never from a request body.
// Budget: one run row and up to six best-run projections per clean finish; four bounded place reads.
// Public leaderboard answers are cached for 60 s, without polling. See the synthetic benchmark for table-row counts.
import { cloudConfig, sessionAccount, handleSave, LINK_EVENTS_SCHEMA, archivedLine, archivedReply } from './pt-cloud.js';
import { LINK_SCHEMA } from './pt-telegram.js';
import { plausible, RULES_VERSION } from './plausible.js';
import { endlessAccountDelete } from './endless-account.js';
import { nickProblem } from './nick.js';
import { NICK_HISTORY_SCHEMA, renameStatements, renamed, formerOwner } from './nick-history.js';
import { duelDeleteStatements } from './duel-account.js';
import { countEvent } from './admin-core.js';
import { RUN_MODES, runMode, RECORDS_SQL, SPECIALIST_SQL, profileRecords, profileSpecialist, cleanRunExtras } from './profile-p2.js';
import { chatModBot, CHAT } from './chat-config.js';
import { normalizeRule } from './chat-filter.js';
import { envStr } from './env.js';
import { giftEnabled, GIFT_CAMPAIGNS, campaignById, campaignOpen, campaignView } from './gift-config.js';
import { publicBoard, PUBLIC_BOARD_FROM, PUBLIC_BOARD_WHERE, trainerPublicFields } from './public-ranking.js';
import { profileShowcaseFields } from './profile-showcase.js';
import { bestTop3, top3Places } from './top3-badges.js';
import { ensureEventSchema, ordinaryRunEvent, eventCosmeticOk, eventWindow, eventPrizePlan, awardEventPrizes, EVENT_TABLES } from './pt-event.js';
import { passRunStatements } from './season-pass-xp.js';
import { regionFrameOk } from './pt-dex.js';
import { AVATAR_ART_RE, avatarArtReady } from './avatar-art.js';
import { extractionDeleteStatements } from './extraction-schema.js';
import { extractionRiftDeleteStatements } from './extraction-rift-config.js';
import { extractionHubDeleteStatements } from './extraction-hub-config.js';
import { boundedText } from './body-limit.js';
import { seasonsActive, soloSeasonStatement, soloSeasonRebuild, seasonDeleteStatements } from './seasons-sql.js';
import { meSeasonField } from './seasons.js';
import { regionFinalDeleteLifecycle } from './region-final-account.js';
import { runClearAccountDeleteLifecycle } from './run-clear-account.js';

export const GAME_SCHEMA = Object.freeze([
  `CREATE TABLE IF NOT EXISTS players (account_id TEXT PRIMARY KEY, nick TEXT UNIQUE COLLATE NOCASE, avatar_dex INTEGER DEFAULT 0, avatar_shiny INTEGER DEFAULT 0, frame TEXT DEFAULT '', created_at INTEGER, last_seen INTEGER, banned INTEGER DEFAULT 0, hide_builds INTEGER DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT, season TEXT, region TEXT, partner_dex INTEGER, time_s INTEGER, kills INTEGER, level INTEGER, build TEXT, rules INTEGER, flags TEXT DEFAULT '', created_at INTEGER)`,
  // runs keeps only the per-account index: boards read best_runs, and every extra index costs a written row per run.
  `CREATE INDEX IF NOT EXISTS runs_account ON runs(account_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS best_runs (scope TEXT, region TEXT, partner INTEGER, account_id TEXT, time_s INTEGER, kills INTEGER, level INTEGER, run_id INTEGER, at INTEGER, PRIMARY KEY(scope, region, partner, account_id))`,
  `CREATE INDEX IF NOT EXISTS best_board ON best_runs(scope, region, partner, time_s DESC, kills DESC)`,
  // Friends look up one account's weekly best across regions, not every player's season.
  `CREATE INDEX IF NOT EXISTS best_account_scope ON best_runs(account_id, scope, partner, time_s DESC)`,
  `CREATE TABLE IF NOT EXISTS promo_codes (code TEXT PRIMARY KEY, reward TEXT, max_uses INTEGER, uses INTEGER DEFAULT 0, expires_at INTEGER, created_by TEXT, created_at INTEGER, note TEXT)`,
  `CREATE TABLE IF NOT EXISTS promo_redemptions (code TEXT, account_id TEXT, at INTEGER, PRIMARY KEY(code, account_id))`,
  `CREATE TABLE IF NOT EXISTS gifts (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT, reward TEXT, message TEXT, from_admin TEXT, created_at INTEGER, claimed_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS gifts_account ON gifts(account_id, claimed_at)`,
  `CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER, reporter TEXT, reason TEXT, at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY AUTOINCREMENT, admin TEXT, action TEXT, payload TEXT, at INTEGER)`,
  // Rate limits (promo attempts, reports) without a cache: one row per attempt, counted over the window.
  `CREATE TABLE IF NOT EXISTS attempts (account_id TEXT, kind TEXT, at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS attempts_by ON attempts(account_id, kind, at)`,
  // 1.3 friends: one row per direction, so "my friends" is one index range.
  `CREATE TABLE IF NOT EXISTS friends (a TEXT, b TEXT, since INTEGER, PRIMARY KEY(a, b))`,
  `CREATE TABLE IF NOT EXISTS friend_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, from_id TEXT, to_id TEXT, created_at INTEGER, status TEXT)`,
  `CREATE INDEX IF NOT EXISTS friend_requests_to ON friend_requests(to_id, status)`,
  `CREATE INDEX IF NOT EXISTS friend_requests_from ON friend_requests(from_id, created_at)`,
  // 1.3 daily challenge: only the ranked attempt of each day is stored; training runs are not.
  `CREATE TABLE IF NOT EXISTS daily_runs (day TEXT, account_id TEXT, started_at INTEGER, finished_at INTEGER, time_s INTEGER DEFAULT 0, kills INTEGER DEFAULT 0, level INTEGER DEFAULT 0, flags TEXT DEFAULT '', PRIMARY KEY(day, account_id))`,
  `CREATE INDEX IF NOT EXISTS daily_board ON daily_runs(day, time_s DESC, kills DESC)`,
  // 1.15.1: boards and the daily attempt look at account links (server/pt-link.js).
  ...LINK_SCHEMA, ...LINK_EVENTS_SCHEMA,
  // D-46: the one-time nickname change and the reserved old nicks (server/nick-history.js).
  ...NICK_HISTORY_SCHEMA
]);
// Columns added after the first release of these tables; ADD COLUMN fails harmlessly when it already exists.
export const GAME_COLUMNS = Object.freeze([
  ['players', 'best_rank', 'INTEGER DEFAULT 0'],
  ['players', 'best_rank_season', "TEXT DEFAULT ''"],
  // 04.11.2026: an event avatar picture (AVATAR_ART_RE) shown in place of the avatar_dex portrait; '' is none.
  ['players', 'avatar_art', "TEXT DEFAULT ''"]
]);

const REGIONS = ['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea'];
// Region reward frames (region-<id>) come from the same region list.
const FRAME_RE = new RegExp('^(|type-(normal|fire|water|grass|electric|psychic|ice|fighting|poison|ground|flying|bug|rock|ghost|dragon|dark|steel|fairy)|season1|top100|shiny10|dex100|daily|hw26|hw26-top50|hw26-top100|hw26-bronze|hw26-silver|hw26-gold|region-(' + REGIONS.join('|') + '))$');
// The season of the 1.2 launch; a listed run in it or earlier unlocks the First season frame. Keep equal to G.ONLINE.firstSeason.
export const FIRST_SEASON = '2026-W43';
export const FRIEND_REQUEST_TTL = 30 * 86400000;
const MAX_DEX = 1025, BOARD_SIZE = 100, BOARD_TTL = 60, PROMO_PER_HOUR = 10, REPORTS_PER_DAY = 20, GIFT_BATCH = 5000;

// ---------- small helpers ----------
// Expected refusals (taken nick, used code) answer 200 with ok:false so the browser console stays clean; status codes stay for real faults.
const soft = error => json(200, { ok: false, error });
const json = (status, body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });
const originOf = request => { try { return new URL(request.url).origin; } catch { return ''; } };
const sameOrigin = (request, cfg) => request.headers.get('Origin') === cfg.origin;
const dbError = e => /limit|quota|exceeded/i.test(String(e && e.message)) ? json(503, { error: 'quota' }) : json(503, { error: 'unavailable' });
async function body(request, max = 16 * 1024) {
  // Bounded read (security review 1.44 F7): an oversized body is refused without buffering it; same acceptance as before.
  const t = await boundedText(request, max);
  if (t === null || t.length > max) return null;
  try { const v = JSON.parse(t); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
}

/* ISO week season, Monday 00:00 UTC: '2026-W43'. */
export function seasonOf(ms = Date.now()) {
  const d = new Date(Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth(), new Date(ms).getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const year = d.getUTCFullYear(), week = Math.ceil(((d - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/* UTC day of the daily challenge: '2026-10-20'. */
export const dayOf = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
export const DAILY_TOP = 10, DAILY_FRAME_DAYS = 7;
/* The Daily challenge frame: a clean top-10 place on one of the last 7 finished days. Reads at most 7 x 10 rows. */
export async function dailyFrameOk(db, account, now = Date.now()) {
  return !!(await dailyFrameStatement(db, account, now).first());
}
function dailyFrameStatement(db, account, now) {
  const today = dayOf(now), from = dayOf(now - DAILY_FRAME_DAYS * 86400000);
  return db.prepare(`SELECT d.day FROM daily_runs d WHERE d.account_id = ? AND d.flags = '' AND d.finished_at IS NOT NULL AND d.day >= ? AND d.day < ?
    AND (SELECT COUNT(*) FROM (SELECT 1 FROM daily_runs o WHERE o.day = d.day AND o.flags = '' AND o.finished_at IS NOT NULL
      AND (o.time_s > d.time_s OR (o.time_s = d.time_s AND o.kills > d.kills)) LIMIT ${DAILY_TOP})) < ${DAILY_TOP} LIMIT 1`).bind(account, from, today);
}

/* A reward is one JSON object; every field is optional. Returns a clean copy or null. */
export function cleanReward(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  const out = {};
  const n = (v, max) => Number.isSafeInteger(v) && v > 0 && v <= max;
  if (r.dust !== undefined) { if (!n(r.dust, 1_000_000)) return null; out.dust = r.dust; }
  if (r.t1 !== undefined) { if (!n(r.t1, 1000)) return null; out.t1 = r.t1; }
  if (r.t10 !== undefined) { if (!n(r.t10, 100)) return null; out.t10 = r.t10; }
  for (const k of ['mon', 'egg']) {
    if (r[k] === undefined) continue;
    const m = r[k];
    if (!m || !n(m.dex, MAX_DEX)) return null;
    out[k] = { dex: m.dex, shiny: m.shiny === true };
  }
  return Object.keys(out).length ? out : null;
}

const ready = new WeakSet();
export async function ensureGameSchema(db) {
  if (ready.has(db)) return;
  await db.batch(GAME_SCHEMA.map(s => db.prepare(s)));
  for (const [t, c, type] of GAME_COLUMNS) {
    try { await db.prepare(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`).run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  ready.add(db); avatarArtReady(db);
}

const adminIds = env => envStr(env, 'ADMIN_ACCOUNT_IDS').split(',').map(s => s.trim()).filter(Boolean);
const isAdmin = (env, account) => !!account && adminIds(env).includes(account);

/* Common entry: configuration, origin and session. */
async function ctx(request, env, now, given = null) {
  const cfg = given || cloudConfig(env);
  if (!cfg.enabled) return { error: json(404, { error: 'disabled' }) };
  if (originOf(request) !== cfg.origin) return { error: json(403, { error: 'origin' }) };
  if (request.method !== 'GET' && !sameOrigin(request, cfg)) return { error: json(403, { error: 'origin' }) };
  const account = await sessionAccount(cfg, request.headers.get('Cookie'), now);
  await ensureGameSchema(cfg.db);
  return { cfg, db: cfg.db, account };
}
const player = (db, account) => db.prepare('SELECT * FROM players WHERE account_id = ?').bind(account).first();
// The own row with the time of the one-time nick change (0 while it is unused); same single-row read as player().
const ownPlayer = (db, account) => db.prepare(`SELECT p.*, COALESCE(h.changed_at, 0) AS nick_changed_at FROM players p
  LEFT JOIN nick_history h ON h.account_id = p.account_id WHERE p.account_id = ?`).bind(account).first();
async function cloudSave(db, account) {
  try {
    const row = await db.prepare('SELECT save FROM saves WHERE account_id = ?').bind(account).first();
    return row ? JSON.parse(row.save) : null;
  } catch { return null; }
}
async function attempts(db, account, kind, windowMs, now) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE account_id = ? AND kind = ? AND at > ?').bind(account, kind, now - windowMs).first();
  return Number(r && r.n) || 0;
}
const note = (db, account, kind, now) => db.prepare('INSERT INTO attempts(account_id, kind, at) VALUES(?, ?, ?)').bind(account, kind, now);

// ---------- me and nick ----------
/* GET /api/me: the signed-in player's row (or none yet), whether they are an admin, and the unclaimed gift count.
   POST /api/me {avatar_dex, avatar_shiny, avatar_art, frame, hide_builds}: profile choices; the avatar must be in the cloud collection,
   an event avatar (avatar_art) owned by the account. */
export async function accountHistoryKey(account) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('pt-history:v1:' + account)))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

export async function handleMe(request, env, { now = Date.now(), cfg: given = null } = {}) {
  try {
    const c = await ctx(request, env, now, given); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(200, { signedIn: false, c8MegaEnabled: c8MegaEnabled(env) });
    let p = await ownPlayer(db, account);
    if (request.method === 'GET') {
      // last_seen moves at most once an hour, so a busy player costs few writes.
      if (p && now - (p.last_seen || 0) > 3600 * 1000) await db.prepare('UPDATE players SET last_seen = ? WHERE account_id = ?').bind(now, account).run();
      const reads = [db.prepare('SELECT COUNT(*) AS n FROM gifts WHERE account_id = ? AND claimed_at IS NULL').bind(account)];
      if (p) reads.push(
        db.prepare("SELECT COUNT(*) AS n FROM friend_requests WHERE to_id = ? AND status = 'open' AND created_at > ?").bind(account, now - FRIEND_REQUEST_TTL),
        dailyFrameStatement(db, account, now)
      );
      const [giftsResult, friendResult, dailyResult] = await db.batch(reads);
      const g = giftsResult.results?.[0];
      const admin = isAdmin(env, account);
      // 1.3: open trade offers waiting for this player also light the Mail badge.
      let trades = 0;
      try { const t = await db.prepare("SELECT COUNT(*) AS n FROM trades WHERE to_id = ? AND status = 'open' AND created_at > ?").bind(account, now - 3 * 86400000).first(); trades = Number(t && t.n) || 0; } catch { trades = 0; }
      // 1.3: friend requests also light the Mail badge; the Daily challenge frame lasts a week and is taken off after it.
      let friendReq = 0, dailyFrame = false;
      if (p) {
        const fr = friendResult.results?.[0];
        friendReq = Number(fr && fr.n) || 0;
        dailyFrame = !!dailyResult.results?.[0];
        if (p.frame === 'daily' && !dailyFrame) { await db.prepare("UPDATE players SET frame = '' WHERE account_id = ?").bind(account).run(); p.frame = ''; }
      }
      const historyKey = await accountHistoryKey(account);
      const top3Badge = p ? await top3Of(db, account, now) : null;
      return json(200, { signedIn: true, historyKey, player: p ? publicPlayer(p, true) : null, top3Badge, gifts: Number(g && g.n) || 0, trades, friendReq, dailyFrame, admin, ...(admin ? { accountId: account } : {}), c8MegaEnabled: c8MegaEnabled(env), ...(dailyCalendarEnabled(env) ? { dailyCalendar: true } : {}), ...(scWindow(env) ? { scFusion: true } : {}), rules: RULES_VERSION, season: seasonOf(now), ...await meSeasonField(env, db, now) });
    }
    if (request.method !== 'POST') return json(405, { error: 'method' });
    if (!p) return json(409, { error: 'no-nick' });
    const b = await body(request); if (!b) return json(400, { error: 'bad-body' });
    const set = {};
    if (b.hide_builds !== undefined) set.hide_builds = b.hide_builds ? 1 : 0;
    if (b.frame !== undefined) {
      if (typeof b.frame !== 'string' || !FRAME_RE.test(b.frame)) return json(400, { error: 'frame' });
      // Special frames are checked here; type frames need the species list, which only the client has, so only their name is checked.
      if (['shiny10', 'dex100'].includes(b.frame)) {
        const save = await cloudSave(db, account);
        const n = b.frame === 'shiny10' ? Object.keys((save && save.shiny) || {}).length : Object.keys((save && save.owned) || {}).length;
        if (n < (b.frame === 'shiny10' ? 10 : 100)) return soft('frame-locked');
      }
      if (b.frame === 'top100' && !(p.best_rank >= 1 && p.best_rank <= 100)) return soft('frame-locked');
      if (b.frame === 'daily' && !(await dailyFrameOk(db, account, now))) return soft('frame-locked');
      if (b.frame === 'season1' && !(p.best_rank_season && p.best_rank_season <= FIRST_SEASON)) return soft('frame-locked');
      // 1.15 event frames: owned when a claimed book tier or an awarded place prize carries them (server/pt-event.js).
      if (/^hw26/.test(b.frame) && !(await eventCosmeticOk(db, account, 'frames', b.frame))) return soft('frame-locked');
      // Region reward frames: owned when the account has that region's reward record (server/pt-dex.js).
      if (/^region-/.test(b.frame) && !(await regionFrameOk(db, account, b.frame))) return soft('frame-locked');
      set.frame = b.frame;
    }
    if (b.avatar_dex !== undefined) {
      const dex = b.avatar_dex, shiny = b.avatar_shiny === true;
      if (!Number.isSafeInteger(dex) || dex < 0 || dex > MAX_DEX) return json(400, { error: 'avatar' });
      if (dex) {
        const save = await cloudSave(db, account);
        const owned = save && save.owned && save.owned[dex], hasShiny = save && save.shiny && save.shiny[dex];
        if (!owned || (shiny && !hasShiny)) return soft('avatar-not-owned');
      }
      set.avatar_dex = dex; set.avatar_shiny = shiny && dex ? 1 : 0;
      set.avatar_art = '';                       // A Pokémon avatar takes the place of an event avatar.
    }
    // 04.11.2026: an event avatar the account owns (a claimed Book tier or an awarded place prize carries it). avatar_dex
    // stays as it was, so an older tab that knows only avatarDex keeps showing that portrait.
    if (b.avatar_art !== undefined) {
      if (b.avatar_dex !== undefined || typeof b.avatar_art !== 'string' || !AVATAR_ART_RE.test(b.avatar_art)) return json(400, { error: 'avatar' });
      if (b.avatar_art && !(await eventCosmeticOk(db, account, 'avatars', b.avatar_art))) return soft('avatar-locked');
      set.avatar_art = b.avatar_art;
    }
    const keys = Object.keys(set);
    if (!keys.length) return json(400, { error: 'nothing' });
    await db.prepare(`UPDATE players SET ${keys.map(k => k + ' = ?').join(', ')} WHERE account_id = ?`).bind(...keys.map(k => set[k]), account).run();
    p = await ownPlayer(db, account);
    return json(200, { ok: true, player: publicPlayer(p, true) });
  } catch (e) { return dbError(e); }
}

/* GET /api/nick?check=Name: free or not (a reserved old nick counts as taken, without saying why).
   POST /api/nick {nick}: first-time choice. POST /api/nick {nick, from, rename: true}: the one-time change (D-46), where
   `from` is the nick the player saw; see renameStatements in server/nick-history.js. */
export async function handleNick(request, env, { now = Date.now(), cfg: given = null } = {}) {
  try {
    const c = await ctx(request, env, now, given); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    if (request.method === 'GET') {
      const nick = new URL(request.url).searchParams.get('check') || '';
      const bad = nickProblem(nick);
      if (bad) return json(200, { free: false, reason: bad });
      const taken = await db.prepare('SELECT 1 FROM players WHERE nick = ? UNION ALL SELECT 1 FROM nick_history WHERE old_nick = ? LIMIT 1').bind(nick, nick).first();
      return json(200, { free: !taken, reason: taken ? 'taken' : null });
    }
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const b = await body(request); const nick = b && typeof b.nick === 'string' ? b.nick : '';
    const bad = nickProblem(nick);
    if (bad) return soft(bad);
    if (b.rename === true) return await renameNick(db, account, typeof b.from === 'string' ? b.from : '', nick, now);
    if (await player(db, account)) return soft('has-nick');
    try {
      // A reserved old nick is refused inside the same statement, so a change elsewhere cannot slip in between.
      const r = await db.prepare(`INSERT INTO players(account_id, nick, created_at, last_seen) SELECT ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM nick_history WHERE old_nick = ?)`).bind(account, nick, now, now, nick).run();
      if (!(Number(r && r.meta && r.meta.changes) > 0)) return soft('taken');
    } catch (e) { if (/unique|constraint/i.test(String(e && e.message))) return soft('taken'); throw e; }
    return json(200, { ok: true, player: publicPlayer(await ownPlayer(db, account), true) });
  } catch (e) { return dbError(e); }
}

/* The one-time change. Success is decided only by the batch result; any other outcome is explained from a fresh read,
   so a repeat after a lost answer, a stale tab and a second device all get a definite reason and the current player. */
async function renameNick(db, account, from, nick, now) {
  const p = await player(db, account);
  if (!p) return soft('no-nick');
  // Only a change of letter case of the nick the player saw: refused before the batch, so the single change is not spent
  // on it. Case-insensitive like the batch (and stricter than NOCASE outside ASCII). A repeat after a lost answer
  // (from = old nick, nick = current one) goes on and is answered already-changed.
  const fold = v => String(v).toLowerCase();
  if (fold(p.nick) === fold(from) && fold(nick) === fold(from)) return soft('same');
  let results = null;
  try { results = await db.batch(renameStatements(db, account, from, nick, now)); }
  catch (e) { if (!/constraint/i.test(String(e && e.message))) throw e; }   // unique nick, used change or guard: rolled back
  if (renamed(results)) {
    // The history row is the lasting record; the admin log line is best-effort and never undoes the change.
    try { await db.prepare('INSERT INTO admin_log(admin, action, payload, at) VALUES(?, ?, ?, ?)').bind('player', 'nick-change', JSON.stringify({ account, from: p.nick, to: nick }), now).run(); } catch { /* journal only */ }
    return json(200, { ok: true, player: publicPlayer(await ownPlayer(db, account), true) });
  }
  const fresh = await db.prepare(`SELECT p.*, COALESCE(h.changed_at, 0) AS nick_changed_at, (p.nick = ?) AS seen FROM players p
    LEFT JOIN nick_history h ON h.account_id = p.account_id WHERE p.account_id = ?`).bind(from, account).first();
  if (!fresh) return soft('no-nick');
  const answer = error => json(200, { ok: false, error, player: publicPlayer(fresh, true) });
  if (fresh.nick_changed_at) return answer('already-changed');
  if (fresh.banned) return answer('banned');
  if (!fresh.seen) return answer('stale');
  const taken = await db.prepare('SELECT 1 FROM players WHERE nick = ? AND account_id <> ? UNION ALL SELECT 1 FROM nick_history WHERE old_nick = ? LIMIT 1').bind(nick, account, nick).first();
  return answer(taken ? 'taken' : 'server');
}

function publicPlayer(p, own = false) {
  const out = { nick: p.nick, avatarDex: p.avatar_dex || 0, avatarShiny: !!p.avatar_shiny, avatarArt: p.avatar_art || '', frame: p.frame || '', since: p.created_at || 0, bestRank: p.best_rank || 0, bestRankSeason: p.best_rank_season || '' };
  if (own) {
    out.hideBuilds = !!p.hide_builds; out.banned = !!p.banned;
    // D-46: when the one-time nick change was used (0: still available); only rows read with ownPlayer carry it.
    if (p.nick_changed_at !== undefined) out.nickChangedAt = Number(p.nick_changed_at) || 0;
  }
  return out;
}

// ---------- runs ----------
function cleanBuild(b) {
  if (!Array.isArray(b)) return [];
  return b.slice(0, 12).map(m => ({ id: String(m && m.id || '').slice(0, 32), lvl: Number.isSafeInteger(m && m.lvl) ? m.lvl : 0, evo: !!(m && m.evo) })).filter(m => /^[a-z0-9-]+$/.test(m.id));
}
/* Leaderboards read best_runs: one row per player for each (scope, region, partner), with UTC day/month, ISO week and all-time scopes
   and partner 0 means any partner. A finished run updates at most six rows, and only when it beats the stored best, so
   ranking reads a few rows through the index instead of scanning every run (D1 counts scanned rows). */
export const monthOf = (ms = Date.now()) => dayOf(ms).slice(0, 7);
const SCOPES = (at, partner) => [[seasonOf(at), 0], ['all', 0], [seasonOf(at), partner], ['all', partner], ['d:' + dayOf(at), 0], ['m:' + monthOf(at), 0]];
// An explicit valid period wins over legacy season. Missing/invalid period retains the weekly/all default.
export function boardPeriod(params, at) {
  const q = params.get('period');
  const period = ['d', 'w', 'm', 'a'].includes(q) ? q : params.get('season') === 'all' ? 'a' : 'w';
  const d = new Date(at), midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const scope = { d: 'd:' + dayOf(at), w: seasonOf(at), m: 'm:' + monthOf(at), a: 'all' }[period];
  const resetsAt = { d: midnight + 86400000, w: midnight + (7 - (d.getUTCDay() + 6) % 7) * 86400000, m: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1), a: null }[period];
  return { period, scope, resetsAt };
}
/* C10: the current regional all-players boards a profile, /api/me or a lobby badge is derived from. */
const top3Boards = now => [
  { period: 'w', scope: seasonOf(now), regions: REGIONS },
  { period: 'd', scope: 'd:' + dayOf(now), regions: REGIONS },
  { period: 'm', scope: 'm:' + monthOf(now), regions: REGIONS },
  { period: 'a', scope: 'all', regions: REGIONS }
];
const top3Of = async (db, account, at) => bestTop3(await top3Places(db, account, top3Boards(at)));
// Only an existing D1 account id may be looked up. Firebase/room display names are a different namespace.
const TOP3_ACCOUNT = /^(google_[a-f0-9]{64}|tg_[1-9]\d{0,19})$/;
const TOP3_UIDS_MAX = 8;
const better = 'excluded.time_s > best_runs.time_s OR (excluded.time_s = best_runs.time_s AND (excluded.kills > best_runs.kills OR (excluded.kills = best_runs.kills AND excluded.run_id < best_runs.run_id)))';
const upsertBest = (db, scope, region, partner, account, r) => db.prepare(
  `INSERT INTO best_runs(scope, region, partner, account_id, time_s, kills, level, run_id, at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(scope, region, partner, account_id) DO UPDATE SET time_s = excluded.time_s, kills = excluded.kills, level = excluded.level, run_id = excluded.run_id, at = excluded.at WHERE ${better}`)
  .bind(scope, region, partner, account, r.time_s, r.kills, r.level, r.id, r.created_at);
// Called only after INSERT runs in the same atomic D1 batch. D1 executes that batch serially:
// MAX(id) is this batch's new AUTOINCREMENT run, unaffected by best_runs rowids or concurrent requests.
const projectInsertedRun = (db, scope, partner, account) => db.prepare(
  `INSERT INTO best_runs(scope, region, partner, account_id, time_s, kills, level, run_id, at)
   SELECT ?, region, ?, account_id, time_s, kills, level, id, created_at FROM runs
   WHERE id = (SELECT MAX(id) FROM runs) AND account_id = ?
   ON CONFLICT(scope, region, partner, account_id) DO UPDATE SET time_s = excluded.time_s, kills = excluded.kills, level = excluded.level, run_id = excluded.run_id, at = excluded.at WHERE ${better}`)
  .bind(scope, partner, account);
// Private places and gaps apply the same clean/unbanned predicate as the public board.
const AHEAD = `${PUBLIC_BOARD_FROM} WHERE ${PUBLIC_BOARD_WHERE} AND b.time_s >= ? AND (b.time_s > ? OR (b.time_s = ? AND (b.kills > ? OR (b.kills = ? AND b.run_id < ?))))`;
// Places are counted up to 1000 (each counted row is a D1 read); further down the answer is "1000+".
const RANK_CAP = 1000;
// Persist reward eligibility in the same transaction as the projections. The later response reads
// may fail independently; no already-earned place may depend on a future request or queued retry.
const storeSeasonPlace = (db, scope, region, account) => db.prepare(
  `WITH mine AS MATERIALIZED (
     SELECT b.* ${PUBLIC_BOARD_FROM} WHERE ${PUBLIC_BOARD_WHERE} AND b.account_id = ?
   ), season_rank AS MATERIALIZED (
     SELECT MIN(${RANK_CAP}, 1 + (SELECT COUNT(*) FROM (SELECT 1 ${PUBLIC_BOARD_FROM}
       WHERE ${PUBLIC_BOARD_WHERE} AND b.time_s >= m.time_s
       AND (b.time_s > m.time_s OR (b.time_s = m.time_s AND (b.kills > m.kills OR (b.kills = m.kills AND b.run_id < m.run_id))))
       LIMIT ${RANK_CAP}))) AS rank FROM mine m
   ) UPDATE players SET best_rank = season_rank.rank, best_rank_season = ? FROM season_rank
   WHERE players.account_id = ? AND (COALESCE(best_rank_season, '') <> ? OR COALESCE(best_rank, 0) = 0 OR season_rank.rank < best_rank)`)
  .bind(scope, region, 0, account, scope, region, 0, scope, account, scope);
async function rankOf(db, scope, region, partner, account) {
  const mine = await db.prepare(`SELECT b.* ${PUBLIC_BOARD_FROM} WHERE ${PUBLIC_BOARD_WHERE} AND b.account_id = ?`).bind(scope, region, partner, account).first();
  if (!mine) return null;
  const args = [scope, region, partner, mine.time_s, mine.time_s, mine.time_s, mine.kills, mine.kills, mine.run_id];
  const ahead = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 ${AHEAD} LIMIT ${RANK_CAP})`).bind(...args).first();
  const n0 = Number(ahead && ahead.n) || 0;
  if (n0 >= RANK_CAP) return { rank: RANK_CAP, over: true, time: mine.time_s, kills: mine.kills, next: null };
  const rank = n0 + 1;
  let next = null;
  if (rank > 1) {
    const n = await db.prepare(`SELECT b.time_s ${AHEAD} ORDER BY b.time_s ASC, b.kills ASC, b.run_id DESC LIMIT 1`).bind(...args).first();
    if (n) next = { rank: rank - 1, gap: Math.max(0, n.time_s - mine.time_s) };
  }
  return { rank, time: mine.time_s, kills: mine.kills, next };
}
/* Rebuild one player's best rows from their visible runs (after an admin hides a run). */
async function rebuildBest(db, account, env = null) {
  await db.prepare('DELETE FROM best_runs WHERE account_id = ?').bind(account).run();
  // T041: with SEASONS_ENABLED on (and 0056 present) the season scopes are rebuilt from the same visible runs.
  if (env && await seasonsActive(env, db)) await soloSeasonRebuild(db, account).run();
  const runs = (await db.prepare("SELECT r.* FROM runs r JOIN players p ON p.account_id = r.account_id WHERE r.account_id = ? AND r.flags = '' AND p.banned = 0 ORDER BY r.time_s DESC, r.kills DESC, r.id ASC").bind(account).all()).results || [];
  for (const r of runs) for (const [scope, partner] of SCOPES(r.created_at, r.partner_dex)) await upsertBest(db, scope, r.region, partner, account, r).run();
}

// 1.15b: client run ids. The window covers the client's queue (48 h) with room to spare; the lookup reads this
// account's runs of the window through runs_account.
const RUN_ID = /^[A-Za-z0-9_-]{10,40}$/, RUN_ID_WINDOW = 72 * 3600 * 1000;
const sameRun = (db, account, rid, now) => db.prepare(`SELECT id, region, flags FROM runs WHERE account_id = ? AND created_at >= ? AND json_extract(build, '$.rid') = ? ORDER BY id LIMIT 1`)
  .bind(account, now - RUN_ID_WINDOW, rid).first();
/* The answer for a run stored earlier: the same shape as a first upload, with the current places. */
async function answerRun(db, account, r, now, repeat) {
  if (r.flags) return json(200, { ok: true, listed: false, repeat });
  const season = seasonOf(now), region = r.region;
  try {
    const seasonRank = await rankOf(db, season, region, 0, account);
    const allRank = await rankOf(db, 'all', region, 0, account);
    const dayRank = await rankOf(db, 'd:' + dayOf(now), region, 0, account);
    const monthRank = await rankOf(db, 'm:' + monthOf(now), region, 0, account);
    return json(200, { ok: true, listed: true, repeat, id: r.id, season, region, dayRank, seasonRank, monthRank, allRank });
  } catch {
    return json(200, { ok: true, listed: true, repeat, id: r.id, season, region, ranksPending: true });
  }
}

/* POST /api/run {region, partner_dex, time_s, kills, level, build, rules, stats, rid?}: stores the run (one write) and answers with places. */
export async function handleRun(request, env, { now = Date.now(), cfg: given = null } = {}) {
  const modeGate = await megaModeGate(request, env);
  if (modeGate) return modeGate;
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await ctx(request, env, now, given); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    const p = await player(db, account);
    if (!p) return json(409, { error: 'no-nick' });
    // 1.44 F7: bounded read; an oversized body is cancelled, never buffered in full (flag OFF: 400 as before, ON: 413).
    const rawRunBody=await boundedText(request,SOLO_HISTORY_MAX_CHARS);let b;
    if(rawRunBody===null)return soloRunEnabled(env)?json(413,{error:'too-large'}):json(400,{error:'bad-body'});
    if(soloRunEnabled(env) && new TextEncoder().encode(rawRunBody).length>SOLO_HISTORY_MAX_BYTES)return json(413,{error:'too-large'});
    if(rawRunBody.length>SOLO_HISTORY_MAX_CHARS)return soloRunEnabled(env)?json(413,{error:'too-large'}):json(400,{error:'bad-body'});
    try {b=JSON.parse(rawRunBody);}catch {return json(400,{error:'bad-body'});}
    if(!b || typeof b!=='object' || Array.isArray(b))return json(400,{error:'bad-body'});
    if (megaModeTagged(b)) return json(200, { ok: true, listed: false, runMode: 'mega' });
    if (Object.hasOwn(b, 'soloRunId') && !soloRunEnabled(env) && !await soloAccountUsed(db, account)) delete b.soloRunId;
    if(await soloHistoryNeedsQuarantine(db,account,env,b)) {
      if(new TextEncoder().encode(rawRunBody).length>SOLO_HISTORY_MAX_BYTES)return json(413,{error:'too-large'});
      if(!REGIONS.includes(b.region) || !Number.isSafeInteger(b.partner_dex) || b.partner_dex<1 || b.partner_dex>MAX_DEX)return json(400,{error:'bad-run'});
      const retained=await retainSoloHistory(db,account,b,rawRunBody,now);
      return json(retained.status,retained.body);
    }
    if (Object.hasOwn(b, 'megaClaim') && !c8MegaEnabled(env)) return c8MegaDisabled();
    const soloFence=await soloHistoryFence(db,account,b,now);
    if(soloFence.pending)return json(409,{error:'solo-run-active'});
    if(soloFence.receipt?.history_id) {
      const prior=await db.prepare('SELECT * FROM runs WHERE id=? AND account_id=?').bind(soloFence.receipt.history_id,account).first();
      if(prior)return answerRun(db,account,prior,now,true);
      return json(200,{ok:true,listed:false,repeat:true});
    }
    const region = REGIONS.includes(b.region) ? b.region : null;
    if (!region || !Number.isSafeInteger(b.partner_dex) || b.partner_dex < 1 || b.partner_dex > MAX_DEX) return json(400, { error: 'bad-run' });
    const run = { time_s: b.time_s, kills: b.kills, level: b.level, rules: b.rules };
    // 1.15b: a client run id makes a repeated upload (an unanswered first try, a retry from the queue) idempotent: the
    // stored run is answered again and no second row is written. Older clients send none and keep the old behaviour.
    const rid = typeof b.rid === 'string' && RUN_ID.test(b.rid) ? b.rid : null;
    const mega = b.megaClaim ? await prepareMegaClaim({db,account,request,env,now,cfg:c.cfg},b.megaClaim,{...run,region,partner_dex:b.partner_dex,rid,build:cleanBuild(b.build)}) : null;
    if (mega?.error) return json(mega.status || 409,{error:mega.error});
    if (mega?.replay) {
      try { await drainClanRunReceipts({...env,DB:db},{account}); } catch { /* Existing C4 durable outbox remains pending. */ }
      return json(200,{ok:true,listed:mega.replay.receipt.accepted,id:mega.replay.nativeRunId,repeat:true,megaClaim:mega.replay.receipt,ranksPending:true});
    }
    if (rid) { const seen = await sameRun(db, account, rid, now); if (seen) { try { await drainClanRunReceipts({...env,DB:db},{account}); } catch { /* Durable outbox retries on the next feature action. */ } return answerRun(db, account, seen, now, true); } }
    // History-only co-op uploads cannot impose or hide a solo cooldown; every other row keeps the production rule.
    const last = await db.prepare("SELECT created_at FROM runs WHERE account_id = ? AND (flags IS NULL OR flags <> 'coop') ORDER BY created_at DESC LIMIT 1").bind(account).first();
    // P2 #8: a co-op history row never reaches the solo board, so it skips the solo plausibility gate and is stored with
    // its own flag. Every ranking projection, season place and reward below already skips any non-empty flag.
    const coopHistory = b.mode === 'coop';
    const why = coopHistory ? [] : plausible(run, { now, lastAt: last ? last.created_at : 0 });
    const flags = p.banned ? 'suspect' : coopHistory ? 'coop' : why.length ? 'suspect' : '';
    const season = seasonOf(now);
    const statsText = b.stats && typeof b.stats === 'object' && !Array.isArray(b.stats) ? JSON.stringify(b.stats) : '{}';
    // A fresh nonce marks the row this request stores, so batch statements can tell it from a racing copy (I-1).
    const nonce = rid ? crypto.randomUUID() : null;
    const build = JSON.stringify({ moves: cleanBuild(b.build), stats: statsText.length <= 4000 ? JSON.parse(statsText) : {}, ...(rid ? { rid, nonce } : {}), ...cleanRunExtras(b.mode) });
    const values = [account, season, region, b.partner_dex, Number.isSafeInteger(run.time_s) ? run.time_s : 0, Number.isSafeInteger(run.kills) ? run.kills : 0, Number.isSafeInteger(run.level) ? run.level : 0, build, Number.isSafeInteger(run.rules) ? run.rules : 0, flags, now];
    // With a run id the insert is conditional, so two copies racing past the check above still store one row. A skipped
    // insert leaves MAX(id) on that same run, which the projections below then only write again unchanged.
    const insert = rid
      ? db.prepare(`INSERT INTO runs(account_id, season, region, partner_dex, time_s, kills, level, build, rules, flags, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE NOT EXISTS (SELECT 1 FROM runs WHERE account_id = ? AND created_at >= ? AND json_extract(build, '$.rid') = ?) AND ${soloFence.sql}`).bind(...values, account, now - RUN_ID_WINDOW, rid,...soloFence.args)
      : db.prepare(`INSERT INTO runs(account_id, season, region, partner_dex, time_s, kills, level, build, rules, flags, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${soloFence.sql}`).bind(...values,...soloFence.args);
    // 1.15 event: a clean run while the event is live adds a few book candles in the same batch (never for a flagged run).
    // With a run id the candles follow the conditional insert: only the request that stored the row adds them (I-1).
    const eventStmts = flags ? [] : await ordinaryRunEvent(db, env, account, run, now, undefined, rid ? { rid, nonce, since: now - RUN_ID_WINDOW } : null);
    const scWindowNow = !flags && rid ? scWindow(env) : null;
    if (scWindowNow) await ensureEventSchema(db);
    const scStmts = scWindowNow ? scChargeStatements(db, scWindowNow, account, { run, rid, nonce, now, since: Math.max(0, now - RUN_ID_WINDOW) }) : [];
    const soloReceipt = b.soloRunId ? [db.prepare(`UPDATE solo_run_receipts SET history_id=(SELECT id FROM runs WHERE account_id=? AND json_extract(build,'$.rid')=? AND json_extract(build,'$.nonce')=?) WHERE account_id=? AND run_id=? AND history_id IS NULL AND changes()=1`).bind(account,rid,nonce,account,b.soloRunId)] : [];
    const stored = await db.batch([insert, ...soloReceipt, ...await passRunStatements(db, env, account, nonce, now), ...await clanRunReceiptStatements({...env,DB:db},{canonicalAccountId:account,acceptedAt:now},{kind:'ordinary-solo',nonce}), ...(mega ? megaClaimStatements(mega,{nonce,accepted:!flags}) : []), ...(!flags ? [
      ...SCOPES(now, b.partner_dex).map(([scope, partner]) => projectInsertedRun(db, scope, partner, account)),
      ...(await seasonsActive(env, db) ? [soloSeasonStatement(db, account)] : []),
      storeSeasonPlace(db, season, region, account),
      ...eventStmts, ...scStmts
    ] : [])]);
    const ins = stored[0];
    const megaResult = mega ? await answerMegaClaim(mega) : null;
    if (rid && !(ins.meta && ins.meta.changes)) { const seen = await sameRun(db, account, rid, now); if (seen) { try { await drainClanRunReceipts({...env,DB:db},{account}); } catch { /* Durable outbox retries on the next feature action. */ } return answerRun(db, account, seen, now, true); } }
    if (flags) return json(200, { ok: true, listed: false, ...(megaResult ? {megaClaim:megaResult.receipt} : {}) });          // The player is not told why.
    try { await drainClanRunReceipts({...env,DB:db},{account}); } catch { /* Durable outbox survives callback failure. */ }
    // Once the batch commits, a ranking read failure must not imply the run was rejected.
    try {
      const seasonRank = await rankOf(db, season, region, 0, account);
      const allRank = await rankOf(db, 'all', region, 0, account);
      const dayRank = await rankOf(db, 'd:' + dayOf(now), region, 0, account);
      const monthRank = await rankOf(db, 'm:' + monthOf(now), region, 0, account);
      return json(200, { ok: true, listed: true, id: ins.meta && ins.meta.last_row_id, season, region, dayRank, seasonRank, monthRank, allRank, ...(megaResult ? {megaClaim:megaResult.receipt} : {}) });
    } catch {
      return json(200, { ok: true, listed: true, id: ins.meta && ins.meta.last_row_id, season, region, ranksPending: true, ...(megaResult ? {megaClaim:megaResult.receipt} : {}) });
    }
  } catch (e) { return dbError(e); }
}

// ---------- leaderboard ----------
/* GET /api/board?region=&period=d|w|m|a&partner= (legacy season=current|all): top 100, one best run per player. Cached for 60 s
   (Cache API plus Cache-Control); &me=1 adds the signed-in player's own place and is never cached. */
export async function handleBoard(request, env, { now = Date.now(), cache = globalThis.caches && globalThis.caches.default, cfg: given = null } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const url = new URL(request.url);
    const region = REGIONS.includes(url.searchParams.get('region')) ? url.searchParams.get('region') : 'kanto';
    const { period, scope, resetsAt } = boardPeriod(url.searchParams, now);
    const partner = Number(url.searchParams.get('partner') || 0);
    const pk = (period === 'w' || period === 'a') && Number.isSafeInteger(partner) && partner > 0 && partner <= MAX_DEX ? partner : 0;
    if (url.searchParams.get('me') === '1') {
      const c = await ctx(request, env, now, given); if (c.error) return c.error;
      if (!c.account) return json(200, { signedIn: false, period, resetsAt });
      return json(200, { signedIn: true, period, resetsAt, me: await rankOf(c.db, scope, region, pk, c.account) });
    }
    const key = new Request(`${url.origin}/api/board?region=${region}&scope=${scope}&partner=${pk}`);
    if (cache) { const hit = await cache.match(key); if (hit) return hit; }
    const cfg = given || cloudConfig(env);
    if (!cfg.enabled) return json(404, { error: 'disabled' });
    if (originOf(request) !== cfg.origin) return json(403, { error: 'origin' });
    await ensureGameSchema(cfg.db);
    const rows = await publicBoard(cfg.db, scope, region, pk, BOARD_SIZE);
    const res = json(200, { region, season: scope, period, resetsAt, partner: pk, at: now,
      rows: rows.map((r, i) => ({ rank: i + 1, top3: i < 3 ? i + 1 : 0, nick: r.nick, avatarDex: r.avatar_dex || 0, avatarShiny: !!r.avatar_shiny, avatarArt: r.avatar_art || '', frame: r.frame || '', partner: r.partner_dex, time: r.time_s, kills: r.kills, level: r.level, run: r.run_id })) },
      { 'Cache-Control': `public, max-age=${BOARD_TTL}` });
    if (cache) await cache.put(key, res.clone());
    return res;
  } catch (e) { return dbError(e); }
}

/* C10 GET /api/top3?uids=google_...,tg_...: the current top-3 badge of up to eight D1 accounts for the co-op lobby.
   Only account ids that already exist in players are accepted; a Firebase social uid or a display name is not an
   identity. Read-only, public data already shown by /api/profile and /api/board; no rank is accepted from the client. */
export async function handleTop3(request, env, { now = Date.now(), cfg: given = null } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const cfg = given || cloudConfig(env);
    if (!cfg.enabled) return json(404, { error: 'disabled' });
    if (originOf(request) !== cfg.origin) return json(403, { error: 'origin' });
    const raw = new URL(request.url).searchParams.get('uids') || '';
    const uids = [...new Set(raw.split(',').map(s => s.trim()).filter(Boolean))];
    if (uids.length > TOP3_UIDS_MAX || uids.some(uid => uid.length > 80 || !TOP3_ACCOUNT.test(uid))) return json(400, { error: 'uids' });
    if (!uids.length) return json(200, { players: [], at: now });
    const db = cfg.db; await ensureGameSchema(db);
    const marks = uids.map(() => '?').join(',');
    const rows = (await db.prepare(`SELECT account_id, nick FROM players WHERE banned = 0 AND account_id IN (${marks})`).bind(...uids).all()).results || [];
    const boards = top3Boards(now), players = [];
    for (const row of rows) players.push({ uid: row.account_id, nick: row.nick, top3Badge: bestTop3(await top3Places(db, row.account_id, boards)) });
    return json(200, { players, at: now });
  } catch (e) { return dbError(e); }
}

// Read-only lifetime collection board; private own-place responses never enter public caches.
export async function handleShinyBoard(request, env, { now = Date.now(), cache = globalThis.caches?.default, cfg: given = null } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const cfg = given || cloudConfig(env);
    if (!cfg.enabled) return json(404, { error: 'disabled' });
    if (originOf(request) !== cfg.origin) return json(403, { error: 'origin' });
    const mine = new URL(request.url).searchParams.get('me') === '1';
    if (env.SHINY_BOARD_ENABLED !== 'true') return json(200, mine ? {signedIn:false,me:null} : {rows:[],at:now});
    const account = mine ? await sessionAccount(cfg, request.headers.get('Cookie'), now) : null;
    const key = new Request(cfg.origin + '/api/shiny-board');
    if (!mine && cache) { const hit = await cache.match(key); if (hit) return hit; }
    const result = await materializedShinyBoard(cfg.db, account, mine);
    const res = json(200, mine ? { signedIn: !!account, me: result.me } : { rows: result.rows, at: now }, mine ? {} : { 'Cache-Control': `public, max-age=${BOARD_TTL}` });
    if (!mine && cache) await cache.put(key, res.clone());
    return res;
  } catch (e) { return dbError(e); }
}

// ---------- profile ----------
/* GET /api/profile/<nick>: public profile; builds are left out when the player hides them. */
export async function handleProfile(request, env, nick, { now = Date.now(), cfg: given = null } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const cfg = given || cloudConfig(env);
    if (!cfg.enabled) return json(404, { error: 'disabled' });
    if (originOf(request) !== cfg.origin) return json(403, { error: 'origin' });
    const db = cfg.db; await ensureGameSchema(db);
    const key = String(nick || '').slice(0, 32);
    // An old nick after the one-time change opens the current profile of the same account (read-only fallback).
    const p = await db.prepare('SELECT * FROM players WHERE nick = ?').bind(key).first() || await formerOwner(db, key).first();
    if (!p || p.banned) return json(404, { error: 'not-found' });
    const viewer = await sessionAccount(cfg, request.headers.get('Cookie'), now);
    const own = viewer === p.account_id, builds = own || !p.hide_builds;
    const agg = await db.prepare(PROFILE_ORDINARY_SQL).bind(p.account_id).first();
    const best = (await db.prepare(`SELECT r.* FROM runs r WHERE r.account_id = ? AND r.flags = '' AND r.id = (SELECT r2.id FROM runs r2 WHERE r2.account_id = r.account_id AND r2.region = r.region AND r2.flags = '' ORDER BY r2.time_s DESC, r2.kills DESC, r2.id ASC LIMIT 1)`).bind(p.account_id).all()).results || [];
    const recent = (await db.prepare(`SELECT * FROM runs WHERE account_id = ? AND flags NOT IN ('hidden') ORDER BY created_at DESC LIMIT 10`).bind(p.account_id).all()).results || [];
    const daily = (await db.prepare(PROFILE_DAILY_SQL).bind(p.account_id).all()).results || [];
    const { dailyConfig } = await import('./pt-daily.js');
    const dailyRecent = daily.map(r => {
      const config = dailyConfig(Date.parse(r.day + 'T00:00:00Z'));
      return { id: 'daily:' + r.day, daily: true, day: r.day, region: config.region, partner: config.partner,
        time: r.time_s, kills: r.kills, level: r.level, at: r.finished_at, season: seasonOf(r.finished_at), ...(builds ? { build: [] } : {}) };
    });
    const save = await cloudSave(db, p.account_id);
    // P2 #8: records per region and mode, and the season specialist places. Aggregates only: they stay visible when
    // builds are hidden, because hiding covers build and run details, not the records themselves.
    // A3 R2: records are ranked runs only (flags = ''); specialist places come from best_runs and the public board filter,
    // so a profile view never scans the runs table and never counts a banned or suspect run.
    const recordRows = (await db.prepare(RECORDS_SQL).bind(p.account_id).all()).results || [];
    const season = seasonOf(now);
    const boardRows = (await db.prepare(SPECIALIST_SQL).bind(season, p.account_id).all()).results || [];
    const specialist = [];
    for (const row of profileSpecialist(boardRows)) {
      const place = await rankOf(db, season, row.region, row.partner, p.account_id);
      specialist.push({ ...row, rank: place && place.rank ? place.rank : null });
    }
    const runOut = r => ({ id: r.id, region: r.region, partner: r.partner_dex, time: r.time_s, kills: r.kills, level: r.level, at: r.created_at, season: r.season,
      mode: runMode(r.build),
      ...(builds ? { build: (() => { try { return JSON.parse(r.build).moves || []; } catch { return []; } })() } : {}) });
    return json(200, {
      player: publicPlayer(p, own), top3Badge: await top3Of(db, p.account_id, now), own, ...trainerPublicFields(save),
      stats: { runs: (Number(agg && agg.runs) || 0) + (Number(daily[0]?.total) || 0), kills: (Number(agg && agg.kills) || 0) + (Number(daily[0]?.total_kills) || 0),
        species: save && save.owned ? Object.keys(save.owned).length : 0, shiny: save && save.shiny ? Object.keys(save.shiny).length : 0 },
      best: best.sort((a, b) => REGIONS.indexOf(a.region) - REGIONS.indexOf(b.region)).map(runOut), recent: [...recent.map(r => ({ ...runOut(r), counted: r.flags === '' })), ...dailyRecent.map(r => ({ ...r, counted: true }))].sort((a, b) => b.at - a.at).slice(0, 10), builds,
      records: profileRecords(recordRows), specialist: profileSpecialist(specialist), modes: RUN_MODES,
      // T039 profile showcase: additive fields, {} while PROFILE_V2_ENABLED and PROFILE_MEGAS_ENABLED are off.
      ...(await profileShowcaseFields(db, p.account_id, save, env, now))
    });
  } catch (e) { return dbError(e); }
}

/* POST /api/report {run, reason}: a signed-in player reports another player's run (20 a day). */
export async function handleReport(request, env, { now = Date.now(), cfg: given = null } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await ctx(request, env, now, given); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    const b = await body(request); if (!b || !Number.isSafeInteger(b.run)) return json(400, { error: 'bad-body' });
    if (await attempts(db, account, 'report', 86400000, now) >= REPORTS_PER_DAY) return soft('rate');
    const run = await db.prepare('SELECT account_id FROM runs WHERE id = ?').bind(b.run).first();
    if (!run || run.account_id === account) return soft('bad-run');
    await db.batch([db.prepare('INSERT INTO reports(run_id, reporter, reason, at) VALUES(?, ?, ?, ?)').bind(b.run, account, String(b.reason || '').slice(0, 200), now), note(db, account, 'report', now)]);
    return json(200, { ok: true });
  } catch (e) { return dbError(e); }
}

// ---------- mail and promo codes ----------
/* GET /api/gifts: unclaimed gifts. POST /api/gifts/<id>/claim {created}: marks it claimed once and returns the reward for the client
   to apply; a claim from the line a link archived gets 409 archived and the gift stays unclaimed (P2-3). */
export async function handleGifts(request, env, id = null, { now = Date.now(), cfg: given = null } = {}) {
  try {
    const c = await ctx(request, env, now, given); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    if (id === null) {
      if (request.method !== 'GET') return json(405, { error: 'method' });
      const rows = (await db.prepare('SELECT id, reward, message, created_at, from_admin FROM gifts WHERE account_id = ? AND claimed_at IS NULL ORDER BY id DESC LIMIT 50').bind(account).all()).results || [];
      // Discovery carries ids only. Recovery must POST claim again, passing the archived-line guard below.
      const claimed = (await db.prepare("SELECT id FROM gifts WHERE account_id = ? AND from_admin = 'campaign:discord-link' AND claimed_at IS NOT NULL ORDER BY id").bind(account).all()).results || [];
      return json(200, { gifts: rows.map(g => ({ id: g.id, reward: JSON.parse(g.reward), message: g.message || '', at: g.created_at,
        ...(g.from_admin === 'campaign:discord-link' ? { campaign: 'discord-link' } : {}) })), campaignGifts: claimed.map(g => g.id) });
    }
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const gid = Number(id);
    if (!Number.isSafeInteger(gid)) return json(400, { error: 'bad-id' });
    const b = await body(request), gone = await archivedLine(db, account, b && b.created);
    if (gone) return json(409, archivedReply(gone));
    const campaign = await db.prepare("SELECT claimed_at FROM gifts WHERE id = ? AND account_id = ? AND from_admin = 'campaign:discord-link'").bind(gid, account).first();
    if (campaign && campaign.claimed_at == null && (!b || b.campaignReceipt !== 1)) return soft('update-required');
    const r = await db.prepare('UPDATE gifts SET claimed_at = ? WHERE id = ? AND account_id = ? AND claimed_at IS NULL').bind(now, gid, account).run();
    const changed = (Number(r.meta && r.meta.changes) || 0) === 1;
    const g = await db.prepare('SELECT reward, from_admin, claimed_at FROM gifts WHERE id = ? AND account_id = ?').bind(gid, account).first();
    if (!changed && !(g && g.claimed_at != null && g.from_admin === 'campaign:discord-link')) return soft('claimed');
    return json(200, { ok: changed, ...(!changed ? { error: 'claimed' } : {}), reward: JSON.parse(g.reward),
      ...(g.from_admin === 'campaign:discord-link' ? { gift: gid, campaign: 'discord-link' } : {}) });
  } catch (e) { return dbError(e); }
}

/* ---------- first-login gift campaigns (P1 #6) ---------- */
/* GET /api/gift: the unclaimed campaigns that are open now, plus the claimed ids so a fresh page can re-apply the
   stored token idempotently. POST /api/gift/claim {id}: one row per account and gift id is the entitlement; the
   INSERT ... ON CONFLICT is the only write, so two tabs, a reload, an old tab or a replayed request cannot grant
   twice. The gift is a stored Universal Mega Stone token, not currency: the client applies it to the Limited save. */
export async function handleGift(request, env, action = '', { now = Date.now(), cfg: given = null, campaigns = GIFT_CAMPAIGNS } = {}) {
  try {
    if (!giftEnabled(env)) return action === 'claim' ? json(503, { error: 'gift-disabled' }) : json(200, { enabled: false });
    const c = await ctx(request, env, now, given); if (c.error) return c.error;
    const { db, account } = c;
    const list = (Array.isArray(campaigns) ? campaigns : []).filter(campaign => campaignView(campaign));
    if (action !== 'claim') {
      if (request.method !== 'GET') return json(405, { error: 'method' });
      const open = list.filter(campaign => campaignOpen(campaign, now));
      if (!account) return json(200, { enabled: true, signedIn: false, gifts: open.map(campaignView), owned: [] });
      const rows = (await db.prepare('SELECT gift_id FROM gift_claims WHERE account_id = ?').bind(account).all()).results || [];
      const known = new Set(list.map(campaign => campaign.id));
      const owned = rows.map(row => String(row.gift_id)).filter(id => known.has(id));
      const taken = new Set(owned);
      return json(200, { enabled: true, signedIn: true, gifts: open.filter(campaign => !taken.has(campaign.id)).map(campaignView), owned });
    }
    if (request.method !== 'POST') return json(405, { error: 'method' });
    if (!account) return json(401, { error: 'signed-out' });
    const b = await body(request);
    const id = b && typeof b.id === 'string' ? b.id.trim() : '';
    const campaign = campaignById(id, list);
    if (!campaign) return json(404, { error: 'gift-unknown' });
    if (!campaignOpen(campaign, now)) return json(410, { error: 'gift-closed' });
    const r = await db.prepare('INSERT INTO gift_claims(account_id, gift_id, claimed_at) VALUES(?, ?, ?) ON CONFLICT(account_id, gift_id) DO NOTHING').bind(account, id, now).run();
    const first = (Number(r.meta && r.meta.changes) || 0) === 1;
    return json(200, { ok: true, first, gift: campaignView(campaign) });
  } catch (e) { return dbError(e); }
}

/* POST /api/promo {code, created}: once per account, within the use limit and expiry; at most 10 attempts an hour. The archived line of a
   link gets 409 archived before anything is counted (P2-3). */
export async function handlePromo(request, env, { now = Date.now(), cfg: given = null } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await ctx(request, env, now, given); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    const b = await body(request), gone = await archivedLine(db, account, b && b.created);
    if (gone) return json(409, archivedReply(gone));
    if (await attempts(db, account, 'promo', 3600000, now) >= PROMO_PER_HOUR) return soft('rate');
    await note(db, account, 'promo', now).run();
    const code = b && typeof b.code === 'string' ? b.code.trim().toUpperCase() : '';
    if (!/^[A-Z0-9-]{3,32}$/.test(code)) return soft('unknown');
    const p = await db.prepare('SELECT * FROM promo_codes WHERE code = ?').bind(code).first();
    if (!p) return soft('unknown');
    if (p.expires_at && now > p.expires_at) return soft('expired');
    if (p.max_uses && p.uses >= p.max_uses) return soft('used-up');
    const done = await db.prepare('SELECT 1 FROM promo_redemptions WHERE code = ? AND account_id = ?').bind(code, account).first();
    if (done) return soft('already');
    // The use counter only moves while under the limit; the redemption key stops a second use by the same account.
    const up = await db.prepare('UPDATE promo_codes SET uses = uses + 1 WHERE code = ? AND (max_uses IS NULL OR max_uses = 0 OR uses < max_uses)').bind(code).run();
    if ((Number(up.meta && up.meta.changes) || 0) !== 1) return soft('used-up');
    try { await db.prepare('INSERT INTO promo_redemptions(code, account_id, at) VALUES(?, ?, ?)').bind(code, account, now).run(); }
    catch (e) { await db.prepare('UPDATE promo_codes SET uses = uses - 1 WHERE code = ?').bind(code).run(); return soft('already'); }
    return json(200, { ok: true, reward: JSON.parse(p.reward) });
  } catch (e) { return dbError(e); }
}

// ---------- admin ----------
const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' } });
const code8 = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(8)); return [...r].map(x => a[x % a.length]).join(''); };

/* /admin (GET: the page) and /admin/api/<action> (POST). Anyone not in ADMIN_ACCOUNT_IDS gets 404. */
export async function handleAdmin(request, env, action = '', { now = Date.now(), cfg: given = null } = {}) {
  const cfg = given || cloudConfig(env);
  if (!cfg.enabled || originOf(request) !== cfg.origin) return notFound();
  let account;
  try { account = await sessionAccount(cfg, request.headers.get('Cookie'), now); } catch (e) { return dbError(e); }
  if (!isAdmin(env, account)) return notFound();
  const db = cfg.db;
  try {
    await ensureGameSchema(db);
    if (!action) {
      if (request.method !== 'GET') return notFound();
      return new Response(ADMIN_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'", 'X-Frame-Options': 'DENY' } });
    }
    if (request.method !== 'POST' || !sameOrigin(request, cfg)) return json(403, { error: 'origin' });
    const b = await body(request, 64 * 1024) || {};
    const r = await adminAction(db, account, action, b, now, env);
    return json(r.status, r.body);
  } catch (e) { return dbError(e); }
}

/* The admin actions behind /admin/api/<action>, shared with the admin bot (server/admin-bot.js) so both use one code path.
   admin: the acting account ('google_…' from the page, 'tg_<id>' from the bot); every change is written to admin_log.
   Returns { status, body }. */
const res = (status, body) => ({ status, body });
/* B04: the Telegram moderation commands. They are off unless CHAT_MOD_BOT is true and only the bot actor may call
   them, even through the shared adminAction used by /admin. */
const CHAT_MOD_ACTIONS = new Set(['chat-reports', 'chat-mute', 'chat-unmute', 'chat-delete',
  'chat-filter-add', 'chat-filter-remove', 'chat-filter-list']);
export async function adminAction(db, admin, action, b = {}, now = Date.now(), env = null) {
  await ensureGameSchema(db);
  const log = (what, payload) => db.prepare('INSERT INTO admin_log(admin, action, payload, at) VALUES(?, ?, ?, ?)').bind(admin, what, JSON.stringify(payload).slice(0, 4000), now);
  const account = admin;
  if (CHAT_MOD_ACTIONS.has(action)) {
    if (!chatModBot(env)) return res(404, { error: 'disabled' });
    if (!/^tg_\d{1,20}$/.test(String(admin || ''))) return res(403, { error: 'tg-only' });
  }
  switch (action) {
    case 'promo-create': {
      const reward = cleanReward(b.reward); if (!reward) return res(400, { error: 'reward' });
      const code = (typeof b.code === 'string' && b.code.trim() ? b.code.trim().toUpperCase() : code8());
      if (!/^[A-Z0-9-]{3,32}$/.test(code)) return res(400, { error: 'code' });
      const max = Number.isSafeInteger(b.max_uses) && b.max_uses > 0 ? b.max_uses : 0, exp = Number.isSafeInteger(b.expires_at) && b.expires_at > 0 ? b.expires_at : 0;
      try {
        await db.batch([db.prepare('INSERT INTO promo_codes(code, reward, max_uses, uses, expires_at, created_by, created_at, note) VALUES(?, ?, ?, 0, ?, ?, ?, ?)').bind(code, JSON.stringify(reward), max, exp, account, now, String(b.note || '').slice(0, 200)), log('promo-create', { code, reward, max, exp })]);
      } catch (e) { return res(409, { error: 'exists' }); }
      return res(200, { ok: true, code });
    }
    // 1.15 event place prizes: read-only plan, then one award per event. A repeat is a visible conflict for admin callers.
    // The window comes from the env; without it (the admin bot, or the event off) both answer 'off'.
    case 'event-prizes-plan': {
      const plan = await eventPrizePlan(db, env ? eventWindow(env) : null, now);
      return res(200, plan);
    }
    case 'event-prizes': {
      const out = await awardEventPrizes(db, env ? eventWindow(env) : null, admin, now);
      return res(out.error === 'awarded' ? 409 : 200, out);
    }
    case 'promo-list': {
      const rows = (await db.prepare('SELECT code, reward, max_uses, uses, expires_at, note, created_at FROM promo_codes ORDER BY created_at DESC LIMIT 200').all()).results || [];
      return res(200, { codes: rows });
    }
    case 'promo-off': {
      await db.batch([db.prepare('UPDATE promo_codes SET expires_at = ? WHERE code = ?').bind(now - 1, String(b.code || '')), log('promo-off', { code: b.code })]);
      return res(200, { ok: true });
    }
    case 'gift': {
      const reward = cleanReward(b.reward); if (!reward) return res(400, { error: 'reward' });
      const msg = String(b.message || '').slice(0, 300);
      if (b.nick) {
        const p = await db.prepare('SELECT account_id FROM players WHERE nick = ?').bind(String(b.nick)).first();
        if (!p) return res(404, { error: 'nick' });
        await db.batch([db.prepare('INSERT INTO gifts(account_id, reward, message, from_admin, created_at) VALUES(?, ?, ?, ?, ?)').bind(p.account_id, JSON.stringify(reward), msg, account, now), log('gift', { nick: b.nick, reward })]);
        return res(200, { ok: true, sent: 1, more: false });
      }
      const days = Number(b.days);
      if (!Number.isSafeInteger(days) || days < 1 || days > 365) return res(400, { error: 'days' });
      const offset = Number.isSafeInteger(b.offset) && b.offset > 0 ? b.offset : 0;
      // At most 5 000 rows per request (D1 writes are the scarce budget); the page sends the next batch with offset.
      const r = await db.prepare(`INSERT INTO gifts(account_id, reward, message, from_admin, created_at) SELECT account_id, ?, ?, ?, ? FROM players WHERE last_seen >= ? ORDER BY account_id LIMIT ${GIFT_BATCH} OFFSET ?`)
        .bind(JSON.stringify(reward), msg, account, now, now - days * 86400000, offset).run();
      const sent = Number(r.meta && r.meta.changes) || 0;
      await log('gift-all', { days, offset, sent, reward }).run();
      return res(200, { ok: true, sent, more: sent === GIFT_BATCH, next: offset + sent });
    }
    case 'reports': {
      const rows = (await db.prepare(`SELECT rp.id, rp.run_id, rp.reason, rp.at, r.time_s, r.kills, r.level, r.region, r.flags, p.nick, p.banned, q.nick AS reporter
        FROM reports rp LEFT JOIN runs r ON r.id = rp.run_id LEFT JOIN players p ON p.account_id = r.account_id LEFT JOIN players q ON q.account_id = rp.reporter ORDER BY rp.id DESC LIMIT 200`).all()).results || [];
      return res(200, { reports: rows });
    }
    /* B04: chat moderation reads and changes. They are gated above by CHAT_MOD_BOT and a tg_<id> actor. */
    case 'chat-reports': {
      try {
        const rows = (await db.prepare(`SELECT r.message_id, r.reporter, r.channel, r.reason, r.message_nick, r.message_text,
            r.message_at, r.at, p.nick AS reporter_nick
          FROM chat_reports r LEFT JOIN players p ON p.account_id = r.reporter
          WHERE r.status = 'open' ORDER BY r.at DESC LIMIT 20`).all()).results || [];
        return res(200, { reports: rows });
      } catch (e) {
        if (/no such table/i.test(String(e && e.message))) return res(200, { reports: [] });
        throw e;
      }
    }
    case 'chat-mute': {
      const nick = String(b.nick || '').trim(), hours = Number(b.hours);
      if (!nick || !Number.isSafeInteger(hours) || hours < 1 || hours > 8760) return res(400, { error: 'hours' });
      const who = await db.prepare('SELECT account_id FROM players WHERE nick = ?').bind(nick).first();
      if (!who) return res(404, { error: 'nick' });
      const until = now + hours * 3600000;
      await db.batch([
        db.prepare(`INSERT INTO site_flags(key, value, updated_at, updated_by) VALUES(?, ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
          .bind('chat_mute:' + who.account_id, JSON.stringify({ until, hours }), now, admin),
        log('chat-mute', { nick, hours, until })
      ]);
      return res(200, { ok: true, nick, until });
    }
    case 'chat-unmute': {
      const nick = String(b.nick || '').trim();
      if (!nick) return res(400, { error: 'nick' });
      const who = await db.prepare('SELECT account_id FROM players WHERE nick = ?').bind(nick).first();
      if (!who) return res(404, { error: 'nick' });
      const r = await db.prepare('DELETE FROM site_flags WHERE key = ?').bind('chat_mute:' + who.account_id).run();
      const removed = Number(r.meta && r.meta.changes) || 0;
      await log('chat-unmute', { nick, removed }).run();
      return res(200, { ok: true, nick, removed });
    }
    case 'chat-delete': {
      const id = String(b.message || '').trim();
      // global:/moments: use <channel>:<seq>; a clan message is clan:<id>:<seq> (A3 F3).
      if (!/^(?:[a-z0-9_-]{1,32}|clan:[a-zA-Z0-9-]{1,64}):\d{1,20}$/i.test(id)) return res(400, { error: 'message' });
      // The D1 copy is authoritative; closing every report keeps the queue clean on a repeat. The cached hub copy is
      // revalidated from D1 within its existing window, so no new cache action is needed for this preparation.
      await db.batch([
        db.prepare('DELETE FROM chat_messages WHERE id = ?').bind(id),
        db.prepare("UPDATE chat_reports SET status = 'closed' WHERE message_id = ? AND status = 'open'").bind(id),
        db.prepare('DELETE FROM chat_gg WHERE message_id = ?').bind(id),
        log('chat-delete', { message: id })
      ]);
      // A3 F1: the row is gone in D1, but the object's ring would serve it until the 30-minute revalidation. Ask the
      // hub to rebuild this channel now; a missing binding or a failed call never turns a completed delete into an error.
      let rebuilt = false;
      if (env && env.CHAT_HUB && typeof env.CHAT_HUB.idFromName === 'function') {
        try {
          const channel = id.slice(0, id.lastIndexOf(':'));
          const stub = env.CHAT_HUB.get(env.CHAT_HUB.idFromName(CHAT.hubName));
          rebuilt = (await stub.fetch('https://service.invalid/rebuild', { method: 'POST', body: JSON.stringify({ channel }) })).ok;
        } catch (e) { rebuilt = false; }
      }
      return res(200, { ok: true, message: id, rebuilt });
    }
    /* B04: the owner-editable word filter. add/remove are one shot and idempotent: a repeated add keeps one row, a
       repeated remove is a no-op, and either attempt is journaled with its result. */
    case 'chat-filter-add': {
      const rule = normalizeRule(b.rule);
      if (!rule) return res(400, { error: 'rule' });
      const r = await db.prepare('INSERT OR IGNORE INTO chat_filter_rules(rule, added_at, added_by) VALUES(?, ?, ?)').bind(rule, now, admin).run();
      const added = (Number(r.meta && r.meta.changes) || 0) > 0;
      await log('chat-filter-add', { rule, added }).run();
      return res(200, { ok: true, rule, added });
    }
    case 'chat-filter-remove': {
      const rule = normalizeRule(b.rule);
      if (!rule) return res(400, { error: 'rule' });
      const r = await db.prepare('DELETE FROM chat_filter_rules WHERE rule = ?').bind(rule).run();
      const removed = (Number(r.meta && r.meta.changes) || 0) > 0;
      await log('chat-filter-remove', { rule, removed }).run();
      return res(200, { ok: true, rule, removed });
    }
    case 'chat-filter-list': {
      try {
        const rows = (await db.prepare('SELECT rule, added_at, added_by FROM chat_filter_rules ORDER BY rule LIMIT 100').all()).results || [];
        return res(200, { rules: rows });
      } catch (e) {
        if (/no such table/i.test(String(e && e.message))) return res(200, { rules: [] });
        throw e;
      }
    }
    case 'hide-run': {
      const r = await db.prepare('SELECT account_id FROM runs WHERE id = ?').bind(Number(b.run)).first();
      await db.batch([db.prepare("UPDATE runs SET flags = 'hidden' WHERE id = ?").bind(Number(b.run)), log('hide-run', { run: b.run })]);
      if (r) await rebuildBest(db, r.account_id, env);
      return res(200, { ok: true });
    }
    case 'unrank': {
      // Takes a player off every leaderboard by hiding their listed runs (kept, not deleted); later runs list again.
      const who = await db.prepare('SELECT account_id FROM players WHERE nick = ?').bind(String(b.nick || '')).first();
      if (!who) return res(404, { error: 'nick' });
      const reason = String(b.reason || '').slice(0, 200);
      const r = await db.prepare("UPDATE runs SET flags = 'hidden' WHERE account_id = ? AND flags = ''").bind(who.account_id).run();
      await db.batch([db.prepare('DELETE FROM best_runs WHERE account_id = ?').bind(who.account_id), log('unrank', { nick: b.nick, reason, runs: Number(r.meta && r.meta.changes) || 0 })]);
      return res(200, { ok: true, hidden: Number(r.meta && r.meta.changes) || 0 });
    }
    case 'ban': {
      const v = b.unban ? 0 : 1;
      const who = await db.prepare('SELECT account_id FROM players WHERE nick = ?').bind(String(b.nick || '')).first();
      if (!who) return res(404, { error: 'nick' });
      await db.batch([db.prepare('UPDATE players SET banned = ? WHERE account_id = ?').bind(v, who.account_id), log(v ? 'ban' : 'unban', { nick: b.nick })]);
      if (v) await db.prepare('DELETE FROM best_runs WHERE account_id = ?').bind(who.account_id).run(); else await rebuildBest(db, who.account_id, env);
      return res(200, { ok: true });
    }
    case 'trades': {
      // 1.3: trade list with a nick filter, and revert (b.revert = trade id).
      const r = await adminTrades(db, b, now);
      if (b.revert && r.ok) await log('trade-revert', { id: b.revert }).run();
      return res(200, r);
    }
    case 'log': {
      const rows = (await db.prepare('SELECT l.id, l.action, l.payload, l.at, p.nick FROM admin_log l LEFT JOIN players p ON p.account_id = l.admin ORDER BY l.id DESC LIMIT 200').all()).results || [];
      return res(200, { log: rows });
    }
    default: return res(404, { error: 'action' });
  }
}

import { ADMIN_PAGE } from './admin-page.js';
import { adminTrades } from './pt-trade.js';

// Shared with server/pt-trade.js.
export { json, soft, body, ctx as gameContext, player as playerRow, cloudSave, attempts, note, isAdmin, dbError, publicPlayer, REGIONS, MAX_DEX, BOARD_TTL, originOf };

/* 1.15a: a 409 whose stored rev is exactly one ahead of the expected rev is most likely this browser's own upload
   whose answer was lost ('save-conflict-stale'); a larger gap means another device or tab saved in between
   ('save-conflict-far'). An unreadable request or answer keeps the old 'save-conflict' kind. */
async function conflictKind(request, res) {
  try {
    const sent = await request.json(), expected = Number(sent.rev), row = Number((await res.clone().json()).rev);
    // T117: the start-up merge attempt of a current page (probe: true) is a question, not a failed upload: a refusal is not counted.
    if (sent.probe === true) return null;
    if (!Number.isSafeInteger(expected) || !Number.isSafeInteger(row)) return 'save-conflict';
    return row === expected + 1 ? 'save-conflict-stale' : 'save-conflict-far';
  } catch { return 'save-conflict'; }
}

/* /api/save with 1.2 data: deleting the cloud save also removes the player's nick, runs, places and unclaimed gifts. */
export async function handleSaveAndGame(request, cfg, opts) {
  let account = null;
  if (request.method === 'DELETE') { try { account = await sessionAccount(cfg, request.headers.get('Cookie')); } catch (e) { return dbError(e); } }
  // The body is read again only to classify a 409 (below); handleSave consumes the original.
  const copy = request.method === 'PUT' && cfg.db ? request.clone() : null;
  const res = await handleSave(request, cfg, {...opts, prepareDelete: async (db, account, now) => {
    const clans = await clanAccountDeleteStatements(db, account, now);
    return clans instanceof Response ? clans : [...clans, ...await runClearAccountDeleteLifecycle(db, account)];
  }});
  // 1.7: failed uploads feed the admin bot's /stats and the Cron alerts (one counter write per failure, none on success).
  if (request.method === 'PUT' && cfg.db && (res.status >= 500 || res.status === 400 || res.status === 413 || res.status === 409)) {
    const kind = res.status === 409 ? await conflictKind(copy, res) : 'save-error';
    if (kind) await countEvent(cfg.db, kind, opts && opts.now);
  }
  if (account && res.status === 200 && cfg.db) {
    try {
      await ensureGameSchema(cfg.db);
      // nick_history sits in the same batch as players (the history row never outlives its players row).
      await cfg.db.batch([...['players', 'nick_history', 'runs', 'best_runs', 'gifts', 'attempts', 'daily_runs'].map(t => cfg.db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(account)),
        cfg.db.prepare("DELETE FROM promo_redemptions WHERE account_id = ? AND code NOT IN (?, ?)").bind(account, socialCode('instagram'), socialCode('youtube')),
        cfg.db.prepare('DELETE FROM friends WHERE a = ? OR b = ?').bind(account, account),
        cfg.db.prepare('DELETE FROM friend_requests WHERE from_id = ? OR to_id = ?').bind(account, account)]);
    } catch { /* The save is gone either way; leftovers are anonymous hashed ids. */ }
    // The run pokemon first and on its own: it is found through event_runs, and a database from before event_run_mon must
    // not fail the event batch below.
    try { await cfg.db.prepare('DELETE FROM event_run_mon WHERE run_id IN (SELECT id FROM event_runs WHERE account_id = ?)').bind(account).run(); } catch { /* no event tables yet */ }
    // The 1.15 event rows go in a batch of their own: the tables exist only once an event window was configured.
    // Mega issuance is an immutable financial receipt, not disposable event profile data.
    try { await cfg.db.batch(EVENT_TABLES.map(t => t==='event_claims'
      ? cfg.db.prepare("DELETE FROM event_claims WHERE account_id = ? AND event <> 'mega'").bind(account)
      : cfg.db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(account))); } catch { /* no event tables */ }
    // Duel rows (week, season, frozen period, both sides of a match and its result lock) follow the account; a database
    // from before migration 0017 keeps deleting the rest instead of failing the whole delete.
    try { await cfg.db.batch(duelDeleteStatements(cfg.db, account)); } catch { /* no duel tables yet */ }
    // Extraction rows follow the account too (boxes are found through their runs, so they go first in the batch).
    try { await cfg.db.batch(extractionDeleteStatements(cfg.db, account)); } catch { /* no extraction tables yet */ }
    // Rift proof rows (flag-gated tables) in their own batch: a database without them keeps the delete above intact.
    try { await cfg.db.batch(extractionRiftDeleteStatements(cfg.db, account)); } catch { /* no rift proof tables yet */ }
    // 1.46 hub rows (migration 0048: loadout, market offers/days) in their own batch, for the same reason.
    try { await cfg.db.batch(extractionHubDeleteStatements(cfg.db, account)); } catch { /* no hub tables yet */ }
    // T041 season rows (migration 0056) in their own batch; a database without them keeps the delete above intact.
    try { await cfg.db.batch(seasonDeleteStatements(cfg.db, account)); } catch { /* no season tables yet */ }
    // T040 region-final rows (migration 0055), whatever the flags: schema-guarded, in their own batch.
    try { const rf = await regionFinalDeleteLifecycle(cfg.db, account); if (rf.length) await cfg.db.batch(rf); } catch { /* the rest of the delete stands */ }
    // T036 Endless attempts and board row (migration 0054) in their own batch; nothing when 0054 is absent.
    try { await endlessAccountDelete(cfg.db, account); } catch { /* the save is gone either way */ }
  }
  return res;
}

