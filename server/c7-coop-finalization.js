import {bad,directoryValue} from '../workers/coop/common.js';
import {megaFence,sameMegaFence} from '../workers/coop/c7-mega-state.js';
import {MAX_TIME_S} from './plausible.js';

// C8 owns assembly into its reserved migration. This module never executes DDL.
export const COOP_FINALIZATION_DDL=`CREATE TABLE IF NOT EXISTS c8_coop_finalizations (
 room TEXT NOT NULL, run TEXT NOT NULL, finish_id TEXT NOT NULL,
 account_id TEXT NOT NULL, original_host TEXT NOT NULL, admission_id TEXT NOT NULL,
 payload_hash TEXT NOT NULL, fence_json TEXT NOT NULL, nonce TEXT NOT NULL,
 accepted_at INTEGER NOT NULL, PRIMARY KEY(room,run), UNIQUE(account_id,finish_id)
);`;
const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const capabilities=new WeakSet();
async function currentClaim(request,env,cfg,claimContext) {
  if (typeof claimContext?.readCurrent!=='function') bad('coop-claim-context-unavailable',503);
  const c=await claimContext.readCurrent(request,env);
  if (!c || c.db!==cfg.db || c.db!==env.DB || typeof c.account!=='string' ||
      !Number.isSafeInteger(c.created) || c.created<0 || !hash(c.lineage)) bad('coop-claim-context-unavailable',503);
  return c;
}
const sameClaim=(a,b)=>a.db===b.db&&a.account===b.account&&a.created===b.created&&a.lineage===b.lineage;
async function stage(env,body) {
  const res=await env.COOP_ROOMS.get(env.COOP_ROOMS.idFromName(body.room)).fetch('https://service.invalid/mega-finish-stage',{
    method:'POST',body:JSON.stringify(body)});
  const value=await res.json();if(!res.ok)bad(value.error||'coop-finish-stage-unavailable',res.status);
}

// C8 supplies normalized defeats and its sole current lineage resolver, never client-supplied hashes/rosters.
export async function prepareCoopFinalization(request,env,intent,{claimContext,cfg,identity}) {
  const keys=['room','runId','finishId','admissionId','elapsedMs','defeats'];
  if (!intent || Object.keys(intent).length!==keys.length || !keys.every(k=>Object.hasOwn(intent,k)) ||
      ![intent.room,intent.runId,intent.finishId,intent.admissionId].every(id) ||
      !Number.isSafeInteger(intent.elapsedMs)||intent.elapsedMs<0||intent.elapsedMs>MAX_TIME_S*1000 || typeof claimContext?.normalizeDefeats!=='function') bad('coop-finish-schema');
  const me=await identity(request,env,cfg,{beta:true,permit:true});
  const claim=await currentClaim(request,env,cfg,claimContext);
  if (claim.account!==me.uid) bad('identity-changed',409);
  const f=megaFence(await directoryValue(env,'check',{room:intent.room,uid:me.uid}),intent.runId);
  if (f.host!==me.uid) bad('host-only',403);
  const defeats=await claimContext.normalizeDefeats(intent.defeats,{elapsedMs:intent.elapsedMs});
  if (!Array.isArray(defeats) || defeats.some(d=>!Array.isArray(d)||d.length!==2||typeof d[0]!=='string'||!Number.isSafeInteger(d[1])||d[1]<0||d[1]>intent.elapsedMs)) bad('coop-finish-schema');
  const tuple=[1,me.uid,f.room,f.run,f.runKey,f.configVersion,f.rosterRevision,intent.finishId,intent.admissionId,intent.elapsedMs,defeats];
  const payloadHash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(tuple))))].map(v=>v.toString(16).padStart(2,'0')).join('');
  const claimBinding={account:claim.account,created:claim.created,lineage:claim.lineage};
  await stage(env,{room:f.room,uid:me.uid,run:f.run,fence:f,finishId:intent.finishId,admissionId:intent.admissionId,payloadHash,claim:claimBinding});
  const prepared={db:cfg.db,room:f.room,run:f.run,host:me.uid,finishId:intent.finishId,admissionId:intent.admissionId,payloadHash,
    fenceJson:JSON.stringify({native:f,claim:claimBinding}),acceptedAt:Date.now(),
    async preBatchFence(){
      const before=await currentClaim(request,env,cfg,claimContext);
      const requester=await identity(request,env,cfg,{beta:true,permit:false});
      const native=megaFence(await directoryValue(env,'check',{room:f.room,uid:requester.uid}),f.run);
      if (requester.uid!==me.uid || !sameClaim(claim,before) || !sameMegaFence(f,native)) bad('coop-finish-stale',409);
    }};
  await prepared.preBatchFence();
  Object.freeze(prepared);capabilities.add(prepared);return prepared;
}
export function coopFinalizationStatements(prepared,{nonce}) {
  if (!capabilities.has(prepared)||!id(nonce)) bad('coop-finish-capability',409);
  const p=prepared,args=[p.room,p.run,p.finishId,p.host,p.host,p.admissionId,p.payloadHash,p.fenceJson,nonce,p.acceptedAt];
  const columns='room,run,finish_id,account_id,original_host,admission_id,payload_hash,fence_json,nonce,accepted_at';
  const insert=p.db.prepare(`INSERT INTO c8_coop_finalizations (${columns}) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(room,run) DO NOTHING`).bind(...args);
  return {statements:[insert],winningPredicate:{
    sql:`EXISTS(SELECT 1 FROM c8_coop_finalizations WHERE room=? AND run=? AND finish_id=? AND account_id=? AND original_host=? AND admission_id=? AND payload_hash=? AND fence_json=? AND nonce=? AND accepted_at=?)`,args}};
}
export async function replayCoopFinalization(request,env,{room,runId,finishId},{claimContext,cfg,identity}) {
  if (![room,runId,finishId].every(id)) bad('coop-finish-schema');
  const me=await identity(request,env,cfg,{beta:true,permit:false});
  // Query the durable receipt BEFORE requiring a live Directory room/run.
  const row=await cfg.db.prepare('SELECT * FROM c8_coop_finalizations WHERE room=? AND run=?').bind(room,runId).first();
  if (!row) return null;
  const claim=await currentClaim(request,env,cfg,claimContext);
  if (claim.account!==me.uid || row.account_id!==claim.account || typeof claimContext.authorizeReplay!=='function' ||
      !await claimContext.authorizeReplay(row,claim)) bad('coop-finish-identity',409);
  const after=await currentClaim(request,env,cfg,claimContext);
  const requester=await identity(request,env,cfg,{beta:true,permit:false});
  if (!sameClaim(claim,after)||requester.uid!==me.uid) bad('coop-finish-identity',409);
  if (row.finish_id!==finishId) bad('coop-finish-conflict',409);
  return row; // Native receipt only; C8 independently replays its accepted typed claim outcome.
}
export async function completeCoopFinalization(request,env,selectors,options) {
  const row=await replayCoopFinalization(request,env,selectors,options);
  if (!row) bad('coop-finish-not-accepted',409);
  try {
    const view=await directoryValue(env,'check',{room:row.room,uid:row.account_id});
    if (view.run?.id!==row.run) return {native:row,cleanupPending:false}; // Never clear a replacement run.
    if (view.host!==row.original_host) return {native:row,cleanupPending:true};
    await directoryValue(env,'finish-run',{room:row.room,uid:row.account_id,runId:row.run,...(view.run.mv ? {mv:view.run.mv} : {})});
    return {native:row,cleanupPending:false};
  } catch(e) {return {native:row,cleanupPending:e.status!==404};}
}
