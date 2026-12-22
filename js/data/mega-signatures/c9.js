/* C9 Mega signature rows: Mewtwo Y, Slowbro, Steelix, Houndoom and Tyranitar.
 * Append-only data for the shared G.MegaSignatures binding. Base moves are the real G.startMoveOf(dex)
 * values in this tree; damageTypes keep the ordered actual Mega form types. No move definitions, ordinary
 * species, bosses, saves or ownership are changed. Power is the single shared megaSignaturePower tuning. */
(() => {
  const rows = [
    Object.freeze({
      formKey: '150/f/0002', dex: 150, baseMoveId: 'confusion',
      signatureId: 'mega-signature-150', nameKey: 'megaSignature.150.name', descriptionKey: 'megaSignature.150.desc',
      effectId: 'mega-signature-150', damageTypes: Object.freeze(['psychic']), tuning: 'megaSignaturePower'
    }),
    Object.freeze({
      formKey: '80/f/0002', dex: 80, baseMoveId: 'water-gun',
      signatureId: 'mega-signature-80', nameKey: 'megaSignature.80.name', descriptionKey: 'megaSignature.80.desc',
      effectId: 'mega-signature-80', damageTypes: Object.freeze(['water', 'psychic']), tuning: 'megaSignaturePower'
    }),
    Object.freeze({
      formKey: '208/f/0001', dex: 208, baseMoveId: 'metal-claw',
      signatureId: 'mega-signature-208', nameKey: 'megaSignature.208.name', descriptionKey: 'megaSignature.208.desc',
      effectId: 'mega-signature-208', damageTypes: Object.freeze(['steel', 'ground']), tuning: 'megaSignaturePower'
    }),
    Object.freeze({
      formKey: '229/f/0001', dex: 229, baseMoveId: 'bite',
      signatureId: 'mega-signature-229', nameKey: 'megaSignature.229.name', descriptionKey: 'megaSignature.229.desc',
      effectId: 'mega-signature-229', damageTypes: Object.freeze(['dark', 'fire']), tuning: 'megaSignaturePower'
    }),
    Object.freeze({
      formKey: '248/f/0001', dex: 248, baseMoveId: 'rock-throw',
      signatureId: 'mega-signature-248', nameKey: 'megaSignature.248.name', descriptionKey: 'megaSignature.248.desc',
      effectId: 'mega-signature-248', damageTypes: Object.freeze(['rock', 'dark']), tuning: 'megaSignaturePower'
    })
  ];
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
