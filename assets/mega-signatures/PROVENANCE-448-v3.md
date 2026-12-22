# Mega 448 effect: reference-recipe port (no MATCH claimed)

- Look: the procedural recipe in `tools/mega-448-reference/recipe.js` (own code), one cast at max level against the foe positions of the reference track (`pack-cfg.json`). The caster tint needs the live sprite and is not drawn. The recipe follows a reference recipe that the owner approved for Mega moves.
- No captured reference pixels or reference files are shipped. Frames are baked by `tools/mega-448-reference-bake.cjs` (page `tools/mega-448-reference/pack.html`) in world pixels (scale 1) into the lazy pack `signature-448-v3-frames.*` (96 frames at 30 Hz, 3.2 s). The runtime hook `js/entities/mega-448-scene.js` is gated by the flag `mega448V3` (default OFF).
- The signature row (`js/data/mega-signatures/q4.js`) binds only when the form becomes a player Mega; in this tree it is a boss and rift Mega, so the row is inert.
- Presentation only: no combat, damage, data, save, reward or resource logic. A Mega is a power boost plus a new sprite and animations, never a resource source.
