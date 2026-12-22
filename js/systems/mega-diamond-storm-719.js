/* Mega 719 Diamond Storm gameplay (flag mega719V2, OFF by default; Jewel Rain keeps mega719V1, and Diamond Storm wins while both are on).
 * Diamonds orbit the caster faster and faster for 1 s, then all shoot out at once and land 0.28 s later (1.28 s after the cast).
 * Targets: the live foes within 300 px plus their body radius, nearest first, at most one per diamond; diamond i flies at target i mod the
 * target count, so with fewer foes some take several diamonds. At launch each diamond locks its landing point (the foe at 8 px above its
 * feet); a diamond whose foe is already down lands where it is on the orbit. On landing each diamond hits its own foe (if still up) for
 * the move damage, knock 20, and shatters: every other live foe within 56 px plus its body radius of the landing point takes the move
 * damage too, knock 10. A knock of 30 or more counts as heavy (x1.4 damage at 0.75x knock); neither hit here reaches it. No status.
 * The effect ends 1.88 s after the cast. Cast gate: a foe within 260 px plus its body radius, or a breakable prop within 200 px. No foe
 * within 300 px: nothing happens, and the cooldown is still spent.
 * Numbers per level are the owner-approved Mega move table (T084): damage, cooldown and diamond count, levels 1..8. The damage is the
 * final in-game number: the standard Mega attack bonus is divided back out (unit).
 * The native start move's level is spread over these 8 levels (its first level = 1, its max level = 8).
 * Replaces the native cast while the flag is exactly true; js/entities/mega-719-storm-scene.js draws the record. */
