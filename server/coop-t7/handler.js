import { cloudConfig, sessionAccount, linkedAccount, archivedLine } from '../pt-cloud.js';
import { bad, reply, readBody, validId, directoryValue, sameOrigin } from '../../workers/coop/common.js';
import { key, uint, observation, monotone, reconcile } from './model.js';
import { accountAliases } from '../account-access.js';
import { COOP_CONFIG, validRunSettings, betaAllowed } from '../coop-config.js';
import { board, outcomeRoute } from './outcomes.js';

const query = (db, sql, ...args) => db.prepare(sql).bind(...args);
const all = async stmt => (await stmt.all()).results || [];

export async function eligible(db, uid, lineage = null) {
  if (await linkedAccount(db, uid) !== uid) bad('identity-changed', 409);
  const player = await query(db, 'SELECT nick,banned FROM players WHERE account_id=?', uid).first();
  const row = await query(db, 'SELECT save,rev FROM saves WHERE account_id=?', uid).first();
  if (!player?.nick || player.banned || !row) bad('account-ineligible', 403);
  const save = JSON.parse(row.save);
  if (!uint(save.created) || (lineage !== null && save.created !== lineage) ||
      await archivedLine(db, uid, save.created)) bad('archived', 409);
  return { ...row, save };
}

export async function handleCoopT7(request, env, {
  cfg = cloudConfig(env), now = Date.now()
} = {}) {
  try {
    // The module is dormant. A flag alone cannot supply the missing shared economy contract.
    if (env.COOP_T7_ENABLED !== 'true' || env.COOP_ENABLED !== 'true') bad('coop-disabled', 503);
    if (!sameOrigin(request, cfg)) bad('origin', 403);
    const uid = await sessionAccount(cfg, request.headers.get('Cookie'), now);
    if (!uid) bad('signed-out', 401);
    if (!betaAllowed(env, uid, await accountAliases(cfg.db, uid))) bad('beta-closed', 403);
    await eligible(cfg.db, uid);
    const route = new URL(request.url).pathname.replace(/^\/api\/coop-rewards\/?/, '');
    const db = cfg.db;
    if (route === 'board' && request.method === 'GET') return await board(request, db, uid);
    if (route === 'start' && request.method === 'POST') {
      const b = await readBody(request);
      if (!validId(b.room) || !key(b.key) || b.build !== env.COOP_BUILD ||
          !key(b.rules) || b.rules !== env.COOP_T7_RULES || !validRunSettings(b) ||
          b.configVersion !== COOP_CONFIG.version || !key(b.runKey)) bad('start');
      const prior = await query(db, 'SELECT * FROM coop_t7_runs WHERE host=? AND start_key=?', uid, b.key).first();
      if (prior) {
        if (['room', 'build', 'rules', 'region', 'difficulty'].some(k => prior[k] !== b[k]) ||
            prior.config_version !== b.configVersion || prior.transport_key !== b.runKey) bad('start-conflict', 409);
        return reply(200, { runId: prior.id, startedAt: prior.started_at,
          state: prior.closed_at !== null ? 'closed' : prior.started_at === null ? 'preparing' : 'started' });
      }
      // Actual directory authority, not a body-supplied member list or room code.
      const room = await directoryValue(env, 'check', { room: b.room, uid });
      if (room.host !== uid || room.v !== b.build || room.m.length < 2 || room.m.length > 4) bad('roster', 409);
      if (room.region !== b.region || room.difficulty !== b.difficulty) bad('settings', 409);
      const roster = room.m.map(m => m.uid).sort();
      if (new Set(roster).size !== roster.length) bad('roster', 409);
      const members = [];
      for (const member of roster) {
        if (!betaAllowed(env, member, await accountAliases(db, member))) bad('beta-closed', 403);
        members.push({ uid: member, lineage: (await eligible(db, member)).save.created });
        if (await query(db, 'SELECT 1 FROM coop_t7_active WHERE uid=?', member).first()) bad('active-run', 409);
      }
      const intent = await directoryValue(env, 'prepare-run', { room: b.room, uid, key: b.key,
        revision: b.revision, configVersion: b.configVersion });
      if (JSON.stringify(intent.run.roster) !== JSON.stringify(roster) || intent.run.revision !== room.revision) bad('retry-start', 409);
      const id = intent.run.id;
      try {
        await db.batch([
          query(db, `INSERT INTO coop_t7_runs(id,room,host,start_key,build,rules,region,difficulty,roster,created_at,config_version,transport_key)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, id, b.room, uid, b.key,
            b.build, b.rules, b.region, b.difficulty, JSON.stringify(roster), now, COOP_CONFIG.version, b.runKey),
          ...members.map(m => query(db, 'INSERT INTO coop_t7_members VALUES(?,?,?,NULL,NULL)', id, m.uid, m.lineage)),
          ...members.map(m => query(db, 'INSERT INTO coop_t7_active VALUES(?,?)', m.uid, id))
        ]);
      } catch (e) {
        const raced = await query(db, 'SELECT id FROM coop_t7_runs WHERE host=? AND start_key=?', uid, b.key).first();
        if (raced) bad('retry-start', 409);
        for (const member of roster) if (await query(db, 'SELECT 1 FROM coop_t7_active WHERE uid=?', member).first()) bad('active-run', 409);
        throw e;
      }
      return reply(201, { runId: id, startedAt: null, state: 'preparing' });
    }
    const m = /^([a-f0-9]{32})(?:\/(accept|observe|claim|finish|checkpoint|close|result|results|cancel))?$/.exec(route);
    if (!m) bad('not-found', 404);
    const run = await query(db, 'SELECT * FROM coop_t7_runs WHERE id=?', m[1]).first();
    if (!run) bad('not-found', 404);
    const member = await query(db, 'SELECT * FROM coop_t7_members WHERE run_id=? AND uid=?', run.id, uid).first();
    if (!member) bad('not-participant', 403);
    const current = await eligible(db, uid, member.lineage);
    const roster = JSON.parse(run.roster);
    if (['checkpoint', 'close', 'result', 'results'].includes(m[2])) return await outcomeRoute(request, { db, env, run, uid, now, roster }, m[2]);
    if (!m[2] && request.method === 'GET') {
      const receipt = await query(db, 'SELECT receipt FROM coop_t7_receipts WHERE run_id=? AND uid=?', run.id, uid).first();
      const rows = await all(query(db, 'SELECT * FROM coop_t7_observations WHERE run_id=? AND subject=?', run.id, uid));
      return reply(200, { runId: run.id, startedAt: run.started_at, ...reconcile(rows, roster, uid),
        receipt: receipt ? JSON.parse(receipt.receipt) : null });
    }
    if (request.method !== 'POST') bad('method', 405);
    const b = await readBody(request);
    if (m[2] === 'cancel') {
      if (uid !== run.host || run.started_at !== null) bad('cancel-refused', 409);
      await db.batch([
        query(db, `INSERT INTO coop_t7_guards SELECT NULL WHERE
          NOT EXISTS(SELECT 1 FROM coop_t7_runs WHERE id=? AND started_at IS NULL)`, run.id),
        query(db, `UPDATE coop_t7_runs SET closed_at=COALESCE(closed_at,?),close_reason='cancelled' WHERE id=?`, now, run.id),
        query(db, 'UPDATE coop_t7_members SET ended_at=COALESCE(ended_at,?) WHERE run_id=?', now, run.id),
        query(db, 'DELETE FROM coop_t7_active WHERE run_id=?', run.id)
      ]);
      try { await directoryValue(env, 'cancel-run', { room: run.room, uid, runId: run.id }); }
      catch (e) { if (![403, 404, 409].includes(e.status)) throw e; }
      return reply(200, { cancelled: true });
    }
    if (run.closed_at !== null && !['claim', 'finish'].includes(m[2])) bad('run-closed', 409);
    if (m[2] === 'finish') {
      // Only this participant closes their server-time window. Pending earnings are retained indefinitely.
      await db.batch([
        query(db, 'UPDATE coop_t7_members SET ended_at=COALESCE(ended_at,?) WHERE run_id=? AND uid=?', now, run.id, uid),
        query(db, 'DELETE FROM coop_t7_active WHERE uid=? AND run_id=?', uid, run.id)
      ]);
      return reply(200, { retained: true });
    }
    if (m[2] === 'accept') {
      if (member.ended_at !== null) bad('participation-ended', 409);
      // Each fixed participant accepts with their own authenticated session, before the server clock starts.
      await db.batch([
        query(db, `INSERT INTO coop_t7_guards SELECT NULL WHERE
          NOT EXISTS(SELECT 1 FROM coop_t7_runs WHERE id=? AND closed_at IS NULL)
          OR NOT EXISTS(SELECT 1 FROM coop_t7_members WHERE run_id=? AND uid=? AND ended_at IS NULL)`, run.id, run.id, uid),
        query(db, 'UPDATE coop_t7_members SET accepted_at=COALESCE(accepted_at,?) WHERE run_id=? AND uid=?', now, run.id, uid),
        query(db, `UPDATE coop_t7_runs SET started_at=? WHERE id=? AND started_at IS NULL
          AND NOT EXISTS(SELECT 1 FROM coop_t7_members WHERE run_id=? AND (accepted_at IS NULL OR ended_at IS NOT NULL))
          AND NOT EXISTS(SELECT 1 FROM coop_t7_members m LEFT JOIN players p ON p.account_id=m.uid
            LEFT JOIN saves s ON s.account_id=m.uid WHERE m.run_id=? AND
            (p.nick IS NULL OR p.banned<>0 OR s.save IS NULL OR json_extract(s.save,'$.created')<>m.lineage
            OR EXISTS(SELECT 1 FROM account_links WHERE google_id=m.uid)
            OR EXISTS(SELECT 1 FROM link_events WHERE tg_id=m.uid AND archived_created=m.lineage)))`, now, run.id, run.id, run.id)
      ]);
      const updated = await query(db, 'SELECT started_at FROM coop_t7_runs WHERE id=?', run.id).first();
      if (updated.started_at !== null) await directoryValue(env, 'commit-run', {
        room: run.room, uid: run.host, runId: run.id, startedAt: updated.started_at
      });
      return reply(200, { runId: run.id, startedAt: updated.started_at });
    }
    if (run.started_at === null) bad('not-started', 409);
    if (m[2] === 'observe') {
      if (!roster.includes(b.subject)) bad('not-participant', 403);
      const subject = await query(db, 'SELECT ended_at FROM coop_t7_members WHERE run_id=? AND uid=?', run.id, b.subject).first();
      const payload = observation(b.observation, Math.max(0, Math.min(now, subject.ended_at ?? now) - run.started_at));
      const previous = await query(db, `SELECT * FROM coop_t7_observations WHERE run_id=? AND reporter=? AND subject=?
        ORDER BY seq DESC LIMIT 1`, run.id, uid, b.subject).first();
      const duplicate = await query(db, `SELECT * FROM coop_t7_observations WHERE run_id=? AND reporter=? AND subject=?
        AND (seq=? OR checkpoint=?) LIMIT 1`, run.id, uid, b.subject, payload.seq, payload.checkpoint).first();
      if (duplicate) {
        if (duplicate.payload !== JSON.stringify(payload)) bad('observation-conflict', 409);
        return reply(200, { durable: true, seq: payload.seq });
      }
      if (previous) {
        if (payload.seq <= previous.seq) bad('sequence', 409);
        monotone(JSON.parse(previous.payload), payload);
      }
      const inserted = await query(db, `INSERT INTO coop_t7_observations SELECT ?,?,?,?,?,?,?
        WHERE COALESCE((SELECT MAX(seq) FROM coop_t7_observations WHERE run_id=? AND reporter=? AND subject=?),0)=?`,
        run.id, uid, b.subject, payload.seq, payload.checkpoint, JSON.stringify(payload), now,
        run.id, uid, b.subject, previous?.seq || 0).run();
      if (inserted.meta.changes !== 1) bad('retry-observation', 409);
      return reply(201, { durable: true, seq: payload.seq });
    }
    if (m[2] === 'claim') {
      const old = await query(db, 'SELECT receipt FROM coop_t7_receipts WHERE run_id=? AND uid=?', run.id, uid).first();
      if (old) return reply(200, JSON.parse(old.receipt));
      if (member.ended_at === null) bad('participation-active', 409);
      const rows = await all(query(db, 'SELECT * FROM coop_t7_observations WHERE run_id=? AND subject=?', run.id, uid));
      const result = reconcile(rows, roster, uid);
      if (result.status !== 'confirmed') return reply(202, result);
      // The accepted shared creditTx T7 adapter is a dependency, never a local-wallet fallback.
      bad('credit-adapter-pending', 503);
    }
    bad('not-found', 404);
  } catch (e) {
    // A concurrent winning claim is read on the next retry. Failed batches never acknowledge a grant.
    return reply(e.status || 503, { error: e.code || 'coop-rewards-unavailable' });
  }
}
