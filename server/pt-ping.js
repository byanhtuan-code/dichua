// Anonymous play counter (rc-1.1b): POST /api/ping from js/net/ping.js. One row per device and UTC day in plays_daily
// (upsert) and one row per device in plays_devices (first and last day, number of days). Nothing personal is stored:
// the device id is a random UUID made by the browser. The answer is always 204, so the game never has anything to
// wait for or report. Tables are created with CREATE TABLE IF NOT EXISTS on the first request.
import { boundedText } from './body-limit.js';
export const PING_SCHEMA = Object.freeze([
  `CREATE TABLE IF NOT EXISTS plays_daily (day TEXT, device TEXT, starts INTEGER DEFAULT 0, ends INTEGER DEFAULT 0, best_t INTEGER DEFAULT 0, max_lvl INTEGER DEFAULT 0, yellow INTEGER DEFAULT 0, purple INTEGER DEFAULT 0, lang TEXT DEFAULT '', first_seen INTEGER, events INTEGER DEFAULT 0, PRIMARY KEY(day, device))`,
  `CREATE TABLE IF NOT EXISTS plays_devices (device TEXT PRIMARY KEY, first_day TEXT, last_day TEXT, days INTEGER DEFAULT 1)`,
  // 1.0.2: one row per finished run (game time, level, knockouts) — real-player data for the 1.2 leaderboard ceilings.
  `CREATE TABLE IF NOT EXISTS plays_runs (day TEXT, device TEXT, t INTEGER, lvl INTEGER, ko INTEGER, region TEXT DEFAULT '', partner INTEGER DEFAULT 0, v TEXT DEFAULT '', at INTEGER)`
]);
export const MAX_BODY = 1024, MAX_EVENTS = 300;
const LIMITS = { t: 7200, lvl: 300, ko: 100000, y: 10000, p10: 1000, p: 2000 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const done = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

/* Returns a clean event or null. */
export function cleanPing(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  if (typeof b.d !== 'string' || !UUID.test(b.d)) return null;
  if (b.e !== 'start' && b.e !== 'end') return null;
  const out = { d: b.d, e: b.e, lang: typeof b.lang === 'string' && /^[a-zA-Z-]{0,8}$/.test(b.lang) ? b.lang : '' };
  out.r = typeof b.r === 'string' && /^[a-z0-9-]{0,16}$/.test(b.r) ? b.r : '';
  out.v = typeof b.v === 'string' && /^[a-z0-9]{0,16}$/.test(b.v) ? b.v : '';
  for (const [k, max] of Object.entries(LIMITS)) {
    if (b[k] === undefined) { out[k] = 0; continue; }
    if (!Number.isSafeInteger(b[k]) || b[k] < 0 || b[k] > max) return null;
    out[k] = b[k];
  }
  return out;
}

/* Same origin: the browser's Origin header names this host (sendBeacon always sends it for POST). */
function sameOrigin(request) {
  const o = request.headers.get('Origin');
  if (!o) return false;
  try { return new URL(o).host === new URL(request.url).host; } catch { return false; }
}

const ready = new WeakSet();
export async function handlePing(request, env, { now = Date.now() } = {}) {
  try {
    const db = env && env.DB;
    if (!db || request.method !== 'POST' || !sameOrigin(request)) return done();
    const declared = Number(request.headers.get('Content-Length') || 0);
    if (declared > MAX_BODY) return done();
    const text = await boundedText(request, MAX_BODY);
    if (text === null || text.length > MAX_BODY) return done();
    let body = null; try { body = JSON.parse(text); } catch { return done(); }
    const p = cleanPing(body);
    if (!p) return done();
    if (!ready.has(db)) { await db.batch(PING_SCHEMA.map(s => db.prepare(s))); ready.add(db); }
    const day = new Date(now).toISOString().slice(0, 10);
    const row = await db.prepare('SELECT events FROM plays_daily WHERE day = ? AND device = ?').bind(day, p.d).first();
    if (row && row.events >= MAX_EVENTS) return done();
    const start = p.e === 'start' ? 1 : 0, end = 1 - start;
    await db.prepare(`INSERT INTO plays_daily(day, device, starts, ends, best_t, max_lvl, yellow, purple, lang, first_seen, events) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT(day, device) DO UPDATE SET starts = starts + excluded.starts, ends = ends + excluded.ends, best_t = MAX(best_t, excluded.best_t),
      max_lvl = MAX(max_lvl, excluded.max_lvl), yellow = yellow + excluded.yellow, purple = purple + excluded.purple,
      lang = CASE WHEN excluded.lang <> '' THEN excluded.lang ELSE lang END, events = events + 1`)
      .bind(day, p.d, start, end, end ? p.t : 0, end ? p.lvl : 0, end ? p.y : 0, end ? p.p10 : 0, p.lang, now).run();
    if (end && p.t > 0) {
      await db.prepare('INSERT INTO plays_runs(day, device, t, lvl, ko, region, partner, v, at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(day, p.d, p.t, p.lvl, p.ko, p.r, p.p, p.v, now).run();
    }
    // The device row changes only on its first event of a day (one extra write per device a day).
    if (!row) {
      await db.prepare(`INSERT INTO plays_devices(device, first_day, last_day, days) VALUES(?, ?, ?, 1)
        ON CONFLICT(device) DO UPDATE SET days = days + (CASE WHEN last_day <> excluded.last_day THEN 1 ELSE 0 END), last_day = excluded.last_day`).bind(p.d, day, day).run();
    }
  } catch { /* Counting is best effort; the answer stays 204. */ }
  return done();
}