G.MegaDiamondStorm719 = (() => {
  const ID = 'mega-signature-719', FLAG = 'mega719V2';
  const LEVELS = Object.freeze([
    { dmg: 72, cd: 2.38, n: 14 }, { dmg: 89.9, cd: 2.38, n: 14 }, { dmg: 89.9, cd: 2.38, n: 14 }, { dmg: 107.8, cd: 2.38, n: 14 },
    { dmg: 107.8, cd: 2.142, n: 14 }, { dmg: 107.8, cd: 2.142, n: 15 }, { dmg: 125.7, cd: 2.142, n: 15 }, { dmg: 146.7, cd: 2.142, n: 15 }
  ].map(Object.freeze));
  const ORBIT = 1, FLY = 0.28, END = ORBIT + FLY + 0.6, RANGE = 300, GATE = 260, ORBIT_R = 34, ORBIT_SQUASH = 0.62, AIM_Y = 8,
    PROP_GATE = 200, HIT_KNOCK = 20, SPLASH_R = 56, SPLASH_K = 1, SPLASH_KNOCK = 10;
  const HEAVY_KNOCK = 30, HEAVY_DMG = 1.4, HEAVY_KNOCK_K = 0.75;
  let casts = [];
  const on = () => G.MEGA_FLAGS?.[FLAG] === true;
  const alive = e => !!e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const enemies = () => (G.EnemyMgr?.all?.() || []).filter(alive);
  // Signature level 1..8 from the bound native move's level.
  function level(m) {
    const max = Math.max(1, m?.def?.maxLvl || m?.maxLvl || 1), lv = Math.min(max, Math.max(1, m?.lvl || 1));
    return max <= 1 ? 8 : 1 + Math.round((lv - 1) * 7 / (max - 1));
  }
  const stats = m => LEVELS[level(m) - 1];
  // The table is the final in-game number: the Mega attack bonus actually in effect is divided back out, so every Mega mode lands the
  // same number. A lasting Mega multiplies G.MEGA_PLAYER.attack (x1.20) into atkMul. The temporary KO Mega adds its bonus (x1.10) as the
  // 'koMega' buff, which sums with the other run buffs inside the buffs group: only that share is removed, (1 + B) / (1 + B - ko).
  // Mega levels, run upgrades and the other buffs still count. No Mega: nothing is divided.
  function megaK(pl) {
    const pm = pl?.playerMega;
    if (!pm) return 1;
    if (pm.kind === 'ko') {
      const ko = pl.buffSrc?.koMega?.dmg || 0, B = pl.mods?.buffs?.dmg || 0;
      return ko > 0 && 1 + B - ko > 0 ? (1 + B) / (1 + B - ko) : 1;
    }
    return G.MEGA_PLAYER?.attack > 0 ? G.MEGA_PLAYER.attack : 1;
  }
  const unit = (pl, m) => stats(m).dmg * pl.atk / megaK(pl);
  const cooldown = (pl, m) => Math.max(0.05, stats(m).cd * (pl?.cdMul > 0 ? pl.cdMul : 1));
  // Heavy-hit rule: knock >= 30 deals x1.4 damage and keeps 0.75 of the knock.
  const heavy = (amount, knock) => knock >= HEAVY_KNOCK ? [amount * HEAVY_DMG, knock * HEAVY_KNOCK_K] : [amount, knock];
  // Middle of the caster's body: the orbit centre.
  const middle = pl => pl.y - Math.min(0.5 * (pl.bodyH || 24), 22);
  // Diamond i of n on the orbit at effect time t: the spin speeds up from 2 to 10 rad/s over the first second.
  function orbit(pl, i, n, t) {
    const a = i / n * Math.PI * 2 + t * (2 + 4 * t);
    return { x: pl.x + Math.cos(a) * ORBIT_R, y: middle(pl) + Math.sin(a) * ORBIT_R * ORBIT_SQUASH, a };
  }
  // Cast gate: a live foe within 260 px plus its body radius, or else a breakable prop within min(260, 200) px; null = wait for one.
  // A gate passed only by a prop still spends the full cooldown, and the cast then finds no foe and does nothing (VERIFIED S10).
  function aim(pl, list) {
    let best = null, bd = Infinity;
    for (const e of list || []) { if (!alive(e)) continue; const d = Math.hypot(e.x - pl.x, e.y - pl.y); if (d <= GATE + Math.max(0, e.r || 0) && d < bd) { bd = d; best = e; } }
    if (best) return { angle: Math.atan2(best.y - pl.y, best.x - pl.x), target: best, x: best.x, y: best.y };
    const prop = G.World?.nearestBreakable?.(pl.x, pl.y, Math.min(GATE, PROP_GATE));
    return prop ? { angle: Math.atan2(prop.y - pl.y, prop.x - pl.x), target: null, x: prop.x, y: prop.y } : null;
  }
  function strike(rec, e, amount, knock) {
    const [dmg, k] = heavy(amount, knock);
    G.Combat?.contextFor?.(rec.pl)?.hit(e, rec.m, dmg, k);
  }
  function cast(pl, m, sig, ghost) {
    if (!on() || ghost || !pl || pl.dead || !Number.isFinite(pl.x) || !Number.isFinite(pl.y)) return false;
    const s = stats(m), near = enemies().map(e => ({ e, d: Math.hypot(e.x - pl.x, e.y - pl.y) })).filter(t => t.d <= RANGE + Math.max(0, t.e.r || 0))
      .sort((a, b) => a.d - b.d).slice(0, s.n).map(t => t.e);
    if (!near.length) return false;
    const rec = { pl, m, lv: level(m), D: unit(pl, m), n: s.n, time: 0, launched: false, landed: false, done: false,
      launch: ORBIT, land: ORBIT + FLY, end: END, splashR: SPLASH_R,
      gems: Array.from({ length: s.n }, (_, i) => ({ i, e: near[i % near.length], pink: i % 2 === 1, x0: 0, y0: 0, tx: 0, ty: 0 })) };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, storm719: rec });
    return true;
  }
  function step(rec, dt) {
    rec.time += dt;
    if (!rec.launched && rec.time >= rec.launch) {
      rec.launched = true;
      for (const g of rec.gems) {
        const o = orbit(rec.pl, g.i, rec.n, rec.launch);
        g.x0 = o.x; g.y0 = o.y;
        if (alive(g.e)) { g.tx = g.e.x; g.ty = g.e.y - AIM_Y; } else { g.tx = o.x; g.ty = o.y; }
      }
    }
    if (rec.launched && !rec.landed && rec.time >= rec.land) {
      rec.landed = true;
      for (const g of rec.gems) {
        if (alive(g.e)) strike(rec, g.e, rec.D, HIT_KNOCK);
        for (const e of enemies()) if (e !== g.e && Math.hypot(e.x - g.tx, e.y - g.ty) <= SPLASH_R + Math.max(0, e.r || 0)) strike(rec, e, rec.D * SPLASH_K, SPLASH_KNOCK);
      }
    }
    if (rec.time >= rec.end) rec.done = true;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!on()) { clear(); return; }
    for (const rec of casts) if (!rec.pl.dead && !rec.pl.visualDisposed) step(rec, dt); else rec.done = true;
    casts = casts.filter(rec => !rec.done);
  }
  function clear(owner) {
    for (const rec of casts) if (!owner || rec.pl === owner) rec.done = true;
    casts = casts.filter(rec => !rec.done);
  }
  G.MegaGameplay?.register({ id: ID, flag: FLAG, cast, update, clear, aim, cooldown });
  return Object.freeze({ cast, update, clear, aim, cooldown, level, stats, unit, orbit, LEVELS, get active() { return casts; } });
})();
