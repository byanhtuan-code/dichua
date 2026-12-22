// Isolated practice battle: native World/Enemy/Player/Combat, no persistence.
(() => {
  const cv=document.getElementById('demo'),ctx=cv.getContext('2d'),query=new URLSearchParams(location.search);
  // A Mega signature ID demos its base move: the same invariant G.MegaSignatures.list() enforces (baseMoveId === startMoveOf(dex)).
  const megaBase=raw=>{const m=/^mega-signature-(\d+)$/.exec(raw||'');return m?(G.MegaSignatures?.byId?.(raw)?.baseMoveId||G.startMoveOf?.(+m[1])):raw;};
  const id=megaBase(query.get('move')),def=G.Moves.BY_ID[id];if(!def)return;
  document.title=G.L('atlas.demoTitle',def.name);
  let p=null,m=null,elapsed=0,raf=0,last=0,stopped=false,frames=0,hits=0,spawnT=0,spawnIndex=0,effectPeak=0;
  // Install terminal cancellation before asset loading can yield or acquire an actor.
  function stop(){
    if(stopped)return;
    stopped=true;cancelAnimationFrame(raf);raf=0;
    G.EnemyMgr.clear();G.Projectiles.clear();G.Combat.clearFields();G.FX.clear();
    p?.disposeVisuals();
  }
  addEventListener('pagehide',stop);addEventListener('unload',stop);document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  async function start(){
    // Move art never blocks the demo: a failure is logged and the procedural effects are used.
    await G.Moves12Bridge.ready().catch(error=>console.error('[moves12 art]',error));
    if(stopped||document.hidden)return;
  const mon=G.DEX.find(m=>G.startMoveOf(m.dex)===id)||G.DEX.find(m=>G.Moves.poolFor(m).includes(id));
  p=new G.Player(mon);m=G.Moves.instance(id,query.get('evolved')==='1'?def.maxLvl:1);
  if(query.get('evolved')==='1')G.Moves.evolve(m);
  p.moves=[m];p.slots=[[m]];
  // Reward/service endpoints are inert; native terrain, collisions, AI, damage,
  // statuses, fainting and effects run in this frame's isolated G.
  G.Audio={sfx(){}};G.Settings={fx:1,get:k=>k==='dmgNumbers',attackAlpha:()=>1};
  G.Coop={active:false,isHost:false};G.Weather={mult:()=>1,speedFor:()=>1,vignette:0};
  G.Eggs={walk(){},drop(){}};G.Pickups={drop(){},dropXp(){}};
  G.Progress={kill(){},event(){}};G.Events={golden:false};G.Items={roll:()=>null};
  G.Judgment={noteDmg(){hits++;}};G.Rift={inArena:true};
  G.Spawner={damageFactor:()=>1,CAP:64,ahead:()=>false,say(){}};
  G.Interact={CHEST_TIME:3.5,trapEffect:()=>({})};
  // Context required by native enemies, not the actual scored game loop.
  G.Game={player:p,st:{get time(){return elapsed;}},everyone:()=>[p],levelXp:()=>0};
  G.World.reset(4187,'kanto');G.World.setBiome(G.Tiles.REGION_BIOMES.kanto,true);
  let origin={x:16,y:16},best=-1;
  for(let y=16;y<800;y+=64)for(let x=16;x<800;x+=64){
    if(!G.World.isFree(x,y,22))continue;
    let score=0;for(let a=0;a<8;a++)if(G.World.isFree(x+Math.cos(a*Math.PI/4)*100,y+Math.sin(a*Math.PI/4)*100,18))score++;
    if(score>best){best=score;origin={x,y};}if(best===8)break;
  }
  p.x=origin.x;p.y=origin.y;
  const enemyIds=[19,16,41,10,21,23];
  function spawn(){
    const dex=enemyIds[spawnIndex++%enemyIds.length];
    const radius=['melee','dash','aura','orbit','mine'].includes(m.kind)?Math.max(34,Math.min(100,m.radius||65)):140;
    for(let i=0;i<24;i++){
      const a=spawnIndex*.9+i*.6,x=p.x+Math.cos(a)*radius,y=p.y+Math.sin(a)*radius*.65;
      if(!G.World.isFree(x,y,12))continue;
      G.EnemyMgr.add(new G.Enemy({dex,hp:90,spd:32,dmg:4,xp:0,behavior:'chase'},x,y,{hp:1,spd:1,dmg:1}));return;
    }
  }
  G.Input={axis:()=>m.kind==='trail'?[Math.cos(elapsed*.6)*.6,Math.sin(elapsed*.6)*.4]:[0,0]};
  for(let i=0;i<6;i++)spawn();
  function step(dt){
    elapsed+=dt;spawnT-=dt;if(spawnT<=0){spawnT=.65;if(G.EnemyMgr.count<9)spawn();}
    if(Math.hypot(p.x-origin.x,p.y-origin.y)>180){p.x=origin.x;p.y=origin.y;}
    p.hp=p.maxHp;p.dead=false;
    G.Camera.x=p.x;G.Camera.y=p.y-12;
    G.Path.update(dt,[p]);G.World.update(dt,G.Camera);
    p.update(dt);G.EnemyMgr.update(dt,p);G.EnemyMgr.rebuildGrid();
    G.Combat.tick(dt,p,elapsed);effectPeak=Math.max(effectPeak,G.Projectiles.count+G.Combat.fieldCount);
    G.Projectiles.update(dt,p,G.EnemyMgr.all());
    G.Combat.resolve(dt,p,elapsed);G.Combat.updateFields(dt);G.FX.update(dt);
  }
  function draw(){
    const width=cv.clientWidth,height=cv.clientHeight;
    if(cv.width!==width||cv.height!==height){cv.width=width;cv.height=height;}
    const scale=Math.max(.5,Math.min(width/520,height/300));
    Object.assign(G.Camera,{w:width/scale,h:height/scale,scale,dpr:1,_sx:0,_sy:0});
    ctx.imageSmoothingEnabled=false;ctx.fillStyle='#263f29';ctx.fillRect(0,0,width,height);
    ctx.save();ctx.scale(scale,scale);G.Camera.apply(ctx);
    G.World.drawGround(ctx,G.Camera);G.World.drawLiquid(ctx,G.Camera,elapsed);G.Combat.drawGroundFields(ctx);
    const items=[{y:p.y,draw:()=>p.draw(ctx)},...G.EnemyMgr.drawables(G.Camera).map(e=>({y:e.y,draw:()=>e.draw(ctx)})),...G.World.visibleProps(G.Camera).map(prop=>({y:prop.y,draw:()=>G.World.drawProp(ctx,prop,elapsed)}))];
    items.sort((a,b)=>a.y-b.y).forEach(e=>e.draw());
    G.Projectiles.draw(ctx);G.Combat.drawAirFields(ctx);G.FX.draw(ctx);ctx.restore();
  }
  function loop(now){raf=0;if(stopped||document.hidden)return;const dt=Math.min((now-last)/1000||0,1/30);last=now;step(dt);draw();frames++;raf=requestAnimationFrame(loop);}
  G.AtlasDemo={get frames(){return frames;},get elapsed(){return elapsed;},get hits(){return hits;},get effectPeak(){return effectPeak;},get running(){return !!raf&&!stopped;},move:m,player:p};
  raf=requestAnimationFrame(loop);
  }
  start().catch(()=>{
    if(stopped)return;
    stop();document.body.textContent=G.L('moves12.artError');
  });
})();
