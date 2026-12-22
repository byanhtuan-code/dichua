# Owner Mega cut-ins, pack4 (T103, 25.11.2026)

Seven owner-supplied illustrations for the new player Mega forms, installed as 1248x1248 RGBA PNG with a transparent field
(same format as pack3). The project owner supplied the JPG files on 25.11.2026. Mega Diancie (719) is not here: its art
is already `assets/mega/pack3/diancie-owner.png` (source SHA256 8e6d46b7... equals `Mega Diancie.jpg`, unchanged).

Processing (`tools/mega-t103-matte.py`): the plain light background connected to the image border is made transparent with a short
alpha ramp on the edge (Dragalge and Sceptile: also the enclosed background gaps between wings and limbs); source RGB is not repainted;
the figure is cropped to its alpha bounds and fit bicubic into the 24..1200 box of a 1248 square. Nothing is generated or redrawn.

| Runtime file | Source JPG | Source SHA256 | Runtime SHA256 |
|---|---|---|---|
| darkrai-owner.png | darkrai.jpg | 54f60a2c3e6c7c7e32fe236ed1be96e5d078617ed9bdafa2bdbe1b3c36a0e42b | 7de62555294c60f980d710a659661d3370d30026c4d40e14de25567c54cc484a |
| dragalge-owner.png | dragalge.jpg | c362fb7aab2e3c6654e8c022049baac0cd54b46a7e995368e389667d19ccec09 | b3ee1c79c0fbd3a95be2394ee622df586699902002af1fc80489bf95cc445d5c |
| drampa-owner.png | drampa.jpg | 446a9ff8e72869902d893e26210426d2081e1aef23d28f132bf2974f39bede06 | c60864dbf7633ace324e5c5201399fb5463e113125331ecf10a204ff245c1a77 |
| hawlucha-owner.png | hawlucha.jpg | 051183eaccf4dc4c3ce792ea283df9a3f62c12d6fecdd8302db4d92c41f11b77 | 43740f4920f8cba945f5af6ba66d5889ed8b910f5bfbb29b905b5f0bf7126044 |
| sceptile-owner.png | sceptile.jpg | 8afec31782565c4272214af96ed8b0f78071501bc5c46c0c35398f2ac539db5c | 51ab120a497509305fd371d0e3287d9d9d03d3144820de774776ce366b14137d |
| tatsugiri-owner.png | tatsugiri.jpg | d93a87dbee808b4c14211c83fce6c71de4e58767f4439fcde377bbaa7f68b2dc | 55bef36b24625fe4b896282dc6b17e4f582c02201e94ba6c063fe42e617e3230 |
| zeraora-owner.png | zeraora.jpg | 3a9431d35241567c868c6eb91e9ec21e7ada9f42fae632d19454689aaa94bfd4 | 6fcbcd5c751a0eb59e15680a515587cd62acf50355b56b2e9f87802cd5d5bd2d |

Scoped owner selection is not upstream license verification, commercial/release clearance or a transfer of third-party copyright
(CREDITS.md is deliberately unchanged: its byte-pinned peel layers; the existing owner-art notices there apply, including the
contributor who granted permission for use in PokéTide). No artist identity or license is invented. Existing CREDITS, SpriteCollab, font and
trademark notices remain applicable and unchanged. The art shows only while the form's own flag (js/data/mega-release-flags.js) is true.
