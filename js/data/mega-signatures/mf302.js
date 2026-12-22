(() => {
  if (G.MEGA_FLAGS?.mega302V1 !== true) return;
  (G.MEGA_SIGNATURE_PARTS ||= []).push(Object.freeze({
    formKey: '302/f/0001', dex: 302, baseMoveId: 'bite',
    signatureId: 'mega-signature-302', nameKey: 'megaSignature.302.name', descriptionKey: 'megaSignature.302.desc',
    effectId: 'mega-signature-302', damageTypes: Object.freeze(['dark', 'ghost']), tuning: 'megaSignaturePower'
  }));
})();
