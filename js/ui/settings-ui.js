/* Settings overlay for desktop and mobile. Returns to the previous screen when closed. Tabs cover sound, graphics, controls, account and about. Settings are stored on this device. */
G.SettingsUI = (() => {
  const $ = G.UI.$;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 1.2 art: the home-screen icon on the shortcut button, drawn like the top bar icons (@2x at 20 px); none when missing.
  const homeIcon = () => G.ItemIcons && G.ITEM_ART && G.ITEM_ART.ui.includes('menu-homescreen')
    ? '<img class="pix ui-ic" src="assets/ui/menu-homescreen@2x.png" width="20" height="20" alt="" draggable="false"> ' : '';
  // One release label for the whole game (js/core/proto-config.js); the old catalog key held a prototype date.
  let tab = 'sound';
  let installPrompt = null, installed = false;
  const inTelegram = () => !!(G.TG?.active || document.body.classList.contains('tg'));
  addEventListener('beforeinstallprompt', e => {
    if (inTelegram() || standalone()) return;
    e.preventDefault(); installPrompt = e;
    if (isOpen()) render();
  });
  addEventListener('appinstalled', () => { installed = true; installPrompt = null; if (isOpen()) render(); });

  function init() {
    // Reduced effects also calm the DOM frames (body.calm).
    const calmClass = () => document.body.classList.toggle('calm', !!(G.Settings.get('calm') || G.Settings.get('reduceMotion')));
    G.Settings.on(calmClass); calmClass();
    // B34: one toast when Auto Lite starts; the row in Graphics appears through render().
    G.Settings.on((k, v) => {
      if (k !== 'autolite') return;
      if (v) G.UI.toast(G.L('set.autoLiteOn'), 4200);
      if (isOpen()) render();
    });
    if (!G.PROTO.accounts) document.querySelector('#set-tabs [data-t=acc]').style.display = 'none';
    document.querySelectorAll('#set-tabs .gen-tab').forEach(b => { b.onclick = () => { tab = b.dataset.t; render(); }; });
    $('set-close').onclick = close;
    $('btn-settings').innerHTML = G.ItemIcons.topHtml('settings', 20, G.Icons.html('gear', 20));
    $('btn-settings').onclick = () => open();
    $('btn-pause-settings').onclick = () => open('sound');
    // Fullscreen availability and the iPhone home-screen instructions.
    if (canFull() || iosTip()) {
      $('btn-full').classList.remove('hidden');
      fullIcon();
      // The icon follows the actual state, including leaving with Esc or the browser's own control.
      for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, fullIcon);
      // A refused request reports through the promise or through one of these events.
      for (const ev of ['fullscreenerror', 'webkitfullscreenerror']) document.addEventListener(ev, fullFail);
      // Telegram reports a failed request as the fullscreenFailed event, not as a rejected promise.
      if (inTelegram()) { callTg('onEvent', 'fullscreenChanged', fullIcon); callTg('onEvent', 'fullscreenFailed', fullFail); }
      $('btn-full').onclick = toggleFull;
    }
  }

  function open(t) {
    if (t) tab = t;
    if (tab === 'acc' && !G.PROTO.accounts && !G.Cloud.available) tab = 'sound';
    const screen = $('scr-settings');
    const fromPause = G.UI_V2_ENABLED === true && G.UI.isOpen('scr-pause');
    if (G.UI_V2_ENABLED === true) {
      screen.classList.toggle('v2-run-settings', fromPause);
      $('scr-pause').inert = fromPause;
    }
    screen.classList.remove('hidden');
    render();
    if (fromPause) $('set-close').focus({ preventScroll: true });
  }
  function close() {
    const screen = $('scr-settings');
    screen.classList.add('hidden');
    if (G.UI_V2_ENABLED === true && screen.classList.contains('v2-run-settings')) {
      screen.classList.remove('v2-run-settings');
      $('scr-pause').inert = false;
      if (G.UI.isOpen('scr-pause')) $('btn-pause-settings').focus({ preventScroll: true });
    }
  }
  const isOpen = () => !$('scr-settings').classList.contains('hidden');

  // Fullscreen controls. Browsers use the page Fullscreen API, the Telegram Mini App 8.0+ has its own fullscreen that
  // hides Telegram's header, and iPhone/iPad Safari has no page fullscreen at all: there the button explains the
  // home-screen app instead.
  const tgApp = () => (window.Telegram && window.Telegram.WebApp) || null;
  const callTg = (fn, ...args) => { const a = tgApp(); try { return a && typeof a[fn] === 'function' ? a[fn](...args) : undefined; } catch (e) { return undefined; } };
  // Bot API 8.0 brought Telegram's own fullscreen; older clients only have expand(), and that is not a failure.
  const tgAt = ver => { const a = tgApp(); try { return !!(a && typeof a.isVersionAtLeast === 'function' && a.isVersionAtLeast(ver)); } catch (e) { return false; } };
  const tgFull = () => { const a = tgApp(); return !!(inTelegram() && tgAt('8.0') && a && typeof a.requestFullscreen === 'function'); };
  function canFull() { return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled || tgFull()); }
  function isFull() {
    const a = tgApp();
    if (inTelegram() && a && a.isFullscreen) return true;
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }
  // Safari on iPhone requires launching from the home screen
  // to use fullscreen mode.
  const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => !!navigator.standalone || (window.matchMedia && matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches);
  function iosTip() { return IOS && !canFull() && !standalone(); }
  // Both the rejected promise and the error event report a refused request; show one message per attempt.
  let failAt = 0;
  function fullFail() {
    const now = Date.now();
    if (now - failAt < 1200) return;
    failAt = now;
    G.UI.toast(G.L('fullscreen.failed'), 4000);
  }
  function fullIcon() {
    const b = $('btn-full'); if (!b) return;
    b.innerHTML = isFull() ? G.ItemIcons.topHtml('fullscreen-exit', 20, G.Icons.html('full', 20))
                           : G.ItemIcons.topHtml('fullscreen', 20, G.Icons.html('full', 20));
  }
  // A phone in fullscreen is played sideways, as on the rotation prompt.
  function lockLandscape() { try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* Rotation stays manual. */ } }
  function toggleFull() {
    const a = tgApp();
    if (inTelegram() && a) {
      // Bot API 8.0 has Telegram's own fullscreen (and exit); older clients get expand() instead, which is a normal
      // result, not a failure, so that path never raises the failure toast.
      if (!tgAt('8.0') || typeof a.requestFullscreen !== 'function') callTg('expand');
      else {
        const fn = a.isFullscreen && typeof a.exitFullscreen === 'function' ? a.exitFullscreen : a.requestFullscreen;
        try { const p = fn.call(a); if (p && p.catch) p.catch(fullFail); } catch (e) { fullFail(); }
      }
    } else if (isFull()) {
      try {
        const p = (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        if (p && p.catch) p.catch(fullFail);
      } catch (e) { fullFail(); }
    } else if (canFull()) {
      const el = document.documentElement;
      const request = el.requestFullscreen || el.webkitRequestFullscreen;
      try {
        const p = request.call(el);
        if (p && p.then) p.then(lockLandscape).catch(fullFail);
      } catch (e) { fullFail(); }
    } else if (iosTip()) {
      // Safari has no page fullscreen: the icon alone cannot help, so the button explains the home-screen app with the
      // long-standing translated key (ui.4f6f40f678); the text is unchanged and the toast stays up long enough to read.
      G.UI.toast(G.L('ui.4f6f40f678'), 9000);
      return;
    }
    setTimeout(() => { if (isOpen()) render(); }, 300);
  }

  // UI components.
  /* T129: 'about.credit' with {0} the author's X profile and {1} the repository. The licence requires both links in every build. */
  const CREDIT_LINKS = Object.freeze({ authorX: 'https://x.com/Mnilax', repo: 'https://github.com/Mnilax/poketide' });
  function creditHtml() {
    const link = url => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" translate="no">${esc(url.replace(/^https:\/\//, ''))}</a>`;
    return esc(G.L('about.credit', '\u0000', '\u0001')).replace('\u0000', link(CREDIT_LINKS.authorX)).replace('\u0001', link(CREDIT_LINKS.repo));
  }
  function section(title, sub) { return `<h3 class="set-h">${esc(title)}</h3>${sub ? `<p class="sub">${sub}</p>` : ''}`; }
  function toggle(key, label, desc) {
    const on = !!G.Settings.get(key);
    return `<div class="set-row"><div class="grow"><b>${esc(label)}</b><small>${esc(desc)}</small></div>
      <button class="btn small switch ${on ? 'gold' : ''}" data-k="${key}">${on ? G.L('ui.873caab4d0') : G.L('ui.816c52fd2b')}</button></div>`;
  }
  function choice(key, opts, cur = G.Settings.get(key)) {
    return `<div class="chips set-chips">${opts.map(([v, l]) => `<button class="chip ${v === cur ? 'on' : ''}" data-k="${key}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;
  }

  /* Auto pick rows (G.PROTO.autoPick): empty when the flag is off, so the tab stays as it was. */
  function autoPickRows() {
    if (!(G.PROTO && G.PROTO.autoPick)) return '';
    const mode = G.Settings.get('autoPickLevel');
    const modes = [['off', G.L('autopick.off')], ['priority', G.L('autopick.priority')], ['random', G.L('autopick.random')]];
    const presets = ['attack', 'balanced', 'bulk', 'moves'].map(p => [p, G.L('autopick.preset.' + p)]);
    return section(G.L('autopick.level'), esc(G.L('autopick.levelDesc'))) + choice('autoPickLevel', modes)
      + (mode === 'priority' ? choice('autoPickPreset', presets) : '')
      + section(G.L('autopick.item'), esc(G.L('autopick.itemDesc')))
      + choice('autoPickItem', [['off', G.L('autopick.off')], ['priority', G.L('autopick.heldFirst')], ['random', G.L('autopick.random')]]);
  }

  function hitFxRow() {
    if (!G.FXStage3) return '';
    let title, note;
    try { title = G.L('set.hitFx'); note = G.L('set.hitFxNote'); } catch (e) { return ''; }
    return section(title, esc(note))
      + choice('hitFx', [['low', G.L('ui.8919b40ef4')], ['normal', G.L('set.hitFxNormal')], ['high', G.L('ui.ef9168c3d7')]], G.FXStage3.level());
  }

  /* T134: the interface switch. The look is built at startup, so a change saves everything and reloads the page. That is
     allowed only in the main menu, with no run and no co-op or duel room, search or match. */
  const SWITCH_WAIT = 6000;   // the longest wait for a cloud save, the same as js/core/updater.js
  let switching = false;
  function inRoom() {
    const coop = G.CoopUIEntry, session = coop?.session;
    return !!(G.Coop?.active || G.Net?.open_ || G.Social?.room || coop?.busy || session?.room || session?.findProgress?.()
      || ['searching', 'room', 'found', 'live'].includes(G.DuelNet?.phase));
  }
  const canSwitchLook = () => G.Game.state === 'ui' && G.UI.isOpen('scr-menu') && !G.DB.guest && !inRoom();
  function lookRow() {
    if (G.UI_V2_CHOICE !== true || G.Game.state !== 'ui') return '';
    const on = G.UI_V2_ENABLED === true;
    return `<div class="set-row"><div class="grow"><b>${esc(G.L('uiV2.choice'))}</b><small>${esc(G.L('uiV2.choiceDesc'))}</small></div>
      <button type="button" class="btn small switch ${on ? 'gold' : ''}" id="set-ui-v2" aria-pressed="${on}"${canSwitchLook() ? '' : ' disabled'}>${on ? G.L('ui.873caab4d0') : G.L('ui.816c52fd2b')}</button></div>`;
  }
  async function switchLook() {
    if (switching) return;
    if (!canSwitchLook()) { render(); return; }
    const next = G.UI_V2_ENABLED !== true;
    // The save goes to this device first: without it, or without the stored choice, a reload would only lose something.
    if ((G.DB.save && !G.DB.commit()) || !G.UIChoice.store(next)) { G.UI.toast(G.L('first.storage'), 5000); return; }
    switching = true;
    // Nothing else may start during the short wait; a click made by the gamepad is a click event too.
    const block = e => { e.preventDefault(); e.stopImmediatePropagation(); };
    const BLOCKED = ['click', 'pointerdown', 'keydown'];
    for (const type of BLOCKED) addEventListener(type, block, true);
    G.UI.toast(G.L('cloud.st.syncing'), SWITCH_WAIT);
    // A refused, failed or slow upload does not stop the switch: the device copy is stored and goes up after the reload.
    try {
      await Promise.race([Promise.allSettled([G.Cloud.flush(), G.DB.flush()]), new Promise(done => setTimeout(done, SWITCH_WAIT))]);
    } catch (e) { /* The device copy stays. */ }
    for (const type of BLOCKED) removeEventListener(type, block, true);
    switching = false;
    // A room or a run that arrived meanwhile wins: keep the current look and do not reload.
    if (!canSwitchLook()) { G.UIChoice.store(!next); if (isOpen()) render(); return; }
    location.reload();
  }

  function groupRunSettings(box) {
    const layout = document.createElement('div');
    layout.className = 'v2-settings-columns';
    let group;
    for (const element of Array.from(box.children)) {
      if (!group || !element.matches('p, .set-chips')) {
        group = document.createElement('div');
        group.className = 'v2-setting-group';
        layout.appendChild(group);
      }
      group.appendChild(element);
    }
    box.appendChild(layout);
  }

  function render() {
    // The account tab exists for Google sign-in when the server offers it.
    const accTab = document.querySelector('#set-tabs [data-t=acc]');
    if (accTab) accTab.style.display = G.PROTO.accounts || G.Cloud.available ? '' : 'none';
    if (tab === 'acc' && !G.PROTO.accounts && !G.Cloud.available) tab = 'sound';
    document.querySelectorAll('#set-tabs .gen-tab').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
    const box = $('set-body');
    const inRun = $('scr-settings').classList.contains('v2-run-settings');
    const previous = inRun && box.contains(document.activeElement) ? document.activeElement : null;
    const previousScroll = box.scrollTop;
    box.scrollTop = 0;
    if (tab === 'sound') {
      box.innerHTML = section(G.L('ui.cc8b737009')) + '<div id="set-sound" class="sound-inline"></div>';
      G.UI.soundControls($('set-sound'));
    } else if (tab === 'gfx') {
      const auto = [G.L('ui.8919b40ef4'), G.L('ui.0c77aeece8'), G.L('ui.ef9168c3d7')][G.Settings.autoLevel];
      const ownOpacity = G.Settings.get('ownAttackOpacity');
      const opacityValue = typeof ownOpacity === 'number' ? ownOpacity : G.Settings.get('attackOpacity');
      // 1.1a: the language list moved to the globe button in the top bar (js/ui/lang-menu.js).
      box.innerHTML = ''
        // 1.3.1: Potato mode first, so a slow device finds it at once.
        + toggle('potato', G.L('set.potato'), G.L('set.potatoDesc'))
        + lookRow()
        + section(G.L('ui.b2e6a42460'), G.L('ui.136760e616') + auto + ').')
        + choice('quality', [['auto', G.L('ui.c614ba7c45')], ['high', G.L('ui.ef9168c3d7')], ['mid', G.L('ui.0c77aeece8')], ['low', G.L('ui.8919b40ef4')]])
        + (G.Settings.autoLite ? `<div class="set-row" id="set-auto-lite"><div class="grow"><b>${esc(G.L('set.autoLiteTitle'))}</b><small>${esc(G.L('set.autoLiteDesc'))}</small></div><button type="button" class="btn small" id="set-auto-lite-return">${esc(G.L('set.autoLiteReturn'))}</button></div>` : '')
        // VFX stage 3: hit effect level Low / Normal / High (fx-moves.js). Its title and note come from the dictionaries
        // (INT sidecar docs/vfx-stage3/glue/hitfx-lang.patch); the row stays hidden until those keys are present.
        + hitFxRow()
        // 1.1a: interface size (windows and HUD) and how the partner's health shows.
        + section(G.L('set.uiScale'), G.L('set.uiScaleNote', G.Settings.autoUiScale()))
        + choice('uiScale', G.Settings.UI_SCALES.map(v => [v, v === 'auto' ? G.L('set.auto') : v + '%']))
        // 1.15a: view zoom, how much of the world the camera shows (the mouse wheel changes it during a run).
        + section(G.L('set.viewZoom'), G.L('set.viewZoomNote'))
        + choice('viewZoom', G.Settings.VIEW_ZOOMS.map(v => [v, v + '%']))
        + section(G.L('set.hpText'))
        + choice('hpText', [['both', G.L('set.hpBoth')], ['bar', G.L('set.hpBar')], ['num', G.L('set.hpNum')]])
        + (G.HP_STYLE_ENABLED === true ? section(G.L('set.hpStyle'), G.Settings.get('potato') ? esc(G.L('set.hpStylePotato')) : '')
          + choice('hpStyle', [['classic', G.L('set.hpStyleClassic')], ['clear', G.L('set.hpStyleClear')]], G.Settings.hpStyle) : '')
        + section(G.L('ui.c6d10bb4c9'))
        // 1.3.1: damage numbers All / Key / None (Key: critical and big hits and damage to you).
        + `<div class="set-row"><div class="grow"><b>${esc(G.L('ui.83ef61ccdd'))}</b><small>${esc(G.L('set.dmgDesc'))}</small></div></div>`
        + choice('dmgNumbers', [['all', G.L('set.dmgAll')], ['key', G.L('set.dmgKey')], ['none', G.L('set.dmgNone')]])
        + (G.Settings.DEF.damageNumberSize ? section(G.L('w49.numberSize'))
          + choice('damageNumberSize', [75, 100, 125, 150].map(v => [v, v + '%'])) : '')
        + toggle('mobHp', G.L('set.mobHp'), G.L('set.mobHpDesc'))
        + toggle('calm', G.L('ui.03a4967334'), G.L('ui.c9d4cc7adc'))
        + `<div class="set-row"><div class="grow"><b>${esc(G.L('settings.screenShake'))}</b><small>${esc(G.L('settings.screenShakeDesc'))}</small></div>`
        + choice('shake', [['off', G.L('cast.off')], ['low', G.L('ui.8919b40ef4')], ['normal', G.L('set.hitFxNormal')]])
        + '</div>'
        + (G.Settings.DEF.damageNumberSize ? toggle('reduceMotion', G.L('w49.reduceMotion'), G.L('w49.reduceMotionDesc')) : '')
        + `<div class="set-row set-opacity"><label class="grow" for="set-attack-opacity"><b>${esc(G.L(G.Settings.DEF.damageNumberSize ? 'w49.ownOpacity' : 'settings.attackOpacity'))}</b><small>${esc(G.L(G.Settings.DEF.damageNumberSize ? 'w49.ownOpacityDesc' : 'settings.attackOpacityDesc'))}</small></label><input id="set-attack-opacity" type="range" min="30" max="100" step="1" value="${opacityValue}"><output for="set-attack-opacity">${opacityValue}%</output></div>`
        + (G.Settings.DEF.damageNumberSize ? section(G.L('w49.allyOpacity'), G.L('w49.allyOpacityDesc'))
          + choice('allyAttackOpacity', [['inherit', G.L('w49.inherit')], [30, '30%'], [65, '65%'], [100, '100%']]) : '')
        + toggle('battery', G.L('settings.battery'), G.L('settings.batteryDesc'))
        + (G.W49Presentation && typeof requestAnimationFrame === 'function' ? section(G.L('w49.fpsLimit'), G.L('w49.fpsLimitDesc'))
          + choice('fpsLimit', [[30, '30'], [60, '60'], [0, G.L('w49.unlimited')]]) : '')
        + toggle('hideAttacks', G.L('settings.hideAttacks'), G.L('settings.hideAttacksDesc'))
        + (G.COOP_CONFIG?.metrics === true ? toggle('coopMetrics', G.L('set.coopMetrics'), G.L('set.coopMetricsDesc')) : '')
        + toggle('fps', G.L('ui.262e679279'), G.L('ui.baea2dbbe5'))
        + toggle('minimap', G.L('life.set.minimap'), G.L('life.set.minimapDesc'))
        + (canFull() ? G.L('ui.ee0a4405c7', isFull() ? G.L('ui.e089c6496b') : G.L('ui.87c84fec83')) : '');
    } else if (tab === 'ctl') {
      const recycle = !!G.DB.save && G.Copies.recycleOn(G.DB.save);
      box.innerHTML = G.L('ui.ab7706e0f3')
        + G.L('ui.6408e43ce3')
        + G.L('ctl.keyE')
        + G.L('life.map.ctl')
        // 1.3.1: dash in place and skipping cinematics (in co-op the host's choice applies to the group).
        + toggle('dashInPlace', G.L('set.dashInPlace'), G.L('set.dashInPlaceDesc'))
        + toggle('skipCinematics', G.L('set.skipCine'), G.L('set.skipCineDesc'))
        + autoPickRows()
        + (G.GamepadUI ? `<div class="set-row"><button class="btn small" id="set-gamepad">${esc(G.L('gamepad.settings.button'))}</button></div>` : '')
        + (G.TG && (G.TG.haptics || G.TG.homeOffered) ? section(G.L('tg.section'))
          + (G.TG.haptics ? toggle('vibration', G.L('tg.vibration'), G.L('tg.vibrationDesc')) : '')
          // 1.15b: the Mini App shortcut on the phone's home screen (Telegram 8.0+, only while it is missing).
          + (G.TG.homeOffered ? `<div class="set-row"><div class="grow"><b>${esc(G.L('tg.home.title'))}</b><small>${esc(G.L('tg.home.desc'))}</small></div>
      <button class="btn small" id="set-tg-home">${homeIcon()}${esc(G.L('tg.home.button'))}</button></div>` : '') : '')
        + (G.DB.save ? section(G.L('copies.section'))
          + `<div class="set-row"><div class="grow"><b>${esc(G.L('copies.recycle'))}</b><small>${esc(G.L('copies.recycleDesc'))}</small></div>
      <button class="btn small switch ${recycle ? 'gold' : ''}" id="set-recycle">${recycle ? G.L('ui.873caab4d0') : G.L('ui.816c52fd2b')}</button></div>` : '');
      const home = $('set-tg-home');
      if (home) home.onclick = () => G.TG.addHome();
      const gp = $('set-gamepad');
      if (gp) gp.onclick = () => G.GamepadUI.open();
      const rb = $('set-recycle');
      if (rb) rb.onclick = () => { G.Copies.setRecycle(G.DB.save, !G.Copies.recycleOn(G.DB.save)); G.DB.commit(); render(); };
    } else if (tab === 'acc') {
      renderAccount(box);
    } else {
      box.innerHTML = G.L('ui.2ab4612f7a', esc(G.GAME_NAME), esc(G.displayVersion()))
        + G.L('ui.a22423052c')
        // 1.3.1 (D-346): the only official site and its channels (js/ui/contact-ui.js).
        + (G.ContactUI ? `<p class="sub official-about">${G.ContactUI.officialHtml('notice')}</p>` : '')
        + section(G.L('ui.fa59a5294e'))
        // T129: the author credit with both links, required by the licence; the addresses are not translated.
        + `<p class="sub official-about credit-author">${creditHtml()}</p>`
        + G.L('ui.18daa16797')
        + G.L('ui.bc141426eb')
        + (G.BugReportUI ? `<button type="button" class="btn small" id="set-bug-report">${esc(G.L('bugReport.open'))}</button>` : '');
    }
    if (!inTelegram() && !installed && !standalone() && installPrompt) {
      box.insertAdjacentHTML('beforeend', `<button class="btn small" id="set-install">${esc(G.L('quick.install'))}</button>`);
    }
    const install = $('set-install');
    if (install) install.onclick = async () => {
      const prompt = installPrompt; installPrompt = null; install.disabled = true;
      try { await prompt.prompt(); await prompt.userChoice; } catch (e) { /* The browser may withdraw the prompt. */ }
      if (isOpen()) render();
    };
    // T129: in the Telegram Mini App the credit links open in Telegram's own browser; elsewhere the link opens a new tab.
    for (const a of box.querySelectorAll('.credit-author a')) a.onclick = e => {
      if (inTelegram() && G.ContactUI) { e.preventDefault(); G.ContactUI.openLink(a.href); }
    };
    const report = $('set-bug-report');
    if (report) report.onclick = () => G.BugReportUI.open(box);
    if (inRun && (tab === 'gfx' || tab === 'ctl')) groupRunSettings(box);
    wire(box);
    const look = $('set-ui-v2');
    if (look) look.onclick = switchLook;
    const lite = $('set-auto-lite-return');
    if (lite) lite.onclick = () => { G.Settings.autoLiteReturn(); render(); };
    const opacity = $('set-attack-opacity');
    if (opacity) opacity.oninput = () => { G.Settings.set(G.Settings.DEF.damageNumberSize ? 'ownAttackOpacity' : 'attackOpacity', +opacity.value); opacity.nextElementSibling.textContent = opacity.value + '%'; };
    if (previous) {
      box.scrollTop = previousScroll;
      const next = previous.id ? $(previous.id) : Array.from(box.querySelectorAll('[data-k]')).find(
        el => el.dataset.k === previous.dataset.k && el.dataset.v === previous.dataset.v);
      next?.focus({ preventScroll: true });
    }
  }

  /* Google account and cloud save: status, sign in or out, delete the cloud save. */
  function renderCloud(box) {
    const C = G.Cloud;
    // T117: 'pending' and 'conflict' had no entry and fell back to the offline text; both reuse existing keys.
    const STATUS = { ok: 'cloud.st.ok', syncing: 'cloud.st.syncing', pending: 'cloud.st.syncing', conflict: 'cloud.err.retry', offline: 'cloud.st.offline', quota: 'cloud.st.quota',
                     'update-required': 'cloud.st.updateRequired',
                     'too-large': 'cloud.st.tooLarge', 'signed-out': 'cloud.st.signedOut', guest: 'cloud.st.guest', local: 'cloud.st.guest' };
    let html = section(G.L(G.PasswordAccount ? 'password.accountTitle' : 'cloud.accountTitle'), esc(G.L(C.signedIn ? 'cloud.accountSignedIn' : 'cloud.accountGuest')))
      + `<p class="sub" id="cloud-status">${esc(G.L(STATUS[C.status] || 'cloud.st.offline'))}</p>`;
    // D-46: the nickname and its one-time change (js/ui/online-ui.js openRename); guests and players without a nick see nothing.
    const me = C.signedIn && G.Server && G.Server.me && G.Server.me.player;
    if (me && me.nick) {
      html += `<p class="sub" translate="no">${esc(G.L('settings.nick.label', me.nick))}</p>`;
      if (me.nickChangedAt === 0) html += `<div class="row wrap" style="gap:8px;margin-bottom:8px"><button class="btn small" id="nick-change">${esc(G.L('settings.nick.change'))}</button></div>`;
      else if (me.nickChangedAt > 0) html += `<p class="sub" id="nick-used">${esc(G.L('settings.nick.used', new Date(me.nickChangedAt).toLocaleDateString(G.I18n && G.I18n.lang || undefined)))}</p>`;
    }
    // 1.15.1: one progress in Telegram and in the browser (js/core/account-link.js); off when the server turns it off.
    if (C.signedIn && G.AccountLink && C.linkEnabled) html += (C.inTelegram() ? `<p class="sub">${esc(G.L('link.noteTelegram'))}</p>` : '')
      + `<div class="row wrap" style="gap:8px;margin-bottom:8px"><button class="btn small gold" id="link-start">${esc(G.L(C.inTelegram() ? 'link.toBrowser' : 'link.toTelegram'))}</button></div>`;
    // 1.2: link the Discord account (js/ui/discord-link-ui.js); filled in once the server answers.
    if (G.DiscordLink && G.DiscordLink.on) html += '<div id="dlink-box"></div>';
    if (C.signedIn) html += `<div class="row wrap" style="gap:8px"><button class="btn small" id="cloud-sync">${esc(G.L('cloud.syncNow'))}</button><button class="btn small" id="cloud-out">${esc(G.L('cloud.signOut'))}</button></div>`
      + section(G.L('cloud.deleteTitle'), esc(G.L('cloud.deleteText'))) + `<button class="btn small danger" id="cloud-del">${esc(G.L('cloud.delete'))}</button><p class="err" id="cloud-msg"></p>`;
    else if (C.canSignIn) html += `<button id="cloud-in" class="gsi-button" type="button">${document.querySelector('#btn-gsi .gsi-icon').outerHTML}<span class="gsi-text">${esc(G.L('cloud.signInGoogle'))}</span></button>`;
    else html += `<p class="sub">${esc(G.L(C.noteKey))}</p>`;
    // Q38 hotfix: copies this browser kept when a save was replaced (js/core/cloud.js backups/restoreAsk).
    // A failed or malformed enumeration renders as no kept copies: nothing restorable is made up and the rest of the tab still draws.
    let kept = [];
    try { const list = C.backups ? C.backups() : []; if (Array.isArray(list)) kept = list; } catch (e) { kept = []; }
    if (kept.length) html += section(G.L('cloud.restoreTitle'), esc(G.L('cloud.restoreText')))
      + kept.map(k => `<div class="row wrap panel set-backup"><span class="sub">${esc(G.L('cloud.bkLine', G.L('cloud.bk.' + k.name.replace('.last', '')), k.owned, k.runs))}`
        + (k.at ? ` <small>${esc(new Date(k.at).toLocaleString(G.I18n && G.I18n.lang || undefined))}</small>` : '')
        + `</span><button class="btn small" data-restore="${esc(k.name)}">${esc(G.L('cloud.restore'))}</button></div>`).join('');
    html += `<p class="sub"><a href="/privacy" target="_blank" rel="noopener">${esc(G.L('cloud.privacy'))}</a></p>`;
    box.innerHTML = html;
    if (G.PasswordAccount) {
      const password = document.createElement('div');password.id = 'w3-11-account-entry';password.className = 'row wrap';box.appendChild(password);
      void G.PasswordAccount.mount(password, render);
    }
    if (C.signedIn && G.OnlineUI) G.OnlineUI.promoField(box);
    if (G.DiscordLink) G.DiscordLink.mount($('dlink-box'));
    const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
    on('cloud-in', () => G.Cloud.signIn());
    on('link-start', () => G.AccountLink.start());
    // The online overlay sits under Settings: close Settings, and come back to the account tab once the answer arrives.
    on('nick-change', () => { if (!G.OnlineUI) return; close(); G.OnlineUI.openRename(() => open('acc')); });
    on('cloud-sync', async () => { await G.Cloud.push(); render(); });
    on('cloud-out', async () => { await G.Cloud.signOut(); render(); G.UI.toast(G.L('cloud.signedOut'), 3500); });
    if (kept.length) box.querySelectorAll('[data-restore]').forEach(b => { b.onclick = async () => { if (await G.Cloud.restoreAsk(b.dataset.restore) && isOpen()) render(); }; });
    on('cloud-del', async () => {
      if (!confirm(G.L('cloud.deleteConfirm1')) || !confirm(G.L('cloud.deleteConfirm2'))) return;
      const r = await G.Cloud.deleteCloudSave();
      if (!r.ok) { $('cloud-msg').textContent = r.error; return; }
      render(); G.UI.toast(G.L('cloud.deleted'), 4000);
    });
  }

  function renderAccount(box) {
    if (!G.PROTO.accounts) { renderCloud(box); return; }
    const st = G.DB.guest ? 'guest' : G.DB.syncState;
    const SYNC = { ok: G.L('ui.fa4a5a98b2'), syncing: G.L('ui.d61b048b31'), pending: G.L('ui.8e6e212d79'),
                   offline: G.L('ui.06496d9d24'), local: G.L('ui.c97c8c0915'), guest: G.L('ui.9f614150b8') };
    if (G.DB.guest) {
      box.innerHTML = section(G.L('ui.f431c800a5'), G.L('ui.dba6718eb1'))
        + G.L('ui.bd378683fa');
      return;
    }
    const nick = G.Social.me ? G.Social.me.name : (G.DB.user || '');
    const kind = G.DB.mode === 'local' ? G.L('ui.91dce6a9ab') : G.DB.nameAccount ? G.L('ui.36189e9874') : G.L('ui.2b681c0a24');
    box.innerHTML = section(G.L('ui.f431c800a5'))
      + G.L('ui.48ea61fce6', esc(nick))
      + G.L('ui.c792df5715', esc(kind))
      + G.L('ui.17af0db314', esc(SYNC[st] || st))
      + G.L('ui.d332450116');
  }

  function wire(box) {
    box.querySelectorAll('.switch[data-k]').forEach(b => { b.onclick = () => { G.Settings.set(b.dataset.k, !G.Settings.get(b.dataset.k)); render(); }; });
    box.querySelectorAll('.chip[data-k]').forEach(b => {
      b.onclick = () => { const v = b.dataset.v; G.Settings.set(b.dataset.k, isNaN(+v) ? v : +v); render(); };
    });
    const full = $('set-full'); if (full) full.onclick = toggleFull;
    box.querySelectorAll('[data-lang]').forEach(b => { b.onclick = () => { if (b.dataset.lang !== G.I18n.lang) G.I18n.set(b.dataset.lang); }; });
    const lo = $('set-login'); if (lo) lo.onclick = () => { close(); leave(); };
    const out = $('set-logout'); if (out) out.onclick = () => { close(); leave(); };
    const del = $('set-delete');
    if (del) del.onclick = async () => {
      const ok = await G.UI.confirmDelete();
      if (!ok) return;
      del.disabled = true;
      const r = await G.DB.deleteAccount(ok.pass);
      if (!r.ok) { $('set-msg').textContent = r.error; del.disabled = false; return; }
      close();
      G.UI.toast(G.L('ui.206c9674b2'));
      G.Audio.music(null);
      G.Flow.toLogin();
    };
  }

  /* Sign out, abandoning any active run. */
  function leave() {
    if (G.DB.guest && !confirm(G.L('ui.a83f3f2749'))) return;
    if (G.Game.state !== 'ui') G.Game.quit && G.Game.quit();
    G.Audio.music(null);
    G.DB.logout().then(() => G.Flow.toLogin());
  }

  return { init, open, close, get isOpen() { return isOpen(); } };
})();
