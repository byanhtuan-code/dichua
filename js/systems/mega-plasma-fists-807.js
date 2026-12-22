/* Mega 807 Plasma Fists gameplay (flag mega807V1, OFF by default). The caster turns into lightning and zigzags from foe to foe with an
 * electric punch on each: the path starts at the caster and each next stop is the nearest live foe (under 300 px of the current stop) not
 * yet on the path; with none left the path stays on the previous foe. Punch i lands at 0.1 + 0.055 i s for the full move damage, knock
 * 30, and stuns 0.2 s. 0.25 s after the last punch the whole trail explodes: every stop (one per 20 px cell) hits every foe within the move
 * radius for 0.8 of the move damage, knock 30. A knock of 30 or more counts as heavy: x1.4 damage at 0.75x knock (punch and burst: x1.4,
 * knock 22.5). The effect ends 0.7 s after the burst.
 * Numbers per level are the owner-approved Mega move table (T084): damage, cooldown, punch count and burst radius, levels 1..8. The
 * damage is the final in-game number: the standard Mega attack bonus is divided back out (unit).
 * The native start move's level is spread over these 8 levels (its first level = 1, its max level = 8).
 * Replaces the native cast while the flag is exactly true; js/entities/mega-807-scene.js draws the record. */
G.MegaPlasmaFists807 = (() => {
  const ID = 'mega-signature-807', FLAG = 'mega807V1';
  const LEVELS = Object.freeze([
    { dmg: 45.075, cd: 2.38, n: 16, R: 60 }, { dmg: 56.1, cd: 2.38, n: 16, R: 60 }, { dmg: 56.1, cd: 2.38, n: 16, R: 69 },
    { dmg: 67.125, cd: 2.38, n: 16, R: 69 }, { dmg: 67.125, cd: 2.142, n: 16, R: 69 }, { dmg: 67.125, cd: 2.142, n: 17, R: 69 },
    { dmg: 78.15, cd: 2.142, n: 17, R: 69 }, { dmg: 91.575, cd: 2.142, n: 17, R: 69 }
  ].map(Object.freeze));
  const FIRST = 0.1, HOP = 0.055, RANGE = 300, GATE = 260, PUNCH_KNOCK = 30, STUN = 0.2, BOOM_DELAY = 0.25, BOOM_K = 0.8, BOOM_KNOCK = 30,
    CELL = 20, END = 0.7;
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
  // The table is the final in-game number: the Mega attack bonus actually in effect for the caster is divided back out, so the
  // permanent and the temporary (KO) Mega land the same numbers. Permanent Mega (and Mega mode, co-op): G.MEGA_PLAYER.attack, multiplied
  // into atkMul when it activates. KO Mega: its dmg share rides the additive buffs group, so its factor is group / (group - share), the
  // same rule as js/systems/mega-passives-hooks.js attackScale. Mega levels, run upgrades and other buffs still count.
  function megaK(pl) {
    const kind = pl?.playerMega ? pl.playerMega.kind : null;
    if (kind === null) return 1;
    if (kind === 'ko') {
      const group = 1 + (pl.mods?.buffs?.dmg || 0), share = pl.buffSrc?.koMega?.dmg || 0;
      return share > 0 && group - share > 0 ? group / (group - share) : 1;
    }
    return G.MEGA_PLAYER?.attack > 0 ? G.MEGA_PLAYER.attack : 1;
  }
  const unit = (pl, m) => stats(m).dmg * pl.atk / megaK(pl);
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
  // Nearest foe strictly under 300 px of (x, y), skipping the ones in `used`.
  function nearest(list, x, y, used) {
    let best = null, bd = RANGE * RANGE;
    for (const e of list) { if (used?.has(e)) continue; const d = (e.x - x) ** 2 + (e.y - y) ** 2; if (d < bd) { bd = d; best = e; } }
    return best;
  }
  function cast(pl, m, sig, ghost) {
    if (!on() || ghost || !pl || pl.dead || !Number.isFinite(pl.x) || !Number.isFinite(pl.y)) return false;
    const s = stats(m), list = enemies(), first = nearest(list, pl.x, pl.y);
    if (!first) return false;
    const used = new Set(), hops = [];
    let x = pl.x, y = pl.y, prev = first;
    for (let i = 0; i < s.n; i++) {
      const e = nearest(list, x, y, used) || prev;
      used.add(e); prev = e; x = e.x; y = e.y;
      hops.push({ e, t: FIRST + HOP * i, x, y, landed: false });
    }
    const rec = { pl, m, lv: level(m), D: unit(pl, m), R: s.R, n: s.n, time: 0, origin: { x: pl.x, y: pl.y }, hops, boomed: false, done: false };
    rec.boom = FIRST + HOP * (s.n - 1) + BOOM_DELAY; rec.end = rec.boom + END;
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, plasma807: rec });
    return true;
  }
  function step(rec, dt) {
    rec.time += dt;
    for (const h of rec.hops) {
      if (h.landed || rec.time < h.t) continue;
      h.landed = true;
      if (!alive(h.e)) continue;
      h.x = h.e.x; h.y = h.e.y;
      strike(rec, h.e, rec.D, PUNCH_KNOCK);
      if (!h.e.dead) h.e.applyStun?.(STUN);
    }
    if (!rec.boomed && rec.time >= rec.boom) {
      rec.boomed = true;
      const cells = new Set();
      rec.spots = rec.hops.filter(h => { const c = Math.round(h.x / CELL) + ',' + Math.round(h.y / CELL); return !cells.has(c) && cells.add(c); }).map(h => ({ x: h.x, y: h.y }));
      for (const c of rec.spots) for (const e of enemies()) if (Math.hypot(e.x - c.x, e.y - c.y) <= rec.R + Math.max(0, e.r || 0)) strike(rec, e, rec.D * BOOM_K, BOOM_KNOCK);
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
  return Object.freeze({ cast, update, clear, aim, cooldown, level, stats, unit, LEVELS, get active() { return casts; } });
})();
