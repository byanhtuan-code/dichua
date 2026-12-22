/* Deterministic purchase planning. The persistence owner supplies the strict transaction adapter. */
G.PCBulk = (() => {
  const clone = value => JSON.parse(JSON.stringify(value));
  function simulate(source, request, buySpecies) {
    if (!source || !request || !Number.isSafeInteger(source.coins) || source.coins < 0) return { ok: false, reason: 'save' };
    const save = clone(source), changes = [];
    if (request.kind === 'auto') {
      if (!save.owned?.[request.dex] || typeof buySpecies !== 'function') return { ok: false, reason: 'adapter' };
      let advanced;
      do {
        advanced = false;
        for (const u of G.SpeciesUpgrades.LIST) {
          const before = G.SpeciesUpgrades.level(save.speciesUpg?.[request.dex], u.id);
          const result = buySpecies(save, request.dex, u.id);
          if (result.ok) {
            changes.push({ kind: 'species', dex: request.dex, id: u.id, from: before, to: result.level, price: result.price });
            advanced = true;
          } else if (!['max', 'dust'].includes(result.reason)) return { ok: false, reason: result.reason };
        }
      } while (advanced);
    } else if (request.kind === 'rank') {
      for (const dex of Object.keys(save.owned || {}).map(Number).filter(d => G.DEX_BY[d]).sort((a,b) => a-b)) {
        while (G.Stars.canInvest(save, dex, false)) {
          const from = G.Stars.of(save, dex), to = G.Stars.invest(save, dex, false);
          if (to === false) return { ok: false, reason: 'changed' };
          changes.push({ kind: 'star', dex, from, to, copies: 1 });
        }
      }
    } else return { ok: false, reason: 'request' };
    return { ok: true, request: { kind: request.kind, ...(request.kind === 'auto' ? { dex: request.dex } : {}) },
      changes, dust: source.coins - save.coins, copies: changes.filter(x => x.kind === 'star').length, after: save };
  }
  function plan(request) {
    if (typeof G.DB.previewPCBatch !== 'function') return { ok: false, reason: 'adapter' };
    return G.DB.previewPCBatch(request);
  }
  async function execute(plan, options = {}) {
    if (typeof G.DB.commitPCBatch !== 'function') return { ok: false, reason: 'adapter' };
    return G.DB.commitPCBatch(plan, options);
  }
  return { simulate, plan, execute };
})();
