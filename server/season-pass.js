// Server-authoritative single-track pass. No optimistic or client-selected reward grants.
import { json, body, gameContext, playerRow, dbError } from './pt-game.js';
import { archivedLine, archivedReply, MAX_SAVE_BYTES } from './pt-cloud.js';
import { stoneStatement } from './c8-mega-ledger.js';
import { passSchemaAvailable } from './season-pass-schema.js';
import { seasonPassWindow, PASS_LEVEL_XP, PASS_LEVELS, PASS_REWARDS } from './season-pass-config.js';

export const passProvenance = (season, level, kind, slot = 0) => `pass:${season}:${level}:${kind}:${slot}`;
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
export async function passState(db, account, w, now) {
  const row = await db.prepare('SELECT COALESCE(SUM(xp), 0) xp FROM season_pass_xp WHERE account_id = ? AND season = ?').bind(account, w.id).first();
  const claims = (await db.prepare('SELECT level, reward FROM season_pass_claims WHERE account_id = ? AND season = ? ORDER BY level').bind(account, w.id).all()).results || [];
  const xp = row.xp;
  return { season: w.id, start: w.start, end: w.end, claimUntil: w.claimUntil, xp,
    level: Math.min(PASS_LEVELS, Math.floor(xp / PASS_LEVEL_XP)),
    phase: now < w.start ? 'before' : now < w.end ? 'active' : now < w.claimUntil ? 'grace' : 'closed',
    claimed: claims.map(r => r.level), rewards: PASS_REWARDS,
    cosmetics: claims.flatMap(r => { const v = JSON.parse(r.reward); return ['frame', 'avatar'].filter(k => v[k] !== undefined).map(kind => ({ kind, value: v[kind] })); }) };
}

function grant(save, reward, season, level, now) {
  if (!count(save.coins) || (save.tickets !== undefined && !plain(save.tickets))) throw Error('invalid-pass-economy');
  save.tickets ||= { t1: 0, t10: 0 };
  save.coins += reward.dust || 0;
  for (const k of ['t1', 't10']) {
    if (save.tickets[k] !== undefined && !count(save.tickets[k])) throw Error('invalid-pass-economy');
    save.tickets[k] = (save.tickets[k] || 0) + (reward[k] || 0);
    if (!count(save.tickets[k])) throw Error('invalid-pass-economy');
  }
  if (!count(save.coins)) throw Error('invalid-pass-economy');
  if (reward.egg) {
    if (save.eggs !== undefined && !plain(save.eggs)) throw Error('invalid-pass-economy');
    save.eggs ||= { slots: [], hatched: [], distance: 0 };
    if (save.eggs.waiting !== undefined && !Array.isArray(save.eggs.waiting)) throw Error('invalid-pass-economy');
    (save.eggs.waiting ||= []).push({ tier: reward.egg, steps: 0, source: passProvenance(season, level, 'egg') });
  }
  if (reward.mon) {
    const { dex, shiny } = reward.mon, key = shiny ? 'shiny' : 'owned';
    if (save[key] !== undefined && !plain(save[key])) throw Error('invalid-pass-economy');
    const box = save[key] ||= {};
    const e = box[dex];
    if (e && (!plain(e) || (e.got !== undefined && !count(e.got)))) throw Error('invalid-pass-economy');
    if (!e) box[dex] = { at: now, from: 'season-pass', got: 1 };
    else { e.got = (e.got ?? 1) + 1; if (!count(e.got)) throw Error('invalid-pass-economy'); }
    if (shiny) {
      if (save.owned !== undefined && !plain(save.owned)) throw Error('invalid-pass-economy');
      (save.owned ||= {})[dex] ||= { at: now, from: 'season-pass' };
    }
  }
  save.updated = now;
}

