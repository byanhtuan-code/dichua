/* Halloween event "hw26" run data: floors, waves, enemy pools, bosses and the darkness. Only Ghost and Dark species from the
   local Pokédex appear. Enemy stats reuse the wild-tier templates (G.Enemies.TIERS, BOSS_SLOTS) so the mode stays inside the
   game's existing scale; every event-only number is here, one place for owner tuning after playtests.
   Server-side numbers (candle rates, Candle Book, achievements, prizes) are not here: the server sends them (docs/event-halloween/API.md). */
G.EVENT_HW = (() => {
  // Enemy pools by stage: [dex, role]. Roles map to existing enemy behaviors (see js/data/enemies.js).
  const POOLS = [
    // Floors 1-2.
    [[92, 'chase'], [353, 'chase'], [355, 'tank'], [261, 'chase'], [198, 'ranged'], [570, 'runner'], [562, 'chase'], [425, 'chase'], [607, 'ranged'], [509, 'runner']],
    // Floors 3-4.
    [[93, 'ranged'], [354, 'chase'], [356, 'tank'], [200, 'ranged'], [262, 'charger'], [359, 'charger'], [563, 'tank'], [608, 'ranged'], [228, 'chase'], [215, 'runner'], [710, 'chase'], [708, 'chase']],
    // Floors 5-6 and every later floor.
    [[429, 'ranged'], [426, 'tank'], [430, 'ranged'], [477, 'tank'], [609, 'ranged'], [571, 'charger'], [442, 'tank'], [711, 'chase'], [709, 'charger'], [197, 'tank'], [229, 'charger'], [461, 'runner']]
  ];
  // Floor bosses 1-6, then Gengar on floor 7. Endless floors cycle through ENDLESS_BOSSES.
  const BOSSES = [262, 356, 430, 429, 609, 477];
  const FINAL = { floor: 7, dex: 94 };
  const ENDLESS_BOSSES = [359, 442, 571, 709, 711, 229, 426, 197, 461, 354];

  return Object.freeze({
    id: 'hw26',
    POOLS, BOSSES, FINAL, ENDLESS_BOSSES,
    // Waves per floor; the last wave of each floor is the boss wave.
    WAVES: 3,
    // Enemies per ordinary wave: base + perFloor * (floor - 1), capped.
    wave: { base: 10, perFloor: 3, max: 40, trickle: 0.3, timeout: 75, escort: 6 },
    // Pause between floors, seconds.
    breakS: 5,
    // Simulated run time used for enemy scaling on floor f: stepS per floor up to the final floor, endlessS per floor after it.
    scaleT: { stepS: 90, endlessS: 110 },
    // Extra health per endless floor (compounding) so the endless part decides the board.
    endlessHp: 1.12, endlessDmg: 1.05,
    // Enemy damage and XP factors, the same as the ordinary spawner (js/systems/spawner.js DMG_K, XP_K).
    dmgK: 2.4, xpK: 5.6,
    // Boss health: BOSS_SLOTS[min(floor-1, 4)] × bossHp; Gengar × finalHp on top. G.BOSS_FLOOR still applies.
    bossHp: 1.35, bossDmg: 1.2, finalHp: 1.6,
    // Owner decision 22.10: event bosses drop no yellow (or x10) tickets on any floor; coins, the Pokeball and stardust stay as in Daily.
    bossTickets: false,
    // Darkness: sight radius (world units) by floor; candles on the map light a circle and heal once.
    dark: { alpha: 0.9, sight: [[1, 190], [4, 170], [7, 150]], fade: 46 },
    candle: { perFloor: 6, minD: 260, maxD: 760, touch: 30, light: 210, heal: 0.15 },
    // A run longer than this ends on its own (the server's run time ceiling is 3600 s).
    maxTimeS: 3540
  });
})();
