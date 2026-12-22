/* VFX stage 2 visuals for hits and two moves, layered over the reviewed move code (combat.js, enemy.js, projectile.js
   and vfx.js keep their exact bytes): critical and super-effective hits burst on the body, Thunderbolt's chain is drawn
   as top-down bolts with a zap on each target, and Dark Pulse's ring of shots reads as one wave leaving the caster
   over a dark burst. Visual only: damage, targets, shots and timing stay with the original code. */
(() => {
  const PX = G.Sprites.PX;

  // Critical and super-effective hits: a burst on the body; the sheet's floor sits 14 art px under the hit point.
  if (G.Enemy && G.Enemy.prototype.showHurt) {
    const showHurt = G.Enemy.prototype.showHurt;
    G.Enemy.prototype.showHurt = function (d, color, dirX = 0, dirY = 0, eff = null) {
      const out = showHurt.apply(this, arguments);
      if (eff === 'crit' || eff === 'super')
        G.FX.sheet(eff === 'crit' ? 'crit' : 'strong', this.x, this.y - this.bodyH * 0.5 + 14 * PX, { flip: dirX < 0 });
      return out;
    };
  }

  // A small dark mote with a light core, the shape each Dark Pulse shot takes on the wave.
  G.VFX.SHAPES.pulseMote = { w: 5, h: 5, gen(P) {
    for (const [x, y] of [[2, 0], [1, 1], [3, 1], [0, 2], [4, 2], [1, 3], [3, 3], [2, 4]]) P.set(x, y, 'o');
    for (const [x, y] of [[2, 1], [1, 2], [3, 2], [2, 3]]) P.set(x, y, 'm');
    P.set(2, 2, 'w');
  } };

  const forMove = G.VFX.forMove;
  G.VFX.forMove = function (m) {
    const v = forMove.apply(this, arguments);
    if (m && m.id === 'thunderbolt') v.bolt = true;
    else if (m && m.id === 'dark-pulse') { v.pulse = true; v.proj = 'pulseMote'; }
    return v;
  };

  // Thunderbolt: each hop's lightning beam becomes a jagged top-down bolt and a zap on the target it reaches.
  const beam = G.FX.beam;
  G.FX.beam = function (x, y, angle, len, width, color, fx = {}) {
    if (!fx || !fx.bolt) return beam.apply(this, arguments);
    const tx = x + Math.cos(angle) * len, ty = y + Math.sin(angle) * len;
    G.FX.bolt(x, y, tx, ty, fx.pal);
    G.FX.sheet('zap', tx, ty + 10 * PX, { flip: tx < x, light: 0.3 });
  };

  // Dark Pulse: the shots of one cast leave the same point in the same tick; the first starts the wave and the burst,
  // the rest join it.
  if (G.Projectiles && G.Projectiles.spawn) {
    const spawn = G.Projectiles.spawn;
    let wave = null;
    G.Projectiles.spawn = function (p) {
      if (p && p.vis && p.vis.pulse) {
        const sp = Math.hypot(p.vx || 0, p.vy || 0) || 1, ox = p.x - (p.vx || 0) / sp * 3, oy = p.y - (p.vy || 0) / sp * 3;
        const now = performance.now();
        if (!(wave && wave.owner === p.owner && now - wave.at < 4 && Math.abs(wave.x - ox) < 2 && Math.abs(wave.y - oy) < 2)) {
          wave = { owner: p.owner, at: now, x: ox, y: oy };
          G.FX.pulse(ox, oy, sp, p.life || 1, p.vis.pal);
          G.FX.sheet('darkburst', ox, oy);
        }
      }
      return spawn.apply(this, arguments);
    };
  }
})();

