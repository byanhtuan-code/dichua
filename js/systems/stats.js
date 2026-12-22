/* Player characteristics from six groups: lab (account upgrades), species (1.15 upgrades of the partner species),
 * items (run items), cards (level-up
 * stat cards), buffs (temporary run buffs) and partner (1.6 partner stars). Inside a group values add up; between groups they combine:
 * percentage stats multiply as (1 + a) * (1 + b) * ..., flat stats (crit, luck, dodge, armor, regen, hp,
 * projectiles, thorns, chances) add up. G.Stats.total() returns the resolved totals used by the player
 * and combat. */
G.Stats = (() => {
  // Percentage stats: each group contributes a fraction (0.25 = +25%); groups multiply.
  const MUL = ['dmg', 'atkSpd', 'spd', 'area', 'dur', 'critDmg', 'gold', 'xp', 'pickup', 'heal', 'hpPct'];
  // Reductions: each group contributes a fraction removed (0.08 = -8%); groups multiply (1 - a) * (1 - b).
  const LESS = ['cdr', 'reduce', 'ballCost', 'contactLess'];
  // Flat stats: plain sums across all groups.
  const ADD = ['crit', 'luck', 'dodge', 'armor', 'regen', 'hp', 'proj', 'thorns', 'lifesteal', 'status',
               'burn', 'poison', 'slow', 'stun', 'choices'];
  const GROUPS = ['lab', 'species', 'items', 'cards', 'buffs', 'partner'];
  const PROGRESS_GROUPS = [...GROUPS, 'potential', 'ev'];
  const DODGE_MAX = 0.6, REDUCE_MAX = 0.8, BALL_COST_MAX = 0.4, ARMOR_K = 45;

  /* Add stat values b into group a (mutates a). typeDmg is a nested map by type. */
  function add(a, b, times = 1) {
    for (const k in b) {
      if (k === 'typeDmg') { a.typeDmg = a.typeDmg || {}; for (const t in b.typeDmg) a.typeDmg[t] = (a.typeDmg[t] || 0) + b.typeDmg[t] * times; }
      else a[k] = (a[k] || 0) + b[k] * times;
    }
    return a;
  }

  /* Resolve totals from { lab, species, items, cards, buffs, partner }; a missing group adds nothing. */
  function total(mods) {
    const out = { typeDmg: {} };
    for (const k of MUL) out[k] = 1;
    for (const k of LESS) out[k] = 1;
    for (const k of ADD) out[k] = 0;
    for (const g of G.IvEv?.on() ? PROGRESS_GROUPS : GROUPS) {
      const m = mods && mods[g];
      if (!m) continue;
      for (const k of MUL) if (m[k]) out[k] *= 1 + m[k];
      for (const k of LESS) if (m[k]) out[k] *= 1 - Math.min(0.95, m[k]);
      for (const k of ADD) if (m[k]) out[k] += m[k];
      if (m.typeDmg) for (const t in m.typeDmg) out.typeDmg[t] = (out.typeDmg[t] || 1) * (1 + m.typeDmg[t]);
    }
    if (G.Mega?.coopStats) G.Mega.coopStats(out, mods);
    out.dodge = Math.min(DODGE_MAX, Math.max(0, out.dodge));
    out.ballCost = Math.max(1 - BALL_COST_MAX, out.ballCost);
    return out;
  }

  /* Damage taken multiplier after legacy reduction, grouped reductions and armor. */
  function armorK(armor) { return armor > 0 ? armor / (armor + ARMOR_K) : 0; }
  function taken(S, legacyReduce = 0) {
    const r = 1 - (1 - legacyReduce) * S.reduce * (1 - armorK(S.armor));
    return 1 - Math.min(REDUCE_MAX, Math.max(0, r));
  }

  const PROJ_KINDS = new Set(['projectile', 'orbit', 'chain', 'boomerang', 'nova']);
  /* Effective move for casting: damage by type, area, extra projectiles and duration. Cached per stats version. */
  function moveFor(pl, m) {
    m = G.MegaSignatures?.resolve(pl, m) || m;
    const S = pl.S;
    if (!S) return m;
    const key = pl.statsVer + ':' + m.lvl + ':' + (m.evolved ? 1 : 0);
    if (m._eff && m._effKey === key) return m._eff;
    const e = Object.assign({}, m);
    delete e._eff; delete e._effKey;
    if (S.typeDmg[m.type]) e.dmg = m.dmg * S.typeDmg[m.type];
    if (S.area !== 1) {
      if (m.radius) e.radius = m.radius * S.area;
      if (m.width) e.width = m.width * S.area;
      if (m.size) e.size = m.size * Math.sqrt(S.area);
    }
    if (S.proj && PROJ_KINDS.has(m.kind) && m.count != null) e.count = (m.count | 0) + Math.round(S.proj);
    if (S.dur !== 1 && m.dur) e.dur = m.dur * S.dur;
    m._eff = e; m._effKey = key;
    return e;
  }

  return { MUL, LESS, ADD, GROUPS, DODGE_MAX, REDUCE_MAX, BALL_COST_MAX, ARMOR_K, add, total, armorK, taken, moveFor };
})();
