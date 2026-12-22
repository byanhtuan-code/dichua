G.IvEv = (() => {
  const C = { perPoint: 0.001, bossChance: 0.15, bossRegion: 0.05, riftChance: 0.5,
    lines: ['hp', 'dmg', 'spd', 'cdr', 'reduce', 'crit'], soft: 555,
    milestones: [[150, 0.04], [350, 0.08], [700, 0.13], [1200, 0.19], [2000, 0.25]],
    caps: { spd: 0.30, cdr: 0.30, reduce: 0.20, crit: 0.25 } };
  const on = () => G.IVEV_ENABLED === true;
  const int = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
  const roll = (rng = Math.random) => Math.floor(rng() * 301) + Math.floor(rng() * 301) - 300;
  const species = (save, dex) => {
    const value = save?.ivm?.[dex];
    return Number.isInteger(value) && value >= -300 && value <= 300 ? value : null;
  };
  const ivOf = (save, dex) => species(save, dex) ?? 0;
  function added(save, dex, newSpecies, from, rng) {
    if (!on() || (from !== 'gacha' && from !== 'limited-pick')) return null;
    const iv = roll(rng);
    (save.ivm ||= {})[dex] = Math.max(species(save, dex) ?? (newSpecies ? -300 : 0), iv);
    return iv;
  }

  function evs(save) {
    const out = {}, raw = (save && save.evs) || {};
    for (const l of C.lines) if (int(raw[l])) out[l] = int(raw[l]);
    return out;
  }
  const evTotal = save => Object.values(evs(save)).reduce((a, b) => a + b, 0);
  function seeded(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  function runEnd(save, player, region, key, baseline = null) {
    if (!on() || !key) return null;
    const rng = seeded(String(key));
    const index = Math.max(0, G.Regions?.ALL.findIndex(entry => entry.id === region) ?? 0);
    const chances = [...(player.bossKills || []).map(() => C.bossChance + C.bossRegion * index),
      ...(player.legendWins || []).map(() => C.riftChance)];
    const counters = evs(baseline === null ? save : { evs: baseline }), gained = [];
    for (const chance of chances) {
      const hit = rng() < chance, line = C.lines[Math.floor(rng() * C.lines.length)];
      if (!hit) continue;
      counters[line] = Math.min(Number.MAX_SAFE_INTEGER, int(counters[line]) + 1);
      if (counters[line] <= int(save.evs?.[line])) continue;
      (save.evs ||= {})[line] = counters[line];
      gained.push(line);
    }
    return gained.length ? { gems: gained.length, lines: gained } : null;
  }

  function groups(save, dex) {
    if (!on() || !save) return {};
    const iv = ivOf(save, dex), out = {}, e = evs(save);
    if (iv) out.potential = { dmg: iv * C.perPoint, hpPct: iv * C.perPoint };
    const n = l => e[l] || 0;
    const soft = x => x <= C.soft ? x : C.soft * Math.sqrt(x / C.soft);
    const capped = (x, cap) => cap * Math.min(1, x * 595 / (C.soft * (x + 40)));
    const total = Object.values(e).reduce((a, b) => a + b, 0);
    const ms = C.milestones.reduce((a, [at, b]) => total >= at ? b : a, 0);
    if (total) out.ev = { hpPct: 0.01 * soft(n('hp')) * (1 + ms), dmg: 0.006 * soft(n('dmg')) * (1 + ms),
      spd: capped(n('spd'), C.caps.spd), cdr: capped(n('cdr'), C.caps.cdr), reduce: capped(n('reduce'), C.caps.reduce), crit: capped(n('crit'), C.caps.crit) };
    return out;
  }

  function merge(save, older) {
    if (!save || !older) return save;
    for (const dex of new Set([...Object.keys(save.ivm || {}), ...Object.keys(older.ivm || {})])) {
      if (!Object.hasOwn(G.DEX_BY, dex)) continue;
      const first = species(save, dex), second = species(older, dex);
      if (first === null && second === null) continue;
      (save.ivm ||= {})[dex] = Math.max(first ?? (save.owned?.[dex] || save.shiny?.[dex] ? 0 : -300),
        second ?? (older.owned?.[dex] || older.shiny?.[dex] ? 0 : -300));
    }
    for (const line of C.lines) {
      const value = Math.max(int(save.evs?.[line]), int(older.evs?.[line]));
      if (value) (save.evs ||= {})[line] = value;
    }
    return save;
  }

  return { on, roll, ivOf, added, evs, evTotal, runEnd, groups, merge, seeded };
})();
