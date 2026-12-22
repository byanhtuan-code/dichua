// Daily reward calendar. It is independent of the C8 Mega economy: rewards are native save values (dust, tickets,
// eggs), plus the approved universal Mega Stone in the account ledger on day 30. It has its own DAILY_CALENDAR_ENABLED switch.
//
// Exactly-once: one free claim per account and UTC day; paid recovery occupies the next counted ordinal.
// The claim row is keyed (account_id, day) and is written in the same
// D1 batch as the save: the save update is a compare-and-swap on (rev, save), and the claim insert carries an SQL json()
// assertion on the row count of that update, so a lost swap aborts the whole batch. A second tab, a reload or a tab
// that still holds the previous save therefore cannot take the day twice.
//
// The calendar itself never installs schema: migrations/0025_daily_calendar.sql is the only definition of the table.
import { json, body, gameContext, playerRow, dbError } from './pt-game.js';
import { archivedLine, archivedReply, MAX_SAVE_BYTES } from './pt-cloud.js';
import { stoneStatement } from './c8-mega-ledger.js';
import { DAILY_CALENDAR_RECOVERY_COST, DAILY_CALENDAR_BLOCK_FREE_CLAIM_AFTER_CLOSING_RECOVERY } from './daily-calendar-config.js';
import { CYCLE_DAYS, calendarReward, isMajorDay, stoneProvenance } from './daily-calendar-rewards.js';

export { CYCLE_DAYS, calendarReward };

// The calendar day is the UTC date, the same boundary the rest of the server uses (pt-game.js dayOf).
export const calendarDay = now => new Date(now).toISOString().slice(0, 10);
const isUtcKey = key => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(key);
const claimDay = row => isUtcKey(row.day) ? row.day : calendarDay(row.at);

// Owner-approved schedule: ordinary days rotate by day number, bonuses on 7/14/21/28/30; all numbers come from
// server/daily-calendar-config.js through daily-calendar-rewards.js. Days 14 and 30 each grant one universal stone through
// the account ledger, independently of the C8 flag, each under its own provenance key.
// A bonus day of the cycle (7, 14, 21, 28 and the last): the crowned cell of the calendar strip.
export const calendarMajor = isMajorDay;

/* The player's calendar: today's key, whether today is taken, cycle progress, the next reward and the last seven UTC
   days for the strip (the client reads the art states from them). */
export async function calendarState(db, account, now) {
  const rows = (await db.prepare('SELECT day, ordinal, cycle, at FROM daily_calendar_claims WHERE account_id = ? ORDER BY ordinal').bind(account).all()).results || [];
  const today = calendarDay(now), total = rows.length;
  // Recovery keys occupy a separate namespace in the existing TEXT primary key. Only ISO days consume the free slot.
  const claimed = new Map(rows.filter(row => isUtcKey(row.day)).map(row => [row.day, row.ordinal]));
  const counted = total % CYCLE_DAYS, start = counted ? rows[total - counted] : null;
  const cycleStart = start ? claimDay(start) : null;
  const elapsed = cycleStart ? Math.floor((Date.parse(today) - Date.parse(cycleStart)) / 86400000) + 1 : 0;
  // Cap recoverable slots, not elapsed time: after day30 a genuinely missed final slot can still be restored.
  const missed = start ? Math.max(0, Math.min(CYCLE_DAYS - counted, elapsed - counted - (claimed.has(today) ? 0 : 1))) : 0;
  const cycleClosedToday = total > 0 && counted === 0 && claimDay(rows[total - 1]) >= today;
  const recent = [];
  for (let back = 6; back >= 0; back--) {
    const day = calendarDay(now - back * 86400000), ordinal = claimed.get(day);
    recent.push({ day, claimed: ordinal !== undefined, major: ordinal !== undefined && calendarMajor(ordinal) });
  }
  return { today, claimedToday: claimed.has(today), total, days: CYCLE_DAYS,
    first: rows[0]?.day || null, recent, todayMajor: calendarMajor(total + 1),
    counted, cycleStart, missed, cost: DAILY_CALENDAR_RECOVERY_COST, cycleClosedToday,
    recovery: { missed, cost: DAILY_CALENDAR_RECOVERY_COST },
    schedule: Array.from({ length: CYCLE_DAYS }, (_, i) => ({ reward: calendarReward(i + 1), major: calendarMajor(i + 1) })),
    next: total % CYCLE_DAYS + 1, cycle: Math.floor(total / CYCLE_DAYS) + 1, reward: calendarReward(total + 1) };
}

