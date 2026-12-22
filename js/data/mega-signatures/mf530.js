/* Mega 530 signature row: shared tuning and the existing native starting move. */
(() => {
  // Row stays inert (native cast unchanged) until mega530V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '530/f/0001', dex: 530, baseMoveId: 'mud-shot',
      signatureId: 'mega-signature-530', nameKey: 'megaSignature.530.name', descriptionKey: 'megaSignature.530.desc',
      effectId: 'mega-signature-530', damageTypes: Object.freeze(['ground', 'steel']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega530V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
