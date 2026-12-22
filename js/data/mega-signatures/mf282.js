/* Mega 282 signature row: shared tuning and the existing native starting move. */
(() => {
  // Row stays inert (native cast unchanged, as on prod 483ea78f) until mega282V1 is exactly true (owner 17.11: 282 ships OFF until the owner's OK).
  const rows = [
    Object.freeze({
      formKey: '282/f/0001', dex: 282, baseMoveId: 'confusion',
      signatureId: 'mega-signature-282', nameKey: 'megaSignature.282.name', descriptionKey: 'megaSignature.282.desc',
      effectId: 'mega-signature-282', damageTypes: Object.freeze(['psychic', 'fairy']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega282V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
