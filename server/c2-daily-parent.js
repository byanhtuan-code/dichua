// Native Daily acceptance producer. Typed admission and all stone issuance belong to C8.
import { gameContext, playerRow, json, body as readBody, dbError } from './pt-game.js';
import { archivedLine, archivedReply } from './pt-cloud.js';
import { dailyConfig, finishDeadline, DAILY_REWARD } from './pt-daily.js';
import { plausible } from './plausible.js';

const finalPreparations = new WeakSet(), startPreparations = new WeakSet();
const answerCapabilities = new WeakMap();
const rewardDeliveries = new WeakMap();
export const DAILY_REWARD_DELIVERY_PROTOCOL = 'native-daily-original/v1';
const modes = new Set(['daily-ranked', 'daily-training']);
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(value);
const line = value => Number.isSafeInteger(value) && value >= 0;
const fail = (status, error) => ({ ok: false, response: json(status, { error }) });
const nonce = () => crypto.randomUUID().replaceAll('-', '');
const sha = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))))
  .map(n => n.toString(16).padStart(2, '0')).join('');
const configFor = day => dailyConfig(Date.parse(day + 'T12:00:00Z'));
const parentId = (mode, b) => mode === 'daily-ranked' ? b.day : b.attempt;

async function context(request, env, now, cfg) {
  if (request.method !== 'POST') return fail(405, 'method');
  const c = await gameContext(request, env, now, cfg);
  if (c.error) return { ok: false, response: c.error };
  if (!c.account) return fail(401, 'signed-out');
  if (c.db !== env.DB) return fail(503, 'database-binding');
  return { ok: true, db: c.db, account: c.account };
}
async function freshContext(request, env, b, now, cfg) {
  const c = await context(request, env, now, cfg); if (!c.ok) return c;
  if (!b || !line(b.created)) return fail(400, 'bad-body');
  const gone = await archivedLine(c.db, c.account, b.created);
  if (gone) return { ok: false, response: json(409, archivedReply(gone)) };
  const p = await playerRow(c.db, c.account);
  if (!p || p.banned) return fail(403, 'profile');
  return c;
}
export function dailyParentDescriptor(config, startedAt) {
  return { mode: 'daily-ranked', parentId: config.day, day: config.day, startedAt, config };
}
function selector(mode, b) {
  return modes.has(mode) && b && (mode === 'daily-ranked'
    ? typeof b.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.day) && configFor(b.day).day === b.day
    : id(b.attempt));
}
function nativePayload(mode, b, row) {
  return { v: 1, mode, parentId: parentId(mode, b), created: b.created,
    day: row.day, startedAt: row.started_at, config: row.config_json ? JSON.parse(row.config_json) : configFor(row.day),
    run: { time_s: b.time_s, kills: b.kills, level: b.level, rules: b.rules } };
}

