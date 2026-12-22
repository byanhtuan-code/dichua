import {create as makeWorld} from './presentation-world.mjs';
import {createAdapter} from './runtime-c4-adapter.mjs';
import {createBalloonClips} from './modules/implementation/extraction-interface-part5-20261109/native/balloon-clips.mjs';
import {resolveBalloonFrame} from './modules/implementation/extraction-interface-part5-20261109/native/balloon-routes.mjs';
import {EVAC} from './modules/implementation/ex-full-001-geometry-20261109/geometry.mjs';
export async function createScene({G,run,readGeometry,readPickups=()=>[],shore=false,readBalloonContext,fetch,Image,document}={}){
 const simulation=G.World,scope=Object.create(G);Object.defineProperty(scope,'World',{value:null,writable:true});const presentationWorld=makeWorld(scope);if(presentationWorld===simulation)throw Error('WORLD_NAMESPACE_COLLISION');
 const adapter=createAdapter({G:scope,document,fetch,Image});if(await adapter.loadAssets('/native/manifest.json')!=='loaded')throw Error('C4_ASSETS_UNAVAILABLE');
 const manifest=await (await fetch('/native/manifest.json')).json(),metadata=await (await fetch('/native/balloon-clips.json')).json();let closed=false,prepared=false,clips=null;
 const loadImage=url=>new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('BALLOON_IMAGE_UNAVAILABLE'));i.src=url;});
 clips=createBalloonClips({enabled:true,run,metadata,readContext:readBalloonContext,resolveFrame:resolveBalloonFrame,loadImage});
 const old={drawGround:simulation.drawGround,visibleProps:simulation.visibleProps,drawProp:simulation.drawProp,collide:simulation.collide};const objects=new Map();
 function props(){const geometry=readGeometry(run.status().runId,G.Game.player);return geometry.objects.map(c=>{let p=objects.get(c.boxId);if(!p){p={type:'chest',x:c.feet.x,y:c.feet.y,r:c.radius,wiggle:0,hp:1,maxHp:1,__serverBox:c.boxId};objects.set(c.boxId,p);}return p;});}
 // Rift ground pickups (server view, world px): the native chest prop, same draw call in normal and reduced-motion play; not solid.
 const pickups=new Map();function pickupProps(){return readPickups().map(k=>{let p=pickups.get(k.id);if(!p||p.x!==k.x||p.y!==k.y){p={type:'chest',x:k.x,y:k.y,r:12,wiggle:0,hp:1,maxHp:1,__serverPickup:k.id};pickups.set(k.id,p);}return p;});}
 let riftRewardIcon=null;
 function drawRiftReward(ctx,prop){
  if(!riftRewardIcon){riftRewardIcon=new Image();riftRewardIcon.src='assets/extraction/items/vault-32.png';}
  if(!riftRewardIcon.naturalWidth)return;
  const x=Math.round(prop.x),y=Math.round(prop.y)-64;
  ctx.save();
  try{
   ctx.imageSmoothingEnabled=false;
   ctx.fillStyle='#141b2e';ctx.strokeStyle='#ffd23f';ctx.lineWidth=2;
   ctx.fillRect(x-18,y,36,36);ctx.strokeRect(x-18,y,36,36);
   ctx.drawImage(riftRewardIcon,x-16,y+2,32,32);
  }finally{ctx.restore();}
 }
 const decor=(manifest.decor||[]).map(entry=>({x:entry.tx*32+16,y:entry.ty*32+28,__decor:entry}));
 const nativeDecor=(manifest.nativeProps||[]).map(entry=>({x:entry.tx*32+16,y:entry.ty*32+28,__nativeDecor:entry}));
 const balloon={x:EVAC.x,y:EVAC.y,__balloon:true};
 const ground=function(ctx,cam){old.drawGround.call(this,ctx,cam);adapter.drawGroundTiles(ctx);if(shore||['charging','launch'].includes(run.status().phase))adapter.drawEvacRing(ctx,EVAC.x,EVAC.y);};
 const visible=function(cam){const base=old.visibleProps.call(this,cam).filter(p=>!['chest','bigchest'].includes(p.type));return [...base,...props(),...pickupProps(),...decor,...nativeDecor,balloon];};
 const draw=function(ctx,p,time){if(p.__balloon){if(run.status().phase==='result'&&run.readSnapshot().resultStatus!=='success')return;if(G.Settings.get('reduceMotion')||G.Settings.get('calm')||!prepared&&run.status().phase!=='result'){if(prepared){clips.dispose();prepared=false;}ctx.save();try{ctx.translate(EVAC.x-(manifest.balloon.world.x+manifest.balloon.frame.anchor[0]*2),EVAC.y-(manifest.balloon.world.y+manifest.balloon.frame.anchor[1]*2));adapter.drawBalloon(ctx);}finally{ctx.restore();}return;}if(prepared&&!closed)try{clips.draw(ctx,{foot:readBalloonContext().foot,scale:2},lease=>{const current=readBalloonContext();return !closed&&current.visible===true&&current.ownerRef===lease.ownerRef&&current.runId===lease.runId&&current.runEpoch===lease.runEpoch&&current.foot.x===lease.foot.x&&current.foot.y===lease.foot.y;});}catch{clips.dispose();prepared=false;}return;}if(p.__decor){adapter.drawDecor(ctx,p.__decor);return;}if(p.__nativeDecor){adapter.drawNativeProp(ctx,p.__nativeDecor);return;}return old.drawProp.call(this,ctx,p,time);};
 const collide=function(entity){old.collide.call(this,entity);for(const p of props()){const dx=entity.x-p.x,dy=entity.y-p.y,d=Math.hypot(dx,dy),r=(entity.r||0)+p.r;if(d<r){entity.x=p.x+(d?dx/d:1)*r;entity.y=p.y+(d?dy/d:0)*r;}}};
 const drawWithReward=function(ctx,prop,time){const result=draw.call(this,ctx,prop,time);if(!closed&&prop.__serverPickup!==undefined)drawRiftReward(ctx,prop);return result;};
 simulation.drawGround=ground;simulation.visibleProps=visible;simulation.drawProp=drawWithReward;simulation.collide=collide;
 function dispose(){if(closed)return;closed=true;riftRewardIcon=null;clips.dispose();adapter.disposeOwnedAssets();for(const [key,value]of Object.entries({drawGround:ground,visibleProps:visible,drawProp:drawWithReward,collide}))if(simulation[key]===value)simulation[key]=old[key];}
 return {presentationWorld,prepare:async()=>{if(G.Settings.get("reduceMotion")||G.Settings.get("calm"))return;await clips.prepare();prepared=true;},dispose,clips,inspect:()=>({closed,prepared,worldsSeparate:presentationWorld!==simulation,serverChestIds:[...objects.keys()]})};
}