/* VFX stage 3, the variants the owner chose (DECISIONS-OWNER-VFX-STAGE3-20261103.md): enemy defeat A calm, starter-type hits
   A calm with a cap and an automatic step down when the frame rate drops, boss arrival B (a fall onto a dust slam), boss
   defeat B (the body rises and fades under a golden firework), chests A (the small one smaller and weaker), the Pokeball
   pickup B calm, shiny B (sunburst on appearance, burst and glints on the catch) and the player's faint B (an iris that
   closes on the player). Visual only: loot, damage, timing and state stay with the original code. Each hook returns
   false while its sheet is still loading, so the caller keeps its old effect. */
G.FXStage3 = (() => {
  const PX = G.Sprites.PX, S = () => G.FXSheets;
  const SHEETS = ['s3-poof', 's3-hit-fire', 's3-hit-water', 's3-hit-grass', 's3-boss-slam', 's3-boss-firework', 's3-bigchest',
    's3-chest', 's3-ball', 's3-shiny-sun', 's3-shiny-catch', 's3-shiny-glint', 's3-revive'];
  // Calm, reduced motion and the system's reduced-motion preference, as the level-up burst (run-ui.js).
  let motionQuery;
  function quiet() {
    try { return !!(G.Settings.get('calm') || G.Settings.get('reduceMotion') || (window.matchMedia && (motionQuery || (motionQuery = matchMedia('(prefers-reduced-motion: reduce)'))).matches)); }
    catch (e) { return false; }
  }
  const ready = name => !!(S() && S().get(name));
  // Large sheets never play when quiet (calm, reduced motion, system preference): the place keeps its old small effect.
  const LARGE = new Set(['s3-boss-firework', 's3-boss-slam', 's3-bigchest', 's3-chest', 's3-shiny-catch', 's3-shiny-sun', 's3-revive']);
  const sheetOk = name => !(LARGE.has(name) && quiet());
  function canLoad(name) {
    if (!SHEETS.includes(name)) return true;
    if (quiet() && (LARGE.has(name) || name.startsWith('s3-hit-') || name === 's3-shiny-glint')) return false;
    return name !== 's3-shiny-glint' || extras();
  }
  function warm() {
    S()?.warm?.('s3-shiny-sun', 's3-hit-fire', 's3-hit-water', 's3-hit-grass', 's3-poof', 's3-ball', 's3-bigchest', 's3-chest',
      ...SHEETS.filter(name => !name.startsWith('s3-hit-') && !['s3-shiny-sun', 's3-poof', 's3-ball', 's3-bigchest', 's3-chest'].includes(name)));
  }

  // ---- Hit sparks: player level, cap and frame-rate governor ----
  // The player picks Low / Normal / High (setting hitFx, graphics tab): at most 4 / 8 / 12 stage 3 hit sparks at once;
  // Low also drops the secondary sparks (shiny catch glints and the extra bursts on boss defeat and revive).
  // HIT_MAX is the Normal cap. An unknown or missing value reads as Normal.
  // The governor keeps a smoothed frame rate over about WINDOW seconds; below FPS_LOW for WINDOW seconds it steps the cap
  // down one level, above FPS_OK for RECOVER seconds it steps back up (hysteresis, so it does not flicker). Quiet: none.
  const HIT_LEVELS = { low: { cap: 4, extras: false }, normal: { cap: 8, extras: true }, high: { cap: 12, extras: true } };
  function level() { let v; try { v = G.Settings.get('hitFx'); } catch (e) { v = null; } return HIT_LEVELS[v] ? v : 'normal'; }
  const extras = () => HIT_LEVELS[level()].extras;
  const HIT_MAX = HIT_LEVELS.normal.cap, HIT_STEPS = [1, 0.5, 0.25, 0], FPS_LOW = 45, FPS_OK = 55, WINDOW = 1, RECOVER = 3;
  const gov = { level: 0, fps: 60, low: 0, ok: 0 };
  function sample(dt) {
    if (!(dt > 0) || dt > 0.5) return;           // tab switches and pauses are not frame-rate drops
    gov.fps += (1 / dt - gov.fps) * Math.min(1, dt / WINDOW);
    if (gov.fps < FPS_LOW) {
      gov.ok = 0; gov.low += dt;
      if (gov.low >= WINDOW && gov.level < HIT_STEPS.length - 1) { gov.level++; gov.low = 0; }
    } else if (gov.fps > FPS_OK) {
      gov.low = 0; gov.ok += dt;
      if (gov.ok >= RECOVER && gov.level > 0) { gov.level--; gov.ok = 0; }
    } else gov.low = gov.ok = 0;
  }
  // Quiet always wins; the governor steps down from the player's level.
  const hitCap = () => (quiet() ? 0 : Math.floor(HIT_LEVELS[level()].cap * HIT_STEPS[gov.level]));
  let clock = 0, hits = [];
  function hit(type, x, y, flip) {
    const name = 's3-hit-' + type;
    hits = hits.filter(end => end > clock);
    if (hits.length >= hitCap() || !G.FX.sheet(name, x, y, { flip })) return false;
    hits.push(clock + S().duration(name));
    return true;
  }

  // ---- Own layer: sheets drawn at a scale, and the faint iris ----
  let own = [];
  const pendingShiny = new Set();
  function add(o) { own.push({ t: 0, ...o }); }
  function update(dt) {
    clock += dt;
    for (let i = own.length - 1; i >= 0; i--) {
      const o = own[i]; o.t += dt;
      if (o.t >= o.life || (o.kind === 'iris' && !o.who.dead)) own.splice(i, 1);
    }
  }
  function draw(ctx) {
    for (const o of own) {
      if (o.t < 0) continue;
      if (o.kind === 'sheet') {
        const k = Math.min(o.t, 0.8), dx = (o.vx || 0) * k, dy = (o.vy || 0) * k;
        S().draw(ctx, o.name, Math.floor(o.t * 30), o.x + dx, o.y + dy, { scale: o.scale || PX, alpha: o.fade ? Math.max(0, 1 - o.t / o.life) : 1 });
      } else if (o.kind === 'iris') {
        // A dark field with a round hole that closes on the player; calm: the same dark, fading in without the iris.
        const w = o.who, cx = w.x, cy = w.y - (w.bodyH || 20) * 0.5, u = Math.max(0, Math.min(1, (o.t - 0.15) / 0.75));
        const e = u * u * (3 - 2 * u), r = o.calm ? o.r1 : o.r0 + (o.r1 - o.r0) * e;
        ctx.save();
        ctx.globalAlpha = o.calm ? o.dark * Math.min(1, o.t / 0.5) : o.dark;
        ctx.fillStyle = '#0b0a10';
        ctx.beginPath();
        ctx.rect(cx - 6000, cy - 6000, 12000, 12000);
        ctx.arc(cx, cy, Math.max(1, r), 0, Math.PI * 2, true);
        ctx.fill('evenodd');
        ctx.restore();
      }
    }
  }
  if (G.FX) {
    const fxUpdate = G.FX.update, fxDraw = G.FX.draw, fxClear = G.FX.clear;
    let last = 0;
    G.FX.update = function (dt) {
      update(dt);
      const out = fxUpdate.apply(this, arguments);
      if (pendingShiny.size) for (const enemy of pendingShiny) {
        if (enemy.dead || quiet()) pendingShiny.delete(enemy);
        else if (ready('s3-shiny-sun')) { pendingShiny.delete(enemy); shiny(enemy); }
      }
      return out;
    };
    G.FX.draw = function (ctx) {
      const out = fxDraw.apply(this, arguments);
      const now = performance.now(); if (last) sample((now - last) / 1000); last = now;
      if (own.length && S()) draw(ctx);
      return out;
    };
    G.FX.clear = function () {
      own = []; hits = []; pendingShiny.clear();
      const out = fxClear.apply(this, arguments);
      S()?.release?.(...SHEETS.filter(name => !canLoad(name)), 'evo', 'levelup');
      warm();
      return out;
    };
  }

  // ---- Places ----
  // 1, 4 and 7: called by the die() wrapper below before the original runs; true means its burst and ring are replaced.
  function death(e) {
    const cy = e.y - e.bodyH * 0.5;
    if (e.shiny) {
      if (!sheetOk('s3-shiny-catch') || !ready('s3-shiny-catch')) return false;
      G.FX.sheet('s3-shiny-catch', e.x, e.y);
      if (!quiet() && extras() && ready('s3-shiny-glint')) for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        add({ kind: 'sheet', name: 's3-shiny-glint', x: e.x, y: cy, vx: Math.cos(a) * 75, vy: Math.sin(a) * 52, life: 0.7, fade: true, t: -0.05 });
      }
      return true;
    }
    if (e.boss) {
      if (!sheetOk('s3-boss-firework') || !ready('s3-boss-firework')) return false;
      e.s3Soul = clock;
      add({ kind: 'sheet', name: 's3-boss-firework', x: e.x, y: e.y - e.bodyH - 10 * PX, scale: PX * 0.5, life: S().duration('s3-boss-firework'), t: -0.9 });
      if (extras()) G.FX.burst(e.x, cy, '#ffd95e', 18, 160);
      return true;
    }
    return G.FX.sheet('s3-poof', e.x, e.y);
  }
  // 3: a boss that enters the enemy list falls onto its spot; the landing raises a dust slam. Quiet: no fall.
  const FALL = 0.45, DROP = 140;
  function arrive(e) {
    if (!e || !e.boss || e.s3Fall != null) return;
    if (quiet()) { e.s3Fall = -1; return; }                  // quiet: no fall and no slam
    if (!ready('s3-boss-slam')) { G.FX.sheet('s3-boss-slam', e.x, e.y); e.s3Fall = -1; return; }
    e.s3Fall = clock;
  }
  function lift(e) {
    if (e.s3Fall >= 0) {
      const u = (clock - e.s3Fall) / FALL;
      if (u < 1) return DROP * (1 - u * u);
      e.s3Fall = -1;
      G.FX.sheet('s3-boss-slam', e.x, e.y);
    }
    if (e.dead && e.s3Soul != null && !quiet()) return Math.min(1, (clock - e.s3Soul) / 0.9) * 50 * PX;
    return 0;
  }
  // 5: world.js breakProp asks here (one-line sidecar for INT); true replaces its burst and ring.
  function chest(p, big) { return sheetOk('s3-chest') && G.FX.sheet(big ? 's3-bigchest' : 's3-chest', p.x, p.y); }
  // 6: the Pokeball pickup (pickup.js), the calm collect burst; tickets keep their current effect.
  function ball(p) { return G.FX.sheet('s3-ball', p.x, p.y); }
  // 7: a shiny appears under a sunburst; quiet: nothing new.
  function shiny(e) {
    if (quiet()) return;
    if (!ready('s3-shiny-sun')) { pendingShiny.add(e); return; }
    G.FX.sheet('s3-shiny-sun', e.x, e.y - e.bodyH * 0.5 + 40 * PX, { follow: e });
  }
  // 8: the local player faints. In co-op the field stays lighter and the hole wider, so the helpers stay visible.
  function faint(pl) {
    if (!pl || pl !== (G.Game && G.Game.player)) return;
    own = own.filter(o => o.kind !== 'iris');
    const coop = !!(G.Coop && G.Coop.active);
    add({ kind: 'iris', who: pl, calm: quiet(), r0: 900, r1: coop ? 90 : 26, dark: coop ? 0.55 : 0.92, life: 60 });
  }

  // die() keeps its exact bytes (a reviewed component): once the stage 3 effect has started, the burst and ring it would
  // draw in its own colors (white, boss gold, shiny gold and blue) are dropped for that one call; other rings stay.
  let mute = null;
  if (G.FX) {
    const burst0 = G.FX.burst, ring0 = G.FX.ring;
    G.FX.burst = function (x, y, color) { if (mute && mute.has(color)) return; return burst0.apply(this, arguments); };
    G.FX.ring = function (x, y, r0, r1, color) { if (mute && mute.has(color)) return; return ring0.apply(this, arguments); };
  }
  const MUTE = { plain: ['#ffffff'], boss: ['#ffd95e'], shiny: ['#ffffff', '#ffe9a0', '#9ae6ff'] };

  // Co-op revive A (owner, 04.11): player.js revive() asks here instead of drawing its own ring and burst. A green
  // healing ring with plus signs rolls out and the raised player flashes green. Quiet: today's thin ring only.
  // coop.js reviveFx keeps its own thin ring on every screen.
  function revive(pl) {
    if (quiet() || !G.FX.sheet('s3-revive', pl.x, pl.y)) return false;
    if (extras()) G.FX.burst(pl.x, pl.y - (pl.bodyH || 20) * 0.5, '#9dffb8', 10, 110);
    pl.flash = Math.max(pl.flash || 0, 0.12);
    return true;
  }

  if (G.Enemy) {
    const proto = G.Enemy.prototype, makeShiny = proto.makeShiny, draw0 = proto.draw, die0 = proto.die;
    proto.die = function () {
      if (this.dead || mute) return die0.apply(this, arguments);
      let on = false;
      try { on = death(this); } catch (e) { on = false; }
      if (!on) return die0.apply(this, arguments);
      mute = new Set(MUTE[this.shiny ? 'shiny' : this.boss ? 'boss' : 'plain']);
      try { return die0.apply(this, arguments); } finally { mute = null; }
    };
    proto.makeShiny = function () { const out = makeShiny.apply(this, arguments); if (this.x != null) shiny(this); return out; };
    proto.draw = function (ctx) {
      const k = this.s3Fall != null || this.s3Soul != null ? lift(this) : 0;
      if (!k) return draw0.apply(this, arguments);
      const j = this.jumpLift; this.jumpLift = (j || 0) + k;
      try { return draw0.apply(this, arguments); } finally { this.jumpLift = j; }
    };
  }
  if (G.EnemyMgr) {
    const add0 = G.EnemyMgr.add, addRemote0 = G.EnemyMgr.addRemote;
    G.EnemyMgr.add = function (e) { const out = add0.apply(this, arguments); arrive(e); return out; };
    G.EnemyMgr.addRemote = function (o) { const had = G.EnemyMgr.get(o && o.id), out = addRemote0.apply(this, arguments); if (!had) arrive(out); return out; };
  }
  // 2: ordinary hits by fire, water or grass moves (critical and super-effective hits keep their stage 2 burst).
  if (G.Enemy && G.U && G.U.TYPE_COLOR) {
    const TYPE_BY_COLOR = {};
    for (const t of ['fire', 'water', 'grass']) TYPE_BY_COLOR[String(G.U.TYPE_COLOR[t]).toLowerCase()] = t;
    const showHurt = G.Enemy.prototype.showHurt;
    G.Enemy.prototype.showHurt = function (d, color, dirX = 0, dirY = 0, eff = null) {
      const out = showHurt.apply(this, arguments);
      const type = eff === 'crit' || eff === 'super' ? null : TYPE_BY_COLOR[String(color).toLowerCase()];
      if (type) hit(type, this.x, this.y - this.bodyH * 0.5 + 14 * PX, dirX < 0);
      return out;
    };
  }
  // Warm gameplay sheets at run entry; lazy stage-three atlases still load on demand.
  function preload() { warm(); }

  return { preload, SHEETS, LARGE, canLoad, warm, HIT_LEVELS, level, HIT_MAX, HIT_STEPS, FPS_LOW, FPS_OK, quiet, hit, hitCap, sample, gov, death, arrive, lift, chest, ball, shiny, faint, revive,
    get own() { return own; }, get hits() { return hits; } };
})();
