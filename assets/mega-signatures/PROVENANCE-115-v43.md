# Mega 115 rock-slide effect, v43 look (Controller v6 PASS_WITH_NOTES on the offline composite, PORT NOW; recapture from this port is the next gate)

- Look: `clip-v43.mjs` (pixelfx painter core plus original PokeTide rock-slide recipes: grey-brown ring on each impact, brown-grey dust puffs, rubble chunks, a white impact flash on the first two frames). Frames baked offline by `tools/mega-115-bake.mjs`, one painter pixel per image pixel (the game scales it with smoothing off).
- Runtime: `js/entities/mega-115-scene.js` plays the baked frame pack (`signature-115-v43-frames.bin`/`.json`, lazy-loaded on the first cast, 1.2 MB); nothing is painted at run time. Source file hashes and pack hashes: `signature-115-v43.manifest.json`.
- Scene hook wraps `G.MegaSignatureFX` for the effect id `mega-signature-115` only; the shipped `mega-signature-fx.js` is byte-identical. Calm / reduced motion and ghost casts use the base path.
- Presentation only: no combat, damage, data, save, reward or resource logic; no flag is touched. A Mega is a power boost plus a new sprite and animations, never a resource source.
