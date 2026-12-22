/* Mega 428: a ghost copy of the sprite jumps while the real one stays put; shared gameplay records keep all landing marks at world points.
 * Overlapping3-second casts retain old rings; only the newest eligible pose draws the caster. */
(()=>{
 const base=G.MegaSignatureFX;if(!base)return;
 const on=()=>G.MEGA_FLAGS?.mega428V1===true,visible=()=>!G.Settings?.get('hideAttacks')&&(G.Settings?.attackAlpha(true)??1)>0,reduced=()=>G.Settings?.get('calm')||G.Settings?.get('reduceMotion');
 let active=[];
 const showing=a=>a&&on()&&visible()&&!reduced()&&!a.player.dead&&!a.player.visualDisposed;
 const hopping=a=>showing(a)&&a.sim.time>=.28&&a.sim.time<3.76&&a.player.anim?.draw;
 const pose=player=>[...active].reverse().find(a=>(!player||a.player===player)&&hopping(a));
 G.MegaSignatureFX=Object.freeze({...base,
  cast(player,move,options={}){if(!on()||move?.megaEffect!=='mega-signature-428'||reduced())return base.cast(player,move,options);
   if(options.ghost||!visible()||player?.dead||!Number.isFinite(player?.x)||!Number.isFinite(player?.y))return false;
   const shared=options.bounce428;if(!shared&&active.some(a=>a.player===player))return false;
   const sim=shared?.sim||G.MegaBounce428.create(player,G.EnemyMgr?.all?.()||[]);if(!sim.hops.length)return false;
   active.push({player,sim,shared:!!shared,origin:{x:player.x,y:player.y}});return true;},
  update(dt){base.update(dt);if(!Number.isFinite(dt)||dt<0)return;for(const a of active)if(!a.shared)a.sim.step(dt);active=active.filter(a=>!a.sim.done&&!a.player.dead&&!a.player.visualDisposed);},
  // 1.45 preprod: the real sprite stays in place; only a translucent copy jumps (visual only).
  hidesCaster(player){return !!base.hidesCaster?.(player);},
  draw(ctx){base.draw(ctx);for(const a of active){if(!showing(a))continue;ctx.save();try{ctx.globalAlpha*=Math.min(1,Math.max(0,G.Settings?.attackAlpha(true)??1));ctx.imageSmoothingEnabled=false;const o=a.origin;ctx.translate(o.x,o.y-(G.LIFT??0));const hops=a.sim.hops.map(h=>({...h,sx:h.sx-o.x,sy:h.sy-o.y,gx:h.gx-o.x,gy:h.gy-o.y}));window.Recipe428.drawFrame(ctx,a.sim.time,{hops,fillK:0,ringK:.75,single:true,one:true});}finally{ctx.restore();}}
   const a=pose();if(a){const p=a.player,q=a.sim.pose();p.anim.draw(ctx,q.x,q.y-q.z,{flash:p.flash>0,softFlash:true,alpha:.55*Math.min(1,Math.max(0,G.Settings?.attackAlpha(true)??1)),color:'#ffcb3d'});}},
  clear(owner){active=owner?active.filter(a=>a.player!==owner):[];return base.clear(owner);}
 });
})();
