# Mega 115 rock-slide effect: reference-recipe port (no MATCH claimed)

- Look: the procedural recipe in `tools/mega-115-reference/recipe.js` (own code). Six faceted boulders fall on enemy groups (shadow, danger ring, trail, impact dust, cracks, ground ring, chips, sparks, flash, crater and rubble). Then a small helper pops up next to the caster and throws four stones. It follows a reference recipe that the owner approved for Mega moves. The internal report records the source.
- No captured reference pixels or reference files are shipped. Frames are baked by `tools/mega-115-reference-bake.cjs` (page `tools/mega-115-reference/bake.html`) in world pixels (scale 1) into the existing lazy pack names `signature-115-v43-frames.*`. The runtime hook `js/entities/mega-115-scene.js` is unchanged.
- Presentation only: no combat, damage, data, save, reward or resource logic. A Mega is a power boost plus a new sprite and animations, never a resource source.
