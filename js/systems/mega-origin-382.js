/* Mega382: existing water-bolt recipe, up to eight nearest live targets. Charge .38, stagger .05,
 * impact .26 after each bolt's warning. Track until impact, then freeze its world landing.
 * Drawn impact disc radius44*.85 / recipe scale3.2, ellipse squash.62. Budget: native DPS x1.10 over3s.
 * Overlapping splashes share one enemy cast budget; no parallel native Water Gun projectile. */
G.MegaOrigin382=(()=>{
 const ID='mega-signature-382',K=3.2,R=44*.85/K;let casts=[];
 const live=e=>e&&!e.dead&&!e.remote&&Number.isFinite(e.x)&&Number.isFinite(e.y);
 const cfg=r=>({R:44,bodyH:24,pr:14,bolts:r.bolts.map((b,i)=>({i,x:(b.point.x-r.x)*K,y:(b.point.y-r.y-4)*K,rep:false}))});
 function cast(pl,m,sig,ghost){
  if(ghost||!pl||pl.dead||!live(sig?.target))return false;
  const targets=(G.EnemyMgr?.all?.()||[]).filter(e=>live(e)&&Math.hypot(e.x-pl.x,e.y-pl.y)<=260).sort((a,b)=>Math.hypot(a.x-pl.x,a.y-pl.y)-Math.hypot(b.x-pl.x,b.y-pl.y)).slice(0,8);
  if(!targets.length)return false;
  const r={pl,m,x:pl.x,y:pl.y,t:0,over:false,damage:m.dmg*pl.atk*3/Math.max(.05,m.cd*pl.cdMul),hits:new Set(),bolts:targets.map((e,i)=>({target:e,point:{x:e.x,y:e.y},at:.64+i*.05,done:false}))};
  casts.push(r);G.MegaSignatureFX?.cast(pl,m,{ghost:false,target:sig.target,groundRecord:r});return true;
 }
 function update(dt){if(!Number.isFinite(dt)||dt<=0)return;for(const r of casts){r.t+=dt;if(r.pl.dead||r.pl.visualDisposed){r.over=true;continue;}
  for(const b of r.bolts){if(b.done)continue;if(live(b.target)){b.point.x=b.target.x;b.point.y=b.target.y;}if(r.t+1e-9<b.at)continue;b.done=true;
   for(const e of G.EnemyMgr?.queryCircle?.(b.point.x,b.point.y,R)||[]){if(!live(e)||r.hits.has(e)||Math.hypot((e.x-b.point.x)/R,(e.y-b.point.y)/(R*.62))>1)continue;
    r.hits.add(e);G.Combat.packHit(r.pl,e,r.damage,r.m);}
  }if(r.t>=1.8)r.over=true;
 }casts=casts.filter(r=>!r.over);}
 function clear(owner){for(const r of casts)if(!owner||r.pl===owner)r.over=true;casts=owner?casts.filter(r=>r.pl!==owner):[];}
 G.MegaGameplay?.register({id:ID,flag:'mega382V1',cast,update,clear});
 return Object.freeze({cast,update,clear,cfg,get active(){return casts.length;}});
})();
