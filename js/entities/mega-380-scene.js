/* Mega 380 scene hook: the accepted gallery art (Mega Mist Ball, craft v10) drawn on the real balls of the cast.
 * The art is produced by the recipe the gallery clip was made from (js/entities/mega-380-recipe.js = tools/mega-380-reference/recipe.js,
 * unchanged); this hook only supplies its cfg (R, bodyH, pr, and per ball the charge wait, the body-edge angle, the ground path at 60 Hz
 * and the burst time) from the live balls of js/systems/mega-mist-380.js, and draws one frame per game frame at T = seconds since the cast.
 * Everything is drawn into an offscreen canvas at 1 world pixel per canvas pixel and scaled by nearest neighbour, as the 282 hook does.
 * The flag G.MEGA_FLAGS.mega380V1 must be exactly true; otherwise every call is delegated unchanged. Presentation only: damage is dealt
 * by js/systems/mega-mist-380.js whatever this hook draws. The scene is anchored at the caster's ground position (player x, y)
 * and follows the caster during the charge; a flying or burst ball stays at its world position. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-380', MAX_LIFE = 6;
  const on = () => G.MEGA_FLAGS?.mega380V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const finite = (...v) => v.every(Number.isFinite);
  const TOP = 320, MARGIN = 140, LIMIT = 900;
  let active = [], canvas = null, g = null;

  function surface(w, h) {
    if (!canvas) canvas = document.createElement('canvas');
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; g = null; }
    if (!g) g = canvas.getContext('2d');
    return g;
  }

  /* The recipe's cfg for this frame: ground paths relative to the caster's current feet, padded to the expected flight length so the
     ball's rising height follows the flight; a burst ball carries its final path and burst time. */
  function cfgFor(rec, anchor) {
    const geo = G.MegaMist380.geometry;
    const balls = rec.balls.map(b => {
      const pts = b.pts || [];
      const path = pts.map(p => [p.x - anchor.x, p.y - anchor.y]);
      if (!b.done) for (let k = path.length; k < b.expected; k++) path.push(path[path.length - 1] || [0, 0]);
      return { i: b.i, wait: b.wait, a: b.a, path, burstT: b.done ? b.burstT : 1e9 };
    });
    return { R: geo.R, bodyH: geo.BODY_H, pr: geo.PR, balls };
  }

  function drawScene(ctx, effect) {
    const rec = effect.rec, pl = rec.pl, anchor = pl && !pl.dead && finite(pl.x, pl.y) ? { x: pl.x, y: pl.y } : rec.from;
    const cfg = cfgFor(rec, anchor);
    let minX = -MARGIN, maxX = MARGIN, minY = -TOP, maxY = MARGIN;
    for (const b of cfg.balls) for (const [x, y] of b.path) { minX = Math.min(minX, x - MARGIN); maxX = Math.max(maxX, x + MARGIN); minY = Math.min(minY, y - TOP); maxY = Math.max(maxY, y + MARGIN); }
    const left = Math.min(LIMIT, Math.ceil(-minX)), right = Math.min(LIMIT, Math.ceil(maxX)), up = Math.min(LIMIT, Math.ceil(-minY)), down = Math.min(LIMIT, Math.ceil(maxY));
    const w = left + right, h = up + down, x2 = surface(w, h);
    x2.setTransform(1, 0, 0, 1, 0, 0); x2.clearRect(0, 0, w, h); x2.globalAlpha = 1; x2.imageSmoothingEnabled = false;
    x2.translate(left, up);
    window.Recipe380.drawFrame(x2, rec.t, cfg);
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(canvas, Math.round(anchor.x) - left, Math.round(anchor.y) - up);
    } finally { ctx.restore(); }
  }

  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost || !options.mist || !visible() || reduced()) return false;
      active.push({ rec: options.mist, age: 0 });
      return true;
    },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0) return;
      for (const e of active) e.age += dt;
      active = active.filter(e => !e.rec.over && e.age < MAX_LIFE);
    },
    draw(ctx) { base.draw(ctx); if (active.length && on() && visible() && !reduced() && window.Recipe380) for (const e of active) drawScene(ctx, e); },
    clear(owner) { active = owner ? active.filter(e => e.rec.pl !== owner) : []; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
