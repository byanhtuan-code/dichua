/* 1.1 economy: account Lab levels (save.lab, migrated from 1.0 per-species upgrades), stardust per run,
 * first run of the UTC day, Pokeball and Meowth prices, item unlock progress. save.coins holds stardust
 * (the field name stays for 1.0 saves and the cloud); pl.coins holds the run's gold. */
// Gold rocks (world props): chance per open floor tile, and +25% gold per 240 s phase.
G.GOLD_ROCK_P = 0.0025;
G.GOLD_ROCK_REGION = 0.25;

G.Eco = (() => {
  const BALL = { base: 30, grow: 1.18 };
  const SHOP_K = { common: 1.2, uncommon: 1.6, rare: 2.2, epic: 3, legendary: 4 };
  const SHOP = { refresh: 0.5, refreshGrow: 1.5, afterBuy: 1.15 };
  const DUST = { perTenSec: 1, boss: 15, mini: 5, shiny: 25, mega: 25, legend: 3, seenForm: 3, firstOfDay: 2 };

  const utcDay = (now = Date.now()) => Math.floor(now / 86400000);
  const runLedgers = new WeakMap();
  const legendCount = n => Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  function resetRunCounters(pl, legends = 0) { runLedgers.set(pl, { legends: legendCount(legends), seen: new WeakSet() }); }
  function runCounters(pl) { return { legends: runLedgers.get(pl)?.legends || 0 }; }

  // A local daily gift, not a server receipt. Selecting an old cloud copy can still lose or repeat it.
  async function claimDailyGift() {
    const requestedSave = G.DB.save;
    const claim = () => {
      const save = G.DB.save, day = utcDay();
      if (!save) return 'unavailable';
      if (save !== requestedSave) return 'conflict';
      const stored = G.DB.storedCopy;
      if (Math.max(save.stats?.lastGiftDay ?? -1, stored?.stats?.lastGiftDay ?? -1) >= day) return 'used';
      if (G.DB.foreign) return 'conflict';
      save.stats = save.stats || {}; save.tickets = save.tickets || { t1: 0, t10: 0 };
      const prevDay = save.stats.lastGiftDay, prevTickets = save.tickets.t10 || 0;
      save.stats.lastGiftDay = day; save.tickets.t10 = prevTickets + 1;
      const result = G.DB.commit(true);
      if (!result && !G.DB.guest) {
        if (prevDay === undefined) delete save.stats.lastGiftDay; else save.stats.lastGiftDay = prevDay;
        save.tickets.t10 = prevTickets;
        return 'storage';
      }
      return 'won';
    };
    // Cooperating same-origin tabs serialize the synchronous check/credit/save operation.
    // Without Web Locks, fail closed instead of claiming cross-tab atomicity.
    if (!globalThis.navigator?.locks?.request) return 'unavailable';
    return navigator.locks.request('poketide-daily-gift', claim);
  }

  /* Account Lab levels. 1.0 saves bought upgrades per species (save.pupg[dex]): the Lab takes the highest
     level of each upgrade across species and refunds the dust spent above it. Runs once (save.labV). */
  function migrate(save) {
    if (!save || save.labV >= 1) { if (save) save.lab = save.lab || {}; return 0; }
    const lab = Object.assign({}, save.lab || {}), per = save.pupg || {};
    let paid = 0;
    for (const d in per) for (const id in per[d]) {
      if (!G.Upgrades.BY[id]) continue;
      const lv = Math.max(0, Math.min(G.Upgrades.BY[id].max, Math.floor(+per[d][id] || 0)));
      paid += G.Upgrades.spent(id, lv, true);
      lab[id] = Math.max(lab[id] || 0, lv);
    }
    let kept = 0;
    for (const id in lab) if (G.Upgrades.BY[id]) kept += G.Upgrades.spent(id, lab[id], true);
    const refund = Math.max(0, paid - kept);
    save.coins = (save.coins || 0) + refund;
    save.lab = lab; save.labV = 1; save.labRefund = refund;
    return refund;
  }
  function lab(save) { if (!save) return {}; if (!save.lab) save.lab = {}; return save.lab; }

  /* Stardust for a finished run. d: { time, bosses, minis, shinies }. Marks the day as used when commit. */
  function runDust(save, d, commit = false, now) {
    // Eligibility is checked again at settlement; run-only discoveries never grant ownership.
    const newForms = [...new Set(d.newSeen || [])].filter(dex => Number.isInteger(dex) && G.DEX_BY[dex]
      && !save?.owned?.[dex] && !save?.seen?.[dex]);
    const parts = {
      time: Math.floor((d.time || 0) / 10) * DUST.perTenSec,
      bosses: (d.bosses || 0) * DUST.boss,
      minis: (d.minis || 0) * DUST.mini,
      shiny: (d.shinies || 0) * DUST.shiny,
      mega: (d.megas || 0) * DUST.mega,
      legend: (Number.isFinite(d.legends) ? Math.max(0, Math.floor(d.legends)) : 0) * DUST.legend,
      seen: newForms.length * DUST.seenForm
    };
    const base = parts.time + parts.bosses + parts.minis + parts.shiny + parts.mega + parts.legend + parts.seen;
    const first = firstRunToday(save, now);
    const dust = first ? base * DUST.firstOfDay : base;
    if (first) parts.first = dust - base;
    if (commit && save && base > 0) save.stats.lastDustDay = utcDay(now);   // An empty run keeps the bonus.
    if (commit && save && newForms.length) {
      save.seen = save.seen || {};
      const stamp = now ?? Date.now();
      for (const dex of newForms) save.seen[dex] = stamp;
    }
    return { parts, base, dust, first };
  }
  function firstRunToday(save, now) { return !save || !save.stats || (save.stats.lastDustDay || 0) < utcDay(now); }

  /* Price of the next paid Pokeball: base * grow^opened, reduced by Big Nugget (S.ballCost). */
  function ballPrice(opened, costK = 1) { return Math.round(BALL.base * Math.pow(BALL.grow, opened) * costK); }
  function shopPrice(ball, rarity, buys = 0) { return Math.round(ball * SHOP_K[rarity] * Math.pow(SHOP.afterBuy, buys)); }
  function refreshPrice(ball, n = 0) { return Math.round(ball * SHOP.refresh * Math.pow(SHOP.refreshGrow, n)); }

  /* Locked item progress: { stat, have, need, met, unlocked, dust }. */
  function unlockInfo(save, id) {
    const it = G.Items.BY[id];
    if (!it || !it.locked) return null;
    const have = Math.floor((save && save.stats && +save.stats[it.locked.stat]) || 0);
    return { stat: it.locked.stat, have: Math.min(have, it.locked.n), need: it.locked.n, met: have >= it.locked.n,
             unlocked: !!(save && save.itemsUnlocked && save.itemsUnlocked[id]), dust: it.locked.dust };
  }
  /* Spend dust to unlock a met item. */
  function unlock(save, id) {
    const u = unlockInfo(save, id);
    if (!u || u.unlocked || !u.met || save.coins < u.dust) return false;
    save.coins -= u.dust;
    save.itemsUnlocked = save.itemsUnlocked || {};
    save.itemsUnlocked[id] = Date.now();
    return true;
  }
  /* Count an account statistic used by item unlocks. */
  function tally(stat, n = 1) {
    const s = G.DB && G.DB.save;
    if (!s || !s.stats) return;
    s.stats[stat] = (s.stats[stat] || 0) + n;
  }

  /* Archive: items removed from Pokeball and shop rolls; slots = Lab archive level. */
  function archiveSlots(save) { return Math.max(0, Math.min(G.Upgrades.BY.archive.max, (lab(save).archive | 0))); }
  function toggleArchive(save, id) {
    save.archive = Array.isArray(save.archive) ? save.archive.filter(x => G.Items.BY[x]) : [];
    const i = save.archive.indexOf(id);
    if (i >= 0) { save.archive.splice(i, 1); return true; }
    if (save.archive.length >= archiveSlots(save)) return false;
    save.archive.push(id);
    return true;
  }

  // Gold from ordinary enemies: chance per knockout to drop 1 gold (balance knob, see tools/balance/gold-sim.mjs).
  const GOLD = { enemyChance: 0.12, enemyValue: 1, miniCoins: 5, miniValue: 3 };

  /* Knockout by the local player: species count, mini-bosses, item effects and gold. */
  function onKill(pl, e) {
    if (!pl || !e) return;
    const ledger = runLedgers.get(pl);
    if (ledger && e.dead && !e.remote && (e.legend || e.judge) && !ledger.seen.has(e)) {
      ledger.seen.add(e); ledger.legends++;
    }
    const dex = e.def && e.def.dex;
    if (dex) pl.ko[dex] = (pl.ko[dex] || 0) + 1;
    if (dex && e.boss && !e.legend && !e.judge) pl.bossKills.push(dex);
    if (dex && e.mega) {
      G.C8MegaClaims.defeated(e, Math.floor(G.Game.st.time * 1000));
      pl.megaKills.push(dex); pl.megaForms.push(e.mega.key);
    }
    if (e.mini) {
      pl.minis++;
      for (let i = 0; i < GOLD.miniCoins; i++) G.Pickups.drop('coin', e.x + G.U.rand(-30, 30), e.y + G.U.rand(-22, 22), GOLD.miniValue);
      G.Pickups.drop('item', e.x, e.y - 12, 0);
    } else if (!e.boss && !e.legend && !e.judge && e.behavior !== 'thief' && Math.random() < GOLD.enemyChance) {
      G.Pickups.drop('coin', e.x + 4, e.y - 2, GOLD.enemyValue);
    }
    G.RunItems.onKill(pl, e);
  }

  /* Account bookkeeping at the end of a run and data for the run summary. */
  function endOfRun(save, pl, time, region, { records = true, summary = true, evKey = null, evRegion = region, evBase = null } = {}) {
    const ko = save.koByDex = save.koByDex || {};
    const rows = Object.entries(pl.ko).map(([dex, n]) => ({ dex: +dex, n, isNew: !ko[dex] })).sort((a, b) => b.n - a.n);
    for (const [dex, n] of Object.entries(pl.ko)) ko[dex] = (ko[dex] || 0) + n;
    save.stats.minis = (save.stats.minis || 0) + pl.minis;
    let rec = null;
    if (region && records) {
      save.regionBest = save.regionBest || {};
      const prev = save.regionBest[region] || 0, t = Math.floor(time);
      rec = { region, prev, time: t, record: t > prev };
      if (t > prev) save.regionBest[region] = t;
    }
    // Nearest locked items: met conditions waiting for dust first, then the highest progress.
    const upcoming = !summary ? [] : G.Items.LIST.filter(it => it.locked && !(save.itemsUnlocked && save.itemsUnlocked[it.id]))
      .map(it => Object.assign({ id: it.id }, unlockInfo(save, it.id)))
      .sort((a, b) => (b.met - a.met) || (b.have / b.need - a.have / a.need)).slice(0, 2);
    // Mega bosses (E9): count and distinct forms for the achievements.
    if (pl.megaKills.length) {
      save.megaForms = save.megaForms || {};
      for (const k of pl.megaForms) save.megaForms[k] = 1;
      save.stats.megas = (save.stats.megas || 0) + pl.megaKills.length;
      save.stats.megaForms = Object.keys(save.megaForms).length;
    }
    const research = G.Research.applyRun(save, pl, region);
    const ev = G.IvEv ? G.IvEv.runEnd(save, pl, evRegion, evKey, evBase) : null;
    return { ko: rows.slice(0, 8), upcoming, rec, research, ...(ev ? { ev } : {}) };
  }

  function settleRunRewards(save, p, t, o) {
    const dustRun = G.Eco.runDust(save, { time: t, bosses: p.bosses, minis: p.minis, shinies: o.shinies, megas: p.megaKills.length, legends: G.Eco.runCounters(p).legends, newSeen: p.newSeen }, true, o.now);
    const parts = dustRun.parts;
    let coins = dustRun.dust;
    // 1.1b difficulty altars: +20% stardust per altar on top of the run's dust.
    if (o.hardK) { parts.hard = Math.round(coins * (o.hardK.reward - 1)); coins += parts.hard; dustRun.dust = coins; }
    const record = !o.megaMode && t > save.stats.bestTime;
    const runEnd = G.Eco.endOfRun(save, p, t, o.region, { records: !o.megaMode, summary: !o.silent, evKey: o.evKey || null, evRegion: o.evRegion ?? o.region, evBase: o.evBase ?? null });
    // 1.6: species mastery for this player's partner (each co-op player records their own).
    const mastery = G.Mastery.record(save, p.starterDex, { time: t, ko: p.kills, evo: p.evolutionStage || 0 });
    save.coins += coins;
    G.Eggs.finish(save, o.eggCargo);
    if (o.bank) o.bank();
    save.stats.runs++;
    save.stats.totalKills += p.kills;
    if (!o.megaMode) save.stats.bestTime = Math.max(save.stats.bestTime, Math.floor(t));
    if (o.coop) save.stats.bestGroupTime = Math.max(save.stats.bestGroupTime || 0, Math.floor(t));
    if (!o.megaMode) save.stats.bestLevel = Math.max(save.stats.bestLevel, p.level);
    save.stats.coinsEarned += coins;
    if (o.judge) G.Progress.event('judgeEnd', o.judge, o);
    if (o.afterJudge) o.afterJudge();
    G.Progress.event('runEnd', { time: t, level: p.level, coins: p.goldTotal || 0, types: p.mon.types, group: o.coop }, o);
    G.Progress.checkAch(o);
    return { dustRun, parts, coins, record, runEnd, mastery };
  }

  return { GOLD, onKill, endOfRun, settleRunRewards, BALL, SHOP_K, SHOP, DUST, utcDay, resetRunCounters, runCounters, claimDailyGift, migrate, lab, runDust, firstRunToday, ballPrice, shopPrice, refreshPrice,
           unlockInfo, unlock, tally, archiveSlots, toggleArchive };
})();
