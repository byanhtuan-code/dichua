/* Profile showcase (prototype, flag G.PROTO.profileShowcase, OFF by default). Read-only and local: it shows what the
 * save already records (favorites and title, owned species, owned shinies, records) and the Mega forms the shared
 * projection G.MegaForms reports as owned. It writes nothing, calls no server and grants nothing. A Mega form counts as
 * owned only when G.MegaForms says owned === true; false and unknown (null) are both shown as not owned, and defeated
 * forms (save.megaForms) are listed separately because defeating a form is not owning it. */
G.ProfileShowcase = (() => {
  const text = (key, ...args) => G.L('profileShowcase.' + key, ...args);
  const enabled = () => G.PROTO?.profileShowcase === true;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  const keys = object => object && typeof object === 'object' && !Array.isArray(object) ? Object.keys(object) : [];
  const knownDex = dex => Number.isSafeInteger(dex) && !!G.DEX_BY?.[dex];
  const SHINY_SHOWN = 12;

  function time(seconds) {
    const s = count(seconds);
    return s ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : null;
  }

  // Mega rows from the one shared projection. unavailable: the projection or its list cannot be read.
  function megas() {
    const collection = G.MegaForms;
    if (!collection || typeof collection.list !== 'function') return { unavailable: true, rows: [], owned: 0 };
    let list;
    try { list = collection.list(); } catch (e) { list = null; }
    if (!Array.isArray(list)) return { unavailable: true, rows: [], owned: 0 };
    const hidden = collection.HIDDEN_FROM_LIST || [];
    const rows = list.filter(row => row && !row.previewOnly && knownDex(row.dex) && !hidden.includes(row.formKey) &&
      !(typeof collection.isHidden === 'function' && collection.isHidden(row.formKey))).map(row => ({
      formKey: row.formKey, dex: row.dex, kind: row.kind, owned: row.owned === true, unknown: row.owned !== true && row.owned !== false,
      shiny: row.owned === true && row.shiny === true }));
    return { unavailable: false, rows, owned: rows.filter(row => row.owned).length };
  }

  // Everything the view shows, from the save and the shared projections only.
  function data() {
    const save = G.DB?.save;
    if (!save || typeof save !== 'object') return null;
    const profile = save.profile && typeof save.profile === 'object' ? save.profile : {}, stats = save.stats || {};
    const ownsShiny = dex => typeof G.DB?.ownsShiny === 'function' ? G.DB.ownsShiny(dex) === true : !!save.shiny?.[dex];
    const favorites = [];
    for (const f of (Array.isArray(profile.favs) ? profile.favs : []).slice(0, 3)) {
      if (f && knownDex(f.dex | 0)) favorites.push({ dex: f.dex | 0, shiny: f.shiny === true && ownsShiny(f.dex | 0) });
    }
    const shinies = keys(save.shiny).map(Number).filter(knownDex).sort((a, b) => a - b);
    return {
      name: typeof save.name === 'string' ? save.name : '',
      title: typeof profile.title === 'string' ? profile.title : '',
      favorites,
      species: keys(save.owned).map(Number).filter(knownDex).length,
      speciesTotal: keys(G.DEX_BY).length,
      shinies,
      megas: megas(),
      megaDefeated: keys(save.megaForms).length,
      stats: { bestTime: time(stats.bestTime), bestLevel: count(stats.bestLevel), runs: count(stats.runs), bosses: count(stats.bossesTotal),
        kills: count(stats.totalKills), legends: keys(save.legends).length, medals: keys(save.ach).length, pulls: count(stats.pulls) }
    };
  }

  const el = (tag, className, content) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  };
  const cardLabel = (card, label) => { card.setAttribute('aria-label', label); card.tabIndex = 0; card.setAttribute('role', 'group'); };
  const speciesName = dex => G.DEX_BY[dex].name;
  const formName = row => G.L('mega.' + row.kind, speciesName(row.dex));

  function favoritesSection(view) {
    const section = el('section', 'ps-section ps-favs');
    section.appendChild(el('h3', null, text('favorites')));
    const row = el('div', 'ps-fav-row');
    for (let i = 0; i < 3; i++) {
      const f = view.favorites[i], card = el('div', 'ps-fav');
      if (f) {
        const variant = text(f.shiny ? 'shiny' : 'normal');
        card.appendChild(G.UI.spriteCanvas(f.dex, 120, 100, { scale: 2, lively: true, shiny: f.shiny }));
        card.appendChild(el('b', null, speciesName(f.dex)));
        card.appendChild(el('small', f.shiny ? 'ps-tag ps-tag-shiny' : 'ps-tag', variant));
        cardLabel(card, speciesName(f.dex) + ', ' + variant);
      } else { card.classList.add('ps-empty'); card.appendChild(el('span', null, text('favEmpty'))); cardLabel(card, text('favEmpty')); }
      row.appendChild(card);
    }
    section.appendChild(row);
    return section;
  }

  function shiniesSection(view) {
    const section = el('section', 'ps-section ps-shinies');
    section.appendChild(el('h3', null, text('shinies', view.shinies.length)));
    if (!view.shinies.length) { section.appendChild(el('p', 'ps-note', text('shiniesNone'))); return section; }
    const strip = el('div', 'ps-strip');
    for (const dex of view.shinies.slice(0, SHINY_SHOWN)) {
      const card = el('div', 'ps-mini');
      card.appendChild(G.UI.spriteCanvas(dex, 64, 56, { scale: 1, shiny: true }));
      cardLabel(card, speciesName(dex) + ', ' + text('shiny'));
      strip.appendChild(card);
    }
    if (view.shinies.length > SHINY_SHOWN) strip.appendChild(el('span', 'ps-more', text('shiniesMore', view.shinies.length - SHINY_SHOWN)));
    section.appendChild(strip);
    return section;
  }

  function megaSection(view) {
    const m = view.megas, section = el('section', 'ps-section ps-megas');
    section.appendChild(el('h3', null, text('megas')));
    if (m.unavailable) section.appendChild(el('p', 'ps-note', text('megasUnavailable')));
    else {
      section.appendChild(el('p', 'ps-note', text('megasOwned', m.owned, m.rows.length)));
      const unknown = m.rows.filter(row => row.unknown).length;
      if (unknown) section.appendChild(el('p', 'ps-note', text('megasUnverified', unknown)));   // unknown is not the same as not owned
    }
    const grid = el('div', 'ps-mega-grid');
    for (const row of m.rows) {
      const card = el('div', row.owned ? 'ps-mega ps-owned' : 'ps-mega ps-locked');
      const state = row.owned ? text('megaOwned') : text(row.unknown ? 'megaUnknown' : 'megaNotOwned');
      card.appendChild(G.UI.spriteCanvas(row.formKey, 96, 84, row.owned ? { scale: 2, shiny: row.shiny }
        : { fitContent: true, targetHeight: 70, reducedMotion: true, shadow: false, steady: true, silhouette: true }));
      card.appendChild(el('b', null, formName(row)));
      card.appendChild(el('small', 'ps-tag' + (row.owned ? '' : ' ps-tag-locked'), state));
      cardLabel(card, formName(row) + ', ' + state);
      grid.appendChild(card);
    }
    section.appendChild(grid);
    section.appendChild(el('p', 'ps-note', text('megaDefeated', view.megaDefeated)));
    return section;
  }

  function statsSection(view) {
    const s = view.stats, section = el('section', 'ps-section ps-stats');
    section.appendChild(el('h3', null, text('stats')));
    const list = el('dl', 'ps-stat-list');
    const rows = [['species', view.species + ' / ' + view.speciesTotal], ['bestTime', s.bestTime || text('none')], ['bestLevel', s.bestLevel],
      ['runs', s.runs], ['bosses', s.bosses], ['kills', s.kills], ['legends', s.legends], ['medals', s.medals], ['pulls', s.pulls]];
    for (const [key, value] of rows) { list.appendChild(el('dt', null, text(key))); list.appendChild(el('dd', null, String(value))); }
    section.appendChild(list);
    return section;
  }

  /* Fill host with the showcase. Returns the view data (null when no save is loaded). */
  function render(host) {
    host.textContent = '';
    host.classList.add('profile-showcase');
    const view = data();
    host.appendChild(el('p', 'ps-banner', text('preview')));
    if (!view) { host.appendChild(el('p', 'ps-note', text('noSave'))); return null; }
    const head = el('header', 'ps-head');
    head.appendChild(el('h2', null, view.name || text('title')));
    head.appendChild(el('p', 'ps-title', view.title || text('noTitle')));
    host.appendChild(head);
    host.appendChild(favoritesSection(view));
    host.appendChild(shiniesSection(view));
    host.appendChild(megaSection(view));
    host.appendChild(statsSection(view));
    return view;
  }

  let overlay = null;
  function close() {
    if (!overlay) return;
    const { opener } = overlay;
    document.removeEventListener('keydown', overlay.key, true);
    overlay.node.remove();
    overlay = null;
    if (opener && opener.isConnected !== false && typeof opener.focus === 'function') opener.focus();   // back to the control that opened it
  }
  // Tab stays inside the dialog: Close plus every named card, in document order.
  function containTab(event) {
    const stops = [];
    const walk = node => { if (node.tabIndex === 0 || node === overlay.button) stops.push(node); Array.from(node.children || []).forEach(walk); };   // HTMLElement.children is an HTMLCollection, which has no forEach
    walk(overlay.node);
    if (!stops.length) return;
    const at = stops.indexOf(document.activeElement), step = event.shiftKey ? -1 : 1;
    event.preventDefault();
    stops[(at < 0 ? (step > 0 ? 0 : stops.length - 1) : (at + step + stops.length) % stops.length)].focus();
  }
  /* Full-screen local preview. Does nothing while the flag is off. */
  function open() {
    if (!enabled() || overlay) return false;
    const node = el('div', 'ps-overlay');
    node.setAttribute('role', 'dialog'); node.setAttribute('aria-modal', 'true'); node.setAttribute('aria-label', text('title'));
    const body = el('div', 'ps-body'), button = el('button', 'btn ps-close', text('close'));
    button.type = 'button'; button.onclick = close;
    node.append(button, body);
    render(body);
    const opener = document.activeElement || null;
    const key = event => {
      if (event.code === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); }
      else if (event.code === 'Tab') containTab(event);
    };
    document.addEventListener('keydown', key, true);
    overlay = { node, key, opener, button };
    document.body.appendChild(node);
    button.focus();
    return true;
  }

  return Object.freeze({ enabled, data, render, open, close });
})();
