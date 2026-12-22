/* Mega 302: seven real beams, each chained through at most two distinct living enemies.
 * The renderer and gameplay share GemLive state; strike callbacks alone apply damage.
 * Each beam contributes one seventh of the3s native-DPS budget per enemy, capped per cast. */
G.MegaGemGameplay302=(()=>{
 const ID='mega-signature-302',FLAG='mega302V1',N=7;let casts=[];
 const alive=e=>e&&!e.dead&&!e.remote&&Number.isFinite(e.x)&&Number.isFinite(e.y);
 const budget=(pl,m)=>m.dmg*pl.atk*3/Math.max(.05,m.cd*(pl.cdMul>0?pl.cdMul:1));
 function strike(rec,hit){const total=budget(rec.pl,rec.m);for(const e of new Set([hit.target,...hit.passed])){if(!alive(e))continue;const sent=rec.dealt.get(e)||0,give=Math.min(total/N,total-sent);if(!(give>1e-8))continue;rec.dealt.set(e,sent+give);
  G.Combat.packHit(rec.pl,e,give,rec.m,{gem302:true,beam:hit.beam,hop:hit.hop});}}
 function cast(pl,m,sig,ghost){if(G.MEGA_FLAGS?.[FLAG]!==true||ghost||!pl||pl.dead||!Number.isFinite(pl.x)||!Number.isFinite(pl.y))return false;
  const targets=(G.EnemyMgr?.all?.()||[]).filter(e=>alive(e)&&Math.hypot(e.x-pl.x,e.y-pl.y)<=window.GemLive.GM.TG_R).sort((a,b)=>Math.hypot(a.x-pl.x,a.y-pl.y)-Math.hypot(b.x-pl.x,b.y-pl.y)).slice(0,N);if(!targets.length)return false;
  const rec={pl,m,sim:null,dealt:new Map()};rec.sim=window.GemLive.create({origin:()=>({x:pl.x,y:pl.y-(G.LIFT??0)}),ground:e=>({x:e.x,y:e.y-(G.LIFT??0)}),enemies:()=>G.EnemyMgr?.all?.()||[],onHit:h=>strike(rec,h)},N,targets);
  casts.push(rec);G.MegaSignatureFX?.cast(pl,m,{ghost:false,gem302:rec});return true;}
 function update(dt){if(!Number.isFinite(dt)||dt<=0)return;for(const rec of casts){if(rec.pl.dead||rec.pl.visualDisposed)continue;let left=dt;while(left>1e-9&&!rec.sim.done){const step=Math.min(.05,left);rec.sim.step(step);left-=step;}}casts=casts.filter(rec=>!rec.sim.done&&!rec.pl.dead&&!rec.pl.visualDisposed);}
 const clear=owner=>{for(const rec of casts)if(!owner||rec.pl===owner)rec.sim.done=true;casts=owner?casts.filter(rec=>rec.pl!==owner):[];};
 G.MegaGameplay?.register({id:ID,flag:FLAG,cast,update,clear});return Object.freeze({cast,update,clear,budget,get active(){return casts.length;}});
})();
