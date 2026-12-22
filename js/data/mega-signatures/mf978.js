/* Mega 978 signature row: Taunt on the existing native starting move (Dragon Rage). */
(() => {
  // Row stays inert (native cast unchanged) until mega978V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '978/f/0003', dex: 978, baseMoveId: 'dragon-rage',
      signatureId: 'mega-signature-978', nameKey: 'megaSignature.978.name', descriptionKey: 'megaSignature.978.desc',
      effectId: 'mega-signature-978', damageTypes: Object.freeze(['dragon', 'water']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega978V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
