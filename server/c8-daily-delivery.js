// Native C2 supplies the opaque capability's descriptor and sole original reward policy.
import {megaClaimBinding} from './c8-mega-claims.js';
import {originLinkState,nativeChoiceSql} from './c8-coop-provenance.js';
import {DAILY_DELIVERY_PROTOCOL,requireDailyDeliveryProtocolSchema} from './c8-daily-delivery-schema.js';
import {MAX_SAVE_BYTES} from './pt-cloud.js';
const ID=/^[a-f0-9]{32}$/;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===[...keys].sort().join('|');
function fail(code,status=409){throw Object.assign(Error(code),{code,status});}
export function dailyDeliverySelector(input){
  if(!exact(input,['protocol','id','admission','created','finishId'])||input.protocol!==DAILY_DELIVERY_PROTOCOL||![input.id,input.admission,input.finishId].every(x=>ID.test(x||''))||!Number.isSafeInteger(input.created)||input.created<0)fail('daily-delivery-selector',400);
  return input;
}
const publicIdentity=r=>({protocol:r.protocol,id:r.id,admission:r.admission,created:r.save_created,finishId:r.finish_id});
// Joins the permanent typed receipt and actual native winner, never a client acceptance boolean.
const winner=`JOIN c8_daily_admission_bindings b ON b.admission=r.admission AND b.account_id=r.account_id AND b.original_subject=r.original_subject AND b.mode=r.mode AND b.parent_id=r.parent_id AND b.day=r.day AND b.delivery_protocol=r.protocol
 JOIN c8_mega_admissions a ON a.id=r.admission AND a.account_id=r.account_id AND a.original_subject=r.original_subject AND a.save_created=r.save_created AND a.mode=r.mode AND a.state='accepted' AND a.finish_id=r.finish_id AND a.payload_hash=r.payload_hash AND a.native_nonce=r.native_nonce
 JOIN c8_daily_claim_receipts h ON h.admission=r.admission AND h.account_id=r.account_id AND h.original_subject=r.original_subject AND h.save_created=r.save_created AND h.mode=r.mode AND h.parent_id=r.parent_id AND h.finish_id=r.finish_id AND h.payload_hash=r.payload_hash AND h.native_fingerprint=r.native_fingerprint AND h.native_nonce=r.native_nonce
 JOIN c2_daily_finishes n ON n.account_id=r.account_id AND n.mode=r.mode AND n.parent_id=r.parent_id AND n.day=r.day AND n.started_at=b.started_at AND n.created=r.save_created AND n.admission_id=r.admission AND n.finish_id=r.finish_id AND n.payload_hash=r.payload_hash AND n.fingerprint=r.native_fingerprint AND n.nonce=r.native_nonce AND n.accepted=1 AND n.flags=''
 AND json_extract(h.receipt,'$.accepted')=1 AND json_extract(h.receipt,'$.deliveryProtocol')=r.protocol`;
