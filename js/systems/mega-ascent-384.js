/* Mega384: accepted recipe config, impact at T_IMP-.05 (.81s), dome plus three shockwaves.
 * Recipe units are world units (K=1, gallery scale). Track locked cluster endpoints until their strikes, then freeze the settled landing.
 * Each first drawn contact pays its own unchanged native-DPSx1.10 budget plus the overkill carried from earlier kills in
 * the same cast, settled from the packHit effective return as in Mega 94 and Mega 383. The cast total stays at or below
 * the sum of the rounded resolved contact budgets. Dome and shockwaves share one hit set; no enemy is credited twice.
 * Normal Combat.packHit supplies types, crit, statistics and numbers. Add carry only at its synchronous hurt boundary,
 * restoring the original method before hurt effects run. Fractional shields retain the parent's post-shield HP rounding;
 * no parallel native Dragon Rage. */
G.MegaAscent384=(()=>{
 // The recipe is in world units and the gallery draws it 1:1, so K=1: drawing and contact share the demo scale.
 const ID='mega-signature-384',K=1,STEP=1/60;let casts=[];
 const live=e=>e&&!e.dead&&!e.remote&&Number.isFinite(e.x)&&Number.isFinite(e.y)&&G.Moves12Combat?.control(e)?.kind!=='charm';
 // Preserve SIG_AIM384's densest-cluster selection, excluding the same charmed allies Combat.hit rejects.
 function aim(pl,enemies){const targets=(enemies||[]).filter(e=>live(e)&&Math.hypot(e.x-pl.x,e.y-pl.y)<=260);
  if(!targets.length)return null;let target=targets[0],best=-1,x,y;
  for(const e of targets){const near=targets.filter(q=>Math.hypot(q.x-e.x,q.y-e.y)<=90);
   if(near.length>best||(near.length===best&&Math.hypot(e.x-pl.x,e.y-pl.y)<Math.hypot(target.x-pl.x,target.y-pl.y))){
    best=near.length;target=e;x=near.reduce((s,q)=>s+q.x,0)/near.length;y=near.reduce((s,q)=>s+q.y,0)/near.length;}}
  return {angle:Math.atan2(y-pl.y,x-pl.x),target,x,y};
 }
 const cfg=r=>({tx:(r.point.x-r.x)*K,ty:(r.point.y-r.y)*K,R:132,side:1,comet:false,noDim:true,fillK:.35,flashK:.65,beamW:.86,beamA:2,beamHold:true,coreK:0,dome:115,domeDy:-16,impAdv:.05,domeHold:.01667,domeEnd:.1});
 // One origin for contact and drawing: the scene translates by the rounded caster point, so the landing
 // center in world space is that rounded origin plus the recipe offset. Contact must test exactly this point.
 const origin=r=>({x:Math.round(r.x),y:Math.round(r.y)});
 const center=r=>{const o=origin(r);return {x:o.x+(r.point.x-r.x),y:o.y+(r.point.y-r.y)};};
 const liveEnd=r=>Math.max(r.impact+.1,...r.waves.map(w=>w.at+w.life));
 const radius=(wave,t)=>{const u=Math.max(0,Math.min(1,(t-wave.at)/wave.life));return (wave.start+(wave.end-wave.start)*(1-Math.pow(1-u,3)))/K;};
 // Bound the actual shared draw/contact center, including rounded scene-origin offsets.
 function clampPoint(r,x,y){const o=origin(r);let px=o.x+x-r.x,py=o.y+y-r.y;
  // Project onto cast reach first; projection toward the admitted cluster anchor then stays inside that convex disc.
  for(const [cx,cy,limit] of [[r.x,r.y-4,260],[r.lock.x,r.lock.y,90]]){const dx=px-cx,dy=py-cy,d=Math.hypot(dx,dy);if(d>limit){px=cx+dx*limit/d;py=cy+dy*limit/d;}}
  return {x:px-o.x+r.x,y:py-o.y+r.y};
 }
 function cast(pl,m,sig,ghost){if(ghost||!pl||pl.dead||!live(sig?.target))return false;
  // Lock the existing SIG_AIM384 cluster (260 reach / 90 cluster), then read its live endpoints until their strikes.
  const targets=(G.EnemyMgr?.all?.()||[]).filter(e=>live(e)&&Math.hypot(e.x-pl.x,e.y-pl.y)<=260&&Math.hypot(e.x-sig.target.x,e.y-sig.target.y)<=90);
  const impact=window.Recipe384.T_IMP-.05,r={pl,m,target:sig.target,targets,lock:{x:sig.target.x,y:sig.target.y},x:pl.x,y:pl.y+4,t:0,age:0,over:false,landed:false,point:{x:sig.target.x,y:sig.target.y},impact,damage:m.dmg*pl.atk*3/Math.max(.05,m.cd*pl.cdMul),hits:new Set(),marks:[],waves:[],spill:0};
  r.waves=[{at:impact,life:.45,start:10,end:10+1.15*132},{at:impact+.09,life:.5,start:12,end:12+1.3*132},{at:impact+.18,life:.5,start:12,end:12+1.3*132}];
  r.point=clampPoint(r,r.point.x,r.point.y);
  casts.push(r);G.MegaSignatureFX?.cast(pl,m,{ghost:false,target:sig.target,groundRecord:r});return true;
 }
 function hit(r,e){
  if(r.hits.has(e))return;r.hits.add(e);r.marks.push({x:e.x,y:e.y,t:r.t});
  const hurt=e.hurt,descriptor=Object.getOwnPropertyDescriptor(e,'hurt');
  const restore=()=>{if(descriptor)Object.defineProperty(e,'hurt',descriptor);else delete e.hurt;};
  let pay;
  function hurtWithSpill(resolvedBase,color,dx,dy,knock,label){
   restore();
   const base=Math.max(1,Math.round(resolvedBase));
   const absorbed=Math.min(base,Math.max(0,e.shield||0));
   const baseHp=absorbed<base?Math.max(1,Math.round(base-absorbed)):0;
   pay=absorbed+baseHp+r.spill;
   if(!r.spill&&absorbed+baseHp!==base&&e.hp>baseHp)return hurt.call(this,resolvedBase,color,dx,dy,knock,label);
   return hurt.call(this,Math.ceil(pay),color,dx,dy,knock,label,pay);
  }
  e.hurt=hurtWithSpill;
  try {
   const {effective,killed}=G.Combat.packHit(r.pl,e,r.damage,r.m,{damageLimit:Infinity});
   if(pay!==undefined)r.spill=killed?Math.max(0,pay-effective):0;
  } finally {if(e.hurt===hurtWithSpill)restore();}
 }
 function tick(r,prev){
  // Like 302's strike endpoints, aim at a live unstruck enemy rather than empty space between locks.
  // Reacquire within the original admission discs; after the dome's strikes the ground waves stay settled.
  if(r.t<r.impact+.1){
   const eligible=e=>live(e)&&!r.hits.has(e)&&Math.hypot(e.x-r.x,e.y-(r.y-4))<=260&&Math.hypot(e.x-r.lock.x,e.y-r.lock.y)<=90;
   let targets=r.targets.filter(eligible);
   if(!targets.length&&!r.landed)targets=(G.EnemyMgr?.all?.()||[]).filter(eligible);
   let target=null,nearest=Infinity;
   for(const e of targets){const d=Math.hypot(e.x-r.x,e.y-(r.y-4));if(d<nearest){target=e;nearest=d;}}
   if(target){const p=clampPoint(r,target.x,target.y);r.point.x=p.x;r.point.y=p.y;}
  }
  if(!r.landed&&r.t+1e-9>=r.impact)r.landed=true;
  if(!r.landed)return;
  // The accepted dome is visibly present for .1s; contacts in that window share the same hit set as the rings.
  if(r.t<r.impact+.1){const c=center(r),x=c.x,y=c.y-16/K,rx=115/K,ry=rx*.66;
   for(const e of G.EnemyMgr?.queryCircle?.(x,y,rx)||[])if(live(e)&&Math.hypot((e.x-x)/rx,(e.y-y)/ry)<=1)hit(r,e);
  }
  const c=center(r);for(const w of r.waves){if(r.t+1e-9<w.at||r.t>=w.at+w.life)continue;const lo=prev<=w.at?0:radius(w,prev),hi=radius(w,r.t);
   for(const e of G.EnemyMgr?.queryCircle?.(c.x,c.y,hi)||[]){if(!live(e)||r.hits.has(e))continue;const d=Math.hypot(e.x-c.x,(e.y-c.y)/.62);if(d<lo||d>hi)continue;hit(r,e);}
  }
 }
 function update(dt){if(!Number.isFinite(dt)||dt<=0)return;for(const r of casts){if(r.pl.dead||r.pl.visualDisposed){r.over=true;continue;}r.age+=dt;while(r.t+STEP<=Math.min(r.age,2.4)+1e-9){const prev=r.t;r.t+=STEP;tick(r,prev);}if(r.age>=2.4)r.over=true;}casts=casts.filter(r=>!r.over);}
 // Minimum still contact cue through the shared MegaGameplay contact-cue hook, which game.js runs every frame even
 // under hideAttacks (as Mega 530); it stays out of the ordinary registry draw so a visible recipe never gets a double cue. Drawn whenever contact is live and the recipe is hidden for any reason, so damage
 // never lands unseen; the cue keeps its own floor alpha because zero attack alpha also hides the recipe.
 const recipeHidden=()=>{const S=G.Settings;return !!S?.get?.('hideAttacks')||!!S?.get?.('calm')||!!S?.get?.('reduceMotion')||!((S?.attackAlpha?.(true)??1)>0);};
 const cueRadius=(12+1.3*132)/K,MARK_TAIL=.12;
 function contactCue(ctx){if(G.MEGA_FLAGS?.mega384V1!==true||!recipeHidden())return;// Each damaging hit keeps a stamped mark for MARK_TAIL after it lands, so a coarse update step that ends the
  // live window before the next render still shows the last contact (as Mega 530).
  for(const r of casts){r.marks=r.marks.filter(k=>r.t-k.t<MARK_TAIL);for(const k of r.marks){ctx.save();try{ctx.globalAlpha=.6;ctx.strokeStyle='#ffd27a';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(k.x,k.y,6,4,0,0,Math.PI*2);ctx.stroke();}finally{ctx.restore();}}
  if(!r.landed||r.t>=liveEnd(r))continue;const c=center(r);
  ctx.save();try{ctx.globalAlpha=.6;ctx.strokeStyle='#ffd27a';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(c.x,c.y,cueRadius,cueRadius*.62,0,0,Math.PI*2);ctx.stroke();}finally{ctx.restore();}}}
 function clear(owner){for(const r of casts)if(!owner||r.pl===owner)r.over=true;casts=owner?casts.filter(r=>r.pl!==owner):[];}
 G.MegaGameplay?.register({id:ID,flag:'mega384V1',aim,cast,update,clear});G.MegaGameplay?.registerContactCue?.(ID,contactCue);return Object.freeze({K,cast,update,clear,cfg,origin,center,liveEnd,cueRadius,get active(){return casts.length;}});
})();
