/* Judgment ends the ordinary run at minute30. A cinematic moves the team into a ruined arena and introduces invincible Arceus. Telegraphs deal percentage damage through normal defenses. Periodic legendaries grow in health and damage up to a capped scaling and a capped population, so the arena cannot fill up; they award XP only. Other spawns, events and rifts stop. Pending rifts or choices finish before Judgment starts. The cooperative host controls start and cinematic skipping. */
G.Judgment = (() => {
  const AT = 30 * 60;
  const ARENA_R = 24;                 // Arena radius in tiles; ordinary rift arenas use11.
  const BOSS_EVERY = 5;               // No total time limit: waves continue while the player survives.
  const BOSS_MAX_ALIVE = 6;           // Balance: a wave is skipped while this many legendaries are alive, so the arena cannot fill up.
  const BOSS_MAX_MULT = 64;           // Final health and damage include global difficulty within this multiplier.
  const TOUCH = 0.4;                  // Fraction of health lost on contact with Arceus.
  const ARCEUS = 493, SCALE = 1.5;
  // Cinematic timeline in seconds.
  const T_TITLE = 1.3, T_FLASH = 4.7, T_PORT = 5.1, T_DESC = 5.7, T_LAND = 7.9, T_BACK = 9.1, T_END = 10.1;
  const GOLD = '#ffd25e';
  const authority = () => !G.Coop.active || G.Coop.isHost;
  const TS = () => G.Tiles.T * G.Sprites.PX;

  let phase = null;                   // null | 'cine' | 'fight'
  let ct = 0;                         // Cinematic clock.
  let cfg = null;                     // Arena tile coordinates and queued legendary dex IDs.
  let ported = false, landed = false, canSkip = false, cues = {};
  let A = null;                       // Arceus
  let center = null;                  // Arena center in world coordinates.
  let arenaT = 0, bossT = 0, bossN = 0, base = 0, downs = 0;
  // Track peak damage to one enemy per second, rather than total area damage,
  // to avoid excessive first-wave health. Retain30seconds
  // and average the six strongest samples.
  let hits = new Map(), hitT = 0, samples = [];
  let embers = [];
  let cineAnim = null;
  let cineReadiness = null;

  function closeCinematicVisuals() {
    if (cineAnim) cineAnim.dispose();
    if (cineReadiness) cineReadiness.close();
    cineAnim = null; cineReadiness = null;
  }

  function reset() {
    closeCinematicVisuals();
    if (A) A.anim.dispose();
    phase = null; ct = 0; cfg = null; ported = landed = canSkip = false; cues = {};
    G.Coop?.a1EncounterMark?.(false);   // T025 A1: Judgment is over
    A = null; center = null; arenaT = bossT = 0; bossN = 0; base = 0; downs = 0;
    hits = new Map(); hitT = 0; samples = []; embers = []; cam = null;
  }

  /* Record damage to one enemy from the authoritative Enemy.hurt path. */
  function noteDmg(d, e) { if (!phase) hits.set(e.id, (hits.get(e.id) || 0) + d); }

  function sampleDps(dt) {
    hitT += dt;
    if (hitT < 1) return;
    let best = 0;
    for (const v of hits.values()) if (v > best) best = v;
    samples.push(best / hitT);
    if (samples.length > 30) samples.shift();
    hits.clear(); hitT = 0;
  }
  function singleDps() {
    const top = samples.slice().sort((a, b) => b - a).slice(0, 6);
    return top.length ? top.reduce((a, b) => a + b, 0) / top.length : 0;
  }

  // Startup.

  /* Authority selects the arena and legendary queue, then notifies peers. */
  function start() {
    // T025 A1: the leader begins only after the room stored the encounter mark; without it the next update asks again.
    if (G.Coop.a1EncounterGate?.('judgment', () => start())) return;
    const pool = G.DEX.filter(p => p.leg && p.dex !== ARCEUS && G.SPRITE_META[p.dex]);
    const q = [];
    for (let i = 0; i < 40; i++) q.push(G.U.pick(pool).dex);
    const c = { tx: -6000 - Math.floor(Math.random() * 2000), ty: -6000 - Math.floor(Math.random() * 2000), q };
    if (G.Coop.isHost) G.Coop.broadcast(['jd', c]);
    begin(c);
  }

  /* Start the cinematic on every client. */
  function begin(c) {
    if (phase) return;
    cfg = c;
    phase = 'cine'; ct = 0; cues = {};
    const s = G.DB.save;
    // Show the full first cinematic; later cooperative skipping belongs to the host.
    canSkip = !!(s && s.stats && s.stats.judged > 0) && authority();
    G.Sprites.preload([ARCEUS, ...new Set(c.q.slice(0, 12))], 12000);
    closeCinematicVisuals();
    cineAnim = new G.Sprites.Animator(ARCEUS, 1, false, G.Sprites.createScope({ critical: true }));
    cineReadiness = G.Sprites.createScope({ critical: true });
    G.Touch.reset();
    G.Audio.music(null);
    // Build the arena while the cinematic plays: chunk data now, chunk images queued on the shared bake budget. The port
    // that jumps the camera onto the arena then only installs both maps.
    G.World.preheatArena({ tx: c.tx, ty: c.ty, r: ARENA_R, type: 'judgment' }, G.Tiles.arenaBiome('judgment'));
  }

  /* Skip the cinematic by key or touch when authorized. */
  function skip() {
    if (phase !== 'cine' || !canSkip || ct >= T_BACK) return;
    if (G.Coop.isHost) G.Coop.broadcast(['jk']);
    doSkip();
  }
  function doSkip() {
    if (phase !== 'cine') return;
    if (!ported) port();
    land(true);
    ct = T_BACK;
    closeCinematicVisuals();
  }

  /* Travel to the arena behind the mid-cinematic flash. */
  function port() {
    ported = true;
    const pl = G.Game.player, ts = TS();
    G.Rift.reset();
    if (authority()) G.EnemyMgr.stash(); else G.EnemyMgr.clearRemote();
    G.Projectiles.clear();
    G.Combat.clearFields();
    G.Hazards.clear();
    G.Pickups.clear();
    G.Events.reset();
    G.Weather.clear();
    G.World.setBiome(G.Tiles.arenaBiome('judgment'), true);
    // The palette switch replaces the chunk image cache, so it comes before setArena installs the preheated images.
    G.World.setArena({ tx: cfg.tx, ty: cfg.ty, r: ARENA_R, type: 'judgment' });
    center = { x: cfg.tx * ts + ts / 2, y: cfg.ty * ts + ts / 2 };
    const ps = G.Game.everyone();
    ps.forEach((p, i) => { p.x = center.x + (i - (ps.length - 1) / 2) * 34; p.y = center.y + ts * 3; });
    G.Camera.x = pl.x; G.Camera.y = pl.y;
    if (A) A.anim.dispose();
    const anim = new G.Sprites.Animator(ARCEUS, SCALE, false, G.Sprites.createScope({ critical: true }));
    A = { x: center.x, y: center.y - ts * 5, lift: 900, anim, r: G.Sprites.bodyRadius(ARCEUS, SCALE) * 0.9,
          bodyH: G.Sprites.bodyHeight(ARCEUS, SCALE), cd: 2.2, cast: null, touchCd: 0, spin: 0,
          net: null, glow: 0 };
    anim.dir = 0;
  }

  /* Arceus reaches the ground. */
  function land(quiet = false) {
    if (landed || !A) return;
    landed = true;
    A.lift = 0;
    A.anim.play('Attack', { speed: 0.8 });
    if (quiet) return;
    G.Camera.kick(1.2);
    G.Game.flash('#fff3c8', 0.7);
    G.Audio.sfx('land');
    for (let i = 0; i < 4; i++) G.FX.ring(A.x, A.y, 10 + i * 20, 260 + i * 140, i % 2 ? '#fff3c8' : GOLD, 0.5 + i * 0.25, 8 - i);
    G.FX.burst(A.x, A.y - 20, GOLD, 60, 360);
    G.FX.burst(A.x, A.y - 10, '#ffffff', 30, 240);
  }

  /* Finish the cinematic and begin the encounter. */
  function fight() {
    closeCinematicVisuals();
    phase = 'fight';
    if (!ported) port();
    land(true);
    arenaT = 0; bossT = 1.2; bossN = 0; downs = 0;
    G.Progress.event('judge');
    // First legendary health reflects roughly three seconds of single-target team damage, with a minimum.
    const n = G.Game.everyone().length, t = G.Game.st.time;
    const floor = (3200 + t * 9) * 0.35 * G.Coop.scaleHp(n);
    base = Math.max(floor, singleDps() * 3);
    G.Spawner.say(G.L('text.bb682c296c'), 3, true);
  }

  // Per-frame update.

  /* Advance the cinematic while ordinary simulation is stopped. */
  function cineTick(dt) {
    // 1.3.1 Skip cinematics: only where a skip is already allowed (seen before; in co-op only the host, whose skip is sent to all).
    if (canSkip && ct < T_BACK && G.Settings.get('skipCinematics')) { skip(); return; }
    const prev = ct;
    ct += dt;
    // The title silhouette cannot be drawn after its fade reaches zero.
    if (ct >= T_FLASH + 0.2) closeCinematicVisuals();
    const at = x => prev < x && ct >= x;
    const pl = G.Game.player;
    if (cineAnim) cineAnim.update(dt);
    if (at(0.01)) { G.Audio.sfx('quake'); G.Camera.kick(0.9); }
    if (ct < T_FLASH && Math.random() < dt * 3) G.Camera.kick(0.15);
    if (at(T_TITLE)) G.Audio.sfx('toll');
    if (at(T_TITLE + 1.7)) G.Audio.sfx('toll');
    if (at(T_FLASH)) G.Game.flash('#ffffff', 0.9);
    if (at(T_PORT) && !ported) port();
    if (at(T_DESC)) G.Audio.sfx('descend');
    if (A && !landed) {
      // Descent starts slowly and decelerates on landing.
      const k = G.U.clamp((ct - T_DESC) / (T_LAND - T_DESC), 0, 1);
      A.lift = 900 * Math.pow(1 - k, 2.2);
      A.anim.loop('Idle');
      if (ct > T_DESC && Math.random() < dt * 30) G.FX.px(A.x + G.U.rand(-60, 60), A.y - A.lift - G.U.rand(0, 200), Math.random() < 0.5 ? GOLD : '#fff3c8', { vy: G.U.rand(60, 160), life: 0.9 });
      if (at(T_LAND)) land();
    }
    if (A) { A.anim.update(dt); A.spin += dt; }
    // Camera rises from the partner toward descending Arceus, then returns.
    let tx = pl.x, ty = pl.y;
    if (ported && A && ct < T_BACK) { tx = A.x; ty = A.y - 60; }
    if (!cam || at(T_PORT) || (ported && !cam.ported)) cam = { x: G.Camera.x, y: G.Camera.y, ported };
    cam.x = G.U.damp(cam.x, tx, 2.2, dt); cam.y = G.U.damp(cam.y, ty, 2.2, dt);
    G.Camera.follow(cam.x, cam.y, dt);
    if (ct >= T_END) { cam = null; fight(); }
  }
  let cam = null;

  /* Battle update called by game.js each gameplay frame. */
  function update(dt, pl, time) {
    if (!phase) {
      sampleDps(dt);                        // Damage estimate used for the first legendary's health.
      if (authority() && time >= AT && !G.Rift.inArena) start();
      return;
    }
    if (phase !== 'fight') return;
    arenaT += dt;
    A.touchCd -= dt; A.spin += dt;
    if (authority()) {
      arceusTick(dt);
      keepInside();
      bossT -= dt;
      if (bossT <= 0) { bossT = BOSS_EVERY; if (liveBosses() < BOSS_MAX_ALIVE) spawnBoss(); }
    } else netTick(dt);
    keepPlayerInside(pl);
    A.anim.update(dt);
    touch(pl);
    ember(dt);
  }

  // ---------------- Arceus ----------------

  function target() {
    let best = null, bd = Infinity;
    for (const p of G.Game.everyone()) {
      if (p.dead) continue;
      const d = G.U.dist2(p.x, p.y, A.x, A.y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function arceusTick(dt) {
    const tg = target();
    if (A.cast) { castTick(dt, tg); return; }
    if (!tg) { A.anim.loop('Idle'); return; }
    // Arceus begins slower than the player and catches up after roughly35seconds.
    const k = Math.min(1.22, 0.74 + arenaT * 0.013);
    const spd = Math.max(70, (tg.spd || 100) * k);
    const [dx, dy] = G.U.norm(tg.x - A.x, tg.y - A.y);
    A.x += dx * spd * dt; A.y += dy * spd * dt;
    A.anim.dir = G.Sprites.dirFromAngle(Math.atan2(dy, dx));
    A.anim.loop('Walk', Math.max(0.8, spd / 90));
    if (Math.random() < dt * 14) G.FX.px(A.x + G.U.rand(-20, 20), A.y - G.U.rand(0, A.bodyH), GOLD, { vy: -30, life: 0.6 });
    A.cd -= dt;
    if (A.cd <= 0) {
      const d = G.U.dist(A.x, A.y, tg.x, tg.y);
      const id = d < 210 && Math.random() < 0.6 ? 'nova' : (A.last === 'rain' ? 'cross' : 'rain');
      cast(id, tg);
    }
  }

  /* Arceus attacks use ground telegraphs and percentage-health damage. */
  function cast(id, tg) {
    A.last = id;
    const c = A.cast = { id, t: 0, wind: 0.7 };
    const H = (o) => G.Hazards.add(Object.assign({ type: null, pure: true, dmg: 1, color: GOLD }, o));
    if (id === 'rain') {
      // Judgment drops light pillars on each player, increasing with encounter duration.
      const n = 4 + Math.min(6, Math.floor(arenaT / 10));
      for (const p of G.Game.everyone()) {
        if (p.dead) continue;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * 6.2832, d = i ? G.U.rand(40, 150) : 0;
          H({ kind: 'zone', x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d * 0.8, r: 44, delay: 1.25 + i * 0.09, pct: 0.3, vis: 'pillar' });
        }
      }
      A.anim.play('Shoot', { speed: 0.9 });
    } else if (id === 'cross') {
      // Crossing beams sweep the arena.
      const a0 = Math.atan2(tg.y - A.y, tg.x - A.x) + (Math.random() < 0.5 ? 0 : Math.PI / 4);
      const n = arenaT > 30 ? 8 : 4;
      for (let i = 0; i < n; i++) H({ kind: 'beam', x: A.x, y: A.y, angle: a0 + i * 6.2832 / n, len: 1700, w: 34, delay: 1.1, pct: 0.35, color: '#fff3b0' });
      c.wind = 1.1;
      A.anim.play('Charge', { speed: 0.9 });
    } else {
      // A surrounding wave threatens players standing too close.
      H({ kind: 'zone', x: A.x, y: A.y, r: 170, delay: 0.85, pct: 0.4 });
      c.wind = 0.85;
      A.anim.play('Charge', { speed: 1.2 });
    }
    G.FX.ring(A.x, A.y, A.r, A.r * 3, GOLD, c.wind, 3);
  }

  function castTick(dt, tg) {
    const c = A.cast;
    c.t += dt;
    if (tg) A.anim.dir = G.Sprites.dirFromAngle(Math.atan2(tg.y - A.y, tg.x - A.x));
    if (c.t >= c.wind && !c.done) {
      c.done = true;
      A.anim.play(c.id === 'nova' ? 'Attack' : 'Shoot', { speed: 1.2 });
    }
    if (c.t >= c.wind + 0.35) {
      A.cast = null;
      A.cd = Math.max(1.4, 3.2 - arenaT * 0.025);
    }
  }

  /* Guests interpolate Arceus toward the host's reported position. */
  function netTick(dt) {
    const n = A.net;
    if (!n) return;
    const ox = A.x, oy = A.y;
    if (G.U.dist2(A.x, A.y, n.x, n.y) > 300 * 300) { A.x = n.x; A.y = n.y; }
    else { A.x = G.U.damp(A.x, n.x, 10, dt); A.y = G.U.damp(A.y, n.y, 10, dt); }
    A.anim.dir = n.dir;
    if (n.anim !== A.lastNetAnim) {
      A.lastNetAnim = n.anim;
      const a = G.Coop.ANIMS[n.anim];
      if (a === 'Charge' || a === 'Shoot' || a === 'Attack') A.anim.play(a);
    }
    A.anim.loop(Math.abs(A.x - ox) + Math.abs(A.y - oy) > 0.5 ? 'Walk' : 'Idle');
  }

  /* Local contact with Arceus. */
  function touch(pl) {
    if (!pl || pl.dead || A.touchCd > 0) return;
    const rr = A.r + pl.hitR;
    if (G.U.dist2(A.x, A.y, pl.x, pl.y) > rr * rr) return;
    A.touchCd = 0.9;
    pl.invuln = 0;
    pl.hurt(pl.maxHp * TOUCH, null, true);
    G.Camera.kick(0.6);
    G.FX.ring(pl.x, pl.y, 6, 70, GOLD, 0.4, 4);
    if (authority()) A.anim.play('Attack', { speed: 1.4 });
  }

  const clampIn = o => {
    const max = (ARENA_R - 1.4) * TS();
    const dx = o.x - center.x, dy = o.y - center.y, d = Math.hypot(dx, dy);
    if (d > max) { o.x = center.x + dx / d * max; o.y = center.y + dy / d * max; }
  };
  /* Keep Arceus and the legendary enemies inside the arena. */
  function keepInside() {
    clampIn(A);
    for (const e of G.EnemyMgr.all()) if (!e.remote) clampIn(e);
  }
  /* Q39: a step longer than the arena wall must not carry a player out of the arena. Every client keeps its own player in. */
  function keepPlayerInside(pl) {
    if (pl && center && !pl.dead) clampIn(pl);
  }

  // Legendary entities.

  /* Legendaries of this encounter that are still alive; the wave cap counts only local, authoritative ones. */
  function liveBosses() {
    let n = 0;
    for (const e of G.EnemyMgr.all()) if (e.judge && !e.dead && !e.remote) n++;
    return n;
  }

  function spawnBoss() {
    const dex = cfg.q[bossN % cfg.q.length];
    const mon = G.DEX_BY[dex];
    if (!mon) return;
    const t = G.Game.st.time, ts = TS();
    // Keep away from everyone at the arena edge.
    let x = center.x, y = center.y;
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * 6.2832, d = (ARENA_R - G.U.rand(3, 6)) * ts;
      x = center.x + Math.cos(a) * d; y = center.y + Math.sin(a) * d;
      if (G.Game.everyone().every(p => G.U.dist2(p.x, p.y, x, y) > 280 * 280)) break;
    }
    const k = Math.min(Math.pow(2, bossN), BOSS_MAX_MULT);   // Each wave doubles until the cap, then keeps that scaling.
    const def = {
      dex, name: mon.name,
      hp: Math.round(base * k),
      spd: Math.round(G.U.clamp(48 + (mon.spd - 78) * 0.6, 48, 105)),
      dmg: Math.round((36 + t / 20) * k), xp: Math.round(500 + t * 1.2),
      behavior: mon.types.some(x => ['psychic', 'electric', 'ghost', 'fairy', 'fire', 'water', 'ice', 'dragon'].includes(x)) ? 'ranged' : 'charger',
      shotDmg: Math.round((18 + t / 40) * k), shotCd: 0.9, range: 300
    };
    const e = new G.Enemy(def, x, y, { hp: 1, spd: 1, dmg: 1 }, true);
    // Apply the final cap after Enemy has applied global difficulty, before publishing the authoritative entity.
    e.maxHp = e.hp = Math.min(e.maxHp, Math.floor(base * BOSS_MAX_MULT));
    // Contact damage is serialized to hundredths; flooring the bound also keeps guest wire values inside it.
    e.dmg = Math.min(e.dmg, Math.floor((36 + t / 20) * BOSS_MAX_MULT * 100) / 100);
    // shotDmg() follows the contact-to-definition ratio; keep its effective value within the same final cap.
    const shotScale = e.dmg / def.dmg;
    const shotCap = Math.floor((18 + t / 40) * BOSS_MAX_MULT * 100) / 100;
    def.shotDmg = Math.min(def.shotDmg, shotCap / shotScale);
    G.MegaMode?.applyEnemy?.(e, t);   // 1.45b: Mega-mode HP x2..x3 on top of the caps; no-op otherwise (damage via Spawner.damageFactor)
    e.judge = true;
    e.flying = false;
    G.EnemyMgr.add(e);
    bossN++;
    G.Sprites.preload([cfg.q[(bossN + 4) % cfg.q.length]], 8000);
    G.FX.ring(x, y, 8, 120, GOLD, 0.6, 5);
    G.FX.burst(x, y - 30, '#fff3c8', 24, 200);
    G.Spawner.say('' + e.name + G.L('text.83b1efb336'), 1.8);
    G.Audio.sfx('rift');
  }

  /* Record a defeated Judgment legendary on each client. */
  function bossDown() { if (phase === 'fight') downs++; }

  // Rendering.

  /* Draw Arceus in scene Y order. */
  function drawable() {
    if (!A || !ported) return null;
    const owner = A;
    return { y: A.y, draw(ctx) { if (A === owner) drawArceus(ctx); } };
  }

  function drawArceus(ctx) {
    const lift = A.lift;
    const now = performance.now() / 1000;
    // The descent shadow grows as Arceus approaches the ground.
    const near = G.U.clamp(1 - lift / 900, 0, 1);
    ctx.save();
    ctx.globalAlpha = 0.15 + near * 0.3;
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(A.x, A.y, 44 * (0.4 + near * 0.6), 16 * (0.4 + near * 0.6), 0, 0, 6.2832); ctx.fill();
    // Golden ground aura.
    if (lift < 40) {
      ctx.globalAlpha = 0.22 + Math.sin(now * 3) * 0.06;
      ctx.fillStyle = GOLD;
      ctx.beginPath(); ctx.ellipse(A.x, A.y, A.r * 2.2, A.r * 0.8, 0, 0, 6.2832); ctx.fill();
    }
    ctx.restore();
    // Golden wheel behind Arceus.
    wheel(ctx, A.x, A.y - lift - A.bodyH * 0.55, A.bodyH * 0.62, A.spin * 0.6, 0.55);
    A.anim.draw(ctx, A.x, A.y - lift);
  }

  /* Draw Arceus's rotating golden ring with twelve jewels. */
  function wheel(ctx, x, y, R, rot, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = GOLD; ctx.lineWidth = Math.max(2, R * 0.07);
    ctx.shadowColor = '#ffcf4a'; ctx.shadowBlur = R * 0.3;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.2832); ctx.stroke();
    ctx.lineWidth = Math.max(1, R * 0.025);
    ctx.beginPath(); ctx.arc(0, 0, R * 0.82, 0, 6.2832); ctx.stroke();
    const GEMS = ['#ff6b4d', '#4fa8ff', '#5fe08a', '#ffe14d', '#b37bff', '#c9d2de'];
    for (let i = 0; i < 12; i++) {
      const a = i * 6.2832 / 12;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = GEMS[i % GEMS.length];
      ctx.beginPath(); ctx.moveTo(R * 1.02, 0); ctx.lineTo(R * 0.91, -R * 0.07); ctx.lineTo(R * 0.8, 0); ctx.lineTo(R * 0.91, R * 0.07); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /* Draw the descending light pillar above the world scene. */
  function drawAir(ctx) {
    if (!A || !ported) return;
    const cam = G.Camera;
    let a = 0;
    if (phase === 'cine') a = G.U.clamp((ct - T_PORT) / 0.6, 0, 1) * G.U.clamp((T_LAND + 0.6 - ct) / 0.6, 0, 1);
    if (a <= 0) return;
    const top = cam.top() - 40, bot = A.y + 6;
    const near = G.U.clamp(1 - A.lift / 900, 0, 1);
    const w = 40 + near * 40 + Math.sin(ct * 9) * 6;
    ctx.save();
    const g = ctx.createLinearGradient(A.x - w, 0, A.x + w, 0);
    g.addColorStop(0, 'rgba(255,210,94,0)');
    g.addColorStop(0.5, 'rgba(255,248,220,0.7)');
    g.addColorStop(1, 'rgba(255,210,94,0)');
    ctx.globalAlpha = a;
    ctx.fillStyle = g;
    ctx.fillRect(A.x - w, top, w * 2, Math.max(0, bot - top));
    // Landing glow on the ground.
    ctx.globalAlpha = a * (0.35 + near * 0.55);
    ctx.translate(A.x, A.y); ctx.scale(1, 0.36);
    const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 1.5);
    rg.addColorStop(0, 'rgba(255,243,200,0.9)'); rg.addColorStop(0.5, 'rgba(255,210,94,0.35)'); rg.addColorStop(1, 'rgba(255,210,94,0)');
    ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(0, 0, w * 1.5, 0, 6.2832); ctx.fill();
    ctx.restore();
  }

  const F = (wt, s) => `${wt} ${s}px Pixelify,"Segoe UI",system-ui,sans-serif`;

  /* Screen-space cinematic or encounter notice. */
  function drawOverlay(ctx, w, h) {
    if (phase === 'cine') drawCine(ctx, w, h);
    else if (phase === 'fight') drawFight(ctx, w, h);
  }

  function drawCine(ctx, w, h) {
    const t = ct;
    G.Touch.clearButtons();             // The ordinary HUD is hidden during the cinematic.
    ctx.save();
    // Darken the scene until travel begins.
    if (t < T_PORT + 0.1) {
      ctx.fillStyle = `rgba(10,6,2,${(G.U.clamp(t / 1.1, 0, 1) * 0.86).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
    // Arceus judgment title.
    const a = G.U.clamp((t - T_TITLE + 0.3) / 0.5, 0, 1) * G.U.clamp((T_FLASH + 0.2 - t) / 0.35, 0, 1);
    if (a > 0) {
      const cx = w / 2, cy = h * 0.34, R = Math.min(w, h) * 0.24;
      // Rotating rays of light.
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * 0.18);
      ctx.globalAlpha = a * 0.35;
      for (let i = 0; i < 16; i++) {
        ctx.rotate(6.2832 / 16);
        const g = ctx.createLinearGradient(0, 0, Math.max(w, h), 0);
        g.addColorStop(0, 'rgba(255,214,110,0.9)'); g.addColorStop(1, 'rgba(255,214,110,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.max(w, h), -R * 0.16); ctx.lineTo(Math.max(w, h), R * 0.16); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      // Light silhouette of Arceus behind the wheel.
      wheel(ctx, cx, cy - R * 0.05, R, t * 0.35, a * 0.9);
      const idle = cineReadiness ? cineReadiness.sheet(ARCEUS, 'Idle') : null;
      if (cineAnim && idle && idle.ready) {
        // Scale the light silhouette in half-steps to retain whole art pixels.
        const body = (G.Sprites.animMeta(ARCEUS, 'Idle').ay || 47) * G.Sprites.PX;
        cineAnim.scale = Math.max(1, Math.round(R * 1.7 / body * 2) / 2);
        const rise = (1 - G.U.clamp((t - T_TITLE + 0.3) / 0.8, 0, 1)) * R * 0.3;
        ctx.save();
        ctx.globalAlpha = a * 0.85;
        ctx.shadowColor = '#ffcf4a'; ctx.shadowBlur = 40;
        cineAnim.draw(ctx, cx, cy + body * cineAnim.scale * 0.5 + rise, { flash: true });
        ctx.restore();
      }
      // Reveal the title letter by letter beneath the wheel.
      const size = Math.round(G.U.clamp(Math.min(w / 13, h / 9), 24, 64));
      const ty = cy + R + size * 1.15;
      title(ctx, G.L('text.2535ed59e8'), cx, ty, size, T_TITLE, a);
      title(ctx, G.L('text.39db50c9e0'), cx, ty + size * 0.95, Math.round(size * 0.8), T_TITLE + 0.75, a);
      ctx.globalAlpha = a * G.U.clamp((t - T_TITLE - 1.6) / 0.6, 0, 1);
      ctx.font = F(700, Math.round(size * 0.32));
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f3e2b0';
      ctx.fillText(G.L('text.f5da06a01d'), cx, ty + size * 1.7);
    }
    // Cinematic letterboxing during descent.
    if (t > T_PORT) {
      const k = G.U.clamp((t - T_PORT) / 0.5, 0, 1) * G.U.clamp((T_END - t) / 0.6, 0, 1);
      const bh = Math.round(h * 0.11 * k);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, bh); ctx.fillRect(0, h - bh, w, bh);
    }
    // Arceus has landed.
    const b = G.U.clamp((t - T_LAND - 0.15) / 0.3, 0, 1) * G.U.clamp((T_END - t) / 0.5, 0, 1);
    if (b > 0) {
      const size = Math.round(G.U.clamp(w / 20, 20, 40));
      const pop = 1 + (1 - G.U.clamp((t - T_LAND - 0.15) / 0.25, 0, 1)) * 0.6;
      ctx.save();
      ctx.globalAlpha = b;
      ctx.translate(w / 2, h * 0.24);
      ctx.scale(pop, pop);
      goldText(ctx, G.L('text.ca387fbbf5'), 0, 0, size);
      ctx.restore();
      ctx.globalAlpha = b;
      ctx.font = F(700, Math.round(size * 0.45));
      ctx.textAlign = 'center';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.8)';
      const sub = G.L('text.4e0ca8e299');
      ctx.strokeText(sub, w / 2, h * 0.24 + size * 1.1);
      ctx.fillStyle = '#ffe9b0';
      ctx.fillText(sub, w / 2, h * 0.24 + size * 1.1);
    }
    if (canSkip && t < T_BACK) {
      ctx.globalAlpha = 0.55 + Math.sin(t * 4) * 0.2;
      ctx.font = F(700, 11);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#f3e2b0';
      ctx.fillText(G.Touch.active ? G.L('text.231f879532') : G.L('text.45f158ccf5'), w - 16, h - 14);
      // The entire screen accepts a touch or mouse skip gesture.
      G.Touch.addButton(0, 0, w, h, skip, 0);
    }
    ctx.restore();
  }

  /* Golden text with outline and glow. */
  function goldText(ctx, s, x, y, size) {
    ctx.font = F(800, size);
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, size * 0.16);
    ctx.strokeStyle = '#2a1500';
    ctx.strokeText(s, x, y);
    const g = ctx.createLinearGradient(0, y - size * 0.8, 0, y + size * 0.1);
    g.addColorStop(0, '#fff8d8'); g.addColorStop(0.5, '#ffd25e'); g.addColorStop(1, '#c7771a');
    ctx.shadowColor = '#ffcf4a'; ctx.shadowBlur = size * 0.4;
    ctx.fillStyle = g;
    ctx.fillText(s, x, y);
    ctx.shadowBlur = 0;
  }

  /* Reveal each title letter with a falling-and-settling motion. */
  function title(ctx, raw, cx, y, size, t0, alpha) {
    const s = G.I18n ? G.I18n.t(raw) : raw;
    ctx.save();
    ctx.font = F(800, size);
    const total = ctx.measureText(s).width;
    let x = cx - total / 2;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      const cw = ctx.measureText(ch).width;
      const p = G.U.clamp((ct - t0 - i * 0.055) / 0.28, 0, 1);
      if (p > 0 && ch !== ' ') {
        const k = 1 + (1 - p) * 1.8;
        ctx.save();
        ctx.globalAlpha = alpha * p;
        ctx.translate(x + cw / 2, y);
        ctx.scale(k, k);
        goldText(ctx, ch, 0, 0, size);
        ctx.restore();
      }
      ctx.font = F(800, size);
      x += cw;
    }
    ctx.restore();
  }

  /* Fight presentation: red sky, ash, direction arrow and countdown. */
  function drawFight(ctx, w, h) {
    ctx.save();
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    g.addColorStop(0, 'rgba(120,40,10,0)');
    g.addColorStop(1, 'rgba(120,40,10,0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (const e of embers) {
      ctx.globalAlpha = Math.min(1, e.life) * e.a;
      ctx.fillStyle = e.c;
      ctx.fillRect(Math.round(e.x), Math.round(e.y), e.s, e.s);
    }
    ctx.globalAlpha = 1;
    // Countdown below the clock.
    const boss = G.EnemyMgr.all().some(e => e.boss && !e.dead);
    ctx.textAlign = 'center';
    ctx.font = F(800, 12);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
    const txt = G.L('text.c75f23d957') + G.U.mmss(arenaT) + G.L('text.b7a8597dd4') + downs;
    ctx.strokeText(txt, w / 2, boss ? 98 : 76);
    ctx.fillStyle = GOLD;
    ctx.fillText(txt, w / 2, boss ? 98 : 76);
    // Arrow toward Arceus when offscreen.
    const cam = G.Camera;
    const sx = (A.x - cam.left()) * cam.scale, sy = (A.y - A.bodyH * 0.5 - cam.top()) * cam.scale;
    if (sx < 0 || sx > w || sy < 0 || sy > h) {
      const M = 46, ex = G.U.clamp(sx, M, w - M), ey = G.U.clamp(sy, M + 70, h - M - 80);
      const an = Math.atan2(sy - ey, sx - ex);
      const pl = G.Game.player;
      const beat = 0.5 + Math.sin(performance.now() / 120) * 0.5;
      ctx.translate(ex, ey);
      ctx.globalAlpha = 0.2 + beat * 0.25;
      ctx.fillStyle = '#ff6a3d';
      ctx.beginPath(); ctx.arc(0, 0, 26 + beat * 6, 0, 6.2832); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = beat > 0.5 ? '#fff3c8' : GOLD;
      ctx.beginPath();
      ctx.moveTo(Math.cos(an) * 34, Math.sin(an) * 34);
      ctx.lineTo(Math.cos(an + 2.45) * 17, Math.sin(an + 2.45) * 17);
      ctx.lineTo(Math.cos(an - 2.45) * 17, Math.sin(an - 2.45) * 17);
      ctx.closePath(); ctx.fill();
      ctx.font = F(800, 11);
      ctx.textAlign = Math.cos(an) > 0.3 ? 'right' : Math.cos(an) < -0.3 ? 'left' : 'center';
      const lbl = G.L('text.b6e3200ce8') + Math.round(G.U.dist(pl.x, pl.y, A.x, A.y) / 32) + G.L('text.a283e0834c');
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.85)';
      ctx.strokeText(lbl, -Math.cos(an) * 30, -Math.sin(an) * 26 + 4);
      ctx.fillStyle = GOLD;
      ctx.fillText(lbl, -Math.cos(an) * 30, -Math.sin(an) * 26 + 4);
    }
    ctx.restore();
  }

  /* Screen-space falling ash and sparks. */
  function ember(dt) {
    const cv = document.getElementById('game');
    const w = cv ? cv.clientWidth : 800, h = cv ? cv.clientHeight : 600;
    if (embers.length < 70 && Math.random() < dt * 40) {
      const spark = Math.random() < 0.3;
      embers.push({ x: Math.random() * w, y: -6, vx: G.U.rand(-25, 10), vy: G.U.rand(20, 55), life: G.U.rand(5, 10),
                    s: spark ? 2 : 3, a: spark ? 0.9 : 0.45, c: spark ? '#ffb347' : '#8a8078' });
    }
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i];
      e.x += e.vx * dt; e.y += e.vy * dt; e.life -= dt;
      if (e.life <= 0 || e.y > h + 10) embers.splice(i, 1);
    }
  }

  // Networking.

  function onEvent(ev) {
    if (ev[0] === 'jd') begin(ev[1]);
    else if (ev[0] === 'jk') doSkip();
  }

  /* Host: include Arceus's position in every outgoing frame. */
  function netState() {
    if (phase !== 'fight' || !A) return null;
    const a = G.Coop.ANIMS.indexOf(A.anim.cur);
    return [Math.round(A.x), Math.round(A.y), a < 0 ? 0 : a, A.anim.dir];
  }
  function netApply(a) {
    if (!A || phase !== 'fight') return;
    A.net = { x: a[0], y: a[1], anim: a[2], dir: a[3] };
  }

  const api = {
    captureSolo() { return {phase,ct,cfg,ported,landed,canSkip,cues,A,center,arenaT,bossT,bossN,base,downs,hits,hitT,samples,cam}; },
    restoreSolo(s) {
      closeCinematicVisuals(); embers=[];
      ({phase,ct,cfg,ported,landed,canSkip,cues,A,center,arenaT,bossT,bossN,base,downs,hits,hitT,samples,cam}=s);
    },
    /* 1.1a: the player's single-target damage per second (top 6 of the last 30 one-second peaks), sampled all run;
       bosses use it as an HP floor (G.BOSS_FLOOR). */
    dps: () => singleDps(),
    duelCheckpoint(s) { if (s) { ({ phase, ct, cfg, ported, landed, canSkip, cues, A, center, arenaT, bossT, bossN, base, downs, hits, hitT, samples, cam, cineAnim } = s); if (phase === 'cine') cineReadiness = G.Sprites.createScope({ critical: true }); } return { phase, ct, cfg, ported, landed, canSkip, cues, A, center, arenaT, bossT, bossN, base, downs, hits, hitT, samples, cam, cineAnim }; },
    AT, reset, noteDmg, update, cineTick, skip, bossDown, drawable, drawAir, drawOverlay, onEvent, netState, netApply,
    get active() { return !!phase; },
    get cinematic() { return phase === 'cine'; },
    /* Silence during the cinematic until the landing cue. */
    get music() { return phase === 'cine' && ct < T_LAND ? null : 'judgment'; },
    /* Run-summary Judgment statistics: time and bosses, or null. */
    summary() { return phase === 'fight' ? { time: arenaT, bosses: downs } : null; },
    /* Test hook: first legendary health and measured damage estimate. */
    get debug() { return { base, single: singleDps(), samples: samples.length }; },
    /* Test hook: trigger Judgment immediately. */
    debugStart() { if (!phase && authority()) start(); }
  };
  return G.BOSS_FINAL?.on === true && G.BossFinal ? G.BossFinal.bind(api) : api;
})();