async function owner(db,account,bound){
  const tables=new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(r=>r.name));
  return {sql:`((r.ownership='original' AND r.original_subject=? AND r.origin_links=?) OR (r.ownership='chosen' AND EXISTS(SELECT 1 FROM c8_daily_delivery_choices q WHERE q.id=r.choice_ref AND q.admission=r.admission AND q.account_id=r.account_id AND q.original_subject=r.original_subject AND q.to_account=r.account_id AND q.choice='chosen' AND ${nativeChoiceSql(tables)})))`,args:[account,originLinkState(bound)]};
}
async function lookup(db,account,input){
  dailyDeliverySelector(input);await requireDailyDeliveryProtocolSchema(db);
  const bound=await megaClaimBinding(db,account),proof=await owner(db,account,bound);
  const where=`r.id=? AND r.account_id=? AND r.protocol=? AND r.admission=? AND r.save_created=? AND r.finish_id=? AND r.save_created=? AND ${proof.sql} AND ${bound.sql}`;
  const args=[input.id,account,input.protocol,input.admission,input.created,input.finishId,bound.created,...proof.args,...bound.args];
  const row=await db.prepare(`SELECT r.*,s.save,s.rev FROM c8_daily_reward_deliveries r ${winner} JOIN saves s ON s.account_id=r.account_id AND json_extract(s.save,'$.created')=r.save_created WHERE ${where}`).bind(...args).first();
  // T117: 'held' = the save route took an upload without this credit and holds it for the page to apply by id. A cached page
  // that cannot apply grants still reads its delivery and reaches ACK (as committed); the hold itself is never released by it.
  if(!row)fail('delivery-missing',404);if(!['committed','acknowledged','held'].includes(row.state)||!Number.isSafeInteger(row.credited_revision)||row.credited_revision<1||!Number.isSafeInteger(row.rev)||row.rev<row.credited_revision)fail('daily-delivery-state',503);
  return {row,where,args};
}
export async function queryDailyRewardDelivery(db,account,input){
  const {row}=await lookup(db,account,input);
  return {ok:true,delivery:{...publicIdentity(row),state:row.state==='held'?'committed':row.state,creditedRevision:row.credited_revision,revision:row.rev,save:JSON.parse(row.save)}};
}
export async function acknowledgeDailyRewardDelivery(db,account,input,now){
  if(!exact(input,['protocol','id','admission','created','finishId','rev'])||!Number.isSafeInteger(input.rev)||input.rev<1)fail('daily-delivery-ack',400);
  const {rev,...selector}=input,{row,where,args}=await lookup(db,account,selector);
  if(row.rev!==rev||rev<row.credited_revision)fail('conflict');
  const changed=await db.prepare(`UPDATE c8_daily_reward_deliveries AS r SET state=CASE WHEN r.state='held' THEN 'held' ELSE 'acknowledged' END,ack_revision=CASE WHEN r.state='held' THEN r.ack_revision ELSE ? END,acknowledged_at=CASE WHEN r.state='held' THEN r.acknowledged_at ELSE COALESCE(acknowledged_at,?) END WHERE ${where} AND EXISTS(SELECT 1 FROM saves WHERE account_id=r.account_id AND rev=? AND json_extract(save,'$.created')=r.save_created) AND EXISTS(SELECT 1 FROM c8_daily_reward_deliveries r ${winner} WHERE r.id=?)`).bind(rev,now,...args,rev,input.id).run();
  if(!changed.meta?.changes)fail('conflict');
  return {ok:true,acknowledged:true,delivery:{...publicIdentity(row),state:'acknowledged',creditedRevision:row.credited_revision,revision:rev}};
}
// Called only with the result of actual native dailyRewardDeliveryDescriptor, inside its winning batch.
export async function dailyRewardDeliveryStatements(c,a,descriptor,now){
  const d=descriptor;
  if(!d||d.db!==c.db||d.account!==c.account||d.protocol!==DAILY_DELIVERY_PROTOCOL||d.admission!==a.id||d.created!==c.bound.created||d.mode!=='daily-ranked'||a.mode!==d.mode||a.delivery_protocol!==d.protocol||d.parentId!==a.parent_id||d.day!==a.day||!ID.test(d.id)||!ID.test(d.finishId)||!d.winningPredicate?.sql||!Array.isArray(d.winningPredicate.args))fail('daily-delivery-binding');
  if(!exact(d.originalReward,['t1'])||!Number.isSafeInteger(d.originalReward.t1)||d.originalReward.t1<=0)fail('daily-delivery-reward',503);
  const saved=await c.db.prepare('SELECT save,rev FROM saves WHERE account_id=?').bind(c.account).first();if(!saved||!Number.isSafeInteger(saved.rev)||saved.rev<1||!Number.isSafeInteger(saved.rev+1))fail('save-line');
  const save=JSON.parse(saved.save),before=save.tickets?.t1??0,marker=save.c8Economy?.dailyOriginal??0;
  if(save.created!==d.created||!Number.isSafeInteger(before)||before<0||!Number.isSafeInteger(before+d.originalReward.t1)||!Number.isSafeInteger(marker)||marker<0||!Number.isSafeInteger(marker+1))fail('daily-delivery-economy');
  save.tickets={...save.tickets,t1:before+d.originalReward.t1};save.c8Economy={...save.c8Economy,dailyOriginal:marker+1};save.updated=now;
  const encoded=JSON.stringify(save);if(new TextEncoder().encode(encoded).length>MAX_SAVE_BYTES)fail('too-large',413);
  return [
    c.db.prepare(`UPDATE saves SET save=?,rev=rev+1,updated_at=? WHERE account_id=? AND rev=? AND save=? AND ${c.bound.sql} AND EXISTS(${d.winningPredicate.sql}) AND EXISTS(SELECT 1 FROM c8_daily_claim_receipts h WHERE h.admission=? AND h.account_id=? AND h.finish_id=? AND h.payload_hash=? AND h.native_fingerprint=?) AND NOT EXISTS(SELECT 1 FROM c8_daily_reward_deliveries WHERE account_id=? AND state='committed') AND NOT EXISTS(SELECT 1 FROM event_claims WHERE event='limited' AND account_id=? AND kind='operation' AND json_extract(reward,'$.state')='committed' AND COALESCE(json_extract(reward,'$.acknowledged'),0)=0)`)
      .bind(encoded,now,c.account,saved.rev,saved.save,...c.bound.args,...d.winningPredicate.args,a.id,c.account,d.finishId,d.payloadHash,d.nativeFingerprint,c.account,c.account),
    c.db.prepare(`INSERT INTO c8_daily_reward_deliveries(id,protocol,admission,account_id,original_subject,save_created,mode,parent_id,day,finish_id,payload_hash,native_fingerprint,native_nonce,original_reward,credited_revision,committed_at,origin_links) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,h.native_nonce,json(CASE WHEN changes()=1 THEN ? ELSE 'c8-daily-delivery-cas' END),?,?,? FROM c8_daily_claim_receipts h WHERE h.admission=? AND h.account_id=?`)
      .bind(d.id,d.protocol,a.id,c.account,a.original_subject,d.created,d.mode,d.parentId,d.day,d.finishId,d.payloadHash,d.nativeFingerprint,JSON.stringify(d.originalReward),saved.rev+1,now,originLinkState(c.bound),a.id,c.account)
  ];
}
export async function canonicalDailyRewardReadback(db,descriptor){
  const d=descriptor;if(d.db!==db)fail('daily-delivery-binding');
  const result=await queryDailyRewardDelivery(db,d.account,{protocol:d.protocol,id:d.id,admission:d.admission,created:d.created,finishId:d.finishId});
  const row=await db.prepare('SELECT payload_hash,native_fingerprint FROM c8_daily_reward_deliveries WHERE id=? AND account_id=?').bind(d.id,d.account).first();
  if(row?.payload_hash!==d.payloadHash||row?.native_fingerprint!==d.nativeFingerprint)fail('daily-delivery-binding');
  return result.delivery;
}
