/* Mega 354: gameplay for the accepted five-claw recipe; .60 + .07*i seconds to each grab.
 * Up to five nearest live enemies within 220, one claw each (same accepted gallery configuration).
 * A claw tracks its target until the grab, then its pool and mark freeze in world space.
 * Each pool hits within its drawn ground ellipse (82.8*.65 x .62), never outside it.
 * Overlapping claws share one per-target cast budget: native DPS x1.10 over the fixed 3 seconds.
 * No vulnerability/bonus damage or foreign balance values: all damage uses Combat.packHit. */
G.MegaShadowClaw354 = (() => {
  const ID = 'mega-signature-354', FLAG = 'mega354V1', RX = 82.8 * 0.65, RY = RX * 0.62;
  let casts = [];
  const alive = e => e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const budget = (pl, m) => m.dmg * pl.atk * 3 / (m.cd * (pl.cdMul || 1));
  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !alive(sig?.target)) return false;
    const targets = (G.EnemyMgr?.all?.() || []).filter(e => alive(e) && Math.hypot(e.x-pl.x,e.y-pl.y)<=220)
      .sort((a,b)=>Math.hypot(a.x-pl.x,a.y-pl.y)-Math.hypot(b.x-pl.x,b.y-pl.y)).slice(0,5);
    if (!targets.length) return false;
    const rec = { pl, m, t: 0, damage: budget(pl,m), hits: new Set(), claws: targets.map((e,i)=>({
      target:e, p0:{x:e.x,y:e.y}, point:{x:e.x,y:e.y}, at:0.60+i*0.07, done:false })) };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl,m,{ghost:false,target:sig.target,play354:rec});
    return true;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const rec of casts) {
      rec.t += dt;
      if (rec.pl.dead) continue;
      for (const claw of rec.claws) {
        if (claw.done) continue;
        if (alive(claw.target)) { claw.point.x=claw.target.x; claw.point.y=claw.target.y; }
        if (rec.t + 1e-9 < claw.at) continue;
        claw.done=true;
        // Recipe354 ground pool is offset (-11,-14) from its grabbed target.
        const x=claw.point.x-11, y=claw.point.y-14;
        for (const e of G.EnemyMgr?.queryCircle?.(x,y,RX) || []) {
          if (!alive(e) || rec.hits.has(e) || Math.pow((e.x-x)/RX,2)+Math.pow((e.y-y)/RY,2)>1) continue;
          rec.hits.add(e); G.Combat.packHit(rec.pl,e,rec.damage,rec.m);
        }
      }
    }
    casts=casts.filter(c=>!c.pl.dead && c.t<3.5);
  }
  function clear(owner) { casts=owner?casts.filter(c=>c.pl!==owner):[]; }
  G.MegaGameplay?.register({id:ID,flag:FLAG,cast,update,clear});
  return Object.freeze({cast,update,clear,budget,get active(){return casts.length;}});
})();
