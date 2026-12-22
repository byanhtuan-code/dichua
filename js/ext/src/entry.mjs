// Extraction client entry (S1b). Derived from the accepted stand entry (c5v32 full-entry.mjs) with the stand-only parts removed:
// no 127.0.0.1 / ?extraction=1 gate, no local-fixture bootstrap, no consumable or pixel-effect wiring (owner decisions D5, D6).
// The linked module is imported only when the server flag is on (js/ui/extraction-loader.js), and install(G) receives G as a parameter.
import '../../data/lang-en-extraction.js';
import '../../data/lang-en-extraction-polish.js';
import '../../data/lang-ru-extraction.js';
import './classic/extraction-game-locales.js';
import './classic/extraction-shore-locales.js';
import './classic/extraction-legal-locales.js';
import './classic/extraction-phase-locales.js';
import './classic/extraction-hub-model.js';
import './classic/extraction-hub-tabs.js';
import './classic/extraction-game-ui.js';
import './classic/extraction-run-plates.js';
import './classic/extraction-phase-scenes.js';
import './classic/extraction-interface.js';
import './classic/extraction-state-presentation.js';
import {composeExtractionEntry} from './modules/implementation/extraction-interface-part5-20261109/extraction-native-entry.mjs';
import {frames} from './modules/implementation/extraction-interface-part5-20261109/native/frames.mjs';
import {createLocalRun} from './runtime.mjs';
import {createScene} from './scene.mjs';
import {createLivePresenter} from './live-presenter.mjs';
import {loadSheet,createCanvasOutput} from './output.mjs';
import {createPrerun} from './prerun.mjs';
import {createBackpack} from './backpack.mjs';
import {createBPackages} from './b-packages.mjs';
import {createHubPort} from './hub-port.mjs';
import {createShoreUI} from './shore.mjs';
import {create as createTransport} from './transport.mjs';
import {loadExtractionStyles} from './styles.mjs';

export const EXTRACTION_CLIENT_STAGE = 's1b';

