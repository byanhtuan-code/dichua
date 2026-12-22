/* Mega 254 signature row: Solar Blade on the existing native starting move (Vine Whip). */
(() => {
  // Row stays inert (native cast unchanged) until mega254V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '254/f/0001', dex: 254, baseMoveId: 'vine-whip',
      signatureId: 'mega-signature-254', nameKey: 'megaSignature.254.name', descriptionKey: 'megaSignature.254.desc',
      effectId: 'mega-signature-254', damageTypes: Object.freeze(['grass', 'dragon']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega254V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
