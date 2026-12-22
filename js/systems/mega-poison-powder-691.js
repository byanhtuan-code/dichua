/* Mega 691 Poison Powder gameplay (flag mega691V1, OFF by default). Purple clouds gather over the caster and acid rain falls on the
 * circle of radius R around it; the circle follows the caster. The cloud builds for 0.55 s, then the rain hits 4 times, at 0.55, 1.00,
 * 1.45 and 1.90 s (0.55 + i * 1.8 / 4): each hit deals D (knock 0) to every foe whose centre is strictly inside R at that moment,
 * then poisons it and marks it vulnerable. Poison: 0.12 D damage per second for 3 s, dealt as 0.06 D every 0.5 s from the first
 * poisoning; a new dose keeps the stronger rate and restarts the 3 s. Vulnerable: the foe takes x1.2 damage from every source
 * (poison ticks included) for 3 s; a new mark restarts the 3 s. The rain stops at 2.55 s and the effect ends at 2.95 s.
 * Cast gate: a live foe within 200 px plus its body radius. The cast then needs a foe strictly inside the radius; with none the cast
 * does nothing (the cooldown is already spent by the gate).
 * Poison and the mark are this module's own records (no game poison stacks, no slow, no save or unlock counters are touched).
 * Numbers per level are the owner-approved Mega move table (T084): damage, cooldown and radius, levels 1..8. The native start move's
 * level is spread over these 8 levels (its first level = 1, its max level = 8).
 * Replaces the native cast while the flag is exactly true; js/entities/mega-691-scene.js draws the record. */
