// T036 Endless mode (ops/specs/SPEC-ENDLESS-145-20261117.md, owner «ок» 24.11) with scoring v2
// (ops/specs/SPEC-ENDLESS-SCORING-V2-T036-DRAFT-20261125.md, owner «все три да» 25.11): a separate solo attempt of timed
// waves and its own best-wave board, ordered by completed waves, then the shorter clear time.
// The model: open -> heartbeats -> ONE end summary.
// - open: the server stamps opened_at; one live attempt per account; a new open abandons the live one (never ranked).
// - beat: stored once per client seq with the server receive time; gaps, pace and pause increments are computed at the end
//   from the whole set sorted by receive time (order-independent); beats never touch the board.
// - end: one summary of every wave, validated as a whole against the server timeline and written once by attempt id; the
//   board changes only through that write (better-only). An exact repeat answers the stored result; a different summary
//   answers 'conflict' and changes nothing.
// Honest play over a flaky network ends ranked or unranked, never suspect; only an implausible wave is suspect (stored,
// never published, the player is not told). A modified client playing at honest pace stays an accepted limit.
// Reward-enabled opens pin the rules; only their validated end can credit the account wallet.
// Flag ENDLESS_145_ENABLED, default OFF (absent = OFF): every route answers 503 'disabled' before any database access.
import { json, soft, body as readBody, gameContext, playerRow, cloudSave, dbError, MAX_DEX } from './pt-game.js';
import { killCeiling, levelCeiling } from './plausible.js';
import { ENDLESS_CONFIG, endlessEnabled, endlessRewardsEnabled } from './endless-config.js';
import { endlessInstalled, endlessAccountDeleteStatements, endlessAccountDelete } from './endless-account.js';
import { prepareEndlessReward, rewardReceipt } from './endless-rewards.js';

export { endlessEnabled, endlessInstalled, endlessAccountDeleteStatements, endlessAccountDelete };

const SESSION = /^[A-Za-z0-9_-]{1,64}$/, OPEN_ID = /^[A-Za-z0-9_-]{10,40}$/, ATTEMPT_ID = /^[0-9a-f]{32}$/;
const OPS = Object.freeze({
  open: ['sessionId', 'openId', 'partner'],
  beat: ['sessionId', 'attemptId', 'seq', 'wave', 'pausedTotalMs'],
  end: ['sessionId', 'attemptId', 'outcome', 'waves', 'pausedTotalMs', 'time_s']
});
const randomHex = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };
const int = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const hex = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(x => x.toString(16).padStart(2, '0')).join('');

const liveRow = (db, account) => db.prepare("SELECT * FROM endless_attempts WHERE account_id = ? AND state = 'open'").bind(account).first();
const openRow = (db, account, openId) => db.prepare('SELECT * FROM endless_attempts WHERE account_id = ? AND open_id = ?').bind(account, openId).first();
/* An open attempt past maxRunMs, or with nothing heard for longer than submitGraceMs, is over: expired, unranked. */
const timedOut = (row, now, rules) => row.state === 'open' && (now - row.opened_at > rules.maxRunMs || now - row.last_seen_at > rules.submitGraceMs);
const expire = (db, row, now) => db.prepare("UPDATE endless_attempts SET state = 'expired', ended_at = ?, ranked = 0 WHERE attempt_id = ? AND state = 'open'").bind(now, row.attempt_id).run();

/* The attempt a beat or end names: this account's and this session's (a summary resent from the next page load carries the
   session it was made in); a timed-out open attempt is expired first. */
