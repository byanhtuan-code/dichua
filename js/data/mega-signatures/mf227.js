(() => {
  // Registered only while mega227V1 is exactly true, so the extra-forms list alone never activates the signature.
  if (G.MEGA_FLAGS?.mega227V1 !== true) return;
  (G.MEGA_SIGNATURE_PARTS ||= []).push(Object.freeze({
    formKey: '227/f/0001', dex: 227, baseMoveId: 'metal-claw',
    signatureId: 'mega-signature-227', nameKey: 'megaSignature.227.name', descriptionKey: 'megaSignature.227.desc',
    effectId: 'mega-signature-227', damageTypes: Object.freeze(['steel', 'flying']), tuning: 'megaSignaturePower'
  }));
})();
