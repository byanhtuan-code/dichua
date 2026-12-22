/* Mega 719 signature row: shared tuning and the existing native starting move. */
(() => {
  // Row stays inert (native cast unchanged) until mega719V1 (Jewel Rain) or mega719V2 (Diamond Storm) is exactly true.
  // With mega719V2 on, the row carries the Diamond Storm name and description (keys megaSignature.719.v2.*).
  const v2 = G.MEGA_FLAGS?.mega719V2 === true;
  const rows = [
    Object.freeze({
      formKey: '719/f/0001', dex: 719, baseMoveId: 'rock-throw',
      signatureId: 'mega-signature-719', nameKey: v2 ? 'megaSignature.719.v2.name' : 'megaSignature.719.name',
      descriptionKey: v2 ? 'megaSignature.719.v2.desc' : 'megaSignature.719.desc',
      effectId: 'mega-signature-719', damageTypes: Object.freeze(['rock','fairy']), tuning: 'megaSignaturePower'
    })
  ].filter(() => v2 || G.MEGA_FLAGS?.mega719V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
