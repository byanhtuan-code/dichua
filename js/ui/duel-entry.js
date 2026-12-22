/* Duel entry point (P1). One button in the menu's "play" group, visible only when GET /api/duel/config says the mode is
   on for this signed-in account. The flag is off by default: with DUEL_ENABLED unset the route answers enabled:false,
   no dictionary file is loaded and no duel code asks for anything else.
   The dictionary and the stylesheet are loaded on demand, so a player who never sees the flag pays nothing for the mode.
   The button is appended here rather than in dev.html for the same reason as the co-op entry: the module is optional. */
G.DuelEntry = (() => {
  let button = null, gate = null, langLoading = null, cssLoaded = false, lastCheck = 0, checking = null, uiReady = false;
  let gateRetries = 0, gateTimer = null, resumeChecked = false, netTimer = null, tileState = null;
  let gen = 0, identityKey = null, pendingTimer = null;    // identity generation: an answer that arrives for an older identity is dropped
  const NET_RETRY_MS = 30000, PENDING_MAX_MS = 8000;   // a request with no answer at all must not leave the tile masked for ever
  const L = key => G.L('duel.' + key);

  /* The production bundle encloses the game, so G is not global there: js/data/duel-lang.js, a plain script, then fills
     only self.PT_LOCALES and cannot reach G.I18n. Copy its duel.* keys into the live catalog from here, or every L() call
     throws "Missing UI key" and the button is never placed (rc, 04.11). */
  function registerLoaded() {
    const all = typeof self !== 'undefined' && self.PT_LOCALES;
    if (!all || !G.I18n || typeof G.I18n.register !== 'function') return;
    for (const code of Object.keys(all)) {
      const values = {};
      for (const key of Object.keys(all[code] || {})) if (key.startsWith('duel.')) values[key] = all[code][key];
      if (Object.keys(values).length) G.I18n.register(code, values);
    }
  }

  function loadLang() {
    if (langLoading) return langLoading;
    if (typeof window !== 'undefined' && window.PT_LOCALES && window.PT_LOCALES.en && window.PT_LOCALES.en['duel.title']) {
      registerLoaded(); langLoading = Promise.resolve(); return langLoading;
    }
    langLoading = new Promise(resolve => {
      const s = document.createElement('script');
      s.src = 'js/data/duel-lang.js'; s.defer = true;
      s.onload = () => { registerLoaded(); resolve(); }; s.onerror = () => { langLoading = null; resolve(); };
      document.head.appendChild(s);
    });
    return langLoading;
  }

  function loadCss() {
    if (cssLoaded || typeof document === 'undefined') return;
    cssLoaded = true;
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = 'css/duel-ui.css'; link.id = 'duel-css';
    document.head.appendChild(link);
    // Kit layer after the frozen css/duel-ui.css: the kit button and field paint over the panel's own buttons and inputs.
    const kit = document.createElement('link');
    kit.rel = 'stylesheet'; kit.href = 'css/duel-kit.css'; kit.id = 'duel-kit-css';
    document.head.appendChild(kit);
  }

  function makeButton() {
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'pt-duel-entry'; b.className = 'menu-item pt-duel-entry'; b.hidden = true;
    b.dataset.focus = 'duel-entry';
    const label = document.createElement('span'); label.className = 'mg-label'; label.textContent = L('title');
    const sub = document.createElement('small'); sub.className = 'mg-sub'; sub.textContent = L('subtitle');
    b.append(label, sub);
    b.onclick = event => { if (event && typeof event.preventDefault === 'function') event.preventDefault(); open(); };
    return b;
  }

  function container() {
    if (typeof document === 'undefined') return null;
    return document.querySelector('#scr-menu .mg-play') || document.body || null;
  }

  /* The button takes the grey Duel tile's place in the Play group's grid; at the end of section.mg-play it fell outside
     every row and showed as a faint line nobody noticed (rc, 04.11). Without the tile it still goes to the group's end. */
  function place() {
    const tile = tileEl(), target = tile ? tile.parentElement : container();
    if (!target) return null;
    if (!button) button = makeButton();
    if (tile) { if (button.nextElementSibling !== tile) target.insertBefore(button, tile); }
    else if (button.parentElement !== target) target.append(button);
    return button;
  }

  /* The grey "Matchmaking Duel" tile in the Play group says why the yellow button is not there, and its click does the
     one thing that helps: sign-in, the nickname, or nothing for a closed test and an outage. */
  function tileState_(cfg) {
    if (!cfg || !cfg.enabled) return 'unavailable';
    if (!cfg.signedIn) return 'signIn';
    if (cfg.allowed) return 'allowed';
    if (cfg.reason === 'profile-required') return 'nick';
    if (cfg.reason === 'beta-closed') return 'closed';
    return 'unavailable';
  }

  function tileEl() {
    return typeof document === 'undefined' ? null : document.querySelector('#scr-menu [data-go="matchmaking"]');
  }

  /* Before the first /api/duel/config answer for this identity the grey tile must claim nothing: its static markup says "Not available for now", which
     used to be shown from first paint until the answer (1.2 s boot delay plus the request). It keeps its grid cell (visibility, not display, so the menu does not
     reflow) and is neither visible, focusable nor clickable until paintTile() shows the real state. */
  function pendingTile() {
    tileState = null;
    const t = tileEl();
    if (!t) return;
    t.dataset.duelTile = 'pending';
    t.style.visibility = 'hidden';
    t.setAttribute('aria-hidden', 'true');
    if (pendingTimer) clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => { pendingTimer = null; if (tileState === null) paintTile('unavailable'); }, PENDING_MAX_MS);   // a later real answer repaints it
  }

  function paintTile(state) {
    tileState = state;
    const t = tileEl();
    if (!t) return;
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
    t.style.visibility = '';
    t.removeAttribute('aria-hidden');
    t.dataset.duelTile = state;
    t.hidden = state === 'allowed' && !!button && !button.hidden && !!button.parentElement;   // never both gone
    const sub = t.querySelector('small');
    if (sub && state !== 'allowed') { sub.removeAttribute('data-i18n'); sub.textContent = G.L('duel.tile.' + state); }
  }

  function tileClick() {
    if (tileState === null) return;                    // pending: nothing is known yet, so nothing is claimed
    if (tileState === 'signIn') { if (!G.Cloud.signIn()) G.UI.toast(G.L('cloud.err.disabled'), 4000); return; }
    if (tileState === 'nick') { G.OnlineUI.openNick(); return; }
    // 'allowed' with the tile still shown means the button could not be placed (its strings did not load): unavailable.
    const key = tileState === 'closed' ? 'closed' : 'unavailable';
    G.UI.toast(G.L('duel.tile.' + key), 2600);
  }

  function visible(on) {
    if (!button) return;
    button.hidden = on !== true;
    button.setAttribute('aria-hidden', on === true ? 'false' : 'true');
  }

  async function refresh(force = false) {
    if (checking) return checking;
    if (!force && Date.now() - lastCheck < 5000) return gate;
    const mine = gen;
    const run = (async () => {
      const cfg = await G.DuelNet.config();
      if (mine !== gen) return gate;                    // the identity changed while this request was out: its answer is not for this account
      gate = cfg || { enabled: false };
      lastCheck = Date.now();
      paintTile(tileState_(gate));
      // A failed request (no answer, an error status) is tried again; a real answer, disabled or not, is not.
      if (netTimer) { clearTimeout(netTimer); netTimer = null; }
      if (!cfg || !('build' in cfg)) {
        netTimer = setTimeout(() => { netTimer = null; refresh(true).catch(() => {}); }, NET_RETRY_MS);
      }
      if (gate.enabled && gate.signedIn && gate.allowed) {
        gateRetries = 0;
        await loadLang();
        if (mine !== gen) return gate;                  // the identity changed while the dictionary was loading: this continuation must not place, paint or resume
        loadCss();
        place();
        if (button) {
          const label = button.querySelector('.mg-label'), sub = button.querySelector('.mg-sub');
          if (label) label.textContent = L('title');
          if (sub) sub.textContent = L('subtitle');
        }
        visible(true);
        paintTile('allowed');
        // Once per page: restore this tab's live Duel only after server admission, otherwise show its terminal state.
        if (!resumeChecked && G.DuelNet.state.phase === 'idle') {
          resumeChecked = true;
          ui();
          G.DuelNet.resume().catch(() => {});
        }
      } else {
        visible(false);
        // A signed-in account without a profile yet (the nick is chosen after the first hatch): check again shortly.
        if (gate.enabled && gate.signedIn && gateRetries < 6) {
          gateRetries++;
          if (gateTimer) clearTimeout(gateTimer);
          gateTimer = setTimeout(() => { refresh(true).catch(() => {}); }, 3000);
        }
      }
      return gate;
    })().finally(() => { if (checking === run) checking = null; });
    checking = run;
    return run;
  }

  const keyNow = () => { try { return G.Server && typeof G.Server.historyKey === 'function' ? G.Server.historyKey() : null; } catch (e) { return null; } };
  /* A different account (sign-in, sign-out, switch): drop the old account's button and tile state at once, forget the old request and ask again. An emit with
     the SAME historyKey (an /api/me answer, a nickname change) keeps the plain refresh below and does not touch the tile. historyKey also reads null while the
     cloud or the identity epoch is unverified, so a same-account invalidating event can go key -> null -> key and re-mask once. */
  function identityEvent() {
    const key = keyNow();
    if (key === identityKey) return refresh(true);
    identityKey = key; gen++; gate = null; lastCheck = 0; gateRetries = 0; checking = null;
    if (gateTimer) { clearTimeout(gateTimer); gateTimer = null; }
    if (netTimer) { clearTimeout(netTimer); netTimer = null; }
    visible(false);
    pendingTile();
    return refresh(true);
  }

  function ui() {
    if (!uiReady) { G.DuelUI.init(); uiReady = true; }
    return G.DuelUI;
  }

  async function open() {
    const cfg = await refresh(true);
    if (!cfg || !cfg.enabled) return G.UI.toast(G.L('duel.unavailable'), 2600);
    if (!cfg.signedIn) return G.UI.toast(G.L('duel.signIn'), 2600);
    if (!cfg.allowed) return G.UI.toast(G.L('duel.unavailable'), 2600);
    ui().open();
  }

  function boot() {
    if (typeof document === 'undefined') return;
    if (typeof window !== 'undefined' && window.PT_FOREIGN_FRAME) return;   // someone else's frame: no request
    if (button) return;
    loadCss();                                   // Small, and the tile row needs its rule even with co-op on.
    identityKey = keyNow();
    pendingTile();                               // claim nothing until the first answer
    // The session and the cloud config settle after the boot screen; check then, and again when the menu opens after a login.
    setTimeout(() => { refresh(true).catch(() => {}); }, 1200);
    // A sign-in, a sign-out or a new nickname changes the answer: ask again then too.
    if (G.Server && typeof G.Server.listen === 'function') G.Server.listen(() => { identityEvent().catch(() => {}); });
    const menu = document.getElementById('scr-menu');
    if (menu && typeof MutationObserver === 'function') {
      new MutationObserver(() => {
        if (!menu.classList.contains('hidden') && (!gate || !gate.allowed)) refresh(true).catch(() => {});
      }).observe(menu, { attributes: true, attributeFilter: ['class'] });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    boot, refresh, open, tileClick,
    get tileState() { return tileState; },
    get button() { return button; },
    get gate() { return gate; }
  };
})();
