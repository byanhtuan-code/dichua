/* Mega 229 enemy-ground renderer, OFF by default. The wrapped v42 renderer remains the OFF path. */
(() => {
  const base=G.MegaSignatureFX;if(!base)return;
  const on=()=>G.MEGA_FLAGS?.mega229V1===true;
  const reduced=()=>G.Settings?.get('calm')||G.Settings?.get('reduceMotion');
  const visible=()=>!G.Settings?.get('hideAttacks')&&(G.Settings?.attackAlpha(true)??1)>0;
  let active=[];
  G.MegaSignatureFX=Object.freeze({
    ...base,
    cast(player,move,options={}) {
      if(!on()||move?.megaEffect!=='mega-signature-229'||reduced())return base.cast(player,move,options);
      if(options.ghost||!visible()||player?.dead||!Number.isFinite(player?.x)||!Number.isFinite(player?.y))return false;
      const shared=options.eruption229, sim=shared?.sim||G.MegaEruption229.create(player,G.EnemyMgr?.all?.()||[]);
      if(!sim.targets.length||(!shared&&active.some(e=>e.owner===player)))return false;
      active.push({owner:player,sim,shared:!!shared});return true;
    },
    update(dt){base.update(dt);if(!Number.isFinite(dt)||dt<0)return;for(const e of active)if(!e.shared)e.sim.step(dt);active=active.filter(e=>!e.sim.done&&!e.owner.dead&&!e.owner.visualDisposed);},
    draw(ctx){base.draw(ctx);if(!on()||!visible()||reduced())return;ctx.save();try{ctx.globalAlpha*=Math.min(1,Math.max(0,G.Settings?.attackAlpha(true)??1));ctx.imageSmoothingEnabled=false;for(const e of active)G.MegaEruption229.draw(ctx,e.sim);}finally{ctx.restore();}},
    clear(owner){active=owner?active.filter(e=>e.owner!==owner):[];return base.clear(owner);}
  });
})();
