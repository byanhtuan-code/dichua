import { bad, reply, readBody, directoryValue } from '../../workers/coop/common.js';
import { observation, uint } from './model.js';
import { validateStats, groupStats } from './stats.js';
import { COOP_CONFIG } from '../coop-config.js';
import { MAX_TIME_S } from '../plausible.js';
const q = (db, sql, ...args) => db.prepare(sql).bind(...args);
const rows = async stmt => (await stmt.all()).results || [];
const stub = (env, room) => env.COOP_ROOMS.get(env.COOP_ROOMS.idFromName(room));

export function checkpointBody(input, run, now, previous = null, members = [], env = {}) {
  const roster = JSON.parse(run.roster);
  if (!input || !uint(input.seq) || input.seq < 1 || !uint(input.elapsedMs) ||
      input.elapsedMs > Math.max(0, now - run.started_at) || input.elapsedMs > MAX_TIME_S * 1000 || !Array.isArray(input.players) ||
      input.players.length !== roster.length || new Set(input.players.map(p => p?.uid)).size !== roster.length) bad('checkpoint');
  if (previous && (input.seq <= previous.seq || input.elapsedMs < previous.elapsedMs)) bad('checkpoint-regression', 409);
  const players = input.players.map(row => {
    if (!row || !roster.includes(row.uid)) bad('checkpoint-roster', 403);
    const old = previous?.players.find(p => p.uid === row.uid);
    const member = members.find(m => m.uid === row.uid);
    const allowedMs = Math.min(input.elapsedMs, Math.max(0, (member?.ended_at ?? now) - run.started_at));
    const stats = validateStats(row.stats, { elapsedMs: allowedMs, rosterSize: roster.length, previous: old?.stats, env });
    if (!stats.ok) bad('stats-' + stats.reasons[0], 422);
    const evidence = observation(row.observation, input.elapsedMs);
    if (evidence.final || evidence.counters.timeMs !== stats.value.activeMs ||
        evidence.counters.kills !== stats.value.kos || evidence.counters.level !== stats.value.level) bad('checkpoint-counters', 422);
    if (old) {
      for (const k of Object.keys(old.observation.counters)) if (evidence.counters[k] < old.observation.counters[k]) bad('checkpoint-regression', 409);
      const nextEvents = new Map(evidence.events.map(e => [e.id, JSON.stringify(e)]));
      if (old.observation.events.some(e => nextEvents.get(e.id) !== JSON.stringify(e))) bad('checkpoint-event-regression', 409);
    }
    return { uid: row.uid, stats: stats.value, observation: evidence };
  }).sort((a, b) => a.uid.localeCompare(b.uid));
  return { seq: input.seq, elapsedMs: input.elapsedMs, players };
}

export async function latestCheckpoint(db, runId) {
  const value = await q(db, 'SELECT * FROM coop_t7_checkpoints WHERE run_id=? ORDER BY seq DESC LIMIT 1', runId).first();
  return value ? { ...value, value: JSON.parse(value.payload) } : null;
}

// DO is the first durable checkpoint write; D1 ACK follows. Retry repairs either side without deleting history.
async function storeCheckpoint(ctx, input) {
  const { db, run, env, uid, now } = ctx;
  const existing = await q(db, 'SELECT * FROM coop_t7_checkpoints WHERE run_id=? AND seq=?', run.id, input.seq).first();
  const previous = existing ? null : await latestCheckpoint(db, run.id);
  const members = await rows(q(db, 'SELECT uid,ended_at FROM coop_t7_members WHERE run_id=?', run.id));
  const normalized = checkpointBody(input, run, now, previous?.value, members, env);
  const payload = JSON.stringify(normalized);
  if (existing) {
    if (existing.payload !== payload) bad('checkpoint-conflict', 409);
    return reply(200, { durable: true, seq: normalized.seq });
  }
  if (run.closed_at !== null) bad('run-closed', 409);
  await directoryValue(env, 'permit', { uid });
  const response = await stub(env, run.room).fetch('https://service.invalid/reward-checkpoint', {
    method: 'POST', body: JSON.stringify({ room: run.room, uid, runId: run.id, seq: normalized.seq, payload: normalized })
  });
  if (!response.ok) { const b = await response.json(); bad(b.error || 'checkpoint-unavailable', response.status); }
  const inserted = await q(db, `INSERT INTO coop_t7_checkpoints SELECT ?,?,?,?
    WHERE COALESCE((SELECT MAX(seq) FROM coop_t7_checkpoints WHERE run_id=?),0)=?
    AND EXISTS(SELECT 1 FROM coop_t7_runs WHERE id=? AND closed_at IS NULL)`,
  run.id, normalized.seq, payload, now, run.id, previous?.seq || 0, run.id).run();
  if (inserted.meta.changes !== 1) bad('retry-checkpoint', 409);
  return reply(201, { durable: true, seq: normalized.seq });
}

