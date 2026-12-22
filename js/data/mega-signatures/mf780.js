/* Mega 780 signature row: Boomburst on the existing native starting move (Tackle). */
(() => {
  // Row stays inert (native cast unchanged) until mega780V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '780/f/0001', dex: 780, baseMoveId: 'tackle',
      signatureId: 'mega-signature-780', nameKey: 'megaSignature.780.name', descriptionKey: 'megaSignature.780.desc',
      effectId: 'mega-signature-780', damageTypes: Object.freeze(['normal', 'dragon']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega780V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
