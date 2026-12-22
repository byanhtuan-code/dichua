// Exact accepted/pending CJS bodies in a private browser ESM closure; flags stay OFF.
// In-run states of the same native owner/epoch/run: the rift intro (js/game.js riftIntro) and the bond choice after a rift return
// (offerBond) are entered inside a native tick; ticks are frozen in each. Every other state still ends the lease and the live frame.
const LIVE_RUN_STATES=Object.freeze(new Set(['playing','levelup','riftintro','choice']));
export const isLiveRunState=state=>LIVE_RUN_STATES.has(state);
const factories={"controller":function(module,exports,require){
/* OFF Extraction run orchestration. No balances, native mutation, timers or grant writes. */
'use strict';
const Phase=require('../extraction-phase-state-contract-correction-20261109/state.cjs');
const freeze=o=>{if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
const copy=o=>JSON.parse(JSON.stringify(o)),finite=Number.isFinite;
const no=code=>Object.freeze({ok:false,code});
function create(options={}){
 const enabled=options.EXTRACTION_ENABLED===true;
 if(enabled&&options.observationContract!=='observed-native-ms-v1')throw Error('OBSERVATION_CONTRACT_REQUIRED');
 const {accountId,sessionId,currentIdentity,service,observe}=options;
 if(enabled&&(!accountId||!sessionId||typeof currentIdentity!=='function'||typeof service?.call!=='function'||typeof observe!=='function'))throw Error('EXTRACTION_RUN_PORTS');
 let dead=false,generation=0,pending=null,run=null,policy=null,phase='idle',outcome=null,receipt=null,last=-Infinity,lastObs=null,lastRefusal=null,charge=null,opening=null,launchAt=null,launchHeldMs=0,viewEpoch=0;
 let uncertainOpen=null;
 // finish retry pacing: exponential backoff on the observed native clock with an attempt cap. The request args stay {runId,window}, the server keys the
 // finish on the run (pt-extraction.js:352-356 repeat receipt, unique ledger ref), so every retry is the same idempotent call and a late success pays once.
 const FINISH_RETRY=Object.freeze({baseMs:1000,maxMs:30000,maxAttempts:8,stop:Object.freeze(['late','expired','finished','run','window','evac'])});
 let fin={state:'idle',attempts:0,nextAt:0,code:null};
 const events=[];
 function identity(){let id;try{id=currentIdentity();}catch{return false;}return !dead&&id?.accountId===accountId&&id?.sessionId===sessionId;}
 function alive(ticket){return enabled&&!dead&&ticket===generation&&identity()&&!dead&&ticket===generation;}
 function refusal(code){lastRefusal=code;return no(code);}
 function event(type,details={}){if(events.length>=256)events.shift();events.push(freeze({type,phase,viewEpoch,...details}));}
 function terminal(status,stored){if(!stored||![0,1].includes(stored.listed)||!finite(stored.value)||stored.value<0||!finite(stored.shards)||stored.shards<0)throw Error('DURABLE_TERMINAL_RECEIPT_REQUIRED');const replace=!Phase.transitionAllowed(phase,'result');if(replace)viewEpoch++;phase='result';outcome=status;receipt=freeze(copy(stored));opening=null;charge=null;uncertainOpen=null;event('result',{replacePresenter:replace});}
 function transition(next){if(!Phase.transitionAllowed(phase,next))throw Error('PHASE_TRANSITION');phase=next;event('phase');}
 function envelope(e){if(!e||e.accountId!==accountId||e.sessionId!==sessionId||!finite(e.now)||e.now<last)throw Error('SERVER_ENVELOPE');if(e.run){const x=e.run;if(x.accountId!==accountId||x.sessionId!==sessionId||!Number.isSafeInteger(x.runId)||x.runId<=0||run&&x.runId!==run.runId)throw Error('RUN_IDENTITY');}return e;}
 function validateRun(x){if(!x||!finite(x.startedAt)||!finite(x.expiresAt)||x.expiresAt<=x.startedAt||!Array.isArray(x.windows)||x.windows.length!==5||!Array.isArray(x.boxes)||x.boxes.length>256)throw Error('RUN_SHAPE');
  let end=x.startedAt;const seen=new Set();for(const [i,w]of x.windows.entries()){if(w.n!==i+1||!finite(w.startMs)||!finite(w.endMs)||w.startMs<end||w.endMs<=w.startMs)throw Error('RUN_WINDOWS');end=w.endMs;}
  for(const b of x.boxes){if(!/^b\d{1,3}$/.test(b.id)||seen.has(b.id)||typeof b.opened!=='boolean')throw Error('RUN_BOXES');seen.add(b.id);}
  const mapped=Phase.fromRunState({...x,tideSeconds:0,evacSeconds:0,distance:0,evacHeldSeconds:0,evacHoldSeconds:1},{phase:'idle'});if(!mapped.ok)throw Error(mapped.code);
 }
 async function request(op,args,ticket){
  let raw;
  try{raw=await service.call(op,args);}catch(error){
   if(op!=='open')throw error;
   uncertainOpen=args.boxId;
   if(!alive(ticket))throw Error('STALE_RUN_OPERATION');
   // A lost acknowledgement is not evidence of failure. Read durable server state, never resend open to inspect it.
   const view=await request('view',{runId:run.runId},ticket);
   if(!view.error&&run.boxes.some(b=>b.id===args.boxId&&b.opened))return view;
   throw error;
  }
  const e=envelope(raw);if(!alive(ticket))throw Error('STALE_RUN_OPERATION');if(e.reply?.ok===true&&!e.run)throw Error('DURABLE_RUN_VIEW_REQUIRED');if(e.reply?.ok!==true)return{error:e.reply?.error||e.reply?.reason||'SERVER_REFUSED'};
  if(e.run){validateRun(e.run);run=freeze(copy(e.run));}if(op==='view')uncertainOpen=null;return e;
 }
 function gate(kind,body){if(!enabled)return Promise.resolve(no('EXTRACTION_OFF'));if(dead)return Promise.resolve(no('RUN_DISPOSED'));if(!identity())return Promise.resolve(refusal('ACCOUNT_SESSION_CHANGED'));
  if(pending)return pending.kind===kind?pending.promise:Promise.resolve(refusal('RUN_BUSY'));
  const ticket=generation;const task={kind,promise:null};pending=task;
  task.promise=Promise.resolve().then(()=>{if(!alive(ticket))return no('STALE_RUN_OPERATION');return body(ticket);}).catch(e=>refusal(e.message||'RUN_ERROR')).finally(()=>{if(pending===task)pending=null;});return task.promise;
 }
 function sample(){const raw=observe();if(dead||!identity())throw Error('ACCOUNT_SESSION_CHANGED');if(!raw||raw.accountId!==accountId||raw.sessionId!==sessionId||raw.runId!==run.runId||!finite(raw.now)||raw.now<Math.max(last,run.startedAt)||typeof raw.alive!=='boolean'||typeof raw.inEvacZone!=='boolean'||typeof raw.damagePaused!=='boolean'||!finite(raw.distanceMeters)||raw.distanceMeters<0)throw Error('NATIVE_OBSERVATION');
  if(raw.interaction!==null&&raw.interaction!==undefined){const b=raw.interaction;if(!run.boxes.some(x=>x.id===b.boxId)||typeof b.inReach!=='boolean'||!finite(b.requiredHoldMs)||b.requiredHoldMs<0||b.requiredHoldMs>1200000)throw Error('CHEST_OBSERVATION');}
  if(!finite(raw.observedElapsedMs)||raw.observedElapsedMs<0)throw Error('OBSERVED_NATIVE_INTERVAL_REQUIRED');
  const obs=freeze(copy(raw)),delta=lastObs?Math.min(Math.max(0,obs.now-lastObs.now),obs.observedElapsedMs):0;last=obs.now;lastObs=obs;return{obs,delta};
 }
 // The server owns the run end (extraction-config.js:13 runMs 20:30; pause shifts expires_at, pt-extraction-pause.js:92). The client follows the
 // view's expiresAt, never a local timer. Server ops are accepted through expires_at inclusive (pt-extraction.js:259,315,356) and the run stays
 // active until a server write (death/abandon/finish) closes it, so after expiresAt the player is in the swarm, not lost.
 const deadline=()=>run.expiresAt;
 let swarmSeen=false;
 const currentWindow=now=>run.windows.find(w=>now>=w.startMs&&now<=w.endMs);
 function finishFrom(e,status){if(e.run?.status==='extracted')terminal((e.run.route==='shore' ? e.run.receipt?.flags==='' : e.run.receipt?.listed===1)?'success':'unavailable',{...e.reply,...e.run.receipt});else if(e.run?.status==='lost')terminal(status,{...e.reply,...e.run.receipt});else throw Error('DURABLE_TERMINAL_RECEIPT_REQUIRED');return{ok:true,phase,resultStatus:outcome};}
 async function lose(ticket,status){const e=await request('abandon',{runId:run.runId,sessionId},ticket);if(e.error)return refusal(e.error);return finishFrom(e,status);}
 function start(args={}){return gate('start',async ticket=>{if(run)return refusal('RUN_ALREADY_STARTED');const e=await request('start',{...args,sessionId},ticket);if(e.error)return refusal(e.error);if(!run||run.status!=='active'||!e.policy||!finite(e.policy.takeoffMs)||e.policy.takeoffMs<0||!finite(e.policy.holdMs)||e.policy.holdMs<=0)throw Error('RUN_START_RECEIPT');policy=freeze(copy(e.policy));phase='idle';event('start');return{ok:true,runId:run.runId};});}
 function recover(){return gate('recover',async ticket=>{if(run)return refusal('RUN_ALREADY_STARTED');const e=await service.call('recover',{sessionId});if(!alive(ticket))return no('STALE_RUN_OPERATION');envelope(e);if(!e.reply?.ok)return refusal(e.reply?.error||'RECOVERY_REFUSED');event('recovered-no-resume');return{ok:true,resumed:false};});}
 function beginOpen(boxId,{keyItemId}={}){if(!enabled)return no('EXTRACTION_OFF');if(dead||!identity())return refusal('ACCOUNT_SESSION_CHANGED');if(uncertainOpen)return refusal('CHEST_STATE_UNCONFIRMED');if(!run||phase!=='idle'||pending)return refusal('RUN_UNAVAILABLE');
  try{const {obs}=sample(),box=run.boxes.find(x=>x.id===boxId);if(!obs.alive||obs.now>deadline())return refusal('RUN_ENDED');if(!box)return refusal('UNKNOWN_BOX');if(box.opened)return{ok:true,repeat:true};if(run.backpackCount>=run.backpackMax)return refusal('BACKPACK_FULL');if(box.requiresKey&&(!Number.isSafeInteger(keyItemId)||keyItemId<=0))return refusal('KEY_REQUIRED');
   if(obs.interaction?.boxId!==boxId||!obs.interaction.inReach)return refusal('CHEST_OUT_OF_REACH');opening={boxId,keyItemId,heldMs:0,requiredHoldMs:obs.interaction.requiredHoldMs};event('chest-hold',{boxId});return{ok:true};
  }catch(e){return refusal(e.message);}}
 function cancelOpen(){opening=null;return{ok:true};}
 let requestedWindow=null;
 function board(){
  if(!run || phase!=='idle' || run.route!=='shore')return false;
  const window=currentWindow(service.clock.read());
  if(!window || !lastObs?.inEvacZone)return false;
  requestedWindow=window.n;return true;
 }
 function step(){return gate('step',async ticket=>{if(!run)return refusal('RUN_NOT_STARTED');if(phase==='result')return{ok:true,phase,resultStatus:outcome};
  if(uncertainOpen){const boxId=uncertainOpen,e=await request('view',{runId:run.runId},ticket);if(e.error)return refusal(e.error);if(opening?.boxId===boxId&&run.boxes.some(b=>b.id===boxId&&b.opened)){opening=null;event('chest-opened',{boxId,reconciled:true});}}
  const {obs,delta}=sample();
  if(!obs.alive)return lose(ticket,'failure');
  if(obs.now>deadline()&&phase!=='launch'){if(!swarmSeen){swarmSeen=true;event('swarm');}if(opening){opening=null;event('chest-cancel');}if(phase==='charging'){charge=null;transition('idle');event('charge-reset');}return{ok:true,phase,swarm:true};}
  const window=currentWindow(obs.now);
  if(opening){const interaction=obs.interaction;if(!interaction||interaction.boxId!==opening.boxId||!interaction.inReach||interaction.requiredHoldMs!==opening.requiredHoldMs){opening=null;event('chest-cancel');}
   else{opening.heldMs+=delta;if(opening.heldMs>=opening.requiredHoldMs){const current=opening;const e=await request('open',{runId:run.runId,boxId:current.boxId,...(current.keyItemId?{keyItemId:current.keyItemId}:{})},ticket);if(e.error){opening=null;return refusal(e.error);}opening=null;event('chest-opened',{boxId:current.boxId});}}}
  if(!obs.inEvacZone || window?.n!==requestedWindow)requestedWindow=null;
  if(phase==='idle'&&window&&obs.inEvacZone&&(run.route!=='shore'||requestedWindow===window.n)){requestedWindow=null;const e=await request('evac',{runId:run.runId,window:window.n},ticket);if(e.error)return refusal(e.error);const ack=e.reply;
   if(ack.runId!==run.runId||ack.window!==window.n||!finite(ack.startedAt)||ack.startedAt<obs.now||!finite(ack.holdMs)||ack.holdMs<=0||ack.windowEnd!==window.endMs)throw Error('EVAC_RECEIPT');
   charge={window:window.n,heldMs:0,requiredHoldMs:ack.holdMs,startedAt:ack.startedAt,lastInside:true};lastObs=freeze({...obs,now:ack.startedAt});last=ack.startedAt;transition('charging');return{ok:true,phase};}
  if(phase==='charging'){
   if(!window||window.n!==charge.window||!obs.inEvacZone){charge=null;transition('idle');event('charge-reset');return{ok:true,phase};}
   if(!obs.damagePaused)charge.heldMs=Math.min(charge.requiredHoldMs,charge.heldMs+delta);
   if(charge.heldMs>=charge.requiredHoldMs){launchAt=obs.now;launchHeldMs=0;transition('launch');return{ok:true,phase};}
  }
  if(phase==='launch'&&obs.now>launchAt){launchHeldMs+=delta;launchAt=obs.now;}
  if(phase==='launch'&&launchHeldMs>=policy.takeoffMs){
   if(fin.state==='failed'||fin.state==='stopped')return{ok:true,phase,finish:fin.state};
   if(obs.now<fin.nextAt)return{ok:true,phase,finish:'waiting'};
   // A thrown transport error (fetch reject, HTTP 4xx/5xx) is the same soft failure as a reply error; only a stale/disposed generation propagates.
   let e;try{e=await request('finish',{runId:run.runId,window:charge.window},ticket);}catch(error){if(!alive(ticket))throw error;e={error:String(error?.message||'FINISH_TRANSPORT')};}
   if(e.error){const code=e.error;fin.attempts++;fin.code=code;
    if(FINISH_RETRY.stop.includes(code)){fin.state='stopped';event('finish-stopped',{code});}
    else if(fin.attempts>=FINISH_RETRY.maxAttempts){fin.state='failed';event('finish-failed',{code,attempts:fin.attempts});}
    else{fin.state='retrying';fin.nextAt=obs.now+Math.min(FINISH_RETRY.maxMs,FINISH_RETRY.baseMs*2**(fin.attempts-1));}
    return refusal(code);}
   fin={state:'idle',attempts:0,nextAt:0,code:null};return finishFrom(e,'failure');}
  return{ok:true,phase};
 });}
 // Manual retry after the attempt cap (a 'stopped' finish is final: the window is gone). Same call, same args, same server idempotency.
 function retryFinish(){if(fin.state!=='failed')return no('FINISH_NOT_RETRYABLE');fin={state:'idle',attempts:0,nextAt:0,code:fin.code};return{ok:true};}
 function abandon(){return gate('abandon',async ticket=>{if(!run)return refusal('RUN_NOT_STARTED');if(phase==='result')return{ok:true,phase,resultStatus:outcome};return lose(ticket,'abandoned');});}
 function refresh(){return gate('refresh',async ticket=>{if(!run||phase==='result')return refusal('RUN_UNAVAILABLE');const e=await request('view',{runId:run.runId},ticket);if(e.error)return refusal(e.error);return{ok:true,phase};});}
 function readSnapshot(){if(!enabled)throw Error('EXTRACTION_OFF');if(dead||!identity())throw Error('ACCOUNT_SESSION_CHANGED');if(phase==='result')return freeze({phase,resultStatus:outcome});if(uncertainOpen)throw Error('CHEST_STATE_UNCONFIRMED');if(!run||!lastObs)throw Error('OBSERVATION_REQUIRED');
  // The countdown follows the server clock (service.clock) or the server's evac start (lastObs.now = ack.startedAt), whichever is later. lastObs.now alone is the last native tick, and ticks stop during level-up modals.
  let now=lastObs.now;try{const t=service.clock?.read?.();if(finite(t)&&t>now)now=t;}catch{/* uncalibrated or rolled-back clock: keep the last observation */}
  const upcoming=run.windows.find(w=>now<=w.endMs),mapped={...run,tideSeconds:Math.max(0,deadline()-now)/1000,evacSeconds:upcoming?Math.max(0,(now<upcoming.startMs?upcoming.startMs:upcoming.endMs)-now)/1000:0,distance:lastObs.distanceMeters,evacHeldSeconds:(charge?.heldMs||0)/1000,evacHoldSeconds:charge?charge.requiredHoldMs/1000:policy.holdMs/1000};
  const projected=Phase.fromRunState(mapped,{phase});if(!projected.ok)throw Error(projected.code);return freeze({phase,values:projected.values});
 }
 function readResult(){if(!enabled||dead||!identity()||phase!=='result'||!receipt)throw Error('RESULT_UNAVAILABLE');return freeze({...receipt,status:run?.status});}
 function dispose(){dead=true;generation++;opening=null;charge=null;events.length=0;}
 function status(){return freeze({enabled:false,registered:false,nativeReady:false,sourceActive:enabled&&!dead,phase,viewEpoch,runId:run?.runId||null,pending:pending?.kind||null,lastRefusal,reconciliationPending:uncertainOpen,disposed:dead,finish:freeze({state:fin.state,attempts:fin.attempts,code:fin.code})});}
 return Object.freeze({board,retryFinish,start,recover,beginOpen,cancelOpen,step,abandon,refresh,readSnapshot,readResult,dispose,status,drainEvents:()=>events.splice(0),readWorldState:()=>{if(!enabled||dead||!identity())throw Error('RUN_UNAVAILABLE');if(uncertainOpen)throw Error('CHEST_STATE_UNCONFIRMED');return freeze({phase,viewEpoch,chests:run?.boxes||[],balloon:{phase,window:charge?.window||null}});},phaseState:Phase,enabled:false,registered:false,nativeReady:false});
}
module.exports=Object.freeze({create,observationContract:'observed-native-ms-v1',enabled:false,registered:false,nativeReady:false});

},
"phase":function(module,exports,require){
'use strict';
// Read-only Extraction phase/state contract for HUD phase scenes. No gameplay authority, timer, reward, account,
// native host or mutation. The host declares the phase; this module validates and freezes the exact values HUD may read.
const RAW = require('./contract.json');
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
// Private immutable configuration used by every projection; the exported view is a separate deep-frozen clone.
const INTERNAL = deepFreeze(JSON.parse(JSON.stringify(RAW)));
const CONTRACT_VIEW = deepFreeze(JSON.parse(JSON.stringify(RAW)));

const PHASES = Object.freeze([...INTERNAL.phases]);
const SCENE_PHASES = Object.freeze([...INTERNAL.scenePhases]);
const HUD_FIELDS = Object.freeze([...INTERNAL.hudFields]);
const TRANSITIONS = Object.freeze(Object.fromEntries(Object.entries(INTERNAL.transitions)
  .map(([from, to]) => [from, Object.freeze([...to])])));
const RESULT_PHASE = INTERNAL.resultPhase;
const RESULT_STATUS = Object.freeze(['success', 'failure', 'abandoned', 'unavailable']);
const PROFILES = Object.freeze(['desktop', 'phone']);
const COUNT_FIELDS = Object.freeze(['backpackUsed', 'backpackCapacity', 'pocketUsed', 'pocketCapacity',
  'cratesOpened', 'cratesTotal']);

const refusal = code => Object.freeze({ ok: false, code, unavailable: Object.freeze([code]) });
const result = (phase, scenePhase, values, extra = {}) => Object.freeze({
  ok: true, phase, scenePhase, hudPhase: scenePhase, values: values || null,
  unavailable: Object.freeze(extra.unavailable || []), resultStatus: extra.resultStatus ?? null
});

function validateValues(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'PHASE_STATE';
  const keys = Object.keys(raw);
  if (keys.length !== HUD_FIELDS.length) return 'PHASE_DATA';
  for (const key of keys) if (!HUD_FIELDS.includes(key)) return 'PHASE_DATA';
  const values = {};
  for (const key of HUD_FIELDS) {
    const value = raw[key];
    if (!Number.isFinite(value) || value < 0) return 'PHASE_DATA';
    if (COUNT_FIELDS.includes(key) && !Number.isSafeInteger(value)) return 'PHASE_RANGE';
    values[key] = value;
  }
  if (values.backpackUsed > values.backpackCapacity) return 'PHASE_USED_EXCEEDS_TOTAL';
  if (values.pocketUsed > values.pocketCapacity) return 'PHASE_USED_EXCEEDS_TOTAL';
  if (values.cratesOpened > values.cratesTotal) return 'PHASE_USED_EXCEEDS_TOTAL';
  if (values.chargeTotalSeconds <= 0) return 'PHASE_CHARGE_TOTAL';
  if (values.chargeElapsedSeconds > values.chargeTotalSeconds) return 'PHASE_USED_EXCEEDS_TOTAL';
  return Object.freeze(values);
}

// The host adapter maps its own authoritative run snapshot; phase is always explicit, never inferred.
function fromRunState(run, { phase, resultStatus } = {}) {
  if (!run || typeof run !== 'object') return refusal('PHASE_STATE');
  return project({
    phase,
    resultStatus,
    values: {
      tideSeconds: run.tideSeconds,
      backpackUsed: run.backpackCount,
      backpackCapacity: run.backpackMax,
      pocketUsed: run.safeCount,
      pocketCapacity: run.safeMax,
      cratesOpened: run.cratesCount,
      cratesTotal: run.cratesMax,
      evacSeconds: run.evacSeconds,
      distanceMeters: run.distance,
      chargeElapsedSeconds: run.evacHeldSeconds,
      chargeTotalSeconds: run.evacHoldSeconds
    }
  });
}

function project(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return refusal('PHASE_STATE');
  const phase = input.phase;
  if (!PHASES.includes(phase)) return refusal('PHASE_ID');
  if (phase === RESULT_PHASE) {
    if (!RESULT_STATUS.includes(input.resultStatus)) return refusal('PHASE_RESULT_STATUS');
    return result('result', null, null, { resultStatus: input.resultStatus,
      unavailable: ['PHASE_SCENE_UNAVAILABLE:result'] });
  }
  const values = validateValues(input.values);
  if (typeof values === 'string') return refusal(values);
  return result(phase, phase, values);
}

// HUD calls this only for a scene phase and only for the host-declared current phase.
function readForHud(profile, requestedPhase, input) {
  if (!PROFILES.includes(profile)) return refusal('PHASE_PROFILE');
  if (!SCENE_PHASES.includes(requestedPhase)) return refusal('PHASE_SCENE_UNAVAILABLE:' + requestedPhase);
  const state = project(input);
  if (state.ok !== true) return state;
  if (state.phase !== requestedPhase) return refusal('PHASE_NOT_CURRENT');
  return state;
}

function transitionAllowed(from, to) {
  if (!PHASES.includes(from) || !PHASES.includes(to)) return false;
  return TRANSITIONS[from].includes(to);
}

// Adapter for HUD's synchronous readValues(profile, phase) port. It re-reads the host snapshot on every call,
// throws the refusal code for HUD to clear its scene, and never caches or advances state.
function createHudReader(readSnapshot) {
  if (typeof readSnapshot !== 'function') throw TypeError('PHASE_READER_PORT');
  return (profile, phase) => {
    const state = readForHud(profile, phase, readSnapshot());
    if (state.ok !== true) throw Error(state.code);
    return state.values;
  };
}

module.exports = Object.freeze({
  PHASES, SCENE_PHASES, HUD_FIELDS, TRANSITIONS, RESULT_STATUS, PROFILES,
  project, readForHud, fromRunState, transitionAllowed, createHudReader,
  contract: CONTRACT_VIEW, enabled: false, registered: false, nativeReady: false, nativeHost: null,
  authority: 'read-only-phase-state-contract'
});

},
"contract":function(module,exports,require){
module.exports={
  "schema": 1,
  "kind": "EXTRACTION_PHASE_STATE_CONTRACT",
  "status": "AUTHOR_READ_ONLY_CONTRACT_READY",
  "enabled": false,
  "registered": false,
  "nativeHost": null,
  "nativeReady": false,
  "authority": "read-only-phase-state-contract",
  "purpose": "Define the exact read-only Extraction phase/state values HUD may request for artist phase scenes (idle/charging/launch) and the terminal result phase, without gameplay authority, timers, rewards, accounts or HUD/C6 edits.",
  "phases": ["idle", "charging", "launch", "result"],
  "scenePhases": ["idle", "charging", "launch"],
  "resultPhase": "result",
  "hudFields": [
    "tideSeconds",
    "backpackUsed",
    "backpackCapacity",
    "pocketUsed",
    "pocketCapacity",
    "cratesOpened",
    "cratesTotal",
    "evacSeconds",
    "distanceMeters",
    "chargeElapsedSeconds",
    "chargeTotalSeconds"
  ],
  "transitions": {
    "idle": ["charging"],
    "charging": ["idle", "launch"],
    "launch": ["result"],
    "result": []
  },
  "sources": {
    "hudPhaseScenesParent": {
      "file": "implementation/extraction-ui-phase-scenes-20261109/MANIFEST.json",
      "sha256": "01dc776eaaa8d3373bc9d94c6fc42a2d04a4e7a43edc67df58b439ab8bd669ae"
    },
    "hudPhaseScenesSource": {
      "file": "implementation/extraction-ui-phase-scenes-20261109/js/ui/extraction-phase-scenes.js",
      "sha256": "ce9be5afd9dceb9ce7e4c3946e23ff0925514b8ddfc7291197f82886f8e15475",
      "readValuesKeys": "exact 11 finite nonnegative caller fields captured at create/prepare; used<=total"
    },
    "hudPhaseScenesCurrent": {
      "file": "implementation/extraction-phase-layout-correction-20261109/js/ui/extraction-phase-scenes.js",
      "sha256": "8e453ca9441b9dff3688a6ba3eba98b7652809e33884894c8cdd0fbe1855aee5",
      "readValuesKeys": "same exact 11 caller fields; current accepted phase-scene source"
    },
    "hudPhaseLayoutCorrection": {
      "file": "implementation/extraction-phase-layout-correction-20261109/MANIFEST.json",
      "sha256": "07f19cc4d08047434b067d9d1462c99e3475c2e771365c8fcd9421742f970254"
    },
    "artistPhasePacket": {
      "file": "local-source-7918d45fb4a0bf7fafcf",
      "sha256": "acb86e88321ef9af1e13b3db64907684abda4c68719837ddc0fcdeb39940a3ca",
      "scenePhases": ["idle", "charging", "launch"],
      "resultScene": "absent; result is a terminal state, not a phase scene"
    },
    "artistRecipesI18n": {
      "file": "local-source-9e4ea9d7f1ca8c9f4830",
      "sha256": "f580ac234e58f919ad106cbf249c451d874f12fbf270196f741312258634f05f",
      "source": "NATIVE-RECIPES.js eb15489da8a88812a37a92a0e9febf38f98fb3b689cde308afca40ea0fc02394"
    },
    "c2ArtKeys": {
      "file": "implementation/c2-extraction-art-keys-20261109/MANIFEST.json",
      "sha256": "9a9f76439e13ef5e8d519e2186acd4abe5774ab3c3a80a6e0c938e1e6b6ce037"
    }
  },
  "stateShape": {
    "phase": "idle | charging | launch | result",
    "flatValues": {
      "tideSeconds": "finite >=0 seconds until tide/evac window (host authoritative)",
      "backpackUsed": "nonnegative safe integer",
      "backpackCapacity": "nonnegative safe integer >= used",
      "pocketUsed": "nonnegative safe integer",
      "pocketCapacity": "nonnegative safe integer >= used",
      "cratesOpened": "nonnegative safe integer",
      "cratesTotal": "nonnegative safe integer >= opened",
      "evacSeconds": "finite >=0 seconds until evacuation",
      "distanceMeters": "finite >=0 meters",
      "chargeElapsedSeconds": "finite >=0 seconds",
      "chargeTotalSeconds": "finite >0 seconds >= elapsed"
    },
    "result": {
      "status": "success | failure | abandoned | unavailable",
      "note": "terminal; no reward/currency/account data is part of this contract"
    }
  },
  "refusalCodes": [
    "PHASE_ID", "PHASE_PROFILE", "PHASE_STATE", "PHASE_DATA", "PHASE_RANGE", "PHASE_USED_EXCEEDS_TOTAL",
    "PHASE_CHARGE_TOTAL", "PHASE_NOT_CURRENT", "PHASE_RESULT_STATUS", "PHASE_SCENE_UNAVAILABLE"
  ],
  "hudContract": {
    "call": "state.readForHud(profile, requestedPhase)",
    "returns": "frozen flat object with exactly hudFields, or frozen refusal with unavailable code",
    "result": "scene unavailable; HUD must close/hide the phase scene and use its own result route; readForHud('result') returns PHASE_SCENE_UNAVAILABLE:result",
    "dictionary": "HUD owns its 13 extractionHUD.* keys and 12-locale binding; this contract supplies values only",
    "noAuthority": "no gameplay admission, timer, reward, account, migration or native host"
  },
  "limits": [
    "read-only contract; no gameplay implementation or phase progression",
    "no timers/clocks; phase is declared by the host, never inferred from elapsed time",
    "no reward/currency/account values",
    "no HUD/C6/artist/native/shared file edits",
    "balance/numbers remain DRAFT and owner-only"
  ]
}
;
},
"inputs":function(module,exports,require){
/* Read-only native actor input bridge. The absent host geometry/time/run bindings are explicit ports. */
'use strict';
function create({G,currentRun,readServerNow,readGeometry,readDamagePause}={}){
 if(!G||typeof G.Player!=='function'||typeof currentRun!=='function'||typeof readServerNow!=='function'||typeof readGeometry!=='function'||typeof readDamagePause!=='function')throw Error('NATIVE_EXTRACTION_BINDINGS_REQUIRED');
 let reading=false;
 function observe(){if(reading)throw Error('NATIVE_OBSERVATION_REENTRY');reading=true;try{const player=G.Game?.player,state=G.Game?.st,source=currentRun(),run={accountId:source?.accountId,sessionId:source?.sessionId,runId:source?.runId};
  if(!(player instanceof G.Player)||!state||G.Coop?.active||player.remote||player.ghost||player.visualDisposed||!LIVE_RUN_STATES.has(G.Game.state)||!Number.isFinite(player.x)||!Number.isFinite(player.y)||!Number.isFinite(player.hp)||(!Number.isSafeInteger(run.runId)||run.runId<=0||typeof run.accountId!=='string'||!run.accountId||typeof run.sessionId!=='string'||!run.sessionId))throw Error('NATIVE_ACTOR_UNAVAILABLE');
  const now=readServerNow(),geometry=readGeometry(run.runId,player),damagePaused=readDamagePause(player);
  const current=currentRun();if(G.Game.player!==player||G.Game.st!==state||!LIVE_RUN_STATES.has(G.Game.state)||G.Coop?.active||player.remote||player.ghost||player.visualDisposed||current?.runId!==run.runId||current?.accountId!==run.accountId||current?.sessionId!==run.sessionId||typeof damagePaused!=='boolean'||!geometry||geometry.runId!==run.runId)throw Error('NATIVE_BINDING_CHANGED');
  const zone=geometry.evac;if(!zone||![zone.x,zone.y,zone.radius,geometry.metersPerPixel].every(Number.isFinite)||zone.radius<=0||geometry.metersPerPixel<=0)throw Error('EVAC_WORLD_GEOMETRY_REQUIRED');
  const distance=Math.hypot(player.x-zone.x,player.y-zone.y);let interaction=null;
  if(geometry.chest){const c=geometry.chest;if(![c.x,c.y,c.radius,c.requiredHoldMs].every(Number.isFinite)||c.radius<=0||c.requiredHoldMs<0||!/^b\d{1,3}$/.test(c.boxId))throw Error('CHEST_WORLD_GEOMETRY_REQUIRED');interaction={boxId:c.boxId,inReach:Math.hypot(player.x-c.x,player.y-c.y)<=c.radius,requiredHoldMs:c.requiredHoldMs};}
  return Object.freeze({accountId:run.accountId,sessionId:run.sessionId,runId:run.runId,now,alive:player.hp>0&&!player.dead,inEvacZone:distance<=zone.radius,distanceMeters:distance*geometry.metersPerPixel,damagePaused,interaction});
 }finally{reading=false;}}
 return Object.freeze({observe,enabled:false,registered:false,nativeReady:false});
}
module.exports=Object.freeze({create,enabled:false,nativeReady:false});

},
"native":function(module,exports,require){
"use strict";
const Inputs=require('../extraction-run-logic-part4-20261109/native-inputs.cjs');
function create({enabled=false,G,transport,readGeometry,observationContract}={}){
 if(enabled!==true)return Object.freeze({enabled:false,attach(){throw Error('OFF');}});
 if(observationContract!=='observed-native-ms-v1')throw Error('OBSERVATION_CONTRACT_REQUIRED');
 if(!G||!transport||typeof readGeometry!=='function')throw Error('HOST_PORTS_REQUIRED');
 let closed=false,owner=null,state=null,epoch=null,binding=null,reading=false,inside=0,damage=false,poison=false,lastTime=null,lastNow=null,pending=null,primed=false;
 let oldHurt,ownHurt,oldStats,ownStats,hadOwn=false;
 const line=()=>G.Server?.historyKey?.();
 function identity(){const a=transport.identity();if(closed||!a||line()!==a.historyKey||G.DB?.foreignHistory||!G.DB?.save?.created)throw Error('OWNER_IDENTITY');return a;}
 const baseline={player:G.Game?.player,epoch:G.Game?.runEpoch};
 function check(){const a=identity(),r=transport.run();if(!owner||!r||r.runId!==binding.runId||r.sessionId!==a.sessionId||r.accountId!==a.accountId||G.Game.player!==owner||G.Game.st!==state||G.Game.runEpoch!==epoch||!LIVE_RUN_STATES.has(G.Game.state)||G.Coop?.active||owner.remote||owner.ghost||owner.visualDisposed||['daily','event','duel','training'].some(k=>G.Game[k]))throw Error('NATIVE_LEASE');return r;}
 function attach(){identity();const r=transport.run(),p=G.Game?.player,s=G.Game?.st;
  if(owner||!r||r.status!=='active'||!(p instanceof G.Player)||p===baseline.player||!s||s.time!==0||!Number.isSafeInteger(G.Game.runEpoch)||G.Game.runEpoch<=baseline.epoch||typeof G.RunStats?.hurt!=='function')throw Error('FRESH_ISOLATED_NATIVE_REQUIRED');
  owner=p;state=s;epoch=G.Game.runEpoch;binding=Object.freeze({...r});try{check();}catch(e){owner=null;throw e;}
  oldHurt=p.hurt;hadOwn=Object.hasOwn(p,'hurt');oldStats=G.RunStats.hurt;
  ownStats=function(...args){if(inside)damage=true;return oldStats.apply(this,args);};
  ownHurt=function(...args){check();inside++;try{return oldHurt.apply(this,args);}finally{inside--;if(damage&&(!Number.isFinite(owner.invuln)||owner.invuln<0))poison=true;}};
  p.hurt=ownHurt;G.RunStats.hurt=ownStats;lastTime=s.time;lastNow=transport.clock.read();
 }
 const inputs=Inputs.create({G,currentRun:()=>{check();return binding;},readServerNow:()=>transport.clock.read(),readGeometry:(...a)=>{const v=readGeometry(...a);check();return v;},readDamagePause:()=>damage});
 function afterNativeTick(dt){check();if(reading||poison||owner.hurt!==ownHurt||G.RunStats.hurt!==ownStats||!Number.isFinite(dt)||dt<=0||dt>1/30+1e-9||!Number.isFinite(state.time)||Math.abs(state.time-lastTime-dt)>1e-6)throw Error('NATIVE_TICK_GAP');
  reading=true;try{const v=inputs.observe();check();const observedElapsedMs=primed?dt*1000:0;primed=true;lastNow=v.now;lastTime=state.time;
   if(!pending)pending={...v,observedElapsedMs};else{pending={...v,observedElapsedMs:pending.observedElapsedMs+observedElapsedMs,inEvacZone:pending.inEvacZone&&v.inEvacZone,alive:pending.alive&&v.alive,damagePaused:pending.damagePaused||v.damagePaused,interaction:pending.interaction&&v.interaction&&pending.interaction.boxId===v.interaction.boxId?{...v.interaction,inReach:pending.interaction.inReach&&v.interaction.inReach}:null};}
   if(owner.invuln<=0)damage=false;
  }finally{reading=false;}}
 function observe(){check();if(!pending)throw Error('NATIVE_TICK_REQUIRED');const v=Object.freeze(pending);pending=null;return v;}
 function dispose(){closed=true;pending=null;if(owner?.hurt===ownHurt){if(hadOwn)owner.hurt=oldHurt;else delete owner.hurt;}if(G?.RunStats?.hurt===ownStats)G.RunStats.hurt=oldStats;}
 return Object.freeze({attach,afterNativeTick,observe,identity,dispose,enabled:false,registered:false,nativeReady:false});
}
module.exports=Object.freeze({create,observationContract:'observed-native-ms-v1',enabled:false,nativeReady:false});

},
"clock":function(module,exports,require){
'use strict';
// A conservative server-time lower bound. No Date.now or elapsed game time is an authority fallback.
function create(mono){if(typeof mono!=='function')throw Error('MONOTONIC_CLOCK_PORT');let anchor=null,lastMono=-Infinity,last=-Infinity;
 function local(){const t=mono();if(!Number.isFinite(t)||t<lastMono)throw Error('LOCAL_CLOCK_ROLLBACK');lastMono=t;return t;}
 function accept(serverNow,sent,received){if(![serverNow,sent,received].every(Number.isFinite)||serverNow<0||received<sent)throw Error('SERVER_CALIBRATION');
  if(anchor&&serverNow<anchor.server+(sent-anchor.received))throw Error('SERVER_CLOCK_ROLLBACK');
  anchor={server:serverNow,received,uncertainty:received-sent};
 }
 function read(){if(!anchor)throw Error('SERVER_CLOCK_UNCALIBRATED');const t=local(),value=anchor.server+(t-anchor.received);last=Math.max(last,value);return last;}
 return Object.freeze({local,accept,read,inspect:()=>({calibrated:!!anchor,uncertaintyMs:anchor?.uncertainty??null})});
}
module.exports=Object.freeze({create});

}};
const links={"controller":{"../extraction-phase-state-contract-correction-20261109/state.cjs":"phase"},"phase":{"./contract.json":"contract"},"native":{"../extraction-run-logic-part4-20261109/native-inputs.cjs":"inputs"},"contract":{},"inputs":{},"clock":{}};const cache=Object.create(null);function load(id){if(cache[id])return cache[id].exports;const m={exports:{}};cache[id]=m;factories[id](m,m.exports,key=>{const target=links[id][key];if(!target)throw Error("UNDECLARED_REQUIRE");return load(target);});return m.exports;}
export const observationContract=load("controller").observationContract;
if(observationContract!=="observed-native-ms-v1"||load("native").observationContract!==observationContract)throw Error("OBSERVATION_ABI_MISMATCH");
export const createRun=options=>load("controller").create({...options,observationContract});
export const createNativePorts=options=>load("native").create({...options,observationContract});
export const enabled=false;export const nativeReady=false;
