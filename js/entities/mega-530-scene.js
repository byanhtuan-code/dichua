/* Mega 530 scene hook (runtime). Flag G.MEGA_FLAGS.mega530V1, default false: with it off every call is delegated unchanged.
 * Draws the procedural drill-run recipe js/entities/mega-530-recipe.js (v8: retimed to the accepted reference) live (see js/entities/mega-live-scene.js); presentation only, the native cast and its damage are untouched.
 * The stop sequence is planned once at the cast from the nearest foes (recipe plan, same cluster rule as the offline version). While a leg of the run is still travelling its end
 * point follows the live foe; once the leg has ended the point stays on the ground, so the cones, star cracks and the final crater sit where the drill arrived, on the foe's real side
 * and never follow the caster (the scene anchor is frozen at the cast).
 * Caster pose: while the reference shows the drill body (spin from 1.67 s, dive from 2.08 s to 2.92 s after the cast) the real sprite is hidden (G.MegaSignatureFX.hidesCaster, the same
 * hook the other Mega scenes use in js/entities/player.js) and the artist's original pose frames (assets/mega-signatures/530-pose, Down-facing, 72x64, anchor 35.5/35.5) are drawn in its place, as drawn, no repainting. */
(() => {
  const K = 1;                                                        // recipe is in world units (gallery scale)
  const ID = 'mega-signature-530', POSE = 'assets/mega-signatures/530-pose/';
  const FRAMES = { spin: [2, 2, 2, 2, 2], dive: [3, 3, 6] };          // 60 Hz ticks per frame (pose.json)
  const images = new Map();
  let pose = null;                                                     // { pl, time, side }
  const on = () => G.MEGA_FLAGS?.mega530V1 === true;
  const timing = () => window.Recipe530?.timing;
  const image = name => {
    if (!images.has(name)) { const i = new Image(); i.decoding = 'async'; i.src = POSE + name + '.png'; images.set(name, i); }
    return images.get(name);
  };
  const frameAt = (ticks, t) => { const total = ticks.reduce((a, b) => a + b, 0); let n = Math.floor(t * 60) % total; for (let i = 0; i < ticks.length; i++) { if (n < ticks[i]) return i; n -= ticks[i]; } return 0; };
  const poseName = () => {
    const T = timing(), t = pose.time;
    return t < T.dive ? 'spin-0' + frameAt(FRAMES.spin, t - T.spin)
      : (pose.right ? 'diveR-0' : 'diveL-0') + Math.min(2, frameAt(FRAMES.dive, t - T.dive));
  };
  const poseActive = () => {
    const T = timing();
    if (!pose || !T || !on() || pose.pl.dead || pose.pl.visualDisposed || G.Settings?.get('hideAttacks') || G.Settings?.get('calm') || G.Settings?.get('reduceMotion') || (G.Settings?.attackAlpha(true) ?? 1) <= 0 || pose.time < T.spin || pose.time >= T.geyser) return false;
    const img = image(poseName());
    return !!(img.complete && img.naturalWidth);
  };
  G.MegaLiveScene?.install({
    id: ID, flag: 'mega530V1', targets: 12, k: K, reach: 300 / K, freezeAnchorAt: 0,
    recipe: () => window.Recipe530 || null,
    begin: (p, tg, recipe) => {
      const cfg = { fr: [tg.map(t => [(t.x - p.x) * K, (t.y - p.y) * K])], N: 4, R: 57.5 };
      const plan = recipe.plan(cfg);
      return { cfg, plan, end: plan.legs.length ? recipe.timing.end : 0 };
    },
    duration: s => s.end + 0.1,
    cfg: (s, T, live) => {
      const L = s.plan.legs;
      L.forEach((l, i) => {
        if (T < l.t0 + l.dur && live[s.plan.ids[i]]) l.b = [live[s.plan.ids[i]].x, live[s.plan.ids[i]].y];
        if (i) l.a = L[i - 1].b.slice();
      });
      if (L.length) s.plan.last = L[L.length - 1].b;
      return s.cfg;
    },
    draw: (r, ctx, T, cfg) => r.drawFrame(ctx, T, cfg)
  });
  // Gameplay-owned records bypass the standalone scene and retain their frozen world anchors.
  const inherited=G.MegaSignatureFX;
  let shared=[];
  G.MegaSignatureFX=Object.freeze({...inherited,
    cast(pl,move,options={}) {
      if(!options.drill530||!on()||move?.megaEffect!==ID)return inherited.cast(pl,move,options);
      if(options.ghost||G.Settings?.get('hideAttacks')||G.Settings?.get('calm')||G.Settings?.get('reduceMotion')||(G.Settings?.attackAlpha(true)??1)<=0)return false;
      shared.push(options.drill530);return true;
    },
    update(dt){inherited.update(dt);shared=shared.filter(r=>!r.done&&!r.pl.dead&&!r.pl.visualDisposed);},
    draw(ctx){inherited.draw(ctx);if(!on()||G.Settings?.get('hideAttacks')||G.Settings?.get('calm')||G.Settings?.get('reduceMotion'))return;
      for(const rec of shared){ctx.save();try{ctx.globalAlpha*=Math.min(1,Math.max(0,G.Settings?.attackAlpha(true)??1));ctx.imageSmoothingEnabled=false;const o=window.Recipe530.worldOrigin(rec.origin,G.LIFT??0);ctx.translate(o.x,o.y);ctx.scale(1/K,1/K);window.Recipe530.drawFrame(ctx,rec.time,rec.cfg);}finally{ctx.restore();}}
    },
    clear(owner){shared=owner?shared.filter(r=>r.pl!==owner):[];return inherited.clear(owner);}
  });
  // second wrapper: the caster pose (the live scene above owns the effect itself)
  const base = G.MegaSignatureFX;
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      const ok = base.cast(player, move, options);
      if (ok && on() && move?.megaEffect === ID && !options.ghost && !pose && window.Recipe530) {
        const first = G.MegaLiveScene?.targets?.(player, 1, 300 / K)?.[0];
        if (first) {
          pose = { pl: player, time: 0, right: options.drill530 ? options.drill530.plan.legs[0].b[0] >= 0 : first.x >= player.x };
          for (let i = 0; i < 5; i++) image('spin-0' + i);
          for (let i = 0; i < 3; i++) { image('diveL-0' + i); image('diveR-0' + i); }
        }
      }
      return ok;
    },
    update(dt) {
      base.update(dt);
      if (!pose || !(dt >= 0)) return;
      pose.time += dt;
      if (pose.pl.dead || pose.pl.visualDisposed || !timing() || pose.time >= timing().geyser + 0.05) pose = null;
    },
    hidesCaster(pl) { return poseActive() && pose.pl === pl || !!base.hidesCaster?.(pl); },
    draw(ctx) {
      base.draw(ctx);
      if (!poseActive() || G.Settings?.get('hideAttacks') || !Number.isFinite(pose.pl.x) || !Number.isFinite(pose.pl.y)) return;
      const pl = pose.pl, img = image(poseName());
      if (!img.complete || !img.naturalWidth) return;
      const k = (pl.anim?.scale ?? 1) * 2;                            // sprites.js: k = PX * scale, PX = 2
      ctx.save();
      try {
        ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, Math.round(pl.x - 35.5 * k), Math.round(pl.y - 35.5 * k), img.naturalWidth * k, img.naturalHeight * k);
      } finally { ctx.restore(); }
    },
    clear(owner) { if (!owner || pose?.pl === owner) pose = null; return base.clear(owner); }
  });
})();
