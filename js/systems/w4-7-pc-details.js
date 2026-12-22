/* Read-only ordinary-run preview. Reuse Player's stat resolver and accessors without creating sprites or a run. */
G.PCDetails = (() => {
  function stats(save, dex) {
    const mon = G.DEX_BY[dex];
    if (!mon || !save?.owned?.[dex]) return null;
    const pl = Object.create(G.Player.prototype);
    Object.assign(pl, {
      mon, mods: { lab: G.Upgrades.perks(save.lab || {}).lab,
        species: G.SpeciesUpgrades.perks(save.speciesUpg?.[dex] || {}).species,
        partner: G.Stars.mods(save, dex) },
      maxHp: mon.hp, hp: mon.hp, _statHp: 0, statsVer: 0, armorK: 1,
      baseAtk: mon.atk, baseSpd: mon.spd, _atkMul: 1, _spdMul: 1, _cdMul: 1,
      buffs: { atk: { n: 0, amount: 0 }, spd: { n: 0, amount: 0 } }
    });
    pl.refreshStats();
    // Speed before terrain, weather and temporary combat effects; use the same grouped accessor.
    return { hp: pl.maxHp, atk: pl.atk, spd: pl.baseSpd * pl.spdMul, cd: pl.cdMul };
  }
  function ranks(save, dex) {
    const current = G.Stars.of(save, dex), rows = [];
    for (let rank = current + 1; rank <= G.STARS.max; rank++) {
      rows.push({ rank, hp: G.STARS.hp * rank, dmg: G.STARS.dmg * rank });
    }
    return rows;
  }
  // "Can rank up" (PC filter) counts normal spare copies only, exactly what "Rank up all" spends (G.PCBulk rank plan);
  // shiny copies stay protected (MAIN 16.11).
  const canRaise = (save, dex) => G.Stars.canInvest(save, dex, false);
  return { stats, ranks, canRaise };
})();
