import {createHudDriver} from './run-hud-driver.mjs';
import {createBalloonClips} from './balloon-clips.mjs';
export function createRunView(options={}){
 if(options.enabled!==true)return Object.freeze({enabled:false,nativeReady:false,refresh:async()=>false,dispose(){}});
 const {run,openPresentation}=options;if(typeof openPresentation!=='function')throw Error('RUN_VIEW_PORTS');
 const clips=createBalloonClips({...options,enabled:true});let dead=false,stopped=false,busy=false;
 const driver=createHudDriver({run,openPresentation:ports=>openPresentation({...ports,balloonClips:clips})});
 async function refresh(){if(dead||stopped||busy)return false;busy=true;try{await clips.prepare();if(dead)return false;clips.verify();const result=await driver.refresh();if(!result){clips.dispose();stopped=true;}return result;}catch{driver.dispose();clips.dispose();stopped=true;return false;}finally{busy=false;}}
 function dispose(){if(dead)return;dead=true;try{driver.dispose();}finally{clips.dispose();}}
 return Object.freeze({enabled:false,registered:false,nativeReady:false,refresh,dispose,clips});
}
