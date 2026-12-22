/* Mega 381 adapter for the accepted recipe: live enemy aim and immutable world marks come from the gameplay record.
 * Load after mega-gallery-scene.js so that the legacy presentation wrapper cannot intercept this gameplay-owned cast. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const on = () => G.MEGA_FLAGS?.mega381V1 === true;
  const visible = () => !G.Settings?.get('hideAttacks') && !G.Settings?.get('calm') && !G.Settings?.get('reduceMotion') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  let active = [];
  G.MegaSignatureFX = Object.freeze({ ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== 'mega-signature-381' || !options.luster) return base.cast(player, move, options);
      if (options.ghost || !visible()) return false;
      active.push(options.luster); return true;
    },
    update(dt) { base.update(dt); active = active.filter(rec => !rec.over); },
    draw(ctx) {
      base.draw(ctx);
      if (!on() || !visible()) return;
      for (const rec of active) {
        const at = G.MegaLuster381.origin(rec);
        ctx.save();
        try {
          ctx.translate(at.x, at.y); ctx.imageSmoothingEnabled = false;
          ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
          window.Recipe381.drawFrame(ctx, rec.t, G.MegaLuster381.cfg(rec));
        } finally { ctx.restore(); }
      }
    },
    clear(owner) { active = owner ? active.filter(rec => rec.player !== owner) : []; return base.clear(owner); }
  });
})();
