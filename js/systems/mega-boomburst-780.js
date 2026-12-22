/* Mega 780 Boomburst gameplay (flag mega780V1, OFF by default). Mega Drampa takes a deep breath, then lets out three sound waves
 * centred on itself (they follow it). Wave i starts at 0.45 + 0.4 i s, its front grows at 520 px/s up to R (1 + 0.2 i) and hits every
 * live foe whose centre it passes, once per wave, for D x 0.6 / 0.8 / 1.4 with knock 40. The last wave also stuns each foe it hits
 * for 0.6 s. A knock of 30 or more counts as heavy: x1.4 damage at 0.75x knock (every wave: x1.4, knock 30). Effect ends at 2.55 s.
 * Numbers per level are the owner-approved Mega move table (T084): damage, cooldown and radius, levels 1..8. The table damage is
 * the final in-game number: the Mega attack bonus in effect for the caster is taken out of its attack (permanent or Mega mode:
 * G.MEGA_PLAYER.attack, x1.20; temporary KO Mega: its koMega buff, x1.10 by default), so a Lv8 Mega Drampa (atk 1.44) hits
 * 316 / 421 / 737 in every mode. Other attack changes (run upgrades, Mega levels above the base) still count.
 * The native start move's level is spread over these 8 levels (its first level = 1, its max level = 8).
 * Cast gate: a live foe within 220 px plus its body radius. The cast then needs a foe closer than R (centre distance); with none it
 * does nothing and the cooldown is spent, as in the move table.
 * Replaces the native cast while the flag is exactly true; js/entities/mega-780-scene.js draws the record. */
G.MegaBoomburst780 = (() => {
  const ID = 'mega-signature-780', FLAG = 'mega780V1';
  const LEVELS = Object.freeze([
    { dmg: 127.7, cd: 2.55, R: 160 }, { dmg: 159.2, cd: 2.55, R: 160 }, { dmg: 159.2, cd: 2.55, R: 184 }, { dmg: 190.7, cd: 2.55, R: 184 },
    { dmg: 190.7, cd: 2.295, R: 184 }, { dmg: 190.7, cd: 2.295, R: 211.6 }, { dmg: 222.2, cd: 2.295, R: 211.6 }, { dmg: 261.1, cd: 2.295, R: 211.6 }
  ].map(Object.freeze));
  const FIRST = 0.45, GAP = 0.4, SPEED = 520, K = Object.freeze([0.6, 0.8, 1.4]), GROW = 0.2, KNOCK = 40, STUN = 0.6, END = 2.55, GATE = 220;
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
  // The Mega attack factor combat applies to this caster, read where it is applied (same rule as the passives' attackScale in
  // js/systems/mega-passives-hooks.js, without its Mega level part): a temporary KO Mega adds its koMega buff to the player's
  // additive buffs group (Player.setBuff), so its factor is group / (group - buff); a permanent or Mega-mode Mega multiplies
  // atkMul by G.MEGA_PLAYER.attack (mega.js, mega-mode.js). No Mega: 1.
  function megaFactor(pl) {
    const pm = pl?.playerMega;
    if (!pm) return 1;
    if (pm.kind === 'ko') {
      const group = 1 + (pl.mods?.buffs?.dmg || 0), bonus = pl.buffSrc?.koMega?.dmg || 0;
      return group / Math.max(Number.EPSILON, group - bonus);
    }
    return G.MEGA_PLAYER?.attack > 0 ? G.MEGA_PLAYER.attack : 1;
  }
  // Caster attack without that bonus: the move table already is the Mega's final damage.
  const attack = pl => pl.atk / megaFactor(pl);
  const cooldown = (pl, m) => Math.max(0.05, stats(m).cd * (pl?.cdMul > 0 ? pl.cdMul : 1));
  // Heavy-hit rule: knock >= 30 deals x1.4 damage and keeps 0.75 of the knock.
  const heavy = (amount, knock) => knock >= HEAVY_KNOCK ? [amount * HEAVY_DMG, knock * HEAVY_KNOCK_K] : [amount, knock];
  // Cast gate: a live foe within 220 px plus its body radius; null = wait for one.
  function aim(pl, list) {
    let best = null, bd = Infinity;
    for (const e of list || []) { if (!alive(e)) continue; const d = Math.hypot(e.x - pl.x, e.y - pl.y); if (d <= GATE + Math.max(0, e.r || 0) && d < bd) { bd = d; best = e; } }
    return best ? { angle: Math.atan2(best.y - pl.y, best.x - pl.x), target: best, x: best.x, y: best.y } : null;
  }
  function cast(pl, m, sig, ghost) {
    if (!on() || ghost || !pl || pl.dead || !Number.isFinite(pl.x) || !Number.isFinite(pl.y)) return false;
    const s = stats(m);
    // The move needs a foe strictly inside R from the caster's centre (no body radius).
    if (!enemies().some(e => Math.hypot(e.x - pl.x, e.y - pl.y) < s.R)) return false;
    const rec = { pl, m, lv: level(m), D: s.dmg * attack(pl), R: s.R, time: 0, x: pl.x, y: pl.y, end: END, done: false,
      waves: K.map((k, i) => ({ i, k, t0: FIRST + GAP * i, R: s.R * (1 + GROW * i), r: 0, started: false, finished: false, hit: new Set() })) };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, boom780: rec });
    return true;
  }
  function strike(rec, e, wave) {
    const [dmg, k] = heavy(rec.D * wave.k, KNOCK);
    G.Combat?.contextFor?.(rec.pl)?.hit(e, rec.m, dmg, k);
    // The stun is the enemy's own timer only (Enemy.applyStun): no save, stats or unlock progress is written.
    if (wave.i === K.length - 1 && !e.dead) e.applyStun?.(STUN);
  }
  function step(rec, dt) {
    rec.time += dt;
    // The waves stay centred on the caster.
    rec.x = rec.pl.x; rec.y = rec.pl.y;
    for (const w of rec.waves) {
      if (w.finished || rec.time < w.t0) continue;
      if (!w.started) { w.started = true; if (rec.pl === G.Game?.player) G.Camera?.kick?.(0.8 + 0.6 * w.k); }
      w.r = Math.min(w.R, (rec.time - w.t0) * SPEED);
      for (const e of enemies()) {
        if (w.hit.has(e) || Math.hypot(e.x - rec.x, e.y - rec.y) >= w.r) continue;
        w.hit.add(e);
        strike(rec, e, w);
      }
      if (w.r >= w.R) w.finished = true;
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
  return Object.freeze({ cast, update, clear, aim, cooldown, level, stats, attack, megaFactor, LEVELS, get active() { return casts; } });
})();
