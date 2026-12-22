import {testMegaOperationSql} from './c8-test-mega-reopen.js';
import '../js/data/mega-pack3-release.js';
import { extraMegaForms } from './mega-extra-forms.js';
import { GRANTED_NEW_MEGAS } from './mega-new-forms-grant.js';
export const MEGA_REGIONS=Object.freeze(['kanto','johto','hoenn','sinnoh','unova','kalos','alola','galar','paldea']);
export const MEGA_TYPED_FORMS=Object.freeze([[6,'0001'],[65,'0001'],[248,'0001'],[94,'0001'],[115,'0001'],[142,'0001'],[150,'0002'],[80,'0002'],[208,'0001'],[229,'0001']]
  .map(([dex,form])=>Object.freeze({dex,form,formKey:`${dex}/f/${form}`,regionId:dex<=151?'kanto':'johto'})).concat(
    globalThis.MEGA_PACK3_RELEASE.map(({dex,form,key,regionId})=>Object.freeze({dex,form,formKey:key,regionId}))).concat(
    // T094: new forms only while both their flags are on (server/mega-new-forms-grant.js); none today.
    GRANTED_NEW_MEGAS.map(({dex,form,key,regionId})=>Object.freeze({dex,form,formKey:key,regionId}))));
/* A ported extra form that the released typed catalog already carries (80, 208, 229 and the pack3 rows are player Megas
   already) must not be listed twice: the owned/forms answer would show the same formKey twice. Only extras whose formKey
   the base catalog lacks are appended, in the extras' own order, so the released rows and their flags are untouched. */
export const effectiveMegaTypedForms=(env={})=>{const extra=extraMegaForms(env).filter(f=>!MEGA_TYPED_FORMS.some(base=>base.formKey===f.key));return extra.length?Object.freeze(MEGA_TYPED_FORMS.concat(extra.map(({dex,form,key,regionId})=>Object.freeze({dex,form,formKey:key,regionId})))):MEGA_TYPED_FORMS};
export const megaTypedForm=(key,env={})=>effectiveMegaTypedForms(env).find(f=>f.formKey===key)||null;
export const validMegaStoneType=type=>type==='universal'||(typeof type==='string'&&type.startsWith('regional:')&&MEGA_REGIONS.includes(type.slice(9)));
export const stoneApplies=(type,form)=>!!form&&(type==='universal'||type===`regional:${form.regionId}`);
export const megaTypedHash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const targetFields=['targetId','formKey','dex','regionId','rewardStoneType'];
export async function megaLimitedCatalog(env){
  let input;try{input=JSON.parse(env.C8_MEGA_TARGETS||'null');}catch{return {revision:null,targets:[]};}
  if(!input||!Array.isArray(input.targets)||!input.targets.length||input.targets.length>7)return {revision:null,targets:[]};
  const seen=new Set(),targets=[];
  for(const t of input.targets){
    const form=megaTypedForm(t?.formKey);
    if(!form||Object.keys(t).sort().join('|')!==[...targetFields].sort().join('|')||!/^[a-z0-9_-]{1,64}$/.test(t.targetId||'')||seen.has(t.targetId)||
      t.dex!==form.dex||t.regionId!==form.regionId||t.rewardStoneType!==`regional:${form.regionId}`)return {revision:null,targets:[]};
    seen.add(t.targetId);targets.push(Object.fromEntries(targetFields.map(k=>[k,t[k]])));
  }
  targets.sort((a,b)=>a.targetId.localeCompare(b.targetId));
  const revision=await megaTypedHash(JSON.stringify(targets));
  return input.revision===revision?{revision,targets}:{revision:null,targets:[]};
}
export async function resolveMegaLimitedTarget(env,input){
  const catalog=await megaLimitedCatalog(env),typed=targetFields.filter(k=>k!=='dex').some(k=>Object.hasOwn(input,k))||Object.hasOwn(input,'catalogRevision');
  const matches=catalog.targets.filter(t=>typed?t.targetId===input.targetId:t.dex===input.dex);
  if(matches.length!==1)return null;const target=matches[0];
  if(typed&&(input.catalogRevision!==catalog.revision||targetFields.some(k=>input[k]!==target[k])))return null;
  return {...input,...target,catalogRevision:catalog.revision};
}
export const MEGA_TARGET_INTENT_FIELDS=Object.freeze(['catalogRevision',...targetFields.filter(k=>k!=='dex')]);

// Native link/save primitives stay free of game/auth imports to preserve native schema initialization.
export function typedMegaLinkStatements(db,{canonical,chosen,loser,archive,now,tables}){
  if(!tables.has('event_claims'))return {before:[],after:[]};
  const before=[...new Set([chosen,loser])].map(account=>db.prepare(`INSERT OR IGNORE INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'mega',?,'mega-region-fence',substr(json_extract(reward,'$.stoneType'),10),reward,? FROM event_claims WHERE event='mega' AND account_id=? AND kind='mega-stone-v2' AND json_extract(reward,'$.sourceRef.kind')='boss-region' AND json_extract(reward,'$.stoneType') IN (${MEGA_REGIONS.map(()=>'?').join(',')})`).bind(account,now,account,...MEGA_REGIONS.map(r=>'regional:'+r)));
  const after=[db.prepare("INSERT OR IGNORE INTO event_claims(event,account_id,kind,key,reward,at) SELECT 'mega',?,'mega-region-fence',key,reward,? FROM event_claims WHERE event='mega' AND account_id=? AND kind='mega-region-fence'").bind(canonical,now,archive)];
  return {before,after};
}
export async function typedMegaPendingFence(db,account){
  if(!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='event_claims'").first())return {sql:'1',args:[],pending:false};
  const predicate="SELECT 1 FROM event_claims WHERE event='mega' AND account_id=? AND kind='mega-operation-v2' AND json_extract(reward,'$.state')='committed' AND COALESCE(json_extract(reward,'$.acknowledged'),0)=0 AND json_extract(reward,'$.intent.created')=(SELECT json_extract(save,'$.created') FROM saves WHERE account_id=?) AND "+testMegaOperationSql('event_claims');
  return {sql:`NOT EXISTS(${predicate})`,args:[account,account],pending:!!await db.prepare(predicate).bind(account,account).first()};
}