G.MegaPoisonPowder691 = (() => {
  const ID = 'mega-signature-691', FLAG = 'mega691V1';
  const LEVELS = Object.freeze([
    { dmg: 87, cd: 2.55, R: 120 }, { dmg: 109.1, cd: 2.55, R: 120 }, { dmg: 109.1, cd: 2.55, R: 138 },
    { dmg: 131.2, cd: 2.55, R: 138 }, { dmg: 131.2, cd: 2.295, R: 138 }, { dmg: 131.2, cd: 2.295, R: 158.7 },
    { dmg: 153.3, cd: 2.295, R: 158.7 }, { dmg: 178.5, cd: 2.295, R: 158.7 }
  ].map(Object.freeze));
  const BUILD = 0.55, SPAN = 1.8, HITS = 4, RAIN_END = 2.55, LIFE = 2.95, GATE = 200;
  const PSN_K = 0.12, PSN_S = 3, TICK = 0.5, VUL = 0.2, VUL_MAX = 0.6, VUL_S = 3, PSN_COL = '#d47cf0';
  let casts = [], clock = 0;
  // Foe -> { until, dps, next } (poison) and foe -> { until, k } (vulnerable mark), both on this module's game clock.
  const poison = new Map(), marks = new WeakMap(), WRAP = Symbol('mega691Vul');
  const on = () => G.MEGA_FLAGS?.[FLAG] === true;
  const alive = e => !!e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const enemies = () => (G.EnemyMgr?.all?.() || []).filter(alive);
  // Signature level 1..8 from the bound native move's level.
  function level(m) {
    const max = Math.max(1, m?.def?.maxLvl || m?.maxLvl || 1), lv = Math.min(max, Math.max(1, m?.lvl || 1));
    return max <= 1 ? 8 : 1 + Math.round((lv - 1) * 7 / (max - 1));
  }
  const stats = m => LEVELS[level(m) - 1];
  // The table is the Mega's final damage: the Mega attack bonus in effect is taken out of the caster's attack. Permanent (and Mega
  // mode, co-op) Megas carry G.MEGA_PLAYER.attack (x1.20); the temporary KO Mega carries its own buff share of the buffs group (x1.10
  // today), the same factor MegaPassives reads. Other attack changes (run upgrades, Mega levels above the base) still count.
  function megaBonus(pl) {
    const pm = pl?.playerMega;
    if (!pm) return 1;
    if (pm.kind === 'ko') {
      const group = 1 + (pl.mods?.buffs?.dmg || 0), own = pl.buffSrc?.koMega?.dmg || 0;
      return group - own > 0 ? group / (group - own) : 1;
    }
    return G.MEGA_PLAYER?.attack > 0 ? G.MEGA_PLAYER.attack : 1;
  }
  const attack = pl => pl.atk / megaBonus(pl);
  const cooldown = (pl, m) => Math.max(0.05, stats(m).cd * (pl?.cdMul > 0 ? pl.cdMul : 1));
  const hitTime = i => BUILD + i * SPAN / HITS;
  // Damage taken factor of a marked foe: 1 + min(0.6, k) while the mark lasts, else 1.
  const vulK = e => { const m = marks.get(e); return m && m.until > clock ? 1 + Math.min(VUL_MAX, m.k) : 1; };
  const poisoned = e => { const p = poison.get(e); return !!p && p.until > clock; };
  // Cast gate: a live foe within 200 px plus its body radius; null = wait for one.
  function aim(pl, list) {
    let best = null, bd = Infinity;
    for (const e of list || []) { if (!alive(e)) continue; const d = Math.hypot(e.x - pl.x, e.y - pl.y); if (d <= GATE + Math.max(0, e.r || 0) && d < bd) { bd = d; best = e; } }
    return best ? { angle: Math.atan2(best.y - pl.y, best.x - pl.x), target: best, x: best.x, y: best.y } : null;
  }
  // The mark wraps the foe's own hurt() once (non-enumerable, so saves and clones never see it): every hit is scaled while it lasts.
  function mark(e) {
    const m = marks.get(e);
    marks.set(e, { until: clock + VUL_S, k: Math.max(VUL, m && m.until > clock ? m.k : 0) });
    if (e[WRAP] || typeof e.hurt !== 'function') return;
    const hurt = e.hurt;
    Object.defineProperty(e, 'hurt', { configurable: true, enumerable: false, writable: true, value: function (amount, ...rest) {
      return hurt.call(this, on() && Number.isFinite(amount) ? amount * vulK(this) : amount, ...rest);
    } });
    Object.defineProperty(e, WRAP, { value: true });
  }
  function dose(e, dps) {
    const p = poison.get(e);
    if (p && p.until > clock) { p.dps = Math.max(p.dps, dps); p.until = clock + PSN_S; }
    else poison.set(e, { dps, until: clock + PSN_S, next: clock + TICK });
  }
  // The rain hits with the bound move minus the native Sludge's own status fields: its poison is this module's, not game stacks.
  const strike = (rec, e, amount) => G.Combat?.contextFor?.(rec.pl)?.hit(e, rec.hm, amount, 0);
  function cast(pl, m, sig, ghost) {
    if (!on() || ghost || !pl || pl.dead || !Number.isFinite(pl.x) || !Number.isFinite(pl.y)) return false;
    const s = stats(m);
    // The cast needs a foe strictly inside the radius (centre distance, no body radius).
    if (!enemies().some(e => Math.hypot(e.x - pl.x, e.y - pl.y) < s.R)) return false;
    const rec = { pl, m, hm: { ...m, poison: 0, burn: 0, slow: 0 }, lv: level(m), D: s.dmg * attack(pl), R: s.R, time: 0, x: pl.x, y: pl.y, hits: 0, hitAt: [], seed: (clock * 7.31) % 10, done: false, life: LIFE, rainEnd: RAIN_END, build: BUILD };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, powder691: rec });
    return true;
  }
  function step(rec, dt) {
    rec.time += dt;
    rec.x = rec.pl.x; rec.y = rec.pl.y;
    // At most one hit per step, like the rain's own beat.
    if (rec.hits < HITS && rec.time >= hitTime(rec.hits)) {
      rec.hitAt.push(rec.time); rec.hits++;
      for (const e of enemies()) {
        if ((e.x - rec.x) ** 2 + (e.y - rec.y) ** 2 >= rec.R * rec.R) continue;
        strike(rec, e, rec.D);
        if (e.dead) continue;
        dose(e, PSN_K * rec.D);
        mark(e);
      }
    }
    if (rec.time >= rec.life) rec.done = true;
  }
  function tickPoison() {
    for (const [e, p] of poison) {
      if (!alive(e) || p.until <= clock) { poison.delete(e); continue; }
      while (p.next <= clock && p.next <= p.until && alive(e)) { p.next += TICK; e.hurt(TICK * p.dps, PSN_COL); }
    }
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (!on()) { clear(); poison.clear(); return; }
    clock += dt;
    for (const rec of casts) if (!rec.pl.dead && !rec.pl.visualDisposed) step(rec, dt); else rec.done = true;
    casts = casts.filter(rec => !rec.done);
    tickPoison();
  }
  function clear(owner) {
    for (const rec of casts) if (!owner || rec.pl === owner) rec.done = true;
    casts = casts.filter(rec => !rec.done);
  }
  G.MegaGameplay?.register({ id: ID, flag: FLAG, cast, update, clear, aim, cooldown });
  return Object.freeze({ cast, update, clear, aim, cooldown, level, stats, hitTime, vulK, poisoned, megaBonus, LEVELS,
    get poisonedFoes() { return [...poison.keys()].filter(poisoned); }, get clock() { return clock; }, get active() { return casts; } });
})();