async function recoverCheckpoint(ctx) {
  const { db, env, run, now } = ctx;
  const response = await stub(env, run.room).fetch('https://service.invalid/reward-checkpoint?run=' + run.id);
  if (!response.ok) bad('checkpoint-unavailable', 503);
  const { checkpoint } = await response.json();
  const latest = await latestCheckpoint(db, run.id);
  if (!checkpoint || (latest && checkpoint.seq <= latest.seq)) return latest;
  const members = await rows(q(db, 'SELECT uid,ended_at FROM coop_t7_members WHERE run_id=?', run.id));
  const normalized = checkpointBody(checkpoint.payload, run, now, latest?.value, members, env);
  const inserted = await q(db, `INSERT INTO coop_t7_checkpoints SELECT ?,?,?,?
    WHERE COALESCE((SELECT MAX(seq) FROM coop_t7_checkpoints WHERE run_id=?),0)=?`,
  run.id, normalized.seq, JSON.stringify(normalized), checkpoint.receivedAt, run.id, latest?.seq || 0).run();
  if (inserted.meta.changes !== 1) bad('retry-checkpoint', 409);
  return latestCheckpoint(db, run.id);
}

export async function maybeRank(db, run) {
  if (run.closed_at === null || run.checkpoint_seq === null) return;
  const checkpoint = await q(db, 'SELECT payload FROM coop_t7_checkpoints WHERE run_id=? AND seq=?', run.id, run.checkpoint_seq).first();
  if (!checkpoint) return;
  const payload = JSON.parse(checkpoint.payload);
  // Credit proofs are a retryable derivative of accepted creditTx receipts. No HTTP route can mint one.
  await q(db, `INSERT OR IGNORE INTO coop_t7_ranked_runs
    SELECT ?,?,?,?,?,?,? WHERE
    (SELECT count(*) FROM coop_t7_results WHERE run_id=? AND checkpoint_seq=?)=? AND
    (SELECT count(*) FROM coop_t7_credit_proofs WHERE run_id=?)=?`, run.id, payload.players.length,
  run.difficulty, run.region, payload.elapsedMs, payload.players.reduce((n, p) => n + p.stats.kos, 0), run.closed_at,
  run.id, run.checkpoint_seq, payload.players.length, run.id, payload.players.length).run();
}

async function finishDirectory(ctx) {
  try { await directoryValue(ctx.env, 'finish-run', { room: ctx.run.room, uid: ctx.run.host, runId: ctx.run.id }); }
  catch (e) { if (![403, 404, 409].includes(e.status)) throw e; }
}

