import {regionalMegaBossStatement} from './c8-mega-typed-ledger.js';
import {SOLO_RUN_SCHEMA,soloRunEnabled,soloWriterFence} from './solo-run-policy.js';
// Authenticated typed client claims, not server-observed combat. Native run acceptance owns the winning nonce.
import {json,body,gameContext,playerRow,dbError} from './pt-game.js';
import {ensureEventSchema} from './pt-event.js';
import {selectMegaEncounter} from './c8-mega-encounter-policy.js';
import catalog from './c8-mega-enemy-catalog.json' with {type:'json'};
import {MAX_TIME_S} from './plausible.js';
// Native ordinary limit3600s / rift check30s, plus two eligible ordinary slots; not a wall expiry.
const POLICY='policy-accepted-client-claim/1',ID=/^[a-f0-9]{32}$/,MAX_ENTRIES=122;
// One line of a save may hold at most this many unfinished admissions across every mode.
export const MEGA_ADMISSION_CAPACITY=5;
/* An unfinished admission stops counting towards that capacity after the longest run the claim path accepts (MAX_TIME_S)
   plus one margin for request latency and clock skew. Expiry is not a lifetime on the row: it changes no state, so a run
   that really happened can still finish late and is credited exactly once. */
export const MEGA_ADMISSION_SLOT_MS=(MAX_TIME_S+300)*1000;
const randomId=()=>crypto.randomUUID().replaceAll('-','');
const sha=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(n=>n.toString(16).padStart(2,'0')).join('');
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join('|')===[...keys].sort().join('|');
const reply=(status,value)=>json(status,value,{'Cache-Control':'no-store'});
export const MEGA_CLAIM_SCHEMA=Object.freeze([
  `CREATE TABLE IF NOT EXISTS c8_mega_admissions(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,lineage TEXT NOT NULL,request_id TEXT NOT NULL,mode TEXT NOT NULL,region TEXT NOT NULL,catalog_revision TEXT NOT NULL,policy_revision TEXT NOT NULL,started_at INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'admitted',encounter_rev INTEGER NOT NULL DEFAULT 0,finish_id TEXT,payload_hash TEXT,native_nonce TEXT,native_run_id INTEGER,UNIQUE(account_id,request_id))`,
  `CREATE INDEX IF NOT EXISTS c8_mega_pending ON c8_mega_admissions(account_id,save_created,state,id)`,
  `CREATE TABLE IF NOT EXISTS c8_mega_encounters(id TEXT PRIMARY KEY,admission TEXT NOT NULL,entry_id TEXT NOT NULL,kind TEXT NOT NULL,native_slot INTEGER NOT NULL,spawn_sim_ms INTEGER NOT NULL,descriptor TEXT NOT NULL,issued_at INTEGER NOT NULL,UNIQUE(admission,entry_id),UNIQUE(admission,kind,native_slot))`,
  `CREATE TABLE IF NOT EXISTS c8_mega_claim_receipts(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,finish_id TEXT NOT NULL,payload_hash TEXT NOT NULL,native_run_id INTEGER NOT NULL,native_nonce TEXT NOT NULL,receipt TEXT NOT NULL,source_earned INTEGER NOT NULL DEFAULT 0,accepted_at INTEGER NOT NULL,UNIQUE(account_id,finish_id))`,
  `CREATE TABLE IF NOT EXISTS c8_boss_lineage_fences(account_id TEXT PRIMARY KEY,original_subject TEXT NOT NULL,used_at INTEGER NOT NULL)`,
  `CREATE TRIGGER IF NOT EXISTS c8_boss_spent AFTER UPDATE OF reward ON event_claims WHEN NEW.event='mega' AND NEW.kind='mega-stone' AND NEW.key='boss' AND NEW.reward<>'' BEGIN INSERT OR IGNORE INTO c8_boss_lineage_fences(account_id,original_subject,used_at) VALUES(NEW.account_id,NEW.account_id,NEW.at); END`
]);
export async function ensureMegaClaimsSchema(db){await ensureEventSchema(db);for(const sql of MEGA_CLAIM_SCHEMA)await db.prepare(sql).run();}

