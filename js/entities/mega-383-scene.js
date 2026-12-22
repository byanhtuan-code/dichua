/* Mega 383 scene hook (runtime). Flag G.MEGA_FLAGS.mega383V1, default false: with it off every call is delegated unchanged.
 * Draws the procedural recipe js/entities/mega-383-recipe.js live (see js/entities/mega-live-scene.js); presentation only, the native cast and its damage are untouched. */
(() => {
  G.MegaLiveScene?.install({
    id: 'mega-signature-383', flag: 'mega383V1', k: 1, duration: 1.5, targets: 3, freezeAnchorAt: 0.2,
    recipe: () => window.Recipe383 || null,
    // Row directions follow the nearest foes until the slam, then stay on the ground; missing rows fan out around the aim.
    begin: (p, tg) => ({ aim: Number.isFinite(p.aim) ? p.aim : 0, n: tg.length }),
    cfg: (s, T, live) => {
      const rows = live.map(p => Math.atan2(p.y, p.x));
      for (let i = rows.length; i < 3; i++) rows.push(s.aim + (i === 0 ? 0 : (i === 1 ? -1 : 1) * 0.55));
      if (s.rows && T >= 0.2) return { rows: s.rows, pr: 14, W: 30 };
      if (T >= 0.2) s.rows = rows;
      return { rows, pr: 14, W: 30 };
    },
    draw: (r, ctx, T, cfg) => r.drawFrame(ctx, T, cfg)
  });
})();

/* Gameplay-owned landing adapter. Existing presentation remains the OFF/native fallback. */
(()=>{
 const base=G.MegaSignatureFX;if(!base)return;let records=[];
 const on=()=>G.MEGA_FLAGS?.mega383V1===true;
 const visible=()=>!G.Settings?.get('hideAttacks')&&!G.Settings?.get('calm')&&!G.Settings?.get('reduceMotion')&&(G.Settings?.attackAlpha(true)??1)>0;
 G.MegaSignatureFX=Object.freeze({...base,
  cast(pl,m,o={}){if(!on()||m?.megaEffect!=='mega-signature-383'||!o.groundRecord)return base.cast(pl,m,o);if(!o.ghost)records.push(o.groundRecord);return true;},
  update(dt){base.update(dt);records=records.filter(r=>!r.over);},
  draw(ctx){base.draw(ctx);if(!on()||!visible())return;for(const r of records){ctx.save();try{ctx.translate(r.x,r.y);const k=G.MegaPrecipice383.K;ctx.scale(1/k,1/k);ctx.globalAlpha*=G.Settings?.attackAlpha(true)??1;window.Recipe383.drawFrame(ctx,r.t,G.MegaPrecipice383.cfg(r));}finally{ctx.restore();}}},
  clear(owner){records=owner?records.filter(r=>r.pl!==owner):[];return base.clear(owner);}
 });
})();
