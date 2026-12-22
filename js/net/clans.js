// Clan actions and membership-scoped chat transport. No game-save writes or offline queue.
G.Clans = (() => {
  let enabled=false, features={}, rules=null, member=false, epoch=0, chatMembership=null, stateRun=null;
  const accessListeners=new Set();
  function clearChat(){epoch++;chatMembership=null;G.Chat?.clearClan?.();}
  async function request(action='',body) {
    if (!G.Server || !G.Server.on) return {ok:false,error:'signed-out'};
    const issued=epoch;
    const ctl=new AbortController();
    // A request timeout is not a background refresh timer.
    const timeout=setTimeout(()=>ctl.abort(),8000);
    try {
      const r=await fetch('/api/clans/'+action,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',
        headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:ctl.signal});
      const j=await r.json();
      if(issued===epoch && (r.status===401 || (r.status===403 && j?.error==='access-denied'))) {
        enabled=false;clearChat();for(const fn of accessListeners)fn();
      }
      return j && typeof j==='object' ? {...j,...(!r.ok?{ok:false,status:r.status}:{})} : {ok:false,error:'unavailable'};
    } catch { return {ok:false,error:'unavailable'}; }
    finally { clearTimeout(timeout); }
  }
  return {
    get enabled(){return enabled;},
    // Server-reported V2 flags (CLAN_BOARD_ENABLED, ...). Off unless the last state answer says on.
    inClan(){return enabled&&member;},
    rules(){return enabled?rules:null;},
    feature(name){return enabled&&features[name]===true;},
    onAccessLost(fn){accessListeners.add(fn);return ()=>accessListeners.delete(fn);},
    reset(){epoch++;enabled=false;features={};rules=null;member=false;clearChat();},
    // One state GET in flight per access epoch: the clans screen and the chat config both ask for it, and every server event used to start another.
    state(){if(stateRun&&stateRun.epoch===epoch)return stateRun.promise;const version=epoch,promise=(async()=>{try{const r=await request();if(version!==epoch)return {ok:false,error:'stale'};enabled=r.ok===true&&r.enabled===true;member=enabled&&!!r.clan;rules=enabled&&r.rules&&typeof r.rules==='object'?r.rules:null;features=enabled&&r.features&&typeof r.features==='object'?{board:r.features.board===true,members:r.features.members===true,founding:r.features.founding===true,progress:r.features.progress===true,records:r.features.records===true}:{};
      if(chatMembership!==r.chatMembership)clearChat();chatMembership=r.chatMembership||null;return r;}finally{if(stateRun&&stateRun.promise===promise)stateRun=null;}})();stateRun={epoch,promise};return promise;},
    async chatRead(after=null){const version=epoch,scope=chatMembership;const r=await request('chat'+(after===null?'':'?after='+encodeURIComponent(after)+'&membership='+encodeURIComponent(scope||'')));
      if(version!==epoch)return {ok:false,error:'stale'};
      if(scope!==chatMembership)return {ok:false,error:'stale'};
      if(r.error){clearChat();return {...r,clear:true};}
      const changed=chatMembership!==r.membership;if(changed)epoch++;
      chatMembership=r.membership;return {...r,reset:r.reset||changed};},
    async chatSend(text){const version=epoch,scope=chatMembership;const r=await request('chat',{text,membership:scope});
      if(version!==epoch||scope!==chatMembership||(r.message&&r.membership!==scope))return {ok:false,error:'stale'};
      if(r.clear||r.status===403||r.status===409)clearChat();return r;},
    async chatReport(id,reason){return request('chat-report',{id,reason});},
    async expansion(){if(!enabled)return {ok:false,disabled:true};return request('expansion');},
    async directory(query){if(!enabled)return {ok:false,disabled:true};
      const p=new URLSearchParams();if(query&&features.board){if(query.q)p.set('q',query.q);if(query.filter)p.set('filter',query.filter);if(query.cursor)p.set('cursor',query.cursor);if(features.progress&&query.minLevel)p.set('minLevel',String(query.minLevel));}
      const qs=p.toString();return request('directory'+(qs?'?'+qs:''));},
    async board(){if(!enabled||!features.board)return {ok:false,disabled:true};return request('board?scope=all');},
    async week(){if(!enabled)return {ok:false,disabled:true};return request('week');},
    async records(){if(!enabled||!features.records||!member)return {ok:false,disabled:true};return request('records');},
    async progress(){if(!enabled||!features.progress||!member)return {ok:false,disabled:true};return request('progress');},
    async act(action,body){if(!enabled)return {ok:false,disabled:true};const version=epoch;const r=await request(action,body);if(version!==epoch)return {ok:false,error:'stale'};
      if(r.ok&&['leave','archive','kick','accept','join','enter','approve','create'].includes(action))clearChat();return r;}
  };
})();
