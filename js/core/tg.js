/* Telegram Mini App support (1.5). Active only when the page runs inside Telegram: js/core/lang-boot.js loads
   telegram-web-app.js for ?tg=1, the Telegram launch parameters in the address or a Telegram referrer; the ordinary
   site never loads it and this module stays inert.
   - expands the app, keeps vertical swipes from closing it during a run, paints the header in the game colour;
   - Telegram's Back button: one step back in menus, pause and resume during a run;
   - short haptic feedback on hits, evolutions and shinies (setting "Vibration");
   - keeps screens and the HUD clear of Telegram's header in full-screen mode (safe areas);
   - "Share" on the results screen opens Telegram's share sheet with a link to the game.
   1.7 (T2): closing confirmation only while a run is on, the run pauses when Telegram hides the app (deactivated),
   the canvas is re-measured on viewportChanged, Share links to the bot's Mini App (https://t.me/<bot>?startapp).
   Sign-in through Telegram (initData) needs a server-side signature check and is not part of this patch.
   1.15b: the home screen shortcut (Bot API 8.0). checkHomeScreenStatus decides: "missed" or "unknown" offers the
   button in Settings and one soft prompt on the results of the third run in the Mini App; "added" and "unsupported"
   show nothing. "Not now" never asks again. */
G.TG = (() => {
  const HEADER = '#1B2A6B';
  // The game bot's username from @BotFather, without @. Empty: Share links to the site.
  // The name has no "bot" suffix, so only its characters and length are checked.
  const BOT = G.LINKS.telegramBot;
  const SITE = G.LINKS.site;
  /* The link shared from the results screen: the bot's main Mini App, or the site while the bot has no name here. */
  const shareUrl = (bot = BOT) => /^[A-Za-z0-9_]{5,32}$/.test(bot) ? 'https://t.me/' + bot + '?startapp' : SITE;
  const SHARE_URL = shareUrl();
  const wa = () => (window.Telegram && window.Telegram.WebApp) || null;
  // Inside Telegram the launch data is present; a bare ?tg=1 in an ordinary browser leaves it empty.
  const active = () => !!(window.PT_TG && wa() && (wa().initData || wa().platform && wa().platform !== 'unknown'));
  const at = v => { const a = wa(); try { return !!(a && a.isVersionAtLeast && a.isVersionAtLeast(v)); } catch (e) { return false; } };
  const call = (fn, ...args) => { try { return fn(...args); } catch (e) { return undefined; } };
  const $ = id => document.getElementById(id);
  let started = false, backShown = false, hitAt = 0, closing = false;
  let inset = { top: 0, right: 0, bottom: 0, left: 0 };
  let home = '';      // checkHomeScreenStatus: '' (not checked), unsupported, unknown, added, missed.

  function init() {
    if (started || !active()) return;
    started = true;
    const a = wa();
    document.body.classList.add('tg');
    call(() => a.ready());
    call(() => a.expand());
    if (at('7.7')) call(() => a.disableVerticalSwipes());
    if (at('6.1')) { call(() => a.setHeaderColor(HEADER)); call(() => a.setBackgroundColor(HEADER)); }
    // Phones get the whole screen; the game is played in landscape and Telegram's header would take a fifth of it.
    if (at('8.0') && /^(android|ios)$/.test(a.platform || '') && !a.isFullscreen) call(() => a.requestFullscreen());
    if (a.BackButton) call(() => a.BackButton.onClick(back));
    for (const ev of ['safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged']) call(() => a.onEvent(ev, readInsets));
    // The visible height changes with Telegram's sheet, the keyboard and rotation; the canvas follows every change.
    call(() => a.onEvent('viewportChanged', viewport));
    // Bot API 8.0: Telegram hid the app (another chat, minimised sheet). A run pauses; the player resumes it.
    call(() => a.onEvent('deactivated', hidden));
    readInsets();
    homeCheck();
    $('btn-share')?.addEventListener('click', share);
    setInterval(tick, 200);
  }
  function tick() { syncBack(); syncClosing(); }

  function viewport() {
    readInsets();
    dispatchEvent(new Event('resize'));
  }
  function hidden() {
    if (G.Game && G.Game.autoPause) G.Game.autoPause();
  }

  /* Telegram asks before closing while a run is on (from the run start to its results screen). */
  const IDLE = ['ui', 'over'];
  function syncClosing() {
    const a = wa(), s = G.Game && G.Game.state, want = !!s && !IDLE.includes(s);
    if (!a || want === closing || !at('6.2')) return;
    closing = want;
    call(() => want ? a.enableClosingConfirmation() : a.disableClosingConfirmation());
  }

  /* Telegram reports the device safe area and its own controls (content safe area) separately; the app keeps clear of both. */
  function readInsets() {
    const a = wa(), s = (a && a.safeAreaInset) || {}, c = (a && a.contentSafeAreaInset) || {};
    const v = k => Math.max(0, Math.round((+s[k] || 0) + (+c[k] || 0)));
    const next = { top: v('top'), right: v('right'), bottom: v('bottom'), left: v('left') };
    if (JSON.stringify(next) === JSON.stringify(inset)) return;
    inset = next;
    const st = document.documentElement.style;
    for (const k of ['top', 'right', 'bottom', 'left']) st.setProperty('--tg-' + k, inset[k] + 'px');
    // The game re-measures its canvas and touch safe areas on resize.
    dispatchEvent(new Event('resize'));
  }

  // Back button.

  const visible = id => { const el = $(id); return !!el && !el.classList.contains('hidden'); };
  // Overlays first, then full screens; each closes through its own button so the screen runs its usual cleanup.
  const CLOSERS = [['scr-changelog', 'cl-close'], ['scr-legal', 'legal-close'], ['scr-news', 'news-close'], ['scr-profile', 'prof-close'], ['scr-mod', 'mod-back'],
                   ['scr-eggs', 'egg-back'], ['scr-atlas', 'atlas-back'], ['scr-regions', 'regions-back']];
  const RUN = ['playing', 'paused', 'megaevolution'];
  // Overlays built from JS that close through their own control. Listed by element id; which one is on top is decided by
  // stacking order below, not by this list's order.
  const LAYERS = [['pt-chat', 'pt-chat-close-btn'], ['clans-dialog', 'clans-close'], ['scr-online', 'on-close'],
                  ['scr-contact', 'contact-close'], ['scr-mega-menu', 'mm-close'], ['scr-pc', 'pc-back'], ['scr-species', 'spu-back']];
  // Child cards that sit on top of a layer and close through their own control (the last button of the card). Back closes
  // a shown child first, topmost (later in the document) first, and leaves the parent open (Review B on 1437c88e: chat
  // Rules/Report). The parent's own close path runs only when no child is shown.
  const CHILDREN = { 'pt-chat': ['pt-chat-report', 'pt-chat-rules'] };
  const shown = el => !!el && el.isConnected !== false && !el.classList.contains('hidden') && !(el.closest && el.closest('.hidden'));
  const zOf = el => { const z = parseInt(getComputedStyle(el).zIndex, 10); return Number.isFinite(z) ? z : 0; };
  /* Phone audit 16.11: Back closes the topmost layer. A modal <dialog> is above everything: its cancel event (the dialog's
     own Escape path) or, unhandled, its own close/cancel control or close(). Otherwise every open overlay or screen that
     has a close control competes by z-index, then by document order (later = on top); only that one is closed. Before,
     JS-built overlays (Online windows, PC, chat, clans, contact, Mega menu, species upgrades) were not reachable, and the
     first [data-back] screen in document order could be closed under another overlay. */
  function topLayer() {
    const dialogs = [...document.querySelectorAll('dialog[open]')];
    if (dialogs.length) {
      const d = dialogs[dialogs.length - 1];
      return () => {
        const e = new Event('cancel', { cancelable: true });
        if (!d.dispatchEvent(e)) return;                     // a cancel handler took it (and prevented the native close)
        const own = d.querySelector('[data-close], [data-cancel], #mp-back');
        if (own) own.click(); else d.close();
      };
    }
    // [element, control, priority]: priority keeps the previous order on equal stacking (JS overlays, then CLOSERS in list
    // order, then generic [data-back] screens); document order decides only after that.
    const layers = [];
    LAYERS.forEach(([id, btn]) => { const el = $(id), b = $(btn); if (shown(el) && b) layers.push([el, b, 1000]); });
    CLOSERS.forEach(([id, btn], i) => { const el = $(id), b = $(btn); if (shown(el) && b) layers.push([el, b, 500 - i]); });
    for (const b of document.querySelectorAll('.scr:not(.hidden) [data-back]')) { const el = b.closest('.scr'); if (shown(el)) layers.push([el, b, 0]); }
    if (!layers.length) return null;
    let top = layers[0];
    for (const l of layers.slice(1)) {
      const dz = zOf(l[0]) - zOf(top[0]), dp = l[2] - top[2];
      if (dz > 0 || (dz === 0 && (dp > 0 || (dp === 0 && l[0] !== top[0] && (top[0].compareDocumentPosition(l[0]) & 4))))) top = l;   // 4 = FOLLOWING
    }
    for (const id of CHILDREN[top[0].id] || []) {
      const child = $(id);
      if (!shown(child)) continue;
      const own = [...child.querySelectorAll('button')].pop();
      if (own) return () => own.click();
    }
    return () => top[1].click();
  }

  /* What the Back button would do now, or null when there is nothing to go back to (main menu, login, choices). */
  function backAction() {
    if (G.SettingsUI && G.SettingsUI.isOpen) return () => G.SettingsUI.close();
    if (visible('lang-menu')) return () => $('btn-lang').click();
    if (G.LangMenu && G.LangMenu.isOpen) return () => G.LangMenu.close();          // 1.1a: top-bar language list
    const s = G.Game && G.Game.state;
    if (s && s !== 'ui') {
      // UI v2 (T130): Back with Upcoming open over the run's pause closes Upcoming first, back to the pause menu.
      if ((G.UI_V2_ENABLED === true || G.UI_V2_CHOICE === true) && G.MovesUI?.inRun) return () => G.MovesUI.close();
      if (RUN.includes(s)) return () => G.Game.togglePause();
      // rc-1.1b: Again plays again, so Back on the results takes the menu button.
      if (s === 'over' && visible('scr-over')) return () => ($('btn-over-menu') || $('btn-again')).click();
      return null;
    }
    return topLayer();
  }
  function back() { const fn = backAction(); if (fn) fn(); }
  function syncBack() {
    const a = wa(), want = !!backAction();
    if (!a || !a.BackButton || want === backShown) return;
    backShown = want;
    call(() => want ? a.BackButton.show() : a.BackButton.hide());
  }

  // Haptic feedback.

  /* kind: hit (the partner takes damage; at most every 0.3 s), evolve, shiny. */
  function haptic(kind) {
    const a = wa();
    if (!started || !a || !a.HapticFeedback || !at('6.1') || G.Settings.get('vibration') === false) return;
    const h = a.HapticFeedback;
    if (kind === 'hit') {
      const now = performance.now();
      if (now - hitAt < 300) return;
      hitAt = now;
      call(() => h.impactOccurred('light'));
    } else if (kind === 'evolve') call(() => h.impactOccurred('heavy'));
    else if (kind === 'shiny') call(() => h.notificationOccurred('success'));
  }

  // Home screen shortcut.

  // Per-device flags; storage may be blocked (private mode), so every access is guarded.
  const HOME_RUNS = 'ps.tgHomeRuns', HOME_ASKED = 'ps.tgHomeAsked', HOME_PROMPT_RUN = 3;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* Storage is blocked; the prompt may come again. */ } }
  };
  const homeOffered = () => started && at('8.0') && (home === 'missed' || home === 'unknown') && !!wa() && typeof wa().addToHomeScreen === 'function';
  function setHome(status) {
    if (typeof status !== 'string' || status === home) return;
    home = status;
    if (!homeOffered()) $('over-home')?.remove();
    if (G.SettingsUI && G.SettingsUI.isOpen) G.SettingsUI.open();
  }
  function homeCheck() {
    const a = wa();
    if (!at('8.0') || typeof a.checkHomeScreenStatus !== 'function') return;
    call(() => a.onEvent('homeScreenChecked', e => setHome(e && e.status)));
    call(() => a.onEvent('homeScreenAdded', () => { setHome('added'); G.UI.toast(G.L('tg.home.added'), 3500); }));
    call(() => a.checkHomeScreenStatus(setHome));
  }
  function addHome() {
    if (!homeOffered()) return;
    call(() => wa().addToHomeScreen());
  }
  /* The results of a finished run: count it, and after the third one offer the shortcut once. */
  function homePrompt() {
    if (!started) return;
    const runs = (parseInt(store.get(HOME_RUNS), 10) || 0) + 1;
    store.set(HOME_RUNS, String(runs));
    if (runs < HOME_PROMPT_RUN || store.get(HOME_ASKED) || !homeOffered() || $('over-home')) return;
    const btns = document.querySelector('#scr-over .over-btns');
    if (!btns) return;
    store.set(HOME_ASKED, '1');
    const el = document.createElement('div');
    el.id = 'over-home';
    el.className = 'over-home';
    el.innerHTML = '<p></p><div class="row"><button type="button" class="btn small ghost" data-a="later"></button><button type="button" class="btn small gold" data-a="add"></button></div>';
    el.querySelector('p').textContent = G.L('tg.home.ask');
    el.querySelector('[data-a=later]').textContent = G.L('tg.home.later');
    el.querySelector('[data-a=add]').textContent = G.L('tg.home.add');
    el.querySelector('[data-a=later]').onclick = () => el.remove();
    el.querySelector('[data-a=add]').onclick = () => { el.remove(); addHome(); };
    btns.before(el);
  }

  // Share.

  let last = null;
  /* Called by the results screen with the run summary. */
  function over(r) {
    last = r;
    $('btn-share')?.classList.toggle('hidden', !started);
    $('over-home')?.remove();
    homePrompt();
  }
  function share() {
    const a = wa();
    if (!a || !last) return;
    const text = G.L('tg.shareText', G.U.mmss(last.time), last.level, last.kills);
    const url = 'https://t.me/share/url?url=' + encodeURIComponent(SHARE_URL) + '&text=' + encodeURIComponent(text);
    if (at('6.1') && a.openTelegramLink) call(() => a.openTelegramLink(url));
    else call(() => a.openLink(url));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  return {
    init, haptic, over, back, SHARE_URL, shareUrl, addHome,
    /* The Settings button "Add to home screen": only inside Telegram 8.0+ when the shortcut is missing or unknown. */
    get homeOffered() { return homeOffered(); },
    get homeStatus() { return home; },
    lockLandscape() {
      if (active() && at('8.0') && innerWidth > innerHeight && typeof wa().lockOrientation === 'function') {
        const result = call(() => wa().lockOrientation());
        result?.catch?.(() => {});
      }
    },
    /* Telegram's start_param (t.me/<bot>?startapp=<code>), a hint only: anything it grants is checked on the server. */
    get startParam() { const a = wa(), p = a && a.initDataUnsafe && a.initDataUnsafe.start_param; return typeof p === 'string' && /^[\w-]{1,64}$/.test(p) ? p : ''; },
    get closingConfirmation() { return closing; },
    get active() { return started; },
    get haptics() { return started && !!(wa() && wa().HapticFeedback) && at('6.1'); },
    /* Insets in CSS pixels. The HUD is drawn from hudOrigin() (null when there is nothing to clear); touch controls
       on the right and at the bottom keep clear through G.Touch.safeArea. */
    get inset() { return inset; },
    hudOrigin() { return started && (inset.top || inset.left) ? { x: inset.left, y: inset.top } : null; },
    /* Test hook. */
    get backVisible() { return backShown; }
  };
})();