export async function claimPass(db, account, w, input, now) {
  const { level, created, rev } = input;
  if (input.action !== 'claim' || input.season !== w.id || !Number.isSafeInteger(level) || level < 1 || level > PASS_LEVELS ||
      !Number.isSafeInteger(created) || !Number.isSafeInteger(rev) || rev < 1) return { status: 400, error: 'bad-claim' };
  const current = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
  if (!current) return { status: 409, error: 'save-missing' };
  const save = JSON.parse(current.save);
  if (save.created !== created) return { status: 409, error: 'save-line' };
  const taken = async () => {
    const row = await db.prepare('SELECT reward FROM season_pass_claims WHERE account_id = ? AND season = ? AND level = ?').bind(account, w.id, level).first();
    if (!row) return null;
    const line = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
    return { status: 200, ok: true, repeat: true, receipt: { season: w.id, level, reward: JSON.parse(row.reward) },
      save: JSON.parse(line.save), rev: line.rev, state: await passState(db, account, w, now) };
  };
  const repeat = await taken();
  if (repeat) return repeat;
  if (now < w.start || now >= w.claimUntil) return { status: 409, error: 'season-closed' };
  if (current.rev !== rev) return { status: 409, error: 'conflict' };
  const state = await passState(db, account, w, now);
  if (state.level < level) return { status: 409, error: 'level-locked' };
  const reward = PASS_REWARDS[level - 1];
  grant(save, reward, w.id, level, now);
  const encoded = JSON.stringify(save);
  if (new TextEncoder().encode(encoded).length > MAX_SAVE_BYTES) return { status: 413, error: 'too-large' };
  const statements = [
    db.prepare(`UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND save = ?
      AND NOT EXISTS (SELECT 1 FROM players WHERE account_id = ? AND banned <> 0)
      AND (SELECT COALESCE(SUM(xp), 0) FROM season_pass_xp WHERE account_id = ? AND season = ?) >= ?`)
      .bind(encoded, now, account, rev, current.save, account, account, w.id, level * PASS_LEVEL_XP),
    db.prepare(`INSERT INTO season_pass_claims(account_id, season, level, reward, at)
      VALUES(?, ?, ?, json(CASE WHEN changes() = 1 THEN ? ELSE 'pass-cas-conflict' END), ?)`)
      .bind(account, w.id, level, JSON.stringify(reward), now)
  ];
  for (const kind of ['stone', 'mon', 'egg']) if (reward[kind]) {
    const key = passProvenance(w.id, level, kind);
    // Deliberately no ON CONFLICT: a provenance collision must roll back the whole reward, never silently suppress it.
    statements.push(db.prepare('INSERT INTO season_pass_slots(account_id, provenance, kind, reward, at) VALUES(?, ?, ?, ?, ?)')
      .bind(account, key, kind, JSON.stringify(reward[kind]), now));
    if (kind === 'stone') statements.push(stoneStatement(db, account, key, now, { strict: true }));
  }
  try { await db.batch(statements); }
  catch (e) {
    const won = await taken();
    if (won) return won;
    if (/malformed JSON|UNIQUE constraint|PRIMARY KEY/i.test(String(e.message))) return { status: 409, error: 'conflict' };
    throw e;
  }
  return { status: 200, ok: true, repeat: false, save, rev: rev + 1,
    receipt: { season: w.id, level, reward }, state: await passState(db, account, w, now) };
}

export async function handleSeasonPass(request, env, { now = Date.now(), cfg = null } = {}) {
  if (env.SEASON_PASS_ENABLED !== 'true') return json(503, { error: 'season-pass-disabled' });
  try {
    if (!['GET', 'POST'].includes(request.method)) return json(405, { error: 'method' });
    const c = await gameContext(request, env, now, cfg);
    if (c.error) return c.error;
    if (!c.account) return json(401, { error: 'signed-out' });
    if ((await playerRow(c.db, c.account))?.banned) return json(403, { error: 'locked' });
    const b = request.method === 'POST' ? await body(request) : {};
    if (!b) return json(400, { error: 'bad-body' });
    const requested = request.method === 'GET' ? new URL(request.url).searchParams.get('season') : b.season;
    const w = await seasonPassWindow(c.db, env, now, requested);
    if (!w) return json(503, { error: 'season-pass-unconfigured' });
    if (!await passSchemaAvailable(c.db)) return json(503, { error: 'season-pass-not-installed' });
    const archived = await archivedLine(c.db, c.account, b.created);
    if (archived) return json(409, archivedReply(archived));
    if (request.method === 'GET') return json(200, { ok: true, ...await passState(c.db, c.account, w, now) });
    const result = await claimPass(c.db, c.account, w, b, now);
    return json(result.status, result);
  } catch (e) {
    if (/no such table/i.test(String(e.message))) return json(503, { error: 'season-pass-not-installed' });
    if (e.message === 'invalid-pass-economy') return json(409, { error: e.message });
    return dbError(e);
  }
}
