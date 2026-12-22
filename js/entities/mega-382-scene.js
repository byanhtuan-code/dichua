/* Mega 382 scene hook (runtime). Flag G.MEGA_FLAGS.mega382V1, default false: with it off every call is delegated unchanged.
 * Draws the procedural recipe js/entities/mega-382-recipe.js live (see js/entities/mega-live-scene.js); presentation only, the native cast and its damage are untouched. */
(() => {
  G.MegaLiveScene?.install({
    id: 'mega-signature-382', flag: 'mega382V1', duration: 1.8, targets: 8,
    recipe: () => window.Recipe382 || null,
    begin: () => null,
    cfg: (s, T, live) => ({ R: 44, bodyH: 24, pr: 14, bolts: live.map((p, i) => ({ i, x: p.x, y: p.y, rep: false })) }),
    draw: (r, ctx, T, cfg) => r.drawFrame(ctx, T, cfg)
  });
})();

/* Gameplay-owned landing adapter. Existing presentation remains the OFF/native fallback. */
(()=>{
 const base=G.MegaSignatureFX;if(!base)return;let records=[];
 const on=()=>G.MEGA_FLAGS?.mega382V1===true;
 const visible=()=>!G.Settings?.get('hideAttacks')&&!G.Settings?.get('calm')&&!G.Settings?.get('reduceMotion')&&(G.Settings?.attackAlpha(true)??1)>0;
 G.MegaSignatureFX=Object.freeze({...base,
  cast(pl,m,o={}){if(!on()||m?.megaEffect!=='mega-signature-382'||!o.groundRecord)return base.cast(pl,m,o);if(!o.ghost)records.push(o.groundRecord);return true;},
  update(dt){base.update(dt);records=records.filter(r=>!r.over);},
  draw(ctx){base.draw(ctx);if(!on()||!visible())return;for(const r of records){ctx.save();try{ctx.translate(Math.round(r.x),Math.round(r.y+4));ctx.scale(1/3.2,1/3.2);ctx.globalAlpha*=G.Settings?.attackAlpha(true)??1;window.Recipe382.drawFrame(ctx,r.t,G.MegaOrigin382.cfg(r));}finally{ctx.restore();}}},
  clear(owner){records=owner?records.filter(r=>r.pl!==owner):[];return base.clear(owner);}
 });
})();
