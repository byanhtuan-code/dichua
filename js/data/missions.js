/* Daily and weekly mission templates. Select five daily and two weekly missions using the configured calendar timezone. ev identifies the progress event, match filters it, value measures it, mode chooses maximum or additive progress, and param may select a type. Rewards are claimed on the mission screen; logic is in systems/progress.js. */
G.MissionDefs = (() => {
  const DAILY_COUNT = 5;
  const T = t => G.U.TYPE_NAME[t];
  const min = d => Math.floor(d.time / 60);

  const daily = [
    { id: 'kill', ev: 'kill', goals: [300, 500, 800], reward: { t1: 2 },
      text: n => G.L('text.e43656142a', n) },
    { id: 'killType', ev: 'kill', param: 'type', goals: [30, 50, 80], reward: { t1: 2 },
      match: (d, t) => d.types.includes(t), text: (n, t) => G.L('text.b569e2b6c0', n, T(t)) },
    { id: 'survive', ev: 'runEnd', mode: 'max', value: min, goals: [5, 7, 9], reward: { t1: 3 },
      text: n => G.L('text.ca7ea59bd4', n) },
    { id: 'level', ev: 'runEnd', mode: 'max', value: d => d.level, goals: [8, 12, 15], reward: { t1: 2 },
      text: n => G.L('text.0458ce4b53', n) },
    { id: 'boss', ev: 'kill', match: d => d.boss, goals: [1, 2], reward: { t1: 3 },
      text: n => (n === 1 ? G.L('text.8dcdcdce7e') : G.L('text.9f5e944564', n)) },
    { id: 'chest', ev: 'chest', goals: [1, 2], reward: { t1: 2 },
      text: n => (n === 1 ? G.L('text.19d4ba51a1') : G.L('text.9686504522', n)) },
    { id: 'coins', ev: 'runEnd', value: d => d.coins, goals: [100, 200, 300], reward: { t1: 2 },
      text: n => G.L('text.bd59ed8788', n) },
    { id: 'playType', ev: 'runEnd', param: 'type', mode: 'max', value: min, goals: [3], reward: { t1: 3 },
      match: (d, t) => d.types.includes(t), text: (n, t) => G.L('text.19175d0eb9', n, T(t)) },
    { id: 'item', ev: 'item', goals: [1], reward: { t1: 2 },
      text: () => G.L('text.2d8e24c8da') },
    { id: 'evolve', ev: 'evolve', goals: [1], reward: { t1: 3 },
      text: () => G.L('text.7af7f58b37') }
  ];

  const weekly = [
    { id: 'wkill', ev: 'kill', goals: [4000, 6000], reward: { t10: 1 },
      text: n => G.L('text.e43656142a', n.toLocaleString(G.I18n.locale())) },
    { id: 'wrift', ev: 'rift', goals: [1, 2], reward: { t10: 1 },
      text: n => (n === 1 ? G.L('text.9f7ad82e4a') : G.L('text.2a9f21147b', n)) },
    { id: 'wboss', ev: 'kill', match: d => d.boss, goals: [4, 6], reward: { t10: 1 },
      text: n => G.L('text.9f5e944564', n) },
    { id: 'wsurvive', ev: 'runEnd', mode: 'max', value: min, goals: [12, 15], reward: { t10: 1 },
      text: n => G.L('text.ca7ea59bd4', n) },
    { id: 'wevolve', ev: 'evolve', goals: [3, 5], reward: { t10: 1 },
      text: n => G.L('text.c34498ff9d', n) },
    { id: 'wdaily', ev: 'missionDone', match: d => d.daily, goals: [8, 12], reward: { t10: 1 },
      text: n => G.L('text.217c20e962', n) }
  ];

  const BY = {};
  for (const m of daily.concat(weekly)) BY[m.id] = m;

  // 1.1: missions pay stardust by goal tier (easy / middle / hard); tickets stay.
  const DUST = { daily: [40, 70, 110], weekly: [250, 400, 600] };
  function reward(m) {
    const d = BY[m.id];
    if (!d) return {};
    const n = d.goals.length, i = Math.max(0, d.goals.indexOf(m.goal));
    const tier = n === 1 ? 1 : Math.round(i * 2 / (n - 1));
    return Object.assign({}, d.reward, { dust: DUST[weekly.includes(d) ? 'weekly' : 'daily'][tier] });
  }

  return { DAILY_COUNT, daily, weekly, BY, reward };
})();
