/* R2 read-only presentation and semantic controls. No simulation or network authority lives here. */
G.CoopUIV1 = (() => {
  const KINDS = ['help', 'boss', 'chest', 'here'], STATES = ['alive', 'down', 'out', 'spectating'];
  const L = (k, ...a) => G.L('coop.ui.' + k, ...a);
  // Matchmaking v1 copy lives under its own prefix (MM5 territory); this module only renders the twelve keys.
  const MM = (k, ...a) => G.L('coop.mm.' + k, ...a);
  const MM_KEYS = ['find', 'normal', 'advanced', 'searching', 'waiting', 'cancel', 'found', 'noOneFound',
    'timeout', 'createOpen', 'expanded', 'disabled'];
  const token = x => typeof x === 'string' && x.length > 0 ? x : null;
  const num = x => typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null;
  const val = x => num(x) === null ? '—' : String(Math.round(x));
  const sec = x => num(x) === null ? '—' : L('seconds', Math.ceil(x));
  function call(provider, key) { try { return typeof provider?.[key] === 'function' ? provider[key]() : null; } catch (e) { return null; } }
  function view() {
    const v = call(G.Coop, 'view') || {}, seen = new Set(), players = [];
    for (const p of Array.isArray(v.players) ? v.players.slice(0, 4) : []) {
      if (!p || !token(p.id) || seen.has(p.id)) continue;
      seen.add(p.id);
      players.push({ id: p.id, name: typeof p.name === 'string' ? p.name.slice(0, 80) : '', dex: Number.isSafeInteger(p.dex) && p.dex > 0 ? p.dex : null,
        level: num(p.level), hp: num(p.hp), hpMax: num(p.hpMax), state: STATES.includes(p.state) ? p.state : null,
        reviveT: num(p.reviveT) !== null && p.reviveT <= 30 ? p.reviveT : null, ping: num(p.ping), ready: typeof p.ready === 'boolean' ? p.ready : null });
    }
    const pings = (Array.isArray(v.pings) ? v.pings.slice(0, 32) : []).filter(p => p && KINDS.includes(p.kind) &&
      Number.isFinite(p.x) && Number.isFinite(p.y) && num(p.ttl) !== null && p.ttl > 0 && p.ttl <= 6 && seen.has(p.from)).map(p => ({ ...p }));
    return { me: seen.has(v.me) ? v.me : null, players, pings, pause: v.pause || {}, link: v.link || {} };
  }
  function acceptedResults(raw, generation) {
    if (!raw || !Array.isArray(raw.players) || raw.players.length < 1 || raw.players.length > 4 || !raw.totals) return null;
    // Beta-0 host-final (REPORT-DS-SERVER-01 §5.2) has no server-accepted runId/generation; the T7 shape does.
    const beta0 = raw.mode === 'beta0-host' && raw.status === 'host-final';
    const t7 = raw.mode === 'server-t7' && raw.status === 'accepted' && token(raw.generation) && raw.generation === generation && token(raw.runId);
    const legacy = raw.status === 'accepted' && token(raw.generation) && raw.generation === generation && token(raw.runId);
    if (!beta0 && !t7 && !legacy) return null;
    const keys = ['damage', 'kos', 'revives', 'downs', 'activeMs'], seen = new Set();
    for (const p of raw.players) {
      if (!p || !token(p.id) || seen.has(p.id) || keys.some(k => num(p[k]) === null) || num(p.damageShare) === null || p.damageShare > 1 || num(p.dps) === null) return null;
      if (p.bestMove !== null && (!p.bestMove || !token(p.bestMove.id) || num(p.bestMove.damage) === null || p.bestMove.damage > p.damage)) return null;
      seen.add(p.id);
    }
    if (keys.some(k => num(raw.totals[k]) === null)) return null;
    return raw;
  }
  const knownErrors = new Set(['version', 'build-mismatch', 'build-unavailable']);
  /* Start run answered every refusal with one generic line, so a report from a device could not say which step or
     which answer ended it (rc Preview 9, owner item: "That action could not be completed" at Start run). Each code
     the start path can produce now names its cause with a string every catalog carries; only the two refusals below
     needed new copy (C2 glue P9-3: coop.ui.pendingLimit, coop.ui.journalUnavailable). The generic line stays for a code
     nobody has named yet, and the exact code always travels in Copy diagnostics (`start=`) and the Console. */
  const START_ERRORS = {
    'not-ready': 'coop.ui.notReady',
    // Peers' links are still finishing their rate handshake: the wait is a reconnection, not a failure.
    'peers-connecting': 'coop.ui.reconnecting',
    // A teammate on another build cannot join a mega start: the page itself has to be updated.
    'mega-version': 'coop.updateRequired',
    // The room or its prepared run changed underneath the press (someone joined, left or readied): try again. The old
    // copy said "Refresh before joining", which a host who is already in the room cannot act on.
    'lobby-stale': 'coop.ui.error',
    'mega-run-stale': 'coop.ui.error',
    'run-mismatch': 'coop.ui.error',
    'start-time': 'coop.ui.error',
    'run-in-progress': 'coop.ui.error',
    'already-in-room': 'coop.ui.error',
    'host-only': 'coop.ui.error',
    'no-room': 'coop.ui.closed',
    'mega-schema': 'coop.updateRequired',
    'identity': 'coop.ui.signIn',
    'profile-required': 'coop.ui.signIn',
    'signed-out': 'coop.ui.signIn',
    // P9-3: five unfinished runs of this save hold the journal slots; abandoned ones are cancelled, the rest expire.
    'pending-limit': 'coop.ui.pendingLimit',
    // The native run journal did not confirm the start (storage, selector or binding): the press can be repeated.
    'mega-journal-unavailable': 'coop.ui.journalUnavailable',
    // No relay and no direct link at all: the attempt cannot start in this network. The panel says what to try
    // instead of an endless "Reconnecting"; the room was released before this answer.
    'direct-unavailable': 'coop.ui.directUnavailable'
  };
  /* `action` is the command that answered: only Start run carries the step-specific copy above. */
  function errorKey(error, action) {
    if (['signed-out', 'identity', 'profile-required'].includes(error?.code)) return 'coop.ui.signIn';
    if (error?.code === 'room-in-run') return 'coop.ui.roomInRun';
    if (error?.reloadRequired === true || knownErrors.has(error?.code)) return 'coop.updateRequired';
    return (action === 'startRun' && START_ERRORS[error?.code]) || 'coop.ui.error';
  }
  function create(session, refresh) {
    let generation = null, serial = 0, pending = false, notice = '', rows = [], cursor = null, stale = false, destroyed = false;
    // Matchmaking v1: one search state at a time. `choice` is the D3 variant picker, `attempt` the token of
    // the search this panel started (a cancelled or older answer never writes the panel), `mmNotice` the
    // one tail the server's answer earned ('found' | 'noOneFound' | 'timeout' | 'disabled').
    let choice = false, attempt = null, mmNotice = null, tick = null;
    const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
    const lobby = () => call(session, 'lobby') || {};
    const allowed = (l, name) => l.signedIn === true && !!token(l.generation) && l.permissions?.[name] === true && typeof session[name] === 'function';
    function sync(l) {
      const next = token(l.generation);
      if (generation !== next) { generation = next; serial++; pending = false; notice = ''; rows = []; cursor = null; stale = false; choice = false; attempt = null; mmNotice = null; stopTick(); }
    }
    async function act(name, arg, done) {
      const l = lobby(); sync(l);
      if (destroyed || pending || !allowed(l, name)) return;
      const gen = generation, request = ++serial; pending = true; notice = ''; refresh();
      try {
        const r = await session[name](arg);
        sync(lobby()); if (destroyed || gen !== generation || request !== serial) return;
        // A locked account is not an error line: the panel shows its own room and the one way out instead.
        const quiet = r?.error?.code === 'room-in-run';
        if (r?.ok !== true) { if (name === 'listOpenRooms' || name === 'joinOpenRoom') stale = true; notice = quiet ? '' : G.L(errorKey(r?.error, name)); }
        else if (done) done(r.body);
      } catch (e) { if (!destroyed && gen === generation && request === serial) { stale = name === 'listOpenRooms' || name === 'joinOpenRoom' || stale; notice = L('error'); } }
      finally { if (!destroyed && gen === generation && request === serial) { pending = false; refresh(); } }
    }
    function button(l, label, name, arg, disabled = false) {
      const e = el('button', L(label), 'pt-coop-button'); e.type = 'button';
      e.disabled = pending || disabled || !allowed(l, name); e.dataset.focus = 'v1:' + name + ':' + (typeof arg === 'string' ? arg : '');
      // Capture this generation and primitive arguments; a detached action cannot target a new session.
      const gen = generation, captured = arg && typeof arg === 'object' ? { ...arg } : arg;
      // The intended action, for the lobby's press rescue: the action name plus its primitive arguments except the revision (Ready and Not ready share data-focus 'v1:setReady:').
      e.dataset.intent = name + '?' + (arg && typeof arg === 'object' ? Object.keys(arg).filter(k => k !== 'revision' && ['boolean', 'string', 'number'].includes(typeof arg[k])).sort().map(k => k + '=' + arg[k]).join('&') : String(arg ?? ''));
      e.onclick = () => { sync(lobby()); if (gen === generation) act(name, captured); }; return e;
    }
    function portrait(p) {
      const canvas = el('canvas', undefined, 'pt-coop-portrait'); canvas.width = canvas.height = 40;
      canvas.setAttribute('aria-hidden', 'true');
      const ctx = canvas.getContext('2d'), image = p.dex === null ? null : G.Sprites?.portrait?.(p.dex, false);
      if (image?.ready) { ctx.imageSmoothingEnabled = false; ctx.drawImage(image.img, 0, 0, 40, 40); }
      else { ctx.fillStyle = '#cbdbf6'; ctx.font = '16px system-ui'; ctx.fillText(p.dex === null ? '?' : String(p.dex), 3, 25); }
      return canvas;
    }
    // C10: the existing top3 art frames the 40 px portrait at 60 px (48*1.25, window 32*1.25=40). The uid hook is
    // the server room account id; the badge module adds/removes the real PNG and keeps the native ring as fallback.
    function avatar(p) {
      const host = el('span', undefined, 'pt-coop-avatar');
      host.style.position = 'relative'; host.style.display = 'inline-flex'; host.style.width = '60px'; host.style.height = '60px';
      host.style.flex = '0 0 auto'; host.style.alignItems = 'center'; host.style.justifyContent = 'center';
      if (token(p.id)) host.dataset.top3Avatar = p.id;
      host.append(portrait(p));
      return host;
    }
    function friend(l, p, result) {
      // The controller supplies an opaque displayed-row binding; player id is never a friend endpoint argument.
      const bindings = call(session, 'friendBindings'), row = bindings?.generation === generation && bindings.rows?.find(r => r.id === p.id && r.context === (result ? 'results' : 'lobby'));
      return button(l, 'addFriend', 'addFriend', token(row?.token), !token(row?.token));
    }
    function renderRoster(parent) {
      const l = lobby(); sync(l); const v = view(), list = el('ul', undefined, 'pt-coop-members');
      for (const p of v.players) {
        const row = el('li', undefined, 'pt-coop-member pt-coop-v1-member'), card = el('div', undefined, 'pt-coop-player-card');
        const info = el('div', undefined, 'pt-coop-who'), name = el('b', p.name || L('player')); name.translate = false;
        // C10: the co-op room id is a server account uid; the badge module rejects anything that is not a D1 account.
        if (token(p.id)) name.dataset.top3Uid = p.id;
        info.append(name, el('small', L('level', val(p.level))), el('small', p.ready === null ? L('unknown') : L(p.ready ? 'ready' : 'notReady')),
          el('small', p.ping === null ? L('pingUnknown') : L('pingMs', Math.round(p.ping))));
        card.append(avatar(p), info); row.append(card);
        if (p.id !== v.me) row.append(friend(l, p, false));
        else row.append(button(l, 'changePartner', 'choosePartner', undefined, true));
        list.append(row);
      }
      parent.append(list);
    }
    function search(next) {
      const page = next ? cursor : null;
      act('listOpenRooms', { cursor: page }, body => {
        if (!body || !Array.isArray(body.rows) || !(body.nextCursor === null || typeof body.nextCursor === 'string')) { stale = true; notice = L('error'); return; }
        const fresh = body.rows.slice(0, 100).filter(r => r && token(r.roomToken) && Number.isSafeInteger(r.revision) && r.revision >= 0 &&
          Number.isInteger(r.count) && Number.isInteger(r.capacity) && r.capacity >= 2 && r.capacity <= 4 && r.count >= 0 && r.count < r.capacity)
          .map(r => ({ roomToken: r.roomToken, hostName: String(r.hostName || '').slice(0, 80), mode: r.mode, region: r.region, difficulty: r.difficulty, count: r.count, capacity: r.capacity, revision: r.revision }));
        const map = new Map((page === null ? [] : rows).map(r => [r.roomToken, r]));
        for (const row of fresh) map.set(row.roomToken, row);
        rows = [...map.values()].slice(0, 100); cursor = body.nextCursor; stale = false;
        if (!rows.length) notice = L('noOpenRooms');
      });
    }
    /* Matchmaking v1 (D9 one button, D3 two variants): idle -> choosing -> searching -> found | none/timeout
       | cancelled. Exactly one of them is rendered at a time. The search itself belongs to the provider: the
       panel only reads `findProgress` (a live search) and the answer of the promise. An answer from a
       cancelled search, a newer press or an older generation never writes its notice; it redraws the state
       that owns the panel instead (the provider may still have applied a room the server already seated). */
    function progress() {
      if (typeof session.findProgress !== 'function') return null;
      let raw = null; try { raw = session.findProgress(); } catch (e) { raw = null; }
      if (!raw || typeof raw !== 'object') return null;
      const left = Number.isFinite(raw.secondsLeft) ? Math.round(raw.secondsLeft) : 0;
      // The provider already caps the countdown by its own D6 window; the panel must not impose a second,
      // hardcoded thirty seconds or a longer window would appear stuck at thirty.
      return { secondsLeft: Math.max(0, left),
        waiting: Number.isInteger(raw.waiting) && raw.waiting >= 0 ? raw.waiting : null,
        scope: raw.scope === 'all' ? 'all' : null, mode: raw.mode === 'advanced' ? 'advanced' : 'normal' };
    }
    /* The countdown has to move between two polls: one redraw a second while a search is live. The ticker is
       self-healing — a redraw starts it when a search appears and drops it when the search is gone. */
    function stopTick() {
      if (tick === null) return;
      try { clearInterval(tick); } catch (e) { /* The page is going away. */ }
      tick = null;
    }
    function startTick() {
      if (tick !== null || typeof setInterval !== 'function') return;
      tick = setInterval(() => { if (destroyed || progress() === null) { stopTick(); if (!destroyed) refresh(); return; } refresh(); }, 1000);
      if (tick && typeof tick.unref === 'function') tick.unref();
    }
    function openChoice() { choice = true; mmNotice = null; notice = ''; refresh(); }
    function cancelChoice() { choice = false; mmNotice = null; notice = ''; refresh(); }
    /* One press, one search: the choice is closed, the token is claimed, and only this token may write the
       answer. A cancel or a new generation drops the token, so the late answer can only redraw. */
    function startFind(mode) {
      const l = lobby(); sync(l);
      if (destroyed || attempt !== null || !allowed(l, 'findMatch')) return;
      const mine = {};
      attempt = mine; choice = false; mmNotice = null; notice = ''; stale = false; rows = []; cursor = null;
      let answer = null;
      try { answer = session.findMatch({ mode: mode === 'advanced' ? 'advanced' : 'normal', region: l.region, difficulty: l.difficulty }); }
      catch (e) { answer = null; }
      refresh();                                     // the provider holds a live search now: draw it at once
      Promise.resolve(answer).then(r => {
        if (destroyed) return;
        if (attempt !== mine) { refresh(); return; }   // cancelled / newer press / new generation owns the panel
        attempt = null;
        const code = r && r.ok !== true && r.error && typeof r.error.code === 'string' ? r.error.code : null;
        if (!r || r.ok !== true) {
          // A variant the server does not offer is not an error the player can fix by retrying: drop back to
          // the choice, name the neutral reason, and let the player pick "Normal" (never re-send Advanced).
          if (code === 'not-advanced' || code === 'coop-disabled' || code === 'beta-closed') {
            mmNotice = 'disabled'; choice = code === 'not-advanced';
          } else { mmNotice = null; notice = G.L(errorKey(r && r.error)); }
        } else {
          const state = r.body && r.body.state;
          if (state === 'found') mmNotice = 'found';
          else if (state === 'none') mmNotice = 'noOneFound';       // the open room the server created (D7)
          else if (state === 'timeout') mmNotice = 'timeout';
          else mmNotice = null;                                      // cancelled: a quiet idle
        }
        refresh();
      }, () => {
        if (destroyed || attempt !== mine) return;
        attempt = null; mmNotice = null; notice = L('error'); refresh();
      });
    }
    /* Cancel is reachable for the whole search (D9): the provider keeps a seat the server already accepted,
       so the panel returns to idle and lets the applied room show itself. */
    function cancelSearch() {
      attempt = null; mmNotice = null; notice = '';
      try { if (typeof session.cancelFindMatch === 'function') session.cancelFindMatch(); } catch (e) { /* The provider is gone. */ }
      refresh();
    }
    /* A MM-copy button: same contract as button(), but its label comes from the coop.mm.* namespace. */
    function mmButton(l, key, name, arg, disabled = false) {
      const e = el('button', MM(key), 'pt-coop-button'); e.type = 'button';
      e.disabled = pending || disabled || !allowed(l, name);
      e.dataset.focus = 'v1:' + name + ':' + (typeof arg === 'string' ? arg : '');
      return e;
    }
    function render(parent) {
      if (destroyed) return; const l = lobby(); sync(l); const v = view(), me = v.players.find(p => p.id === v.me);
      const panel = el('div', undefined, 'pt-coop-v1'), controls = el('div', undefined, 'pt-coop-actions');
      const revision = Number.isSafeInteger(l.revision) ? l.revision : null;
      // The account still holds a room this page cannot enter (a live run, or a lobby body the strict read refused).
      const locked = l.locked && typeof l.locked === 'object' && !token(l.roomToken) ? l.locked : null;
      if (!locked) {
        controls.className += ' pt-coop-readybar';     // css/coop-ui.css keeps this bar at the bottom of the scrolling card on phone-size viewports
        controls.append(button(l, me?.ready ? 'notReady' : 'ready', 'setReady', { ready: me?.ready !== true, revision }, l.phase !== 'lobby' || !me || me.ready === null || revision === null));
        if (l.isHost === true) {
          const label = el('label', L('mode')), select = el('select', undefined, 'pt-coop-input');
          // Current server supports normal only; future modes require an agreed controller catalogue.
          const option = el('option', L('normal')); option.value = 'normal'; select.append(option); select.value = l.mode || '';
          select.disabled = pending || !allowed(l, 'setMode') || l.phase !== 'lobby' || revision === null;
          const gen = generation, region = l.region, difficulty = l.difficulty;
          select.onchange = () => { if (gen === token(lobby().generation)) act('setMode', { mode: select.value, region, difficulty, revision }); };
          label.append(select); controls.append(label, button(l, 'start', 'startRun', { revision }, l.phase !== 'lobby' || l.canStart !== true || revision === null));
          const publicLabel = el('label', undefined, 'pt-coop-choice'), checkbox = el('input'); checkbox.type = 'checkbox'; checkbox.checked = l.isPublic === true;
          checkbox.disabled = pending || !allowed(l, 'setPublic') || typeof l.isPublic !== 'boolean' || l.phase !== 'lobby' || revision === null;
          checkbox.onchange = () => { if (gen === token(lobby().generation)) act('setPublic', { isPublic: checkbox.checked, revision }); };
          publicLabel.append(checkbox, document.createTextNode(L('publicRoom'))); controls.append(publicLabel);
        }
      }
      const shownGeneration = generation;
      const busyPhase = l.phase === 'playing' || l.phase === 'preparing';
      const inRoom = !!token(l.roomToken);
      if (inRoom && l.phase === 'ended' && allowed(l, 'leaveRoom')) controls.append(button(l, 'leave', 'leaveRoom'));
      const live = progress();
      if (live) startTick(); else stopTick();
      if (live) {
        // Searching: exactly one state — the countdown, the shared counter and a cancel that is always there.
        const cancel = mmButton(l, 'cancel', 'cancelFindMatch');
        cancel.dataset.focus = 'v1:cancelFindMatch:';
        cancel.disabled = false;                       // a cancel may never be disabled by a newer answer
        cancel.onclick = () => { if (shownGeneration === generation) cancelSearch(); };
        controls.append(cancel);
        const box = el('div', undefined, 'pt-coop-mm');
        const line = el('p', undefined, 'pt-coop-mm-line');
        line.append(el('b', MM('searching'), 'pt-coop-mm-state'), el('span', L('seconds', live.secondsLeft), 'pt-coop-mm-timer'));
        box.append(line);
        // "Searching now: N" is only the shared count the server sends (D4): no names, no list.
        if (live.waiting !== null) box.append(el('p', MM('waiting', live.waiting), 'pt-coop-mm-waiting'));
        if (live.scope === 'all') box.append(el('p', MM('expanded'), 'pt-coop-mm-expanded'));
        panel.append(controls, box);
      } else if (locked) {
        // Only the directory can authorize release after host loss; a local disconnect grants nothing.
        const note = el('p', L('roomInRun'), 'pt-coop-note');
        note.setAttribute('role', 'status');
        panel.append(note);
        if (allowed(l, 'leaveRoom')) {
          const leave = el('button', L('leave'), 'pt-coop-button'); leave.type = 'button';
          leave.dataset.focus = 'v1:leaveLockedRoom:';
          leave.disabled = pending || typeof session.leaveLockedRoom !== 'function';
          leave.onclick = () => {
            sync(lobby()); if (destroyed || pending) return;
            const gen = generation, request = ++serial; pending = true; refresh();
            Promise.resolve(call(session, 'leaveLockedRoom')).catch(() => null).finally(() => {
              if (!destroyed && gen === generation && request === serial) { pending = false; refresh(); }
            });
          };
          panel.append(leave);
        }
      } else if (!inRoom && choice) {
        // D3: the player picks the variant of this press. A mini-dialog inside the panel, no new screen.
        const normal = mmButton(l, 'normal', 'findMatch', 'normal', busyPhase);
        normal.onclick = () => { sync(lobby()); if (!normal.disabled && shownGeneration === generation) startFind('normal'); };
        const advanced = mmButton(l, 'advanced', 'findMatch', 'advanced', busyPhase);
        advanced.onclick = () => { sync(lobby()); if (!advanced.disabled && shownGeneration === generation) startFind('advanced'); };
        const back = mmButton(l, 'cancel', 'findMatch');
        back.dataset.focus = 'v1:cancelChoosing:';
        back.onclick = () => { sync(lobby()); if (shownGeneration === generation) cancelChoice(); };
        controls.append(normal, advanced, back);
        panel.append(controls);
      } else if (!inRoom) {
        // Idle: one find control (D9), the manual open-rooms list, and the create tail when the server had none.
        const find = mmButton(l, 'find', 'findMatch', undefined, busyPhase);
        find.dataset.focus = 'v1:findMatch:';
        find.onclick = () => { sync(lobby()); if (!find.disabled && shownGeneration === generation) openChoice(); };
        controls.append(find);
        if (mmNotice === 'noOneFound' || mmNotice === 'timeout') {
          const create = mmButton(l, 'createOpen', 'createRoom', undefined, busyPhase);
          create.onclick = () => { sync(lobby()); if (!create.disabled && shownGeneration === generation) act('createRoom'); };
          controls.append(create);
        }
        // The manual beta-0 path stays: "Find open rooms" lists them, "Join" takes a seat (no auto-search).
        const list = button(l, 'findRooms', 'listOpenRooms', undefined, busyPhase);
        list.onclick = () => { sync(lobby()); if (!list.disabled && shownGeneration === generation) search(false); };
        controls.append(list);
        if (cursor !== null) { const more = button(l, 'moreRooms', 'listOpenRooms'); more.onclick = () => { sync(lobby()); if (!more.disabled && shownGeneration === generation) search(true); }; controls.append(more); }
        panel.append(controls);
      } else {
        panel.append(controls);
      }
      if (!live && !choice && !inRoom) for (const r of rows) {
        const line = el('div', undefined, 'pt-coop-line');
        line.append(el('span', r.hostName || L('player')), el('span', [r.mode, r.region, r.difficulty].filter(x => typeof x === 'string').join(' · ')), el('span', L('slots', r.count, r.capacity)),
          button(l, 'quickJoin', 'joinOpenRoom', { roomToken: r.roomToken, revision: r.revision }, stale || l.phase === 'playing' || l.phase === 'preparing')); panel.append(line);
      }
      if (stale && !inRoom && !live && !choice) panel.append(el('p', L('roomsStale'), 'pt-coop-note'));
      if (l.phase === 'playing') {
        const p = v.pause;
        if (['voting', 'paused'].includes(p.state)) panel.append(el('p', L(p.state === 'paused' ? 'pausedFor' : 'pauseVotes', sec(p.leftS), val(p.votes), val(p.need))));
        controls.append(button(l, 'pause', 'pause'), button(l, 'resume', 'resume'), button(l, 'votePause', 'votePause'));
        for (const k of KINDS) controls.append(button(l, 'ping' + k, 'ping', k, me?.state !== 'alive'));
      }
      const result = call(session, 'results');
      if (result) renderResults(panel, l, result);
      // The guest entry trace: only an exhausted entry (or a room read that shows this account in a run with no start
      // message) is a line a player has to see; while the attempts still run the panel stays quiet.
      const guest = inRoom && l.guestStart && l.guestStart.exhausted === true ? l.guestStart : null;
      if (guest) {
        const box = el('div', undefined, 'pt-coop-guest');
        const reason = [guest.step, guest.code].filter(x => typeof x === 'string' && x.length > 0).join(' / ');
        const line = el('p', L('guestRefused', reason || L('unknown')), 'pt-coop-note');
        line.setAttribute('role', 'status');
        box.append(line);
        if (inRoom && guest.step !== 'no-start-message') {
          const retry = el('button', L('retry'), 'pt-coop-button'); retry.type = 'button';
          retry.dataset.focus = 'v1:retryGuestStart:';
          retry.disabled = pending || typeof session.retryGuestStart !== 'function';
          // The same start message and the same request id: the server admits this guest exactly once.
          retry.onclick = () => {
            sync(lobby()); if (destroyed || pending) return;
            const p = call(session, 'retryGuestStart');
            Promise.resolve(p).catch(() => null).finally(() => { if (!destroyed) refresh(); });
          };
          box.append(retry);
        }
        panel.append(box);
      }
      const error = call(session, 'errors');
      // One message line: a busy press, the session error, or the tail this search earned (found / none / off).
      const text = pending ? L('busy') : error?.generation === generation ? G.L(errorKey(error))
        : mmNotice !== null ? MM(mmNotice) : notice;
      // P0 #56 (owner, variant A): the run has no native Mega journal. Its own element above the message line, role=note so it
      // never replaces a status message (HUD v3 proposal, accepted): a transient busy/error text cannot hide the warning.
      if (l.megaJournalOff === true && l.phase === 'lobby') {
        const warn = el('p', L('megaJournalOff'), 'pt-coop-warn'); warn.setAttribute('role', 'note'); panel.append(warn);
      }
      const message = el('p', text, 'pt-coop-message'); message.setAttribute('role', 'status'); panel.append(message);
      parent.append(panel);
    }
    function copyDiagnosticsButton(l) {
      const b = el('button', L('copyDiagnostics'), 'pt-coop-button'); b.type = 'button';
      b.onclick = async () => {
        const roomId = token(l && l.roomToken) || null;
        const provider = G.CoopUIProvider && typeof G.CoopUIProvider.copyDiagnostics === 'function' ? G.CoopUIProvider : null;
        const ok = provider ? await provider.copyDiagnostics(roomId) : false;
        notice = ok ? L('diagnosticsCopied') : L('diagnosticsError');
        if (!destroyed) refresh();
      };
      return b;
    }
    function renderResults(panel, l, raw) {
      panel.append(el('h3', L('results'))); const r = acceptedResults(raw, generation);
      if (!r) {
        // Pending, or a refused hoststats submission: neutral copy, never partial or invented totals.
        panel.append(el('p', L('resultsPending'), 'pt-coop-note'));
        panel.append(copyDiagnosticsButton(l));
        return;
      }
      const scroll = el('div', undefined, 'pt-coop-table-scroll'), table = el('table'), head = el('tr');
      const keys = ['damage', 'damageShare', 'dps', 'kos', 'revives', 'downs', 'activeMs', 'bestMove'];
      const header = el('th', L('player')); header.scope = 'col'; head.append(header);
      for (const key of keys) { const th = el('th', L(key)); th.scope = 'col'; head.append(th); }
      const thead = el('thead'); thead.append(head); table.append(thead);
      const body = el('tbody');
      for (const p of r.players) {
        const row = el('tr'), name = el('th', String(p.name || '').slice(0, 80) || L('player')); name.scope = 'row'; row.append(name);
        for (const key of keys) row.append(el('td', key === 'bestMove' ? p.bestMove ? G.Moves?.BY_ID?.[p.bestMove.id]?.name || p.bestMove.id : '—' :
          key === 'activeMs' ? sec(p.activeMs / 1000) : key === 'damageShare' ? L('percent', Math.round(p.damageShare * 100)) : val(p[key])));
        body.append(row);
      }
      const total = el('tr'), label = el('th', L('teamTotal')); label.scope = 'row'; total.append(label);
      for (const key of keys) total.append(el('td', key === 'activeMs' ? sec(r.totals.activeMs / 1000) : num(r.totals[key]) === null ? '—' : val(r.totals[key])));
      body.append(total); table.append(body); scroll.append(table); panel.append(scroll, el('p', L('playerTimeHint'), 'pt-coop-sub'));
      // Beta-0 host-collected numbers are never presented as server-confirmed (mandatory provenance badge).
      if (r.mode === 'beta0-host' && r.status === 'host-final') {
        const badge = el('p', L('hostData'), 'pt-coop-hostdata');
        badge.append(' ', el('small', L('hostDataHint'), 'pt-coop-sub'));
        panel.append(badge);
      }
      // P9: the diagnostics button stays reachable on every results screen, final or pending.
      panel.append(copyDiagnosticsButton(l));
      const me = view().me;
      for (const p of r.players) if (p.id !== me) { const line = el('div', undefined, 'pt-coop-line'); line.append(el('span', String(p.name || '').slice(0, 80)), friend(l, p, true)); panel.append(line); }
    }
    return { render, renderRoster,
      rosterSummary() { const l = lobby(); sync(l); return { count: l.signedIn === true && generation ? view().players.length : 0,
        capacity: Number.isInteger(l.capacity) && l.capacity >= 2 && l.capacity <= 4 ? l.capacity : '—' }; },
      context() { const l = lobby(); sync(l); return { generation, signedIn: l.signedIn === true }; },
      can(name) { const l = lobby(); sync(l); return allowed(l, name); },
      destroy() {
        destroyed = true; serial++; rows = []; attempt = null; choice = false; mmNotice = null; stopTick();
        try { if (typeof session.cancelFindGame === 'function') session.cancelFindGame(); } catch (e) { /* The provider is gone. */ }
        try { if (typeof session.cancelFindMatch === 'function') session.cancelFindMatch(); } catch (e) { /* The provider is gone. */ }
      }, get generation() { return generation; } };
  }
  return { create, view, acceptedResults, KINDS, MM_KEYS, errorKey };
})();
