// 1.15 Halloween event (id hw26): a time window set by the owner, candles as the event currency, an eight-tier candle book
// and achievements claimed exactly once, and an event board (best cleared floor, then the time it was cleared). The contract
// with the client is docs/event-halloween/API.md (frozen v1). Modelled on the daily challenge (server/pt-daily.js).
// Candles are only ever added by the server: a listed (clean) event run (finish) or a clean ordinary run (ordinaryRunEvent, appended
// to the /api/run batch). A finish closes the run, adds its candles and moves the board best in one D1 batch; a repeat adds
// nothing. Claims are one INSERT keyed by (event, account, kind, key) that also checks the goal. Rewards the client applies
// (dust, tickets, mon/mons) come back in the claim answer; cosmetics (title, frame, avatar) are derived from the claim rows. A claim from the
// line a Telegram link archived is refused with 409 and marks nothing (1.15.1 class P2-3).
// While no window is configured nothing here touches D1, and the event tables are not even created.
// Place prizes are a prepared operation (awardEventPrizes) for the owner to run after the end; no route calls it. It writes
// 'prize' rows (cosmetics count at once); the player then claims each row once ('prize-claim') to get its mon on the save.
import { cloudConfig, archivedLine, archivedReply } from './pt-cloud.js';
import { linkedOut } from './public-ranking.js';
import { json, soft, body, gameContext, playerRow, dbError, BOARD_TTL, originOf, dayOf, MAX_DEX } from './pt-game.js';
import { ensureAvatarArt } from './avatar-art.js';
import { envStr } from './env.js';
import { plausibleEvent, EVENT_RULES_VERSION, EVENT_MAX_TIME_S, minEventFloorTime, maxEventFloors } from './plausible.js';

export const EVENT_ID = 'hw26';
export const EVENT_API_VERSION = 1;
const DAY = 86400000, MAX_SPAN = 14 * DAY, CLAIM_GRACE = 7 * DAY, MAX_CLAIM_GRACE = 30 * DAY;
// Event runs have no 30:00 stop; a finish is accepted up to 15 minutes after the longest plausible run.
const FINISH_WINDOW_MS = (EVENT_MAX_TIME_S + 15 * 60) * 1000, CLOCK_SLACK_S = 30, START_GAP_MS = 20 * 1000;
const BOARD_SIZE = 100, RANK_CAP = 1000;

// Defaults until owner playtests; one tuning parameter at a time. The client reads all numbers from /api/event/state.
// The ordinary-run rate is 10% of the event reference rate (about one floor of 10 candles per 2.5 minutes = 4 a minute).
export const EVENT_RATES = Object.freeze({ floor: 10, gengar: 50, endless: 15, runCap: 400, ordinaryPerMin: 0.4, ordinaryDailyCap: 30 });
export const EVENT_MODE = Object.freeze({ region: 'kanto' });
export const EVENT_BOOK = Object.freeze([
  { tier: 1, need: 50, reward: { dust: 300 } },
  { tier: 2, need: 150, reward: { title: 'hw26.t2' } },
  { tier: 3, need: 300, reward: { dust: 600 } },
  { tier: 4, need: 500, reward: { frame: 'hw26' } },
  { tier: 5, need: 750, reward: { title: 'hw26.t5' } },
  { tier: 6, need: 1000, reward: { dust: 1000 } },
  { tier: 7, need: 1400, reward: { avatar: 'hw26' } },
  { tier: 8, need: 2000, reward: { mon: { dex: 607, shiny: true }, title: 'hw26.t8' } }
].map(Object.freeze));
// Goals are checked against event_players: floors = best cleared floor, noHeal = most no-heal floors in one listed run,
// lit = candles lit on the map over all listed runs, candles = lifetime event candles. Gengar wins and claimed nights are
// counted from their existing rows by PROGRESS_SQL; no additional progress table or column is needed.
export const EVENT_ACH = Object.freeze([
  { id: 'hw26.floor3', goal: { floors: 3 }, reward: { dust: 200 } },
  { id: 'hw26.gengar', goal: { floors: 7 }, reward: { title: 'hw26.gengar', dust: 300 } },
  { id: 'hw26.floor10', goal: { floors: 10 }, reward: { dust: 400 } },
  { id: 'hw26.floor15', goal: { floors: 15 }, reward: { title: 'hw26.floor15', dust: 500 } },
  { id: 'hw26.noheal', goal: { noHeal: 1 }, reward: { dust: 300 } },
  { id: 'hw26.lit50', goal: { lit: 50 }, reward: { dust: 200 } },
  { id: 'hw26.candles500', goal: { candles: 500 }, reward: { dust: 300 } },
  { id: 'hw26.floor25', goal: { floors: 25 }, reward: { dust: 800, title: 'hw26.floor25' } },
  { id: 'hw26.floor40', goal: { floors: 40 }, reward: { dust: 1500, title: 'hw26.floor40' } },
  { id: 'hw26.gengar10', goal: { gengarWins: 10 }, reward: { dust: 600 } },
  { id: 'hw26.noheal10', goal: { noHeal: 10 }, reward: { dust: 800 } },
  { id: 'hw26.candles3000', goal: { candles: 3000 }, reward: { dust: 1000 } },
  { id: 'hw26.nights10', goal: { nights: 10 }, reward: { title: 'hw26.nights10' } },
  { id: 'hw26.lit300', goal: { lit: 300 }, reward: { dust: 600 } }
].map(Object.freeze));
// Cosmetics added to a place band after the award (owner decision 04.11.2026: places 2 and 3 get an avatar). The award
// stored each prize row's reward as it was then and never runs again, so prizeReward merges these in on every read of a
// prize row (cosmeticsOf, the state, the claim answer, the board). Only PRIZE_ADD_KEYS pass, so no Pokémon, ticket or dust
// is ever added, and the rows in the database stay as awarded. A later art swap for places 2-3 replaces the id here.
export const PRIZE_ADDS = Object.freeze({ b2: Object.freeze({ avatar: 'hw26-top10' }), b3: Object.freeze({ avatar: 'hw26-top10' }) });
const PRIZE_ADD_KEYS = Object.freeze(['title', 'frame', 'avatar']);
/* The reward of prize row `id` as players get it: the stored reward (object or JSON) with the band's cosmetics from `adds`
   (PRIZE_ADDS; a test passes its own table). */
