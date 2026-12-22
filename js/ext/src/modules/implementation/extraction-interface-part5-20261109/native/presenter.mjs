import {createExtractionPresenter} from '../interface-review-bootstrap.mjs';
// Mega7 composes this with Mega6's real host ports. No actor, run, clock, geometry or service is created here.
export function createNativePresenter(options={}){
 if(options.EXTRACTION_ENABLED!==true)return Object.freeze({open:async()=>false,openNative:async()=>false,refresh:async()=>false,close(){},dispose(){},enabled:false,nativeReady:false});
 const {G,document:doc,window:win,readProvider}=options;if(!G||!doc||!win)throw Error('NATIVE_PRESENTER_PORTS');
 let api=null,shell=null,menu=null,priorInert=false,opener=null,dead=false,busy=false,epoch=0;
 const unavailable=()=>{if(typeof options.onUnavailable==='function')options.onUnavailable(G.L('extractionUI.unknown'));};
 function close(){++epoch;const old=api;api=null;try{old?.dispose();}finally{shell?.remove();shell=null;if(menu)menu.inert=priorInert;menu=null;if(opener?.isConnected)opener.focus();}}
 function ensure(button,provider){if(api)return api;if(doc.getElementById('extraction-native-presenter'))throw Error('NATIVE_PRESENTER_OWNERSHIP');opener=button;if(!opener?.isConnected)throw Error('NATIVE_PRESENTER_OPENER');
  shell=doc.createElement('section');shell.id='extraction-native-presenter';shell.setAttribute('aria-label',G.L('extraction.hub.name'));const status=doc.createElement('p');status.setAttribute('role','status');const host=doc.createElement('div');shell.append(status,host);doc.body.append(shell);menu=doc.getElementById('scr-menu');if(menu){priorInert=menu.inert;menu.inert=true;}
  api=createExtractionPresenter({G,document:doc,window:win,catalog:provider?.catalog||win.PT_LOCALES?.[G.I18n.lang],controls:{button:opener,status,host,preserveNativeLegal:true,preserveOpener:true,preserveTitle:true,bindOpener:false,onClose:close}});return api;
 }
 async function show(kind,{opener:button,profile='phone',reducedMotion=false,animated=true}={}){if(dead||busy)return false;busy=true;const ticket=epoch;try{
  const provider=typeof readProvider==='function'?readProvider():null;
  if(kind==='hub'){const surface=ensure(button,provider);const ok=await surface.open({presentationOnly:true,route:'hub',ports:provider?.ports||{}});if(dead||ticket!==epoch)return false;if(!ok)close();return ok===true;}
  const native=provider?.native,run=provider?.run;
  // Direct references to actual native exports; no readPreset-style fake model, fixture actor or inherited species proof.
  if(!native||typeof native.Player!=='function'||!(native.Game?.player instanceof native.Player)||!native.Game.st||!(native.Game.state==='playing'||native.Game.state==='levelup')||native.Game.player.remote||native.Game.player.ghost||native.Game.player.visualDisposed||!Number.isFinite(native.Game.st.time)||!native.World||!native.Camera||!native.HUD||!native.Tiles||typeof run?.status!=='function'||run.status().sourceActive!==true||typeof provider.readBalloonContext!=='function')throw Error('NATIVE_RUN_PROVIDER_REQUIRED');
  // The accepted renderer resets its private World caches. It must never reset the product simulation's World.
  if(native.World===G.World)throw Error('ISOLATED_PRESENTATION_WORLD_REQUIRED');
  const surface=ensure(button||opener,provider);
  const common={presentationOnly:true,EXTRACTION_ENABLED:true,profile,reducedMotion,native,run,readNativeFrame:()=>({player:native.Game.player,state:native.Game.st}),readBalloonContext:provider.readBalloonContext,ports:{...provider.ports,readResult:run.readResult},fetch:provider.fetch,Image:provider.Image};
  const ok=animated===false?await surface.openNative({...common,route:'state',phaseState:run.phaseState,readSnapshot:run.readSnapshot}):await surface.openRun(common);
  if(dead||ticket!==epoch)return false;if(!ok)close();return ok===true;
 }catch{if(!dead){close();unavailable();}return false;}finally{busy=false;}}
 win.addEventListener('pagehide',close);
 function dispose(){if(dead)return;dead=true;try{close();}finally{win.removeEventListener('pagehide',close);}}
 return Object.freeze({enabled:false,registered:false,nativeReady:false,open:args=>show('hub',args),openNative:args=>show('run',args),refresh:()=>api?.refreshState()||Promise.resolve(false),close,dispose});
}