export async function outcomeRoute(request, ctx, action) {
  const { db, run, uid, now, roster } = ctx;
  if (action === 'results' && request.method === 'GET') {
    const accepted = await rows(q(db, `SELECT r.uid,r.payload,p.nick FROM coop_t7_results r
      JOIN players p ON p.account_id=r.uid WHERE r.run_id=? AND r.checkpoint_seq=? ORDER BY r.uid`, run.id, run.checkpoint_seq));
    const complete = run.closed_at !== null && accepted.length === roster.length;
    return reply(200, { runId: run.id, status: complete ? 'accepted' : 'pending',
      ...(complete ? groupStats(accepted.map(r => ({ uid: r.uid, name: r.nick, stats: JSON.parse(r.payload) }))) : { players: [], totals: null }) });
  }
  if (request.method !== 'POST') bad('method', 405);
  const body = await readBody(request);
  if (action === 'checkpoint') {
    if (uid !== run.host || run.started_at === null) bad('host-only', 403);
    return storeCheckpoint(ctx, body);
  }
  if (action === 'close') {
    if (run.closed_at !== null) {
      await finishDirectory(ctx);
      return reply(200, { closed: true, checkpointSeq: run.checkpoint_seq });
    }
    if (run.started_at === null) bad('not-started', 409);
    if (!['finished', 'host-lost'].includes(body.reason)) bad('close-reason');
    if (body.reason === 'finished' && uid !== run.host) bad('host-only', 403);
    if (body.reason === 'host-lost') {
      let missing = false;
      try { await directoryValue(ctx.env, 'check', { room: run.room, uid: run.host }); }
      catch (e) { if ([403, 404].includes(e.status)) missing = true; else throw e; }
      if (!missing) bad('host-present', 409);
      await q(db, 'UPDATE coop_t7_runs SET loss_detected_at=COALESCE(loss_detected_at,?) WHERE id=?', now, run.id).run();
      const loss = await q(db, 'SELECT loss_detected_at FROM coop_t7_runs WHERE id=?', run.id).first();
      if (now - loss.loss_detected_at < COOP_CONFIG.lifecycle.lossGraceSeconds * 1000) return reply(202, { pending: true, reason: 'loss-grace' });
    }
    const checkpoint = await recoverCheckpoint(ctx);
    // Without a checkpoint retain pending rights; never manufacture a zero-valued final reward.
    if (!checkpoint) return reply(202, { pending: true, reason: 'checkpoint-missing' });
    await db.batch([
      q(db, `INSERT INTO coop_t7_guards SELECT NULL WHERE
        NOT EXISTS(SELECT 1 FROM coop_t7_runs WHERE id=? AND closed_at IS NULL)
        OR (SELECT MAX(seq) FROM coop_t7_checkpoints WHERE run_id=?)<>?`, run.id, run.id, checkpoint.seq),
      q(db, 'UPDATE coop_t7_runs SET closed_at=?,close_reason=?,checkpoint_seq=? WHERE id=? AND closed_at IS NULL', now, body.reason, checkpoint.seq, run.id),
      q(db, `UPDATE coop_t7_members SET ended_at=COALESCE(ended_at,?) WHERE run_id=?`, now, run.id),
      q(db, 'DELETE FROM coop_t7_active WHERE run_id=?', run.id),
      ...(body.reason === 'host-lost' ? checkpoint.value.players.map(player => q(db,
        'INSERT OR IGNORE INTO coop_t7_results VALUES(?,?,?,?,?)', run.id, player.uid,
        checkpoint.seq, JSON.stringify(player.stats), now)) : [])
    ]);
    await finishDirectory(ctx);
    return reply(200, { closed: true, checkpointSeq: checkpoint.seq });
  }
  if (action === 'result') {
    if (run.closed_at === null || body.checkpointSeq !== run.checkpoint_seq) bad('result-pending', 409);
    const checkpoint = await q(db, 'SELECT payload FROM coop_t7_checkpoints WHERE run_id=? AND seq=?', run.id, run.checkpoint_seq).first();
    if (!checkpoint) bad('checkpoint-missing', 409);
    const expected = JSON.parse(checkpoint.payload).players.find(p => p.uid === uid);
    const check = validateStats(body.stats, { elapsedMs: Math.max(0, run.closed_at - run.started_at), rosterSize: roster.length, env: ctx.env });
    if (!check.ok) bad('stats-invalid', 422);
    await directoryValue(ctx.env, 'permit', { uid });
    await q(db, 'INSERT OR IGNORE INTO coop_t7_result_submissions VALUES(?,?,?,?)', run.id, uid, JSON.stringify(check.value), now).run();
    if (JSON.stringify(check.value) !== JSON.stringify(expected.stats)) return reply(202, { pending: true, reason: 'result-disputed' });
    const value = JSON.stringify(check.value);
    const old = await q(db, 'SELECT payload,checkpoint_seq FROM coop_t7_results WHERE run_id=? AND uid=?', run.id, uid).first();
    if (old && (old.payload !== value || old.checkpoint_seq !== body.checkpointSeq)) bad('result-conflict', 409);
    await q(db, 'INSERT OR IGNORE INTO coop_t7_results VALUES(?,?,?,?,?)', run.id, uid, body.checkpointSeq, value, now).run();
    await maybeRank(db, run);
    return reply(200, { accepted: true, runId: run.id });
  }
  bad('not-found', 404);
}

export async function board(request, db, uid) {
  const url = new URL(request.url), composition = Number(url.searchParams.get('composition'));
  const region = url.searchParams.get('region'), difficulty = url.searchParams.get('difficulty') || 'normal';
  if (![2, 3, 4].includes(composition) || !COOP_CONFIG.regions.includes(region) || !COOP_CONFIG.difficulties.includes(difficulty)) bad('board-filter');
  const eligible = `NOT EXISTS(SELECT 1 FROM coop_t7_members m LEFT JOIN players p ON p.account_id=m.uid
    LEFT JOIN saves s ON s.account_id=m.uid WHERE m.run_id=r.run_id AND
    (p.nick IS NULL OR p.banned<>0 OR s.save IS NULL OR json_extract(s.save,'$.created')<>m.lineage
    OR EXISTS(SELECT 1 FROM account_links WHERE google_id=m.uid)
    OR EXISTS(SELECT 1 FROM link_events WHERE tg_id=m.uid AND archived_created=m.lineage)))`;
  const select = `SELECT r.* FROM coop_t7_ranked_runs r WHERE composition=? AND region=? AND difficulty=? AND ${eligible}`;
  const top = await rows(q(db, select + ' ORDER BY time_ms DESC,kills DESC,run_id LIMIT 20', composition, region, difficulty));
  const personal = await q(db, select + ' AND EXISTS(SELECT 1 FROM coop_t7_members m WHERE m.run_id=r.run_id AND m.uid=?) ORDER BY time_ms DESC,kills DESC,run_id LIMIT 1', composition, region, difficulty, uid).first();
  async function expose(row) {
    if (!row) return null;
    const team = await rows(q(db, 'SELECT p.nick FROM coop_t7_members m JOIN players p ON p.account_id=m.uid WHERE m.run_id=? ORDER BY m.uid', row.run_id));
    return { runId: row.run_id, composition: row.composition, region: row.region, difficulty: row.difficulty,
      activeMs: row.time_ms, kos: row.kills, team: team.map(p => ({ name: p.nick })) };
  }
  return reply(200, { entries: await Promise.all(top.map(expose)), personalBest: await expose(personal) });
}
