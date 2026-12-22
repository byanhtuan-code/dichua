/* Server-written "Moments" (v1 scope): the four events the server itself can prove without trusting a client.
   1. region_top  — the weekly number one of a region table changed;
   2. daily_top   — the number one of today's Daily table changed;
   3. region_first — the first account ever to complete a region (the Arceus Court claim);
   4. region_frame — another account completed a region and received its frame.
   Shiny and legendary pulls from gacha are computed on the client, so v1 deliberately does not publish them: a card
   that cannot be verified server-side would be a claim, not an event. No player-submitted moment exists either.

   The scan reads tables the game already owns (best_runs through server/public-ranking.js, daily_runs, event_claims)
   and returns plain values; the Durable Object decides when to write them. It never writes here, so a failed scan
   cannot leave a half-published card. A cold object re-seeds its leader map silently, so a restart cannot flood the
   channel with old number ones; a new week or a new day is a new key and produces the first leader as a card. */

import { CHAT } from './chat-config.js';
import { publicBoard, linkedOut } from './public-ranking.js';

export function isoWeek(ms) {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7;
  const thu = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const firstThu = new Date(Date.UTC(thu.getUTCFullYear(), 0, 4));
  const fday = (firstThu.getUTCDay() + 6) % 7;
  firstThu.setUTCDate(firstThu.getUTCDate() - fday + 3);
  const week = 1 + Math.round((thu - firstThu) / (7 * 86400000));
  return `${thu.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export const utcDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);

const sameLeader = (a, b) => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.empty || b.empty) return !!a.empty && !!b.empty;
  return a.account === b.account && a.run === b.run;
};

export function monthOf(ms = Date.now()) { return utcDay(ms).slice(0, 7); }

/* Today's Daily leader, if the day has a ranked run. */
async function dailyLeader(db, day) {
  try {
    const row = await db.prepare(`SELECT d.account_id AS account, d.time_s AS time, d.kills AS kills, d.finished_at AS finished, p.nick AS nick
      FROM daily_runs d JOIN players p ON p.account_id = d.account_id
      WHERE d.day = ? AND d.flags = '' AND d.finished_at IS NOT NULL AND p.banned = 0 AND ${linkedOut('d.account_id')}
      ORDER BY d.time_s DESC, d.kills DESC, d.finished_at ASC LIMIT 1`).bind(day).first();
    return row ? { account: row.account, nick: row.nick, time: Number(row.time) || 0, kills: Number(row.kills) || 0, finished: Number(row.finished) || 0 } : null;
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return null;
    throw e;
  }
}

/* Region claims newer than `since`, with the public nick; archived lines and banned players are left out. */
async function newClaims(db, since, until) {
  try {
    const rows = (await db.prepare(`SELECT c.key AS region, c.account_id AS account, c.at AS at, p.nick AS nick
      FROM event_claims c JOIN players p ON p.account_id = c.account_id
      WHERE c.event = 'pokedex' AND c.kind = 'region' AND c.at > ? AND c.at <= ? AND p.banned = 0 AND ${linkedOut('c.account_id')}
      ORDER BY c.at ASC LIMIT 50`).bind(since, until).all()).results || [];
    return rows;
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return [];
    throw e;
  }
}

async function firstClaim(db, region, at) {
  try {
    const row = await db.prepare(`SELECT COUNT(*) AS n FROM event_claims WHERE event = 'pokedex' AND kind = 'region' AND key = ? AND at < ?`)
      .bind(region, at).first();
    return (Number(row && row.n) || 0) === 0;
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return false;
    throw e;
  }
}

/* state: { boot, leaders: {key: leader}, lastClaimAt, momentCount }. Returns fresh moments and the next state; the
   caller persists it after the writes succeed. */
export async function collectMoments(db, state = {}, now = Date.now()) {
  const out = [];
  const leaders = { ...(state.leaders || {}) };
  const next = { boot: state.boot === true, leaders, lastClaimAt: Number(state.lastClaimAt) || 0 };
  if (!db) return { moments: out, state: next };

  const week = isoWeek(now), day = utcDay(now);
  for (const region of CHAT.momentRegions) {
    let lead = null;
    try {
      const rows = await publicBoard(db, week, region, 0, 1);
      const r = rows && rows[0];
      if (r) lead = { account: r.account_id, nick: r.nick, time: Number(r.time_s) || 0, kills: Number(r.kills) || 0, run: r.run_id };
    } catch (e) {
      if (!/no such table/i.test(String(e && e.message))) throw e;
    }
    const key = 'region:' + week + ':' + region;
    const prev = leaders[key] || null;
    if (!next.boot) leaders[key] = lead || { empty: true };
    else if (!sameLeader(prev, lead)) {
      leaders[key] = lead || { empty: true };
      if (lead) out.push({
        kind: 'region_top', momentKey: `region_top:${week}:${region}:${lead.account}:${lead.run}`,
        accountId: lead.account, nick: lead.nick, at: now,
        payload: { kind: 'region_top', region, week, nick: lead.nick, time: lead.time, kills: lead.kills }
      });
    }
  }

  let daily = null;
  try { daily = await dailyLeader(db, day); } catch (e) { if (!/no such table/i.test(String(e && e.message))) throw e; }
  const dailyKey = 'daily:' + day;
  const prevDaily = leaders[dailyKey] || null;
  if (!next.boot) leaders[dailyKey] = daily || { empty: true };
  else if (!sameLeader(prevDaily, daily)) {
    leaders[dailyKey] = daily || { empty: true };
    if (daily) out.push({
      kind: 'daily_top', momentKey: `daily_top:${day}:${daily.account}:${daily.finished}`,
      accountId: daily.account, nick: daily.nick, at: now,
      payload: { kind: 'daily_top', day, nick: daily.nick, time: daily.time, kills: daily.kills }
    });
  }

  if (!next.boot) {
    next.lastClaimAt = now;
  } else {
    const since = next.lastClaimAt || now - 86400000;
    const rows = await newClaims(db, since, now);
    for (const row of rows) {
      const first = await firstClaim(db, row.region, row.at);
      out.push({
        kind: first ? 'region_first' : 'region_frame',
        momentKey: first ? `region_first:${row.region}` : `region_frame:${row.region}:${row.account}:${row.at}`,
        accountId: row.account, nick: row.nick, at: Number(row.at) || now,
        payload: { kind: first ? 'region_first' : 'region_frame', region: row.region, nick: row.nick }
      });
      next.lastClaimAt = Math.max(next.lastClaimAt, Number(row.at) || now);
    }
    if (!rows.length) next.lastClaimAt = Math.max(next.lastClaimAt, now);
  }

  next.boot = true;
  // A scan may produce more cards than the channel should receive at once; the oldest events wait for the next run,
  // except the claim cursor, which has already moved. The cap is a channel noise bound, not a data rule.
  return { moments: out.slice(0, CHAT.momentPerScan), state: next };
}
