// Policy-accepted client claims: selection is server-owned, defeat is not server-observed.
import catalog from './c8-mega-enemy-catalog.json' with {type:'json'};
export const MEGA_ENEMY_CATALOG_REVISION=catalog.revision;
function random(){const word=new Uint32Array(1);crypto.getRandomValues(word);return word[0]/2**32;}
function roll(rng){const n=rng();if(!Number.isFinite(n)||n<0||n>=1)throw Error('rng');return n;}
function elapsed(ms){if(!Number.isSafeInteger(ms)||ms<0)throw Error('spawn-time');return ms/1000;}
// Caller must bind and persist this result by admission/kind/nativeSlot/entry before native arm.
export function selectMegaEncounter({kind,nativeSlot,spawnSimTimeMs,region,usedForms=[],legends={}},rng=random){
  const at=elapsed(spawnSimTimeMs),policy=catalog.policy;
  if(!policy.regions.includes(region))throw Error('region');
  if(!Array.isArray(usedForms)||usedForms.some(k=>typeof k!=='string'))throw Error('used-forms');
  if(kind==='ordinary'){
    if(!policy.bossSlots.includes(nativeSlot)||at<nativeSlot)throw Error('slot');
    const slots=policy.bossSlots.filter(s=>s>=policy.from&&s<=nativeSlot+1e-6);
    if(nativeSlot<policy.from||!slots.length||(slots.length-1)%policy.every!==0)return {catalogRevision:catalog.revision,kind,nativeSlot,spawnSimTimeMs,mega:false};
    const all=catalog.forms.filter(m=>!m.legendary&&!usedForms.includes(m.key)),gen=policy.regions.indexOf(region)+1;
    const regional=all.filter(m=>m.gen===gen),pool=regional.length?regional:all;
    if(!pool.length)return {catalogRevision:catalog.revision,kind,nativeSlot,spawnSimTimeMs,mega:false};
    const form=pool[Math.floor(roll(rng)*pool.length)];
    return {catalogRevision:catalog.revision,kind,nativeSlot,spawnSimTimeMs,mega:true,dex:form.dex,form:form.form,key:form.key,titleKind:form.kind};
  }
  if(kind==='rift'){
    if(!Number.isSafeInteger(nativeSlot)||nativeSlot<1||!legends||typeof legends!=='object'||Array.isArray(legends))throw Error('rift');
    const pool=catalog.legends,weights=pool.map(p=>legends[p.dex]?1:4),total=weights.reduce((a,b)=>a+b,0);
    let n=roll(rng)*total,index=0;while(index<pool.length-1&&(n-=weights[index])>0)index++;
    const mon=pool[index],form=catalog.forms.find(m=>m.dex===mon.dex);
    const mega=!!form&&at>=policy.riftFrom&&roll(rng)<policy.riftChance;
    return {catalogRevision:catalog.revision,kind,nativeSlot,spawnSimTimeMs,dex:mon.dex,mega,
      ...(mega?{form:form.form,key:form.key,titleKind:form.kind}:{})};
  }
  throw Error('kind');
}
