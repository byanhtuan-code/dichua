/* Native move artwork loader and bounded recolor cache. No engine registration side effects.
   FX shapes come precomputed from assets/moves12/fx-shapes.json (tools/moves12-fx-shapes.mjs): canvas pixel reads
   are noised by privacy browsers, so the game never reads them. Art failures are logged and never block the game:
   FX are drawn by the shared procedural families either way; icon() returns null for an icon that failed. */
G.Moves12Art = (() => {
  let promise=null,state='idle',errors=[],decoded=0;
  const images=new Map(),shapes=new Map(),colored=new Map();
  // Reuse the project's procedural sprite families; retained PNGs remain source/provenance material.
  const families={
    'fx-venoshock-burst.png':'blob','fx-metal-burst-shards.png':'shard',
    'fx-avalanche-block.png':'rock','fx-phantom-force-rift.png':'shadow',
    'fx-tailwind-gust.png':'wind','fx-electroweb-node.png':'web','fx-electroweb-thread.png':'bolt',
    'fx-knock-off-claw.png':'claw','fx-attack-order-bug.png':'needle','fx-rollout-boulder.png':'rock',
    'fx-circle-throw-trail.png':'streak','fx-circle-throw-dust.png':'impact',
    'fx-charm-heart.png':'heart','fx-scale-shot-scale.png':'shard'
  };
  let contract=null;
  const json=async url=>{const response=await fetch(url,{mode:'cors',credentials:'omit'});if(!response.ok)throw Error(url.split('/').at(-1)+' HTTP '+response.status);return response.json();};
  const validRows=(rows,w,h)=>Array.isArray(rows)&&rows.length===h&&rows.every(r=>typeof r==='string'&&r.length===w&&/^[.odmlw]*$/.test(r))&&rows.some(r=>/[^.]/.test(r));
  // Always resolves: whatever fails is recorded in status().errors and logged once.
  function ready() {
    if(promise)return promise;
    state='loading';promise=(async()=>{
      try{contract=await json('assets/moves12/contract.json');}catch(error){errors.push('contract: '+error.message);}
      if(contract){
        let data=null;try{data=await json('assets/moves12/fx-shapes.json');}catch(error){errors.push('fx-shapes: '+error.message);}
        for(const spec of data?contract.fx:[]){
          const entry=data.fx?.[spec.file],[w,h]=spec.frame;
          if(!entry||entry.frame?.[0]!==w||entry.frame?.[1]!==h||!Array.isArray(entry.frames)||entry.frames.length!==spec.frames||!entry.frames.every(rows=>validRows(rows,w,h))){errors.push(spec.file+': invalid shape');continue;}
          shapes.set(spec.file,entry.frames.map(rows=>({w,h,rows:rows.slice(),anchor:[w/2,h/2],directed:!!spec.directed})));
        }
        await Promise.all(contract.icons.map(async({id})=>{
          const file=`icon-${id}.png`,[w,h]=contract.icon_size;
          try{
            const img=new Image();img.crossOrigin='anonymous';img.src='assets/moves12/'+file;await img.decode();
            if(img.width!==w||img.height!==h)throw Error('Invalid dimensions');
            images.set(file,img);decoded++;
          }catch(error){errors.push(file+': '+error.message);}
        }));
      }
      state='ready';
      if(errors.length)console.error('[moves12 art] degraded: '+errors.join('; '));
    })();return promise;
  }
  function draw(ctx,file,x,y,{type,frame=0,angle=0,scale=2,alpha=1}={}) {
    const shape=families[file];if(!shape||!G.VFX?.SHAPES[shape])throw Error('Unknown moves12 FX '+file);
    if(!G.VFX.PAL[type])throw Error('Unknown moves12 palette '+type);
    // VFX scale is measured in the shared sprite pixel size; this API accepts native pixel scale.
    G.VFX.draw(ctx,shape,type,x,y,{frame,angle,scale:scale/(G.Sprites.PX||2),alpha});return true;
  }

  function drawBadge(ctx,x,y,size=8,color='#b3efff'){ctx.save();ctx.strokeStyle=color;ctx.lineWidth=Math.max(1,size/8);ctx.beginPath();ctx.moveTo(x,y+size*.6);ctx.bezierCurveTo(x+size*.25,y,x+size*.5,y+size,x+size,y+size*.3);ctx.stroke();ctx.restore();}
  return {version:1,ready,status:()=>({state,degraded:errors.length>0,errors:errors.slice(),decoded,colored:colored.size}),icon:id=>images.get(`icon-${id}.png`)||null,frames:file=>shapes.get(file)||null,
    register:callback=>{if(state!=='ready')throw Error('moves12 art not ready');for(const [name,shape] of Object.entries(families)){const def=G.VFX?.SHAPES[shape];if(!def)throw Error('Missing shared FX '+shape);callback(name,def);}},draw,drawBadge};
})();
