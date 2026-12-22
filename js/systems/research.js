/* Species research (1.1, E8): the slow, exact road to the collection. Knockouts of a species fill its
 * research; at 100% the species is "researched" (name and picture open in the Pokédex) and pays once:
 * a research egg that always hatches that species (never shiny) when it is missing from the collection,
 * otherwise one more copy; plus stardust by rarity. Legendaries research through rift victories; species
 * that never appear as enemies research through knockouts in their generation's region.
 * save.research = { [dex]: { p: 0..1, done: timestamp|0, egg: 0|1 } }; egg 1 = the reward was delivered. */
G.RESEARCH = {
  need: { 1: 40, 2: 80, 3: 150, 4: 300, 5: 600 },   // Knockouts to 100% by rarity.
  legendWin: 0.34,                                   // A rift victory over the legendary: 3 wins.
  boss: 0.25,                                        // Defeating it as a boss, on top of the knockout.
  mega: 0.5,                                         // Defeating its Mega or Primal form (E9).
  ghostEvery: 100, ghostStep: 0.02,                  // Never-enemy species: +2% per 100 knockouts in their region.
  dust: { 1: 10, 2: 20, 3: 40, 4: 70, 5: 120 },
  ready: 3                                           // Research eggs waiting for a free incubator slot.
};