// Capture native indexed identity rows, and guard the same values INSIDE each write transaction.
export async function megaClaimBinding(db,account){
  const saved=await db.prepare('SELECT save FROM saves WHERE account_id=?').bind(account).first();
  const created=saved&&JSON.parse(saved.save).created;
  if(!Number.isSafeInteger(created))throw Error('save-line');
  const parts=[],checks=["EXISTS(SELECT 1 FROM saves WHERE account_id=? AND json_extract(save,'$.created')=?)","EXISTS(SELECT 1 FROM players WHERE account_id=? AND nick IS NOT NULL AND banned=0)"],args=[account,created,account];
  const specs=[['account_links','google_id,tg_id,linked_at','google_id','google_id'],['link_events','tg_id,google_id,keep,archive_id,archived_created,at','tg_id','tg_id'],['password_aliases','source,target,archived_created,linked_at','source','source'],['password_credentials','account_id,generation,auth_epoch','account_id','account_id']];
  for(const [table,columns,key,order] of specs){
    const exists=!!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(table).first();
    if(!exists){checks.push("NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?)");args.push(table);parts.push([table,null]);continue;}
    const rows=(await db.prepare(`SELECT ${columns} FROM ${table} WHERE ${key}=? ORDER BY ${order}`).bind(account).all()).results||[];
    const tuples=rows.map(row=>columns.split(',').map(c=>row[c]??null)),text=JSON.stringify(tuples);parts.push([table,tuples]);
    checks.push(`(SELECT json_group_array(json_array(${columns})) FROM (SELECT ${columns} FROM ${table} WHERE ${key}=? ORDER BY ${order}))=?`);args.push(account,text);
  }
  // Rejected native runs retain their history without requiring an unbanned reward recipient.
  return {created,lineage:JSON.stringify(parts),sql:checks.join(' AND '),args,identitySql:checks.filter((v,i)=>i!==1).join(' AND '),identityArgs:args.filter((v,i)=>i!==2)};
}
const binding=megaClaimBinding;
const publicAdmission=a=>({id:a.id,created:a.save_created,mode:a.mode,region:a.region,catalogRevision:a.catalog_revision,policyRevision:a.policy_revision,startedAt:a.started_at,state:a.state});
async function admissionFor(db,account,id){return ID.test(id||'')?db.prepare('SELECT * FROM c8_mega_admissions WHERE id=? AND account_id=?').bind(id,account).first():null;}
async function freshContext(request,env,account,now,cfg=null){const c=await gameContext(request,env,now,cfg);if(c.error||c.account!==account)throw Error('identity');return c;}
export async function handleMegaRun(request,env,{now=Date.now(),cfg=null}={}){
  try{
    if(!['GET','POST'].includes(request.method))return reply(405,{error:'method'});
    const c=await gameContext(request,env,now,cfg);if(c.error)return c.error;if(!c.account)return reply(401,{error:'signed-out'});
    const profile=await playerRow(c.db,c.account);if(!profile||profile.banned)return reply(403,{error:'locked'});
    await ensureMegaClaimsSchema(c.db);const bound=await binding(c.db,c.account);
    if(request.method==='GET'){
      const id=new URL(request.url).searchParams.get('admission');
      if(id){
        const a=await admissionFor(c.db,c.account,id);if(!a||a.save_created!==bound.created||a.lineage!==bound.lineage)return reply(409,{error:'admission'});
        const entries=(await c.db.prepare('SELECT id,descriptor FROM c8_mega_encounters WHERE admission=? ORDER BY issued_at,id LIMIT ?').bind(a.id,MAX_ENTRIES).all()).results||[];
        return reply(200,{ok:true,admission:publicAdmission(a),encounters:entries.map(e=>({instance:e.id,descriptor:JSON.parse(e.descriptor)}))});
      }
      // Only the slots that still count are listed: the same cutoff the start INSERT applies.
      const pending=(await c.db.prepare("SELECT * FROM c8_mega_admissions WHERE account_id=? AND save_created=? AND state='admitted' AND started_at>? ORDER BY started_at,id LIMIT ?").bind(c.account,bound.created,now-MEGA_ADMISSION_SLOT_MS,MEGA_ADMISSION_CAPACITY).all()).results||[];
      return reply(200,{ok:true,pending:pending.map(publicAdmission),capacity:MEGA_ADMISSION_CAPACITY,slotMs:MEGA_ADMISSION_SLOT_MS});
    }
    const input=await body(request);if(!input)return reply(400,{error:'bad-body'});
    if(soloRunEnabled(env))await c.db.prepare(SOLO_RUN_SCHEMA).run();
    const soloFence=await soloWriterFence(c.db,c.account,request.headers.get('X-PT-Solo-Run'),now);
    if(soloFence.pending)return reply(409,{error:'solo-run-active'});
    bound.sql+=' AND '+soloFence.sql;bound.args.push(...soloFence.args);
    bound.identitySql+=' AND '+soloFence.sql;bound.identityArgs.push(...soloFence.args);
    if(input.action==='cancel'){
      if(!exact(input,['action','v','admission'])||input.v!==1||!ID.test(input.admission))return reply(400,{error:'cancel-admission'});
      const a=await admissionFor(c.db,c.account,input.admission);
      if(!a||a.save_created!==bound.created||a.lineage!==bound.lineage)return reply(409,{error:'admission'});
      if(a.mode==='daily-training')return reply(409,{error:'native-cancel-required'});
      if(a.mode==='coop-member')return reply(409,{error:'participant-cancel-required'});
      // A co-op host cancels through its own route, which also proves that no co-op receipt or native finalization exists.
      if(a.mode==='coop-host')return reply(409,{error:'coop-cancel-required'});
      const receipt=await c.db.prepare('SELECT admission FROM c8_mega_claim_receipts WHERE admission=? AND account_id=?').bind(a.id,c.account).first();
      if(receipt||['accepted','rejected'].includes(a.state))return reply(409,{error:'claim-finalized',cancelled:false,state:a.state});
      if(a.state==='cancelled')return reply(200,{ok:true,cancelled:true,admission:publicAdmission(a),repeat:true});
      if(a.state!=='admitted')return reply(409,{error:'admission-state',cancelled:false,state:a.state});
      await freshContext(request,env,c.account,now,cfg);
      // The existing state is the terminal fence. A racing native finish must win or roll back its whole batch.
      const changed=await c.db.prepare(`UPDATE c8_mega_admissions SET state='cancelled' WHERE id=? AND account_id=? AND save_created=? AND lineage=? AND state='admitted'
        AND NOT EXISTS(SELECT 1 FROM c8_mega_claim_receipts WHERE admission=?) AND ${bound.sql}`)
        .bind(a.id,c.account,bound.created,bound.lineage,a.id,...bound.args).run();
      const settled=await admissionFor(c.db,c.account,a.id);
      if(settled?.state==='cancelled')return reply(200,{ok:true,cancelled:true,admission:publicAdmission(settled),repeat:!changed.meta?.changes});
      return reply(409,{error:['accepted','rejected'].includes(settled?.state)?'claim-finalized':'admission-state',cancelled:false,recoverable:true});
    }
    if(input.action==='start'){
      if(!exact(input,['action','v','requestId','created','mode','region'])||input.v!==1||!ID.test(input.requestId)||input.created!==bound.created||input.mode!=='ordinary-solo'||!catalog.policy.regions.includes(input.region))return reply(400,{error:'admission'});
      let old=await c.db.prepare('SELECT * FROM c8_mega_admissions WHERE account_id=? AND request_id=?').bind(c.account,input.requestId).first();
      const matches=old=>old.save_created===bound.created&&old.lineage===bound.lineage&&old.region===input.region&&old.mode===input.mode;
      if(old)return reply(matches(old)?200:409,{...(matches(old)?{ok:true,admission:publicAdmission(old),repeat:true}:{error:'request-reused'})});
      const id=randomId();await freshContext(request,env,c.account,now,cfg);
      const inserted=await c.db.prepare(`INSERT INTO c8_mega_admissions(id,account_id,original_subject,save_created,lineage,request_id,mode,region,catalog_revision,policy_revision,started_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${bound.sql} AND (SELECT COUNT(*) FROM c8_mega_admissions WHERE account_id=? AND save_created=? AND state='admitted' AND started_at>?)<${MEGA_ADMISSION_CAPACITY} ON CONFLICT(account_id,request_id) DO NOTHING`)
        .bind(id,c.account,c.account,bound.created,bound.lineage,input.requestId,input.mode,input.region,catalog.revision,POLICY,now,...bound.args,c.account,bound.created,now-MEGA_ADMISSION_SLOT_MS).run();
      old=await c.db.prepare('SELECT * FROM c8_mega_admissions WHERE account_id=? AND request_id=?').bind(c.account,input.requestId).first();
      if(!old){const count=await c.db.prepare("SELECT COUNT(*) AS n FROM c8_mega_admissions WHERE account_id=? AND save_created=? AND state='admitted' AND started_at>?").bind(c.account,bound.created,now-MEGA_ADMISSION_SLOT_MS).first();return reply(409,{error:count.n>=MEGA_ADMISSION_CAPACITY?'pending-limit':'identity',recoverable:true});}
      if(!matches(old))return reply(409,{error:'request-reused'});
      return reply(200,{ok:true,admission:publicAdmission(old),repeat:!inserted.meta?.changes});
    }
    if(input.action!=='encounter'||!exact(input,['action','v','admission','entryId','kind','nativeSlot','spawnSimTimeMs'])||input.v!==1||!ID.test(input.admission)||!ID.test(input.entryId)||!['ordinary','rift'].includes(input.kind)||!Number.isSafeInteger(input.nativeSlot)||input.nativeSlot<1)return reply(400,{error:'encounter'});
    const a=await admissionFor(c.db,c.account,input.admission);
    if(!a||a.mode!=='ordinary-solo'||a.save_created!==bound.created||a.lineage!==bound.lineage||a.state!=='admitted')return reply(409,{error:'admission'});
    const existing=await c.db.prepare('SELECT * FROM c8_mega_encounters WHERE admission=? AND entry_id=?').bind(a.id,input.entryId).first();
    if(existing){if(existing.kind!==input.kind||existing.native_slot!==input.nativeSlot||existing.spawn_sim_ms!==input.spawnSimTimeMs)return reply(409,{error:'request-reused'});return reply(200,{ok:true,instance:existing.id,descriptor:JSON.parse(existing.descriptor),repeat:true});}
    if(a.catalog_revision!==catalog.revision)return reply(409,{error:'catalog-updated'});
    const rows=(await c.db.prepare('SELECT * FROM c8_mega_encounters WHERE admission=? ORDER BY issued_at,id').bind(a.id).all()).results||[];
    if(rows.length>=MAX_ENTRIES||!Number.isSafeInteger(input.spawnSimTimeMs)||input.spawnSimTimeMs<0||input.spawnSimTimeMs>3600000||input.spawnSimTimeMs>now-a.started_at+10000||rows.some(r=>r.spawn_sim_ms>input.spawnSimTimeMs))return reply(409,{error:'spawn-time'});
    const slots=catalog.policy.bossSlots.filter(s=>s>=catalog.policy.from).filter((s,i)=>i%catalog.policy.every===0);
    const previous=rows.filter(r=>r.kind===input.kind),next=input.kind==='ordinary'?slots[previous.length]:previous.length+1;
    if(input.nativeSlot!==next)return reply(409,{error:'slot-order'});
    const saved=await c.db.prepare('SELECT save FROM saves WHERE account_id=?').bind(c.account).first();
    const descriptor=selectMegaEncounter({...input,region:a.region,usedForms:rows.map(r=>JSON.parse(r.descriptor)).filter(d=>d.kind==='ordinary'&&d.mega).map(d=>d.key),legends:JSON.parse(saved.save).legends||{}});
    const instance=randomId();await freshContext(request,env,c.account,now,cfg);
    try{await c.db.batch([
      c.db.prepare(`UPDATE c8_mega_admissions SET encounter_rev=encounter_rev+1 WHERE id=? AND account_id=? AND state='admitted' AND encounter_rev=? AND ${bound.sql}`).bind(a.id,c.account,a.encounter_rev,...bound.args),
      c.db.prepare("INSERT INTO c8_mega_encounters(id,admission,entry_id,kind,native_slot,spawn_sim_ms,descriptor,issued_at) VALUES(?,?,?,?,?,?,json(CASE WHEN changes()=1 THEN ? ELSE 'c8-encounter-cas' END),?)").bind(instance,a.id,input.entryId,input.kind,input.nativeSlot,input.spawnSimTimeMs,JSON.stringify(descriptor),now)
    ]);}catch(e){if(/malformed JSON|UNIQUE constraint/i.test(String(e.message)))return reply(409,{error:'retry-entry',recoverable:true});throw e;}
    return reply(200,{ok:true,instance,descriptor,repeat:false});
  }catch(e){if(['identity','save-line'].includes(e.message))return reply(409,{error:e.message});return dbError(e);}
}

