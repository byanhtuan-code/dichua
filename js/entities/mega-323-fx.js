/* Mega 323 (Camerupt) eruption effect: classic-script port of the accepted r7v41 FINAL module (reports/mega-m2-323-r7v41-20261114/effect.mjs, sha256 c50c444f29666425be4f8111873e37cffdc08a007277df4b3eb7fe68ae9cf323).
   Presentation only: no combat, damage, data or provider calls; every number it draws comes from the cast event the caller builds. Differences from the source module,
   all mechanical: no ES import/export, the shared effect-light import replaced by the inline lightGlow()/inlineLight() below (same gradient math, drawn onto the effect
   context), and the 50 embedded RGBA sprites moved to assets/mega-signatures/signature-323.json (unchanged bytes, sha pinned in signature-323.manifest.json).
   The draw geometry is screen pixels measured at camera scale 3.2; G.MegaSignatureFX maps world units to it (K = 3.2) so the picture is identical at that scale. */
G.Mega323FX = (() => {
// (the source flags enabled/registered/nativeReady/installed are not part of the in-game port; the feature flag is the Mega signature binding itself)
const dex=323,duration=2.6;
// S: the 1x scale factor for sizes only (positions stay in frame pixels).
const S=3.6; // crater scale: anchor is the controller's ~500 px (518 px here); the reference measurement is in the report
const SP=3.0; // pillar scale: r7v5 proportions, heavier so it reads at 1x on the 518 px crater
// Eyedropped from the reference recording (see PALETTE-EYEDROP.json; literal pixels).
const PAL=Object.freeze({"mound":"#4a3314","mound2":"#3d3511","interior":"#45341a","rim":"#615432","cream":"#dac9a4","crack":"#dfcab3","flame":"#dc8515","flameHot":"#ffcb7f","white":"#ffffff","void":"#1b1206","rock":"#2b2110","rockLight":"#7a6a44"});
const clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x);},up=(t,a,b)=>smooth((t-a)/(b-a)),down=(t,a,b)=>1-up(t,a,b),TAU=Math.PI*2;
const color=(hex,a)=>'rgba('+[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(',')+','+clamp(a)+')';
const DEBRIS_AT=[[-.55,.08],[-.15,-.3],[.25,-.42],[.6,-.12],[.05,.14],[.78,.12]],SLOT_AT=[[-.5,-.74],[-.05,-.86],[.45,-.78],[.85,-.62],[.95,-.2],[.2,-.62]];
const clusterCenter=(x,y,seed,k)=>({x:x+DEBRIS_AT[k%6][0]*RX+(rnd(k,seed+40)-.5)*RX*.08,y:y+DEBRIS_AT[k%6][1]*RY+(rnd(k,seed+41)-.5)*RY*.08});
const slotCenter=(x,y,k)=>({x:x+SLOT_AT[k%6][0]*RX,y:y+SLOT_AT[k%6][1]*RY});
const mix=(a,b,t)=>'#'+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-t)+parseInt(b.slice(i,i+2),16)*t).toString(16).padStart(2,'0')).join('');
const rnd=(i,k)=>{const n=Math.sin(i*127.1+k*311.7)*43758.5453;return n-Math.floor(n);};
let SPRITE_DATA=null;/* the 50 sprites: assets/mega-signatures/signature-323.json, loaded by G.MegaSignatureFX and handed over with setSprites() */

