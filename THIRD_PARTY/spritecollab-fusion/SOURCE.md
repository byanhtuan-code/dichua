# Fusion SpriteCollab provenance

Official source: https://github.com/PMDCollab/SpriteCollab/tree/fe0060deb5c4d12385a2a779cbebb5baeb2bee38

Fetched 17 November 2026 from official GitHub API directory listings and SHA-pinned raw.githubusercontent.com/PMDCollab/SpriteCollab URLs only. No Discord links were fetched. `upstream-sha256.json` pins all 538 unmodified source files (6,057,751 bytes), including 12 credits.txt files, credit_names.txt, and all three license texts. The optional tracker excerpt is omitted from this distribution.

Reproduce offline: `python tools/import-fusion-skins.py` (Pillow required). `tools/fetch_sprites.py` is the unchanged existing historical form pipeline preserved at the repository-relative path tools/fetch_sprites.py; SHA256 4dfde04c98ed717b0098c6686e1ff2939f5723e84045584a03a8bf8de7e35740. The recipe replaces its network fetch with retained source reads. No upstream code was executed.

All animations and all portrait emotions, normal and shiny, are archived in upstream/; the runtime receives the same seven sheets and Normal portraits as 310/323. forms.json records geometry; assets-sha256.json records 48 processed PNG byte pins. No art was drawn or retouched. All flags remain unchanged/OFF; no entitlement, screen, gameplay or network wiring.


## Fusion form asset import (17 November 2026)

