/* Read-only species evolution information derived from the actual run-start identity and runtime catalog. */
G.EvolutionInfo = (() => {
  function steps(starterDex, line) {
    if (!Array.isArray(line) || line[0] !== starterDex || !G.DEX_BY?.[starterDex]) return [];
    let fromDex = starterDex;
    const result = [];
    for (let stage = 0; stage < 2; stage++) {
      const toDex = line[stage + 1], level = G.EVOLUTION?.levels?.[stage];
      // Player advances the stage even if a target is unavailable; its visible species stays unchanged then.
      if (!Number.isInteger(toDex) || !Number.isFinite(level) || !G.DEX_BY[toDex] || !G.SPRITE_META?.[toDex]) continue;
      result.push({fromDex,toDex,level,starterDex});fromDex = toDex;
    }
    return result;
  }
  function describe(id) {
    if (!Number.isInteger(id) || !G.DEX_BY?.[id]) return null;
    const all = Object.entries(G.EVOLUTIONS || {}).flatMap(([starter,line]) => steps(Number(starter),line));
    return {id,incoming:all.filter(edge=>edge.toDex===id),outgoing:all.filter(edge=>edge.fromDex===id),
      runSteps:steps(id,G.EVOLUTIONS?.[id])};
  }
  const known = (save,id) => !!save?.owned?.[id] || !!G.Research?.done(save,id);
  function mount(host,id,save = G.DB?.save) {
    if (!host) return;
    host.querySelector('[data-w3-13-evolution]')?.remove();
    const info = describe(id);
    if (!info || !known(save,id)) return;
    const doc = host.ownerDocument || document;
    const section = doc.createElement('section');section.dataset.w3_13Evolution = '1';
    section.setAttribute('data-w3-13-evolution','');section.className = 'w3-13-evolution-info';
    // Keep localized conditions, including CJK punctuation, within narrow detail cards.
    section.style.overflowWrap = 'anywhere';section.style.lineBreak = 'auto';
    const title = doc.createElement('h3');title.textContent = G.L('megaDiscover.normalTitle');section.appendChild(title);
    const name = dex => known(save,dex) ? G.DEX_BY[dex].name : G.L('atlas.unknown');
    const line = (key,edge,dex) => {const p = doc.createElement('p');p.textContent=G.L(key,name(dex),edge.level,name(edge.starterDex));section.appendChild(p);};
    for (const edge of info.incoming) line('evolutionInfo.from',edge,edge.fromDex);
    for (const edge of info.runSteps.length ? info.runSteps : info.outgoing) line('evolutionInfo.to',edge,edge.toDex);
    if (!info.runSteps.length) {const p=doc.createElement('p');p.textContent=G.L('megaDiscover.normalNoRun');section.appendChild(p);}
    host.appendChild(section);
    G.MegaDiscoverUI?.mountPC(host,id,save);
  }
  return {describe,mount};
})();