// r7v22: hand-drawn artist masters (reports/mega-323-masters-20261114), embedded as raw RGBA; one art pixel = AP canvas px.
const AP=6.4;let SPR=null;
function sprites(factory){if(SPR)return SPR;SPR={};for(const [k,[w,h,b64]] of Object.entries(SPRITE_DATA)){const bin=atob(b64),px=new Uint8ClampedArray(w*h*4);for(let i=0;i<px.length;i++)px[i]=bin.charCodeAt(i);if(/grass-cut|grass-tuft/.test(k)){for(let i=0;i<px.length;i+=4){if(px[i+3]<8)continue;const l=(px[i]+px[i+1]+px[i+2])/3,t=Math.min(1,l/150);px[i]=Math.round(40+30*t);px[i+1]=Math.round(110+60*t);px[i+2]=Math.round(40+25*t);}}if(/debris-pile-red/.test(k)){const W=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&px[(y*w+x)*4+3]>8&&px[(y*w+x)*4]>225&&px[(y*w+x)*4+1]>225&&px[(y*w+x)*4+2]>200,mark=[];for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(W(x,y)&&(W(x-1,y)+W(x+1,y)+W(x,y-1)+W(x,y+1))>=2)mark.push((y*w+x)*4);for(const i of mark){px[i]=226;px[i+1]=190;px[i+2]=140;}}if(false){const kr=/debris-pile/.test(k)?1.5:1.25,ar=/debris-pile/.test(k)?30:14;for(let i=0;i<px.length;i+=4){if(px[i+3]<8)continue;const r=px[i],g=px[i+1],b=px[i+2];if(r>200&&g>200)continue;px[i]=Math.min(255,r*kr+ar);px[i+1]=Math.min(255,g*1.08+4);px[i+2]=Math.min(255,b*.9);}}const c=factory(w,h);c.getContext('2d').putImageData(new ImageData(px,w,h),0,0);SPR[k]=c;}return SPR;}
function spr(c,name,x,y,sc=1,a=1,add=false){const im=SPR[name];if(!im||a<.01)return;c.save();c.imageSmoothingEnabled=false;c.globalAlpha*=clamp(a);if(add)c.globalCompositeOperation='lighter';const w=im.width*AP*sc,h=im.height*AP*sc;c.drawImage(im,Math.round(x-w/2),Math.round(y-h/2),Math.round(w),Math.round(h));c.restore();}
function smallFlame(c,k,x,y,t,a,sc=1,glow=true){const v=1+(k%8),ph=Math.sin(t*(8+k%5)+k*2.3),by=y-ph*AP*.6*sc;if(glow)spr(c,'fire-glow-19x19-additive',x,by,.8*sc,a*.4,true);spr(c,'flame-small-'+v,x,by,sc*(1+.08*ph),a);}
const disabled=Object.freeze({draw:()=>false,dispose(){},inspect:()=>({enabled:false})});
// Largest footprint of one blast around its centre (outer shadow ring 1.14 * 72 + stroke) and API light planes.
const RX=72*S,RY=38*S,EX=86*S,EY=48*S;
// Clamp crater centres by their footprint. Field rings and falling embers can clip at the scene edge.
const keep=(p,W,H)=>({x:Math.max(EX,Math.min(W-EX,p.x)),y:Math.max(EY,Math.min(H-EY,p.y))});
const keepO=(p,W,H)=>({x:Math.max(12,Math.min(W-12,p.x)),y:Math.max(70,Math.min(H-8,p.y))});
function ellStroke(c,x,y,rx,ry,w,hex,a){if(a<.002)return;c.save();c.strokeStyle=color(hex,a);c.lineWidth=w;c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.stroke();c.restore();}
function puff(c,x,y,rx,ry,a,hex){if(a<.002)return;c.save();c.translate(x,y);c.scale(1,ry/rx);const g=c.createRadialGradient(0,0,0,0,0,rx);g.addColorStop(0,color(hex,a*.9));g.addColorStop(.55,color(hex,a*.5));g.addColorStop(1,color(hex,0));c.fillStyle=g;c.beginPath();c.arc(0,0,rx,0,TAU);c.fill();c.restore();}
// Layered mound: dark dirt body, olive rim, nested rims, outer shadow ring, pale radial cracks; cream dust disc only while the blast is fresh.
function mound(c,x,y,s,a,fresh,seed){
 if(a<.004)return;const rx=RX*s,ry=RY*s;
 c.save();c.globalAlpha*=a;
 c.save();c.fillStyle=color('#261b0d',.62);c.beginPath();c.ellipse(x,y+2*S,rx*1.55,ry*1.55,0,0,TAU);c.fill();c.restore(); // dark outer ground
 ellStroke(c,x,y+2*S,rx*1.2,ry*1.2,4.2*S,PAL.flame,.75);ellStroke(c,x,y+2*S,rx*1.31,ry*1.31,5*S,PAL.cream,.55);ellStroke(c,x,y+2*S,rx*1.42,ry*1.42,3.6*S,'#7a3a12',.75);ellStroke(c,x,y+2*S,rx*1.51,ry*1.51,2.6*S,PAL.cream,.4); // layered outer ring
 ellStroke(c,x,y+2*S,rx*1.14,ry*1.14,3*S,PAL.mound2,.45);                         // outer shadow ring
 c.save();c.translate(x,y);c.scale(1,ry/rx);const g=c.createRadialGradient(0,0,rx*.1,0,0,rx);g.addColorStop(0,color(PAL.interior,.92));g.addColorStop(.7,color(PAL.mound,.92));g.addColorStop(1,color(PAL.mound2,.95));c.fillStyle=g;c.beginPath();c.arc(0,0,rx,0,TAU);c.fill();c.restore();
 ellStroke(c,x,y,rx,ry,1.7*S,PAL.flame,.92);
 c.save();c.fillStyle=color(PAL.mound2,.97);c.beginPath();c.ellipse(x,y,rx*.92,ry*.92,0,0,TAU);c.fill();c.restore(); // dark brown ring
 c.save();c.translate(x,y);c.scale(1,ry/rx);{const g3=c.createRadialGradient(0,0,0,0,0,rx*.8);const dk=.45+.55*(1-fresh);g3.addColorStop(0,color(mix('#d8c8a0','#7c6540',dk),.97));g3.addColorStop(.6,color(mix('#b79f72','#4e3a1e',dk),.97));g3.addColorStop(1,color(mix('#6a5230','#2e2012',dk),.97));c.fillStyle=g3;c.beginPath();c.arc(0,0,rx*.8,0,TAU);c.fill();}c.restore(); // beige earth floor
 ellStroke(c,x,y,rx*.94,ry*.94,1.5*S,PAL.crack,.35);                              // thin pale inner line
 ellStroke(c,x,y,rx*.66,ry*.66,2.2*S,PAL.rim,.6);                                 // nested rim
 ellStroke(c,x,y,rx*.4,ry*.4,1.5*S,PAL.crack,.3);
 c.lineCap='square';
 for(let i=0;i<11;i++){const q=i/11*TAU+rnd(i,seed)*.5,r0=rx*(.12+rnd(i,seed+1)*.12),r1=rx*(.65+rnd(i,seed+2)*.25);
  for(const [w,hex] of [[3,'#3d3511'],[1.5,'#8a7448']]){c.strokeStyle=color(hex,.86);c.lineWidth=w;c.beginPath();
   for(let j=0;j<5;j++){const r=r0+(r1-r0)*j/4,aq=q+(j%2?.10:-.08);const xx=x+Math.cos(aq)*r,yy=y+Math.sin(aq)*r*ry/rx;if(j)c.lineTo(xx,yy);else c.moveTo(xx,yy);}c.stroke();}
 }
 for(let k=0;k<24;k++){const q=rnd(k,seed+71)*TAU,r=rx*(.15+.68*rnd(k,seed+72));
  const xx=x+Math.cos(q)*r,yy=y+Math.sin(q)*r*ry/rx,z=3+7*rnd(k,seed+73);c.fillStyle=k%4?PAL.rock:PAL.flameHot;c.fillRect(Math.round(xx/3)*3,Math.round(yy/3)*3,z,z*.7);}
 if(fresh>.002)ellStroke(c,x-rx*.05,y+ry*.02,rx*.78,ry*.78,10*S,PAL.cream,fresh*.8);
 if(fresh>.002){c.save();c.translate(x-rx*.08,y+ry*.05);c.scale(1,ry/rx);const g2=c.createRadialGradient(0,0,0,0,0,rx*.78);g2.addColorStop(0,color(PAL.cream,fresh*.8));g2.addColorStop(.7,color(PAL.cream,fresh*.6));g2.addColorStop(1,color(PAL.cream,0));c.fillStyle=g2;c.beginPath();c.arc(0,0,rx*.78,0,TAU);c.fill();c.restore();}
 c.restore();
}
// Fire: small teardrop flames (3-5 px wide), soft round sparks and short streaks (no square confetti).

