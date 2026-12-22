# Mega 475 effect: reference-recipe port (no MATCH claimed)

- Look: the procedural recipe in `tools/mega-475-reference/recipe.js` (own code), one cast at max level against the foe positions of the reference track (`pack-cfg.json`). The caster tint needs the live sprite and is not drawn. The recipe follows a reference recipe that the owner approved for Mega moves.
- No captured reference pixels or reference files are shipped. Frames are baked by `tools/mega-475-reference-bake.cjs` (page `tools/mega-475-reference/pack.html`) in world pixels (scale 1) into the lazy pack `signature-475-v5-frames.*` (102 frames at 30 Hz, 3.4 s). The runtime hook `js/entities/mega-475-scene.js` is gated by the flag `mega475V3` (default OFF). The field dim is not in the pack; the hook draws it from the baked alpha table over the sprites.
- The signature row (`js/data/mega-signatures/q4.js`) binds only when the form becomes a player Mega; in this tree it is a boss and rift Mega, so the row is inert.
- Presentation only: no combat, damage, data, save, reward or resource logic. A Mega is a power boost plus a new sprite and animations, never a resource source.
