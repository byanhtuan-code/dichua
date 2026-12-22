/* Mega 701 signature row: Flying Press on the existing native starting move (Karate Chop). */
(() => {
  // Row stays inert (native cast unchanged) until mega701V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '701/f/0001', dex: 701, baseMoveId: 'karate-chop',
      signatureId: 'mega-signature-701', nameKey: 'megaSignature.701.name', descriptionKey: 'megaSignature.701.desc',
      effectId: 'mega-signature-701', damageTypes: Object.freeze(['fighting', 'flying']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega701V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
