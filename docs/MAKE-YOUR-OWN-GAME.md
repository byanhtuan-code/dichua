<img src="../.github/readme/h-make.png" alt="Make your own game" width="100%">

# Make your own game on PokéTide

This guide shows how to turn PokéTide into your own game: rebalance it, add content, swap the creatures for your own, and ship it. You only need a text editor, a browser and a static server. There is no build step and no `npm install` for the client.

**Contents**

1. [Fork and run](#1-fork-and-run)
2. [How the client is put together](#2-how-the-client-is-put-together)
3. [Recipes](#3-recipes): [tune numbers](#tune-numbers) · [add a move](#add-a-move) · [add an item](#add-an-item) · [change the starter eggs](#change-the-starter-eggs) · [add a species](#add-a-species) · [add a region](#add-a-region) · [add a language](#add-a-language) · [add a new script](#add-a-new-script)
4. [Replace the creatures with your own](#4-replace-the-creatures-with-your-own)
5. [Ship it](#5-ship-it)
6. [The optional backend](#6-the-optional-backend)
7. [Licensing for forks](#licensing-for-forks)
8. [Debugging tips](#debugging-tips)

---

## 1. Fork and run

```sh
git clone https://github.com/<you>/<your-fork>.git
cd <your-fork>
python -m http.server 8000 --bind 127.0.0.1     # or: npx serve .
```

Open http://127.0.0.1:8000/ and press **Play locally**. Saves live in the browser's `localStorage`. To start over, open DevTools → Application → Local Storage and clear the site.

Every change in this guide works the same way: **edit a file, then reload the page**. Use a hard reload (Ctrl+Shift+R) if the service worker ([sw.js](../sw.js)) serves an old copy.

## 2. How the client is put together

- **One namespace.** Every file adds to the global `G`, for example `G.Moves`, `G.Items`, `G.Regions`, `G.Combat` or `G.Game`. You can inspect any of them in the DevTools console.
- **Load order is the dependency graph.** [index.html](../index.html) lists every script with `<script defer>` in the order they run: core → data → entities → systems → UI → `game.js` → `main.js`. Data files run before the systems that read them.
- **Content is data.** Species, moves, items, enemies, regions, types and upgrades are plain objects in [`js/data/`](../js/data/). Systems in [`js/systems/`](../js/systems/) read them, and nothing is hard-coded twice.
- **Text goes through keys.** Visible strings use `G.L('some.key', ...args)`. English lives in `js/data/lang-en*.js` and other languages in `lang-<code>.js`. A missing key throws `Missing UI key`, which makes it easy to spot.
- **Flags.** Features are switched by `G.*_FLAGS` objects. [public-flags.json](../public-flags.json) lists the ones that are on in the public build.

| Folder | What lives there |
|---|---|
| `js/core/` | engine services: input, touch, gamepad, camera, audio, sprite loader, i18n, save (`db.js`), settings |
| `js/data/` | game content and tuning numbers |
| `js/entities/` | the player, enemies, projectiles, effects, Mega scenes |
| `js/systems/` | rules: `combat.js`, `spawner.js`, `levelup.js`, `stats.js`, `gacha.js`, `economy.js`, `rift.js`, `judgment.js`, `weather.js`, `mega*.js` |
| `js/ui/` | screens and HUD |
| `js/world/` | tile map and world generation |
| `js/net/` | clients for the backend (all optional) |

**How stats combine** ([`js/systems/stats.js`](../js/systems/stats.js)). The groups are lab, species, items, cards, buffs and partner. Inside a group, values add up. Between groups, percentage stats (`dmg`, `atkSpd`, `spd`, `area`, `xp`, `gold`…) multiply, reductions (`cdr`, `reduce`…) multiply as `(1-a)(1-b)`, and flat stats (`crit`, `luck`, `armor`, `regen`, `hp`, `proj`…) add.

## 3. Recipes

### Tune numbers

Each of these is a single edit:

| Change | File → field |
|---|---|
| Region unlock levels, how many regions start open | [`js/core/proto-config.js`](../js/core/proto-config.js) → `G.REGIONS.unlockLevels`, `startOpen` |
| Enemy HP, speed, damage, XP per tier | [`js/data/enemies.js`](../js/data/enemies.js) → `TIERS` |
| Move damage, cooldown, count, size | [`js/data/moves.js`](../js/data/moves.js) → `RAW` |
| Move upgrade ladders (what levels 2–5 give) | [`js/data/moves.js`](../js/data/moves.js) → `LADDERS` |
| Item stats and stack caps | [`js/data/items.js`](../js/data/items.js) → `def(...)` lines |
| Type multipliers | [`js/data/types.js`](../js/data/types.js) → `CHART` |
| Lab prices, caps and growth | [`js/data/upgrades.js`](../js/data/upgrades.js) → `LIST` |
| Endless waves | [`js/data/endless-config.js`](../js/data/endless-config.js) → `G.ENDLESS` |
| Evolution lines during a run | [`js/data/evolutions.js`](../js/data/evolutions.js) |

### Add a move

1. Add an object to `RAW` in [`js/data/moves.js`](../js/data/moves.js). The `kind` picks a behaviour that [`js/systems/combat.js`](../js/systems/combat.js) already implements: `projectile`, `melee`, `beam`, `orbit`, `nova`, `aura`, `buff`, `boomerang`, `chain`, `mine`, `meteor`, `turret`, `dash`, `trail` or `cone`. The easiest start is to copy a move of the same kind and change its numbers.

   ```js
   { id: 'magma-burst', name: G.L('move.magma-burst'), type: 'fire', kind: 'nova',
     desc: G.L('move.magma-burst.desc'),
     cd: 1.10, dmg: 16, speed: 260, count: 12, pierce: 1, life: 1.0, size: 8, burn: 1 },
   ```

2. Add the two strings to an English catalog, for example a new `js/data/lang-en-mymod.js` loaded after `lang-en.js`:

   ```js
   G.I18n.register('en', {
     'move.magma-burst': 'Magma Burst',
     'move.magma-burst.desc': 'A ring of molten rock bursts out around you.'
   });
   ```

3. Optional: give it an evolution in `EVO` (the evolved name and the stat card it needs), or make it a species' starting move with `start: 'magma-burst'` in [`js/data/starters.js`](../js/data/starters.js). Type defaults are in `START`.

Check your move in the **Atlas** screen. It lists every move with a live demo.

### Add an item

Items are one `def()` call in [`js/data/items.js`](../js/data/items.js):

```js
//  id          rarity   max  stats (see stats.js)          description args           extra
def('lavacharm', 'rare', 5, { dmg: 0.12, burn: 1 }, it => [pct(it.stats.dmg)], { name: G.L('item.lavacharm') });
```

- `stats` can use any stat name from `MUL`, `LESS` or `ADD` in [`js/systems/stats.js`](../js/systems/stats.js). Each pick adds one stack, up to `max`.
- Special behaviour goes through `hook: '<name>'`, which is handled in [`js/systems/run-items.js`](../js/systems/run-items.js).
- `locked: lock('runs', 3, 150)` hides the item until a save counter is reached. It is then bought in the Lab for stardust.
- Add `item.lavacharm` and `item.lavacharm.desc` (with `{0}` placeholders) to an English catalog, and an icon at `assets/items/lavacharm.png` listed in [`js/data/item-art.js`](../js/data/item-art.js).

### Change the starter eggs

[`js/data/starters.js`](../js/data/starters.js):

```js
G.FIRST_PARTNER = { taps: 5, classic: { grass: 1, fire: 4, water: 7 }, extra: [179, 228], pools: {
  fire: [4,155,255,390,498,653,725,813,909],
  water: [7,158,258,393,501,656,728,816,912],
  grass: [1,152,252,387,495,650,722,810,906]
} };
```

The first screen offers six eggs: one `classic` starter, one from each other pool, the `extra` species, and one random pool member. `taps` is how many taps crack an egg. Each starter's first move is set in `G.STARTERS` above it.

### Add a species

1. **Data.** Add an entry to `G.DEX` in [`js/data/pokedex.js`](../js/data/pokedex.js):

   ```js
   {"dex":2001,"name":G.L('dex.2001'),"types":["fire","rock"],"hp":96,"spd":100,"atk":1.12,
    "rarity":3,"bst":420,"starter":false,"gen":1}
   ```

   `hp`, `spd` and `atk` are game stats. `rarity` is 1–5 (the gacha tier, where 5 is legendary). `bst` decides which enemy tier it appears in. Add `"leg":true` for a rift legendary.
2. **Art.** Put sprite sheets in `assets/pokemon/2001/`: `Idle.png`, `Walk.png`, `Attack.png`, `Shoot.png`, `Charge.png`, `Hurt.png`, `Faint.png`, plus `portrait.png`. Each sheet has one row per direction (8 rows in this order: down, down-right, right, up-right, up, up-left, left, down-left) and one column per frame. This is the PMD SpriteCollab layout.
3. **Geometry.** Add a line to `G.SPRITE_META` in [`js/data/sprites-meta.js`](../js/data/sprites-meta.js) with the frame size, count, per-frame durations (in 1/60 s) and foot anchor for each animation. Copy a species with a similar body as a template. A species without a meta entry never spawns, which is a safe way to stage art.
4. **Region and gacha.** Add the number to its region's `dex` list in [`js/data/region-dex.js`](../js/data/region-dex.js), so the banner and Pokédex include it.
5. **Name.** Register `dex.2001` in an English catalog.

### Add a region

1. Add a biome to `ALL` in [`js/data/regions.js`](../js/data/regions.js), with its floor and dirt palettes, prop type (`tree`, `ruin`, `pine`, `lamp`, `topiary`, `palm`, `crystal`) and densities:

   ```js
   {id:'ember-isles',name:'Ember Isles',shape:'coast',prop:'palm',
    floor:['#6b3a2e','#77432f','#5e3328'],dirt:['#c27b47','#b56f3e','#d08a55'],tree:.03,grass:.02},
   ```
2. Add its unlock level to `G.REGIONS.unlockLevels` in [`js/core/proto-config.js`](../js/core/proto-config.js), add its species list to [`js/data/region-dex.js`](../js/data/region-dex.js), and add a card image at `assets/regions/<id>.png`.

### Add a language

Copy `js/data/lang-en.js` to `lang-<code>.js`, translate the values (keep the keys), and add the code to `LANGS`, `NAMES` and `CODES` in [`js/core/i18n.js`](../js/core/i18n.js) and to [`js/core/lang-boot.js`](../js/core/lang-boot.js). Any missing key falls back to English.

### Add a new script

Create the file, for example `js/systems/my-feature.js`, which defines `G.MyFeature = (() => { ... })();`, then add one line to [index.html](../index.html) after the files it depends on:

```html
<script defer src="js/systems/my-feature.js"></script>
```

> `index.html` is generated from `dev.html` by the original export tooling, which is not part of this repo. In a fork, edit `index.html` directly and keep `dev.html` in sync (or delete it).

## 4. Replace the creatures with your own

To make an original game on this engine, for example one you can sell (see [licensing](#licensing-for-forks)):

1. **Art.** Replace every `assets/pokemon/<id>/` folder with your own sheets in the same layout and regenerate `G.SPRITE_META`. Replace portraits, item icons (`assets/items/`), UI art (`assets/ui/`), region cards and the logo (`assets/icons/`).
2. **Names and data.** Rewrite `G.DEX` with your creatures. Rename moves and items in the language catalogs. The numbers and behaviours can stay.
3. **Text.** Search the catalogs for franchise names, such as region names, "Pokéball", "Meowth's shop" and "Snorlax", and rename them.
4. **Brand.** Update `<title>`, [manifest.webmanifest](../manifest.webmanifest), the favicon and the About screen, and keep the PokéTide credit there ([LICENSE](../LICENSE) §2b).
5. **Remove what you don't use.** For example, delete the Mega scenes in `js/entities/mega-*` and the `js/systems/mega-*` moves, and remove their `<script>` lines.

## 5. Ship it

The client is a static site, so any static host works: GitHub Pages, Cloudflare Pages, Netlify, itch.io (as an HTML5 zip) or your own nginx.

- **GitHub Pages:** go to Settings → Pages → *Deploy from a branch* → `main` / root. The game is served at `https://<you>.github.io/<repo>/`.
- **Cloudflare Pages:** connect the repo with no build command and output directory `/`. [`_headers`](../_headers), [`_redirects`](../_redirects) and [`_routes.json`](../_routes.json) are already in Pages format.
- **itch.io:** zip the folder with `index.html` at its root and upload it as an HTML game.
- **Desktop:** [`desktop/`](../desktop/) is an Electron wrapper. Change `poketide.updateUrl` and the app id in `desktop/package.json`, then run `npm install && npm run dist`.

Bump [version.json](../version.json) when you deploy, so open clients pick up the update.

## 6. The optional backend

Without a backend, the game runs fully offline as a single player with local saves. Accounts, cloud saves, leaderboards, Daily, co-op, duel, chat, clans and rewards need these parts:

| Part | Where | Runs on |
|---|---|---|
| HTTP API (`/api/*`) | [`functions/`](../functions/) + shared code in [`server/`](../server/) | Cloudflare Pages Functions |
| Database | [`migrations/`](../migrations/) | Cloudflare D1 (SQLite): apply in order with `wrangler d1 migrations apply` |
| Realtime rooms | [`workers/coop`](../workers/coop/), [`workers/duel`](../workers/duel/), [`workers/chat`](../workers/chat/) | Cloudflare Workers + Durable Objects (see each `wrangler.toml.example`) |

The client calls `/api/*` on its own origin, so deploy the functions in the same Pages project as the static files. The functions reach the database and the rooms through bindings: `DB` (D1), plus Durable Object bindings such as `COOP_ROOMS` and `CHAT_HUB`. Feature switches like `COOP_ENABLED` are environment variables. Turn on the matching client flags too. The server checks runs itself (for example `server/plausible.js` and the run-clear proofs) and does not trust client scores, so keep that logic if you run boards.

## Licensing for forks

| Material | License | What it means for your fork |
|---|---|---|
| PokéTide code and original assets | [PokéTide Visible Attribution License](../LICENSE) | Use, modify and sell freely, **but** keep the credit `PokéTide by Mnilax (https://x.com/Mnilax). Original repository: https://github.com/Mnilax/poketide` near the top of your README **and** in an About or Credits screen of every build. Mark your changes. A breach ends your license. |
| Creature sprites and portraits | SpriteCollab, [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) | **Noncommercial only**, with credit to the artists ([CREDITS.md](../CREDITS.md)). For a paid game, replace them. |
| Fonts, libraries, other components | see [THIRD_PARTY/](../THIRD_PARTY/) and [assets/fonts/](../assets/fonts/) | Keep their notices. They take priority for the files they cover. |
| Franchise names and designs | their rights holders | Not licensed by this repo. An original game should use original creatures. |

## Debugging tips

- Open DevTools → Console. `G.Game.player` is the live partner (`hp`, `maxHp`, `level`, `moves`), `G.Game.player.S` holds its resolved stats, and `G.DB.save` is the save object.
- `G.Moves.BY_ID['magma-burst']`, `G.Items.BY.lavacharm` and `G.DEX_BY[2001]` let you check that your new content registered.
- A `Missing UI key: …` error means a `G.L()` key has no English string.
- A species that never appears is usually missing from `G.SPRITE_META`, or its `bst` is outside every enemy tier.
- The wiki in [`wiki/`](../wiki/) is generated output, so update or remove it in your fork. Its shared style and search live in [`wiki/assets/`](../wiki/assets/).
