/* Main menu, collection and upgrades. */
G.MenuUI = (() => {
  const $ = G.UI.$;
  const GEN_NAMES = [G.L('ui.521f20a29b'), G.L('ui.33d550a13a'), G.L('ui.58afa152a4'), G.L('ui.c171380067'), G.L('ui.033a4d9bf8'), G.L('ui.bc0953e18e'), G.L('ui.563d702b7d'), G.L('ui.fc7e0563eb'), G.L('ui.8fde2a650f')];
  let dexFilter = 'all', dexGen = 1, dexSel = null;
  let savedDexView;
  // E marker: at most one handle, and every path that leaves or covers this screen destroys it.
  let hint = null, hintHooks = null;
  function destroyHint() { if (hint) { const h = hint; hint = null; try { h.destroy(); } catch (e) { /* already gone */ } } }
  function mountHint(starterDex) {
    destroyHint();
    const root = G.EvolutionHint, host = $('menu-partner-name');
    if (!root || !host) return;
    const next = root.create(starterDex);
    if (!next) return;                       // species without a supported runtime evolution: no marker at all
    next.element.classList.add('menu-evolution-hint');
    // A small badge inside the name row: drop the component's inline 44px sizing so the menu-only rule in style.css
    // applies (colours, border and the tooltip stay as created; other hosts keep the default size).
    for (const prop of ['minWidth', 'minHeight', 'padding', 'font']) next.element.style[prop] = '';
    hint = next;
    host.appendChild(next.element);
  }
  /* One bounded, once-installed set of owned navigation hooks. The central screen switcher is not ours to edit, so the
     menu wraps it: showing any other screen (including a kept menu behind a panel) or hiding everything destroys the
     marker, and so does pagehide. No per-render observers and no timer polling. */
  function installHintHooks() {
    if (hintHooks) return;
    hintHooks = { show: G.UI.show, hideAll: G.UI.hideAll, hide: G.UI.hide };
    G.UI.show = (id, keepMenu) => {
      if (G.UI_V2_ENABLED === true && id !== 'scr-dex') G.UIV2.clearPicker();
      const out = hintHooks.show(id, keepMenu);
      if (id !== 'scr-menu') destroyHint();
      // A bare show of the menu is a supported return - the caller need not go through MenuUI.open again, so the
      // marker comes back with the partner that is selected right now (mountHint destroys any previous handle first).
      else if (!hint) mountHint(G.DB && G.DB.save ? G.DB.save.partner : 0);
      return out;
    };
    G.UI.hide = (id) => {
      const out = hintHooks.hide ? hintHooks.hide(id) : undefined;
      if (id === 'scr-menu') destroyHint();
      return out;
    };
    G.UI.hideAll = () => { const out = hintHooks.hideAll(); destroyHint(); return out; };
    addEventListener('pagehide', destroyHint);
  }

  /* rc-1.1b sheet 9: painted main-menu icons (assets/ui/menu-*.png, @2x for sharp scaling); the code icon stays as the fallback
     when the file is not listed in G.ITEM_ART or fails to load. */
  const MENU_ART = { play: 'play', dex: 'dex', atlas: 'atlas', pc: 'dex', upgrades: 'upgrades', gacha: 'gacha', eggs: 'eggs', goals: 'missions', settings: 'settings', endless: 'endless', 'species-upgrades': 'species-upgrades', notebook: 'collectibles' };
  // Pixel art shipped with the feature itself (no painted menu-* file exists for these tiles).
  const TILE_IMG = { social: 'assets/ui/menu-social.png', calendar: 'assets/ui/menu-calendar.png', clans: 'assets/ui/menu-clans.png' };
  // Tile art that ships a 64 px @2x twin (the Clans tile): the browser picks it on dense screens, drawn pixelated like every .pix icon.
  const TILE_IMG_2X = { clans: 'assets/ui/menu-clans@2x.png' };
  function menuIcon(art, code, size) {
    const fallback = code ? G.Icons.html(code, size) : '';
    if (!art || !(G.ITEM_ART && G.ITEM_ART.ui.includes('menu-' + art))) return fallback;
    const alt = encodeURIComponent(fallback);
    return `<img class="pix mi-art" src="assets/ui/menu-${art}@2x.png" width="${size}" height="${size}" alt="" draggable="false" data-fallback="${alt}" onerror="this.outerHTML=decodeURIComponent(this.dataset.fallback)">`;
  }

  function init() {
    if (G.UI_V2_ENABLED === true) {
      G.DB.onSync(refreshV2HubCounts);
      G.DB.onCommit(refreshV2HubCounts);
      G.Cloud?.on((status, change) => {
        if (change?.sameIdentity === false && G.UI.isOpen('scr-menu')) {
          G.UI.refreshCoins();
          refreshV2HubCounts();
        }
      });
    }
    document.addEventListener('click',event=>{
      if(G.UI.isOpen('scr-menu') && !event.target.closest('#saved-solo-run') &&
          event.target.closest('button,a,input,select,[role=button]') && G.SoloRun?.blockMenuAction()) {
        event.preventDefault();event.stopImmediatePropagation();
      }
    },true);
    G.SocialFollow?.mountMenu();
    G.MegaCalendarUI?.mountMenu();
    G.DailyCalendarUI?.mountMenu();
    G.MegaMenuUI?.mountMenu();
    G.MegaModeUI?.mountMenu();
    installHintHooks();
    speciesUpgradesEntry();
    for (const go of ['gacha', 'friends', 'rank']) {
      if (!G.PROTO[{gacha:'gacha',friends:'friends',rank:'ranking'}[go]])
        document.querySelector(`[data-go="${go}"]`).style.display = 'none';
    }
    if (!G.PROTO.gacha) document.getElementById('tickets-pill').style.display = 'none';
    // T036: the Endless tile exists only behind the client flag endless145 (default OFF).
    { const t = document.querySelector('#scr-menu [data-go="endless"]'); if (t) t.hidden = !(G.Endless && G.Endless.enabled()); }
    const ICON = { 'species-upgrades': 'up', atlas: 'book', pc: 'cards', eggs: 'ball', play: 'ball', dex: 'book', upgrades: 'up', gacha: 'ball4', goals: 'medal3', friends: 'friends', rank: 'trophy', settings: 'gear', wiki: 'book', board: 'trophy', mail: 'ticket', notebook: 'star', trade: 'cards', friendlist: 'friends', daily: 'clock', calendar: 'ticket', chat: 'bond', clans: 'shield', matchmaking: 'clock', 'coop-soon': 'friends' };
    randomEntry();
    mailButton();
    // Set here rather than as data-i18n in the page, so a page served with an older bundle still starts.
    const dsub = document.querySelector('#scr-menu .mi-discord-sub');
    if (dsub) dsub.textContent = G.L('menu.discordSub');
    // Limited Mega banner: a small gold line under Gacha with the window's countdown, only while the window is live. The
    // end comes from the server clock (G.LimitedWindow), never the device clock; without the clock module or the
    // limited.menuLine key (both from the limited Mega line) the line stays hidden and the menu is unchanged.
    const limitedSub = document.getElementById('menu-gacha-limited');
    const paintLimited = () => {
      if (!limitedSub) return;
      const state = G.LimitedWindow ? G.LimitedWindow.state() : null;
      if (!state || state.phase !== 'live') { limitedSub.hidden = true; return; }
      const left = Math.max(0, Math.ceil((state.end - state.now) / 60000));
      const days = Math.floor(left / 1440);
      const hours = days ? Math.floor((left % 1440) / 60) : Math.max(1, Math.ceil((left % 1440) / 60));
      // Two spans: the full line, and a short one that compact menus show instead (css/style.css), so a narrow Gacha
      // button never cuts the countdown itself. Without limited.menuLineShort the short span repeats the full line.
      let long;
      try { long = G.L('limited.menuLine', days, hours); } catch (e) { limitedSub.hidden = true; return; }
      let short = long;
      try { short = G.L('limited.menuLineShort', days, hours); } catch (e) { /* key not in this build yet */ }
      const part = cls => { let el = limitedSub.querySelector('.' + cls); if (!el) { el = document.createElement('span'); el.className = cls; limitedSub.append(el); } return el; };
      part('ml-long').textContent = long;
      part('ml-short').textContent = short;
      limitedSub.hidden = false;
    };
    // The menu line reads the shared clock (G.LimitedWindow), which is the only refresher of the window: the menu holds
    // it while the menu is on screen (not during a run) and lets go when it hides; the clock redraws the line after
    // every answer and once a minute from its cached state, and asks nothing while the page is hidden.
    const menuShown = () => { const m = document.getElementById('scr-menu'); return !!m && !m.classList.contains('hidden'); };
    const holdLimited = () => {
      const clock = G.LimitedWindow;
      if (clock && typeof clock.hold === 'function') { if (menuShown()) clock.hold('menu'); else clock.release('menu'); }
      paintLimited();
    };
    if (G.LimitedWindow && typeof G.LimitedWindow.onChange === 'function') G.LimitedWindow.onChange(paintLimited);
    holdLimited();
    const menuEl = document.getElementById('scr-menu');
    if (menuEl && typeof MutationObserver === 'function') {
      let wasShown = menuShown();
      new MutationObserver(() => { const now = menuShown(); if (now !== wasShown) holdLimited(); wasShown = now; })
        .observe(menuEl, { attributes: true, attributeFilter: ['class'] });
    }
    addEventListener('resize', () => scheduleFit());
    // The interface size (Settings > Graphics) changes the menu without a resize; the toggle itself ends in the same size.
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(() => scheduleFit());
      document.querySelectorAll('#scr-menu .menu-groups, #scr-menu .menu-left, #credits-line').forEach(e => observer.observe(e));
    }
    G.Server.listen(() => scheduleFit());       // Trades appear for a signed-in player.
    // Labels are measured again once a face (the pixel font, Cyrillic or CJK subset) arrives, since it changes their width.
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => scheduleFit());
    document.querySelectorAll('#scr-menu [data-go]').forEach(b => {
      if (b.dataset.go === 'random') return;     // Wired by randomEntry().
      // The Mega collection's tile wears the universal Mega stone (its own shipped 32 px art) instead of a code icon.
      const icon = b.dataset.go === 'discord' ? G.ContactUI.discordIcon('menu', 26)
        : TILE_IMG[b.dataset.go] ? `<img class="pix mi-art" src="${TILE_IMG[b.dataset.go]}"${TILE_IMG_2X[b.dataset.go] ? ' srcset="' + TILE_IMG_2X[b.dataset.go] + ' 2x"' : ''} width="32" height="32" alt="" draggable="false">`
        : b.dataset.go === 'mega' ? `<img class="pix mi-art" src="assets/mega/stones/universal-32.png" width="32" height="32" alt="" draggable="false">`
          : menuIcon(MENU_ART[b.dataset.go], ICON[b.dataset.go], 26);
      b.insertAdjacentHTML('afterbegin', `<span class="mi-ico">${icon}</span>`);
      if (b.disabled) return;                     // Endless: announced, not playable yet.
      // Matchmaking and co-op: announced, not available yet. The tile takes focus and only says so. Co-op itself
      // appears through G.CoopUIEntry when the server enables it (the one switch), which also hides these tiles (css/style.css).
      // The Duel tile speaks for G.DuelEntry: it shows the account's real Duel state and its click helps with it.
      if (b.classList.contains('mg-unavail')) {
        b.dataset.sfx = 'none';
        b.onclick = () => (b.dataset.go === 'matchmaking' && G.DuelEntry ? G.DuelEntry.tileClick() : G.UI.toast(G.L('menu.notAvailable'), 2500));
        return;
      }
      b.dataset.sfx = b.dataset.go === 'play' ? 'confirm' : 'click';
      b.onclick = () => {
        if (G.Coop.restoreTerminal || G.Coop.restoreCommitting) return;
        const go = b.dataset.go;
        if (go === 'play') {
          if (G.Social.room) G.LobbyUI.open();
          else if (G.UI_V2_ENABLED === true) G.UIV2.choosePlay(b);
          else G.Flow.play();
        }
        else if (go === 'dex') openDex();
        else if (go === 'atlas') G.AtlasUI.open();
        else if (go === 'pc') openPC();
        else if (go === 'upgrades') G.LabUI.open();
        else if (go === 'species-upgrades') { if (G.UpgradesUI) G.UpgradesUI.open(); }
        else if (go === 'eggs') G.EggsUI.open();
        else if (go === 'gacha') G.GachaUI.open();
        else if (go === 'goals') G.GoalsUI.open();
        else if (go === 'discord') G.ContactUI.openDiscord();
        // T018: the player wiki is a static section of the site; it opens in a new tab (Telegram: its own link opener).
        else if (go === 'wiki') G.ContactUI.openLink(new URL('/wiki/', location.href).href);
        // T036: the Endless entry (flag endless145; the tile stays hidden while it is off).
        else if (go === 'endless') { if (G.Endless?.enabled()) G.EndlessUI.open(); }
        else if (go === 'friends') G.FriendsUI.open();
        else if (go === 'social') G.SocialMenu?.open?.();
        else if (go === 'rank') G.RankingUI.open();
        else if (go === 'settings') G.SettingsUI.open();
        // Preview 9 (team): the Mega Evolve tab of the Other group opens the dedicated collection.
        else if (go === 'mega') { G.MegaMenu?.open?.({ from: 'menu', returnFocus: b }); }
      };
    });
    document.querySelectorAll('[data-back]').forEach(b => {
      b.onclick = G.UI_V2_ENABLED === true && b.closest('#scr-dex') ? () => { if (!G.UIV2.leavePicker()) open(); } : open;
    });
    G.Social.on(() => { if (G.UI.isOpen('scr-menu')) socialLine(); });
    $('btn-logout').onclick = () => {
      if (G.Coop.restoreTerminal || G.Coop.restoreCommitting) return;
      const current = G.Flow.cancelLoginResume();
      if (G.DB.guest && !confirm(G.L('ui.a83f3f2749'))) return;
      G.Audio.music(null);
      G.DB.logout().then(() => { if (current()) G.Flow.toLogin(); });
    };
  }

  /* 1.15: per-species Upgrades entry in the Pokémon group, shown only when the Upgrades screen (coder 1) is loaded. Its label
     uses the dedicated menu keys when the catalogs carry them, else the existing "Upgrades" label without a subtitle. */
  function speciesUpgradesEntry() {
    const b = document.querySelector('#scr-menu [data-go="species-upgrades"]');
    if (!b) return;
    const has = !!(G.UpgradesUI && typeof G.UpgradesUI.open === 'function');
    b.hidden = !has;
    if (!has) return;
    const say = (k, alt) => { try { return G.L(k); } catch (e) { return alt === undefined ? '' : G.L(alt); } };
    b.querySelector('.mg-label').textContent = say('menu.speciesUpgrades', 'lab.tabUp');
    b.querySelector('.mg-sub').textContent = say('menu.speciesUpgradesSub');
  }

  /* 1.15: the small Random button next to Play. It picks a random owned Pokémon (any owned species can be the partner, as
     in the Pokédex), stores it as the normal partner choice (plain form, like Research's Random partner) and continues
     exactly like Play, so the region screen still comes first. Daily runs keep their own fixed partner. */
  function randomPick(s, rnd = Math.random) {
    const mine = Object.keys(s.owned || {}).map(Number).filter(d => G.DEX_BY[d]);
    if (!mine.length) return null;
    const others = mine.length > 1 ? mine.filter(d => d !== s.partner) : mine;
    return others[Math.floor(rnd() * others.length)];
  }
  function randomPlay() {
    const s = G.DB.save, dex = s && randomPick(s);
    if (!dex) return;
    s.partner = dex;
    s.partnerShiny = false;
    G.DB.commit();
    G.UI.toast(G.DEX_BY[dex].name + G.L('ui.62088a5d3c'));
    if (G.Social.room) G.LobbyUI.open(); else G.Flow.play();
  }
  function randomEntry() {
    const b = document.querySelector('#scr-menu [data-go="random"]');
    if (!b) return;
    // Dice drawn as an inline pixel SVG (own art); the short label shows only when the catalogs carry menu.random.
    b.querySelector('.mg-dice').innerHTML = '<svg viewBox="0 0 10 10" width="22" height="22" shape-rendering="crispEdges"><rect x="1" y="1" width="8" height="8" fill="#fff" stroke="#1B2A6B" stroke-width="1"/><rect x="3" y="3" width="1" height="1" fill="#1B2A6B"/><rect x="6" y="3" width="1" height="1" fill="#1B2A6B"/><rect x="3" y="6" width="1" height="1" fill="#1B2A6B"/><rect x="6" y="6" width="1" height="1" fill="#1B2A6B"/><rect x="4.5" y="4.5" width="1" height="1" fill="#1B2A6B"/></svg>';
    let label = '';
    try { label = G.L('menu.random'); } catch (e) { /* Icon only until the key exists. */ }
    b.querySelector('.mg-random-label').textContent = label;
    b.dataset.sfx = 'confirm';
    b.onclick = randomPlay;
  }

  /* 1.15: Mail sits in the top bar. The hidden menu entry stays the source of truth (online-ui.js shows it when signed in and
     marks unread gifts, trades and requests on its subtitle); the top-bar button mirrors its visibility, shows a red dot for
     unread mail and opens it through the entry's own handler. */
  function mailButton() {
    const src = document.querySelector('#scr-menu [data-go="mail"]'), btn = $('btn-mail');
    if (!src || !btn) return;
    btn.insertAdjacentHTML('afterbegin', G.ItemIcons.topHtml('mail', 20, G.Icons.html('ticket', 20)));
    const sync = () => {
      btn.classList.toggle('hidden', src.style.display === 'none');
      const sub = src.querySelector('small');
      btn.classList.toggle('unread', !!(sub && sub.classList.contains('gold')));
    };
    btn.onclick = () => { if (src.onclick) src.onclick(); };
    new MutationObserver(sync).observe(src, { attributes: true, attributeFilter: ['style'], subtree: true, childList: true, characterData: true });
    src.querySelectorAll('small').forEach(n => new MutationObserver(sync).observe(n, { attributes: true, attributeFilter: ['class'] }));
    sync();
  }

  // PC routes are scoped to the current menu origin, without changing any save state.
  let pcRouteId = 0;
  function openPC(returnFocus = null) {
    if (!G.PCUI) return;
    const id = ++pcRouteId;
    return G.PCUI.open({ actions: ['atlas', 'upgrades'], returnFocus, onNavigate(action, dex) {
      if (id !== pcRouteId || !['atlas', 'upgrades'].includes(action) || !G.DEX_BY[dex] || !G.DB.save?.owned[dex]) return;
      const onBack = () => {
        if (id === pcRouteId) openPC({ dex, action });
      };
      if (action === 'atlas') G.AtlasUI?.open({ speciesDex: dex, onBack });
      else G.UpgradesUI?.open(dex, { onBack });
    } });
  }

  // Main menu.

  function collectionCounts(save) {
    const baseOwned = Object.keys(save.owned).filter(d => G.DEX_BY[d]).length;
    const owned = G.MegaForms ? G.MegaForms.collectionCount(baseOwned) : baseOwned;
    const total = G.DEX.length + (G.MegaForms ? G.MegaForms.list().filter(f => !f.previewOnly && !(f.formKey === '382/f/0001' || G.MegaForms.isHidden?.(f.formKey))).length : 0);
    return { baseOwned, owned, total };
  }

  function refreshV2HubCounts() {
    const save = G.DB.save;
    if (save && G.UI.isOpen('scr-menu')) {
      G.UIV2.paintHub(save, G.Progress.pendingSaved(save), collectionCounts(save));
      scheduleFit();
    }
  }

  function open() {
    G.SocialFollow?.mountMenu();
    if (G.Coop.restoreTerminal || G.Coop.restoreCommitting) return;
    void G.MegaSignatureFX?.warm();
    G.MegaCalendarUI?.mountMenu();
    G.DailyCalendarUI?.mountMenu();
    G.MegaMenuUI?.mountMenu();
    G.MegaModeUI?.mountMenu();
    G.ChangelogUI?.mountMenu();
    ++pcRouteId;
    destroyHint();
    if (!G.UI.isOpen('scr-menu')) G.Audio.menuMusic(true);
    const s = G.DB.save;
    // 1.15: no region entry in the menu; Play opens the region screen (G.Flow.play -> G.RegionsUI.open).
    G.Regions.ensure(s);
    const mon = G.DEX_BY[s.partner];
    const shiny = !!s.partnerShiny && G.DB.ownsShiny(mon.dex);
    speciesUpgradesEntry();
    G.UI.chrome(true);
    G.UI.show('scr-menu');
    G.SoloRun?.render();
    // Fusion skin look (visual only, null when the event is OFF); G.SCFusionUI repaints it after a later server sync.
    const look = G.SCLook?.lookFor(mon.dex) || null;
    G.UI.sprite($('menu-partner'), look ? look.key : mon.dex, { lively: true, scale: 4, hero: true, shiny: look ? look.shiny : shiny });
    G.SCFusionUI?.menuShown();
    $('menu-partner').style.setProperty('--stage-c', shiny ? '#9ae6ff' : G.U.TYPE_COLOR[mon.types[0]]);
    $('menu-partner').classList.toggle('shiny', shiny);
    $('menu-partner-name').innerHTML = G.UI.portrait(mon.dex, shiny, 40) + mon.name + (shiny ? ' ' + G.Icons.html('shiny', 24) : '');
    $('menu-partner-info').innerHTML = G.UI.typeChips(mon.types) + ' ' + G.UI.stars(mon.rarity);
    if (G.UI_RESTYLE_ENABLED === true) {
      const rarity = document.createElement('span');
      rarity.className = 'hub-rarity';
      rarity.style.borderColor = G.Items.RARITY_COLOR[G.Items.RARITIES[mon.rarity - 1]];
      rarity.textContent = G.Gacha.RARITY_NAME[mon.rarity];
      $('menu-partner-info').append(rarity);
      G.MenuShelf?.hubShown();
    }
    mountHint(mon.dex);
    // Normal and shiny selector directly in the menu for easier mobile access.
    const seg = $('menu-shiny');
    seg.classList.toggle('hidden', !G.DB.ownsShiny(mon.dex));
    seg.lastChild.innerHTML = G.Icons.html('shiny', 12) + G.L('ui.dc32ad93e4');
    seg.querySelectorAll('button').forEach(b => {
      b.classList.toggle('on', (b.dataset.v === '1') === shiny);
      b.onclick = () => {
        if ((b.dataset.v === '1') === shiny) return;
        s.partnerShiny = b.dataset.v === '1';
        G.DB.commit();
        G.Audio.sfx('confirm');
        open();
      };
    });

    const counts = collectionCounts(s);
    const { owned, total } = counts;
    const shinies = Object.keys(s.shiny || {}).length;
    $('menu-dex-count').textContent = `${owned} / ${total}` + (shinies ? G.L('collection.shinies',shinies) : '');

    const st = s.stats;
    $('menu-stats').innerHTML =
      G.L('ui.ca86ccc674', st.runs, G.U.mmss(st.bestTime)) +
      G.L('ui.dec09e3de3', st.bestLevel, st.totalKills.toLocaleString(G.I18n.locale())) +
      (G.DB.guest ? G.L('ui.f713d68cdb') : '');

    socialLine();
    // Unclaimed mission rewards.
    G.Progress.checkAch();
    const pend = G.Progress.pending();
    $('menu-goals-sub').textContent = pend ? pend + (pend === 1 ? G.L('ui.37d115709f') : G.L('ui.a12b733ff9')) : G.L('ui.89ed5412f5');
    $('menu-goals-sub').classList.toggle('gold', pend > 0);
    if (G.UI_V2_ENABLED === true) G.UIV2.paintHub(s, pend, counts);
    // Cloud accounts: online friends, invitations and the one-time nickname prompt.
    if (G.DB.online && !G.Social.started) {
      G.Social.start().then(r => {
        if (r === 'need-nick' && !G.NickUI.skipped && G.UI.isOpen('scr-menu')) G.NickUI.open();
        socialLine();
      });
    }
    G.InvitePop.refresh();
    if (G.OnlineUI) G.OnlineUI.atMenu();
    scheduleFit();
  }

  /* 1.3.1: a tile label that does not fit its half of a group on an upright phone ("Gengar's Cave" in French, Spanish or
     Turkish, the single word "Potenziamenti") steps its font down until it fits, never below 11 px; a label of several
     words that still does not fit then takes a second line. Labels that fit keep the group's size. Runs wherever the menu
     layout is checked. */
  function fitLabels() {
    if (!G.UI.isOpen('scr-menu')) return;
    for (const label of document.querySelectorAll('#scr-menu .menu-group .menu-item > span[data-i18n], #scr-menu .menu-group .menu-item > span.mg-label')) {
      // A label that is not laid out right now (screen in transition) keeps its last fitted size.
      if (!label.clientWidth) continue;
      label.style.fontSize = ''; label.style.whiteSpace = '';
      // Unrounded text width against the unrounded label box: scrollWidth and clientWidth round, and a fraction of a pixel
      // over is enough for an ellipsis.
      const range = document.createRange(); range.selectNodeContents(label);
      const over = () => range.getBoundingClientRect().width > label.getBoundingClientRect().width + 0.05;
      const shrink = () => {
        let size = parseFloat(getComputedStyle(label).fontSize);
        while (over() && size > 11) { size -= 0.5; label.style.fontSize = size + 'px'; }
      };
      shrink();
      if (over() && /\s/.test(label.textContent.trim())) {
        label.style.fontSize = ''; label.style.whiteSpace = 'normal'; shrink();
      }
    }
  }
  const fitMenu = () => {
    if (G.UI_V2_ENABLED === true) return G.UIV2.fitHubTiles();
    if (G.UI_RESTYLE_ENABLED === true) return;
    fitDiscord(); fitLabels();
  };
  // Every trigger (resize, ResizeObserver, server event, fonts, menu open) asks for a fit; triggers in the same frame share one run. The flag is cleared
  // before the fit runs, so a trigger raised by the fit itself schedules the next frame instead of being lost.
  let fitQueued = false;
  const scheduleFit = () => { if (fitQueued) return; fitQueued = true; requestAnimationFrame(() => { fitQueued = false; fitMenu(); }); };

  /* 1.2: Discord takes the free cell of the Other group. When that adds a row the screen cannot hold (a guest, trades hidden,
     at a large interface size), the entry steps aside and the top bar button opens the same invite. On an upright phone the
     top bar has no Discord button, so the menu entry always stays. 1.3.3: a row that ends inside the 8 px bottom margin of the
     menu-fit rule counts as one the screen cannot hold (Gengar's Cave then takes the freed cell). */
  function fitDiscord() {
    const item = document.querySelector('#scr-menu [data-go=discord]'), top = document.getElementById('btn-discord');
    if (!item) return;
    item.style.display = '';
    const right = document.querySelector('#scr-menu .menu-right');
    if (right) right.style.maxHeight = '';
    if (!G.UI.isOpen('scr-menu')) return;
    const other = document.querySelector('#scr-menu .mg-other');
    // Upright menus scroll above the fixed legal footer, including when the top Discord button is absent.
    // Measure the footer after wrapping and convert screen pixels back to the menu's interface scale.
    if (right && innerWidth <= innerHeight && innerHeight > 520) {
      const footer = document.getElementById('credits-line')?.getBoundingClientRect();
      const bottom = Math.min(innerHeight - 8, footer?.height ? footer.top - 8 : innerHeight - 8);
      if (top?.offsetParent && other && other.getBoundingClientRect().bottom > bottom + 0.5) item.style.display = 'none';
      const scale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
      right.style.maxHeight = Math.max(0, (bottom - right.getBoundingClientRect().top) / scale) + 'px';
      right.classList.toggle('mg-scroll', right.scrollHeight > right.clientHeight + 0.5);
      return;
    }
    if (!top || !top.offsetParent) return;
    // 1.44 (U1, Review B fit2): the right column scrolls when Other runs past the screen (1.3.4 below), so the Discord entry
    // keeps its tile and is reached by scrolling, like the other last entries; it steps aside only when no column can scroll.
    if (!right && other && other.getBoundingClientRect().bottom > innerHeight - 8 + 0.5) item.style.display = 'none';
    // 1.3.4: when Other still ends below the screen without Discord (a PC at 1280x720 with Trade and Friends, or more entries),
    // the right column scrolls so its last entries (Gengar's Cave) stay reachable. Measured in content coordinates, so the
    // scroll position and the class itself do not change the answer.
    if (other && right) right.classList.toggle('mg-scroll', other.getBoundingClientRect().bottom + right.scrollTop > innerHeight - 8 + 0.5);
  }

  /* Status below Friends and Play: online users, requests and room. */
  function socialLine() {
    const room = G.Social.room;
    const play = document.querySelector('#scr-menu [data-go=play] small');
    if (play) play.textContent = room ? G.L('ui.3c798f8e71') + room.members.length + '/' + G.Social.MAX_PLAYERS + ')' : G.L('ui.8f382806f2');
    const fr = G.Social.friends;
    const on = fr.filter(f => f.status === 'ok' && f.online).length;
    const req = fr.filter(f => f.status === 'in').length;
    const parts = [];
    if (on) parts.push(on + G.L('ui.48886b8960'));
    if (req) parts.push(req + (req === 1 ? G.L('ui.697122f027') : G.L('ui.5c1d4add0b')));
    $('menu-friends-sub').textContent = parts.length ? parts.join(' · ') : G.L('ui.006b2099a7');
    $('menu-friends-sub').classList.toggle('gold', req > 0);
  }

  // Collection.

  function openDex(partnerOnly = false) {
    if (partnerOnly) {
      savedDexView = { dexFilter, dexGen, dexSel };
      dexSel = G.DB.save.partner;
      dexGen = G.DEX_BY[dexSel].gen;
      dexFilter = 'own';
    }
    G.UI.show('scr-dex', true);
    if (G.UI_V2_ENABLED === true && G.UIV2.picking) {
      $('scr-dex').querySelector('.split').classList.remove('hidden');
      $('dex-gens').classList.remove('hidden');
      $('research-body')?.classList.add('hidden');
      $('mastery-body')?.classList.add('hidden');
    } else {
      if (G.ResearchUI && G.ResearchUI.mount()) return;   // Research tab (1.1).
      if (G.MasteryUI && G.MasteryUI.mount()) return;     // Mastery tab (1.6).
    }
    const s = G.DB.save;
    if (dexSel == null && dexGen !== 'event') { dexSel = s.partner; dexGen = G.DEX_BY[s.partner].gen; }
    const { owned, total } = collectionCounts(s);
    $('dex-total').textContent = `${owned} / ${total}`;

    // Generation tabs show owned counts.
    const tabs = $('dex-gens');
    tabs.innerHTML = '';
    GEN_NAMES.forEach((name, i) => {
      const g = i + 1;
      const total = G.DEX.filter(p => p.gen === g).length;
      const have = G.DEX.filter(p => p.gen === g && s.owned[p.dex]).length;
      const b = document.createElement('button');
      // Region reward: a collected generation is marked on its tab (G.RegionRewards).
      const done = !!(G.RegionRewards && G.RegionRewards.tabDone(g, s));
      b.className = 'gen-tab' + (g === dexGen ? ' on' : '') + (done ? ' done' : '');
      b.innerHTML = `<b>${name}</b><small>${done ? G.Icons.html('star', 10) + ' ' : ''}${have}/${total}</small>`;
      b.onclick = () => { dexGen = g; if (dexFilter === 'mega') dexFilter = 'all'; if (dexSel == null) dexSel = G.DEX.find(p => p.gen === g)?.dex; openDex(); };
      tabs.appendChild(b);
    });
    if (G.EventDex) {
      const b = document.createElement('button');
      b.className = 'gen-tab' + (dexGen === 'event' ? ' on' : '');
      b.dataset.eventDex = '1';
      b.innerHTML = `<b>${G.L('w3.eventDex.tab')}</b><small>${G.EventDex.forms.filter(f => G.EventDex.owned(s, f.dex)).length}/${G.EventDex.forms.length}</small>`;
      b.onclick = () => { dexGen = 'event'; dexSel = G.EventDex.forms.find(f => G.EventDex.owned(s, f.dex))?.dex ?? null; openDex(); };
      tabs.appendChild(b);
      if (dexGen === 'event') tabs.scrollLeft = tabs.scrollWidth;
    }
    let note = $('dex-region-note');
    if (!note) { note = document.createElement('p'); note.id = 'dex-region-note'; note.className = 'sub'; tabs.insertAdjacentElement('afterend', note); }
    note.innerHTML = dexGen === 'event' ? G.L('w3.eventDex.note') : G.RegionRewards ? G.RegionRewards.dexNote(dexGen, s) : '';
    note.style.display = note.innerHTML ? '' : 'none';
    note.title = note.textContent;      // B29: the short-height layout clamps this row, so the full sentence stays readable.

    const F = [['all', G.L('ui.a4114a83f4')], ['own', G.L('ui.d8c2cd0bd5')], ['miss', G.L('ui.b722ef35ee')], ['shiny', G.L('ui.aecacdb73e')], ['trade', G.L('trade.filter')], ['mega', G.L('dex.megaForms')],
               ['5', 5], ['4', 4], ['3', 3], ['2', 2], ['1', 1]];
    const fb = $('dex-filters');
    fb.innerHTML = '';
    for (const [k, label] of F) {
      const c = document.createElement('button');
      c.className = 'chip' + (k === dexFilter ? ' on' : '');
      c.innerHTML = k === 'shiny' ? G.Icons.html('shiny', 12) + G.L('ui.dc32ad93e4')
                  : typeof label === 'number' ? G.Icons.rarity(label, 12) + ' ' + G.Gacha.RARITY_NAME[label] : label;
      c.onclick = () => { dexFilter = k; openDex(); };
      fb.appendChild(c);
    }
    if (dexFilter === 'mega') { const rows = megaRows(); if (!rows.some(r => r.dex === dexSel)) dexSel = (rows.find(r => r.owned) || rows[0] || {}).dex ?? dexSel; }
    renderGrid();
    if (dexGen === 'event' && !G.EventDex.owned(s, dexSel)) $('dex-detail').innerHTML = G.L('ui.9c572f4cfc');
    else showDetail(dexSel);
    if (G.ResearchedBadge) {
      let legend = $('w3-10-legend');
      if (!legend) { legend = document.createElement('p'); legend.id = 'w3-10-legend'; legend.className = 'sub w3-10-legend'; $('dex-grid').before(legend); }
      legend.replaceChildren(G.ResearchedBadge.create(true, false), document.createTextNode(' ' + G.L('w3.researched.legend')));
      legend.title = G.L('w3.researched.legend');   // B29: same clamp as the region row on short screens.
    }
  }

  // Mega Forms filter. The list is the Mega data projection (G.PLAYER_MEGAS via G.MegaForms), so a second Mega pack
  // extends it without touching this screen. Ownership and shiny come from the same projection as the Mega Evolutions
  // window: a locked form is a silhouette, an owned form paints its form sprite, and shiny only when a receipt says so.
  function megaRows() {
    const list = G.MegaForms && typeof G.MegaForms.list === 'function' ? G.MegaForms.list() : [];
    // The catalog already merges native PLAYER_MEGAS with Mega pack 2 presentation forms; filtering by the native list
    // here would hide every pack-2 row from the filter.
    return (Array.isArray(list) ? list : []).filter(row => !(row.formKey === '382/f/0001' || G.MegaForms?.isHidden?.(row.formKey) === true)).map(row => ({ ...row, kind: row.kind || 'mega' }));
  }
  function renderMegaGrid(grid) {
    for (const row of megaRows()) {
      const p = G.DEX_BY[row.dex]; if (!p) continue;
      const known = row.known === true, own = row.owned === true, shiny = own && row.shiny === true;
      const soon = row.previewOnly === true;
      const cell = document.createElement('div');
      cell.className = 'cell' + (own ? '' : ' locked');
      cell.dataset.mega = row.formKey;
      if (soon) cell.dataset.preview = '1';
      cell.insertAdjacentHTML('beforeend', `<span class="no">${String(row.dex).padStart(3, '0')}</span>`);
      if (shiny) cell.insertAdjacentHTML('beforeend', `<span class="badge-r" title="${G.L('collection.ownShiny')}">${G.Icons.html('shiny', 12)}</span>`);
      // A pack-two form without accepted art uses its declared sprite key (the base species); a soon form stays a shadow.
      const sprite = G.MEGA_PACK2?.byDex?.[row.dex]?.spriteKey || row.formKey;
      cell.appendChild(G.UI.spriteCanvas(sprite, 92, 80, { scale: 2, silhouette: !own || soon, shadow: own && !soon, shiny: shiny && !soon }));
      cell.insertAdjacentHTML('beforeend', `${soon ? `<span class="dex-soon">${G.L('dex.megaSoon')}</span>` : ''}<b>${known ? G.L('mega.' + row.kind, p.name) : '???'}</b>`);
      cell.tabIndex = soon ? -1 : 0;
      cell.setAttribute('role', 'button');
      cell.onkeydown = event => {
        if (event.code === 'Enter' || event.code === 'Space') { event.preventDefault(); cell.onclick?.(); }
      };
      if (!soon) cell.onclick = () => {
        dexSel = row.dex;
        grid.querySelectorAll('.cell').forEach(c => c.classList.remove('on'));
        cell.classList.add('on');
        showDetail(row.dex);
      };
      grid.appendChild(cell);
    }
    if (!grid.children.length) grid.innerHTML = G.L('ui.9c572f4cfc');
  }

  function renderGrid() {
    const s = G.DB.save;
    const grid = $('dex-grid');
    grid.innerHTML = '';
    if (dexFilter === 'mega') { renderMegaGrid(grid); return; }
    for (const p of G.DEX) {
      const event = dexGen === 'event';
      if (event ? !G.EventDex.has(p.dex) : p.gen !== dexGen) continue;
      const sh = !!(s.shiny && s.shiny[p.dex]), own = event ? sh : !!s.owned[p.dex];
      if (event && !own) continue;
      const seen = !event && !own && !!s.seen?.[p.dex];
      const known = event ? sh : own || G.Research.done(s, p.dex);   // Event forms remain hidden until owned.
      if (dexFilter === 'own' && !own) continue;
      if (dexFilter === 'miss' && own) continue;
      if (dexFilter === 'shiny' && !sh) continue;
      // 1.3: species with a spare copy (n >= 2), normal or shiny, and not legendary.
      if (dexFilter === 'trade' && (p.leg || !(G.TradeUI.copies(s, p.dex, false) >= 2 || G.TradeUI.copies(s, p.dex, true) >= 2))) continue;
      if (/^\d$/.test(dexFilter) && p.rarity !== +dexFilter) continue;

      const cell = document.createElement('div');
      cell.className = 'cell' + (own ? '' : ' locked') + (p.dex === dexSel ? ' on' : '');
      cell.insertAdjacentHTML('beforeend', `<span class="no">${String(p.dex).padStart(3, '0')}</span>`);
      const researchedBadge = G.ResearchedBadge && G.ResearchedBadge.create(known, own);
      if (researchedBadge) cell.appendChild(researchedBadge);
      if (p.dex === s.partner) cell.insertAdjacentHTML('beforeend', `<span class="badge-r" title="${G.L('account.partner')}">${G.Icons.html('crown', 14)}</span>`);
      else if (sh) cell.insertAdjacentHTML('beforeend', `<span class="badge-r" title="${G.L('collection.ownShiny')}">${G.Icons.html('shiny', 12)}</span>`);
      const copies = G.Copies.of(s, p.dex, event);
      if (copies >= 2) cell.insertAdjacentHTML('beforeend', `<span class="badge-copies">${G.L('copies.badge', copies)}</span>`);
      const useShiny = event ? sh : sh && p.dex === s.partner && s.partnerShiny;
      cell.appendChild(G.UI.spriteCanvas(p.dex, 92, 80, { scale: 2, silhouette: !known, shadow: known, shiny: useShiny }));
      cell.insertAdjacentHTML('beforeend', `<b>${known ? p.name : '???'}</b>${G.UI.stars(p.rarity, 9)}`);
      if (seen) cell.insertAdjacentHTML('beforeend', `<small class="cx6-seen" title="${G.L('dex.evolutionSeen')}">${G.L('dex.evolutionSeenBadge')}</small>`);
      if (own) cell.insertAdjacentHTML('beforeend', G.MasteryUI.tileBadges(p.dex));   // 1.6 stars and ribbon.
      cell.onclick = () => {
        dexSel = p.dex;
        grid.querySelectorAll('.cell').forEach(c => c.classList.remove('on'));
        cell.classList.add('on');
        showDetail(p.dex);
      };
      grid.appendChild(cell);
    }
    if (!grid.children.length) grid.innerHTML = G.L('ui.9c572f4cfc');
  }

  // Variant currently displayed in the details panel.
  let viewShiny = false;

  function showDetail(dex) {
    const host = $('dex-detail');
    if (dexFilter === 'mega') {
      const row = megaRows().find(row => row.dex === dex);
      if (G.MegaDexUI?.render(host, row)) return;
    }
    delete host.dataset.mega;
    const s = G.DB.save;
    const p = G.DEX_BY[dex];
    const event = dexGen === 'event';
    const own = event ? G.EventDex.owned(s, dex) : !!s.owned[dex], known = own || (!event && G.Research.done(s, dex));
    const seen = !event && !own && !!s.seen?.[dex];
    const hasSh = G.DB.ownsShiny(dex);
    const isPartner = dex === s.partner;
    if (event) viewShiny = hasSh;
    else if (!hasSh) viewShiny = false;
    else if (isPartner && dex !== showDetail.last) viewShiny = !!s.partnerShiny;
    showDetail.last = dex;

    const max = { hp: 183, atk: 1.55, spd: 137 };
    const bar = (label, v, m, txt) =>
      `<div class="stat"><span>${label}</span><div class="bar"><i style="width:${Math.min(100, v / m * 100)}%"></i></div><span>${txt}</span></div>`;
    const usingThis = isPartner && (!hasSh || !!s.partnerShiny === viewShiny);

    const box = $('dex-detail');
    box.innerHTML = G.L('ui.a0883822b0', hasSh ? G.L('ui.b7a563a9c5', viewShiny ? '' : 'on', viewShiny ? 'on' : '', G.Icons.html('shiny', 12)) : '', String(p.dex).padStart(3, '0'), GEN_NAMES[p.gen - 1], known ? p.name : '???', G.Gacha.RARITY_COLOR[p.rarity], G.UI.stars(p.rarity, 24), G.Gacha.RARITY_NAME[p.rarity], own ? G.UI.typeChips(p.types) : '', own ? G.L('ui.538a3c393e', bar(G.L('ui.518130c35c'), p.hp, max.hp, p.hp), bar(G.L('ui.11170ecb4e'), p.atk, max.atk, '×' + p.atk.toFixed(2)), bar(G.L('ui.c9a5638a13'), p.spd, max.spd, p.spd), G.Moves.BY_ID[G.startMoveOf(dex)].name, G.Moves.poolFor(p).map(id => `<span title="${G.Moves.BY_ID[id].name}">${G.Icons.html('move:' + id, 16)}</span>`).join(''), usingThis
          ? G.L('ui.23cec82152')
          : G.L('ui.0039415afd', viewShiny ? G.L('ui.a9cb0944f1') : '')) : G.L('ui.cccb1e29fd', GEN_NAMES[p.gen - 1]));
    if (seen) box.insertAdjacentHTML('beforeend', `<p class="note cx6-seen">${G.L('dex.evolutionSeen')}</p>`);
    G.EvolutionInfo?.mount(box,dex,s);
    if (own) box.insertAdjacentHTML('beforeend', `<p class="sub dex-copies">${G.L('copies.count', G.Copies.of(s, dex, viewShiny))}</p>`);
    if (own) G.MasteryUI.detail(box, dex, viewShiny, () => { renderGrid(); showDetail(dex); },   // 1.6 stars and mastery.
      () => { viewShiny = false; showDetail(dex); });
    $('dex-big').style.setProperty('--stage-c', !own ? '#5b83d6' : viewShiny ? '#9ae6ff' : G.U.TYPE_COLOR[p.types[0]]);
    $('dex-big').classList.toggle('shiny', own && viewShiny);
    G.UI.sprite($('dex-big'), dex, { lively: known, spin: own, silhouette: !known, scale: 3, hero: true, shiny: own && viewShiny });
    box.querySelectorAll('.seg button').forEach(b => {
      if (event) { b.disabled = true; return; }
      b.onclick = () => { viewShiny = b.dataset.v === '1'; showDetail(dex); };
    });
    const pick = $('dex-pick');
    if (G.UI_V2_ENABLED === true && G.UIV2.picking) {
      if (usingThis) G.UIV2.currentPartnerButton(box);
      G.UIV2.layoutPickerDetail(box, pick || box.querySelector('.v2-confirm-partner'));
    }
    if (pick) pick.onclick = () => {
      s.partner = dex;
      s.partnerShiny = hasSh && viewShiny;
      G.DB.commit();
      G.UI.toast(p.name + (s.partnerShiny ? ' shiny' : '') + G.L('ui.62088a5d3c'));
      if (G.UI_V2_ENABLED === true && G.UIV2.confirmPartner()) return;
      renderGrid(); showDetail(dex);
    };
  }

  // Upgrades.

  let upgDex = null;

  function openUpgrades() {
    G.UI.show('scr-upgrades', true);
    const s = G.DB.save;
    if (!upgDex || !s.owned[upgDex]) upgDex = s.partner;
    // Owned selector: companion first, followed by upgraded species.
    const sel = $('upg-mon');
    const lv = d => Object.values(s.pupg[d] || {}).reduce((a, b) => a + b, 0);
    const mons = Object.keys(s.owned).map(Number).filter(d => G.DEX_BY[d])
      .sort((a, b) => (b === s.partner) - (a === s.partner) || lv(b) - lv(a) || a - b);
    sel.innerHTML = mons.map(d => `<option value="${d}">${G.DEX_BY[d].name}${d === s.partner ? G.L('ui.94f15f6cb6') : ''}${lv(d) ? ' · ' + lv(d) + G.L('ui.e85f4ce5a4') : ''}</option>`).join('');
    sel.value = upgDex;
    sel.onchange = () => { upgDex = +sel.value; G.Audio.sfx('select'); renderUpgrades(); };
    renderUpgrades();
  }

  function renderUpgrades() {
    const s = G.DB.save;
    const levels = G.DB.upgradesOf(upgDex);
    const mon = G.DEX_BY[upgDex];
    const shiny = upgDex === s.partner && !!s.partnerShiny && G.DB.ownsShiny(upgDex);
    G.UI.sprite($('upg-stage'), upgDex, { lively: true, scale: 2, hero: true, shiny });
    $('upg-stage').style.setProperty('--stage-c', shiny ? '#9ae6ff' : G.U.TYPE_COLOR[mon.types[0]]);
    const box = $('upg-list');
    box.innerHTML = '';
    for (const u of G.Upgrades.LIST) {
      const lvl = levels[u.id] || 0;
      const maxed = lvl >= u.max;
      const cost = maxed ? 0 : G.Upgrades.cost(u.id, lvl);
      const el = document.createElement('div');
      el.className = 'panel upg-item';
      el.innerHTML = `
        <div class="ic">${G.Icons.html(u.icon, 32)}</div>
        <div>
          <b>${u.name}</b> <span style="color:var(--muted);font-size:13px">${u.unit}</span>
          <div class="pips">${Array.from({ length: u.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div>
        </div>
        <div class="upg-btns">
          ${u.id === 'ban' && lvl > 0 ? G.L('ui.7bf847db8f', banList().length, lvl) : ''}
          <button class="btn small ${maxed ? '' : 'gold'}" data-buy data-sfx="none" ${maxed || s.coins < cost ? 'disabled' : ''}>
          ${maxed ? G.L('ui.49dda6df78') : `<span class="coin"></span> ${cost}`}</button></div>`;
      if (u.id === 'ban' && lvl > 0) el.querySelector('[data-ban]').onclick = () => { banOpen = !banOpen; renderUpgrades(); };
      el.querySelector('[data-buy]').onclick = () => {
        // Read state again on click because progress may have changed since rendering.
        const sv = G.DB.save, lv = G.DB.upgradesOf(upgDex), now = lv[u.id] || 0;
        if (now >= u.max) { renderUpgrades(); return; }
        const price = G.Upgrades.cost(u.id, now);
        if (sv.coins < price) { renderUpgrades(); return; }
        sv.coins -= price;
        lv[u.id] = now + 1;
        G.DB.commit(true);
        G.Audio.sfx('buy');
        G.UI.refreshCoins();
        G.UI.toast(G.L('text.29fdb83a56', mon.name, u.name, now + 1));
        renderUpgrades();
      };
      box.appendChild(el);
      if (u.id === 'ban' && lvl > 0 && banOpen) box.appendChild(banPicker(lvl));
    }
    if (!G.PROTO) box.appendChild(bindPanel());
  }

  // Bindings: one fixed slot per move.
  // save.pbind[dex] stores four move bindings, with null for empty slots.
  function bindPanel() {
    const s = G.DB.save;
    s.pbind = s.pbind || {};
    const list = s.pbind[upgDex] || [null, null, null, null];
    const mon = G.DEX_BY[upgDex];
    const ids = G.Moves.poolFor(mon).concat([G.startMoveOf(upgDex)]).filter((v, i, a) => a.indexOf(v) === i)
      .sort((a, b) => G.Moves.BY_ID[a].name.localeCompare(G.Moves.BY_ID[b].name, 'es'));
    const el = document.createElement('div');
    el.className = 'panel bind-panel';
    el.innerHTML = G.L('ui.bf6ddf9c5a', [0, 1, 2, 3].map(i => G.L('ui.d73946ce05', i + 1, i, ids.map(id =>
          `<option value="${id}" ${list[i] === id ? 'selected' : ''}>${G.Moves.BY_ID[id].name}</option>`).join(''))).join(''));
    el.querySelectorAll('select[data-slot]').forEach(sel => {
      sel.onchange = () => {
        const l = (s.pbind[upgDex] || [null, null, null, null]).slice(0, 4);
        while (l.length < 4) l.push(null);
        const i = +sel.dataset.slot, id = sel.value || null;
        // Each move can occupy only one slot.
        for (let j = 0; j < 4; j++) if (id && l[j] === id) l[j] = null;
        l[i] = id;
        s.pbind[upgDex] = l;
        G.DB.commit();
        G.Audio.sfx('select');
        renderUpgrades();
      };
    });
    return el;
  }

  // Banned moves.
  // Per-species move ban list in save.pban[dex]; N upgrade levels allow N banned moves.
  let banOpen = false;
  function banList() {
    const s = G.DB.save;
    s.pban = s.pban || {};
    return s.pban[upgDex] || (s.pban[upgDex] = []);
  }
  function banPicker(max) {
    const mon = G.DEX_BY[upgDex];
    const start = G.startMoveOf(upgDex);
    const ids = G.Moves.poolFor(mon).filter(id => id !== start)
      .sort((a, b) => G.Moves.BY_ID[a].name.localeCompare(G.Moves.BY_ID[b].name, 'es'));
    const list = banList();
    const el = document.createElement('div');
    el.className = 'panel ban-picker';
    el.innerHTML = G.L('ui.7ae7e77a90', list.length, max, ids.map(id => { const d = G.Moves.BY_ID[id]; const on = list.includes(id);
        return `<button class="chip ${on ? 'on ban' : ''}" data-id="${id}">${G.Icons.html('move:' + id, 16)} ${d.name}${on ? ' ' + G.Icons.html('ban', 14) : ''}</button>`; }).join(''));
    el.querySelectorAll('[data-id]').forEach(b => {
      b.onclick = () => {
        const l = banList(), id = b.dataset.id, i = l.indexOf(id);
        if (i >= 0) l.splice(i, 1);
        else if (l.length >= max) { G.UI.toast(G.L('ui.f8880f36b5') + max + G.L('ui.8d7e9b432d')); return; }
        else l.push(id);
        G.DB.commit();
        G.Audio.sfx('select');
        renderUpgrades();
      };
    });
    return el;
  }

  function restoreDexView() {
    if (!savedDexView) return;
    ({ dexFilter, dexGen, dexSel } = savedDexView);
    savedDexView = null;
  }

  return { init, open, GEN_NAMES, dex: openDex, randomPick, restoreDexView };
})();
