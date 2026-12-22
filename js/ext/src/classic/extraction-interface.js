const globalThis = Object.create(self, { G: { value: G } }); // S1b: the bundle keeps G private; these scripts read it as globalThis.G
(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.G.ExtractionInterface=api;})(globalThis,function(){
 'use strict';
 function create(options={}){
  // Merely loading this composition never reads account, model, DOM or scene ports.
  if(options.enabled!==true)return Object.freeze({enabled:false,nativeReady:false,showMenu:()=>false,showRun:()=>false,close(){},dispose(){},snapshot:()=>({enabled:false,nativeReady:false,route:null})});
  const {G,host,opener,ports={},scene={},statusNode,onClose}=options;
  // Read-only: is the hero dead (the same flag the stand's death probe reads). Display only.
  const isLost=typeof options.isLost==='function'?options.isLost:()=>{try{return G.Game?.player?.dead===true;}catch(_){return false;}};
  if(!host?.ownerDocument||typeof G?.L!=='function'||typeof G.ExtractionGameUI?.mount!=='function'||typeof G.ExtractionPhaseScenes?.create!=='function')throw Error('EXTRACTION_INTERFACE_PORTS');
  const doc=host.ownerDocument,win=doc.defaultView;
  let child=null,route=null,dead=false,busy=false,returnRoute='hub',failure=null,epoch=0;
  function message(key){if(statusNode)statusNode.textContent=key?G.L(key):'';}
  function release(){const previous=child;child=null;route=null;previous?.dispose();}
  function focusHome(){if(opener?.isConnected)opener.focus();}
  function close(){if(dead||busy)return false;busy=true;try{++epoch;release();focusHome();onClose?.();return true;}finally{busy=false;}}
  function showMenu(next='hub'){
   if(dead||busy||!G.ExtractionGameUI.ROUTES.includes(next))return false;
   busy=true;const ticket=++epoch;let candidate=null,closed=false;
   try{
    release();failure=null;
    candidate=G.ExtractionGameUI.mount({G,host,enabled:true,route:next,ports,opener,itemIconsEnabled:options.itemIconsEnabled===true,itemLabelContract:options.itemLabelContract,creditsURL:options.creditsURL||'CREDITS.md',onClose(){
     if(busy){closed=true;return;}if(child!==candidate)return;child=null;route=null;focusHome();onClose?.();
    }});
    if(dead||ticket!==epoch||closed){candidate.dispose();return false;}
    child=candidate;route=next;returnRoute=next;message(null);return true; // the mounted hub owns its own status line (disabled/empty/error/ready); a fixed OFF note here contradicted a live event
   }catch(error){candidate?.dispose();release();failure=error?.message||'EXTRACTION_INTERFACE_MENU';message('extraction.hub.error');focusHome();return false;}
   finally{busy=false;}
  }
  function showRun({profile,phase,readValues,showSequence=false,reducedMotion=true}={}){
   if(dead||busy)return false;
   // The caller declares the current phase and supplies its synchronous read-only HUD reader.
   // This layer never advances a run, supplies missing numbers or derives phase from elapsed time.
   if(!['desktop','phone'].includes(profile)||!['idle','charging','launch'].includes(phase)||typeof readValues!=='function')return false;
   busy=true;const ticket=++epoch;let candidate=null;
   try{
    if(child&&route!=='run')returnRoute=child.snapshot().route;
    release();failure=null;
    candidate=G.ExtractionPhaseScenes.create({...scene,host,L:G.L,catalog:options.catalog,opener,readValues,isLost,showSequence:showSequence===true,reducedMotion:reducedMotion!==false,
     onEnter:undefined,onClose(){if(!dead&&!busy&&child===candidate){child=null;route=null;candidate.dispose();showMenu(returnRoute);}}
    });
    if(!candidate.open(profile,phase)){candidate.dispose();failure='EXTRACTION_INTERFACE_SCENE_UNAVAILABLE';message('extractionUI.unknown');focusHome();return false;}
    if(dead||ticket!==epoch){candidate.dispose();return false;}
    child=candidate;route='run';
    const selected=candidate.element.querySelectorAll('button')[['idle','charging','launch'].indexOf(phase)];selected?.focus();
    if(statusNode)statusNode.textContent='';return true;
   }catch(error){candidate?.dispose();release();failure=error?.message||'EXTRACTION_INTERFACE_SCENE';message('extractionUI.unknown');focusHome();return false;}
   finally{busy=false;}
  }
  function dispose(){if(dead)return;dead=true;++epoch;release();win?.removeEventListener('pagehide',dispose);focusHome();}
  win?.addEventListener('pagehide',dispose);
  return Object.freeze({enabled:false,nativeReady:false,showMenu,showRun,close,dispose,get view(){return child;},snapshot:()=>Object.freeze({enabled:false,nativeReady:false,disposed:dead,route,failure,epoch})});
 }
 return Object.freeze({create,enabled:false,registered:false,nativeReady:false});
});
