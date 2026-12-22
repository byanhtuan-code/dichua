/* Account-bound ordinary solo checkpoints. The server owns the slot version and fences every writer. */
G.SoloRun = (() => {
  const KEY='pt.solo-run.outbox/1';
  const MODULES=['World','Enemies','Spawner','Rift','Judgment','Events','Weather','Balls','MapObj','Eggs','RunStats','Mega','EnemyMgr','Projectiles','Pickups','Combat','Hazards','Interact','KoMega'];
  let lease=null, saved=null, starting=false, busy=false, blocked=false, ending=false, quitting=false, last=0, pending=null;
  let randomState=1, lastError=null, noticeAt=0, restoreTarget=null, settlement=null, initializing=false, pausedCheckpoint=false, owner=null, capturing=false, parked=false, presenting=false;
  const RETRY_DELAYS=[1000,3000,10000];
  let retryTimer=null, retryAttempt=0;
  function retry(command) {
    if(retryTimer!==null || pending!==command || retryAttempt>=RETRY_DELAYS.length)return;
    retryTimer=setTimeout(()=>{retryTimer=null;if(pending===command)transmit();},RETRY_DELAYS[retryAttempt++]);
  }
  const nativeRandom=Math.random;
  Math.random=function() {
    if (!lease || parked || presenting || !G.Game || ['ui','over','paused'].includes(G.Game.state)) return nativeRandom();
    randomState=(randomState+0x6d2b79f5)|0;
    let x=randomState; x=Math.imul(x^(x>>>15),x|1); x^=x+Math.imul(x^(x>>>7),x|61);
    return ((x^(x>>>14))>>>0)/4294967296;
  };
  const id=()=>[...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('');
  const clone=value=>JSON.parse(JSON.stringify(value));
  const enabled=()=>G.Cloud.soloRunSaveEnabled && G.Cloud.signedIn;
  const notice=()=>{if(Date.now()-noticeAt>6000){noticeAt=Date.now();G.UI.toast(G.L('soloSave.retry'),5000);}};
  function snapshot() {
    // A C8 request may still change claim bindings. Defer this capture without stopping simulation.
    if(G.C8MegaClaims.waiting)return null;
    const game=G.Game.captureSolo(); if(!game) return null;
    const modules={}; for(const name of MODULES) modules[name]=G[name].captureSolo();
    const moves12=G.Moves12Combat.captureSolo(game.pl);
    const enemies=modules.EnemyMgr;
    const c8=G.C8MegaClaims.captureSolo([...enemies.list,...enemies.corpses,...(enemies.stashed||[])]);
    return {v:1,mode:'ordinary-solo',created:G.DB.save.created,time:game.time,dex:game.pl.dex,
      level:game.pl.level,region:game.runRegion,graph:G.SoloRunCodec.encode({game,modules,moves12,c8,randomState})};
  }
  async function stash(command) {
    if(command.snapshot)command.snapshot.graph=await G.SoloRunCodec.pack(command.snapshot.graph);
    persist(command);
  }
  function persist(command) {
    // Refuse to claim durability when storage is disabled or full.
    const text=JSON.stringify(command); sessionStorage.setItem(KEY,text);
    if(sessionStorage.getItem(KEY)!==text) throw Error('Solo outbox is unavailable');
    if(owner)localStorage.setItem(KEY+'.'+owner,text);
    pending=command;retryAttempt=0;
  }
  let served=null;
  const api=(path,opts)=>(served||G.Cloud.api)(path,opts);
  async function transmit() {
    if(!pending || busy) return false;
    if(retryTimer!==null){clearTimeout(retryTimer);retryTimer=null;}
    busy=true;
    const command=pending;
    try {
      const r=await api('/api/solo-run',{method:'POST',body:JSON.stringify(command)});
      if(r.status!==200) {
        lastError={status:r.status,error:r.body?.error}; blocked=true;G.Game?.autoPause();notice();
        if(r.status===0 || r.status>=500)retry(command);
        if(r.status===409 || r.status===413) {
          const rejected=KEY+(r.status===413?'.rejected':'.conflict');
          sessionStorage.setItem(rejected,JSON.stringify(command));
          if(r.status===413&&owner)localStorage.setItem(rejected+'.'+owner,JSON.stringify(command));
          pending=null;lease=null;parked=false;ending=false;quitting=false;sessionStorage.removeItem(KEY);
          if(r.status===413&&owner)localStorage.removeItem(KEY+'.'+owner);
          const current=await api('/api/solo-run');if(current.status===200)saved=current.body.run;
          if(current.body?.owner===owner) {
            const canonical=await api('/api/save');
            if(canonical.status===200&&Number(canonical.body.save?.created)===Number(G.DB.save?.created))G.Cloud.soloAccepted(canonical.body,true);
          }
          if(G.Game.state!=='ui')G.Game.toUI();G.Flow.goMenu();
          if(r.status===413)blocked=false;
        }
        return false;
      }
      if(pending!==command) return false;
      const result=r.body;
      if(Number(result.save?.created)!==Number(G.DB.save?.created)) { blocked=true; return false; }
      const canonicalChanged=!!command.save&&JSON.stringify(command.save)!==JSON.stringify(result.save);
      G.Cloud.soloAccepted(result,canonicalChanged);
      saved=result.run;
      lease=result.run?{runId:result.run.runId,version:result.run.version,nonce:result.nonce}:null;
      pending=null; sessionStorage.removeItem(KEY);
      if(owner) {const key=KEY+'.'+owner;try{if(JSON.parse(localStorage.getItem(key)||'null')?.operation===command.operation)localStorage.removeItem(key);}catch{/* Keep unknown local recovery data. */}}
      blocked=false;retryAttempt=0;
      if(result.ended) { ending=false; quitting=false; parked=false; render(); }
      else if(canonicalChanged) {
        parked=true;ending=false;G.Game.toUI();G.Flow.goMenu();G.UI.toast(G.L('cloud.updatedElsewhere'),4000);
      }
      return true;
    } catch(error) {lastError=String(error);blocked=true;G.Game?.autoPause();notice();retry(command);return false;}
    finally { busy=false; }
  }
  function command(action,snap) {
    const c={action,operation:id(),runId:lease?.runId||id(),rev:G.Cloud.soloRevision,owner};
    if(lease) Object.assign(c,{version:lease.version,nonce:lease.nonce});
    if(snap)c.snapshot=snap;
    if(action==='checkpoint'||action==='end')c.save=clone(G.DB.save);
    return c;
  }
  function leftover(run) {
    let outbox; try { outbox=JSON.parse(sessionStorage.getItem(KEY)||localStorage.getItem(KEY+'.'+owner)||'null'); } catch { outbox=null; }
    if(outbox?.owner!==owner)outbox=null;
    return outbox && (!run || run.runId===outbox.runId) ? outbox : null;
  }
  /* T135: everything boot() asks the server, asked before the page is connected. boot(answers) then waits for nothing, so no run can
     start inside it. null: a left command got no definite answer; it stays in storage and the server recognises its replay. */
  async function prepare() {
    const read=()=>G.Cloud.api('/api/solo-run'), reads=[await read()], first=reads[0];
    let body=null, sent=null;
    if(first.status===200) {
      owner=first.body.owner;
      const outbox=leftover(first.body.run);
      if(outbox) {
        body=JSON.stringify(outbox);
        sent=await G.Cloud.api('/api/solo-run',{method:'POST',body});
        if(sent.status===0 || sent.status>=500)return null;
        if(sent.status!==200)reads.push(await read());
      }
    }
    return {
      current:()=>first.status!==200 || JSON.stringify(leftover(first.body.run))===(body||'null'),
      answer:save=>async(path,opts)=>path==='/api/save'?save:opts?.method==='POST'?sent:reads.length>1?reads.shift():reads[0],
    };
  }
  async function boot(answers=null) {
    served=answers;
    try { return await settleBoot(); } finally { served=null; }
  }
  async function settleBoot() {
    if(!enabled()) return false;
    const r=await api('/api/solo-run');
    if(r.status!==200) return false;
    saved=r.body.run;
    owner=r.body.owner;
    const outbox=leftover(saved);
    if(outbox) {
      pending=outbox;
      if(await transmit()) saved=lease? saved:null;
      // The command is retained on any uncertainty, never silently replaced with a new operation.
    }
    if(!saved && !pending) return false;
    parked=!!lease;
    blocked=!!saved || !!pending;
    const canonical=await api('/api/save');
    if(canonical.status===200 && canonical.body.save) G.Cloud.soloAccepted(canonical.body,true);
    return true;
  }
  function eligible(coop,opts) { return !coop && !opts.daily && !opts.event && !opts.endless && !opts.duel && !opts.megaMode && !opts.extraction && !opts.training; }
  function interceptStart(coop,opts) {
    if(!enabled() || !eligible(coop,opts) || opts.soloAdmission) return false;
    if(starting||lease||saved||pending) { notice(); return true; }
    starting=true;
    (async()=>{
      try {
        if(!await G.Cloud.flush()) { notice(); return; }
        const r=await G.Cloud.api('/api/solo-run');
        if(r.status!==200 || r.body.run) { saved=r.body?.run||saved; blocked=!!saved; notice(); render(); return; }
        owner=r.body.owner;
        randomState=crypto.getRandomValues(new Uint32Array(1))[0];
        G.Game.startRun(null,{...opts,soloAdmission:true});
      } finally { starting=false; }
    })().catch(()=>{starting=false;notice();});
    return true;
  }
  async function started() {
    parked=false;
    initializing=true;
    try {
    while(G.C8MegaClaims.waiting)await new Promise(resolve=>setTimeout(resolve,10));
    const token=G.C8MegaClaims.current;if(token?.ready)await token.ready;
    const snap=snapshot();
    if(!snap) { blocked=true; notice(); return; }
    const c=command('begin',snap);
    if(G.C8MegaClaims.participating(token)) {
      if(!token.record.admission)throw Error('Solo admission is unavailable');
      c.runId=token.record.admission.id;
    }
    // Hold simulation from the native time-zero boundary until the account slot exists.
    lease={runId:c.runId,version:0,nonce:''};
    try { await stash(c); } catch { blocked=true; notice(); return; }
    await transmit();
    } catch(error) {lastError=String(error);blocked=true;notice();}
    finally {initializing=false;}
  }
  async function tick() {
    if(G.Game.state!=='paused')pausedCheckpoint=false;
    if(initializing || !lease?.version || parked || quitting || ending || blocked || busy || capturing || Date.now()-last<1000) return;
    last=Date.now();
    if(pending) { transmit(); return; }
    if(G.Game.state==='paused'&&pausedCheckpoint)return;
    try {
      const snap=snapshot(); if(!snap)return;
      capturing=true;
      await stash(command('checkpoint',snap)); pausedCheckpoint=G.Game.state==='paused'; transmit();
    } catch(error) { lastError=String(error); blocked=true; G.Game.autoPause(); notice(); }
    finally {capturing=false;}
  }
  async function saveAndQuit() {
    if(initializing || !lease?.version || ending || quitting)return;
    G.Game.autoPause(); quitting=true;
    try {
      while(busy||capturing) await new Promise(resolve=>setTimeout(resolve,10));
      if(pending && !await transmit())return;
      // A deferred capture (KO-Mega form, Mega presentation, C8 wait, open choice) is not a sync failure.
      const snap=snapshot(); if(!snap) {G.UI.toast(G.L('soloSave.busy'),4000);return;}
      await stash(command('checkpoint',snap));
      if(!await transmit())return;
      parked=true; blocked=false; G.Game.toUI(); G.Flow.goMenu();
    } catch { notice(); } finally { quitting=false; }
  }
  function finish() {
    if(initializing || !lease?.version || parked || ending)return;
    ending=true;
    // Keep the once-computed native settlement in the durable outbox; retries never call endRun again.
    settlement=(async()=>{
      while(busy||capturing) await new Promise(resolve=>setTimeout(resolve,10));
      if(pending && !await transmit())return false;
      if(!lease||parked)return false;
      await stash(command('end'));
      return await transmit();
    })().catch(()=>{blocked=true;notice();return false;});
  }
  async function continueRun(end=false) {
    if(busy||starting)return;
    starting=true;
    try {
      if(parked&&lease&&!await G.Cloud.flush()){notice();return;}
      if(pending && !await transmit())return;
      const r=await G.Cloud.api('/api/solo-run'); saved=r.body?.run;
      if(r.status!==200 || !saved) {render();return;}
      // Validate and reconstruct before consuming the current lease. Unknown schemas retain their server payload.
      owner=r.body.owner;
      parked=false;
      const restored=await G.SoloRunCodec.decode(saved.snapshot.graph);
      const c={action:'acquire',operation:id(),runId:saved.runId,version:saved.version,owner};
      await stash(c); if(!await transmit())return;
      const canonical=await G.Cloud.api('/api/save');
      if(canonical.status!==200 || !canonical.body.save) {notice();return;}
      G.Cloud.soloAccepted(canonical.body,true);
      await G.Server.refresh(true);
      const c8=await G.C8MegaClaims.restoreSolo(restored.c8);
      restoreTarget=restored.game.pl;
      try {G.Game.restoreSolo(restored.game);G.Game.restoreSoloClaims(c8);} finally {restoreTarget=null;}
      for(const name of MODULES)G[name].restoreSolo(restored.modules[name]);
      G.Moves12Bridge.clear();G.Moves12Combat.restoreSolo(restored.moves12,G.Moves12Bridge.context(restored.game.pl));
      randomState=restored.randomState;
      blocked=false; last=Date.now();
      if(end)G.Game.soloEnd();
    } catch(error) {lastError=String(error?.stack||error);blocked=true;notice();} finally {starting=false;}
  }
  function render() {
    document.getElementById('saved-solo-run')?.remove();
    if(!enabled()||!saved||!G.UI.isOpen('scr-menu'))return;
    const s=saved.snapshot,card=document.createElement('div'); card.id='saved-solo-run'; card.className='solo-save-card';
    const heading=document.createElement('strong');heading.textContent=G.L('soloSave.title');card.append(heading);
    const mode=document.createElement('b');mode.className='solo-save-mode';mode.textContent=G.L('soloSave.normal');card.append(mode);
    const info=document.createElement('p');info.textContent=G.L('soloSave.summary',G.DEX_BY[s.dex]?.name||s.dex,G.U.mmss(s.time),s.level);card.append(info);
    const note=document.createElement('p');note.textContent=G.L('soloSave.account');card.append(note);
    const actions=document.createElement('div');actions.className='row';
    for(const [key,end]of [['continue',false],['end',true]]) {const button=document.createElement('button');button.className='btn'+(end?'':' gold');button.textContent=G.L('soloSave.'+key);button.onclick=()=>continueRun(end);actions.append(button);}
    card.append(actions); document.getElementById('scr-menu').querySelector('.menu-groups')?.prepend(card);
  }
  async function lostLease() {
    lease=null;parked=false;blocked=true;G.Game.autoPause();
    const latest=await G.Cloud.api('/api/solo-run');
    if(latest.status===200&&latest.body.owner===owner) {
      saved=latest.body.run;
      const canonical=await G.Cloud.api('/api/save');
      if(canonical.status===200&&Number(canonical.body.save?.created)===Number(G.DB.save?.created))G.Cloud.soloAccepted(canonical.body,true);
    }
    render();G.UI.toast(G.L('soloSave.choose'),4000);
  }
  addEventListener('pagehide',()=>{if(!initializing&&lease?.version&&!pending&&!capturing)try{const s=snapshot();if(s)persist(command('checkpoint',s));}catch{/* The last acknowledged account checkpoint remains recoverable. */} if(pending&&!busy)transmit();});
  addEventListener('online',()=>{if(pending)transmit();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&lease)tick();});
  return {boot,prepare,interceptStart,started,tick,finish,saveAndQuit,continueRun,render,lostLease,
    presentation:value=>{presenting=!!value;},
    settled:()=>settlement||Promise.resolve(false),get runId(){return !parked?lease?.runId||null:null;},
    get leaseHeader(){return lease?.version?JSON.stringify(lease):null;},
    restoringPlayer:player=>restoreTarget===player,
    get parked(){return parked;},get blocksUploads(){return !!(pending||initializing||ending||lease&&!parked||saved&&!lease);},
    blockMenuAction(){if(saved&&!lease){G.UI.toast(G.L('soloSave.choose'),4000);return true;}return false;},
    get lastError(){return lastError;},get running(){return !!lease&&!parked;},get finishing(){return ending;},get holding(){return quitting||starting||initializing||!parked&&(blocked||lease?.version===0);},
    get ownsSave(){return !!(lease||saved||pending);},get canSave(){return !initializing&&!!lease?.version&&!parked&&!ending;}};
})();
