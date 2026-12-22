// C7 owns direct authenticated callbacks and native lifecycle. Peer JSON is never an apply argument.
G.CoopMega=(()=>{
  const uid=x=>typeof x==='string'&&/^(google_[a-f0-9]{64}|tg_[1-9][0-9]{0,19}|pwd_[a-f0-9]{32})$/.test(x);
  const int=(x,min=0)=>Number.isSafeInteger(x)&&x>=min;
  const same=(a,b,keys)=>keys.every(k=>a?.[k]===b?.[k]);
  const bindingKeys=['room','run','runKey','configVersion','roomRevision'];
  function create({binding,readSnapshot,commitActivation,resolvePlayer,now=Date.now,context,
    readLocalMegaDelivery=identity=>G.Coop.readLocalMegaDelivery(identity),
    commitLocalMegaDelivery=(identity,partner)=>G.Coop.commitLocalMegaDelivery(identity,partner),quarantineDelivery}){
    const fixed={...binding},applied=new WeakMap();let closed=false,busy=false,seq=-1,roster=null;
    if(!/^[a-f0-9]{32}$/.test(fixed.room||'')||!/^[a-f0-9]{32}$/.test(fixed.run||'')||!int(fixed.roomRevision,1)||
       !/^[A-Za-z0-9_-]{1,64}$/.test(fixed.runKey||'')||typeof fixed.configVersion!=='string'||!fixed.configVersion||
       typeof readSnapshot!=='function'||typeof context!=='function'||typeof commitActivation!=='function'||typeof resolvePlayer!=='function'||typeof quarantineDelivery!=='function')throw Error('binding');
    function current(initial=false){
      const c=context();if(closed||!same(c,fixed,bindingKeys)||c.mode!=='normal'||c.phase!=='playing'||c.quarantined||c.observer)throw Error('lifecycle');
      if(initial&&(!c.enabled||!int(c.hostTimeMs)||c.hostTimeMs<900000))throw Error('unavailable');
      const owner=G.Server.historyKey(),created=G.DB.save?.created;
      if(!/^[a-f0-9]{32}$/.test(owner||'')||!int(created)||G.DB.guest||!G.Cloud.signedIn)throw Error('identity');
      return {owner,created,c};
    }
    const bound=current();
    function check(initial=false){const next=current(initial);if(next.owner!==bound.owner||next.created!==bound.created)throw Error('identity');return next;}
    function snapshot(value){
      // Reconcile only the admission version fixed when the run was prepared.
      if(!value||value.mv!==(fixed.mv ?? 'coop-mega/1')||!same(value,fixed,bindingKeys)||!int(value.seq)||value.seq<seq||!int(value.expiresAt)||value.expiresAt<=now()||
         !Array.isArray(value.members)||value.members.length<2||value.members.length>4||!Array.isArray(value.activations)||value.activations.length>4)throw Error('snapshot');
      const members=new Map();for(const m of value.members){if(!uid(m.uid)||!int(m.epoch)||members.has(m.uid))throw Error('snapshot');members.set(m.uid,m.epoch);}
      const keys=[...members.keys()].sort().join('|');if(roster!==null&&roster!==keys)throw Error('roster');
      const targets=new Set();
      for(const a of value.activations){
        const p=a.permit,form=G.PLAYER_MEGAS.find(x=>x.dex===p?.dex&&x.key===p?.form);
        if(!int(a.activationSeq,1)||a.activationSeq>value.seq||!int(a.hostTimeMs)||a.hostTimeMs<900000||!['active','revoked'].includes(a.status)||
           !p||p.version!==1||!same(p,fixed,['room','run','runKey','configVersion'])||p.rosterRevision!==fixed.roomRevision||!form||
           !uid(p.member)||!uid(p.actor)||members.get(p.member)!==p.memberEpoch||members.get(p.actor)!==p.actorEpoch||targets.has(p.member)||
           !/^[a-f0-9]{32}$/.test(p.owner||'')||!int(p.created)||!/^[a-f0-9]{64}$/.test(p.revision||'')||!/^[a-f0-9]{64}$/.test(p.actorRevision||'')||
           !int(p.issuedAt)||p.issuedAt>now()||!int(p.startedAt)||p.startedAt>now()||p.expiresAt!==value.expiresAt)throw Error('snapshot');
        targets.add(p.member);
      }
      roster=keys;seq=value.seq;return value;
    }
    const commitKey=a=>JSON.stringify([fixed.room,fixed.run,a.permit.member,a.activationSeq,a.permit.dex,a.permit.form,a.permit.owner,a.permit.created]);
    function consume(a,initial=false){
      const c=check(initial),p=resolvePlayer(a.permit.member);if(!p||p.uid!==a.permit.member||p.dex!==a.permit.dex)return {ok:false,error:'player'};
      const id=commitKey(a),prior=applied.get(p),local=p===G.Coop?.local;
      if(prior&&prior.id!==id)return {ok:false,error:'commit-conflict'};
      if(a.status==='revoked'){
        if(prior?.revoked)return {ok:true,repeat:true,revoked:true};
        if(p.playerMega?.kind==='coop'){
          const result=local?G.Mega.setCoopPlayer(p,a.permit.form,{active:false}):G.Mega.setCoopVisual(p,a.permit.form,false);if(!result.ok)return result;
        }
        applied.set(p,{id,revoked:true});if(local)G.Coop.checkpoint();return {ok:true,revoked:true};
      }
      if(prior?.revoked)return {ok:false,error:'revoked'};
      if(prior)return {ok:true,repeat:true};
      // Replica HP remains the owner's native18-field state, never a host puppet heal.
      if(!local){
        // R3: remote activations install visuals only. A permit carries no authority to run a remote passive.
        const result=G.Mega.setCoopVisual(p,a.permit.form);if(result.ok)applied.set(p,{id,revoked:false});return result;
      }
      const identity={room:fixed.room,run:fixed.run,runKey:fixed.runKey,member:p.uid,commit:id};
      const delivery=readLocalMegaDelivery(identity);
      if(!delivery?.ok)return {ok:false,error:delivery?.error||'delivery-unknown'};
      if(delivery.status==='delivered'){
        if(!delivery.partner?.fields?.mods?.c8Mega)return {ok:false,error:'delivery-incompatible'};
        // C7 restorePartner must place saved native fields/_c8MegaHp BEFORE its refreshStats.
        if(!p.mods?.c8Mega||!Number.isFinite(p._c8MegaHp))return {ok:false,error:'restore-needed'};
        const result=G.Mega.setCoopPlayer(p,a.permit.form,{heal:false,hp:p.hp,maxHp:p.maxHp});
        if(result.ok)applied.set(p,{id,revoked:false});return {...result,healed:false,restored:true};
      }
      if(delivery.status!=='undelivered')return {ok:false,error:'delivery-unknown'};
      if(p.dead||c.c.down)return {ok:false,error:'down'};
      if(!c.c.baselineReady)return {ok:false,error:'baseline-unknown'};
      const prepared=G.Mega.prepareCoopPlayer(p,a.permit.form);if(!prepared.ok)return prepared;
      const saved=commitLocalMegaDelivery(identity,prepared.partner);
      if(!saved?.ok||saved.status!=='delivered'){prepared.discard();return {ok:false,error:saved?.error||'local-durability'};}
      // No await: the checkpoint and this SAME prepared effect form one native local delivery step.
      try{const result=prepared.apply(saved.partner);applied.set(p,{id,revoked:false});return result;}
      catch(e){closed=true;quarantineDelivery({identity,error:'local-application'});return {ok:false,error:'local-application'};}
    }
    async function serial(fn){
      if(busy||closed)return {ok:false,error:'busy'};busy=true;
      try{check();return await navigator.locks.request('pt-c8-coop-'+bound.owner+'.'+bound.created,{ifAvailable:true},async lock=>lock?await fn():{ok:false,error:'busy'});}
      catch(e){return {ok:false,error:['lifecycle','identity','snapshot','roster','commit-conflict','unavailable'].includes(e.message)?e.message:'local-durability'};}
      finally{busy=false;}
    }
    async function read(){let reply;try{reply=await readSnapshot();}catch{throw Error('unavailable');}check();if(!reply?.ok)throw Error('unavailable');return snapshot(reply.snapshot);}
    return {
      apply:(member,dex)=>serial(async()=>{
        const c=check(true),p=resolvePlayer(member);if(!uid(member)||!p||p.uid!==member||p.dead||c.c.down||p.dex!==dex)return {ok:false,error:'down'};
        let reply;try{reply=await commitActivation(member,dex,c.c.hostTimeMs);}catch{throw Error('unavailable');}check(true);
        if(!reply?.ok)return {ok:false,error:reply?.error||'unavailable'};
        const view=snapshot(reply.snapshot),a=view.activations.find(x=>x.permit.member===member&&x.permit.dex===dex);
        if(!a)return {ok:false,error:'snapshot'};
        return consume(a,reply.repeat===false);
      }),
      reconcile:()=>serial(async()=>{
        const view=await read(),results=[];for(const a of view.activations)results.push({member:a.permit.member,...consume(a,false)});
        return {ok:results.every(x=>x.ok),results};
      }),
      revoke:member=>serial(async()=>{
        const view=await read(),a=view.activations.find(x=>x.permit.member===member);
        return a?.status==='revoked'?consume(a,false):{ok:false,error:'not-revoked'};
      }),
      close(){closed=true;}
    };
  }
  return {create};
})();
