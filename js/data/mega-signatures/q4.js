/* Q4 Mega signature rows: Mega Lopunny (428), Mega Lucario (448) and Mega Gallade (475). Append-only data for the shared G.MegaSignatures binding, same shape as the C6/C9 rows.
 * Each row binds only when G.PLAYER_MEGAS lists its form; in this tree these forms are boss and rift Megas only, so the rows stay inert
 * (the binding drops rows without a player form) and nothing about ownership, saves or availability changes here.
 * Base moves are the real G.startMoveOf values; damageTypes follow the ordered Mega form types.
 * Power is the single shared megaSignaturePower tuning; no per-form damage number. */
(() => {
  // Rows stay inert (native output unchanged) until the matching flag is exactly true; the flags file loads before this one.
  const rows = [
    Object.freeze({
      formKey: '428/f/0001', dex: 428, baseMoveId: 'tackle',
      signatureId: 'mega-signature-428', nameKey: 'megaSignature.428.name', descriptionKey: 'megaSignature.428.desc',
      effectId: 'mega-signature-428', damageTypes: Object.freeze(['normal', 'fighting']), tuning: 'megaSignaturePower'
    }),
    Object.freeze({
      formKey: '310/f/0001', dex: 310, baseMoveId: 'thunder-shock',
      signatureId: 'mega-signature-310', nameKey: 'megaSignature.310.name', descriptionKey: 'megaSignature.310.desc',
      effectId: 'mega-signature-310', damageTypes: Object.freeze(['electric']), tuning: 'megaSignaturePower'
    }),
    Object.freeze({
      formKey: '448/f/0001', dex: 448, baseMoveId: 'karate-chop',
      signatureId: 'mega-signature-448', nameKey: 'megaSignature.448.name', descriptionKey: 'megaSignature.448.desc',
      effectId: 'mega-signature-448', damageTypes: Object.freeze(['fighting', 'steel']), tuning: 'megaSignaturePower'
    }),
    Object.freeze({
      formKey: '475/f/0001', dex: 475, baseMoveId: 'confusion',
      signatureId: 'mega-signature-475', nameKey: 'megaSignature.475.name', descriptionKey: 'megaSignature.475.desc',
      effectId: 'mega-signature-475', damageTypes: Object.freeze(['psychic', 'fighting']), tuning: 'megaSignaturePower'
    })
  ].filter(row => G.MEGA_FLAGS?.['mega' + row.dex + 'V1'] === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
