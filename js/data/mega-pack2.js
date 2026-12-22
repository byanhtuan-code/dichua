G.MEGA_PACK2 = (() => {
  const rows = [
    [80, 'slowbro', 1, ['water', 'psychic'], 'hydro-pump', 'beam', 'shell', ['#5dbce8', '#d6a0ef'], ['#B9A0DC', '#E7DCC5']],
    [181, 'ampharos', 2, ['electric', 'dragon'], 'thunderbolt', 'chain', 'orbs', ['#f6df62', '#f5edf9'], ['#EBA4C5', '#7CBFE0']],
    [208, 'steelix', 2, ['steel', 'ground'], 'flash-cannon', 'beam', 'crystals', ['#afc7df', '#80d9ee'], ['#D6B34E', '#A4E1EE']],
    [212, 'scizor', 2, ['bug', 'steel'], 'metal-claw', 'melee', 'pincers', ['#ee6172', '#dfedf4'], ['#A4C94F', '#425F35']],
    [214, 'heracross', 2, ['bug', 'fighting'], 'bug-bite', 'melee', 'horn', ['#72a9e8', '#f5ae7b'], ['#E58CB9', '#F9CBDD']],
    [229, 'houndoom', 2, ['dark', 'fire'], 'dark-pulse', 'nova', 'embers', ['#a28acf', '#f59249'], ['#527CC7', '#E7DCC8']],
    [154, 'meganium', 2, ['grass', 'fairy'], 'razor-leaf', 'boomerang', 'petals', ['#8ccc75', '#f3a3ca'], ['#B5CA72', '#E9B573']],
    [227, 'skarmory', 2, ['steel', 'flying'], 'metal-claw', 'melee', 'crystals', ['#afc7df', '#ee6172'], ['#afc7df', '#ee6172']]
  ];
  for (const [dex, accepted] of Object.entries(G.MEGA_PACK2_ART || {})) {
    if (accepted.meta) G.SPRITE_FORMS[dex + '/f/' + (Number(dex) === 80 ? '0002' : '0001')] = accepted.meta;
  }
  const allForms = rows.map(([dex, id, region, types, moveId, moveKind, motif, palette, shinyPalette]) => Object.freeze({
    dex, id, region, form: dex === 80 ? '0002' : '0001', key: dex + '/f/' + (dex === 80 ? '0002' : '0001'), kind: 'mega',
    types: Object.freeze(types), moveId, moveKind, motif,
    palette: Object.freeze(palette), shinyPalette: Object.freeze(shinyPalette),
    art: dex === 227 ? null : G.MEGA_PACK2_ART?.[dex]?.art || 'assets/mega/pack2/' + id + '-placeholder.svg',
    artStatus: G.MEGA_PACK2_ART?.[dex] ? 'OWNER_ACCEPTED' : 'PLACEHOLDER', shinyArt: G.MEGA_PACK2_ART?.[dex]?.shinyArt || null,
    spriteKey: dex === 80 ? '80/f/0002' : [208, 227, 229].includes(dex) || G.MEGA_PACK2_ART?.[dex]?.sprites ? dex + '/f/0001' : dex,
    spriteStatus: [80, 208, 227, 229].includes(dex) ? 'SPRITECOLLAB' : 'BASE_SPECIES_PLACEHOLDER',
    balance: 'DRAFT', shinyStatus: [80, 208, 229].includes(dex) ? 'SPRITECOLLAB' : 'UNAVAILABLE',
    releaseReady: [80, 208, 227, 229].includes(dex), comingSoon: false
  }));
  // Owner 08.11.2026: Skarmory stays archived with the four other excluded forms; the released catalog is three forms,
  // and all three natives (Slowbro, Steelix, Houndoom) already sit in the playable allowlist.
  const forms = allForms.filter(form => [80, 208, 229].includes(form.dex));
  return Object.freeze({
    schema: 'mega-pack2/1', status: 'LOCAL_PRESENTATION_CANDIDATE',
    forms: Object.freeze(forms), archivedForms: Object.freeze(allForms.filter(form => !forms.includes(form))),
    byDex: Object.freeze(Object.fromEntries(forms.map(form => [form.dex, form]))),
    bannerDraft: Object.freeze({ status: 'DRAFT_NOT_ACTIVE', campaign: 'mega-pack2',
      guarantee: 600, shinyGuarantee: 1200, universalStone: 1500,
      poolGens: Object.freeze([1, 2]), counterPolicy: 'UNRESOLVED_NO_WRITES', choices: Object.freeze([100, 200, 500]) })
  });
})();
