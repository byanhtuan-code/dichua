// 1.3 daily challenge: every UTC day one run on equal terms for everyone. The region, partner and world seed come from the date
// alone (nothing is stored); the Lab and partner upgrades are off. One ranked attempt a day: it starts with POST /api/daily/start
// and counts even if it is abandoned; later runs that day are training and are not sent. The ranked run gets the 1.2 plausibility
// check plus "no longer than the time since its start". Taking part gives 1 yellow ticket; a top-10 place gives the Daily
// challenge frame for a week (dailyFrameOk in pt-game.js). No server replay yet (backlog).
import { cloudConfig, archivedLine, archivedReply } from './pt-cloud.js';
import { json, soft, body, gameContext, playerRow, dbError, REGIONS, BOARD_TTL, originOf, dayOf, DAILY_TOP, ensureGameSchema } from './pt-game.js';
import { plausible, RULES_VERSION, MAX_TIME_S } from './plausible.js';
import { linkedOut } from './public-ranking.js';
import { dailyParentDescriptor, claimDailyFinalizationAnswer, prepareDailyRewardDelivery, canonicalDailyRewardAnswer } from './c2-daily-parent.js';

// The first partners (G.STARTERS in js/data/starters.js; a test keeps the lists equal).
export const DAILY_PARTNERS = Object.freeze([1, 4, 7, 152, 155, 158, 252, 255, 258, 387, 390, 393, 495, 498, 501, 650, 653, 656, 722, 725, 728, 810, 813, 816, 906, 909, 912, 54, 79]);
export const DAILY_REWARD = Object.freeze({ t1: 1 });
// 1.1a: regions closed in the client for now (G.REGIONS.soon in js/core/proto-config.js; a test keeps them equal).
export const SOON_REGIONS = Object.freeze(['galar', 'paldea']);
// Regions the daily challenge never picks: every closed region, plus Kalos and Alola, which opened after the rotation was set.
// The day's region is DAILY_REGIONS[hash % length], so any change here changes the challenge of every day, today included;
// adding a region is the owner's decision (D-52). A test pins the rotation.
export const DAILY_EXCLUDE = Object.freeze(['kalos', 'alola', 'galar', 'paldea']);
const DAILY_REGIONS = REGIONS.filter(r => !DAILY_EXCLUDE.includes(r));
// The finish window is game time, not real time (Q41, as the event run in Q32): plausible() caps time_s at one run
// (MAX_TIME_S) and the 'clock' check keeps game time within real time since the start, so a pause, a level-up choice or a tab
// left open never refuses a run (90 real minutes from the start did, pauses included). An attempt is never closed by the
// server, so real time is bounded by its day instead: it may be finished until the end of its UTC day plus FINISH_GRACE_MS (a
// run started just before midnight: one run of game time and as long again for pauses), later it is 'late'.
export const FINISH_GRACE_MS = 2 * MAX_TIME_S * 1000;
export const finishDeadline = day => Date.parse(day + 'T00:00:00Z') + 86400000 + FINISH_GRACE_MS;
const CLOCK_SLACK_S = 30;

/* FNV-1a over the day string: the same day always gives the same challenge. */
function hash(s) { let h = 0x811c9dc5; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
export function dailyConfig(now = Date.now()) {
  const day = dayOf(now), h = hash('poketide-daily-' + day);
  const next = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1);
  return { day, region: DAILY_REGIONS[h % DAILY_REGIONS.length], partner: DAILY_PARTNERS[(h >>> 8) % DAILY_PARTNERS.length], seed: (h >>> 4) % 1000000,
    lab: false, items: false, rules: RULES_VERSION, ends: next };
}

