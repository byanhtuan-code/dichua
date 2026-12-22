/* Mega signature data for the C6 forms (1.41.9a). Append-only rows for the shared
 * G.MEGA_SIGNATURE_PARTS registry owned by C3; this module does not bind runtime moves, damage,
 * registry validation or Pokédex UI. The base signature is G.Moves.startFor(DEX_BY[dex]) in the
 * exact base 5e946e6d: the species' first type selects its starting move. damageTypes is the
 * ordered Mega form typing (primary first); C3 owns the single DRAFT `megaSignaturePower` handle.
 * No per-form power numbers live here. */
(function () {
  const TUNING = 'megaSignaturePower';
  const rows = [
    Object.freeze({
      formKey: '6/f/0001',
      dex: 6,
      baseMoveId: 'ember',
      signatureId: 'mega-signature-6',
      nameKey: 'megaSignature.6.name',
      descriptionKey: 'megaSignature.6.desc',
      effectId: 'mega-signature-6',
      damageTypes: Object.freeze(['dragon', 'fire']),
      tuning: TUNING
    }),
    Object.freeze({
      formKey: '65/f/0001',
      dex: 65,
      baseMoveId: 'confusion',
      signatureId: 'mega-signature-65',
      nameKey: 'megaSignature.65.name',
      descriptionKey: 'megaSignature.65.desc',
      effectId: 'mega-signature-65',
      damageTypes: Object.freeze(['psychic']),
      tuning: TUNING
    }),
    Object.freeze({
      formKey: '94/f/0001',
      dex: 94,
      baseMoveId: 'shadow-ball',
      signatureId: 'mega-signature-94',
      nameKey: 'megaSignature.94.name',
      descriptionKey: 'megaSignature.94.desc',
      effectId: 'mega-signature-94',
      damageTypes: Object.freeze(['ghost', 'poison']),
      tuning: TUNING
    }),
    Object.freeze({
      formKey: '115/f/0001',
      dex: 115,
      baseMoveId: 'tackle',
      signatureId: 'mega-signature-115',
      nameKey: 'megaSignature.115.name',
      descriptionKey: 'megaSignature.115.desc',
      effectId: 'mega-signature-115',
      damageTypes: Object.freeze(['normal']),
      tuning: TUNING
    }),
    Object.freeze({
      formKey: '142/f/0001',
      dex: 142,
      baseMoveId: 'rock-throw',
      signatureId: 'mega-signature-142',
      nameKey: 'megaSignature.142.name',
      descriptionKey: 'megaSignature.142.desc',
      effectId: 'mega-signature-142',
      damageTypes: Object.freeze(['rock', 'flying']),
      tuning: TUNING
    })
  ];
  // Append-only provisional interface: C3 owns the loader, registry validation and final binding.
  G.MEGA_SIGNATURE_PARTS = G.MEGA_SIGNATURE_PARTS || [];
  G.MEGA_SIGNATURE_PARTS.push(...rows);
})();
