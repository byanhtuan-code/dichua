/* Lab upgrades (1.1): permanent, account-wide, bought with stardust between runs (save.lab). The first 13 keep
 * the ids and maximums of 1.0 and its prices, except Repertoire (raised after the owner's playtest; the 1.0 price
 * is in PRICE_10); perks() returns the lab group for systems/stats.js plus run allowances. */
G.Upgrades = (() => {
  const LIST = [
    { id: 'hp',     icon: 'heart', name: G.L('text.ef2e3da5a9'),      unit: G.L('text.7e2fcfe509'),            max: 10, base: 60,  grow: 1.35 },
    { id: 'atk',    icon: 'fist', name: G.L('text.4ab4a49638'),         unit: G.L('text.dfa0629ef3'),           max: 10, base: 80,  grow: 1.38 },
    { id: 'spd',    icon: 'boot', name: G.L('text.d99004fc40'),        unit: G.L('text.53747fb88b'),      max: 8,  base: 70,  grow: 1.4 },
    { id: 'cd',     icon: 'clock', name: G.L('text.f039761754'),       unit: G.L('text.0be100e8ca'),        max: 8,  base: 90,  grow: 1.42 },
    { id: 'def',    icon: 'shield', name: G.L('text.3b757df763'),         unit: G.L('text.67a7295531'),        max: 8,  base: 80,  grow: 1.4 },
    { id: 'regen',  icon: 'sprout', name: G.L('text.772f39cdc8'),       unit: G.L('text.9f13d16726'),        max: 5,  base: 120, grow: 1.5 },
    { id: 'magnet', icon: 'magnet', name: G.L('text.0ef25ed531'),           unit: G.L('text.0bee89a801'),      max: 6,  base: 50,  grow: 1.4 },
    { id: 'xp',     icon: 'book', name: G.L('text.d7158d1ecf'),      unit: G.L('text.e2a8a80be7'),    max: 8,  base: 100, grow: 1.42 },
    { id: 'coins',  icon: 'coin', name: G.L('text.ee6b121d47'),        unit: G.L('lab.goldUnit'),    max: 8,  base: 120, grow: 1.45 },
    { id: 'moves',  icon: 'cards', name: G.L('text.83a4e8efdf'),     unit: G.L('text.50c3a2ab56'), max: 1, base: 3000, grow: 1 },
    { id: 'crit',   icon: 'star', name: G.L('text.3f86719031'),  unit: G.L('lab.critUnit'), max: 10, base: 90, grow: 1.4 },
    { id: 'reroll', icon: 'up', name: G.L('text.6835ec26f4'), unit: G.L('text.dc4d7cfdba'), max: 5, base: 150, grow: 1.6 },
    { id: 'ban',    icon: 'ban', name: G.L('text.aebf26bacd'),           unit: G.L('text.0cda79e45f'), max: 3, base: 300, grow: 1.9 },
    // Added in 1.1.
    { id: 'luck',    icon: 'shiny', name: G.L('lab.luck'),    unit: G.L('lab.luckUnit'),    max: 6, base: 140,  grow: 1.45 },
    { id: 'skip',    icon: 'flag',  name: G.L('lab.skip'),    unit: G.L('lab.skipUnit'),    max: 5, base: 80,   grow: 1.5 },
    { id: 'choice4', icon: 'cards', name: G.L('lab.choice4'), unit: G.L('lab.choice4Unit'), max: 1, base: 3000, grow: 1 },
    { id: 'revive',  icon: 'berry', name: G.L('lab.revive'),  unit: G.L('lab.reviveUnit'),  max: 1, base: 5000, grow: 1 },
    { id: 'archive', icon: 'ball',  name: G.L('lab.archive'), unit: G.L('lab.archiveUnit'), max: 2, base: 800,  grow: 1.6 }
  ];
  const BY = {};
  for (const u of LIST) BY[u.id] = u;

  /* Base prices that changed after 1.0. The one-time 1.1 migration of per-species levels (Eco.migrate) counts the
     dust a 1.0 save really paid, so its refund does not grow with a later price. */
  const PRICE_10 = { moves: 1500 };

  function cost(id, lvl, v10 = false) {
    const u = BY[id], base = v10 && PRICE_10[id] != null ? PRICE_10[id] : u.base;
    return Math.round(base * Math.pow(u.grow, lvl) / 10) * 10;
  }

  /* Total price of levels 0..lvl-1; v10 counts them at the 1.0 prices. */
  function spent(id, lvl, v10 = false) { let t = 0; for (let i = 0; i < lvl; i++) t += cost(id, i, v10); return t; }

  /* Convert purchased levels into the lab group and run allowances. Same per-level effects as 1.0. */
  function perks(levels = {}) {
    // Clamp to the configured maximum even if a browser save was edited.
    const L = id => Math.max(0, Math.min(BY[id].max, Math.floor(+levels[id] || 0)));
    return {
      lab: {
        hp: L('hp') * 8,
        dmg: L('atk') * 0.04,
        spd: L('spd') * 0.03,
        cdr: L('cd') * 0.03,
        reduce: L('def') * 0.02,
        regen: L('regen') * 0.2,
        pickup: L('magnet') * 0.12,
        xp: L('xp') * 0.05,
        gold: L('coins') * 0.08,
        crit: L('crit') * 0.03,
        luck: L('luck') * 5
      },
      startMoves: 1 + L('moves'),
      rerolls: L('reroll'),
      bans: L('ban'),
      skips: L('skip'),
      choices: L('choice4'),
      revive: L('revive'),
      archive: L('archive')
    };
  }

  return { LIST, BY, cost, spent, perks };
})();
