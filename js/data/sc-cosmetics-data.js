(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (typeof G === 'object' && G ? G : (root.G = root.G || {})).SCCosmeticsData = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  // R6 owner composition (09.11.2026): exactly three fusion skins, decided by the owner.
  // All three base species are Unova records; the Unova progression gate is accepted, Alola is excluded,
  // and no existing Mega form is adopted as an SC skin (Alakazam/Steelix included).
  const SC_FORMS = Object.freeze([
    Object.freeze({ formKey: '571/f/0001', baseDex: 571, kind: 'regional', formRegion: 'hisui',
      nameKey: 'scForm.hisuianZoroark', baseRegion: 'unova', openAtStart: false, gate: 'unova',
      scRecord: true, types: Object.freeze(['normal', 'ghost']), ownerDecided: true }),
    Object.freeze({ formKey: '646/f/0001', baseDex: 646, kind: 'fusion', formRegion: null,
      nameKey: 'scForm.blackKyurem', baseRegion: 'unova', openAtStart: false, gate: 'unova',
      scRecord: true, types: Object.freeze(['dragon', 'ice']), ownerDecided: true }),
    Object.freeze({ formKey: '646/f/0002', baseDex: 646, kind: 'fusion', formRegion: null,
      nameKey: 'scForm.whiteKyurem', baseRegion: 'unova', openAtStart: false, gate: 'unova',
      scRecord: true, types: Object.freeze(['dragon', 'ice']), ownerDecided: true })
  ]);
  const SKIN_KEYS = Object.freeze(SC_FORMS.map(f => f.formKey));
  // DISPLAY MIRROR of server/sc-draft-numbers.js (the single source). DRAFT / AWAITING OWNER; tests/sc-fusion-numbers.node.mjs
  // fails when this copy differs from the server numbers. Charge per eligible tagged run:
  const CHARGE_RULES = Object.freeze([
    Object.freeze({ id: 'time', field: 'time_s', min: 120, points: 1 }),
    Object.freeze({ id: 'kills', field: 'kills', min: 25, points: 1 }),
    Object.freeze({ id: 'level', field: 'level', min: 10, points: 1 })
  ]);
  const CHARGE_LIMITS = Object.freeze({ runCap: 3, dailyCap: 9 });
  // Owner milestone book (OWNER 20.11 18:01 MSK): mirror of server/sc-draft-numbers.js, display data only.
  const SC_BOOK = Object.freeze([
    Object.freeze({ tier: 1, need: 10, reward: Object.freeze({ tickets: Object.freeze({ t1: 50 }) }) }),
    Object.freeze({ tier: 2, need: 20, reward: Object.freeze({ tickets: Object.freeze({ t1: 100 }) }) }),
    Object.freeze({ tier: 3, need: 30, reward: Object.freeze({ tickets: Object.freeze({ t1: 200 }) }) }),
    Object.freeze({ tier: 4, need: 50, reward: Object.freeze({ megaStone: Object.freeze({ tone: 'universal', quantity: 1 }) }) }),
    Object.freeze({ tier: 5, need: 75, reward: Object.freeze({ megaStone: Object.freeze({ tone: 'universal', quantity: 2 }) }) }),
    Object.freeze({ tier: 6, need: 100, reward: Object.freeze({ skin: Object.freeze({ choice: SKIN_KEYS.length }),
      megaStone: Object.freeze({ tone: 'universal', quantity: 1 }) }) })
  ]);
  // Cumulative leaderboard tiers (OWNER 20.11): a place earns every tier with from <= place <= to.
  const SC_PRIZES = Object.freeze([
    Object.freeze({ id: 'b1', from: 1, to: 1, reward: Object.freeze({ shinySet: Object.freeze({ forms: SKIN_KEYS.length }) }) }),
    Object.freeze({ id: 'top10', from: 1, to: 10, reward: Object.freeze({ megaStone: Object.freeze({ tone: 'universal', quantity: 3 }) }) }),
    Object.freeze({ id: 'top50', from: 1, to: 50, reward: Object.freeze({ tickets: Object.freeze({ t1: 100 }) }) }),
    Object.freeze({ id: 'top100', from: 1, to: 100, reward: Object.freeze({ tickets: Object.freeze({ t1: 50 }) }) })
  ]);
  const REGION_FACTS = Object.freeze({
    openAtStart: Object.freeze(['kanto', 'johto']),
    gates: Object.freeze({ unova: 'sinnoh>=25', kalos: 'unova>=26', alola: 'kalos>=28' }),
    alola: 'excluded', galar: 'closed', paldea: 'closed'
  });
  // Existing Mega forms stay Mega: recorded so a reviewer can see they were considered and not adopted.
  const MEGA_ART_REJECTED = Object.freeze([
    Object.freeze({ formKey: '65/f/0001', baseDex: 65, ownerDecision: 'rejected' }),
    Object.freeze({ formKey: '208/f/0001', baseDex: 208, ownerDecision: 'rejected' })
  ]);
  const EVENT = Object.freeze({ id: 'sc-fusion-1', v: 1, boardSize: 100, claimGraceDays: 7 });
  const PINS = Object.freeze({
    base: '5e946e6d1697d8d1d2c598860add5127c6714c35',
    scCandidate: '16c20c5dbeab0f24b7d8fd623710d3b729ca6922',
    r5Design: 'e5f1c6e9521b0f9f6a2c52a95b90dc6701dee7e331b6ef29b6a153ff7c37b01f',
    r6Design: '341051f8c3163c03e4ed4ffb1fafa3ce8898edf34cc2fd76048ff8ef747980ae',
    c9Compat: 'c51f20c1f4e3e1e883edc1ad6ed7069ddc533c278eb0f81c150d021710f54cc3'
  });
  return Object.freeze({ SC_FORMS, SKIN_KEYS, CHARGE_RULES, CHARGE_LIMITS, SC_BOOK, SC_PRIZES,
    REGION_FACTS, MEGA_ART_REJECTED, EVENT, PINS });
});
