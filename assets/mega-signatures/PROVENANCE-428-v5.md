# Mega 428 bounce effect: reference-recipe port (no MATCH claimed)

- Look: the procedural recipe in `tools/mega-428-reference/recipe.js` (own code): crouch sparkles, four hops with ground rings, ear slashes and sparks, and the last-drop light columns. The airborne caster copy needs the live sprite and is not drawn. The recipe follows a reference recipe that the owner approved for Mega moves; the internal report records the source.
- No captured reference pixels or reference files are shipped. Frames are baked by `tools/mega-428-reference-bake.cjs` (page `tools/mega-428-reference/pack.html`) in world pixels (scale 1) into the lazy pack `signature-428-v5-frames.*` (135 frames at 30 Hz, 0.16 MB). The runtime hook `js/entities/mega-428-scene.js` is gated by the flag `mega428V3` (default OFF).
- The signature row (`js/data/mega-signatures/q4.js`) binds only when 428 becomes a player Mega form; in this tree it is a boss and rift Mega, so the row is inert.
- Presentation only: no combat, damage, data, save, reward or resource logic. A Mega is a power boost plus a new sprite and animations, never a resource source.
