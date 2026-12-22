/* Mega 428: the actual hop simulation owns fixed enemy landings, sprite poses and normal damage.
 * Four drawn impacts share one3-second native-DPS budget per enemy; no native Tackle runs in parallel. */
G.MegaBounceGameplay428=(()=>{
 const ID='mega-signature-428',FLAG='mega428V1';let casts=[];
 const alive=e=>e&&!e.dead&&!e.remote&&Number.isFinite(e.x)&&Number.isFinite(e.y);
 const budget=(pl,m)=>m.dmg*pl.atk*3/Math.max(.05,m.cd*(pl.cdMul>0?pl.cdMul:1));
 function land(rec,h){const total=budget(rec.pl,rec.m),rx=(8+1.1*h.R)*.75,ry=rx*.62;
  // Include a touching enemy body as native collision does; the painted footprint is unchanged.
  for(const e of G.EnemyMgr?.all?.()||[]){if(!alive(e))continue;const body=Math.max(0,e.r||0);if(((e.x-h.gx)/(rx+body))**2+((e.y-h.gy)/(ry+body))**2>1)continue;
   const sent=rec.dealt.get(e)||0,give=Math.min(total/4,total-sent);if(!(give>1e-8))continue;rec.dealt.set(e,sent+give);
   G.Combat.packHit(rec.pl,e,give,rec.m,{bounce428:true,hop:h.t0});}}
 function cast(pl,m,sig,ghost){if(G.MEGA_FLAGS?.[FLAG]!==true||ghost||!pl||pl.dead||!Number.isFinite(pl.x)||!Number.isFinite(pl.y))return false;
  const rec={pl,m,sim:null,dealt:new Map()};rec.sim=G.MegaBounce428.create(pl,G.EnemyMgr?.all?.()||[],h=>land(rec,h),sig?.target);if(!rec.sim.hops.length)return false;
  casts.push(rec);G.MegaSignatureFX?.cast(pl,m,{ghost:false,bounce428:rec});return true;}
 function update(dt){if(!Number.isFinite(dt)||dt<=0)return;for(const rec of casts)if(!rec.pl.dead&&!rec.pl.visualDisposed)rec.sim.step(dt);casts=casts.filter(rec=>!rec.sim.done&&!rec.pl.dead&&!rec.pl.visualDisposed);}
 const clear=owner=>{for(const rec of casts)if(!owner||rec.pl===owner)rec.sim.done=true;casts=owner?casts.filter(rec=>rec.pl!==owner):[];};
 G.MegaGameplay?.register({id:ID,flag:FLAG,cast,update,clear});return Object.freeze({cast,update,clear,budget,get active(){return casts.length;}});
})();
