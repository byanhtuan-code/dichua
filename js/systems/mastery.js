/* 1.6 species mastery. Runs with a partner count for that species: save.mastery[dex] = { runs, ko, best, evo, rib }
 * (best = best time in seconds, evo = evolutions in runs, rib = ribbons already paid: 0 none, 1 bronze, 2 silver,
 * 3 gold). Points = runs*10 + floor(ko/100) + floor(best/60)*5 + evo*15. Ribbons at G.MASTERY: bronze pays
 * stardust, silver a "<Species> Ace" profile title and stardust, gold a golden portrait frame and stardust.
 * Each ribbon pays once. In co-op every player records their own partner. merge(): every field takes the max. */
G.MASTERY = { bronze: 100, silver: 400, gold: 1200, dust: { 1: 50, 2: 150, 3: 300 } };

G.Mastery = (() => {
  const C = G.MASTERY;
  const NAMES = ['', 'bronze', 'silver', 'gold'];
  const num = v => (Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : 0);

  function entry(save, dex) {
    const m = save && save.mastery && save.mastery[dex];
    return { runs: num(m && m.runs), ko: num(m && m.ko), best: num(m && m.best), evo: num(m && m.evo), rib: Math.min(3, num(m && m.rib)) };
  }
  function points(m) { return m ? m.runs * 10 + Math.floor(m.ko / 100) + Math.floor(m.best / 60) * 5 + m.evo * 15 : 0; }
  /* Ribbon reached by points: 0 none, 1 bronze, 2 silver, 3 gold. */
  function ribbonOf(p) { return p >= C.gold ? 3 : p >= C.silver ? 2 : p >= C.bronze ? 1 : 0; }
  const threshold = r => [0, C.bronze, C.silver, C.gold][r];
  /* Progress toward the next ribbon: { points, ribbon, next (1..3 or null), need }. */
  function status(save, dex) {
    const m = entry(save, dex), p = points(m), r = ribbonOf(p);
    return { points: p, ribbon: r, name: NAMES[r], next: r < 3 ? r + 1 : null, need: r < 3 ? threshold(r + 1) : null, m };
  }

  /* Add one run. r = { time (s), ko, evo }. Pays every newly reached ribbon once. Returns the line data for
     the run summary: { dex, before, after, ribbons: [1..3], dust }. */
  function record(save, dex, r) {
    if (!save || !G.DEX_BY[dex]) return null;
    save.mastery = save.mastery && typeof save.mastery === 'object' ? save.mastery : {};
    const m = entry(save, dex), before = points(m);
    m.runs += 1;
    m.ko += num(r.ko);
    m.best = Math.max(m.best, num(r.time));
    m.evo += num(r.evo);
    const after = points(m), reached = ribbonOf(after), ribbons = [];
    let dust = 0;
    while (m.rib < reached) { m.rib++; ribbons.push(m.rib); dust += C.dust[m.rib]; }
    save.mastery[dex] = m;
    if (dust) save.coins = (save.coins || 0) + dust;
    return { dex, before, after, ribbons, dust, status: status(save, dex) };
  }

  /* Species with a ribbon of at least r. */
  function count(save, r) { return Object.keys((save && save.mastery) || {}).filter(d => entry(save, d).rib >= r).length; }
  function gold(save, dex) { return entry(save, dex).rib >= 3; }
  /* "<Species> Ace" titles from silver ribbons, for the profile title list. */
  function titles(save) {
    return Object.keys((save && save.mastery) || {}).filter(d => G.DEX_BY[d] && entry(save, d).rib >= 2)
      .map(d => G.L('mastery.ace', G.DEX_BY[d].name));
  }

  /* merge(): r is the result save, older the other one. Every field takes the larger value. */
  function merge(r, older) {
    const o = older && older.mastery;
    if (!o || typeof o !== 'object') return;
    r.mastery = r.mastery && typeof r.mastery === 'object' ? r.mastery : {};
    for (const d in o) {
      const a = entry({ mastery: r.mastery }, d), b = entry(older, d);
      r.mastery[d] = { runs: Math.max(a.runs, b.runs), ko: Math.max(a.ko, b.ko), best: Math.max(a.best, b.best), evo: Math.max(a.evo, b.evo), rib: Math.max(a.rib, b.rib) };
    }
  }

  return { NAMES, entry, points, ribbonOf, threshold, status, record, count, gold, titles, merge };
})();
