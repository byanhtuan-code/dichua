/* Enemy waves, bosses and shiny appearances. Spawn on an off-screen ring, with occasional concentrated surges from one side. Ordinary shiny odds remain1/4096. The cooperative host chooses an anchor player and scales density/health by team size, avoiding visible spawns for other players. */
G.Spawner = (() => {
  // Limit simultaneous ordinary enemies to avoid excessive load.
  // Near the cap, elite scaling increases health, damage and XP
  // rather than reducing the challenge.
  const CAP = 64, ELITE_FROM = 0.85;
  // Existing density tuning uses fewer but stronger creatures
  // to keep the scene readable while retaining health, damage and XP pressure.
  const DENSITY = 0.24, DMG_K = 2.4, XP_K = 5.6;
  // Give early builds time to grow before restoring full late-run durability.
  // 1.1b: difficulty altars add their health step (G.MapObj.hardK) on top.
  const megaK = t => G.MegaMode?.enemyFactor?.(G.Game?.player, t) ?? 1;   // 1.45b: Mega-mode x2..x3, 1 otherwise
  const hpK = t => (G.MapObj ? G.MapObj.hardK.hp : 1) * hpBase(t) * G.Enemies.earlyHpScaled(t) * megaK(t);
  const hpBase = t => {
    const c=G.SPAWN_TUNING;
    if(t<=c.hpEarlyUntil)return G.U.lerp(c.hpStart,c.hpEarly,G.U.clamp(t/c.hpEarlyUntil,0,1));
    return G.U.lerp(c.hpEarly,c.hpFull,G.U.clamp((t-c.hpEarlyUntil)/(c.hpFullAt-c.hpEarlyUntil),0,1));
  };
  const SHINY_RATE = G.SHINY.rate;                 // rc-1.1b: 1/8192, at most G.SHINY.perRun per run.
  let shinyRun = 0;
  let crowdT = 0;
  let heldBoss = null;   // HOTFIX-rift: a boss claim answered while play was paused, spawned once play resumes.
  let acc = 0, bossIdx = 0, surgeT = 32, announce = null, announceT = 0, preloadT = 0;
  let forceShiny = 0;           // Test hook: force the next N shiny appearances.

  function reset(regionId = null) {
    crowdT = 0;
    heldBoss = null; acc = 0; bossIdx = 0; surgeT = 32; announce = null; announceT = 0; preloadT = 0;
    shinyRun = 0;
    G.Enemies.rollRun(regionId);
    G.Sprites.preload(G.Enemies.upcomingDex(0, 80));
  }

  /* Enemy spawn rate at the current simulation time. */
  function rate(t) {
    return (1.6 + t * 0.028 + Math.pow(t / 60, 1.6) * 0.5) * DENSITY * (t < G.DIFFICULTY.densityUntil ? G.DIFFICULTY.density : 1)
      * (G.MapObj ? G.MapObj.hardK.enemies : 1);                    // 1.1b difficulty altars.
  }

  function damageFactor(t) {
    const c=G.DIFFICULTY;
    if (!Number.isFinite(t)) t = 0;   // 1.45b: never NaN on bad input
    return (c.damage+(1-c.damage)*G.U.clamp((t-c.damageUntil)/(c.damageFull-c.damageUntil),0,1))*megaK(t);
  }

  function spawnCrowd(pl,t) {
    const picked=G.Enemies.pickCrowd();
    if(!picked)return;
    const def=capRole(picked);
    const pt=freePoint(pl,Math.random()*Math.PI*2,isFlyer(def),G.Sprites.bodyRadius(def.dex));
    if (!pt) return;
    const e=new G.Enemy(def,...pt,scaled(G.Enemies.scale(t),hpK(t)));
    e.crowd=true;e.maxHp*=G.CROWD.hp;e.hp=e.maxHp;
    e.xp*=XP_K*G.CROWD.xp;e.dmg*=DMG_K;
    G.EnemyMgr.add(e);
    edgeFx(e);
  }

  /* 1.15a: with a view zoom above 100 % the base spawn ring can lie inside the larger frame (owner decision B: mechanics
     stay on the base view). An enemy appearing in that band gets a short dust ring and flash. Drawing only: FX.ring uses
     no random numbers, so the spawn stream, positions, CAP and damage are untouched; at canonical16:9 and100 % nothing is drawn; expanded aspect ratios use the same notice. */
  let edgeFxCount = 0;
  function edgeFx(e) {
    const c = G.Camera;
    if (!c.sees(e.x, e.y, 0) || c.baseSees(e.x, e.y, 0)) return false;
    G.FX.ring(e.x, e.y, e.r * 0.5, e.r * 2.4, '#e8dcc0', 0.26, 3);
    G.FX.ring(e.x, e.y - e.bodyH * 0.5, 2, e.r * 1.4, '#ffffff', 0.18, 2);
    edgeFxCount++;
    return true;
  }

  // 1.15a: spawn distance, the co-op visibility check and the crowd's visible count use the base 100 % view, so the
  // view zoom never changes where or how often enemies appear.
  function ringPoint(pl, angle) {
    const d = G.Camera.baseOuterRadius() + G.U.rand(10, 70);
    return [pl.x + Math.cos(angle) * d, pl.y + Math.sin(angle) * d * 0.9];
  }

  let players = [];

  /* Check whether any player would see this spawn point. */
  function seenByAnyone(x, y) {
    const r = G.Camera.baseOuterRadius() - 30;
    return players.some(o => G.U.dist2(o.x, o.y, x, y) < r * r);
  }

  /* Find a fitting ring point outside walls and water. */
  function freePoint(pl, angle, flying, radius = 14) {
    for (let i = 0; i < 8; i++) {
      const a = angle + (i === 0 ? 0 : G.U.rand(-0.9, 0.9));
      const [x, y] = ringPoint(pl, a);
      if (players.length > 1 && seenByAnyone(x, y)) continue;
      if (flying || G.World.isFree(x, y, radius)) return [x, y];
    }
    return null;
  }

  /* Choose the player anchoring the next appearance. */
  function anchor() {
    const alive = players.filter(o => !o.dead);
    return alive.length ? G.U.pick(alive) : players[0];
  }

  function scaled(sc, k) { return k === 1 ? sc : Object.assign({}, sc, { hp: sc.hp * k }); }

  function isFlyer(def) { return G.Sprites.hovers(def.dex); }

  /* Support roles are capped while alive (G.Enemies.ROLE_CAP); a spawn over the cap becomes an ordinary chaser. */
  function capRole(def) {
    const cap = G.Enemies.ROLE_CAP[def.behavior];
    if (!cap) return def;
    let n = 0;
    for (const e of G.EnemyMgr.all()) if (!e.dead && !e.boss && e.behavior === def.behavior) n++;
    if (n < cap) return def;
    const d = Object.assign({}, def, { behavior: 'chase' });
    delete d.shotDmg; delete d.shotCd; delete d.range; delete d.minion;
    return d;
  }

  function rollShiny(dex) {
    if (!G.Sprites.hasShiny(dex)) return false;
    if (forceShiny > 0) { forceShiny--; return true; }
    if (shinyRun >= G.SHINY.perRun || Math.random() >= SHINY_RATE) return false;
    shinyRun++;
    return true;
  }

  function spawnOne(pl, t, angle) {
    const picked = G.Enemies.pickAt(t);
    if(!picked)return null;
    const def = capRole(picked);
    const pt = freePoint(pl, angle == null ? Math.random() * 6.2832 : angle, isFlyer(def), G.Sprites.bodyRadius(def.dex));
    if (!pt) return null;
    const shiny = rollShiny(def.dex);
    const e = new G.Enemy(def, pt[0], pt[1], scaled(G.Enemies.scale(t), G.Coop.scaleHp(players.length) * hpK(t)));
    e.dmg *= DMG_K; e.xp = Math.round(e.xp * XP_K);
    if (t >= G.SPAWN_TUNING.eliteAfter && G.EnemyMgr.count >= CAP * ELITE_FROM) { e.maxHp = e.hp = Math.round(e.maxHp * 1.6); e.dmg *= 1.25; e.xp = Math.round(e.xp * 1.6); }
    if (G.Events.bag()) { e.horde=true; e.maxHp=e.hp=Math.max(1,Math.round(e.maxHp*G.SPAWN_TUNING.hordeHp)); }
    if (shiny) e.makeShiny();
    if (G.Events.golden) e.makeGolden();
    G.EnemyMgr.add(e);
    edgeFx(e);
    if (shiny) {
      say(G.L('text.a468a505b4') + e.name + G.L('text.c08ad16e59'), 3.4);
      G.Audio.sfx('shiny');
    }
    return e;
  }

  /* @param issued A C8 descriptor, null (no claim: native Mega pick), or false (claim refused: plain boss, never Mega). */
  function spawnBoss(pl, t, b, issued = null) {
    const [x, y] = ringPoint(pl, Math.random() * 6.2832);
    // 1.1: from 12:00 some bosses are Mega forms (systems/mega.js); same slot stats, other species.
    const mega = issued ? (issued.descriptor.mega ? G.MEGAS.find(m => m.key === issued.descriptor.key) : null) : issued === false ? null : G.Mega && G.Mega.pick(b.at);      // By the slot time, so catching up after a time jump stays correct.
    if (mega) b = Object.assign({}, b, { dex: mega.dex, name: G.DEX_BY[mega.dex].name });
    const e = new G.Enemy(b, x, y, scaled(G.Enemies.bossScale(t), G.Coop.scaleHp(players.length) * (players.length > 1 ? 1.4 : 1) * (G.MapObj ? G.MapObj.hardK.hp : 1)), true);
    if (issued) { if (!G.C8MegaClaims.arm(G.Game.c8Claim, e, issued)) return null; }
    else if (mega) G.Mega.arm(e, mega);
    // 1.1a: HP floor from the player's damage, so a strong build no longer deletes the boss in a second.
    const floor = (G.Judgment && G.Judgment.dps ? G.Judgment.dps() : 0) * (mega ? G.BOSS_FLOOR.mega : G.BOSS_FLOOR.boss);
    if (floor > e.maxHp) { e.maxHp = e.hp = Math.round(floor); e.hpFloor = true; }
    // 1.45b: Mega-mode HP factor on the floored value (damage already carries megaK through damageFactor).
    const mk = megaK(t); if (mk !== 1) e.maxHp = e.hp = Math.round(e.maxHp * mk);
    if (rollShiny(b.dex)) e.makeShiny();
    G.EnemyMgr.add(e);
    edgeFx(e);
    say('' + e.name + (e.shiny ? ' shiny' : '') + G.L('text.ba5447a536'), 3.2);
    G.Camera.kick(1.1);
    G.Audio.sfx('boss');
    return e;
  }

  /* @param who One player or a cooperative team list. */
  function update(dt, who, t) {
    players = Array.isArray(who) ? who : [who];
    if (announceT > 0) announceT -= dt;
    // Rift arenas suspend ordinary spawns and boss progression.
    // Judgment supplies its own legendary population.
    if (G.Rift.inArena || G.Judgment.active) return;

    // Preload species expected during the next minute.
    preloadT -= dt;
    if (preloadT <= 0) { preloadT = 10; G.Sprites.preload(G.Enemies.upcomingDex(t, 60)); }

    // Bosses.
    const b = G.Enemies.BOSSES[bossIdx];
    if (b && t >= b.at) {
      const token = G.Game.c8Claim;
      // A refused, expired or unarmable claim resolves this slot with a plain boss.
      // A result during a pause is held and spawned once on resume.
      const claimed = (issued, at) => { if (!(issued && spawnBoss(anchor(), at, b, issued))) spawnBoss(anchor(), at, b, false); bossIdx++; };
      if (heldBoss && heldBoss.b === b && (heldBoss.token === token || heldBoss.restored)) { const h = heldBoss; heldBoss = null; claimed(h.issued, h.t); }
      else if (G.C8MegaClaims.participating(token) && [720, 900].includes(b.at)) {
        G.C8MegaClaims.encounter(token, 'ordinary', b.at, Math.floor(t * 1000)).then(issued => {
          if (G.Game.c8Claim !== token || G.Enemies.BOSSES[bossIdx] !== b) return;
          if (G.Game.state === 'playing') claimed(issued, t); else heldBoss = { b, token, issued, t };
        });
      } else { spawnBoss(anchor(), t, b); bossIdx++; }
    }

    // During ordinary boss encounters, reduce waves to25% and suppress surges.
    // Keep bosses distinguishable and targetable within the crowd.
    const bossFight = G.EnemyMgr.bossAlive();

    // Extra weak tier-0 population: separate from the ordinary cap.
    crowdT -= dt;
    if (crowdT<=0) {
      crowdT=G.CROWD.interval;
      const all=G.EnemyMgr.all().filter(e=>!e.dead),cam=G.Camera;
      const visible=all.filter(e=>!e.crowd && cam.baseSees(e.x,e.y,0)).length;
      if (visible<CAP && all.filter(e=>e.crowd).length<G.CROWD.cap) spawnCrowd(anchor(),t);
    }

    // Ordinary spawn stream.
    if (G.EnemyMgr.count < CAP) {
      acc += rate(t) * G.Coop.scaleRate(players.length) * (bossFight ? 0.25 : 1) * dt;
      let n = Math.floor(acc);
      acc -= n;
      while (n-- > 0 && G.EnemyMgr.count < CAP) spawnOne(anchor(), t);
    }

    // Surge.
    if (!bossFight) surgeT -= dt;
    if (surgeT <= 0) {
      surgeT = G.U.rand(38, 56);
      const base = Math.random() * 6.2832;
      const target = anchor();
      const n = Math.min(CAP - G.EnemyMgr.count, Math.round((14 + Math.floor(t / 22)) * G.Coop.scaleRate(players.length) * 0.4));
      for (let i = 0; i < n; i++) spawnOne(target, t, base + G.U.rand(-0.55, 0.55));
      say(G.L('text.c155448810'), 2.2);
      G.Audio.sfx('surge');
    }
  }

  /* Spawn a concentrated burst from one side when a horde starts. */
  function burst(n) {
    const base = Math.random() * 6.2832, target = anchor() || G.Game.player, t = G.Game.st.time;
    for (let i = 0; i < n && G.EnemyMgr.count < CAP + 10; i++) spawnOne(target, t, base + G.U.rand(-0.6, 0.6));
  }

  /* Reposition an off-screen straggler ahead of the player's motion. Return false if no fitting point exists. */
  function ahead(e, pl) {
    if (!players.length) players = [pl];
    const sp = Math.hypot(pl._vx || 0, pl._vy || 0);
    const a0 = sp > 20 ? Math.atan2(pl._vy, pl._vx) : Math.random() * 6.2832;
    const pt = freePoint(pl, a0 + G.U.rand(-0.9, 0.9), e.flying, e.r);
    if (!pt) return false;
    e.x = pt[0]; e.y = pt[1]; e.kx = e.ky = 0;
    e.phase = 'walk'; e.pt = 0; e.jump = null; e.jumpLift = 0;
    edgeFx(e);   // 1.15a: drawing only, as for new spawns.
    return true;
  }

  /* Large shared notice used for biome and shiny events. */
  /* @param local Keep the notice on this client instead of broadcasting it. */
  function say(text, secs = 2.6, local = false) {
    announce = text; announceT = secs;
    if (G.Coop.isHost && !local) G.Coop.say(text, secs);
  }

  function banner() { return announceT > 0 ? { text: announce, t: announceT } : null; }

  /* Guests can advance only the announcement timer. */
  function tickBanner(dt) { if (announceT > 0) announceT -= dt; }

  // HOTFIX-rift: a held boss answer travels with the checkpoint, so a restored run spawns that slot once and never re-asks.
  return { captureSolo() { return {shinyRun,crowdT,acc,bossIdx,surgeT,announce,announceT,preloadT,
      heldBoss:heldBoss?{at:heldBoss.b.at,issued:heldBoss.issued||null,t:heldBoss.t}:null}; },
    restoreSolo(s) { ({shinyRun,crowdT,acc,bossIdx,surgeT,announce,announceT,preloadT}=s);
      const h=s.heldBoss,b=h&&G.Enemies.BOSSES[bossIdx];
      heldBoss=b&&b.at===h.at?{b,restored:true,issued:h.issued,t:h.t}:null; },  duelCheckpoint(s) { if (s) ({ shinyRun, crowdT, acc, bossIdx, surgeT, announce, announceT, preloadT } = s); return { shinyRun, crowdT, acc, bossIdx, surgeT, announce, announceT, preloadT }; },  damageFactor, reset, update, ahead, burst, tickBanner, banner, say, rate, capRole, SHINY_RATE, CAP, edgeFx,
           /* T036 Endless (js/systems/endless.js): one ordinary appearance at curve time t for a solo player; null when no point fits. */
           spawnEnemy(pl, t) { players = [pl]; return spawnOne(pl, t); },
           /* Test hook (1.15a): edge spawn effects drawn so far. */
           get edgeFxCount() { return edgeFxCount; },
           /* Preview clock control: do not replay past boss slots at a fabricated financial timestamp. */
           debugSkipTo(t) {
             if (!Number.isFinite(t) || t < 0) return;
             while (G.Enemies.BOSSES[bossIdx] && G.Enemies.BOSSES[bossIdx].at <= t) bossIdx++;
             acc = 0; surgeT = 32; crowdT = G.CROWD.interval; preloadT = 0;
           },
           debugForceShiny(n = 1) { forceShiny = n; },
           /* Test hook (1.1a): spawn the i-th scheduled boss now; returns the enemy. */
           debugBoss(i = 0) { spawnBoss(anchor(), G.Game.st.time, G.Enemies.BOSSES[i]); return G.EnemyMgr.all().filter(e => e.boss).pop(); } };
})();
