// Economy shadow check (TASK-ECONOMY-SERVER, stage 2). PUT /api/save stores whatever the browser sends; this module compares
// each upload with the copy it replaces and records growth that the honest game could not have produced in table
// economy_flags. The save is always accepted as before: nothing here changes an answer, and every failure is swallowed.
//
// What is compared (snapshot): stardust (save.coins), yellow and purple tickets (save.tickets.t1/t10), copies received
// (sum of `got` over save.owned and save.shiny, the counter trades and stars never lower) and shiny copies received.
// Decreases are always fine. Growth is checked against a ceiling: what the server itself granted since the previous copy
// (gifts, promo codes, trades, event claims) plus the most an honest player can earn in the time between the two copies,
// with a margin (rates and their sources: docs/economy/INVENTORY.md). Copies are checked together with tickets, because
// a pull turns tickets into copies: copies above the earn ceiling must be paid for by tickets that disappeared.
//
// Cost: one extra read per PUT (the previous copy, read together with its time); grants are only read when the plain
// earn ceiling is exceeded, and a flag write happens only then. Stage 3 (enforcement) is prepared but off:
// ECONOMY_ENFORCE=off|clamp|flag, default off. ECONOMY_SHADOW=off stops the check altogether.
import { envStr } from './env.js';

// Tickets of one clean Daily finish; equal to pt-daily.js DAILY_REWARD.t1 (a test compares them; importing it would loop).
export const DAILY_T1 = 1;

export const ECONOMY_SCHEMA = Object.freeze([
  `CREATE TABLE IF NOT EXISTS economy_flags (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, currency TEXT NOT NULL, delta INTEGER NOT NULL, ceiling INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT 'growth', rev INTEGER NOT NULL, elapsed_s INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS economy_flags_at ON economy_flags(at)`,
  `CREATE INDEX IF NOT EXISTS economy_flags_account ON economy_flags(account_id, at)`
]);

// Earn rates per minute of wall time between two copies, and a fixed allowance per upload for one-off lumps (achievements,
// missions, mastery and research rewards claimed at once), both before MARGIN. Sources: docs/economy/INVENTORY.md.
// coins: a strong run pays ~40/min, the first run of the day ~80/min, egg refunds with a full incubator up to +2400 a run,
//   duplicate refunds of the pulls a run buys ~28/min: baseline 150/min. Provisional legend allowance:
//   58 * 3 dust * first-run 2 * altar 1.6 / 32 min = 17.4/min; round up to 18, so 168/min.
// ASSUMPTION, owner 2026-10-25: cap/32 min rounded up plus the existing rate reserve. Owner 2026-10-27: run caps 80/5 (x1.6).
// t1: ceil((80/32)*10)/10 + 0.1 = 2.6/min. Burst max(previous 20, cap 80) = 80.
// t10: ceil((5/32)*100)/100 + 0.01 = 0.17/min. Burst max(previous 4, cap 5 + daily gift 1) = 6.
// Missions retain their existing allowance; MARGIN and enforcement policy are unchanged.
// got: copies that need no ticket (eggs 2 a run, rescue, wild shiny, research): ~0.1/min. Pulls are paid by tickets.
// shinyGot: up to 2 wild shinies a run plus egg shinies; allow 0.08/min. Gacha SHINY_PER_PULL stays unchanged.
export const RATES = Object.freeze({ coins: 168, t1: 2.6, t10: 0.17, got: 0.15, shinyGot: 0.08 });
export const BURST = Object.freeze({ coins: 3000, t1: 80, t10: 6, got: 5, shinyGot: 2 });
export const MARGIN = 2;
// A pull is shiny at 1/100 (js/systems/gacha.js); five times that keeps a lucky streak on a large ticket stash clean.
export const SHINY_PER_PULL = 0.05;
// A pull costs one yellow ticket; a ten-pull costs one purple ticket and gives ten copies.
export const PULLS_PER = Object.freeze({ t1: 1, t10: 10 });
const CURRENCIES = Object.freeze(['coins', 't1', 't10', 'got', 'shinyGot']);
const MAX_GOT = 999;

export function economyMode(env) {
  const v = envStr(env, 'ECONOMY_ENFORCE').toLowerCase();
  return v === 'clamp' || v === 'flag' ? v : 'off';
}
export const shadowOn = env => envStr(env, 'ECONOMY_SHADOW').toLowerCase() !== 'off';

const num = v => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
// Copies of an entry as the game counts them (js/systems/copies.js): an old entry without `got` is one copy.
const gotOf = e => (e && typeof e === 'object' ? (Number.isFinite(e.got) ? Math.min(MAX_GOT, Math.max(0, Math.floor(e.got))) : 1) : 0);
const sumGot = box => (box && typeof box === 'object' && !Array.isArray(box) ? Object.values(box).reduce((a, e) => a + gotOf(e), 0) : 0);

