/* Read-only odds, the banner species list and a bounded device journal. No random draws, grants or save fields.
 * Ordinary banners keep exactly the odds and the journal they had before; the limited banner adds its own odds lines
 * and a Pokémon tab over the I-II pool and history filters (this banner / all, rarity, shiny, new). Every number on
 * screen comes from G.LIMITED_MEGA or G.Gacha, never from a literal in a dictionary string. */
G.GachaInfo = (() => {
  const HISTORY_LIMIT = 100;
  const PREFIX = 'pt.gacha.history.v1.';
  const sessions = new Map(), volatile = new Set(), recorded = new WeakMap();
  const page = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(performance.timeOrigin) + ':' + performance.now();
  let sequence = 0, generation = 0;
  const TAB_NAMES = mode => (mode === 'limited' ? ['odds', 'pokemon', 'history'] : ['odds', 'history']);
  let tab = 'odds';
  const filter = { banner: 'all', rarity: 0, shiny: false, fresh: false };
  if (G.Cloud && G.Cloud.on) G.Cloud.on(() => {
    generation++;
    for (const key of sessions.keys()) if (key.startsWith(PREFIX + 'unbound:')) { sessions.delete(key); volatile.delete(key); }
  });
  const scope = save => {
    const line = String(save && save.created || 'guest');
    if (G.Cloud && G.Cloud.signedIn) {
      const account = G.Server && G.Server.historyKey && G.Server.historyKey();
      return PREFIX + (account ? 'account:' + account : 'unbound:' + generation) + ':' + line;
    }
    const db = G.DB || {};
    return PREFIX + 'device:' + String(db.mode || 'local') + ':' + encodeURIComponent(db.user || (db.guest === false ? 'local' : 'guest')) + ':' + line;
  };
  const valid = r => r && typeof r.id === 'string' && Number.isFinite(r.at) && !Number.isNaN(new Date(r.at).getTime()) &&
    (r.gen === 'limited' || (Number.isInteger(r.gen) && G.Gacha.BANNERS.some(b => b.gen === r.gen))) &&
    G.DEX_BY[r.dex] && G.DEX_BY[r.dex].rarity === r.rarity && typeof r.shiny === 'boolean';
  function stored(key) {
    try {
      const raw = localStorage.getItem(key), rows = raw === null ? [] : JSON.parse(raw);
      return Array.isArray(rows) ? { ok: true, rows: rows.filter(valid).slice(-HISTORY_LIMIT) } : { ok: false, rows: [] };
    } catch (e) { return { ok: false, rows: [] }; }
  }
  function read(save) {
    const key = scope(save), base = stored(key);
    if (!base.ok) volatile.add(key);
    const rows = [...base.rows, ...(sessions.get(key) || [])];
    return [...new Map(rows.map(r => [r.id, r])).values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)).slice(-HISTORY_LIMIT);
  }
  function record(results, gen, save) {
    if (!Array.isArray(results) || !results.length || recorded.has(results)) return recorded.get(results) || Promise.resolve();
    const key = scope(save), at = Date.now();
    // `fresh` is written for the limited banner only, so an ordinary journal keeps the bytes it had before this wave.
    const additions = results.map(r => ({ id: page + ':' + String(++sequence).padStart(9, '0'), at, gen, dex: r.dex, rarity: r.rarity,
      shiny: !!r.shiny, ...(gen === 'limited' ? { fresh: !!r.isNew } : {}) })).filter(valid);
    // Keep a memory copy immediately; unavailable storage or locks never interrupts a paid pull.
    sessions.set(key, [...(sessions.get(key) || []), ...additions].slice(-HISTORY_LIMIT));
    volatile.add(key);
    let job = Promise.resolve();
    try { if (!key.startsWith(PREFIX + 'unbound:') && typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request) {
      job = navigator.locks.request(key, () => {
        const base = stored(key);
        // A failed/untrusted read is not an empty journal. Leave durable bytes untouched and keep the session warning.
        if (!base.ok) return;
        const rows = [...base.rows, ...(sessions.get(key) || [])];
        const unique = [...new Map(rows.map(r => [r.id, r])).values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)).slice(-HISTORY_LIMIT);
        try { localStorage.setItem(key, JSON.stringify(unique)); volatile.delete(key); } catch (e) { /* The session copy remains readable. */ }
      }).catch(() => {});
    } } catch (e) { /* No unlocked cross-tab overwrite: session-only fallback. */ }
    recorded.set(results, job);
    return job;
  }

  /* Filters for the history list: one banner scope (`limited`, the open generation, or all), one rarity, shiny only,
   * new only. The ordinary banner scopes "this banner" to the generation it shows. */
  function filterRows(rows, f = filter, gen = 0) {
    const banner = r => f.banner === 'all' ? true : f.banner === 'limited' ? r.gen === 'limited'
      : f.banner === 'gen' ? r.gen === gen : true;
    return rows.filter(r => banner(r) && (!f.rarity || r.rarity === f.rarity) && (!f.shiny || r.shiny) && (!f.fresh || r.fresh === true));
  }
  /* Summary over the filtered rows: pulls, legendaries, pulls per legendary, shiny and new species. */
  function summary(rows) {
    const pulls = rows.length;
    const legendaries = rows.filter(r => r.rarity === 5).length;
    return { pulls, legendaries, perLegendary: legendaries ? Math.round((pulls / legendaries) * 10) / 10 : 0,
      shiny: rows.filter(r => r.shiny).length, fresh: rows.filter(r => r.fresh === true).length };
  }

  function mount(host, save, mode = 'gen', gen = 1) {
    host.replaceChildren();
    const names = TAB_NAMES(mode);
    if (!names.includes(tab)) tab = 'odds';                       // A tab that this mode does not offer.
    const nav = document.createElement('div'); nav.className = 'gacha-info-tabs'; nav.setAttribute('role', 'tablist');
    const panel = document.createElement('div'); panel.className = 'gacha-info-panel'; panel.id = 'gacha-info-panel'; panel.setAttribute('role', 'tabpanel');
    for (const name of names) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'btn small' + (tab === name ? ' gold' : '');
      button.id = 'gacha-info-' + name; button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', panel.id);
      button.setAttribute('aria-selected', String(tab === name)); button.textContent = G.L('gacha.info.' + name);
      button.onclick = () => { tab = name; mount(host, G.DB && G.DB.save || save, mode, gen); document.getElementById(button.id).focus(); };
      nav.append(button);
    }
    panel.setAttribute('aria-labelledby', 'gacha-info-' + tab); host.append(nav, panel);
    const line = text => { const p = document.createElement('p'); p.textContent = text; panel.append(p); };
    const fmt = n => new Intl.NumberFormat(G.I18n.locale(), { maximumFractionDigits: 4 }).format(n);
    if (tab === 'odds') {
      if (mode === 'limited') limitedOdds(panel, save, line, fmt);
      else ordinaryOdds(panel, line, fmt);
    } else if (tab === 'pokemon') {
      pokemonTab(panel, save, mode, gen);
    } else if (mode === 'limited') {
      historyTab(host, save, mode, gen, panel, line, fmt);
    } else {
      // The ordinary journal is exactly the list it showed before the limited banner existed.
      line(G.L('gacha.info.limit', fmt(HISTORY_LIMIT)));
      const rows = read(save).filter(r => r.gen !== 'limited');
      if (volatile.has(scope(save))) line(G.L('gacha.info.sessionOnly'));
      if (!rows.length) line(G.L('gacha.info.empty'));
      const list = document.createElement('ol'); list.className = 'gacha-info-history';
      for (const r of rows.slice().reverse()) {
        const item = document.createElement('li'); const banner = G.Gacha.BANNERS.find(b => b.gen === r.gen);
        item.textContent = new Intl.DateTimeFormat(G.I18n.locale(), { hour: '2-digit', minute: '2-digit' }).format(r.at) + ' · ' + banner.name + ' · ' + G.DEX_BY[r.dex].name + ' · ' + '★'.repeat(r.rarity) + (r.shiny ? ' · ' + G.L('gacha.info.shinyMark') : '');
        list.append(item);
      }
      panel.append(list);
    }
  }

  function ordinaryOdds(panel, line, fmt) {
    for (const [rarity, rate] of G.Gacha.RATES.slice().reverse()) {
      const row = document.createElement('p'); row.className = 'gacha-info-rate';
      row.style.color = G.Gacha.RARITY_COLOR[rarity]; row.textContent = '★'.repeat(rarity) + ' ' + G.Gacha.RARITY_NAME[rarity] + ' · ' + fmt(rate) + '%'; panel.append(row);
    }
    line(G.L('gacha.info.pity', fmt(Math.max(...G.Gacha.RATES.map(([r]) => r))), fmt(G.Gacha.PITY_5)));
    line(G.L('gacha.info.fresh', fmt(G.Gacha.FRESH_PITY)));
    line(G.L('gacha.info.target', fmt(G.Gacha.TARGET_PITY)));
    line(G.L('gacha.info.shiny', fmt(G.Gacha.SHINY_RATE * 100), fmt(1 / G.Gacha.SHINY_RATE)));
    line(G.L('gacha.info.priority'));
  }

  /* The limited pool keeps the ordinary odds per rarity and adds how much of each rarity the player owns. */
  function limitedOdds(panel, save, line, fmt) {
    const form = G.Limited.selected(save), config = G.LIMITED_MEGA;
    if (!config.forms.some(candidate => candidate.key === form.key)) line(G.L('limited.protectedTarget'));
    else line(G.L('limited.oddsMega', G.DEX_BY[form.dex].name, fmt(config.guarantee), fmt(config.shinyGuarantee), fmt(config.universalStone)));
    for (const row of G.LimitedUI.odds(save)) {
      const p = document.createElement('p'); p.className = 'gacha-info-rate lm-rate'; p.style.color = G.Gacha.RARITY_COLOR[row.rarity];
      const name = document.createElement('span'); name.textContent = '★'.repeat(row.rarity) + ' ' + G.Gacha.RARITY_NAME[row.rarity] + ' · ' + fmt(row.rate) + '%';
      const owned = document.createElement('span'); owned.className = 'lm-rate-owned'; owned.textContent = row.owned + '/' + row.total;
      p.append(name, owned); panel.append(p);
    }
    line(G.L('gacha.info.pity', fmt(Math.max(...G.Gacha.RATES.map(([r]) => r))), fmt(G.Gacha.PITY_5)));
    line(G.L('gacha.info.fresh', fmt(G.Gacha.FRESH_PITY)));
    line(G.L('gacha.info.shiny', fmt(G.Gacha.SHINY_RATE * 100), fmt(1 / G.Gacha.SHINY_RATE)));
    line(G.L('limited.picks', ...config.picks.map(pick => fmt(pick.every) + ' ' + G.Gacha.RARITY_NAME[pick.rarity])));
    line(G.L('limited.rules', fmt(G.Gacha.PITY_5)));
  }

  function pokemonTab(panel, save, mode, gen) {
    const owned = save.owned || {};
    const pool = mode === 'limited' ? G.DEX.filter(p => G.Limited.inPool(p)) : G.DEX.filter(p => p.gen === gen);
    for (const rarity of [5, 4, 3, 2, 1]) {
      const list = pool.filter(p => p.rarity === rarity);
      if (!list.length) continue;
      const group = document.createElement('div'); group.className = 'lm-pokegroup';
      group.dataset.rarity = String(rarity);
      const head = document.createElement('p'); head.className = 'sub'; head.textContent = '★'.repeat(rarity) + ' ' + G.Gacha.RARITY_NAME[rarity]; group.append(head);
      const grid = document.createElement('div'); grid.className = 'lm-pokegrid';
      for (const mon of list) {
        const cell = document.createElement('button'); cell.type = 'button'; cell.className = 'lm-pokemon' + (owned[mon.dex] ? '' : ' lm-grey');
        cell.dataset.dex = String(mon.dex); cell.title = mon.name;
        cell.appendChild(G.UI.spriteCanvas(mon.dex, 48, 48, { scale: 1 }));
        const name = document.createElement('span'); name.textContent = mon.name; cell.append(name);
        cell.onclick = () => { const cap = panel.querySelector('[data-caption]'); if (cap) cap.textContent = mon.name + ' · ' + '★'.repeat(rarity) + (owned[mon.dex] ? ' · ' + G.L('limited.owned') : ''); };
        grid.append(cell);
      }
      group.append(grid); panel.append(group);
    }
    const cap = document.createElement('p'); cap.className = 'sub'; cap.dataset.caption = ''; panel.append(cap);
  }

  function historyTab(host, save, mode, gen, panel, line, fmt) {
    const rows = read(save);
    line(G.L('gacha.info.limit', fmt(HISTORY_LIMIT)));
    if (volatile.has(scope(save))) line(G.L('gacha.info.sessionOnly'));
    const bar = document.createElement('div'); bar.className = 'lm-filters';
    const scopeName = mode === 'limited' ? 'limited' : 'gen';
    const chip = (key, label, on, next) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small' + (on ? ' gold' : '');
      b.dataset.filter = key; b.setAttribute('aria-pressed', String(on)); b.textContent = label;
      b.onclick = () => { filter[key] = next; mount(host, G.DB && G.DB.save || save, mode, gen); };
      bar.append(b);
    };
    chip('banner', G.L('limited.filterBanner'), filter.banner !== 'all', filter.banner === 'all' ? scopeName : 'all');
    chip('rarity', G.L('limited.filterRarity'), filter.rarity === 5, filter.rarity ? 0 : 5);
    chip('shiny', G.L('limited.filterShiny'), filter.shiny, !filter.shiny);
    chip('fresh', G.L('limited.filterFresh'), filter.fresh, !filter.fresh);
    panel.append(bar);
    const shown = filterRows(rows, filter, gen), s = summary(shown);
    line(G.L('limited.historySummary', s.pulls, s.legendaries, s.perLegendary, s.shiny, s.fresh));
    if (!shown.length) line(G.L('gacha.info.empty'));
    const list = document.createElement('ol'); list.className = 'gacha-info-history';
    for (const r of shown.slice().reverse()) {
      const item = document.createElement('li'); const banner = r.gen === 'limited' ? G.L('limited.title') : G.Gacha.BANNERS.find(b => b.gen === r.gen).name;
      item.textContent = new Intl.DateTimeFormat(G.I18n.locale(), { hour: '2-digit', minute: '2-digit' }).format(r.at) + ' · ' + banner + ' · ' + G.DEX_BY[r.dex].name + ' · ' + '★'.repeat(r.rarity) + (r.shiny ? ' · ' + G.L('gacha.info.shinyMark') : '') + (r.fresh ? ' · ' + G.L('limited.newMark') : '');
      list.append(item);
    }
    panel.append(list);
  }

  return { HISTORY_LIMIT, record, read, mount, filterRows, summary };
})();
