# Mega 248 crunch effect: reference-recipe port (no MATCH claimed)

- Look: procedural recipe in `tools/mega-248-reference/recipe.js` (own code). The timings, palettes, jaw and teeth cell-grid generator, throat, eyes, orbit puffs, target ring, crater, cracks, rock rings and debris follow a reference recipe that the owner approved for Mega moves. The internal report records the source; no name of it appears here.
- No captured reference pixels or reference files are shipped. Every frame is drawn by `recipe.js` and baked by `tools/mega-248-reference-bake.cjs` (page `tools/mega-248-reference/bake.html`) in world pixels (scale 1). The game camera upscales them with nearest neighbour.
- Runtime: `js/entities/mega-248-scene.js` (unchanged) plays the lazy frame pack `signature-248-v46-frames.bin`/`.json`. Source hashes and pack hashes: `signature-248-v46.manifest.json`.
- The scene hook wraps `G.MegaSignatureFX` for the effect id `mega-signature-248` only. The shipped `mega-signature-fx.js` is byte-identical. Calm / reduced motion and ghost casts use the base path.
- Presentation only: no combat, damage, data, save, reward or resource logic. A Mega is a power boost plus a new sprite and animations, never a resource source. Tyranitar form sprites keep their SpriteCollab notices in `CREDITS.md`.
