/* Mega 254 Solar Blade gameplay (flag mega254V1, OFF by default). The caster vanishes and dashes from foe to foe: hop i lands at
 * 0.12 + 0.07 i s on the i-th nearest foe (280 px) for half the move damage, knock 10, and leaves an X at that foe's spot. 0.25 s after
 * the last hop every X bursts at once: each unique X hits every foe within the move radius for the full damage. A knock of 30 or more
 * counts as heavy: x1.4 damage at 0.75x knock (the burst: x1.4, knock 22.5). Effect ends 0.7 s after the burst.
 * Numbers per level are the owner-approved Mega move table (T084): damage, cooldown, hop count and burst radius, levels 1..8.
 * The table damage is the final in-game number: the Mega attack bonus in effect (permanent Mega x1.20, G.MEGA_PLAYER.attack; temporary
 * KO Mega x1.10, G.KO_MEGA.buff.attack) is taken out of the caster's attack, so a Lv8 Mega Sceptile (atk 1.28) hits 149 per hop and 417 per X. Other attack changes (run upgrades, Mega levels
 * above the base) still count.
 * The native start move's level is spread over these 8 levels (its first level = 1, its max level = 8).
 * Replaces the native cast while the flag is exactly true; js/entities/mega-254-scene.js draws the record. */
G.MegaSolarBlade254 = (() => {
  const ID = 'mega-signature-254', FLAG = 'mega254V1';
  const LEVELS = Object.freeze([
    { dmg: 112.7, cd: 2.38, n: 12, R: 55 }, { dmg: 141.1, cd: 2.38, n: 12, R: 55 }, { dmg: 141.1, cd: 2.38, n: 12, R: 63.25 },
    { dmg: 169.5, cd: 2.38, n: 12, R: 63.25 }, { dmg: 169.5, cd: 2.142, n: 12, R: 63.25 }, { dmg: 169.5, cd: 2.142, n: 13, R: 63.25 },
    { dmg: 197.9, cd: 2.142, n: 13, R: 63.25 }, { dmg: 232.6, cd: 2.142, n: 13, R: 63.25 }
  ].map(Object.freeze));
  const FIRST = 0.12, HOP = 0.07, RANGE = 280, GATE = 260, HOP_K = 0.5, HOP_KNOCK = 10, BOOM_DELAY = 0.25, BOOM_KNOCK = 30, END = 0.7;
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
  // The Mega attack bonus in effect: the temporary KO Mega adds its damage buff (G.KO_MEGA.buff.attack, x1.10) to the buff group,
  // every other Mega carries the base permanent bonus (G.MEGA_PLAYER.attack, x1.20). Mega levels above the base still count.
  function megaBonus(pl) {
    if (!pl?.playerMega) return 1;
    if (pl.playerMega.kind === 'ko') {
      const group = 1 + (pl.mods?.buffs?.dmg || 0), bonus = pl.buffSrc?.koMega?.dmg || 0;
      return group / Math.max(Number.EPSILON, group - bonus);
    }
    return G.MEGA_PLAYER?.attack > 0 ? G.MEGA_PLAYER.attack : 1;
  }
  // Caster attack without that bonus: the move table already is the Mega's final damage.
  const attack = pl => pl.atk / megaBonus(pl);
  const cooldown = (pl, m) => Math.max(0.05, stats(m).cd * (pl?.cdMul > 0 ? pl.cdMul : 1));
  // Heavy-hit rule: knock >= 30 deals x1.4 damage and keeps 0.75 of the knock.
  const heavy = (amount, knock) => knock >= HEAVY_KNOCK ? [amount * HEAVY_DMG, knock * HEAVY_KNOCK_K] : [amount, knock];
  // Cast gate: a live foe within 260 px plus its body radius; null = wait for one.
  function aim(pl, list) {
    let best = null, bd = Infinity;
    for (const e of list || []) { if (!alive(e)) continue; const d = Math.hypot(e.x - pl.x, e.y - pl.y); if (d <= GATE + Math.max(0, e.r || 0) && d < bd) { bd = d; best = e; } }
    return best ? { angle: Math.atan2(best.y - pl.y, best.x - pl.x), target: best, x: best.x, y: best.y } : null;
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
    // Fewer foes than hops: the remaining hops go back to the nearest one.
    while (near.length < s.n) near.push(near[0]);
    const rec = { pl, m, lv: level(m), D: s.dmg * attack(pl), R: s.R, n: s.n, time: 0, origin: { x: pl.x, y: pl.y }, boomed: false, done: false,
      hops: near.map((e, i) => ({ e, t: FIRST + HOP * i, x: e.x, y: e.y, landed: false })) };
    rec.boom = FIRST + HOP * (s.n - 1) + BOOM_DELAY; rec.end = rec.boom + END;
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, solar254: rec });
    return true;
  }
  function step(rec, dt) {
    rec.time += dt;
    for (const h of rec.hops) {
      if (h.landed || rec.time < h.t) continue;
      h.landed = true;
      if (!alive(h.e)) continue;
      h.x = h.e.x; h.y = h.e.y;
      strike(rec, h.e, rec.D * HOP_K, HOP_KNOCK);
    }
    if (!rec.boomed && rec.time >= rec.boom) {
      rec.boomed = true;
      const seen = new Set();
      rec.marks = rec.hops.filter(h => !seen.has(h.e) && seen.add(h.e)).map(h => ({ x: h.x, y: h.y }));
      for (const c of rec.marks) for (const e of enemies()) if (Math.hypot(e.x - c.x, e.y - c.y) <= rec.R + Math.max(0, e.r || 0)) strike(rec, e, rec.D, BOOM_KNOCK);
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
  return Object.freeze({ cast, update, clear, aim, cooldown, level, stats, attack, megaBonus, LEVELS, get active() { return casts; } });
})();
