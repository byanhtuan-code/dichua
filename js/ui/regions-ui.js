G.RegionsUI=(()=>{
  const $=id=>document.getElementById(id);
  // 1.3.1 (D-347): the legendary shown on each region card, display only (bosses, pools and rewards never read it). Kanto,
  // Johto, Hoenn and Sinnoh take their regional finale boss (G.BOSS_FINAL); this list holds the other five and is the
  // one line to change if the owner picks other species.
  const LEGEND=Object.freeze({unova:643,kalos:716,alola:791,galar:888,paldea:1007});
  const legendOf=id=>(G.BOSS_FINAL&&G.BOSS_FINAL.bosses[id]&&G.BOSS_FINAL.bosses[id].dex)||LEGEND[id]||0;
  let active=false, playAttempt=0;
  // T040: the server-confirmed regional final-boss win mark; an unconfirmed victory shows as such with a retry (no local mark).
  const markHtml=id=>{const m=G.RegionFinalNet?.markOf(id);return m==='ok'?`<b class="rc-final-mark">${G.L('regions.finalMark')}</b>`:m==='pending'?`<b class="rc-final-mark pending" data-final-retry="1">${G.L('regions.finalPending')}</b>`:'';};
  let marksAsked=false;
  function close(){playAttempt++;if(active){active=false;G.UI.disposeSprites($('regions-grid'));G.UI.chrome(true);}}
  function open(){
    playAttempt++;active=true;$('regions-play').disabled=false;G.UI.chrome(false);
    $('regions-help').textContent=G.L('regions.helpChain');
    const state=G.Regions.ensure(G.DB.save),grid=$('regions-grid');
    G.UI.disposeSprites(grid);
    grid.innerHTML=G.Regions.ALL.map((r,i)=>{
      const ok=G.Regions.unlocked(r.id,state),selected=state.selected===r.id;
      // The region name with its generation (the gacha tab label; ALL is in generation order), then the existing unlock
      // condition or record.
      return `<button class="region-card cell${selected?' selected':''}${ok?'':' locked'}" data-region="${r.id}" aria-pressed="${selected}" ${ok?'':'disabled'}><span class="rc-art"><img src="assets/regions/${r.id}.png" width="720" height="400" alt=""></span><span class="rc-name">${G.L('ui.e72111e7be',r.name,i+1)}</span><span>${G.L('regions.desc.'+r.id)}</span><small>${ok?G.L('regions.best',state.best[r.id]):G.Regions.soon(r.id)?G.L('regions.soon'):G.L('regions.locked',G.Regions.ALL[i-1].name,G.REGIONS.unlockLevels[i])}</small></button>`;
    }).join('');
    grid.querySelectorAll('[data-region]').forEach(b=>{
      const r=G.Regions.BY[b.dataset.region],dex=legendOf(r.id);
      // The region's legendary from our own sprites: in colour when the region is open, a dark silhouette (a CSS filter on
      // the same frame, no new art and no pixel reads) while it is locked.
      // fitContent sizes the canvas to its box and fits the whole frame inside it with a margin, so large legendaries are
      // never cut at the edge; steady keeps one size through the chosen native loop (Q42).
      if(dex&&G.DEX_BY[dex]){
        const box=document.createElement('span');box.className='rc-legend-box';
        // Unova's wider native wings need room for the same integer fit as adjacent legends: the 67 px wing span fits
        // twice in a 136 px box, which phone landscape cards reach at 62 % of the map (Q42).
        // Walk provides a continuous native wing cycle instead of Idle's long first-frame hold.
        const unova=r.id==='unova';
        if(unova){box.style.width='max(50%, min(136px, 62%))';box.style.minWidth='72px';}
        // Kalos by the same rule: Xerneas' 53 px Idle span fits twice in a 108 px box, which phone landscape cards
        // reach under the same 62 % cap; wider cards keep the default box.
        // On wide cards its 2x fit is also drawn a step larger (css .rc-legend-up).
        if(r.id==='kalos'){box.style.width='max(44%, min(108px, 62%))';box.classList.add('rc-legend-up');}
        const cv=G.UI.spriteCanvas(dex,96,96,{fitContent:true,targetHeight:96,steady:true,...(unova?{anim:'Walk'}:{})});
        cv.className='rc-legend'+(b.classList.contains('locked')?' silhouette':'');
        cv.dataset.dex=dex;
        box.appendChild(cv);b.querySelector('.rc-art').appendChild(box);
      }
      b.onclick=()=>{if(G.Regions.select(r.id))open();};
    });
    refreshMarks();
    if(!marksAsked&&G.RegionFinalNet){marksAsked=true;Promise.resolve(G.RegionFinalNet.loadMarks()).then(m=>{marksAsked=false;if(active&&m)refreshMarks();}).catch(()=>{marksAsked=false;});}
    $('regions-selected').textContent=G.L('regions.current',G.Regions.BY[state.selected].name);
    if (G.UI_V2_ENABLED === true) G.UIV2.paintRegion(state.selected);
    G.UI.show('scr-regions');
  }
  function refreshMarks(){$('regions-grid').querySelectorAll('[data-region]').forEach(b=>{b.querySelector('.rc-final-mark')?.remove();const h=markHtml(b.dataset.region);if(h){b.insertAdjacentHTML('beforeend',h);const el=b.querySelector('[data-final-retry]');if(el)el.onclick=e=>{e.stopPropagation();G.RegionFinalNet.retry().then(()=>{if(active)refreshMarks();});};}});}
  function init(){
    $('regions-back').onclick=()=>G.MenuUI.open();
    $('regions-play').onclick=async()=>{
      const attempt=++playAttempt,save=G.DB.save,created=save.created,partner=save.partner,region=G.Regions.ensure(save).selected;
      const button=$('regions-play');button.disabled=true;
      try{
        // A limited-banner proof for the partner needs no C8 ledger refresh.
        const needed=G.Server?.me?.c8MegaEnabled===true&&G.Cloud?.signedIn&&!G.DB?.guest&&G.PLAYER_MEGAS?.some(m=>m.dex===partner&&m.key!=='382/f/0001'&&G.MegaForms?.isHidden?.(m.key)!==true)&&!G.Mega?.soloProofView?.()?.owned?.includes(partner);
        // The menu's background ledger refresh can overlap this one and claim the ledger after it, so this refresh
        // returns false with a confirmed proof (owner: first Start run with Gengar did nothing). Ask once more.
        const ready=!needed||await G.MegaCalendarUI.prepareSoloRun()||attempt===playAttempt&&await G.MegaCalendarUI.prepareSoloRun();
        if(attempt!==playAttempt||!active||G.Game.state!=='ui'||G.DB.save!==save||save.created!==created||save.partner!==partner||G.Regions.ensure(save).selected!==region)return;
        // No C8 server or a failed refresh never blocks the run; Mega is just unavailable in it.
        if(!ready)G.UI.toast(G.L('megaMenu.unknownOwnership'),5000);
        G.Game.startRun();
      }finally{if(attempt===playAttempt)button.disabled=false;}
    };
  }
  return {init,open,close,LEGEND,legendOf,get active(){return active;}};
})();
