# SpriteCollab sources for the Mega forms 310/f/0001 and 323/f/0001

Fetched 2026-11-16/17 from the official PMDCollab/SpriteCollab repository, pinned to commit
`8a638926555748b0ad3525c727d789dc773f96d0` (2026-11-16 "Update credits."), site view
https://sprites.pmdcollab.org/#/0310?form=1 and https://sprites.pmdcollab.org/#/0323?form=1.
Raw files: https://raw.githubusercontent.com/PMDCollab/SpriteCollab/8a638926555748b0ad3525c727d789dc773f96d0/{sprite,portrait}/{0310,0323}/0001/ (and 0001/0001 for the shiny set).
tracker.json at that commit: sha256 prefix d6c7def3542c0daf. Downloaded files were treated as data only; nothing from them was executed.

The game assets come from the project's SpriteCollab form fetch pipeline, `tools/fetch_sprites.py --forms`, which lives in the historical repository local-source-11821dbda454e33596fd).
Re-running that pipeline offline over the pinned raw files reproduces the committed PNGs and the G.SPRITE_FORMS rows for both forms
pixel for pixel (32 PNGs incl. shiny sets and 40x40 portraits; identical RGBA, identical metadata). No sprite art was drawn or retouched by PokéTide.
CREDITS.md is byte-pinned by the 1.44 composition tests. It was repinned (MAIN, 17.11) to add `323/f/0001` to the Emmuffin row of the Forms table (line 301), the one missing attribution (shiny portrait).

## Credits (copied verbatim from the upstream credits.txt files in this folder)

