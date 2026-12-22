// Authenticated open facts are reused; this module never grants items or invents event identifiers.
const leases=new WeakMap();
const stable=v=>v&&typeof v==='object'?JSON.stringify(Object.keys(v).sort().map(k=>[k,stable(v[k])])):JSON.stringify(v);
export function presentationReceipt(envelope,args){
 const w=envelope?.run,r=envelope?.reply,p=r?.presentationReceipt;
 if(r?.ok!==true||!p||typeof p.eventId!=='string'||!p.eventId||typeof p.operationId!=='string'||!p.operationId||p.kind!=='container.openCommitted'||p.from!=='sealed'||p.to!=='carried'||!Number.isFinite(p.committedAt)||p.committedAt<0||!Number.isSafeInteger(p.revision)||p.revision<1||typeof p.repeat!=='boolean'||p.repeat!==(r.repeat===true))return null;
 if(p.boxId!==r.boxId||p.itemKey!==r.itemKey||p.boxType!==r.boxType||p.rarity!==r.rarity||p.value!==r.value)return null;
 if(!w||w.status!=='active'||w.runId!==args.runId||p.runId!==w.runId||p.boxId!==args.boxId||p.operationId!==(args.opId||'open-'+args.boxId)||p.accountId!==envelope.accountId||p.sessionId!==envelope.sessionId||w.accountId!==p.accountId||w.sessionId!==p.sessionId)return null;
 const {repeat,...canonical}=p,stored=w.operationReceipts?.find(x=>x.eventId===p.eventId);if(!stored||stable(stored)!==stable(canonical)||!w.boxes?.some(x=>x.id===p.boxId&&x.opened===true))return null;
 return Object.freeze({...p,keyUse:p.keyUse?Object.freeze({...p.keyUse}):null});
}
export function createOpenLedger({enabled=false,scope,key,current=()=>false}={}){
 let closed=false;const data=enabled&&scope&&typeof scope==='object'?(leases.get(scope)||new Map()):new Map();if(enabled&&scope)leases.set(scope,data);if(!data.has(key))data.set(key,{events:new Set(),operations:new Map(),receipts:[]});const ledger=data.get(key);
 return Object.freeze({claim(envelope,args){if(!enabled||closed||current()!==true||closed)return null;const p=presentationReceipt(envelope,args);if(!p||ledger.events.size>=256||ledger.events.has(p.eventId)||ledger.operations.has(p.operationId))return null;if(current()!==true||closed)return null;ledger.events.add(p.eventId);ledger.operations.set(p.operationId,p.eventId);ledger.receipts.push(p);return p;},inspect:()=>({closed,receipts:[...ledger.receipts]}),dispose(){closed=true;},enabled:false,nativeReady:false});
}
