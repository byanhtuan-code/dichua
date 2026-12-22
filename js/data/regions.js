G.Regions = (() => {
  const ALL=[
    {id:'kanto',name:'Kanto',shape:'forest',prop:'tree',floor:['#3e7a39','#44813d','#397134'],dirt:['#8e744b','#82683f','#9a8056'],tree:.045,grass:.12},
    {id:'johto',name:'Johto',shape:'ruins',prop:'ruin',floor:['#839578','#8c9d82','#778b6e'],dirt:['#a9a58b','#9a9881','#bab49b'],tree:.025,grass:.05},
    {id:'hoenn',name:'Hoenn',shape:'rivers',prop:'tree',floor:['#398465','#429271','#32755a'],dirt:['#9f9470','#928664','#ada17b'],tree:.035,grass:.10},
    {id:'sinnoh',name:'Sinnoh',shape:'snow',prop:'pine',floor:['#dce7ef','#e7eff5','#cbdce9'],dirt:['#a8bfcc','#b8ced7','#96adbd'],tree:.04,grass:.035},
    {id:'unova',name:'Unova',shape:'streets',prop:'lamp',floor:['#777f91','#828c9e','#6a7385'],dirt:['#adb0b5','#9fa5af','#babdc2'],tree:.02,grass:.02},
    {id:'kalos',name:'Kalos',shape:'garden',prop:'topiary',floor:['#69a65b','#76b366','#5b974f'],dirt:['#e4caa0','#d7bd91','#eed7b1'],tree:.045,grass:.16},
    {id:'alola',name:'Alola',shape:'coast',prop:'palm',floor:['#e6ce8b','#f0d99d','#d9bd7b'],dirt:['#f8e6b6','#ecdaa5','#fff0c4'],tree:.035,grass:.03},
    {id:'galar',name:'Galar',shape:'courts',prop:'pine',floor:['#58765f','#64836b','#4e6c56'],dirt:['#96999b','#858c90','#a5a8a6'],tree:.04,grass:.055},
    {id:'paldea',name:'Paldea',shape:'crater',prop:'crystal',floor:['#bdb2a7','#cbbeb0','#ac9f95'],dirt:['#ede2ce','#ded0bd','#f4ead7'],tree:.045,grass:.02}
  ];
  const BY=Object.fromEntries(ALL.map(r=>[r.id,r]));
  const lane=(x,size)=>Math.abs(((x+size/2)%size+size)%size-size/2);
  // Smooth world coordinates, shared by terrain, prop placement and road paint.
  function warped(x,y,seed,noise){
    return [x+(noise(x/29,y/29,seed+1201)-.5)*10,y+(noise(x/31,y/31,seed+1202)-.5)*10];
  }
  function onPath(r,x,y,seed){
    switch(r.shape){
      case 'forest':return Math.abs(x-Math.sin(y/13)*5)<1.4||Math.abs(y-Math.sin(x/19)*6)<1.4;
      case 'ruins':return lane(x+Math.sin(y/11)*3,25)<1.6||lane(y+Math.sin(x/15)*4,31)<1.6;
      case 'rivers':return lane(y+Math.sin(x/13)*4,29)<1.8||Math.abs(x+Math.sin(y/17)*4)<1.8;
      case 'snow':return Math.abs(x-Math.sin(y/17)*8)<1.8||lane(y+Math.sin(x/12)*4,33)<1.6;
      case 'streets':return lane(x+y*.18,24)<1.6||lane(y-Math.sin(x/20)*3,21)<1.7;
      case 'garden':{const a=lane(x,31),b=lane(y,35);return a<1.4||b<1.4||Math.abs(Math.hypot(a,b*.85)-10)<1.4;}
      case 'coast':return Math.abs(x-Math.sin(y/19)*8)<1.6||lane(y+Math.sin(x/16)*5,30)<1.6;
      case 'courts':{const a=lane(x+Math.sin(y/17)*6,41),b=lane(y,37);return Math.abs(y-Math.sin(x/15)*7)<1.6||Math.abs(x-Math.sin(y/22)*9)<1.6||Math.abs(Math.hypot(a*.8,b)-11)<1.5;}
      case 'crater':{const a=Math.atan2(y,x);return Math.abs(Math.sin(a*3+.3))*Math.hypot(x,y)<1.8||Math.abs(Math.sin(Math.hypot(x,y)/11))<.15;}
    }
  }
  function path(r,x,y,seed,noise){const [u,v]=warped(x,y,seed,noise);return onPath(r,u,v,seed);}
  function terrain(id,x,y,seed,noise){
    const r=BY[id];if(!r)return 0;
    if(Math.hypot(x,y)<7)return 0;
    const [u,v]=warped(x,y,seed,noise);
    if(onPath(r,u,v,seed))return 0;
    const n=noise(x/8,y/8,seed+202);
    switch(r.shape){
      case 'forest':return noise(x/13,y/13,seed+101)<.20?2:n>.74?1:0;
      case 'ruins':return n>.74||lane(u,25)>9&&lane(v,31)>11&&n>.58?1:0;
      case 'rivers':return Math.abs(u-14-Math.sin(v/18)*7)<3||noise(x/16,y/16,seed+101)<.18?2:n>.73?1:0;
      case 'snow':return n>.74?1:0;
      case 'streets':{
        if(Math.abs(u-17-Math.sin(v/27)*5)<3.5)return 2;
        const bx=Math.floor((u+v*.18)/24),by=Math.floor(v/21);
        const cx=bx*24+10+(G.U.hash(bx,by,seed+1301)-.5)*5,cy=by*21+10+(G.U.hash(bx,by,seed+1302)-.5)*4;
        return Math.abs(u+v*.18-cx)<3.6&&Math.abs(v-cy)<3?1:0;
      }
      case 'garden':return Math.abs(Math.hypot(lane(u,31),lane(v,35)*.85)-6)<.8&&Math.abs(Math.sin(Math.atan2(v,u)*3))>.5||n>.80?1:0;
      case 'coast':return noise(u/23,v/19,seed+101)<.30?2:n>.71?1:0;
      case 'courts':{const a=lane(u+Math.sin(v/17)*6,41),b=lane(v,37);return Math.abs(Math.hypot(a*.8,b)-6.5)<.7&&a>3||n>.76?1:0;}
      case 'crater':return Math.sin(Math.hypot(u,v)/6+Math.sin(Math.atan2(v,u)*2))>.91&&n>.60||n>.78?1:0;
    }
    return 0;
  }
  function ensure(save){
    const raw=save.regions&&typeof save.regions==='object'?save.regions:{},best={};
    for(let i=0;i<ALL.length;i++){
      const n=raw.best?.[ALL[i].id];
      // A record counts only where the region could be open: the R16 rule or the 1.0 rule (all previous at unlockLevel).
      const legacy=ALL.slice(0,i).every(r=>best[r.id]>=G.REGIONS.unlockLevel);
      best[ALL[i].id]=(byChain(i,best)||legacy)&&Number.isFinite(n)?Math.max(0,Math.min(10000,Math.floor(n))):0;
    }
    const selected=BY[raw.selected]&&unlocked(raw.selected,{best})?raw.selected:'kanto';
    save.regions={selected,best};return save.regions;
  }
  /* R16: the first startOpen regions are open; region i opens at G.REGIONS.unlockLevels[i] in region i-1 only. */
  function byChain(i,best){return i>=0&&(i<G.REGIONS.startOpen||(best?.[ALL[i-1].id]||0)>=G.REGIONS.unlockLevels[i]);}
  /* Open by the chain, or already played (a record is kept, nothing is taken away). */
  /* 1.1a: regions listed in G.REGIONS.soon are closed for everyone ("Coming soon"); records and caught species stay. */
  function soon(id){return (G.REGIONS.soon||[]).includes(id);}
  function unlocked(id,state){const i=ALL.findIndex(r=>r.id===id);return i>=0&&!soon(id)&&(byChain(i,state.best)||(state.best?.[id]||0)>0);}
  /* What opens a locked region: { prev: previous region, level }. */
  function need(id){const i=ALL.findIndex(r=>r.id===id);return i>0?{prev:ALL[i-1],level:G.REGIONS.unlockLevels[i]}:null;}
  /* Gacha banner N follows region N (Kanto = generation 1 ... Paldea = 9). */
  function genOpen(gen,save){const r=ALL[gen-1];return !!r&&unlocked(r.id,ensure(save));}
  function select(id){const s=ensure(G.DB.save);if(!unlocked(id,s))return false;s.selected=id;G.DB.commit();return true;}
  function record(id,level){const s=ensure(G.DB.save);if(!BY[id]||!unlocked(id,s)||!Number.isFinite(level)||level<=s.best[id])return;s.best[id]=Math.floor(level);G.DB.commit('run');}
  return {ALL,BY,path,terrain,ensure,unlocked,soon,need,genOpen,select,record};
})();
