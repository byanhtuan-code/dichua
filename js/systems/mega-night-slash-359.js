/* Mega 359: accepted Recipe359 seven-crescent fan, nearest-enemy aim, centre-out launch pairs.
 * CH .22, GAP .03, FLY .34, flight R172.5; path matches the recipe's eased ground points.
 * A swept front hits once per crescent, width26 (the drawn crescent half-height), no invisible fan-wide hit.
 * Per-enemy budget is native DPS x1.10 over 3s, split over lanes crossing that enemy's position;
 * a cast cap prevents extra overlapping or re-entered lanes from multiplying that budget.
 * Flight origin and cut marks are world points. No native Bite cast runs in parallel. */
G.MegaNightSlash359 = (() => {
  const ID='mega-signature-359', FLAG='mega359V1', N=7, R=172.5, HALF=26, FLY=0.34;
  let casts=[];
  const alive=e=>e&&!e.dead&&!e.remote&&Number.isFinite(e.x)&&Number.isFinite(e.y);
  const budget=(pl,m)=>m.dmg*pl.atk*3/(m.cd*(pl.cdMul||1));
  const distance=t=>{const u=Math.max(0,Math.min(1,t/FLY));return R*(0.55*u+0.45*(1-(1-u)*(1-u)));};
  function geometry(rec,lane,e) {
    const x=e.x-rec.x-lane.sx, y=e.y-rec.y-lane.sy;
    return {along:x*lane.cos+y*lane.sin,across:-x*lane.sin+y*lane.cos};
  }
  const crossings=(rec,e)=>Math.max(1,rec.lanes.filter(l=>{const q=geometry(rec,l,e);return q.along>=0&&q.along<=R&&Math.abs(q.across)<=HALF;}).length);
  function cast(pl,m,sig,ghost) {
    if(ghost||!pl||pl.dead||!alive(sig?.target))return false;
    const a0=Math.atan2(sig.target.y-pl.y,sig.target.x-pl.x),r0=(pl.r||12)+6;
    const order=Array.from({length:N},(_,i)=>i).sort((a,b)=>Math.abs(a-3)-Math.abs(b-3)||a-b),delay=[];
    order.forEach((i,rank)=>delay[i]=0.22+Math.floor(rank/2)*0.03);
    const rec={pl,m,x:pl.x,y:pl.y,t:0,a0,damage:budget(pl,m),spent:new Map(),shares:new Map(),cuts:[],lanes:[]};
    for(let i=0;i<N;i++){const a=a0+(i-3)*0.18,cos=Math.cos(a),sin=Math.sin(a);rec.lanes.push({a,cos,sin,sx:cos*r0,sy:sin*r0*0.62,at:delay[i],hits:new Set()});}
    for(const e of G.EnemyMgr?.all?.()||[])if(alive(e))rec.shares.set(e,crossings(rec,e));
    casts.push(rec);G.MegaSignatureFX?.cast(pl,m,{ghost:false,target:sig.target,play359:rec});return true;
  }
  function update(dt) {
    if(!Number.isFinite(dt)||dt<=0)return;
    for(const rec of casts){const prev=rec.t;rec.t+=dt;if(rec.pl.dead)continue;
      for(const lane of rec.lanes){if(rec.t<lane.at||prev>lane.at+FLY)continue;
        const lo=distance(prev-lane.at),hi=distance(rec.t-lane.at);
        for(const e of G.EnemyMgr?.all?.()||[]){
          if(!alive(e)||lane.hits.has(e))continue;
          const q=geometry(rec,lane,e);if(q.along<lo||q.along>hi||Math.abs(q.across)>HALF)continue;
          lane.hits.add(e);if(!rec.shares.has(e))rec.shares.set(e,crossings(rec,e));
          const spent=rec.spent.get(e)||0,damage=Math.min(rec.damage-spent,rec.damage/rec.shares.get(e));
          if(damage<=0)continue;rec.spent.set(e,spent+damage);
          G.Combat.packHit(rec.pl,e,damage,rec.m);
          rec.cuts.push({t:rec.t,x:e.x,y:e.y,ad:lane.a,crit:false});
        }
      }
    }
    casts=casts.filter(c=>!c.pl.dead&&c.t<1);
  }
  function clear(owner){casts=owner?casts.filter(c=>c.pl!==owner):[];}
  G.MegaGameplay?.register({id:ID,flag:FLAG,cast,update,clear});
  return Object.freeze({cast,update,clear,budget,distance,get active(){return casts.length;}});
})();
