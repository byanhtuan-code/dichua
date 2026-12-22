/* Real shared-engine adapter. Transient pack state never enters player saves or rewards. */
G.Moves12Bridge = (() => {
  const contexts = new WeakMap();let scope = null,dirty=false;
  function withHit(meta, fn) { const old=scope;scope=meta;try{return fn();}finally{scope=old;} }
  function enemyHurt(enemy, effective) { G.Moves12Combat.onEnemyDamage(enemy,effective,scope||{}); }
  function canStand(entity,x,y) {
    return Number.isFinite(x)&&Number.isFinite(y)&&G.World.isFree(x,y,entity.r||8);
  }
  function constrain(enemy,x,y) {
    if(enemy.dead||enemy.remote)return;
    const next=G.Moves12Combat.enemyMovement(enemy,x,y,enemy.x,enemy.y);
    enemy.x=next.x;enemy.y=next.y;
  }
  function context(owner) {
    let c=contexts.get(owner);if(c)return c;
    c={
      query:(x,y,r)=>(dirty?G.EnemyMgr.all().filter(e=>!e.dead&&(e.x-x)**2+(e.y-y)**2<=(r+e.r)**2):G.EnemyMgr.queryCircle(x,y,r)).filter(e=>!e.remote),
      damage:(player,enemy,amount,move,meta)=>G.Combat.packHit(player,enemy,amount,move,meta),
      canStand,
      move(entity,x,y,{phase}={}) {
        if(!canStand(entity,x,y))return false;
        if(entity!==owner){const next=G.Moves12Combat.enemyMovement(entity,entity.x,entity.y,x,y);if(next.blocked)return false;x=next.x;y=next.y;}
        entity.x=x;entity.y=y;G.World.collide(entity);if(entity!==owner)dirty=true;return true;
      },
      status(enemy,kind,value,duration) {
        if(kind==='consumePoison'){enemy.poison=0;enemy.poisonT=0;enemy.poisonTick=0;}
        else if(kind==='poison')enemy.applyPoison(value);
        else if(kind==='slow')enemy.applySlow(value,duration);
      },
      xp:(player,x,y,amount)=>{if(!player.dead&&!owner.remote)G.Pickups.dropXp(x,y,amount);},
      ghost:()=>!!owner.remote||G.Combat.ghosting,
      art:G.Moves12Art,
      get reducedEffects(){return G.Settings.fx<1;},
      get effectClock(){return G.Game?.st?.time||0;},effectScale:2
    };contexts.set(owner,c);return c;
  }
  function ready(){return G.Moves12Art.ready().then(()=>G.Moves12Art.register((name,def)=>{G.VFX.SHAPES[name]=def;}));}
  const ghostShapes={detonate:'venoshock-burst',counter:'metal-burst-shards',wall:'avalanche-block',blink:'phantom-force-rift',zone:'tailwind-gust',link:'electroweb-node',execute:'knock-off-claw',swarm:'attack-order-bug',snowball:'rollout-boulder',throw:'circle-throw-trail',charm:'charm-heart',scale:'scale-shot-scale'};
  function cast(owner,move){
    if(owner.remote||G.Combat.ghosting){G.FX.sp('fx-'+ghostShapes[move.kind]+'.png',move.type,owner.x,owner.y-G.LIFT,{life:.5,scale:2});return true;}
    return G.Moves12Combat.cast(owner,move,context(owner));
  }
  function update(dt){if(dt<=0)return;const p=G.Game?.player;if(p)G.Moves12Combat.update(dt,p,G.Game.st.time,context(p));if(dirty){G.EnemyMgr.rebuildGrid();dirty=false;}}
  function draw(ctx,air){
    const p=G.Game?.player;if(!p)return;const c=context(p);ctx.save();
    if(G.Settings.get('ownAttackOpacity')!=='inherit')ctx.globalAlpha*=G.Settings.attackAlpha(true);
    if(G.Weather.vignette>0){ctx.beginPath();ctx.arc(p.x,p.y,160,0,Math.PI*2);ctx.clip();}
    if(air)G.Moves12Combat.drawAir(ctx,c);else G.Moves12Combat.drawGround(ctx,c);ctx.restore();
  }
  function clear(owner){G.Moves12Combat.clear(owner);if(owner)contexts.delete(owner);dirty=false;}
  return {withHit,enemyHurt,context,constrain,ready,cast,update,draw,clear};
})();