export async function replayMegaClaim(db,account,admission,payloadHash){
  const row=await db.prepare('SELECT * FROM c8_mega_claim_receipts WHERE admission=? AND account_id=?').bind(admission,account).first();
  if(!row)return null;if(row.payload_hash!==payloadHash)return {error:'claim-reused',status:409};
  return {receipt:{...JSON.parse(row.receipt),sourceEarned:!!row.source_earned},nativeRunId:row.native_run_id};
}
export async function prepareMegaClaim({db,account,request,env,now,cfg=null},claim,finish){
  if(!exact(claim,['v','admission','finishId','defeats'])||claim.v!==1||!ID.test(claim.admission)||claim.finishId!==claim.admission||finish.rid!==claim.finishId||!Array.isArray(claim.defeats)||claim.defeats.length>MAX_ENTRIES)return {error:'bad-claim',status:400};
  await ensureMegaClaimsSchema(db);const a=await admissionFor(db,account,claim.admission),bound=await binding(db,account);
  if(!a||a.save_created!==bound.created||a.mode!=='ordinary-solo'||a.region!==finish.region)return {error:'claim-binding',status:409};
  const seen=new Set(),defeats=[];
  for(const d of claim.defeats){if(!exact(d,['instance','defeatedAtMs'])||!ID.test(d.instance)||!Number.isSafeInteger(d.defeatedAtMs)||d.defeatedAtMs<0||seen.has(d.instance))return {error:'bad-defeat',status:400};seen.add(d.instance);defeats.push([d.instance,d.defeatedAtMs]);}
  defeats.sort((x,y)=>x[0].localeCompare(y[0]));
  const payloadHash=await sha(JSON.stringify([1,a.id,claim.finishId,a.mode,null,a.region,finish.partner_dex,finish.time_s,finish.kills,finish.level,finish.rules,finish.build,defeats]));
  const replay=await replayMegaClaim(db,account,a.id,payloadHash);if(replay)return replay.error?replay:{replay};
  if(a.lineage!==bound.lineage||a.state!=='admitted'||!Number.isSafeInteger(finish.time_s)||finish.time_s*1000>now-a.started_at+10000)return {error:'claim-state',status:409};
  const issued=(await db.prepare('SELECT * FROM c8_mega_encounters WHERE admission=?').bind(a.id).all()).results||[];
  // Native handleRun receives Math.floor(simulation time); keep the final fractional second valid.
  for(const [id,time] of defeats){const e=issued.find(x=>x.id===id),descriptor=e&&JSON.parse(e.descriptor);if(!e||!descriptor.mega||descriptor.catalogRevision!==a.catalog_revision||time<e.spawn_sim_ms||time>Math.min((finish.time_s+1)*1000-1,3600000)||time>now-a.started_at+10000)return {error:'unissued-defeat',status:409};}
  await freshContext(request,env,account,now,cfg);
  return {db,account,now,admission:a,bound,finishId:claim.finishId,payloadHash,defeats};
}
// Append AFTER native insert/C4 outbox. Each C8 gate references the actual winning run nonce, not last_row_id.
export function megaClaimStatements(p,{nonce,accepted=true}){
  const {db,account,admission:a,bound,now}=p;
  const native="SELECT id FROM runs WHERE account_id=? AND created_at=? AND json_extract(build,'$.rid')=? AND json_extract(build,'$.nonce')=? AND "+(accepted?"flags=''":"flags<>''");
  const args=[account,now,p.finishId,nonce];
  const receipt={admission:a.id,finishId:p.finishId,accepted,assurance:accepted?'policy-accepted-client-claim':null,catalogRevision:a.catalog_revision,policyRevision:a.policy_revision,defeats:p.defeats};
  return [
    db.prepare(`UPDATE c8_mega_admissions SET state=?,finish_id=?,payload_hash=?,native_nonce=?,native_run_id=(${native}) WHERE id=? AND account_id=? AND state='admitted' AND (${native}) IS NOT NULL AND ${accepted?bound.sql:bound.identitySql}`)
      .bind(accepted?'accepted':'rejected',p.finishId,p.payloadHash,nonce,...args,a.id,account,...args,...(accepted?bound.args:bound.identityArgs)),
    db.prepare(`INSERT INTO c8_mega_claim_receipts(admission,account_id,original_subject,save_created,finish_id,payload_hash,native_run_id,native_nonce,receipt,accepted_at) VALUES(?,?,?,?,?,?,(${native}),?,json(CASE WHEN changes()=1 THEN ? ELSE 'c8-claim-cas' END),?)`)
      .bind(a.id,account,a.original_subject,a.save_created,p.finishId,p.payloadHash,...args,nonce,JSON.stringify(receipt),now),
    regionalMegaBossStatement(db,{account,mode:'ordinary-solo',admission:a.id,nonce,now}),
    db.prepare('UPDATE c8_mega_claim_receipts SET source_earned=changes() WHERE admission=? AND native_nonce=?').bind(a.id,nonce)
  ];
}
export async function answerMegaClaim(p){return replayMegaClaim(p.db,p.account,p.admission.id,p.payloadHash);}
