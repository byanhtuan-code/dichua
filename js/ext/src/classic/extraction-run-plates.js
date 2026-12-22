const globalThis = Object.create(self, { G: { value: G } }); // S1b: the bundle keeps G private; these scripts read it as globalThis.G
(function(root,factory){'use strict';const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.G.ExtractionRunPlates=api;})(globalThis,function(){
 'use strict';
 function mount({stage,recipe,copy,values,nativePartner=false}={}){
  if(!stage?.ownerDocument||!['idle','charging','launch'].includes(recipe?.state))throw Error('RUN_PLATES_PORTS');
  const {width,height}=recipe.viewport||{},rects=recipe.hud?.reservedRects;
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||!Array.isArray(rects))throw Error('RUN_PLATES_LAYOUT');
  const ids=['partner','tide','backpack','crates','evac','hint'],selected=new Map();
  for(const id of ids){
   const matches=rects.filter(rect=>rect.id===id),rect=matches[0];
   if(matches.length!==1||!['x','y','w','h'].every(key=>Number.isFinite(rect[key]))||rect.x<0||rect.y<0||rect.w<=0||rect.h<=0||rect.x+rect.w>width||rect.y+rect.h>height)throw Error('RUN_PLATES_LAYOUT');
   if(!Array.isArray(copy?.[id])||!copy[id].length||copy[id].some(text=>typeof text!=='string'||!text.trim()))throw Error('RUN_PLATES_COPY');
   selected.set(id,rect);
  }
  if(recipe.state==='charging'&&(!Number.isFinite(values?.chargeElapsedSeconds)||!Number.isFinite(values?.chargeTotalSeconds)||values.chargeElapsedSeconds<0||values.chargeTotalSeconds<=0||values.chargeElapsedSeconds>values.chargeTotalSeconds||typeof copy.counter!=='string'||!copy.counter.trim()))throw Error('RUN_PLATES_CHARGE');
  const doc=stage.ownerDocument,root=doc.createElement('div');root.className='extraction-run-plates';
  // The existing, unscaled dictionary transcript is the accessible readout for this decorative in-frame view.
  root.setAttribute('aria-hidden','true');root.setAttribute('data-native-world',nativePartner?'draw-submitted':'unavailable');root.setAttribute('data-phase',recipe.state);
  root.style.setProperty('--ex-reference-width',String(width));
  root.style.setProperty('--ex-reference-height',String(height));
  for(const [id,rect]of selected){
   if(id==='partner'&&nativePartner)continue;
   const plate=doc.createElement('section');plate.className='extraction-run-plate';plate.setAttribute('data-hud-plate',id);
   Object.assign(plate.style,{left:rect.x/width*100+'%',top:rect.y/height*100+'%',width:rect.w/width*100+'%',height:rect.h/height*100+'%'});
   plate.title=copy[id].join(' ');
   for(const label of copy[id]){const line=doc.createElement('p');line.textContent=label;plate.append(line);}
   if(id==='partner')plate.setAttribute('data-unavailable','PARTNER_PORTRAIT_HEALTH');
   if(id==='hint'&&recipe.state==='charging'){
    const row=doc.createElement('div');row.className='extraction-run-charge';
    const progress=doc.createElement('progress');progress.className='extraction-run-charge-bar';
    // Existing C4 HUD hint width: hintWidth - 128; native bar height is 7 pixels.
    progress.style.width='calc('+String(rect.w-128)+' * 100cqw / var(--ex-reference-width))';
    progress.max=values.chargeTotalSeconds;progress.value=values.chargeElapsedSeconds;
    const counter=doc.createElement('span');counter.textContent=copy.counter;row.append(progress,counter);plate.append(row);
   }else if(id==='hint'&&recipe.state==='idle')plate.setAttribute('data-unavailable','AMBER_HOLD_PROGRESS');
   root.append(plate);
  }
  stage.append(root);return root;
 }
 return Object.freeze({mount,enabled:false,registered:false,nativeReady:false});
});
