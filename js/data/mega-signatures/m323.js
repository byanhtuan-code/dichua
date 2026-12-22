/* Mega 323 (Camerupt) signature row. Append-only data for the shared G.MegaSignatures binding, kept in its own file so the shipped C6/C9 rows stay untouched.
 * The base move is the real G.startMoveOf(323) value in this tree; damageTypes keep the ordered actual Mega form types. Power is the single shared megaSignaturePower tuning. */
(() => {
  // Row stays inert (native 323 cast unchanged) until mega323V1 is exactly true, same pattern as q4.js.
  const rows = [
    Object.freeze({
      formKey: '323/f/0001', dex: 323, baseMoveId: 'ember',
      signatureId: 'mega-signature-323', nameKey: 'megaSignature.323.name', descriptionKey: 'megaSignature.323.desc',
      effectId: 'mega-signature-323', damageTypes: Object.freeze(['fire', 'ground']), tuning: 'megaSignaturePower'
    })
  ].filter(row => G.MEGA_FLAGS?.mega323V1 === true);
  (G.MEGA_SIGNATURE_PARTS ||= []).push(...rows);
})();
