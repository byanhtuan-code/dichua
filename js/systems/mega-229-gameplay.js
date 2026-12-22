/* Mega 229 gameplay: the real enemy-ground recipe owns eruption times and points.
 * Every visible ground eruption hits through Combat.packHit, even with effects hidden.
 * One cast carries 3 seconds of native DPS x the resolver's existing 1.10; eighteen
 * eruptions share that budget per enemy, capped per cast when several targets overlap.
 * Flag OFF retains the old renderer/native combat. Source flag stays OFF for release sealing. */
G.MegaEruptionGameplay229=(()=>{
  const ID='mega-signature-229',FLAG='mega229V1',PULSES=18,RX=14,RY=7;
  const alive=e=>e&&!e.dead&&!e.remote&&Number.isFinite(e.x)&&Number.isFinite(e.y);
  const budget=(pl,m)=>m.dmg*pl.atk*3/Math.max(.05,m.cd*(pl.cdMul>0?pl.cdMul:1));
  let casts=[];
  function strike(rec,point){
    const total=budget(rec.pl,rec.m),y=point.y+(G.LIFT??0);
    for(const e of G.EnemyMgr?.all?.()||[]){
      if(!alive(e)||((e.x-point.x)/RX)**2+((e.y-y)/RY)**2>1)continue;
      const sent=rec.dealt.get(e)||0,give=Math.min(total/PULSES,total-sent);
      if(!(give>1e-8))continue;rec.dealt.set(e,sent+give);
      G.Combat.packHit(rec.pl,e,give,rec.m,{eruption229:true,frame:point.born});
    }
  }
  function cast(pl,m,sig,ghost){
    if(G.MEGA_FLAGS?.[FLAG]!==true||ghost||!pl||pl.dead||!Number.isFinite(pl.x)||!Number.isFinite(pl.y))return false;
    const rec={pl,m,dealt:new Map(),sim:null};
    rec.sim=G.MegaEruption229.create(pl,G.EnemyMgr?.all?.()||[],point=>strike(rec,point),sig?.target);
    if(!rec.sim.targets.length)return false;
    casts.push(rec);G.MegaSignatureFX?.cast(pl,m,{ghost:false,eruption229:rec});return true;
  }
  function update(dt){if(!Number.isFinite(dt)||dt<=0)return;for(const rec of casts)if(!rec.pl.dead&&!rec.pl.visualDisposed)rec.sim.step(dt);casts=casts.filter(rec=>!rec.sim.done&&!rec.pl.dead&&!rec.pl.visualDisposed);}
  const clear=owner=>{for(const rec of casts)if(!owner||rec.pl===owner)rec.sim.done=true;casts=owner?casts.filter(rec=>rec.pl!==owner):[];};
  G.MegaGameplay?.register({id:ID,flag:FLAG,cast,update,clear});
  return Object.freeze({cast,update,clear,budget,get active(){return casts.length;}});
})();
