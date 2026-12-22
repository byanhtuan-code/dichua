// Authenticated carried-loot drop port. No local item mutation or native effect application.
export function createDropPort({enabled=false,transport,run,current,refreshInventory=async()=>{}}={}){
 let closing=false,pending=null;const initial=enabled?transport?.identity?.():null,identity=initial?Object.freeze({accountId:initial.accountId,sessionId:initial.sessionId}):null,runId=enabled?run?.status?.().runId:null;
 function scope(){if(!enabled||closing||typeof current!=='function'||current()!==true||closing)throw Error('DROP_SCOPE');const id=transport?.identity?.(),s=run?.status?.();if(closing||!identity||typeof identity.accountId!=='string'||!identity.accountId||typeof identity.sessionId!=='string'||!identity.sessionId||!Number.isSafeInteger(runId)||runId<=0||id?.accountId!==identity.accountId||id.sessionId!==identity.sessionId||s?.runId!==runId||s.sourceActive!==true||s.phase==='result')throw Error('DROP_SCOPE');}
 function envelope(e){if(e?.accountId!==identity.accountId||e.sessionId!==identity.sessionId||e.run?.runId!==runId||e.run.accountId!==identity.accountId||e.run.sessionId!==identity.sessionId)throw Error('DROP_IDENTITY');return e;}
 async function perform(boxId){scope();if(typeof boxId!=='string'||!/^b\d{1,3}$/.test(boxId))throw Error('BOX_ID');let e,reconciled=false;
  try{e=envelope(await transport.call('drop',{runId,boxId}));}catch(error){scope();e=envelope(await transport.call('view',{runId}));if(e.reply?.ok!==true||e.run?.boxes?.find(b=>b.id===boxId)?.state!=='dropped')throw error;reconciled=true;}
  scope();if(e.reply?.ok!==true&&e.reply?.error!=='dropped')return e.reply;
  if(e.run.status!=='active'||e.run.boxes?.find(b=>b.id===boxId)?.state!=='dropped')throw Error('DROP_UNCONFIRMED');
  const refreshed=await run.refresh();scope();if(refreshed?.ok!==true)throw Error('DROP_REFRESH_UNCONFIRMED');await refreshInventory();scope();return {ok:true,runId,boxId,state:'dropped',reconciled};
 }
 function drop(boxId){if(pending)return Promise.resolve({ok:false,error:'DROP_PENDING'});try{scope();}catch(error){return Promise.resolve({ok:false,error:error.message});}pending=perform(boxId).catch(error=>({ok:false,error:error.message})).finally(()=>{pending=null;});return pending;}
 return Object.freeze({drop,sealForClose(){closing=true;return pending||Promise.resolve();},inspect:()=>({closing,pending:!!pending,runId}),enabled:false,registered:false,nativeReady:false});
}
