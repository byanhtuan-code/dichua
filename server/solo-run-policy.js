// DRAFT retention. Expired snapshots cannot be resumed; receipts outlive their payloads.
export const SOLO_RUN_TTL_MS = 5 * 86400000;
export const SOLO_RUN_SCHEMA = `CREATE TABLE IF NOT EXISTS solo_runs (
  account_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, version INTEGER NOT NULL,
  nonce TEXT NOT NULL, phase TEXT NOT NULL CHECK(phase IN ('active','ended','expired')),
  snapshot TEXT, expires_at INTEGER NOT NULL, operation TEXT NOT NULL,
  digest TEXT NOT NULL, save_rev INTEGER NOT NULL, updated_at INTEGER NOT NULL
)`;
export const soloRunEnabled = env => env?.SOLO_RUN_SAVE_ENABLED === 'true';
// Coop history is already nonrewarding. Every unmarked ordinary delivery needs manual review after activation.
export async function soloHistoryNeedsQuarantine(db,account,env,body) {
  if(body.soloRunId || body.mode==='coop')return false;
  if(soloRunEnabled(env))return true;
  // Turning the rollout off must not turn a previously quarantined replay into a rewarded legacy run.
  try {return !!await db.prepare('SELECT 1 AS present FROM solo_history_quarantine WHERE account_id=? LIMIT 1').bind(account).first();}
  catch(error) {if(/no such table: solo_history_quarantine/.test(String(error?.message)))return false;throw error;}
}
export const SOLO_RUN_RECEIPTS_SCHEMA = `CREATE TABLE IF NOT EXISTS solo_run_receipts (
  account_id TEXT NOT NULL, run_id TEXT NOT NULL, operation TEXT NOT NULL,
  save_rev INTEGER NOT NULL, finished_at INTEGER NOT NULL, history_id INTEGER,
  PRIMARY KEY(account_id,run_id)
)`;
export async function pruneSoloRuns(env, now = Date.now()) {
  if (!soloRunEnabled(env) || !env.DB) return 0;
  try {
    const r=await env.DB.prepare("UPDATE solo_runs SET phase='expired',snapshot=NULL,nonce='' WHERE account_id IN (SELECT account_id FROM solo_runs WHERE phase='active' AND expires_at<=? LIMIT 100)").bind(now).run();
    return r.meta?.changes || 0;
  } catch(e) { if(/no such table: solo_runs/.test(String(e?.message)))return 0;throw e; }
}

// Flag OFF on an account that never held a slot or receipt: a soloRunId field is ignored, exactly as before the port.
export async function soloAccountUsed(db,account) {
  try {
    if(await db.prepare('SELECT 1 AS present FROM solo_runs WHERE account_id=? LIMIT 1').bind(account).first())return true;
    return !!await db.prepare('SELECT 1 AS present FROM solo_run_receipts WHERE account_id=? LIMIT 1').bind(account).first();
  } catch(e) {if(/no such table: solo_run/.test(String(e?.message)))return false;throw e;}
}

export async function soloHistoryFence(db,account,body,now = Date.now()) {
  const clear={pending:false,sql:'1',args:[],receipt:null};
  if(body.mode && body.mode!=='classic')return body.soloRunId?{...clear,pending:true}:clear;
  try {
    if(body.soloRunId) {
      if(!/^[a-f0-9]{32}$/.test(body.soloRunId) || body.rid!==body.soloRunId)return {...clear,pending:true};
      const receipt=await db.prepare('SELECT history_id FROM solo_run_receipts WHERE account_id=? AND run_id=?').bind(account,body.soloRunId).first();
      if(!receipt)return {...clear,pending:true};
      return {pending:false,receipt,sql:'EXISTS(SELECT 1 FROM solo_run_receipts WHERE account_id=? AND run_id=? AND history_id IS NULL)',args:[account,body.soloRunId]};
    }
    // An unmarked cached tab cannot resubmit a saved run under a fresh legacy history id after it was settled.
    const slot=await db.prepare('SELECT phase,expires_at FROM solo_runs WHERE account_id=?').bind(account).first();
    if(slot && slot.phase!=='expired' && slot.expires_at>now)return {...clear,pending:true};
    const receipt=await db.prepare('SELECT 1 AS present FROM solo_run_receipts WHERE account_id=? LIMIT 1').bind(account).first();
    if(receipt)return {...clear,pending:true};
    return {pending:false,receipt:null,sql:"NOT EXISTS(SELECT 1 FROM solo_runs WHERE account_id=? AND phase!='expired' AND expires_at>?) AND NOT EXISTS(SELECT 1 FROM solo_run_receipts WHERE account_id=?)",args:[account,now,account]};
  } catch(e) {if(/no such table: solo_run/.test(String(e?.message)))return body.soloRunId?{...clear,pending:true}:clear;throw e;}
}

// Missing additive schema is compatible with an old deployment. Other faults fail closed.
export async function soloRunFence(db, account, now = Date.now()) {
  try {
    const row = await db.prepare('SELECT run_id,phase,expires_at FROM solo_runs WHERE account_id=?').bind(account).first();
    return row?.phase === 'active' && row.expires_at > now ? { pending: true, sql: '0', args: [] } : {
      pending: false, sql: "NOT EXISTS(SELECT 1 FROM solo_runs WHERE account_id=? AND phase='active' AND expires_at>?)", args: [account,now]
    };
  } catch (e) {
    if (/no such table: solo_runs/.test(String(e?.message))) return { pending: false, sql: '1', args: [] };
    throw e;
  }
}

export async function soloWriterFence(db,account,header,now = Date.now()) {
  try {
    const slot=await db.prepare("SELECT run_id,version,nonce FROM solo_runs WHERE account_id=? AND phase='active' AND expires_at>?").bind(account,now).first();
    let lease;try{lease=JSON.parse(header);}catch{lease=null;}
    const matches=lease?.runId===slot?.run_id && lease?.version===slot?.version && lease?.nonce===slot?.nonce;
    return {pending:!!slot&&!matches,sql:"(NOT EXISTS(SELECT 1 FROM solo_runs WHERE account_id=? AND phase='active' AND expires_at>?) OR EXISTS(SELECT 1 FROM solo_runs WHERE account_id=? AND phase='active' AND expires_at>? AND run_id=? AND version=? AND nonce=?))",
      args:[account,now,account,now,lease?.runId||'',lease?.version||0,lease?.nonce||'']};
  } catch(e) {if(/no such table: solo_runs/.test(String(e?.message)))return {pending:false,sql:'1',args:[]};throw e;}
}
