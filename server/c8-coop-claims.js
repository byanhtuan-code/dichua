import {regionalMegaBossStatement} from './c8-mega-typed-ledger.js';
// HOST typed credit and signed participant history. Native C7 authority and C8 credit use ONE DB batch.
import {gameContext,playerRow} from './pt-game.js';
import {megaClaimBinding,MEGA_ADMISSION_CAPACITY,MEGA_ADMISSION_SLOT_MS} from './c8-mega-claims.js';
import {readNativeCoopParticipation,prepareNativeCoopFinalization,replayNativeCoopFinalization,completeNativeCoopFinalization} from './pt-coop.js';
import {coopFinalizationStatements} from './c7-coop-finalization.js';
import {directoryValue} from '../workers/coop/common.js';
import {selectMegaEncounter} from './c8-mega-encounter-policy.js';
import {originLinkState} from './c8-coop-provenance.js';
import {MEMBER_FACT_ROWS} from './c8-coop-member-facts.js';
import catalog from './c8-mega-enemy-catalog.json' with {type:'json'};
const ID=/^[a-f0-9]{32}$/,POLICY='policy-accepted-client-claim/1',MAX=122,capabilities=new WeakSet();
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===[...keys].sort().join('|');
const hash=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(n=>n.toString(16).padStart(2,'0')).join('');
const random=()=>crypto.randomUUID().replaceAll('-','');
function fail(code,status=409){throw Object.assign(Error(code),{code,status});}
// Installed by migrations 0021 and 0024. Request paths only verify their schema dependencies.
const COOP_CLAIM_READS=Object.freeze([
  ['c8_coop_admission_bindings','admission,account_id,original_subject,room,run,parent_key,native_json'],
  ['c8_coop_claim_receipts','admission,account_id,original_subject,save_created,room,run,finish_id,payload_hash,native_nonce,receipt,source_earned,accepted_at'],
  ['c8_coop_participants','admission,account_id,original_subject,save_created,room,run,parent_key,member_epoch,admitted_at,native_json'],
  ['c8_coop_encounter_participants','instance,participant_admission,account_id,original_subject,save_created,room,run,host_admission,issued_at,native_json'],
  ['c8_coop_finalizations','room,run,finish_id,account_id,original_host,admission_id,payload_hash,fence_json,nonce,accepted_at'],
  ['c8_coop_member_rights','admission,account_id,original_subject,save_created,room,run,origin_links,state,cancel_reason,cancelled_at,ownership,choice_ref,claim_id,claim_lineage,claimed_at'],
  ['c8_coop_choice_proofs','id,admission,account_id,original_subject,from_account,to_account,native_kind,native_id,choice,canonical,chosen_source,losing_source,archive_id,at'],
  ['c8_coop_member_claims','admission,account_id,original_subject,save_created,room,run,claim_id,claim_lineage,owner_proof,shared_admission,host_nonce,host_hash,facts_json,receipt,source_earned,accepted_at'],
  ['c8_mega_admissions','id,account_id,original_subject,save_created,lineage,request_id,mode,region,catalog_revision,policy_revision,started_at,state,encounter_rev,finish_id,payload_hash,native_nonce,native_run_id'],
  ['c8_mega_encounters','id,admission,entry_id,kind,native_slot,spawn_sim_ms,descriptor,issued_at'],
  ['event_claims','event,account_id,kind,key,reward,at']
]);
export async function ensureCoopMegaClaimsSchema(db){
  try{
    for(const [table,columns] of COOP_CLAIM_READS)await db.prepare(`SELECT ${columns} FROM ${table} LIMIT 0`).all();
    const index=await db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='c8_coop_participant_instances' AND tbl_name='c8_coop_encounter_participants'").first();
    if(!index)fail('c8-coop-claims-schema',503);
  }catch{fail('c8-coop-claims-schema',503);}
}
async function current(request,env){
  const c=await gameContext(request,env,Date.now());if(c.error||!c.account||c.db!==env.DB)fail('identity',401);
  const profile=await playerRow(c.db,c.account);if(!profile||profile.banned)fail('profile-required',403);
  const bound=await megaClaimBinding(c.db,c.account);
  return {db:c.db,account:c.account,created:bound.created,lineage:await hash(bound.lineage),bound};
}
// Probe before publishing a native run. This never allocates an admission or a reward.
export async function coopMegaJournalAvailable(db,account){
  try {
    if (!db || typeof account!=='string' || !account) return false;
    await megaClaimBinding(db,account);
    await ensureCoopMegaClaimsSchema(db);
    return true;
  } catch { return false; }
}
function normalize(defeats,{elapsedMs}){
  if(!Array.isArray(defeats)||defeats.length>MAX)fail('bad-defeat',400);
  const seen=new Set();return defeats.map(d=>{
    if(!exact(d,['instance','defeatedAtMs'])||!ID.test(d.instance)||seen.has(d.instance)||!Number.isSafeInteger(d.defeatedAtMs)||d.defeatedAtMs<0||d.defeatedAtMs>elapsedMs)fail('bad-defeat',400);
    seen.add(d.instance);return [d.instance,d.defeatedAtMs];
  }).sort((a,b)=>a[0].localeCompare(b[0]));
}
const parentKey=f=>JSON.stringify([f.room,f.host,f.run,f.runKey,f.configVersion,f.rosterRevision,f.startedAt,f.members.map(m=>m.uid).sort()]);
const selectors=i=>({room:i.room,runId:i.runId,finishId:i.finishId});
export function coopMegaClaimContext(){return {
  readCurrent:current,normalizeDefeats:normalize,
  async authorizeReplay(row,c){
    const r=await c.db.prepare(`SELECT r.* FROM c8_coop_claim_receipts r JOIN c8_mega_admissions a ON a.id=r.admission
      WHERE r.admission=? AND r.account_id=? AND a.account_id=r.account_id AND a.state='accepted' AND a.save_created=?
      AND a.save_created=r.save_created AND a.original_subject=r.original_subject AND a.finish_id=r.finish_id
      AND a.native_nonce=r.native_nonce AND a.payload_hash=r.payload_hash`).bind(row.admission_id,c.account,c.created).first();
    return !!r&&r.room===row.room&&r.run===row.run&&r.finish_id===row.finish_id&&r.payload_hash===row.payload_hash&&r.native_nonce===row.nonce&&r.original_subject===row.original_host;
  }
};}
async function nativeHost(request,env,room,runId,c){
  const f=await readNativeCoopParticipation(request,env,{room,runId});
  if(f.member!==c.account||f.host!==c.account)fail('host-only',403);return f;
}
async function admission(db,account,id){return db.prepare(`SELECT a.*,b.room,b.run,b.parent_key,b.native_json FROM c8_mega_admissions a
  JOIN c8_coop_admission_bindings b ON b.admission=a.id AND b.account_id=a.account_id WHERE a.id=? AND a.account_id=?`).bind(id,account).first();}