/* The compared values of one save. */
export function snapshot(save) {
  const s = save && typeof save === 'object' ? save : {};
  const t = s.tickets && typeof s.tickets === 'object' ? s.tickets : {};
  const shinyGot = sumGot(s.shiny);
  return { coins: num(s.coins), t1: num(t.t1), t10: num(t.t10), got: sumGot(s.owned) + shinyGot, shinyGot };
}

/* What the server granted: { coins, t1, t10, got, shinyGot } from reward objects ({dust, t1, t10, mon, egg}) and traded copies. */
export function grantTotals(rewards = [], tradedIn = []) {
  const g = { coins: 0, t1: 0, t10: 0, got: 0, shinyGot: 0 };
  for (const r of rewards) {
    if (!r || typeof r !== 'object') continue;
    g.coins += num(r.dust); g.t1 += num(r.t1); g.t10 += num(r.t10);
    // A shiny Pokémon also brings the normal form when it is missing: allow one copy more.
    for (const mon of [r.mon, r.egg, ...(Array.isArray(r.mons) ? r.mons : [])].filter(x => x && typeof x === 'object'))
      { g.got += mon.shiny ? 2 : 1; if (mon.shiny) g.shinyGot++; }
  }
  for (const m of tradedIn) { g.got += m && m.shiny ? 2 : 1; if (m && m.shiny) g.shinyGot++; }
  return g;
}

/* Earn ceiling for `elapsedMs` between two copies, per currency (no grants). */
export function earnCeiling(elapsedMs, rates = RATES, burst = BURST, margin = MARGIN) {
  const min = Math.max(0, elapsedMs) / 60000, out = {};
  for (const c of CURRENCIES) out[c] = Math.ceil((rates[c] * min + burst[c]) * margin);
  return out;
}

/* Compare two snapshots. Returns [{currency, delta, ceiling}] for every value above its ceiling (empty: nothing to flag).
   Tickets and copies are one budget: copies above their own ceiling need tickets that were spent, counted in pulls. */
export function excess(prev, next, ceiling) {
  const out = [], d = {};
  for (const c of CURRENCIES) d[c] = next[c] - prev[c];
  // Pull budget in single pulls: tickets on hand before, plus tickets that may be earned or granted, minus tickets on hand now.
  const pullsFree = Math.max(0, d.got - ceiling.got);
  const budget = (prev.t1 + ceiling.t1) * PULLS_PER.t1 + (prev.t10 + ceiling.t10) * PULLS_PER.t10;
  const left = next.t1 * PULLS_PER.t1 + next.t10 * PULLS_PER.t10;
  const shinyCeiling = ceiling.shinyGot + Math.ceil(Math.max(0, budget - left) * SHINY_PER_PULL);
  if (d.coins > ceiling.coins) out.push({ currency: 'coins', delta: d.coins, ceiling: ceiling.coins });
  if (d.shinyGot > shinyCeiling) out.push({ currency: 'shinyGot', delta: d.shinyGot, ceiling: shinyCeiling });
  if (d.t1 > ceiling.t1) out.push({ currency: 't1', delta: d.t1, ceiling: ceiling.t1 });
  if (d.t10 > ceiling.t10) out.push({ currency: 't10', delta: d.t10, ceiling: ceiling.t10 });
  if (pullsFree > 0 && pullsFree + left > budget) out.push({ currency: 'got', delta: d.got, ceiling: ceiling.got + Math.max(0, budget - left) });
  return out;
}

const addUp = (a, b) => { const o = {}; for (const c of CURRENCIES) o[c] = (a[c] || 0) + (b[c] || 0); return o; };

