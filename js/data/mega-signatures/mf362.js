/* Mega 362 signature row: shared tuning and the existing native starting move. */
(() => {
  // Row stays inert (native cast unchanged) until mega362V37 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '362/f/0001', dex: 362, baseMoveId: 'ice-beam',
      signatureId: 'mega-signature-362', nameKey: 'megaSignature.362.name', descriptionKey: 'megaSignature.362.desc',
      effectId: 'mega-signature-362', damageTypes: Object.freeze(['ice']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega362V37 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