| Set | Artist (credit_names.txt) | License token | Animations / note |
|---|---|---|---|
| 310 sprites | Top_Kec (@topkec.bsky.social) | CC_BY-NC_4 | all 14 animations, CUR, 2024-07-27; shiny set 2024-07-28 |
| 310 portrait | baronessfaron | PMDCollab_2 (CUR, 2023-12-06; an OLD 2021 PMDCollab_1 entry by chime is superseded) | Normal |
| 323 sprites | Caitemis (https://caitemis-art.tumblr.com/) | PMDCollab_2 (not CC BY-NC 4.0) | Idle, Walk, Sleep, Hurt, Attack, Charge, Shoot, Strike, Swing, Double, Rotate, Hop |
| 323 portrait | baronessfaron | CC_BY-NC_4 (CUR, 2026-10-04); earlier PMDCollab_1 entry for the same portrait is by baronessfaron | Normal. The shiny portrait (`s/portrait.png`) credits two CUR entries: Emmuffin (https://twitter.com/Ernmuffin, PMDCollab_1, 2023-05-03) and baronessfaron (CC_BY-NC_4, 2026-10-04) |

Note for 323: the sprite license token upstream is PMDCollab_2, a SpriteCollab-specific token, unlike the CC BY-NC 4.0 token on the other forms.
PokéTide is non-commercial permanently (owner rule 12.11.2026); the artist credit is kept in CREDITS.md (Forms table: Caitemis, 323/f/0001).

## Licence texts (faithful copies, byte-identical to upstream at the pinned commit)

Source: `https://raw.githubusercontent.com/PMDCollab/SpriteCollab/8a638926555748b0ad3525c727d789dc773f96d0/license_history/<file>`; local raw copy `local-source-8e93f2dbd0ecba43436c` (listed in its MANIFEST.sha256). Upstream `LICENSE.md` is byte-identical to `LICENSE.CC_BY-NC_4.md`, so it is not copied twice. The repository had no copy of the CC BY-NC 4.0 text before this.

| File here | sha256 |
|---|---|
| license_history/LICENSE.CC_BY-NC_4.md | 284233a8bc62ac54d878552845ef66ab94b25112e6fc8f902fcdfa6149748c31 |
| license_history/LICENSE.PMDCollab_1.md | d23a8e091132ca12bd047a9a8f330d9e6b3439fe144c750129cb14d05e7bfc2b |
| license_history/LICENSE.PMDCollab_2.md | 6c813bd34e45d7798b5c11426ba7a29dc5ba498b6fc14423cd29d211bd5bd074 |

PMDCollab_2 (323 sprites) reads: "Permission is provided for others to use, copy, redistribute, or modify files for their own projects and contributions, so long as credit to the original artist is retained and the work is not for profit."

## Game files and SHA-256 (assets/pokemon/{310,323}/f/0001 and /s)

7f6aaa2a4eaf10bb08b6e759137f45200402640a64afea92acddeb6f4b9b9250  assets/pokemon/310/f/0001/Attack.png
4ce242fe1c37648727fa346db7044dacc82c581254f4e1ca62c6ec9e712b3b0f  assets/pokemon/310/f/0001/Charge.png
66d5ccc1ae46b612459efa1740881e97b67f66ed475d5348fc65d9e55babea78  assets/pokemon/310/f/0001/Faint.png
66d5ccc1ae46b612459efa1740881e97b67f66ed475d5348fc65d9e55babea78  assets/pokemon/310/f/0001/Hurt.png
59033b3b6302129097a4ffd6af2721f5fb9fd1965442e2fa4a52300f369c5ac9  assets/pokemon/310/f/0001/Idle.png
30f023525ed22b27a88f4be9069f759f591451433553fbcfa73b79387a0628ff  assets/pokemon/310/f/0001/Shoot.png
ebb344a78df024f4b6356ca14a2defea58b4ae62f681d24a44e7f9a0cb76a413  assets/pokemon/310/f/0001/Walk.png
8941a186336c07fa4adf3e012ff3208ce3bab0bf1af2d87a7bd8b0446bcec0dd  assets/pokemon/310/f/0001/portrait.png
7eca2250b669caeb609646773d480bd969233e6a79bfbd655d092c2a3142b7d6  assets/pokemon/310/f/0001/s/Attack.png
ec1bd7662060f515644d97ad46777535b241f6e727170ad37890550710311f9f  assets/pokemon/310/f/0001/s/Charge.png
e9ba7055252b6fdb5727b079ec516f00f2e9aa17270e910745f5a9fb03bc3553  assets/pokemon/310/f/0001/s/Faint.png
e9ba7055252b6fdb5727b079ec516f00f2e9aa17270e910745f5a9fb03bc3553  assets/pokemon/310/f/0001/s/Hurt.png
3a1df4f26d1b03ed492d2bd4a25fcdfaeca774be8f2aa6919376d7ed7110c736  assets/pokemon/310/f/0001/s/Idle.png
fabba325b0a758465cb103a0e8e4d6fccf728ad467476f9906e1584c65b7f847  assets/pokemon/310/f/0001/s/Shoot.png
98e0f1261d7299e63994bbcb49f88333bcd41c37a63053e7e8a16384434d114f  assets/pokemon/310/f/0001/s/Walk.png
b4e55015c2c7f428372764423fc7c0fb028537f7d2ddcab1fe08c44846cd8003  assets/pokemon/310/f/0001/s/portrait.png
68e76c3cb2c1f64351f9b1e951cb61de66fe8e126b3909307fac72f62270afa5  assets/pokemon/323/f/0001/Attack.png
63ec72ea8050b4e9bfee4ddcfefb7b94051365514332e024c4b98c43b13587ee  assets/pokemon/323/f/0001/Charge.png
13976268aecb530a53fab492aa1a75a50cf355b2fae916a52d916c8c0efcb996  assets/pokemon/323/f/0001/Faint.png
13976268aecb530a53fab492aa1a75a50cf355b2fae916a52d916c8c0efcb996  assets/pokemon/323/f/0001/Hurt.png
d977a5e4443bce0a3f01fabcb7abcc4b4fa796e1780ad4848e1652ab753165ab  assets/pokemon/323/f/0001/Idle.png
b6ea35541207821189bbd6fa4c98b964f93ea47963b28f4dec63be7d8e14e1f4  assets/pokemon/323/f/0001/Shoot.png
6ecfb81d32e7a77032524a144def8606b7a57356df16703dc772233977c29978  assets/pokemon/323/f/0001/Walk.png
18dd523fa4f15b734483b16b3ed58905ca2e691b1f043ac974e94ca51facf005  assets/pokemon/323/f/0001/portrait.png
2dced7042157063c0378bb8196816d3b7655ad6236446f4da77d9608e8e7b8c2  assets/pokemon/323/f/0001/s/Attack.png
b58ae490328f107c8a0de05b75b6bb14f4e94fd46b29ec2ef98b0c1a651ba82c  assets/pokemon/323/f/0001/s/Charge.png
65fcef146920f10e60fb3596ce1d28fa6e6e909202068b35965be5c4560372c8  assets/pokemon/323/f/0001/s/Faint.png
65fcef146920f10e60fb3596ce1d28fa6e6e909202068b35965be5c4560372c8  assets/pokemon/323/f/0001/s/Hurt.png
84d588a08476c3401aeb9440ad28f4591d1911804427aaefa67ea9afde0648b3  assets/pokemon/323/f/0001/s/Idle.png
33f8bf185f40c19b0859cb901e2ad38514f64becc0433511a842ee4d9162deef  assets/pokemon/323/f/0001/s/Shoot.png
b2cd5c0293c2cf15546b6826ee5a7cf7847ab1c74a8062e38d38390a8d787d6f  assets/pokemon/323/f/0001/s/Walk.png
76a71bf2e783b0d034b1ee9b6715e3c3ad877a9d588b55cf91e31678fe2a892e  assets/pokemon/323/f/0001/s/portrait.png
