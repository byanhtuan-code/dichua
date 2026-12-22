/* Local egg rewards. Pure operations accept a save and RNG for headless tests. */
G.Eggs = (() => {
  let rolled = 0, cargo = [], judgment = false, dirty = 0;
  function ensure(save) {
    if (!save.eggs) save.eggs = { slots: [], hatched: [], distance: 0 };
    // Gift eggs wait here while all slots are busy (1.2).
    if (!save.eggs.waiting) save.eggs.waiting = [];
    return save.eggs;
  }
  // The tier whose rarity pool contains this species, so a gift egg takes as long as any egg of that rarity.
  const tierFor = dex => Object.keys(G.EGG_RARITIES).find(t => G.EGG_RARITIES[t].includes((G.DEX_BY[dex] || {}).rarity)) || 'rare';
  /* Gift egg (1.2 mail): it hatches exactly fixedDex, shiny when asked and possible. Goes to a free slot or waits for one. */
  function gift(save, dex, shiny = false) {
    if (!G.DEX_BY[dex]) return false;
    const state = ensure(save), egg = { tier: tierFor(dex), steps: 0, fixedDex: dex, fixedShiny: !!shiny };
    if (state.slots.length < G.EGGS.slots) state.slots.push(egg); else state.waiting.push(egg);
    return true;
  }
  /* Ghost Night Dark Egg: like a gift egg it takes a free slot or waits in the queue, so a full incubator never loses it. */
  function giftDark(save, shinyX = 1) {
    const state = ensure(save), egg = { tier: G.EGG_DARK.tier, steps: 0, kind: 'dark', shinyX: Math.max(1, Number(shinyX) || 1) };
    if (state.slots.length < G.EGGS.slots) state.slots.push(egg); else state.waiting.push(egg);
    return true;
  }
  function weighted(entries, rng) {
    let n = rng() * entries.reduce((sum, [,w]) => sum + w, 0);
    for (const [value, weight] of entries) { n -= weight; if (n < 0) return value; }
    return entries[entries.length - 1][0];
  }
  function begin() { rolled = 0; cargo = []; judgment = false; dirty = 0; }
  function rollEgg(source, rng = Math.random) {
    const rule = G.EGG_SOURCES[source];
    if (!rule || rolled >= G.EGGS.perRun || rng() >= rule.chance) return null;
    rolled++;
    return { tier: weighted(Object.entries(rule.odds), rng), steps: 0 };
  }
  function drop(source, x, y) {
    const egg = rollEgg(source);
    if (egg) G.Pickups.drop('egg', x, y, egg.tier);
    return egg;
  }
  function collect(tier) {
    if (G.EGG_TIERS[tier] && cargo.length < G.EGGS.perRun) cargo.push({ tier, steps: 0 });
  }
  function deposit(save, egg) {
    const state = ensure(save);
    if (state.slots.length < G.EGGS.slots) { state.slots.push({ tier: egg.tier, steps: 0 }); return 0; }
    const refund = G.EGG_TIERS[egg.tier].refund;
    save.coins += refund;
    return refund;
  }
  function finish(save, earned) {
    let refund = 0;
    for (const egg of earned || cargo) refund += deposit(save, egg);
    if (!earned) cargo = [];
    return refund;
  }
  function hatch(save, tier, rng = Math.random, egg = null) {
    save.owned ||= {}; save.shiny ||= {};
    if (egg && egg.fixedDex && G.DEX_BY[egg.fixedDex]) return grant(save, G.DEX_BY[egg.fixedDex], !!egg.fixedShiny && G.Sprites.hasShiny(egg.fixedDex));
    const dark = egg && egg.kind === 'dark';
    const pool = dark ? G.DEX.filter(p => !p.leg && (p.types || []).some(t => G.EGG_DARK.types.includes(t)) && G.SPRITE_META[p.dex])
      : G.DEX.filter(p => G.EGG_RARITIES[tier].includes(p.rarity) && G.SPRITE_META[p.dex]);
    const mon = weighted(pool.map(p => [p, save.owned[p.dex] ? 1 : G.EGGS.newWeight]), rng);
    let shiny = rng() < G.EGGS.shinyOdds * (dark ? egg.shinyX || 1 : 1) && G.Sprites.hasShiny(mon.dex);
    // Match gacha's duplicate-shiny reroll within the permitted rarity pool.
    if (shiny && save.shiny[mon.dex]) {
      const missing = pool.filter(p => G.Sprites.hasShiny(p.dex) && !save.shiny[p.dex]);
      if (missing.length) return grant(save, missing[Math.floor(rng()*missing.length)], true);
      shiny = false;
    }
    return grant(save, mon, shiny);
  }
  function grant(save, mon, shiny) {
    const copy = G.Copies.add(save, mon.dex, shiny, 'egg');
    const refund = copy.recycled ? G.Gacha.REFUND[mon.rarity] * (shiny ? 3 : 1) : 0;
    save.coins += refund;
    return { dex: mon.dex, rarity: mon.rarity, shiny, isNew: copy.isNew, refund, copies: copy.copies, recycled: copy.recycled };
  }
  function advance(save, distance, rng = Math.random) {
    if (!Number.isFinite(distance) || distance <= 0) return [];
    const state = ensure(save), results = [];
    state.distance += distance;
    for (const egg of state.slots) {
      egg.steps += distance / G.EGGS.stepPx;
      if (egg.steps + 1e-9 >= G.EGG_TIERS[egg.tier].steps) {
        // Research eggs (1.1) always hatch their species and are never shiny; gift eggs (mail) carry fixedShiny.
        const research = egg.fixedDex && egg.fixedShiny === undefined && G.DEX_BY[egg.fixedDex];
        results.push(research ? Object.assign(grant(save, research, false), { research: true }) : hatch(save, egg.tier, rng, egg));
      }
    }
    state.slots = state.slots.filter(e => e.steps + 1e-9 < G.EGG_TIERS[e.tier].steps);
    // Research eggs waiting in the ready queue take the freed slots first, then gift eggs from the mail.
    while (state.ready && state.ready.length && state.slots.length < G.EGGS.slots) state.slots.push(state.ready.shift());
    while (state.waiting && state.waiting.length && state.slots.length < G.EGGS.slots) state.slots.push(state.waiting.shift());
    state.hatched.push(...results);
    return results;
  }
  function walk(distance) {
    const save = G.DB.save;
    if (!save || distance <= 0) return;
    const results = advance(save, distance);
    dirty += distance;
    if (results.length) {
      G.UI.toast(G.L('eggs.hatchedNotice', results.length));
      G.Progress.checkAch();
    }
    if (results.length || dirty >= G.EGGS.stepPx) { G.DB.commit(); dirty = 0; }
  }
  function noteJudgment(pl) {
    // The cinematic teleports the hero and clears pickups. Reward at the destination.
    if (!judgment && G.Judgment.active && !G.Judgment.cinematic) { judgment = true; drop('judgment', pl.x, pl.y); }
  }
  if (typeof addEventListener === 'function') addEventListener('pagehide', () => { if (G.DB?.save) G.DB.commit(); });
  return {
    captureSolo() { return {rolled,cargo,judgment,dirty}; },
    restoreSolo(s) { ({rolled,cargo,judgment,dirty}=s); },
     gift, giftDark, ensure, begin, rollEgg, drop, collect, deposit, finish, hatch, advance, walk, noteJudgment,
    get rolled() { return rolled; }, get cargo() { return cargo.slice(); } };
})();
