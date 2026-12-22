/* Read-only device history. All stored text is rendered as text, never markup. */
G.RunHistoryUI = (() => {
  const EN = { unavailable: 'History is unavailable until a stable account key is supplied.', title: 'Run history', local: 'On this device only · last 10 completed runs', empty: 'No completed runs yet.', back: 'Back', details: 'Run details', date: 'Date', region: 'Region', partner: 'Partner', time: 'Time', level: 'Level', kills: 'Knockouts', end: 'End', death: 'Defeated', exit: 'Finished / left', unknown: 'Not recorded', solo: 'Solo', daily: 'Daily', event: 'Event', coop: 'Co-op', truncated: 'Some large details were omitted to fit device storage.', dust: 'Stardust', parts: 'Breakdown', tickets: 'Tickets', caught: 'Caught / shiny', items: 'Items', moves: 'Moves', stats: 'Damage and run statistics', eco: 'Progress', mastery: 'Mastery', judge: 'Final encounter', gold: 'Run gold', coins: 'Stardust earned', bosses: 'Bosses', record: 'New record', t1: 'Yellow tickets', t10: 'Purple tickets' };
  let screen, body, saved = [], viewOwner = null, active = false, openRequest = 0;
  const t = key => { try { const v = G.L('history.' + key); if (v && v !== 'history.' + key) return v; } catch (e) { /* English fallback. */ } return EN[key] || key; };
  function el(tag, content, cls) { const e = document.createElement(tag); if (content != null) e.textContent = String(content); if (cls) e.className = cls; return e; }
  function mount() {
    if (screen || !document.body) return;
    screen = el('section', null, 'scr dim hidden history-screen'); screen.id = 'scr-run-history'; screen.setAttribute('aria-label', t('title'));
    const panel = el('div', null, 'box history-panel'), back = el('button', t('back'), 'btn small ghost'); back.id = 'history-back'; back.onclick = () => screen.dataset.detail ? open() : close();
    body = el('div', null, 'history-body'); panel.append(back, body); screen.append(panel); document.body.append(screen);
    const stats = document.getElementById('menu-stats');
    if (stats && !document.getElementById('history-entry')) { const b = el('button', t('title'), 'btn menu-item'); b.id = 'history-entry'; b.onclick = open; stats.insertAdjacentElement('afterend', b); }
  }
  function close() { openRequest++; if (!screen) return; active = false; screen.classList.add('hidden'); for (const s of saved) if (s.isConnected) s.classList.remove('hidden'); saved = []; if (G.MenuUI) G.MenuUI.open(); }
  function guard() { if (viewOwner !== G.RunHistory.owner()) { close(); return false; } return true; }
  function show() { mount(); if (!screen) return false; if (!active) { saved = [...document.querySelectorAll('.scr:not(.hidden)')]; for (const s of saved) s.classList.add('hidden'); } active = true; viewOwner = G.RunHistory.owner(); screen.classList.remove('hidden'); body.replaceChildren(); screen.querySelector('#history-back').textContent = t('back'); return true; }
  function heading(title) { body.append(el('h2', title)); }
  function portrait(host, dex, shiny) { if (!Number.isInteger(dex) || !G.DEX_BY || !G.DEX_BY[dex]) return; try { host.appendChild(G.UI.spriteCanvas(dex, 64, 52, { shiny: !!shiny, scale: 1 })); } catch (e) { /* Optional visual. */ } }
  function open() {
    const request = ++openRequest;
    if (G.Cloud && G.Cloud.signedIn && G.RunHistory.prepare) return G.RunHistory.prepare().then(preparedOwner => {
      if (request === openRequest && G.Cloud.signedIn && preparedOwner && preparedOwner === G.RunHistory.owner()) renderList();
    }).catch(() => { /* An unavailable identity cannot complete a pending open. */ });
    renderList();
  }
  function renderList() {
    if (!show()) return; delete screen.dataset.detail; heading(t('title')); body.append(el('p', t('local'), 'sub'));
    const rows = G.RunHistory.list(); if (!rows.length) body.append(el('p', G.RunHistory.owner() ? t('empty') : t('unavailable')));
    for (const row of rows) { const b = el('button', null, 'history-row cell'); b.type = 'button'; b.dataset.historyId = row.id;
      portrait(b, row.partner, false); const mon = G.DEX_BY && G.DEX_BY[row.partner];
      const desc = [new Date(row.at).toLocaleString(), t(row.mode), row.region || t('unknown'), mon ? mon.name : t('unknown'), G.U.mmss(row.r.time), t('level') + ' ' + row.r.level, t('kills') + ' ' + row.r.kills, row.r.dead === true ? t('death') : row.r.dead === false ? t('exit') : t('unknown')];
      b.append(el('span', desc.join(' · '))); b.onclick = () => { if (guard()) detail(row.id); }; body.append(b);
    }
    screen.querySelector('#history-back').focus();
  }
  function tree(value, depth = 0, path = '') {
    if (depth > 8) return el('span', '…');
    if (value == null || typeof value !== 'object') return el('span', value == null ? '—' : value);
    if (Array.isArray(value)) { const list = el('ol'); for (const item of value) { const li = el('li'); li.append(tree(item, depth + 1, path)); list.append(li); } return list; }
    const list = el('dl');
    for (const [k, v] of Object.entries(value)) { if (k === 'portrait') continue; const label = path === 'stats' && k === 'coins' ? 'gold' : k; list.append(el('dt', EN[label] ? t(label) : label)); const dd = el('dd'); dd.append(tree(v, depth + 1, path ? path + '.' + k : k)); list.append(dd); }
    return list;
  }
  function detail(id) {
    if (!guard()) return; const row = G.RunHistory.list().find(r => r.id === id); if (!row || !show()) return;
    screen.dataset.detail = '1'; heading(t('details')); body.append(el('p', new Date(row.at).toLocaleString() + ' · ' + t(row.mode) + ' · ' + (row.region || t('unknown')))); portrait(body, row.partner, false);
    if (row.truncated) body.append(el('p', t('truncated'), 'history-warning'));
    // Own renderer avoids original showOver's telemetry, handlers and replay effects.
    const r = row.r, summary = el('div', null, 'history-summary');
    for (const [label, value] of [[t('time'), G.U.mmss(r.time)], [t('level'), r.level], [t('kills'), r.kills], [t('end'), r.dead === true ? t('death') : r.dead === false ? t('exit') : t('unknown')]]) { const card = el('div', null, 'panel'); card.append(el('small', label), el('strong', value)); summary.append(card); }
    body.append(summary); const sections = el('div', null, 'history-sections');
    const fields = ['dust', 't1', 't10', 'tkSrc', 'caught', 'items', 'moves', 'stats', 'eco', 'mastery', 'judge', 'gold', 'coins', 'bosses', 'record'];
    for (const field of fields) if (r[field] != null) { const section = el('section', null, 'history-section panel'); section.append(el('h3', t(field === 'tkSrc' ? 'tickets' : field)), tree(r[field], 0, field)); sections.append(section); }
    body.append(sections); screen.querySelector('#history-back').focus();
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
    setInterval(() => { mount(); if (active) guard(); }, 250);
    addEventListener('keydown', e => { if (active && e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); screen.dataset.detail ? open() : close(); } }, true);
    if (G.Server && G.Server.listen) G.Server.listen(() => { if (active) guard(); });
    // Cancel inactive pending opens too; successful Server refresh notifications are not identity boundaries.
    if (G.Cloud && G.Cloud.on) G.Cloud.on(() => { openRequest++; if (active) close(); });
  }
  return { open, close, detail, t, get active() { return active; } };
})();
