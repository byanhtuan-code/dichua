/* Chat v1 interface. One overlay panel, opened from the menu, from the HUD chat dock (js/ui/chat-hud.js), or with Enter
   during a run; Esc closes it. In a run the panel is docked (no backdrop) and keeps clear of the phone keyboard. The dictionary and the stylesheet are loaded on demand, so a player who never sees the flag pays nothing
   for the mode, and the menu entry is appended by this module instead of editing the shared menu markup.
   All server text is rendered with textContent (never innerHTML), so a message or a nick that contains HTML stays text.
   The module keeps the game untouched: opening the panel during a solo run uses the existing auto-pause, closing it
   resumes through the existing toggle, and while the panel is open every key except Tab is kept away from the game. */
G.ChatUI = (() => {
  const T = (key, ...args) => G.L('chat.' + key, ...args);
  const REGION_KEYS = { kanto: 'ui.521f20a29b', johto: 'ui.33d550a13a', hoenn: 'ui.58afa152a4', sinnoh: 'ui.c171380067',
    unova: 'ui.033a4d9bf8', kalos: 'ui.bc0953e18e', alola: 'ui.563d702b7d', galar: 'ui.fc7e0563eb', paldea: 'ui.8fde2a650f' };

  let inited = false, open = false, active = 'global', langReady = null, cssReady = false, langLoaded = false;
  let dom = null, entry = null, pausedByChat = false, lastRefresh = 0, serial = 0;
  let clockTimer = null, settingsObserver = null, reportSerial = 0, sendTimer = null, haltShown = false;
  // True from the moment a send starts until its request settles. It survives close/reopen and renderComposer: the transport lock
  // is only 2 s, a slow POST can outlive it, and a second click must never post the same text again.
  let sending = false;

  const isOpen = () => open;
  const prefs = () => G.Chat.prefs();

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }
  function isEditable(t) { return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '')); }
  function regionName(id) {
    try { if (REGION_KEYS[id]) return G.L(REGION_KEYS[id]); } catch { /* old catalog */ }
    return (G.Regions && G.Regions.BY && G.Regions.BY[id] && G.Regions.BY[id].name) || String(id || '');
  }
  function timeAgo(at) {
    const s = Math.max(0, Math.floor((Date.now() - (Number(at) || 0)) / 1000));
    if (s < 60) return T('time.now');
    if (s < 3600) return T('time.min', Math.floor(s / 60));
    if (s < 86400) return T('time.hour', Math.floor(s / 3600));
    return T('time.day', Math.floor(s / 86400));
  }
  function mmss(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function errorText(code, data) {
    const known = ['rate', 'link', 'mention', 'tooLong', 'empty', 'signedOut', 'profile', 'runs', 'banned', 'muted', 'channel', 'unavailable', 'version', 'wait', 'duplicate'];
    const key = { 'signed-out': 'signedOut', 'profile-required': 'profile', 'runs-required': 'runs', 'too-long': 'tooLong',
      'channel-locked': 'channel', 'channel-readonly': 'channel', 'chat-disabled': 'unavailable', 'chat-unavailable': 'unavailable', 'chat-legacy': 'version', 'hide-full': 'unavailable' }[code] || (known.includes(code) ? code : 'generic');
    let text = T('error.' + key);
    const retry = data && Number(data.retryAfterMs);
    if (code === 'rate' && Number.isFinite(retry) && retry > 0) text += ' ' + Math.ceil(retry / 1000) + 's';
    return text;
  }
  function reasonText(me) {
    switch (me.reason) {
      case 'signed-out': return T('signIn');
      case 'profile-required': return T('needNick');
      case 'runs-required': return T('needRuns', me.need || 3, me.runs || 0);
      case 'banned': return T('banned');
      case 'muted': return T('muted');
      default: return T('guestHint');
    }
  }

  // ---------- lazy assets ----------

  function loadLang() {
    if (langReady) return langReady;
    const register = () => {
      const locales = typeof window !== 'undefined' && window.PT_CHAT_LOCALES;
      if (!locales?.en) throw new Error('Chat catalog unavailable');
      for (const [language, values] of Object.entries(locales)) G.I18n.register(language, values);
      langLoaded = true;
      updateEntry();   // config/online events that fired before the catalog arrived rendered nothing; render now
    };
    if (typeof window !== 'undefined' && window.PT_CHAT_LOCALES?.en) { register(); langReady = Promise.resolve(); return langReady; }
    langReady = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'js/data/chat-lang.js'; s.defer = true;
      s.onload = () => { try { register(); resolve(); } catch (e) { langReady = null; reject(e); } }; s.onerror = () => { langReady = null; reject(new Error('Chat catalog unavailable')); };
      document.head.appendChild(s);
    });
    return langReady;
  }
  function loadCss() {
    if (cssReady || typeof document === 'undefined') return;
    cssReady = true;
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = 'css/chat-kit.css'; link.id = 'pt-chat-css';
    document.head.appendChild(link);
  }

  // ---------- panel ----------

  function gameIcon(button, name) {
    const art = G.Icons && typeof G.Icons.html === 'function' ? G.Icons.html(name, 14) : '';
    if (art) { button.innerHTML = art; button.classList.add('pt-chat-ico'); }
  }

  function ensureDom() {
    if (dom) return dom;
    const shell = make('section', 'pt-chat scr dim hidden');
    shell.id = 'pt-chat'; shell.setAttribute('role', 'dialog'); shell.setAttribute('aria-modal', 'false');
    shell.innerHTML = `<div class="pt-chat-box box">
      <header class="pt-chat-head row between"><h2 id="pt-chat-title"></h2><span class="pt-chat-online hidden" id="pt-chat-online"></span><div class="pt-chat-head-actions">
        <button type="button" class="btn small ghost" id="pt-chat-rules-btn"></button>
        <button type="button" class="btn small ghost" id="pt-chat-hide-btn"></button>
        <button type="button" class="btn small ghost" id="pt-chat-close-btn" aria-label="close"></button>
      </div></header>
      <nav class="pt-chat-tabs gen-tabs" id="pt-chat-tabs" role="tablist"></nav>
      <div class="pt-chat-status" id="pt-chat-status" role="status" aria-live="polite"></div>
      <div class="pt-chat-list" id="pt-chat-list" role="log" aria-live="polite"></div>
      <div class="pt-chat-compose" id="pt-chat-compose">
        <textarea class="pt-chat-input field" id="pt-chat-input" maxlength="200" rows="1" spellcheck="false" autocomplete="off"></textarea>
        <span class="pt-chat-count" id="pt-chat-count"></span>
        <button type="button" class="btn gold" id="pt-chat-send"></button>
      </div>
      <div class="pt-chat-note hidden" id="pt-chat-note"></div>
      <div class="pt-chat-rules hidden" id="pt-chat-rules"></div>
      <div class="pt-chat-report hidden" id="pt-chat-report"></div>
    </div>`;
    document.body.appendChild(shell);
    const $ = id => shell.querySelector('#' + id);
    dom = {
      shell, title: $('pt-chat-title'), online: $('pt-chat-online'), tabs: $('pt-chat-tabs'), status: $('pt-chat-status'), list: $('pt-chat-list'),
      compose: $('pt-chat-compose'), input: $('pt-chat-input'), count: $('pt-chat-count'), send: $('pt-chat-send'),
      note: $('pt-chat-note'), rules: $('pt-chat-rules'), report: $('pt-chat-report'),
      close: $('pt-chat-close-btn'), hide: $('pt-chat-hide-btn'), rulesBtn: $('pt-chat-rules-btn')
    };
    dom.title.textContent = T('title');
    dom.close.setAttribute('aria-label', T('close')); dom.close.textContent = T('close');
    dom.rulesBtn.textContent = '?'; dom.rulesBtn.setAttribute('aria-label', T('rulesTitle'));
    dom.hide.textContent = T('hide');
    dom.send.textContent = T('send');
    dom.input.placeholder = T('placeholder');
    dom.close.onclick = () => close();
    dom.hide.onclick = () => { setHidden(true); close(); };
    dom.rulesBtn.onclick = () => showRules();
    dom.send.onclick = () => send();
    dom.input.addEventListener('input', updateCount);
    dom.input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!e.repeat) send(); }
    });
    dom.shell.addEventListener('click', e => { if (e.target === dom.shell) close(); });
    dom.rules.addEventListener('click', e => { if (e.target === dom.rules) hideRules(); });
    dom.report.addEventListener('click', e => { if (e.target === dom.report) hideReport(); });
    return dom;
  }

  /* "N online" next to the title; hidden while the server gives no number. */
  function renderOnline() {
    const n = G.Chat.online;
    if (dom) { dom.online.textContent = n === null ? '' : T('online', n); dom.online.classList.toggle('hidden', n === null); }
    updateEntry();
  }

  function setStatus(text, bad = false) {
    if (!dom) return;
    dom.status.textContent = text || '';
    dom.status.classList.toggle('err', !!bad);
  }

  function renderTabs() {
    if (!dom) return;
    dom.tabs.replaceChildren();
    for (const c of G.Chat.channels) {
      const b = make('button', 'gen-tab pt-chat-tab' + (c.id === active ? ' on' : '') + (c.locked ? ' locked' : ''));
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', c.id === active ? 'true' : 'false');
      b.dataset.channel = c.id;
      const label = make('b', '', T('tab.' + c.id));
      b.appendChild(label);
      const n = G.Chat.unread(c.id);
      if (n > 0 && c.id !== active) label.appendChild(make('span', 'pt-chat-dot', String(Math.min(99, n))));
      b.onclick = () => select(c.id);
      dom.tabs.appendChild(b);
    }
  }

  function updateCount() {
    if (!dom) return;
    const max = (G.Chat.config && G.Chat.config.limits && G.Chat.config.limits.maxChars) || 200;
    dom.count.textContent = T('chars', [...dom.input.value].length, max);
  }

  function renderComposer() {
    if (!dom) return;
    const channel = G.Chat.channels.find(c => c.id === active) || {};
    const me = G.Chat.me;
    const writable = channel.write === true;
    dom.compose.classList.toggle('hidden', !writable);
    dom.note.classList.toggle('hidden', writable);
    if (!writable) {
      dom.note.textContent = channel.locked ? T(channel.id === 'club' ? 'clubLocked' : 'groupLocked')
        : channel.serverOnly ? T('readonly') : T('readonly');
      return;
    }
    const can = !!me.canPost && G.Chat.enabled;
    dom.input.disabled = !can; dom.send.disabled = !can || sending;
    dom.note.classList.toggle('hidden', can);
    if (!can) dom.note.textContent = reasonText(me);
    updateCount();
  }

  function momentText(payload) {
    const p = payload || {};
    if (p.kind === 'region_top') return T('moment.regionTop', regionName(p.region), p.nick || '', mmss(p.time), p.kills || 0);
    if (p.kind === 'daily_top') return T('moment.dailyTop', p.nick || '', mmss(p.time), p.kills || 0);
    if (p.kind === 'region_first') return T('moment.regionFirst', p.nick || '', regionName(p.region));
    if (p.kind === 'region_frame') return T('moment.regionFrame', p.nick || '', regionName(p.region));
    return T('moment.unknown');
  }

  const avatarMarkup = new Map();

  function avatarSlot(stamp) {
    const { d, s, f, a } = stamp && typeof stamp === 'object' ? stamp : {};
    const online = G.OnlineUI;
    const valid = Number.isInteger(d) && (d === 0 || Object.hasOwn(G.DEX_BY || {}, d)) &&
      typeof s === 'boolean' && typeof f === 'string' && /^[a-z0-9-]{0,32}$/.test(f) &&
      (!f || online.hasAvatarFrame(f)) && typeof a === 'string' && /^(|hw26|hw26-top10|hw26-champ)$/.test(a) && (d || a);
    const args = valid ? [d, s, f, 32, a] : [0, false, '', 32, ''];
    const key = JSON.stringify(args);
    if (!avatarMarkup.has(key)) {
      if (avatarMarkup.size >= 256) avatarMarkup.delete(avatarMarkup.keys().next().value);
      avatarMarkup.set(key, online.avatar(...args));
    }
    const slot = make('span', 'pt-chat-avatar');
    slot.setAttribute('aria-hidden', 'true');
    slot.innerHTML = avatarMarkup.get(key);
    return slot;
  }

  function messageRow(m, me) {
    const row = make('article', 'pt-chat-msg' + (m.kind === 'moment' ? ' pt-chat-moment' : '') + (me.nick && m.nick === me.nick ? ' mine' : ''));
    row.dataset.id = m.id;
    if (m.kind === 'moment') {
      row.appendChild(make('p', 'pt-chat-moment-text', momentText(m.payload)));
      const foot = make('footer', 'pt-chat-moment-foot');
      const gg = make('button', 'btn small ghost pt-chat-gg' + (m.__ggMine ? ' on' : ''), T('gg') + (Number(m.gg) > 0 ? ' ' + Number(m.gg) : ''));
      gg.type = 'button';
      gg.disabled = !me.signedIn;
      gg.dataset.gg = m.id;
      gg.onclick = async () => {
        gg.disabled = true;
        try {
          const out = await G.Chat.gg(m.id);
          m.gg = Number(out.count) || 0; m.__ggMine = true;
          gg.textContent = T('gg') + (m.gg > 0 ? ' ' + m.gg : ''); gg.classList.add('on');
        } catch (e) { setStatus(errorText(e.code, e.data), true); }
        finally { gg.disabled = !me.signedIn; }
      };
      foot.appendChild(gg);
      foot.appendChild(make('time', 'pt-chat-time', timeAgo(m.at)));
      row.appendChild(foot);
      return row;
    }
    const head = make('header', 'pt-chat-msg-head');
    const nick = make('b', 'pt-chat-nick', m.nick || '');
    nick.setAttribute('translate', 'no');
    head.appendChild(nick);
    if (me.signedIn && m.nick !== me.nick) {
      // Report and Hide player wear the game's pixel icons (js/ui/icons.js flag / ban); the pixel font drew '!' like an 'I'.
      // The name stays in the dictionary title and aria-label; the glyph is only the fallback without the icon set.
      const rep = make('button', 'btn small ghost pt-chat-rep', '!');
      gameIcon(rep, 'flag');
      rep.type = 'button'; rep.title = T('report'); rep.setAttribute('aria-label', T('report'));
      rep.onclick = () => showReport(m);
      head.appendChild(rep);
    }
    if (me.signedIn && m.nick !== me.nick) {
      const hid = make('button', 'btn small ghost pt-chat-rep pt-chat-hide-nick', '\u2298');
      gameIcon(hid, 'ban');
      hid.type = 'button'; hid.title = T('hidePlayer'); hid.setAttribute('aria-label', T('hidePlayer'));
      hid.onclick = () => {
        try { G.Chat.hideNick(m.nick); setStatus(T('hidePlayerDone', m.nick)); }
        catch (e) { setStatus(e.code === 'hide-full' ? T('hideFull') : errorText(e.code, e.data), true); }
      };
      head.appendChild(hid);
    }
    head.appendChild(make('time', 'pt-chat-time', timeAgo(m.at)));
    const text = make('p', 'pt-chat-text', m.text || '');
    if (G.Chat.config?.avatars === true && G.OnlineUI?.avatar) {
      row.classList.add('pt-chat-msg-with-avatar');
      const content = make('div', 'pt-chat-msg-content');
      content.append(head, text);
      row.append(avatarSlot(m.av), content);
    } else row.append(head, text);
    return row;
  }

  function renderList(forceBottom = false) {
    if (!dom) return;
    const nearBottom = dom.list.scrollHeight - dom.list.scrollTop - dom.list.clientHeight < 80;
    const channel = G.Chat.channels.find(c => c.id === active) || {};
    dom.list.replaceChildren();
    if (channel.locked) {
      dom.list.appendChild(make('p', 'pt-chat-empty', T(channel.id === 'club' ? 'clubLocked' : 'groupLocked')));
      return;
    }
    const messages = G.Chat.messages(active);
    if (!messages.length) {
      dom.list.appendChild(make('p', 'pt-chat-empty', T(active === 'moments' ? 'momentsEmpty' : 'empty')));
      return;
    }
    const me = G.Chat.me;
    for (const m of messages) {
      // A GG marked in this session is remembered on the local object; a reload shows the server count without "mine".
      dom.list.appendChild(messageRow(m, me));
    }
    if (forceBottom || nearBottom) dom.list.scrollTop = dom.list.scrollHeight;
  }

  async function loadChannel(channel) {
    const my = ++serial;
    setStatus('');
    if (!dom) return;
    const info = G.Chat.channels.find(c => c.id === channel);
    if (!info || info.locked) { renderTabs(); renderComposer(); renderList(true); return; }
    dom.list.replaceChildren(make('p', 'pt-chat-empty', T('loading')));
    try {
      await G.Chat.readChannel(channel);
      if (my !== serial) return;
      G.Chat.markRead(channel);
      renderTabs(); renderComposer(); renderList(true); updateEntry();
    } catch (e) {
      if (my !== serial) return;
      dom.list.replaceChildren(make('p', 'pt-chat-empty', T('offline')));
      setStatus(G.Chat.halted ? T('reload') : errorText(e.code, e.data), true);
    }
  }

  async function select(channel) {
    if (!G.Chat.enabled) return;
    active = channel;
    G.Chat.setActive(channel);
    renderTabs(); renderComposer();
    const info = G.Chat.channels.find(c => c.id === channel);
    if (open) {
      if (!info || info.locked) { renderList(true); return; }
      G.Chat.startPolling(channel);
      await loadChannel(channel);
    }
  }

  function bindChatEvents() {
    if (bindChatEvents.done) return;
    bindChatEvents.done = true;
    G.Chat.on('messages', onIncoming);
    G.Chat.on('channel', ({ channel }) => {
      if (open && channel === active) renderList();
      updateEntry();
    });
    G.Chat.on('config', () => { if (!G.Chat.enabled) { close(); if (dom) dom.list.replaceChildren(); } updateEntry(); });
    G.Chat.on('prefs', () => { updateEntry(); settingsRefresh(); });
    G.Chat.on('online', renderOnline);
    G.Chat.on('halted', () => { haltShown = true; if (langLoaded) setStatus(T('reload'), true); updateEntry(); });
  }

  async function openPanel(channel = 'global') {
    const ticket = G.PanelSwitch?.begin?.();   // last tap wins: a slow open must not show itself over a panel tapped meanwhile
    const inGame = () => !!(G.Game && (G.Game.state === 'playing' || G.Game.state === 'paused'));
    // A slow refresh must not leave a menu tap looking dead; it still confirms or denies access below.
    let shown = false;
    // An unanswered config, including after an access reset, may show only the loading shell in the menu.
    // Access remains disabled until refresh confirms it; a confirmed "off" never opens this early shell.
    const likelyOn = () => G.Chat.enabled || ((G.Chat.configReady === false || G.Chat.config === null) && !inGame());
    const present = () => {
      if (!likelyOn()) return false;
      // Menu chat (not the docked in-run panel): if another panel was tapped after this one, this open ends here. The refresh and the
      // catalog load still complete; only the view is dropped.
      if (!inGame() && G.PanelSwitch && G.PanelSwitch.enter('chat', ticket) === false) return false;
      if (prefs().hidden) setHidden(false);
      active = (G.Chat.channels.some(c => c.id === channel) ? channel : 'global');
      G.Chat.setActive(active);
      // A solo run pauses exactly like the tab-hidden pause; co-op keeps running, but the keys stay with the chat.
      if (G.Game && G.Game.state === 'playing' && !(G.Coop && G.Coop.active)) {
        G.Game.autoPause();
        if (G.UI && G.UI.isOpen('scr-pause')) { G.UI.hide('scr-pause'); pausedByChat = true; }
      }
      open = true; dom.shell.classList.remove('hidden'); document.body.classList.add('pt-chat-open');
      const inRun = !!(G.Game && (G.Game.state === 'playing' || G.Game.state === 'paused' || pausedByChat));
      dom.shell.classList.toggle('docked', inRun); document.body.classList.toggle('pt-chat-docked', inRun);
      placeDocked(); bindKeyboardAvoidance(); fitToViewport();
      renderTabs(); renderComposer(); renderOnline(); if (haltShown) setStatus(T('reload'), true);
      dom.list.replaceChildren(make('p', 'pt-chat-empty', T('loading')));   // no content of the previous channel or panel
      return true;
    };
    if (likelyOn()) {
      await loadLang(); if (likelyOn()) { loadCss(); ensureDom(); bindChatEvents(); placeEntry(); wrapSettings(); shown = present(); }
    }
    try { await G.Chat.refresh(true); } catch (e) {
      if (!shown) throw e;   // nothing was shown yet: the caller sees the rejection as before
      // The loading shell is already up: swap the loading line for the offline state (same text and status as a failed channel load),
      // unless a newer tap hid this view meanwhile - then the newer panel is left alone.
      if (!open || (!inGame() && G.PanelSwitch && G.PanelSwitch.enter('chat', ticket) === false)) return;
      dom.list.replaceChildren(make('p', 'pt-chat-empty', T('offline')));
      setStatus(G.Chat.halted ? T('reload') : errorText(e && e.code, e && e.data), true);
      return;
    }
    lastRefresh = Date.now();
    if (!G.Chat.enabled) { close(); updateEntry(); return; }
    if (!shown) {
      await loadLang(); if (!G.Chat.enabled) return; loadCss(); ensureDom(); bindChatEvents(); placeEntry(); wrapSettings();
      if (!present()) return;
    } else if (!open || (!inGame() && G.PanelSwitch && G.PanelSwitch.enter('chat', ticket) === false)) return;   // closed, or a newer tap hid this view meanwhile
    await loadChannel(active);
    G.Chat.startPolling(active);
    if (window.matchMedia && window.matchMedia('(pointer: fine)').matches && G.Chat.canPost) setTimeout(() => { try { dom.input.focus(); } catch { /* no focus */ } }, 30);
  }

  /* Phone in landscape: the panel takes the free box of the right half, above the move slots and left of the minimap and
     DASH columns (all read from the HUD), never the left half where a drag starts the joystick. Desktop and portrait keep
     the stylesheet placement. The numbers go to CSS variables the docked rules read. */
  function placeDocked() {
    if (!dom) return;
    const style = dom.shell.style;
    for (const k of ['--pt-dock-left', '--pt-dock-bottom', '--pt-dock-width', '--pt-dock-max-h']) style.removeProperty(k);
    const w = window.innerWidth, h = window.innerHeight;
    const phone = (G.Touch && G.Touch.active) || h < 500 || w < 500;
    if (!dom.shell.classList.contains('docked') || !phone || w < h) return;
    const slots = G.HUD && G.HUD.slotsGeom && G.HUD.slotsGeom(), map = G.HudMap && G.HudMap.rect, dash = G.HUD && G.HUD.dashGeom && G.HUD.dashGeom();
    const lay = (G.HUD && G.HUD.layout && G.HUD.layout()) || {};
    // The camera centres the player on the screen: start the panel a little right of the middle so it does not clip the player.
    const left = Math.round(w / 2 + 8 + (w >= 700 ? 30 : 10));
    const edge = Math.min(map ? map.x : w, dash ? dash.x - dash.r : w) - 8;
    // On the narrowest phones the move label stands above its slot: keep the panel clear of it (844 and wider keep the old edge).
    const bottomEdge = slots ? slots.y - (w < 700 ? 22 : 8) : h - 70;
    // Narrow: the lifted bottom edge needs the height back (70 floor), and the panel starts below the centred run banner
    // (HUD drawBanner: baseline at 30% of the height, 22 px type, 4 px stroke; its lower edge is about 8 px under the baseline).
    const topEdge = Math.max(w < 700 ? 70 : 96, ((lay.top && lay.top.y) || 0) + 8, w < 700 ? Math.round(h * 0.3 + 10) : 0);
    style.setProperty('--pt-dock-left', left + 'px');
    style.setProperty('--pt-dock-width', Math.max(150, Math.min(250, Math.round(edge - left))) + 'px');
    style.setProperty('--pt-dock-bottom', Math.round(h - bottomEdge) + 'px');
    style.setProperty('--pt-dock-max-h', Math.max(110, Math.min(190, Math.round(bottomEdge - topEdge))) + 'px');
  }

  /* The phone keyboard shrinks the visual viewport but not the layout viewport, so a fixed panel would sit under it.
     The panel follows the visual viewport: its bottom edge and its maximum height come from two CSS variables. */
  function fitToViewport() {
    if (!dom) return;
    const vv = window.visualViewport;
    const box = dom.shell;
    if (!vv) { box.style.removeProperty('--pt-vv-bottom'); box.style.removeProperty('--pt-vv-h'); return; }
    const bottom = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
    box.style.setProperty('--pt-vv-bottom', bottom + 'px');
    // With the keyboard up the panel sits right above it; without it placeDocked() decides the bottom edge.
    if (bottom > 80) box.style.setProperty('--pt-dock-bottom', '8px'); else placeDocked();
    box.style.setProperty('--pt-vv-h', Math.round(vv.height) + 'px');
  }
  function bindKeyboardAvoidance() {
    if (bindKeyboardAvoidance.done || !window.visualViewport) return;
    bindKeyboardAvoidance.done = true;
    window.visualViewport.addEventListener('resize', () => { if (open) fitToViewport(); });
    window.visualViewport.addEventListener('scroll', () => { if (open) fitToViewport(); });
  }

  function close() {
    if (!open) return;
    open = false;
    if (dom) { dom.shell.classList.add('hidden'); hideRules(); hideReport(); }
    document.body.classList.remove('pt-chat-open', 'pt-chat-docked');
    if (dom) dom.shell.classList.remove('docked');
    G.Chat.stopPolling();
    G.Chat.markRead(active);
    if (pausedByChat && G.Game && G.Game.state === 'paused') G.Game.togglePause();
    pausedByChat = false;
    updateEntry();
  }

  function setHidden(hidden) { G.Chat.setHidden(hidden); updateEntry(); }

  // ---------- report ----------

  function hideReport() { if (dom) { dom.report.classList.add('hidden'); dom.report.replaceChildren(); } }
  function showReport(message) {
    if (!dom) return;
    const my = ++reportSerial;
    dom.report.replaceChildren();
    const card = make('div', 'pt-chat-card box');
    card.appendChild(make('h3', null, T('reportTitle')));
    for (const reason of (G.Chat.config.reports && G.Chat.config.reports.reasons) || ['spam', 'abuse', 'link', 'other']) {
      const b = make('button', 'btn small', T('report.' + reason));
      b.type = 'button';
      b.onclick = async () => {
        if (my !== reportSerial) return;
        try {
          const out = await G.Chat.report(message.id, reason);
          setStatus(out && out.duplicate ? T('reportAlready') : T('reportSent'));
        } catch (e) {
          setStatus(e.code === 'self-report' ? T('reportSelf') : errorText(e.code, e.data), true);
        }
        hideReport();
      };
      card.appendChild(b);
    }
    const cancel = make('button', 'btn small ghost', T('close'));
    cancel.type = 'button'; cancel.onclick = hideReport; card.appendChild(cancel);
    dom.report.appendChild(card);
    dom.report.classList.remove('hidden');
  }

  // ---------- rules ----------

  function showRules() {
    if (!dom) return;
    dom.rules.replaceChildren();
    const card = make('div', 'pt-chat-card box');
    card.appendChild(make('h3', null, T('rulesTitle')));
    const ul = make('ul');
    for (let i = 1; i <= 4; i++) ul.appendChild(make('li', null, T('rules' + i)));
    card.appendChild(ul);
    const closeBtn = make('button', 'btn small', T('close'));
    closeBtn.type = 'button'; closeBtn.onclick = hideRules; card.appendChild(closeBtn);
    dom.rules.appendChild(card); dom.rules.classList.remove('hidden');
  }
  function hideRules() { if (dom) { dom.rules.classList.add('hidden'); dom.rules.replaceChildren(); } }

  // ---------- send ----------

  /* One message every 2 s at most. The Send control is disabled from the moment a send starts until the transport lock
     (js/net/chat.js sendWait) or a server retryAfterMs has passed; Enter while it is disabled does nothing, held-key
     repeat included; a failed send is shown to the player and is never retried here. */
  function unlockSend(extraMs = 0) {
    if (sendTimer) clearTimeout(sendTimer);
    const wait = Math.max(G.Chat.sendWait(), extraMs);
    const release = () => { sendTimer = null; if (dom) dom.send.disabled = !G.Chat.canPost || sending; };
    if (wait > 0) sendTimer = setTimeout(release, wait + 20); else release();
  }
  async function send() {
    if (sending || !dom || !G.Chat.canPost || dom.send.disabled || G.Chat.sendWait() > 0 || G.Chat.halted) return;
    const text = dom.input.value;
    if (!text.trim()) { setStatus(T('error.empty'), true); return; }
    dom.send.disabled = true; sending = true;
    let extra = 0;
    try {
      await G.Chat.send(text,active);
      dom.input.value = ''; updateCount(); setStatus(''); renderList(true); updateEntry();
    } catch (e) {
      setStatus(G.Chat.halted ? T('reload') : errorText(e.code, e.data), true);
      extra = e.code === 'rate' && Number(e.data && e.data.retryAfterMs) > 0 ? Number(e.data.retryAfterMs) : 0;   // a duplicate may be edited and sent again after the 2 s gap
    } finally {
      sending = false;
      unlockSend(extra);
    }
  }

  // ---------- menu entry and badge ----------

  function placeEntry() {
    const grid = document.querySelector('#scr-menu .mg-other .mg-grid') || document.querySelector('#scr-menu .menu-groups');
    if (!grid) return false;
    if (!entry) {
      // The tile is in index.html (data-go="chat"), so menu.js gives it its icon. Only a page served without it (an older
      // index.html beside this script) gets the tile built here, so chat stays reachable.
      entry = document.getElementById('chat-entry');
      if (!entry) {
        entry = make('button', 'menu-item pt-chat-entry');
        entry.type = 'button'; entry.hidden = true;
        const icon = make('span', 'mi-ico');
        icon.innerHTML = G.Icons && G.Icons.html ? G.Icons.html('bond', 26) : '';
        entry.append(icon, make('span', 'mg-label'), make('small', 'mg-sub'));
        grid.appendChild(entry);
      }
      const label = entry.querySelector('.mg-label'), sub = entry.querySelector('.mg-sub');
      if (label) label.textContent = T('title');
      if (sub) sub.textContent = T('subtitle');
      if (!entry.dataset.chatBound) { entry.dataset.chatBound = '1'; entry.addEventListener('click', () => openPanel('global')); }
    }
    return true;
  }

  function updateEntry() {
    if (!langLoaded) return;   // 1.45: no chat.* lookup before the lazy catalog is registered (stand 963a892a init throw)
    const enabled = G.Chat.enabled;
    if (entry) {
      const show = enabled && !prefs().hidden;
      if (lastRefresh && G.MenuTileCache) {            // the config has answered: remember what the account is shown
        if (show || !(G.Chat.config && G.Chat.config.offline)) typeof G.MenuTileCache.remember === 'function' && G.MenuTileCache.remember('chat', show);   // a failed config request is not an answer
        if (show && typeof G.MenuTileCache.rememberText === 'function') G.MenuTileCache.rememberText('chat', G.I18n && G.I18n.lang, T('title'), T('subtitle'));
      }
      entry.hidden = !show;
      entry.style.display = show ? '' : 'none';
      const sub = entry.querySelector('.mg-sub');
      const n = G.Chat.totalUnread();
      const on = G.Chat.online;
      if (sub) sub.textContent = G.Chat.halted ? T('reload') : n > 0 ? n + ' ' + T('new') : on !== null ? T('online', on) : T('subtitle');
    }
    updateWidget();
  }

  /* 1.45b (owner 18.11): top-left menu widget. A chat icon that opens the panel, with the live online number from the
     existing chat pulse (G.Chat.online, server/pt-chat.js pulse route) beside it. Lives inside #scr-menu, so it shows only
     with the menu; hidden whenever the menu tile is hidden (chat off, hidden in Settings). */
  let widget = null;
  function updateWidget() {
    const menu = document.getElementById('scr-menu');
    if (!menu) return;
    const show = G.Chat.enabled && !prefs().hidden;
    if (!widget) {
      if (!show) return;
      loadCss();
      widget = make('button', 'pt-chat-widget');
      widget.type = 'button'; widget.id = 'pt-chat-widget';
      const icon = make('span', 'pt-chat-widget-ico');
      icon.innerHTML = G.Icons && G.Icons.html ? G.Icons.html('bond', 22) : '';
      widget.append(icon, make('span', 'pt-chat-widget-label'), make('span', 'pt-chat-widget-online'));
      widget.addEventListener('click', () => openPanel('global'));
      menu.appendChild(widget);
    }
    widget.hidden = !show;
    const caption = G.L('hud.chatLabel');
    widget.querySelector('.pt-chat-widget-label').textContent = caption;
    widget.setAttribute('aria-label', caption);
    const on = G.Chat.online, n = G.Chat.totalUnread();
    const label = widget.querySelector('.pt-chat-widget-online');
    label.textContent = on === null ? '' : T('online', on);
    label.hidden = on === null;
    widget.classList.toggle('unread', n > 0);
  }


  // ---------- settings ----------

  function settingsRows(box) {
    const cfg = G.Chat.config || {};
    const days = (cfg.history && cfg.history.days) || 7;
    const messages = (cfg.history && cfg.history.messages) || 200;
    const p = prefs();
    const wrap = make('div', 'pt-chat-settings');
    wrap.id = 'pt-chat-settings';
    wrap.appendChild(make('h3', 'set-h', T('settings')));
    wrap.appendChild(make('p', 'sub', T('settingsHint', days, messages)));
    for (const channel of ['global', 'moments']) {
      const row = make('div', 'pt-chat-settings-row');
      row.appendChild(make('span', null, T('tab.' + channel)));
      const seg = make('span', 'seg');
      [['off', 0], ['quiet', 1], ['soft', 2], ['loud', 3]].forEach(([key, level]) => {
        const b = make('button', null, T('sound.' + key));
        b.type = 'button';
        b.classList.toggle('on', (p.sound[channel] ?? 0) === level);
        b.onclick = () => { G.Chat.setSound(channel, level); settingsRefresh(); };
        seg.appendChild(b);
      });
      row.appendChild(seg);
      wrap.appendChild(row);
    }
    wrap.appendChild(make('small', null, T('soundHint')));
    // Same switch as the Settings screen's own rows (js/ui/settings-ui.js toggle(): .set-row, .btn.small.switch, gold when on, Yes/No).
    const hideRow = make('div', 'set-row pt-chat-hide-row');
    const info = make('div', 'grow'); info.appendChild(make('b', null, T('hide')));
    const sw = make('button', 'btn small switch' + (p.hidden ? ' gold' : ''), G.L(p.hidden ? 'ui.873caab4d0' : 'ui.816c52fd2b'));
    sw.type = 'button'; sw.id = 'pt-chat-hide-switch'; sw.setAttribute('aria-pressed', p.hidden ? 'true' : 'false'); sw.setAttribute('aria-label', T('hide'));   // the visible Yes/No alone does not name the control
    sw.onclick = () => { setHidden(!p.hidden); };   // the 'prefs' event re-renders these rows (bindChatEvents -> settingsRefresh)
    hideRow.append(info, sw);
    wrap.appendChild(hideRow);
    // Hidden players: device-local, listed so the viewer can unhide them.
    wrap.appendChild(make('h3', 'set-h', T('hiddenTitle')));
    const names = G.Chat.hiddenNicks();
    if (!names.length) wrap.appendChild(make('p', 'sub', T('hiddenEmpty')));
    for (const name of names) {
      const row = make('div', 'pt-chat-settings-row pt-chat-hidden-row');
      const label = make('span', null, name); label.setAttribute('translate', 'no');
      const un = make('button', 'btn small ghost', T('unhide')); un.type = 'button';
      un.onclick = () => G.Chat.unhideNick(name);
      row.append(label, un); wrap.appendChild(row);
    }
    wrap.appendChild(make('small', null, T('hiddenHint')));
    box.appendChild(wrap);
    return wrap;
  }

  function settingsRefresh() {
    const old = document.getElementById('pt-chat-settings');
    const box = document.getElementById('set-sound');
    if (old) old.remove();
    if (box && G.Chat.enabled) settingsRows(box);
  }

  function injectSettings() {
    if (!G.Chat.enabled) return;
    const screen = document.getElementById('scr-settings');
    if (!screen || screen.classList.contains('hidden')) return;
    const box = document.getElementById('set-sound');
    if (!box) return;
    if (box.querySelector('#pt-chat-settings')) return;
    settingsRows(box);
  }

  function wrapSettings() {
    if (!G.SettingsUI || G.SettingsUI.__chatWrapped) return;
    const original = G.SettingsUI.open;
    G.SettingsUI.open = function (...args) {
      const out = original.apply(this, args);
      setTimeout(injectSettings, 0);
      return out;
    };
    G.SettingsUI.__chatWrapped = true;
    if (settingsObserver) settingsObserver.disconnect();
    const screen = document.getElementById('scr-settings');
    if (screen && typeof MutationObserver === 'function') {
      settingsObserver = new MutationObserver(() => { if (!screen.classList.contains('hidden')) injectSettings(); });
      settingsObserver.observe(screen, { childList: true, subtree: true });
    }
  }

  // ---------- input and lifecycle ----------

  function canOpenFromRun() {
    if (!G.Chat.enabled || open) return false;
    if (!G.Game || G.Game.state !== 'playing') return false;
    if (G.Judgment && G.Judgment.cinematic) return false;
    if (G.SettingsUI && G.SettingsUI.isOpen) return false;
    if (['scr-levelup', 'scr-item', 'scr-bond', 'scr-pause', 'scr-pick'].some(id => G.UI && G.UI.isOpen(id))) return false;
    return true;
  }

  function bindKeys() {
    if (bindKeys.done) return;
    bindKeys.done = true;
    addEventListener('keydown', e => {
      if (!open) {
        if (e.key === 'Enter' && !e.repeat && canOpenFromRun() && !isEditable(e.target)) {
          e.preventDefault(); e.stopImmediatePropagation();
          openPanel('global');
        }
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
      if (e.key === 'Tab') return;                  // keep keyboard navigation and focus inside the panel
      if (dom && e.target === dom.input && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) send(); return;   // a held key never sends twice
      }
      // Every other key belongs to the chat while it is open: the game must not move or pause behind it.
      e.stopImmediatePropagation();
    }, true);
  }

  function onIncoming({ channel, messages }) {
    if (!messages || !messages.length) return;
    if (open && channel === active) {
      G.Chat.markRead(channel);
      renderList();
      renderTabs(); updateEntry();
      return;
    }
    if (!open) G.Chat.notify(channel, messages.length);
    renderTabs(); updateEntry();
  }

  // One discovery run at a time: every server or cloud event used to start another (and resetAccess made the running one stale).
  // again=true (a real identity change): resetAccess made the running discovery stale, so one more run follows it; plain events just share it.
  let refreshRun = null, refreshAgain = false;
  function refresh(again = false) {
    if (refreshRun) { if (again) refreshAgain = true; return refreshRun; }
    refreshRun = refreshOnce().finally(() => { refreshRun = null; if (refreshAgain) { refreshAgain = false; refresh().catch(() => {}); } });
    return refreshRun;
  }
  // First paint: the tile the last answer showed, with the text of the same language, is shown before the config request and the lazily
  // loaded chat catalog arrive. Visibility only; refresh() confirms or hides it.
  function showCachedEntry() {
    const cache = G.MenuTileCache, e = document.getElementById('chat-entry');
    // Only the complete owner-aware contract may vouch for a tile; an older unowned cache module lacks cachedText/rememberText/watch.
    const aware = !!cache && ['cachedVisible', 'cachedText', 'rememberText', 'watch'].every(k => typeof cache[k] === 'function');
    const text = aware && G.Server && G.Server.on && cache.cachedVisible('chat') === true ? cache.cachedText('chat', G.I18n && G.I18n.lang) : null;
    if (!text || !e) {
      // Fail closed (settled unknown/other owner, legacy cache): a tile shown only from the cache is hidden until the real config answer shows it.
      if (e && !entry) { e.hidden = true; e.style.display = 'none'; }
      return;
    }
    const label = e.querySelector('.mg-label'), sub = e.querySelector('.mg-sub');
    if (label && !label.textContent) label.textContent = text.title;
    if (sub && !sub.textContent) sub.textContent = text.sub;
    if (!e.dataset.chatBound) { e.dataset.chatBound = '1'; e.addEventListener('click', () => openPanel('global')); }
    e.hidden = false; e.style.display = '';
  }
  async function refreshOnce() {
    await G.Chat.refresh(true);
    lastRefresh = Date.now();
    if (!G.Chat.enabled) { updateEntry(); return; }
    await loadLang(); if (!G.Chat.enabled) return; loadCss(); ensureDom(); placeEntry();
    activate();
    wrapSettings(); updateEntry();
    if (open) { renderTabs(); renderComposer(); }
  }

  async function init() {
    if (inited) return;
    inited = true;
    const identity = G.MenuTileCache && G.MenuTileCache.watch ? G.MenuTileCache.watch() : null;
    const rediscover = () => {
      const changed = identity ? identity() : true;
      showCachedEntry();
      // The first updateEntry ran before the account answer, so remember() had no owner key and wrote nothing: write it once the key is known.
      if (entry && G.Chat.enabled && G.Server && G.Server.historyKey && G.Server.historyKey()) updateEntry();
      if (!changed && (refreshRun || entry)) return;   // the same account, a discovery running or done: not a new access epoch
      if (changed) G.Chat.resetAccess();
      refresh(changed).catch(() => {});
    };
    if (G.Server && typeof G.Server.listen === 'function') G.Server.listen(rediscover);
    if (G.Cloud && typeof G.Cloud.on === 'function') G.Cloud.on(rediscover);
    if (G.MenuUI && G.MenuUI.open && !G.MenuUI.__chatWrapped) {
      const original = G.MenuUI.open;
      G.MenuUI.open = function (...args) { const out = original.apply(this, args); refresh().catch(() => {}); return out; };
      G.MenuUI.__chatWrapped = true;
    }
    bindChatEvents();
    await refresh();
  }

  function activate() {
    if (activate.done) return;
    activate.done = true;
    let tries = 0;
    const place = () => { tries++; if (!placeEntry() && tries < 20) setTimeout(place, 500); };
    place();
    bindKeys(); wrapSettings(); updateEntry();
    bindChatEvents();
    if (clockTimer) clearInterval(clockTimer);
    clockTimer = setInterval(() => { if (open) renderList(); }, 60000);

  }

  function boot() {
    if (typeof document === 'undefined') return;
    if (typeof window !== 'undefined' && window.PT_FOREIGN_FRAME) return;
    showCachedEntry();
    // The sign-in events can come before the 1.2 s init timer: show the cached tile on them as well.
    if (G.Server && typeof G.Server.listen === 'function') G.Server.listen(showCachedEntry);
    if (G.Cloud && typeof G.Cloud.on === 'function') G.Cloud.on(showCachedEntry);
    setTimeout(() => { init().catch(() => {}); }, 1200);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  G.PanelSwitch?.register('chat', { isOpen: () => open, hide: close });   // close() only hides the view and stops polling; a send in flight is not cancelled
  return {
    init, refresh, open: openPanel, close, get isOpen() { return open; },
    loadLang, loadCss, select, errorText, momentText
  };
})();