// Reads/validates only; never accepts a native finish or creates an economic receipt.
export async function prepareDailyFinalization(request, env, { mode, body: b, now = Date.now(), cfg = null } = {}) {
  const c = await freshContext(request, env, b, now, cfg); if (!c.ok) return c;
  if (!selector(mode, b)) return fail(400, 'bad-parent');
  const row = mode === 'daily-ranked'
    ? await c.db.prepare('SELECT * FROM daily_runs WHERE day = ? AND account_id = ?').bind(b.day, c.account).first()
    : await c.db.prepare('SELECT * FROM c2_daily_training_attempts WHERE attempt_id = ? AND account_id = ?').bind(b.attempt, c.account).first();
  if (!row) return fail(409, 'not-started');
  if (row.finished_at != null || row.cancelled_at != null) return fail(409, 'finished');
  if (mode === 'daily-training' && row.created !== b.created) return fail(409, 'save-line');
  const payload = nativePayload(mode, b, row), why = plausible(payload.run, { now });
  if (!(now < finishDeadline(row.day))) why.push('late');
  if (Number.isSafeInteger(b.time_s) && b.time_s > (now - row.started_at) / 1000 + 30) why.push('clock');
  if (why.length) return fail(409, 'suspect');
  const prepared = Object.freeze({ ...c, mode, parentId: payload.parentId, created: b.created, day: row.day,
    startedAt: row.started_at, finishedAt: now, config: Object.freeze(payload.config),
    run: Object.freeze(payload.run), fingerprint: await sha(payload) });
  finalPreparations.add(prepared); return prepared;
}
function finishIdentity(value) {
  return value && id(value.finishId) && id(value.admissionId) && typeof value.payloadHash === 'string' && /^[a-f0-9]{64}$/.test(value.payloadHash);
}
export function dailyFinalizationStatements(p, identity) {
  if (!finalPreparations.has(p) || !finishIdentity(identity)) throw Error('daily-preparation');
  const { finishId, admissionId, payloadHash } = identity, winner = nonce(), db = p.db;
  const update = p.mode === 'daily-ranked'
    ? db.prepare("UPDATE daily_runs SET finished_at=?,time_s=?,kills=?,level=?,flags='' WHERE day=? AND account_id=? AND started_at=? AND finished_at IS NULL")
      .bind(p.finishedAt, p.run.time_s, p.run.kills, p.run.level, p.day, p.account, p.startedAt)
    : db.prepare("UPDATE c2_daily_training_attempts SET finished_at=?,time_s=?,kills=?,level=?,flags='' WHERE attempt_id=? AND account_id=? AND created=? AND started_at=? AND finished_at IS NULL AND cancelled_at IS NULL")
      .bind(p.finishedAt, p.run.time_s, p.run.kills, p.run.level, p.parentId, p.account, p.created, p.startedAt);
  // This statement MUST immediately follow the CAS. Invalid JSON aborts a losing enclosing D1 batch.
  const insert = db.prepare(`INSERT INTO c2_daily_finishes(mode,parent_id,account_id,created,day,started_at,finished_at,finish_id,admission_id,payload_hash,fingerprint,config_json,nonce,accepted,flags)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,json_extract(CASE WHEN changes()=1 THEN ? ELSE 'c2-daily-cas-lost' END,'$'),1,'')`)
    .bind(p.mode, p.parentId, p.account, p.created, p.day, p.startedAt, p.finishedAt, finishId, admissionId, payloadHash, p.fingerprint, JSON.stringify(p.config), JSON.stringify(winner));
  const winningPredicate = { sql: `SELECT 1 FROM c2_daily_finishes WHERE mode=? AND parent_id=? AND account_id=? AND created=? AND day=? AND started_at=? AND finish_id=? AND admission_id=? AND payload_hash=? AND fingerprint=? AND nonce=? AND accepted=1 AND flags=''`,
    args: [p.mode, p.parentId, p.account, p.created, p.day, p.startedAt, finishId, admissionId, payloadHash, p.fingerprint, winner] };
  Object.freeze(winningPredicate.args); Object.freeze(winningPredicate);
  const capability = Object.freeze({ statements: [update, insert], winningPredicate, nonce: winner });
  answerCapabilities.set(capability, { prepared: p, db, account: p.account, mode: p.mode, day: p.day,
    parentId: p.parentId, created: p.created, startedAt: p.startedAt, payloadHash, nativeFingerprint: p.fingerprint,
    finishId, admissionId, winningPredicate, answered: false, replay: false });
  return capability;
}

function answerContext(prepared, capability) {
  const value = answerCapabilities.get(capability || prepared);
  return value && ((!value.replay && value.prepared === prepared) || (value.replay && !capability)) ? value : null;
}

