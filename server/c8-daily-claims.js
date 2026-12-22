import {regionalMegaBossStatement} from './c8-mega-typed-ledger.js';
// Daily ranked and separate training: native parent acceptance and typed credit in ONE identical DB batch.
import {gameContext,playerRow,json,body as readBody,dbError} from './pt-game.js';
import {ensureMegaClaimsSchema,megaClaimBinding,MEGA_ADMISSION_SLOT_MS} from './c8-mega-claims.js';
import {dailyConfig,finishDeadline,answerDailyFinalization} from './pt-daily.js';
import {prepareTrainingAttempt,trainingAttemptStatements,prepareDailyFinalization,dailyFinalizationStatements,replayDailyFinalization} from './c2-daily-parent.js';
import {DAILY_CLAIM_SCHEMA} from './c8-daily-schema.js';
import * as nativeDaily from './c2-daily-parent.js';
import {DAILY_DELIVERY_SCHEMA,DAILY_DELIVERY_PROTOCOL,requireDailyDeliveryProtocolSchema} from './c8-daily-delivery-schema.js';
import {dailyRewardDeliveryStatements,canonicalDailyRewardReadback,queryDailyRewardDelivery,acknowledgeDailyRewardDelivery} from './c8-daily-delivery.js';
import {selectMegaEncounter} from './c8-mega-encounter-policy.js';
import catalog from './c8-mega-enemy-catalog.json' with {type:'json'};
const ID=/^[a-f0-9]{32}$/,MODES=['daily-ranked','daily-training'],MAX=122,POLICY='policy-accepted-client-claim/1',capabilities=new WeakSet(),nativeAnswers=new WeakMap();
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===[...keys].sort().join('|');
const hash=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(n=>n.toString(16).padStart(2,'0')).join('');
function fail(code,status=409){throw Object.assign(Error(code),{code,status});}
async function native(p){if(p.ok)return p;const b=await p.response.json();fail(b.error||'native-refused',p.response.status);}
async function current(request,env,now){
  const c=await gameContext(request,env,now);if(c.error||!c.account||c.db!==env.DB)fail('identity',401);
  const profile=await playerRow(c.db,c.account);if(!profile||profile.banned)fail('locked',403);
  return {...c,bound:await megaClaimBinding(c.db,c.account)};
}
export async function ensureDailyMegaClaimsSchema(db){await ensureMegaClaimsSchema(db);for(const sql of [...DAILY_CLAIM_SCHEMA,...DAILY_DELIVERY_SCHEMA])await db.prepare(sql).run();await requireDailyDeliveryProtocolSchema(db);}
async function getAdmission(db,account,id){return db.prepare(`SELECT a.*,b.parent_id,b.day,b.config_json,b.delivery_protocol FROM c8_mega_admissions a JOIN c8_daily_admission_bindings b
  ON b.admission=a.id AND b.account_id=a.account_id AND b.mode=a.mode WHERE a.id=? AND a.account_id=?`).bind(id,account).first();}