async function attemptOf(db, account, b, now, rules) {
  if (!ATTEMPT_ID.test(b.attemptId)) return { error: json(400, { error: 'bad-body' }) };
  const row = await db.prepare('SELECT * FROM endless_attempts WHERE attempt_id = ? AND account_id = ?').bind(b.attemptId, account).first();
  if (!row) return { error: soft('no-attempt') };
  if (row.session_id !== b.sessionId) return { error: soft('session') };
  if (timedOut(row, now, rules)) {
    const expired = await expire(db, row, now);
    if (row.reward_version && !expired.meta.changes) {
      // A settlement may have won while this late resend was expiring the open row.
      const winner = await db.prepare('SELECT * FROM endless_attempts WHERE attempt_id = ? AND account_id = ?').bind(row.attempt_id, account).first();
      return winner ? { row: winner } : { error: soft('no-attempt') };
    }
    return { row: { ...row, state: 'expired', ranked: 0 } };
  }
  return { row };
}

async function open(db, account, b, now, rules, rewards) {
  if (!OPEN_ID.test(b.openId) || !int(b.partner, 1, MAX_DEX)) return json(400, { error: 'bad-body' });
  const answer = (row, repeat) => json(200, { ok: true, attemptId: row.attempt_id, openedAt: row.opened_at, partner: row.partner_dex,
    waveMs: rules.waveMs, hbMs: rules.hbMs, repeat, ...(row.reward_version >= 1 && rewards ? { rewards: true } : {}) });
  // A retried open (lost answer) returns the same live attempt instead of abandoning it.
  const same = await openRow(db, account, b.openId);
  if (same) return same.state === 'open' && same.session_id === b.sessionId && !timedOut(same, now, rules) ? answer(same, true) : soft('open-used');
  // Free with an owned partner (spec Q5): the partner must be in the account's cloud save.
  const save = await cloudSave(db, account);
  if (!save || !save.owned || typeof save.owned !== 'object' || !save.owned[b.partner]) return soft('partner');
  const id = randomHex();
  try {
    await db.batch([
      // A new attempt ends the live one as abandoned (never ranked; expired when it had timed out).
      db.prepare(`UPDATE endless_attempts SET state = CASE WHEN ? - opened_at > ? OR ? - last_seen_at > ? THEN 'expired' ELSE 'abandoned' END,
        ended_at = ?, ranked = 0 WHERE account_id = ? AND state = 'open'`).bind(now, rules.maxRunMs, now, rules.submitGraceMs, now, account),
      db.prepare(`INSERT INTO endless_attempts(attempt_id, account_id, session_id, open_id, partner_dex, state, opened_at, last_seen_at, config_version${rewards ? ', reward_version' : ''})
        VALUES(?, ?, ?, ?, ?, 'open', ?, ?, ?${rewards ? ', 2' : ''})`).bind(id, account, b.sessionId, b.openId, b.partner, now, now, rules.configVersion)
    ]);
  } catch (e) {
    // A racing open won one of the unique indexes, so this batch rolled back whole: answer the winner when it is this open.
    const won = await openRow(db, account, b.openId);
    if (won && won.state === 'open' && won.session_id === b.sessionId) return answer(won, true);
    if (won) return soft('open-used');
    if (await liveRow(db, account)) return soft('busy');
    throw e;
  }
  return answer(await db.prepare('SELECT * FROM endless_attempts WHERE attempt_id = ?').bind(id).first(), false);
}

/* Heartbeat: stored once per client seq (the first receipt wins) with the server receive time, and counted (beat_count, the
   finalize's compare-and-set version). Nothing is judged here: the end summary is validated against the whole set, sorted by
   receive time, so the order beats arrive or commit in cannot change the outcome. Beats never touch the board. */
