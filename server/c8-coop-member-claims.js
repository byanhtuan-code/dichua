import {regionalMegaBossStatement} from './c8-mega-typed-ledger.js';
// Fresh authenticated redemption of server history. No client defeats, roster, epoch or financial payload.
import {coopMegaClaimContext,ensureCoopMegaClaimsSchema} from './c8-coop-claims.js';
import {originLinkState,nativeChoiceSql} from './c8-coop-provenance.js';
import {MEMBER_FACT_JSON,MEMBER_FACT_ROWS} from './c8-coop-member-facts.js';
const ID=/^[a-f0-9]{32}$/;
const random=()=>crypto.randomUUID().replaceAll('-','');
function fail(code,status=409){throw Object.assign(Error(code),{code,status});}
async function context(request,env,input){
  if(!input||Object.keys(input).length!==1||!ID.test(input.admission||''))fail('participant-selector',400);
  const c=await coopMegaClaimContext().readCurrent(request,env);await ensureCoopMegaClaimsSchema(c.db);
  const tables=new Set((await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(r=>r.name));
  const ownerSql=`((r.ownership='original' AND r.original_subject=? AND r.origin_links=?) OR (r.ownership='chosen' AND EXISTS(SELECT 1 FROM c8_coop_choice_proofs q WHERE q.id=r.choice_ref AND q.admission=r.admission AND q.account_id=r.account_id AND q.original_subject=r.original_subject AND q.to_account=r.account_id AND q.choice='chosen' AND ${nativeChoiceSql(tables)})))`;
  const ownerArgs=[c.account,originLinkState(c.bound)];
  const where=`r.admission=? AND r.account_id=? AND r.save_created=? AND ${ownerSql} AND ${c.bound.sql}`;
  const args=[input.admission,c.account,c.created,...ownerArgs,...c.bound.args];
  return {...c,where,args};
}
async function read(c){return c.db.prepare(`SELECT r.*,${MEMBER_FACT_JSON} facts FROM c8_coop_member_rights r WHERE ${c.where}`).bind(...c.args).first();}
async function replay(c,r){
  const saved=await c.db.prepare(`SELECT m.* FROM c8_coop_member_claims m WHERE m.admission=? AND m.account_id=? AND m.original_subject=? AND m.save_created=? AND m.claim_id=? AND m.claim_lineage=?`).bind(r.admission,c.account,r.original_subject,c.created,r.claim_id,r.claim_lineage).first();
  if(!saved)fail('participant-receipt');
  return {ok:true,receipt:{...JSON.parse(saved.receipt),sourceEarned:!!saved.source_earned},repeat:true};
}
export async function claimCoopMegaParticipant(request,env,input){
  const c=await context(request,env,input),r=await read(c);if(!r)fail('participant-ownership');
  if(r.state==='accepted')return replay(c,r);
  if(r.state==='cancelled')fail('participant-cancelled');
  const facts=JSON.parse(r.facts);if(!facts.length)fail('shared-outcome-required');
  const [,,shared,nonce,hostHash]=facts[0];if(facts.some(f=>f[2]!==shared||f[3]!==nonce||f[4]!==hostHash))fail('shared-outcome-conflict');
  const claim=random(),at=Date.now(),receipt={accepted:true,admission:r.admission,claimId:claim,room:r.room,run:r.run,assurance:'policy-accepted-client-claim/1',defeats:facts.map(f=>f.slice(0,2))};
  try{await c.db.batch([
    c.db.prepare(`UPDATE c8_coop_member_rights AS r SET state='accepted',claim_id=?,claim_lineage=?,claimed_at=? WHERE ${c.where} AND r.state='open' AND ${MEMBER_FACT_JSON}=?`).bind(claim,c.lineage,at,...c.args,r.facts),
    c.db.prepare("INSERT INTO c8_coop_member_claims VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,json(CASE WHEN changes()=1 THEN ? ELSE 'c8-member-claim-cas' END),0,?)")
      .bind(r.admission,c.account,r.original_subject,c.created,r.room,r.run,claim,c.lineage,r.choice_ref||'original',shared,nonce,hostHash,r.facts,JSON.stringify(receipt),at),
    regionalMegaBossStatement(c.db,{account:c.account,mode:'coop-member',admission:r.admission,nonce:claim,now:at}),
    c.db.prepare('UPDATE c8_coop_member_claims SET source_earned=changes() WHERE admission=? AND claim_id=?').bind(r.admission,claim),
    c.db.prepare("UPDATE c8_mega_admissions SET state='member-settled' WHERE id=? AND account_id=? AND state='admitted'").bind(r.admission,c.account)
  ]);}catch(e){const after=await read(c);if(after?.state==='accepted')return replay(c,after);if(after?.state==='cancelled')fail('participant-cancelled');throw e;}
  return {...await replay(c,await read(c)),repeat:false};
}
export async function cancelCoopMegaParticipant(request,env,input){
  const c=await context(request,env,input);
  const results=await c.db.batch([
    c.db.prepare(`UPDATE c8_coop_member_rights AS r SET state='cancelled',cancel_reason='explicit-cancel',cancelled_at=? WHERE ${c.where} AND r.state='open' AND NOT EXISTS(${MEMBER_FACT_ROWS})`).bind(Date.now(),...c.args),
    c.db.prepare(`UPDATE c8_mega_admissions SET state='cancelled' WHERE id=? AND account_id=? AND state='admitted' AND EXISTS(SELECT 1 FROM c8_coop_member_rights WHERE admission=? AND state='cancelled' AND cancel_reason='explicit-cancel')`).bind(input.admission,c.account,input.admission)
  ]);
  const r=await read(c);if(!r)fail('participant-ownership');
  if(r.state==='cancelled')return {ok:true,cancelled:true,repeat:!results[0].meta?.changes,reason:r.cancel_reason};
  if(r.state==='accepted')return {ok:true,cancelled:false,alreadyAccepted:true,...await replay(c,r)};
  if(JSON.parse(r.facts).length)return {ok:true,cancelled:false,claimable:true,alreadySharedAccepted:true};
  fail('participant-conflict');
}
