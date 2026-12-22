/* Mega 229 enemy-ground eruptions, own renderer from the frame study. Presentation only. */
G.MegaEruption229 = (() => {
  const alive = p => p && !p.dead && !p.remote && Number.isFinite(p.x) && Number.isFinite(p.y);
  const phase = a => a < 0 || a >= 48 ? 'gone' : a < 12 ? 'rocks' : a < 21 ? 'dust' : a < 28 ? 'puff' : 'settle';
  const hash = (n, s) => { const v = Math.sin(n * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); };
  function create(player, enemies, onEruption, firstTarget) {
    const targets = enemies.filter(e => alive(e) && Math.hypot(e.x-player.x,e.y-player.y)<=270)
      .sort((a,b)=>a===firstTarget?-1:b===firstTarget?1:Math.hypot(a.x-player.x,a.y-player.y)-Math.hypot(b.x-player.x,b.y-player.y)).slice(0,12);
    const s = { time:0, frame:-1, targets, eruptions:[], done:false };
    s.step = dt => {
      if (!Number.isFinite(dt) || dt<0 || s.done) return;
      s.time+=dt;
      const end=Math.min(479,Math.floor(s.time*60+1e-7));
      // Visit event frames after a slow update; each ring keeps its own world point and age.
      for(let f=Math.max(48,s.frame+1);f<=end;f++) for(let i=0;i<targets.length;i++) {
        const first=i===0?48:60;
        if(f<first || (f-first)%24 || !alive(targets[i])) continue;
        const e=targets[i], eruption={enemy:e,x:e.x,y:e.y-(G.LIFT??0),born:f,seed:f+i*53};
        s.eruptions.push(eruption);onEruption?.(eruption);
      }
      s.frame=end; s.eruptions=s.eruptions.filter(e=>s.time*60-e.born<48); s.done=s.time>=8.8;
    };
    return s;
  }
  function draw(ctx,s) {
    const alpha=ctx.globalAlpha;
    const box=(x,y,w,h,c,a=1)=>{ctx.globalAlpha=alpha*Math.max(0,Math.min(1,a));ctx.fillStyle=c;ctx.fillRect(Math.round(x),Math.round(y),w,h);};
    const disc=(x,y,r,c,a=1,sq=0.55)=>{for(let dy=-Math.ceil(r*sq);dy<=r*sq;dy+=2){const w=Math.round(r*Math.sqrt(Math.max(0,1-(dy/(r*sq))**2)));box(x-w,y+dy,w*2,2,c,a);}};
    for(const e of [...s.eruptions].sort((a,b)=>a.y-b.y||a.born-b.born)) {
      const age=s.time*60-e.born, stage=phase(age), fade=Math.min(1,(48-age)/18);
      if(stage==='gone')continue;
      for(let k=0;k<28;k++){const a=k/28*Math.PI*2;box(e.x+Math.cos(a)*14-1,e.y+Math.sin(a)*7-1,2,2,'#96652f',fade);}
      for(let k=0;k<7;k++){const a=k/7*Math.PI*2+hash(e.seed,k),r=7+Math.min(age,30)*0.18;
        disc(e.x+Math.cos(a)*r,e.y+Math.sin(a)*r*0.5-(age>=30?(age-30)*0.12:0),4+hash(k,e.seed)*3,k%2?'#bd955c':'#d7b77b',fade*0.8);}
      if(stage==='rocks') {
        const u=age/12;
        for(let k=0;k<9;k++){const a=k/9*Math.PI*2,d=3+hash(e.seed,k)*9,x=e.x+Math.cos(a)*d,y=e.y+Math.sin(a)*d*0.5-Math.sin(Math.PI*u)*(6+hash(k,e.seed)*10),z=4+k%3;
          box(x-1,y-1,z+2,z+2,'#58280f');box(x,y,z,z,'#a74713');box(x,y,z-1,2,'#ed922e');box(x+1,y,2,1,'#ffe0a0');}
      } else if(stage==='puff') {
        const u=(age-21)/7;for(let k=0;k<5;k++)disc(e.x+(k-2)*5,e.y-4-Math.sin(k+1)*4-u*3,4+u*3,'#ffffff',1-u*0.25,0.8);
      }
    }
    ctx.globalAlpha=alpha;
  }
  return Object.freeze({create,draw,phase});
})();