export function prizeReward(id, stored, adds = PRIZE_ADDS) {
  const r = typeof stored === 'string' ? JSON.parse(stored) : stored, add = Object.hasOwn(adds, id) ? adds[id] : null;
  if (!add || !r || typeof r !== 'object') return r;
  const out = { ...r };
  for (const k of PRIZE_ADD_KEYS) if (typeof add[k] === 'string') out[k] = add[k];
  return out;
}
// Owner scale v3 (23.10): exactly one inclusive band per place, carrying its complete reward (with PRIZE_ADDS since 04.11).
export const EVENT_PRIZES = Object.freeze([
  { id: 'b1', from: 1, to: 1, reward: { mons: [94, 93, 92].map(dex => ({ dex, shiny: true })), title: 'hw26.champ', frame: 'hw26-gold', avatar: 'hw26-champ', hall: true } },
  { id: 'b2', from: 2, to: 2, reward: { mons: [94, 92].map(dex => ({ dex, shiny: true })), title: 'hw26.top2', frame: 'hw26-silver', hall: true, ...PRIZE_ADDS.b2 } },
  { id: 'b3', from: 3, to: 3, reward: { mon: { dex: 94, shiny: true }, title: 'hw26.top3', frame: 'hw26-bronze', hall: true, ...PRIZE_ADDS.b3 } },
  { id: 'b4-10', from: 4, to: 10, reward: { avatar: 'hw26-top10', mon: { dex: 93, shiny: true }, title: 'hw26.top10' } },
  { id: 'b11-25', from: 11, to: 25, reward: { title: 'hw26.top25', mon: { dex: 92, shiny: true } } },
  { id: 'b26-50', from: 26, to: 50, reward: { frame: 'hw26-top50', t1: 20 } },
  { id: 'b51-100', from: 51, to: 100, reward: { frame: 'hw26-top100', t1: 10 } }
].map(Object.freeze));
// Night calendar (owner decision 23.10 05:30; rewards are an ASSUMPTION the owner may change): ten nights, the next one
// once per game day (the UTC day of Daily); a missed day costs nothing, the next night simply waits. Candles are credited by
// the server; dust, the Dark Egg and the title come back in the claim answer. No tickets (decision 22.10).
export const EVENT_NIGHTS = Object.freeze([
  { night: 1, reward: { candles: 50 } },
  { night: 2, reward: { dust: 300 } },
  { night: 3, reward: { egg: { kind: 'dark' } } },
  { night: 4, reward: { candles: 75 } },
  { night: 5, reward: { dust: 500 } },
  { night: 6, reward: { egg: { kind: 'dark' } } },
  { night: 7, reward: { candles: 100, title: 'hw26.night' } },
  { night: 8, reward: { dust: 700 } },
  { night: 9, reward: { candles: 150 } },
  { night: 10, reward: { egg: { kind: 'dark', shinyX: 3 } } }
].map(Object.freeze));
// The first listed run of a game day that earns candles gets them doubled, at most runCap after doubling.
export const EVENT_FIRST_RUN_X = 2;
const GOAL_COLUMN = Object.freeze({ floors: 'best_floors', noHeal: 'no_heal', lit: 'lit', candles: 'candles', gengarWins: 'gengar_wins', nights: 'night_count' });

// Keep equal to migrations/0010_event.sql + 0014_event_run_mon.sql (a test compares them).
export const EVENT_SCHEMA = Object.freeze([
  `CREATE TABLE IF NOT EXISTS event_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT, account_id TEXT, started_at INTEGER, finished_at INTEGER, floors INTEGER DEFAULT 0, floor_time_s INTEGER DEFAULT 0, time_s INTEGER DEFAULT 0, kills INTEGER DEFAULT 0, level INTEGER DEFAULT 0, no_heal INTEGER DEFAULT 0, lit INTEGER DEFAULT 0, candles INTEGER DEFAULT 0, flags TEXT DEFAULT '', nonce TEXT)`,
  `CREATE INDEX IF NOT EXISTS event_runs_account ON event_runs(account_id, event, started_at DESC)`,
  `CREATE TABLE IF NOT EXISTS event_players (event TEXT, account_id TEXT, candles INTEGER DEFAULT 0, today_day TEXT DEFAULT '', today_n INTEGER DEFAULT 0, best_floors INTEGER DEFAULT 0, best_time_s INTEGER DEFAULT 0, best_at INTEGER DEFAULT 0, best_run INTEGER DEFAULT 0, no_heal INTEGER DEFAULT 0, lit INTEGER DEFAULT 0, PRIMARY KEY(event, account_id))`,
  `CREATE INDEX IF NOT EXISTS event_board ON event_players(event, best_floors DESC, best_time_s ASC, best_at ASC)`,
  `CREATE TABLE IF NOT EXISTS event_claims (event TEXT, account_id TEXT, kind TEXT, key TEXT, reward TEXT, at INTEGER, PRIMARY KEY(event, account_id, kind, key))`,
  // The pokemon a listed run was played with, shown on the board for the player's best run. Keyed by run, so it follows
  // the run through an account move and is not in EVENT_TABLES (handleSaveAndGame removes it by run).
  `CREATE TABLE IF NOT EXISTS event_run_mon (run_id INTEGER PRIMARY KEY, dex INTEGER NOT NULL, shiny INTEGER NOT NULL DEFAULT 0)`
]);
// Tables a deleted cloud save takes with it (glue for handleSaveAndGame in pt-game.js).
export const EVENT_TABLES = Object.freeze(['event_runs', 'event_players', 'event_claims']);

