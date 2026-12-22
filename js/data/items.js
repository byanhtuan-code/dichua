/* Run items (1.1). Pokeballs, Meowth's shop and bosses offer items; each pick adds one stack up to the
 * item's max. stats apply per stack in the "items" group of systems/stats.js. hook names special
 * behaviour handled by systems/run-items.js. locked items open when a save.stats counter reaches n,
 * then cost dust in the Lab. Text: names item.<id>, descriptions item.<id>.desc with {0}.. filled from args.
 * args is computed from the item's own stats and hook fields (and the shared constants below) whenever it is read, so
 * a changed number changes the description too; no number is written twice. */
G.Items = (() => {
  const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  const RARITY_COLOR = { common: '#9aa8bd', uncommon: '#5fd08a', rare: '#5fb0ff', epic: '#c47bff', legendary: '#ffcb3d' };
  const pct = v => Math.round(v * 100);
  // Items a Pokeball offers before Honey (systems/balls.js adds S.choices to it).
  const BASE_CHOICES = 3;
  // Fire Stone and Ice Stone explosion (systems/run-items.js onKill): damage base + perLevel * player level, in radius.
  const BLAST = Object.freeze({ base: 20, perLevel: 6, radius: 70, lockout: 0.5 });
  const L = [];
  const def = (id, rarity, max, stats, args, extra = {}) => {
    const it = Object.assign({ id, rarity, max, stats }, extra);
    Object.defineProperty(it, 'args', { enumerable: true, get: () => args(it) });
    L.push(it);
  };

  // Legendary.
  def('maxrevive', 'legendary', 3, {}, it => [pct(it.revive)], { name: G.L('item.maxrevive'), hook: 'revive', revive: 0.6 });
  def('rarecandy', 'legendary', 10, { dmg: 0.05 }, it => [it.levels, pct(it.stats.dmg)], { name: G.L('item.rarecandy'), hook: 'levels', levels: 2 });
  def('masterball', 'legendary', 1, { dmg: 0.25, luck: 10 }, it => [pct(it.stats.dmg), it.stats.luck], { name: G.L('item.masterball') });
  // Epic.
  def('maxpp', 'epic', 10, { proj: 1 }, it => [it.stats.proj], { name: G.L('item.maxpp') });
  def('maxelixir', 'epic', 10, { atkSpd: 0.2 }, it => [pct(it.stats.atkSpd)], { name: G.L('item.maxelixir') });
  def('shinystone', 'epic', 10, { dmg: 0.15, area: 0.15 }, it => [pct(it.stats.dmg), pct(it.stats.area)], { name: G.L('item.shinystone') });
  def('duskstone', 'epic', 10, { critDmg: 0.4, crit: 0.08 }, it => [pct(it.stats.critDmg), pct(it.stats.crit)], { name: G.L('item.duskstone') });
  // Rare.
  def('lifeorb', 'rare', 5, { dmg: 0.3, hpPct: -0.1 }, it => [pct(it.stats.dmg), pct(-it.stats.hpPct)], { name: G.L('item.lifeorb') });
  def('choiceband', 'rare', 5, { dmg: 0.35, atkSpd: -0.08 }, it => [pct(it.stats.dmg), pct(-it.stats.atkSpd)], { name: G.L('item.choiceband') });
  def('choicescarf', 'rare', 5, { spd: 0.2, atkSpd: 0.1 }, it => [pct(it.stats.spd), pct(it.stats.atkSpd)], { name: G.L('item.choicescarf') });
  def('expertbelt', 'rare', 10, {}, it => [pct(it.superDmg)], { name: G.L('item.expertbelt'), hook: 'superDmg', superDmg: 0.3 });
  def('assaultvest', 'rare', 10, { armor: 12, hpPct: 0.12 }, it => [it.stats.armor, pct(it.stats.hpPct)], { name: G.L('item.assaultvest') });
  def('expshare', 'rare', 10, { xp: 0.25, pickup: 0.2 }, it => [pct(it.stats.xp), pct(it.stats.pickup)], { name: G.L('item.expshare') });
  def('starpiece', 'rare', 10, { luck: 20 }, it => [it.stats.luck], { name: G.L('item.starpiece') });
  def('metronome', 'rare', 3, {}, it => [pct(it.step), it.every, pct(it.cap)], { name: G.L('item.metronome'), hook: 'metronome', step: 0.04, every: 10, cap: 0.4 });
  // Uncommon.
  def('quickclaw', 'uncommon', 10, { atkSpd: 0.1 }, it => [pct(it.stats.atkSpd)], { name: G.L('item.quickclaw') });
  def('shellbell', 'uncommon', 10, { lifesteal: 0.01 }, it => [pct(it.stats.lifesteal), pct(G.ITEM_EFFECTS.bellRate), pct(G.ITEM_EFFECTS.bellQueue)], { name: G.L('item.shellbell') });
  def('leftovers', 'uncommon', 10, { regen: 1.2 }, it => [it.stats.regen], { name: G.L('item.leftovers') });
  def('rockyhelmet', 'uncommon', 10, { thorns: 25 }, it => [it.stats.thorns], { name: G.L('item.rockyhelmet') });
  def('amuletcoin', 'uncommon', 10, { gold: 0.25 }, it => [pct(it.stats.gold)], { name: G.L('item.amuletcoin') });
  def('luckyegg', 'uncommon', 10, { xp: 0.15 }, it => [pct(it.stats.xp)], { name: G.L('item.luckyegg') });
  def('muscleband', 'uncommon', 10, { dmg: 0.15 }, it => [pct(it.stats.dmg)], { name: G.L('item.muscleband') });
  def('scopelens', 'uncommon', 10, { critDmg: 0.3 }, it => [pct(it.stats.critDmg)], { name: G.L('item.scopelens') });
  def('lightclay', 'uncommon', 10, { dur: 0.2 }, it => [pct(it.stats.dur)], { name: G.L('item.lightclay') });
  def('sitrusberry', 'uncommon', 3, {}, it => [pct(it.below), pct(it.heal), it.every], { name: G.L('item.sitrusberry'), hook: 'sitrus', below: 0.3, heal: 0.35, every: 45 });
  def('smokeball', 'uncommon', 3, {}, it => [pct(it.chance), it.dur, pct(it.cap)], { name: G.L('item.smokeball'), hook: 'smoke', chance: 0.25, dur: 1.5, cap: 0.75 });
  def('flameorb', 'uncommon', 10, { burn: 0.05 }, it => [pct(it.stats.burn), G.ITEM_EFFECTS.burnStacks, G.ITEM_EFFECTS.burnDuration], { name: G.L('item.flameorb') });
  def('toxicorb', 'uncommon', 10, { poison: 0.05 }, it => [pct(it.stats.poison), G.ITEM_EFFECTS.poisonStacks, G.ITEM_EFFECTS.poisonDuration], { name: G.L('item.toxicorb') });
  def('snowball', 'uncommon', 10, { slow: 0.06 }, it => [pct(it.stats.slow), pct(G.ITEM_EFFECTS.slowFactor), G.ITEM_EFFECTS.slowDuration], { name: G.L('item.snowball') });
  def('bigroot', 'uncommon', 10, { heal: 0.15 }, it => [pct(it.stats.heal)], { name: G.L('item.bigroot') });
  // Common: 18 type boosters, then 8 others.
  const BOOST = { silkscarf: 'normal', charcoal: 'fire', mysticwater: 'water', miracleseed: 'grass', magnet: 'electric',
    nevermeltice: 'ice', blackbelt: 'fighting', poisonbarb: 'poison', softsand: 'ground', sharpbeak: 'flying',
    twistedspoon: 'psychic', silverpowder: 'bug', hardstone: 'rock', spelltag: 'ghost', dragonfang: 'dragon',
    blackglasses: 'dark', metalcoat: 'steel', fairyfeather: 'fairy' };
  // Names stay literal G.L('item.<id>') keys: official item names are not machine-translated.
  def('silkscarf', 'common', 10, { typeDmg: { normal: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.silkscarf'), type: 'normal', booster: true });
  def('charcoal', 'common', 10, { typeDmg: { fire: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.charcoal'), type: 'fire', booster: true });
  def('mysticwater', 'common', 10, { typeDmg: { water: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.mysticwater'), type: 'water', booster: true });
  def('miracleseed', 'common', 10, { typeDmg: { grass: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.miracleseed'), type: 'grass', booster: true });
  def('magnet', 'common', 10, { typeDmg: { electric: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.magnet'), type: 'electric', booster: true });
  def('nevermeltice', 'common', 10, { typeDmg: { ice: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.nevermeltice'), type: 'ice', booster: true });
  def('blackbelt', 'common', 10, { typeDmg: { fighting: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.blackbelt'), type: 'fighting', booster: true });
  def('poisonbarb', 'common', 10, { typeDmg: { poison: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.poisonbarb'), type: 'poison', booster: true });
  def('softsand', 'common', 10, { typeDmg: { ground: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.softsand'), type: 'ground', booster: true });
  def('sharpbeak', 'common', 10, { typeDmg: { flying: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.sharpbeak'), type: 'flying', booster: true });
  def('twistedspoon', 'common', 10, { typeDmg: { psychic: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.twistedspoon'), type: 'psychic', booster: true });
  def('silverpowder', 'common', 10, { typeDmg: { bug: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.silverpowder'), type: 'bug', booster: true });
  def('hardstone', 'common', 10, { typeDmg: { rock: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.hardstone'), type: 'rock', booster: true });
  def('spelltag', 'common', 10, { typeDmg: { ghost: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.spelltag'), type: 'ghost', booster: true });
  def('dragonfang', 'common', 10, { typeDmg: { dragon: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.dragonfang'), type: 'dragon', booster: true });
  def('blackglasses', 'common', 10, { typeDmg: { dark: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.blackglasses'), type: 'dark', booster: true });
  def('metalcoat', 'common', 10, { typeDmg: { steel: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.metalcoat'), type: 'steel', booster: true });
  def('fairyfeather', 'common', 10, { typeDmg: { fairy: 0.3 }, dmg: 0.03 }, it => [pct(it.stats.typeDmg[it.type]), pct(it.stats.dmg)], { name: G.L('item.fairyfeather'), type: 'fairy', booster: true });
  def('oranberry', 'common', 10, { hp: 15 }, it => [it.stats.hp], { name: G.L('item.oranberry') });
  def('quickpowder', 'common', 10, { spd: 0.07 }, it => [pct(it.stats.spd)], { name: G.L('item.quickpowder') });
  def('brightpowder', 'common', 10, { dodge: 0.04 }, it => [pct(it.stats.dodge)], { name: G.L('item.brightpowder') });
  def('razorclaw', 'common', 10, { crit: 0.06 }, it => [pct(it.stats.crit)], { name: G.L('item.razorclaw') });
  def('widelens', 'common', 10, { area: 0.1 }, it => [pct(it.stats.area)], { name: G.L('item.widelens') });
  def('safetygoggles', 'common', 10, { armor: 5 }, it => [it.stats.armor], { name: G.L('item.safetygoggles') });
  def('nugget', 'common', 10, { gold: 0.15 }, it => [pct(it.stats.gold)], { name: G.L('item.nugget') });
  def('bignugget', 'common', 5, { ballCost: 0.08 }, it => [pct(it.stats.ballCost), pct(G.Stats.BALL_COST_MAX)], { name: G.L('item.bignugget') });
  // Unlocked by a condition, then bought with dust in the Lab.
  const lock = (stat, n, dust) => ({ stat, n, dust });
  def('focussash', 'rare', 1, {}, it => [pct(it.chance), it.every], { name: G.L('item.focussash'), hook: 'sash', chance: 0.15, every: 20, locked: lock('runs', 3, 150) });
  def('honey', 'epic', 1, { choices: 1 }, it => [BASE_CHOICES + it.stats.choices, BASE_CHOICES], { name: G.L('item.honey'), locked: lock('ballsOpened', 30, 450) });
  def('kingsrock', 'uncommon', 10, { stun: 0.06 }, it => [pct(it.stats.stun), it.stunDur, G.ITEM_EFFECTS.slowDuration], { name: G.L('item.kingsrock'), stunDur: 0.5, locked: lock('totalKills', 2000, 250) });
  def('protectivepads', 'uncommon', 3, { contactLess: 0.3 }, it => [pct(it.stats.contactLess)], { name: G.L('item.protectivepads'), locked: lock('bestTime', 600, 200) });
  def('lumberry', 'rare', 3, {}, it => [it.every, pct(it.heal)], { name: G.L('item.lumberry'), hook: 'lum', every: 30, heal: 0.2, locked: lock('bestLevel', 25, 350) });
  def('eviolite', 'rare', 1, {}, it => [pct(it.armorK), pct(it.hpK)], { name: G.L('item.eviolite'), hook: 'eviolite', armorK: 0.5, hpK: 0.25, locked: lock('evolutions', 5, 600) });
  def('firestone', 'epic', 1, {}, it => [it.blast.base, it.blast.perLevel, it.blast.radius, it.blast.lockout], { name: G.L('item.firestone'), hook: 'burnBlast', blast: BLAST, locked: lock('burned', 600, 400) });
  def('icestone', 'epic', 1, {}, it => [it.blast.base, it.blast.perLevel, it.blast.radius, it.blast.lockout], { name: G.L('item.icestone'), hook: 'slowBlast', blast: BLAST, locked: lock('slowed', 600, 400) });
  def('stickybarb', 'uncommon', 5, {}, it => [it.dps, it.radius, it.tick], { name: G.L('item.stickybarb'), hook: 'barb', dps: 5, radius: 70, tick: 0.5, locked: lock('bossesTotal', 3, 400) });
  def('revive', 'epic', 3, {}, it => [pct(it.revive)], { name: G.L('item.revive'), hook: 'revive', revive: 0.35, locked: lock('bestTime', 1500, 900) });
  def('powerbracer', 'epic', 3, { dmg: 0.4, spd: -0.15 }, it => [pct(it.stats.dmg), pct(-it.stats.spd)], { name: G.L('item.powerbracer'), locked: lock('totalKills', 10000, 1200) });
  def('reapercloth', 'legendary', 1, {}, it => [pct(it.per), it.kills, pct(it.cap)], { name: G.L('item.reapercloth'), hook: 'reaper', per: 0.01, kills: 100, cap: 0.3, locked: lock('judged', 1, 1500) });
  def('cometshard', 'legendary', 1, { gold: 0.4, luck: 30 }, it => [pct(it.stats.gold), it.stats.luck], { name: G.L('item.cometshard'), locked: lock('ballsOpened', 100, 1800) });
  def('moonstone', 'legendary', 3, { proj: 2, area: 0.25 }, it => [it.stats.proj, pct(it.stats.area)], { name: G.L('item.moonstone'), locked: lock('riftWins', 3, 2000) });

  const BY = {};
  for (const it of L) BY[it.id] = it;
  const name = id => BY[id].name;
  const desc = id => G.L('item.' + id + '.desc', ...BY[id].args);
  const color = id => RARITY_COLOR[BY[id].rarity];

  return { LIST: L, BY, RARITIES, RARITY_COLOR, BOOST, BASE_CHOICES, BLAST, name, desc, color, pct };
})();
