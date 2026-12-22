/* Mega 382 signature row: shared tuning and the existing native starting move. */
(() => {
  // Row stays inert (native cast unchanged) until mega382V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '382/f/0001', dex: 382, baseMoveId: 'water-gun',
      signatureId: 'mega-signature-382', nameKey: 'megaSignature.382.name', descriptionKey: 'megaSignature.382.desc',
      effectId: 'mega-signature-382', damageTypes: Object.freeze(['water']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega382V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
