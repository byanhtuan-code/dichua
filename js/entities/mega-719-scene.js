/* Mega 719 presentation envelope: the accepted crystal recipe reads the same live simulation as gameplay.
 * Each cast has a fixed world origin, and recipe impact coordinates freeze on landing. Multiple casts can overlap
 * because the 3-second cooldown is shorter than the accepted 4.4-second residue lifetime. No new artwork is drawn here. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const on = () => G.MEGA_FLAGS?.mega719V1 === true;
  const visible = () => !G.Settings?.get('hideAttacks') && !(G.Settings?.get('calm') || G.Settings?.get('reduceMotion')) && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== 'mega-signature-719') return base.cast(player, move, options);
      return !options.ghost && !!options.record;
    },
    draw(ctx) {
      base.draw(ctx);
      if (!on() || !visible()) return;
      const K = G.MegaJewel719?.scale;
      for (const rec of G.MegaJewel719?.active || []) {
        if (rec.owner.dead || rec.owner.visualDisposed) continue;
        ctx.save();
        try {
          ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
          ctx.imageSmoothingEnabled = false;
          ctx.translate(rec.origin.x, rec.origin.y);
          ctx.scale(1 / K, 1 / K);
          window.CrystalRainRecipe.drawFrame(ctx, rec.sim, Math.min(rec.sim.frames.length - 1, Math.floor(rec.time * 30)));
        } finally { ctx.restore(); }
      }
    }
  });
})();
