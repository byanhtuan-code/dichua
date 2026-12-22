# Mega 142 rock-blast effect: reference-recipe port (no MATCH claimed)

- Look: the procedural recipe in `tools/mega-142-reference/recipe.js` (own code). Spiked rocks with a ghost trail and dust, hit flashes, sparks and chips, bounce arcs and a shatter at the end. It follows a reference recipe that the owner approved for Mega moves; the internal report records the source.
- No captured reference pixels or reference files are shipped. Frames are baked by `tools/mega-142-reference-bake.cjs` (page `tools/mega-142-reference/bake.html`) in world pixels (scale 1) into the lazy pack `signature-142-v1-frames.*`. The runtime hook `js/entities/mega-142-scene.js` is gated by the flag `mega142V1` (default OFF).
- Presentation only: no combat, damage, data, save, reward or resource logic. A Mega is a power boost plus a new sprite and animations, never a resource source.
