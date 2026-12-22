/* Mega 384 scene hook (runtime). Flag G.MEGA_FLAGS.mega384V1, default false: with it off every call is delegated unchanged.
 * Draws the procedural recipe js/entities/mega-384-recipe.js live (see js/entities/mega-live-scene.js); presentation only, the native cast and its damage are untouched. */
(() => {
  G.MegaLiveScene?.install({
    id: 'mega-signature-384', flag: 'mega384V1', duration: 2.4, targets: 1,
    recipe: () => window.Recipe384 || null,
    begin: (p) => ({ aim: Number.isFinite(p.aim) ? p.aim : 0 }),
    cfg: (s, T, live) => {
      const p = live[0] || { x: Math.cos(s.aim) * 120, y: Math.sin(s.aim) * 120 };
      return { tx: p.x, ty: p.y, R: 132, side: 1, comet: false, noDim: true, fillK: 0.35, flashK: 0.65, beamW: 0.86, beamA: 2, beamHold: true, coreK: 0, dome: 115, domeDy: -16, impAdv: 0.05, domeHold: 0.01667, domeEnd: 0.1 };
    },
    draw: (r, ctx, T, cfg) => r.drawFrame(ctx, T, cfg)
  });
})();

/* Gameplay-owned landing adapter. Existing presentation remains the OFF/native fallback.
 * Whenever the recipe is hidden (Calm, reduced motion, hidden attacks, zero alpha) the still contact cue is drawn by
 * G.MegaAscent384 through the MegaGameplay draw hook instead. */
(()=>{
 const base=G.MegaSignatureFX;if(!base)return;let records=[];
 const on=()=>G.MEGA_FLAGS?.mega384V1===true;
 const shown=()=>!G.Settings?.get('hideAttacks')&&(G.Settings?.attackAlpha(true)??1)>0;
 const quiet=()=>!!G.Settings?.get('calm')||!!G.Settings?.get('reduceMotion');
 G.MegaSignatureFX=Object.freeze({...base,
  cast(pl,m,o={}){if(!on()||m?.megaEffect!=='mega-signature-384'||!o.groundRecord)return base.cast(pl,m,o);if(!o.ghost)records.push(o.groundRecord);return true;},
  update(dt){base.update(dt);records=records.filter(r=>!r.over);},
  draw(ctx){base.draw(ctx);if(!on()||!shown())return;if(quiet())return;for(const r of records){const o=G.MegaAscent384.origin(r);ctx.save();try{ctx.translate(o.x,o.y);const k=1/G.MegaAscent384.K;ctx.scale(k,k);ctx.globalAlpha*=G.Settings?.attackAlpha(true)??1;window.Recipe384.drawFrame(ctx,r.t,G.MegaAscent384.cfg(r));}finally{ctx.restore();}}},
  clear(owner){records=owner?records.filter(r=>r.pl!==owner):[];return base.clear(owner);}
 });
})();
