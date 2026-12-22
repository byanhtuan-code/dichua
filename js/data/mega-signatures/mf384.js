/* Mega 384 signature row: shared tuning and the existing native starting move. */
(() => {
  // Row stays inert (native cast unchanged) until mega384V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '384/f/0001', dex: 384, baseMoveId: 'dragon-rage',
      signatureId: 'mega-signature-384', nameKey: 'megaSignature.384.name', descriptionKey: 'megaSignature.384.desc',
      effectId: 'mega-signature-384', damageTypes: Object.freeze(['dragon','flying']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega384V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
