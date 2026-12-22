/* Mega 807 signature row: Plasma Fists on the existing native starting move (Thunder Shock). */
(() => {
  // Row stays inert (native cast unchanged) until mega807V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '807/f/0001', dex: 807, baseMoveId: 'thunder-shock',
      signatureId: 'mega-signature-807', nameKey: 'megaSignature.807.name', descriptionKey: 'megaSignature.807.desc',
      effectId: 'mega-signature-807', damageTypes: Object.freeze(['electric']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega807V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
