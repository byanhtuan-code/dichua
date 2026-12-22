/* Mega 491 signature row: Nightmare on the existing native starting move (Bite). */
(() => {
  // Row stays inert (native cast unchanged) until mega491V1 is exactly true.
  const rows = [
    Object.freeze({
      formKey: '491/f/0002', dex: 491, baseMoveId: 'bite',
      signatureId: 'mega-signature-491', nameKey: 'megaSignature.491.name', descriptionKey: 'megaSignature.491.desc',
      effectId: 'mega-signature-491', damageTypes: Object.freeze(['dark']), tuning: 'megaSignaturePower'
    })
  ].filter(() => G.MEGA_FLAGS?.mega491V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
