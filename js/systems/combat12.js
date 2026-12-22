/* Original mechanics pack. Shared engine actions are exclusively delegated through interface v1. */
G.Moves12Combat = (() => {
  const kinds=new Set(['detonate','counter','wall','blink','zone','link','execute','swarm','snowball','throw','charm','scale']);
  const sessions=new Map();let wall=null,network=null;
  const required=['query','damage','move','canStand','status','xp','ghost'];
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),alive=e=>e&&!e.dead&&e.hp>0;
  function session(owner,context){let s=sessions.get(owner);if(!s){for(const key of required)if(typeof context[key]!=='function')throw TypeError('moves12 context.'+key+' required');s={owner,c:context,time:0,effects:[],bugs:[],stones:[],scales:[],charms:[],throws:[],armor:[],counter:null,blink:null,zone:null,visuals:[],visualSerial:0};sessions.set(owner,s);}else if(s.c!==context)throw Error('moves12 context changed without clear');return s;}
  const targets=(s,x,y,r)=>s.c.query(x,y,r).filter(e=>alive(e)&&!control(e));
  function visual(s,file,x,y,type,angle=0,layer='air',duration=.5){s.visualSerial++;if(s.c.reducedEffects&&s.visualSerial%2===0)return;if(s.visuals.length>=128)s.visuals.shift();s.visuals.push({file,x,y,type,angle,layer,until:s.time+duration});}
  function hit(s,e,amount,m,source='primary',effective=false){if(!alive(e)||s.owner.dead||s.c.ghost(s.owner))return {effective:0,killed:false};return s.c.damage(s.owner,e,Math.max(0,amount),m,{source,noLink:source!=='primary',effective});}
  function area(s,x,y,r,amount,m){for(const e of targets(s,x,y,r))hit(s,e,amount,m);}
  function aim(owner){const a=Number.isFinite(owner.aim)?owner.aim:0;return {x:Math.cos(a),y:Math.sin(a),a};}
  function dense(s,r){const list=targets(s,s.owner.x,s.owner.y,r);return list.reduce((best,e)=>{const n=list.filter(o=>dist(o,e)<=90).length;return !best||n>best.n?{e,n}:best;},null)?.e||null;}
  function cast(owner,m,c){if(!kinds.has(m.kind))return false;if(owner.dead)return true;const s=session(owner,c),a=aim(owner),d=m.dmg*(owner.atk||1);if(c.ghost(owner)){visual(s,fxFor(m.kind),owner.x,owner.y,m.type,a.a);return true;}
    switch(m.kind){
      case 'detonate': {
        const poisoned=targets(s,owner.x,owner.y,m.radius).filter(e=>e.poison>0),snapshot=poisoned.map(e=>({e,ticks:(e.poisonT>0&&Math.max(0,e.poisonTick||0)<=e.poisonT?Math.floor((e.poisonT-Math.max(0,e.poisonTick||0)+1e-9)/.6)+1:0)}));
        for(const {e} of snapshot)c.status(e,'consumePoison',0,0,owner);
        if(!snapshot.length)area(s,owner.x,owner.y,m.fallbackRadius,d*m.fallbackK,m);
        for(const {e,ticks} of snapshot){hit(s,e,d*(1+.5*ticks),m);visual(s,'fx-venoshock-burst.png',e.x,e.y,m.type);}
        if(m.spread)for(const {e} of snapshot)for(const other of targets(s,e.x,e.y,m.spreadRadius))if(other!==e)c.status(other,'poison',1,4,owner);
        visual(s,'fx-venoshock-burst.png',owner.x,owner.y,m.type);break;
      }
      case 'counter': if(!s.counter)s.counter={m:{...m},until:s.time+m.duration,damage:0};break;
      case 'wall': {
        const blocks=Array.from({length:m.count},(_,i)=>{const angle=a.a-m.arc/2+m.arc*i/(m.count-1);return {x:owner.x+Math.cos(angle)*m.radius,y:owner.y+Math.sin(angle)*m.radius,hits:0,touches:new Set(),broken:false};}).filter(b=>c.canStand({r:m.blockRadius},b.x,b.y));
        wall={s,m:{...m},until:s.time+m.duration,blocks,bossAt:new Map()};break;
      }
      case 'blink': {
        if(s.blink)break;const target=dense(s,m.radius),origin={x:owner.x,y:owner.y};let destination=origin;
        if(target){const angle=Math.atan2(target.y-owner.y,target.x-owner.x),x=target.x+Math.cos(angle)*55,y=target.y+Math.sin(angle)*55;
          for(let k=1;k>=0;k-=.125){const tx=origin.x+(x-origin.x)*k,ty=origin.y+(y-origin.y)*k;if(Math.hypot(tx-origin.x,ty-origin.y)<=m.radius&&c.canStand(owner,tx,ty)){destination={x:tx,y:ty};break;}}}
        s.blink={until:s.time+m.duration,destination,m:{...m}};if(m.entryHit)area(s,owner.x,owner.y,m.hitRadius,d,m);visual(s,'fx-phantom-force-rift.png',owner.x,owner.y,m.type);break;
      }
      case 'zone':s.zone={m:{...m},x:owner.x,y:owner.y,a,until:s.time+m.duration,next:s.time+m.tick};break;
      case 'link': {const nodes=targets(s,owner.x,owner.y,m.radius).slice(0,Math.min(10,m.count));network={s,m:{...m},nodes,until:s.time+m.duration};for(const e of nodes)hit(s,e,d,m,'link');break;}
      case 'execute': {
        let center=owner;const seen=new Set();for(let i=0;i<m.count;i++){
          const list=targets(s,center.x,center.y,m.radius).filter(e=>!seen.has(e)).sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp),e=list[0];if(!e)break;seen.add(e);
          const mult=e.hp/e.maxHp<m.threshold?(e.boss||e.mega?m.bossK:m.executeK):1,result=hit(s,e,d*mult,m);visual(s,'fx-knock-off-claw.png',e.x,e.y,m.type,a.a);
          if(!result.killed)break;if(m.extraXp)c.xp(owner,e.x,e.y,1,m);center=e;
        }break;
      }
      case 'swarm': {let count=0;for(const state of sessions.values())count+=state.bugs.length;const n=Math.min(m.count,12-count);for(let i=0;i<n;i++)s.bugs.push({m:{...m},x:owner.x+Math.cos(i)*10,y:owner.y+Math.sin(i)*10,until:s.time+m.duration,next:s.time});break;}
      case 'snowball': {const angles=m.split?[a.a-.35,a.a+.35]:[a.a];for(const angle of angles)s.stones.push({m:{...m},x:owner.x,y:owner.y,a:angle,until:s.time+m.life,hits:new Set(),size:1,power:1});s.stones=s.stones.slice(-2);break;}
      case 'throw': {const e=targets(s,owner.x,owner.y,m.radius).filter(e=>!e.boss&&!e.mega).sort((a,b)=>dist(a,owner)-dist(b,owner))[0];if(!e)break;
        const group=dense(s,m.radius),angle=group&&group!==e?Math.atan2(group.y-e.y,group.x-e.x):a.a;s.throws.push({e,m:{...m},a:angle,until:s.time+m.life,hits:new Set()});break;}
      case 'charm': {const es=targets(s,owner.x,owner.y,m.radius).filter(e=>!e.boss&&!e.mega).slice(0,Math.max(0,m.count-s.charms.length));for(const e of es)s.charms.push({e,m:{...m},until:s.time+m.duration,next:s.time});break;}
      case 'scale':for(let i=0;i<m.count;i++)s.scales.push({m:{...m},x:owner.x,y:owner.y,a:a.a+i*Math.PI*2/m.count,until:s.time+m.life});s.scales=s.scales.slice(-24);break;
    }return true;
  }
  function onIncomingDamage(owner,effective){const s=sessions.get(owner);if(s&&s.counter&&Number.isFinite(effective)&&effective>0)s.counter.damage+=effective;}
  function onEnemyDamage(enemy,effective,meta={}){if(!network||meta.noLink||meta.source==='link'||!Number.isFinite(effective)||effective<=0)return;const {s,m,nodes,until}=network;if(s.time>=until||!nodes.includes(enemy)||s.owner.dead)return;for(const e of nodes)if(e!==enemy&&alive(e))hit(s,e,effective*m.share,m,'link',true);}
  function fracture(w,b){if(b.broken)return;b.broken=true;area(w.s,b.x,b.y,35,w.m.dmg*(w.s.owner.atk||1),w.m);if(w.m.fractureSlow)for(const e of targets(w.s,b.x,b.y,45))w.s.c.status(e,'slow',w.m.fractureSlow,1.2,w.s.owner);visual(w.s,'fx-avalanche-block.png',b.x,b.y,w.m.type);}
  function enemyMovement(e,fromX,fromY,x,y){if(!wall||wall.s.time>=wall.until||!alive(e))return {x,y,blocked:false};const w=wall;
    for(const b of w.blocks){if(b.broken)continue;const radius=(e.r||0)+w.m.blockRadius,inside=segmentDistance({x:fromX,y:fromY},{x,y},b)<radius;
      if(!inside){b.touches.delete(e);continue;}if(e.boss||e.mega){if(!w.bossAt.has(e))w.bossAt.set(e,w.s.time);if(w.s.time-w.bossAt.get(e)>=.5)continue;}
      if(!b.touches.has(e)){b.touches.add(e);b.hits++;if(b.hits>=w.m.contacts)fracture(w,b);}if(!b.broken)return {x:fromX,y:fromY,blocked:true};
    }return {x,y,blocked:false};
  }
  function control(e){for(const s of sessions.values()){if(s.owner.dead)continue;if(s.throws.some(t=>t.e===e&&t.until>s.time))return {owner:s.owner,kind:'throw'};if(s.charms.some(t=>t.e===e&&t.until>s.time))return {owner:s.owner,kind:'charm'};}return null;}
  function inZone(s){if(!s.zone)return false;const z=s.zone,m=z.m,dx=s.owner.x-z.x,dy=s.owner.y-z.y,along=dx*z.a.x+dy*z.a.y;return along>=0&&along<=m.length*(m.lengthK||1)&&Math.abs(-dx*z.a.y+dy*z.a.x)<=m.width/2;}
  function playerModifiers(owner){const s=sessions.get(owner);if(!s||owner.dead)return {armor:0,speed:1,invulnerable:false,hidden:false};return {armor:s.armor.filter(x=>x.until>s.time).length,speed:inZone(s)?1+s.zone.m.speedBonus:1,invulnerable:!!s.blink,hidden:!!s.blink};}
  function advance(s,dt){const p=s.owner,c=s.c;s.time+=dt;
    s.armor=s.armor.filter(a=>a.until>s.time);s.visuals=s.visuals.filter(v=>v.until>s.time);
    if(wall&&wall.s===s&&s.time>=wall.until)wall=null;if(network&&network.s===s){network.nodes=network.nodes.filter(alive);if(s.time>=network.until)network=null;}
    if(s.counter&&s.time+1e-9>=s.counter.until){const {m,damage}=s.counter;s.counter=null;const amount=(m.dmg*(p.atk||1)+damage*m.counterK)*(m.damageK||1);area(s,p.x,p.y,m.radius,amount,m);metalRing(s,m);if(m.rings===2)s.effects.push({at:s.time+.15,fn:()=>{area(s,p.x,p.y,m.radius,amount,m);metalRing(s,m);}});}
    if(s.blink&&s.time+1e-9>=s.blink.until){const {destination,m}=s.blink;s.blink=null;c.move(p,destination.x,destination.y,{phase:'blink',owner:p});area(s,p.x,p.y,m.hitRadius,m.dmg*(p.atk||1),m);visual(s,'fx-phantom-force-rift.png',p.x,p.y,m.type);}
    const due=s.effects.filter(e=>e.at<=s.time+1e-9);s.effects=s.effects.filter(e=>e.at>s.time+1e-9);for(const e of due)e.fn();
    if(s.zone){const z=s.zone,m=z.m;while(Math.min(s.time,z.until)+1e-9>=z.next){z.next+=m.tick;const len=m.length*(m.lengthK||1);for(const e of targets(s,z.x+z.a.x*len/2,z.y+z.a.y*len/2,len/2+m.width)){const dx=e.x-z.x,dy=e.y-z.y,along=dx*z.a.x+dy*z.a.y;if(along>=0&&along<=len&&Math.abs(-dx*z.a.y+dy*z.a.x)<=m.width/2+(e.r||0)){hit(s,e,m.dmg*(p.atk||1),m);c.move(e,e.x+z.a.x*m.push,e.y+z.a.y*m.push,{phase:'normal',owner:p});}}}if(s.time+1e-9>=z.until)s.zone=null;}
    for(const b of s.bugs){if(s.time>=b.until)continue;const e=targets(s,b.x,b.y,500).sort((a,d)=>dist(a,b)-dist(d,b))[0];if(!e)continue;b.a=Math.atan2(e.y-b.y,e.x-b.x);const distance=dist(e,b),step=Math.min(distance,magnitude(b.m.speed*dt));if(distance){b.x+=(e.x-b.x)/distance*step;b.y+=(e.y-b.y)/distance*step;}if(distance<=step+(e.r||8)+8&&s.time>=b.next){b.next=s.time+b.m.tick;hit(s,e,b.m.dmg*(p.atk||1),b.m);if(b.m.bitePoison&&alive(e))c.status(e,'poison',b.m.bitePoison,4,p);}}
    s.bugs=s.bugs.filter(b=>s.time<b.until);
    for(const b of s.stones){const m=b.m,from={x:b.x,y:b.y};b.x+=Math.cos(b.a)*m.speed*dt;b.y+=Math.sin(b.a)*m.speed*dt;if(!c.canStand({r:m.radius*b.size},b.x,b.y)){b.until=0;continue;}for(const e of targets(s,b.x,b.y,m.radius*b.size+35))if(!b.hits.has(e)&&segmentDistance(from,b,e)<=m.radius*b.size+(e.r||0)){b.hits.add(e);hit(s,e,m.dmg*(p.atk||1)*b.power,m);b.size=Math.min(m.growthCap,b.size+m.sizeGain);b.power=Math.min(m.growthCap,b.power+m.damageGain);}}
    s.stones=s.stones.filter(b=>s.time<b.until);
    for(const t of s.throws){if(!alive(t.e))continue;const e=t.e,m=t.m,from={x:e.x,y:e.y};const ok=c.move(e,e.x+Math.cos(t.a)*m.speed*dt,e.y+Math.sin(t.a)*m.speed*dt,{phase:'throw',owner:p});for(const other of targets(s,e.x,e.y,m.width+35))if(other!==e&&!t.hits.has(other)&&segmentDistance(from,e,other)<=m.width+(other.r||0)){t.hits.add(other);hit(s,other,m.dmg*(p.atk||1),m);}if(!ok||s.time>=t.until){hit(s,e,m.dmg*(p.atk||1),m);for(const other of targets(s,e.x,e.y,m.hitRadius))if(other!==e)hit(s,other,m.dmg*(p.atk||1),m);visual(s,'fx-circle-throw-dust.png',e.x,e.y,m.type);t.until=0;}}
    s.throws=s.throws.filter(t=>alive(t.e)&&s.time<t.until);
    for(const charm of s.charms){const e=charm.e,m=charm.m;if(!alive(e)||s.time>=charm.until)continue;const target=targets(s,e.x,e.y,500).filter(o=>o!==e).sort((a,b)=>dist(a,e)-dist(b,e))[0];if(!target)continue;const d=dist(target,e);if(d>0){const step=Math.min(d,m.speed*dt);c.move(e,e.x+(target.x-e.x)/d*step,e.y+(target.y-e.y)/d*step,{phase:'normal',owner:p});}if(dist(e,target)<=(e.r||10)+(target.r||10)&&s.time>=charm.next){charm.next=s.time+m.tick;hit(s,target,e.dmg||1,m,'charm');}}
    s.charms=s.charms.filter(t=>alive(t.e)&&s.time<t.until);
    for(const b of s.scales){const m=b.m,from={x:b.x,y:b.y};b.a+=dt*.7;b.x+=Math.cos(b.a)*m.speed*dt;b.y+=Math.sin(b.a)*m.speed*dt;if(!c.canStand({r:m.radius},b.x,b.y)){b.until=0;continue;}const e=targets(s,b.x,b.y,m.radius+35).find(e=>segmentDistance(from,b,e)<=m.radius+(e.r||0));if(e){const result=hit(s,e,m.dmg*(p.atk||1),m);b.until=0;if(result.effective>0&&s.armor.length<m.armorCap)s.armor.push({until:s.time+m.armorDuration});}}
    s.scales=s.scales.filter(b=>s.time<b.until);
  }
  function metalRing(s,m){for(let i=0;i<12;i++){const a=i*Math.PI/6;visual(s,'fx-metal-burst-shards.png',s.owner.x+Math.cos(a)*m.radius,s.owner.y+Math.sin(a)*m.radius,m.type,a);}}
  const magnitude=n=>Math.max(0,n);
  function segmentDistance(a,b,p){const dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l)):0;return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
  function update(dt,p,now,c){if(!Number.isFinite(dt)||dt<0||dt>60)throw RangeError('moves12 dt must be finite, 0..60 seconds');if(p.dead){clear(p);return;}const s=sessions.get(p);if(!s)return;if(s.c!==c)throw Error('moves12 context changed without clear');if(c.ghost(p)){clear(p);return;}for(let left=dt;left>1e-9;){const step=Math.min(1/60,left);advance(s,step);left-=step;}}
  const fxFor=kind=>({detonate:'fx-venoshock-burst.png',counter:'fx-metal-burst-shards.png',wall:'fx-avalanche-block.png',blink:'fx-phantom-force-rift.png',zone:'fx-tailwind-gust.png',link:'fx-electroweb-node.png',execute:'fx-knock-off-claw.png',swarm:'fx-attack-order-bug.png',snowball:'fx-rollout-boulder.png',throw:'fx-circle-throw-trail.png',charm:'fx-charm-heart.png',scale:'fx-scale-shot-scale.png'})[kind];
  function draw(ctx,c,layer){for(const s of sessions.values()){if(s.c!==c)continue;const art=c.art||G.Moves12Art;if(!art||art.status().state!=='ready'){const error=new Error('moves12 art unavailable for draw');if(c.onVisualError)c.onVisualError(error);else throw error;continue;}const scale=c.effectScale||2,clock=c.effectClock??s.time;
    // A small visual accent distinguishes evolved forms without changing their simulation.
    const draw=(file,x,y,type,angle=0,size=1)=>{const evolved=s.owner.moves?.some(m=>m.original&&m.type===type&&m.evolved);return art.draw(ctx,file,x,y,{type,angle,scale:scale*size*(evolved?1.12:1),frame:Math.floor(clock*8)});};
    for(const v of s.visuals)if(v.layer===layer)draw(v.file,v.x,v.y,v.type,v.angle);
    if(layer==='ground'){if(wall&&wall.s===s)for(const b of wall.blocks)if(!b.broken)draw(fxFor('wall'),b.x,b.y,wall.m.type);if(s.zone){const z=s.zone,len=z.m.length*(z.m.lengthK||1);for(let d=20;d<len;d+=c.reducedEffects?64:32)draw(fxFor('zone'),z.x+z.a.x*d,z.y+z.a.y*d,z.m.type,z.a.a);}if(s.counter){ctx.save();ctx.fillStyle='#cad6e2';ctx.fillRect(s.owner.x-20,s.owner.y-50,40*Math.min(1,(3-(s.counter.until-s.time))/3),3);ctx.restore();}}
    if(layer==='air'){for(const b of s.bugs)draw(fxFor('swarm'),b.x,b.y,b.m.type,b.a||0);for(const b of s.stones)draw(fxFor('snowball'),b.x,b.y,b.m.type,0,b.size);for(const b of s.scales)draw(fxFor('scale'),b.x,b.y,b.m.type,b.a);for(const t of s.throws)draw(fxFor('throw'),t.e.x,t.e.y,t.m.type,t.a);for(const t of s.charms)draw(fxFor('charm'),t.e.x,t.e.y-25,t.m.type);if(network&&network.s===s){const nodes=network.nodes.filter(alive);for(const e of nodes)draw('fx-electroweb-node.png',e.x,e.y,network.m.type);for(let i=1;i<nodes.length;i++){const a=nodes[i-1],b=nodes[i],len=dist(a,b),angle=Math.atan2(b.y-a.y,b.x-a.x);for(let d=16;d<len;d+=c.reducedEffects?64:32)draw('fx-electroweb-thread.png',a.x+Math.cos(angle)*d,a.y+Math.sin(angle)*d,network.m.type,angle);}}}
  }}
  function clear(owner){if(owner===undefined){sessions.clear();wall=network=null;return;}const s=sessions.get(owner);if(wall?.s===s)wall=null;if(network?.s===s)network=null;sessions.delete(owner);}
  function snapshot(owner){const s=sessions.get(owner);if(!s)return null;return {time:s.time,wall:wall?.s===s?wall.blocks.map(b=>({x:b.x,y:b.y,hits:b.hits,broken:b.broken})):null,network:network?.s===s?network.nodes.length:0,bugs:s.bugs.length,stones:s.stones.map(b=>({size:b.size,power:b.power,x:b.x,y:b.y})),scales:s.scales.length,charms:s.charms.length,throws:s.throws.length,armor:s.armor.length,counter:s.counter?{damage:s.counter.damage,until:s.counter.until}:null,blink:!!s.blink,zone:!!s.zone,pending:s.effects.length};}
  function captureSolo(owner) {
    const current=sessions.get(owner); if(!current)return null;
    const {c,...s}=current;
    return {s,wall:wall?.s===current?{...wall,s}:null,network:network?.s===current?{...network,s}:null};
  }
  function restoreSolo(saved,context) {
    clear(); if(!saved)return;
    const s=saved.s; s.c=context; sessions.set(s.owner,s); wall=saved.wall;network=saved.network;
  }
  return {captureSolo,restoreSolo,version:1,handles:kind=>kinds.has(kind),cast,update,drawGround:(ctx,c)=>draw(ctx,c,'ground'),drawAir:(ctx,c)=>draw(ctx,c,'air'),clear,onIncomingDamage,onEnemyDamage,enemyMovement,control,playerModifiers,snapshot};
})();
