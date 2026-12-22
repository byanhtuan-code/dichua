/* PC collection and manual recycling. Shared menu, screen registry and catalog wiring belong to the integrator.
   Wave 2: a click on a Pokémon opens its panel (right side; over the list on narrow screens) with what the game
   already has for that species: obtained, copies, stars, characteristics, favorite, trade, recycle, partner. */
G.PCUI = (() => {
  /* Kit buttons: every plain button of the collection becomes a kit .btn.small (ghost for the links; the primary one is styled gold by CSS only); css/pc-kit.css restates the kit look at #scr-pc specificity. */
  function kit(root) {
    for (const b of root.querySelectorAll('button')) {
      if (b.classList.contains('btn')) continue;
      b.classList.add('btn', 'small');
      // No .gold class on purpose: the gamepad opens a screen on its .gold control, and the confirmation dialog must keep Cancel as the safe first focus; the primary look is css/pc-kit.css on .primary.
      if (b.matches('.pc-links button, .pc-panel-link, .pc-panel-back')) b.classList.add('ghost');
    }
  }
  const $ = id => document.getElementById(id), L = (key, ...a) => G.L('pc.' + key, ...a);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const selected = new Set();
  // A species is shown as favorited for the two favorite forms the save keeps: the PC heart (save.fav[dex].on) and a profile slot (save.profile.favs, a number or a { dex } object). Display only:
  // the favorite button still toggles the PC heart exactly as before, and protection stays in G.Copies.protectedSpecies.
  const profileFav = (s, dex) => Array.isArray(s.profile?.favs) && s.profile.favs.some(x => x && String(typeof x === 'object' ? x.dex : x) === String(dex));
  const isFav = (s, dex) => !!s.fav?.[dex]?.on || profileFav(s, dex);
  const favoritesFirst = () => G.Settings.get('pcFavoritesFirst') !== false;
  let bulkRarity = '';
  const routeActions = ['dex', 'atlas', 'upgrades'];
  let actions = routeActions;
  // Wave 2 (owner, 27.10): a card no longer links to the Atlas; the species panel keeps that link. Upgrades fills the row.
  const cardLinks = () => actions.filter(a => a !== 'atlas');
  let screen, active = false, pending = null, dialog = null, nav = null, current = false, checkId = 0, checking = false;
  let focusDex = null, panelOpen = false;   // The species shown in the panel; panelOpen: shown over the list on narrow screens.
  let picker = null;
  let manual = null, intentGeneration = 0;
  const visible = () => active && screen && !screen.classList.contains('hidden');
  const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
  function invalidate() { ++intentGeneration; manual?.abort.abort(); manual = null; G.PCBulkUI?.close(); }
  async function mutate(request) {
    if (manual || !visible() || pending || dialog || G.PCBulkUI?.active) return;
    const binding = G.DB.binding?.(), epoch = intentGeneration;
    const token = manual = { abort: new AbortController() };
    const live = () => manual === token && visible() && epoch === intentGeneration && binding === G.DB.binding?.();
    render();
    try {
      const r = G.DB.mutatePC ? await G.DB.mutatePC(Object.freeze(request), { binding, live, signal: token.abort.signal }) : { reason: 'unsupported' };
      if (!live()) return;
      if (!(r.ok && r.status === 'committed')) G.UI.toast(G.PCBulkUI.message(r.reason));
    } catch (e) { if (live()) G.UI.toast(G.PCBulkUI.message('changed')); }
    finally { if (manual === token) { manual = null; if (visible() && binding === G.DB.binding?.()) render(); } }
  }
  const FROM = ['starter', 'wild', 'rescue', 'gift', 'egg', 'gacha', 'research', 'trade'];
  const narrow = () => matchMedia('(max-width: 700px)').matches;
  const keyOf = (dex, shiny) => dex + ':' + !!shiny;
  // All and its rarity pick replace only the normal picks; a shiny copy chosen by hand stays chosen (1.3.1, D-78).
  const dropNormalPicks = () => { for (const k of [...selected]) if (k.endsWith(':false')) selected.delete(k); };
  const filters = { search: '', gen: '', type: '', rarity: '', extra: false, shiny: false, fav: false, leg: false, raisable: false, raised: false, sort: 'dex' };
  const SORTS = ['dex', 'name', 'rarity', 'copies', 'stars', 'newest', 'type', 'rank', 'played'];
  const DEFAULT_FILTERS = { ...filters, rank: '' };
  const PREF_KEY = 'pcCollectionView';
  Object.assign(filters, DEFAULT_FILTERS);
  // Presentation preferences belong to the device, never to the player save or cloud payload.
  const stored = G.Settings?.get(PREF_KEY);
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const k of Object.keys(DEFAULT_FILTERS)) {
      const v = stored[k];
      if (k === 'search') continue;
      if (typeof DEFAULT_FILTERS[k] === 'boolean') { if (typeof v === 'boolean') filters[k] = v; }
      else if (k === 'sort' ? SORTS.includes(v) : k === 'rank' ? ['', '0', '1', '2', '3'].includes(v)
        : k === 'gen' ? v === '' || G.DEX.some(p => String(p.gen) === v)
        : k === 'type' ? v === '' || G.DEX.some(p => p.types.includes(v))
        : k === 'rarity' ? ['', '1', '2', '3', '4', '5'].includes(v) : false) filters[k] = v;
    }
  }
  const rememberFilters = () => { if (!picker) { const { search, ...view } = filters; G.Settings?.set(PREF_KEY, view); } };
  const mastery = (save, dex) => G.Mastery?.status(save, dex);
  const rank = (save, dex) => mastery(save, dex)?.ribbon || 0;
  const played = (save, dex) => mastery(save, dex)?.m?.runs || 0;
  const rankLabel = value => value ? G.L('mastery.r' + value) : L('rank.none');
  function syncFilters() {
    for (const k of Object.keys(DEFAULT_FILTERS)) {
      const el = $('pc-' + k); if (!el) continue;
      if (typeof filters[k] === 'boolean') el.checked = filters[k]; else el.value = filters[k];
    }
  }
  function collectionView(shiny) {
    G.SCFusionUI?.leave();
    Object.assign(filters, DEFAULT_FILTERS, { sort: filters.sort, shiny });
    selected.clear(); rememberFilters(); syncFilters(); render();
  }
  function list(save = G.DB.save) {
    if (!save) return [];
    const all = Object.keys(save.owned || {}).map(d => G.DEX_BY[d]).filter(Boolean).filter(p => {
      const f = filters, name = p.name.toLocaleLowerCase();
      return (!f.search || name.includes(f.search.toLocaleLowerCase()) || String(p.dex).includes(f.search)) &&
        (f.rank === '' || rank(save, p.dex) === +f.rank) && (!f.gen || p.gen === +f.gen) && (!f.type || p.types.includes(f.type)) && (!f.rarity || p.rarity === +f.rarity) &&
        (!f.extra || G.Copies.of(save, p.dex) >= 2 || G.Copies.of(save, p.dex, true) >= 2) &&
        (!f.raisable || G.PCDetails?.canRaise(save, p.dex)) && (!f.raised || G.Stars.of(save, p.dex) > 0) &&
        (!f.shiny || G.Copies.of(save, p.dex, true) > 0) && (!f.fav || save.fav?.[p.dex]?.on) && (!f.leg || p.leg);
    });
    const stars = p => G.Stars ? G.Stars.of(save, p.dex) : 0;
    const sort = {
      dex: (a, b) => a.dex - b.dex, name: (a, b) => a.name.localeCompare(b.name, G.I18n?.locale?.()),
      rarity: (a, b) => b.rarity - a.rarity,
      copies: (a, b) => G.Copies.of(save, b.dex) + G.Copies.of(save, b.dex, true) - G.Copies.of(save, a.dex) - G.Copies.of(save, a.dex, true),
      type: (a, b) => G.L('type.' + a.types[0]).localeCompare(G.L('type.' + b.types[0]), G.I18n?.locale?.()),
      rank: (a, b) => rank(save, b.dex) - rank(save, a.dex), played: (a, b) => played(save, b.dex) - played(save, a.dex),
      stars: (a, b) => stars(b) - stars(a), newest: (a, b) => (save.owned[b.dex].at || 0) - (save.owned[a.dex].at || 0)
    }[filters.sort] || ((a, b) => a.dex - b.dex);
    return all.sort((a, b) => (favoritesFirst() ? Number(!!save.fav?.[b.dex]?.on) - Number(!!save.fav?.[a.dex]?.on) : 0) || sort(a, b) || a.dex - b.dex);
  }
  async function checkCurrent() {
    if (G.Updater?.pending) return false;
    const version = G.Updater?.version;
    if (!version) return /\/dev\.html$/.test(location.pathname);
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      return r.ok && (await r.json()).v === version && !G.Updater.pending;
    } catch (e) { return false; }
  }
  function mount() {
    if (screen) return;
    screen = document.createElement('section'); screen.id = 'scr-pc'; screen.className = 'scr dim hidden';
    screen.innerHTML = `<div class="box pc-shell"><header class="pc-head"><div><span class="pc-eyebrow">${esc(L('collection'))}</span><h2>${esc(L('title'))}</h2></div><p id="pc-count"></p><button id="pc-back">${esc(L('back'))}</button></header>
      <div class="pc-tools"><input id="pc-search" type="search" placeholder="${esc(L('search'))}" aria-label="${esc(L('search'))}">
      ${['gen', 'type', 'rarity', 'rank', 'sort'].map(f => `<select id="pc-${f}" aria-label="${esc(L(f === 'rank' ? 'filterRank' : f))}"></select>`).join('')}</div>
      <div class="pc-filters"><div class="pc-views"><button id="pc-view-owned">${esc(L('view.owned'))}</button><button id="pc-view-shiny">${esc(L('view.shiny'))}</button></div>
      <div class="pc-flags"><label><input type="checkbox" id="pc-favorites-first">${esc(L('favoritesFirst'))}</label>${['extra', 'shiny', 'fav', 'leg', 'raisable', 'raised'].map(f => `<label><input type="checkbox" id="pc-${f}">${esc(L(f))}</label>`).join('')}<label>${esc(L('bulkRarity'))}<select id="pc-bulk-rarity" aria-label="${esc(L('bulkRarity'))}"></select></label></div></div>
      <p id="pc-update" class="pc-warning" role="status"></p><div id="pc-body" class="pc-body"><div id="pc-grid" class="pc-grid"></div><aside id="pc-panel" class="pc-panel" aria-labelledby="pc-panel-name"></aside></div>
      <footer class="pc-actions"><button id="pc-rank-all">${esc(G.L('pc.bulk.all'))}</button><span id="pc-selected" aria-live="polite"></span><button id="pc-all">${esc(L('all'))}</button><button id="pc-clear">${esc(L('clear'))}</button><button id="pc-recycle" class="primary">${esc(L('recycle'))}</button></footer>
      <div id="pc-pending" role="status" class="pc-pending hidden"></div></div>`;
    kit(screen);
    document.body.appendChild(screen);
    G.SCFusionUI?.attach(screen, kit);   // Fusions view (absent while the event is OFF).
    const option = (v, text) => `<option value="${esc(v)}">${esc(text)}</option>`;
    $('pc-gen').innerHTML = option('', L('allRegions')) + [...new Set(G.DEX.map(p => p.gen))].map(g => option(g, G.MenuUI.GEN_NAMES[g - 1])).join('');
    $('pc-type').innerHTML = option('', L('type')) + Object.keys(G.U.TYPE_COLOR).map(t => option(t, G.L('type.' + t))).join('');
    $('pc-rarity').innerHTML = option('', L('rarity')) + [1, 2, 3, 4, 5].map(r => option(r, G.Gacha.RARITY_NAME[r])).join('');
    $('pc-bulk-rarity').innerHTML = option('', L('rarity')) + [1, 2, 3, 4, 5].map(r => option(r, G.Gacha.RARITY_NAME[r])).join('');
    // The bulk rarity belongs to All: changing it drops the normal picks and keeps hand-picked shiny copies (1.3.1).
    $('pc-bulk-rarity').onchange = () => { bulkRarity = $('pc-bulk-rarity').value; dropNormalPicks(); render(); };
    $('pc-favorites-first').onchange = () => { G.Settings.set('pcFavoritesFirst', $('pc-favorites-first').checked); render(); };
    $('pc-rank').innerHTML = option('', L('filterRank')) + [0, 1, 2, 3].map(r => option(r, rankLabel(r))).join('');
    $('pc-view-owned').onclick = () => collectionView(false);
    $('pc-view-shiny').onclick = () => collectionView(true);
    $('pc-sort').innerHTML = SORTS.map(k => option(k, L('sort.' + k))).join('');
    syncFilters();
    for (const f of Object.keys(DEFAULT_FILTERS)) {
      const input = $('pc-' + f); input.addEventListener(f === 'search' ? 'input' : 'change', () => {
        filters[f] = input.type === 'checkbox' ? input.checked : input.value; selected.clear(); rememberFilters(); render();
      });
    }
    $('pc-rank-all').onclick = () => {
      if (pending || dialog || manual) return;
      const epoch = intentGeneration;
      G.PCBulkUI?.open({ kind: 'rank' }, render, () => visible() && epoch === intentGeneration);
    };
    $('pc-back').onclick = () => { const back = picker?.onBack; close(false); if (back) back(); else G.MenuUI.open(); };
    $('pc-all').onclick = () => {
      // Normal extras only: a shiny copy is chosen one by one on its card, never in bulk (D-78). All replaces the normal
      // picks and keeps every shiny copy the player chose by hand (1.3.1).
      dropNormalPicks();
      for (const p of list()) if ((!bulkRarity || p.rarity === +bulkRarity) && !G.Copies.protectedSpecies(G.DB.save, p.dex) && G.Copies.recyclable(G.DB.save, p.dex, false)) selected.add(keyOf(p.dex, false));
      render();
    };
    $('pc-clear').onclick = () => { selected.clear(); render(); };
    $('pc-recycle').onclick = confirmRecycle;
    screen.addEventListener('click', e => {
      const b = e.target.closest('[data-pc-action]');
      // A click anywhere else on a card (or its name button) shows that species in the panel; this changes no save field.
      const card = !b && e.target.closest('.pc-card');
      if (card || b?.dataset.pcAction === 'info') { showPanel(+(card || b).dataset.dex); return; }
      if (picker) return;
      if (b?.dataset.pcAction === 'panelBack') { hidePanel(); return; }
      if (!b || pending || dialog || manual || G.PCBulkUI?.active || G.DB.foreign) return;
      const dex = +b.dataset.dex, s = G.DB.save, action = b.dataset.pcAction;
      if (action === 'trade') { if (G.TradeUI && G.TradeUI.mine().some(x => x.dex === dex)) { close(); G.TradeUI.open(); } return; }
      // A panel recycle covers this species only and drops any earlier card selection. Recycle takes normal copies;
      // shiny copies go only through their own button, with the same confirmation.
      if (action === 'recycleOne' || action === 'recycleShiny') {
        const shiny = action === 'recycleShiny';
        selected.clear();
        if (G.Copies.recyclable(s, dex, shiny)) selected.add(keyOf(dex, shiny));
        render(); confirmRecycle(); return;
      }
      if (action === 'favorite') {
        mutate({ kind: 'favorite', dex, on: !s.fav?.[dex]?.on }); return;
      } else if (action === 'partner' || action === 'partnerShiny') {
        const shiny = action === 'partnerShiny'; if (G.Copies.of(s, dex, shiny) < 1) return;
        mutate({ kind: 'partner', dex, shiny }); return;
      } else if (action === 'select') {
        const k = keyOf(dex, b.dataset.shiny === 'true'); selected.has(k) ? selected.delete(k) : selected.add(k);
        renderSelect(dex); return;
      } else if (nav && actions.includes(action) && G.DEX_BY[dex] && s.owned?.[dex]) { close(); nav(action, dex); return; }
      render();
    });
    G.DB.onForeign?.(() => { invalidate(); cancel(); dismissDialog(); if (active) render(); });
    G.DB.onLeave?.(() => close());
    // Keep cloud / a cloud adoption replaces the save in place (db.js replaceLocal) and only announces it through the Cloud status (cloud.js adopt -> setStatus('ok'), no sameIdentity): draw again from the adopted save and drop
    // a recycle selection made against the old one. An ordinary upload keeps the same identity and does not redraw.
    G.Cloud?.on?.((status, change) => { if (active && change && change.sameIdentity === false && !pending && !dialog) { selected.clear(); render(); } });
    addEventListener('pagehide', close);
    new MutationObserver(() => { if (active && screen.classList.contains('hidden')) close(); })
      .observe(screen, { attributes: true, attributeFilter: ['class'] });
    addEventListener('keydown', e => {
      if (!active || e.code !== 'Escape' || G.MegaMenu?.isOpen || G.PCBulkUI?.active) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (dialog) dismissDialog(); else if (pending) cancel(); else if (panelOpen && narrow()) hidePanel(); else { close(); G.MenuUI.open(); }
    }, true);
  }
  function requests() {
    const s = G.DB.save, out = [];
    for (const key of selected) {
      const [d, form] = key.split(':'), dex = +d, shiny = form === 'true', qty = G.Copies.recyclable(s, dex, shiny);
      if (qty) out.push({ dex, shiny, qty }); else selected.delete(key);
    }
    return out;
  }
  /* Counts, selection line and the footer/bulk controls (no card DOM). */
  function renderChrome(s, rows) {
    const req = requests();
    $('pc-favorites-first').checked = favoritesFirst();
    $('pc-bulk-rarity').disabled = !!pending || !!dialog;
    $('pc-count').textContent = L('count', rows.length);
    $('pc-selected').textContent = L('selected', req.length, req.reduce((a, x) => a + x.qty, 0));
    $('pc-update').textContent = G.DB.foreign ? G.PCBulkUI.message('other-tab') : manual ? G.PCBulkUI.message('busy') : !current ? L('update') : '';
    $('pc-recycle').disabled = !current || !req.length || !!pending || !!dialog || G.DB.foreign;
    $('pc-rank-all').disabled = !!pending || !!dialog || !!manual;
    $('pc-all').disabled = !!pending || !!dialog; $('pc-clear').disabled = !!pending || !!dialog;
  }
  /* The Normal / Shiny copy buttons of one card. */
  function formsHtml(s, dex) {
    return [false, true].map(shiny => {
      const n = G.Copies.of(s, dex, shiny), can = G.Copies.recyclable(s, dex, shiny), chosen = selected.has(keyOf(dex, shiny));
      return `<button data-pc-action="select" data-dex="${dex}" data-shiny="${shiny}" aria-pressed="${chosen}" ${!can || pending || dialog ? 'disabled' : ''}>${esc(L(shiny ? 'shinyCount' : 'normalCount', n))}${chosen ? ' ✓' : ''}</button>`;
    }).join('');
  }
  function render() {
    const s = G.DB.save; if (!s || !screen) return;
    const rows = list(s);
    if (picker) $('pc-count').textContent = L('count', rows.length); else renderChrome(s, rows);
    const grid = $('pc-grid'); G.UI.disposeSprites(grid); grid.replaceChildren();
    for (const p of rows) {
      const dex = p.dex, lock = G.Copies.protectedSpecies(s, dex), fav = isFav(s, dex), pcFav = !!s.fav?.[dex]?.on, partner = dex === s.partner;
      const card = document.createElement('article'); card.className = 'pc-card' + (lock ? ' pc-protected' : ''); card.dataset.dex = dex;
      if (dex === focusDex) card.classList.add('pc-focus');
      const details = picker ? '' : `
        <div class="pc-rarity">${G.UI.stars(p.rarity, 10)} <span>${esc(L('stars', G.Stars?.of(s, dex) || 0))}</span></div>
        <div class="pc-mastery">${esc(L('masteryLine', rankLabel(rank(s, dex)), played(s, dex)))}</div>
        <div class="pc-forms">${formsHtml(s, dex)}</div>
        <div class="pc-card-actions"><button data-pc-action="favorite" data-dex="${dex}" aria-pressed="${fav}" ${pending || dialog ? 'disabled' : ''}>${esc(L(pcFav ? 'unfavorite' : 'favorite'))}</button><button data-pc-action="partner" data-dex="${dex}" ${partner && !s.partnerShiny || pending || dialog || G.Copies.of(s, dex) < 1 ? 'disabled' : ''}>${esc(L('partner'))}</button>${G.Copies.of(s, dex, true) ? `<button data-pc-action="partnerShiny" data-dex="${dex}" ${partner && s.partnerShiny || pending || dialog ? 'disabled' : ''}>${esc(L('shinyPartner'))}</button>` : ''}</div>
        ${nav ? `<div class="pc-links">${cardLinks().map(a => `<button data-pc-action="${a}" data-dex="${dex}">${esc(L(a))}</button>`).join('')}</div>` : ''}`;
      card.innerHTML = `<div class="pc-card-top"><small>#${String(dex).padStart(3, '0')}</small><span>${partner ? '♛ ' : ''}${!picker && fav ? '♥ ' : ''}${!picker && lock ? esc(L('protected')) : ''}</span></div><div class="pc-sprite"></div><h3><button class="pc-open" data-pc-action="info" data-dex="${dex}" aria-controls="pc-panel" ${picker ? 'aria-pressed' : 'aria-expanded'}="${dex === focusDex}">${esc(p.name)}</button></h3>${details}`;
      card.querySelector('.pc-sprite').appendChild(G.UI.spriteCanvas(dex, 92, 80, { scale: 2, shadow: true, shiny: filters.shiny || partner && s.partnerShiny }));
      kit(card);
      grid.appendChild(card);
    }
    if (!rows.length) { const el = document.createElement('p'); el.className = 'pc-empty'; el.textContent = L('empty'); grid.appendChild(el); }
    renderPanel(s);
  }
  function showPanel(dex) {
    if (!G.DEX_BY[dex] || !G.DB.save?.owned?.[dex]) return;
    if (picker) {
      focusDex = dex;
      for (const card of $('pc-grid').querySelectorAll('.pc-card')) {
        const chosen = +card.dataset.dex === dex, button = card.querySelector('.pc-open');
        card.classList.toggle('pc-focus', chosen); button.setAttribute('aria-pressed', String(chosen));
        if (chosen) button.focus({ preventScroll: true });
      }
      renderPanel(G.DB.save);
      return;
    }
    if (focusDex !== dex) invalidate();
    focusDex = dex; panelOpen = true; render();
    const first = $('pc-panel').querySelector(narrow() ? '[data-pc-action="panelBack"]' : 'h2');
    if (first) { if (!first.matches('button')) first.tabIndex = -1; first.focus({ preventScroll: true }); }
  }
  function hidePanel() {
    const dex = focusDex; panelOpen = false; render();
    screen.querySelector(`[data-pc-action="info"][data-dex="${dex}"]`)?.focus({ preventScroll: true });
  }
  /* The panel shows only fields the game already keeps: owned[dex] / shiny[dex] (at, from), copies, stars, species
     upgrades through the Atlas card stats, favorites and partner. There is no per-Pokémon nickname or EV system. */
  /* Perf (16.11): a select click used to rebuild every card and sprite. The list, its order and every other card are the
     same after a select, so only this card's copy buttons are refreshed in place (the clicked button keeps focus), then
     the counts/footer and the panel. Falls back to a full render when the card is not on screen. */
  function renderSelect(dex) {
    const s = G.DB.save; if (!s || !screen) return;
    const card = [...$('pc-grid').children].find(c => c.dataset && +c.dataset.dex === dex), forms = card && card.querySelector('.pc-forms');
    if (!forms) { render(); return; }
    renderChrome(s, list(s));
    const fresh = document.createElement('div'); fresh.innerHTML = formsHtml(s, dex);
    const now = forms.querySelectorAll('button'), next = fresh.querySelectorAll('button');
    if (now.length !== next.length) { render(); return; }
    next.forEach((b, i) => {
      const o = now[i];
      o.setAttribute('aria-pressed', b.getAttribute('aria-pressed'));
      o.disabled = b.getAttribute('disabled') !== null;
      if (o.innerHTML !== b.innerHTML) o.innerHTML = b.innerHTML;
    });
    renderPanel(s);
  }
  function renderPanel(s) {
    const el = $('pc-panel'); G.UI.disposeSprites(el);
    const p = focusDex && s.owned?.[focusDex] ? G.DEX_BY[focusDex] : null;
    if (!p) { focusDex = null; panelOpen = false; }
    $('pc-body').classList.toggle('pc-panel-open', panelOpen);
    if (picker) {
      $('pc-picker-next').disabled = !p;
      el.innerHTML = p ? `<div class="pc-panel-head"><div class="pc-panel-sprite"></div><div><small>#${String(p.dex).padStart(3, '0')}</small><h2 id="pc-panel-name">${esc(p.name)}</h2><div class="pc-panel-tags">${G.UI.typeChips(p.types)}</div></div></div>` : `<p class="pc-panel-hint">${esc(G.L('extractionFlow.partner.none'))}</p>`;
      if (p) el.querySelector('.pc-panel-sprite').appendChild(G.UI.spriteCanvas(p.dex, 176, 150, { scale: 4, shadow: true, shiny: p.dex === s.partner && s.partnerShiny }));
      return;
    }
    if (!p) { el.innerHTML = `<p class="pc-panel-hint">${esc(L('panel.hint'))}</p>`; return; }
    const dex = p.dex, fav = isFav(s, dex), pcFav = !!s.fav?.[dex]?.on, partner = dex === s.partner, busy = pending || dialog || G.DB.foreign;
    const normal = G.Copies.of(s, dex), shiny = G.Copies.of(s, dex, true), stars = G.Stars?.of(s, dex) || 0;
    const battle = G.PCDetails?.stats(s, dex);
    const card = battle ? { base: { hp: p.hp, atk: p.atk, spd: p.spd, cd: 1 }, inRun: battle } : null;
    const ranks = G.PCDetails?.ranks(s, dex) || [];
    const tradable = !!G.TradeUI && G.TradeUI.mine().some(x => x.dex === dex);
    const canNormal = !!G.Copies.recyclable(s, dex, false), canShiny = !!G.Copies.recyclable(s, dex, true);
    const date = at => Number.isFinite(at) && at > 0 ? new Date(at).toLocaleDateString(G.I18n?.locale?.()) : '—';
    const obtained = (entry, key) => entry ? `<p class="pc-obtained">${esc(L(key, L('panel.src.' + (FROM.includes(entry.from) ? entry.from : 'other')), date(entry.at)))}</p>` : '';
    const stat = (label, base, bonus) => `<tr><th scope="row">${esc(label)}</th><td>${esc(base)}</td><td>${esc(bonus ?? '—')}</td></tr>`;
    el.innerHTML = `<button class="pc-panel-back" data-pc-action="panelBack">${esc(L('back'))}</button>
      <div class="pc-panel-head"><div class="pc-panel-sprite"></div><div><small>#${String(dex).padStart(3, '0')}</small><h2 id="pc-panel-name">${esc(p.name)}</h2>
        <div class="pc-panel-tags">${G.UI.stars(p.rarity, 12)}${G.UI.typeChips(p.types)}${partner ? `<span class="pc-tag">♛ ${esc(L('partner'))}</span>` : ''}</div></div></div>
      <div class="pc-panel-row"><button data-pc-action="favorite" data-dex="${dex}" aria-pressed="${fav}" ${busy ? 'disabled' : ''}>${fav ? '♥ ' : '♡ '}${esc(L(pcFav ? 'unfavorite' : 'favorite'))}</button>
        <button data-pc-action="trade" data-dex="${dex}" ${tradable && !busy ? '' : 'disabled'}>${esc(L('panel.trade'))}</button></div>
      ${tradable ? '' : `<p class="pc-panel-note">${esc(L('panel.tradeNo'))}</p>${fav ? `<p class="pc-panel-note">${esc(L('panel.tradeFav'))}</p>` : ''}`}
      <section><h3>${esc(L('panel.obtained'))}</h3>${obtained(s.owned[dex], 'panel.from')}${obtained(s.shiny?.[dex], 'panel.fromShiny')}</section>
      <section><h3>${esc(L('panel.copies'))}</h3><p>${esc(L('normalCount', normal))} · ${esc(L('shinyCount', shiny))}</p>${G.IvEv?.on() ? `<p class="pc-iv">${esc(G.L('ivev.species', G.IvEv.ivOf(s, dex) > 0 ? '+' + G.IvEv.ivOf(s, dex) : G.IvEv.ivOf(s, dex), (G.IvEv.ivOf(s, dex) / 10).toFixed(1)))}</p><p class="pc-iv">${esc(G.L('ivev.evTotal', G.IvEv.evTotal(s)))}</p>` : ''}</section>
      <section><h3>${esc(L('panel.stars'))}</h3><div class="pc-panel-row"><span class="pc-panel-stars" role="img" aria-label="${esc(L('stars', stars))}">${'★'.repeat(stars)}${'☆'.repeat(Math.max(0, (G.STARS?.max || 0) - stars))}</span>
        ${nav && actions.includes('upgrades') ? `<button data-pc-action="upgrades" data-dex="${dex}">${esc(L('panel.upgrade'))}</button>` : ''}</div></section>
      ${card ? `<section><h3>${esc(L('panel.stats'))}</h3><table class="pc-panel-stats"><thead><tr><th></th><th scope="col">${esc(L('panel.base'))}</th><th scope="col">${esc(L('panel.bonus'))}</th></tr></thead><tbody>
        ${stat(G.L('ui.518130c35c'), card.base.hp, card.inRun?.hp)}${stat(G.L('ui.11170ecb4e'), '×' + card.base.atk.toFixed(2), card.inRun && '×' + card.inRun.atk.toFixed(2))}${stat(G.L('ui.c9a5638a13'), card.base.spd, +card.inRun.spd.toFixed(2))}${stat(L('cooldown'), '×1.00', '×' + card.inRun.cd.toFixed(2))}</tbody></table></section>` : ''}
      ${card ? `<p class="pc-panel-note">${esc(L('statScope'))}</p><section><h3>${esc(L('nextRanks'))}</h3><table class="pc-panel-stats"><thead><tr><th>${esc(L('rank'))}</th><th>HP</th><th>${esc(G.L('ui.11170ecb4e'))}</th></tr></thead><tbody>${ranks.map(r => `<tr><th>${r.rank} ★</th><td>+${+(r.hp * 100).toFixed(2)}%</td><td>+${+(r.dmg * 100).toFixed(2)}%</td></tr>`).join('')}</tbody></table>${ranks.length ? `<p class="pc-panel-note">${esc(L('rankScope'))}</p>` : `<p>${esc(L('maxRank'))}</p>`}</section>` : ''}
      ${nav && actions.includes('atlas') ? `<button class="pc-panel-link" data-pc-action="atlas" data-dex="${dex}">${esc(L('atlas'))}</button>` : ''}
      ${shiny ? `<p class="pc-panel-note">${esc(L('panel.shinyKept'))}</p>` : ''}
      <div class="pc-panel-foot"><button data-pc-action="recycleOne" data-dex="${dex}" ${canNormal && current && !busy ? '' : 'disabled'}>${esc(L('panel.recycle'))}</button>
        ${shiny ? `<button data-pc-action="recycleShiny" data-dex="${dex}" ${canShiny && current && !busy ? '' : 'disabled'}>${esc(L('panel.recycleShiny'))}</button>` : ''}
        <button class="primary" data-pc-action="partner" data-dex="${dex}" ${partner && !s.partnerShiny || busy || normal < 1 ? 'disabled' : ''}>${esc(L('panel.partner'))}</button>
        ${shiny ? `<button data-pc-action="partnerShiny" data-dex="${dex}" ${partner && s.partnerShiny || busy ? 'disabled' : ''}>${esc(L('shinyPartner'))}</button>` : ''}</div>`;
    kit(el);
    G.MegaDiscoverUI?.mountPC(el, dex, s);
    const megaHelp = el.querySelector('[data-mega-discover]');
    if (megaHelp) el.insertBefore(megaHelp, el.querySelector('.pc-panel-row'));
    el.querySelector('.pc-panel-sprite').appendChild(G.UI.spriteCanvas(dex, 120, 104, { scale: 3, shadow: true, shiny: partner && s.partnerShiny }));
  }
  function dismissDialog() { if (!dialog) return; dialog.close(); dialog.remove(); dialog = null; if (active) { render(); $('pc-recycle').focus(); } }
  async function confirmRecycle() {
    if (dialog || pending || manual || checking || !active || G.PCBulkUI?.active) return;
    const id = checkId, binding = G.DB.binding?.();
    checking = true; const valid = await checkCurrent();
    if (!active || id !== checkId) return;
    checking = false; current = valid; if (dialog || pending) return;
    if (binding !== G.DB.binding?.()) return;
    const s = G.DB.save, plan = freeze(G.Copies.plan(s, requests()));
    if (!current || G.DB.foreign || !plan.ok) { render(); return; }
    dialog = document.createElement('dialog'); dialog.className = 'pc-dialog';
    dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML = `<h2>${esc(L('confirm'))}</h2><p>${esc(L('summary', plan.total, plan.dust))}</p><p>${esc(L('shinySummary', plan.shiny))}</p><ul>${plan.items.map(x => `<li>${esc(G.DEX_BY[x.dex].name)} · ${esc(L(x.shiny ? 'shinyCount' : 'normalCount', x.qty))}</li>`).join('')}</ul><p>${esc(L('undoHint'))}</p><div class="pc-dialog-actions"><button data-cancel>${esc(L('cancel'))}</button><button data-confirm class="primary">${esc(L('confirm'))}</button></div>`;
    kit(dialog);
    screen.appendChild(dialog); render(); dialog.showModal();
    dialog.querySelector('[data-cancel]').setAttribute('data-close', '');
    dialog.addEventListener('cancel', e => { e.preventDefault(); dismissDialog(); });
    dialog.querySelector('[data-cancel]').onclick = dismissDialog;
    dialog.querySelector('[data-confirm]').onclick = () => { dismissDialog(); stage(s, plan, binding); };
  }
  function stage(save, plan, binding) {
    if (pending || !visible() || G.DB.save !== save || binding !== G.DB.binding?.() || G.DB.foreign) return;
    const token = pending = { save, plan, timer: 0, abort: new AbortController() };
    // Keep the undo action reachable beneath the mobile species overlay.
    panelOpen = false;
    const el = $('pc-pending'); el.classList.remove('hidden');
    el.innerHTML = `<span>${esc(L('pending', plan.total, plan.dust))}</span><button id="pc-undo">${esc(L('undo'))}</button>`;
    kit(el);
    $('pc-undo').onclick = cancel; selected.clear(); render(); $('pc-undo').focus();
    token.timer = setTimeout(async () => {
      const live = () => pending === token && visible() && binding === G.DB.binding?.();
      try {
      const valid = await checkCurrent();
      if (!live()) { if (pending === token) cancel(); return; }
      current = valid;
      if (!current || G.DB.foreign || G.DB.save !== save) { cancel(); G.UI.toast(G.PCBulkUI.message(G.DB.foreign ? 'other-tab' : 'changed')); return; }
      const result = G.DB.mutatePC ? await G.DB.mutatePC(Object.freeze({ kind: 'recycle', plan }),
        { binding, live, signal: token.abort.signal }) : { reason: 'unsupported' };
      if (!live()) return;
      if (result.ok && result.status === 'committed') {
        if (!result.replay) { G.UI.toast(L('done', result.total, result.dust)); G.UI.refreshCoins(); }
      } else G.UI.toast(G.PCBulkUI.message(result.reason));
      } catch (e) { if (live()) G.UI.toast(G.PCBulkUI.message('changed')); }
      finally { if (pending === token) cancel(); }
    }, 10000);
  }
  function cancel() { if (!pending) return; clearTimeout(pending.timer); pending.abort.abort(); pending = null; $('pc-pending')?.classList.add('hidden'); if (active) render(); }
  async function open(options = {}) {
    if (!G.DB.save) return;
    if (picker) close();
    mount(); invalidate(); nav = options.onNavigate || null; active = true; current = false; checking = false;
    actions = Array.isArray(options.actions) ? routeActions.filter(a => options.actions.includes(a)) : routeActions;
    G.UI.show('scr-pc'); G.UI.chrome(false); render(); $('pc-search').focus();
    const id = ++checkId, valid = await checkCurrent(); if (active && id === checkId) {
      current = valid; render();
      const target = options.returnFocus;
      if (target) {
        const dex = +target.dex, action = target.action;
        const button = actions.includes(action) && G.DEX_BY[dex] && G.DB.save?.owned[dex]
          ? screen.querySelector(`[data-pc-action="${action}"][data-dex="${dex}"]`) : null;
        (button || $('pc-search')).focus({ preventScroll: true });
      }
    }
  }
  function openPicker(options) {
    if (!G.DB.save) return false;
    if (active) close();
    mount();
    picker = { ...options, filters: { ...filters }, focusDex };
    focusDex = G.DB.save.owned?.[options.dex] ? options.dex : Object.keys(G.DB.save.owned || {}).map(Number).find(dex => G.DEX_BY[dex]);
    Object.assign(filters, DEFAULT_FILTERS); syncFilters();
    active = true; screen.classList.add('pc-picker');
    screen.querySelector('.pc-head h2').textContent = G.L('extractionFlow.partner.head');
    screen.querySelector('.pc-eyebrow').textContent = G.L('extractionFlow.title');
    const footer = document.createElement('footer'), next = document.createElement('button');
    footer.className = 'pc-picker-actions'; next.id = 'pc-picker-next'; next.className = 'btn gold'; next.type = 'button';
    next.textContent = G.L('extractionFlow.next');
    next.onclick = () => {
      if (!picker || !G.DB.save?.owned?.[focusDex]) return;
      const confirm = picker.onConfirm, dex = focusDex;
      close(false); confirm(dex);
    };
    footer.append(next); screen.querySelector('.pc-shell').append(footer);
    G.UI.show('scr-pc', true); G.UI.chrome(false); render(); $('pc-search').focus({ preventScroll: true });
    return true;
  }
  function close(dismiss = true) {
    const closingPicker = picker;
    if (closingPicker) {
      picker = null; focusDex = closingPicker.focusDex;
      Object.assign(filters, closingPicker.filters); syncFilters();
      screen.classList.remove('pc-picker');
      screen.querySelector('.pc-head h2').textContent = L('title');
      screen.querySelector('.pc-eyebrow').textContent = L('collection');
      screen.querySelector('.pc-picker-actions').remove();
    }
    invalidate();
    panelOpen = false;
    active = false; ++checkId; checking = false; cancel(); dismissDialog(); selected.clear(); G.SCFusionUI?.leave();
    // active is cleared first so UI.hide can delegate external closes without recursion.
    if (screen) G.UI.hide('scr-pc');
    G.UI.chrome(true);
    if (dismiss) closingPicker?.onDismiss();
  }
  return { open, openPicker, close, list, cancel, get active() { return active; }, get pending() { return !!pending; } };
})();
