# Mega Pack 2 placeholder assets

These seven SVG files are original geometric stand-ins, not character artwork. Every file visibly says PLACEHOLDER and has a 1248 by 1248 transparent canvas for the existing MegaSequence loader. No external character image, code or font was downloaded for them.

The catalog is `js/data/mega-pack2.js`; scene recipes are `js/data/mega-pack2-scenes.js`. These records do not grant a form or register missing creature sheets. The production player allowlist, boss pool, limited banner configuration, saves, rewards and server remain unchanged. Current game activation cannot select these seven new player forms. The separate gallery supplies a synthetic allowlist and a nonpersistent commit callback only inside its isolated iframe fixtures.

The existing Steelix and Houndoom form sheets and all prior notices remain untouched. Five other forms use explicitly labelled base-species sheets in the gallery only. Do not copy that fallback into the production sprite registry. Do not replace existing sheets from the artist's reserve prompts.

Owner images are pending. The artist package is at `local-source-a726036b74e9da26a7e8`, report SHA256 `612942a44dea1eef316e35af48e0ad3fac41dce5e5ac00736a0c4ec89eda9e53`. Sprite geometry proposals and shiny palettes are DRAFT. Register actual metadata only after image acceptance. Preserve image provenance and mandatory artist notices.

Signature moves add bounded cast cosmetics to the existing learned native move. They do not grant a move, modify damage or timing, or affect co-op/duel casts. Full evolved-move behavior and mechanical improvements are not implemented. No new gameplay dictionary strings were added; localization and pinned-source glue belong to C2.

Local checks: `node tests/mega-pack2.node.cjs`, `node tests/mega-pack2-combat.node.cjs`. The gallery generator is `node tools/mega-pack2-gallery.cjs <output-html>`; it is not a game build and writes no release artifacts. Browser verification requires an installed Playwright package in `PLAYWRIGHT_MODULE` and its browser: `PLAYWRIGHT_MODULE=<module> node tests/mega-pack2-gallery.browser.cjs <gallery-html> <evidence-directory>` (the `*.browser.cjs` lane; see `tests/BROWSER-LANE.md`).

The required license gate currently rejects the changed pinned combat layer. Do not weaken it. C2 must provide the exact reviewed glue before integration; no release or global PASS is claimed. No-foreign-refs additionally needs the existing acorn dependency available to its Node process.