const ready = new WeakSet();
export async function ensureEventSchema(db) {
  if (ready.has(db)) return;
  await db.batch(EVENT_SCHEMA.map(s => db.prepare(s)));
  ready.add(db);
}

// ---------- window ----------
/* A time from the env: epoch milliseconds, or ISO 8601 with an explicit zone (a bare local time is refused). */
function when(text) {
  const s = String(text || '').trim();
  if (/^\d{12,15}$/.test(s)) return Number(s);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(s)) return NaN;
  return Date.parse(s);
}
/* The configured window, or null (event off). EVENT_HW26_START / _END, optional _CLAIM_UNTIL (default end + 7 days).
   given: a window object or null from tests and tools; undefined reads the env. */
export function eventWindow(env, given) {
  if (given !== undefined) return given;
  const start = when(envStr(env, 'EVENT_HW26_START')), end = when(envStr(env, 'EVENT_HW26_END'));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > MAX_SPAN) return null;
  const until = when(envStr(env, 'EVENT_HW26_CLAIM_UNTIL'));
  const claimUntil = Number.isFinite(until) && until >= end && until - end <= MAX_CLAIM_GRACE ? until : end + CLAIM_GRACE;
  return { id: EVENT_ID, start, end, claimUntil };
}
export function eventPhase(w, now = Date.now()) {
  if (!w) return 'off';
  return now < w.start ? 'before' : now < w.end ? 'live' : 'after';
}
const canClaim = (w, now) => { const p = eventPhase(w, now); return p === 'live' || (p === 'after' && now < w.claimUntil); };

/* Candles for a listed event run: floors 1-6 at the floor rate, floor 7 (Gengar) the boss rate, each endless floor more. */
export function runCandles(floors, r = EVENT_RATES) {
  const f = Number.isSafeInteger(floors) && floors > 0 ? floors : 0;
  return Math.min(r.runCap, Math.min(f, 6) * r.floor + (f >= 7 ? r.gengar : 0) + Math.max(0, f - 7) * r.endless);
}
// Candle ceiling per minute of run time (owner decision 23.10): the most a run can earn per minute when every floor takes
// its bench minimum (plausible.js). Implied by the floor pace today; kept as its own check so a rate change cannot open it.
export const EVENT_CANDLES_PER_MIN = (() => {
  let best = 0;
  for (let f = 1, top = maxEventFloors(EVENT_MAX_TIME_S); f <= top; f++) best = Math.max(best, runCandles(f) * 60 / minEventFloorTime(f));
  return Math.ceil(best);
})();
export const candleCeiling = time_s => Math.floor(EVENT_CANDLES_PER_MIN * Math.max(0, time_s) / 60);
const goalMet = (goal, p) => !!p && Object.entries(goal).every(([k, v]) => (Number(p[GOAL_COLUMN[k]]) || 0) >= v);

function publicState(w, now) {
  const phase = eventPhase(w, now);
  return { ok: true, id: EVENT_ID, v: EVENT_API_VERSION, phase, active: phase === 'live',
    start: w ? w.start : null, end: w ? w.end : null, claimUntil: w ? w.claimUntil : null, now,
    rules: EVENT_RULES_VERSION, mode: EVENT_MODE, rates: EVENT_RATES, book: EVENT_BOOK, ach: EVENT_ACH, prizes: EVENT_PRIZES,
    nights: EVENT_NIGHTS, firstRunX: EVENT_FIRST_RUN_X };
}

// ---------- reads ----------
// Counts follow the kept account line, just like event_players and its claims. Archived progress is never added to it.
// The same query is used inside the claim INSERT, so eligibility is checked atomically rather than trusting a prior read.
const PROGRESS_SQL = `SELECT p.*,
  (SELECT COUNT(*) FROM event_runs r WHERE r.event = p.event AND r.account_id = p.account_id AND r.finished_at IS NOT NULL AND r.flags = '' AND r.floors >= 7) AS gengar_wins,
  (SELECT COUNT(*) FROM event_claims c WHERE c.event = p.event AND c.account_id = p.account_id AND c.kind = 'night' AND CAST(c.key AS INTEGER) BETWEEN 1 AND 10) AS night_count
  FROM event_players p WHERE p.event = ? AND p.account_id = ?`;
const progressOf = (db, ev, account) => db.prepare(PROGRESS_SQL).bind(ev, account).first();
const claimsOf = async (db, ev, account) => (await db.prepare("SELECT kind, key, reward, at FROM event_claims WHERE event = ? AND account_id = ? AND kind IN ('book','ach','night','prize','prize-claim') ORDER BY rowid").bind(ev, account).all()).results || [];
/* Board place: clean (listed) players ahead by floors, then time, then who got there first; capped at 1000. Archived and
   linked-away accounts of the 1.15.1 account link (linkedOut) take no place. */
