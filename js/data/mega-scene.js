/* Mega Evolution scene template (presentation data only; js/ui/mega-evolution-fx.js reads it and never names a species).
 * One record per player Mega form:
 *   dex, form  -> the G.MEGAS entry (key = dex + '/f/' + form)
 *   kind       -> mega | megaX | megaY | primal, as in G.MEGAS
 *   titleKind  -> dictionary key of the title: 'mega.' + kind ("Mega {0}", "Mega {0} X", "Mega {0} Y", "Primal {0}"),
 *                 split at {0} into a small prefix row and a large name row, so every language keeps its word order
 *   nameKey    -> species name passed through G.T (the dictionary name of G.DEX_BY[dex])
 *   art        -> 1248x1248 RGBA owner art with a transparent field; null = not ready: the scene is skipped and the
 *                 native Mega activates exactly as before. Placeholder art is never stored here.
 *   shinyArt   -> optional shiny version of that art (same rules); used only when the player's partner is shiny and the
 *                 field is set, otherwise art. Empty for every form today.
 *   palette    -> type whose G.VFX.PAL ramp colors the band, glow and reveal
 *   accent     -> type whose light step colors the band edge, rim and suffix (same as palette: its own light step)
 *   focus      -> art point [0..1, 0..1] the pixel reveal starts from and the band rays aim at
 *   lift       -> optional lift height in screen px (default 64, capped at 15% of the screen height)
 *   fade       -> optional [from, to] art-height fractions: a soft bottom edge for a source cropped across the subject */
G.MEGA_SCENE = (() => {
  const entry = (dex, form, kind, art, palette, accent, focus) => Object.freeze({ dex, form, kind, titleKind: 'mega.' + kind,
    nameKey: dex, art, shinyArt: null, palette, accent, focus: Object.freeze(focus) });
  return Object.freeze({
    94: entry(94, '0001', 'mega', 'assets/mega/gengar-owner.png', 'ghost', 'poison', [0.62, 0.45]),
    // Charizard X (6): clean-charizard-v2 (05.11) completes the source-cut right wing, so the fit is about 3 % smaller and
    // the body sits left of the wider alpha box; the focus follows the head, measured at x 0.42 in that art.
    6: entry(6, '0001', 'megaX', 'assets/mega/charizard-x-owner.png', 'dragon', 'fire', [0.42, 0.35]),
    65: entry(65, '0001', 'mega', 'assets/mega/alakazam-owner.png', 'psychic', 'psychic', [0.5, 0.3]),
    248: entry(248, '0001', 'mega', 'assets/mega/tyranitar-owner.png', 'rock', 'dark', [0.55, 0.3]),
    // Kangaskhan (115): artwork supplied by the owner, made by a contributor who granted permission (clean-v2, 05.11);
    // the full figure, no crop and no fade.
    115: entry(115, '0001', 'mega', 'assets/mega/kangaskhan-owner.png', 'normal', 'normal', [0.5, 0.3]),
    142: entry(142, '0001', 'mega', 'assets/mega/aerodactyl-owner.png', 'rock', 'flying', [0.55, 0.35]),
    150: entry(150, '0002', 'megaY', 'assets/mega/mewtwo-y-owner.png', 'psychic', 'psychic', [0.5, 0.3])
  });
})();
