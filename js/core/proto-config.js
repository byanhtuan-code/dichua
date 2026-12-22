// Prototype-0: all tuning and feature gates live here.
G.GAME_NAME = 'PokéTide';
// Release label for the integrated candidate; production hotfixes are retained in its ancestry.
G.PUBLIC_VERSION = '1.49';
// T132: the one version shown to players (menu badge and Settings > About). The release build writes it into the
// pt-build-version meta (tools/build.js --release-version); PUBLIC_VERSION is only the fallback for an unbuilt page.
G.displayVersion = () => (typeof document !== 'undefined' && document.querySelector('meta[name="pt-build-version"]')?.content) || G.PUBLIC_VERSION || '';
G.UI_RESTYLE_ENABLED = false;
G.UI_V2_ENABLED = false;
// T134: the player picks the interface in Settings > Graphics. OFF: the build value above decides. ON: the choice kept on
// this device decides instead, and no choice, another value or blocked storage means the old interface. Resolved once
// here, before any other script reads G.UI_V2_ENABLED; a change reloads the page (js/ui/settings-ui.js). With the choice ON
// the old interface also takes the behaviour fixes made with UI v2: Esc, Back and late choices over pause sub-screens, Tab in menus.
G.UI_V2_CHOICE = true;
G.UIChoice = {
  KEY: 'pt.uiV2',
  read() { try { return localStorage.getItem(this.KEY) === '1'; } catch (e) { return false; } },
  /* Returns false when this browser did not keep the value. */
  store(on) {
    const value = on ? '1' : '0';
    try { localStorage.setItem(this.KEY, value); return localStorage.getItem(this.KEY) === value; } catch (e) { return false; }
  }
};
if (G.UI_V2_CHOICE === true) G.UI_V2_ENABLED = G.UIChoice.read();
// 1.2: outside links, one place for the whole game (the Discord invite is permanent, no expiry, no use limit).
// 27.10 (owner): the official site, mail and Telegram bot; the Contact window names exactly these channels.
G.LINKS = (bot => Object.freeze({ site: 'https://poketide.com/', mail: '', telegramBot: bot,
  telegram: 'https://t.me/' + bot, discord: 'https://discord.gg/6HkrAkzfDB' }))('poketidegame');
// R16: Kanto and Johto open from the start; region N opens at unlockLevels[N] in region N-1 (and opens gacha banner N).
// unlockLevel is the 1.0 rule, kept only to accept regions an older save had already reached.
G.REGIONS = { unlockLevel:20, startOpen:2, unlockLevels:[0,0,21,23,25,26,28,29,30], lookInterval:240, lookFade:2.6, ownGenerationChance:.7,
  // 1.1a (owner): regions of generations 6-9 were closed for everyone, whatever the records: no runs, no banner. Kalos and
  // Alola open by the usual chain (owner, 27.10); Galar and Paldea stay closed. server/pt-daily.js keeps the same list.
  soon:['galar','paldea'] };
G.RARITY_CHOICE = { enabled: false };   // prototype: rarity choice presentation (js/ui/rarity-choice.js), local read-only preview, OFF
G.IVEV_ENABLED = false;
G.HP_STYLE_ENABLED = true;   // T015: device-local enemy and ordinary boss bar style.
// T041 unified seasons (Season tab + header countdown, js/ui/seasons-ui.js); also needs server SEASONS_ENABLED. Default OFF.
G.SEASONS = true;
G.PROFILE_V2 = true;   // T039: profile showcase (favourites, owned Mega forms, statistics, region progress). OFF until the owner's word.
G.COOP_BOARD_V2_TRAINER_CARD_ENABLED = true;   // T030: trainer cards on the co-op team board (js/ui/online-ui.js). OFF until the owner's word.
G.COOP_BOARD_V2_RETRY_ENABLED = true;   // T029: retry button on the co-op team board (js/ui/online-ui.js). OFF until the owner's word.
G.PROTO = { coopRestoreBeforeTap: false, menuShelf: false, unifiedUi: false, singleWorld: false, rifts: true, thief: true, gacha: true, coop: false, friends: false, ranking: false, accounts: false, language: 'en', autoPick: false,
  // Mega Evolution played in place on the field (pixel helix, burst, top banner; no scene, no pause). Default OFF.
  megaFieldEvolve: true,
  // T048: show a card alongside the Limited receipt text when a Mega form is earned.
  megaDropCard: true,
  // T037: solo choice of the evolution branch (Eevee first), js/systems/evo-branch.js. Default OFF.
  evolutionBranch: true };
