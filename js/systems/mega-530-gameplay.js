/* Mega 530: every live drawn piece feeds normal contact, including the travelling drill and debris.
 * Each first contact allocates the unchanged3s native-DPS budget; unused overkill carries inside this cast as in94/383/384.
 * The actual recipe commands supply the contact zone; landed points never follow the caster.
 * The shared resolver already applies1.10. */
G.MegaDrillGameplay530=(()=>{
 // Sole DRAFT calibration: ordinary Mud Shot has7 radial shots and5 contacts in the real native fixture.
 //4.65 accounts for those contacts and native per-hit integer rounding at the reference timing.
 const NATIVE_DPS_PIECES_DRAFT=4.65;
 const ID='mega-signature-530',FLAG='mega530V1',K=1,R=57.5,CUE_CELL=4,CUE_TAIL=.12;let casts=[],cues=[];
 const alive=e=>e&&!e.dead&&!e.remote&&Number.isFinite(e.x)&&Number.isFinite(e.y);
 const hidden=()=>G.Settings?.get('hideAttacks')||G.Settings?.get('calm')||G.Settings?.get('reduceMotion')||(G.Settings?.attackAlpha(true)??1)<=0;
 const budget=(pl,m)=>m.dmg*pl.atk*3*(Math.max(3,m.count|0)/7)*NATIVE_DPS_PIECES_DRAFT/Math.max(.05,m.cd*(pl.cdMul>0?pl.cdMul:1));
 // Keep the existing recipe's 300px search / 60px cluster. As in passed 383, an empty local search
 // still aims at the nearest live enemy, through the registry aim hook; it does not enlarge the drawing.
 function sigAim(pl,enemies){const all=(enemies||[]).filter(alive),d=e=>Math.hypot(e.x-pl.x,e.y-pl.y),cand=all.filter(e=>d(e)<=300/K);
  let target=null,best=-1,x,y;
  for(const e of cand){const near=cand.filter(q=>Math.hypot(q.x-e.x,q.y-e.y)<=60/K);if(near.length>best||(near.length===best&&d(e)<d(target))){best=near.length;target=e;x=near.reduce((a,q)=>a+q.x,0)/near.length;y=near.reduce((a,q)=>a+q.y,0)/near.length;}}
  if(!target){for(const e of all)if(!target||d(e)<d(target))target=e;if(!target)return null;x=target.x;y=target.y;}
  return {angle:Math.atan2(y-pl.y,x-pl.x),target,x,y,fallback:!cand.length};
 }
 function centre(rec,p){const o=rec.origin,a=window.Recipe530.worldOrigin(o,G.LIFT??0);return{x:a.x+p[0]/K,y:a.y+p[1]/K};}
 function spend(rec,e,give){
  // Observe the old allowance AFTER native type/items/crit and post-shield HP rounding. Carry is resolved,
  // so add it at this one hurt call, never run it through the multipliers again or create another number.
  const hurt=e.hurt,descriptor=Object.getOwnPropertyDescriptor(e,'hurt');let pay;
  const restore=()=>{if(descriptor)Object.defineProperty(e,'hurt',descriptor);else delete e.hurt;};
  function hurtWithSpill(resolvedBase,color,dx,dy,knock,label){
   restore();
   const base=Math.max(1,Math.round(resolvedBase));
   const absorbed=Math.min(base,Math.max(0,e.shield||0));
   const baseHp=absorbed<base?Math.max(1,Math.round(base-absorbed)):0;
   pay=absorbed+baseHp+rec.spill;
   if(!rec.spill&&absorbed+baseHp!==base&&e.hp>baseHp)return hurt.call(this,resolvedBase,color,dx,dy,knock,label);
   return hurt.call(this,Math.ceil(pay),color,dx,dy,knock,label,pay);
  }
  e.hurt=hurtWithSpill;
  try{const {effective,killed}=G.Combat.packHit(rec.pl,e,give,rec.m,{drill530:'drawn',damageLimit:Infinity});if(pay!==undefined)rec.spill=killed?Math.max(0,pay-effective):0;}finally{if(e.hurt===hurtWithSpill)restore();}
 }
 function contact(rec,paintOnly=false){
  const pending=paintOnly?[]:(G.EnemyMgr?.all?.()||[]).filter(e=>alive(e)&&!rec.dealt.has(e));if(!pending.length&&!hidden())return;
  // Run the unchanged procedural picture into a command sink, independent of visibility settings.
  // Each visible rectangle is tested in the same frozen world transform as the scene.
  const ctx={globalAlpha:1,save(){},restore(){},fillRect(x,y,w,h){
   if(!(this.globalAlpha>0)||!w||!h)return;const c=centre(rec,[x,y]),x1=c.x+w/K,y1=c.y+h/K;
   // Still fallback footprint: stamps never move, pulse or follow the caster. Keep the whole live zone visible,
   // including a command with no new enemy, and retain every stamp until the final contact tail ends.
   for(let ix=Math.floor(Math.min(c.x,x1)/CUE_CELL);ix<=Math.floor(Math.max(c.x,x1)/CUE_CELL);ix++)for(let iy=Math.floor(Math.min(c.y,y1)/CUE_CELL);iy<=Math.floor(Math.max(c.y,y1)/CUE_CELL);iy++){
    const key=ix+','+iy;if(!rec.cue.has(key))rec.cue.set(key,[ix*CUE_CELL,iy*CUE_CELL]);
   }
   for(const e of pending){if(rec.dealt.has(e)||!alive(e)||rec.fallback&&Math.hypot(e.x-rec.origin.x,e.y-rec.origin.y)>300/K)continue;const body=Math.max(0,e.r||0);
    const dx=e.x-Math.max(Math.min(c.x,x1),Math.min(Math.max(c.x,x1),e.x)),dy=e.y-Math.max(Math.min(c.y,y1),Math.min(Math.max(c.y,y1),e.y));
    if(dx*dx+dy*dy>body*body)continue;const give=budget(rec.pl,rec.m);rec.dealt.add(e);spend(rec,e,give);
   }
  }};
  window.Recipe530.drawFrame(ctx,rec.time,rec.cfg);
 }
 // 302's clamped segment projection, applied to each unchanged painted drill rectangle.
 // The inscribed ellipse is conservative: its sweep never widens the painted rectangle.
 function swept(rec,prev,priorPlan){
  const recipe=window.Recipe530,end=Math.min(rec.time,rec.plan.T);if(!(end>prev)){rec.drillRects=[];return;}
  const stops=rec.plan.legs.map(l=>l.t0+l.dur).filter(t=>t>prev&&t<end);stops.push(end);
  let before=rec.drillRects||[];
  for(const t of stops){
   const leg=rec.plan.legs.findIndex(l=>t<=l.t0+l.dur);
   const changed=[...rec.plan.legs[leg].a,...rec.plan.legs[leg].b].some((v,j)=>v!==priorPlan[leg][j]);
   // Reset only a changed traversed leg; future re-aims cannot cancel this leg's painted sweep.
   if(changed){before=recipe.drillRects(rec.plan,t);continue;}
   const after=recipe.drillRects(rec.plan,Math.max(0,t-1e-9)),pending=(G.EnemyMgr?.all?.()||[]).filter(e=>alive(e)&&!rec.dealt.has(e)&&(!rec.fallback||Math.hypot(e.x-rec.origin.x,e.y-rec.origin.y)<=300/K));
   const target=rec.locks[leg];
   // As in 302 strike, the locked target gets first claim on its existing allocation.
   if(pending.includes(target))pending.splice(pending.indexOf(target),1),pending.unshift(target);
   for(const e of pending){let hit=false;
    for(let j=0;j<Math.min(before.length,after.length);j++){
     const a=before[j],b=after[j],start=centre(rec,[a[0]+a[2]/2,a[1]+a[3]/2]),finish=centre(rec,[b[0]+b[2]/2,b[1]+b[3]/2]);
     const rx=Math.min(a[2],b[2])/(2*K)+Math.max(0,e.r||0),ry=Math.min(a[3],b[3])/(2*K)+Math.max(0,e.r||0);
     const dx=(finish.x-start.x)/rx,dy=(finish.y-start.y)/ry,px=(e.x-start.x)/rx,py=(e.y-start.y)/ry,l2=dx*dx+dy*dy;
     const u=l2?Math.max(0,Math.min(1,(px*dx+py*dy)/l2)):0;
     if(Math.hypot(px-dx*u,py-dy*u)<=1){hit=true;break;}
    }
    if(!hit)continue;rec.dealt.add(e);spend(rec,e,budget(rec.pl,rec.m));
    if(hidden()){const x=Math.floor(e.x/CUE_CELL)*CUE_CELL,y=Math.floor(e.y/CUE_CELL)*CUE_CELL;rec.cue.set(x+','+y,[x,y]);}
   }
   // Split at leg boundaries, so a skipped corner never becomes a diagonal shortcut.
   before=recipe.drillRects(rec.plan,t);
  }
  rec.drillRects=recipe.drillRects(rec.plan,rec.time);
 }
 function cast(pl,m,sig,ghost){if(G.MEGA_FLAGS?.[FLAG]!==true||ghost||!pl||pl.dead||!Number.isFinite(pl.x)||!Number.isFinite(pl.y))return false;
  // Same 300/K reach as sigAim, so an in-reach aim always yields a drill and never spends the cooldown on an empty cast.
  let targets=G.MegaLiveScene.targets(pl,12,300/K);const cfg={fr:[targets.map(t=>[(t.x-pl.x)*K,(t.y-pl.y)*K])],N:4,R};
  let plan=window.Recipe530.plan(cfg);
  if(!plan.legs.length&&sig?.fallback&&alive(sig.target)){
   // Fire the same drill toward the enemy, ending at the unchanged 300px boundary. Truncation keeps
   // diagonal points inside that boundary despite floating rounding. The live endpoint freezes on landing.
   const dx=sig.target.x-pl.x,dy=sig.target.y-pl.y,d=Math.hypot(dx,dy),point=[Math.trunc(300*dx/d),Math.trunc(300*dy/d)];
   targets=[{x:pl.x+point[0]/K,y:pl.y+point[1]/K,e:sig.target}];cfg.fr=[ [point] ];delete cfg._plan;plan=window.Recipe530.plan(cfg);
  }
  if(!plan.legs.length)return false;
  const rec={pl,m,targets,cfg,plan,drillRects:window.Recipe530.drillRects(plan,0),locks:plan.ids.map(id=>targets[id]?.e),fallback:!!sig?.fallback,origin:{x:pl.x,y:pl.y},time:0,dealt:new Set(),spill:0,cue:new Map(),cueTail:0,done:false};casts.push(rec);cues.push(rec);G.MegaSignatureFX?.cast(pl,m,{ghost:false,drill530:rec});return true;}
 function advance(rec,dt){const prev=rec.time,priorPlan=rec.plan.legs.map(l=>[...l.a,...l.b]);rec.time+=dt;const T=rec.time,tm=window.Recipe530.timing;
  rec.plan.legs.forEach((l,i)=>{
   // In-range casts retain the exact 92021feff target and landing-tick behavior.
   if(!rec.fallback){const target=rec.targets[rec.plan.ids[i]]?.e;if(T<l.t0+l.dur&&alive(target))l.b=[(target.x-rec.origin.x)*K,(target.y-rec.origin.y)*K];if(i)l.a=rec.plan.legs[i-1].b.slice();return;}
   if(i)l.a=rec.plan.legs[i-1].b.slice();
   if(prev>=l.t0+l.dur)return;
   let target=rec.locks[i];
   // As in 302's live beam endpoint, replace a dead/already-hit lock before landing, then freeze it.
   // Fallback may acquire an arriving enemy inside its original reach instead of chasing an empty edge.
   if(!alive(target)||rec.dealt.has(target)||rec.fallback&&Math.hypot(target.x-rec.origin.x,target.y-rec.origin.y)>300/K){
    const candidates=(G.EnemyMgr?.all?.()||[]).filter(e=>alive(e)&&!rec.dealt.has(e)&&Math.hypot(e.x-rec.origin.x,e.y-rec.origin.y)<=300/K);
    const x=rec.origin.x+l.a[0]/K,y=rec.origin.y+l.a[1]/K;
    const nearest=candidates.sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0];
    if(nearest)rec.locks[i]=target=nearest;
   }
   if(alive(target)){
    const dx=(target.x-rec.origin.x)*K,dy=(target.y-rec.origin.y)*K,d=Math.hypot(dx,dy);
    l.b=rec.fallback&&d>300?[Math.trunc(300*dx/d),Math.trunc(300*dy/d)]:[dx,dy];
   }
  });rec.plan.last=rec.plan.legs.at(-1).b;
  swept(rec,prev,priorPlan);
  contact(rec);rec.done=T>=tm.end;
 }
 function update(dt){if(!Number.isFinite(dt)||dt<=0)return;for(const rec of cues)if(rec.done)rec.cueTail+=dt;for(const rec of casts)if(!rec.pl.dead&&!rec.pl.visualDisposed)advance(rec,dt);casts=casts.filter(rec=>!rec.done&&!rec.pl.dead&&!rec.pl.visualDisposed);cues=cues.filter(rec=>!rec.pl.dead&&!rec.pl.visualDisposed&&(!rec.done||rec.cueTail<CUE_TAIL));}
 // The unconditional world-camera contact hook runs even when game.js skips all ordinary attack drawing.
 function draw(ctx){
  if(G.MEGA_FLAGS?.[FLAG]!==true||!hidden())return;
  const live=cues.filter(rec=>!rec.pl.dead&&!rec.pl.visualDisposed&&(!rec.done||rec.cueTail<CUE_TAIL));if(!live.length)return;
  // A visibility toggle between update and draw can expose the current zone without dealing another hit.
  for(const rec of live)if(!rec.done)contact(rec,true);
  ctx.save();try{ctx.globalAlpha=.55;ctx.fillStyle='#c8b08c';for(const rec of live)for(const [x,y]of rec.cue.values())ctx.fillRect(x,y,CUE_CELL,CUE_CELL);}finally{ctx.restore();}
 }
 const clear=owner=>{for(const rec of casts)if(!owner||rec.pl===owner)rec.done=true;casts=owner?casts.filter(rec=>rec.pl!==owner):[];cues=owner?cues.filter(rec=>rec.pl!==owner):[];};
 G.MegaGameplay?.register({id:ID,flag:FLAG,aim:sigAim,cast,update,clear});
 G.MegaGameplay.registerContactCue(ID,draw);
 return Object.freeze({cast,update,draw,clear,budget,get active(){return casts.length;}});
})();
