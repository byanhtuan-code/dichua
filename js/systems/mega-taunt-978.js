/* Mega 978 Taunt gameplay (flag mega978V1, OFF by default). The three fish taunt; every live foe within 260 px of Mega Tatsugiri
 * (centre distance) at the cast gets angry. From 0.55 to 1.30 s each angry foe is pulled toward the pile point at 420 px/s (not
 * within 6 px of it), through the shared pull budget: 70 px/s per foe with up to 0.3 s banked (21 px), x0.15 for bosses, never for
 * judges. The pile point is fixed at the cast: 70 px along x and 50 px along y from the caster toward the target.
 * At 1.10 s the pile crashes: D x 0.5 to every foe within 46 px of the pile (centre distance), knock 0. The fish then bounce on the
 * pile 3 times, at 1.10, 1.40 and 1.70 s: D x 0.35 each within 46 px, knock 0. At 2.00 s the water and dragon blow hits every foe
 * within R of the pile for D with knock 80 (heavy: x1.4 damage at 0.75x knock = 60) and launches it 120 px/s away from the pile
 * (not bosses, legends, judges or unstoppable foes). The effect ends at 2.90 s.
 * The table damage is the final in-game number: the Mega attack bonus in effect for the caster is taken out of its attack
 * (permanent or Mega mode: G.MEGA_PLAYER.attack, x1.20; temporary KO Mega: its koMega buff, x1.10 by default), so a Lv8 Mega Tatsugiri
 * (atk 1.36) hits 294 per bounce and 1176 with the final blow in every mode. Other attack changes still count.
 * Target: the densest foe (most foes within 70 px of it) among the foes within 260 px of the caster plus their body radius, else the
 * nearest foe closer than 260 px. Numbers per level are the owner-approved Mega move table (T084): damage, cooldown and radius,
 * levels 1..8. The native start move's level is spread over these 8 levels (its first level = 1, its max level = 8).
 * Cast gate: a live foe within 220 px plus its body radius.
 * Replaces the native cast while the flag is exactly true; js/entities/mega-978-scene.js draws the record. */
