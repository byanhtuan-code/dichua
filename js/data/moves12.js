/* Original move pack data. No existing catalog, starter choice or persistent state is changed. */
G.Moves12Data = (() => {
  const rows = [
    ['venoshock','Venoshock','poison','detonate',2.4,16,'Toxic Burst','atk',{radius:220,fallbackRadius:70,fallbackK:.5,spreadRadius:70}],
    ['metal-burst','Metal Burst','steel','counter',3,40,'Iron Retort','def',{duration:3,radius:150,counterK:1.5}],
    ['avalanche','Avalanche','ice','wall',2.8,18,'Glacier Wall','hp',{duration:2.5,count:5,radius:70,blockRadius:16,contacts:3,arc:Math.PI*2/3}],
    ['phantom-force','Phantom Force','ghost','blink',3.2,30,'Spectral Rift','spd',{duration:.5,radius:260,hitRadius:90}],
    ['tailwind','Tailwind','flying','zone',4.5,6,'Jet Stream','spd',{duration:4,length:260,width:90,tick:.5,speedBonus:.25,push:35}],
    ['electroweb','Electroweb','electric','link',2.6,12,'Live Wire','cd',{duration:4,radius:110,count:6,share:.25}],
    ['knock-off','Knock Off','dark','execute',1.4,22,'Pickpocket','crit',{radius:200,count:4,threshold:.3,executeK:2,bossK:1.5}],
    ['attack-order','Attack Order','bug','swarm',5,5,'Hive Mind','cd',{duration:6,count:6,speed:180,tick:.5}],
    ['rollout','Rollout','rock','snowball',2.2,20,'Boulder Run','atk',{life:3,speed:190,radius:14,sizeGain:.12,damageGain:.1,growthCap:2.5}],
    ['circle-throw','Circle Throw','fighting','throw',1.8,26,'Seismic Toss','atk',{life:1,speed:240,radius:240,width:20,hitRadius:60}],
    ['charm','Charm','fairy','charm',4,0,'Captivate','rgn',{duration:4,count:3,radius:220,speed:100,tick:.6}],
    ['scale-shot','Scale Shot','dragon','scale',1.3,9,'Dragon Scales','def',{count:8,life:1.5,speed:220,radius:7,armorDuration:4,armorCap:10}]
  ];
  const evolved = {detonate:{spread:true},counter:{rings:2,damageK:1.25},wall:{count:7,fractureSlow:.35},blink:{entryHit:true},zone:{lengthK:2},link:{count:10,share:.4},execute:{extraXp:true},swarm:{count:10,bitePoison:1},snowball:{split:true},throw:{hitRadius:120},charm:{count:5,duration:6},scale:{count:12,armorCap:16}};
  const copy = value => JSON.parse(JSON.stringify(value));
  function catalog() {
    const moves=rows.map(([id,name,type,kind,cd,dmg,evoName,needs,params])=>({id,name,type,kind,cd,dmg,...params,original:true,maxLvl:5,nameKey:`moves12.${id}.name`,descKey:`moves12.${id}.desc`,evoKey:`moves12.${id}.evo`,ups:[{key:'moves12.up.damage',m:{dmg:1.2}},{key:'moves12.up.cooldown',m:{cd:.9}},{key:'moves12.up.damage',m:{dmg:1.2}},{key:'moves12.up.cooldown',m:{cd:.9}}]}));
    return copy({version:1,moves,ladders:Object.fromEntries(moves.map(m=>[m.kind,m.ups])),evolutions:Object.fromEntries(rows.map(([id,,,kind,,,name,needs])=>[id,{name,needs,key:`moves12.${id}.evo`,m:evolved[kind]}]))});
  }
  function resolve(id,{lvl=1,evolved:evo=false}={}) {
    const c=catalog(),m=c.moves.find(m=>m.id===id);if(!m)throw new RangeError('Unknown moves12 ID: '+id);
    m.lvl=Math.max(1,Math.min(5,Math.floor(lvl)));for(let i=0;i<m.lvl-1;i++)for(const [key,k] of Object.entries(m.ups[i].m))m[key]*=k;
    m.evolved=!!evo;if(evo){Object.assign(m,c.evolutions[id].m);m.baseName=m.name;m.name=c.evolutions[id].name;}
    return m;
  }
  function textParams(m) {
    const n=x=>Math.round(x*10000)/10000;
    return {...m,poison:m.bitePoison||0,cd:n(m.cd),dmg:n(m.dmg),tickFactor:.5,fallbackPercent:n((m.fallbackK||0)*100),counterPercent:n((m.counterK||0)*100),arcDegrees:n((m.arc||0)*180/Math.PI),bossDelay:.5,speedPercent:n((m.speedBonus||0)*100),sharePercent:n((m.share||0)*100),thresholdPercent:n((m.threshold||0)*100),bugCap:12,sizePercent:n((m.sizeGain||0)*100),damagePercent:n((m.damageGain||0)*100),armorPerHit:1,bonusPercent:n(((m.damageK||1)-1)*100),slowPercent:n((m.fractureSlow||0)*100),slowDuration:1.2,evolvedLength:n((m.length||0)*(m.lengthK||1)),xpCrystal:1,stoneCount:m.split?2:1};
  }
  return {version:1,catalog,resolve,textParams};
})();
