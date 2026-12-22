/* Generation-specific gacha logic, independent of UI. Nine banners retain separate pity counters. Existing odds are45%,30%,17%,6.5%,1.5%; ten-pulls guarantee at least four stars, and pity guarantees five stars after the configured dry streak. A second counter per banner guarantees a new species after FRESH_PITY pulls without one. Shiny odds and duplicate coin refunds remain unchanged. Pulls spend earned single or ten-pull tickets. */
G.Gacha = (() => {
  /* Ticket cost for n pulls, or null when insufficient. */
  /* @param use Single tickets t1 or one ten-pull ticket t10. */
  function costOf(save, n, use = 't1') {
    const t = save.tickets || { t1: 0, t10: 0 };
    if (n === 10 && use === 't10') return t.t10 >= 1 ? { t1: 0, t10: 1 } : null;
    return t.t1 >= n ? { t1: n, t10: 0 } : null;
  }
  const RATES = [[1, 45], [2, 30], [3, 17], [4, 6.5], [5, 1.5]];
  const PITY_5 = 70;
  // 1.15b: the FRESH_PITY-th pull in a row without a new species draws an unowned species of the banner.
  // Default value until the owner tunes it after playtests.
  const FRESH_PITY = 15;
  const TARGET_PITY = 500;
  const SHINY_RATE = 1 / 100;
  const REFUND = { 1: 15, 2: 30, 3: 60, 4: 120, 5: 300 };
  let forceShiny = 0;           // Test/capture hook: force the next N results to be shiny.

  const RARITY_NAME = { 1: G.L('text.63a3008b03'), 2: G.L('text.ea1584f76b'), 3: G.L('text.06cb62918d'), 4: G.L('text.762f40f9fc'), 5: G.L('text.d38064010c') };
  const RARITY_COLOR = { 1: '#9fb1c9', 2: '#5fe08a', 3: '#4fb4ff', 4: '#c47bff', 5: '#ffcb3d' };

  const BANNERS = [
    { gen: 1, name: G.L('text.521f20a29b'),   color: ['#3a1d6e', '#1b2f78', '#0f4d6e'] },
    { gen: 2, name: G.L('text.33d550a13a'),   color: ['#5a2a1a', '#7a3d1f', '#2d4a6e'] },
    { gen: 3, name: G.L('text.58afa152a4'),   color: ['#0f4d6e', '#1b6a5a', '#2a3d78'] },
    { gen: 4, name: G.L('text.c171380067'),  color: ['#2a2a5e', '#3d3d8a', '#5a2a6e'] },
    { gen: 5, name: G.L('text.033a4d9bf8'), color: ['#1a1a2a', '#3a3a4e', '#2a4a6e'] },
    { gen: 6, name: G.L('text.bc0953e18e'),   color: ['#4a1a3a', '#2a3a7a', '#1a5a7a'] },
    { gen: 7, name: G.L('text.563d702b7d'),   color: ['#7a3a1a', '#1a6a6a', '#2a4a8a'] },
    { gen: 8, name: G.L('text.fc7e0563eb'),   color: ['#4a1a5a', '#1a3a6a', '#6a1a3a'] },
    { gen: 9, name: G.L('text.8fde2a650f'),  color: ['#6a2a1a', '#4a1a5a', '#1a4a6a'] }
  ];

  function inBanner(p, gen) { return p.gen === gen && !!G.SPRITE_META[p.dex]; }

  function targetPool(gen) { return G.DEX.filter(p => inBanner(p, gen)); }
  function target(save, gen) {
    const t = save.target && save.target[gen];
    const mon = t && targetPool(gen).find(p => p.dex === t.dex);
    return mon ? { dex: mon.dex, n: Number.isSafeInteger(t.n) && t.n >= 0 ? Math.min(t.n, TARGET_PITY - 1) : 0 } : null;
  }
  function setTarget(save, gen, dex) {
    if (!BANNERS.some(b => b.gen === gen) || (G.Regions && !G.Regions.genOpen(gen, save))) return false;
    if (dex !== null && !targetPool(gen).some(p => p.dex === dex)) return false;
    const old = target(save, gen);
    if (old && old.dex === dex) return true;
    if (!save.target || typeof save.target !== 'object' || Array.isArray(save.target)) save.target = {};
    // Keep an explicit empty selection so a newer removal cannot resurrect an older target.
    save.target[gen] = dex === null ? null : { dex, n: 0 };
    return true;
  }

  /* Species pool for one rarity within a banner. */
  function pool(rarity, gen) { return G.DEX.filter(p => inBanner(p, gen) && p.rarity === rarity); }

  /* Nearest nonempty rarity pool when a generation has no candidates at the requested rarity. */
  function poolNear(rarity, gen) {
    for (const d of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
      const r = rarity + d;
      if (r < 1 || r > 5) continue;
      const p = pool(r, gen);
      if (p.length) return { rarity: r, list: p };
    }
    return { rarity, list: G.DEX.filter(p => inBanner(p, gen)) };
  }

  /* Unowned species at the given rarity, or else at the nearest higher rarity; null when none remain at or above it. */
  function freshPool(save, rarity, gen) {
    for (let r = rarity; r <= 5; r++) {
      const list = pool(r, gen).filter(p => !save.owned[p.dex]);
      if (list.length) return { rarity: r, list };
    }
    return null;
  }

  /* Banner species the player does not own yet. */
  function missing(save, gen) { return G.DEX.filter(p => inBanner(p, gen) && !(save.owned && save.owned[p.dex])).length; }

  /* Dry pulls on the banner since the last new species; old saves without the counter count as 0. */
  function freshCount(save, gen) {
    const v = save.fresh && +save.fresh[gen];
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }

  /* Pulls until a new species is guaranteed (1 = the next pull), or 0 when the banner is complete. */
  function freshLeft(save, gen) {
    return missing(save, gen) ? Math.max(1, FRESH_PITY - freshCount(save, gen)) : 0;
  }

  function rollRarity(min = 1) {
    const rates = RATES.filter(([r]) => r >= min);
    const total = rates.reduce((a, [, w]) => a + w, 0);
    let x = Math.random() * total;
    for (const [r, w] of rates) { x -= w; if (x <= 0) return r; }
    return rates[rates.length - 1][0];
  }

  /* Three strongest species in the generation for the banner artwork. */
  function featured(gen) {
    return G.DEX.filter(p => inBanner(p, gen) && p.rarity === 5)
      .sort((a, b) => b.bst - a.bst).slice(0, 3).map(p => p.dex);
  }

  /* Perform n draws on the generation banner, mutating save. Return null for insufficient coins, or results containing dex, rarity, shiny, isNew and refund. */
  function pull(save, n, gen = 1, use = 't1') {
    // R16: a banner opens with its region; an old UI cannot pull on a locked one.
    if (G.Regions && !G.Regions.genOpen(gen, save)) return null;
    const cost = costOf(save, n, use);
    if (!cost) return null;
    save.tickets.t1 -= cost.t1;
    save.tickets.t10 -= cost.t10;
    save.pity = save.pity || {};
    save.shiny = save.shiny || {};
    save.pity[gen] = save.pity[gen] || 0;
    save.owned = save.owned || {};
    save.fresh = save.fresh || {};
    save.fresh[gen] = freshCount(save, gen);

    const out = [];
    for (let i = 0; i < n; i++) {
      const goal = target(save, gen);
      const guaranteed = goal && goal.n + 1 >= TARGET_PITY;
      save.pity[gen]++;
      let want;
      if (save.pity[gen] >= PITY_5) want = 5;
      // Reserve the ten-pull's fourth star before a low-rarity target occupies its final slot.
      else if (n === 10 && i === n - 2 && goal && goal.n + 2 >= TARGET_PITY &&
        G.DEX_BY[goal.dex].rarity < 4 && !out.some(r => r.rarity >= 4)) want = rollRarity(4);
      else if (n === 10 && i === n - 1 && !out.some(r => r.rarity >= 4)) want = rollRarity(4);
      else want = rollRarity();

      let { rarity, list } = poolNear(want, gen);
      // The rolled rarity is never lowered; with no unowned species at or above it the pull stays ordinary.
      const owed = !guaranteed && save.fresh[gen] + 1 >= FRESH_PITY && freshPool(save, rarity, gen);
      if (owed) ({ rarity, list } = owed);
      if (guaranteed) { const mon = G.DEX_BY[goal.dex]; rarity = mon.rarity; list = [mon]; }
      if (rarity === 5) save.pity[gen] = 0;
      let mon = G.U.pick(list);
      let shiny = G.Sprites.hasShiny(mon.dex) && (forceShiny > 0 ? (forceShiny--, true) : Math.random() < SHINY_RATE);
      // Avoid duplicate shiny forms by choosing an unowned shiny at the same rarity;
      // if all are owned, return a normal result.
      if (shiny && save.shiny[mon.dex]) {
        const missing = list.filter(p => G.Sprites.hasShiny(p.dex) && !save.shiny[p.dex]);
        if (missing.length) mon = G.U.pick(missing);
        else shiny = false;
      }

      if (goal) save.target[gen] = { dex: goal.dex, n: mon.dex === goal.dex ? 0 : goal.n + 1 };

      // A new species resets the banner's fresh counter; any other result, a new shiny form included, adds one.
      save.fresh[gen] = save.owned[mon.dex] ? save.fresh[gen] + 1 : 0;
      // Copies up to G.COPY_CAP are kept; only a recycled copy pays the duplicate refund.
      const copy = G.Copies.add(save, mon.dex, shiny, 'gacha');
      const refund = copy.recycled ? REFUND[rarity] * (shiny ? 3 : 1) : 0;
      save.coins += refund;
      out.push({ dex: mon.dex, rarity, shiny, isNew: copy.isNew, refund, copies: copy.copies, recycled: copy.recycled, ...(copy.iv == null ? {} : { iv: copy.iv }) });
    }
    save.stats.pulls = (save.stats.pulls || 0) + n;
    return out;
  }

  /* Ten ordinary ten-pulls form one synchronous, all-or-nothing local batch. */
  function pullBatch(save, gen = 1, use = 't1', steps = 10) {
    if (steps !== 10 || !['t1', 't10'].includes(use)) return null;
    const tickets = save.tickets || {};
    if (!(tickets[use] >= (use === 't1' ? 100 : 10))) return null;
    const draft = structuredClone(save);
    const batches = [];
    for (let i = 0; i < steps; i++) {
      const result = pull(draft, 10, gen, use);
      if (!result) return null;
      batches.push(result);
    }
    const results = batches.flat();
    const summary = {
      fresh: results.filter(r => r.isNew).length,
      shiny: results.filter(r => r.shiny).length,
      coins: results.reduce((sum, r) => sum + r.refund, 0)
    };
    // Keep the caller's save identity; no draft state is exposed before complete success.
    Object.assign(save, draft);
    return { steps: batches, results, summary };
  }

  /* Limited banner draw: the same roll as pull(), over an explicit pool and its own gate, so the accepted ordinary
   * path above stays byte-identical (tests/gacha-batch-core.node.mjs). The caller owns the guarantee accounting. */
  function pullBanner(save, n, use, options) {
    const key = options.key, eligible = options.eligible, gate = options.gate;
    if (!gate()) return null;
    const cost = costOf(save, n, use);
    if (!cost) return null;
    save.tickets.t1 -= cost.t1;
    save.tickets.t10 -= cost.t10;
    save.pity = save.pity || {};
    save.shiny = save.shiny || {};
    save.pity[key] = save.pity[key] || 0;
    save.owned = save.owned || {};
    save.fresh = save.fresh || {};
    save.fresh[key] = freshCount(save, key);
    const poolAt = rarity => G.DEX.filter(p => !!G.SPRITE_META[p.dex] && eligible(p) && p.rarity === rarity);
    const near = rarity => {
      for (const d of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
        if (rarity + d < 1 || rarity + d > 5) continue;
        const list = poolAt(rarity + d);
        if (list.length) return { rarity: rarity + d, list };
      }
      return { rarity, list: G.DEX.filter(p => !!G.SPRITE_META[p.dex] && eligible(p)) };
    };
    const owedAt = (rarity) => {
      for (let r = rarity; r <= 5; r++) {
        const list = poolAt(r).filter(p => !save.owned[p.dex]);
        if (list.length) return { rarity: r, list };
      }
      return null;
    };
    const out = [];
    for (let i = 0; i < n; i++) {
      save.pity[key]++;
      let want;
      if (save.pity[key] >= PITY_5) want = 5;
      else if (n === 10 && i === n - 1 && !out.some(r => r.rarity >= 4)) want = rollRarity(4);
      else want = rollRarity();

      let { rarity, list } = near(want);
      const owed = save.fresh[key] + 1 >= FRESH_PITY && owedAt(rarity);
      if (owed) ({ rarity, list } = owed);
      if (rarity === 5) save.pity[key] = 0;
      let mon = G.U.pick(list);
      let shiny = G.Sprites.hasShiny(mon.dex) && (forceShiny > 0 ? (forceShiny--, true) : Math.random() < SHINY_RATE);
      if (shiny && save.shiny[mon.dex]) {
        const unowned = list.filter(p => G.Sprites.hasShiny(p.dex) && !save.shiny[p.dex]);
        if (unowned.length) mon = G.U.pick(unowned);
        else shiny = false;
      }
      save.fresh[key] = save.owned[mon.dex] ? save.fresh[key] + 1 : 0;
      const copy = G.Copies.add(save, mon.dex, shiny, 'gacha');
      const refund = copy.recycled ? REFUND[rarity] * (shiny ? 3 : 1) : 0;
      save.coins += refund;
      out.push({ dex: mon.dex, rarity, shiny, isNew: copy.isNew, refund, copies: copy.copies, recycled: copy.recycled, ...(copy.iv == null ? {} : { iv: copy.iv }) });
    }
    save.stats.pulls = (save.stats.pulls || 0) + n;
    return out;
  }

  return { debugForceShiny(n = 1) { forceShiny = n; },
           costOf, RATES, PITY_5, FRESH_PITY, TARGET_PITY, SHINY_RATE, REFUND, RARITY_NAME, RARITY_COLOR, BANNERS,
           pool, featured, pull, pullBatch, missing, freshLeft, targetPool, target, setTarget, pullBanner };
})();