// Revision metadata belongs to the stored HOST admission, including a repeat from an older catalog.
function publicHostAdmission(a){
  if(!a)fail('admission');
  return {id:a.id,created:a.save_created,mode:a.mode,region:a.region,state:a.state,catalogRevision:a.catalog_revision,policyRevision:a.policy_revision};
}
/* A guest right without facts is recoverable only after the matching host admission is final. A newer run or a
   closed directory room alone does not settle a delayed host claim. Unknown host state keeps the right open until
   the normal slot cutoff. Repeat this predicate in the atomic UPDATE so selection alone cannot retire a live right. */
const MEMBER_HOST_FINAL = `EXISTS(SELECT 1 FROM c8_coop_participants p
  JOIN c8_coop_admission_bindings b ON b.room=p.room AND b.run=p.run AND b.parent_key=p.parent_key
  JOIN c8_mega_admissions h ON h.id=b.admission AND h.account_id=b.account_id
  WHERE p.admission=r.admission AND p.account_id=r.account_id AND p.save_created=r.save_created
    AND p.room=r.room AND p.run=r.run AND h.mode='coop-host' AND h.state IN ('accepted','cancelled')
    AND h.original_subject=json_extract(p.native_json,'$.host'))`;
async function recoverMemberSlot(db,account,created,slot,now){
  const old=await db.prepare(`SELECT r.admission FROM c8_coop_member_rights r
    JOIN c8_mega_admissions a ON a.id=r.admission AND a.account_id=r.account_id AND a.save_created=r.save_created
    WHERE r.account_id=? AND r.original_subject=? AND r.save_created=? AND r.state='open'
      AND a.mode='coop-member' AND a.state='admitted' AND a.started_at>?
      AND NOT EXISTS(${MEMBER_FACT_ROWS}) AND ${MEMBER_HOST_FINAL}
    ORDER BY a.started_at ASC,a.id ASC LIMIT 1`).bind(account,account,created,slot).first();
  if(!old)return false;
  await db.batch([
    db.prepare(`UPDATE c8_coop_member_rights AS r SET state='cancelled',cancel_reason='slot-recovered',cancelled_at=?
      WHERE r.admission=? AND r.account_id=? AND r.original_subject=? AND r.state='open' AND NOT EXISTS(${MEMBER_FACT_ROWS}) AND ${MEMBER_HOST_FINAL}`)
      .bind(now,old.admission,account,account),
    db.prepare(`UPDATE c8_mega_admissions SET state='cancelled'
      WHERE id=? AND account_id=? AND mode='coop-member' AND state='admitted'
      AND EXISTS(SELECT 1 FROM c8_coop_member_rights WHERE admission=? AND state='cancelled' AND cancel_reason='slot-recovered')`)
      .bind(old.admission,account,old.admission)
  ]);
  const right=await db.prepare('SELECT state FROM c8_coop_member_rights WHERE admission=? AND account_id=?').bind(old.admission,account).first();
  return right?.state==='cancelled';
}
async function startCoopAdmission(request,env,input,participant,recovered=false){
  if(!exact(input,['room','runId','requestId','created'])||![input.room,input.runId,input.requestId].every(x=>ID.test(x)))fail('admission',400);
  input=Object.freeze({...input});
  const c=await current(request,env);if(input.created!==c.created)fail('admission',400);await ensureCoopMegaClaimsSchema(c.db);
  // A pagehide rollback may have closed the native room before the old journal recovered a lost reply.
  // Only a cancelled admission with this exact durable request may bypass the live native fence.
  if(!participant){
    const cancelled=await c.db.prepare(`SELECT a.* FROM c8_mega_admissions a JOIN c8_coop_admission_bindings b ON b.admission=a.id
      WHERE b.account_id=? AND b.room=? AND b.run=? AND a.request_id=? AND a.save_created=? AND a.lineage=? AND a.mode='coop-host' AND a.state='cancelled'`)
      .bind(c.account,input.room,input.runId,input.requestId,c.created,c.bound.lineage).first();
    if(cancelled)return {ok:true,admission:publicHostAdmission(cancelled),repeat:true};
  }
  const f=participant?await readNativeCoopParticipation(request,env,{room:input.room,runId:input.runId}):await nativeHost(request,env,input.room,input.runId,c),key=parentKey(f),mode=participant?'coop-member':'coop-host';
  if(f.member!==c.account||(participant&&f.host===c.account))fail('participant-role',403);
  const view=await directoryValue(env,'check',{room:f.room,uid:c.account});
  if(!catalog.policy.regions.includes(view.region))fail('region',409);
  const old=await c.db.prepare('SELECT admission FROM c8_coop_admission_bindings WHERE account_id=? AND room=? AND run=?').bind(c.account,f.room,f.run).first();
  if(old){const a=await admission(c.db,c.account,old.admission);if(a.mode!==mode||a.save_created!==c.created||a.lineage!==c.bound.lineage||a.parent_key!==key)fail('admission');
    if(participant&&!await c.db.prepare('SELECT admission FROM c8_coop_participants WHERE admission=? AND account_id=?').bind(a.id,c.account).first())fail('participation-missing');
    return {ok:true,admission:participant?{id:a.id,created:a.save_created,mode:a.mode,region:a.region,state:a.state}:publicHostAdmission(a),...(participant?{participationRecorded:true}:{}),repeat:true};}
  const after=participant?await readNativeCoopParticipation(request,env,{room:f.room,runId:f.run}):await nativeHost(request,env,f.room,f.run,c);if(parentKey(after)!==key||after.member!==c.account)fail('coop-finish-stale');
  const slot=Date.now()-MEGA_ADMISSION_SLOT_MS;
  const id=random(),statements=[
    c.db.prepare(`INSERT INTO c8_mega_admissions(id,account_id,original_subject,save_created,lineage,request_id,mode,region,catalog_revision,policy_revision,started_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${c.bound.sql} AND (SELECT COUNT(*) FROM c8_mega_admissions WHERE account_id=? AND save_created=? AND state='admitted' AND started_at>?)<${MEGA_ADMISSION_CAPACITY}`)
      .bind(id,c.account,c.account,c.created,c.bound.lineage,input.requestId,mode,view.region,catalog.revision,POLICY,f.startedAt,...c.bound.args,c.account,c.created,slot),
    c.db.prepare("INSERT INTO c8_coop_admission_bindings VALUES(?,?,?,?,?,json(CASE WHEN changes()=1 THEN ? ELSE 'c8-coop-admit-cas' END),?)")
      .bind(id,c.account,c.account,f.room,f.run,key,JSON.stringify(after))
  ];
  if(participant)statements.push(c.db.prepare('INSERT INTO c8_coop_participants VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,c.account,c.account,c.created,f.room,f.run,key,after.memberEpoch,Date.now(),JSON.stringify(after)));
  if(participant)statements.push(c.db.prepare('INSERT INTO c8_coop_member_rights(admission,account_id,original_subject,save_created,room,run,origin_links) VALUES(?,?,?,?,?,?,?)').bind(id,c.account,c.account,c.created,f.room,f.run,originLinkState(c.bound)));
  try{await c.db.batch(statements);}catch(e){
    const won=await c.db.prepare('SELECT admission FROM c8_coop_admission_bindings WHERE account_id=? AND room=? AND run=?').bind(c.account,f.room,f.run).first();
    if(won)return startCoopAdmission(request,env,input,participant);
    const slot=Date.now()-MEGA_ADMISSION_SLOT_MS;
    const n=await c.db.prepare("SELECT COUNT(*) n FROM c8_mega_admissions WHERE account_id=? AND save_created=? AND state='admitted' AND started_at>?").bind(c.account,c.created,slot).first();
    if(n.n>=MEGA_ADMISSION_CAPACITY){
      if(participant&&!recovered&&await recoverMemberSlot(c.db,c.account,c.created,slot,Date.now()))
        return startCoopAdmission(request,env,input,participant,true);
      fail('pending-limit');
    }
    throw e;
  }
  if(!participant){
    // Cover an admission batch racing pagehide: either rollback sees this row after closing the room,
    // or this post-write check sees the closed room and cancels the late row itself.
    try{await nativeHost(request,env,f.room,f.run,c);}catch(e){
      if(['mega-run-stale','mega-binding-stale','no-room','not-member'].includes(e.code))
        await cancelCoopMegaHostAdmission(request,env,{admission:id});
      throw e;
    }
  }
  return {ok:true,admission:participant?{id,created:c.created,mode,region:view.region,state:'admitted'}:publicHostAdmission(await admission(c.db,c.account,id)),...(participant?{participationRecorded:true}:{}),repeat:false};
}
export const startCoopMegaAdmission=(request,env,input)=>startCoopAdmission(request,env,input,false);
export const admitCoopMegaParticipant=(request,env,input)=>startCoopAdmission(request,env,input,true);
/* An unfinished host admission holds one of the five slots of its save line (c8-mega-claims.js). Only a client that
   knows its run never reached a finish may cancel it: the UPDATE itself refuses once a coop receipt or a native
   finalization exists, so a finish that won the race is never overwritten. A cancelled admission keeps the solo rule:
   a finish that arrives afterwards is refused and credits nothing. Nothing is deleted and no reward is recalculated. */
export async function cancelCoopMegaHostAdmission(request,env,input){
  if(!exact(input,['admission'])||!ID.test(input.admission||''))fail('cancel-admission',400);
  const c=await current(request,env);await ensureCoopMegaClaimsSchema(c.db);
  const a=await admission(c.db,c.account,input.admission);
  if(!a||a.save_created!==c.created||a.lineage!==c.bound.lineage)fail('admission');
  if(a.mode==='coop-member')fail('participant-cancel-required',403);
  if(a.mode!=='coop-host')fail('host-only',403);
  if(a.state==='cancelled')return {ok:true,cancelled:true,admission:publicHostAdmission(a),repeat:true};
  if(a.state!=='admitted')fail('claim-finalized');
  const changed=await c.db.prepare(`UPDATE c8_mega_admissions SET state='cancelled' WHERE id=? AND account_id=? AND save_created=? AND lineage=? AND mode='coop-host' AND state='admitted'
    AND NOT EXISTS(SELECT 1 FROM c8_coop_claim_receipts WHERE admission=? AND account_id=?)
    AND NOT EXISTS(SELECT 1 FROM c8_coop_finalizations WHERE admission_id=? AND account_id=?)
    AND ${c.bound.sql}`).bind(a.id,c.account,c.created,c.bound.lineage,a.id,c.account,a.id,c.account,...c.bound.args).run();
  const settled=await admission(c.db,c.account,a.id);
  if(settled?.state==='cancelled')return {ok:true,cancelled:true,admission:publicHostAdmission(settled),repeat:!changed.meta?.changes};
  if(settled?.state==='accepted')fail('claim-finalized');
  if(settled?.state==='admitted'){
    const receipt=await c.db.prepare('SELECT admission FROM c8_coop_claim_receipts WHERE admission=? AND account_id=?').bind(a.id,c.account).first();
    const staged=await c.db.prepare('SELECT admission_id FROM c8_coop_finalizations WHERE admission_id=? AND account_id=?').bind(a.id,c.account).first();
    fail(receipt||staged?'claim-finalized':'admission-state');
  }
  fail('admission-state');
}
// One unload request owns both sides of an unentered native start. It never accepts a reward claim.
export async function abandonCoopMegaHostStart(request,env,input){
  if(!exact(input,['room','runId','key','created'])||!ID.test(input.room)||(input.runId!==null&&!ID.test(input.runId))||
      typeof input.key!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(input.key))fail('abandon-start',400);
  const c=await current(request,env);if(input.created!==c.created)fail('admission',400);
  await ensureCoopMegaClaimsSchema(c.db);
  if(input.runId===null){
    // Serialize release with prepare itself, including a prepare request that arrives after this unload.
    try{await directoryValue(env,'abandon-prepare',{room:input.room,uid:c.account,key:input.key});}
    catch(e){if(!['no-room','not-member'].includes(e.code))throw e;}
    return {ok:true,released:true,cancelled:false};
  }
  let view;
  try{view=await directoryValue(env,'check',{room:input.room,uid:c.account});}
  catch(e){if(!['no-room','not-member'].includes(e.code))throw e;}
  if(view?.run?.id===input.runId){
    if(view.host!==c.account)fail('host-only',403);
    if(view.run.key!==input.key)fail('mega-run-stale');
    await directoryValue(env,view.run.startedAt===undefined?'cancel-run':'finish-run',
      {room:input.room,uid:c.account,runId:input.runId,...(view.run.mv ? {mv:view.run.mv} : {})});
  }
  const bound=await c.db.prepare("SELECT a.id,b.native_json FROM c8_mega_admissions a JOIN c8_coop_admission_bindings b ON b.admission=a.id WHERE b.account_id=? AND b.room=? AND b.run=? AND a.save_created=? AND a.lineage=? AND a.mode='coop-host'")
    .bind(c.account,input.room,input.runId,c.created,c.bound.lineage).first();
  if(!bound)return {ok:true,released:true,cancelled:false};
  if(JSON.parse(bound.native_json).runKey!==input.key)fail('mega-run-stale');
  try{
    const answer=await cancelCoopMegaHostAdmission(request,env,{admission:bound.id});
    return {ok:true,released:true,cancelled:answer.cancelled};
  }catch(e){if(e.code==='claim-finalized')return {ok:true,released:true,cancelled:false,reason:'finish-retained'};throw e;}
}
export async function issueCoopMegaEncounter(request,env,input){
  if(!exact(input,['admission','entryId','kind','nativeSlot','spawnSimTimeMs'])||![input.admission,input.entryId].every(x=>ID.test(x))||!['ordinary','rift'].includes(input.kind)||!Number.isSafeInteger(input.nativeSlot)||input.nativeSlot<1)fail('encounter',400);
  const c=await current(request,env);await ensureCoopMegaClaimsSchema(c.db);const a=await admission(c.db,c.account,input.admission);
  if(!a||a.mode!=='coop-host'||a.state!=='admitted'||a.save_created!==c.created||a.lineage!==c.bound.lineage)fail('admission');
  const f=await nativeHost(request,env,a.room,a.run,c);if(parentKey(f)!==a.parent_key)fail('admission');
  const old=await c.db.prepare('SELECT * FROM c8_mega_encounters WHERE admission=? AND entry_id=?').bind(a.id,input.entryId).first();
  if(old){if(old.kind!==input.kind||old.native_slot!==input.nativeSlot||old.spawn_sim_ms!==input.spawnSimTimeMs)fail('request-reused');return {ok:true,instance:old.id,descriptor:JSON.parse(old.descriptor),repeat:true};}
  const rows=(await c.db.prepare('SELECT * FROM c8_mega_encounters WHERE admission=? ORDER BY issued_at,id').bind(a.id).all()).results||[];
  if(a.catalog_revision!==catalog.revision||rows.length>=MAX||!Number.isSafeInteger(input.spawnSimTimeMs)||input.spawnSimTimeMs<0||input.spawnSimTimeMs>3600000||input.spawnSimTimeMs>Date.now()-a.started_at+10000||rows.some(r=>r.spawn_sim_ms>input.spawnSimTimeMs))fail('spawn-time');
  const previous=rows.filter(r=>r.kind===input.kind),slots=catalog.policy.bossSlots.filter(s=>s>=catalog.policy.from).filter((s,i)=>i%catalog.policy.every===0);
  if(input.nativeSlot!==(input.kind==='ordinary'?slots[previous.length]:previous.length+1))fail('slot-order');
  const save=await c.db.prepare('SELECT save FROM saves WHERE account_id=?').bind(c.account).first();
  const descriptor=selectMegaEncounter({...input,region:a.region,usedForms:rows.map(r=>JSON.parse(r.descriptor)).filter(d=>d.kind==='ordinary'&&d.mega).map(d=>d.key),legends:JSON.parse(save.save).legends||{}}),instance=random();
  const after=await nativeHost(request,env,a.room,a.run,c);if(parentKey(after)!==a.parent_key)fail('coop-finish-stale');
  const issuedAt=Date.now(),statements=[c.db.prepare(`UPDATE c8_mega_admissions SET encounter_rev=encounter_rev+1 WHERE id=? AND account_id=? AND state='admitted' AND encounter_rev=? AND ${c.bound.sql}`).bind(a.id,c.account,a.encounter_rev,...c.bound.args),
    c.db.prepare("INSERT INTO c8_mega_encounters VALUES(?,?,?,?,?,?,json(CASE WHEN changes()=1 THEN ? ELSE 'c8-coop-entry-cas' END),?)").bind(instance,a.id,input.entryId,input.kind,input.nativeSlot,input.spawnSimTimeMs,JSON.stringify(descriptor),issuedAt),
    c.db.prepare(`INSERT INTO c8_coop_encounter_participants
      SELECT ?,p.admission,p.account_id,p.original_subject,p.save_created,p.room,p.run,?,?,? FROM c8_coop_participants p
      JOIN c8_mega_admissions a ON a.id=p.admission AND a.account_id=p.account_id AND a.save_created=p.save_created AND a.original_subject=p.original_subject
      WHERE p.room=? AND p.run=? AND p.parent_key=? AND p.admitted_at<=? AND a.mode='coop-member' AND a.state='admitted'
      AND p.account_id IN (SELECT json_extract(value,'$.uid') FROM json_each(?))`)
      .bind(instance,a.id,issuedAt,JSON.stringify(after),a.room,a.run,a.parent_key,issuedAt,JSON.stringify(after.members))];
  await c.db.batch(statements);return {ok:true,instance,descriptor,repeat:false};
}
export async function readCoopMegaParticipantEvidence(request,env,{admission:id}){
  if(!ID.test(id||''))fail('participation',400);const c=await current(request,env);await ensureCoopMegaClaimsSchema(c.db);
  const p=await c.db.prepare(`SELECT p.*,a.state FROM c8_coop_participants p JOIN c8_mega_admissions a ON a.id=p.admission AND a.account_id=p.account_id AND a.save_created=p.save_created
    WHERE p.admission=? AND p.account_id=? AND p.save_created=? AND a.mode='coop-member'`).bind(id,c.account,c.created).first();if(!p)fail('participation');
  const rows=(await c.db.prepare(`SELECT s.instance,s.issued_at,
    CASE WHEN n.room IS NOT NULL AND a.id IS NOT NULL AND json_extract(e.descriptor,'$.mega')=1 AND json_extract(h.receipt,'$.accepted')=1
      AND EXISTS(SELECT 1 FROM json_each(h.receipt,'$.defeats') WHERE json_extract(value,'$[0]')=s.instance) THEN 1 ELSE 0 END AS shared_accepted
    FROM c8_coop_encounter_participants s
    JOIN c8_mega_encounters e ON e.id=s.instance AND e.admission=s.host_admission
    LEFT JOIN c8_coop_claim_receipts h ON h.admission=s.host_admission AND h.room=s.room AND h.run=s.run
    LEFT JOIN c8_coop_finalizations n ON n.admission_id=h.admission AND n.room=h.room AND n.run=h.run AND n.account_id=h.account_id AND n.original_host=h.original_subject AND n.finish_id=h.finish_id AND n.payload_hash=h.payload_hash AND n.nonce=h.native_nonce
    LEFT JOIN c8_mega_admissions a ON a.id=h.admission AND a.account_id=h.account_id AND a.original_subject=h.original_subject AND a.save_created=h.save_created AND a.state='accepted' AND a.payload_hash=h.payload_hash AND a.native_nonce=h.native_nonce
    WHERE s.participant_admission=? AND s.account_id=? AND s.save_created=? ORDER BY s.issued_at,s.instance LIMIT 122`).bind(p.admission,c.account,c.created).all()).results||[];
  return {participationRecorded:true,admission:{id:p.admission,state:p.state,room:p.room,run:p.run},instances:rows.map(r=>({instance:r.instance,issuedAt:r.issued_at,sharedAccepted:!!r.shared_accepted}))};
}
async function replay(request,env,input,defeats){
  const native=await replayNativeCoopFinalization(request,env,selectors(input),{claimContext:coopMegaClaimContext()});if(!native)return null;
  const f=JSON.parse(native.fence_json).native;
  const wanted=await hash(JSON.stringify([1,native.original_host,f.room,f.run,f.runKey,f.configVersion,f.rosterRevision,input.finishId,input.admissionId,input.elapsedMs,defeats]));
  if(wanted!==native.payload_hash)fail('claim-reused');
  const row=await env.DB.prepare('SELECT * FROM c8_coop_claim_receipts WHERE admission=? AND account_id=?').bind(input.admissionId,native.account_id).first();
  if(!row)fail('claim-not-accepted');return {receipt:{...JSON.parse(row.receipt),sourceEarned:!!row.source_earned},repeat:true};
}
export async function prepareCoopMegaClaim(request,env,input){
  if(!exact(input,['room','runId','finishId','admissionId','elapsedMs','defeats'])||![input.room,input.runId,input.finishId,input.admissionId].every(x=>ID.test(x))||!Number.isSafeInteger(input.elapsedMs)||input.elapsedMs<0||input.elapsedMs>3600000)fail('bad-claim',400);
  const defeats=normalize(input.defeats,input);
  input=Object.freeze({...input,defeats:Object.freeze(input.defeats.map(d=>Object.freeze({...d})))});
  for(const d of defeats)Object.freeze(d);Object.freeze(defeats);
  const c=await current(request,env);await ensureCoopMegaClaimsSchema(c.db);
  const existing=await replay(request,env,input,defeats);if(existing){const p=Object.freeze({replay:existing,request,env,input});capabilities.add(p);return p;}
  const a=await admission(c.db,c.account,input.admissionId);
  if(!a||a.mode!=='coop-host'||a.state!=='admitted'||a.room!==input.room||a.run!==input.runId||a.save_created!==c.created||a.lineage!==c.bound.lineage||input.elapsedMs>Date.now()-a.started_at+10000)fail('claim-binding');
  const rows=(await c.db.prepare('SELECT * FROM c8_mega_encounters WHERE admission=?').bind(a.id).all()).results||[];
  for(const [id,time] of defeats){const row=rows.find(r=>r.id===id),d=row&&JSON.parse(row.descriptor);if(!row||!d.mega||d.catalogRevision!==a.catalog_revision||time<row.spawn_sim_ms)fail('unissued-defeat');}
  // Validate all typed facts BEFORE immutable private native staging.
  const native=await prepareNativeCoopFinalization(request,env,input,{claimContext:coopMegaClaimContext()});
  if(native.db!==c.db||native.host!==c.account||parentKey(JSON.parse(native.fenceJson).native)!==a.parent_key)fail('claim-binding');
  Object.freeze(c.bound.args);Object.freeze(c.bound);Object.freeze(c);Object.freeze(a);
  const p=Object.freeze({request,env,input,c,a,defeats,native});capabilities.add(p);return p;
}
async function complete(request,env,input,accepted){
  let cleanupPending=true;try{cleanupPending=(await completeNativeCoopFinalization(request,env,selectors(input),{claimContext:coopMegaClaimContext()})).cleanupPending;}catch{ /* Durable receipt is authority; cleanup may be retried without reissuing credit. */ }
  return {...accepted,cleanupPending};
}
export async function commitPreparedCoopMegaClaim(p){
  if(!capabilities.has(p))fail('claim-capability');if(p.replay)return complete(p.request,p.env,p.input,p.replay);
  const {request,env,input,c,a,defeats,native}=p,nonce=random(),host=coopFinalizationStatements(native,{nonce});
  const receipt={admission:a.id,finishId:input.finishId,accepted:true,assurance:POLICY,room:a.room,run:a.run,elapsedMs:input.elapsedMs,defeats,catalogRevision:a.catalog_revision,policyRevision:a.policy_revision};
  const statements=[...host.statements,
    c.db.prepare(`UPDATE c8_mega_admissions SET state='accepted',finish_id=?,payload_hash=?,native_nonce=? WHERE id=? AND account_id=? AND mode='coop-host' AND state='admitted' AND ${c.bound.sql} AND (${host.winningPredicate.sql})`)
      .bind(input.finishId,native.payloadHash,nonce,a.id,c.account,...c.bound.args,...host.winningPredicate.args),
    c.db.prepare("INSERT INTO c8_coop_claim_receipts VALUES(?,?,?,?,?,?,?,?,?,json(CASE WHEN changes()=1 THEN ? ELSE 'c8-coop-claim-cas' END),0,?)")
      .bind(a.id,c.account,a.original_subject,c.created,a.room,a.run,input.finishId,native.payloadHash,nonce,JSON.stringify(receipt),native.acceptedAt),
    regionalMegaBossStatement(c.db,{account:c.account,mode:'coop-host',admission:a.id,nonce,now:native.acceptedAt}),
    c.db.prepare('UPDATE c8_coop_claim_receipts SET source_earned=changes() WHERE admission=? AND native_nonce=?').bind(a.id,nonce)
  ];
  await native.preBatchFence();
  await c.db.batch(statements);
  const accepted=await replay(request,env,input,defeats);
  return complete(request,env,input,{...accepted,repeat:false});
}