// Cloud built from a few overlapping pixel lumps, heavy at the lower right; no ellipse gradients, no hanging fringe.
function cloud(c,x,y,v,a,seed,tt=0){
 if(v<=.02)return;const px=6,sh=1-.35*up(tt,.7,1.9);
 // one very heavy lump at the lower right bleeding to the bottom, mid lumps around it, small shards on the left; three tones plus a beige underside
 const L=[[.0,.4,.5,.56],[-.34,.22,.3,.38],[.36,.46,.28,.3],[-.1,-.04,.24,.26],[-.52,.4,.2,.26]];
 const lumps=L.map(([ox,oy,rx,ry],i)=>[ox*RX*sh+(rnd(i,seed)-.5)*RX*.06,oy*RY*sh,rx*RX*sh*(.92+.16*rnd(i,seed+1)),ry*RY*sh*(.92+.16*rnd(i,seed+2))]);
 for(let i=0;i<5;i++)lumps.push([(-.8+.6*rnd(i,seed+3))*RX*sh,(rnd(i,seed+4)-.4)*RY*.8,RX*(.05+.06*rnd(i,seed+5)),RY*(.06+.08*rnd(i,seed+6))]);
 c.save();c.globalAlpha*=clamp(a*v*1.6);
 for(let yy=-RY*1.1;yy<RY*1.7;yy+=px)for(let xx=-RX*1.15;xx<RX*1.3;xx+=px){
  let inside=false,below=false,dmin=9;
  for(const [ox,oy,rx,ry] of lumps){const j=1+(rnd(Math.round(xx/px)*7+Math.round(yy/px),seed+9)-.5)*.75,d=((xx-ox)/rx)**2+((yy-oy)/ry)**2;if(d<j){inside=true;dmin=Math.min(dmin,d/j);}}
  if(!inside)continue;
  if(dmin>.7&&rnd(Math.round(xx/px)*5+Math.round(yy/px)*13,seed+12)<.4)continue;
  for(const [ox,oy,rx,ry] of lumps){if(((xx-ox)/rx)**2+((yy+px-oy)/ry)**2<1){below=true;break;}}
  const lit=xx/RX*.45+yy/RY*.45+(rnd(Math.round(xx/px)*3+Math.round(yy/px),seed+11)-.5)*.3;
  c.fillStyle=below?(dmin>.55?'#e6d8b8':PAL.white):(dmin>.8?'#e0dce8':lit>.38?'#cfcbd9':lit>.12?'#ebe8f1':PAL.white);
  c.fillRect(Math.round((x+xx)/px)*px,Math.round((y+yy)/px)*px,px,px);
 }
 c.restore();
}
// Broken rising ember column; central tongues lift above the ragged cloud.
function fallingEmbers(c,x,y,h,a,seed){
 // Scattered falling embers, no filled or scanline cone. h is the current fall clock.
 if(a<.004||h<=0)return;c.save();c.globalAlpha*=clamp(a);
 for(let k=0;k<28;k++){const phase=(h*.008+rnd(k,seed))%1;
  const xx=x+(rnd(k,seed+1)-.5)*RX*2.2,yy=y-RY*4.7+phase*RY*4.9;
  if(k%3===0){c.fillStyle=PAL.flame;c.fillRect(Math.round(xx/4)*4+4,Math.round(yy/4)*4+4,4,5);}
  else {const bx=Math.round(xx/3)*3,by=Math.round(yy/3)*3;
      c.fillStyle=PAL.flame;c.fillRect(bx-5,by-12,11,18);c.fillRect(bx,by-20,4,10);
   c.fillStyle=PAL.flameHot;c.fillRect(bx-2,by-6,5,12);
  }
 }c.restore();
}
// Debris: angular brown chunks thrown out of the crater, falling back as they age.
function debris(c,x,y,t,a,seed){
 // Six dense debris clusters inside the crater: dark brown chunks with orange pieces, bright fire pixels and flames at each centre.
 if(a<.02||t<.02)return;
 const cols=['#1e1409','#241a0c','#2b2110','#3a2814','#4a3314','#3a2814','#241a0c','#5a3a18','#f4efe6',PAL.flameHot],NC=6;
 for(let k=0;k<340;k++){
  const cc=clusterCenter(x,y,seed,k%NC),lx=cc.x+(rnd(k,seed)-.5)*RX*.42,ly=cc.y+(rnd(k,seed+1)-.5)*RY*.44;
  const fly=clamp(t/(.35+.5*rnd(k,seed+5))),arc=Math.sin(fly*Math.PI)*RY*(.7+1.3*rnd(k,seed+6));
  const px=x+(lx-x)*fly,py=y-RY*.2+(ly-y+RY*.2)*fly-arc;
  const s=Math.round((1.8+rnd(k,seed+2)*4)*S),kind=Math.floor(rnd(k,seed+8)*10);
  c.save();c.globalAlpha*=clamp(a*up(t,.02,.07));
  c.fillStyle=color(cols[kind],.97);
  c.beginPath();c.moveTo(px-s,py);c.lineTo(px+s*.3,py-s*.8);c.lineTo(px+s,py+s*.2);c.lineTo(px-s*.2,py+s*.9);c.closePath();c.fill();
  if(kind<3){c.fillStyle=color(PAL.flame,.8);c.fillRect(Math.round(px-s*.3),Math.round(py-s*.1),s*.45,s*.35);}
  c.restore();}
 if(t>.25)for(let cI=0;cI<NC;cI++){const cc=clusterCenter(x,y,seed,cI),fa=clamp(a)*up(t,.25,.4)*.97;
  for(let k=0;k<5;k++){const fl=.6+.4*Math.sin(t*14+(cI*5+k)*2.1);flame(c,cc.x+(rnd(k,seed+50+cI)-.5)*RX*.18,cc.y+(rnd(k,seed+60+cI)-.5)*RY*.16,(9+8*rnd(k,seed+22))*S*.5*fl,(1.8+1.3*rnd(k,seed+23))*S*.5,fa,k%2?PAL.flame:PAL.flameHot);}
  for(let k=0;k<7;k++){c.fillStyle=color(k%3?PAL.flameHot:PAL.white,fa);c.fillRect(Math.round(cc.x+(rnd(k,seed+70+cI)-.5)*RX*.22),Math.round(cc.y+(rnd(k,seed+80+cI)-.5)*RY*.22),2*S,2*S);}}
}
function flame(c,x,y,h,w,a,hex){if(a<.004)return;c.save();c.globalAlpha*=clamp(a);c.fillStyle=hex;c.beginPath();c.moveTo(x-w,y);c.bezierCurveTo(x-w*1.1,y-h*.45,x-w*.2,y-h*.7,x,y-h);c.bezierCurveTo(x+w*.3,y-h*.6,x+w*1.2,y-h*.45,x+w,y);c.closePath();c.fill();c.restore();}
function spark(c,x,y,r,a,hex){if(a<.004)return;c.save();c.globalAlpha*=clamp(a);c.fillStyle=hex;c.beginPath();c.arc(x,y,r,0,TAU);c.fill();c.restore();}
function streak(c,x,y,dx,dy,w,a,hex){if(a<.004)return;c.save();c.lineCap='round';c.strokeStyle=color(hex,a);c.lineWidth=w;c.beginPath();c.moveTo(x,y);c.lineTo(x+dx,y+dy);c.stroke();c.restore();}
function zig(c,x,y,q,len,a){if(a<.004)return;c.save();c.lineCap='round';c.lineJoin='round';c.strokeStyle=color(PAL.white,a);c.lineWidth=1.8;c.beginPath();c.moveTo(x,y);let px=x,py=y;for(let k=1;k<=3;k++){const l=len*k/3,j=(k%2?1:-1)*3;px=x+Math.cos(q)*l-Math.sin(q)*j;py=y+Math.sin(q)*l*.8+Math.cos(q)*j;c.lineTo(px,py);}c.stroke();c.restore();}
// The effect-light helpers this effect used (radialGlow, auraRing, bloom), inlined: the same radial-gradient math as the shared soft-light pass, drawn straight onto the
// effect context under its current transform (no offscreen light surface, no shared render system). Same blends ('lighter'/'screen'), same stops, same bloom steps.
function lightGlow(c,v,ring){
 const rx=v.radiusX??v.radius,ry=v.radiusY??v.radius,alpha=v.alpha??.25,falloff=v.falloff??2;
 if(![v.x,v.y,rx,ry,alpha,falloff].every(Number.isFinite)||rx<=0||ry<=0||alpha<=0||alpha>1||typeof v.color!=='string'||!/^#[0-9a-f]{6}$/i.test(v.color))return false;
 const rgb=[1,3,5].map(i=>parseInt(v.color.slice(i,i+2),16)),g=c.createRadialGradient(0,0,0,0,0,1);let pts;
 if(ring){const width=v.width??Math.min(rx,ry)*.2,span=Math.min(1,width/Math.min(rx,ry)),peak=1-span/2,inner=Math.max(0,1-span);pts=[[0,0],[inner,0],[(inner+peak)/2,alpha*.5],[peak,alpha],[(peak+1)/2,alpha*.4],[1,0]];}
 else pts=[0,.125,.25,.375,.5,.625,.75,.875,1].map(t=>[t,alpha*Math.pow(1-smooth(t),falloff)]);
 for(const [at,a] of pts)g.addColorStop(at,'rgba('+rgb.join(',')+','+a+')');
 c.save();try{c.translate(v.x,v.y);c.scale(rx,ry);c.globalCompositeOperation=v.blend==='screen'?'screen':'lighter';c.globalAlpha=1;c.fillStyle=g;c.fillRect(-1,-1,2,2);}finally{c.restore();}
 return true;
}
function inlineLight(){
 return Object.freeze({
  frame(ctx,layer,build){
   const L=Object.freeze({
    radialGlow:v=>lightGlow(ctx,v,false),auraRing:v=>lightGlow(ctx,v,true),
    bloom:v=>{const count=v.steps??3,spread=v.spread??.5;if(!Number.isInteger(count)||count<2||count>8||!Number.isFinite(spread)||spread<0||spread>2)return false;
     for(let i=count-1;i>=0;i--)lightGlow(ctx,{...v,radiusX:(v.radiusX??v.radius)*(1+i*spread),radiusY:(v.radiusY??v.radius)*(1+i*spread),alpha:Math.min(.25,v.alpha/count)*(1-i/(count*1.25))},false);
     return true;}
   });
   try{build(L);}catch{return false;}
   return true;
  },
  dispose(){},inspect:()=>Object.freeze({enabled:true,inline:true})
 });
}
function createEruptionStyle(options={}){
 if(options.enabled!==true)return disabled;
 const validate=options.validate??(()=>true);if(typeof validate!=='function')throw Error('VALIDATOR_REQUIRED');
 const ownLight=false;sprites(options.canvasFactory??((w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;}));
 const light=inlineLight();
 function draw(ctx,e,age,o={}){
  if(!ctx||!e||!Number.isFinite(age)||age<0||age>=duration||!Array.isArray(e.targets)||!e.targets.length||e.targets.length>16||!e.targets.every(p=>p&&[p.x,p.y].every(Number.isFinite))||o.hidden||o.ghost||o.reduceMotion||o.alpha===0||o.alpha!==undefined&&(!Number.isFinite(o.alpha)||o.alpha<0||o.alpha>1)||!validate())return false;
  const W=o.width??ctx.canvas.width,H=o.height??ctx.canvas.height,a=o.alpha??1,origin=keepO(e.origin&&Number.isFinite(e.origin.x)&&Number.isFinite(e.origin.y)?e.origin:{x:W/2,y:H/2},W,H);
  const T=e.targets.slice(0,5).map(p=>keep(p,W,H));
  // Timeline: telegraph 0-0.30, staggered landing at 0.30+i*.07, blast 0.30-0.95, mounds persist, all gone by 2.55. Residue of the previous cast (offset mounds) fades by 0.9.
  const fadeAll=down(age,2.48,2.60);
  const nodes=T.map((p,i)=>{const t=age-(.30+i*.07);return{p,i,t,tele:up(age,0,.06)*down(age,.24+i*.07,.32+i*.07),landed:t>=0,grow:.4+.6*up(t,0,.12),ma:up(t,0,.05)*fadeAll,fresh:down(t,.18,.75)};});
  const residue=T.map((p,i)=>({p:keep({x:p.x+(i%2?28:-30)*S,y:p.y+(i%3?12:-14)*S},W,H),i,a:o.residue===true?.8*down(age,.30,.92):0}));
  const wantGround=!o.layer||o.layer==='ground', wantArt=!o.layer||o.layer!=='ground';
  if(wantGround)light.frame(ctx,'ground',L=>{
   for(const n of nodes){
    if(n.tele>0)L.auraRing({x:n.p.x,y:n.p.y,radiusX:44*S,radiusY:20*S,width:2*S,color:PAL.flame,alpha:.5*n.tele*a,blend:'screen'});
    if(n.landed){const glow=up(n.t,0,.1)*down(n.t,.35,1.1);
     L.radialGlow({x:n.p.x,y:n.p.y,radiusX:76*S,radiusY:40*S,color:PAL.flame,alpha:.10*glow*a});}
   }
  });

  ctx.save();try{ctx.globalAlpha*=a;
   // Residue mounds (previous cast), then fresh mounds: dark layers go down first.
   // controller 22:17: a pillar, debris and a white impact flash so peak/decay are not flat discs
   // Persistent dotted ring web. It is presentation only, never a damage radius.
   let pi2=0;for(const p of [origin,...T]){const pj=pi2++;
    [RX*.55,RX*.95,RX*1.35].forEach((radius0,ri)=>{
     const end=[1.45,1.85,2.25][ri]+.2*rnd(pj,ri+40),w=up(age,.02+ri*.04,.14+ri*.05)*down(age,end-.55,end);if(w<=.01)return;
     const radius=radius0*(.88+.28*rnd(pj*3+ri,41)),ratio=.55*(.82+.3*rnd(pj*3+ri,42)),tilt=(rnd(pj*3+ri,43)-.5)*.18;
     const count=Math.ceil(radius*.4);
     for(let k=0;k<count;k++){if(rnd(k+ri*700+pj*77,44)<.14)continue;
      const q=k/count*TAU,rj=radius*(1+(rnd(k+ri*700,45)-.5)*.07),ex=Math.cos(q)*rj,ey=Math.sin(q)*rj*ratio;
      const xx=Math.round((p.x+ex*Math.cos(tilt)-ey*Math.sin(tilt))/3)*3,yy=Math.round((p.y+ex*Math.sin(tilt)+ey*Math.cos(tilt))/3)*3,al=w*(.7+.3*rnd(k+ri*700,46)),big=rnd(k,47)>.4;
      ctx.fillStyle=color(PAL.rock,al);ctx.fillRect(xx,yy,big?12:9,big?8:6);ctx.fillStyle=color(PAL.flame,al);ctx.fillRect(xx+2,yy+1,big?8:5,big?4:3);}
    });}
   // Telegraph: dotted orange ring (thin) and soft falling embers.
   for(const n of nodes){if(n.tele<=0)continue;const {p}=n;ctx.fillStyle=color(PAL.flame,n.tele*.85);for(let k=0;k<26;k++){const q=k/26*TAU+age*1.6;ctx.fillRect(Math.round(p.x+Math.cos(q)*44*S)-2*S,Math.round(p.y+Math.sin(q)*20*S)-2*S,4*S,4*S);}
    for(let k=0;k<5;k++){const fl=((age*2.4+k*.2)%1),ex=p.x+(rnd(k,n.i+11)-.5)*50*S,ey=p.y-46*S+fl*44*S;spark(ctx,ex,ey,1.7*S,n.tele*(.3+.6*fl),k%2?PAL.flame:PAL.flameHot);}}
   // Caster spit: flames/sparks rising from the origin during the telegraph.
   for(let i=0;i<14;i++){const life=clamp((age-i*.018)/.36);if(life<=0||life>=1)continue;const x=origin.x+(rnd(i,3)-.5)*28*S,y=origin.y-14*S-life*(24+rnd(i,4)*16)*S;if(i%3===0)flame(ctx,x,y,(7+rnd(i,5)*4)*S,2.4*S,(1-life)*.95,PAL.flame);else spark(ctx,x,y,1.8*S,(1-life)*.95,i%2?PAL.flameHot:PAL.flame);}
   // Blast fire, sparks, dust and the white star.
   for(const n of nodes){if(!n.landed)continue;const {p,t}=n;
    for(let k=0;k<18;k++){const life=clamp((t-k*.008)/1.05);if(life<=0||life>=1)continue;const q=k/18*TAU+rnd(k,n.i),r=(8+life*(20+rnd(k,n.i+7)*30))*S;const sx=p.x+Math.cos(q)*r,sy=p.y-4+Math.sin(q)*r*.5-life*12*S;if(k%3===0)streak(ctx,sx,sy,Math.cos(q)*5*S,Math.sin(q)*3*S,1.6*S,(1-life)*.9,PAL.flameHot);else spark(ctx,sx,sy,(1.5+rnd(k,n.i+9)*1.2)*S,(1-life)*.95,k%2?PAL.flame:PAL.flameHot);}
    const w=up(t,0,.03)*down(t,.07,.22);if(w>0){puff(ctx,p.x-RX*.5,p.y-RY*.45,17*S,15*S,w,PAL.white);for(let k=0;k<5;k++)zig(ctx,p.x-RX*.5,p.y-RY*.45,k/5*TAU+n.i,(16+rnd(k,n.i+13)*8)*S,w*.95);}}
   // r7v22 master layers: ring + beige disc + white blobs (blast), crossfading into dark ring + crater fill + debris piles; many small flames; host flame column; bold ellipses.
   for(const n of nodes){if(!n.landed)continue;const t=n.t,ma=n.ma,PSC=.65,p={x:n.p.x,y:n.p.y-RY*.12};
    const blast=up(t,0,.06)*down(t,1.0,1.6)*ma,crater=up(t,.9,1.7)*ma;
    const PY=p.y,PK=.765,PM=1.14; // pit 90% of r7v26 (LOCKED)
    const rx0=48*AP*PK,ry0=27*AP*PK;
    ctx.save();{ctx.beginPath();ctx.rect(0,0,W,H);for(const [i,[dx,dy]] of [[-1.5,.15],[-1.1,.15],[-1.1,.35],[-.8,.35],[-.8,.58],[-.55,.58],[-.55,.85],[-.3,.85],[-.3,1.15],[-.15,1.15],[-.15,1.7],[-1.5,1.7]].entries()){if(i)ctx.lineTo(p.x+dx*rx0,PY+dy*ry0);else ctx.moveTo(p.x+dx*rx0,PY+dy*ry0);}ctx.closePath();ctx.clip('evenodd');} // lower-left of the pit is covered by the grass
    {const step=(k,hex,w,al)=>{ctx.save();ctx.strokeStyle=color(hex,al*Math.max(blast,.8*crater*down(t,2.2,2.5)));ctx.lineWidth=w;ctx.beginPath();ctx.ellipse(p.x,PY,rx0*k,ry0*k,0,-2.9,2.05);ctx.stroke();ctx.restore();};{const seg=(a0,a1,k,hex,w,al)=>{ctx.save();ctx.strokeStyle=color(hex,al*blast);ctx.lineWidth=w;ctx.beginPath();ctx.ellipse(p.x,PY,rx0*k,ry0*k,0,a0,a1);ctx.stroke();ctx.restore();};seg(-2.9,-1.2,1.265,'#c9b88c',22,.92);seg(-1.2,.5,1.27,'#c9b88c',28,.92);seg(.5,2.05,1.262,'#c9b88c',24,.92);seg(-2.9,2.05,1.2,'#7a6644',3,.8);seg(-2.9,2.05,1.335,'#a8956a',4,.9);}step(1.19,'#2e1a0a',7.6,.85);step(1.08,PAL.flame,9,.95);}
    spr(ctx,'blast-rings-cream-orange-dark-96x54-gapleft',p.x,PY,PK,blast);spr(ctx,'blast-disc-beige-60x34',p.x,PY,PK,blast);
    const BL=[['blast-lump-white-left-18x14',-18,-3,1.0]];
    for(const [nm,bx,by,sa] of BL){const sh=1-.5*up(t,.5,1.3);spr(ctx,nm,p.x+bx*PM*AP*sh,PY+by*PM*AP*sh+up(t,.5,1.3)*3*AP,sh*1.5,blast*sa*up(t,0,.1));}
    spr(ctx,'blast-ring-dark-brown-96x56',p.x,PY,PK,crater);spr(ctx,'crater-brown-specked-80x44',p.x,PY,.92,crater);
    const PI=[['debris-pile-red-1-39x26',11,0],['debris-pile-red-2-34x23',-11.36,5]];
    {const wa=up(t,.3,.7)*down(t,2.0,2.4)*ma;ctx.save();ctx.fillStyle='#ffffff';ctx.globalAlpha*=clamp(wa);for(let k=0;k<40;k++){const q=rnd(k,n.i+70)*TAU,r=.15+.75*rnd(k,n.i+71),sx=p.x+(Math.cos(q)*r*28+(k%2?9:-6))*PM*AP*.8,sy=PY+(Math.sin(q)*r*14+3)*PM*AP*.8,sz=(rnd(k,n.i+72)<.75?1:2)*AP;ctx.fillRect(Math.round(sx/3)*3,Math.round(sy/3)*3,sz,sz);}ctx.restore();}
    ctx.restore();
    {const ga=up(t,.05,.2)*down(t,2.3,2.5)*ma;spr(ctx,'grass-tuft-pit-36x22',p.x-rx0*.6,PY+ry0*.95,.8,ga);spr(ctx,'grass-cut-1-30x16',p.x-rx0*.62,PY+ry0*.98,1.1,ga);spr(ctx,'grass-cut-2-22x13',p.x-rx0*.98,PY+ry0*.62,1.0,ga);spr(ctx,'blast-lump-white-lower-48x20',p.x+(-4)*PM*AP,PY+10*PM*AP,1.0*(1-.5*up(t,.5,1.3)),up(t,0,.1)*down(t,1.0,1.6)*ma);}
    PI.forEach(([nm,px,py],k)=>spr(ctx,nm,p.x+px*PM*AP,PY+py*PM*AP,1.0*(.6+.4*up(t,.25+k*.08,.7+k*.08)),up(t,.25+k*.08,.6+k*.08)*down(t,2.3,2.5)*ma)); // r7v39: piles drawn above the lower white mass
    /* r7v38: crater specks and chunks are baked into crater-brown-specked-80x44 (artist pass 7) */
    {const da=up(t,1.2,1.6)*down(t,2.3,2.5)*ma;if(da>.02)[['red',-20,-1,2.2],['dark',-8,7,2.6],['ember',3,-6,1.9],['red',16,3,2.4],['dark',24,-3,2.0],['red',6,9,2.2],['dark',-26,5,1.8]].forEach(([c,dx,dy,sc])=>spr(ctx,'crater-chunk-'+c+'-3x3',p.x+dx*PM*AP*.9,PY+dy*PM*AP*.9,sc,da));} // r7v41: a few more debris pieces (owner request 14.11)
    const fa=up(t,.08,.25)*down(t,2.2,2.5)*ma;
    for(let k=0;k<3;k++){const q=rnd(k,n.i+60)*TAU,r=Math.sqrt(rnd(k,n.i+61)),fx=p.x+Math.cos(q)*r*RX*.55,fy=p.y+Math.sin(q)*r*RY*.55,ap=fa*(.35+.65*up(t,.15+rnd(k,n.i+62)*.5,.5+rnd(k,n.i+62)*.5));smallFlame(ctx,k+n.i*3,fx,fy,t,ap,.9+.3*rnd(k,n.i+63));}
    for(let k=0;k<6;k++){const ph=(t*.9+rnd(k,n.i+64))%1,ex=p.x+(rnd(k,n.i+65)-.5)*RX*2.4,ey=p.y-RY*3.4+ph*RY*3.6;if(ey>p.y-RY*.4)continue;smallFlame(ctx,k+2,ex,ey,t,fa*.8,.7,false);}
   }
   {const hf=up(age,.03,.09)*down(age,.24,.42);if(hf>.02){spr(ctx,'fire-glow-19x19-additive',origin.x,origin.y-12*S,1.2,hf*.4,true);spr(ctx,'flame-cluster-host-14x14',origin.x,origin.y-12*S-Math.sin(age*40)*2,1.5,hf);}}
   {const n0=nodes[0];if(n0&&n0.landed){const ha=up(n0.t,.1,.3)*down(n0.t,.8,1.5)*n0.ma;if(ha>.02)for(let k=0;k<12;k++){const ph=(n0.t*1.5+rnd(k,120))%1;smallFlame(ctx,k,origin.x+(rnd(k,121)-.5)*30*S,origin.y-4*S-ph*(20+34*rnd(k,122))*S,n0.t,ha*(1-ph*.6),1+.4*rnd(k,123));}}}
   // r7v24 large crossing orbit ellipses: thin gold dashed lines (about twice the dashes), visible from age 0.12, none drawn over the pit disc.
   {const P0={x:T[0].x,y:T[0].y-RY*.12},M={x:(origin.x+P0.x)/2,y:(origin.y+P0.y)/2},PR=[P0.x,P0.y,RX*.85*.78*1.2,RY*.85*.9*1.2];
    for(const [ri,[cx,cy,rx,ry,tilt,end]] of [[M.x,M.y,RX*1.75,RY*2.5,-.2,2.2],[P0.x-RX*.25,P0.y-RY*.9,RX*1.65,RY*1.35,.14,2.3],[origin.x+RX*.15,origin.y+RY*.3,RX*1.95,RY*1.55,-.07,2.1],[P0.x+RX*.1,P0.y-RY*.2,RX*1.3,RY*.95,.2,2.0],[origin.x+RX*.1,origin.y+RY*.9,RX*2.3,RY*2.1,.1,2.2],[M.x-RX*.2,M.y+RY*.3,RX*1.2,RY*1.9,-.4,2.15]].entries()){
     const w=up(age,.0,.08)*down(age,end-.5,end);if(w<=.01)continue;
     const per=Math.PI*(3*(rx+ry)-Math.sqrt((3*rx+ry)*(rx+3*ry))),count=Math.ceil(per/22);
     for(let k=0;k<count;k++){const q=k/count*TAU,ex=Math.cos(q)*rx,ey=Math.sin(q)*ry,x0=cx+ex*Math.cos(tilt)-ey*Math.sin(tilt),y0=cy+ex*Math.sin(tilt)+ey*Math.cos(tilt);
      if(age>.25&&((x0-PR[0])/PR[2])**2+((y0-PR[1])/PR[3])**2<1)continue;const xx=Math.round(x0/3)*3,yy=Math.round(y0/3)*3;
      ctx.fillStyle=color('#3a2410',w);ctx.fillRect(xx-1,yy-1,11,5);ctx.fillStyle=color('#f0b030',w);ctx.fillRect(xx,yy,9,3);}}}
   // Numeric labels are supplied by the presentation event, never calculated here.
   if(Array.isArray(e.damageNumbers))for(const hit of e.damageNumbers.slice(0,16)){
    const onCluster=Number.isInteger(hit?.cluster)&&hit.cluster>=0&&hit.cluster<6;
    if(!hit||!(onCluster||[hit.x,hit.y].every(Number.isFinite))||!/^\d{1,5}$/.test(String(hit.value)))continue;
    const cp=onCluster?slotCenter(T[0].x,T[0].y-RY*.12,hit.cluster):null,hx=cp?cp.x:hit.x,hy=cp?cp.y:hit.y;
    const t0=Number.isFinite(hit.t)?hit.t:.30,opacity=up(age,t0,t0+.12)*down(age,2.0+t0*.3,2.4+t0*.3)*(hit.a??1);if(opacity<.01)continue;
    const digits={0:['111','101','101','101','111'],1:['010','110','010','010','111'],2:['111','001','111','100','111'],3:['111','001','111','001','111'],4:['101','101','111','001','001'],5:['111','100','111','001','111'],6:['111','100','111','101','111'],7:['111','001','010','010','010'],8:['111','101','111','101','111'],9:['111','101','111','001','111']};
    const text=String(hit.value),px=hit.big?8:6,x=hx-text.length*px*2,y=hy-(age-t0)*(hit.rise??18);
    for(const pass of [0,1])for(let n=0;n<text.length;n++)for(let r=0;r<5;r++)for(let k=0;k<3;k++)if(digits[text[n]][r][k]==='1'){
     ctx.fillStyle=color(pass?'#ffcf52':'#211006',opacity);const xx=Math.round(x+n*px*4+k*px),yy=Math.round(y+r*px);
     if(pass)ctx.fillRect(xx,yy,px,px);else ctx.fillRect(xx-2,yy-2,px+4,px+4);
    }
   }
  }finally{ctx.restore();}
  if(wantArt)light.frame(ctx,'above',L=>{
   for(const n of nodes){if(!n.landed)continue;const f=up(n.t,0,.05)*down(n.t,.08,.32);
    L.bloom({x:n.p.x,y:n.p.y-8*S,radius:34*S,steps:3,spread:.4,color:PAL.cream,alpha:.22*down(n.t,1.4,2.2)*a,blend:'screen'});
    L.radialGlow({x:n.p.x,y:n.p.y-14*S,radiusX:30*S,radiusY:22*S,color:PAL.flameHot,alpha:.0*a});}
  });
  return true;
 }
 return Object.freeze({draw,dispose(){if(ownLight)light.dispose();},inspect:()=>light.inspect()});
}
function setSprites(data){if(!data||typeof data!=='object'||Object.keys(data).length!==50)return false;SPRITE_DATA=data;SPR=null;return true;}
return Object.freeze({id:'mega-signature-323',duration,setSprites,hasSprites:()=>!!SPRITE_DATA,createEruptionStyle});
})();