const better = `(o.time_s > d.time_s OR (o.time_s = d.time_s AND o.kills > d.kills))`;
async function rankIn(db, day, account) {
  const d = await db.prepare("SELECT * FROM daily_runs WHERE day = ? AND account_id = ?").bind(day, account).first();
  if (!d) return null;
  const done = d.finished_at != null;
  if (!done || d.flags) return { started: true, finished: done, time: done ? d.time_s : 0, kills: done ? d.kills : 0, rank: 0 };
  const n = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM daily_runs o, (SELECT time_s, kills FROM daily_runs WHERE day = ? AND account_id = ?) d
    WHERE o.day = ? AND o.flags = '' AND o.finished_at IS NOT NULL AND ${linkedOut('o.account_id')} AND ${better} LIMIT 1000)`).bind(day, account, day).first();
  return { started: true, finished: true, time: d.time_s, kills: d.kills, rank: (Number(n && n.n) || 0) + 1 };
}

/* GET /api/daily: today's challenge; &me=1 adds this player's attempt and place. */
export async function handleDaily(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const config = dailyConfig(now);
    if (new URL(request.url).searchParams.get('me') !== '1') {
      const c0 = cfg || cloudConfig(env);
      if (!c0.enabled) return json(404, { error: 'disabled' });
      return json(200, config, { 'Cache-Control': `public, max-age=${BOARD_TTL}` });
    }
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    if (!c.account) return json(200, { ...config, signedIn: false });
    return json(200, { ...config, signedIn: true, me: await rankIn(c.db, config.day, c.account) });
  } catch (e) { return dbError(e); }
}

/* GET /api/daily/board?day=: top 100 of a day (today by default), cached for 60 s. */
export async function handleDailyBoard(request, env, { now = Date.now(), cache = globalThis.caches && globalThis.caches.default, cfg = null } = {}) {
  try {
    if (request.method !== 'GET') return json(405, { error: 'method' });
    const url = new URL(request.url), q = url.searchParams.get('day');
    const day = /^\d{4}-\d{2}-\d{2}$/.test(q || '') && q <= dayOf(now) ? q : dayOf(now);
    const key = new Request(`${url.origin}/api/daily/board?day=${day}`);
    if (cache) { const hit = await cache.match(key); if (hit) return hit; }
    const c0 = cfg || cloudConfig(env);
    if (!c0.enabled) return json(404, { error: 'disabled' });
    if (originOf(request) !== c0.origin) return json(403, { error: 'origin' });
    await ensureGameSchema(c0.db);
    const rows = (await c0.db.prepare(`SELECT d.*, p.nick, p.avatar_dex, p.avatar_shiny, p.avatar_art, p.frame FROM daily_runs d JOIN players p ON p.account_id = d.account_id
      WHERE d.day = ? AND d.flags = '' AND d.finished_at IS NOT NULL AND p.banned = 0 AND ${linkedOut('d.account_id')} ORDER BY d.time_s DESC, d.kills DESC, d.finished_at ASC LIMIT 100`).bind(day).all()).results || [];
    const res = json(200, { day, top: DAILY_TOP, rows: rows.map((r, i) => ({ rank: i + 1, nick: r.nick, avatarDex: r.avatar_dex || 0, avatarShiny: !!r.avatar_shiny, avatarArt: r.avatar_art || '', frame: r.frame || '', time: r.time_s, kills: r.kills, level: r.level })) },
      { 'Cache-Control': `public, max-age=${BOARD_TTL}` });
    if (cache) await cache.put(key, res.clone());
    return res;
  } catch (e) { return dbError(e); }
}

/* POST /api/daily/start {created}: the first start of the day is the ranked attempt; any later one is training. */
export async function handleDailyStart(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(200, { ok: true, ranked: false, reason: 'signed-out' });
    // 1.15.1 (P2-3): the archived line of a link uses no attempt; the device takes the anchor's copy first.
    const b = await body(request), gone = await archivedLine(db, account, b && b.created);
    if (gone) return json(409, archivedReply(gone));
    const p = await playerRow(db, account);
    if (!p) return json(200, { ok: true, ranked: false, reason: 'no-nick' });
    const config = dailyConfig(now);
    // 1.15.1: one ranked attempt a day per person: an attempt of an account archived or linked into this anchor counts.
    const r = await db.prepare(`INSERT OR IGNORE INTO daily_runs(day, account_id, started_at) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM daily_runs o
      WHERE o.day = ? AND (o.account_id IN (SELECT archive_id FROM link_events WHERE tg_id = ?) OR o.account_id IN (SELECT google_id FROM account_links WHERE tg_id = ?)))`)
      .bind(config.day, account, now, config.day, account, account).run();
    const ranked = (Number(r.meta && r.meta.changes) || 0) === 1;
    // Bind the accepted attempt to its server challenge even if the menu crossed UTC midnight.
    return json(200, { ok: true, ranked, day: config.day, ...(ranked ? { config, parent: dailyParentDescriptor(config, now) } : { reason: 'used' }) });
  } catch (e) { return dbError(e); }
}

/* POST /api/daily/finish {day, time_s, kills, level, rules, created}: closes the ranked attempt once. A clean result gets the ticket and a place. */
export async function handleDailyFinish(request, env, { now = Date.now(), cfg = null, finalize = null } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    const b = await body(request); if (!b) return json(400, { error: 'bad-body' });
    // A trusted server composer supplies C8's atomic finalizer; request fields never select this seam.
    if (typeof finalize === 'function') return await finalize(request, env, { mode: 'daily-ranked', body: b, now, cfg });
    const gone = await archivedLine(db, account, b.created);
    if (gone) return json(409, archivedReply(gone));                 // The attempt stays open for the kept line.
    const day = String(b.day || '');
    const row = await db.prepare('SELECT * FROM daily_runs WHERE day = ? AND account_id = ?').bind(day, account).first();
    if (!row) return soft('not-started');
    if (row.finished_at != null) return soft('finished');
    const p = await playerRow(db, account);
    const run = { time_s: b.time_s, kills: b.kills, level: b.level, rules: b.rules };
    const why = plausible(run, { now });
    if (!(now < finishDeadline(row.day))) why.push('late');
    if (Number.isSafeInteger(run.time_s) && run.time_s > (now - row.started_at) / 1000 + CLOCK_SLACK_S) why.push('clock');
    const flags = why.length || !p || p.banned ? 'suspect' : '';
    const int = v => (Number.isSafeInteger(v) ? v : 0);
    const r = await db.prepare('UPDATE daily_runs SET finished_at = ?, time_s = ?, kills = ?, level = ?, flags = ? WHERE day = ? AND account_id = ? AND finished_at IS NULL')
      .bind(now, int(run.time_s), int(run.kills), int(run.level), flags, day, account).run();
    if ((Number(r.meta && r.meta.changes) || 0) !== 1) return soft('finished');
    if (flags) {
      // The row keeps only 'suspect'; the reasons go to the Worker log (no account id: day, numbers and finish time find the row).
      if (!p) why.push('no-player'); else if (p.banned) why.push('banned');
      console.warn('daily-suspect ' + JSON.stringify({ day, why, time_s: int(run.time_s), kills: int(run.kills), level: int(run.level), wall_s: Math.round((now - row.started_at) / 1000), at: now }));
      return json(200, { ok: true, listed: false });                   // The player is not told why.
    }
    return json(200, { ok: true, listed: true, reward: DAILY_REWARD, me: await rankIn(db, day, account) });
  } catch (e) { return dbError(e); }
}

/* Trusted native answer seam: C8 calls only after its SAME-DB atomic batch has committed. */
export async function answerDailyFinalization(prepared, options = {}) {
  try {
    const accepted = await claimDailyFinalizationAnswer(prepared, options);
    if (!accepted.ok) return accepted.response;
    const megaClaim = options.typedReceipt;
    const original = await prepareDailyRewardDelivery(prepared, { capability: options.capability });
    if (!original.ok) return original.response;
    if (original.delivery) {
      const canonical = await canonicalDailyRewardAnswer(original.delivery, options.canonicalDelivery);
      if (!canonical.ok) return canonical.response;
      // This protocol replaces the SAME original local delta with canonical adoption, including after lost replies.
      const answer = { ok: true, listed: true, megaClaim, delivery: canonical.delivery };
      if (accepted.repeat) answer.repeat = true;
      else answer.me = await rankIn(accepted.db, accepted.day, accepted.account);
      return json(200, answer); // Never a root reward delta on top of the canonical credit.
    }
    if (accepted.repeat) return json(200, { ok: true, listed: accepted.mode === 'daily-ranked', repeat: true, megaClaim,
      ...(accepted.mode === 'daily-ranked' ? { legacyDelivery: 'reconciliation-open' } : {}) });
    if (accepted.mode === 'daily-training') return json(200, { ok: true, listed: false, repeat: false, megaClaim });
    return json(200, { ok: true, listed: true, reward: DAILY_REWARD,
      me: await rankIn(accepted.db, accepted.day, accepted.account), megaClaim, legacyDelivery: 'reconciliation-open' });
  } catch (e) { return dbError(e); }
}
