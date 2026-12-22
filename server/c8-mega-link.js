import {typedMegaLinkStatements} from './c8-mega-stone-types.js';
// Native link handlers supply the authenticated chosen/losing identities. No wallet union or auth logic.
import {nativeChoiceSql} from './c8-coop-provenance.js';
import {MEMBER_FACT_JSON} from './c8-coop-member-facts.js';
const REQUIRED=['c8_mega_admissions','c8_mega_encounters','c8_mega_claim_receipts','c8_boss_lineage_fences'];
const MOVES=['c8_mega_admissions','c8_mega_claim_receipts','c8_boss_lineage_fences'];
const COOP=['c8_coop_finalizations','c8_coop_admission_bindings','c8_coop_claim_receipts','c8_coop_participants','c8_coop_encounter_participants','c8_coop_member_rights','c8_coop_choice_proofs','c8_coop_member_claims'];
const DAILY=['c2_daily_training_attempts','c2_daily_finishes','c8_daily_admission_bindings','c8_daily_claim_receipts','c8_daily_reward_deliveries','c8_daily_delivery_choices'];
export function megaLinkStatements(db,{canonical,chosen,loser,archive,now,tables,proof}){
  const count=REQUIRED.filter(t=>tables.has(t)).length;
  const coop=COOP.filter(t=>tables.has(t)).length;
  const daily=DAILY.filter(t=>tables.has(t)).length;
  const typed=typedMegaLinkStatements(db,{canonical,chosen,loser,archive,now,tables});
  // The native archive choice must not orphan an active account checkpoint. This guard runs in its same batch.
  if(tables.has('solo_runs'))typed.before.unshift(db.prepare(`SELECT json(CASE WHEN NOT EXISTS(
    SELECT 1 FROM solo_runs WHERE account_id IN (?,?,?) AND phase='active' AND expires_at>?) THEN 'true' ELSE 'solo-run-active' END)`)
    .bind(canonical,chosen,loser,now));
  if(tables.has('solo_run_receipts')) {
    if(loser!==archive)typed.before.push(db.prepare('UPDATE solo_run_receipts SET account_id=? WHERE account_id=?').bind(archive,loser));
    if(chosen!==canonical)typed.before.push(db.prepare('UPDATE solo_run_receipts SET account_id=? WHERE account_id=?').bind(canonical,chosen));
  }
  if(!count&&!coop&&!daily)return typed;
  if(count!==REQUIRED.length||(coop!==0&&coop!==COOP.length)||(daily!==0&&daily!==DAILY.length))throw Error('mega-link-schema');
  const moves=[...MOVES,...(coop?COOP:[]),...(daily?DAILY:[])];
  const before=[...typed.before],after=[...typed.after];
  for(const [enabled,rightTable,proofTable] of [[coop,'c8_coop_member_rights','c8_coop_choice_proofs'],[daily,'c8_daily_reward_deliveries','c8_daily_delivery_choices']]){
    if(!enabled)continue;
    if(proof&&['tg','password'].includes(proof.kind)&&typeof proof.id==='string'&&proof.id.length){
      const prefix=proof.kind+':'+proof.id+':';
      before.push(db.prepare(`INSERT INTO ${proofTable} SELECT ?||admission,admission,account_id,original_subject,account_id,CASE WHEN account_id=? THEN ? ELSE ? END,?,?,CASE WHEN account_id=? AND ownership<>'archived' THEN 'chosen' ELSE 'archived' END,?,?,?,?,? FROM ${rightTable} WHERE account_id IN (?,?)`)
        .bind(prefix,chosen,canonical,archive,proof.kind,proof.id,chosen,canonical,chosen,loser,archive,now,chosen,loser));
      before.push(db.prepare(`UPDATE ${rightTable} SET ownership=CASE WHEN account_id=? AND ownership<>'archived' THEN 'chosen' ELSE 'archived' END,choice_ref=?||admission WHERE account_id IN (?,?)`).bind(chosen,prefix,chosen,loser));
      // Runs after the actual native receipt and alias/link rows, within that same native DB batch.
      after.push(db.prepare(`SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM ${proofTable} q WHERE q.native_kind=? AND q.native_id=? AND NOT ${nativeChoiceSql(tables)}) THEN 'true' ELSE 'c8-native-choice-proof' END)`).bind(proof.kind,proof.id));
    }else before.push(db.prepare(`SELECT json(CASE WHEN NOT EXISTS(SELECT 1 FROM ${rightTable} WHERE account_id IN (?,?)) THEN 'true' ELSE 'c8-native-choice-required' END)`).bind(chosen,loser));
  }
  // Issuance consumes the once-only source, even while its stone remains unspent.
  // A retained accepted native receipt is also authoritative if its wallet row is no longer present.
  for(const account of [chosen,loser])before.push(db.prepare(`INSERT OR IGNORE INTO c8_boss_lineage_fences(account_id,original_subject,used_at) SELECT ?,?,? WHERE
    EXISTS(SELECT 1 FROM event_claims WHERE event='mega' AND account_id=? AND kind='mega-stone' AND key='boss') OR
    EXISTS(SELECT 1 FROM c8_mega_claim_receipts r JOIN c8_mega_admissions a ON a.id=r.admission
      WHERE r.account_id=? AND a.account_id=r.account_id AND r.source_earned=1 AND a.state='accepted'
        AND a.original_subject=r.original_subject AND a.save_created=r.save_created AND a.finish_id=r.finish_id
        AND a.native_run_id=r.native_run_id AND a.native_nonce=r.native_nonce
        AND json_extract(CASE WHEN json_valid(r.receipt) THEN r.receipt ELSE '{}' END,'$.accepted')=1
        AND json_extract(CASE WHEN json_valid(r.receipt) THEN r.receipt ELSE '{}' END,'$.admission')=r.admission
        AND json_extract(CASE WHEN json_valid(r.receipt) THEN r.receipt ELSE '{}' END,'$.finishId')=r.finish_id)
    ${coop?`OR EXISTS(SELECT 1 FROM c8_coop_claim_receipts r JOIN c8_mega_admissions a ON a.id=r.admission
      JOIN c8_coop_finalizations n ON n.room=r.room AND n.run=r.run
      WHERE r.account_id=? AND a.account_id=r.account_id AND n.account_id=r.account_id AND r.source_earned=1
        AND a.state='accepted' AND a.original_subject=r.original_subject AND n.original_host=r.original_subject
        AND a.save_created=r.save_created AND a.finish_id=r.finish_id AND n.finish_id=r.finish_id
        AND n.admission_id=r.admission AND a.native_nonce=r.native_nonce AND n.nonce=r.native_nonce
        AND a.payload_hash=r.payload_hash AND n.payload_hash=r.payload_hash
        AND json_extract(CASE WHEN json_valid(r.receipt) THEN r.receipt ELSE '{}' END,'$.accepted')=1)` : ''}
    ${coop?`OR EXISTS(SELECT 1 FROM c8_coop_member_claims m JOIN c8_coop_member_rights r ON r.admission=m.admission AND r.account_id=m.account_id AND r.original_subject=m.original_subject AND r.save_created=m.save_created AND r.state='accepted' AND r.claim_id=m.claim_id AND r.claim_lineage=m.claim_lineage
      WHERE m.account_id=? AND m.source_earned=1 AND json_extract(m.receipt,'$.accepted')=1 AND m.facts_json=${MEMBER_FACT_JSON} AND json_array_length(m.facts_json)>0)` : ''}
    ${daily?`OR EXISTS(SELECT 1 FROM c8_daily_claim_receipts r JOIN c8_mega_admissions a ON a.id=r.admission
      JOIN c2_daily_finishes n ON n.mode=r.mode AND n.parent_id=r.parent_id AND n.account_id=r.account_id
      WHERE r.account_id=? AND a.account_id=r.account_id AND r.source_earned=1 AND a.state='accepted'
        AND a.original_subject=r.original_subject AND a.save_created=r.save_created AND n.created=r.save_created
        AND a.mode=r.mode AND n.admission_id=r.admission AND a.finish_id=r.finish_id AND n.finish_id=r.finish_id
        AND a.native_nonce=r.native_nonce AND n.nonce=r.native_nonce AND a.payload_hash=r.payload_hash
        AND n.payload_hash=r.payload_hash AND n.fingerprint=r.native_fingerprint AND n.accepted=1 AND n.flags=''
        AND json_extract(CASE WHEN json_valid(r.receipt) THEN r.receipt ELSE '{}' END,'$.accepted')=1)` : ''}`)
    .bind(account,account,now,account,account,...(coop?[account,account]:[]),...(daily?[account]:[])));
  before.push(db.prepare("UPDATE c8_mega_admissions SET state='abandoned' WHERE account_id IN (?,?) AND state='admitted'").bind(chosen,loser));
  // Plain UPDATE: receipt/request identity collisions abort the enclosing native link batch.
  if(loser!==archive)for(const table of moves)before.push(db.prepare(`UPDATE ${table} SET account_id=? WHERE account_id=?`).bind(archive,loser));
  if(chosen!==canonical)for(const table of moves)before.push(db.prepare(`UPDATE ${table} SET account_id=? WHERE account_id=?`).bind(canonical,chosen));
  after.push(db.prepare("INSERT OR IGNORE INTO c8_boss_lineage_fences(account_id,original_subject,used_at) SELECT ?,original_subject,? FROM c8_boss_lineage_fences WHERE account_id=?").bind(canonical,now,archive));
  return {before,after};
}
export async function megaProviderLinkStatements(db,{source,target,choice,archive,now,proof}){
  const names=[...REQUIRED,...COOP,...DAILY,'event_claims','account_links','link_events','password_provider_receipts','password_aliases','solo_runs','solo_run_receipts'];
  const rows=(await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name IN (${names.map(()=>'?').join(',')})`).bind(...names).all()).results||[];
  return megaLinkStatements(db,{canonical:target,chosen:choice==='password'?source:target,loser:choice==='password'?target:source,archive,now,tables:new Set(rows.map(r=>r.name)),proof});
}
