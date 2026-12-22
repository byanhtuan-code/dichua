import {createRunView} from './native/run-view.mjs';
import {resolveBalloonFrame} from './native/balloon-routes.mjs';
import {createNativeRun} from './native/native-run.mjs';
import {createAdapter} from './native/c4-adapter.mjs';
import * as nativeLayers from './native/c4-native-recipes.mjs';
import {frames} from './native/frames.mjs';
import * as recipes from './artist/scene-native-recipes-i18n-20261109/NATIVE-RECIPES.js';
import {assets} from './phase-assets.mjs';
export function createExtractionPresenter({G,document,window,controls=null,catalog:providedCatalog,itemIconsEnabled=false,itemLabelContract}={}){
const self=window;
const button=controls?.button||document.getElementById('extraction-review-open'),note=controls?.status||document.getElementById('extraction-review-status');
const catalog=providedCatalog||self.PT_LOCALES?.[G.I18n.lang];
if(!controls?.preserveOpener)button.textContent=G.L('extraction.hub.name');note.textContent=G.L('extraction.hub.off');if(!controls?.preserveTitle)document.title=G.L('extraction.hub.name');
if(controls?.preserveNativeLegal!==true){
for(const [href,key]of [['CREDITS.md','ui.fa59a5294e']]){
 const anchor=Array.from(document.getElementById('credits-line').querySelectorAll('a')).find(n=>n.getAttribute('href')===href);
 if(!anchor||!Object.hasOwn(catalog||{},key)||!catalog[key]||catalog[key]===key||G.L(key)!==catalog[key])throw Error('EXTRACTION_REVIEW_LEGAL_BINDING');
 anchor.textContent=G.L(key);
}}
let active=null,session=null,nativeView=null,runView=null,dead=false,epoch=0,runTicket=0;
function closeSurface(){++epoch;if(session)session.dispose();else active?.dispose();session=null;active=null;nativeView?.dispose();nativeView=null;}
function close(){++runTicket;const owned=runView;runView=null;try{owned?.dispose();}finally{closeSurface();}}
function show(options){
 active=G.ExtractionInterface.create({enabled:true,G,host:(controls?.host||document.getElementById('extraction-phase-review-scroll')),opener:button,statusNode:note,catalog,itemIconsEnabled:itemIconsEnabled===true,itemLabelContract,ports:options.ports||{},onClose:()=>controls?.onClose?.(),scene:{recipes,assets,runPlates:G.ExtractionRunPlates,nativeRun:options.nativeRun,resolveAsset:file=>assets[file]?.url}});
 if(options.route==='state'){
  try{
   session=G.ExtractionStatePresentation.create({enabled:true,G,surface:active,host:(controls?.host||document.getElementById('extraction-phase-review-scroll')),statusNode:note,phaseState:options.phaseState,readSnapshot:options.readSnapshot,profile:options.profile,showSequence:options.showSequence,reducedMotion:options.reducedMotion});
   return session.refreshState();
  }catch(error){close();note.textContent=G.L('extractionUI.unknown');return false;}
 }
 return options.route==='run'?active.showRun(options):active.showMenu(options.route||'hub');
}
function open(options={}){if(dead||options.presentationOnly!==true)return false;close();return show(options);}
async function openNative(options={}){return paintNative(options,false);}
async function paintNative(options={},borrowed=false){
 if(dead||options.presentationOnly!==true)return false;
 if(borrowed)closeSurface();else close();const ticket=epoch;let renderer;
 try{
  renderer=createNativeRun({enabled:true,native:options.native,readFrame:options.readNativeFrame,createAdapter,layers:nativeLayers,frames,manifestURL:'/native/manifest.json',language:G.I18n.lang,fetch:options.fetch||window.fetch.bind(window),Image:options.Image||window.Image,balloonClips:options.balloonClips||null});nativeView=renderer;
  await renderer.prepare();if(dead||ticket!==epoch){renderer.dispose();return false;}
  const opened=await show({...options,nativeRun:renderer});if(dead||ticket!==epoch)return false;
  if(!opened){closeSurface();note.textContent=G.L('extractionUI.unknown');return false;}return true;
 }catch(error){renderer?.dispose();if(!dead&&ticket===epoch){closeSurface();note.textContent=G.L('extractionUI.unknown');}return false;}
}
async function openRun(options={}){
 if(dead||options.presentationOnly!==true||options.EXTRACTION_ENABLED!==true)return false;
 if(options.reducedMotion===true){note.textContent=G.L('extractionUI.unknown');return false;}
 if(typeof options.run?.status!=='function'||options.run.status().sourceActive!==true||typeof options.readBalloonContext!=='function'||!options.native?.Game){note.textContent=G.L('extractionUI.unknown');return false;}
 close();const ticket=runTicket;
 try{
  const fetchPort=options.fetch||window.fetch.bind(window),response=await fetchPort('native/balloon-clips.json');
  if(!response.ok)throw Error('BALLOON_METADATA_UNAVAILABLE');const metadata=await response.json();if(dead||ticket!==runTicket)return false;
  const loadImage=url=>new Promise((resolve,reject)=>{const image=new (options.Image||window.Image)();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('BALLOON_IMAGE_UNAVAILABLE'));image.src=url;});
  const view=createRunView({enabled:true,run:options.run,metadata,readContext:options.readBalloonContext,resolveFrame:resolveBalloonFrame,loadImage,
   openPresentation:async ports=>{
    if(dead||ticket!==runTicket)return null;
    const ok=await paintNative({...options,...ports,route:'state',ports:{...options.ports,readResult:ports.readResult}},true);
    if(!ok||dead||ticket!==runTicket)return null;
    const surfaceEpoch=epoch;
    return{refreshState:()=>surfaceEpoch===epoch&&ticket===runTicket?(session?.refreshState()||Promise.resolve(false)):Promise.resolve(false),dispose(){if(surfaceEpoch===epoch)closeSurface();}};
   }});runView=view;
  const opened=await view.refresh();if(dead||ticket!==runTicket)return false;
  if(!opened){close();note.textContent=G.L('extractionUI.unknown');}return opened;
 }catch(error){if(!dead&&ticket===runTicket){close();note.textContent=G.L('extractionUI.unknown');}return false;}
}
// A normal click remains OFF. No snapshot or gameplay entry is manufactured for the review document.
const click=()=>open();if(controls?.bindOpener!==false)button.addEventListener('click',click);
function dispose(){if(dead)return;dead=true;close();if(controls?.bindOpener!==false)button.removeEventListener('click',click);window.removeEventListener('pagehide',dispose);}
window.addEventListener('pagehide',dispose);
return Object.freeze({enabled:false,nativeReady:false,open,openNative,openRun,close,dispose,refreshState:()=>runView?runView.refresh():(session?.refreshState()||Promise.resolve(false)),get state(){return session?.snapshot()||null;},get view(){return active?.view||null;},get interface(){return active;}});
}
if(typeof document!=='undefined'&&typeof window!=='undefined'&&document.getElementById('extraction-review-open'))window.ExtractionInterfaceReview=createExtractionPresenter({G:globalThis.G,document,window});
