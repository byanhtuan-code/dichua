/* Presentation and navigation for UI v2. The existing screens own their actions. */
G.UIV2 = (() => {
  const $ = G.UI.$;
  const esc = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  let pickerFrom = null;
  let playDialog;
  let directory;
  let heroPortrait;
  let missionStatus;
  let topbarActions;
  let topbarMore;
  let nativePopover;

  function topbarSheet() {
    if (nativePopover ? topbarActions.matches(':popover-open') : topbarActions?.classList.contains('v2-sheet-open')) return topbarActions;
    return null;
  }

  function closeTopbarSheet(restoreFocus = false) {
    const actions = topbarSheet();
    if (!actions) return;
    if (nativePopover) actions.hidePopover();
    else {
      actions.classList.remove('v2-sheet-open');
      topbarMore.setAttribute('aria-expanded', 'false');
      if (restoreFocus) topbarMore.focus();
    }
  }

  function init() {
    document.documentElement.classList.add('ui-v2');
    // Touch hides key hints; wrap the "·" before each one so it can hide with the hint.
    for (const id of ['lvl-reroll', 'lvl-skip', 'lvl-ban', 'btn-over-menu', 'btn-again']) {
      const text = document.getElementById(id)?.querySelector('kbd')?.previousSibling;
      const at = text?.nodeType === 3 ? text.nodeValue.lastIndexOf('·') : -1;
      if (at < 0) continue;
      const separator = document.createElement('span');
      separator.className = 'v2-key-sep';
      separator.textContent = text.nodeValue.slice(at);
      text.nodeValue = text.nodeValue.slice(0, at);
      text.after(separator);
    }
    playDialog = document.createElement('dialog');
    playDialog.className = 'v2-play-dialog';
    playDialog.setAttribute('aria-labelledby', 'v2-play-title');
    playDialog.addEventListener('click', event => {
      if (event.target === playDialog) {
        const bounds = playDialog.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) playDialog.close();
      }
    });
    document.body.append(playDialog);
    initTopbar();
    mountDirectory();
    mountHubShortcuts();
    mountHeaderChip('scr-gacha', 'v2-gacha-wallet');
    mountHeaderChip('scr-eggs', 'v2-egg-slots');
    for (const id of ['btn-over-menu', 'btn-again', 'lvl-reroll', 'lvl-skip', 'lvl-ban']) {
      const key = $(id).querySelector('kbd');
      const text = key.previousSibling;
      const split = text.textContent.lastIndexOf('?');
      if (split < 0) continue;
      const separator = text.splitText(split);
      const hint = document.createElement('span');
      hint.className = 'v2-key-hint';
      separator.before(hint);
      hint.append(separator, key);
    }

    const preview = document.createElement('div');
    preview.id = 'v2-region-preview';
    preview.innerHTML = '<div class="v2-region-caption"><strong></strong><p></p></div>';
    $('regions-grid').after(preview);

    const partner = document.createElement('button');
    partner.id = 'v2-region-partner';
    partner.type = 'button';
    partner.className = 'btn';
    partner.onclick = () => openPicker('regions');
    $('regions-selected').before(partner);
  }

  function initTopbar() {
    const bar = $('topbar');
    const download = $('desktop-download');
    for (const [kind, key] of [['short', 'desktop.downloadShort'], ['full', 'desktop.download']]) {
      const label = document.createElement('span');
      label.className = 'v2-download-' + kind;
      label.setAttribute('aria-hidden', 'true');
      label.textContent = G.L(key);
      download.append(label);
    }
    const landscape = matchMedia('(orientation: landscape) and (max-height: 520px)');
    const secondary = '#btn-news, #desktop-download, #btn-sound, #btn-full, #btn-contact, #btn-discord, #btn-logout';
    const more = document.createElement('button');
    more.type = 'button';
    more.id = 'v2-topbar-more';
    more.className = 'btn small ghost hidden';
    more.setAttribute('aria-label', G.L('end.tk.other'));
    more.textContent = '...';

    const actions = document.createElement('div');
    actions.id = 'v2-topbar-actions';
    actions.className = 'v2-topbar-actions';
    actions.setAttribute('role', 'group');
    actions.setAttribute('aria-label', G.L('end.tk.other'));
    topbarActions = actions;
    topbarMore = more;
    nativePopover = typeof actions.showPopover === 'function' && typeof actions.hidePopover === 'function'
      && CSS.supports('selector(:popover-open)');
    if (nativePopover) {
      more.setAttribute('popovertarget', actions.id);
      actions.popover = 'auto';
    } else {
      more.setAttribute('aria-controls', actions.id);
      more.setAttribute('aria-expanded', 'false');
      more.addEventListener('click', () => {
        const open = actions.classList.toggle('v2-sheet-open');
        more.setAttribute('aria-expanded', String(open));
      });
      document.addEventListener('pointerdown', event => {
        if (!actions.contains(event.target) && !more.contains(event.target)) closeTopbarSheet();
      });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && topbarSheet()) {
          event.preventDefault();
          event.stopPropagation();
          closeTopbarSheet(true);
        }
      }, true);
    }
    bar.append(more, actions);
    actions.addEventListener('click', event => {
      if (event.target.closest('button, a[href]')) closeTopbarSheet();
    });
    let slots = [];
    function layout() {
      if (landscape.matches) {
        slots = [...bar.querySelectorAll(secondary)].map(node => [node, node.nextSibling]);
        for (const [node] of slots) actions.append(node);
        more.classList.remove('hidden');
      } else {
        closeTopbarSheet();
        for (const [node, next] of slots.reverse()) bar.insertBefore(node, next);
        slots = [];
        more.classList.add('hidden');
      }
    }
    // Contact and Discord are inserted by the other synchronous boot initializers.
    queueMicrotask(layout);
    landscape.addEventListener('change', layout);
    // T126: the menu chat chip (js/ui/chat-ui.js updateWidget) is created inside #scr-menu once chat answers and sat over
    // the account pill. In UI v2 it joins the top bar, so it takes the bar's chip look and place in the flow.
    const adoptChat = () => {
      const chip = $('pt-chat-widget');
      if (chip && chip.parentElement !== bar) bar.prepend(chip);
    };
    const menu = $('scr-menu');
    if (menu) new MutationObserver(adoptChat).observe(menu, { childList: true });
    adoptChat();
  }

  function mountHeaderChip(screen, id) {
    const chip = document.createElement('span');
    chip.id = id;
    chip.className = 'pill v2-header-chip';
    $(screen).querySelector('.row h2').after(chip);
  }

  function paintWallet(tickets) {
    $('v2-gacha-wallet').innerHTML = G.L('ui.408d8bcdd2', G.Icons.html('ticket', 18),
      tickets.t1, G.Icons.html('ticket10', 18), tickets.t10);
  }

  function slotsUsed(state) {
    return (state?.slots || []).filter(Boolean).length + '/' + G.EGGS.slots;
  }

  function paintEggs(state) {
    $('v2-egg-slots').innerHTML = G.Icons.html('ball', 16) + ' ' + slotsUsed(state);
    $('v2-egg-slots').title = G.L('eggs.title');
  }

  function mountDirectory() {
    const menu = $('scr-menu');
    directory = menu.querySelector('.mg-other .mg-grid');
    const order = [
      'dex', 'species-upgrades', 'upgrades',
      'atlas', 'goals', 'notebook',
      'gacha', 'wiki', 'pc',
      'eggs', 'social', 'mega'
    ];
    directory.prepend(...order.map(go => menu.querySelector(`[data-go="${go}"]`)));
  }

  function mountHubShortcuts() {
    const menu = $('scr-menu');
    const logo = menu.querySelector('.logo');
    const version = document.createElement('span');
    version.className = 'v2-hub-version';
    version.textContent = G.displayVersion();
    logo.append(version);

    heroPortrait = document.createElement('span');
    heroPortrait.className = 'v2-hero-portrait';
    heroPortrait.setAttribute('aria-hidden', 'true');
    menu.querySelector('[data-go="play"]').append(heroPortrait);

    const groups = menu.querySelector('.menu-groups');
    const updates = document.createElement('div');
    updates.className = 'v2-hub-updates';
    groups.querySelector('.mg-play').after(updates);
    const utilities = document.createElement('div');
    utilities.className = 'v2-hub-utilities';
    groups.append(utilities);

    function shortcut(row, kind, key, icon, action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.dataset.shortcut = kind;
      button.innerHTML = `<span aria-hidden="true">${icon}</span><b data-i18n="${key}">${esc(G.L(key))}</b>`;
      button.addEventListener('click', action);
      row.append(button);
      return button;
    }

    shortcut(updates, 'news', 'news.button', G.Icons.html('book', 18), () => $('btn-news').click());
    const missions = shortcut(updates, 'missions', 'html.996d6c0434', G.Icons.html('star', 18),
      () => directory.querySelector('[data-go="goals"]').click());
    missionStatus = document.createElement('small');
    missions.append(missionStatus);
    shortcut(utilities, 'settings', 'attr.9751f876e9', G.Icons.html('gear', 17), () => $('btn-settings').click());
    shortcut(utilities, 'discord', 'contact.discord', G.ContactUI.discordIcon('top', 17), () => $('btn-discord').click());
    shortcut(utilities, 'contact', 'contact.title', G.ContactUI.ENVELOPE(17), () => $('btn-contact').click());
  }

  function fitHubTiles() {
    if (!$('scr-menu').getClientRects().length) return;
    const landscape = matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
    for (const tile of directory.querySelectorAll('.menu-item:has(> .v2-tile-status)')) {
      if (!tile.getClientRects().length) continue;
      const label = tile.querySelector(':scope > span:not(.mi-ico)');
      tile.classList.remove('v2-tile-stacked');
      label.style.fontSize = '';
      const text = document.createRange();
      text.selectNodeContents(label);
      const fits = () => text.getBoundingClientRect().width <= label.getBoundingClientRect().width + .1;
      const minimum = landscape ? Math.ceil(11 / label.currentCSSZoom) : 10;
      for (let size = Math.floor(parseFloat(getComputedStyle(label).fontSize)) - 1; !fits() && size >= minimum; size--) {
        label.style.fontSize = `${size}px`;
      }
      if (landscape && !fits()) {
        tile.classList.add('v2-tile-stacked');
        label.style.fontSize = '';
      }
    }
  }

  function paintHub(save, missions, { baseOwned, owned, total }) {
    const count = value => value.toLocaleString(G.I18n.locale());
    const portrait = G.UI.portrait(save.partner, !!save.partnerShiny, 42);
    if (heroPortrait.dataset.source !== portrait) {
      heroPortrait.dataset.source = portrait;
      heroPortrait.innerHTML = portrait;
    }
    missionStatus.textContent = missions ? count(missions) + G.L(missions === 1 ? 'ui.37d115709f' : 'ui.a12b733ff9') : G.L('ui.89ed5412f5');
    const tiles = {
      dex: owned + '/' + total, 'species-upgrades': count(baseOwned),
      upgrades: '<span class="dust-ic"></span> ' + count(save.coins), eggs: slotsUsed(save.eggs),
      gacha: G.Icons.html('ticket', 14) + ' ' + (save.tickets?.t1 || 0) + ' ' +
        G.Icons.html('ticket10', 14) + ' ' + (save.tickets?.t10 || 0),
      atlas: count(G.Atlas.moveCount()), wiki: esc(G.L('uiV2.open')), pc: count(baseOwned),
      goals: count(missions), notebook: esc(G.L('online.frames')),
      social: esc(G.L('uiV2.open')), mega: esc(G.L('uiV2.open'))
    };
    for (const [go, value] of Object.entries(tiles)) {
      const tile = document.querySelector('#scr-menu [data-go="' + go + '"]');
      if (!tile) continue;
      let status = tile.querySelector('.v2-tile-status');
      if (!status) {
        status = document.createElement('small');
        status.className = 'v2-tile-status';
        tile.append(status);
      }
      status.innerHTML = value;
    }
  }

  function prepareDialog(titleKey) {
    playDialog.innerHTML = `<header><h2 id="v2-play-title">${esc(G.L(titleKey))}</h2>
      <button type="button" class="btn ghost v2-play-close" data-close aria-label="${esc(G.L('life.close'))}">×</button></header>`;
    playDialog.querySelector('.v2-play-close').onclick = () => playDialog.close();
  }

  function choosePlay(opener) {
    if (playDialog.open) return;
    prepareDialog('html.06d92aef37');
    const addOption = (source, label, caption, action, primary = false) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'btn v2-play-option' + (primary ? ' v2-primary' : '');
      const icon = source.querySelector('.mi-ico')?.cloneNode(true) || document.createElement('span');
      icon.setAttribute('aria-hidden', 'true');
      option.append(icon);
      option.insertAdjacentHTML('beforeend', `<span><b>${esc(label)}</b><small>${esc(caption)}</small></span><i aria-hidden="true">›</i>`);
      option.onclick = () => { playDialog.close(); action(); };
      playDialog.append(option);
    };
    addOption(opener, G.L('online.mode.classic'), G.L('atlas.choosePartner'), () => openPicker('menu'), true);
    for (const go of ['daily', 'endless', 'random']) {
      const source = document.querySelector(`#scr-menu [data-go="${go}"]`);
      if (!source?.getClientRects().length || source.disabled) continue;
      const label = go === 'random' ? G.L('research.random') : source.querySelector(':scope > span:not(.mi-ico)').textContent;
      addOption(source, label, source.querySelector('small')?.textContent || '', () => source.click());
    }
    playDialog.showModal();
    playDialog.querySelector('.v2-primary').focus();
  }

  function openPicker(from) {
    pickerFrom = from;
    $('scr-dex').classList.add('v2-partner-picker');
    G.MenuUI.dex(true);
    const dex = $('scr-dex');
    (dex.querySelector('#dex-pick, .v2-confirm-partner') || dex.querySelector('[data-back]')).focus();
  }

  function leavePicker(confirmed = false) {
    if (!pickerFrom) return false;
    const from = pickerFrom;
    clearPicker();
    if (confirmed || from === 'regions') {
      G.Flow.play();
      $(from === 'regions' ? 'v2-region-partner' : 'regions-back').focus();
    } else {
      G.MenuUI.open();
      document.querySelector('#scr-menu [data-go="play"]').focus();
    }
    return true;
  }

  function clearPicker() {
    if (!pickerFrom) return;
    pickerFrom = null;
    $('scr-dex').classList.remove('v2-partner-picker');
    G.MenuUI.restoreDexView();
  }

  function currentPartnerButton(box) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn gold v2-confirm-partner';
    button.textContent = G.L('html.b8cb6f8bec');
    button.onclick = () => leavePicker(true);
    box.append(button);
  }

  function layoutPickerDetail(box, action) {
    if (!action) return;
    const body = document.createElement('div');
    body.className = 'v2-picker-detail-body';
    body.append(...[...box.childNodes].filter(node => node !== action));
    box.prepend(body);
  }

  function paintRegion(id) {
    const save = G.DB.save;
    const region = G.Regions.BY[id];
    const partner = G.DEX_BY[save.partner];
    const preview = $('v2-region-preview');
    preview.style.backgroundImage = `url("assets/regions/${region.id}.png")`;
    preview.querySelector('strong').textContent = region.name;
    preview.querySelector('p').textContent = G.L('regions.desc.' + id);
    const button = $('v2-region-partner');
    button.title = G.L('atlas.choosePartner');
    button.setAttribute('aria-label', button.title + ' · ' + partner.name);
    button.innerHTML = G.UI.portrait(partner.dex, !!save.partnerShiny, 42) + `<span>${esc(partner.name)}</span>`;
  }

  return { init, choosePlay, paintHub, fitHubTiles, paintWallet, paintEggs, layoutPickerDetail, leavePicker, clearPicker, confirmPartner: () => leavePicker(true), currentPartnerButton, paintRegion, topbarSheet, closeTopbarSheet,
    get picking() { return pickerFrom !== null; } };
})();
