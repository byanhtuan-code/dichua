/* Limited Mega banner, owner decision 07.11.2026: only the ten production R4 forms as new targets, one lifetime pull counter and
 * three guarantees on that counter — 600 pulls for the normal form of the selected Mega, 1200 for its shiny form,
 * 1500 for a universal Mega stone (the normal form of any available Mega, kept while all are open). Every 100,
 * 200 and 500 pulls also grant a free choice of a Rare, Epic or Legendary species from the banner pool; the choice
 * is a receipt exactly once, and unused choices, like unused stones, survive the window. This file is the only
 * tuning source; the counter, receipts and ownership live in js/systems/limited-mega.js. Art paths point at the
 * cleaned owner art copied from the project art delivery (2026-11-04, clean; 1600x900 banner and 1248x1248 square,
 * byte-identical, hashes in tests/limited-art.node.mjs). The Pages Function imports this file to answer with the
 * fingerprint of these thresholds, so the same numbers are never written twice. */
(function (root) {
  // Retained ownership/stone/legacy-target lookup is deliberately separate from banner admission.
  const legacyForms = Object.freeze((root.MEGA_PACK3_RELEASE || []).map(({ id, dex, key, kind, art, regionId }) =>
    Object.freeze({ id, dex, key, kind, regionId, banner: art, square: art })));
  root.LIMITED_MEGA = Object.freeze({
    legacyForms,
    banner: 'limited',
    duplicateNormal: 'regional-stone/1',
    guarantee: 600,
    shinyGuarantee: 1200,
    universalStone: 1500,
    poolGens: Object.freeze([1, 2]),
    picks: Object.freeze([
      Object.freeze({ every: 100, rarity: 3 }),
      Object.freeze({ every: 200, rarity: 4 }),
      Object.freeze({ every: 500, rarity: 5 })
    ]),
    forms: Object.freeze([
      Object.freeze({ id: 'charizard-x', dex: 6, key: '6/f/0001', regionId: 'kanto', kind: 'megaX',
        banner: 'assets/limited/mega-charizard-x-banner.png', square: 'assets/limited/mega-charizard-x.png' }),
      Object.freeze({ id: 'alakazam', dex: 65, key: '65/f/0001', regionId: 'kanto', kind: 'mega',
        banner: 'assets/limited/mega-alakazam-banner.png', square: 'assets/limited/mega-alakazam.png' }),
      Object.freeze({ id: 'kangaskhan', dex: 115, key: '115/f/0001', regionId: 'kanto', kind: 'mega',
        banner: 'assets/limited/mega-kangaskhan-banner.png', square: 'assets/limited/mega-kangaskhan.png' }),
      Object.freeze({ id: 'aerodactyl', dex: 142, key: '142/f/0001', regionId: 'kanto', kind: 'mega',
        banner: 'assets/limited/mega-aerodactyl-banner.png', square: 'assets/limited/mega-aerodactyl.png' }),
      Object.freeze({ id: 'mewtwo-y', dex: 150, key: '150/f/0002', regionId: 'kanto', kind: 'megaY',
        banner: 'assets/limited/mega-mewtwo-y-banner.png', square: 'assets/limited/mega-mewtwo-y.png' }),
      Object.freeze({ id: 'tyranitar', dex: 248, key: '248/f/0001', regionId: 'johto', kind: 'mega',
        banner: 'assets/limited/mega-tyranitar-banner.png', square: 'assets/limited/mega-tyranitar.png' }),
      Object.freeze({ id: 'gengar', dex: 94, key: '94/f/0001', regionId: 'kanto', kind: 'mega',
        banner: 'assets/limited/mega-gengar-banner.png', square: 'assets/limited/mega-gengar.png' }),
      ...[[80, 'slowbro', '0002'], [208, 'steelix', '0001'], [229, 'houndoom', '0001']].map(([dex, id, form]) =>
        Object.freeze({ id, dex, key: dex + '/f/' + form, regionId: dex === 80 ? 'kanto' : 'johto', kind: 'mega',
          banner: 'assets/mega/pack2/' + id + '-owner.png', square: 'assets/mega/pack2/' + id + '-owner.png' }))
    ])
  });
  root.LimitedTargetPolicy = Object.freeze({
    allows(previous, incoming) {
      const key = incoming?.limitedMega?.selected;
      if (key == null) return true; // Omission preserves the existing same-line merge contract.
      if (root.LIMITED_MEGA.forms.some(f => f.key === key)) return true;
      return !!previous && Number(previous.created) === Number(incoming.created) &&
        previous.limitedMega?.selected === key && legacyForms.some(f => f.key === key);
    }
  });
})(typeof G !== 'undefined' ? G : globalThis);
