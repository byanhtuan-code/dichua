'use strict';
import * as Clock from './clock.mjs';
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
export function create({enabled=false,origin,fetch:fetchPort,mono,historyKey}={}){
 if(enabled!==true)return Object.freeze({bootstrap:async()=>({ok:false,reason:'OFF'}),call:async()=>{throw Error('OFF');},enabled:false});
 const u=new URL(origin);if(!/^https?:$/.test(u.protocol)||u.origin!==origin||typeof fetchPort!=='function'||typeof historyKey!=='function')throw Error('SAME_ORIGIN_TRANSPORT_ONLY');
 const clock=Clock.create(mono);let auth=null,closed=false,run=null,bootstrapping=false;
 async function request(path,body,bootstrap=false){if(closed)throw Error('TRANSPORT_DISPOSED');const sent=clock.local();
  const response=await fetchPort(origin+path,{method:'POST',credentials:'same-origin',redirect:'error',keepalive:path==='/api/extraction-host/run'&&(body.op==='close'||body.op==='death'),headers:{'Content-Type':'application/json',Origin:origin,...(auth?{'X-Extraction-Session':auth.sessionToken}:{})},body:JSON.stringify(body)});
  const received=clock.local();if(closed)throw Error('TRANSPORT_DISPOSED');if(!response.ok)throw Error('AUTHENTICATED_TRANSPORT_'+response.status);
  const e=await response.json();if(closed)throw Error('TRANSPORT_DISPOSED');
  if(!bootstrap&&(typeof e.accountId!=='string'||!e.accountId)||typeof e.sessionId!=='string'||!e.sessionId||!Number.isFinite(e.now))throw Error('AUTHENTICATED_ENVELOPE');
  if(!bootstrap&&(auth.accountId!==null&&e.accountId!==auth.accountId||e.sessionId!==auth.sessionId))throw Error('AUTHENTICATED_OWNER_CHANGED');
  clock.accept(e.now,sent,received);
  if(e.run){if(e.run.accountId!==e.accountId||e.run.sessionId!==e.sessionId||!Number.isSafeInteger(e.run.runId)||e.run.runId<=0||run&&e.run.runId!==run.runId)throw Error('AUTHENTICATED_RUN_CHANGED');run=freeze(e.run);}
  return e;
 }
 async function bootstrap({prep=false, itemId}={}){if(auth||bootstrapping)throw Error('ALREADY_BOOTSTRAPPED');bootstrapping=true;try{const e=await request('/api/extraction-host/bootstrap',{},true);const key=historyKey();
  if(typeof e.sessionToken!=='string'||!e.sessionToken||!/^[a-f0-9]{32}$/.test(key||''))throw Error('AUTHENTICATED_SESSION_REQUIRED');
  /* The production bootstrap answers {sessionId, sessionToken, now}: the account id is learned from the first run envelope (a read-only recover) and every later envelope must match it. */
  auth={accountId:null,sessionId:e.sessionId,sessionToken:e.sessionToken,historyKey:key};const first=await request('/api/extraction-host/run',prep ? {op:'prep',args:itemId ? {itemId} : {}} : {op:'recover',args:{sessionId:e.sessionId}});if(typeof first.accountId!=='string'||!first.accountId)throw Error('AUTHENTICATED_ENVELOPE');auth=Object.freeze({...auth,accountId:first.accountId});return Object.freeze({accountId:auth.accountId,sessionId:auth.sessionId,historyKey:auth.historyKey,...(prep ? {prep:first.reply} : {})});}finally{bootstrapping=false;}}
 return Object.freeze({bootstrap,call:(op,args={})=>{if(!auth)throw Error('BOOTSTRAP_REQUIRED');return request('/api/extraction-host/run',{op,args});},
  identity:()=>auth?Object.freeze({accountId:auth.accountId,sessionId:auth.sessionId,historyKey:auth.historyKey}):null,run:()=>run,clock,
  dispose(){closed=true;auth=null;run=null;},enabled:false,registered:false,nativeReady:false});
}
export const enabled=false,registered=false,nativeReady=false;