Hisuian Zoroark `571/f/0001`, Black Kyurem `646/f/0001`, White Kyurem `646/f/0002`: normal and shiny sprites and portraits from [SpriteCollab](https://github.com/PMDCollab/SpriteCollab), revision `fe0060deb5c4d12385a2a779cbebb5baeb2bee38`.

This import supplies the assets and metadata absent from sealed base e6ae31a3 despite the earlier November 8 import note above. All historical attribution is retained. Seven runtime animations and 40x40 Normal portraits follow the existing form pipeline; full upstream animation, offset, shadow and portrait sets are retained in `THIRD_PARTY/spritecollab-fusion/upstream/`. Lossless palette conversion and Normal portrait cropping are the only adaptations. Kyurem Faint uses Hurt, as in the existing pipeline. Shiny assets do not enable shiny-fusion entitlement or any event flag.

License tokens are per contribution, not a blanket CC license. `CC_BY-NC_4` means [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/); `PMDCollab_1` and `PMDCollab_2` retain their upstream terms in `THIRD_PARTY/spritecollab-fusion/upstream/license_history/`. Original per-animation/emotion credits.txt records, including OLD entries, are preserved verbatim there. A quotation mark in an upstream scope field is preserved verbatim.

| Upstream set | Artist | Contact | License token | Animation / emotion scope |
|---|---|---|---|---|
| portrait/0571/0001/0001/credits.txt | Morei | https://bsky.app/profile/murpia57.bsky.social | PMDCollab_1 | Normal |
| portrait/0571/0001/0001/credits.txt | Morei | https://bsky.app/profile/murpia57.bsky.social | PMDCollab_1 | Normal,Sad,Joyous,Happy,Crying,Inspired,Sigh,Pain,Shouting,Surprised,Stunned,Angry,Teary-Eyed,Dizzy,Worried,Determined |
| portrait/0571/0001/0001/credits.txt | Deeshura | https://bsky.app/profile/deeshura.bsky.social | CC_BY-NC_4 | Normal,Sad,Joyous,Happy,Crying,Inspired,Sigh,Pain,Shouting,Surprised,Stunned,Angry,Teary-Eyed,Dizzy,Worried,Determined |
| portrait/0571/0001/credits.txt | baronessfaron |  | PMDCollab_1 | Normal,Sad,Joyous,Happy,Crying,Inspired,Sigh,Pain,Shouting,Surprised,Stunned,Angry,Teary-Eyed,Dizzy,Worried,Determined |
| portrait/0571/0001/credits.txt | Deeshura | https://bsky.app/profile/deeshura.bsky.social | CC_BY-NC_4 | Normal,Sad,Joyous,Happy,Crying,Inspired,Sigh,Pain,Shouting,Surprised,Stunned,Angry,Teary-Eyed,Dizzy,Worried,Determined |
| portrait/0646/0001/0001/credits.txt | CamusZekeSirius |  | PMDCollab_1 | Angry,Angry^,Crying,Crying^,Determined,Determined^,Dizzy,Dizzy^,Happy,Happy^,Inspired,Inspired^,Joyous,Joyous^,Normal,Normal^,Pain,Pain^,Sad,Sad^,Shouting,Shouting^,Sigh,Sigh^,Special3,Special3^,Stunned,Stunned^,Surprised,Surprised^,Teary-Eyed,Teary-Eyed^,Worried,Worried^ |
| portrait/0646/0001/0001/credits.txt | CamusZekeSirius |  | PMDCollab_1 | Surprised,Surprised^ |
| portrait/0646/0001/credits.txt | CamusZekeSirius |  | PMDCollab_1 | Angry,Angry^,Crying,Crying^,Determined,Determined^,Dizzy,Dizzy^,Happy,Happy^,Inspired,Inspired^,Joyous,Joyous^,Normal,Normal^,Pain,Pain^,Sad,Sad^,Shouting,Shouting^,Sigh,Sigh^,Special3,Special3^,Stunned,Stunned^,Surprised,Surprised^,Teary-Eyed,Teary-Eyed^,Worried,Worried^ |
| portrait/0646/0001/credits.txt | CamusZekeSirius |  | PMDCollab_1 | Surprised,Surprised^ |
| portrait/0646/0001/credits.txt | mucrush | https://www.deviantart.com/mucrush | CC_BY-NC_4 | " |
| portrait/0646/0002/0001/credits.txt | CamusZekeSirius |  | PMDCollab_1 | Normal,Normal^,Happy,Happy^,Pain,Pain^,Angry,Angry^,Worried,Worried^,Sad,Sad^,Crying,Crying^,Shouting,Shouting^,Teary-Eyed,Teary-Eyed^,Determined,Determined^,Joyous,Joyous^,Inspired,Inspired^,Surprised,Surprised^,Dizzy,Dizzy^,Sigh,Sigh^,Stunned,Stunned^,Special3,Special3^ |
| portrait/0646/0002/credits.txt | CamusZekeSirius |  | PMDCollab_1 | Normal,Normal^,Happy,Happy^,Pain,Pain^,Angry,Angry^,Worried,Worried^,Sad,Sad^,Crying,Crying^,Shouting,Shouting^,Teary-Eyed,Teary-Eyed^,Determined,Determined^,Joyous,Joyous^,Inspired,Inspired^,Surprised,Surprised^,Dizzy,Dizzy^,Sigh,Sigh^,Stunned,Stunned^,Special3,Special3^ |
| portrait/0646/0002/credits.txt | mucrush | https://www.deviantart.com/mucrush | CC_BY-NC_4 | " |
| sprite/0571/0001/0001/credits.txt | Deeshura | https://bsky.app/profile/deeshura.bsky.social | CC_BY-NC_4 | Idle,Walk,Sleep,Hurt,Attack,Charge,Shoot,Strike,Twirl,Swing,Double,Rotate,Hop,EventSleep,Wake,Eat,Tumble,Pose,Pull,Pain,Float,DeepBreath,Nod,Sit,LookUp,Sink,Trip,Laying,LeapForth,Head,Cringe,LostBalance,TumbleBack,HitGround,Faint |
| sprite/0571/0001/credits.txt | baronessfaron |  | PMDCollab_1 | Idle,Walk,Sleep,Hurt,Attack,Charge,Shoot,Twirl,Swing,Double,Rotate,Hop |
| sprite/0571/0001/credits.txt | Deeshura | https://bsky.app/profile/deeshura.bsky.social | PMDCollab_2 | Eat,Pull,Head,Cringe |
| sprite/0571/0001/credits.txt | baronessfaron |  | CC_BY-NC_4 | Idle,Walk,Sleep,Hurt,Attack,Charge,Shoot,Strike,Swing,Double,Rotate,Hop,EventSleep,Wake,Eat,Tumble,Pose,Pull,Pain,Float,DeepBreath,Nod,Sit,LookUp,Sink,Trip,Laying,LeapForth,Head,Cringe,LostBalance,TumbleBack,HitGround,Faint |
| sprite/0646/0001/0001/credits.txt | Top_Kec | @topkec.bsky.social | CC_BY-NC_4 | Idle,Walk,Sleep,Hurt,Attack,Charge,Shoot,Scratch,RearUp,Swing,Double,Rotate,Hop,Cringe |
| sprite/0646/0001/0001/credits.txt | Top_Kec | @topkec.bsky.social | CC_BY-NC_4 | Scratch |
| sprite/0646/0001/credits.txt | Top_Kec | @topkec.bsky.social | CC_BY-NC_4 | Idle,Walk,Sleep,Hurt,Attack,Charge,Shoot,Scratch,RearUp,Swing,Double,Rotate,Hop,Cringe |
| sprite/0646/0001/credits.txt | Top_Kec | @topkec.bsky.social | CC_BY-NC_4 | Hurt,Swing,Double,Rotate,Cringe |
| sprite/0646/0001/credits.txt | Top_Kec | @topkec.bsky.social | CC_BY-NC_4 | Scratch |
| sprite/0646/0002/0001/credits.txt | Top_Kec | @topkec.bsky.social | PMDCollab_1 | Idle,Walk,Sleep,Hurt,Attack,Charge,Shoot,Rumble,RearUp,Swing,Double,Rotate,Hop |
| sprite/0646/0002/credits.txt | Top_Kec | @topkec.bsky.social | PMDCollab_1 | Idle,Walk,Sleep,Hurt,Attack,Charge,Shoot,Rumble,RearUp,Swing,Double,Rotate,Hop |
