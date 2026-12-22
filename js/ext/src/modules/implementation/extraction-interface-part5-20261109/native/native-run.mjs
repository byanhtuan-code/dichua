const owners=new WeakMap();
export function createNativeRun(options={}){
 if(options.enabled!==true)return Object.freeze({enabled:false,nativeReady:false,prepare:async()=>false,mount(){throw Error('NATIVE_RUN_OFF');},dispose(){}});
 const {native,readFrame,createAdapter,layers,frames,manifestURL,language,fetch:fetchPort,Image:ImagePort,balloonClips=null}=options;
 if(!native?.World||!native?.Tiles||typeof native?.Player!=='function'||typeof native?.HUD?.draw!=='function'||typeof native?.HudMap?.draw!=='function'||typeof readFrame!=='function'||typeof createAdapter!=='function'||typeof layers?.layersFor!=='function'||typeof fetchPort!=='function'||typeof ImagePort!=='function'||typeof manifestURL!=='string')throw Error('NATIVE_RUN_PORTS');
 if(typeof native.L!=='function'||native.I18n?.lang!==language)throw Error('NATIVE_LOCALE_MISMATCH');
 for(const key of ['reset','setRegionTime','drawGround','drawLiquid','visibleProps','drawProp','drawVignette'])if(typeof native.World[key]!=='function')throw Error('NATIVE_WORLD_PORT:'+key);
 if(owners.has(native.World))throw Error('NATIVE_WORLD_BUSY');
 const owner={},handles=new Set();
 let dead=false,loading=false,status='idle',pending=null,manifest=null,currentCanvas=null,currentPlayer=null;
 const release=()=>{if(owners.get(native.World)===owner)owners.delete(native.World);};
 // Actor participates in the original adapter's world-Y bundle, not an extra after-world overlay.
 const world=Object.create(native.World);
 Object.defineProperties(world,{
  visibleProps:{value:cam=>[...native.World.visibleProps(cam).filter(prop=>prop!==currentPlayer),currentPlayer].filter(Boolean)},
  drawProp:{value:(ctx,prop,time)=>prop===currentPlayer?currentPlayer.draw(ctx):native.World.drawProp(ctx,prop,time)}
 });
 const scope={World:world,Tiles:native.Tiles,HUD:native.HUD};
 if(balloonClips)scope.ExtractionBalloon={draw:(ctx,args)=>balloonClips.draw(ctx,args,lease=>lease.ownerRef===currentPlayer&&lease.runEpoch===native.Game.runEpoch&&lease.now===native.Game.st.time&&currentCanvas?.ownerDocument.hidden!==true)};
 const document={getElementById(id){if(id==='world'&&currentCanvas)return currentCanvas;throw Error('NATIVE_CANVAS_NOT_MOUNTED');}};
 const captureFetch=async(url,init)=>{
  const response=await fetchPort(url,init);
  if(url!==manifestURL)return response;
  const body=await response.json();manifest=JSON.parse(JSON.stringify(body));
  return{ok:response.ok,json:async()=>body};
 };
 let adapter;
 if(owners.has(native.World))throw Error('NATIVE_WORLD_BUSY');owners.set(native.World,owner);
 try{adapter=createAdapter({G:scope,document,fetch:captureFetch,Image:ImagePort});}catch(error){release();throw error;}
 function prepare(){
  if(dead)return Promise.reject(Error('NATIVE_RUN_DISPOSED'));
  if(pending)return pending;
  loading=true;status='loading';
  pending=(async()=>{try{
   const loaded=await adapter.loadAssets(manifestURL);
   if(dead)throw Error('NATIVE_RUN_DISPOSED');
   if(loaded!=='loaded'||!manifest)throw Error('NATIVE_ASSETS_UNAVAILABLE');
   status='assets-loaded';return true;
  }catch(error){if(!dead)status='failed';throw error;}finally{loading=false;if(dead)release();}})();return pending;
 }
 function mount(stage,recipe){
  if(dead||status!=='assets-loaded'||!stage?.ownerDocument)throw Error('NATIVE_RUN_UNAVAILABLE');
  if(stage.ownerDocument.hidden===true)throw Error('NATIVE_VIEW_HIDDEN');
  const frame=frames?.[recipe?.viewport?.id],raw=readFrame();
  if(!frame||!raw||raw.player!==native.Game?.player||raw.state!==native.Game?.st||!(raw.player instanceof native.Player)||raw.player.draw!==native.Player.prototype.draw||!Number.isFinite(raw.state?.time)||raw.state.time<0||!Number.isFinite(raw.player.x)||!Number.isFinite(raw.player.y))throw Error('NATIVE_FRAME_UNAVAILABLE');
  const cam=native.Camera;
  if(typeof cam?.left!=='function'||typeof cam?.top!=='function'||cam.w!==frame.width||cam.h!==frame.height||cam.left()!==frame.centerX-frame.width/2||cam.top()!==frame.centerY-frame.height/2)throw Error('NATIVE_CAMERA_MISMATCH');
  if(raw.player.x<cam.left()||raw.player.x>cam.left()+frame.width||raw.player.y<cam.top()||raw.player.y>cam.top()+frame.height)throw Error('NATIVE_PLAYER_OFFSCREEN');
  const layer=layers.layersFor({viewport:recipe.viewport.id,state:recipe.state,frame,manifest});
  const worldCanvas=stage.ownerDocument.createElement('canvas'),hudCanvas=stage.ownerDocument.createElement('canvas');
  worldCanvas.className='extraction-native-world';hudCanvas.className='extraction-native-controls';
  worldCanvas.width=hudCanvas.width=frame.width;worldCanvas.height=hudCanvas.height=frame.height;
  for(const canvas of [worldCanvas,hudCanvas])canvas.setAttribute('aria-hidden','true');
  const previousCanvas=currentCanvas,previousPlayer=currentPlayer;let removed=false;
  const handle={dispose(){if(removed)return;removed=true;handles.delete(handle);try{worldCanvas.getContext('2d').clearRect(0,0,worldCanvas.width,worldCanvas.height);hudCanvas.getContext('2d').clearRect(0,0,hudCanvas.width,hudCanvas.height);}finally{worldCanvas.remove();hudCanvas.remove();if(currentCanvas===worldCanvas){currentCanvas=null;currentPlayer=null;}}}};
  try{
   currentCanvas=worldCanvas;currentPlayer=raw.player;
   adapter.init({...frame,seed:frames.seed,time:raw.state.time});adapter.setStateLayer(layer);
   const rendered=adapter.renderWorld();
   if(rendered.assets!=='loaded')throw Error('NATIVE_ASSETS_UNAVAILABLE');
   native.HUD.draw(hudCanvas.getContext('2d'),frame.width,frame.height,raw.player,raw.state);
   stage.append(worldCanvas,hudCanvas);stage.setAttribute('data-native-composition','draw-submitted');handles.add(handle);return handle;
  }catch(error){try{handle.dispose();}finally{currentCanvas=previousCanvas;currentPlayer=previousPlayer;}throw error;}
 }
 function dispose(){if(dead)return;dead=true;status='disposed';try{for(const handle of [...handles])handle.dispose();adapter.setStateLayer(null);}finally{if(!loading)release();}}
 return Object.freeze({enabled:false,nativeReady:false,prepare,mount,dispose,snapshot:()=>Object.freeze({status,disposed:dead,activeFrames:handles.size,nativeReady:false})});
}
