# Mega 94 shadow-ball effect: reference-recipe port (no MATCH claimed)

- Look: the procedural recipe in `tools/mega-94-reference/recipe.js` (own code). It covers the charge, the chasing and growing ball with bolts and twinkles, the burst rings, the flash, the bolts, and eight small balls in a star. It follows a reference recipe that the owner approved for Mega moves. The internal report records the source.
- No captured reference pixels or reference files are shipped. Frames are baked by `tools/mega-94-reference-bake.cjs` (page `tools/mega-94-reference/bake.html`) in world pixels (scale 1) into the existing lazy pack names `signature-94-v73-frames.*`. The runtime hook `js/entities/mega-94-scene.js` is unchanged and still gated by the flag `mega94V73` (default OFF).
- Presentation only: no combat, damage, data, save, reward or resource logic. A Mega is a power boost plus a new sprite and animations, never a resource source.
