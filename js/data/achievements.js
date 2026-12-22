/* Achievements award bronze/silver/gold medals, rewards and optional profile titles. Progress is checked by systems/progress.js using value(save) against goal. Each legendary also has an individual rift-defeat achievement. */
G.AchDefs = (() => {
  const own = s => Object.keys(s.owned || {}).filter(d => G.DEX_BY[d]).length;
  const shinies = s => Object.keys(s.shiny || {}).length;
  const legends = s => Object.keys(s.legends || {}).length;
  const st = k => s => (s.stats && s.stats[k]) || 0;
  const count = k => s => Object.keys(s[k] || {}).length;

  const CATS = [['coleccion', G.L('text.dff51e0e07')], ['supervivencia', G.L('text.ed4169f24a')], ['combate', G.L('text.14b666286d')],
                ['grietas', G.L('text.f83169bbc8')], ['legendarios', G.L('text.0fdaa19d9b')], ['otros', G.L('text.69b05f4d6b')]];

  const LIST = [
    // Collection achievements.
    { id: 'own1', cat: 'coleccion', tier: 1, name: G.L('text.c0c4258d82'), desc: G.L('text.108253c268'), value: own, goal: 1, reward: { coins: 100 } },
    { id: 'own10', cat: 'coleccion', tier: 1, name: G.L('text.2bfb31676c'), desc: G.L('text.c2d04a1b7b'), value: own, goal: 10, reward: { t1: 2 } },
    { id: 'own50', cat: 'coleccion', tier: 2, name: G.L('text.7765d6153e'), desc: G.L('text.08eaaaeeed'), value: own, goal: 50, reward: { t1: 5 }, title: G.L('text.7765d6153e') },
    { id: 'own100', cat: 'coleccion', tier: 2, name: G.L('text.90db6b3930'), desc: G.L('text.5ac0123602'), value: own, goal: 100, reward: { t10: 1 } },
    { id: 'own250', cat: 'coleccion', tier: 3, name: G.L('text.da26fb6b52'), desc: G.L('text.f8de8d5b66'), value: own, goal: 250, reward: { t10: 1 }, title: G.L('text.da26fb6b52') },
    { id: 'own500', cat: 'coleccion', tier: 3, name: G.L('text.f03923ffdf'), desc: G.L('text.98ff861768'), value: own, goal: 500, reward: { t10: 2 } },
    { id: 'ownAll', cat: 'coleccion', tier: 3, name: G.L('text.b60d91f51a'), desc: G.L('text.c580ded071'), value: own, goal: 966, reward: { t10: 5 }, title: G.L('text.b60d91f51a') },
    { id: 'shiny1', cat: 'coleccion', tier: 1, name: G.L('text.05ef59af93'), desc: G.L('text.3513bc640d'), value: shinies, goal: 1, reward: { t1: 3 }, title: G.L('text.ecf9dbda01') },
    { id: 'shiny5', cat: 'coleccion', tier: 2, name: G.L('text.4343adc923'), desc: G.L('text.3dc05cd559'), value: shinies, goal: 5, reward: { t10: 1 } },
    { id: 'shiny20', cat: 'coleccion', tier: 3, name: G.L('text.4e80eba775'), desc: G.L('text.54103ffab8'), value: shinies, goal: 20, reward: { t10: 1 }, title: G.L('text.4e80eba775') },
    { id: 'pulls100', cat: 'coleccion', tier: 2, name: G.L('text.dd20d303cf'), desc: G.L('text.0a15bad735'), value: st('pulls'), goal: 100, reward: { t10: 1 }, title: G.L('text.9966cd23ee') },

    // Survival achievements.
    { id: 'time5', cat: 'supervivencia', tier: 1, name: G.L('text.1e0a01c20a'), desc: G.L('text.0f059d5743'), value: s => Math.floor(st('bestTime')(s) / 60), goal: 5, reward: { coins: 200 } },
    { id: 'time10', cat: 'supervivencia', tier: 2, name: G.L('text.e1baaf7d52'), desc: G.L('text.86cd1fe689'), value: s => Math.floor(st('bestTime')(s) / 60), goal: 10, reward: { t1: 4 } },
    { id: 'time15', cat: 'supervivencia', tier: 2, name: G.L('text.f810017b63'), desc: G.L('text.733b33b768'), value: s => Math.floor(st('bestTime')(s) / 60), goal: 15, reward: { t10: 1 } },
    { id: 'time20', cat: 'supervivencia', tier: 3, name: G.L('text.5248de686f'), desc: G.L('text.1737dba7ac'), value: s => Math.floor(st('bestTime')(s) / 60), goal: 20, reward: { t10: 1 }, title: G.L('text.5248de686f') },
    { id: 'lvl20', cat: 'supervivencia', tier: 1, name: G.L('text.a8173db3c5'), desc: G.L('text.52b68de621'), value: st('bestLevel'), goal: 15, reward: { t1: 2 } },
    { id: 'lvl40', cat: 'supervivencia', tier: 3, name: G.L('text.61d47a3766'), desc: G.L('text.82fdbc726b'), value: st('bestLevel'), goal: 30, reward: { t10: 1 }, title: G.L('text.61d47a3766') },
    // Arceus judgment at minute thirty; see systems/judgment.js.
    { id: 'judge', cat: 'supervivencia', tier: 2, name: G.L('text.60a57df982'), desc: G.L('text.2eca02a254'), value: st('judged'), goal: 1, reward: { t10: 1 }, title: G.L('text.e37ebc7434') },
    { id: 'judge60', cat: 'supervivencia', tier: 3, name: G.L('text.7e25a9c634'), desc: G.L('text.f2ed612337'), value: st('judgeTime'), goal: 60, reward: { t10: 1 }, title: G.L('text.1c8f2fe58d') },
    { id: 'judgeBoss', cat: 'supervivencia', tier: 3, name: G.L('text.49a3a35aa1'), desc: G.L('text.ea33f8aded'), value: st('judgeBosses'), goal: 3, reward: { t10: 1 } },
    { id: 'runs50', cat: 'supervivencia', tier: 2, name: G.L('text.263887e867'), desc: G.L('text.695021b3f3'), value: st('runs'), goal: 50, reward: { t10: 1 }, title: G.L('text.263887e867') },

    // Combat achievements.
    { id: 'kills1k', cat: 'combate', tier: 1, name: G.L('text.30adeffbd9'), desc: G.L('text.dfa9ade146'), value: st('totalKills'), goal: 1000, reward: { t1: 2 } },
    { id: 'kills10k', cat: 'combate', tier: 2, name: G.L('text.3775c4c61f'), desc: G.L('text.53d403216b'), value: st('totalKills'), goal: 10000, reward: { t10: 1 }, title: G.L('text.3775c4c61f') },
    { id: 'kills100k', cat: 'combate', tier: 3, name: G.L('text.c848de17d0'), desc: G.L('text.6ae0ed14da'), value: st('totalKills'), goal: 100000, reward: { t10: 1 }, title: G.L('text.c848de17d0') },
    { id: 'boss1', cat: 'combate', tier: 1, name: G.L('text.51b247f503'), desc: G.L('text.911a56cd0c'), value: st('bossesTotal'), goal: 1, reward: { t1: 2 } },
    { id: 'boss25', cat: 'combate', tier: 2, name: G.L('text.ecec2c9ead'), desc: G.L('text.5426dfeab5'), value: st('bossesTotal'), goal: 25, reward: { t10: 1 }, title: G.L('text.ecec2c9ead') },
    { id: 'boss100', cat: 'combate', tier: 3, name: G.L('text.505f29cb7f'), desc: G.L('text.9c8ce27fba'), value: st('bossesTotal'), goal: 100, reward: { t10: 1 } },
    { id: 'evo1', cat: 'combate', tier: 1, name: G.L('text.31e1055cf4'), desc: G.L('text.3c6bfcb7f2'), value: st('evolutions'), goal: 1, reward: { t1: 3 } },
    { id: 'evo25', cat: 'combate', tier: 2, name: G.L('text.8b36230517'), desc: G.L('text.307f0d45e2'), value: st('evolutions'), goal: 25, reward: { t10: 1 }, title: G.L('text.8b36230517') },
    { id: 'evoAll', cat: 'combate', tier: 3, name: G.L('text.f40fac20d1'), desc: G.L('text.91ca786fdc'), value: count('evoMoves'), goal: 47, reward: { t10: 2 }, title: G.L('text.f40fac20d1') },
    { id: 'items5', cat: 'combate', tier: 1, name: G.L('text.6c176c986a'), desc: G.L('text.5d9a144964'), value: count('itemsFound'), goal: 5, reward: { t1: 3 } },
    { id: 'itemsAll', cat: 'combate', tier: 2, name: G.L('text.e83915e1dd'), desc: G.L('text.2f9f7f53fd'), value: count('itemsFound'), goal: 11, reward: { t10: 1 }, title: G.L('text.ad8792b8e6') },

    // Mega bosses (1.1, E9).
    { id: 'mega5', cat: 'combate', tier: 2, name: G.L('ach.mega5'), desc: G.L('ach.mega5.desc'), value: st('megas'), goal: 5, reward: {} },
    { id: 'megaForms', cat: 'combate', tier: 3, name: G.L('ach.megaForms'), desc: G.L('ach.megaForms.desc'), value: st('megaForms'), goal: 20, reward: {} },

    // Rift achievements.
    { id: 'rift1', cat: 'grietas', tier: 1, name: G.L('text.dbfa41e2f8'), desc: G.L('text.0cf9dd91c0'), value: st('riftWins'), goal: 1, reward: { t1: 3 }, title: G.L('text.1246c7e90e') },
    { id: 'rift10', cat: 'grietas', tier: 2, name: G.L('text.c100a946f4'), desc: G.L('text.9137a4e125'), value: st('riftWins'), goal: 10, reward: { t10: 1 } },
    { id: 'arenas', cat: 'grietas', tier: 3, name: G.L('text.48add5880d'), desc: G.L('text.bd9855d784'), value: count('arenas'), goal: 18, reward: { t10: 1 }, title: G.L('text.48add5880d') },

    // Legendary totals; individual entries are appended below.
    { id: 'leg10', cat: 'legendarios', tier: 2, name: G.L('text.483435b37d'), desc: G.L('text.79ab95b7a7'), value: legends, goal: 10, reward: { t10: 1 }, title: G.L('text.483435b37d') },
    { id: 'leg30', cat: 'legendarios', tier: 3, name: G.L('text.819c53bbfd'), desc: G.L('text.4f7cb71fc1'), value: legends, goal: 30, reward: { t10: 1 } },
    { id: 'legAll', cat: 'legendarios', tier: 3, name: G.L('text.5f931ebc56'), desc: G.L('text.e2e422bb0c'), value: legends, goal: 87, reward: { t10: 3 }, title: G.L('text.5f931ebc56') },

    // Missions and other achievements.
    { id: 'mis10', cat: 'otros', tier: 1, name: G.L('text.90a6d798e0'), desc: G.L('text.958795122f'), value: st('missionsDone'), goal: 10, reward: { t1: 3 } },
    { id: 'mis50', cat: 'otros', tier: 2, name: G.L('text.685c7c8fb2'), desc: G.L('text.d9efafb344'), value: st('missionsDone'), goal: 50, reward: { t10: 1 }, title: G.L('text.685c7c8fb2') },
    { id: 'mis200', cat: 'otros', tier: 3, name: G.L('text.d8ae978a70'), desc: G.L('text.aaea822c50'), value: st('missionsDone'), goal: 200, reward: { t10: 2 } },
    { id: 'group1', cat: 'otros', tier: 1, name: G.L('text.171a031d4e'), desc: G.L('text.94f2dcc6eb'), value: st('groupRuns'), goal: 1, reward: { t1: 2 } },
    { id: 'group10', cat: 'otros', tier: 2, name: G.L('text.67f7d3408b'), desc: G.L('text.5e69d88ade'), value: st('groupRuns'), goal: 10, reward: { t10: 1 }, title: G.L('text.67f7d3408b') },
    // 1.6 species mastery: ribbons across species.
    { id: 'mastB10', cat: 'otros', tier: 2, name: G.L('mastery.achB10'), desc: G.L('mastery.achB10d', 10), value: s => (G.Mastery ? G.Mastery.count(s, 1) : 0), goal: 10, reward: {} },
    { id: 'mastG3', cat: 'otros', tier: 3, name: G.L('mastery.achG3'), desc: G.L('mastery.achG3d', 3), value: s => (G.Mastery ? G.Mastery.count(s, 3) : 0), goal: 3, reward: {} }
  ];

  // One achievement per legendary defeat.
  for (const p of G.DEX.filter(p => p.leg && G.SPRITE_META[p.dex])) {
    LIST.push({ id: 'leg_' + p.dex, cat: 'legendarios', tier: 2, dex: p.dex, name: G.L('text.917d5c8051') + p.name,
                desc: G.L('achievement.legend.description', p.name), value: s => (s.legends && s.legends[p.dex] ? 1 : 0), goal: 1, reward: { t1: 1 } });
  }
  const totalLegends = LIST.filter(a => a.dex).length;
  for (const a of LIST) if (a.id === 'legAll') { a.goal = totalLegends; a.desc = G.L('text.f9026b7063', totalLegends); }
  // Goals derived from current game data.
  for (const a of LIST) if (a.id === 'ownAll') { a.goal = G.DEX.length; a.desc = G.L('text.8ef82d2036', G.DEX.length); }
  const evoTotal = Object.keys(G.Moves.EVO).length;
  for (const a of LIST) if (a.id === 'evoAll') { a.goal = evoTotal; a.desc = G.L('text.fa3e233bd3', evoTotal); }

  // 1.1: every general achievement pays stardust by difficulty (30-500); former coin rewards become stardust.
  const DUST = { 1: 50, 2: 150, 3: 400 }, DUST_ID = { own1: 30, ownAll: 500, legAll: 500, evoAll: 500, kills100k: 500, judgeBoss: 500, mega5: 150, megaForms: 500, mastB10: 200, mastG3: 500 };
  for (const a of LIST) if (!a.dex) { delete a.reward.coins; a.dust = a.reward.dust = DUST_ID[a.id] || DUST[a.tier]; }
  const BY = {};
  for (const a of LIST) BY[a.id] = a;

  return { CATS, LIST, BY };
})();