const receiptOf = (row, fallbackDay) => {
  const { cost, op, via, requestDay, missed, ...reward } = row?.reward ? JSON.parse(row.reward) : {};
  return { day: row?.day ?? fallbackDay, ordinal: row?.ordinal, cycle: row?.cycle, reward,
    ...(via ? { cost, op, via, requestDay, missed } : {}) };
};

/* Claim today's reward once. `created`/`rev` come from the client's cloud save and are used only to bind the batch to
   the line the player is looking at; the amount and the day are decided here. */
export async function claimDailyCalendar(db, account, input, now) {
  const { created, rev, action = 'claim' } = input;
  if (!['claim', 'restore'].includes(action)) return { status: 400, error: 'bad-action' };
  const restoring = action === 'restore';
  if (restoring && (typeof input.op !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.op) ||
      !Number.isSafeInteger(input.ordinal) || input.ordinal < 1 || !Number.isSafeInteger(input.cycle) || input.cycle < 1 ||
      !Number.isSafeInteger(input.missed) || input.missed < 1 || typeof input.day !== 'string' ||
      !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(input.day))) return { status: 400, error: 'bad-restore' };
  if (!Number.isSafeInteger(created) || !Number.isSafeInteger(rev) || rev < 1) return { status: 400, error: 'bad-save' };
  const current = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
  if (!current) return { status: 409, error: 'conflict' };
  const save = JSON.parse(current.save);
  if (save.created !== created) return { status: 409, error: 'save-line' };
  const today = calendarDay(now);
  // A repeat is answered from the recorded claim, whatever revision the tab still holds: reload and old tabs are safe.
  const taken = async () => {
    const row = restoring
      ? await db.prepare("SELECT * FROM daily_calendar_claims WHERE account_id = ? AND json_extract(reward, '$.op') = ?").bind(account, input.op).first()
      : await db.prepare('SELECT * FROM daily_calendar_claims WHERE account_id = ? AND day = ?').bind(account, today).first();
    if (!row) return null;
    if (restoring) {
      const stored = JSON.parse(row.reward);
      if (row.save_created !== created || row.ordinal !== input.ordinal || row.cycle !== input.cycle ||
          stored.via !== 'restore' || stored.requestDay !== input.day || stored.missed !== input.missed)
        return { status: 409, error: 'restore-intent' };
    }
    const line = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
    if (!line) return { status: 409, error: 'conflict' };
    return { status: 200, ok: true, repeat: true, save: JSON.parse(line.save), rev: line.rev,
      receipt: receiptOf(row, today), state: await calendarState(db, account, now) };
  };
  const repeat = await taken();
  if (repeat) return repeat;
  if (current.rev !== rev) return { status: 409, error: 'conflict' };

  const state = await calendarState(db, account, now), reward = state.reward;
  const ordinal = state.total + 1, cycle = state.cycle;
  if (restoring && (input.day !== today || input.ordinal !== ordinal || input.cycle !== cycle ||
      input.missed !== state.missed || state.missed < 1)) return { status: 409, error: 'restore-locked', state };
  if (!restoring && DAILY_CALENDAR_BLOCK_FREE_CLAIM_AFTER_CLOSING_RECOVERY && state.cycleClosedToday) return { status: 409, error: 'cycle-closed', state };
  // A corrupt economy field fails closed: the claim is refused and the save is never written.
  if (!Number.isSafeInteger(save.coins) || save.coins < 0) return { status: 409, error: 'invalid-economy' };
  if (restoring && save.coins < DAILY_CALENDAR_RECOVERY_COST) return { status: 409, error: 'insufficient-dust' };
  if (restoring) save.coins -= DAILY_CALENDAR_RECOVERY_COST;
  save.coins += reward.dust || 0;
  save.tickets ||= { t1: 0, t10: 0 };
  if (typeof save.tickets !== 'object' || Array.isArray(save.tickets)) return { status: 409, error: 'invalid-economy' };
  save.tickets.t1 = (save.tickets.t1 || 0) + (reward.t1 || 0);
  save.tickets.t10 = (save.tickets.t10 || 0) + (reward.t10 || 0);
  if (reward.egg) {
    // A gift egg joins the queue that advance() drains into a free slot; a full incubator never loses it.
    save.eggs ||= { slots: [], hatched: [], distance: 0 };
    if (typeof save.eggs !== 'object' || Array.isArray(save.eggs)) return { status: 409, error: 'invalid-economy' };
    if (!Array.isArray(save.eggs.waiting)) save.eggs.waiting = [];
    save.eggs.waiting.push({ tier: reward.egg, steps: 0 });
  }
  save.updated = now;
  const encoded = JSON.stringify(save);
  if (!Number.isSafeInteger(save.coins) || Object.values(save.tickets).some(n => !Number.isSafeInteger(n) || n < 0))
    return { status: 409, error: 'invalid-economy' };
  if (new TextEncoder().encode(encoded).length > MAX_SAVE_BYTES) return { status: 413, error: 'too-large' };

  const key = restoring ? `restore:${cycle}:${ordinal}` : today;
  const storedReward = restoring ? { ...reward, cost: DAILY_CALENDAR_RECOVERY_COST, op: input.op,
    via: 'restore', requestDay: today, missed: state.missed } : reward;
  const receipt = receiptOf({ day: key, ordinal, cycle, reward: JSON.stringify(storedReward) }, today);
  const statements = [
    db.prepare(`UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND save = ?
      AND NOT EXISTS (SELECT 1 FROM players WHERE account_id = ? AND banned <> 0)
      AND (SELECT COUNT(*) FROM daily_calendar_claims WHERE account_id = ?) = ?
      AND (? = 0 OR (SELECT MIN(30 - COUNT(*), CAST(julianday(?) - julianday(MIN(CASE WHEN day GLOB '????-??-??'
        THEN day ELSE date(at / 1000, 'unixepoch') END)) AS INTEGER) + 1
        - COUNT(*) - CASE WHEN EXISTS (SELECT 1 FROM daily_calendar_claims WHERE account_id = ? AND day = ?) THEN 0 ELSE 1 END)
        FROM daily_calendar_claims WHERE account_id = ? AND cycle = ?) = ?)`)
      .bind(encoded, now, account, rev, current.save, account, account, state.total,
        restoring ? 1 : 0, today, account, today, account, cycle, state.missed),
    // json() is an SQL assertion: a lost compare-and-swap aborts the batch, claim row included. A concurrent claim of
    // the same day trips the primary key instead and is answered below as a repeat.
    db.prepare(`INSERT INTO daily_calendar_claims(account_id, day, ordinal, cycle, reward, save_created, rev_after, at)
      VALUES(?, ?, ?, ?, json(CASE WHEN changes() = 1 THEN ? ELSE 'daily-calendar-cas-conflict' END), ?, ?, ?)`)
      .bind(account, key, ordinal, cycle, JSON.stringify(storedReward), created, rev + 1, now)
  ];
  // Append after the claim CAS assertion: either save, day and stone commit together, or none does.
  if (reward.stone) statements.push(stoneStatement(db, account, stoneProvenance(ordinal, cycle), now));
  try { await db.batch(statements); }
  catch (e) {
    const won = await taken();
    if (won) return won;
    if (/malformed JSON|UNIQUE constraint|PRIMARY KEY/i.test(String(e && e.message))) return { status: 409, error: 'conflict' };
    throw e;
  }
  return { status: 200, ok: true, repeat: false, save, rev: rev + 1, receipt,
    state: await calendarState(db, account, now) };
}

export async function handleDailyCalendar(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (!['GET', 'POST'].includes(request.method)) return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg);
    if (c.error) return c.error;
    if (!c.account) return json(401, { error: 'signed-out' });
    if ((await playerRow(c.db, c.account))?.banned) return json(403, { error: 'locked' });
    const b = request.method === 'POST' ? await body(request) : {};
    if (!b) return json(400, { error: 'bad-body' });
    const archived = await archivedLine(c.db, c.account, b.created);
    if (archived) return json(409, archivedReply(archived));
    if (request.method === 'GET') return json(200, { ok: true, ...await calendarState(c.db, c.account, now) });
    const result = await claimDailyCalendar(c.db, c.account, b, now);
    return json(result.status, result);
  } catch (e) {
    // The switch may be on before the owner applies the migration: say so instead of installing the table at runtime.
    if (/no such table/i.test(String(e && e.message))) return json(503, { error: 'daily-calendar-not-installed' });
    return dbError(e);
  }
}
