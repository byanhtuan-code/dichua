/* Mega 701 Flying Press gameplay (flag mega701V1, OFF by default). Mega Hawlucha spins with its cape into a tornado that starts at
 * the caster and travels in a straight line for 2.2 s toward the biggest foe group: end point = caster + min(260, distance to the
 * target + 40) along the aim, with a 10 px sway (10 sin 6t) on y. While it travels, every live foe within 110 px of the tornado
 * (centre distance) and more than 6 px from it is dragged toward it at 300 px/s through the shared pull budget (70 px/s per foe, up
 * to 0.3 s banked = 21 px, x0.15 for bosses, never judges), and every 0.22 s (first tick on the first frame) the tornado hits every foe
 * within 77 px plus its body radius for D x 0.22, knock 0. At 2.2 s it leaps at the end point (70 px high arc) and at 2.5 s lands:
 * D x 2.2 to every foe within R x 1.3 plus its body radius with knock 60 (heavy: x1.4 damage at 0.75x knock = 45), then each foe hit
 * is pushed 90 px/s away from the landing point (not bosses, legends, judges or unstoppable foes). The caster's own sprite is hidden
 * until 2.55 s (the scene draws it inside the tornado); the caster itself never moves. The effect ends at 3.1 s.
 * Hits are Flying, the move's own type (the form's damage types stay Fighting/Flying). No status effect, no save or stats write.
 * The table damage is the final in-game number: the Mega attack bonus in effect for the caster is taken out of its attack
 * (permanent or Mega mode: G.MEGA_PLAYER.attack, x1.20; temporary KO Mega: its koMega buff, x1.10 by default), so a Lv8 Mega Hawlucha
 * (atk 1.21) hits 91 per tick and 1269 with the landing in every mode. Other attack changes still count.
 * Target: the densest foe (most foes within 60 px of it) among the foes within 260 px of the caster (every n-th one when there are
 * more than 30), else the nearest foe closer than 260 px. Numbers per level are the owner-approved Mega move table (T084): damage,
 * cooldown and radius, levels 1..8. The native start move's level is spread over these 8 levels (its first level = 1, its max = 8).
 * Cast gate: a live foe within 220 px plus its body radius.
 * Replaces the native cast while the flag is exactly true; js/entities/mega-701-scene.js draws the record. */
