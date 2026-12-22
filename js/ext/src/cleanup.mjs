// Close coordinator: no local settlement, rewards, timers or retry loops.
export function trackRun(run){let closing=false;const pending=new Set(),api={...run};for(const name of ['start','recover','step','abandon','refresh'])api[name]=(...args)=>{if(closing)return Promise.resolve({ok:false,code:'RUN_CLOSING'});const p=run[name](...args);pending.add(p);p.then(()=>pending.delete(p),()=>pending.delete(p));return p;};api.beginOpen=(...args)=>closing?{ok:false,code:'RUN_CLOSING'}:run.beginOpen(...args);api.sealForClose=()=>{closing=true;return Promise.allSettled([...pending]);};return Object.freeze(api);}
export function createCleanup({transport,run,release,onUncertain=()=>{}}){let task=null,done=false,uncertain=false,last=null;
 async function execute(emergency){const settled=run?.sealForClose?.()||Promise.resolve();if(!emergency)await settled;
  const known=transport.run()?.runId,args=known?{runId:known}:{};let e;
  try{e=await transport.call('close',args);}catch(error){
   // A lost close ACK can be reconciled from the exact known run, never by synthesizing a receipt.
   if(!known)throw error;e=await transport.call('view',{runId:known});
  }
  const id=transport.identity();if(!id||e.accountId!==id.accountId||e.sessionId!==id.sessionId)throw Error('CLOSE_IDENTITY');
  if(e.reply?.sessionClosed===true&&e.reply.noRun===true&&!known){last={ok:true,noRun:true};}
  else{const v=e.run;if(!v||known&&v.runId!==known||v.accountId!==id.accountId||v.sessionId!==id.sessionId||!['lost','extracted'].includes(v.status)||!v.receipt||![0,1].includes(v.receipt.listed)||!Number.isFinite(v.receipt.value)||!Number.isFinite(v.receipt.shards)||v.receipt.value<0||v.receipt.shards<0)throw Error('CLOSE_UNCONFIRMED');last={ok:true,status:v.status,runId:v.runId,receipt:v.receipt};}
  done=true;try{release();}catch(error){last={...last,releaseError:error.message};}return last;
 }
 function close({emergency=false,retry=false}={}){if(uncertain&&!retry)return Promise.resolve(last);if(done)return Promise.resolve(last);if(task)return task;uncertain=false;task=execute(emergency).catch(error=>{uncertain=true;last={ok:false,code:error.message};try{onUncertain(last);}catch{}return last;}).finally(()=>{task=null;});return task;}
 return Object.freeze({close,inspect:()=>({pending:!!task,done,uncertain,last})});
}
