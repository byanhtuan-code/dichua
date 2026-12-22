/* Auto pick: pure choosers for the level-up cards and the ball items. No DOM and no game state is touched, so Node can
   test it. A chooser only ever returns an index into the list the player is looking at; the screens apply the choice
   through their normal pick path. Behind G.PROTO.autoPick; the choosers themselves never read the flag. */
(function () {
  'use strict';
  const MODES = ['off', 'priority', 'random'];
  const PRESETS = ['attack', 'balanced', 'bulk', 'moves'];
  const CATS = ['evo', 'up', 'new', 'stat:damage', 'stat:hp', 'stat:defense', 'stat:other', 'gold'];
  // Preset order, best first. A ready evolution leads in every preset.
  const ORDER = {
    attack: ['evo', 'stat:damage', 'up', 'new', 'stat:other', 'stat:hp', 'stat:defense', 'gold'],
    balanced: ['evo', 'up', 'new', 'stat:damage', 'stat:hp', 'stat:defense', 'stat:other', 'gold'],
    bulk: ['evo', 'stat:hp', 'stat:defense', 'up', 'new', 'stat:damage', 'stat:other', 'gold'],
    moves: ['evo', 'new', 'up', 'stat:damage', 'stat:other', 'stat:hp', 'stat:defense', 'gold']
  };
  const STAT_CAT = { atk: 'stat:damage', hp: 'stat:hp', def: 'stat:defense', gold: 'gold' };

  /* Category of one card; anything unrecognised is 'other' and ranks after every listed category. */
  function categoryOf(card) {
    if (!card || typeof card !== 'object') return 'other';
    const key = typeof card.key === 'string' ? card.key : '';
    const type = card.type || key.split(':')[0];
    if (type === 'evo' || type === 'up' || type === 'new') return type;
    if (type === 'stat') {
      const id = key.slice(5);
      return STAT_CAT[id] || (id ? 'stat:other' : 'other');
    }
    return 'other';
  }

  // A card the player cannot take right now: missing, flagged as banned or disabled.
  const usable = c => !!c && typeof c === 'object' && !c.banned && !c.off;
  const rngOf = prefs => (prefs && typeof prefs.rng === 'function' ? prefs.rng : Math.random);
  function randomIndex(valid, prefs) {
    if (!valid.length) return -1;
    const r = rngOf(prefs)();
    const k = Math.min(valid.length - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * valid.length)));
    return valid[k];
  }

  /* chooseLevel(cards, pl, prefs) -> index into cards, or -1 when nothing may be chosen.
     prefs: { mode: 'off'|'priority'|'random', preset, rng }. The inputs are never changed. */
  function chooseLevel(cards, pl, prefs) {
    const mode = prefs && prefs.mode;
    if (!Array.isArray(cards) || !MODES.includes(mode) || mode === 'off') return -1;
    const valid = [];
    for (let i = 0; i < cards.length; i++) if (usable(cards[i])) valid.push(i);
    if (!valid.length) return -1;
    if (mode === 'random') return randomIndex(valid, prefs);
    const order = ORDER[prefs.preset] || ORDER.balanced;
    let best = -1, bestRank = Infinity, bestW = -Infinity;
    for (const i of valid) {
      const at = order.indexOf(categoryOf(cards[i]));
      const rank = at < 0 ? order.length : at;
      const w = Number.isFinite(cards[i].w) ? cards[i].w : 0;
      // Equal rank keeps the earlier card; cards outside the preset fall back to the heaviest one.
      if (rank < bestRank || (rank === order.length && rank === bestRank && w > bestW)) { best = i; bestRank = rank; bestW = w; }
    }
    return best;
  }

  /* chooseItem(ids, pl, prefs) -> index into ids, or -1. prefs: { mode, items: [item id, ...], rng }.
     Priority: the first listed item that is offered, then an item the run already holds, then the first offered. */
  function chooseItem(ids, pl, prefs) {
    const mode = prefs && prefs.mode;
    if (!Array.isArray(ids) || !MODES.includes(mode) || mode === 'off') return -1;
    const valid = [];
    for (let i = 0; i < ids.length; i++) if (typeof ids[i] === 'string' && ids[i]) valid.push(i);
    if (!valid.length) return -1;
    if (mode === 'random') return randomIndex(valid, prefs);
    const wished = Array.isArray(prefs.items) ? prefs.items : [];
    for (const id of wished) { const at = valid.find(i => ids[i] === id); if (at !== undefined) return at; }
    const held = id => { try { return !!pl && typeof pl.stacks === 'function' && pl.stacks(id) > 0; } catch (e) { return false; } };
    const heldAt = valid.find(i => held(ids[i]));
    return heldAt !== undefined ? heldAt : valid[0];
  }

  const api = { MODES, PRESETS, CATS, ORDER, categoryOf, chooseLevel, chooseItem };
  if (typeof G !== 'undefined' && G) G.AutoPick = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})();
