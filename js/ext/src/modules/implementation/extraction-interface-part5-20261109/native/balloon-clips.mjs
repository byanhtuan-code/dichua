// Artist clips sampled from the caller's simulation clock. No timers, rewards or gameplay phase authority.
export function createBalloonClips(options={}){
 if(options.enabled!==true)return Object.freeze({enabled:false,nativeReady:false,prepare:async()=>false,draw:()=>false,dispose(){},snapshot:()=>({state:'off'})});
 const {run,readContext,resolveFrame,loadImage}=options;
 const freeze=o=>{if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
 const metadata=freeze(JSON.parse(JSON.stringify(options.metadata))); 
 if(metadata?.schema!=='artist-r3-battle-clips-v1'||metadata.enabled!==false||metadata.coordinates?.offsetApplications!==1||metadata.coordinates?.tracksBaked!==false||metadata.coordinates?.referenceBaselineY!==28||metadata.pop?.available!==false||metadata.transition?.waitForAcceptedIdle0Gate!==true||typeof run?.status!=='function'||typeof run?.readSnapshot!=='function'||typeof run?.readWorldState!=='function'||typeof run?.readResult!=='function'||typeof readContext!=='function'||typeof resolveFrame!=='function'||typeof loadImage!=='function')throw Error('BALLOON_CLIP_PORTS');
 const clips=metadata.clips;
 for(const [id,count,duration]of [['idle-bob',6,1080],['launch-rise',12,1440],['extract',12,1440]]){
  const c=clips?.[id];if(c?.frames?.length!==count||c.durationMs!==duration||c.loop!==(id==='idle-bob')||c.frames.reduce((sum,f)=>sum+f.durationMs,0)!==duration||c.frames.some(f=>f.anchor?.[0]!==32||f.anchor[1]!==90||f.track?.bakedIntoPixels!==false||!Number.isFinite(f.track.x)||!Number.isFinite(f.track.y)))throw Error('BALLOON_CLIP_CONTRACT');
 }
 if(JSON.stringify(clips.extract.frames)!==JSON.stringify(clips['launch-rise'].frames)||!clips.extract.terminal?.afterFinalFrame||clips.extract.terminal.visible!==false||clips.extract.terminal.drawsFrame!==false)throw Error('BALLOON_CLIP_TERMINAL');
 let dead=false,prepared=false,pending=null,lease=null,lastTime=-Infinity,idleAt=null,flightAt=null,previousPhase=null,lastSample=null;
 const images=new Map();
 function stop(){dead=true;prepared=false;images.clear();lastSample={visible:false,reason:'stopped'};}
 function checked(){
  if(dead)throw Error('BALLOON_CLIP_STOPPED');
  const state=run.status(),snap=run.readSnapshot(),world=run.readWorldState(),ctx=readContext();
  if(state.sourceActive!==true||!Number.isSafeInteger(state.runId)||state.runId<=0||state.phase!==snap.phase||world.phase!==snap.phase||world.balloon?.phase!==snap.phase||run.phaseState.project(snap)?.ok!==true||!ctx?.ownerRef||ctx.runId!==state.runId||!Number.isSafeInteger(ctx.runEpoch)||ctx.runEpoch<0||!Number.isFinite(ctx.now)||ctx.now<lastTime||ctx.visible!==true||!Number.isFinite(ctx.foot?.x)||!Number.isFinite(ctx.foot?.y))throw Error('BALLOON_CONTEXT_UNAVAILABLE');
  if(lease&&(lease.ownerRef!==ctx.ownerRef||lease.runEpoch!==ctx.runEpoch||lease.runId!==ctx.runId||lease.viewEpoch!==state.viewEpoch||lease.foot.x!==ctx.foot.x||lease.foot.y!==ctx.foot.y))throw Error('BALLOON_LEASE_LOST');
  lastTime=ctx.now;return{state,snap,ctx};
 }
 async function prepare(){
  if(pending)return pending;
  pending=(async()=>{try{const {state,ctx}=checked();lease={ownerRef:ctx.ownerRef,runEpoch:ctx.runEpoch,runId:ctx.runId,viewEpoch:state.viewEpoch,foot:{...ctx.foot}};idleAt=ctx.now;
   const unique=new Map(Object.values(clips).flatMap(c=>c.frames).map(f=>[f.file,f]));
   await Promise.all([...unique].map(async([file,frame])=>{const url=resolveFrame(file,frame.sha256);if(typeof url!=='string'||!url)throw Error('BALLOON_FRAME_ROUTE');const image=await loadImage(url);if(dead)return;if(image.width!==64||image.height!==96)throw Error('BALLOON_FRAME_SIZE');images.set(file,image);}));
   checked();if(dead)throw Error('BALLOON_CLIP_STOPPED');prepared=true;return true;
  }catch(error){stop();throw error;}})();return pending;
 }
 function indexAt(c,ms){let t=c.loop?ms%c.durationMs:ms;if(!c.loop&&t>=c.durationMs)return-1;for(let i=0;i<c.frames.length;i++){if(t<c.frames[i].durationMs)return i;t-=c.frames[i].durationMs;}return-1;}
 function draw(ctx,{foot,scale},guard){
  if(!prepared||dead)throw Error('BALLOON_CLIP_UNAVAILABLE');
  try{
   const current=checked(),c=current.ctx,phase=current.snap.phase;
   if(typeof guard!=='function'||guard(c)!==true||scale!==2||foot?.x!==lease.foot.x||foot?.y!==lease.foot.y)throw Error('BALLOON_NATIVE_ANCHOR');
   let id='idle-bob',at=idleAt;
   if(phase==='launch'||phase==='result'){
    if(phase==='result'){
     const receipt=run.readResult();if(current.snap.resultStatus!=='success'||receipt?.ok!==true||receipt.listed!==1||flightAt===null){lastSample={visible:false,clip:'extract',reason:'terminal-without-flight'};return false;}
     id='extract';
    }else id='launch-rise';
    // The actual phase can commit between idle frames. Wait for authored idle0; never retime or pick a static sample.
    if(flightAt===null){if(indexAt(clips['idle-bob'],(c.now-idleAt)*1000)===0)flightAt=c.now;else id='idle-bob';}
    if(flightAt!==null)at=flightAt;
   }else if(!['idle','charging'].includes(phase))throw Error('BALLOON_PHASE');
   if(previousPhase==='launch'&&phase==='idle')throw Error('BALLOON_PHASE_REWIND');
   previousPhase=phase;
   const clip=clips[id],index=indexAt(clip,(c.now-at)*1000);
   if(index<0){lastSample={visible:false,clip:id,reason:'afterFinalFrame'};return false;}
   const frame=clip.frames[index],image=images.get(frame.file);if(!image)throw Error('BALLOON_FRAME_UNAVAILABLE');
   const x=foot.x-frame.anchor[0]*scale+frame.track.x*scale,y=foot.y-frame.anchor[1]*scale+(frame.track.y-metadata.coordinates.referenceBaselineY)*scale;
   ctx.imageSmoothingEnabled=false;ctx.drawImage(image,0,0,64,96,x,y,64*scale,96*scale);
   if(guard(c)!==true)throw Error('BALLOON_NATIVE_LEASE_LOST');
   lastSample=Object.freeze({visible:true,clip:id,index,x,y,offsetApplications:1});return true;
  }catch(error){stop();throw error;}
 }
 return Object.freeze({enabled:false,registered:false,nativeReady:false,prepare,draw,verify(){try{checked();return true;}catch(error){stop();throw error;}},dispose:stop,snapshot:()=>Object.freeze({state:dead?'stopped':prepared?'ready':'loading',...lastSample})});
}
