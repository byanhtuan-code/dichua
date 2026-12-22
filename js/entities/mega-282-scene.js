/* Mega 282 scene hook: the accepted gallery art (MF282 in-game v6, accepted 15.11) drawn on the real targets of the cast.
 * The art is produced by the recipe the accepted pack was baked from (js/entities/mega-282-recipe.js = tools/mega-282-reference/recipe.js,
 * unchanged) with the bake's own pixel rules (tools/mega-282-reference/bake.html): 1 world pixel per canvas pixel, globalAlpha in steps of
 * 1/12, nearest-neighbour scaling. The only input that differs from the bake is where the orbs land: the live enemies chosen by
 * js/systems/mega-moon-282.js (orb 1 on the first enemy, orbs 2..6 on random enemies near it) instead of the recorded crowd.json positions.
 * With the reference crowd and targets the frames equal the accepted pack (tests/mega-282-reference-pixels.stand.cjs).
 * The flag G.MEGA_FLAGS.mega282V1 must be exactly true; otherwise every call is delegated unchanged. Presentation only: damage is dealt by
 * js/systems/mega-moon-282.js whatever this hook draws. The scene is anchored at the caster's feet (player x, y minus G.LIFT plus 24, the
 * same anchor as the accepted pack) and follows the caster; landed orbs stay on the ground point where they landed. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-282', FEET_DY = 24, FPS = 30, FRAMES = 52; // the accepted pack: 52 frames at 30 Hz
  const RECIPE = { R: 50.6, N: 6, fc: 21, seed: 282, fps: FPS };          // the accepted bake's recipe options (assets/mega-signatures/signature-282-v1.manifest.json params.recipe)
  const TOP = 300, MARGIN = 120;                                          // canvas room above the feet (sky column) and around the landings
  const on = () => G.MEGA_FLAGS?.mega282V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const finite = (...v) => v.every(Number.isFinite);
  let active = [], canvas = null, g = null;

  function surface(w, h) {
    if (!canvas) canvas = document.createElement('canvas');
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; g = null; }
    if (!g) {
      g = canvas.getContext('2d');
      // the bake's alpha rule: globalAlpha is stored in steps of 1/12. A resized canvas returns the same context object, which keeps
      // this own accessor; defining it again would throw (non-configurable) and abort the whole game frame, so define it once.
      const ga = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'globalAlpha');
      if (!Object.prototype.hasOwnProperty.call(g, 'globalAlpha')) Object.defineProperty(g, 'globalAlpha', { get() { return ga.get.call(this); }, set(v) { ga.set.call(this, Math.round(Math.max(0, Math.min(1, v)) * 12) / 12); } });
    }
    return g;
  }

  /* The live crowd: one constant track per orb, relative to the caster's current feet. A landed orb keeps the point it landed on. */
  function frameFor(effect) {
    const rec = effect.rec, pl = rec.pl, anchor = pl && !pl.dead && finite(pl.x, pl.y) ? { x: pl.x, y: pl.y } : rec.from;
    const rel = rec.beams.map(b => [b.at.x - anchor.x, b.at.y - anchor.y]);
    const tracks = rel.map(([x, y]) => [[0, x, y]]);
    const n = Math.min(FRAMES - 1, Math.floor(effect.time * FPS));
    const sim = window.MoonRecipe.simulate({ ...RECIPE, frames: n + 1, crowd: { tracks }, targets: rel.map((_, i) => i) });
    return { anchor, rel, sim, n };
  }

  function drawScene(ctx, effect) {
    if (!window.MoonRecipe) return;
    const { anchor, rel, sim, n } = frameFor(effect);
    const left = Math.ceil(Math.max(MARGIN, ...rel.map(p => -p[0] + MARGIN))), right = Math.ceil(Math.max(MARGIN, ...rel.map(p => p[0] + MARGIN)));
    const up = Math.ceil(Math.max(TOP, ...rel.map(p => -p[1] + TOP))), down = Math.ceil(Math.max(MARGIN, ...rel.map(p => p[1] + MARGIN)));
    const w = left + right, h = up + down, x2 = surface(w, h);
    x2.setTransform(1, 0, 0, 1, 0, 0); x2.clearRect(0, 0, w, h); x2.globalAlpha = 1; x2.imageSmoothingEnabled = false;
    x2.translate(left, up);
    window.MoonRecipe.drawFrame(x2, sim, n);
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(canvas, Math.round(anchor.x) - left, Math.round(anchor.y - (G.LIFT ?? 0) + FEET_DY) - up);
    } finally { ctx.restore(); }
  }

  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost || !options.moon || !visible() || reduced()) return false;
      active.push({ rec: options.moon, time: 0 });
      return true;
    },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0) return;
      for (const e of active) e.time += dt;
      active = active.filter(e => e.time < FRAMES / FPS);
    },
    draw(ctx) { base.draw(ctx); if (active.length && on() && visible() && !reduced()) for (const e of active) drawScene(ctx, e); },
    clear(owner) { active = owner ? active.filter(e => e.rec.pl !== owner) : []; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
