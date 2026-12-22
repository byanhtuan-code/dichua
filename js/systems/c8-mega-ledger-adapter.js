// Account-bound view cache and durable paid intent. Server receipts remain authoritative.
G.MegaLedger = (() => {
  let ledger=null,calendar=null,window=null,busy=false,purchaseBusy=false,epoch=0;
  let owner=null,ownerLine=null,pending=null,storageError=null,foreignPending=null,lastResults=[],purchaseStatus=null,queryBusy=false;
  // Inside the existing ledger adapter. One native Cloud adoption engine and shared busy barrier.
  let typedUnlockBusy=false,unlockView=null;
  const unlockKeys=['id','created','dex','formKey','stoneType'];
  const sameUnlock=(a,b)=>unlockKeys.every(k=>a?.[k]===b?.[k]);
  const unlockKey=b=>'pt.c8.unlock.v2.'+b.owner+'.'+b.created;
  function readUnlock(b){
    const raw=localStorage.getItem(unlockKey(b));if(raw===null)return null;if(raw.length>8192)throw Error('storage');
    const r=JSON.parse(raw);if(r?.version!==2||r.owner!==b.owner||r.created!==b.created||!['pending','done','rejected','revoked'].includes(r.phase)||
      !/^[a-f0-9]{32}$/.test(r.intent?.id||'')||r.intent.created!==b.created||typeof r.intent.formKey!=='string'||typeof r.intent.stoneType!=='string')throw Error('storage');return r;
  }
  function writeUnlock(b,r){const here=binding();if(here.owner!==b.owner||here.created!==b.created)throw Error('identity');const value=JSON.stringify(r);localStorage.setItem(unlockKey(b),value);if(localStorage.getItem(unlockKey(b))!==value)throw Error('storage');}
  function currentUnlock(b){const here=binding();if(here.owner!==b.owner||here.created!==b.created||b.epoch!==epoch)throw Error('identity');return here;}
  function unlockNote(b,r,state,facts={}){currentUnlock(b);unlockView={state,owner:b.owner,created:b.created,id:r.intent.id,intent:{...r.intent},...facts};}
  function typedUnlockStatus(){
    if(G.Server?.me?.c8MegaEnabled!==true)return {state:'idle',confirmed:false,disabled:true};
    try{const b=binding(),r=readUnlock(b);if(unlockView?.owner===b.owner&&unlockView.created===b.created)return {...unlockView,confirmed:true};
      return {state:r?.phase==='pending'?'pending':r?.phase==='done'?'settled':['rejected','revoked'].includes(r?.phase)?'terminal-refused':'idle',owner:b.owner,created:b.created,confirmed:true,...(r?{id:r.intent.id,intent:{...r.intent},...(r.phase==='revoked'?{revoked:true,committed:true}:{})}:{})};
    }catch(e){return {state:e.message==='identity'?'identity-blocked':'storage-fault',confirmed:false,error:e.message==='identity'?'identity':'storage'};}
  }
  function unlockResponse(body,r,b){return body?.operation?.owner===b.owner&&sameUnlock(body.operation.intent,r.intent)&&body.receipt?.version===2&&body.receipt.operationId===r.intent.id&&body.receipt.created===b.created&&body.receipt.formKey===r.intent.formKey&&body.receipt.stoneType===r.intent.stoneType;}
  function retireRevoked(body,r,b){
    if(body?.revoked!==true||body.error!=='test-right-revoked'||body.terminal!==true||body.committed!==true||body.operation?.currentRight!=='revoked'||!unlockResponse(body,r,b))return false;
    r.phase='revoked';writeUnlock(b,r);unlockNote(b,r,'terminal-refused',{error:'test-right-revoked',terminal:true,committed:true,revoked:true});return true;
  }
  async function inspectUnlock(b,r){
    const response=await G.Cloud.api('/api/mega?operation='+encodeURIComponent(r.intent.id)),here=currentUnlock(b);
    if(here.owner!==b.owner||here.created!==b.created)return {ok:false,error:'identity',uncertain:true};
    const body=response.body;
    if(retireRevoked(body,r,b))return {ok:false,status:response.status,error:body.error,terminal:true,committed:true,revoked:true,body};
    if(body?.operation&&!sameUnlock(body.operation.intent,r.intent))return {ok:false,error:'identity',uncertain:true};
    if(body?.operation?.state==='rejected'&&body.terminal===true&&body.committed===false){
      r.phase='rejected';writeUnlock(b,r);unlockNote(b,r,'terminal-refused',{error:body.error,terminal:true,committed:false});return {ok:false,status:response.status,error:body.error,terminal:true,committed:false,body};
    }
    if(response.status===200&&body?.ok&&body.committed===true&&unlockResponse(body,r,b)){unlockNote(b,r,'server-accepted',{serverAccepted:true});return {ok:true,status:200,committed:true,body};}
    return {ok:false,status:response.status,error:body?.error||'unavailable',uncertain:true};
  }
  async function settleUnlock(b,r,first=false){
    let result;
    if(!first){const known=await inspectUnlock(b,r);if(known.terminal)return known;if(!known.ok&&known.status!==404)return known;
      result=await operation('/api/mega',{...r.intent,action:'unlock',version:2},b,false,{receiptKind:'mega-unlock',receiptOnly:known.ok});
    }else result=await operation('/api/mega',{...r.intent,action:'unlock',version:2},b,false,{receiptKind:'mega-unlock'});
    currentUnlock(b);
    if(!result.ok){
      if(retireRevoked(result.body,r,b))return {...result,terminal:true,committed:true,revoked:true};
      if(result.body?.operation?.state==='rejected'&&result.body.committed===false&&sameUnlock(result.body.operation.intent,r.intent)){
        r.phase='rejected';writeUnlock(b,r);unlockNote(b,r,'terminal-refused',{error:result.error,terminal:true,committed:false});
      }else unlockNote(b,r,result.serverAccepted?'server-accepted':'pending',{error:result.error||'unavailable',uncertain:true});return result;
    }
    if(!result.durableAdopted||!unlockResponse(result.body,r,b))return {ok:false,error:'identity',committed:true,uncertain:true};
    unlockNote(b,r,'durably-adopted',{serverAccepted:true,durableAdopted:true});
    const ack=await G.Cloud.api('/api/mega',{method:'POST',body:JSON.stringify({action:'ack-unlock',version:2,id:r.intent.id,created:b.created,rev:result.body.rev})});
    const here=currentUnlock(b);if(here.owner!==b.owner||here.created!==b.created)throw Error('identity');
    if(ack.status!==200||ack.body?.ok!==true||ack.body.acknowledged!==true||ack.body.id!==r.intent.id||ack.body.created!==b.created||ack.body.formKey!==r.intent.formKey||ack.body.stoneType!==r.intent.stoneType||ack.body.rev!==result.body.rev){
      unlockNote(b,r,'ack-fault',{serverAccepted:true,durableAdopted:true,error:'pending-ack'});return {ok:false,error:'pending-ack',committed:true,durableAdopted:true};
    }
    r.phase='done';writeUnlock(b,r);unlockNote(b,r,'settled',{serverAccepted:true,durableAdopted:true,acknowledged:true,settled:true});await refresh();return {...result,acknowledged:true,settled:true};
  }
  async function withUnlock(fn){
    if(typedUnlockBusy||purchaseBusy||busy||!on()||G.Server?.me?.c8MegaEnabled!==true||G.DB.guest||!navigator.locks?.request)return {ok:false,error:'unavailable'};
    return navigator.locks.request('poketide-c8-intent',{ifAvailable:true},async lock=>{if(!lock)return {ok:false,error:'busy'};typedUnlockBusy=true;
      try{const b={...binding(),epoch};return await fn(b,readUnlock(b));}catch(e){return {ok:false,error:e.message==='identity'?'identity':'storage',uncertain:true};}finally{typedUnlockBusy=false;}
    });
  }
  const queryUnlock=id=>withUnlock(async(b,r)=>r?.intent.id===id?inspectUnlock(b,r):{ok:false,error:'no-pending'});
  const retryUnlock=id=>withUnlock(async(b,r)=>r?.phase==='pending'&&r.intent.id===id?settleUnlock(b,r):{ok:false,error:'no-pending'});
  async function unlockForm({formKey,stoneType}={}){
    return withUnlock(async(b,r)=>{
      if(r?.phase==='pending'||readRecord(b)?.phase==='pending')return {ok:false,error:'pending-operation'};
      if(!await refresh())return {ok:false,error:'unavailable'};const here=binding();if(here.owner!==b.owner||here.created!==b.created)throw Error('identity');b.epoch=epoch;
      if(readUnlock(b)?.phase==='pending'||readRecord(b)?.phase==='pending')return {ok:false,error:'pending-operation'};
      if(ledger?.version!==2||ledger.confirmed!==true||ledger.owner!==b.owner||ledger.created!==b.created)return {ok:false,error:'identity'};
      const form=ledger?.forms?.find(f=>f.formKey===formKey);if(!form||(stoneType!=='universal'&&stoneType!=='regional:'+form.regionId))return {ok:false,error:'typed-intent'};
      const intent={id:crypto.randomUUID().replaceAll('-',''),created:b.created,dex:form.dex,formKey,stoneType};
      r={version:2,owner:b.owner,created:b.created,phase:'pending',intent};writeUnlock(b,r);unlockNote(b,r,'pending');return settleUnlock(b,r,true);
    });
  }
  async function purchaseTarget({targetId,catalogRevision,n,use}={}){
    const target=window?.targets?.find(t=>t.targetId===targetId);if(!target||catalogRevision!==window.revision)return {ok:false,error:'typed-target-required'};
    return purchase(target.dex,n,use,{targetId,catalogRevision});
  }

  const on=()=>!!G.Cloud?.signedIn&&!!G.Cloud?.available;
  const sameIntent=(a,b)=>['id','created','window','dex','n','use',...((a?.catalogRevision||b?.catalogRevision)?['catalogRevision','targetId','formKey','regionId','rewardStoneType']:[])].every(k=>a?.[k]===b?.[k]);
  const diagnosticGuards=new Set(['availability','receipt-request','flush','lock-ready','local-identity','expected-identity','response','receipt-binding','history-changed','ready-after','memory-changed','durable-changed','result-line','result-revision','settlement-memory-durable','settlement-dirty-hash','backup-write','replace-local','adopt-readback','sync-write']);
  function diagnosticView(value){
    if(!diagnosticGuards.has(value?.guard)||typeof value.receiptOnly!=='boolean')return null;
    const checks={};for(const key of ['ready','sameHistory','saveUnchanged','durableUnchanged','lineSame','revisionValid','memoryDurableEqual','dirty','dirtyHashSame','memoryDurableAnalysisComplete','memoryDurableFieldsTruncated','memoryDurableOtherFields','memoryDurableTopOrderOnly','memoryDurableCanonicalEqual','memoryDurableValueFieldsTruncated','memoryDurableOtherValueFields'])if(typeof value[key]==='boolean')checks[key]=value[key];
    const fields=new Set(['v','name','created','updated','coins','owned','shiny','fav','partner','partnerShiny','starter','personality','upgrades','pupg','speciesUpg','pstart2','tickets','pity','fresh','legends','arenas','itemsFound','evoMoves','ach','missions','profile','stats','lab','itemsUnlocked','archive','koByDex','regionBest','research','researchKo','pupgDone','eggs','regions','regionRewards','c8Economy','megaForms','evt','history','pbind','pban']);
    if(Array.isArray(value.memoryDurableFields))checks.memoryDurableFields=[...new Set(value.memoryDurableFields.filter(key=>fields.has(key)))].slice(0,8);
    if(Array.isArray(value.memoryDurableValueFields))checks.memoryDurableValueFields=[...new Set(value.memoryDurableValueFields.filter(key=>fields.has(key)))].slice(0,8);
    if(['equal','order-only','value-change','unknown'].includes(value.memoryDurableClass))checks.memoryDurableClass=value.memoryDurableClass;
    return {guard:value.guard,receiptOnly:value.receiptOnly,...checks,...(Number.isInteger(value.httpStatus)&&value.httpStatus>=0&&value.httpStatus<=599?{httpStatus:value.httpStatus}:{})};
  }
  function validIntent(value){
    return value&&/^[A-Za-z0-9_-]{16,64}$/.test(value.id||'')&&Number.isSafeInteger(value.created)&&
      /^[a-z0-9_-]{1,48}$/.test(value.window||'')&&[6,65,248,94,115,142,150].includes(value.dex)&&
      [1,10].includes(value.n)&&['t1','t10'].includes(value.use)&&(value.use!=='t10'||value.n===10)&&(!value.catalogRevision||(/^[a-f0-9]{64}$/.test(value.catalogRevision)&&typeof value.targetId==='string'&&G.PLAYER_MEGAS.some(m=>m.dex===value.dex&&m.key===value.formKey)&&['kanto','johto'].includes(value.regionId)&&value.rewardStoneType==='regional:'+value.regionId));
  }
  function binding(){
    const key=G.Server.historyKey(),created=G.DB.save?.created;
    if(!on()||G.Server?.me?.c8MegaEnabled!==true||G.DB.guest||!/^[a-f0-9]{32}$/.test(key||'')||!Number.isSafeInteger(created))throw Error('identity');
    return {owner:key,created,key:'pt.c8.purchase.v1.'+key+'.'+created};
  }
  function readRecord(bound){
    const raw=localStorage.getItem(bound.key);if(raw===null)return null;
    if(raw.length>4096)throw Error('storage');
    const record=JSON.parse(raw);
    if(record?.v!==1||record.owner!==bound.owner||record.created!==bound.created||!['pending','done','rejected'].includes(record.phase)||
       !validIntent(record.intent)||record.intent.created!==bound.created)throw Error('storage');
    return record;
  }
  function persist(bound,record){
    const current=binding();if(current.owner!==bound.owner||current.created!==bound.created)throw Error('identity');
    const text=JSON.stringify(record);if(text.length>4096)throw Error('storage');
    localStorage.setItem(bound.key,text);if(localStorage.getItem(bound.key)!==text)throw Error('storage');
  }
  function note(bound,intent,state,facts={}){
    let here;try{here=binding();}catch{return;}if(here.owner!==bound.owner||here.created!==bound.created)return;
    const prior=purchaseStatus?.owner===bound.owner&&purchaseStatus.created===bound.created&&purchaseStatus.intent?.id===intent.id?purchaseStatus:{};
    purchaseStatus={...prior,owner:bound.owner,created:bound.created,intent:{...intent},state,...facts};
    if(['pending','unknown'].includes(state)&&purchaseStatus.serverAccepted===true)purchaseStatus.state='server-accepted';
  }
  function invalidate(){unlockView=null;epoch++;ledger=calendar=window=null;owner=ownerLine=pending=foreignPending=null;storageError=null;lastResults=[];purchaseStatus=null;}
  async function read(path){const r=await G.Cloud.api(path);return r.status===200?r.body:null;}
  async function refresh(){
    if(!on()||G.DB.guest){invalidate();return G.Server?.me?.c8MegaEnabled!==true;}
    // While C8 is known to be off (the menu opens this on every mount) the one-minute /api/me cache is enough; a force is kept whenever C8 is on or unknown.
    await G.Server.refresh(G.Server.me?.c8MegaEnabled===true||!G.Server.me);const identity=G.Server.historyKey();
    if(G.Server?.me?.c8MegaEnabled!==true){invalidate();return true;}
    if(!identity){invalidate();return false;}
    const current=++epoch,values=await Promise.all([read('/api/mega'),read('/api/calendar'),read('/api/limited')]);
    if(current!==epoch||!on()||G.Server.historyKey()!==identity)return false;
    [ledger,calendar,window]=values;if(window)window={...window,received:performance.now()};
    owner=identity;ownerLine=G.DB.save?.created;storageError=null;foreignPending=null;
    if(purchaseStatus&&(purchaseStatus.owner!==owner||purchaseStatus.created!==ownerLine))purchaseStatus=null;
    try{
      const bound=binding();let record=readRecord(bound);
      const serverUnlock=ledger?.pendingUnlock;
      if(serverUnlock){if(serverUnlock.owner!==bound.owner||serverUnlock.created!==bound.created||serverUnlock.intent?.created!==bound.created||serverUnlock.id!==serverUnlock.intent?.id)throw Error('identity');const local=readUnlock(bound);if(local?.phase!=='pending'||!sameUnlock(local.intent,serverUnlock.intent))writeUnlock(bound,{version:2,owner:bound.owner,created:bound.created,phase:'pending',intent:serverUnlock.intent});}
      const serverPending=window?.pending;
      if(serverPending){
        if(!validIntent(serverPending.intent))throw Error('storage');
        if(serverPending.intent.created!==bound.created){foreignPending=serverPending;pending=null;return !!ledger&&!!calendar&&!!window;}
        if(!record||record.phase!=='pending'||!sameIntent(record.intent,serverPending.intent)){
          record={v:1,owner:bound.owner,created:bound.created,phase:'pending',intent:serverPending.intent};
          persist(bound,record);
        }
      }
      pending=record?.phase==='pending'?record:null;
      if(pending&&!purchaseStatus)note(bound,pending.intent,serverPending?'server-accepted':'pending',serverPending?{serverAccepted:true}:{});
    }catch(e){storageError=e.message==='identity'?'identity':'storage';}
    return !!ledger&&!!calendar&&!!window;
  }
  async function operation(path,data,expected={owner,created:ownerLine},refreshAfter=true,options={}){
    if(busy||(typedUnlockBusy&&options.receiptKind!=='mega-unlock')||!on()||G.Server?.me?.c8MegaEnabled!==true||!G.Cloud.c8Operation||!expected.owner)return {ok:false,error:'unavailable'};
    busy=true;
    try{const result=await G.Cloud.c8Operation(path,data,expected,options);if(result.ok&&refreshAfter)await refresh();return result;}
    finally{busy=false;}
  }
  async function inspectPurchase(bound,record){
    const r=await G.Cloud.api('/api/limited?operation='+encodeURIComponent(record.intent.id));
    const here=binding();if(here.owner!==bound.owner||here.created!==bound.created)return {ok:false,error:'identity',uncertain:true};
    const body=r.body,op=body?.operation;
    if(op&&!sameIntent(op.intent,record.intent))return {ok:false,error:'identity',uncertain:true};
    if(op?.state==='rejected'&&body.terminal===true&&body.committed===false){
      note(bound,record.intent,'terminal-refused',{serverAccepted:false,terminalRefused:true,error:body.error});
      return {ok:false,status:r.status,error:body.error,terminal:true,committed:false,serverAccepted:false,state:'terminal-refused',body};
    }
    if(op?.state==='committed'&&body.committed===true){
      note(bound,record.intent,'server-accepted',{serverAccepted:true,error:body.error||null});
      if(r.status===200&&body.ok&&sameIntent(body.receipt,record.intent)&&body.save?.created===bound.created){
        return {ok:true,status:r.status,serverAccepted:true,committed:true,state:'server-accepted',body};
      }
      return {ok:false,status:r.status,serverAccepted:true,committed:true,error:body.error||'receipt-missing',state:body.error==='save-line'?'identity-blocked':'server-accepted',body};
    }
    note(bound,record.intent,'unknown',{error:body?.error||'unavailable'});
    return {ok:false,status:r.status,error:body?.error||'unavailable',uncertain:true,state:'unknown'};
  }
  async function queryPurchase(){
    if(!on()||G.Server?.me?.c8MegaEnabled!==true||G.DB.guest)return {ok:false,error:'unavailable'};
    if(queryBusy||busy||purchaseBusy)return {ok:false,error:'busy'};
    queryBusy=true;
    try{
      await G.Server.refresh(true);const bound=binding();let record=readRecord(bound);
      if(!record){
        const view=await G.Cloud.api('/api/limited'),here=binding();
        if(here.owner!==bound.owner||here.created!==bound.created)return {ok:false,error:'identity',uncertain:true};
        if(view.status!==200)return {ok:false,error:view.body?.error||'unavailable',uncertain:true,state:'unknown'};
        const remote=view.body?.pending;
        if(!remote)return {ok:true,state:'idle'};
        if(!validIntent(remote.intent))return {ok:false,error:'identity',uncertain:true};
        if(remote.intent.created!==bound.created)return {ok:false,error:'save-line',serverAccepted:true,state:'identity-blocked',intent:{...remote.intent}};
        record={intent:remote.intent};
      }
      return await inspectPurchase(bound,record);
    }catch(e){return {ok:false,error:e.message==='identity'?'identity':'storage',uncertain:true,state:'unknown'};}
    finally{queryBusy=false;}
  }
  async function runPending(bound,record,kind='buy',fresh=false){
    try{persist(bound,record);}catch(e){return {ok:false,error:e.message==='identity'?'identity':'storage',requestSent:false,...(fresh?{committed:false}:{uncertain:true})};}
    let result,receiptOnly=kind==='reconcile';
    if(kind==='reconcile'||kind==='retry'){
      try{
        const probe=await inspectPurchase(bound,record);
        if(probe.terminal&&!probe.committed)result=probe;
        else if(probe.ok)receiptOnly=true;
        else if(kind==='reconcile'||probe.committed||probe.error==='identity'||probe.error==='save-line')return probe;
      }catch{return {ok:false,error:'uncertain',uncertain:true};}
    }
    try{result ||= await operation('/api/limited',{...record.intent,...(kind==='cancel'?{action:'cancel'}:{})},bound,false,{receiptOnly});}
    catch{return {ok:false,error:'uncertain',uncertain:true};}
    let acknowledged=false;
    try{
    if(result.ok){
      if(!sameIntent(result.body?.receipt,record.intent)||!result.durableAdopted)return {ok:false,committed:true,error:'identity'};
      note(bound,record.intent,'durably-adopted',{serverAccepted:true,durableAdopted:true,error:null,diagnostic:null});
      const ack=await G.Cloud.api('/api/limited',{method:'POST',body:JSON.stringify({action:'ack',id:record.intent.id,created:bound.created,rev:result.body.rev})});
      if(ack.status!==200||!ack.body?.acknowledged||ack.body.id!==record.intent.id){
        note(bound,record.intent,'ack-fault',{serverAccepted:true,durableAdopted:true,error:'pending-ack'});
        return {ok:false,committed:true,serverAccepted:true,durableAdopted:true,error:'pending-ack',state:'ack-fault',status:ack.status};
      }
      acknowledged=true;
      persist(bound,{...record,phase:'done'});lastResults=result.body.receipt.results||[];pending=null;
      note(bound,record.intent,'settled',{serverAccepted:true,durableAdopted:true,acknowledged:true,settled:true,error:null});
      await refresh().catch(()=>false);return {...result,acknowledged:true,settled:true,state:'settled'};
    }
    if(result.terminal&&!result.committed){
      if(result.body?.operation?.state!=='rejected'||!sameIntent(result.body.operation.intent,record.intent))return {ok:false,error:'identity',uncertain:true};
      persist(bound,{...record,phase:'rejected'});pending=null;
      note(bound,record.intent,'terminal-refused',{serverAccepted:false,terminalRefused:true,settled:true,error:result.error});await refresh().catch(()=>false);
    }
    else if(result.error==='pending-operation')await refresh();
    else note(bound,record.intent,result.committed?'server-accepted':'unknown',{...(result.committed?{serverAccepted:true}:{}),error:result.error,diagnostic:diagnosticView(result.diagnostic)});
    return result;
    }catch(e){
      const error=e.message==='identity'?'identity':'storage',proof=result.ok?{committed:true,serverAccepted:true,durableAdopted:true,...(acknowledged?{acknowledged:true}:{})}:result.committed?{committed:true,serverAccepted:true}:result.terminal?{committed:false}:{uncertain:true};
      note(bound,record.intent,acknowledged?'local-settlement-fault':result.ok?'ack-fault':result.committed?'server-accepted':'unknown',{...proof,error});
      return {ok:false,error,...proof};
    }
  }
  async function withIntent(action){
    if(!on()||G.Server?.me?.c8MegaEnabled!==true||G.DB.guest)return {ok:false,error:'unavailable'};
    if(purchaseBusy||typedUnlockBusy||!navigator.locks?.request)return {ok:false,error:'busy'};
    return navigator.locks.request('poketide-c8-intent',{ifAvailable:true},async lock=>{
      if(!lock)return {ok:false,error:'busy'};purchaseBusy=true;
      try{
        if(!await refresh()||storageError||foreignPending)return {ok:false,error:storageError||'save-line'};
        const bound=binding();return await action(bound,readRecord(bound));
      }catch(e){return {ok:false,error:e.message==='identity'?'identity':'storage',uncertain:true};}
      finally{purchaseBusy=false;}
    });
  }
  async function purchase(dex,n,use,explicitTarget=null){
    return withIntent(async(bound,record)=>{
      let fresh=false;
      if(record?.phase==='pending')return {ok:false,error:'pending-purchase'};
      else{
        if(!window?.enabled||window.phase!=='live')return {ok:false,error:'window'};
        if(readUnlock(bound)?.phase==='pending')return {ok:false,error:'pending-unlock'};
        const targets=(window.targets||[]).filter(t=>t.dex===dex&&(!explicitTarget||t.targetId===explicitTarget.targetId));
        if(targets.length!==1||!window.revision||(explicitTarget&&explicitTarget.catalogRevision!==window.revision))return {ok:false,error:'typed-target-required'};
        const intent={id:crypto.randomUUID().replaceAll('-',''),created:bound.created,window:window.id,dex,n,use,catalogRevision:window.revision,...targets[0]};
        if(!validIntent(intent))return {ok:false,error:'bad-purchase'};
        record={v:1,owner:bound.owner,created:bound.created,phase:'pending',intent};pending=record;fresh=true;
        note(bound,intent,'pending');
      }
      return runPending(bound,record,'buy',fresh);
    });
  }
  const settle=kind=>withIntent(async(bound,record)=>record?.phase==='pending'?runPending(bound,record,kind):{ok:false,error:'no-pending'});
  return {refresh,invalidate,purchase,purchaseTarget,unlockForm,queryUnlock,retryUnlock,get unlockStatus(){return typedUnlockStatus();},queryPurchase,reconcilePurchase:()=>settle('reconcile'),retryPurchase:()=>settle('retry'),cancelPurchase:()=>settle('cancel'),
    sync:()=>operation('/api/mega',{action:'sync'}),unlock:dex=>operation('/api/mega',{action:'unlock',dex}),
    claim:recover=>operation('/api/calendar',{recover:!!recover,day:recover?calendar?.missing:calendar?.today}),
    get state(){return on()&&G.Server?.me?.c8MegaEnabled===true&&!G.DB.guest&&ownerLine===G.DB.save?.created&&owner===G.Server.historyKey()?ledger:null;},
    get calendar(){return calendar;},get window(){return window;},get busy(){return busy||purchaseBusy||queryBusy||typedUnlockBusy;},
    get purchaseStatus(){
      if(!purchaseStatus)return {state:foreignPending?'identity-blocked':storageError?'unknown':pending?'pending':'idle'};
      try{const here=binding();if(here.owner!==purchaseStatus.owner||here.created!==purchaseStatus.created)return {state:'identity-blocked'};}
      catch{return {state:'identity-blocked'};}
      const {owner:boundOwner,created:boundLine,...view}=purchaseStatus;return JSON.parse(JSON.stringify(view));
    },
    get pendingPurchase(){return pending?.intent||foreignPending?.intent||null;},get purchaseBlocked(){return !!pending||!!foreignPending||!!storageError;},
    get purchaseResults(){return lastResults.slice();}};
})();
