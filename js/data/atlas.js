// Read-only projections of the game's own move model. No second move catalog.
G.Atlas = (() => {
  let catalog;
  function entries() {
    if (catalog) return catalog.concat(megaEntries());
    const pools = new Map(G.DEX.map(mon => [mon.dex, new Set(G.Moves.poolFor(mon))]));
    catalog = G.Moves.ALL.flatMap(def => {
      const starts = G.DEX.filter(mon => G.startMoveOf(mon.dex) === def.id).map(mon => mon.dex);
      const learns = G.DEX.filter(mon => pools.get(mon.dex).has(def.id)).map(mon => mon.dex);
      const inherited = new Set();
      for (const line of Object.values(G.EVOLUTIONS)) for (let i = 1; i < line.length; i++) {
        if (line.slice(0,i).some(d => starts.includes(d) || pools.get(d)?.has(def.id))) inherited.add(line[i]);
      }
      const max = G.Moves.instance(def.id, def.maxLvl), evolution = G.Moves.evoInfo(max, {});
      const base = {key:def.id,baseId:def.id,evolved:false,move:G.Moves.instance(def.id),starts,learns,inherited:[...inherited],evolution};
      if (!evolution) return [base];
      G.Moves.evolve(max);
      return [base,{...base,key:def.id+'::evo',evolved:true,move:max}];
    });
    return catalog.concat(megaEntries());
  }
  /* 1.45b (owner 18.11): every Mega signature move is listed too, under its own damage type and in the Mega section.
     Read-only projection of G.MegaSignatures.list(); the move copy is the base move with the signature's display fields
     (the same fields G.MegaSignatures.resolve sets). Rebuilt while the Mega catalogs are still loading. */
  let megaCache = null, megaRows = -1;
  function megaEntries() {
    const rows = G.MegaSignatures?.list?.() || [];
    if (megaCache && rows.length === megaRows) return megaCache;
    megaRows = rows.length;
    megaCache = rows.flatMap(row => {
      if (!G.Moves?.BY_ID?.[row.baseMoveId]) return [];
      // Same visibility gate as the Mega mode catalog: preview-only and hidden forms (382, fail-closed) stay out.
      const form = G.PLAYER_MEGAS?.find(f => f.key === row.formKey && f.dex === row.dex);
      const formId = form ? form.dex + '/f/' + form.form : '';
      if (!form || form.previewOnly || formId === '382/f/0001' || row.dex === 382 || G.MegaForms?.isHidden?.(formId) === true) return [];
      const base = G.Moves.instance(row.baseMoveId);
      const move = { ...base, type: row.damageTypes[0], name: G.L(row.nameKey), desc: G.L(row.descriptionKey),
        megaSignature: row.signatureId, megaFormKey: row.formKey, damageTypes: row.damageTypes };
      return [{ key: row.signatureId, baseId: row.signatureId, evolved: false, mega: true, move, starts: [row.dex], learns: [], inherited: [], evolution: null }];
    });
    return megaCache;
  }
  function filter(query='',type='all') {
    const q=query.trim().toLocaleLowerCase('en');
    return entries().filter(e => (type==='all'||(type==='mega'?e.mega:e.move.type===type)) && (!q || e.move.name.toLocaleLowerCase('en').includes(q)
      || [...new Set([...e.starts,...e.learns,...e.inherited])].some(d=>G.DEX_BY[d].name.toLocaleLowerCase('en').includes(q))));
  }
  function params(entry) {
    const m=entry.move;
    return ['dmg','cd','radius','width','speed','count','pierce','dur','life','range','rate','amount','stacks',
      'duration','bounce','pull','knock','stun','charge','homing','drain'].filter(k=>typeof m[k]==='number').map(key=>{
      let label='atlas.param.'+(key==='duration'?'dur':key),unit='';   // the duration field shares the dur label
      if (key==='cd'&&m.kind==='orbit') label='atlas.param.rehit';
      if (key==='radius'&&['beam','dash','boomerang'].includes(m.kind)) label='atlas.param.reach';
      if (key==='count') label='atlas.count.'+m.kind;
      if (key==='amount') label='atlas.buff.'+m.stat;
      if (['cd','dur','life','rate','duration','stun','charge'].includes(key)) unit=G.L('atlas.seconds');
      if (['radius','width','range'].includes(key)) unit=G.L('atlas.units');
      if (key==='speed') unit=G.L(m.kind==='orbit'?'atlas.radians':'atlas.speedUnits');
      const value=+(m[key]).toFixed(3);
      return {key,value,label:G.L(label),display:String(value)+unit};
    });
  }
  // Starting moves are available even when absent from the random level-up pool.
  function availableTo(entry, dex) {
    return entry.starts.includes(dex) || entry.learns.includes(dex) || entry.inherited.includes(dex);
  }
  // Discovery is a read-only projection; legacy saves need no migration.
  function items(save) {
    return G.Items.LIST.map(item => ({item, found:!!save?.itemsFound?.[item.id]}));
  }

  // Read-only species card projection (ATLAS-2). Every number comes from the game model or the save;
  // a value the model or save does not carry is null and the UI renders "—". Nothing here writes to
  // the save, so G.Eco.lab / G.DB.speciesOf (which lazily create empty fields) are intentionally not
  // called: the card reads save.lab and save.speciesUpg[dex] directly.
  function speciesCard(save, dex) {
    const mon = G.DEX_BY[dex];
    if (!mon) return null;
    const owned = !!(save && save.owned && save.owned[dex]);
    const base = { hp: mon.hp, atk: mon.atk, spd: mon.spd, bst: mon.bst, rarity: mon.rarity, types: mon.types.slice(), gen: mon.gen };
    // In-run stats mirror game.js startRun permanent groups (lab + species + partner stars); run-only
    // groups (items, cards, buffs) do not exist before a run. Available for owned species only.
    let inRun = null;
    if (owned) {
      const lab = (save && save.lab) || {};
      const levels = (save && save.speciesUpg && save.speciesUpg[dex]) || {};
      const S = G.Stats.total({
        lab: G.Upgrades.perks(lab).lab,
        species: G.SpeciesUpgrades.perks(levels).species,
        partner: G.Stars.mods(save, dex),
        ...(G.IvEv ? G.IvEv.groups(save, dex) : {})
      });
      inRun = {
        hp: mon.hp + Math.round(S.hp + mon.hp * (S.hpPct - 1)),
        atk: +(mon.atk * S.dmg).toFixed(3),
        spd: +(mon.spd * S.spd).toFixed(2)
      };
    }
    let line = null;
    for (const chain of Object.values(G.EVOLUTIONS)) if (chain.includes(dex)) { line = chain.map(d => G.DEX_BY[d]); break; }
    const numbers = id => {
      const def = G.Moves.BY_ID[id];
      if (!def) return null;
      const m = G.Moves.instance(id, 1), out = {};
      for (const k of ['dmg', 'cd']) if (typeof m[k] === 'number') out[k] = +(m[k]).toFixed(3);
      return out;
    };
    const start = G.startMoveOf(dex);
    const moves = [{ id: start, start: true, numbers: numbers(start) }].concat(
      G.Moves.poolFor(mon).filter(id => id !== start).map(id => ({ id, start: false, numbers: numbers(id) })));
    const weak = [], resist = [];
    for (const t of Object.keys(G.Types.CHART)) {
      const m = G.Types.mult(t, mon.types);
      if (m > 1.05) weak.push({ type: t, mult: +m.toFixed(2) });
      else if (m < 0.95) resist.push({ type: t, mult: +m.toFixed(2) });
    }
    let personal = null;
    if (owned) {
      let upgrades = 0;
      const levels = (save.speciesUpg && save.speciesUpg[dex]) || {};
      for (const id in levels) if (G.SpeciesUpgrades.BY[id]) upgrades += G.SpeciesUpgrades.level(levels, id);
      const m = G.Mastery.status(save, dex);
      personal = {
        copies: G.Copies.of(save, dex, false),
        shiny: G.Copies.of(save, dex, true),
        stars: G.Stars.of(save, dex),
        upgrades,
        runs: m.m.runs, ko: m.m.ko, best: m.m.best, points: m.points, ribbon: m.ribbon
      };
    }
    return { dex, name: mon.name, owned, base, inRun, line, moves, weak, resist, personal, isPartner: !!(save && save.partner === dex) };
  }

  function moveCount() {
    return new Set(entries().map(entry => entry.baseId)).size;
  }

  return {entries,filter,params,availableTo,items,speciesCard,moveCount};
})();
