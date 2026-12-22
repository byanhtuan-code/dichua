/* 1.6 partner stars. A spare copy of a species (R14 copies) can be invested for a star: the copy is spent
 * (counter `used` in save.owned[dex], or in save.shiny[dex] for a shiny copy) and the species gets +1 star,
 * at most G.STARS.max. Copies left = got - out - used (G.Copies.count); at least one copy always stays.
 * Stars belong to the species, not to its evolution line. As the partner, each star gives +3% damage and
 * +3% max HP in the `partner` stats group (systems/stats.js). Pure functions over the save. */
G.STARS = { max: 4, dmg: 0.03, hp: 0.03, color: '#FFD640' };

G.Stars = (() => {
  const usedOf = e => (e && Number.isFinite(e.used) ? Math.max(0, e.used) : 0);

  /* Stars of a species: copies invested from the normal and the shiny entry. */
  function of(save, dex) {
    if (!save) return 0;
    const n = usedOf(save.owned && save.owned[dex]) + usedOf(save.shiny && save.shiny[dex]);
    return Math.min(G.STARS.max, n);
  }

  /* Whether one more copy can be invested from this entry (normal or shiny). */
  function canInvest(save, dex, shiny = false) {
    const coll = save && (shiny ? save.shiny : save.owned);
    if (!coll || !coll[dex]) return false;
    return of(save, dex) < G.STARS.max && G.Copies.count(coll[dex]) >= 2;
  }

  /* Spend one copy for one star. Returns the new star count, or false. */
  function invest(save, dex, shiny = false) {
    if (!canInvest(save, dex, shiny)) return false;
    const e = (shiny ? save.shiny : save.owned)[dex];
    if (!Number.isFinite(e.got)) e.got = 1;
    if (!Number.isFinite(e.out)) e.out = 0;
    e.used = usedOf(e) + 1;
    return of(save, dex);
  }

  /* Stats for the `partner` group when dex is the run partner. No stars: an empty group. */
  function mods(save, dex) {
    const s = of(save, dex);
    return s ? { dmg: G.STARS.dmg * s, hpPct: G.STARS.hp * s } : {};
  }

  return { of, canInvest, invest, mods, usedOf };
})();