G.MegaTaunt978 = (() => {
  const ID = 'mega-signature-978', FLAG = 'mega978V1';
  const LEVELS = Object.freeze([
    { dmg: 300.3, cd: 2.55, R: 80 }, { dmg: 375.9, cd: 2.55, R: 80 }, { dmg: 375.9, cd: 2.55, R: 92 }, { dmg: 451.5, cd: 2.55, R: 92 },
    { dmg: 451.5, cd: 2.295, R: 92 }, { dmg: 451.5, cd: 2.295, R: 105.8 }, { dmg: 527.1, cd: 2.295, R: 105.8 }, { dmg: 617.4, cd: 2.295, R: 105.8 }
  ].map(Object.freeze));
  const TAUNT = 0.55, CRASH = 1.1, PULL_END = 1.3, BOUNCE = 0.3, BOUNCES = 3, BOOM = 2.0, END = 2.9;
  const ANGRY_R = 260, CROWD_R = 70, PILE_X = 70, PILE_Y = 50, PILE_R = 46, PULL = 420, PULL_STOP = 6;
  const CRASH_K = 0.5, BOUNCE_K = 0.35, BOOM_KNOCK = 80, LAUNCH = 120, GATE = 220;
  const PULL_RATE = 70, PULL_BANK = 0.3, PULL_BOSS = 0.15;
  const HEAVY_KNOCK = 30, HEAVY_DMG = 1.4, HEAVY_KNOCK_K = 0.75;
  let casts = [], clock = 0;
  const budgets = new WeakMap();
  const on = () => G.MEGA_FLAGS?.[FLAG] === true;
  const alive = e => !!e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const enemies = () => (G.EnemyMgr?.all?.() || []).filter(alive);
  const big = e => !!(e.boss || e.legend || e.judge || e.unstop || e.unstoppable);
  // Signature level 1..8 from the bound native move's level.
  function level(m) {
    const max = Math.max(1, m?.def?.maxLvl || m?.maxLvl || 1), lv = Math.min(max, Math.max(1, m?.lvl || 1));
    return max <= 1 ? 8 : 1 + Math.round((lv - 1) * 7 / (max - 1));
  }
  const stats = m => LEVELS[level(m) - 1];
  // The Mega attack factor combat applies to this caster (same rule as the passives' attackScale in js/systems/mega-passives-hooks.js,
  // without its Mega level part): a temporary KO Mega adds its koMega buff to the player's additive buffs group (Player.setBuff), so
  // its factor is group / (group - buff); a permanent or Mega-mode Mega multiplies atkMul by G.MEGA_PLAYER.attack. No Mega: 1.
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
  // Live foes whose centre is strictly closer than r.
  const inside = (x, y, r) => enemies().filter(e => (e.x - x) ** 2 + (e.y - y) ** 2 < r * r);
  // Cast gate: a live foe within 220 px plus its body radius; null = wait for one.
  function aim(pl, list) {
    let best = null, bd = Infinity;
    for (const e of list || []) { if (!alive(e)) continue; const d = Math.hypot(e.x - pl.x, e.y - pl.y); if (d <= GATE + Math.max(0, e.r || 0) && d < bd) { bd = d; best = e; } }
    return best ? { angle: Math.atan2(best.y - pl.y, best.x - pl.x), target: best, x: best.x, y: best.y } : null;
  }
  // The densest foe: among the foes within 260 px plus body radius (every n-th one when there are more than 30), the one with the
  // most foes within 70 px plus body radius of it; the first one wins a tie. Else the nearest foe strictly closer than 260 px.
  function target(pl) {
    const list = enemies(), near = (x, y, r) => list.filter(e => Math.hypot(e.x - x, e.y - y) <= r + Math.max(0, e.r || 0));
    const pool = near(pl.x, pl.y, ANGRY_R), stride = Math.max(1, Math.floor(pool.length / 30));
    let best = null, most = -1;
    for (let i = 0; i < pool.length; i += stride) { const n = near(pool[i].x, pool[i].y, CROWD_R).length; if (n > most) { most = n; best = pool[i]; } }
    if (best) return best;
    let bd = ANGRY_R * ANGRY_R;
    for (const e of list) { const d = (e.x - pl.x) ** 2 + (e.y - pl.y) ** 2; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  function cast(pl, m, sig, ghost) {
    if (!on() || ghost || !pl || pl.dead || !Number.isFinite(pl.x) || !Number.isFinite(pl.y)) return false;
    const s = stats(m), tg = target(pl);
    // No target: the cast does nothing and the cooldown is spent, as in the move table.
    if (!tg) return false;
    const a = Math.atan2(tg.y - pl.y, tg.x - pl.x);
    const rec = { pl, m, lv: level(m), D: s.dmg * attack(pl), R: s.R, time: 0, x: pl.x + PILE_X * Math.cos(a), y: pl.y + PILE_Y * Math.sin(a),
      angry: inside(pl.x, pl.y, ANGRY_R), crashed: false, bounces: 0, boomed: false, end: END, done: false };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, taunt978: rec });
    return true;
  }
  // The shared pull budget: each foe can be dragged at most 70 px/s of game time, with up to 0.3 s of it banked.
  function pull(e, dx, dy) {
    if (e.judge) return;
    const rate = PULL_RATE * (e.boss ? PULL_BOSS : 1), b = budgets.get(e) || { left: rate * PULL_BANK, at: clock };
    b.left = Math.min(rate * PULL_BANK, b.left + Math.max(0, clock - b.at) * rate); b.at = clock;
    budgets.set(e, b);
    const want = Math.hypot(dx, dy);
    if (want <= 0 || b.left <= 0) return;
    const k = Math.min(1, b.left / want), fromX = e.x, fromY = e.y;
    e.x += dx * k; e.y += dy * k; b.left -= want * k;
    G.World?.collide?.(e);
    G.Moves12Bridge?.constrain?.(e, fromX, fromY);
  }
  function area(rec, r, amount, knock, onHit) {
    const ctx = G.Combat?.contextFor?.(rec.pl);
    for (const e of inside(rec.x, rec.y, r)) {
      const [dmg, k] = heavy(amount, knock);
      ctx?.hit(e, rec.m, dmg, k);
      if (onHit && !e.dead) onHit(e);
    }
  }
  const kick = (rec, a) => { if (rec.pl === G.Game?.player) G.Camera?.kick?.(a); };
  function step(rec, dt) {
    rec.time += dt;
    // A whole number of 1/60 s steps can sum to just under a phase time: compare with a tiny tolerance so every phase lands on its frame.
    const t = rec.time + 1e-6;
    if (t >= TAUNT && t < PULL_END) {
      for (const e of rec.angry) {
        if (!alive(e)) continue;
        const dx = rec.x - e.x, dy = rec.y - e.y, d = Math.hypot(dx, dy) || 1;
        if (d > PULL_STOP) pull(e, dx / d * PULL * dt, dy / d * PULL * dt);
      }
    }
    if (!rec.crashed && t >= CRASH) { rec.crashed = true; kick(rec, 1); area(rec, PILE_R, rec.D * CRASH_K, 0); }
    const due = rec.crashed ? Math.min(BOUNCES, Math.floor((t - CRASH) / BOUNCE) + 1) : 0;
    while (rec.bounces < due && t < BOOM) { rec.bounces++; area(rec, PILE_R, rec.D * BOUNCE_K, 0); kick(rec, 0.5); }
    if (!rec.boomed && t >= BOOM) {
      rec.boomed = true; kick(rec, 1.5);
      area(rec, rec.R, rec.D, BOOM_KNOCK, e => {
        if (big(e)) return;
        const a = Math.atan2(e.y - rec.y, e.x - rec.x);
        e.kx = (e.kx || 0) + Math.cos(a) * LAUNCH; e.ky = (e.ky || 0) + Math.sin(a) * LAUNCH;
      });
    }
    if (t >= rec.end) rec.done = true;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    clock += dt;
    if (!on()) { clear(); return; }
    for (const rec of casts) if (!rec.pl.dead && !rec.pl.visualDisposed) step(rec, dt); else rec.done = true;
    casts = casts.filter(rec => !rec.done);
  }
  function clear(owner) {
    for (const rec of casts) if (!owner || rec.pl === owner) rec.done = true;
    casts = casts.filter(rec => !rec.done);
  }
  G.MegaGameplay?.register({ id: ID, flag: FLAG, cast, update, clear, aim, cooldown });
  return Object.freeze({ cast, update, clear, aim, cooldown, level, stats, target, attack, megaFactor, LEVELS, get active() { return casts; } });
})();
