/* Mega 491 Nightmare gameplay (flag mega491V1, OFF by default). The caster's shadow spills out as ink from the spot it was cast on
 * (the centre stays there): its radius grows as R * easeOutCubic(t / 0.9) and then holds. Until 1.45 s every foe whose centre comes
 * strictly inside the ink is grabbed once: 0.35 D (knock 0) and slowed by 0.6 for 1.6 s. 0.55 s after its grab a foe that is still
 * alive is dragged under: D (knock 0), then it is marked and takes x1.25 damage from every source for 3 s (a new mark restarts the 3 s).
 * The sink hit itself is dealt before the mark. The ink fades from 1.95 s and the effect ends at 2.55 s. No foe is moved.
 * Cast gate: a live foe within 200 px plus its body radius. The cast then needs a foe strictly inside the radius; with none the cast
 * does nothing (the cooldown is already spent by the gate).
 * Numbers per level are the owner-approved Mega move table (T084): damage, cooldown and radius, levels 1..8. The native start move's
 * level is spread over these 8 levels (its first level = 1, its max level = 8).
 * Replaces the native cast while the flag is exactly true; js/entities/mega-491-scene.js draws the record. */
G.MegaNightmare491 = (() => {
  const ID = 'mega-signature-491', FLAG = 'mega491V1';
  const LEVELS = Object.freeze([
    { dmg: 285.3, cd: 2.55, R: 150 }, { dmg: 357.8, cd: 2.55, R: 150 }, { dmg: 357.8, cd: 2.55, R: 172.5 },
    { dmg: 430.3, cd: 2.55, R: 172.5 }, { dmg: 430.3, cd: 2.295, R: 172.5 }, { dmg: 430.3, cd: 2.295, R: 198.375 },
    { dmg: 502.8, cd: 2.295, R: 198.375 }, { dmg: 588.9, cd: 2.295, R: 198.375 }
  ].map(Object.freeze));
  const SPREAD = 0.9, GRAB_UNTIL = 1.45, SINK = 0.55, TOUCH_K = 0.35, SLOW = 0.6, SLOW_S = 1.6, VUL = 0.25, VUL_S = 3, LIFE = 2.55, GATE = 200;
  let casts = [], clock = 0;
  // Dread marks: foe -> game time the mark ends. A marked foe's own hurt() is wrapped once (non-enumerable, so saves and clones never
  // see it) and scales every hit by 1 + 0.25 while the mark lasts and the flag is on.
  const marks = new WeakMap(), WRAP = Symbol('mega491Vul');
  const on = () => G.MEGA_FLAGS?.[FLAG] === true;
  const alive = e => !!e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const enemies = () => (G.EnemyMgr?.all?.() || []).filter(alive);
  const ease = u => 1 - Math.pow(1 - Math.max(0, Math.min(1, u)), 3);
  // Signature level 1..8 from the bound native move's level.
  function level(m) {
    const max = Math.max(1, m?.def?.maxLvl || m?.maxLvl || 1), lv = Math.min(max, Math.max(1, m?.lvl || 1));
    return max <= 1 ? 8 : 1 + Math.round((lv - 1) * 7 / (max - 1));
  }
  const stats = m => LEVELS[level(m) - 1];
  const cooldown = (pl, m) => Math.max(0.05, stats(m).cd * (pl?.cdMul > 0 ? pl.cdMul : 1));
  const radiusAt = (rec, t) => rec.R * ease(t / SPREAD);
  const marked = e => { const until = marks.get(e); return until !== undefined && until > clock; };
  // Cast gate: a live foe within 200 px plus its body radius; null = wait for one.
  function aim(pl, list) {
    let best = null, bd = Infinity;
    for (const e of list || []) { if (!alive(e)) continue; const d = Math.hypot(e.x - pl.x, e.y - pl.y); if (d <= GATE + Math.max(0, e.r || 0) && d < bd) { bd = d; best = e; } }
    return best ? { angle: Math.atan2(best.y - pl.y, best.x - pl.x), target: best, x: best.x, y: best.y } : null;
  }
  function mark(e) {
    marks.set(e, clock + VUL_S);
    if (e[WRAP] || typeof e.hurt !== 'function') return;
    const hurt = e.hurt;
    Object.defineProperty(e, 'hurt', { configurable: true, enumerable: false, writable: true, value: function (amount, ...rest) {
      return hurt.call(this, on() && marked(this) && Number.isFinite(amount) ? amount * (1 + VUL) : amount, ...rest);
    } });
    Object.defineProperty(e, WRAP, { value: true });
  }
  // The same slow fields as Enemy.applySlow (strongest factor, longest time) without its stats tally, so a Mega move never advances
  // save stats or item unlock progress.
  function slow(e) {
    e.slow = Math.max(Number.isFinite(e.slow) ? e.slow : 0, SLOW);
    e.slowT = Math.max(Number.isFinite(e.slowT) ? e.slowT : 0, SLOW_S);
  }
  const strike = (rec, e, amount) => G.Combat?.contextFor?.(rec.pl)?.hit(e, rec.m, amount, 0);
  function cast(pl, m, sig, ghost) {
    if (!on() || ghost || !pl || pl.dead || !Number.isFinite(pl.x) || !Number.isFinite(pl.y)) return false;
    const s = stats(m);
    // The cast needs a foe strictly inside the radius (centre distance, no body radius).
    if (!enemies().some(e => Math.hypot(e.x - pl.x, e.y - pl.y) < s.R)) return false;
    const rec = { pl, m, lv: level(m), D: s.dmg * pl.atk, R: s.R, time: 0, x: pl.x, y: pl.y, seed: (clock * 7.31) % 10, grabs: [], done: false, life: LIFE };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, nightmare491: rec });
    return true;
  }
  function step(rec, dt) {
    rec.time += dt;
    const t = rec.time;
    if (t < GRAB_UNTIL) {
      const r = radiusAt(rec, t);
      for (const e of enemies()) {
        if (rec.grabs.some(g => g.e === e) || Math.hypot(e.x - rec.x, e.y - rec.y) >= r) continue;
        rec.grabs.push({ e, t, x: e.x, y: e.y, sunk: false });
        strike(rec, e, rec.D * TOUCH_K);
        slow(e);
      }
    }
    for (const g of rec.grabs) {
      if (alive(g.e)) { g.x = g.e.x; g.y = g.e.y; }
      if (g.sunk || t - g.t < SINK) continue;
      g.sunk = true;
      if (!alive(g.e)) continue;
      strike(rec, g.e, rec.D);
      if (!g.e.dead) mark(g.e);
    }
    if (t >= rec.life) rec.done = true;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!on()) { clear(); return; }
    clock += dt;
    for (const rec of casts) if (!rec.pl.dead && !rec.pl.visualDisposed) step(rec, dt); else rec.done = true;
    casts = casts.filter(rec => !rec.done);
  }
  function clear(owner) {
    for (const rec of casts) if (!owner || rec.pl === owner) rec.done = true;
    casts = casts.filter(rec => !rec.done);
  }
  G.MegaGameplay?.register({ id: ID, flag: FLAG, cast, update, clear, aim, cooldown });
  return Object.freeze({ cast, update, clear, aim, cooldown, level, stats, radiusAt, marked, LEVELS, get clock() { return clock; }, get active() { return casts; } });
})();
