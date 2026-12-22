/* Mega383: three accepted spear rows. The recipe supplies exact spear ground points.
 * Recipe units are world units (recipe contract; same 1:1 scale as the gallery path), so K=1: drawn rows and contact footprint
 * match the accepted demo size. Ground pool is radius16 with squash.5.
 * Freeze the origin and row cracks at the .2s slam; spear endpoints track until each landing.
 * One per-enemy native-DPSx1.10 budget across overlapping stomp/spears, plus the cast's overkill spill; all hits use Combat.packHit. */
G.MegaPrecipice383=(()=>{
 const ID='mega-signature-383',K=1,R=16/K,STEP=1/60,PR=14;let casts=[];const clocks=new WeakMap();
 const live=e=>e&&!e.dead&&!e.remote&&Number.isFinite(e.x)&&Number.isFinite(e.y);
 const charmed=e=>G.Moves12Combat?.control(e)?.kind==='charm';
 const aimable=e=>live(e)&&!charmed(e);
 const centre=pl=>({x:pl.x,y:pl.y+4});
 const inside=(c,e)=>live(e)&&Math.hypot((e.x-c.x)/(232/K),(e.y-c.y)/(232*.62/K))<=1;
 const distance=(c,e)=>Math.hypot(e.x-c.x,e.y-c.y);
 const nearest=(c,enemies)=>(enemies||[]).filter(e=>inside(c,e)).sort((a,b)=>distance(c,a)-distance(c,b));
 const cfg=r=>({rows:r.rows,track:r.track,tips:r.tips,landed:r.landed,pr:PR,W:30});
 const point=(r,e)=>{const x=(e.x-r.x)*K,y=(e.y-r.y)*K;return {x,y,a:Math.atan2(y/.62,x)};};
 function track(r){
  const last=window.Recipe383.lastSpear(cfg(r).pr);
  if(r.targets.some((e,index)=>!r.landed.has(index+':'+last)&&!aimable(e))){
   const enemies=G.EnemyMgr?.all?.()||[],locked=nearest(r,r.cluster).filter(e=>crosses(e,r.lock,r.lock)),fresh=nearest(r,enemies);
   for(let index=0;index<r.targets.length;index++)if(!r.landed.has(index+':'+last)&&!aimable(r.targets[index])){
    const available=e=>aimable(e)&&!r.targets.includes(e)&&!r.hits.has(e);
    r.targets[index]=locked.find(available)||fresh.find(e=>available(e)&&crosses(e,r.lock,r.lock))||fresh.find(available)||(!r.frozen?nearestLive({x:r.x,y:r.y-4},enemies.filter(available)):null);
   }
  }
  r.track=r.targets.map((e,index)=>aimable(e)?point(r,e):r.track[index]);
  if(!r.frozen){if(r.track.length)r.rows=r.track.map((point,index)=>point?.a??r.rows[index]??0);
   while(r.rows.length<3)r.rows.push((r.rows[0]||0)+(r.rows.length===1?-.55:.55));}
 }
 function tipContains(r,e,pr){
  const target=point(r,e),tip=window.Recipe383.tipEndpoint(pr,target.a,target);
  const end={x:r.x+tip.x/K,y:r.y+tip.y/K};return crosses(e,end,end);
 }
 function trackTips(r,last,pr){
  const eligible=e=>inside(r,e)&&!r.hits.has(e)&&!charmed(e)&&tipContains(r,e,pr),claimed=new Set(),pending=[];
  for(let index=0;index<r.targets.length;index++){
   if(r.landed.has(index+':'+last))continue;
   const target=r.tipLocks[index]||r.targets[index];
   if(eligible(target)&&!claimed.has(target)){r.tipLocks[index]=target;claimed.add(target);}
   else pending.push(index);
  }
  const available=pending.length?nearest(r,G.EnemyMgr?.all?.()).filter(e=>eligible(e)&&!claimed.has(e)):[];
  const locked=available.filter(e=>r.cluster.includes(e)&&crosses(e,r.lock,r.lock));
  for(const index of pending){const target=locked.shift()||available.find(e=>crosses(e,r.lock,r.lock))||available[0];r.tipLocks[index]=target;if(target)available.splice(available.indexOf(target),1);}
  for(let index=0;index<r.targets.length;index++){
   const target=r.tipLocks[index]||r.targets[index];
   if(!r.landed.has(index+':'+last)&&aimable(target))r.tips[index]=point(r,target);
  }
 }
 function nearestLive(pl,enemies,eligible=aimable){const candidates=(enemies||[]).filter(eligible);
  let target=candidates[0];for(const enemy of candidates)if(distance(pl,enemy)<distance(pl,target))target=enemy;return target;
 }
 function sigAim(pl,enemies){
  const origin=centre(pl),eligible=e=>aimable(e)&&tipContains(origin,e,PR),candidates=nearest(origin,enemies).filter(eligible);let target=null,cluster=[];
  for(const enemy of candidates){const near=candidates.filter(other=>crosses(other,enemy,enemy));
   if(near.length>cluster.length){target=enemy;cluster=near;}
  }
  target=target||nearestLive(pl,enemies,eligible);
  if(!target)return {angle:Number.isFinite(pl.aim)?pl.aim:0,target:null,x:origin.x,y:origin.y,targets:[],cluster:[]};
  const targets=[...new Set([target,...cluster,...candidates])].slice(0,3);
  return {angle:Math.atan2(target.y-pl.y,target.x-pl.x),target,x:target.x,y:target.y,targets,cluster};
 }
 function cast(pl,m,sig,ghost){if(ghost||!pl||pl.dead||!Number.isFinite(pl.x)||!Number.isFinite(pl.y))return false;
  const move=pl.activeGroup?.().find(entry=>entry.id===m.id&&entry.castN),now=pl.combatT;
  if(move&&Number.isFinite(now)){
   const clock=clocks.get(move),period=G.MegaSignatures.cooldownSeconds;
   if(clock?.owner!==pl||clock.count!==move.castN){
    const anchor=clock?.owner===pl&&clock.count<move.castN?clock.anchor:now;
    const elapsed=now-anchor,nextTick=Math.floor((elapsed+1e-9)/period)+1;
    move.t=nextTick*period-elapsed-1e-9;
    clocks.set(move,{owner:pl,anchor,count:move.castN});
   }
  }
  const pick=sig?.targets?sig:sigAim(pl,G.EnemyMgr?.all?.());
  const heading=Math.atan2(Math.sin(pick.angle)/.62,Math.cos(pick.angle));
  const r={pl,m,target:pick.target,targets:[...pick.targets],cluster:pick.cluster||pick.targets,lock:{x:pick.x,y:pick.y},x:pl.x,y:pl.y+4,t:0,age:0,over:false,frozen:false,rows:[heading],track:[],tips:[],tipLocks:[],landed:new Map(),done:new Set(),hits:new Set(),spill:0,damage:m.dmg*pl.atk*3/Math.max(.05,m.cd*pl.cdMul)};track(r);casts.push(r);G.MegaSignatureFX?.cast(pl,m,{ghost:false,target:pick.target,groundRecord:r});return true;
 }
 const STOMP_END=.2+.85,SPEAR_ON=.07,SPEAR_OFF=.69,CUE_TAIL=.15;
 const drawn=()=>!G.Settings?.get?.('hideAttacks')&&!G.Settings?.get?.('calm')&&!G.Settings?.get?.('reduceMotion')&&(G.Settings?.attackAlpha?.(true)??1)>0;
 function mark(r,key,x,y,rx,end=STOMP_END){r.done.add(key);(r.cues??=new Map()).set(key,{x,y,rx,ry:rx*(key==='stomp'?.62:.5),end,until:r.age+CUE_TAIL});}
 function contact(r,e){
  const own=Object.getOwnPropertyDescriptor(e,'hurt'),hurt=e.hurt;
  const restore=()=>{if(own)Object.defineProperty(e,'hurt',own);else delete e.hurt;};
  let allowance=null;
  e.hurt=function(amount,color,dx,dy,knock,label,limit){
   restore();
   const rounded=Math.max(1,Math.round(amount)),shielded=e.shield>0;
   const base=shielded?rounded:Math.min(rounded,amount);
   allowance=base+r.spill;
   if(r.spill>0)return hurt.call(e,Math.ceil(allowance),color,dx,dy,knock,label,allowance);
   return hurt.call(e,amount,color,dx,dy,knock,label,!shielded&&e.hp>base&&e.hp<=rounded?base:limit);
  };
  try{
   const {effective,killed}=G.Combat.packHit(r.pl,e,r.damage,r.m,{damageLimit:Infinity});
   if(allowance!==null)r.spill=killed?Math.max(0,allowance-effective):0;
  }finally{if(allowance===null)restore();}
 }
 function strike(r,target,passed){for(const e of new Set([target,...passed])){if(!live(e)||r.hits.has(e)||charmed(e))continue;r.hits.add(e);contact(r,e);}}
 function crosses(e,start,end){
  const dx=(end.x-start.x)/R,dy=(end.y-start.y)/(R*.5),px=(e.x-start.x)/R,py=(e.y-start.y)/(R*.5),length2=dx*dx+dy*dy;
  const u=length2?Math.max(0,Math.min(1,(px*dx+py*dy)/length2)):0;
  return Math.hypot(px-dx*u,py-dy*u)<=1;
 }
 function hit(r,start,end,target){
  const radius=Math.hypot(end.x-start.x,end.y-start.y)+R;
  const passed=(G.EnemyMgr?.queryCircle?.(end.x,end.y,radius)||[]).filter(e=>live(e)&&!r.hits.has(e)&&e!==target&&crosses(e,start,end));
  strike(r,live(target)&&crosses(target,start,end)?target:null,passed);
 }
 function tick(r){if(!r.frozen){const c=centre(r.pl);r.x=c.x;r.y=c.y;}track(r);if(r.t+1e-9>=.2)r.frozen=true;if(!r.frozen)return;
  if(r.t<STOMP_END){mark(r,'stomp',r.x,r.y,30/K);strike(r,null,(G.EnemyMgr?.queryCircle?.(r.x,r.y,30/K)||[]).filter(e=>Math.hypot((e.x-r.x)/(30/K),(e.y-r.y)/(30*.62/K))<=1));}
  const config=cfg(r),last=window.Recipe383.lastSpear(config.pr),previous=[];
  trackTips(r,last,config.pr);
  for(const s of window.Recipe383.spearsAt(r.t,config)){if(s.t+1e-9<SPEAR_ON||s.t>=SPEAR_OFF)continue;
   const key=s.ri+':'+s.j;if(!r.landed.has(key))r.landed.set(key,{x:s.x,y:s.y,a:s.a});
   const end={x:r.x+s.x/K,y:r.y+s.y/K},prior=previous[s.ri],start=prior&&Math.hypot((prior.x-end.x)/R,(prior.y-end.y)/(R*.5))<=2?prior:end;previous[s.ri]=end;
   mark(r,key,end.x,end.y,R,r.t+SPEAR_OFF-s.t);hit(r,start,end,s.j===last?r.tipLocks[s.ri]:r.targets[s.ri]);}
 }
 function update(dt){if(!Number.isFinite(dt)||dt<=0)return;for(const r of casts){if(r.pl.dead||r.pl.visualDisposed){r.over=true;continue;}r.age+=dt;while(r.t+STEP<=Math.min(r.age,1.5)+1e-9){r.t+=STEP;tick(r);}if(r.age>=1.5)r.over=true;}casts=casts.filter(r=>!r.over);}
 // Still world-fixed footprints cover hidden recipes and persist after contact for low-frame-rate rendering.
 // Recompute visibility each draw; an expired recipe footprint also needs its short contact tail.
 function cue(ctx,x,y,rx,ry){ctx.save();try{ctx.globalAlpha=.75;ctx.fillStyle='#d8602a';ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fill();}finally{ctx.restore();}}
 function draw(ctx){if(!ctx||G.MEGA_FLAGS?.mega383V1!==true)return;
  for(const r of casts){if(r.over||!r.frozen)continue;
   for(const p of r.cues?.values()||[])if(r.age<=p.until+1e-9&&(!drawn()||r.t>=p.end))cue(ctx,p.x,p.y,p.rx,p.ry);
  }
 }
 function clear(owner){for(const r of casts)if(!owner||r.pl===owner)r.over=true;casts=owner?casts.filter(r=>r.pl!==owner):[];}
 G.MegaGameplay?.register({id:ID,flag:'mega383V1',aim:sigAim,cast,update,clear});G.MegaGameplay?.registerContactCue?.(ID,draw);return Object.freeze({K,sigAim,cast,update,clear,draw,cfg,centre,inside,get active(){return casts.length;}});
})();
