/* Species upgrades (1.15): permanent stat levels for one species, bought with stardust on the Upgrades screen and
 * stored in save.speciesUpg[dex]. Everyone starts at zero: the 1.0 levels in save.pupg stay in the save unapplied. They stack with the account Lab as the separate `species` group of systems/stats.js.
 * The ten stat upgrades keep the 1.0 maximums, prices and per-level effects; only the currency is stardust.
 * Account upgrades (moves, reroll, ban and the 1.1 additions) stay in the Lab. Names and icons are the Lab's. */
G.SpeciesUpgrades = (() => {
  const LIST = [
    { id: 'hp',     max: 10, base: 60,  grow: 1.35 },
    { id: 'atk',    max: 10, base: 80,  grow: 1.38 },
    { id: 'spd',    max: 8,  base: 70,  grow: 1.4 },
    { id: 'cd',     max: 8,  base: 90,  grow: 1.42 },
    { id: 'def',    max: 8,  base: 80,  grow: 1.4 },
    { id: 'regen',  max: 5,  base: 120, grow: 1.5 },
    { id: 'magnet', max: 6,  base: 50,  grow: 1.4 },
    { id: 'xp',     max: 8,  base: 100, grow: 1.42 },
    { id: 'coins',  max: 8,  base: 120, grow: 1.45 },
    { id: 'crit',   max: 10, base: 90,  grow: 1.4 }
  ];
  const BY = {};
  for (const u of LIST) {
    BY[u.id] = u;
    Object.defineProperties(u, {
      name: { get: () => G.Upgrades.BY[u.id].name },
      icon: { get: () => G.Upgrades.BY[u.id].icon },
      unit: { get: () => G.Upgrades.BY[u.id].unit }
    });
  }

  /* Stardust price of the next level after lvl: the 1.0 formula base * grow^lvl, rounded to tens. */
  function cost(id, lvl) {
    const u = BY[id];
    return Math.round(u.base * Math.pow(u.grow, lvl) / 10) * 10;
  }

  /* Total price of levels 0..lvl-1. */
  function spent(id, lvl) { let t = 0; for (let i = 0; i < lvl; i++) t += cost(id, i); return t; }

  /* Level of id in a species level map, clamped to [0, max] even for an edited save. */
  function level(levels, id) { return Math.max(0, Math.min(BY[id].max, Math.floor(+(levels && levels[id]) || 0))); }

  /* Convert levels into the species stats group; same per-level effects as the Lab's stat upgrades. */
  function perks(levels = {}) {
    const L = id => level(levels, id);
    return {
      species: {
        hp: L('hp') * 8,
        dmg: L('atk') * 0.04,
        spd: L('spd') * 0.03,
        cdr: L('cd') * 0.03,
        reduce: L('def') * 0.02,
        regen: L('regen') * 0.2,
        pickup: L('magnet') * 0.12,
        xp: L('xp') * 0.05,
        gold: L('coins') * 0.08,
        crit: L('crit') * 0.03
      }
    };
  }

  return { LIST, BY, cost, spent, level, perks };
})();
