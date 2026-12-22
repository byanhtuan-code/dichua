import { killCeiling, levelCeiling, MAX_TIME_S } from './plausible.js';
import { COOP_CONFIG } from './coop-config.js';

const cap = (value, high, low = 0) => Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : low;
const integer = (value, high, low) => Math.floor(cap(value, high, low));
const list = (value, limit, valid) => Array.isArray(value) ? value.filter(valid).slice(0, limit) : [];

export async function rewardCheckpoint(input, { age, rosterSize, partner, mega, evRegion }) {
  const { withCoopSettlement } = await import('./mega-region-pull.js');
  return withCoopSettlement(game => {
    const hasDex = n => Number.isSafeInteger(n) && Object.hasOwn(game.DEX_BY, n);
    const time = cap(input.time, Math.min(MAX_TIME_S, age / 1000));
    const teamBudget = Math.ceil(killCeiling(time) * (1 + COOP_CONFIG.balance.spawnRatePerExtraPlayer * (rosterSize - 1)));
    const kills = integer(input.kills, teamBudget);
    const bosses = integer(input.bosses, Math.min(kills, 118));
    const ko = {};
    let remaining = kills;
    for (const [dex, count] of Object.entries(input.ko || {})) {
      if (!hasDex(Number(dex)) || String(Number(dex)) !== dex) continue;
      const accepted = integer(count, remaining);
      if (accepted) { ko[dex] = accepted; remaining -= accepted; }
    }
    const dex = hasDex(partner) ? partner : 0;
    return {
      dex, mega, totals: {
        time, kills, bosses, level: integer(input.level, levelCeiling(teamBudget), 1),
        minis: integer(input.minis, kills), goldTotal: integer(input.goldTotal, 4_420_600),
        ko, bossKills: list(input.bossKills, bosses, hasDex), legendWins: list(input.legendWins, bosses, hasDex),
        megaKills: list(input.megaKills, Math.min(kills, 118), hasDex),
        megaForms: list(input.megaForms, Math.min(kills, 118), k => typeof k === 'string' && /^[a-z0-9/_-]{1,32}$/i.test(k)),
        newSeen: list(input.newSeen, 64, hasDex), shinies: integer(input.shinies, 512),
        legends: integer(input.legends, bosses), evo: integer(input.evo, 3),
        types: [...new Set(list(input.types, 2, type => Object.hasOwn(game.U.TYPE_COLOR, type)))],
        hardReward: [1.2, 1.4, 1.6].includes(input.hardReward) ? input.hardReward : 0,
        t1: integer(input.t1, game.TICKETS.capT1), t10: integer(input.t10, game.TICKETS.capT10),
        eggCargo: list(input.eggCargo, game.EGGS.perRun + 1, tier => Object.hasOwn(game.EGG_TIERS, tier)),
        judge: input.judge && typeof input.judge === 'object' ?
          { time: cap(input.judge.time, time), bosses: integer(input.judge.bosses, 118) } : null,
        ...(typeof evRegion === 'string' && Object.hasOwn(game.Regions?.BY || {}, evRegion) ? { region: evRegion } : {})
      }
    };
  });
}

// Uses the same settlement as Game.endRun on the server's unchanged save clone.
export async function applyCoopReward(save, { key, totals, mega, dex }, now, ivev = false) {
  const { withCoopSettlement } = await import('./mega-region-pull.js');
  return withCoopSettlement(game => {
    const player = { ...totals, starterDex: dex, evolutionStage: totals.evo, mon: { types: totals.types } };
    save.stats ||= {};
    for (const name of ['runs', 'totalKills', 'bestTime', 'bestLevel', 'coinsEarned']) save.stats[name] ??= 0;
    save.coins ??= 0;
    game.DB = { save, commit() {} };
    try {
      game.Eco.resetRunCounters(player, totals.legends);
      game.Eco.settleRunRewards(save, player, totals.time, {
        coop: true, megaMode: mega, region: null, evKey: totals.region ? key : null, evRegion: totals.region || null, shinies: totals.shinies, now, silent: true,
        hardK: totals.hardReward ? { reward: totals.hardReward } : null, judge: totals.judge,
        eggCargo: totals.eggCargo.map(tier => ({ tier })),
        bank() {
          if (!totals.t1 && !totals.t10) return;
          save.tickets ||= { t1: 0, t10: 0 };
          save.tickets.t1 += totals.t1 || 0;
          save.tickets.t10 += totals.t10 || 0;
        }
      });
    } finally {
      delete game.DB;
    }
  }, ivev);
}
