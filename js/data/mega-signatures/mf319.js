(() => {
  // Legacy row: inert (native cast unchanged) until mega319V1 is exactly true, even if megaExtraForms adds 319 to PLAYER_MEGAS.
  if (G.MEGA_FLAGS?.mega319V1 !== true) return;
  (G.MEGA_SIGNATURE_PARTS ||= []).push(Object.freeze({
    formKey: '319/f/0001', dex: 319, baseMoveId: 'water-gun',
    signatureId: 'mega-signature-319', nameKey: 'megaSignature.319.name', descriptionKey: 'megaSignature.319.desc',
    effectId: 'mega-signature-319', damageTypes: Object.freeze(['water', 'dark']), tuning: 'megaSignaturePower'
  }));
})();
