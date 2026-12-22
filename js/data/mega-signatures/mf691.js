/* Mega 691 signature row: Poison Powder on the existing native starting move (Sludge). */
(() => {
  // Row stays inert (native cast unchanged) until mega691V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '691/f/0001', dex: 691, baseMoveId: 'sludge',
      signatureId: 'mega-signature-691', nameKey: 'megaSignature.691.name', descriptionKey: 'megaSignature.691.desc',
      effectId: 'mega-signature-691', damageTypes: Object.freeze(['poison', 'dragon']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega691V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