// Policy is read from its sole native definition. This capability is consumed by C8's canonical writer, not a client delta.
export async function prepareDailyRewardDelivery(prepared, { capability } = {}) {
  const value = answerContext(prepared, capability);
  if (!value) return fail(409, 'native-winner');
  if (value.mode !== 'daily-ranked') return { ok: true, delivery: null, protocol: null };
  let row;
  try {
    row = await value.db.prepare(`SELECT b.delivery_protocol AS protocol FROM c8_daily_admission_bindings b
      JOIN c8_mega_admissions a ON a.id=b.admission AND a.account_id=b.account_id AND a.mode=b.mode
      WHERE b.admission=? AND b.account_id=? AND b.mode=? AND b.parent_id=? AND b.day=? AND b.started_at=?
        AND a.save_created=? AND a.state IN ('admitted','accepted')`)
      .bind(value.admissionId, value.account, value.mode, value.parentId, value.day, value.startedAt, value.created).first();
  } catch (e) {
    if (/no such (column|table)/i.test(String(e?.message))) return fail(503, 'daily-delivery-protocol-schema');
    throw e;
  }
  if (!row) return fail(409, 'daily-delivery-binding');
  if (row.protocol === null) return { ok: true, delivery: null, protocol: null }; // Explicit legacy state, never retrofit credit.
  if (row.protocol !== DAILY_REWARD_DELIVERY_PROTOCOL) return fail(409, 'daily-delivery-protocol');
  const originalId = (await sha({ protocol: row.protocol, admission: value.admissionId, created: value.created,
    mode: value.mode, parentId: value.parentId, day: value.day, finishId: value.finishId, fingerprint: value.nativeFingerprint })).slice(0, 32);
  const predicate = Object.freeze({ sql: value.winningPredicate.sql, args: Object.freeze([...value.winningPredicate.args]) });
  const descriptor = Object.freeze({ protocol: row.protocol, id: originalId, admission: value.admissionId,
    created: value.created, mode: value.mode, parentId: value.parentId, day: value.day, finishId: value.finishId,
    payloadHash: value.payloadHash, nativeFingerprint: value.nativeFingerprint,
    originalReward: Object.freeze({ ...DAILY_REWARD }), db: value.db, account: value.account, winningPredicate: predicate });
  const delivery = Object.freeze({}); rewardDeliveries.set(delivery, descriptor);
  return { ok: true, delivery, protocol: row.protocol };
}
export function dailyRewardDeliveryDescriptor(capability) {
  const descriptor = rewardDeliveries.get(capability);
  if (!descriptor) throw Error('daily-delivery-capability');
  return descriptor;
}
export async function canonicalDailyRewardAnswer(capability, readback) {
  const descriptor = rewardDeliveries.get(capability);
  if (!descriptor) return fail(409, 'daily-delivery-capability');
  if (typeof readback !== 'function') return fail(503, 'daily-delivery-canonical-unavailable');
  const predicate = descriptor.winningPredicate;
  if (!await descriptor.db.prepare(predicate.sql).bind(...predicate.args).first()) return fail(409, 'native-winner');
  // The trusted C8 callback must read its actual immutable receipt/canonical revision after the SAME-DB winning commit.
  const result = await readback(descriptor);
  if (!result || result.protocol !== descriptor.protocol || result.id !== descriptor.id || result.admission !== descriptor.admission ||
      result.created !== descriptor.created || result.finishId !== descriptor.finishId || !['committed', 'acknowledged'].includes(result.state) ||
      !Number.isSafeInteger(result.creditedRevision) || result.creditedRevision < 1 || !Number.isSafeInteger(result.revision) ||
      result.revision < result.creditedRevision || !result.save || result.save.created !== descriptor.created) return fail(503, 'daily-delivery-uncommitted');
  return { ok: true, delivery: { protocol: descriptor.protocol, id: descriptor.id, admission: descriptor.admission,
    created: descriptor.created, finishId: descriptor.finishId, state: result.state,
    creditedRevision: result.creditedRevision, revision: result.revision, save: result.save } };
}

// Server-only native answer authorization, not an endpoint or a client accepted flag.
export async function claimDailyFinalizationAnswer(prepared, { capability, typedReceipt } = {}) {
  const value = answerContext(prepared, capability);
  if (!value) return fail(409, 'native-winner');
  if (!typedReceipt || typedReceipt.accepted !== true || typedReceipt.admission !== value.admissionId ||
      typedReceipt.finishId !== value.finishId || typedReceipt.mode !== value.mode || typedReceipt.parentId !== value.parentId) return fail(409, 'native-receipt');
  const predicate = value.winningPredicate;
  if (!await value.db.prepare(predicate.sql).bind(...predicate.args).first()) return fail(409, 'native-winner');
  const repeat = value.replay || value.answered;
  value.answered = true; // One response reward per fresh winning capability, even under concurrent answer calls.
  return { ok: true, db: value.db, account: value.account, mode: value.mode, day: value.day, repeat };
}

