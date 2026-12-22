// Exact accepted Mega5 HUD driver body in a private browser module scope.
const module={exports:{}};
/* Owns only the presentation handle returned by HUD; never edits UI modules or foreign DOM. */
'use strict';
function create({run,openPresentation}={}){if(!run||typeof openPresentation!=='function')throw Error('HUD_DRIVER_PORTS');let dead=false,busy=false,handle=null,epoch=null;
 function closeOwned(){const old=handle;handle=null;old?.dispose();}
 function dispose(){if(dead)return;dead=true;closeOwned();}
 async function refresh(){if(dead||busy||run.status().sourceActive!==true)return false;busy=true;try{
  const status=run.status();if(!handle||epoch!==status.viewEpoch){closeOwned();if(dead)return false;const child=await openPresentation({phaseState:run.phaseState,readSnapshot:run.readSnapshot,readResult:run.readResult});
   if(dead){child?.dispose();return false;}if(!child||typeof child.refreshState!=='function'||typeof child.dispose!=='function')throw Error('HUD_PRESENTATION_HANDLE');handle=child;epoch=status.viewEpoch;
  }
  const current=handle,result=await current.refreshState();return !dead&&handle===current&&result===true;
 }catch(error){closeOwned();return false;}finally{busy=false;}}
 return Object.freeze({refresh,dispose,enabled:false,registered:false,nativeReady:false});}
module.exports=Object.freeze({create,enabled:false,nativeReady:false});

export const createHudDriver=module.exports.create;
