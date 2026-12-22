<div align="center">

<img src=".github/readme/hero.png" alt="PokéTide — browser auto-battler" width="100%">

**PokéTide by [Mnilax](https://x.com/Mnilax).**

**Sprites and portraits: by the SpriteCollab artists, licensed CC BY-NC 4.0 (noncommercial use only; credit the artists). Per-file artist credits: [CREDITS.md](CREDITS.md).**

[**Play at poketide.com**](https://poketide.com) · [Wiki](https://poketide.com/wiki/) · [Make your own game](#make-your-own-game) · [Inside the code](#inside-the-code) · [Run it locally](#run-it-locally)

![JavaScript](https://img.shields.io/badge/vanilla-JavaScript-f7df1e?style=flat-square&logo=javascript&logoColor=black)
![No build step](https://img.shields.io/badge/build%20step-none-2ea44f?style=flat-square)
![Canvas 2D](https://img.shields.io/badge/render-Canvas%202D-1d2c4a?style=flat-square)
![Species](https://img.shields.io/badge/species-1000%2B-ffcb3d?style=flat-square)
![Languages](https://img.shields.io/badge/UI%20languages-12-5fb0ff?style=flat-square)

<img src=".github/readme/parade.gif" alt="Partners walking along the tide" width="100%">

</div>

PokéTide is a browser auto-battler. You pick one partner and go into a region. Waves of wild creatures come from every side and every move fires by itself. Your job is to move, dodge and choose how your partner grows. A run lasts up to 30 minutes and then the Judgment starts. Between runs you recruit more species, upgrade them in the Lab, collect Mega forms and play with friends.

The whole client is plain JavaScript, HTML and CSS, with no framework and no bundler. Clone the repo, start any static server and the game runs.

<p align="center"><img src=".github/readme/gameplay.gif" alt="A boss fight at 3:02: Electabuzz, a swarm and four moves firing at once" width="85%"></p>

---

<a name="make-your-own-game"></a>
<img src=".github/readme/h-make.png" alt="Make your own game" width="100%">

PokéTide is meant to be forked. Content is data and there is no build step, so most changes mean editing one file in `js/data/` and reloading the page. You can rebalance it, add creatures, moves and regions, or swap all the art and ship an original game on the same engine.

#### Fork it in a minute

```sh
gh repo fork Mnilax/poketide --clone        # or press Fork on GitHub, then git clone your copy
cd poketide
git switch -c my-game                       # keep your changes on a branch
python -m http.server 8000 --bind 127.0.0.1 # open http://127.0.0.1:8000/ and press Play locally
```

#### Where things live

| You want to… | Edit |
|---|---|
| Rebalance moves, add a new one | [`js/data/moves.js`](js/data/moves.js) (+ the name in [`js/data/lang-en.js`](js/data/lang-en.js)) |
| Change the starter eggs | [`js/data/starters.js`](js/data/starters.js) → `G.FIRST_PARTNER` |
| New items for balls and shops | [`js/data/items.js`](js/data/items.js) |
| Harder or easier waves | [`js/data/enemies.js`](js/data/enemies.js) → `TIERS` |
| A new region or biome palette | [`js/data/regions.js`](js/data/regions.js) |
| Different type matchups | [`js/data/types.js`](js/data/types.js) |
| Lab prices and caps | [`js/data/upgrades.js`](js/data/upgrades.js) |
| Endless wave rules | [`js/data/endless-config.js`](js/data/endless-config.js) |
| Your own creatures and art | [`js/data/pokedex.js`](js/data/pokedex.js) + `assets/pokemon/<id>/` + [`js/data/sprites-meta.js`](js/data/sprites-meta.js) |

A new move is one object. The `kind` picks one of 15 built-in behaviours (`projectile`, `melee`, `beam`, `orbit`, `nova`, `aura`, `buff`, `boomerang`, `chain`, `mine`, `meteor`, `turret`, `dash`, `trail`, `cone`) and the numbers tune it:

```js
// js/data/moves.js → RAW
{ id: 'ember', name: G.L('text.7bd9c902f5'), type: 'fire', kind: 'projectile',
  desc: G.L('text.609e566cd0'),
  cd: 0.52, dmg: 18, speed: 310, count: 1, spread: 0.12, pierce: 0, life: 1.6, size: 7, burn: 1 },
```

#### Sprites

Every creature is one folder of seven sprite sheets. Draw your own in the same layout and the engine animates and scales them for you.

<p align="center"><img src=".github/readme/anim-set.gif" alt="Charmander playing each of its seven sheets: Idle, Walk, Attack, Shoot, Charge, Hurt, Faint" width="100%"></p>

A sheet has one row per direction and one column per frame. One line in `sprites-meta.js` tells the engine the frame size, the frame timings and where the feet touch the ground:

<p align="center"><img src=".github/readme/sprite-sheet.png" alt="Walk.png magnified: 4 frames by 8 directions, with the foot point marked and its sprites-meta entry" width="100%"></p>

A species with no `sprites-meta.js` entry never spawns, so you can drop in half-finished art safely.

#### Make it with an AI coding agent

The code is plain JavaScript split into small files, and each change is checked by reloading a page. That works well with Claude Code, Codex, Cursor and similar agents. Start a session with the first prompt below, then paste a recipe. Commit after each step that works, so `git restore .` undoes a bad edit.

<details>
<summary><b>1. Get oriented</b> (start every session with this)</summary>

```text
Read README.md and docs/MAKE-YOUR-OWN-GAME.md. Then explain how this game is put together:
which files define species, moves, items and enemy waves, how index.html orders the scripts,
and how G.Stats combines bonuses. Don't change any files yet.
```
</details>

<details>
<summary><b>2. Add a move</b></summary>

```text
Add a new Fire move "Magma Burst" to RAW in js/data/moves.js. Model it on 'ember', but use
kind 'nova' and start from the numbers of an existing nova move, then give it a 20% longer
cooldown and 30% more damage. Register its English name and description in js/data/lang-en.js the same way ember
does. Change nothing else, then tell me how to check it with G.Moves.BY_ID in the console.
```
</details>

<details>
<summary><b>3. Rebalance the early game</b></summary>

```text
The first five minutes feel too hard. In js/data/enemies.js, lower hp and dmg of the first two
TIERS by 15%. Show a before/after table of the numbers. Change only those values.
```
</details>

<details>
<summary><b>4. Change the starter eggs</b></summary>

```text
In js/data/starters.js, change G.FIRST_PARTNER so the classic eggs are Chikorita (152),
Cyndaquil (155) and Totodile (158). Keep the existing format and the extra eggs.
```
</details>

<details>
<summary><b>5. Put your own art on a creature</b></summary>

```text
My sprite sheets for creature 4 are in ./my-art/ (Idle, Walk, Attack, Shoot, Charge, Hurt,
Faint; 8 direction rows each, like assets/pokemon/4/). Copy them into assets/pokemon/4/,
measure the frame size and frame count of each PNG, and update the entry for 4 in
js/data/sprites-meta.js. Keep the foot points close to the old ones and list anything you
could not work out from the images.
```
</details>

<details>
<summary><b>6. Rename the world</b></summary>

```text
Find every franchise name in js/data/lang-en*.js: region names, "Pokéball", "Meowth",
"Snorlax" and so on. Give me a table of key → current text → a suggested original name.
Don't edit anything until I approve the table.
```
</details>

<details>
<summary><b>7. Fix an error</b></summary>

```text
The browser console shows this error: <paste it here>. Find the cause, explain it in two
sentences and make the smallest fix. Don't refactor anything around it.
```
</details>

#### Handy commands

```sh
git grep -n "id: 'ember'" js/data          # find any move, item or text key by its id
git grep -n "G.Spawner" js                 # see who calls a module
ls assets/pokemon/4                        # the sheets of one creature
git diff --stat                            # what you have changed so far
git restore js/data/moves.js               # throw away the changes to one file
```

Then, in the browser console during a run (F12):

```js
G.Game.player.hp = G.Game.player.maxHp     // top up HP while you test
G.Game.player.S                            // the partner's resolved stats
G.Moves.BY_ID['ember']                     // check that a move registered
G.DEX_BY[4]                                // one species entry
G.DB.save                                  // the whole local save
```

#### Tips

- **Change one number at a time** and reload. If the page still shows the old version, the service worker cached it: press Ctrl+Shift+R.
- **Edit `index.html`, not `dev.html`.** `index.html` is the real entry page and the script order in it is the load order.
- **Start clean** in a private window, or clear the site's Local Storage. Saves live in the browser.
- **Preview a move or item in the Atlas** screen before you play a whole run with it.
- **`Missing UI key: …`** means a `G.L()` key has no English string yet.
- **Ship it as a static site.** GitHub Pages, Cloudflare Pages and itch.io all work with no build. The backend is optional.

**→ Full step-by-step guide: [docs/MAKE-YOUR-OWN-GAME.md](docs/MAKE-YOUR-OWN-GAME.md).** It covers adding a species, an item and a region, swapping all the art for your own creatures, a new language, hosting and the optional Cloudflare backend.

> [!IMPORTANT]
> **Two rules for forks.** Keep the PokéTide credit with both links near the top of your README and in an About or Credits screen of every build ([LICENSE](LICENSE) §2). The bundled SpriteCollab art is **CC BY-NC 4.0**, so a commercial game must replace it with your own art. Creature names and designs belong to their rights holders. See [Licensing for forks](docs/MAKE-YOUR-OWN-GAME.md#licensing-for-forks).

---

<a name="how-to-play"></a>
<img src=".github/readme/h-play.png" alt="How to play" width="100%">

| Action | Keyboard | Touch | Controller |
|---|---|---|---|
| Move | `WASD` / arrows | drag on the left half | left stick / D-pad |
| Dash | `Space` | **DASH** button | remappable |
| Open a ball, shop or object | `E` when in reach | **E** button | remappable |
| Map (pauses the game) | `M` | tap the minimap | remappable |
| Switch a move off / on | `1`–`4` | tap the move icon | remappable |
| Pause | `Esc` / `P` | pause button | remappable |

You never press an attack button. Every move fires on its own cooldown, so the skill is in positioning: kite the swarm, pull enemies into your area moves and pick the right cards.

<table>
<tr>
<td width="50%"><img src=".github/readme/shot-partner.png" alt="Six eggs, one partner"></td>
<td width="50%"><img src=".github/readme/shot-regions.png" alt="Region select"></td>
</tr>
<tr>
<td><b>1. Hatch a partner.</b> Six eggs: Fire, Water, Grass and a few surprises. Tap to crack them, then keep one.</td>
<td><b>2. Pick a region.</b> Kanto and Johto are open. Each next region opens at a set level in the one before it.</td>
</tr>
<tr>
<td><img src=".github/readme/shot-battle.png" alt="Mid-run combat"></td>
<td><img src=".github/readme/shot-levelup.png" alt="Level-up cards"></td>
</tr>
<tr>
<td><b>3. Survive the tide.</b> Knockouts drop experience, gold and tickets. The longer you live, the tougher the waves.</td>
<td><b>4. Build on every level.</b> Choose one of three cards: a new move, a move upgrade or a stat.</td>
</tr>
</table>

---

<a name="anatomy-of-a-run"></a>
<img src=".github/readme/h-run.png" alt="Anatomy of a run" width="100%">

```
0:00 ──── 1:15 ──── 3:00 ──── 6:00 ──── 9:00 ──── 12:00 ──── 15:00 ─────────── 30:00 ──────────▶
 waves     rifts     BOSS      BOSS      BOSS      BOSS*      BOSS*            JUDGMENT
 objects   open                                    *can be a Mega             (lasts as long as you do)
           └──────────── mid-run events every few minutes: Swarm · Golden hour · Lost creature ──┘
```

<details open>
<summary><b>Level-ups and moves</b></summary>

Each level opens **three cards**, and the run waits until you take one:

- **New move**, while one of your 4 slots is free. Moves come in 15 behaviours: projectiles, melee arcs, piercing beams, orbiting orbs, novas, auras, buffs, boomerangs, chains, mines, meteors, turrets, dashes, trails and cones.
- **Move upgrade**, up to level 5. Each level follows a ladder, such as +1 projectile, ×1.45 damage or −25% cooldown.
- **Stat card**: Vigor, Power, Sprint, Reflexes, Armor, Synthesis, Magnet or Learning.
- **Move evolution.** A level-5 move with its matching stat card turns into a stronger move. It shows up as a gold card.

Your partner evolves during the run at **levels 10 and 20**. Rerolls, skips and bans from the Lab change what a level-up offers.
</details>

<details>
<summary><b>Map objects and events</b></summary>

| Object | What it does |
|---|---|
| 🔴 Pokeball | Costs gold. You choose one item from its offer, and the price rises with every ball |
| ✨ Free / ☠️ Cursed Pokeball | A free pick, or an ambush that gives a better item |
| 🐱 Meowth's shop | Items for gold. The stock can be renewed |
| 😴 Snorlax | Wakes up and gives a run blessing (damage, attack speed, luck…) |
| 🗿 Altars | Raise the difficulty for better rewards, summon fights and more |
| 🌀 Rift | A 120-second arena duel with a legendary. It can drop an egg |

**Events:** a one-type **Swarm**, a **Golden hour** with double XP, a **Lost creature** to escort home, and a **treasure thief** that runs away with gold or a ×10 ticket.
</details>

<details>
<summary><b>Types and weather</b></summary>

A softened type chart from generation 6 and later: ×1.6 / ×0.6 / ×0.3 instead of ×2 / ×0.5 / ×0. Dual types multiply, clamped to 0.3–2.4. The same chart applies to your attacks and to the ones you take. Each region rolls its own weather. Rain, for example, boosts Water and weakens Fire.
</details>

<p align="center"><img src=".github/readme/shot-map.png" alt="Full map with tracked objects" width="70%"></p>

---

<a name="collect-and-grow"></a>
<img src=".github/readme/h-collect.png" alt="Collect & grow" width="100%">

<table>
<tr>
<td width="50%"><img src=".github/readme/shot-gacha.png" alt="Gacha banners"></td>
<td width="50%"><img src=".github/readme/shot-atlas.png" alt="Atlas of moves"></td>
</tr>
<tr>
<td><b>Recruiting.</b> Nine regional banners, one per generation, plus a Limited banner. Odds per pull: ★5 1.5% · ★4 6.5% · ★3 17% · ★2 30% · ★1 45%. A ★5 is guaranteed after 70 pulls without one, and shinies come at 1%.</td>
<td><b>Atlas.</b> Every move, item and type with live demos, so you can see what a card does before you take it.</td>
</tr>
</table>

| Track | Spend | What it gives |
|---|---|---|
| **Lab** | stardust | Account-wide upgrades: Vitality, Strength, Stride, Reflexes, Armor, Synthesis, Magnet, Wisdom, Fortune, Critical Hit, Luck, plus rerolls, bans, skips, a 4th card, a second starting move and Second wind |
| **Species upgrades** | stardust | The same stats for one chosen species, stored separately |
| **Stars** | spare copies | Up to ★4 per species, each +3% damage and +3% max HP while it is your partner |
| **Mastery** | runs with a partner | 10 points per run and more for knockouts, giving ranks per species |
| **Incubator** | walking | Eggs from bosses and rifts hatch as you walk in runs |

<p align="center"><img src=".github/readme/starters.gif" alt="Animated starter gallery" width="85%"></p>

---

<a name="mega-evolution"></a>
<img src=".github/readme/h-mega.png" alt="Mega Evolution" width="100%">

A Mega is a stronger form of your partner for the rest of the run: **+20% attack, +8% speed, +20% max HP**, and a bigger sprite. Eleven forms also have a **signature move** that renames and re-types your starting move.

- **The lasting Mega.** In an ordinary solo run, the *Mega Evolve* button unlocks at 30:00.
- **The short Mega.** Every 111 knockouts fill a meter. The partner's owned form then starts by itself for 20 seconds.
- **Unlocking forms.** Make lifetime pulls on the Limited banner (600 → form, 1,200 → shiny, 1,500 → universal stone) or spend regional and universal Mega Stones.

<p align="center"><img src=".github/readme/megas.gif" alt="Animated Mega and Primal forms" width="85%"></p>

<p align="center"><img src=".github/readme/legends.gif" alt="Animated rift legendaries" width="85%"></p>

---

<a name="modes"></a>
<img src=".github/readme/h-modes.png" alt="Modes" width="100%">

| Mode | In short | Needs backend |
|---|---|---|
| **Run** | The main 30-minute run, then the Judgment | no |
| **Endless** | 60-second waves with a boss every 5 waves and +5% enemy HP per wave | boards only |
| **Daily challenge** | Partner, region and seed come from the UTC date, so everyone plays the same setup with upgrades off | yes |
| **Co-op** | 2–4 players with a host-owned world, shared XP, revives and team scaling | yes |
| **Duel** | Same seed for both players, scored from server-accepted progress, with a monthly rating | yes |
| **Events** | Seasonal modes and banners, such as Halloween and Fusion | yes |

Clans, chat, friends, missions, achievements, a trainer card and 12 UI languages are built in as well.

---

<a name="inside-the-code"></a>
<img src=".github/readme/h-code.png" alt="Inside the code" width="100%">

All code shares one global namespace, `G`. Each file adds one module (`G.Combat`, `G.Items`, `G.Regions`…), and `index.html` loads the files in order with `<script defer>`. There is no build step, so you edit a file, reload the page and see the change.

```
index.html            entry page: DOM for every screen + ordered <script> list
js/
  core/               engine: input, camera, audio, sprites, i18n, save (db.js), settings, gamepad/touch
  data/               content as data: pokedex, moves, items, enemies, regions, types, upgrades, lang-*.js
  entities/           player, enemies, projectiles, FX, Mega scenes
  systems/            rules: combat, spawner, level-up, gacha, economy, rift, judgment, weather, mega…
  ui/                 every screen and HUD: menu, gacha, PC, Lab, Atlas, co-op lobby, duel…
  world/              tile map and world generation
  net/                clients for the backend (coop, duel, chat, clans, ranking…)
  game.js             G.Game: the run loop (update → draw) and run start/end
  main.js             boot: init modules, open the first screen
css/                  styles for the menus and HUD
assets/pokemon/<dex>/ SpriteCollab sheets (Idle, Walk, Attack, Shoot, Charge, Hurt, Faint), shiny in s/, forms in f/
wiki/                 static wiki (generated pages, shared assets in wiki/assets/)
functions/ server/    Cloudflare Pages Functions backend (accounts, saves, boards, co-op, duel…)
migrations/           Cloudflare D1 (SQLite) schema
workers/              Cloudflare Workers + Durable Objects (realtime co-op, duel and chat rooms)
desktop/              Electron wrapper for the Windows app
```

**One frame of a run:** `G.Game` ticks the sim clock → input moves the partner → `G.Spawner` adds enemies on an off-screen ring → `G.Combat` fires each move whose cooldown is ready → projectiles and hazards resolve hits through the type chart → pickups give XP and gold → `G.LevelUp` pauses the run and shows the cards → the frame is drawn on one Canvas 2D.

---

<a name="run-it-locally"></a>
<img src=".github/readme/h-run-local.png" alt="Run it locally" width="100%">

To open the local game, run this command in the repository folder. It needs Python 3.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open http://127.0.0.1:8000/ in a browser and press **Play locally**. The static server reads the bundled game and art from disk. Endless and the other features that are on in the live game are on here too (see [public-flags.json](public-flags.json)). Accounts, cloud saves, rewards, boards and multiplayer need backend services. Without them those parts stay off, and Endless runs as practice. Stop the server with Ctrl+C.

Any other static server works too, for example `npx serve .`.

---

<img src=".github/readme/h-credits.png" alt="License & credits" width="100%">

## Attribution (required for forks)

If you fork or ship PokéTide, put this line near the top of your README:

```
PokéTide by Mnilax (https://x.com/Mnilax). Original repository: https://github.com/Mnilax/poketide
```

Under [LICENSE](LICENSE) section 2, every copy, fork or derived source tree must keep this credit with both links visible in its README, and every build must show it in an About or Credits screen that ordinary users can open. Any breach ends the license for the breaching party. See [NOTICE](NOTICE).

Third-party code and asset notices: [CREDITS.md](CREDITS.md) and [THIRD_PARTY/](THIRD_PARTY/). They control the files they cover. Sprites and portraits are by the [SpriteCollab](https://github.com/PMDCollab/SpriteCollab) artists. Fonts are under the OFL ([assets/fonts/](assets/fonts/)). PokéTide is a non-profit fan project. Pokémon is © Nintendo / Creatures Inc. / GAME FREAK inc.
