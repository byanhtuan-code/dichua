/* Mega 310: play the existing lightning-fang recipe on the gameplay record's enemy anchors.
 * Pixel maps, palettes, jaw shapes and timings reuse the accepted recipe. The caster crop comes from the credited game sheet;
 * no reference-capture pixels are loaded. The origin and landed chain points stay in world coordinates. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const ID = 'mega-signature-310';
  const on = () => G.MEGA_FLAGS?.mega310V1 === true;
  const visible = () => !G.Settings?.get('hideAttacks') && !(G.Settings?.get('calm') || G.Settings?.get('reduceMotion')) && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  let active = null, sprite = null;
  function crop() {
    if (sprite) return sprite;
    const sheet = G.Sprites?.sheet('310/f/0001', 'Idle');
    if (!sheet?.ready) return null;
    const c = document.createElement('canvas'); c.width = 256; c.height = 358;
    const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sheet.img, 0, 0, 40, 56, 0, 0, c.width, c.height);
    sprite = { sprite: c, fx: Math.round(19.5 * 6.4), fy: Math.round((31.5 * 2 + 24) * 3.2) };
    return sprite;
  }
  const current = () => on() && active && !active.owner.dead && !active.owner.visualDisposed && active.time < 2 && G.MegaFang310?.active.includes(active);
  G.MegaFang310Scene = Object.freeze({ presenting: player => !!(current() && active.owner === player && active.time < 0.47 && visible() && crop()) });
  G.MegaSignatureFX = Object.freeze({
    ...base,
    hidesCaster(player) { return G.MegaFang310Scene.presenting(player) || !!base.hidesCaster?.(player); },
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== ID) return base.cast(player, move, options);
      if (options.ghost || !options.record) return false;
      active = options.record;
      return true;
    },
    draw(ctx) {
      base.draw(ctx);
      if (!current() || !visible()) return;
      const art = crop();
      if (!art) return;
      const cfg = { ...active.cfg, ...art, early: { ...active.cfg.early, ...art } };
      ctx.save();
      try {
        ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
        ctx.imageSmoothingEnabled = false;
        ctx.translate(active.origin.x, active.origin.y);
        window.Recipe310.drawFrame(ctx, active.time, cfg);
      } finally { ctx.restore(); }
    },
    clear(owner) { if (!owner || active?.owner === owner) active = null; return base.clear(owner); },
    async warm() { await base.warm(); if (on()) crop(); }
  });
})();
