# Mega 229 fire effect, v42 look (Controller v5 PASS_WITH_NOTES on the offline composite; recapture from this port is the next gate)

- Look: stand `mf229-bake-v42.html` (project art) (fire-fang native renderer + hand-written v42 overlay layers: t0 white puffs, t6 mounds, t12 stack, t18 pile, t24 streaks, t36 bells, t48 white mass, t72 crater and burst). Frames baked offline by `tools/mega-229-bake.cjs`.
- Runtime: `js/entities/mega-229-scene.js` plays the baked frame pack (`signature-229-v42-frames.bin`/`.json`); nothing is painted at run time. Source file hashes and pack hashes: `signature-229-v42.manifest.json`.
- Scene hook wraps `G.MegaSignatureFX` for the effect id `mega-signature-229` only; the shipped `mega-signature-fx.js` is byte-identical. Calm / reduced motion and ghost casts use the base path.
- Presentation only: no combat, damage, data, save, reward or resource logic. A Mega is a power boost plus a new sprite and animations, never a resource source. Houndoom form sprites keep their SpriteCollab notices in `CREDITS.md`.
