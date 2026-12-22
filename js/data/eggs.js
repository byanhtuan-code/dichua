// Prototype-0 v2 tuning. Implemented from the specification; no external code copied.
G.EGG_TIERS = { common: { steps: 2000, refund: 300 }, rare: { steps: 4000, refund: 600 }, ultra: { steps: 8000, refund: 1200 } };
G.EGGS = { slots: 3, perRun: 2, stepPx: 32, shinyOdds: 1 / 100, newWeight: 3 };
G.EGG_SOURCES = {
  boss: { chance: .15, odds: { common: 70, rare: 25, ultra: 5 } },
  chest: { chance: .10, odds: { common: 85, rare: 15 } },
  rift: { chance: .40, odds: { rare: 65, ultra: 35 } },
  judgment: { chance: 1, odds: { ultra: 1 } }
};
G.EGG_RARITIES = { common: [1,2], rare: [3], ultra: [4,5] };
// Ghost Night Dark Egg (1.15 event, night calendar): rare steps; hatches a Ghost or Dark species of the Pokédex
// (no legendary or mythical one), new species weighted by newWeight; shiny odds as any egg, times the egg's shinyX (night 10: x3).
G.EGG_DARK = { tier: 'rare', types: ['ghost', 'dark'] };
