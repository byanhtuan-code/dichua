/* Mega signature rows for dex 303, 334, 354, 359, 380 and 381 (wiring M2).
 * Each row is registered only while its own release flag is exactly true (G.MEGA_FLAGS, js/data/mega-release-flags.js,
 * default false), so with the flag off the shared binding sees nothing and the native start move is untouched.
 * Base moves are the real G.startMoveOf(dex) values; damageTypes are the ordered actual Mega form types
 * (G.MEGA_SCENE palette then accent, as G.MegaSignatures.types derives them). Power is the single shared
 * megaSignaturePower tuning (no per-form multiplier). No move definitions, species, saves or ownership change. */
(() => {
  const row = (dex, formKey, baseMoveId, damageTypes) => Object.freeze({
    formKey, dex, baseMoveId, signatureId: 'mega-signature-' + dex,
    nameKey: 'megaSignature.' + dex + '.name', descriptionKey: 'megaSignature.' + dex + '.desc',
    effectId: 'mega-signature-' + dex, damageTypes: Object.freeze(damageTypes), tuning: 'megaSignaturePower'
  });
  const rows = [
    [303, 'mega303V1', '303/f/0001', 'metal-claw', ['steel', 'fairy']],
    [334, 'mega334V1', '334/f/0001', 'dragon-rage', ['dragon', 'fairy']],
    [354, 'mega354V1', '354/f/0001', 'shadow-ball', ['ghost']],
    [359, 'mega359V1', '359/f/0001', 'bite', ['dark']],
    [380, 'mega380V1', '380/f/0001', 'dragon-rage', ['dragon', 'psychic']],
    [381, 'mega381V1', '381/f/0001', 'dragon-rage', ['dragon', 'psychic']]
  ].filter(([, flag]) => G.MEGA_FLAGS?.[flag] === true).map(([dex, , key, move, types]) => row(dex, key, move, types));
  if (rows.length) (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
