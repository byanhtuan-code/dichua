/* Menu "Command shelf" PROTOTYPE (Option B of the unified HUD/menu proposal), behind G.PROTO.menuShelf (default false) or the local switch G.MenuShelf.set(true).
   With the flag OFF this module changes nothing: it never touches the DOM, the save, the account or the server.
   With the flag ON it only MOVES the existing tile buttons (same elements, so every handler, data-go, focus order source and hidden state stays) between the three
   existing white group cards and retitles them Play / Prepare / Community; the tertiary tiles (Atlas, Collectibles, Discord) go into a collapsible "More".
   Nothing that can carry a pending item or a warning is inside More (Missions, Daily rewards, Mail and every Social entry stay visible). Play, the mode/region
   row, the partner card and Random are not touched. The pre-existing Extraction entry that js/ext/src/entry.mjs mounts into the last group is re-homed to the Play card. */
G.MenuShelf = (() => {
  const KEY = 'pt.proto.menuShelf';
  // data-go of the tiles that live in each destination; a tile that is not listed (a future one) stays exactly where it is.
  const PREPARE = ['dex', 'species-upgrades', 'upgrades', 'eggs', 'gacha', 'pc', 'mega', 'goals', 'calendar'];
  const COMMUNITY = ['social', 'friendlist', 'friends', 'trade', 'chat', 'clans', 'mail'];
  // Discord lives in More: js/ui/menu.js fitDiscord() hides that tile (the top bar button opens the same invite) whenever the Other card is taller than the screen, and in the pinned two-column grid a hidden
  // tile left a blank cell next to Social. In More a stepped-aside Discord leaves no hole.
  const MORE = ['atlas', 'notebook', 'discord'];
  let applied = null, observer = null;
  const doc = () => (typeof document !== 'undefined' ? document : null);
  function stored() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function enabled() { return !!(G.PROTO && G.PROTO.menuShelf === true) || stored() || !!(G.UnifiedUI && G.UnifiedUI.enabled()); }
  const q = (root, go) => root.querySelector('[data-go="' + go + '"]');
  function link() {
    const d = doc(); if (!d || d.getElementById('menu-shelf-css')) return;
    const l = d.createElement('link'); l.id = 'menu-shelf-css'; l.rel = 'stylesheet'; l.href = 'css/menu-shelf.css'; d.head.appendChild(l);
  }
  /* The group title span carries data-i18n, and js/core/i18n.js (doEl) rewrites any element with data-i18n from that key at startup and on every walk. So while the shelf is active the
     binding itself is switched to the shelf key (the startup localization then yields the right words in every language); revert restores the original binding AND text. */
  function retitle(root, groupClass, key) {
    const title = root.querySelector('.' + groupClass + ' .menu-group-title'); if (!title) return null;
    const span = title.querySelector('span') || title, was = span.textContent, bound = span.getAttribute('data-i18n');
    span.setAttribute('data-i18n', key); span.textContent = G.L(key); return { span, was, bound };
  }
  /* Moves the tiles. Returns false (and changes nothing) when the menu markup is not present. */
  function apply() {
    if (G.UI_RESTYLE_ENABLED === true) return false;
    const d = doc(); if (!d || applied) return !!applied;
    const root = d.getElementById('scr-menu'); if (!root) return false;
    const prep = root.querySelector('.mg-pokemon .mg-grid'), comm = root.querySelector('.mg-other .mg-grid'), other = root.querySelector('.mg-other');
    if (!prep || !comm || !other) return false;
    const before = [prep, comm].map(grid => ({ grid, kids: [...grid.children] }));
    const titles = [retitle(root, 'mg-pokemon', 'menu.shelf.prepare'), retitle(root, 'mg-other', 'menu.shelf.community')].filter(Boolean);
    for (const go of PREPARE) { const t = q(root, go); if (t && t.parentNode !== prep) prep.appendChild(t); }
    for (const go of COMMUNITY) { const t = q(root, go); if (t && t.parentNode !== comm) comm.appendChild(t); }
    const more = d.createElement('details'); more.className = 'menu-shelf-more'; more.id = 'menu-shelf-more';
    const sum = d.createElement('summary'); sum.className = 'menu-shelf-summary'; sum.setAttribute('data-i18n', 'menu.shelf.more'); sum.textContent = G.L('menu.shelf.more'); more.appendChild(sum);
    const grid = d.createElement('div'); grid.className = 'mg-grid menu-shelf-more-grid'; more.appendChild(grid);
    for (const go of MORE) { const t = q(root, go); if (t) grid.appendChild(t); }
    other.appendChild(more);
    // Opening More changes the card height after menu.js measured it: ask menu.js to measure again (resize -> fitMenu sets .mg-scroll) and bring the opened list into view.
    more.addEventListener('toggle', () => { refit(); if (more.open) setTimeout(() => reveal(more, grid), 150); });   // after menu.js re-measured and marked the column scrollable
    root.classList.add('menu-shelf-on'); link();
    applied = { root, before, titles, more };
    place();
    if (typeof MutationObserver === 'function') { observer = new MutationObserver(place); observer.observe(comm, { childList: true }); }
    refit();
    return true;
  }
  /* Brings the whole opened More list into view: the menu column (.menu-right) is scrolled by exactly the part of the list that is cut at its bottom edge (plus 8 px of air). */
  function reveal(more, grid) {
    const column = more.closest ? more.closest('.menu-right') : null;
    if (column && typeof column.getBoundingClientRect === 'function' && typeof grid.getBoundingClientRect === 'function') {
      const over = grid.getBoundingClientRect().bottom - column.getBoundingClientRect().bottom + 8;
      if (over > 0) column.scrollTop += over;
    } else if (typeof grid.scrollIntoView === 'function') grid.scrollIntoView({ block: 'nearest' });
  }
  /* The Extraction entry (js/ext/src/entry.mjs mountButton) appends itself to ".mg-other .mg-grid", which is now Community: it is a way to play, so it goes to the Play card. */
  function place() {
    if (!applied) return;
    const btn = applied.root.querySelector('#extraction-full-start'), side = applied.root.querySelector('.mg-play-side');
    if (btn && side && btn.parentNode !== side) { applied.extra = { btn, from: btn.parentNode }; side.appendChild(btn); }
  }
  function refit() { try { if (typeof window !== 'undefined' && typeof Event === 'function') window.dispatchEvent(new Event('resize')); } catch (e) { /* layout only */ } }
  /* Puts everything back where it was (same elements, original order and titles). */
  function revert() {
    if (!applied) return false;
    if (observer) { observer.disconnect(); observer = null; }
    const { root, before, titles, more } = applied;
    for (const { grid, kids } of before) for (const el of kids) grid.appendChild(el);
    for (const t of titles) { if (t.bound === null) t.span.removeAttribute('data-i18n'); else t.span.setAttribute('data-i18n', t.bound); t.span.textContent = t.was; }
    if (applied.extra && applied.extra.from) applied.extra.from.appendChild(applied.extra.btn);   // the Extraction entry returns to the group it mounted into
    if (more.parentNode) more.parentNode.removeChild(more);
    root.classList.remove('menu-shelf-on');
    applied = null; refit();
    return true;
  }
  function set(on) { try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch (e) { /* the switch is local only */ } return on ? apply() : revert(); }
  function mountHub(d) {
    const root = d.getElementById('scr-menu');
    const groups = root.querySelector('.menu-groups');
    const partner = root.querySelector('.partner-card');
    const primary = ['dex', 'upgrades', 'eggs', 'atlas', 'goals', 'notebook', 'social'];
    // Keep the original groups as insertion points for modes, events and gated tiles.
    const sections = [...groups.children];
    groups.insertAdjacentHTML('afterbegin', `
      <h2 class="hub-title" id="hub-prepare" data-i18n="menu.shelf.prepare"></h2>
      <nav class="hub-index" aria-labelledby="hub-prepare">
        <details class="hub-more">
          <summary tabindex="0"><span aria-hidden="true" class="hub-dots"></span><span data-i18n="menu.shelf.more"></span></summary>
          <div class="hub-drawer"></div>
        </details>
      </nav>`);
    const more = groups.querySelector('.hub-more');
    for (const go of primary) more.before(q(root, go));
    const drawer = more.querySelector('.hub-drawer');
    drawer.append(...sections, partner.querySelector('.partner-actions'), d.getElementById('menu-stats'));
    const history = d.getElementById('history-entry');
    if (history) drawer.append(history);

    partner.insertAdjacentHTML('afterbegin', `
      <div class="hub-shore"><span class="hub-location"></span></div>
      <div class="hub-identity"><div class="hub-partner">
        <span class="hub-eyebrow" data-i18n="history.partner"></span>
      </div></div>`);
    partner.querySelector('.hub-shore').append(d.getElementById('menu-partner'));
    partner.querySelector('.hub-partner').append(d.getElementById('menu-partner-name'), d.getElementById('menu-partner-info'));
    partner.querySelector('.hub-identity').append(q(root, 'random'));
    partner.append(q(root, 'play'));
    const shell = d.createElement('div');
    shell.className = 'hub-shell';
    shell.append(root.querySelector('.logo'), root.querySelector('.menu-left'), root.querySelector('.menu-right'));
    root.prepend(shell);
    root.classList.add('hub-v4');
    const footer = d.getElementById('credits-line');
    const fitFooter = () => {
      const bounds = footer.getBoundingClientRect();
      root.style.setProperty('--hub-footer', (bounds.height ? innerHeight - bounds.top + 5 : 0) + 'px');
    };
    if (typeof ResizeObserver === 'function') new ResizeObserver(fitFooter).observe(footer);
    window.addEventListener('resize', fitFooter);
    fitFooter();
    // The native run start rechecks orientation after leaving the UI state.
    window.PT_MENU_PORTRAIT = () => G.Game?.state === 'ui';
    window.PT_CHECK_ORIENTATION();
    const syncScene = () => root.classList.toggle('hub-still', G.Settings.get('battery') || G.Settings.get('reduceMotion'));
    syncScene();
    G.Settings.on(syncScene);
    const more2 = more;
    d.addEventListener('keydown', e => { if (e.key === 'Escape' && more2.open) more2.open = false; });
    d.addEventListener('pointerdown', e => { if (more2.open && !more2.contains(e.target)) more2.open = false; });
    hubShown = () => {
      more2.open = false;
      const region = G.Regions?.BY?.[G.Regions.ensure(G.DB.save).selected];
      partner.querySelector('.hub-location').textContent = region ? region.name : '';
      if (region) root.style.setProperty('--hub-region', `url("${new URL(`assets/regions/${region.id}.png`, d.baseURI).href}")`);
    };
    const css = d.createElement('link');
    css.rel = 'stylesheet';
    // The build stamps app.min.js with ?v=<hash>; reuse it so this runtime stylesheet is refreshed with every build.
    const stamp = d.querySelector('script[src*="app.min.js?v="]')?.getAttribute('src').split('?v=')[1];
    css.href = 'css/menu-hub.css' + (stamp ? '?v=' + stamp : '');
    d.head.append(css);
  }
  let hubShown = () => {};
  function init() {
    if (G.UI_RESTYLE_ENABLED === true) mountHub(doc());
    else if (enabled()) apply();
  }
  const d0 = doc();
  if (d0) { if (d0.readyState === 'loading') d0.addEventListener('DOMContentLoaded', init, { once: true }); else init(); }
  return { enabled, apply, revert, set, place, get applied() { return !!applied; }, hubShown: () => hubShown(), GROUPS: Object.freeze({ PREPARE, COMMUNITY, MORE }) };
})();