G.Research = (() => {
  const R = () => G.RESEARCH;
  const eggTier = rarity => rarity >= 4 ? 'ultra' : rarity === 3 ? 'rare' : 'common';

  function entry(save, dex) {
    save.research = save.research || {};
    return save.research[dex] || (save.research[dex] = { p: 0, done: 0, egg: 0 });
  }
  const of = (save, dex) => (save && save.research && save.research[dex]) || null;
  const progress = (save, dex) => { const e = of(save, dex); return e ? e.p : 0; };
  const done = (save, dex) => { const e = of(save, dex); return !!(e && e.done); };

  // Which species can appear where. Computed once from the enemy tables (tiers, hordes, bosses, rifts).
  let where = null;
  function ensureWhere() {
    if (where) return where;
    where = {};
    const tiered = new Set();
    for (const tier of G.Enemies.TIERS) for (const p of G.Enemies.candidates(tier)) tiered.add(p.dex);
    const bossable = p => !p.leg && G.Enemies.BOSS_SLOTS.some(s => p.bst >= s.bst[0] && p.bst <= s.bst[1]);
    for (const p of G.DEX) {
      if (!G.SPRITE_META[p.dex]) continue;
      where[p.dex] = p.leg ? 'rift' : tiered.has(p.dex) ? 'wild' : bossable(p) ? 'boss' : 'never';
    }
    return where;
  }
  const source = dex => ensureWhere()[dex] || 'never';
  /* Species that never appear as enemies (no tier, horde, boss or rift). */
  const never = () => Object.keys(ensureWhere()).filter(d => where[d] === 'never').map(Number);

  /* Add research. Returns the completion reward when this call reaches 100%, else null. */
  function add(save, dex, dp) {
    const p = G.DEX_BY[dex];
    if (!p || !(dp > 0)) return null;
    const e = entry(save, dex);
    if (e.done) return null;
    e.p = Math.min(1, Math.round((e.p + dp) * 1e6) / 1e6);
    return e.p >= 1 ? complete(save, dex) : null;
  }

  function complete(save, dex) {
    const p = G.DEX_BY[dex], e = entry(save, dex);
    e.p = 1; e.done = e.done || Date.now();
    const out = { dex, dust: R().dust[p.rarity] || 0, egg: false, copy: null };
    save.coins = (save.coins || 0) + out.dust;
    deliver(save, dex, out);
    return out;
  }

  /* Deliver the one-time reward: an egg for a missing species (to a free slot or the ready queue),
     otherwise a copy. Leaves egg 0 when the queue is full, so the tile can deliver it later. */
  function deliver(save, dex, out = {}) {
    const e = entry(save, dex);
    if (!e.done || e.egg) return out;
    if (save.owned && save.owned[dex]) {
      const copy = G.Copies.add(save, dex, false, 'research');
      const refund = copy.recycled ? G.Gacha.REFUND[G.DEX_BY[dex].rarity] : 0;
      save.coins = (save.coins || 0) + refund;
      out.copy = Object.assign({ refund }, copy);
      e.egg = 1;
      return out;
    }
    const eggs = G.Eggs.ensure(save);
    eggs.ready = eggs.ready || [];
    const egg = { tier: eggTier(G.DEX_BY[dex].rarity), steps: 0, fixedDex: dex };
    if (eggs.slots.length < G.EGGS.slots) eggs.slots.push(egg);
    else if (eggs.ready.length < R().ready) eggs.ready.push(egg);
    else return out;                                   // No room: the egg waits on the research tile.
    e.egg = 1; out.egg = true;
    return out;
  }

  /* Run results: knockouts by species, bosses, rift legendaries, Mega forms and region knockouts.
     Returns up to three summary rows { dex, p, done, egg } for the run screen. */
  function applyRun(save, pl, region) {
    const gained = {}, finished = [];
    const bump = (dex, dp) => {
      if (!(dp > 0) || !G.DEX_BY[dex]) return;
      const before = progress(save, dex), r = add(save, dex, dp);
      gained[dex] = (gained[dex] || 0) + progress(save, dex) - before;
      if (r) finished.push(r);
    };
    let total = 0;
    for (const [d, n] of Object.entries(pl.ko || {})) {
      const p = G.DEX_BY[d];
      total += n;
      if (p && !p.leg) bump(+d, n / R().need[p.rarity]);
    }
    for (const d of pl.bossKills || []) bump(d, R().boss);
    for (const d of pl.legendWins || []) bump(d, R().legendWin);
    for (const d of pl.megaKills || []) bump(d, R().mega);
    // Never-enemy species of the run region's generation.
    const gen = region ? G.Regions.ALL.findIndex(r => r.id === region) + 1 : 0;
    if (gen > 0 && total > 0) {
      save.researchKo = save.researchKo || {};
      const sum = (save.researchKo[gen] || 0) + total, steps = Math.floor(sum / R().ghostEvery);
      save.researchKo[gen] = sum - steps * R().ghostEvery;
      if (steps) for (const d of never()) if (G.DEX_BY[d].gen === gen) bump(d, steps * R().ghostStep);
    }
    const rows = Object.entries(gained).filter(([, g]) => g > 0)
      .map(([d, g]) => ({ dex: +d, p: progress(save, +d), gain: g, done: finished.find(r => r.dex === +d) || null }))
      .sort((a, b) => (!!b.done - !!a.done) || b.p - a.p).slice(0, 3);
    return { rows, done: finished };
  }

  /* Cloud merge: p takes the larger value; done and egg are kept when either side has them. */
  function merge(a = {}, b = {}) {
    const out = {};
    for (const d of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
      const x = (a && a[d]) || {}, y = (b && b[d]) || {};
      out[d] = { p: Math.max(+x.p || 0, +y.p || 0), done: Math.max(+x.done || 0, +y.done || 0), egg: (x.egg || y.egg) ? 1 : 0 };
      if (out[d].done) out[d].p = 1;
    }
    return out;
  }

  /* Clamp a loaded save's research map. */
  function sanitize(save) {
    const src = save.research && typeof save.research === 'object' ? save.research : {}, out = {};
    for (const d in src) {
      if (!G.DEX_BY[d]) continue;
      const e = src[d] || {};
      const p = Math.max(0, Math.min(1, +e.p || 0)), dn = Math.max(0, Math.floor(+e.done || 0));
      out[d] = { p: dn ? 1 : p, done: dn, egg: e.egg ? 1 : 0 };
    }
    save.research = out;
    if (save.researchKo && typeof save.researchKo !== 'object') save.researchKo = {};
  }

  return { entry, of, progress, done, add, complete, deliver, applyRun, merge, sanitize, source, never, eggTier,
           need: dex => R().need[(G.DEX_BY[dex] || {}).rarity] || 0 };
})();
