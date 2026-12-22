# Mega signature VFX

Original effect recipes and runtime: PokeTide VFX, 2026.
Baked with the retained pixelfx snapshot; no Patch Pixel font or upstream runtime is included.
Tool and technique attribution: Patch and Hugo Duprez.

MIT License

Copyright (c) 2026 Patch
Copyright (c) 2026 Hugo Duprez

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Mega 428 bounce (reference-recipe port)

The effect is our own procedural code, `tools/mega-428-reference/recipe.js`. Its recipe follows a reference that the owner approved for Mega moves. Internal provenance is kept in the project reports. No third-party pixels or files are included.

## Mega 448 aura sphere (reference-recipe port)

The effect is our own procedural code, `tools/mega-448-reference/recipe.js`. Its recipe follows a reference that the owner approved for Mega moves. Internal provenance is kept in the project reports. No third-party pixels or files are included.

## Mega 475 psycho cut (reference-recipe port)

The effect is our own procedural code, `tools/mega-475-reference/recipe.js`. Its recipe follows a reference that the owner approved for Mega moves. Internal provenance is kept in the project reports. No third-party pixels or files are included.

## Mega 254 solar blade (own PokeTide effect)

The effect is original PokéTide effect code and art: `tools/mega-254-art/recipe.js` draws every clip in the signature-254-v1 pack, designed from the move description and the game's own palette, and `js/entities/mega-254-scene.js` places the clips and the caster's own sprite at run time. The joint burst clip is the original recipe `tools/mega-254-art/solar-burst.js`, rendered offline with the pixelfx core (https://github.com/patch-gg/pixelfx, MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez; full license in THIRD_PARTY/pixelfx); no pixelfx code ships with the game. No reference-derived or third-party pixels or files are included. Existing project and artist notices remain unchanged.

## Mega 491 nightmare (own PokeTide effect)

The effect is original PokéTide effect code and art: the clips in the signature-491-v1 pack (the ink spill at the caster's feet, the spectral hands on each grabbed foe and the dread mark) are the original recipes `tools/mega-491-art/nightmare-spill.js`, `nightmare-hands.js` and `nightmare-mark.js`, designed from the move description, rendered offline by `tools/mega-491-bake.cjs` with the pixelfx core (https://github.com/patch-gg/pixelfx, MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez; full license in THIRD_PARTY/pixelfx); no pixelfx code ships with the game. The ink pool is drawn at run time by `js/entities/mega-491-scene.js`, which also places the clips. No reference-derived or third-party pixels or files are included. Existing project and artist notices remain unchanged.

## Mega 701 flying press (own PokeTide effect)

The effect is original PokéTide effect code and art: the clips in the signature-701-v1 pack (the cape tornado, the wind cut on each foe it hits and the landing) are the original recipes `tools/mega-701-art/press-twister.js`, `press-gust.js` and `press-slam.js`, designed from the move description, rendered offline by `tools/mega-701-bake.cjs` with the pixelfx core (https://github.com/patch-gg/pixelfx, MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez; full license in THIRD_PARTY/pixelfx); no pixelfx code ships with the game. `js/entities/mega-701-scene.js` places the clips and draws the caster's own sprite spinning in the tornado, the leap and the landing at run time. No reference-derived or third-party pixels or files are included. Existing project and artist notices remain unchanged.

## Mega 6 blast burn (own procedural module)

The effect is our own procedural code, `js/entities/mega-6-effect-d.mjs`, drawn at run time with no baked or third-party pixels. Internal provenance is kept in the project reports.

## Mega 310 lightning fang (own recipe, game sprite)

The effect is our own procedural code, `tools/mega-310-reference/recipe.js`, baked over the game's own caster sprite (assets/pokemon/310). No reference-derived sprites or pixels are included.

## Mega 208 accepted gameplay variant

The signature-208-c145-frames pack is a lossless copy of the owner-selected procedural v10 effect. It uses the project's own crystal-rain recipe and pixel maps; no captured reference pixels or character sprites are included. Existing project and artist notices remain unchanged. The gameplay collision data is derived from this same accepted ground painting, not a larger invisible hit area.

## Mega 780 boomburst (PokeTide effect on pixelfx library effects)

The clips in the signature-780-v1 pack are rendered offline by `tools/mega-780-bake.cjs` from the effect files in `tools/mega-780-art/`, which wrap, recolour to Drampa's ramp and cut these pixelfx library effects (https://github.com/patch-gg/pixelfx, MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez; full license in THIRD_PARTY/pixelfx): the deep breath wraps arcane/spell-charge; each wave's burst wraps impacts/ground-slam, with scifi/emp-blast added on the second wave and arcane/mana-burst on the third; the hit pops wrap impacts/blunt-hit and, on the last wave, impacts/crit-hit; the stun sparks wrap status/stunned. The glass crack is the original recipe `tools/mega-780-art/glass-crack.js` on the pixelfx core. No pixelfx code ships with the game. `js/entities/mega-780-scene.js` draws the sound rings at run time from the game's own palette and places the clips. No reference-derived or third-party pixels or files other than these pixelfx renders are included. Existing project and artist notices remain unchanged.

## Mega 807 plasma fists (PokeTide effect on pixelfx lightning)

The clips in the signature-807-v1 pack (bolt form, punch zap, trail burst, bolt return, dash arc) are rendered offline by `tools/mega-807-bake.cjs` from the effect files in `tools/mega-807-art/` on the pixelfx core and its blue lightning effects (https://github.com/patch-gg/pixelfx, MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez; full license in THIRD_PARTY/pixelfx): the punch zap wraps pixelfx lightning/zap-hit, the trail burst wraps pixelfx lightning/thunderclap, and the dash arc and bolts use the pixelfx bolt inking, all in its electric palette. No pixelfx code ships with the game. `js/entities/mega-807-scene.js` places the clips, turns them along the dash and uses the caster's own sprite at run time. No reference-derived or third-party pixels or files other than these pixelfx renders are included. Existing project and artist notices remain unchanged.

## Mega 691 poison powder (own PokeTide effect)

The effect is original PokéTide effect code and art: the clips in the signature-691-v1 pack (cloud gather, storm cloud, acid downpour hit, drop splash, poison bubbles) are the original recipes in `tools/mega-691-art/`, designed from the move description and the game's own palette and rendered offline with the pixelfx core (https://github.com/patch-gg/pixelfx, MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez; full license in THIRD_PARTY/pixelfx) by `tools/mega-691-bake.cjs`; no pixelfx code ships with the game. `js/entities/mega-691-scene.js` places the clips and draws the acid rain streaks and the floor wash at run time. No reference-derived or third-party pixels or files are included. Existing project and artist notices remain unchanged.

## Mega 978 taunt (own PokeTide effect)

The effect is original PokéTide effect code and art: `js/entities/mega-978-scene.js` draws the three jeering fish, the anger marks, the pile mark and the rush streaks at run time, designed from the move description; the fish reuse the base Tatsugiri Idle sheet already in the game (`assets/pokemon/978/`, SpriteCollab, see the main CREDITS.md), recoloured at run time. The pile crash, fish bumper and water-and-dragon blow clips in the signature-978-v1 pack are the original recipes `tools/mega-978-art/pile-crash.js`, `tools/mega-978-art/bumper.js` and `tools/mega-978-art/water-blow.js`, rendered offline by `tools/mega-978-bake.cjs` with the pixelfx core (https://github.com/patch-gg/pixelfx, MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez; full license in THIRD_PARTY/pixelfx); no pixelfx code ships with the game. No reference-derived or third-party pixels or files are included in the pack. Existing project and artist notices remain unchanged.

## Mega 719 diamond storm (own PokeTide effect)

The effect is original PokéTide effect code and art: the clips in the signature-719-v2 pack (storm aura, diamond shatter) are the original recipes in `tools/mega-719-art/`, designed from the move description and the game's own palette and rendered offline with the pixelfx core (https://github.com/patch-gg/pixelfx, MIT, Copyright (c) 2026 Patch, Copyright (c) 2026 Hugo Duprez; full license in THIRD_PARTY/pixelfx) by `tools/mega-719-bake.cjs`; no pixelfx code ships with the game. `js/entities/mega-719-storm-scene.js` places the clips and draws the own pixel diamonds and their trails at run time. No reference-derived or third-party pixels or files are included. Existing project and artist notices remain unchanged.
