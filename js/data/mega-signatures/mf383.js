/* Mega 383 signature row: shared tuning and the existing native starting move. */
(() => {
  // Row stays inert (native cast unchanged) until mega383V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '383/f/0001', dex: 383, baseMoveId: 'mud-shot',
      signatureId: 'mega-signature-383', nameKey: 'megaSignature.383.name', descriptionKey: 'megaSignature.383.desc',
      effectId: 'mega-signature-383', damageTypes: Object.freeze(['ground','fire']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega383V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