G.MegaFlyingPress701 = (() => {
  const ID = 'mega-signature-701', FLAG = 'mega701V1', TYPE = 'flying';
  const LEVELS = Object.freeze([
    { dmg: 165.2, cd: 2.55, R: 50 }, { dmg: 207.2, cd: 2.55, R: 50 }, { dmg: 207.2, cd: 2.55, R: 57.5 }, { dmg: 249.2, cd: 2.55, R: 57.5 },
    { dmg: 249.2, cd: 2.295, R: 57.5 }, { dmg: 249.2, cd: 2.295, R: 66.125 }, { dmg: 291.2, cd: 2.295, R: 66.125 }, { dmg: 340.6, cd: 2.295, R: 66.125 }
  ].map(Object.freeze));
  const SPIN = 2.2, TICK = 0.22, TICK_K = 0.22, TICK_R = 77, PULL_R = 110, PULL = 300, PULL_STOP = 6, SWAY = 10, SWAY_W = 6;
  const LEAP = 0.3, LEAP_H = 70, SLAM_K = 2.2, SLAM_R = 1.3, SLAM_KNOCK = 60, PUSH = 90, HIDE = 2.55, END = 3.1;
  const RANGE = 260, CROWD_R = 60, TRAVEL = 260, OVERSHOOT = 40, GATE = 220;
  const PULL_RATE = 70, PULL_BANK = 0.3, PULL_BOSS = 0.15;
  const HEAVY_KNOCK = 30, HEAVY_DMG = 1.4, HEAVY_KNOCK_K = 0.75;
  let casts = [], clock = 0;
  const budgets = new WeakMap();
  const on = () => G.MEGA_FLAGS?.[FLAG] === true;
  const alive = e => !!e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const enemies = () => (G.EnemyMgr?.all?.() || []).filter(alive);
  const big = e => !!(e.boss || e.legend || e.judge || e.unstop || e.unstoppable);
  const clamp01 = v => Math.max(0, Math.min(1, v));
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
  // Cast gate: a live foe within 220 px plus its body radius; null = wait for one.
  function aim(pl, list) {
    let best = null, bd = Infinity;
    for (const e of list || []) { if (!alive(e)) continue; const d = Math.hypot(e.x - pl.x, e.y - pl.y); if (d <= GATE + Math.max(0, e.r || 0) && d < bd) { bd = d; best = e; } }
    return best ? { angle: Math.atan2(best.y - pl.y, best.x - pl.x), target: best, x: best.x, y: best.y } : null;
  }
  // The densest foe: among the foes within 260 px plus body radius (every n-th one when there are more than 30), the one with the
  // most foes within 60 px plus body radius of it; the first one wins a tie. Else the nearest foe strictly closer than 260 px.
  function target(pl) {
    const list = enemies(), near = (x, y, r) => list.filter(e => Math.hypot(e.x - x, e.y - y) <= r + Math.max(0, e.r || 0));
    const pool = near(pl.x, pl.y, RANGE), stride = Math.max(1, Math.floor(pool.length / 30));
    let best = null, most = -1;
    for (let i = 0; i < pool.length; i += stride) { const n = near(pool[i].x, pool[i].y, CROWD_R).length; if (n > most) { most = n; best = pool[i]; } }
    if (best) return best;
    let bd = RANGE * RANGE;
    for (const e of list) { const d = (e.x - pl.x) ** 2 + (e.y - pl.y) ** 2; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  // Tornado centre on the floor at effect time t (the end point from the leap on).
  function at(rec, t) {
    if (t >= SPIN) return { x: rec.ex, y: rec.ey };
    const k = clamp01(t / SPIN);
    return { x: rec.sx + (rec.ex - rec.sx) * k, y: rec.sy + (rec.ey - rec.sy) * k + SWAY * Math.sin(SWAY_W * t) };
  }
  // Leap height above the end point: 70 sin(k pi)(1 - 0.4 k) over 0.3 s.
  const height = t => { const k = clamp01((t - SPIN) / LEAP); return t < SPIN || t >= SPIN + LEAP ? 0 : LEAP_H * Math.sin(k * Math.PI) * (1 - 0.4 * k); };
  function cast(pl, m, sig, ghost) {
    if (!on() || ghost || !pl || pl.dead || !Number.isFinite(pl.x) || !Number.isFinite(pl.y)) return false;
    const s = stats(m), tg = target(pl);
    // No target: the cast does nothing and the cooldown is spent, as in the move table.
    if (!tg) return false;
    const a = Math.atan2(tg.y - pl.y, tg.x - pl.x), L = Math.min(TRAVEL, Math.hypot(tg.x - pl.x, tg.y - pl.y) + OVERSHOOT);
    // Hits carry the move's own Flying type; the bound copy keeps every other field (signature id for the run stats).
    const rec = { pl, m, hm: { ...m, type: TYPE }, lv: level(m), D: s.dmg * attack(pl), R: s.R, slamR: s.R * SLAM_R, time: 0, acc: 0,
      sx: pl.x, sy: pl.y, ex: pl.x + L * Math.cos(a), ey: pl.y + L * Math.sin(a), x: pl.x, y: pl.y, ticks: 0, gusts: [], slammed: false,
      hide: HIDE, end: END, done: false };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, press701: rec });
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
  // Foes within r plus their body radius of (x, y), hit through the shared combat path.
  function area(rec, x, y, r, amount, knock, onHit) {
    const ctx = G.Combat?.contextFor?.(rec.pl);
    for (const e of enemies().filter(e => Math.hypot(e.x - x, e.y - y) <= r + Math.max(0, e.r || 0))) {
      const [dmg, k] = heavy(amount, knock);
      ctx?.hit(e, rec.hm, dmg, k);
      if (onHit) onHit(e);
    }
  }
  const kick = (rec, a) => { if (rec.pl === G.Game?.player) G.Camera?.kick?.(a); };
  function step(rec, dt) {
    rec.time += dt;
    // A whole number of 1/60 s steps can sum to just under a phase time: compare with a tiny tolerance so every phase lands on its frame.
    const t = rec.time + 1e-6, p = at(rec, rec.time);
    rec.x = p.x; rec.y = p.y; rec.h = height(rec.time);
    if (t < SPIN) {
      for (const e of enemies()) {
        const dx = rec.x - e.x, dy = rec.y - e.y, d = Math.hypot(dx, dy);
        if (d < PULL_R && d > PULL_STOP) pull(e, dx / d * PULL * dt, dy / d * PULL * dt);
      }
      rec.acc -= dt;
      if (rec.acc <= 1e-9) {
        rec.acc += TICK; rec.ticks++;
        area(rec, rec.x, rec.y, TICK_R, rec.D * TICK_K, 0, e => rec.gusts.push({ x: e.x, y: e.y, t: rec.time }));
      }
    }
    if (!rec.slammed && t >= SPIN + LEAP) {
      rec.slammed = true; rec.slamAt = rec.time; kick(rec, 1.4);
      area(rec, rec.ex, rec.ey, rec.slamR, rec.D * SLAM_K, SLAM_KNOCK, e => {
        if (e.dead || big(e)) return;
        const a = Math.atan2(e.y - rec.ey, e.x - rec.ex);
        e.kx = (e.kx || 0) + Math.cos(a) * PUSH; e.ky = (e.ky || 0) + Math.sin(a) * PUSH;
      });
    }
    rec.gusts = rec.gusts.filter(g => rec.time - g.t < 0.3);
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
  return Object.freeze({ cast, update, clear, aim, cooldown, level, stats, target, attack, megaFactor, at, height, LEVELS, SPIN, LEAP, HIDE, END,
    get clock() { return clock; }, get active() { return casts; } });
})();
