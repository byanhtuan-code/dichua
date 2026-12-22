/* Mega gallery scenes for dex 303, 334, 354, 359, 380 and 381 (wiring M2). js/entities/mega-signature-fx.js, js/systems/combat.js and the
 * signature rows stay unchanged; this file wraps G.MegaSignatureFX (loaded before it) so that, only when the flag
 * G.MEGA_FLAGS.mega<dex>V1 is exactly true (default false), the procedural recipe js/entities/mega-gallery/recipe-<dex>.js is drawn for the
 * effect id 'mega-signature-<dex>'. With the flag off every call is delegated unchanged.
 * The scene is a drawing on top of the native cast: cast() returns false, so the native damaging cast of the resolved start move runs
 * exactly as before and nothing here deals, changes or reads damage. The scene advances with game time (update(dt)), follows the live caster each
 * frame and takes its targets from the live enemies (G.EnemyMgr) near the caster at cast time; a target keeps being followed through its object
 * until it dies. With no live target the target-driven scenes (303, 354, 359, 380) draw nothing: no target data is invented.
 * Recipe space: world units relative to the caster feet (feet = x, y + FEET_DY - G.LIFT, the baked-sheet anchor). Presentation only. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const FEET_DY = 24, SQ = 0.62, MAX_PER_DEX = 2;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const finite = (...v) => v.every(Number.isFinite);
  const bodyH = p => (Number.isFinite(p.bodyH) && p.bodyH > 0 ? p.bodyH : 24);
  const radius = p => (Number.isFinite(p.r) && p.r > 0 ? p.r : 12);
  const live = e => e && !e.dead && finite(e.x, e.y);
  const near = (p, reach) => {
    const all = G.EnemyMgr?.queryCircle ? G.EnemyMgr.queryCircle(p.x, p.y, reach) : (G.EnemyMgr?.all?.() || []);
    return all.filter(e => live(e) && !e.remote && Math.hypot(e.x - p.x, e.y - p.y) <= reach)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
  };
  // Offset of a target from the caster, in recipe space; a dead target keeps its last offset.
  const rel = (s, e) => {
    if (live(e)) s.last.set(e, [e.x - s.player.x, e.y - s.player.y]);
    return s.last.get(e) || [0, 0];
  };
  const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  // dex -> { life: seconds, reach, init(s, enemies) -> bool, cfg(s) -> recipe cfg }
  const SPEC = {
    // Two jaws on the two densest crowd centres within reach of the caster. The centres are WORLD points fixed at cast (owner 17.11
    // ADDENDUM 3: marks stay where they landed); with the 303 gameplay on they are the damaging centres of js/systems/mega-play-rough-303.js.
    303: {
      life: 1.4, reach: 230,
      init(s, list) {
        const rec = s.options?.play303;
        if (rec) { s.world = rec.centres.map(c => [c.x, c.y]); return true; }
        if (!list.length) return false;
        const crowd = skip => {
          let best = null, bestN = -1;
          for (let i = 0; i < list.length; i += Math.max(1, Math.floor(list.length / 30))) {
            const e = list[i];
            if (skip && Math.hypot(e.x - skip.x, e.y - skip.y) < 49.5) continue;
            const n = list.reduce((c, o) => c + (Math.hypot(o.x - e.x, o.y - e.y) <= 50 ? 1 : 0), 0);
            if (n > bestN) { best = e; bestN = n; }
          }
          return best;
        };
        const first = crowd(null), second = crowd(first);
        s.second = !!second;
        s.world = (second ? [first, second] : [first]).map(e => [e.x, e.y]);
        if (!second) s.world.push([s.world[0][0] + 27.5 * Math.cos(Math.PI / 4), s.world[0][1] + 19.25 * Math.sin(Math.PI / 4)]);
        return true;
      },
      cfg(s) {
        return { centers: s.world.map(([x, y]) => [x - s.player.x, y - s.player.y]), bodyH: bodyH(s.player) };
      }
    },
    // Rings of notes and feathers around the caster; no target data is needed.
    334: {
      life: 2.2, reach: 0,
      init(s) { const rec = s.options?.play334; if (rec) s.origin = { x: rec.x, y: rec.y }; return true; },
      cfg: s => ({ N: 5, R: 276, bodyH: bodyH(s.player), pr: radius(s.player), dens: 1.6 })
    },
    // Up to five shadow claws, one under each of the nearest live enemies; the grab point follows the enemy.
    354: {
      life: 3.5, reach: 220,
      init(s, list) {
        if (s.options?.play354) { s.clawRecord = s.options.play354; return true; }
        if (!list.length) return false;
        s.targets = list.slice(0, 5);
        s.p0 = s.targets.map(e => rel(s, e).slice());
        return true;
      },
      cfg(s) {
        if (s.clawRecord) return { claws: s.clawRecord.claws.map((c,i)=>({
          p0:[c.p0.x-s.player.x,c.p0.y-s.player.y], p1:[c.point.x-s.player.x,c.point.y-s.player.y],ox:0,i
        })),R:82.8,bodyH:bodyH(s.player) };
        return { claws: s.targets.map((e, i) => ({ p0: s.p0[i], p1: rel(s, e), ox: 0, i })), R: 82.8, bodyH: bodyH(s.player) };
      }
    },
    // A fan of seven crescents from the aim; a cut lands on each live enemy inside a crescent's lane.
    359: {
      life: 1.0, reach: 172.5,
      init(s, list) {
        if (s.options?.play359) { s.fanRecord=s.options.play359; s.origin={x:s.fanRecord.x,y:s.fanRecord.y}; return true; }
        if (!list.length || !finite(s.player.aim)) return false;
        s.a0 = s.player.aim; s.targets = list; s.cutAt = new Map();
        return true;
      },
      cfg(s) {
        if(s.fanRecord) return { a0:s.fanRecord.a0,N:7,R:172.5,bodyH:bodyH(s.player),pr:radius(s.player),
          cuts:s.fanRecord.cuts.map(c=>({...c,x:c.x-s.origin.x,y:c.y-s.origin.y})) };
        const N = 7, step = Math.min(0.18, 2.6 / (N - 1)), mid = (N - 1) / 2, cuts = [], dl = [];
        [...Array(N).keys()].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b)
          .forEach((i, r) => { dl[i] = 0.22 + Math.floor(r / 2) * 0.03; });
        for (const e of s.targets) {
          const [x, y] = rel(s, e), ang = Math.atan2(y, x);
          let k = 0, best = Infinity;
          for (let i = 0; i < N; i++) { const d = angDiff(ang, s.a0 + (i - mid) * step); if (d < best) { best = d; k = i; } }
          if (best > step * 0.75) continue;
          if (!s.cutAt.has(e)) s.cutAt.set(e, { t: dl[k] + 0.34 * 0.9, x, y, ad: s.a0 + (k - mid) * step });
          const c = s.cutAt.get(e);
          if (live(e)) { c.x = x; c.y = y; }
          cuts.push({ t: c.t, x: c.x, y: c.y, ad: c.ad, crit: false });
          if (cuts.length >= 12) break;
        }
        return { a0: s.a0, N, R: 172.5, bodyH: bodyH(s.player), pr: radius(s.player), cuts };
      }
    },
    // Three mist orbs launched in turn at the nearest live enemies; each flies a straight ground path to where its target stood at cast.
    380: {
      life: 2.0, reach: 220,
      init(s, list) {
        if (!list.length) return false;
        const pr = radius(s.player); s.balls = [];
        for (let i = 0; i < 3; i++) {
          const e = list[i % list.length], [tx, ty] = rel(s, e), a = Math.atan2(ty, tx);
          const sx = Math.cos(a) * (pr + 6), sy = Math.sin(a) * (pr + 6) * SQ, path = [];
          const n = Math.max(2, Math.min(24, Math.round(Math.hypot(tx - sx, ty - sy) / 9.5)));
          for (let k = 1; k <= n; k++) path.push([sx + (tx - sx) * k / n, sy + (ty - sy) * k / n]);
          s.balls.push({ i, wait: i * 0.16, a, path, burstT: (path.length - 1) / 60 });
        }
        return true;
      },
      cfg: s => ({ R: 70, bodyH: bodyH(s.player), pr: radius(s.player), balls: s.balls })
    },
    // One luster beam sweeping from the aim angle at cast.
    381: {
      life: 1.9, reach: 0,
      init(s) { s.a0 = s.player.aim; return finite(s.a0); },
      cfg: s => ({ a0: s.a0, dir: 1, W: 34.4, bodyH: bodyH(s.player), pr: radius(s.player) })
    }
  };
  const BY_ID = Object.fromEntries(Object.keys(SPEC).map(d => ['mega-signature-' + d, Number(d)]));
  const on = dex => G.MEGA_FLAGS?.['mega' + dex + 'V1'] === true;
  let scenes = [];

  function castScene(dex, player, options) {
    if (options?.ghost || !visible() || reduced() || !finite(player?.x, player?.y)) return;
    if (scenes.filter(s => s.dex === dex).length >= MAX_PER_DEX) return;
    const spec = SPEC[dex], s = { dex, player, T: 0, life: spec.life, last: new Map(), options };
    if (!spec.init(s, spec.reach > 0 ? near(player, spec.reach) : [])) return;
    scenes.push(s);
  }
  function drawScene(ctx, s) {
    const recipe = globalThis['Recipe' + s.dex];
    if (!recipe) return;
    const p = s.player;
    ctx.save();
    try {
      ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
      ctx.imageSmoothingEnabled = false;
      const anchor = s.origin || p;
      ctx.translate(Math.round(anchor.x), Math.round(anchor.y + FEET_DY - (G.LIFT ?? 0)));
      recipe.drawFrame(ctx, s.T, SPEC[s.dex].cfg(s));
    } finally { ctx.restore(); }
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      const dex = BY_ID[move?.megaEffect];
      if (dex && on(dex)) { castScene(dex, player, options); return false; }
      return base.cast(player, move, options);
    },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0 || !scenes.length) return;
      for (const s of scenes) s.T += dt;
      scenes = scenes.filter(s => s.T < s.life && !s.player.dead && !s.player.visualDisposed && on(s.dex));
    },
    draw(ctx) { base.draw(ctx); if (scenes.length && visible() && !reduced()) for (const s of scenes) drawScene(ctx, s); },
    clear(owner) { scenes = owner ? scenes.filter(s => s.player !== owner) : []; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
