/* Weather is an occasional timed event using existing type modifiers: sun boosts Fire and weakens Water; rain boosts Water/Electric and weakens Fire; sand boosts Rock/Ground/Steel; snow boosts Ice and slows vulnerable targets; fog boosts Ghost/Fairy/Psychic. Sand and snow chip vulnerable health. Profiles weight weather by region/biome. Rendering uses a light tint and sparse particles. The cooperative host sends authoritative weather events. */
G.Weather = (() => {
  const KINDS = {
    sun:  { name: G.L('text.017a89d90e'), icon: 'wsun', color: '#ffcb3d', tint: [255, 190, 90, 0.07],
            mult: { fire: 1.5, water: 0.5 }, hint: G.L('text.de94374d13') },
    rain: { name: G.L('text.d1127480c3'), icon: 'wrain', color: '#7fb8ff', tint: [50, 90, 170, 0.09],
            mult: { water: 1.5, electric: 1.2, fire: 0.5 }, hint: G.L('text.82cfa7fabd') },
    sand: { name: G.L('text.68139d0507'), icon: 'wsand', color: '#e0bf73', tint: [200, 160, 90, 0.09],
            mult: { rock: 1.3, ground: 1.3, steel: 1.3 }, safe: ['rock', 'ground', 'steel'],
            hint: G.L('text.062cf33718') },
    snow: { name: G.L('text.b93191caeb'), icon: 'wsnow', color: '#d8f1ff', tint: [210, 230, 255, 0.08],
            mult: { ice: 1.5 }, safe: ['ice'], slow: true, hint: G.L('text.b578168756') },
    fog:  { name: G.L('text.4f3de0e704'), icon: 'wfog', color: '#c9cfdc', tint: [190, 195, 210, 0.12],
            mult: { ghost: 1.3, fairy: 1.3, psychic: 1.3 }, hint: G.L('text.ee7cd6bf7a') }
  };
  // Legacy weather weights for forest, cave and volcano profiles.
  const BIOME_W = [
    { rain: 3, fog: 2, sun: 1.5, snow: 0.5, sand: 0.5 },
    { fog: 3, snow: 2.5, rain: 1, sand: 1 },
    { sun: 3, sand: 3, fog: 1 }
  ];
  // Regional chances reuse the legacy profiles; kinds, effects and event timing stay unchanged.
  const REGION_W = {
    kanto: BIOME_W[0], johto: BIOME_W[1],
    hoenn: {...BIOME_W[0],rain:5}, sinnoh: {...BIOME_W[1],snow:5},
    unova: BIOME_W[0], kalos: {...BIOME_W[0],sun:3,rain:1.5},
    alola: {...BIOME_W[2],sun:6}, galar: {...BIOME_W[1],fog:5},
    paldea: {...BIOME_W[2],sun:6}
  };
  const FROM = 120, CHECK = 60, CHANCE = 0.18;

  let cur = null;           // { kind, t, dur }
  let checkT = CHECK, chipT = 0;
  let parts = [];
  const authority = () => !G.Coop.active || G.Coop.isHost;

  function reset() { cur = null; checkT = CHECK; chipT = 0; parts = []; }

  function def() { return cur ? KINDS[cur.kind] : null; }

  /* Current weather damage multiplier for an attack type. */
  function mult(type) {
    const d = def();
    return d && d.mult[type] ? 1 + (d.mult[type] - 1) * level() : 1;
  }

  /* Intensity from zero to one, fading in and out over three seconds. */
  function level() {
    if (!cur) return 0;
    return Math.min(1, cur.t / 3, (cur.dur - cur.t) / 3);
  }

  /* Whether these types are vulnerable to sand or snow chip damage. */
  function hurts(types) {
    const d = def();
    return !!(d && d.safe && !types.some(t => d.safe.includes(t)));
  }

  /* Snow movement multiplier for these types. */
  function speedFor(types) {
    const d = def();
    return d && d.slow && !types.includes('ice') ? 1 - 0.1 * level() : 1;
  }

  function start(kind, dur) {
    cur = { kind, t: 0, dur };
    const d = KINDS[kind];
    G.Spawner.say(d.name + ': ' + d.hint, 3.4, true);
    G.Audio.sfx('biome');
  }

  function stop() {
    if (!cur) return;
    // Fade the weather out.
    cur.dur = Math.min(cur.dur, cur.t + 3);
  }

  function pick(biome) {
    const w = (!G.Coop.active && REGION_W[G.World.region]) || BIOME_W[biome % BIOME_W.length];
    let r = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
    for (const k in w) { r -= w[k]; if (r <= 0) return k; }
    return 'rain';
  }

  function update(dt, time, pl) {
    if (cur) {
      cur.t += dt;
      if (cur.t >= cur.dur) cur = null;
    } else if (authority() && time > FROM && !G.Rift.inArena && !G.Judgment.active) {
      checkT -= dt;
      if (checkT <= 0) {
        checkT = CHECK;
        if (Math.random() < CHANCE) {
          const kind = pick(G.World.weatherBiome), dur = Math.round(G.U.rand(55, 75));
          start(kind, dur);
          if (G.Coop.isHost) G.Coop.broadcast(['wx', kind, dur]);
        }
      }
    }
    // Sand and snow chip health without directly knocking the player out.
    chipT -= dt;
    if (chipT <= 0) {
      chipT = 2;
      if (pl && !pl.dead && hurts(pl.mon.types) && level() > 0.5) {
        const d = Math.max(1, pl.maxHp * 0.012);
        if (pl.hp > d + 1) {
          pl.hp -= d;
          G.FX.dmgText(pl.x, pl.y - pl.bodyH - 4, '-' + Math.round(d), def().color);
        }
      }
      if (authority() && cur && def().safe && level() > 0.5) {
        for (const e of G.EnemyMgr.all()) {
          if (e.dead || e.remote || e.boss) continue;
          if (!hurts(e.types || [])) continue;
          e.hp -= e.maxHp * 0.02 + 1;
          e.flash = 0.05;
          if (e.hp <= 0) e.die();
        }
      }
    }
  }

  /* Apply host weather events in cooperative play. */
  function onEvent(ev) { if (ev[1]) start(ev[1], ev[2]); else stop(); }

  // Screen-space drawing.

  /* Draw weather tint and particles after the world scene. */
  function draw(ctx, w, h, dt) {
    const d = def();
    const k = level();
    if (!d || k <= 0) { parts.length = 0; return; }
    if (cur.kind === 'fog' && G.Game.player) {
      const pl=G.Game.player,cam=G.Camera;
      const x=(pl.x-cam.left())*cam.scale,y=(pl.y-cam.top())*cam.scale;
      const mask=ctx.createRadialGradient(x,y,160*cam.scale,x,y,200*cam.scale);
      mask.addColorStop(0,'rgba(0,0,0,0)');mask.addColorStop(1,`rgba(0,0,0,${0.55*k})`);
      ctx.fillStyle=mask;ctx.fillRect(0,0,w,h);
      return;
    }
    const [r, g, b, a] = d.tint;
    ctx.fillStyle = `rgba(${r},${g},${b},${a * k})`;
    ctx.fillRect(0, 0, w, h);

    const want = { rain: 70, snow: 45, sand: 40, sun: 14, fog: 0 }[cur.kind] * k * (w / 1280);
    while (parts.length < want) parts.push(spawn(w, h, true));
    if (parts.length > want + 4) parts.length = Math.ceil(want);
    const s = Math.max(2, Math.round(w / 640));          // One game-art pixel at the current screen size.
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.x += p.vx * dt; p.y += p.vy * dt; p.t += dt;
      if (p.y > h + 20 || p.x < -40 || p.x > w + 40 || p.t > p.life) { parts[i] = spawn(w, h, false); continue; }
      ctx.globalAlpha = p.a * k;
      ctx.fillStyle = p.c;
      if (cur.kind === 'rain') { for (let j = 0; j < 4; j++) ctx.fillRect(Math.round(p.x - j * s * 0.5), Math.round(p.y - j * s * 1.5), s * 0.5, s * 1.5); }
      else if (cur.kind === 'sand') ctx.fillRect(Math.round(p.x), Math.round(p.y), s * 3, s * 0.5);
      else ctx.fillRect(Math.round(p.x), Math.round(p.y), s, s);
    }
    ctx.globalAlpha = 1;
  }

  function spawn(w, h, anywhere) {
    const kind = cur.kind;
    const y = anywhere ? G.U.fxRandom() * h : -10;
    if (kind === 'rain') return { x: G.U.fxRandom() * (w + 200), y, vx: -120, vy: 720, a: 0.5, c: '#cfe2ff', t: 0, life: 9 };
    if (kind === 'snow') return { x: G.U.fxRandom() * w, y, vx: G.U.fxRand(-20, 20), vy: G.U.fxRand(40, 80), a: 0.7, c: '#ffffff', t: 0, life: 20 };
    if (kind === 'sand') return { x: anywhere ? G.U.fxRandom() * w : w + 20, y: G.U.fxRandom() * h, vx: G.U.fxRand(-520, -380), vy: G.U.fxRand(20, 60), a: 0.4, c: '#e8cf8f', t: 0, life: 9 };
    // Sunlight uses slowly rising light motes.
    return { x: G.U.fxRandom() * w, y: anywhere ? G.U.fxRandom() * h : h + 5, vx: G.U.fxRand(-8, 8), vy: -G.U.fxRand(15, 30), a: 0.45, c: '#fff1b0', t: 0, life: 12 };
  }

  return { captureSolo() { return {cur,checkT,chipT}; },
    restoreSolo(s) { ({cur,checkT,chipT}=s); },  duelCheckpoint(s) { if (s) ({ cur, checkT, chipT } = s); return { cur, checkT, chipT }; },
    KINDS, reset, update, draw, mult, speedFor, hurts, onEvent,
    get current() { return cur && level() > 0 ? Object.assign({ left: Math.max(0, cur.dur - cur.t) }, cur, KINDS[cur.kind]) : null; },
    get vignette() { return cur && cur.kind === 'fog' ? level() : 0; },
    /* Immediately force local arena weather without broadcasting it. */
    force(kind, dur) { start(kind, dur); },
    /* Clear weather immediately when leaving the arena. */
    clear() { cur = null; parts.length = 0; },
    debugStart(kind = 'rain', dur = 60) { start(kind, dur); if (G.Coop.isHost) G.Coop.broadcast(['wx', kind, dur]); }
  };
})();
