/* Controller navigation for DOM screens, controller help and local remapping.
 * Focus is found generically in the topmost visible screen, so menus need no per-screen controller code.
 * Confirm clicks the focused element, Back clicks the screen's own back/close button or falls through to the
 * Esc behavior of the game loop. Account sign-in fields and browser/system dialogs cannot be completed here. */
G.GamepadUI = (() => {
  const GP = G.Gamepad;
  // Interface text comes only from the language catalogs (gamepad.* keys).
  const t = (key, ...args) => G.L(key, ...args);
  const actionName = a => /^toggle[1-4]$/.test(a) ? t('gamepad.action.toggle', a.slice(-1)) : t('gamepad.action.' + a);

  const FOCUSABLE = 'button, a[href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"]), [role=button], [role=tab], [onclick], .card, .menu-item, .tab, .gen-tab';
  const BACK = '[id$="-back"], [id$="-close"], #btn-over-menu, [data-close]';
  const OVERLAYS = ['scr-pause', 'scr-map'];
  let cur = null, styled = false, helpEl = null, remap = null;
  // Confirm arming (contract v1.1). Dash and Confirm share a button, so a screen that opens during a run
  // (level-up, item, bond, pick, pause) is guarded: the first Confirm only shows the focus, and a pick needs the
  // screen open for ARM_MS and a pause of ARM_MS since the previous press of that button. Repeated dash presses
  // therefore never pick a card unseen. Menus outside runs are not guarded.
  // The guard is armed for every run screen, not only after a gameplay frame: on the switch from gameplay, when a
  // different screen comes on top during a run, and again after each pick (chained level-up, item and bond screens
  // can open in the same frame as the previous pick, audit AUDIT-115-CODER4-92720ab2).
  const ARM_MS = 300;
  let prevCtx = 'ui', prevRoot = null, guard = null;
  const inRun = () => !!(G.Game && G.Game.state && G.Game.state !== 'ui');
  const arm = r => { guard = { root: r, since: performance.now(), shown: false }; };
  function guardFor(ctx, r) {
    const menu = ctx === 'ui' || ctx === 'overlay';
    const fromRun = prevCtx === 'game' || prevCtx === 'spectate';
    if (menu && (fromRun || (inRun() && r && r !== prevRoot))) arm(r);
    else if (!menu) guard = null;
    prevCtx = ctx; prevRoot = r;
  }

  // Context.

  function visible(el) {
    if (!el || el.classList.contains('hidden') || el.closest('.hidden')) return false;
    if (el.closest('[inert]')) return false;   // Covered content (e.g. PC under the Atlas species card) takes no input.
    if (!el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.pointerEvents !== 'none';
  }
  /* Topmost visible screen or dialog, or null during plain gameplay. */
  function root() {
    if (G.UI_V2_ENABLED === true) {
      // Native top-layer UI sits above every ordinary screen, independently of z-index.
      const modal = document.querySelector('.v2-play-dialog:modal');
      if (modal) return modal;
      const actions = G.UIV2?.topbarSheet();
      if (actions) return actions;
    }
    if (helpEl && !helpEl.classList.contains('hidden')) return helpEl;
    const list = [...document.querySelectorAll('.scr, [role=dialog], #tap-start, #invite-pop, #pull-fx')].filter(visible);
    if (!list.length) return null;
    const z = el => { const v = parseInt(getComputedStyle(el).zIndex, 10); return Number.isFinite(v) ? v : 0; };
    let best = list[0];
    for (const el of list) if (z(el) >= z(best)) best = el;   // Later in the document wins ties.
    return best;
  }
  function context() {
    if (GP.capturing) return 'ui';
    const r = root(), Game = G.Game, st = Game && Game.state;
    const ctx = r ? (OVERLAYS.includes(r.id) ? 'overlay' : 'ui') : st && st !== 'playing' ? 'ui'
      : G.Spectator && typeof G.Spectator.active === 'function' && G.Spectator.active() ? 'spectate' : 'game';
    guardFor(ctx, r);
    return ctx;
  }

  // Focus.

  function focusables(r) {
    const areas = [r];
    const top = document.getElementById('topbar');
    // The top bar belongs to full screens such as the main menu, not to dimmed dialogs drawn over it.
    if (r !== helpEl && r.classList.contains('scr') && !r.classList.contains('dim') && top && visible(top)) areas.push(top);
    const out = [];
    for (const a of areas) {
      for (const el of a.querySelectorAll(FOCUSABLE)) if (!el.disabled && el.getAttribute('aria-disabled') !== 'true' && visible(el)) out.push(el);
      // Clickable elements styled as such but without a semantic role.
      const all = a.querySelectorAll('div, span, li, img, canvas, label');
      for (let i = 0; i < all.length && i < 3000; i++) {
        const el = all[i];
        if (out.includes(el) || el.closest(FOCUSABLE) || el.querySelector(FOCUSABLE)) continue;
        if (getComputedStyle(el).cursor === 'pointer' && !(el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer') && visible(el)) out.push(el);
      }
    }
    if (r.id === 'tap-start') out.push(r);
    return out;
  }
  function style() {
    if (styled) return;
    styled = true;
    // Kept local to this module; the orchestrator may move it into the shared stylesheet.
    const s = document.createElement('style');
    s.textContent = 'body.gp-active .gp-focus{outline:3px solid #ffd54a!important;outline-offset:2px;box-shadow:0 0 0 6px rgba(255,213,74,.25)!important}'
      + '#gp-help{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;background:rgba(9,15,31,.88);padding:16px}'
      + '#gp-help .box{max-width:min(640px,100%);max-height:100%;overflow:auto}'
      + '#gp-help .gp-row{display:flex;justify-content:space-between;gap:12px;width:100%;text-align:left}'
      + '#gp-help h3{margin:10px 0 4px;font-size:14px;opacity:.8}';
    document.head.appendChild(s);
  }
  function setFocus(el) {
    for (const o of document.querySelectorAll('.gp-focus')) if (o !== el) o.classList.remove('gp-focus');
    cur = el;
    if (!el) return;
    if (guard) guard.shown = true;   // Focus shown by navigation counts too.
    style();
    document.body.classList.add('gp-active');
    el.classList.add('gp-focus');
    if (el.matches('button, a[href], input, select, textarea, [tabindex]')) el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function current(r) {
    const list = focusables(r);
    if (cur && list.includes(cur) && cur.isConnected) return { el: cur, list };
    const a = document.activeElement;
    if (a && list.includes(a)) return { el: a, list };
    const pick = list.find(el => el.matches('[autofocus], .gold, .on')) || list[0] || null;
    return { el: pick, list };
  }
  /* Nearest element in a direction by edge gap; elements that overlap on the cross axis win, so wide buttons
   * and two-column grids keep predictable rows and columns. */
  function nearest(from, list, dir) {
    // The floating top bar can overlap menu rows. Down must leave that navigation region,
    // rather than selecting another overlapping bar button and trapping focus there.
    if (dir === 'navDown' && from.closest('#topbar')) {
      const menu = list.filter(el => el.closest('#scr-menu') && el.matches('[data-go]'));
      if (menu.length) {
        const x = from.getBoundingClientRect().left;
        return menu.sort((a, b) => {
          const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
          return ar.top - br.top || Math.abs(ar.left - x) - Math.abs(br.left - x);
        })[0];
      }
    }
    const o = from.getBoundingClientRect(), ox = o.left + o.width / 2, oy = o.top + o.height / 2;
    const vertical = dir === 'navUp' || dir === 'navDown';
    let best = null, score = Infinity;
    for (const el of list) {
      if (el === from || el.contains(from) || from.contains(el)) continue;
      const p = el.getBoundingClientRect(), px = p.left + p.width / 2, py = p.top + p.height / 2;
      const ahead = dir === 'navUp' ? py < oy - 1 : dir === 'navDown' ? py > oy + 1 : dir === 'navLeft' ? px < ox - 1 : px > ox + 1;
      if (!ahead) continue;
      const gap = Math.max(0, dir === 'navUp' ? o.top - p.bottom : dir === 'navDown' ? p.top - o.bottom : dir === 'navLeft' ? o.left - p.right : p.left - o.right);
      const side = vertical ? Math.max(0, p.left - o.right, o.left - p.right) : Math.max(0, p.top - o.bottom, o.top - p.bottom);
      if (!vertical && side > 2 * Math.max(o.height, p.height)) continue;   // Left/right stays near the current row.
      const s = gap + side * 3 + (side > 0 ? 40 : 0);
      if (s < score) { score = s; best = el; }
    }
    return best;
  }

  // Actions.

  function confirmEl(el) {
    if (el.tagName === 'SELECT') {
      if (el.options.length) { el.selectedIndex = (el.selectedIndex + 1) % el.options.length; el.dispatchEvent(new Event('change', { bubbles: true })); }
      return;
    }
    if (el.tagName === 'INPUT' && !['button', 'submit', 'checkbox', 'radio', 'range'].includes(el.type)) { el.focus(); return; }
    el.click();
  }
  function tab(r, step) {
    const groups = [...r.querySelectorAll('.tabs, .gen-tabs, [role=tablist]')].filter(visible);
    for (const g of groups) {
      const items = [...g.querySelectorAll('.tab, .gen-tab, [role=tab]')].filter(visible);
      if (items.length < 2) continue;
      const i = Math.max(0, items.findIndex(el => el.classList.contains('on') || el.getAttribute('aria-selected') === 'true'));
      const next = items[(i + step + items.length) % items.length];
      next.click();
      setFocus(next);
      return true;
    }
    return false;
  }

  /* First handler for every controller action; returns true when a menu consumed it. */
  function handle(action, info) {
    if (info.ctx === 'game' || info.ctx === 'spectate') return false;
    const r = root();
    if (action === 'help') {
      if (G.UI_V2_ENABLED === true && r?.matches('.v2-play-dialog:modal')) return true;
      if (G.UI_V2_ENABLED === true && r && r === G.UIV2?.topbarSheet()) G.UIV2.closeTopbarSheet();
      if (helpEl && r === helpEl) close(); else open();
      return true;
    }
    if (!r) return action !== 'back' && action !== 'pause' && action !== 'map' && action !== 'confirm' ? true : false;
    if (r.id === 'tap-start') { if (action === 'confirm' || action === 'back') r.click(); return true; }
    const { el, list } = current(r);
    if (action.startsWith('nav')) {
      if (!el) return true;
      if (cur !== el) { setFocus(el); return true; }
      if (el.tagName === 'INPUT' && el.type === 'range' && (action === 'navLeft' || action === 'navRight')) {
        if (action === 'navLeft') el.stepDown(); else el.stepUp();
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
      const n = nearest(el, list, action);
      if (n) setFocus(n);
      return true;
    }
    if (action === 'confirm') {
      if (!el) return true;
      if (guard && guard.root !== r) arm(r);   // A different run screen came on top since the guard was armed.
      if (guard) {
        const now = performance.now();
        const armed = guard.shown && cur === el && document.body.classList.contains('gp-active')
          && now - guard.since >= ARM_MS && (info.sincePrev ?? Infinity) >= ARM_MS;
        setFocus(el);
        if (!armed) return true;
        confirmEl(el);
        // Re-arm for whatever the pick shows next. A button that keeps the same element on screen (e.g. reroll)
        // keeps its visible focus, so it does not need an extra press to show it again.
        if (inRun()) {
          const next = root();
          arm(next);
          if (next === r && cur && cur.isConnected && visible(cur)) guard.shown = true;
        }
        return true;
      }
      setFocus(el);
      confirmEl(el);
      return true;
    }
    if (action === 'back') {
      if (G.UI_V2_ENABLED === true && r === G.UIV2?.topbarSheet()) {
        G.UIV2.closeTopbarSheet(true);
        return true;
      }
      if (r !== helpEl && !remap && !GP.capturing && G.GachaUI?.open_
        && typeof G.GachaUI.skip === 'function' && G.GachaUI.skip() === true) return true;
      const b = [...r.querySelectorAll(BACK)].find(visible) || [...r.querySelectorAll('.x')].find(visible);
      if (b) { b.click(); return true; }
      return false;   // Falls through to the Esc behavior of the game loop.
    }
    if (action === 'tabPrev' || action === 'tabNext') { tab(r, action === 'tabPrev' ? -1 : 1); return true; }
    if (action === 'scroll') { scrollMenu(r, el, info); return true; }
    return false;
  }

  /* Right stick: scroll the nearest scrollable box around the focus (or the screen), without moving the focus.
   * The speed curve is quadratic so a light push scrolls slowly. */
  const SCROLL_SPEED = 1400;   // px per second at full deflection.
  function scroller(from, r, vertical) {
    for (let el = from; el; el = el === r ? null : el.parentElement) {
      const cs = getComputedStyle(el), o = vertical ? cs.overflowY : cs.overflowX;
      const room = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
      if (room > 1 && (o === 'auto' || o === 'scroll')) return el;
    }
    const page = document.scrollingElement;
    return page && (vertical ? page.scrollHeight > page.clientHeight : page.scrollWidth > page.clientWidth) ? page : null;
  }
  function scrollMenu(r, el, info) {
    const from = el && r.contains(el) ? el : r, k = (info.dt || 0) / 1000 * SCROLL_SPEED;
    const dy = Math.round(Math.sign(info.y) * info.y * info.y * k), dx = Math.round(Math.sign(info.x) * info.x * info.x * k);
    if (dy) { const box = scroller(from, r, true); if (box) box.scrollTop += dy; }
    if (dx) { const box = scroller(from, r, false); if (box) box.scrollLeft += dx; }
  }

  // Help and remapping.

  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function render() {
    if (!helpEl) return;
    const c = GP.config, o = GP.owner;
    const row = a => '<button type="button" class="btn small ghost gp-row" data-gp-bind="' + a + '"><span>' + esc(actionName(a)) + '</span><b>' + esc(GP.labelFor(a)) + '</b></button>';
    const sect = l => '<h3>' + esc(t('gamepad.help.' + l)) + '</h3>' + GP.LAYERS[l].map(row).join('');
    const pr = p => '<button type="button" class="btn small' + (c.prompts === p ? ' gold on' : ' ghost') + '" data-gp-prompts="' + p + '">' + esc(p === 'auto' ? t('gamepad.help.auto') : GP.familyName(p)) + '</button>';
    helpEl.querySelector('.box').innerHTML =
      '<h2>' + esc(t('gamepad.help.title')) + '</h2>'
      + '<p class="sub" style="overflow-wrap:anywhere">' + esc(o ? t('gamepad.help.device', o.id) : t('gamepad.help.none')) + '</p>'
      + (o ? '<p class="sub" style="overflow-wrap:anywhere">' + esc(t('gamepad.cx2.mapping', o.mapping || '""')) + '</p>'
        + (o.fallback ? '<p class="note">' + esc(t('gamepad.cx2.remap')) + '</p>' : '') : '')
      + '<p class="sub" id="gp-help-status">' + esc(remap ? t('gamepad.help.press', actionName(remap)) : t('gamepad.help.sub', GP.label(GP.START), GP.label(GP.SELECT))) + '</p>'
      + '<div class="row" style="justify-content:center">' + esc(t('gamepad.help.prompts')) + ' ' + ['auto', 'ps', 'xbox'].map(pr).join(' ') + '</div>'
      + '<div class="row" style="justify-content:center"><button type="button" class="btn small ghost" data-gp-dz>' + esc(t('gamepad.help.deadzone', Math.round(c.deadzone * 100) + '%')) + '</button></div>'
      + '<p class="sub">' + esc(t('gamepad.help.move')) + '</p>'
      + sect('game') + sect('spectate') + sect('ui')
      + '<div class="row" style="justify-content:center"><button type="button" class="btn small" data-gp-reset>' + esc(t('gamepad.help.reset')) + '</button>'
      + '<button type="button" class="btn gold" id="gp-help-close">' + esc(t('gamepad.help.close')) + '</button></div>';
    const keep = cur && cur.dataset ? Object.keys(cur.dataset).map(k => k + '=' + cur.dataset[k]).join() : '';
    setFocus(null);
    if (keep) {
      const again = [...helpEl.querySelectorAll('button')].find(b => Object.keys(b.dataset).map(k => k + '=' + b.dataset[k]).join() === keep);
      if (again && document.body.classList.contains('gp-active')) setFocus(again);
    }
  }
  let cancelCapture = null, remapTimer = 0;
  function stopRemap(msg) {
    if (cancelCapture) cancelCapture();
    cancelCapture = null; clearTimeout(remapTimer);
    remap = null;
    if (msg) G.UI.toast(msg, 1600);
    render();
  }
  function startRemap(a) {
    if (!GP.owner) { G.UI.toast(t('gamepad.help.none'), 2200); return; }
    stopRemap();
    remap = a;
    render();
    cancelCapture = GP.capture(btn => { cancelCapture = null; clearTimeout(remapTimer); GP.bind(a, btn); remap = null; render(); });
    remapTimer = setTimeout(() => stopRemap(t('gamepad.remap.cancel')), 5000);
  }
  function open() {
    style();
    if (!helpEl) {
      helpEl = document.createElement('div');
      helpEl.id = 'gp-help';
      helpEl.className = 'hidden';
      helpEl.setAttribute('role', 'dialog');
      helpEl.setAttribute('aria-modal', 'true');
      helpEl.innerHTML = '<div class="box center"></div>';
      helpEl.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.id === 'gp-help-close') close();
        else if (b.dataset.gpBind) startRemap(b.dataset.gpBind);
        else if (b.dataset.gpPrompts) { GP.setPrompts(b.dataset.gpPrompts); render(); }
        else if ('gpDz' in b.dataset) { const d = GP.DEADZONES, i = d.indexOf(GP.config.deadzone); GP.setDeadzone(d[(i + 1) % d.length]); render(); }
        else if ('gpReset' in b.dataset) { stopRemap(); GP.resetBindings(); }
      });
      document.body.appendChild(helpEl);
    }
    helpEl.classList.remove('hidden');
    render();
    const first = helpEl.querySelector('[data-gp-bind]');
    if (first && document.body.classList.contains('gp-active')) setFocus(first);
  }
  function close() {
    stopRemap();
    if (helpEl) helpEl.classList.add('hidden');
    setFocus(null);
  }

  // Wiring.

  GP.setContext(context);
  GP.onAction(handle);
  GP.on((type, d) => {
    if (!G.UI || !G.UI.toast) return;
    if (type === 'owner' && d.owner) {
      G.UI.toast(d.owner.fallback ? t('gamepad.cx2.device', d.owner.id, d.owner.mapping || '""')
        : t('gamepad.connected', d.owner.id.replace(/\s*\(.*$/, ''), GP.label(GP.SELECT)), d.owner.fallback ? 5000 : 3000);
      if (d.owner.fallback) open();
    }
    else if (type === 'owner' && !d.owner && d.reason === 'disconnect') G.UI.toast(t('gamepad.disconnected'), 2400);
    else if (type === 'unsupported') G.UI.toast(t('gamepad.unsupported') + ' ' + t('gamepad.cx2.device', d.id, d.mapping || '""'), 5000);
    else if (type === 'reset') { G.UI.toast(t('gamepad.reset.done'), 2000); render(); }
  });
  // Mouse or touch use hides the controller focus ring; keyboard focus stays with the browser.
  for (const ev of ['mousemove', 'pointerdown']) addEventListener(ev, e => {
    if (e.type === 'mousemove' && !e.movementX && !e.movementY) return;
    document.body.classList.remove('gp-active');
  }, { passive: true });

  return { open, close, get isOpen() { return !!helpEl && !helpEl.classList.contains('hidden'); }, context, root };
})();
