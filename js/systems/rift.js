/* Rifts temporarily move the team to a closed legendary arena. Victory awards tickets, coins and a fusion bond before returning to the original map. Defeat or timeout returns without victory rewards and restores enough health to continue. Stash the regional population during the encounter. The cooperative host controls rift state and broadcasts opening, arena, victory and defeat events. */
G.Rift = (() => {
  // Existing rift-frequency tuning makes bonds regularly accessible.
  // Increase the opening chance after each failed check
  // through20%,40%,60%,80%and100%, bounding extended dry streaks.
  // Stop opening rifts two minutes before judgment at minute thirty.
  const CHECK = 30, CHANCE = 0.2, TTL = 45;
  const ARENA_R = 11, ARENA_TIME = 120, FROM = 75;
  // DRAFT (owner decision, playtest pending): a Rift legendary cannot be stunned for the first seconds after it enters.
  // This is the only new combat number; damage, HP and the existing stun duration/coefficient are unchanged.
  const RIFT_STUN_IMMUNE = 3;
  const RETURN_GRACE = 2;   // 1.15b: seconds of invulnerability after returning to the map.
  let rift = null;          // { x, y, ttl, t }
  let arena = null;         // { tx, ty, r, dex, shiny, x, y, back, biome, t, phase, endT, bossId }
  let checkT = CHECK, asked = false, downT = 0, misses = 0;
  const authority = () => !G.Coop.active || G.Coop.isHost;
  const TS = () => G.Tiles.T * G.Sprites.PX;

  let fights = 0;                    // 1.1a: legendary fights this run (G.RIFT_TUNING.bossHpByRift).
  function reset() { G.RiftIntro.reset(); rift = null; arena = null; checkT = CHECK; asked = false; downT = 0; misses = 0; fights = 0; }

  // Rift on the regional map.

  function update(dt, pl, time) {
    if (!G.PROTO.rifts) return;
    if (rift) {
      rift.t += dt;
      rift.ttl -= dt;
      if (rift.ttl <= 0) { rift = null; return; }
      if (!arena && !pl.dead && G.U.dist2(pl.x, pl.y, rift.x, rift.y - 10) < 30 * 30) enter();
    } else if (!arena && authority() && time > FROM && time < G.Judgment.AT - 120) {
      checkT -= dt;
      if (checkT <= 0) {
        checkT = CHECK;
        if (G.EnemyMgr.bossAlive()) return;           // An active boss prevents counting an attempt.
        if (Math.random() < CHANCE * (1 + misses)) { misses = 0; open(); }
        else misses++;
      }
    }
    if (arena) arenaTick(dt, pl);
  }

  function open() {
    const alive = G.Game.everyone().filter(p => !p.dead);
    const near = G.U.pick(alive.length ? alive : [G.Game.player]);
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * 6.2832, d = G.U.rand(380, 560);
      const x = near.x + Math.cos(a) * d, y = near.y + Math.sin(a) * d * 0.85;
      if (!G.World.isFree(x, y, 22)) continue;
      show(x, y, TTL);
      if (G.Coop.isHost) G.Coop.broadcast(['rift', Math.round(x), Math.round(y), TTL]);
      return;
    }
  }

  /* Show a rift locally or from a host event. */
  function show(x, y, ttl) {
    rift = { x, y, ttl, t: 0 };
    asked = false;
    // hud.js draws the large announcement while rift.t is below 4.5 seconds.
    G.Audio.sfx('rift');
    G.FX.ring(x, y, 6, 80, '#b48aff', 0.7, 5);
    G.FXSheets?.preload('rift');   // The encounter card's shatter must be ready before the player walks in.
  }

  function enter() {
    // T025 A1: a member asks again for the same portal when its first request did not open an arena (the leader's
    // encounter mark was not acknowledged in time); the leader's start stays idempotent for the one open portal.
    if (asked && !(G.Coop.a1Active && !authority() && rift && !arena && rift.t - (rift.askedT ?? rift.t) >= REASK_S)) return;
    asked = true;
    if (rift) rift.askedT = rift.t;
    if (authority()) start();
    else G.Coop.toHost(['re']);
  }
  const REASK_S = 4;

  // ---------------- arena ----------------

  /* The host chooses the legendary and arena location, then notifies everyone. */
  let nextType = null;          // Test/capture override for the next arena type.

  function start(forceType, issued = null) {
    if (arena) return;
    // T025 A1: the leader enters only after the room stored the encounter mark; without it the portal can be asked again.
    if (G.Coop.a1EncounterGate?.('rift', () => start(forceType, issued), () => { if (!arena) asked = false; })) return;
    const token = G.Game.c8Claim;
    if (issued == null && G.C8MegaClaims.participating(token)) {
      const marker = rift, slot = marker ? (marker.c8Slot ||= G.C8MegaClaims.nextRift(token)) : G.C8MegaClaims.nextRift(token);
      G.C8MegaClaims.encounter(token, 'rift', slot, Math.floor(G.Game.st.time * 1000)).then(result => {
        if (G.Game.c8Claim !== token || rift !== marker || arena) return;
        // The claim resolves to null at the encounter deadline. Start this portal once with the plain encounter.
        start(forceType, result && G.C8MegaClaims.active(token) ? result : false);
      });
      return;
    }
    forceType = forceType || nextType; nextType = null;
    let pool = G.DEX.filter(p => p.leg && G.SPRITE_META[p.dex]);
    if (forceType && pool.some(p => p.types.includes(forceType))) pool = pool.filter(p => p.types.includes(forceType));
    // Weight undefeated legendaries four times more heavily to reduce repeats.
    const beaten = (G.DB.save && G.DB.save.legends) || {};
    const ws = pool.map(p => (beaten[p.dex] ? 1 : 4));
    let r = Math.random() * ws.reduce((a, b) => a + b, 0), mi = 0;
    while (mi < pool.length - 1 && (r -= ws[mi]) > 0) mi++;
    const mon = issued ? G.DEX_BY[issued.descriptor.dex] : pool[mi];
    const cfg = {
      tx: 5000 + Math.floor(Math.random() * 3000), ty: 5000 + Math.floor(Math.random() * 3000), r: ARENA_R,
      c8Issued: issued || null, c8Declined: issued === false, c8Token: token,
      dex: mon.dex, shiny: G.Sprites.hasShiny(mon.dex) && Math.random() < 1 / 512,
      // Choose one of the legendary's types for the arena.
      type: forceType || G.U.pick(mon.types)
    };
    begin(cfg, G.Coop.isHost);
  }

  /* Local travel into the arena. */
  function begin(cfg, announce = false) {
    const pl = G.Game.player;
    const ts = TS();
    if (!G.Coop.active) G.Game.riftIntro(true);
    if (authority()) {
      G.Game.collectRiftPickups?.();
      G.EnemyMgr.stash(pl);
    } else G.EnemyMgr.clearRemote();
    if (announce) G.Coop.broadcast(['arena', { tx: cfg.tx, ty: cfg.ty, r: cfg.r, dex: cfg.dex, shiny: cfg.shiny, type: cfg.type }]);
    arena = Object.assign({}, cfg, {
      x: cfg.tx * ts + ts / 2, y: cfg.ty * ts + ts / 2,
      back: { x: pl.x, y: pl.y }, biome: G.World.biome, t: 0, phase: G.Coop.active ? 'fight' : 'intro', endT: 0, bossId: 0
    });
    rift = null; asked = false; downT = 0;
    // Extraction rift proof: the server issues this encounter now (return point = where the chest will lie); inert outside Extraction.
    if (G.Game.localExtractionActive) { arena.kills0 = pl.kills || 0; G.Game.extractionRift?.('open', { x: pl.x, y: pl.y }); }
    G.Projectiles.clear();
    G.Combat.clearFields();
    G.Hazards.clear();
    G.World.setArena({ tx: cfg.tx, ty: cfg.ty, r: cfg.r, type: cfg.type });
    G.World.setBiome(G.Tiles.arenaBiome(cfg.type), true);
    // Each arena supplies its own forced weather.
    const th = G.Tiles.ARENA_THEMES[cfg.type];
    if (th && th.weather) G.Weather.force(th.weather, ARENA_TIME + 15);
    // Line up players in the south; spawn the legendary in the north.
    const ps = G.Game.everyone();
    ps.forEach((p, i) => { p.x = arena.x + (i - (ps.length - 1) / 2) * 34; p.y = arena.y + ts * 3; });
    G.Camera.x = pl.x; G.Camera.y = pl.y;
    G.Audio.sfx('rift');
    if (!G.Coop.active) {
      const visit = arena;
      G.Audio.music('rift');
      G.RiftIntro.show(G.DEX_BY[cfg.dex], cfg.shiny, () => {
        if (arena !== visit || arena.phase !== 'intro') return;
        if (arena.c8Issued && !G.C8MegaClaims.active(arena.c8Token)) {
          arena.phase = 'lost'; arena.endT = 0; finish(); G.Game.riftIntro(false); return;
        }
        arena.phase = 'fight';
        spawnLegend();
        G.Game.riftIntro(false);
      });
    } else {
      // Preserve the original network lifecycle; the solo intro sends no events.
      G.Game.flash('#c9a6ff', 0.9);
      G.Spawner.say(G.L('text.b4e6191056'), 2.4, true);
      if (authority()) spawnLegend();
    }
  }

  /* HP step of the k-th legendary fight of the run (0-based); beyond the list x1. */
  const hpByRift = k => ((G.RIFT_TUNING.bossHpByRift || [])[k] ?? 1);
  function spawnLegend() {
    const mon = G.DEX_BY[arena.dex];
    const t = G.Game.st.time;
    const n = G.Game.everyone().length;
    const ts = TS();
    const def = {
      dex: mon.dex, name: mon.name,
      hp: Math.round((3200 + t * 9) * G.RIFT_TUNING.bossHp * hpByRift(fights) * G.Coop.scaleHp(n) * (n > 1 ? 1.4 : 1)),
      spd: Math.round(G.U.clamp(48 + (mon.spd - 78) * 0.6, 48, 105)),
      dmg: Math.round(36 + t / 20), xp: Math.round(500 + t * 1.2),
      behavior: mon.types.some(x => ['psychic', 'electric', 'ghost', 'fairy', 'fire', 'water', 'ice', 'dragon'].includes(x)) ? 'ranged' : 'charger',
      shotDmg: Math.round(18 + t / 40), shotCd: 0.9, range: 300
    };
    fights++;
    const e = new G.Enemy(def, arena.x, arena.y - ts * 3.5, { hp: 1, spd: 1, dmg: 1 }, true);
    e.legend = true;
    e.stunImmuneT = RIFT_STUN_IMMUNE;
    // 1.1a: HP floor from the player's damage per second (G.BOSS_FLOOR.rift seconds).
    const floor = (G.Judgment && G.Judgment.dps ? G.Judgment.dps() : 0) * G.BOSS_FLOOR.rift;
    if (floor > e.maxHp) { e.maxHp = e.hp = Math.round(floor); e.hpFloor = true; }
    G.MegaMode?.applyEnemy?.(e, t);   // 1.45b: Mega-mode HP x2..x3 after the floor; no-op otherwise (damage via Spawner.damageFactor)
    // The arena boss collides with its walls and pillars so ground-bound shots
    // can still reach it instead of passing under an unreachable target.
    e.flying = false;
    if (arena.shiny) e.makeShiny();
    if (arena.c8Issued) G.C8MegaClaims.arm(arena.c8Token, e, arena.c8Issued);
    else if (G.Mega && !arena.c8Declined) G.Mega.riftLegend(e, t);      // 1.1: Mega or Primal legendaries after 15:00.
    G.EnemyMgr.add(e);
    arena.bossId = e.id; arena.bossHp = e.maxHp;
    G.Spawner.say('' + e.name + (e.shiny ? ' shiny' : '') + G.L('text.a2285a0d96'), 3.2);
    G.Camera.kick(1.1);
    G.Audio.sfx('boss');
  }

  /* Constrain every entity to the arena circle, including after knockback. */
  function keepInside() {
    const ts = TS(), max = (arena.r - 1.4) * ts;
    for (const e of G.EnemyMgr.all()) {
      if (e.remote) continue;
      const dx = e.x - arena.x, dy = e.y - arena.y, d = Math.hypot(dx, dy);
      if (d > max) { e.x = arena.x + dx / d * max; e.y = arena.y + dy / d * max; }
    }
  }

  function arenaTick(dt, pl) {
    if (arena.phase === 'intro') return;
    arena.t += dt;
    if (arena.phase === 'fight') {
      if (!authority()) return;
      keepInside();
      const boss = G.EnemyMgr.get(arena.bossId);
      if (!boss || boss.dead) { G.Coop.isHost && G.Coop.broadcast(['aw']); won(); return; }
      const allDown = G.Game.everyone().every(p => p.dead);
      downT = allDown ? downT + dt : 0;
      if (downT > 1.4 || arena.t > ARENA_TIME) { G.Coop.isHost && G.Coop.broadcast(['al']); lost(); }
      return;
    }
    arena.endT -= dt;
    if (arena.endT <= 0) finish();
  }

  function won() {
    if (!arena || arena.phase !== 'fight') return;
    arena.phase = 'won'; arena.endT = 5; arena.won = true;
    // Extraction rift proof: claim at once with game-time evidence (fight seconds exclude the intro and any pause); the server bounds it.
    if (G.Game.localExtractionActive) G.Game.extractionRift?.('won', { elapsedMs: Math.floor(arena.t * 1000), kills: Math.max(0, (G.Game.player?.kills || 0) - (arena.kills0 || 0)), bossHp: Math.max(1, Math.round(arena.bossHp || 1)) });
    G.Eggs.drop('rift',arena.x,arena.y);
    G.Progress.event('rift', { type: arena.type });
    // Research (1.1): each victory counts toward the legendary's research; see systems/research.js.
    if (G.Game.player && G.Game.player.legendWins) G.Game.player.legendWins.push(arena.dex);
    if (authority()) arena.pendingWinPickups = G.Game.collectRiftPickups?.(true) === false;
    G.Spawner.say(G.L('text.20978d24ad') + G.DEX_BY[arena.dex].name + G.L('text.c8dcd0d534'), 3.4, true);
    G.Audio.sfx('legend');
    const pl = G.Game.player;
    if (pl) {
      pl.bonds++;
      G.FX.dmgText(pl.x, pl.y - pl.bodyH - 10, G.L('text.7ab557440f'), '#ff8ad8', true);
      G.FX.ring(pl.x, pl.y, 8, 90, '#ff8ad8', 0.7, 5);
    }
  }

  function lost() {
    if (!arena || arena.phase !== 'fight') return;
    arena.phase = 'lost'; arena.endT = 1.2;
    G.Spawner.say(G.L('text.09def96ed0'), 2.6, true);
    G.Audio.sfx('back');
  }

  /* Local return to the map. */
  function finish() {
    const pl = G.Game.player;
    const a = arena;
    const retryPickups = authority() && G.Game.collectRiftPickups?.(a.pendingWinPickups) === false;
    arena = null;
    G.World.setArena(null);
    G.World.setBiome(a.biome, true);
    G.World.setRegionTime(G.Game.st.time);
    G.Weather.clear();
    // Guests keep replicas until the host signals the transition.
    // Finishing a guest countdown slightly later must not delete
    // newly restored regional enemies
    // and leave only their invisible attacks.
    if (authority()) G.EnemyMgr.restore();
    G.Projectiles.clear();
    G.Combat.clearFields();
    G.Hazards.clear();
    for (const p of G.Game.everyone()) { p.x = a.back.x; p.y = a.back.y; }
    pl.x = a.back.x; pl.y = a.back.y;
    if (pl.dead) pl.revive(0.3);
    if (retryPickups) G.Game.collectRiftPickups(a.pendingWinPickups);
    // 1.15b: the restored regional enemies wait at the return point; the local player gets the same
    // grace and blinking as after a revive. Guests run this too, so each client covers its own player.
    pl.invuln = Math.max(pl.invuln || 0, RETURN_GRACE);
    G.Camera.x = pl.x; G.Camera.y = pl.y;
    G.Game.flash('#c9a6ff', 0.8);
    if (pl.bonds > 0) G.Game.offerBond();
    // Extraction: a rift that was not won ends its server encounter (no chest); a won one was claimed in won().
    if (!a.won && G.Game.localExtractionActive) G.Game.extractionRift?.('lost');
    // T025 A1: the mark is cleared (and the world written) only now that map, enemies and positions are restored.
    G.Coop.a1EncounterMark?.(false);
  }

  // Rendering.

  /* Rift drawable for shared Y sorting. */
  function drawable() {
    if (!rift) return null;
    return {
      y: rift.y,
      draw(ctx) {
        const P = G.Sprites.PX;
        const img = G.Tiles.propSprite(0, 'rift', Math.floor(rift.t * 8) % 4);
        const w = img.width * P, h = img.height * P;
        const fadeIn = Math.min(1, rift.t * 2), fadeOut = Math.min(1, rift.ttl / 1.5);
        ctx.save();
        ctx.globalAlpha = 0.25 * fadeIn * fadeOut;
        ctx.fillStyle = '#7b3cff';
        ctx.beginPath(); ctx.ellipse(rift.x, rift.y, 34, 12, 0, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = fadeIn * fadeOut;
        ctx.drawImage(img, Math.round(rift.x - w / 2), Math.round(rift.y - h + 4), w, h);
        ctx.restore();
        if (Math.random() < 0.3) G.FX.px(rift.x + G.U.rand(-14, 14), rift.y - G.U.rand(10, 80), '#d9c2ff', { vy: -40, life: 0.6 });
      }
    };
  }

  // Networking.

  function onEvent(ev) {
    switch (ev[0]) {
      case 'rift': show(ev[1], ev[2], ev[3]); break;
      case 'riftx': rift = null; break;
      case 'arena': begin(ev[1]); break;
      case 'aw': won(); break;
      case 'al': lost(); break;
    }
  }

  return { captureSolo() { return {rift,arena,checkT,asked,downT,misses,fights}; },
    restoreSolo(s) { ({rift,arena,checkT,asked,downT,misses,fights}=s); },  duelCheckpoint(s) { if (s) ({ rift, arena, checkT, asked, downT, misses, fights } = s); return { rift, arena, checkT, asked, downT, misses, fights }; },
    resumeDuelIntro() { if (G.Game.duel && arena?.phase === 'intro') { G.RiftIntro.reset(); arena.phase = 'fight'; spawnLegend(); G.Game.riftIntro(false); } },
    reset, update, drawable, onEvent, enterRequest() { if (!arena) start(); },
    get rift() { return rift; }, get arena() { return arena; },
    get inArena() { return !!arena; },
    get timeLeft() { return arena ? Math.max(0, ARENA_TIME - arena.t) : 0; },
    debugOpen() { open(); },
    /* 1.1a: HP step by fight order and the fights so far this run (tests, run summary). */
    hpByRift, get fights() { return fights; },
    /* Test hook: immediately enter an arena of the requested type. */
    debugArena(type) { start(type); },
    /* Capture hook: override the type of the next entered rift. */
    debugNextType(type) { nextType = type; }
  };
})();
