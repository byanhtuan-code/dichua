import { cloudConfig, sessionAccount, handleSave } from './pt-cloud.js';
import { fixTradedCopies } from './pt-trade.js';
import { SOLO_RUN_SCHEMA, SOLO_RUN_RECEIPTS_SCHEMA, SOLO_RUN_TTL_MS, soloRunEnabled, pruneSoloRuns } from './solo-run-policy.js';

// Leave room below the 2 MiB row ceiling for every metadata column and SQLite record overhead.
export const SOLO_SNAPSHOT_BYTES = 1024 * 1024;
export const SOLO_COMMAND_BYTES = 1792 * 1024;
const MAX_BYTES = SOLO_COMMAND_BYTES;
const id = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const token = () => [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, '0')).join('');
const hash = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(n => n.toString(16).padStart(2, '0')).join('');
const view = row => row?.phase === 'active' ? { runId: row.run_id, version: row.version,
  expiresAt: row.expires_at, snapshot: JSON.parse(row.snapshot) } : null;
export async function handleSoloRun(request, env, { now = Date.now(), cfg = cloudConfig(env) } = {}) {
  if (!soloRunEnabled(env)) return reply(404, { error: 'disabled' });
  if (!cfg.enabled) return reply(404, { error: 'disabled' });
  if (new URL(request.url).origin !== cfg.origin || request.method !== 'GET' && request.headers.get('Origin') !== cfg.origin) return reply(403, { error: 'origin' });
  try {
    const account = await sessionAccount(cfg, request.headers.get('Cookie'), now);
    if (!account) return reply(401, { error: 'signed-out' });
    const db = cfg.db;
    await db.prepare(SOLO_RUN_SCHEMA).run();
    await db.prepare(SOLO_RUN_RECEIPTS_SCHEMA).run();
    await db.prepare('CREATE INDEX IF NOT EXISTS solo_runs_expiry ON solo_runs(phase,expires_at)').run();
    // Bounded lazy purge: payloads expire independently of any client's clock or feature cache.
    await pruneSoloRuns(env,now);
    const read = () => db.prepare('SELECT * FROM solo_runs WHERE account_id=?').bind(account).first();
    const canonical = () => db.prepare('SELECT save,rev FROM saves WHERE account_id=?').bind(account).first();
    let row = await read();
    if(row?.phase==='active' && row.expires_at<=now) {
      await db.prepare("UPDATE solo_runs SET phase='expired',snapshot=NULL,nonce='' WHERE account_id=? AND phase='active' AND expires_at<=?").bind(account,now).run();
      row=await read();
    }
    const owner=(await hash('pt-history:v1:'+account)).slice(0,32);
    if (request.method === 'GET') return reply(200, { run: view(row), owner });
    if (request.method !== 'POST') return reply(405, { error: 'method' });
    if (Number(request.headers.get('Content-Length')) > MAX_BYTES) return reply(413, { error: 'too-large' });
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_BYTES) return reply(413, { error: 'too-large' });
    let body; try { body = JSON.parse(text); } catch { return reply(400, { error: 'body' }); }
    const { action, operation, runId, version, nonce, snapshot } = body || {};
    if(snapshot && new TextEncoder().encode(JSON.stringify(snapshot)).length>SOLO_SNAPSHOT_BYTES)return reply(413,{error:'too-large'});
    if(body.owner && body.owner!==owner)return reply(409,{error:'identity'});
    if (!['begin','acquire','checkpoint','end'].includes(action) || !id(operation) || !id(runId)) return reply(400, { error: 'command' });
    const digest = await hash(text);
    if(row?.run_id===runId && row.phase==='expired')return reply(409,{error:'expired'});
    if (row?.run_id === runId && row.operation === operation) {
      if (row.digest !== digest) return reply(409, { error: 'operation-reused' });
      const current = await canonical();
      return reply(200, { run: view(row), nonce: row.nonce, ended: row.phase === 'ended', save: current && JSON.parse(current.save), rev: current?.rev });
    }
    const current = await canonical();
    if (!current) return reply(409, { error: 'save-required' });
    const save = JSON.parse(current.save);
    if (action === 'begin' || action === 'checkpoint') {
      if (snapshot?.v !== 1 || snapshot.mode !== 'ordinary-solo' || !Number.isSafeInteger(snapshot.created) || snapshot.created !== Number(save.created) ||
          !Number.isFinite(snapshot.time) || snapshot.time < 0 || snapshot.time > 3600 ||
          !Number.isSafeInteger(snapshot.dex) || !(Array.isArray(snapshot.graph?.nodes) && snapshot.graph.nodes.length <= 100000 ||
            snapshot.graph?.encoding==='gzip-base64' && typeof snapshot.graph.data==='string' && snapshot.graph.data.length<=1024*1024)) return reply(400, { error: 'snapshot' });
    }
    if (action === 'begin') {
      if (body.rev !== current.rev) return reply(409, { error: 'revision' });
      const result = await db.prepare(`INSERT INTO solo_runs(account_id,run_id,version,nonce,phase,snapshot,expires_at,operation,digest,save_rev,updated_at)
        SELECT ?,?,1,?,'active',?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM saves WHERE account_id=? AND rev=?)
        ON CONFLICT(account_id) DO UPDATE SET run_id=excluded.run_id,version=1,nonce=excluded.nonce,phase='active',snapshot=excluded.snapshot,
        expires_at=excluded.expires_at,operation=excluded.operation,digest=excluded.digest,save_rev=excluded.save_rev,updated_at=excluded.updated_at WHERE solo_runs.phase!='active'`)
        .bind(account,runId,token(),JSON.stringify(snapshot),now+SOLO_RUN_TTL_MS,operation,digest,current.rev,now,account,current.rev).run();
      if (result.meta?.changes !== 1) return reply(409, { error: 'active-run' });
    } else {
      if (!row || row.phase !== 'active' || row.run_id !== runId || row.version !== version) return reply(409, { error: 'stale-run' });
      if (action === 'acquire') {
        const result = await db.prepare("UPDATE solo_runs SET version=version+1,nonce=?,operation=?,digest=?,updated_at=? WHERE account_id=? AND run_id=? AND version=? AND phase='active' AND expires_at>?")
          .bind(token(),operation,digest,now,account,runId,version,now).run();
        if (result.meta?.changes !== 1) return reply(409, { error: 'stale-run' });
      } else {
        if (nonce !== row.nonce || body.rev !== current.rev || Number(body.save?.created) !== Number(save.created)) return reply(409, { error: 'stale-run' });
        if (action === 'checkpoint' && snapshot.time < JSON.parse(row.snapshot).time) return reply(409, { error: 'rewind' });
        // Existing ordinary save validation, trade corrections, Limited merges and economy fences stay authoritative.
        // Its revision write and the slot transition are one D1 transaction, never an ACK followed by a second write.
        const guarded = `EXISTS(SELECT 1 FROM solo_runs WHERE account_id=? AND run_id=? AND version=? AND nonce=? AND phase='active' AND expires_at>?)`;
        const args = [account,runId,version,nonce,now];
        const headers = new Headers(request.headers); headers.delete('Content-Length');
        const response = await handleSave(new Request(cfg.origin + '/api/save', { method: 'PUT', headers,
          body: JSON.stringify({ rev: body.rev, save: body.save }) }), cfg, { now, env, fix: fixTradedCopies,
          soloWrite: async () => ({ pending: false, sql: guarded, args,
            after: rev => [db.prepare(`UPDATE solo_runs SET version=version+1,phase=?,snapshot=?,expires_at=?,operation=?,digest=?,save_rev=?,updated_at=?
              WHERE account_id=? AND run_id=? AND version=? AND nonce=? AND phase='active' AND changes()=1`)
              .bind(action==='end'?'ended':'active',action==='end'?null:JSON.stringify(snapshot),now+SOLO_RUN_TTL_MS,operation,digest,rev,now,account,runId,version,nonce),
              ...(action==='end'?[db.prepare(`INSERT OR IGNORE INTO solo_run_receipts(account_id,run_id,operation,save_rev,finished_at)
                SELECT account_id,run_id,operation,save_rev,updated_at FROM solo_runs WHERE account_id=? AND run_id=? AND operation=? AND phase='ended'`)
                .bind(account,runId,operation)]:[])]
          }) });
        if (!response.ok) return response;
      }
    }
    row = await read();
    const saved = await canonical();
    return reply(200, { run: view(row), nonce: row.nonce, ended: row.phase === 'ended', save: JSON.parse(saved.save), rev: saved.rev });
  } catch { return reply(503, { error: 'unavailable' }); }
}