// Invoke before fresh deadline validation. This replays an exact accepted identity, never a new acceptance.
export async function replayDailyFinalization(request, env, { mode, body: b, finishId, admissionId, payloadHash, now = Date.now(), cfg = null } = {}) {
  const c = await context(request, env, now, cfg); if (!c.ok) return c;
  if (!selector(mode, b) || !line(b.created) || !finishIdentity({ finishId, admissionId, payloadHash })) return fail(400, 'bad-body');
  const row = await c.db.prepare('SELECT * FROM c2_daily_finishes WHERE mode=? AND parent_id=? AND account_id=?')
    .bind(mode, parentId(mode, b), c.account).first();
  if (!row) return { ok: true, replay: false };
  const fingerprint = await sha(nativePayload(mode, b, row));
  if (row.created !== b.created || row.finish_id !== finishId || row.admission_id !== admissionId || row.payload_hash !== payloadHash || row.fingerprint !== fingerprint || row.accepted !== 1 || row.flags !== '') return fail(409, 'finish-conflict');
  const replay = Object.freeze({ ok: true, replay: true, mode, parentId: row.parent_id, fingerprint, accepted: true });
  answerCapabilities.set(replay, { db: c.db, account: c.account, mode, day: row.day, parentId: row.parent_id,
    created: row.created, startedAt: row.started_at, payloadHash, nativeFingerprint: fingerprint,
    finishId, admissionId, replay: true, answered: true,
    winningPredicate: { sql: "SELECT 1 FROM c2_daily_finishes WHERE mode=? AND parent_id=? AND account_id=? AND created=? AND finish_id=? AND admission_id=? AND payload_hash=? AND fingerprint=? AND nonce=? AND accepted=1 AND flags=''",
      args: [mode, row.parent_id, c.account, row.created, finishId, admissionId, payloadHash, fingerprint, row.nonce] } });
  return replay;
}

export async function prepareTrainingAttempt(request, env, { body: b, now = Date.now(), cfg = null } = {}) {
  const c = await freshContext(request, env, b, now, cfg); if (!c.ok) return c;
  if (b.v !== 1 || !id(b.requestId)) return fail(400, 'bad-body');
  const existing = await c.db.prepare('SELECT * FROM c2_daily_training_attempts WHERE account_id=? AND request_id=?').bind(c.account, b.requestId).first();
  if (existing && existing.created !== b.created) return fail(409, 'request-conflict');
  const config = existing ? JSON.parse(existing.config_json) : dailyConfig(now);
  const p = Object.freeze({ ...c, created: b.created, requestId: b.requestId, attempt: existing?.attempt_id || nonce(),
    day: config.day, startedAt: existing?.started_at ?? now, config: Object.freeze(config), existing: !!existing });
  startPreparations.add(p); return p;
}
export function trainingAttemptStatements(p) {
  if (!startPreparations.has(p)) throw Error('training-preparation');
  const predicate = { sql: 'SELECT 1 FROM c2_daily_training_attempts WHERE account_id=? AND request_id=? AND attempt_id=? AND created=? AND day=? AND started_at=?',
    args: [p.account, p.requestId, p.attempt, p.created, p.day, p.startedAt] };
  if (p.existing) return { statements: [], winningPredicate: predicate };
  return { statements: [p.db.prepare('INSERT OR IGNORE INTO c2_daily_training_attempts(account_id,request_id,attempt_id,created,day,started_at,config_json) VALUES(?,?,?,?,?,?,?)')
    .bind(...predicate.args, JSON.stringify(p.config)), p.db.prepare(`SELECT json(CASE WHEN EXISTS(${predicate.sql}) THEN 'true' ELSE 'c2-training-start-cas-lost' END)`).bind(...predicate.args)], winningPredicate: predicate };
}
export async function handleDailyTrainingStart(request, env, { now = Date.now(), cfg = null, admit = null } = {}) {
  try {
    const p = await prepareTrainingAttempt(request, env, { body: await readBody(request), now, cfg }); if (!p.ok) return p.response;
    const batch = trainingAttemptStatements(p);
    if (admit) return await admit(p, batch);
    try { if (batch.statements.length) await p.db.batch(batch.statements); }
    catch (e) {
      const retry = await prepareTrainingAttempt(request, env, { body: { v: 1, requestId: p.requestId, created: p.created }, now, cfg });
      if (!retry.ok || !retry.existing) throw e;
      return json(200, { ok: true, ranked: false, attempt: retry.attempt, config: retry.config });
    }
    return json(200, { ok: true, ranked: false, attempt: p.attempt, config: p.config });
  } catch (e) { return dbError(e); }
}
export async function handleDailyTrainingFinish(request, env, { now = Date.now(), cfg = null, finalize = null } = {}) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'method' });
    // C8 must inject its atomic typed finalizer; no native-first acceptance or standalone payout.
    if (typeof finalize !== 'function') return json(503, { error: 'daily-finalizer-unavailable' });
    return await finalize(request, env, { mode: 'daily-training', body: await readBody(request), now, cfg });
  } catch (e) { return dbError(e); }
}
