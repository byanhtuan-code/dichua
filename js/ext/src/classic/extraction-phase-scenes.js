const globalThis = Object.create(self, { G: { value: G } }); // S1b: the bundle keeps G private; these scripts read it as globalThis.G
(function(root){'use strict';
 const states=['idle','charging','launch'];
 function create({host,recipes,assets,catalog,L,readValues,resolveAsset,onEnter,onClose,opener,showSequence=false,reducedMotion=true,runPlates=root.G?.ExtractionRunPlates,nativeRun=null,isLost=null}={}){
  if(!host?.ownerDocument||!recipes?.getNativeRecipe||typeof readValues!=='function'||typeof resolveAsset!=='function')throw Error('PHASE_PORTS');
  if(typeof runPlates?.mount!=='function')throw Error('PHASE_HUD_PORT');
  if(typeof nativeRun?.mount!=='function')throw Error('PHASE_NATIVE_PORT');
  const doc=host.ownerDocument;let panel=null,nativeHandle=null,dead=false,bindings=[],last=null,lostTimer=null;
  // Display formatting only (values are validated and kept as numbers; the dictionary strings receive the shown text).
  const mmss=v=>{const t=Math.max(0,Math.floor(v));return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');},one=v=>String(Math.round(v*10)/10);
  const node=(tag,cls,text)=>{const n=doc.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  function text(ref,values){
   if(!ref||typeof ref.key!=='string'||!Object.hasOwn(catalog||{},ref.key)||typeof catalog[ref.key]!=='string'||!catalog[ref.key].trim()||catalog[ref.key]===ref.key||typeof L!=='function')throw Error('PHASE_KEY');
   const fx=v=>ref.key==='extractionHUD.tideCountdown'||ref.key==='extractionHUD.evacCountdown'?mmss(v):ref.key==='extractionHUD.distanceMeters'?String(Math.round(v)):ref.key==='extractionHUD.chargeSeconds'?one(v):v,L2=(key,...args)=>L(key,...args.map(fx));
   const result=recipes.resolveReference(ref,{catalog,L:L2,values}),expected=catalog[ref.key].replace(/\{(\d+)\}/g,(_,i)=>String(fx(values[ref.args[+i]?.fixture])??''));if(typeof result!=='string'||!result.trim()||result===ref.key||result!==expected)throw Error('PHASE_TRANSLATION');return result;
  }
  function clear(){if(lostTimer!==null){clearInterval(lostTimer);lostTimer=null;}nativeHandle?.dispose();nativeHandle=null;for(const off of bindings.splice(0))off();if(panel){for(const image of panel.querySelectorAll('img'))image.removeAttribute('src');panel.remove();}panel=null;last=null;}
  function close(){if(!panel)return;clear();if(opener?.isConnected)opener.focus();onClose?.();}
  function prepare(profile,phase){
   if(!states.includes(phase)||!['desktop','phone'].includes(profile))throw Error('PHASE_ID');
   const recipe=recipes.getNativeRecipe(profile,phase),values=readValues(profile,phase);
   if(!values||typeof values!=='object'||typeof values.then==='function')throw Error('PHASE_DATA');
   // Capture finite caller-owned values; never read artist capture fixtures or barFraction.
   const captured={};for(const key of ['tideSeconds','backpackUsed','backpackCapacity','pocketUsed','pocketCapacity','cratesOpened','cratesTotal','evacSeconds','distanceMeters','chargeElapsedSeconds','chargeTotalSeconds']){
    if(!Object.hasOwn(values,key)||!Number.isFinite(values[key])||values[key]<0)throw Error('PHASE_DATA');captured[key]=values[key];
   }
   for(const [used,total]of [['backpackUsed','backpackCapacity'],['pocketUsed','pocketCapacity'],['cratesOpened','cratesTotal'],['chargeElapsedSeconds','chargeTotalSeconds']])if(captured[used]>captured[total])throw Error('PHASE_DATA');
   const c=recipe.hud.commonCopy,s=recipe.hud.stateCopy;
   const labels=[c.partner,c.tide,c.phase,c.backpack.label,c.backpack.value,c.safePocket.label,c.safePocket.value,c.crates,s.evac,c.distance,...s.hintLines,...(s.counter?[s.counter]:[])].map(r=>text(r,captured));
   const buttons=[c.evacOpening,c.evacDeparture,recipes.getNativeRecipe(profile,'launch').hud.stateCopy.evac].map(r=>text(r,captured));
   const back=text({key:'extractionUI.back',args:[]},captured),title=buttons[states.indexOf(phase)];
   const outer=node('section','panel extraction-phase-panel');outer.setAttribute('aria-label',title);outer.setAttribute('data-profile',profile);outer.setAttribute('data-phase',phase);outer.setAttribute('data-run-state',typeof isLost==='function'&&isLost()===true?'lost':'alive');
   const toolbar=node('nav','extraction-phase-toolbar');toolbar.setAttribute('aria-label',title);outer.append(toolbar);
   /* HUD v3: lost-state heading from the existing death-screen key; shown by css only while data-run-state=lost. */
   {const heading=node('h2','extraction-phase-lost-title',L('extractionCard.fallTitle'));heading.setAttribute('role','status');outer.append(heading);}
   const listeners=[];
   for(const [i,label]of [...buttons,back].entries()){
    const b=node('button',i===3?'btn small ghost extraction-phase-button is-back':'btn small extraction-phase-button',label);b.type='button';if(i===3){const key=node('kbd','extraction-phase-key',L('extractionUI.escapeKey'));key.setAttribute('aria-hidden','true');b.append(key);}if(i<3)b.setAttribute('aria-pressed',String(i===states.indexOf(phase)));
    const click=()=>{if(i===3)close();else if(open(profile,states[i]))panel.querySelectorAll('button')[i].focus();};b.addEventListener('click',click);listeners.push(()=>b.removeEventListener('click',click));toolbar.append(b);
   }
   const copy=node('div','extraction-phase-copy');for(const label of labels)copy.append(node('p','',label));outer.append(copy);
   const stage=node('div','extraction-phase-art');stage.style.aspectRatio=recipe.viewport.width+'/'+recipe.viewport.height;stage.setAttribute('aria-hidden','true');outer.append(stage);
   const readouts={partner:[labels[0]],tide:labels.slice(1,3),backpack:[labels[3]+' '+labels[4],labels[5]+' '+labels[6]],crates:[labels[7]],evac:labels.slice(8,10),hint:labels.slice(10,s.counter?-1:undefined),counter:s.counter?labels[labels.length-1]:null};
   runPlates.mount({stage,recipe,copy:readouts,values:captured,nativePartner:true});
   // Optional standalone authored sequence; never positioned over the static balloon.
   if(showSequence===true&&reducedMotion===false){
    /* C9: only the pinned accepted one-shot asset may back the optional sequence. */
    const sequence=Object.values(assets).find(a=>a&&typeof a==='object'&&a.url===assets.sequenceURL&&a.sha256==='b90a63ec7b671233e36487d3453f741d8c8d99f5c2b8b79b9121b367f40743f2');
    if(typeof assets.sequenceURL!=='string'||!assets.sequenceURL.trim()||!sequence)throw Error('PHASE_SEQUENCE_ASSET');
const seq=node('figure','extraction-phase-sequence'),caption=node('figcaption','',text({key:'extractionHUD.departureInProgress',args:[]},captured)),image=node('img','');image.alt='';image.setAttribute('src',assets.sequenceURL);seq.append(image,caption);outer.append(seq);}
   const key=e=>{if(e.key==='Escape'){e.preventDefault();close();}};outer.addEventListener('keydown',key);listeners.push(()=>outer.removeEventListener('keydown',key));
   const nativeFrame=nativeRun.mount(stage,recipe);
   return {outer,listeners,profile,phase,nativeFrame};
  }
  function open(profile,phase){
   if(dead)return false;let next;
   try{next=prepare(profile,phase);}catch(_){if(!panel&&opener?.isConnected)opener.focus();return false;}
   // This presentation callback must not synchronously reenter the phase API.
   try{onEnter?.();clear();host.append(next.outer);panel=next.outer;nativeHandle=next.nativeFrame;bindings=next.listeners;last={profile,phase};if(typeof isLost==='function'){if(lostTimer!==null)clearInterval(lostTimer);lostTimer=setInterval(()=>{if(panel)panel.setAttribute('data-run-state',isLost()===true?'lost':'alive');},250);}return true;}catch(_){next.nativeFrame?.dispose();for(const off of next.listeners)off();next.outer.remove();clear();return false;}
  }
  function dispose(){if(dead)return;dead=true;clear();}
  return Object.freeze({enabled:false,nativeReady:false,open,close,dispose,get element(){return panel;},snapshot:()=>({enabled:false,nativeReady:false,disposed:dead,...last})});
 }
 const api=Object.freeze({create,enabled:false,nativeReady:false});if(typeof module==='object'&&module.exports)module.exports=api;else root.G.ExtractionPhaseScenes=api;
})(globalThis);