/* Rewards the server handed this account in (since, until]: claimed gifts, promo codes, event claims, traded-in copies. */
export async function grantsSince(db, account, since, until) {
  const rewards = [], traded = [];
  const parse = s => { try { return JSON.parse(s); } catch { return null; } };
  const rows = async (sql, ...args) => { try { return (await db.prepare(sql).bind(...args).all()).results || []; } catch { return []; } };
  for (const r of await rows('SELECT reward FROM gifts WHERE account_id = ? AND claimed_at > ? AND claimed_at <= ?', account, since, until)) rewards.push(parse(r.reward));
  for (const r of await rows('SELECT p.reward FROM promo_redemptions r JOIN promo_codes p ON p.code = r.code WHERE r.account_id = ? AND r.at > ? AND r.at <= ?', account, since, until)) rewards.push(parse(r.reward));
  // The event table exists only once the event server is in (migration 0010); a missing table reads as no rows.
  // 'region' is the region reward of server/pt-dex.js (event 'pokedex').
  for (const r of await rows("SELECT reward FROM event_claims WHERE account_id = ? AND kind IN ('book','ach','night','prize','prize-claim','region') AND at > ? AND at <= ?", account, since, until)) rewards.push(parse(r.reward));
  // A clean Daily finish hands out its ticket (pt-daily.js DAILY_REWARD); flagged results get nothing.
  for (const r of await rows("SELECT COUNT(*) AS n FROM daily_runs WHERE account_id = ? AND finished_at > ? AND finished_at <= ? AND flags = ''", account, since, until)) rewards.push({ t1: (Number(r.n) || 0) * DAILY_T1 });
  for (const t of await rows("SELECT from_id, give, want FROM trades WHERE status = 'accepted' AND (from_id = ? OR to_id = ?) AND closed_at > ? AND closed_at <= ?", account, account, since, until)) {
    const list = parse(t.from_id === account ? t.want : t.give);
    if (Array.isArray(list)) traded.push(...list);
  }
  return grantTotals(rewards, traded);
}

const ensured = new WeakSet();
async function ensureEconomySchema(db) { if (ensured.has(db)) return; await db.batch(ECONOMY_SCHEMA.map(s => db.prepare(s))); ensured.add(db); }

/* The shadow check for one accepted upload. prev: the stored row it replaced ({save, updated_at}) or null for a first save,
   which becomes the base and is never flagged. Returns the flags written (for tests); never throws. */
export async function economyShadow(db, account, prev, save, rev, now, { env = {}, rates = RATES, burst = BURST } = {}) {
  try {
    if (!shadowOn(env) || !prev || !prev.save) return [];
    let old = null; try { old = JSON.parse(prev.save); } catch { return []; }
    const a = snapshot(old), b = snapshot(save), since = Number(prev.updated_at) || 0, elapsed = Math.max(0, now - since);
    // A different save line (another device's copy chosen in "Two copies", guest progress brought in) is still compared,
    // since `created` comes from the browser; its flags are marked 'line' so the review can tell them apart.
    const reason = Number(old && old.created) === Number(save && save.created) ? 'growth' : 'line';
    let ceiling = earnCeiling(elapsed, rates, burst);
    if (!excess(a, b, ceiling).length) return [];
    ceiling = addUp(ceiling, await grantsSince(db, account, since, now));
    const over = excess(a, b, ceiling);
    if (!over.length) return [];
    await ensureEconomySchema(db);
    await db.batch(over.map(f => db.prepare('INSERT INTO economy_flags(account_id, currency, delta, ceiling, reason, rev, elapsed_s, at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(account, f.currency, f.delta, f.ceiling, reason, rev, Math.round(elapsed / 1000), now)));
    return over.map(f => ({ ...f, reason }));
  } catch { return []; }
}

/* Admin summary: accounts and flags per currency over `days`, and the largest excesses. */
export async function economySummary(db, now = Date.now(), days = 7) {
  try {
    await ensureEconomySchema(db);
    const from = now - days * 86400000;
    const per = (await db.prepare('SELECT currency, COUNT(*) AS n, COUNT(DISTINCT account_id) AS accounts, MAX(delta - ceiling) AS worst FROM economy_flags WHERE at >= ? GROUP BY currency ORDER BY n DESC').bind(from).all()).results || [];
    const total = await db.prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT account_id) AS accounts FROM economy_flags WHERE at >= ?').bind(from).first();
    const top = (await db.prepare('SELECT account_id, currency, delta, ceiling, reason, at FROM economy_flags WHERE at >= ? ORDER BY delta - ceiling DESC LIMIT 10').bind(from).all()).results || [];
    return { days, flags: Number(total && total.n) || 0, accounts: Number(total && total.accounts) || 0, per, top };
  } catch { return { days, flags: 0, accounts: 0, per: [], top: [] }; }
}

/* Stage 3, prepared and NOT wired (ECONOMY_ENFORCE stays off until the owner decides on stage 2 data):
   'clamp' would store the save with each flagged currency cut to the previous value plus its ceiling (copies are not cut:
   they carry per-species history); 'flag' would mark the account suspect (off the boards, play kept); a 409 'economy'
   answer would make the browser adopt the cloud copy. This helper is the clamp, pure, for tests and review. */
export function clampSave(save, prev, flags) {
  const out = JSON.parse(JSON.stringify(save)), p = snapshot(prev);
  for (const f of flags) {
    if (f.currency === 'coins') out.coins = Math.min(out.coins, p.coins + f.ceiling);
    if (f.currency === 't1' || f.currency === 't10') { out.tickets = out.tickets || {}; out.tickets[f.currency] = Math.min(out.tickets[f.currency], p[f.currency] + f.ceiling); }
  }
  return out;
}
