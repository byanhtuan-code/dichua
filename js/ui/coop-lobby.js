/* Optional lobby. attach(session) is an explicit integration seam; this module never enables co-op or opens a room on load. */
G.CoopUI = (() => {
  const CODE = /^[A-F0-9]{12}$/;
  const cleanCode = value => typeof value === 'string' ? value.trim().toUpperCase() : '';
  const L = (key, ...args) => G.L('coop.ui.' + key, ...args);
  let current = null;

  function invitation(code, miniAppUrl, webUrl = location.origin + location.pathname) {
    code = cleanCode(code);
    if (!CODE.test(code)) throw new Error('Invalid room code');
    const url = new URL(miniAppUrl || webUrl);
    if (miniAppUrl) {
      if (url.protocol !== 'https:' || url.hostname !== 't.me' || !/^\/[A-Za-z0-9_]{5,32}(?:\/[A-Za-z0-9_]{1,64})?\/?$/.test(url.pathname) || url.username || url.password || url.port) throw new Error('Invalid Mini App URL');
      url.search = ''; url.hash = '';
      url.searchParams.set('startapp', 'coop_' + code);
    } else {
      if (url.origin !== location.origin || !['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid invitation origin');
      url.search = ''; url.hash = '';
      url.searchParams.set('coop', code);
    }
    return url.href;
  }
  function incomingCode(startParam = G.TG?.startParam || '', search = location.search) {
    const raw = /^coop_([a-f0-9]{12})$/i.exec(startParam)?.[1] || new URLSearchParams(search).get('coop');
    const code = cleanCode(raw);
    return CODE.test(code) ? code : '';
  }
  function element(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function attach(session) {
    if (!session || typeof session.snapshot !== 'function' || typeof session.on !== 'function') throw new TypeError('CoopUI requires snapshot() and on(event, callback)');
    if (current) current.destroy();
    const root = element('section', 'pt-coop');
    root.setAttribute('role', 'region'); root.setAttribute('aria-label', L('title'));
    const mount = session.mount || document.body;
    mount.append(root);
    let destroyed = false, busy = false, loading = false, friends = [], friendsError = '', notice = '', draft = incomingCode();
    let roomId = null, invited = new Set(), request = 0, ended = false, listVersion = null, viewBusy = false;
    let uiGeneration = null;
    const off = [];
    const store = session.preferenceStore || G.DB;
    const get = () => session.snapshot() || {};
    const spectator = G.CoopUISpectator.create(() => { const s = get(); return ended || s.signedIn !== true ? { phase: 'ended' } : s; });
    const v1 = typeof session.lobby === 'function' && G.CoopUIV1 ? G.CoopUIV1.create(session, render) : null;
    const releaseRender = v1 && G.CoopUIRender ? G.CoopUIRender.attach(session) : null;
    const say = key => { notice = L(key); if (!destroyed) render(); };
    function button(key, fn, disabled = false, focus = key) {
      const b = element('button', 'pt-coop-button', L(key));
      const command = { create: 'createRoom', join: 'joinRoom', leave: 'leaveRoom', invite: 'inviteFriend' }[key];
      b.type = 'button'; b.disabled = disabled || !!(v1 && command && !v1.can(command)); b.dataset.focus = focus; b.onclick = fn;
      return b;
    }
    function status(member) {
      if (['ok', 'poor', 'reconnecting', 'left', 'down', 'unknown'].includes(member.status)) return member.status;
      return 'unknown';
    }
    /* The roster status vocabulary stays the connectivity enum plus 'down'; the label for a fallen
       teammate is the existing remaining-lifetime string, never a missing dictionary key. */
    function statusLabel(member, state) {
      if (state !== 'down') return L(state);
      const left = member.player && Number.isFinite(member.player.reviveT) && member.player.reviveT >= 0 ? member.player.reviveT : null;
      return left === null ? L('unknown') : L('downLeft', Math.ceil(left));
    }
    async function action(method, arg, done) {
      if (destroyed || busy || typeof session[method] !== 'function' || v1 && !v1.can(method)) return;
      busy = true; notice = ''; render();
      try {
        const result = await session[method](arg);
        if (result === false || result?.ok === false) {
          const error = new Error('Session action refused');
          error.code = typeof result?.error === 'string' ? result.error : result?.error?.code;
          error.reloadRequired = result?.error?.reloadRequired === true; throw error;
        }
        if (!destroyed && done) done(result);
      } catch (e) {
        if (!destroyed) notice = e.reloadRequired && v1 ? G.L('coop.updateRequired') : L(method === 'inviteFriend' && e.code === 'invite-target-stale' ? 'inviteStale' : e.code === 'direct-unavailable' ? 'directUnavailable' : 'error');
      }
      finally { if (!destroyed) { busy = false; render(); } }
    }
    async function refreshFriends() {
      if (destroyed || loading || get().signedIn !== true) return;
      const serial = ++request;
      loading = true; friendsError = ''; render();
      try {
        // Use the current account's first-party list, never the legacy social backend.
        const bound = typeof session.listFriends === 'function';
        const r = await (bound ? session.listFriends() : G.Server.friends());
        if (destroyed || serial !== request) return;
        if (!r.ok || !Array.isArray(r.body?.friends)) throw Object.assign(new Error('Friends unavailable'), { code: r.error?.code || (r.status === 401 ? 'signed-out' : null) });
        if (bound && (typeof r.listVersion !== 'string' || !/^[a-f0-9]{32}$/.test(r.listVersion))) throw new Error('Invalid friend list version');
        const names = new Set();
        friends = [];
        for (const row of r.body.friends) {
          const nick = row?.nick;
          if (typeof nick !== 'string' || names.has(nick)) continue;
          names.add(nick);
          // Invitations target the account uid, never the displayed nick; a row without one stays listed
          // but cannot be invited (the lobby disables exactly that row).
          friends.push({ nick, uid: typeof row?.uid === 'string' && row.uid ? row.uid : null });
          if (friends.length === 100) break;
        }
        listVersion = bound ? r.listVersion : null;
      } catch (e) { if (!destroyed && serial === request) { friends = []; listVersion = null; friendsError = L(e.code === 'signed-out' ? 'signIn' : 'friendsError'); } }
      finally { if (!destroyed && serial === request) { loading = false; render(); } }
    }
    async function copy(text, success) {
      try { await navigator.clipboard.writeText(text); if (!destroyed) say(success); }
      catch (e) { if (!destroyed) say('copyError'); }
    }
    async function share(code) {
      if (busy || destroyed) return;
      try {
        const mini = session.telegramMiniAppUrl || (G.TG?.active && G.TG.active() ? G.TG.SHARE_URL : '');
        const url = invitation(code, mini, session.inviteBaseUrl);
        if (mini && window.Telegram?.WebApp?.openTelegramLink) {
          window.Telegram.WebApp.openTelegramLink('https://t.me/share/url?' + new URLSearchParams({ url, text: L('shareText', code) }));
        } else if (navigator.share) {
          await navigator.share({ title: L('title'), text: L('shareText', code), url });
        } else await copy(url, 'linkCopied');
      } catch (e) { if (!destroyed && e.name !== 'AbortError') say('shareError'); }
    }
    async function cycle(dir) {
      if (destroyed || viewBusy || get().view?.pending || typeof session.requestView !== 'function') return;
      const requested = spectator[dir]();
      viewBusy = true; notice = ''; render();
      try {
        const result = await session.requestView(requested === spectator.SELF ? null : requested);
        if (!destroyed && result?.ok !== true) notice = L('viewError');
      } catch (e) { if (!destroyed) notice = L('viewError'); }
      finally { if (!destroyed) { viewBusy = false; render(); } }
    }
    function render() {
      if (destroyed) return;
      const focus = root.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
      const cursor = focus === 'code' ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
      const s = get(), signedIn = s.signedIn === true, room = signedIn && !ended ? s.room : null;
      if (v1) {
        const context = v1.context();
        if (uiGeneration !== context.generation) {
          uiGeneration = context.generation; request++; loading = false; friends = []; listVersion = null; invited = new Set();
          const generation = uiGeneration;
          if (context.signedIn && generation) Promise.resolve().then(() => { if (!destroyed && uiGeneration === generation) refreshFriends(); });
        }
      }
      const playing = s.phase === 'playing' && !ended;
      if (s.view) spectator.select(s.view.requested);
      if ((room?.id || null) !== roomId) { roomId = room?.id || null; invited = new Set(); }
      if (!signedIn) { friends = []; listVersion = null; request++; loading = false; }
      const code = cleanCode(room?.code);
      const shownVersion = listVersion;
      const canInvite = !!room && room.host === s.local?.uid && !playing && !busy && !!shownVersion;
      root.replaceChildren(); root.dataset.phase = ended ? 'ended' : s.phase || 'lobby';
      root.setAttribute('aria-busy', String(busy || viewBusy || s.view?.pending === true));
      const head = element('header', 'pt-coop-header');
      const titles = element('div'); titles.append(element('h2', '', L('title')), element('p', 'pt-coop-sub', L('subtitle')));
      head.append(titles);
      if (room) head.append(button('leave', () => action('leaveRoom'), busy || typeof session.leaveRoom !== 'function'));
      // Without a room the lobby is a window over the menu (css/coop-ui.css): Close takes it away (the shared Close word).
      else { const close = element('button', 'pt-coop-button pt-coop-close', G.L('link.close')); close.type = 'button'; close.dataset.focus = 'close'; close.onclick = destroy; head.append(close); }
      root.append(head);
      if (!signedIn) root.append(element('p', 'pt-coop-note', L('signIn')));
      if (signedIn && s.turnAvailable === false) root.append(element('p', 'pt-coop-note', L('turnUnavailable')));
      const grid = element('div', 'pt-coop-grid');
      const team = element('div', 'pt-coop-panel');
      const teamHead = element('div', 'pt-coop-line');
      const members = Array.isArray(s.members) ? s.members.slice(0, 4) : [];
      const summary = v1 ? v1.rosterSummary() : { count: room ? members.filter(m => m.status !== 'left').length : 0, capacity: Math.min(4, Math.max(2, room?.maxPlayers || 4)) };
      teamHead.append(element('h3', '', L('team')), element('span', 'pt-coop-sub', L('slots', summary.count, summary.capacity)));
      team.append(teamHead);
      if (!room) {
        team.append(element('p', 'pt-coop-note', L(ended ? 'closed' : 'noRoom')));
        const limit = G.CoopUIProvider && typeof G.CoopUIProvider.playerLimit === 'function' ? G.CoopUIProvider.playerLimit() : 4;
        if (limit === 3) team.append(element('p', 'pt-coop-sub', L('phoneHostLimit')));
        team.append(button('create', () => action('createRoom', undefined, () => { ended = false; }), busy || !signedIn || typeof session.createRoom !== 'function'));
        const form = element('form', 'pt-coop-join');
        const label = element('label', '', L('code'));
        const input = element('input', 'pt-coop-input');
        input.type = 'text'; input.value = draft; input.maxLength = 12; input.autocomplete = 'off'; input.spellcheck = false;
        input.setAttribute('autocapitalize', 'characters'); input.setAttribute('aria-label', L('code'));
        input.placeholder = L('codeHint'); input.dataset.focus = 'code'; input.translate = false;
        input.disabled = busy || !signedIn;
        input.oninput = () => { draft = input.value; };
        label.append(input); form.append(label);
        const join = button('join', () => {}, busy || !signedIn || typeof session.joinRoom !== 'function'); join.type = 'submit';
        form.append(join); form.onsubmit = e => {
          e.preventDefault(); const entered = cleanCode(draft);
          if (!CODE.test(entered)) { say('invalidCode'); root.querySelector('input')?.focus(); return; }
          action('joinRoom', entered, () => { ended = false; });
        };
        team.append(form);
      } else {
        const roomCode = element('div', 'pt-coop-code'); roomCode.append(element('span', 'pt-coop-sub', L('code')));
        const value = element('input', 'pt-coop-input'); value.readOnly = true; value.value = CODE.test(code) ? code : '';
        value.setAttribute('aria-label', L('code')); value.translate = false; value.dataset.focus = 'room-code';
        roomCode.append(value);
        const controls = element('div', 'pt-coop-actions');
        controls.append(button('copy', () => copy(code, 'copied'), !CODE.test(code)), button('share', () => share(code), !CODE.test(code)));
        roomCode.append(controls); team.append(roomCode);
        const list = element('ul', 'pt-coop-members');
        for (const m of members) {
          const isLocal = m.uid === s.local?.uid, state = status(m);
          const row = element('li', 'pt-coop-member'); row.dataset.status = state; row.dataset.uid = m.uid;
          const who = element('div', 'pt-coop-who');
          const name = element('b', '', m.name || L('player')); name.translate = false;
          // C10: this uid is the server room account id, not a Firebase display name; the badge module filters it.
          if (typeof m.uid === 'string' && m.uid) name.dataset.top3Uid = m.uid; who.append(name);
          const tags = [isLocal ? L('you') : '', m.uid === room.host ? L('host') : ''].filter(Boolean);
          if (tags.length) who.append(element('small', 'pt-coop-sub', tags.join(' · ')));
          const info = element('div', 'pt-coop-connection');
          info.append(element('span', 'pt-coop-status', statusLabel(m, state)));
          if (m.viaTurn === true && ['ok', 'poor'].includes(state)) info.append(element('small', 'pt-coop-sub', L('turn')));
          row.append(who, info); list.append(row);
        }
        if (v1) v1.renderRoster(team); else team.append(list);
        // C10: refresh on every visible render, with or without a roster rebuild; the module reconciles null/replace.
        if (G.Top3Badge) G.Top3Badge.decorateUids(team, members);
      }
      const side = element('div', 'pt-coop-panel');
      const friendsHead = element('div', 'pt-coop-line');
      friendsHead.append(element('h3', '', L('friends')), button('refresh', refreshFriends, loading || !signedIn)); side.append(friendsHead);
      if (room && room.host !== s.local?.uid) side.append(element('p', 'pt-coop-sub', L('hostInvite')));
      if (room && signedIn && !playing && !shownVersion && !loading) side.append(element('p', 'pt-coop-sub', L('inviteUnavailable')));
      if (room && signedIn && !playing && !loading && shownVersion && friends.length && !friends.some(f => !!f.uid)) {
        side.append(element('p', 'pt-coop-sub', L('inviteUnavailable')));
      }
      if (loading || friendsError || !friends.length) side.append(element('p', 'pt-coop-note', loading ? L('loading') : friendsError || L('noFriends')));
      const list = element('ul', 'pt-coop-friends');
      for (const f of friends) {
        const nick = f.nick;
        const row = element('li', 'pt-coop-friend'), name = element('b', '', nick); name.translate = false;
        const invitationKey = shownVersion + ':' + (f.uid || nick), sent = invited.has(invitationKey);
        row.append(name, button(sent ? 'invited' : 'invite', () => {
          const id = roomId, uid = f.uid;
          if (!uid) { say('inviteUnavailable'); return; }
          action('inviteFriend', { uid, listVersion: shownVersion }, () => { if (roomId === id) invited.add(invitationKey); });
        }, sent || !canInvite || !f.uid || typeof session.inviteFriend !== 'function', 'friend:' + nick));
        list.append(row);
      }
      side.append(list); grid.append(team, side); root.append(grid);
      const effects = element('fieldset', 'pt-coop-effects'); effects.append(element('legend', '', L('effects')));
      for (const n of G.CoopUIPreferences.VALUES) {
        const label = element('label', 'pt-coop-choice');
        const radio = element('input'); radio.type = 'radio'; radio.name = 'coop-effects'; radio.value = String(n);
        radio.checked = G.CoopUIPreferences.read(store?.save) === n; radio.dataset.focus = 'effects:' + n;
        radio.disabled = !store?.save || busy;
        radio.onchange = () => say(G.CoopUIPreferences.write(n, store) ? 'saved' : 'saveError');
        label.append(radio, document.createTextNode(L('percent', n))); effects.append(label);
      }
      effects.append(element('small', 'pt-coop-sub', L('effectsHint'))); root.append(effects);
      const watch = element('div', 'pt-coop-watch'); watch.hidden = !spectator.active();
      if (!watch.hidden) {
        const u = spectator.acceptedSubject(), name = members.find(m => m.uid === u)?.name || L('player');
        watch.append(element('p', 'pt-coop-sub', L('fallen')));
        const controls = element('div', 'pt-coop-actions');
        const viewDisabled = spectator.candidates().length < 2 || viewBusy || s.view?.pending === true || typeof session.requestView !== 'function';
        controls.append(button('previous', () => cycle('prev'), viewDisabled),
          element('b', '', u === 'self' ? L('watchingSelf') : L('watching', name)),
          button('next', () => cycle('next'), viewDisabled)); watch.append(controls);
        if (viewBusy || s.view?.pending === true) watch.append(element('p', 'pt-coop-sub pt-coop-view-pending', L('viewPending')));
      }
      root.append(watch);
      if (v1) v1.render(root);
      const message = element('p', 'pt-coop-message', busy ? L('busy') : notice); message.setAttribute('role', 'status');
      root.append(message);
      if (focus) {
        const target = [...root.querySelectorAll('[data-focus]')].find(e => e.dataset.focus === focus);
        if (target && !target.disabled) { target.focus({ preventScroll: true }); if (cursor) target.setSelectionRange(...cursor); }
      }
    }
    function destroy() {
      if (destroyed) return;
      destroyed = true; request++; spectator.reset();
      if (v1) v1.destroy();
      if (releaseRender) releaseRender();
      if (typeof session.destroy === 'function') session.destroy();
      for (const fn of off) { try { fn(); } catch (e) { /* Continue releasing the other subscriptions. */ } }
      pressed = null; if (typeof document.removeEventListener === 'function') for (const type of ['pointerup', 'pointercancel', 'pointermove']) document.removeEventListener(type, onDocPointer);
      root.remove(); if (current === handle) current = null;
    }
    const handle = { root, spectator, refresh: render, destroy, allyEffectsAlpha: () => G.CoopUIPreferences.alpha(store?.save) };
    /* render() replaces every control (root.replaceChildren), including the Ready button the player is pressing. A tap whose press landed on a button that a
       render removed before the release never becomes a click on the rebuilt button, so the tap is lost. The rescue activates the rebuilt button ONCE, only for the
       same gesture: the same primary pointer (pointerId, primary button), released within TAP_MAX_MS without moving more than SLOP_PX or scrolling, on a rebuilt button
       with the same data-focus AND the same intended action (data-intent: Ready is not Not ready), and only while the lobby identity the press started in is unchanged
       (session generation, room, local account). A normal tap (the pressed node is still in the page) is untouched: the browser's own click runs, so nothing fires twice.
       Any cancel, a release outside the lobby, a scroll or a new press ends the remembered press. */
    const TAP_MAX_MS = 1500, SLOP_PX = 12;
    let pressed = null;
    const pressTarget = e => (e && e.target && typeof e.target.closest === 'function' ? e.target.closest('button[data-focus]') : null);
    const stamp = e => (e && Number.isFinite(e.timeStamp) ? e.timeStamp : 0);
    const primary = e => !!e && e.button === 0 && e.isPrimary !== false;
    const ownership = () => ({ generation: v1 ? v1.generation : null, room: roomId, uid: get().local?.uid ?? null });
    const sameOwner = (a, b) => a.generation === b.generation && a.room === b.room && a.uid === b.uid;
    const clearPress = () => { pressed = null; };
    root.addEventListener('pointerdown', e => {
      const b = pressTarget(e);
      pressed = b && !b.disabled && primary(e)
        ? { node: b, focus: b.dataset.focus, intent: b.dataset.intent ?? null, id: e.pointerId, x: e.clientX, y: e.clientY, at: stamp(e), owner: ownership() } : null;
    });
    root.addEventListener('scroll', clearPress, true);                  // the card or any list inside it scrolled: a scroll is not a tap
    root.addEventListener('pointerup', e => {
      const p = pressed; pressed = null;
      if (!p || e.pointerId !== p.id || !primary(e) || stamp(e) - p.at > TAP_MAX_MS) return;
      if (p.node.isConnected !== false) return;
      const b = pressTarget(e);
      if (!b || b === p.node || b.disabled || b.dataset.focus !== p.focus || (b.dataset.intent ?? null) !== p.intent) return;
      if (!sameOwner(p.owner, ownership())) return;
      b.click();
    });
    // The document sees every pointer event of the page, inside the lobby too (bubble phase): a release or cancel anywhere ends the gesture (no stale press survives for an unrelated
    // later release, including a release outside the lobby), and movement beyond the slop cancels it.
    const onDocPointer = e => {
      if (!pressed || e.pointerId !== pressed.id) return;
      if (e.type === 'pointermove') { if (Math.hypot((e.clientX ?? pressed.x) - pressed.x, (e.clientY ?? pressed.y) - pressed.y) > SLOP_PX) pressed = null; }
      else pressed = null;
    };
    const docEvents = ['pointerup', 'pointercancel', 'pointermove'];
    if (typeof document.addEventListener === 'function') for (const type of docEvents) document.addEventListener(type, onDocPointer);
    try {
      for (const type of ['members', 'status', 'reconnecting', 'end']) {
        const fn = session.on(type, () => { if (destroyed) return; if (type === 'end') { ended = true; spectator.reset(); } render(); });
        if (typeof fn !== 'function') throw new TypeError('CoopUI subscription must return an unsubscribe function');
        off.push(fn);
      }
      render(); current = handle;
      if (get().signedIn === true) refreshFriends();
      return handle;
    } catch (e) { destroy(); throw e; }
  }
  /* The mounted handle, for readers that need the live spectator without overwriting this module.
     Integrators must use G.CoopUI.handle() (or G.CoopUIRender.session()), never assign to G.CoopUI. */
  return { attach, invitation, incomingCode, handle: () => current };
})();