async function beat(db, account, b, now, rules) {
  const maxBeats = Math.ceil(rules.maxRunMs / rules.hbMs) * 2;
  if (!int(b.seq, 1, maxBeats) || !int(b.wave, 0, rules.maxWave) || !int(b.pausedTotalMs, 0, rules.maxRunMs)) return json(400, { error: 'bad-body' });
  const a = await attemptOf(db, account, b, now, rules); if (a.error) return a.error;
  if (a.row.state !== 'open') return soft('ended');
  const res = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO endless_beats(attempt_id, seq, account_id, at, wave, paused)
      SELECT attempt_id, ?, account_id, ?, ?, ? FROM endless_attempts WHERE attempt_id = ? AND account_id = ? AND state = 'open'`)
      .bind(b.seq, now, b.wave, b.pausedTotalMs, a.row.attempt_id, account),
    db.prepare(`UPDATE endless_attempts SET last_seen_at = MAX(last_seen_at, ?),
        beat_count = (SELECT COUNT(*) FROM endless_beats WHERE attempt_id = ?) WHERE attempt_id = ? AND state = 'open'`)
      .bind(now, a.row.attempt_id, a.row.attempt_id)
  ]);
  if (!(res[1] && res[1].meta && res[1].meta.changes)) return soft('ended');
  return json(200, { ok: true });
}

/* The server timeline from the stored beats (scoring v2.1: a ranked attempt has no pause at all): the receive points (the
   open first) sorted by receive time.
   - any pause reported by a beat: not ranked (pausing is allowed, the attempt goes on, unranked);
   - gaps between consecutive receive times: the longest and the total of the parts over hbMs;
   - pace: at every beat the waves claimed need that much time since the open.
   Returns { ok, lastAt, hbWave }. The order beats were committed in cannot change it. */
function timelineOf(row, beats, rules) {
  const times = [row.opened_at, ...beats.map(p => p.at)].sort((x, y) => x - y);
  let ok = true, maxGap = 0, gapTotal = 0;
  for (let k = 1; k < times.length; k++) {
    const g = times[k] - times[k - 1];
    maxGap = Math.max(maxGap, g); gapTotal += Math.max(0, g - rules.hbMs);
  }
  if (maxGap > rules.maxGapMs || gapTotal > rules.maxGapTotalMs) ok = false;
  for (const p of beats) if (p.paused > 0 || p.wave * rules.waveMs > p.at - row.opened_at + rules.skewMs) ok = false;
  return { ok, lastAt: times[times.length - 1], hbWave: Math.max(0, ...beats.map(p => p.wave)) };
}

/* The summary's waves: [{n, activeMs, kills, level}], n = 1, 2, ... in order. Returns null when the shape is wrong (400). */
function wavesOf(list, rules) {
  if (!Array.isArray(list) || list.length > rules.maxWave) return null;
  const out = [];
  for (const [i, w] of list.entries()) {
    if (!w || typeof w !== 'object' || Object.keys(w).some(k => !['n', 'activeMs', 'kills', 'level'].includes(k))) return null;
    if (w.n !== i + 1 || !int(w.activeMs, 0, rules.maxRunMs) || !int(w.kills, 0, 10_000_000) || !int(w.level, 1, 10_000)) return null;
    out.push({ n: w.n, activeMs: w.activeMs, kills: w.kills, level: w.level });
  }
  return out;
}

/* Plausibility per wave (the ordinary board's ceilings): active time strictly increasing, one wave of play at least between
   waves, kills and level under the ceilings for that time. A failure makes the attempt suspect. */
function plausibleWaves(waves, rules) {
  let prev = 0;
  for (const w of waves) {
    if (w.activeMs <= prev || w.activeMs - prev < rules.waveMs - rules.skewMs) return false;
    if (w.kills > killCeiling(w.activeMs / 1000) || w.level > levelCeiling(w.kills)) return false;
    prev = w.activeMs;
  }
  return true;
}

/* The summary against the server timeline. The server decides by time alone (nothing the client says about where the summary
   comes from is trusted): a summary arriving within maxGapMs of the last beat is a live end, the game ran until its arrival
   (ref = now, and that last gap is within bounds by construction); one arriving later (a crash, a closed tab, the next page
   load, or a page that was offline) can still be ranked within submitGraceMs, bounded to one heartbeat after the last beat,
   so time the server did not hear cannot be claimed. Any pause, or a summary that does not fit, leaves the attempt unranked. */
function fitsTimeline(row, beats, s, now, rules) {
  const t = timelineOf(row, beats, rules);
  const ref = now - t.lastAt <= rules.maxGapMs ? now : Math.min(now, t.lastAt + rules.hbMs), since = Math.max(0, ref - t.lastAt);
  const last = s.waves.length ? s.waves[s.waves.length - 1].activeMs : 0;
  return { ref, ok: t.ok && s.waves.length > 0 && s.pausedTotalMs === 0 &&
    last <= ref - row.opened_at + rules.skewMs &&
    s.waves.length >= t.hbWave && s.waves.length <= t.hbWave + Math.ceil(since / rules.waveMs) + 1 };
}

/* Waves the server saw proven (T115 v2): per received beat, the cleared waves it reports capped by the waves that fit the
   server time since the open. Used only at the finalize; the outcome is stored (reward_version 3 = nothing proven). */
const provenOf = (row, beats, rules) => Math.max(0, ...beats.map(p => Math.min(p.wave, Math.floor((p.at - row.opened_at + rules.skewMs) / rules.waveMs))));
const endReply = async (db, account, row, repeat) => {
  const listed = row.ranked === 1 && row.suspect === 0 && row.waves > 0;
  const place = listed ? await rankOf(db, account) : null;
  return json(200, { ok: true, state: row.state, waves: row.waves, clearMs: row.clear_ms, ranked: row.ranked === 1 && row.suspect === 0,
    listed: !!place && place.attemptId === row.attempt_id, rank: place && place.attemptId === row.attempt_id ? place.rank : null, best: place ? place.rank : null, repeat, ...(row.reward_day ? { receipt: rewardReceipt(row) } : {}) });
};

/* The one end summary of an attempt (death or confirmed Quit; also sent at pagehide and resent from the next page load within
   submitGraceMs of the last beat). Validated as a whole, written once by attempt id, the board changed only by that write. */
async function end(db, account, b, now, rules, rewards) {
  if (b.outcome !== 'lost' && b.outcome !== 'quit') return json(400, { error: 'bad-body' });
  const waves = wavesOf(b.waves, rules);
  if (!waves || !int(b.pausedTotalMs, 0, rules.maxRunMs) || !int(b.time_s, 0, 10_000_000)) return json(400, { error: 'bad-body' });
  const summary = { outcome: b.outcome, waves, pausedTotalMs: b.pausedTotalMs, time_s: b.time_s };
  const text = JSON.stringify(summary), hash = await hex(text);
  const a = await attemptOf(db, account, b, now, rules); if (a.error) return a.error;
  let row = a.row;
  const suspect = plausibleWaves(waves, rules) ? 0 : 1;
  // Finalize as a compare-and-set on beat_count: a beat stored between this read and the write makes the write miss; the row
  // and the beats are then read again and the summary validated again with that beat (a few rounds at most).
  for (let round = 0; round < 4; round++) {
    if (row.state !== 'open') {
      if (row.summary_hash == null) return soft('ended');
      return row.summary_hash === hash ? endReply(db, account, row, true) : soft('conflict');
    }
    const beats = (await db.prepare('SELECT seq, at, wave, paused FROM endless_beats WHERE attempt_id = ?').bind(row.attempt_id).all()).results || [];
    if (beats.length !== row.beat_count) { row = await db.prepare('SELECT * FROM endless_attempts WHERE attempt_id = ?').bind(row.attempt_id).first(); continue; }
    const fit = fitsTimeline(row, beats, summary, now, rules);
    const ranked = fit.ok ? 1 : 0;
    const endedAt = fit.ref;
    const n = waves.length, last = n ? waves[n - 1] : { kills: 0, level: 1 };
    // Clear time = server end - server open (a ranked attempt has no pause), never below n waves.
    const clear = Math.max(n * rules.waveMs, endedAt - row.opened_at);
    // One batch: the single conditional finalize, then the better-only board upsert, which runs only when that finalize
    // changed the row (chained on its hash and end time) and the result is ranked and clean.
    // Reward version 1 (pinned at open) pays a ranked, clean attempt; version 2 (T115) pays any attempt that is not suspect,
    // but only the waves the server's beats prove, so a client cannot claim waves it was not heard playing.
    // A version-2 attempt with waves claimed but none proven is stored as version 3, so its receipt never depends on config.
    const proven = row.reward_version === 2 ? provenOf(row, beats, rules) : 0;
    const paidWaves = suspect ? 0 : row.reward_version === 1 ? (ranked ? n : 0) : Math.min(n, proven);
    const reward = rewards && (row.reward_version === 1 || row.reward_version === 2)
      ? await prepareEndlessReward(db, account, row.attempt_id, paidWaves, now) : null;
    if (reward && row.reward_version === 2 && !suspect && n && !proven) reward.values.push(3);
    const res = await db.batch([
      db.prepare(`UPDATE endless_attempts SET state = ?, ended_at = ?, summary_hash = ?, summary = ?, waves = ?, clear_ms = ?, kills = ?, level = ?,
          ranked = ?, suspect = ?${reward ? ', reward_day = ?, reward_dust = ?, reward_t1 = ?, reward_error = ?' + (reward.values.length > 4 ? ', reward_version = ?' : '') : ''}
          WHERE attempt_id = ? AND account_id = ? AND state = 'open' AND beat_count = ?${reward?.guard || ''}`)
        .bind(b.outcome, endedAt, hash, text, n, clear, last.kills, last.level, ranked, suspect, ...(reward?.values || []),
          row.attempt_id, account, row.beat_count, ...(reward?.args || [])),
      ...(reward?.credit ? [reward.credit, reward.reserve] : []),
      db.prepare(`INSERT INTO endless_best(account_id, attempt_id, partner_dex, neg_waves, clear_ms, last_wave_at)
        SELECT account_id, attempt_id, partner_dex, -waves, clear_ms, ended_at FROM endless_attempts
        WHERE attempt_id = ? AND summary_hash = ? AND ended_at = ? AND ranked = 1 AND suspect = 0 AND waves > 0
        ON CONFLICT(account_id) DO UPDATE SET attempt_id = excluded.attempt_id, partner_dex = excluded.partner_dex, neg_waves = excluded.neg_waves,
          clear_ms = excluded.clear_ms, last_wave_at = excluded.last_wave_at
        WHERE (excluded.neg_waves, excluded.clear_ms, excluded.last_wave_at, excluded.attempt_id)
          < (endless_best.neg_waves, endless_best.clear_ms, endless_best.last_wave_at, endless_best.attempt_id)`)
        .bind(row.attempt_id, hash, endedAt)
    ]);
    const wrote = !!(res[0] && res[0].meta && res[0].meta.changes);
    row = await db.prepare('SELECT * FROM endless_attempts WHERE attempt_id = ?').bind(row.attempt_id).first();
    if (wrote) return endReply(db, account, row, false);
  }
  // The compare-and-set kept missing (beats still arriving): a retryable answer; the client keeps the summary and sends it again.
  return json(503, { error: 'busy' });
}

/* The board: endless_best holds each account's best ranked, clean attempt. Order: completed waves (more first), clear time
   (shorter first), the earlier result, then the attempt id (stable); neg_waves makes that one ascending index
   (endless_best_order). Banned players are skipped through the players primary key. CROSS JOIN keeps endless_best as the
   outer loop, so the board reads the index in order and stops at the limit. */
export const ENDLESS_BOARD_SQL = `SELECT b.account_id, b.attempt_id, b.partner_dex, -b.neg_waves AS waves, b.clear_ms, p.nick, p.avatar_dex, p.avatar_shiny, p.frame
  FROM endless_best b CROSS JOIN players p ON p.account_id = b.account_id WHERE p.banned = 0
  ORDER BY b.neg_waves, b.clear_ms, b.last_wave_at, b.attempt_id LIMIT ?`;
export const ENDLESS_ME_SQL = `SELECT b.*, -b.neg_waves AS waves FROM endless_best b CROSS JOIN players p ON p.account_id = b.account_id
  WHERE b.account_id = ? AND p.banned = 0`;
/* Rows ahead of a board row: an index range over endless_best_order up to that row. */
export const ENDLESS_AHEAD_SQL = `SELECT COUNT(*) AS n FROM endless_best b CROSS JOIN players p ON p.account_id = b.account_id
  WHERE (b.neg_waves, b.clear_ms, b.last_wave_at, b.attempt_id) < (?, ?, ?, ?) AND p.banned = 0`;

async function rankOf(db, account) {
  const me = await db.prepare(ENDLESS_ME_SQL).bind(account).first();
  if (!me) return null;
  const ahead = await db.prepare(ENDLESS_AHEAD_SQL).bind(me.neg_waves, me.clear_ms, me.last_wave_at, me.attempt_id).first();
  return { rank: (Number(ahead && ahead.n) || 0) + 1, waves: me.waves, clearMs: me.clear_ms, partner: me.partner_dex, attemptId: me.attempt_id };
}

async function board(db, account, rules) {
  const rows = (await db.prepare(ENDLESS_BOARD_SQL).bind(rules.boardSize).all()).results || [];
  const me = account ? await rankOf(db, account) : null;
  return json(200, { ok: true, signedIn: !!account,
    rows: rows.map((r, i) => ({ rank: i + 1, nick: r.nick, avatarDex: r.avatar_dex || 0, avatarShiny: !!r.avatar_shiny, frame: r.frame || '',
      partner: r.partner_dex, waves: r.waves, clearMs: r.clear_ms })),
    me: me ? { rank: me.rank, waves: me.waves, clearMs: me.clearMs, partner: me.partner } : null });
}

/* POST /api/endless/{open|beat|end}; GET /api/endless/board. */
export async function handleEndless(request, env, { now = Date.now(), cfg: given = null, rules = ENDLESS_CONFIG } = {}) {
  if (!endlessEnabled(env)) return json(503, { error: 'disabled' });
  try {
    const op = new URL(request.url).pathname.replace(/^\/api\/endless\/?/, '').replace(/\/$/, '');
    if (op === 'board') {
      if (request.method !== 'GET') return json(405, { error: 'method' });
      const c = await gameContext(request, env, now, given); if (c.error) return c.error;
      if (!await endlessInstalled(c.db)) return json(503, { error: 'not-installed' });
      return await board(c.db, c.account, rules);
    }
    if (request.method !== 'POST') return json(405, { error: 'method' });
    if (!Object.hasOwn(OPS, op)) return json(404, { error: 'op' });
    const c = await gameContext(request, env, now, given); if (c.error) return c.error;
    const { db, account } = c;
    if (!account) return json(401, { error: 'signed-out' });
    if (!await endlessInstalled(db)) return json(503, { error: 'not-installed' });
    const p = await playerRow(db, account);
    if (!p) return json(409, { error: 'no-nick' });
    const b = await readBody(request, rules.maxSummaryBytes);
    if (!b || Object.keys(b).some(k => !OPS[op].includes(k)) || typeof b.sessionId !== 'string' || !SESSION.test(b.sessionId)) return json(400, { error: 'bad-body' });
    if (op === 'open') return await open(db, account, b, now, rules, endlessRewardsEnabled(env));
    if (op === 'beat') return await beat(db, account, b, now, rules);
    return await end(db, account, b, now, rules, endlessRewardsEnabled(env));
  } catch (e) { return dbError(e); }
}
