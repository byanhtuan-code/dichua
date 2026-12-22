// Presentation-only native move content (Blast Burn). Host owns authorization, cast clock and targets.
// Port of the craft-anything rebuild (own code written from the decoded recipe) into the pilot host interface.
// World units: 1 unit = 1 art pixel of the recipe; every shape is source-over, opacity through globalAlpha.
export const enabled=false,registered=false,nativeReady=false,installed=false;
// v65 ONE knob (Controller v6 on v64): white burst radius x WB=3.2 (REF white px 10,287 vs ours 1,035 at f84-100, area ratio ~10).
const WB=2.3;
export const effectId='mega28-blast-burn',dex=6,duration=3.1,presentationDuration=3.5;
const TAU=Math.PI*2,BLU=['#06123a','#1d4fd8','#4fa0ff','#b8e4ff','#ffffff'],FIRE=['#4a1200','#a8300c','#ff6a1c','#ffb02e','#fff3a0'],CHIP=['#3a1a08','#8a3a10','#e0701c','#ffb040','#fff0b0'],DUST=['#3a2a18','#6e5a3e','#a8926c','#d4c19a','#f0e4c6'],SMK=['#1c1c24','#4a4a58','#7a7a8a','#a8a8b8','#d0d0dc'];
const R=46,ZR=R*.8,DUR=2,GROW=.4,TEL=.2,BODY_H=26,MAX_TARGETS=5,CHUNK=1.2,BOLT=1.5,DEB=4,ZW=n=>Math.round(n*BOLT);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),c01=v=>clamp(v,0,1),outQ=u=>{u=c01(u);return 1-(1-u)*(1-u);};
const hsh=(a,b=0)=>{const s=Math.sin(a*127.1+b*311.7)*43758.5453;return s-Math.floor(s);};
const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
const inert=Object.freeze({draw:()=>false,dispose(){},inspect:()=>({enabled:false})});
const lcg=seed=>{let s=seed;const r=()=>{s=(s*16807)%2147483647;return(s-1)/2147483646;};return{rand:r,rnd:(a,b)=>a+r()*(b-a)};};
const MAPS={fA:['...o...','..odo..','..odo..','.odmdo.','.odmdo.','odmlmdo','odmlmdo','omlwlmo','omlwlmo','.omlmo.','..ooo..'],fB:['....o..','...odo.','..odmdo','..odmdo','.odmlmo','.odmlmo','odmlwlo','omlwwlo','omlwlmo','.omlmo.','..ooo..'],fC:['..o....','.odo...','odmdo..','odmdo..','odmlmo.','odmlmdo','omlwlmo','omlwwlo','.omlwlo','..omlo.','...ooo.'],fS:['..o..','.odo.','.odo.','odmdo','omlmo','omwmo','.ooo.'],puff:['..oooo..','.ommmmo.','ommllmmo','omlllmmo','ommllmdo','.odmmddo','..oooo..'],rock:['.oo.','omlo','odmo','.oo.']};
const FL=['fA','fB','fC'],IDX={o:0,d:1,m:2,l:3,w:4};
function makeDraw(factory){
 const cache=new Map();
 const pmImg=(name,P)=>{const key=name+P[2];let c=cache.get(key);if(c)return c;const m=MAPS[name],w=Math.max(...m.map(r=>r.length));c=factory(w,m.length);const g=c.getContext('2d');m.forEach((row,j)=>[...row].forEach((ch,i)=>{if(IDX[ch]!=null){g.fillStyle=P[IDX[ch]];g.fillRect(i,j,1,1);}}));cache.set(key,c);return c;};
 const pm=(c,name,P,x,y,s=2)=>{const im=pmImg(name,P),was=c.imageSmoothingEnabled;c.imageSmoothingEnabled=false;c.drawImage(im,Math.round(x-im.width*s/2),Math.round(y-im.height*s/2),im.width*s,im.height*s);c.imageSmoothingEnabled=was;};
 return{pm,dispose(){cache.clear();}};
}
const pxR=(c,x,y,s,col)=>{c.fillStyle=col;c.fillRect(Math.round(x-s/2),Math.round(y-s/2),s,s);};
function disc(c,x,y,r,col,sq=.62){r=Math.round(r);if(r<1)return;const ry=Math.max(1,r*sq);c.fillStyle=col;for(let dy=-Math.floor(ry/2)*2;dy<ry;dy+=2){const yc=dy+1,w=Math.round(r*Math.sqrt(Math.max(0,1-(yc/ry)**2)));if(w>0)c.fillRect(Math.round(x)-w,Math.round(y)+dy,w*2,2);}}
function ring(c,x,y,r,col,s=3,sq=.62){if(r<=1)return;c.fillStyle=col;const n=Math.max(16,Math.round(TAU*r*(1+sq)/2/(s*.8)));for(let i=0;i<n;i++){const a=i/n*TAU;c.fillRect(Math.round(x+Math.cos(a)*r-s/2),Math.round(y+Math.sin(a)*r*sq-s/2),s,s);}}
function line(c,x0,y0,x1,y1,col,s=2,step=2){const n=Math.max(1,Math.round(Math.hypot(x1-x0,y1-y0)/step));c.fillStyle=col;for(let i=0;i<=n;i++){const t=i/n;c.fillRect(Math.round(x0+(x1-x0)*t-s/2),Math.round(y0+(y1-y0)*t-s/2),s,s);}}
function polyTo(c,pts,prog,col,s,step){const n=Math.floor(prog);for(let j=0;j<pts.length-1&&j<=n;j++){const f=j<n?1:prog-n;if(f<=0)break;const a=pts[j],b=pts[j+1];line(c,a[0],a[1],a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,col,s,step);}}
function arcDash(c,x,y,r,a0,a1,col){const n=Math.max(4,Math.round(Math.abs(a1-a0)*r/4));for(let i=0;i<=n;i++){const a=a0+(a1-a0)*i/n;pxR(c,x+Math.cos(a)*r,y+Math.sin(a)*r*.62,2,col);}}
function crackPts(ox,oy,tx,ty,seeds,amp){const dx=tx-ox,dy=ty-oy,L=Math.hypot(dx,dy)||1,nx=-dy/L,ny=dx/L,N=seeds.length,pts=[[ox,oy]];for(let j=1;j<=N;j++){const u=j/N,env=Math.min(1,u*5)*Math.min(1,(1-u)*6),off=(j%2?1:-1)*(.4+.6*Math.abs(seeds[j-1]))*amp*env;pts.push([ox+dx*u+nx*off,oy+dy*u+ny*off*.8]);}return pts;}
// Per-cast plan: the nearest targets (up to 5) with fixed seeds and burst times.
function plan(origin,points,orderedTargets){
 const ts=points.map(p=>({x:p.x,y:p.y,d:Math.hypot(p.x-origin.x,p.y-origin.y)})),L=lcg(7);
 if(!orderedTargets)ts.sort((a,b)=>a.d-b.d);
 const per=ts.slice(0,MAX_TARGETS).map((e,i)=>{const o={e,W0:.3+i*.008,seeds:Array.from({length:14},()=>L.rnd(-1,1)),forks:[2,4,6,8,10,12].map(j=>({j,s:L.rand()<.5?1:-1,l:L.rnd(9,15),b:L.rand()})),zseed:L.rand()*100};o.tE=o.W0+GROW+TEL;return o;});
 return{per,origin:{x:origin.x,y:origin.y}};
}
function newSim(pl){return{pl,t:0,parts:[],puffs:[],L:lcg(99)};}
function stepSim(S,T){
 const{pl}=S,{rand,rnd}=S.L,dt=1/60,P=pl.origin,add=o=>S.parts.push(Object.assign({t:0,g:0},o));
 while(S.t<T){const t=S.t;
  if(t<.5&&rand()<dt*30)add({x:P.x+rnd(-14,14),y:P.y-rnd(0,BODY_H),vx:rnd(-12,12),vy:-rnd(30,80),life:.55,s:2,col:rand()<.5?BLU[3]:BLU[4]});
  for(const p of pl.per){const{e}=p,ct=t-p.W0;
   if(ct>=0&&ct<GROW&&rand()<.6){const pts=crackPts(P.x,P.y+2,e.x,e.y+2,p.seeds,9),prog=outQ(ct/GROW)*14,a=pts[Math.min(14,Math.floor(prog))];add({x:a[0]+rnd(-4,4),y:a[1],vx:rnd(-20,20),vy:-rnd(25,60),life:.45,s:1,col:rand()<.5?BLU[3]:BLU[2]});}
   const pt=t-p.tE;
   if(pt>=0&&pt<dt){
    for(let q=0;q<8;q++){const a=rand()*TAU,v=rnd(60,150);add({pm:'fS',P:FIRE,x:e.x,y:e.y-8,vx:Math.cos(a)*v,vy:Math.sin(a)*v*.7-30,g:220,life:.6,s:2});}
    for(let q=0;q<Math.round(4*DEB);q++){const a=rand()*TAU,v=rnd(36,90);add({pm:'rock',P:q%3?CHIP:DUST,x:e.x,y:e.y-2,vx:Math.cos(a)*v*1.3,vy:Math.sin(a)*v*.7-30,g:260,life:.7,s:q%2?3:2});}
    for(let q=0;q<Math.round(18*DEB);q++)add({x:e.x+rnd(-10,10),y:e.y-rnd(0,16),vx:rnd(-110,110),vy:-rnd(90,240),life:rnd(.4,.8),s:q%4?1:2,col:q%3?FIRE[4]:FIRE[3]});
    for(let q=0;q<7;q++){const d=q/7*TAU+rnd(-.3,.3);S.puffs.push({x:e.x+Math.cos(d)*R*.5,y:e.y-2,vx:Math.cos(d)*55,vy:Math.sin(d)*22-6,t:0,life:rnd(.5,.8),P:SMK});}
   }
   if(pt>.2&&pt<.7&&rand()<dt*16)S.puffs.push({x:e.x+rnd(-10,10),y:e.y-rnd(30,70),vx:rnd(-14,14),vy:-rnd(22,40),t:0,life:rnd(.9,1.3),P:SMK});
   if(pt>=0&&pt<.45&&rand()<dt*40)add({x:e.x+rnd(-16,16),y:e.y-rnd(10,90),vx:rnd(-30,30),vy:-rnd(50,130),life:.5,s:1,col:FIRE[3+(rand()<.5?1:0)]});
   if(pt>.3&&pt<DUR-.4){
    if(rand()<dt*5){const d=rnd(0,TAU),r=rnd(0,ZR*.8);add({x:e.x+Math.cos(d)*r,y:e.y+Math.sin(d)*r*.62-6,vx:rnd(-8,8),vy:-rnd(25,55),life:.55,s:1,col:rand()<.5?FIRE[3]:FIRE[4]});}
    if(rand()<dt*2)S.puffs.push({x:e.x+rnd(-ZR*.5,ZR*.5),y:e.y-10,vx:rnd(-6,6),vy:-rnd(14,26),t:0,life:1,P:SMK});
   }
  }
  for(const q of S.parts){q.t+=dt;q.vy+=q.g*dt;q.x+=q.vx*dt;q.y+=q.vy*dt;}
  for(const q of S.puffs){q.t+=dt;q.x+=q.vx*dt;q.y+=q.vy*dt;}
  for(let i=S.parts.length-1;i>=0;i--)if(S.parts[i].t>=S.parts[i].life)S.parts.splice(i,1);
  for(let i=S.puffs.length-1;i>=0;i--)if(S.puffs[i].t>=S.puffs[i].life)S.puffs.splice(i,1);
  if(S.parts.length>500)S.parts.splice(0,S.parts.length-500);
  S.t+=dt;}
}
const auraK=t=>Math.min(1,t/.1)*(1-c01((t-.44)/.2));
export function prepare(raw){const e=raw?.event,now=raw?.now;if(!e||!['initial','followup',undefined].includes(e.presentationVariant)||e.effectId!==effectId||e.phase!=='cast'||!point(e.origin)||!Number.isFinite(e.at)||!Number.isFinite(now)||now<e.at||now>=e.at+presentationDuration||!Array.isArray(e.points)||e.points.length<1||e.points.length>16||!e.points.every(point))return null;return Object.freeze({origin:Object.freeze({...e.origin}),targets:Object.freeze(e.points.map(p=>Object.freeze({x:p.x,y:p.y}))),age:now-e.at,presentationVariant:e.presentationVariant??'initial'});}
export function createBlastBurnPilot(o={}){
 if(o.enabled!==true)return inert;
 const validate=o.validate??(()=>true),live=()=>{try{return validate()===true;}catch{return false;}};
 const factory=o.canvasFactory??((w,h)=>{const t=document.createElement('canvas');t.width=w;t.height=h;return t;});
 const K=makeDraw(factory);let closed=false,sim=null,key='';
 function auraGround(c,t,p){if(t>.66)return;const f=auraK(t),rk=c01(t/.42),b=c.globalAlpha;c.globalAlpha=b*.28*f;disc(c,p.x,p.y+1,30,BLU[1]);c.globalAlpha=b*.32*f;disc(c,p.x,p.y+1,19,BLU[2]);c.globalAlpha=b*(1-rk);ring(c,p.x,p.y,8+rk*36,BLU[3],3);ring(c,p.x,p.y,4+rk*30,BLU[2],2);c.globalAlpha=b;}
 function auraFlames(c,t,p,front){if(t>.66)return;const f=auraK(t);if(f<=0)return;const b=c.globalAlpha;for(let i=0;i<8;i++){const th=(i+.5)/8*Math.PI+(front?0:Math.PI)+Math.sin(t*3+i)*.12,u=(t*1.5+i*.37)%1,h=u*(BODY_H+8),sc=u<.62?2:1;c.globalAlpha=b*f*(1-u*u*u);K.pm(c,FL[(Math.floor(t*12)+i)%3],BLU,p.x+Math.cos(th)*(15+3*Math.sin(t*8+i)),p.y+Math.sin(th)*6-h-5*sc+2,sc);}c.globalAlpha=b;}
 function crack(c,T,P,p){const t=T-p.W0;if(t<0)return;const fade=1-c01((t-(GROW+TEL+.05))/.7);if(fade<=0)return;const b=c.globalAlpha,lx=p.e.x,ly=p.e.y,pts=crackPts(P.x,P.y+2,lx,ly+2,p.seeds,9),N=pts.length-1,prog=outQ(t/GROW)*N,pulse=Math.sin(t*34)>0;
  c.globalAlpha=b*.45*fade;polyTo(c,pts,prog,'#1a0f08',ZW(9),3);c.globalAlpha=b*.8*fade;polyTo(c,pts,prog,BLU[0],ZW(6),3);c.globalAlpha=b*fade;polyTo(c,pts,prog,BLU[1],ZW(4),2);polyTo(c,pts,prog,BLU[2],ZW(3),2);polyTo(c,pts,prog,pulse?BLU[3]:BLU[4],ZW(2),2);
  for(let j=2;j<Math.min(N,prog);j+=3)K.pm(c,FL[(Math.floor(T*12)+j)%3],BLU,pts[j][0],pts[j][1]-5,1);
  for(const f of p.forks){if(prog<f.j+.5)continue;const q=pts[f.j],d=Math.atan2(ly-P.y,lx-P.x)+f.s*(.7+f.b*.5),m1=[q[0]+Math.cos(d)*f.l*.55,q[1]+Math.sin(d)*f.l*.44],m2=[m1[0]+Math.cos(d+f.s*.5)*f.l*.5,m1[1]+Math.sin(d+f.s*.5)*f.l*.4],bp=clamp((prog-f.j)*1.4,0,2);c.globalAlpha=b*.7*fade;polyTo(c,[q,m1,m2],bp,BLU[0],4,2);c.globalAlpha=b*fade;polyTo(c,[q,m1,m2],bp,BLU[2],2,2);}
  if(t<GROW){const i0=Math.min(N,Math.floor(prog)),hp=pts[i0],nx=pts[Math.min(N,i0+1)],fr=prog-Math.floor(prog),hx=hp[0]+(nx[0]-hp[0])*fr,hy=hp[1]+(nx[1]-hp[1])*fr;c.globalAlpha=b*.5;disc(c,hx,hy,9,BLU[2]);c.globalAlpha=b;disc(c,hx,hy,5,BLU[3]);pxR(c,hx,hy,4,BLU[4]);}
  else{const u=c01((t-GROW)/TEL);c.globalAlpha=b*(.25+.35*u);disc(c,lx,ly,R*(.45+.35*u),BLU[2]);c.globalAlpha=b*(.5+.5*u);disc(c,lx,ly,R*.28*u+3,BLU[3]);c.globalAlpha=b*fade;for(let q=0;q<24;q+=2)arcDash(c,lx,ly,R,q*TAU/24+t*2,(q+1)*TAU/24+t*2,pulse?BLU[3]:BLU[2]);for(let q=0;q<6;q++){const d=q/6*TAU+.4,l=R*.6*u;line(c,lx,ly,lx+Math.cos(d)*l,ly+Math.sin(d)*l*.62,BLU[1],4,2);line(c,lx,ly,lx+Math.cos(d)*l,ly+Math.sin(d)*l*.62,BLU[3],2,2);}}
  c.globalAlpha=b;}
 function pillarGround(c,T,p){const t=T-p.tE;if(t<0||t>1.5)return;const x=p.e.x,y=p.e.y,b=c.globalAlpha,rk=outQ(t/.3),fade=1-c01(t/.36);
  if(t<.36){c.globalAlpha=b*fade;const r=6+(R*1.18-6)*rk;ring(c,x,y,r,FIRE[4],3);ring(c,x,y,Math.max(2,r-3),FIRE[3],3);ring(c,x,y,Math.max(2,r-7),FIRE[2],3);ring(c,x,y,Math.max(2,r-11),FIRE[1],2);}
  if(t<.2){c.globalAlpha=b*(1-t/.2)*.9;disc(c,x,y,R*(.55+t*3),FIRE[3]);c.globalAlpha=b*.85*(1-t/.2);disc(c,x,y,R*(.3+t*2)*WB,'#ffffff',.7);c.globalAlpha=b*.5*(1-t/.2);disc(c,x,y,R*(.3+t*2)*WB*1.25,'#f4f0e8',.7);}
  c.globalAlpha=b*.4*(1-c01(t/.7));disc(c,x,y,R*.9,FIRE[1]);c.globalAlpha=b;}
 const zoneF=(T,p)=>{const t=T-p.tE;return t<0||t>DUR?0:Math.min(1,t/.15)*(1-c01((t-(DUR-.5))/.5));};
 function zoneGround(c,T,p){const f=zoneF(T,p);if(f<=0)return;const b=c.globalAlpha,zx=p.e.x,zy=p.e.y,sd=p.zseed,t=T;
  c.globalAlpha=b*.55*f;disc(c,zx,zy,ZR+4,'#0e0504');disc(c,zx+3,zy+1,ZR-3,'#1e0a06');disc(c,zx-4,zy-1,ZR*.7,'#1e0a06');
  c.globalAlpha=b*(.2+.08*Math.sin(t*9))*f;disc(c,zx,zy,ZR*.85,FIRE[2]);c.globalAlpha=b*f;
  for(let q=0;q<8;q++){const d=hsh(sd+q)*TAU,l0=ZR*(.15+hsh(sd,q)*.2),l1=ZR*(.55+hsh(q,sd)*.4),hot=Math.sin(t*8+q*2)>-.2,mx=zx+Math.cos(d+.35)*(l0+l1)*.55,my=zy+Math.sin(d+.35)*(l0+l1)*.55*.62,br=[[zx+Math.cos(d)*l0,zy+Math.sin(d)*l0*.62],[mx,my],[zx+Math.cos(d)*l1,zy+Math.sin(d)*l1*.62]];polyTo(c,br,2,FIRE[0],4,2);polyTo(c,br,2,hot?FIRE[3]:FIRE[2],2,2);}
  for(let q=0;q<14;q++){const d=hsh(q*1.7,sd)*TAU,r=ZR*(.85+.2*hsh(q,3));if(Math.sin(t*7+q*3)>0)pxR(c,zx+Math.cos(d)*r,zy+Math.sin(d)*r*.62,2,q%2?FIRE[3]:FIRE[2]);}
  c.globalAlpha=b;}
 function zoneAir(c,T,p){const f=zoneF(T,p);if(f<=0)return;const b=c.globalAlpha,zx=p.e.x,zy=p.e.y,sd=p.zseed,t=T,cnt=Math.max(5,Math.round(ZR/5));
  for(let q=0;q<cnt;q++){const d=hsh(sd,q*2.3)*TAU,r=Math.sqrt(hsh(q*1.3,sd))*ZR*.88,ph=(t*(1.1+hsh(q)*.7)+hsh(q,9))%1,sc=ph<.7?2:1;c.globalAlpha=b*Math.min(1,ph*7)*(1-ph*ph*ph)*f;K.pm(c,(q+Math.floor(t*10))%3?'fS':FL[q%3],FIRE,zx+Math.cos(d)*r,zy+Math.sin(d)*r*.62-6*sc-ph*3,sc);}
  c.globalAlpha=b;}
 function pillarAir(c,T,p){const t=T-p.tE;if(t<0||t>.62)return;const b=c.globalAlpha,x=p.e.x,y0=p.e.y+2,hk=outQ(t/.13),lk=c01((t-.28)/.3),Hh=86*hk*(1-lk*.9),Wd=R*.75*CHUNK*(1-lk*.7),bucket=Math.floor(t*22);if(Hh<4)return;
  const row=(hw,yy,col)=>{const w=Math.max(0,Math.round(hw/2)*2);if(w>0){c.fillStyle=col;c.fillRect(Math.round(x)-w,Math.round(y0-yy-2),w*2,2);}};
  for(let yy=0;yy<Hh;yy+=2){const u=yy/Hh,hw=Wd*.5*(1+.5*(1-u)**3-.5*u)+(hsh(yy*.37,bucket)-.5)*5*(.4+u);row(hw+3,yy,FIRE[0]);row(hw+1,yy,FIRE[1]);row(hw*.84,yy,FIRE[2]);if(u<.85)row(hw*.56,yy,FIRE[3]);if(u<.6)row(hw*.24,yy,FIRE[4]);}
  c.globalAlpha=b*(1-lk);for(let i=0;i<7;i++){const u=.1+hsh(i*3.1)*.8,side=i%2?1:-1;K.pm(c,FL[(i+bucket)%3],FIRE,x+side*(Wd*.5*(1.1-.5*u)+hsh(i,2)*7),y0-Hh*u-8,2);}
  const rt=(12+R*.2)*CHUNK*(.6+.4*hk)*(1-lk*.6),cy=y0-Hh;c.globalAlpha=b;disc(c,x,cy,rt+3,FIRE[0],.85);disc(c,x,cy,rt,FIRE[1],.85);disc(c,x,cy+1,rt*.8,FIRE[2],.85);disc(c,x,cy+2,rt*.55,FIRE[3],.85);disc(c,x,cy+3,rt*.25,FIRE[4],.85);
  c.globalAlpha=b*(1-lk);for(let i=0;i<4;i++)K.pm(c,FL[(bucket+i)%3],FIRE,x+(i-1.5)*9,cy-rt-6-hsh(i,bucket)*8,i===1||i===2?3:2);
  c.globalAlpha=b*(1-lk*.6);for(let i=0;i<9;i++){const d=t*14+i*.9,yy=((t*1.9+i/9)%1)*Hh;pxR(c,x+Math.cos(d)*Wd*.6,y0-yy+Math.sin(d)*3,2,i%2?FIRE[4]:FIRE[3]);}
  if(t<.24){c.globalAlpha=b*.8*(1-t/.24);disc(c,x,y0-6,R*(.5+2.2*t)*1.1,'#ffffff',.7);}
  c.globalAlpha=b;}
 function draw(c,e,age,opt={}){
  const targets=e?.targets??e?.points,cam=opt.camera??{x:0,y:0};
  if(closed||!c||!point(e?.origin)||!Array.isArray(targets)||targets.length<1||targets.length>16||!targets.every(point)||!Number.isFinite(age)||age<0||age>=presentationDuration||!point(cam)||opt.hidden||opt.ghost||opt.reduceMotion||opt.alpha===0||opt.alpha!==undefined&&(!Number.isFinite(opt.alpha)||opt.alpha<0||opt.alpha>1)||!live()||!['ground','above',undefined].includes(opt.layer))return false;
  if(!['initial','followup',undefined].includes(opt.presentationVariant??e?.presentationVariant))return false;
  const k=e.origin.x+','+e.origin.y+'|'+targets.map(p=>p.x+','+p.y).join(';');
  if(!sim||k!==key||age<sim.t-1/60){key=k;sim=newSim(plan(e.origin,targets,e.orderedTargets));}
  stepSim(sim,age);const pl=sim.pl,P=pl.origin;
  const charge=point(opt.auraOrigin)?opt.auraOrigin:P;
  c.save();try{c.globalAlpha*=opt.alpha??1;c.translate(-cam.x,-cam.y);
   if(opt.layer!=='above'){auraGround(c,age,charge);auraFlames(c,age,charge,false);for(const p of pl.per){crack(c,age,P,p);pillarGround(c,age,p);zoneGround(c,age,p);}}
   if(opt.layer!=='ground'){auraFlames(c,age,charge,true);const b=c.globalAlpha;for(const q of sim.puffs){const u=q.t/q.life;c.globalAlpha=b*.5*Math.min(1,u*8)*(1-u);K.pm(c,'puff',q.P,q.x,q.y,Math.min(3,1+(u>.55?2:u>.25?1:0)));}c.globalAlpha=b;for(const p of pl.per){pillarAir(c,age,p);zoneAir(c,age,p);}for(const q of sim.parts){c.globalAlpha=b*Math.min(1,(q.life-q.t)/q.life*1.6);if(q.pm)K.pm(c,q.pm,q.P,q.x,q.y,q.s);else pxR(c,q.x,q.y,q.s,q.col);}c.globalAlpha=b;}
  }finally{c.restore();}
  return true;
 }
 return Object.freeze({draw,inspect:()=>({enabled:true,targets:sim?sim.pl.per.length:0,particles:sim?sim.parts.length:0}),dispose(){closed=true;K.dispose();sim=null;}});
}