const publicAdmission=a=>({id:a.id,created:a.save_created,mode:a.mode,state:a.state,region:a.region,parentId:a.parent_id,day:a.day,config:JSON.parse(a.config_json),deliveryProtocol:a.delivery_protocol??null});
export async function startDailyMegaAdmission(request,env,input,{now=Date.now()}={}){
  const training=input?.mode==='daily-training';
  const negotiated=!training&&Object.hasOwn(input||{},'deliveryProtocol');
  if(!exact(input,training?['mode','created','requestId']:['mode','created','requestId','day',...(negotiated?['deliveryProtocol']:[])])||!MODES.includes(input.mode)||!ID.test(input.requestId)||(negotiated&&input.deliveryProtocol!==DAILY_DELIVERY_PROTOCOL))fail('admission',400);
  input=Object.freeze({...input});
  const c=await current(request,env,now);if(input.created!==c.bound.created)fail('save-line');await ensureDailyMegaClaimsSchema(c.db);
  if(negotiated&&(typeof nativeDaily.prepareDailyRewardDelivery!=='function'||typeof nativeDaily.dailyRewardDeliveryDescriptor!=='function'))fail('daily-delivery-producer-required',503);
  let parent,config,parentId,startedAt,statements=[];
  if(training){
    parent=await native(await prepareTrainingAttempt(request,env,{body:{v:1,created:input.created,requestId:input.requestId},now}));
    if(parent.db!==c.db||parent.account!==c.account)fail('identity');
    parentId=parent.attempt;config=parent.config;startedAt=parent.startedAt;statements=trainingAttemptStatements(parent).statements;
  }else{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(input.day||''))fail('day',400);
    parent=await c.db.prepare('SELECT * FROM daily_runs WHERE account_id=? AND day=?').bind(c.account,input.day).first();
    if(!parent)fail('not-started');parentId=parent.day;startedAt=parent.started_at;config=dailyConfig(Date.parse(parent.day+'T12:00:00Z'));
  }
  const old=await c.db.prepare('SELECT admission FROM c8_daily_admission_bindings WHERE account_id=? AND mode=? AND parent_id=?').bind(c.account,input.mode,parentId).first();
  if(old){const a=await getAdmission(c.db,c.account,old.admission);if(a.save_created!==c.bound.created||a.lineage!==c.bound.lineage||a.delivery_protocol!==(negotiated?DAILY_DELIVERY_PROTOCOL:null))fail('admission');return {ok:true,admission:publicAdmission(a),repeat:true};}
  if(!(now<finishDeadline(config.day)))fail('late');
  if(training&&parent.existing){const row=await c.db.prepare('SELECT finished_at,cancelled_at FROM c2_daily_training_attempts WHERE account_id=? AND attempt_id=?').bind(c.account,parentId).first();if(row.finished_at!=null||row.cancelled_at!=null)fail('finished');}
  if(!training&&parent.finished_at!=null)fail('finished');
  const id=crypto.randomUUID().replaceAll('-',''),trainingGuard=training?trainingAttemptStatements(parent).winningPredicate:null,nativeGuard=training?{sql:trainingGuard.sql+' AND finished_at IS NULL AND cancelled_at IS NULL',args:trainingGuard.args}:
    {sql:'SELECT 1 FROM daily_runs WHERE day=? AND account_id=? AND started_at=? AND finished_at IS NULL',args:[parent.day,c.account,startedAt]};
  statements=[...statements,
    c.db.prepare(`INSERT INTO c8_mega_admissions(id,account_id,original_subject,save_created,lineage,request_id,mode,region,catalog_revision,policy_revision,started_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${c.bound.sql} AND EXISTS(${nativeGuard.sql}) AND (SELECT COUNT(*) FROM c8_mega_admissions WHERE account_id=? AND save_created=? AND state='admitted' AND started_at>?)<5`)
      .bind(id,c.account,c.account,c.bound.created,c.bound.lineage,input.requestId,input.mode,config.region,catalog.revision,POLICY,startedAt,...c.bound.args,...nativeGuard.args,c.account,c.bound.created,now-MEGA_ADMISSION_SLOT_MS),
    c.db.prepare("INSERT INTO c8_daily_admission_bindings(admission,account_id,original_subject,mode,parent_id,day,started_at,config_json,delivery_protocol) VALUES(?,?,?,?,?,?,?,json(CASE WHEN changes()=1 THEN ? ELSE 'c8-daily-admit-cas' END),?)")
      .bind(id,c.account,c.account,input.mode,parentId,config.day,startedAt,JSON.stringify(config),negotiated?DAILY_DELIVERY_PROTOCOL:null)];
  try{await c.db.batch(statements);}catch(e){
    const won=await c.db.prepare('SELECT admission FROM c8_daily_admission_bindings WHERE account_id=? AND mode=? AND parent_id=?').bind(c.account,input.mode,parentId).first();
    if(won)return startDailyMegaAdmission(request,env,input,{now});
    const count=await c.db.prepare("SELECT COUNT(*) n FROM c8_mega_admissions WHERE account_id=? AND save_created=? AND state='admitted' AND started_at>?").bind(c.account,c.bound.created,now-MEGA_ADMISSION_SLOT_MS).first();
    if(count.n>=5)fail('pending-limit');throw e;
  }
  return {ok:true,admission:publicAdmission(await getAdmission(c.db,c.account,id)),repeat:false};
}
export async function issueDailyMegaEncounter(request,env,input,{now=Date.now()}={}){
  if(!exact(input,['admission','entryId','kind','nativeSlot','spawnSimTimeMs'])||![input.admission,input.entryId].every(x=>ID.test(x))||!['ordinary','rift'].includes(input.kind)||!Number.isSafeInteger(input.nativeSlot)||input.nativeSlot<1)fail('encounter',400);
  input=Object.freeze({...input});
  const c=await current(request,env,now);await ensureDailyMegaClaimsSchema(c.db);const a=await getAdmission(c.db,c.account,input.admission);
  if(!a||a.state!=='admitted'||a.save_created!==c.bound.created||a.lineage!==c.bound.lineage)fail('admission');
  if(!(now<finishDeadline(a.day)))fail('late');
  const parent=a.mode==='daily-ranked'?await c.db.prepare('SELECT * FROM daily_runs WHERE day=? AND account_id=?').bind(a.parent_id,c.account).first():await c.db.prepare('SELECT * FROM c2_daily_training_attempts WHERE attempt_id=? AND account_id=?').bind(a.parent_id,c.account).first();
  if(!parent||parent.finished_at!=null||parent.cancelled_at!=null||parent.started_at!==a.started_at)fail('parent');
  const old=await c.db.prepare('SELECT * FROM c8_mega_encounters WHERE admission=? AND entry_id=?').bind(a.id,input.entryId).first();
  if(old){if(old.kind!==input.kind||old.native_slot!==input.nativeSlot||old.spawn_sim_ms!==input.spawnSimTimeMs)fail('request-reused');return {ok:true,instance:old.id,descriptor:JSON.parse(old.descriptor),repeat:true};}
  const rows=(await c.db.prepare('SELECT * FROM c8_mega_encounters WHERE admission=? ORDER BY issued_at,id').bind(a.id).all()).results||[];
  if(a.catalog_revision!==catalog.revision||rows.length>=MAX||!Number.isSafeInteger(input.spawnSimTimeMs)||input.spawnSimTimeMs<0||input.spawnSimTimeMs>3600000||input.spawnSimTimeMs>now-a.started_at+30000||rows.some(r=>r.spawn_sim_ms>input.spawnSimTimeMs))fail('spawn-time');
  const previous=rows.filter(r=>r.kind===input.kind),slots=catalog.policy.bossSlots.filter(s=>s>=catalog.policy.from).filter((s,i)=>i%catalog.policy.every===0);
  if(input.nativeSlot!==(input.kind==='ordinary'?slots[previous.length]:previous.length+1))fail('slot-order');
  const saved=await c.db.prepare('SELECT save FROM saves WHERE account_id=?').bind(c.account).first();
  const descriptor=selectMegaEncounter({...input,region:a.region,usedForms:rows.map(r=>JSON.parse(r.descriptor)).filter(d=>d.kind==='ordinary'&&d.mega).map(d=>d.key),legends:JSON.parse(saved.save).legends||{}}),instance=crypto.randomUUID().replaceAll('-','');
  const parentSql=a.mode==='daily-ranked'?'SELECT 1 FROM daily_runs WHERE account_id=? AND day=? AND started_at=? AND finished_at IS NULL':'SELECT 1 FROM c2_daily_training_attempts WHERE account_id=? AND attempt_id=? AND started_at=? AND finished_at IS NULL AND cancelled_at IS NULL';
  await c.db.batch([c.db.prepare(`UPDATE c8_mega_admissions SET encounter_rev=encounter_rev+1 WHERE id=? AND account_id=? AND state='admitted' AND encounter_rev=? AND ${c.bound.sql} AND EXISTS(${parentSql})`).bind(a.id,c.account,a.encounter_rev,...c.bound.args,c.account,a.parent_id,a.started_at),
    c.db.prepare("INSERT INTO c8_mega_encounters VALUES(?,?,?,?,?,?,json(CASE WHEN changes()=1 THEN ? ELSE 'c8-daily-entry-cas' END),?)").bind(instance,a.id,input.entryId,input.kind,input.nativeSlot,input.spawnSimTimeMs,JSON.stringify(descriptor),now)]);
  return {ok:true,instance,descriptor,repeat:false};
}
function normalize(defeats,time){
  if(!Array.isArray(defeats)||defeats.length>MAX)fail('bad-defeat',400);const seen=new Set();
  return defeats.map(d=>{if(!exact(d,['instance','defeatedAtMs'])||!ID.test(d.instance)||seen.has(d.instance)||!Number.isSafeInteger(d.defeatedAtMs)||d.defeatedAtMs<0||d.defeatedAtMs>Math.min((time+1)*1000-1,3600000))fail('bad-defeat',400);seen.add(d.instance);return Object.freeze([d.instance,d.defeatedAtMs]);}).sort((a,b)=>a[0].localeCompare(b[0]));
}
const claimHash=(a,finishId,fp,defeats)=>hash(JSON.stringify([1,a.id,a.mode,a.parent_id,a.save_created,finishId,fp,defeats]));
export async function prepareDailyMegaClaim(request,env,{mode,body,now=Date.now(),cfg=null}){
  if(!MODES.includes(mode)||!exact(body,mode==='daily-ranked'?['day','time_s','kills','level','rules','created','megaClaim']:['attempt','time_s','kills','level','rules','created','megaClaim'])||!exact(body.megaClaim,['v','admission','finishId','defeats'])||body.megaClaim.v!==1||![body.megaClaim.admission,body.megaClaim.finishId].every(x=>ID.test(x))||!Number.isSafeInteger(body.time_s)||body.time_s<0||body.time_s>3600)fail('bad-claim',400);
  const defeats=Object.freeze(normalize(body.megaClaim.defeats,body.time_s)),claim=Object.freeze({...body.megaClaim,defeats:Object.freeze(body.megaClaim.defeats.map(d=>Object.freeze({...d})))});body=Object.freeze({...body,megaClaim:claim});
  const c=await current(request,env,now);if(body.created!==c.bound.created)fail('save-line');await ensureDailyMegaClaimsSchema(c.db);
  const a=await getAdmission(c.db,c.account,claim.admission);if(!a||a.mode!==mode||a.save_created!==c.bound.created||a.parent_id!==(mode==='daily-ranked'?body.day:body.attempt))fail('claim-binding');
  if(a.delivery_protocol!==null&&a.delivery_protocol!==DAILY_DELIVERY_PROTOCOL)fail('daily-delivery-protocol');
  const old=await c.db.prepare(`SELECT r.* FROM c8_daily_claim_receipts r JOIN c2_daily_finishes n ON n.mode=r.mode AND n.parent_id=r.parent_id AND n.account_id=r.account_id
    WHERE r.admission=? AND r.account_id=? AND n.accepted=1 AND n.flags='' AND n.admission_id=r.admission AND n.finish_id=r.finish_id AND n.payload_hash=r.payload_hash AND n.nonce=r.native_nonce AND n.fingerprint=r.native_fingerprint`).bind(a.id,c.account).first();
  if(old){
    const wanted=await claimHash(a,claim.finishId,old.native_fingerprint,defeats);if(wanted!==old.payload_hash||old.save_created!==c.bound.created||a.state!=='accepted')fail('claim-reused');
    const nativeReplay=await native(await replayDailyFinalization(request,env,{mode,body,finishId:claim.finishId,admissionId:a.id,payloadHash:wanted,now,cfg}));if(!nativeReplay.replay)fail('claim-not-accepted');
    const p=Object.freeze({replay:{ok:true,megaClaim:{...JSON.parse(old.receipt),sourceEarned:!!old.source_earned},repeat:true,listed:mode==='daily-ranked'},nativeReplay});capabilities.add(p);return p;
  }
  if(a.state!=='admitted'||a.lineage!==c.bound.lineage)fail('claim-state');
  const rows=(await c.db.prepare('SELECT * FROM c8_mega_encounters WHERE admission=?').bind(a.id).all()).results||[];
  for(const [id,time] of defeats){const row=rows.find(r=>r.id===id),d=row&&JSON.parse(row.descriptor);if(!row||!d.mega||d.catalogRevision!==a.catalog_revision||time<row.spawn_sim_ms)fail('unissued-defeat');}
  const parent=await native(await prepareDailyFinalization(request,env,{mode,body,now,cfg}));
  if(parent.db!==c.db||parent.account!==c.account||parent.parentId!==a.parent_id||parent.startedAt!==a.started_at||JSON.stringify(parent.config)!==a.config_json)fail('claim-binding');
  const payloadHash=await claimHash(a,claim.finishId,parent.fingerprint,defeats);
  Object.freeze(c.bound.args);Object.freeze(c.bound);Object.freeze(c);Object.freeze(a);
  const p=Object.freeze({request,env,mode,body,now,c,a,defeats,parent,payloadHash});capabilities.add(p);return p;
}
export async function commitPreparedDailyMegaClaim(p){
  if(!capabilities.has(p))fail('claim-capability');if(p.replay)return p.replay;
  const {c,a,parent,body,mode,payloadHash,defeats,now}=p,claim=body.megaClaim;
  const nativeBatch=dailyFinalizationStatements(parent,{finishId:claim.finishId,admissionId:a.id,payloadHash});
  nativeAnswers.set(p,nativeBatch);
  const receipt={admission:a.id,finishId:claim.finishId,accepted:true,deliveryProtocol:a.delivery_protocol??null,assurance:POLICY,mode,parentId:a.parent_id,day:a.day,defeats,catalogRevision:a.catalog_revision,policyRevision:a.policy_revision};
  let delivery=[];
  if(a.delivery_protocol===DAILY_DELIVERY_PROTOCOL){
    if(typeof nativeDaily.prepareDailyRewardDelivery!=='function'||typeof nativeDaily.dailyRewardDeliveryDescriptor!=='function')fail('daily-delivery-producer-required',503);
    const prepared=await native(await nativeDaily.prepareDailyRewardDelivery(parent,{capability:nativeBatch}));
    if(!prepared.delivery)fail('daily-delivery-required',503);
    delivery=await dailyRewardDeliveryStatements(c,a,nativeDaily.dailyRewardDeliveryDescriptor(prepared.delivery),now);
  }
  await c.db.batch([...nativeBatch.statements,
    c.db.prepare(`UPDATE c8_mega_admissions SET state='accepted',finish_id=?,payload_hash=?,native_nonce=? WHERE id=? AND account_id=? AND state='admitted' AND ${c.bound.sql} AND EXISTS(${nativeBatch.winningPredicate.sql})`).bind(claim.finishId,payloadHash,nativeBatch.nonce,a.id,c.account,...c.bound.args,...nativeBatch.winningPredicate.args),
    c.db.prepare("INSERT INTO c8_daily_claim_receipts VALUES(?,?,?,?,?,?,?,?,?,?,json(CASE WHEN changes()=1 THEN ? ELSE 'c8-daily-claim-cas' END),0,?)").bind(a.id,c.account,a.original_subject,c.bound.created,mode,a.parent_id,claim.finishId,payloadHash,parent.fingerprint,nativeBatch.nonce,JSON.stringify(receipt),now),
    regionalMegaBossStatement(c.db,{account:c.account,mode,admission:a.id,nonce:nativeBatch.nonce,now}),
    c.db.prepare('UPDATE c8_daily_claim_receipts SET source_earned=changes() WHERE admission=? AND native_nonce=?').bind(a.id,nativeBatch.nonce),...delivery]);
  const row=await c.db.prepare('SELECT source_earned FROM c8_daily_claim_receipts WHERE admission=? AND account_id=?').bind(a.id,c.account).first();
  return {ok:true,listed:mode==='daily-ranked',megaClaim:{...receipt,sourceEarned:!!row.source_earned},repeat:false};
}
export async function cancelDailyMegaAdmission(request,env,{admission},{now=Date.now()}={}){
  if(!ID.test(admission||''))fail('admission',400);const c=await current(request,env,now);await ensureDailyMegaClaimsSchema(c.db);const a=await getAdmission(c.db,c.account,admission);
  if(!a||a.save_created!==c.bound.created||a.lineage!==c.bound.lineage)fail('admission');if(a.state==='accepted'||a.state==='rejected')fail('claim-finalized');
  if(a.state==='cancelled')return {ok:true,cancelled:true,admission:publicAdmission(a),repeat:true};if(a.state!=='admitted')fail('admission-state');
  const statements=[c.db.prepare(`UPDATE c8_mega_admissions SET state='cancelled' WHERE id=? AND account_id=? AND state='admitted' AND NOT EXISTS(SELECT 1 FROM c8_daily_claim_receipts WHERE admission=?) AND ${c.bound.sql}`).bind(a.id,c.account,a.id,...c.bound.args),c.db.prepare("SELECT json(CASE WHEN changes()=1 THEN 'true' ELSE 'c8-daily-cancel-cas' END)")];
  if(a.mode==='daily-training')statements.push(c.db.prepare('UPDATE c2_daily_training_attempts SET cancelled_at=? WHERE account_id=? AND attempt_id=? AND created=? AND started_at=? AND cancelled_at IS NULL AND finished_at IS NULL').bind(now,c.account,a.parent_id,c.bound.created,a.started_at),c.db.prepare("SELECT json(CASE WHEN changes()=1 THEN 'true' ELSE 'c8-training-cancel-cas' END)"));
  await c.db.batch(statements);return {ok:true,cancelled:true,admission:{...publicAdmission(a),state:'cancelled'},repeat:false};
}
export async function finalizeDailyMegaClaim(request,env,context){
  try{
    const p=await prepareDailyMegaClaim(request,env,context),accepted=await commitPreparedDailyMegaClaim(p);
    const canonicalDelivery=async descriptor=>{
      const c=await current(request,env,context.now??Date.now());if(descriptor.db!==c.db||descriptor.account!==c.account)fail('daily-delivery-binding');
      return canonicalDailyRewardReadback(c.db,descriptor);
    };
    // Native WeakMap capabilities must stay the ACTUAL producer objects, never a clone or public payload.
    return p.replay?await answerDailyFinalization(p.nativeReplay,{typedReceipt:accepted.megaClaim,canonicalDelivery}):
      await answerDailyFinalization(p.parent,{capability:nativeAnswers.get(p),typedReceipt:accepted.megaClaim,canonicalDelivery});
  }catch(e){return json(e.status||503,{error:e.code||'unavailable'});}
}
export async function handleDailyMegaRun(request,env,{now=Date.now()}={}){
  try{
    if(request.method==='GET'){
      const params=new URL(request.url).searchParams;if(params.get('action')!=='delivery'||[...params.keys()].sort().join('|')!==['action','protocol','id','admission','created','finishId'].sort().join('|')||!/^\d+$/.test(params.get('created')||''))return json(400,{error:'daily-delivery-selector'});
      const c=await current(request,env,now);await ensureDailyMegaClaimsSchema(c.db);const {action,...selector}=Object.fromEntries(params);selector.created=Number(selector.created);
      return json(200,await queryDailyRewardDelivery(c.db,c.account,selector),{'Cache-Control':'no-store'});
    }
    if(request.method!=='POST')return json(405,{error:'method'});const b=await readBody(request);if(!b)return json(400,{error:'bad-body'});
    if(b.action==='delivery-ack'){
      const c=await current(request,env,now);await ensureDailyMegaClaimsSchema(c.db);const {action,...ack}=b;
      return json(200,await acknowledgeDailyRewardDelivery(c.db,c.account,ack,now),{'Cache-Control':'no-store'});
    }
    if(b.action==='start'){const {action,...input}=b;return json(200,await startDailyMegaAdmission(request,env,input,{now}));}
    if(b.action==='encounter'){const {action,...input}=b;return json(200,await issueDailyMegaEncounter(request,env,input,{now}));}
    if(b.action==='cancel'&&exact(b,['action','admission']))return json(200,await cancelDailyMegaAdmission(request,env,b,{now}));
    return json(400,{error:'action'});
  }catch(e){if(e.status)return json(e.status,{error:e.code,...(e.code==='pending-limit'?{recoverable:true}:{})},{'Cache-Control':'no-store'});const response=dbError(e);response.headers.set('Cache-Control','no-store');return response;}
}
