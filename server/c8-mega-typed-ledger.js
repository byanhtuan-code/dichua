import { extraMegaRequestEnv } from './mega-extra-forms.js';
import {TEST_MEGA_TASK,testMegaCycle,testMegaOwned,testMegaRightSql,testMegaRevoked,testMegaRightStatement} from './c8-test-mega-reopen.js';
// Additive typed provenance in native event_claims: chosen/archive/delete retention stays native.
import {gameContext,playerRow,json,body,dbError} from './pt-game.js';
import {ensureEventSchema} from './pt-event.js';
import {megaClaimBinding} from './c8-mega-claims.js';
import {MEMBER_FACT_JSON} from './c8-coop-member-facts.js';
import {a2OwnedFormKeys} from './mega-region-server.js';
import {MEGA_REGIONS,effectiveMegaTypedForms,megaTypedForm,validMegaStoneType,stoneApplies,megaTypedHash,typedMegaPendingFence} from './c8-mega-stone-types.js';
const GRANT='mega-stone-v2',SPEND='mega-spend-v2',FORM='mega-form-v2',OP='mega-operation-v2';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{16,64}$/.test(x);
const parse=s=>{try{return JSON.parse(s);}catch{return null;}};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===[...keys].sort().join('|');
const fields=['id','created','dex','formKey','stoneType'];
const same=(a,b)=>fields.every(k=>a?.[k]===b?.[k]);
function fail(code,status=409){throw Object.assign(Error(code),{code,status});}
const rows=async(db,account)=>(await db.prepare("SELECT kind,key,reward,at FROM event_claims WHERE event='mega' AND account_id=? ORDER BY kind,key").bind(account).all()).results||[];
const historyOwner=async account=>(await megaTypedHash('pt-history:v1:'+account)).slice(0,32);
const ref=(kind,key)=>({kind,revision:'mega-types/2',key});
function grant(r){const v=r.kind===GRANT&&parse(r.reward);return v?.version===2&&validMegaStoneType(v.stoneType)&&Number.isSafeInteger(v.quantity)&&v.quantity>0&&v.sourceRef?v:null;}
function knownOwned(list,form){return testMegaOwned(list,form,list.some(r=>(r.kind==='mega-stone'&&r.reward===String(form.dex))||(r.kind==='mega-unlock'&&r.key===String(form.dex))||(r.kind===FORM&&r.key===form.formKey)));}
function ownedSql(formKey,alias='o'){return `EXISTS(SELECT 1 FROM event_claims ${alias} WHERE ${alias}.event='mega' AND ${alias}.account_id=? AND ((${alias}.kind='mega-stone' AND ${alias}.reward=?) OR (${alias}.kind='mega-unlock' AND ${alias}.key=?) OR (${alias}.kind='${FORM}' AND ${alias}.key=?)) AND ${testMegaRightSql(alias,formKey)})`;}
const ownedArgs=(account,f)=>[account,String(f.dex),String(f.dex),f.formKey];
// T094 review A: one ownership truth. A form unlocked by a spent A2 region stone of this save line (mega_region_spend 'unlock'
// or 'shiny' joined with its own mega_region_receipt, exactly the rows server/mega-region-server.js rowOwnership reads) is
// owned for C8 too: the read (a2Owned) and the commit predicate (a2OwnedSql) both see it, so a C8 unlock never spends a
// stone on such a form. No A2 tables: nothing is owned through A2 (tables appear only with the first A2 pull or spend).
// T101: bounded indexed probes (one per catalogue form, migrations/0057), not a read of the whole A2 spend history.
const a2Owned=(db,account,created,env)=>a2OwnedFormKeys(db,account,created,effectiveMegaTypedForms(env).map(f=>f.formKey));
async function a2OwnedSql(db,account,created){
  const tables=((await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('mega_region_spend','mega_region_receipt')").all()).results||[]).length;
  if(tables!==2||!Number.isSafeInteger(created))return {sql:'0',args:()=>[]};
  const prefix='mr:'+created+':';
  return {sql:"EXISTS(SELECT 1 FROM mega_region_spend a2s JOIN mega_region_receipt a2r ON a2r.account_id=a2s.account_id AND a2r.id=a2s.stone_id AND a2r.form=a2s.form WHERE a2s.account_id=? AND a2s.form=? AND a2s.use IN ('unlock','shiny') AND a2s.stone_id>=? AND a2s.stone_id<?)",
    args:f=>[account,f.formKey,prefix,'mr:'+created+';']};
}
export async function megaTypedState(db,account,legacy,revision,env={}){
  const list=await rows(db,account),regional=Object.fromEntries(MEGA_REGIONS.map(r=>[r,0]));let universal=list.filter(r=>r.kind==='mega-stone'&&r.reward==='').length;
  for(const r of list){const g=grant(r);if(!g)continue;const used=list.filter(s=>s.kind===SPEND&&parse(s.reward)?.grantKey===r.key).length,n=Math.max(0,g.quantity-used);if(g.stoneType==='universal')universal+=n;else regional[g.stoneType.slice(9)]+=n;}
  const savedLine=await db.prepare('SELECT save FROM saves WHERE account_id=?').bind(account).first(),region=await a2Owned(db,account,savedLine?parse(savedLine.save)?.created:null,env);
  const forms=effectiveMegaTypedForms(env).map(f=>{const c8=knownOwned(list,f),owned=c8||region.has(f.formKey),record=list.find(r=>r.kind===FORM&&r.key===f.formKey),via=parse(list.find(r=>r.kind==='mega-test-right-v1'&&r.key===f.formKey)?.reward)?.acquiredVia||parse(record?.reward)?.acquiredVia;
    return {...f,owned,acquiredVia:owned?(!c8||via==='stone'?'stone':via==='limited'?'limited':'legacy'):null};});
  const saved=await db.prepare('SELECT save FROM saves WHERE account_id=?').bind(account).first(),created=saved?parse(saved.save)?.created:null;
  const pending=list.find(r=>r.kind===OP&&!testMegaRevoked(list,parse(r.reward))&&parse(r.reward)?.state==='committed'&&!parse(r.reward).acknowledged&&parse(r.reward).intent?.created===created),owner=await historyOwner(account);
  return {...legacy,version:2,owner,created,confirmed:Number.isSafeInteger(created)&&created>=0,revision,stones:universal,balances:{universal,regional},owned:forms.filter(f=>f.owned).map(f=>f.dex),forms,...(pending?{pendingUnlock:{id:pending.key,owner,created,intent:parse(pending.reward).intent}}:{})};
}
// Server-only future producer; proof is a server SQL predicate, never a request body or public grant route.
export function typedMegaStoneStatement(db,input,winningPredicate){
  const v=input,kind=v?.sourceRef?.kind;
  if(v?.version!==2||!/^(google_[a-f0-9]{64}|tg_[1-9][0-9]{0,19}|pwd_[a-f0-9]{32})$/.test(v.canonicalAccount||'')||!/^\w[\w:_-]{0,159}$/.test(v.issuanceId||'')||!validMegaStoneType(v.stoneType)||v.quantity!==1||!Number.isSafeInteger(v.issuedAt)||v.issuedAt<=0||
    !['boss-region','limited','regions','calendar','ghostnight'].includes(kind)||typeof v.sourceRef.key!=='string'||typeof v.sourceRef.revision!=='string'||
    ((kind==='boss-region'||kind==='limited')?v.stoneType==='universal':v.stoneType!=='universal')||!winningPredicate?.sql||!Array.isArray(winningPredicate.args))fail('typed-source',400);
  return db.prepare(`INSERT OR IGNORE INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'mega',?,'${GRANT}',?,?,? WHERE EXISTS(${winningPredicate.sql}) AND NOT EXISTS(SELECT 1 FROM event_claims WHERE event='mega' AND account_id=? AND ((kind='${GRANT}' AND json_extract(reward,'$.sourceRef.kind')=? AND json_extract(reward,'$.sourceRef.key')=?) OR (kind='mega-stone' AND key=?)))`)
    .bind(v.canonicalAccount,v.issuanceId,JSON.stringify({version:2,stoneType:v.stoneType,quantity:1,sourceRef:v.sourceRef,issuedAt:v.issuedAt,originalSubject:v.canonicalAccount}),v.issuedAt,...winningPredicate.args,v.canonicalAccount,kind,v.sourceRef.key,v.sourceRef.key);
}
// Each caller appends this after its actual native winner and transaction-aborting typed receipt CAS.
export function regionalMegaBossStatement(db,{account,mode,admission,nonce,now}){
  let query,args=[admission,account,nonce];
  const positive=`EXISTS(SELECT 1 FROM json_each(r.receipt,'$.defeats') d JOIN c8_mega_encounters e ON e.id=json_extract(d.value,'$[0]') AND e.admission=a.id WHERE json_extract(e.descriptor,'$.mega')=1 AND json_extract(e.descriptor,'$.catalogRevision')=a.catalog_revision AND json_extract(d.value,'$[1]')>=e.spawn_sim_ms)`;
  const binding=`a.id=r.admission AND a.account_id=r.account_id AND a.original_subject=r.original_subject AND a.save_created=r.save_created AND a.state='accepted' AND a.finish_id=r.finish_id AND a.payload_hash=r.payload_hash AND a.native_nonce=r.native_nonce`;
  if(mode==='ordinary-solo')query=`SELECT a.region FROM c8_mega_claim_receipts r JOIN c8_mega_admissions a ON ${binding} JOIN runs n ON n.id=r.native_run_id AND n.account_id=r.account_id AND n.flags='' AND json_extract(n.build,'$.nonce')=r.native_nonce AND json_extract(n.build,'$.rid')=r.finish_id WHERE r.admission=? AND r.account_id=? AND r.native_nonce=? AND a.mode='ordinary-solo' AND json_extract(r.receipt,'$.accepted')=1 AND ${positive}`;
  else if(mode==='coop-host')query=`SELECT a.region FROM c8_coop_claim_receipts r JOIN c8_mega_admissions a ON ${binding} JOIN c8_coop_finalizations n ON n.admission_id=r.admission AND n.account_id=r.account_id AND n.original_host=r.original_subject AND n.room=r.room AND n.run=r.run AND n.finish_id=r.finish_id AND n.payload_hash=r.payload_hash AND n.nonce=r.native_nonce WHERE r.admission=? AND r.account_id=? AND r.native_nonce=? AND a.mode='coop-host' AND json_extract(r.receipt,'$.accepted')=1 AND ${positive}`;
  else if(mode==='daily-ranked'||mode==='daily-training')query=`SELECT a.region FROM c8_daily_claim_receipts r JOIN c8_mega_admissions a ON ${binding} JOIN c2_daily_finishes n ON n.account_id=r.account_id AND n.mode=r.mode AND n.parent_id=r.parent_id AND n.admission_id=r.admission AND n.finish_id=r.finish_id AND n.payload_hash=r.payload_hash AND n.nonce=r.native_nonce AND n.fingerprint=r.native_fingerprint AND n.accepted=1 AND n.flags='' WHERE r.admission=? AND r.account_id=? AND r.native_nonce=? AND a.mode=r.mode AND json_extract(r.receipt,'$.accepted')=1 AND ${positive}`;
  else if(mode==='coop-member')query=`SELECT a.region FROM c8_coop_member_claims m JOIN c8_coop_member_rights r ON r.admission=m.admission AND r.account_id=m.account_id AND r.original_subject=m.original_subject AND r.save_created=m.save_created AND r.state='accepted' AND r.claim_id=m.claim_id JOIN c8_mega_admissions a ON a.id=r.admission AND a.account_id=r.account_id AND a.original_subject=r.original_subject AND a.save_created=r.save_created AND a.mode='coop-member' WHERE m.admission=? AND m.account_id=? AND m.claim_id=? AND json_array_length(m.facts_json)>0 AND m.facts_json=${MEMBER_FACT_JSON}`;
  else fail('typed-source',400);
  return db.prepare(`INSERT OR IGNORE INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'mega',?,'${GRANT}','boss-region-'||p.region,json_object('version',2,'stoneType','regional:'||p.region,'quantity',1,'sourceRef',json_object('kind','boss-region','revision','mega-types/2','key','boss-region-'||p.region),'issuedAt',?,'originalSubject',?,'proofAdmission',?,'proofMode',?),? FROM (${query}) p WHERE p.region IN (${MEGA_REGIONS.map(()=>'?').join(',')}) AND NOT EXISTS(SELECT 1 FROM event_claims WHERE event='mega' AND account_id=? AND kind='mega-region-fence' AND key=p.region)`)
    .bind(account,now,account,admission,mode,now,...args,...MEGA_REGIONS,account);
}

async function context(request,env,now,cfg){
  const c=await gameContext(request,env,now,cfg);if(c.error||!c.account||c.db!==env.DB)fail('identity',401);
  const p=await playerRow(c.db,c.account);if(!p?.nick||p.banned)fail('locked',403);await ensureEventSchema(c.db);
  return {...c,env,bound:await megaClaimBinding(c.db,c.account)};
}
async function operationOutcome(c,operationId,expected){
  const row=await c.db.prepare("SELECT reward FROM event_claims WHERE event='mega' AND account_id=? AND kind=? AND key=?").bind(c.account,OP,operationId).first();if(!row)return null;
  const op=parse(row.reward);if(!op||op.version!==2)fail('operation-state',503);
  if(expected&&!same(op.intent,expected))fail('request-reused');
  if(op.intent.created!==c.bound.created)fail('save-line');
  const saved=await c.db.prepare('SELECT save,rev FROM saves WHERE account_id=?').bind(c.account).first();if(!saved||JSON.parse(saved.save).created!==op.intent.created)fail('save-line');
  const revoked=op.state==='committed'&&testMegaRevoked(await rows(c.db,c.account),op);
  const owner=await historyOwner(c.account),operation={currentRight:revoked?'revoked':'current',id:operationId,state:op.state,intent:op.intent,committedRev:op.receipt?.revision,acknowledged:!!op.acknowledged,owner};
  return {ok:op.state==='committed'&&!revoked,...(revoked?{error:'test-right-revoked',revoked:true}:{}),version:2,terminal:true,committed:op.state==='committed',repeat:true,operation,receipt:op.receipt||null,save:JSON.parse(saved.save),rev:saved.rev,...(c.readState?{mega:await c.readState(c.db,c.account)}:{}),...(op.error?{error:op.error}:{})};
}
async function rejectUnlock(c,intent,error,now){
  const op={version:2,state:'rejected',intent,error,acknowledged:true};
  await c.db.prepare(`INSERT INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'mega',?,'${OP}',?,?,? WHERE ${c.bound.sql} ON CONFLICT DO NOTHING`).bind(c.account,intent.id,JSON.stringify(op),now,...c.bound.args).run();
  const result=await operationOutcome(c,intent.id,intent);if(!result)fail('conflict');return result;
}

async function executeUnlock(c,input,now,legacy=false){
  const expected=Object.fromEntries(fields.map(k=>[k,input[k]]));
  if(!id(expected.id)||!Number.isSafeInteger(expected.created)||expected.created<0||expected.created!==c.bound.created)fail('save-line');
  const old=await operationOutcome(c,expected.id,expected);if(old)return old;
  const form=megaTypedForm(expected.formKey,c.env);if(!form||form.dex!==expected.dex||!validMegaStoneType(expected.stoneType))fail('typed-intent',400);
  if(!stoneApplies(expected.stoneType,form))return rejectUnlock(c,expected,'stone-region',now);
  // T094 recheck: the save (rev + exact text) is read FIRST. Every A2 spend rewrites this row, so an A2 spend (even the one that
  // creates mega_region_spend) landing after this read fails this unlock's save compare-and-swap below instead of being
  // missed by the ownership reads that follow.
  const saved=await c.db.prepare('SELECT save,rev FROM saves WHERE account_id=?').bind(c.account).first();
  const a2=await a2OwnedSql(c.db,c.account,expected.created),own={sql:`(${ownedSql(form.formKey)} OR ${a2.sql})`,args:[...ownedArgs(c.account,form),...a2.args(form)]};
  const list=await rows(c.db,c.account),cycle=testMegaCycle(list,form.formKey),already=knownOwned(list,form)||(await a2Owned(c.db,c.account,expected.created,c.env)).has(form.formKey);
  if(!saved||JSON.parse(saved.save).created!==expected.created||!Number.isSafeInteger(saved.rev))fail('save-line');
  const pending=await typedMegaPendingFence(c.db,c.account);if(pending.pending)fail('pending-operation');
  let selected=null;
  if(!already){
    if(expected.stoneType==='universal')selected=list.find(r=>r.kind==='mega-stone'&&r.reward==='');
    if(!selected)selected=list.find(r=>{const g=grant(r);return g?.stoneType===expected.stoneType&&g.quantity>list.filter(s=>s.kind===SPEND&&parse(s.reward)?.grantKey===r.key).length;});
  }
  const owner=await historyOwner(c.account),opId=expected.id;
  if(!already&&!selected){
    return rejectUnlock(c,expected,'no-stones',now);
  }
  const unit=selected?.kind===GRANT?list.filter(s=>s.kind===SPEND&&parse(s.reward)?.grantKey===selected.key).length:0;
  const source=selected?.kind===GRANT?grant(selected).sourceRef:selected?ref('legacy',await megaTypedHash(selected.key)):null;
  const stoneIds=selected?[(await megaTypedHash(JSON.stringify([selected.kind,selected.key,unit]))).slice(0,32)]:[];
  const receipt={version:2,operationId:opId,owner,created:expected.created,formKey:form.formKey,stoneType:expected.stoneType,stoneIds,sourceRef:source,committedAt:now,revision:saved.rev+(already?0:1)};
  const op={version:2,state:'committed',intent:expected,receipt,acknowledged:legacy||already,...(cycle?{testCycle:TEST_MEGA_TASK}:{})};
  const statements=[];
  if(!already){
    const save=JSON.parse(saved.save);save.updated=now;
    statements.push(c.db.prepare(`UPDATE saves SET save=?,rev=rev+1,updated_at=? WHERE account_id=? AND rev=? AND save=? AND ${c.bound.sql} AND ${pending.sql}`).bind(JSON.stringify(save),now,c.account,saved.rev,saved.save,...c.bound.args,...pending.args));
    if(selected.kind==='mega-stone')statements.push(c.db.prepare(`UPDATE event_claims SET reward=?,at=? WHERE event='mega' AND account_id=? AND kind='mega-stone' AND key=? AND reward='' AND changes()=1 AND NOT ${own.sql}`).bind(String(form.dex),now,c.account,selected.key,...own.args));
    else statements.push(c.db.prepare(`INSERT INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'mega',?,'${SPEND}',?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM event_claims g WHERE g.event='mega' AND g.account_id=? AND g.kind='${GRANT}' AND g.key=? AND g.reward=? AND (SELECT COUNT(*) FROM event_claims s WHERE s.event='mega' AND s.account_id=g.account_id AND s.kind='${SPEND}' AND json_extract(s.reward,'$.grantKey')=g.key)=? AND json_extract(g.reward,'$.quantity')>?) AND NOT ${own.sql}`)
      .bind(c.account,opId,JSON.stringify({version:2,grantKey:selected.key,unit,stoneId:stoneIds[0],formKey:form.formKey}),now,c.account,selected.key,selected.reward,unit,unit,...own.args));
    if(cycle)statements.push(testMegaRightStatement(c.db,{account:c.account,formKey:form.formKey,operationId:opId,acquiredVia:'stone',now},true));
    else statements.push(c.db.prepare(`INSERT INTO event_claims(event,account_id,kind,key,reward,at) VALUES('mega',?,'${FORM}',?,json(CASE WHEN changes()=1 THEN ? ELSE 'mega-typed-spend-cas' END),?)`).bind(c.account,form.formKey,JSON.stringify({version:2,formKey:form.formKey,dex:form.dex,acquiredVia:'stone',operationId:opId}),now));
    statements.push(c.db.prepare("INSERT OR IGNORE INTO event_claims VALUES('mega',?,'mega-unlock',?,'typed-v2',?)").bind(c.account,String(form.dex),now));
  }
  statements.push(c.db.prepare(`INSERT INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'mega',?,'${OP}',?,?,? WHERE ${c.bound.sql} AND EXISTS(SELECT 1 FROM saves WHERE account_id=? AND rev=? AND json_extract(save,'$.created')=?) AND ${own.sql}`).bind(c.account,opId,JSON.stringify(op),now,...c.bound.args,c.account,receipt.revision,expected.created,...own.args));
  statements.push(c.db.prepare("SELECT json(CASE WHEN changes()=1 THEN 'true' ELSE 'mega-typed-operation-cas' END)"));
  try{await c.db.batch(statements);}catch(e){const won=await operationOutcome(c,opId,expected);if(won)return won;if(/malformed JSON|UNIQUE/i.test(e.message))fail('conflict');throw e;}
  return {...await operationOutcome(c,opId,expected),repeat:already};
}
export async function unlockLegacyTypedMega(db,account,dex,now,env={}){
  const form=effectiveMegaTypedForms(env).find(f=>f.dex===dex);if(!form)return {ok:false,error:'unknown-mega'};
  const c={db,account,env,bound:await megaClaimBinding(db,account)};
  return executeUnlock(c,{id:crypto.randomUUID().replaceAll('-',''),created:c.bound.created,dex,formKey:form.formKey,stoneType:'universal'},now,true);
}
export async function handleTypedMega(request,env,{now=Date.now(),cfg=null,readState=null}={}){
  env=extraMegaRequestEnv(request,env);
  try{
    const c=await context(request,env,now,cfg),params=new URL(request.url).searchParams;c.readState=readState;
    if(request.method==='GET'){
      const operationId=params.get('operation');if([...params.keys()].join('|')!=='operation'||!id(operationId))fail('typed-operation',400);
      const result=await operationOutcome(c,operationId);return json(result?(result.ok?200:409):404,result||{error:'operation-missing'},{'Cache-Control':'no-store'});
    }
    if(request.method!=='POST')fail('method',405);const b=await body(request);
    if(b?.action==='ack-unlock'){
      if(!exact(b,['action','version','id','created','rev'])||b.version!==2||!id(b.id)||b.created!==c.bound.created||!Number.isSafeInteger(b.rev))fail('typed-ack',400);
      const old=await operationOutcome(c,b.id);if(!old?.committed)fail('operation-missing');
      const changed=await c.db.prepare(`UPDATE event_claims SET reward=json_set(reward,'$.acknowledged',1,'$.ackAt',?) WHERE event='mega' AND account_id=? AND kind='${OP}' AND key=? AND json_extract(reward,'$.state')='committed' AND json_extract(reward,'$.intent.created')=? AND ${c.bound.sql} AND EXISTS(SELECT 1 FROM saves WHERE account_id=? AND rev=? AND json_extract(save,'$.created')=?)`).bind(now,c.account,b.id,b.created,...c.bound.args,c.account,b.rev,b.created).run();
      if(!changed.meta?.changes)fail('conflict');return json(200,{ok:true,acknowledged:true,id:b.id,created:b.created,formKey:old.receipt.formKey,stoneType:old.receipt.stoneType,rev:b.rev},{'Cache-Control':'no-store'});
    }
    if(!b||b.action!=='unlock'||b.version!==2||!exact(b,['action','version',...fields,...(Object.hasOwn(b,'rev')?['rev']:[])]))fail('typed-intent',400);
    const result=await executeUnlock(c,b,now);return json(result.ok?200:409,result,{'Cache-Control':'no-store'});
  }catch(e){if(e.status)return json(e.status,{error:e.code},{'Cache-Control':'no-store'});return dbError(e);}
}
