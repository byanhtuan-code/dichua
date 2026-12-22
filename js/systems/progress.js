/* Mission, achievement and account-stat progress. Gameplay reports kills, opened chests, equipped items, evolutions, rift victories, run results, Judgment events and mission claims. Update account totals, owned milestones and date-seeded daily/weekly missions. Mission rewards require manual claiming; achievements unlock automatically. */
G.Progress = (() => {
  const TYPES = Object.keys(G.U.TYPE_NAME);
  let achT = 0, toastQ = [], toastT = 0;

  // Missions.

  function rng(seedStr) {
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) { h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
    return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  function make(def, r) {
    const goal = def.goals[Math.floor(r() * def.goals.length)];
    const param = def.param === 'type' ? TYPES[Math.floor(r() * TYPES.length)] : null;
    return { id: def.id, goal, param, prog: 0, claimed: false, told: false };
  }

  function pickSet(defs, n, r, avoid = []) {
    const pool = defs.filter(d => !avoid.includes(d.id));
    const out = [];
    while (out.length < n && pool.length) out.push(make(pool.splice(Math.floor(r() * pool.length), 1)[0], r));
    return out;
  }

  /* Create new daily or weekly missions when the calendar period changes. */
  function ensure(s, now) {
    if (!s) return;
    let changed = false;
    const ids = G.Ranking.periodIds(now === undefined ? undefined : new Date(now));
    const key = String(s.created || 0);
    s.missions = s.missions || {};
    const M = s.missions;
    if (M.day !== ids.d) {
      M.day = ids.d; M.rerolled = false; changed = true;
      M.daily = pickSet(G.MissionDefs.daily, G.MissionDefs.DAILY_COUNT, rng(ids.d + key));
    } else if (Array.isArray(M.daily) && M.daily.length < G.MissionDefs.DAILY_COUNT) {
      // Replay the same seeded sequence, preserving every existing row (including a reroll).
      const candidates = pickSet(G.MissionDefs.daily, G.MissionDefs.daily.length, rng(ids.d + key));
      const replaced = M.rerolled ? candidates.slice(0, M.daily.length).filter(m => !M.daily.some(old => old.id === m.id)).map(m => m.id) : [];
      for (const m of candidates) {
        if (M.daily.length >= G.MissionDefs.DAILY_COUNT) break;
        if (!replaced.includes(m.id) && !M.daily.some(old => old.id === m.id)) { M.daily.push(m); changed = true; }
      }
    }
    if (M.week !== ids.w) {
      M.week = ids.w; changed = true;
      M.weekly = pickSet(G.MissionDefs.weekly, 2, rng(ids.w + key));
    }
    if (changed && s === G.DB.save) G.DB.commit();
  }

  function text(m) { return G.MissionDefs.BY[m.id].text(m.goal, m.param); }
  function done(m) { return m.prog >= m.goal; }

  function advance(list, kind, d, silent) {
    for (const m of list || []) {
      if (m.claimed || done(m)) continue;
      const def = G.MissionDefs.BY[m.id];
      if (!def || def.ev !== kind) continue;
      if (def.match && !def.match(d, m.param)) continue;
      const v = def.value ? def.value(d) : 1;
      m.prog = def.mode === 'max' ? Math.max(m.prog, v) : m.prog + v;
      if (done(m) && !m.told) {
        m.told = true;
        if (!silent) notify(G.L('text.1160d802f4') + text(m), G.L('text.8edff0d855'));
      }
    }
  }

  /* Claim a completed mission's reward. */
  const missionIdentity = m => m ? JSON.stringify([m.id, m.goal, m.param ?? null]) : '';
  function stable(value) {
    if (Array.isArray(value)) return value.map(stable);
    return value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
  }
  function currentStoredState(s) {
    if (G.DB.guest || !('storedCopy' in G.DB)) return true;
    const stored = G.DB.storedCopy;
    if (!stored) return false;
    // Ignore only transport stamps and mission progress that this tab may have advanced locally.
    const rest = save => Object.assign(Object.fromEntries(Object.entries(save).filter(([key]) => !['base', 'updated', 'missions'].includes(key))),
      { pupgDone: save.pupgDone ?? true, pbind: save.pbind || {}, pban: save.pban || {} });
    if (JSON.stringify(stable(rest(s))) !== JSON.stringify(stable(rest(stored)))) return false;
    const local = s.missions || {}, prior = stored.missions || {};
    for (const [period, list] of [['day', 'daily'], ['week', 'weekly']]) {
      if (local[period] !== prior[period]) continue; // A genuine new period is seeded by ensure().
      if (list === 'daily' && !!local.rerolled !== !!prior.rerolled) return false;
      const rows = local[list] || [], old = prior[list] || [];
      if (old.length > rows.length) return false;
      for (let i = 0; i < old.length; i++) {
        const m = rows[i], o = old[i];
        if (missionIdentity(m) !== missionIdentity(o) || !!m.claimed !== !!o.claimed ||
            (m.prog || 0) < (o.prog || 0) || (o.told && !m.told)) return false;
      }
    }
    return true;
  }

  function claim(m, weekly = false) {
    if (!globalThis.navigator?.locks?.request) return Promise.resolve(false);
    const requested = G.DB.save;
    const period = requested?.missions?.[weekly ? 'week' : 'day'], identity = missionIdentity(m);
    return navigator.locks.request('poketide-missions', () => claimLocked(m, weekly, requested, period, identity));
  }

  function claimLocked(m, weekly, requested, period, identity) {
    const s = G.DB.save;
    if (!s || s !== requested || G.DB.foreign || G.DB.heldTab) return false;
    if (period !== G.Ranking.periodIds()[weekly ? 'w' : 'd'] || period !== s.missions?.[weekly ? 'week' : 'day'] ||
        identity !== missionIdentity(m) || !currentStoredState(s)) return false;
    ensure(s);
    const list = s.missions[weekly ? 'weekly' : 'daily'];
    if (!m || !list.includes(m) || m.claimed || !done(m)) return false;
    const stored = G.DB.storedCopy?.missions, per = weekly ? 'week' : 'day', kind = weekly ? 'weekly' : 'daily';
    if (stored && stored[per] === s.missions[per] && stored[kind]?.some(row => row.id === m.id && row.goal === m.goal && row.param === m.param && row.claimed)) return false;
    const before = JSON.parse(JSON.stringify(s));
    m.claimed = true;
    grant(G.MissionDefs.reward(m));
    s.stats.missionsDone = (s.stats.missionsDone || 0) + 1;
    event('missionDone', { daily: !weekly });
    const committed = G.DB.commit(true);
    if ((!committed && !G.DB.guest) || committed === 'held') {
      for (const key of Object.keys(s)) if (!(key in before)) delete s[key];
      Object.assign(s, before);
      return false;
    }
    return true;
  }

  /* Replace one unfinished daily mission, at most once per day. */
  function reroll(i, renderedMission) {
    if (!globalThis.navigator?.locks?.request) return Promise.resolve(false);
    const requested = G.DB.save;
    const period = requested?.missions?.day, mission = renderedMission || requested?.missions?.daily?.[i], identity = missionIdentity(mission);
    return navigator.locks.request('poketide-missions', () => rerollLocked(i, requested, period, mission, identity));
  }

  function rerollLocked(i, requested, period, mission, identity) {
    const s = G.DB.save;
    if (!s || s !== requested || G.DB.foreign || G.DB.heldTab || !Number.isInteger(i)) return false;
    if (!mission || period !== G.Ranking.periodIds().d || period !== s.missions?.day ||
        s.missions.daily?.[i] !== mission || identity !== missionIdentity(mission) || !currentStoredState(s)) return false;
    ensure(s);
    const M = s.missions;
    const m = M.daily[i];
    if (!m || M.rerolled || m.claimed || done(m)) return false;
    const stored = G.DB.storedCopy?.missions;
    if (stored?.day === M.day && stored.rerolled) return false;
    const r = rng(M.day + 'cambio' + Date.now());
    const [n] = pickSet(G.MissionDefs.daily, 1, r, M.daily.map(x => x.id));
    if (!n) return false;
    M.daily[i] = n;
    M.rerolled = true;
    const committed = G.DB.commit();
    if ((!committed && !G.DB.guest) || committed === 'held') { M.daily[i] = m; M.rerolled = false; return false; }
    return true;
  }

  function grant(r) {
    const s = G.DB.save;
    if (!r) return;
    s.tickets = s.tickets || { t1: 0, t10: 0 };
    if (r.coins) s.coins += r.coins;
    if (r.dust) s.coins += r.dust;              // Stardust lives in save.coins.
    if (r.t1) s.tickets.t1 += r.t1;
    if (r.t10) s.tickets.t10 += r.t10;
    if (G.UI && G.UI.refreshCoins && !document.getElementById('topbar').classList.contains('hidden')) G.UI.refreshCoins();
  }

  function rewardText(r) {
    const p = [];
    if (r.t10) p.push(G.Icons.html('ticket10', 12) + ' ' + r.t10 + ' ×10');
    if (r.t1) p.push(G.Icons.html('ticket', 12) + ' ' + r.t1);
    if (r.coins) p.push('<span class="coin"></span> ' + r.coins);
    if (r.dust) p.push('<span class="dust-ic"></span> ' + r.dust);
    return p.join(' &nbsp;');
  }

  // Events.

  function event(kind, d = {}, opts = {}) {
    const s = G.DB.save;
    if (!s) return;
    ensure(s, opts.now);
    const S = s.stats;
    switch (kind) {
      case 'kill':
        if (d.boss) S.bossesTotal = (S.bossesTotal || 0) + 1;
        if (d.legend) { s.legends = s.legends || {}; if (!s.legends[d.legend]) s.legends[d.legend] = Date.now(); }
        break;
      case 'rift':
        S.riftWins = (S.riftWins || 0) + 1;
        if (d.type) { s.arenas = s.arenas || {}; s.arenas[d.type] = s.arenas[d.type] || Date.now(); }
        break;
      case 'evolve':
        S.evolutions = (S.evolutions || 0) + 1;
        s.evoMoves = s.evoMoves || {}; s.evoMoves[d.move] = s.evoMoves[d.move] || Date.now();
        break;
      case 'item':
        s.itemsFound = s.itemsFound || {}; s.itemsFound[d.id] = s.itemsFound[d.id] || Date.now();
        break;
      case 'runEnd':
        if (d.group) S.groupRuns = (S.groupRuns || 0) + 1;
        break;
      case 'judge':
        S.judged = (S.judged || 0) + 1;
        break;
      case 'judgeEnd':
        S.judgeTime = Math.max(S.judgeTime || 0, Math.floor(d.time));
        S.judgeBosses = Math.max(S.judgeBosses || 0, d.bosses);
        break;
    }
    advance(s.missions.daily, kind, d, opts.silent);
    advance(s.missions.weekly, kind, d, opts.silent);
    // Check achievements at most once per second despite frequent kills.
    if (kind !== 'kill' || d.boss || d.legend) checkAch(opts);
    else if (performance.now() - achT > 1000) checkAch();
  }

  /* Record an enemy defeat on the authority or its guest replica. */
  function kill(e) {
    // Judgment legendaries use their own counter,
    // not ordinary boss mission or achievement totals.
    if (G.Judgment.active && e.boss) { G.Judgment.bossDown(); event('kill', { types: e.types || [], boss: false, legend: 0 }); return; }
    const legend = e.legend || (G.Rift.inArena && e.boss) ? e.dex : 0;
    event('kill', { types: e.types || [], boss: !!e.boss, legend });
  }

  // Achievements.

  function checkAch({ now, silent = false } = {}) {
    const s = G.DB.save;
    if (!s) return;
    achT = performance.now();
    let changed = false;
    s.ach = s.ach || {};
    for (const a of G.AchDefs.LIST) {
      if (s.ach[a.id]) continue;
      if (a.value(s) < a.goal) continue;
      s.ach[a.id] = now ?? Date.now();
      grant(a.reward);
      changed = true;
      if (!silent) notify(G.L('text.bd64874d2e') + a.name + '!', a.title ? G.L('text.53bcffbcbf') + a.title : '', a);
    }
    if (changed) G.DB.commit();
  }

  /* Profile titles unlocked by earned achievements. */
  function titles() {
    const s = G.DB.save;
    return G.AchDefs.LIST.filter(a => a.title && s && s.ach && s.ach[a.id]).map(a => a.title)
      .concat(G.Mastery ? G.Mastery.titles(s) : [])        // 1.6: "<Species> Ace" from silver mastery ribbons.
      .concat(G.Event ? G.Event.titles(s) : [])            // Halloween event titles (save.evt.hw26.titles).
      .concat(G.RegionRewards ? G.RegionRewards.titles(s) : []);   // Region reward titles (save.regionRewards.applied).
  }

  /* Unclaimed mission rewards for the menu notification. */
  function pending() {
    const s = G.DB.save;
    if (!s) return 0;
    ensure(s);
    return pendingSaved(s);
  }

  function pendingSaved(save) {
    const missions = save?.missions;
    return [...(missions?.daily || []), ...(missions?.weekly || [])].filter(m => done(m) && !m.claimed).length;
  }

  // Notifications.

  function notify(title, sub, ach) {
    toastQ.push({ title, sub, ach });
    if (toastQ.length === 1) showNext();
  }

  function showNext() {
    const n = toastQ[0];
    if (!n) return;
    let el = document.getElementById('ach-pop');
    if (!el) { el = document.createElement('div'); el.id = 'ach-pop'; el.className = 'box ach-pop'; document.body.appendChild(el); }
    const icon = n.ach ? (n.ach.dex ? '' : G.Icons.html('medal' + n.ach.tier, 24)) : G.Icons.html('medal2', 24);
    el.innerHTML = `${icon}<div><b>${n.title}</b>${n.sub ? `<small>${n.sub}</small>` : ''}</div>`;
    if (n.ach && n.ach.dex) el.prepend(G.UI.spriteCanvas(n.ach.dex, 48, 40, { scale: 1 }));
    // 1.1a: while playing, the pop-up sits at the middle of the left edge, away from the HUD; with a window open (level-up,
    // pause, menu) it goes to the bottom left, below window headers (style.css).
    el.classList.toggle('in-run', !!(G.Game && G.Game.state === 'playing'));
    el.classList.remove('hidden');
    G.Audio.sfx(n.ach ? 'legend' : 'confirm');
    clearTimeout(toastT);
    toastT = setTimeout(() => {
      el.classList.add('hidden');
      toastQ.shift();
      setTimeout(showNext, 250);
    }, 2800);
  }

  return { ensure, event, kill, claim, reroll, checkAch, titles, pending, pendingSaved, text, done, rewardText, grant, notify };
})();
