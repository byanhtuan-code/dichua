// Thirty claimed days per cycle, without streak resets. Recovery consumes dust atomically.
import { json, body, gameContext, playerRow, dbError } from './pt-game.js';
import { archivedLine, archivedReply, MAX_SAVE_BYTES } from './pt-cloud.js';
import { ensureEventSchema } from './pt-event.js';
import { stoneStatement } from './c8-mega-ledger.js';
import { calendarReward, stoneProvenance } from './daily-calendar-rewards.js';

const DAY = 86400000;
export const RECOVERY_DUST = 150;
export const calendarDay = now => new Date(now).toISOString().slice(0, 10);
// The reward table and stone provenance are shared with /api/daily-calendar (server/daily-calendar-rewards.js).
export { calendarReward };
export async function calendarState(db, account, now) {
  const rows = (await db.prepare("SELECT key, reward FROM event_claims WHERE event = 'calendar' AND account_id = ? AND kind = 'day' ORDER BY key")
    .bind(account).all()).results || [];
  const today = calendarDay(now), claimed = new Set(rows.map(r => r.key));
  const first = rows[0]?.key || today;
  let missing = null;
  // Find only the earliest missed day; large absences never allocate a calendar-sized array.
  for (let at = Date.parse(first + 'T00:00:00Z'); at < Date.parse(today + 'T00:00:00Z'); at += DAY) {
    const key = calendarDay(at);
    if (!claimed.has(key)) { missing = key; break; }
  }
  return { today, claimedToday: claimed.has(today), missing, total: rows.length,
    next: rows.length % 30 + 1, cycle: Math.floor(rows.length / 30) + 1,
    reward: calendarReward(rows.length + 1), recoveryDust: RECOVERY_DUST };
}

export async function claimCalendar(db, account, { created, rev, recover = false, day = null }, now) {
  if (!Number.isSafeInteger(rev) || rev < 1 || !Number.isSafeInteger(created) || typeof recover !== 'boolean') return { status: 400, error: 'bad-save' };
  const current = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
  if (!current) return { status: 409, error: 'conflict' };
  const save = JSON.parse(current.save);
  if (save.created !== created) return { status: 409, error: 'save-line' };
  if (day) {
    const had = await db.prepare("SELECT reward FROM event_claims WHERE event = 'calendar' AND account_id = ? AND kind = 'day' AND key = ?").bind(account, day).first();
    if (had) {
      const receipt = JSON.parse(had.reward);
      if (!!receipt.cost !== recover) return { status: 409, error: 'request-mismatch' };
      return { status: 200, ok: true, repeat: true, save, rev: current.rev, receipt, state: await calendarState(db, account, now) };
    }
  }
  if (current.rev !== rev) return { status: 409, error: 'conflict' };
  const state = await calendarState(db, account, now);
  const key = recover ? state.missing : state.today;
  if (!key || (!recover && state.claimedToday)) return { status: 409, error: recover ? 'no-missing-day' : 'claimed' };
  if (day && day !== key) return { status: 409, error: 'calendar-day' };
  const cost = recover ? RECOVERY_DUST : 0;
  if (!Number.isSafeInteger(save.coins) || save.coins < cost) return { status: 409, error: 'dust' };
  const reward = state.reward, ordinal = state.total + 1;
  save.coins += (reward.dust || 0) - cost;
  save.tickets ||= { t1: 0, t10: 0 };
  save.tickets.t1 = (save.tickets.t1 || 0) + (reward.t1 || 0);
  save.tickets.t10 = (save.tickets.t10 || 0) + (reward.t10 || 0);
  if (reward.egg) {
    save.eggs ||= { slots: [], hatched: [], distance: 0, waiting: [] };
    // A gift queues when slots are full; it is never converted to a duplicate refund.
    save.eggs.waiting ||= [];
    save.eggs.waiting.push({ tier: reward.egg, steps: 0 });
  }
  save.c8Economy = { ...(save.c8Economy || {}), calendar: ordinal };
  save.updated = now;
  const encoded = JSON.stringify(save);
  if (!Number.isSafeInteger(save.coins) || Object.values(save.tickets).some(n => !Number.isSafeInteger(n) || n < 0)) return { status: 409, error: 'invalid-economy' };
  if (new TextEncoder().encode(encoded).length > MAX_SAVE_BYTES) return { status: 413, error: 'too-large' };
  const receipt = JSON.stringify({ ordinal, cycle: state.cycle, reward, cost });
  const statements = [
    db.prepare('UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND save = ?')
      .bind(encoded, now, account, rev, current.save),
    // json() is an SQL assertion: a lost CAS aborts the entire D1 batch, including the preceding update.
    db.prepare("INSERT INTO event_claims(event,account_id,kind,key,reward,at) VALUES('calendar',?,'day',?,json(CASE WHEN changes() = 1 THEN ? ELSE 'c8-calendar-cas-conflict' END),?)")
      .bind(account, key, receipt, now)
  ];
  if (reward.stone) statements.push(stoneStatement(db, account, stoneProvenance(ordinal, state.cycle), now));
  try { await db.batch(statements); }
  catch (e) {
    if (/malformed JSON|UNIQUE constraint/i.test(String(e.message))) return { status: 409, error: 'conflict' };
    throw e;
  }
  return { status: 200, ok: true, save, rev: rev + 1, receipt: JSON.parse(receipt), state: await calendarState(db, account, now) };
}

export async function handleCalendar(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (!['GET','POST'].includes(request.method)) return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg);
    if (c.error) return c.error;
    if (!c.account) return json(401, { error: 'signed-out' });
    if ((await playerRow(c.db, c.account))?.banned) return json(403, { error: 'locked' });
    const b = request.method === 'POST' ? await body(request) : {};
    if (!b) return json(400, { error: 'bad-body' });
    const archived = await archivedLine(c.db, c.account, b.created);
    if (archived) return json(409, archivedReply(archived));
    await ensureEventSchema(c.db);
    if (request.method === 'GET') return json(200, { ok: true, ...await calendarState(c.db, c.account, now) }, { 'Cache-Control': 'no-store' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.day || '')) return json(400, { error: 'calendar-day' });
    const result = await claimCalendar(c.db, c.account, b, now);
    return json(result.status, result, { 'Cache-Control': 'no-store' });
  } catch (e) { return dbError(e); }
}