export function mount({G,document,window}={}){
 let hudTimer=0,generation=0,backpack=null,bpk=null,session=null,presenter=null,dead=false,starting=false,pendingCleanup=null;
 const fetchPort=window.fetch.bind(window),profile=window.innerWidth<1000?'phone':'desktop';
 const styles=loadExtractionStyles({document});
 const hubPort=createHubPort({fetch:fetchPort,origin:window.location.origin});
 const entry=composeExtractionEntry({G,document,window,EXTRACTION_ENABLED:true,itemIconsEnabled:true,readProvider:()=>({itemLabelContract:G.ExtractionItemLabels.contract(G.I18n.lang),ports:{...hubPort,start:()=>prerun.open(()=>start())}})});
 const shoreUI = createShoreUI({G,document});
 const shoreOn = () => G.Cloud?.extractionShoreEnabled === true;
 async function readPrep(itemId) {
   const port = createTransport({enabled:true,origin:window.location.origin,fetch:fetchPort,mono:()=>window.performance.now(),historyKey:()=>G.Server.historyKey()});
   try { return await port.bootstrap({prep:true,itemId}); } finally { port.dispose(); }
 }
 function prepare(options={}) {
   if(shoreOn()) prerun.open(start,{...options,read:readPrep,showResult:shoreResult});
   else prerun.open(()=>start());
 }
 function shoreResult(view) {
   shoreUI.showResult(view,async choice=>{
     const ended=await leave();
     if(ended?.ok===false)throw Error('CLOSE_UNCONFIRMED');
     if(choice && !dead && !document.hidden && shoreOn())prepare(choice);
   });
 }
 let button;const prerun=createPrerun({G,document});prerun.style();
 // The menu entry exists only while the lazy module is installed and ready (loader.available), never in a failed or stale load.
 function mountButton(){if(dead||G.ExtractionLoader?.available!==true)return;const menu=document.getElementById('scr-menu');
   const shore=shoreOn();
   if(!shore)entry.mountMenu();
   const grid=menu?.querySelector(shore ? '.mg-play-row' : '.mg-other .mg-grid');
   if(!grid||button?.isConnected)return;
   button=document.createElement('button');button.id='extraction-full-start';button.className=shore?'menu-item play':'menu-item';
   button.type='button';button.textContent=G.L(shore?'extractionShore.title':'extractionUI.start');button.onclick=()=>prepare();
   if(shore){grid.prepend(button);shoreUI.mountModes(grid,prepare);}else grid.append(button);
 }

 const oldOpen=G.MenuUI.open;const wrapped=function(...args){const r=oldOpen.apply(this,args);mountButton();return r;};G.MenuUI.open=wrapped;
 // install() runs just before the loader marks itself ready: look once more on the next microtask.
 void Promise.resolve().then(mountButton);
 async function start(shoreStart){if(pendingCleanup){const r=await pendingCleanup();if(!r.ok)return r;pendingCleanup=null;}if(dead||starting||session)return {ok:false,code:'LOCAL_RUN_BUSY'};starting=true;const ticket=++generation;const menu=document.getElementById('scr-menu'),priorInert=menu?.inert;if(menu)menu.inert=true;if(button)button.disabled=true;
  try{if(!G.DB.save?.partner)throw Error('LOCAL_SELECTED_PARTNER_REQUIRED');if(dead||ticket!==generation||document.hidden)throw Error('LOCAL_SESSION_CANCELLED');
   const output=createCanvasOutput(document);
   session=await createLocalRun({shoreStart,onShoreDeath:shoreResult,isCurrent:()=>!dead&&ticket===generation&&!document.hidden,G,origin:window.location.origin,fetch:fetchPort,mono:()=>window.performance.now(),terrainSeed:frames.seed,output,
    loadSheet:(name,row)=>loadSheet(name,row,{fetch:fetchPort,document,createImageBitmap:window.createImageBitmap.bind(window)}),
    createScene:ports=>createScene({...ports,fetch:fetchPort,Image:window.Image,document}),
    onReady:async api=>{if(dead||ticket!==generation)throw Error('LOCAL_SESSION_CANCELLED');presenter=createLivePresenter({G,run:api.run,document,window,opener:button,profile,onLeave:leave});if(!await presenter.refresh())throw Error("LIVE_PRESENTER_REFUSED");backpack?.dispose();backpack=createBackpack({G,document,window,api});bpk?.dispose();bpk=createBPackages({G,document,window,api});window.clearInterval(hudTimer);
   // Native ticks stop while a level-up modal is open; keep the HUD countdown on the server clock meanwhile.
   hudTimer=window.setInterval(()=>{if(G.Game.state==='levelup'){void presenter?.refresh();if(api.transport.run()?.route==='shore')shoreUI.update(api);}},500);},
    onStep:async(result,api)=>{
     const view=api.transport.run();
     if(!dead && view?.route==='shore'){
       if(view.status!=='active'){shoreResult(view);return;}
       shoreUI.update(api);
     }
     if(!dead&&presenter&&!await presenter.refresh())throw Error("LIVE_PRESENTER_REFUSED");},onError:error=>{console.error('[Extraction]',error.message);}});
   const ack=await session.ready;if(!ack.ok)throw Error(ack.code);return ack;
  }catch(error){window.clearInterval(hudTimer);const result=session?await session.abandon():error.cleanup?await error.cleanup():{ok:true};if(result.ok){session=null;pendingCleanup=null;}else if(error.cleanup)pendingCleanup=error.cleanup;backpack?.dispose();backpack=null;bpk?.dispose();bpk=null;presenter?.dispose();presenter=null;if(error.message==='no-nick')prerun.nick(()=>G.NickUI.open(()=>G.MenuUI.open()),()=>!dead&&ticket===generation&&!document.hidden);else if(error.message!=='LOCAL_SESSION_CANCELLED')G.UI.toast(G.L('extractionUI.unknown'));return {ok:false,code:error.message};}
  finally{starting=false;if(menu)menu.inert=priorInert;if(button)button.disabled=false;}}
 async function leave(options={}){++generation;window.clearInterval(hudTimer);const result=await session?.abandon({retry:true,...options});if(result?.ok===false)return result;session=null;shoreUI.clear();backpack?.dispose();backpack=null;bpk?.dispose();bpk=null;presenter?.dispose();presenter=null;mountButton();return result;}
 // Same as the accepted stand: a hidden page ends the session. The pause-aware suspend rule belongs to the pause/resume slice (S3).
 const suspend=()=>{void leave({emergency:true});},hidden=()=>{if(document.hidden)suspend();};window.addEventListener('pagehide',suspend);document.addEventListener('visibilitychange',hidden);
 const back=event=>{if(!session||document.querySelector('.shore-result'))return;if(event.type==='keydown'&&event.key==='Escape'||event.type==='click'&&event.target.closest?.('#extraction-full-runtime .extraction-phase-toolbar button:last-child')){event.preventDefault();event.stopImmediatePropagation();void leave();}};document.addEventListener('click',back,true);document.addEventListener('keydown',back,true);
 function dispose(){if(dead)return;dead=true;shoreUI.dispose();prerun.close();void leave();entry.dispose();styles.dispose();button?.remove();if(G.MenuUI.open===wrapped)G.MenuUI.open=oldOpen;window.removeEventListener('pagehide',suspend);document.removeEventListener('visibilitychange',hidden);document.removeEventListener('click',back,true);document.removeEventListener('keydown',back,true);}
 return Object.freeze({stage:EXTRACTION_CLIENT_STAGE,installed:true,nativeReady:false,start,leave,dispose,get session(){return session;},get presenter(){return presenter;},entry});
}

export function install(G) {
  // G arrives as a parameter of the linked module; this never touches a global.
  // The phase HUD catalog fills globalThis.PT_LOCALES (read once at boot by i18n); hand it to the live dictionary.
  for (const [language, values] of Object.entries(globalThis.PT_LOCALES || {})) {
    const extraction = Object.fromEntries(Object.entries(values).filter(([key]) => /^extraction(?:[A-Z]|\.)/.test(key)));
    G.I18n.register(language, extraction);
  }
  G.ExtractionHost = mount({ G, document: window.document, window });
}