async function rankIn(db, ev, account, p) {
  if (!p || !(p.best_floors > 0)) return 0;
  const n = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM event_players e JOIN players q ON q.account_id = e.account_id
    WHERE e.event = ? AND q.banned = 0 AND ${linkedOut('e.account_id')} AND e.best_floors >= ? AND (e.best_floors > ? OR (e.best_time_s < ? OR (e.best_time_s = ? AND e.best_at < ?)))
    LIMIT ${RANK_CAP})`).bind(ev, p.best_floors, p.best_floors, p.best_time_s, p.best_time_s, p.best_at).first();
  return Math.min(RANK_CAP, (Number(n && n.n) || 0) + 1);
}
function cosmeticsOf(claims) {
  const out = { titles: [], frames: [], avatars: [] };
  for (const c of claims) {
    let r; try { r = JSON.parse(c.reward); } catch { continue; }
    if (c.kind === 'prize' || c.kind === 'prize-claim') r = prizeReward(c.key, r);
    if (r && r.title && !out.titles.includes(r.title)) out.titles.push(r.title);
    if (r && r.frame && !out.frames.includes(r.frame)) out.frames.push(r.frame);
    if (r && r.avatar && !out.avatars.includes(r.avatar)) out.avatars.push(r.avatar);
  }
  return out;
}
// ---------- game day, person ----------
/* The game day of Daily (UTC) as [start, end) in ms. */
export function dayBounds(now) { const s = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate()); return [s, s + DAY]; }
// Every account of one person, as in Daily 1.15.1: the account itself, the line a link archived into it and a linked Google id.
const PERSON = col => `(${col} = ? OR ${col} IN (SELECT archive_id FROM link_events WHERE tg_id = ?) OR ${col} IN (SELECT google_id FROM account_links WHERE tg_id = ?))`;
// A listed (clean) event run of the person that earned candles, finished within [?, ?): it used the day's first-run bonus.
const LISTED_TODAY = `SELECT 1 FROM event_runs o WHERE o.event = ? AND o.flags = '' AND o.candles > 0 AND o.finished_at >= ? AND o.finished_at < ? AND ${PERSON('o.account_id')}`;
const listedToday = (db, ev, account, now) => { const [a, b] = dayBounds(now); return db.prepare(LISTED_TODAY + ' LIMIT 1').bind(ev, a, b, account, account, account).first(); };
async function nightsOf(db, ev, account, now, claims) {
  const got = claims.filter(c => c.kind === 'night').map(c => ({ n: Number(c.key), at: Number(c.at) })).sort((a, b) => a.n - b.n);
  const [a, b] = dayBounds(now), today = got.some(x => x.at >= a && x.at < b);
  return { claimed: got.length, today, next: got.length < EVENT_NIGHTS.length && !today ? got.length + 1 : null };
}
async function meOf(db, ev, account, now) {
  const p = await progressOf(db, ev, account), claims = await claimsOf(db, ev, account);
  const has = (kind, key) => claims.some(c => c.kind === kind && c.key === key);
  const ach = {};
  for (const a of EVENT_ACH) if (has('ach', a.id)) ach[a.id] = 'claimed'; else if (goalMet(a.goal, p)) ach[a.id] = 'open';
  return {
    candles: p ? p.candles : 0, today: p && p.today_day === dayOf(now) ? p.today_n : 0,
    book: claims.filter(c => c.kind === 'book').map(c => Number(c.key)).sort((a, b) => a - b), ach,
    prizes: claims.filter(c => c.kind === 'prize').map(c => ({ id: c.key, reward: prizeReward(c.key, c.reward), claimed: has('prize-claim', c.key) })),
    nights: await nightsOf(db, ev, account, now, claims), firstRun: { used: !!(await listedToday(db, ev, account, now)) },
    best: { floors: p ? p.best_floors : 0, time: p ? p.best_time_s : 0, rank: await rankIn(db, ev, account, p) },
    cosmetics: cosmeticsOf(claims)
  };
}

// ---------- routes ----------
/* GET /api/event/state: window, numbers, book and achievements (cached 60 s); &me=1 adds the player's progress. */
export async function handleEventState(request, env, { now = Date.now(), cfg = null, event } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const w = eventWindow(env, event), pub = publicState(w, now);
    if (new URL(request.url).searchParams.get('me') !== '1') {
      const c0 = cfg || cloudConfig(env);
      if (!c0.enabled) return json(404, { error: 'disabled' });
      return json(200, pub, { 'Cache-Control': `public, max-age=${BOARD_TTL}` });
    }
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    if (!c.account) return json(200, { ...pub, signedIn: false });
    if (!w || !(await playerRow(c.db, c.account))) return json(200, { ...pub, signedIn: true, me: null });
    await ensureEventSchema(c.db);
    return json(200, { ...pub, signedIn: true, me: await meOf(c.db, w.id, c.account, now) });
  } catch (e) { return dbError(e); }
}

/* POST /api/event/start: a new ranked event run; an earlier open run of the account is closed as abandoned. */
export async function handleEventStart(request, env, { now = Date.now(), cfg = null, event } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const w = eventWindow(env, event);
    if (eventPhase(w, now) !== 'live') return soft('inactive');
    const { db, account } = c;
    if (!account) return json(200, { ok: true, ranked: false, reason: 'signed-out' });
    if (!(await playerRow(db, account))) return json(200, { ok: true, ranked: false, reason: 'no-nick' });
    await ensureEventSchema(db);
    const last = await db.prepare('SELECT started_at FROM event_runs WHERE account_id = ? AND event = ? ORDER BY started_at DESC LIMIT 1').bind(account, w.id).first();
    if (last && now - last.started_at < START_GAP_MS) return soft('too-often');
    const out = await db.batch([
      db.prepare("UPDATE event_runs SET finished_at = ?, flags = 'abandoned' WHERE account_id = ? AND event = ? AND finished_at IS NULL").bind(now, account, w.id),
      db.prepare('INSERT INTO event_runs(event, account_id, started_at) VALUES(?, ?, ?)').bind(w.id, account, now)
    ]);
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
    return json(200, { ok: true, ranked: true, runId: String(out[1].meta.last_row_id), seed, region: EVENT_MODE.region, startedAt: now });
  } catch (e) { return dbError(e); }
}

// The finish batch: the run closes with a fresh nonce, and the progress upsert reads that run by its nonce, so a finish that
// lost the race (the run was already closed) matches no row and adds nothing. The board best moves only when the new run
// clears more floors, or the same number sooner.
const BETTER = '(excluded.best_floors > event_players.best_floors OR (excluded.best_floors = event_players.best_floors AND excluded.best_floors > 0 AND excluded.best_time_s < event_players.best_time_s))';
const creditRun = (db, id, nonce) => db.prepare(
  `INSERT INTO event_players(event, account_id, candles, best_floors, best_time_s, best_at, best_run, no_heal, lit)
   SELECT event, account_id, candles, floors, floor_time_s, finished_at, id, no_heal, lit FROM event_runs WHERE id = ? AND nonce IN (?, ? || ':first')
   ON CONFLICT(event, account_id) DO UPDATE SET candles = candles + excluded.candles, lit = lit + excluded.lit, no_heal = MAX(no_heal, excluded.no_heal),
     best_floors = CASE WHEN ${BETTER} THEN excluded.best_floors ELSE best_floors END,
     best_time_s = CASE WHEN ${BETTER} THEN excluded.best_time_s ELSE best_time_s END,
     best_at = CASE WHEN ${BETTER} THEN excluded.best_at ELSE best_at END,
     best_run = CASE WHEN ${BETTER} THEN excluded.best_run ELSE best_run END`).bind(id, nonce, nonce);

/* The run's pokemon as the client reports it ({dex, shiny}), only cleaned: it is a picture, not an anti-cheat input. */
const runMon = m => (m && typeof m === 'object' && !Array.isArray(m) && Number.isSafeInteger(m.dex) && m.dex >= 1 && m.dex <= MAX_DEX
  ? { dex: m.dex, shiny: m.shiny === true ? 1 : 0 } : null);

/* POST /api/event/finish {runId, floors, gengar, floorTime_s, time_s, kills, level, bosses, noHeal, lit, rules}. */
export async function handleEventFinish(request, env, { now = Date.now(), cfg = null, event } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    const b = await body(request); if (!b) return json(400, { error: 'bad-body' });
    const w = eventWindow(env, event);
    if (eventPhase(w, now) !== 'live') return soft('inactive');
    const id = /^\d{1,15}$/.test(String(b.runId || '')) ? Number(b.runId) : 0;
    if (!id) return soft('not-started');
    await ensureEventSchema(db);
    const row = await db.prepare('SELECT * FROM event_runs WHERE id = ? AND account_id = ? AND event = ?').bind(id, account, w.id).first();
    if (!row) return soft('not-started');
    if (row.finished_at != null) return soft('finished');
    const p = await playerRow(db, account);
    const run = { floors: b.floors, floorTime_s: b.floorTime_s, time_s: b.time_s, kills: b.kills, level: b.level, rules: b.rules,
      gengar: b.gengar, bosses: b.bosses, noHeal: b.noHeal, lit: b.lit };
    const why = plausibleEvent(run);
    if (now - row.started_at > FINISH_WINDOW_MS) why.push('late');
    if (Number.isSafeInteger(run.time_s) && run.time_s > (now - row.started_at) / 1000 + CLOCK_SLACK_S) why.push('clock');
    const int = v => (Number.isSafeInteger(v) ? v : 0);
    if (runCandles(int(run.floors)) > candleCeiling(int(run.time_s))) why.push('candle-rate');
    // Banned (or nick-less) accounts earn nothing. An implausible run (owner decision 23.10, any reason) earns nothing either:
    // 0 candles, off the board and out of the achievement counters; the row keeps 'suspect:<reasons>' for a review.
    const blocked = !p || p.banned, flags = blocked ? 'banned' : why.length ? 'suspect:' + why.join(',') : '';
    const candles = flags ? 0 : runCandles(int(run.floors)), nonce = flags ? null : crypto.randomUUID();
    // First listed run of the game day with candles (task 12): doubled, at most runCap, decided inside the close statement so
    // two finishes of one person never both get it (D1 runs one batch at a time). The nonce gets ':first' as the durable mark.
    const [d0, d1] = dayBounds(now), firstX = Math.min(EVENT_RATES.runCap, candles * EVENT_FIRST_RUN_X);
    const first = `(? > 0 AND NOT EXISTS (${LISTED_TODAY}))`, firstArgs = [candles, w ? w.id : '', d0, d1, account, account, account];
    const close = flags
      ? db.prepare(`UPDATE event_runs SET finished_at = ?, floors = ?, floor_time_s = ?, time_s = ?, kills = ?, level = ?, no_heal = ?, lit = ?, candles = 0, flags = ?, nonce = NULL
          WHERE id = ? AND account_id = ? AND finished_at IS NULL`)
        .bind(now, int(run.floors), int(run.floorTime_s), int(run.time_s), int(run.kills), int(run.level), int(run.noHeal), int(run.lit), flags, id, account)
      : db.prepare(`UPDATE event_runs SET finished_at = ?, floors = ?, floor_time_s = ?, time_s = ?, kills = ?, level = ?, no_heal = ?, lit = ?, flags = '',
          candles = CASE WHEN ${first} THEN ? ELSE ? END, nonce = CASE WHEN ${first} THEN ? ELSE ? END
          WHERE id = ? AND account_id = ? AND finished_at IS NULL`)
        .bind(now, int(run.floors), int(run.floorTime_s), int(run.time_s), int(run.kills), int(run.level), int(run.noHeal), int(run.lit),
          ...firstArgs, firstX, candles, ...firstArgs, nonce + ':first', nonce, id, account);
    if (flags) {
      const r = await close.run();
      if ((Number(r.meta && r.meta.changes) || 0) !== 1) return soft('finished');
      return json(200, { ok: true, listed: false, candles: 0 });   // The player is not told why.
    }
    const before = await progressOf(db, w.id, account);
    const out = await db.batch([close, creditRun(db, id, nonce)]);
    if ((Number(out[0].meta && out[0].meta.changes) || 0) !== 1) return soft('finished');
    // Board picture only: written after the run is credited and outside its batch, so it can never undo candles or a place.
    const mon = runMon(b.mon);
    if (mon) {
      try { await db.prepare('INSERT OR IGNORE INTO event_run_mon(run_id, dex, shiny) VALUES(?, ?, ?)').bind(id, mon.dex, mon.shiny).run(); }
      catch (e) { console.warn('event_run_mon: ' + ((e && e.message) || 'error')); }
    }
    // Once the batch commits, a failed read must not look like a rejected run.
    try {
      const mine = await db.prepare('SELECT candles, nonce FROM event_runs WHERE id = ?').bind(id).first();
      const firstOfDay = !!mine && String(mine.nonce).endsWith(':first');
      const after = await progressOf(db, w.id, account);
      const unlocked = EVENT_ACH.filter(a => goalMet(a.goal, after) && !goalMet(a.goal, before)).map(a => a.id);
      return json(200, { ok: true, listed: true, candles: mine ? mine.candles : candles, firstOfDay, total: after.candles,
        best: { floors: after.best_floors, time: after.best_time_s, rank: await rankIn(db, w.id, account, after) }, unlocked });
    } catch {
      return json(200, { ok: true, listed: true, candles, rankPending: true });
    }
  } catch (e) { return dbError(e); }
}

/* POST /api/event/claim {kind:'night', n}: the next night of the calendar, at most one a game day. One batch: the claim row
   (INSERT … SELECT that checks "n is the next night" and "no night yet this day"; the PK makes it exactly once) and the
   night's candles, credited only if that very row was written (its reward carries a fresh id). */
async function claimNight(db, w, account, n, now) {
  const def = EVENT_NIGHTS.find(x => x.night === n); if (!def) return soft('unknown');
  await ensureEventSchema(db);
  const [d0, d1] = dayBounds(now), mark = crypto.randomUUID(), stored = JSON.stringify({ ...def.reward, id: mark });
  const mine = `FROM event_claims WHERE event = ? AND account_id = ? AND kind = 'night'`;
  const stmts = [db.prepare(`INSERT INTO event_claims(event, account_id, kind, key, reward, at) SELECT ?, ?, 'night', ?, ?, ?
      WHERE (SELECT COUNT(*) ${mine}) = ? AND NOT EXISTS (SELECT 1 ${mine} AND at >= ? AND at < ?) ON CONFLICT DO NOTHING`)
    .bind(w.id, account, String(n), stored, now, w.id, account, n - 1, w.id, account, d0, d1)];
  if (def.reward.candles) stmts.push(db.prepare(`INSERT INTO event_players(event, account_id, candles) SELECT ?, ?, ?
      WHERE EXISTS (SELECT 1 ${mine} AND key = ? AND reward = ?) ON CONFLICT(event, account_id) DO UPDATE SET candles = candles + excluded.candles`)
    .bind(w.id, account, def.reward.candles, w.id, account, String(n), stored));
  const out = await db.batch(stmts);
  if ((Number(out[0].meta && out[0].meta.changes) || 0) === 1) return json(200, { ok: true, kind: 'night', key: String(n), reward: def.reward });
  const had = await db.prepare(`SELECT 1 ${mine} AND key = ?`).bind(w.id, account, String(n)).first();
  return soft(had ? 'claimed' : 'locked');
}

/* POST /api/event/claim {kind:'book', tier} | {kind:'ach', id} | {kind:'prize', id} | {kind:'night', n}, with created = save.created: one INSERT
   that checks the goal; the key makes it exactly once. A prize is claimable once awardEventPrizes wrote its row, also after
   claimUntil (the window env must stay set). The archived line of a link gets 409 before anything is marked. */
export async function handleEventClaim(request, env, { now = Date.now(), cfg = null, event } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    const b = await body(request); if (!b) return json(400, { error: 'bad-body' });
    const w = eventWindow(env, event);
    if (!(b.kind === 'prize' ? eventPhase(w, now) === 'after' : canClaim(w, now))) return soft('closed');
    const archived = await archivedLine(db, account, b.created);
    if (archived) return json(409, archivedReply(archived));
    // A banned (or nick-less) account claims nothing (audit P3-1), as it earns nothing on finish.
    const pl = await playerRow(db, account);
    if (!pl || pl.banned) return soft('locked');
    let kind, key, goal, reward;
    if (b.kind === 'night') return await claimNight(db, w, account, b.n, now);
    if (b.kind === 'prize') {
      const z = EVENT_PRIZES.find(x => x.id === b.id); if (!z) return soft('unknown');
      await ensureEventSchema(db);
      const r = await db.prepare(`INSERT INTO event_claims(event, account_id, kind, key, reward, at) SELECT ?, ?, 'prize-claim', ?, reward, ?
        FROM event_claims WHERE event = ? AND account_id = ? AND kind = 'prize' AND key = ? ON CONFLICT DO NOTHING`)
        .bind(w.id, account, z.id, now, w.id, account, z.id).run();
      const got = await db.prepare("SELECT kind, reward FROM event_claims WHERE event = ? AND account_id = ? AND kind IN ('prize', 'prize-claim') AND key = ? ORDER BY rowid DESC")
        .bind(w.id, account, z.id).first();
      if ((Number(r.meta && r.meta.changes) || 0) === 1) return json(200, { ok: true, kind: 'prize', key: z.id, reward: prizeReward(z.id, got.reward) });
      return soft(got ? 'claimed' : 'locked');
    }
    if (b.kind === 'book') {
      const t = EVENT_BOOK.find(x => x.tier === b.tier); if (!t) return soft('unknown');
      [kind, key, goal, reward] = ['book', String(t.tier), { candles: t.need }, t.reward];
    } else if (b.kind === 'ach') {
      const a = EVENT_ACH.find(x => x.id === b.id); if (!a) return soft('unknown');
      [kind, key, goal, reward] = ['ach', a.id, a.goal, a.reward];
    } else return soft('unknown');
    await ensureEventSchema(db);
    const conds = Object.keys(goal).map(k => `${GOAL_COLUMN[k]} >= ?`).join(' AND ');
    const r = await db.prepare(`INSERT INTO event_claims(event, account_id, kind, key, reward, at) SELECT ?, ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM (${PROGRESS_SQL}) WHERE ${conds}) ON CONFLICT DO NOTHING`)
      .bind(w.id, account, kind, key, JSON.stringify(reward), now, w.id, account, ...Object.values(goal)).run();
    if ((Number(r.meta && r.meta.changes) || 0) === 1) return json(200, { ok: true, kind, key, reward });
    const had = await db.prepare('SELECT 1 FROM event_claims WHERE event = ? AND account_id = ? AND kind = ? AND key = ?').bind(w.id, account, kind, key).first();
    return soft(had ? 'claimed' : 'locked');
  } catch (e) { return dbError(e); }
}

const BOARD_SQL = `SELECT e.account_id, e.best_floors, e.best_time_s, e.best_at, p.nick, p.avatar_dex, p.avatar_shiny, p.avatar_art, p.frame, m.dex AS run_dex, m.shiny AS run_shiny
  FROM event_players e JOIN players p ON p.account_id = e.account_id LEFT JOIN event_run_mon m ON m.run_id = e.best_run
  WHERE e.event = ? AND e.best_floors > 0 AND p.banned = 0 AND ${linkedOut('e.account_id')} ORDER BY e.best_floors DESC, e.best_time_s ASC, e.best_at ASC LIMIT ${BOARD_SIZE}`;
const boardRows = async (db, ev) => (await db.prepare(BOARD_SQL).bind(ev).all()).results || [];
// The place prizes awardEventPrizes wrote (read only): account -> { id, reward }. Empty until the award, so the board then has
// no prize field at all. The award is keyed to the account, so a row shows what that player really got.
const prizeRows = async (db, ev) => new Map(((await db.prepare("SELECT account_id, key, reward FROM event_claims WHERE event = ? AND kind = 'prize'").bind(ev).all()).results || [])
  .map(r => [r.account_id, { id: r.key, reward: prizeReward(r.key, r.reward) }]));

/* GET /api/event/board: top 100, cached 60 s; &me=1 adds the player's place and is never cached. After the award a row also
   carries the place prize its account was given (prize: { id, reward }). */
export async function handleEventBoard(request, env, { now = Date.now(), cache = globalThis.caches && globalThis.caches.default, cfg = null, event } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const url = new URL(request.url), w = eventWindow(env, event);
    const shape = (rows, prizes = new Map()) => ({ ok: true, id: EVENT_ID, phase: eventPhase(w, now), top: BOARD_SIZE, at: now,
      rows: rows.map((r, i) => ({ rank: i + 1, nick: r.nick, avatarDex: r.avatar_dex || 0, avatarShiny: !!r.avatar_shiny, avatarArt: r.avatar_art || '', frame: r.frame || '', floors: r.best_floors, time: r.best_time_s,
        runDex: r.run_dex || 0, runShiny: !!r.run_shiny, ...(prizes.has(r.account_id) ? { prize: prizes.get(r.account_id) } : {}) })) });
    if (url.searchParams.get('me') === '1') {
      const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
      if (!w) return json(200, { ...shape([]), signedIn: !!c.account, me: null });
      await ensureEventSchema(c.db);
      const out = shape(await boardRows(c.db, w.id), await prizeRows(c.db, w.id));
      if (!c.account) return json(200, { ...out, signedIn: false, me: null });
      const p = await progressOf(c.db, w.id, c.account), rank = await rankIn(c.db, w.id, c.account, p);
      return json(200, { ...out, signedIn: true, me: rank ? { rank, floors: p.best_floors, time: p.best_time_s } : null });
    }
    const key = new Request(`${url.origin}/api/event/board?id=${EVENT_ID}`);
    if (cache) { const hit = await cache.match(key); if (hit) return hit; }
    const c0 = cfg || cloudConfig(env);
    if (!c0.enabled) return json(404, { error: 'disabled' });
    if (originOf(request) !== c0.origin) return json(403, { error: 'origin' });
    let rows = [], prizes;
    if (w) { await ensureEventSchema(c0.db); await ensureAvatarArt(c0.db); rows = await boardRows(c0.db, w.id); prizes = await prizeRows(c0.db, w.id); }
    const res = json(200, shape(rows, prizes), { 'Cache-Control': `public, max-age=${BOARD_TTL}` });
    if (cache) await cache.put(key, res.clone());
    return res;
  } catch (e) { return dbError(e); }
}

// ---------- glue for other modules (applied by the integrator) ----------
/* Ordinary runs: statements to append to the /api/run batch for a clean listed run while the event is live. Adds
   floor(minutes x ordinaryPerMin) candles, at most ordinaryDailyCap per UTC day (the cap counts only ordinary runs).
   Never throws: on a schema failure it returns no statements. A retried POST /api/run within 60 s is flagged 'too-often'
   by plausible() and so gets no candles; a later repeat is a new run and is bounded by the daily cap (audit P3-2).
   only = { rid, nonce, since }: the run insert is conditional on its run id, so the candles are added only when this very
   request stored the row (its fresh nonce is in the build); a racing copy of the same run adds none (integration I-1). */
export async function ordinaryRunEvent(db, env, account, run, now = Date.now(), given, only = null) {
  const w = eventWindow(env, given);
  if (eventPhase(w, now) !== 'live' || !Number.isSafeInteger(run && run.time_s) || run.time_s <= 0) return [];
  const n = Math.min(EVENT_RATES.ordinaryDailyCap, Math.floor(run.time_s / 60 * EVENT_RATES.ordinaryPerMin));
  if (n <= 0) return [];
  // An event fault must never cost an ordinary run its place (audit P3-1): without the table, the run is stored without candles.
  try { await ensureEventSchema(db); } catch { return []; }
  const cap = EVENT_RATES.ordinaryDailyCap, used = 'CASE WHEN event_players.today_day = excluded.today_day THEN event_players.today_n ELSE 0 END';
  const add = `MAX(0, MIN(excluded.today_n, ${cap} - ${used}))`;
  const upsert = `ON CONFLICT(event, account_id) DO UPDATE SET candles = candles + ${add}, today_n = ${used} + ${add}, today_day = excluded.today_day`;
  if (only) return [db.prepare(`INSERT INTO event_players(event, account_id, candles, today_day, today_n) SELECT ?, ?, ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM runs WHERE account_id = ? AND created_at >= ? AND json_extract(build, '$.rid') = ? AND json_extract(build, '$.nonce') = ?) ${upsert}`)
    .bind(w.id, account, n, dayOf(now), n, account, only.since, only.rid, only.nonce)];
  return [db.prepare(`INSERT INTO event_players(event, account_id, candles, today_day, today_n) VALUES(?, ?, ?, ?, ?) ${upsert}`)
    .bind(w.id, account, n, dayOf(now), n)];
}

/* Whether the account owns an event cosmetic (kind 'frames' | 'avatars' | 'titles'), for POST /api/me frame checks. */
export async function eventCosmeticOk(db, account, kind, id, ev = EVENT_ID) {
  try { return cosmeticsOf(await claimsOf(db, ev, account))[kind].includes(id); } catch { return false; }
}

// ---------- place prizes (prepared operation; the owner runs it after the end) ----------
/* Read-only dry run: the final top 100 and the prize rows each place gets, with the best run of the top 25 (time, kills, level,
   lit) for the owner to review. Linked-away and archived accounts are not on the board, so they get no place. Refuses
   before the end of the window. */
export async function eventPrizePlan(db, w, now = Date.now()) {
  if (!w) return { ok: false, error: 'off' };
  if (now < w.end) return { ok: false, error: 'not-ended' };
  await ensureEventSchema(db);
  const rows = await boardRows(db, w.id);
  // The best run of each place, for the owner's review of the top places before the award (audit P2-2).
  const best = async account => (await db.prepare('SELECT r.time_s, r.kills, r.level, r.lit FROM event_players e JOIN event_runs r ON r.id = e.best_run WHERE e.event = ? AND e.account_id = ?').bind(w.id, account).first()) || {};
  const out = [];
  for (const [i, r] of rows.entries()) {
    const b = i < 25 ? await best(r.account_id) : {};
    out.push({ rank: i + 1, account: r.account_id, nick: r.nick, floors: r.best_floors, time: r.best_time_s,
      run: i < 25 ? { time: b.time_s ?? null, kills: b.kills ?? null, level: b.level ?? null, lit: b.lit ?? null } : undefined,
      prizes: EVENT_PRIZES.filter(z => i + 1 >= z.from && i + 1 <= z.to).map(z => z.id) });
  }
  return { ok: true, event: w.id, rows: out };
}
/* One award per event. The marker, every prize and the success log share one transaction; only its nonce may insert.
   A JSON rowset keeps the batch to three statements for all 100 places, without splitting the one-shot operation. */
export async function awardEventPrizes(db, w, admin, now = Date.now()) {
  if (!w) return { ok: false, error: 'off' };
  if (now < w.end) return { ok: false, error: 'not-ended' };
  await ensureEventSchema(db);
  const marker = "FROM event_claims WHERE event = ? AND account_id = '__award__' AND kind = 'award' AND key = 'once'";
  const refuse = async () => {
    await db.prepare('INSERT INTO admin_log(admin, action, payload, at) VALUES(?, ?, ?, ?)')
      .bind(admin, 'event-prizes', JSON.stringify({ event: w.id, error: 'awarded' }), now).run();
    return { ok: false, error: 'awarded' };
  };
  if (await db.prepare('SELECT 1 ' + marker).bind(w.id).first()) return refuse();
  const plan = await eventPrizePlan(db, w, now);
  if (!plan.ok) return plan;
  const entries = [], nonce = JSON.stringify({ nonce: crypto.randomUUID() });
  for (const r of plan.rows) for (const z of EVENT_PRIZES.filter(z => r.prizes.includes(z.id))) {
    entries.push({ account: r.account, id: z.id, reward: z.reward });
  }
  const owns = `EXISTS (SELECT 1 ${marker} AND reward = ?)`;
  const out = await db.batch([
    db.prepare("INSERT OR IGNORE INTO event_claims(event, account_id, kind, key, reward, at) VALUES(?, '__award__', 'award', 'once', ?, ?)")
      .bind(w.id, nonce, now),
    db.prepare(`INSERT OR IGNORE INTO event_claims(event, account_id, kind, key, reward, at)
      SELECT ?, q.account_id, 'prize', json_extract(j.value, '$.id'), json_extract(j.value, '$.reward'), ?
      FROM json_each(?) j JOIN players q ON q.account_id = json_extract(j.value, '$.account')
      WHERE ${owns} AND q.banned = 0 AND ${linkedOut('q.account_id')}
      AND NOT EXISTS (SELECT 1 FROM event_claims c WHERE c.event = ? AND c.account_id = q.account_id AND c.kind = 'prize')`)
      .bind(w.id, now, JSON.stringify(entries), w.id, nonce, w.id),
    db.prepare(`INSERT INTO admin_log(admin, action, payload, at)
      SELECT ?, 'event-prizes', json_object('event', ?, 'players', ?, 'inserted',
        (SELECT COUNT(*) FROM event_claims WHERE event = ? AND kind = 'prize')), ? WHERE ${owns}`)
      .bind(admin, w.id, plan.rows.length, w.id, now, w.id, nonce)
  ]);
  if (!(Number(out[0].meta && out[0].meta.changes) || 0)) return refuse();
  return { ok: true, event: w.id, players: plan.rows.length, inserted: Number(out[1].meta && out[1].meta.changes) || 0 };
}