// Radius used for every hit on the player, independent of the partner's sprite size.
// Mean body radius of the 29 starter lines (average of each line's species, then of the lines).
G.PLAYER_HIT_R = 13.6;
// Enemies and bosses are 10% weaker until 5:00 and return to full strength by 6:00.
G.EARLY_EASE = { k: 0.9, until: 300, full: 360 };
// Ordinary enemies (not bosses, Megas or legendaries) of an ordinary or Daily run get k times their full-strength health when
// they appear before G.EARLY_EASE.until, falling linearly to full strength by G.EARLY_EASE.full; the health part of
// G.EARLY_EASE does not apply to them. The event mode keeps production health. ASSUMPTION until the owner's playtest: one
// tuning value (k).
G.EARLY_HP = { k: 1.12 };
// Copies of one species kept before extra copies are recycled into coins.
G.COPY_CAP = 5;
G.DASH = { dist: 96, time: 0.16, iframes: 0.25, cd: 3.0, dmg: 25, dmgPerLvl: 0.05, knock: 60 };
/* 1.45 (owner 18.11, explicit numbers): Mega mode only. Enemy HP and damage start at x2 and rise linearly to x3 over
   rampSeconds of run time, then stay at x3. Ordinary runs are unaffected (js/systems/mega-mode.js enemyFactor). */
G.MEGA_MODE_DIFFICULTY = Object.freeze({ start: 2, end: 3, rampSeconds: 1500 });
G.DIFFICULTY = { tierFrom: [0,100,220,330,380,500], damage: 0.6, damageUntil: 300, damageFull: 600, density: 0.8, densityUntil: 120 };
Object.assign(G.DIFFICULTY, { enemyHp: 1.10, enemyDmg: 1.05 });   // rc-1.1b: every enemy, mini-boss, boss and rift legendary +10% HP, +5% damage.
// ASSUMPTION: owner accepted the full ticket set on 2026-10-25; pending owner playtest.
// Owner 2026-10-27: every run ticket rate x1.6 (from enemy 1/800, boss/Mega 1 + .10/.30, legend 3 + .50, thief .10, altar and
// rescue 1, caps 50/3). A yellow count with a fraction drops its whole part and one more with the fraction as chance.
G.TICKETS = { enemy: 1 / 500, bossT1: 1.6, bossT10: 0.16, megaT1: 1.6, megaT10: 0.48, legendT1: 4.8, legendT10: 0.80, chestT1: 0, chestT10: 0,
  thiefT1: 1.6, thiefT10: 0.16, altarT1: 1.6, rescueT1: 1.6, capT1: 80, capT10: 5 };
G.XP_CURVE = { from: 20, k: 0.015, pow: 2 };   // rc-1.1b: XP per level unchanged up to 20, then x(1 + k * (level - from)^pow).
G.SHINY = { rate: 1 / 4096, perRun: 2 };   // 1.2.1 provisional wild shiny chance and cap; not the gacha rate.
G.CROWD = { cap: 12, hp: 0.5, xp: 0.33, interval: 1 };
G.SPAWN_TUNING = { hpStart:1.4, hpEarly:2, hpEarlyUntil:300, hpFull:5, hpFullAt:900, eliteAfter:480, hordeHp:0.65 };
G.ENEMY_HEAL = { fraction:0.04, radius:130, maxTargets:4, receiveCooldown:3.5 };
// 1.1a (owner): rift legendaries get tougher by their order in a run: 1st x1.05, 2nd-4th x1.11, 5th and later x1.00.
G.RIFT_TUNING = { bossHp:0.65, bossHpByRift:[1.05, 1.11, 1.11, 1.11] };
// 1.1a (owner): boss HP never falls below the player's single-target damage per second (G.Judgment.dps) times these seconds:
// 3-minute bosses 10 s, Mega bosses 15 s, rift legendaries 20 s. Early bosses keep their formula (low damage, low floor).
G.BOSS_FLOOR = { boss:10, mega:15, rift:20 };

// Existing status and healing limits shared by behavior and item description arguments.
G.ITEM_EFFECTS = Object.freeze({ burnStacks: 8, burnDuration: 3, poisonStacks: 8, poisonDuration: 4,
  slowFactor: 0.35, slowDuration: 1.2, bellQueue: 0.08, bellRate: 0.04 });
