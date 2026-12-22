/* Mega signature row for the extra form dex 319 (wiring M2b; the 227 row/scene/pack are lane A's accepted mf227/mega-227-scene). Each row is registered only while its own release flag
 * (G.MEGA_FLAGS.mega319V1 / mega227V1, default false) is exactly true. The form itself becomes eligible only through the extra-forms
 * gate (js/data/mega-extra-forms*.js, server list MEGA_EXTRA_FORMS, empty by default); without it G.MegaSignatures.list() drops the row
 * because the form is not in G.PLAYER_MEGAS. Base moves are the real G.startMoveOf(dex) values; damageTypes are the ordered Mega form types
 * G.MegaSignatures.types derives (319: scene palette water + accent dark, committed by the extra-forms client; 227: pack2 steel, flying).
 * Power is the single shared megaSignaturePower tuning. */
(() => {
  const row = (dex, formKey, baseMoveId, damageTypes) => Object.freeze({
    formKey, dex, baseMoveId, signatureId: 'mega-signature-' + dex,
    nameKey: 'megaSignature.' + dex + '.name', descriptionKey: 'megaSignature.' + dex + '.desc',
    effectId: 'mega-signature-' + dex, damageTypes: Object.freeze(damageTypes), tuning: 'megaSignaturePower'
  });
  const rows = [
    [319, 'mega319V1', '319/f/0001', 'water-gun', ['water', 'dark']]
  ].filter(([, flag]) => G.MEGA_FLAGS?.[flag] === true).map(([dex, , key, move, types]) => row(dex, key, move, types));
  if (rows.length) (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
