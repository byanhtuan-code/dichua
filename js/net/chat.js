/* Chat client transport (v1). Reads the public config, polls the cached channel window, sends messages, reports and
   GG reactions. The server owns every rule: this module never decides whether a message is allowed, it only shows the
   stable error code. No account data is kept here beyond the public nick from the config; the session cookie stays in
   the browser and is never read by script.

   Polling (SPEC-v2 sections 8-9): panel open -> the open channel every 10 s and the others about every 60 s; panel
   closed -> one pulse every 60 s (or a plain global read when the server has no pulse); two failures in a row slow the
   cycle to 120 s until the first success; one immediate cycle when the tab becomes visible; nothing while the tab is
   hidden. Every request carries the client marker cv=2; a 409 version or 410 chat-legacy answer stops polling for good
   (the player is asked to reload). At most one message is sent every 2 s and a failed send is never retried. There is
   no WebSocket, so a message can take one poll interval to appear. */
G.Chat = (() => {
  const VERSION = 'chat-v1-20261031-1';
  const PREF_KEY = 'ps.chat';
  const DEFAULT_PREFS = { sound: { global: 1, moments: 2 }, hidden: false, hiddenNicks: [], lastSeen: { global: 0, moments: 0, club: 0, group: 0 } };
  const CLIENT_MARK = 2;                       // cv=2: tells this client from a cached 1.42d tab.
  const POLL_OPEN_MS = 10000, PULSE_MS = 60000, SLOW_MS = 120000, SEND_GAP_MS = 2000, FOCUS_GAP_MS = 3000, MAX_HIDDEN = 50;
  const nickKey = nick => String(nick || '').normalize('NFKC').trim().toLowerCase().slice(0, 40);
  const listeners = Object.create(null);

  let cfg = null, configReady = false, loading = null, lists = {}, newest = {}, reset = {}, lastSeen = {}, bootstrapped = {};
  let pollTimer = null, ticks = 0, active = 'global', lastSoundAt = 0, soundTimer = null;
  let mode = 'closed', failures = 0, halted = '', onlineValue = null, lastCycleAt = 0, sendLockUntil = 0, cycleBusy = false, pollFailed = false;
  const readIssued = {}, readApplied = {}, responseRevision = {};
  let clanEpoch = 0, clanResponseScope = null, accessEpoch = 0, configIssued = 0;
  function resetAccess() {
    accessEpoch++; configIssued++; cfg = { enabled: false }; configReady = false;
    lists = {}; newest = {}; reset = {}; lastSeen = {}; bootstrapped = {};
    for (const map of [readIssued, readApplied, responseRevision]) for (const key of Object.keys(map)) delete map[key];
    stopPolling(true); onlineValue = null; failures = 0; lastCycleAt = 0;   // a new access epoch starts its own cycle at once
    clearOnlineTimer(); clearClan(); emit('online', { online: null }); emit('config', cfg);
  }
  function clearClan() {
    clanEpoch++; lists.club=[];newest.club=0;bootstrapped.club=false;
    clanResponseScope=null;responseRevision.club=0;readApplied.club=0;
    lastSeen.club=0;const p=prefs();p.lastSeen.club=0;savePrefs(p);
    emit('channel',{channel:'club',messages:[]});
  }

  function emit(event, data) { for (const fn of listeners[event] || []) { try { fn(data); } catch (e) { console.error('[Chat]', event, e); } } }
  function on(event, fn) { (listeners[event] || (listeners[event] = [])).push(fn); return () => off(event, fn); }
  function off(event, fn) { const list = listeners[event] || []; const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); }

  function prefs() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(PREF_KEY) || 'null'); } catch { saved = null; }
    const p = { ...DEFAULT_PREFS, ...(saved && typeof saved === 'object' ? saved : {}) };
    p.sound = { ...DEFAULT_PREFS.sound, ...(p.sound && typeof p.sound === 'object' ? p.sound : {}) };
    p.lastSeen = { ...DEFAULT_PREFS.lastSeen, ...(p.lastSeen && typeof p.lastSeen === 'object' ? p.lastSeen : {}) };
    const seen = new Set();
    p.hiddenNicks = (Array.isArray(p.hiddenNicks) ? p.hiddenNicks : []).filter(n => typeof n === 'string' && n.length > 0 && n.length <= 40 && !seen.has(nickKey(n)) && seen.add(nickKey(n))).slice(0, MAX_HIDDEN);
    for (const key of Object.keys(p.sound)) p.sound[key] = [0, 1, 2, 3].includes(p.sound[key]) ? p.sound[key] : DEFAULT_PREFS.sound[key] ?? 1;
    return p;
  }
  function savePrefs(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* Storage closed: this session only. */ } }
  function setSound(channel, level) {
    if (![0, 1, 2, 3].includes(level)) return;
    const p = prefs(); p.sound[channel] = level; savePrefs(p); emit('prefs', p);
  }
  function setHidden(hidden) { const p = prefs(); p.hidden = !!hidden; savePrefs(p); emit('prefs', p); }
  function soundOf(channel) { return prefs().sound[channel] ?? 0; }

  /* A server that answers 409 version or 410 chat-legacy says this page is out of date: stop every timer and wait for a
     reload. The UI shows one hint from the 'halted' event. */
  function halt(code) {
    if (halted) return;
    halted = code;
    stopPolling(true);
    emit('halted', { code });
  }
  async function api(path, { method = 'GET', body = null } = {}) {
    if (halted) throw Object.assign(new Error(halted), { code: halted, status: 0, data: null });
    const admission = accessEpoch;
    const url = '/api/chat/' + path + (method === 'GET' ? (path.includes('?') ? '&' : '?') + 'cv=' + CLIENT_MARK : '');
    const payload = body === null ? null : { cv: CLIENT_MARK, ...body };
    const res = await fetch(url, {
      method, credentials: 'same-origin',
      headers: payload === null ? {} : { 'Content-Type': 'application/json' },
      body: payload === null ? undefined : JSON.stringify(payload)
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if ((res.status === 409 && data?.error === 'version') || (res.status === 410 && data?.error === 'chat-legacy')) halt(data.error);
    if (admission === accessEpoch && (res.status === 401 || (res.status === 403 && data?.error === 'access-denied'))) resetAccess();
    if (!res.ok) throw Object.assign(new Error((data && data.error) || 'chat-unavailable'), { code: (data && data.error) || 'chat-unavailable', status: res.status, data });
    return data;
  }

  async function refresh(force = false) {
    if (loading && !force) return loading;
    const issued = ++configIssued;
    const pending = (async () => {
      let next;
      try {
        next = await api('config');
        if(next.enabled && G.Clans) {
          const clan=await G.Clans.state();
          next.channels=(next.channels||[]).map(c=>c.id==='club'?{...c,locked:!clan.clan,write:!!clan.clan}:c);
        }
      } catch { next = { enabled: false, offline: true }; }
      if (issued !== configIssued) return cfg;
      if (!next?.enabled) resetAccess();
      cfg = next; configReady = true;
      if (cfg && cfg.enabled) {
        lists = lists || {};
        for (const c of cfg.channels || []) {
          if (!lists[c.id]) lists[c.id] = [];
          if (newest[c.id] === undefined) newest[c.id] = 0;
        }
        const saved = prefs();
        lastSeen = { ...saved.lastSeen };
        bootstrapped = {};
      }
      emit('config', cfg);
      if (cfg && cfg.enabled) startPulse();
      return cfg;
    })().finally(() => { if (loading === pending) loading = null; });
    loading = pending;
    return pending;
  }

  const enabled = () => !!(cfg && cfg.enabled);
  const channels = () => (cfg && cfg.channels) || [];
  const canPost = () => !!(cfg && cfg.me && cfg.me.canPost);
  const me = () => (cfg && cfg.me) || {};

  function merge(channel, rows, replace = false) {
    const current = replace ? [] : (lists[channel] || []);
    const byId = new Map(current.map(m => [m.id, m]));
    for (const m of rows || []) byId.set(m.id, m);
    lists[channel] = [...byId.values()].sort((a, b) => Number(a.seq) - Number(b.seq)).slice(-200);
    newest[channel] = lists[channel].length ? Number(lists[channel][lists[channel].length - 1].seq) : 0;
    return lists[channel];
  }

  /* One channel read. The first read of a channel marks the existing window as seen, so the badge counts only what
     arrives after the player has been here; opening the panel marks everything read again. */
  async function readChannel(channel, { after = null } = {}) {
    if (!enabled()) return [];
    let first = !bootstrapped[channel];
    let before = newest[channel] || 0;
    const generation = readIssued[channel] = (readIssued[channel] || 0) + 1;
    const query = 'messages?channel=' + encodeURIComponent(channel) + '&v=' + encodeURIComponent(VERSION) + (after === null ? '' : '&after=' + encodeURIComponent(after));
    const epoch=clanEpoch, admission=accessEpoch;
    const data = channel==='club' && G.Clans ? await G.Clans.chatRead(after) : await api(query);
    if (admission !== accessEpoch || !enabled()) return [];
    if (channel !== 'club') applyOnline(data);
    if(channel==='club') {
      // An old membership response cannot clear or repopulate a newer clan's list.
      if(epoch!==clanEpoch || data.error==='stale')return lists[channel]||[];
      if(data.error){clearClan();return [];}
      if(clanResponseScope!==data.membership){
        // Adopt this valid poll while invalidating completions captured in the previous scope.
        clearClan();clanResponseScope=data.membership;first=true;before=0;
      }
    }
    // Prefer durable server order even when client request arrival is inverted.
    if(Number.isSafeInteger(data.revision)) {
      if(data.revision<=(responseRevision[channel]||0))return lists[channel]||[];
      responseRevision[channel]=data.revision;
    }else if(generation<=(readApplied[channel]||0))return lists[channel]||[];
    readApplied[channel]=Math.max(generation,readApplied[channel]||0);
    const replace = !!data.reset;
    // A cursor alone cannot detect a deletion inside its history, or an emptied channel.
    // Reconcile only against an explicit window so rolling server upgrades remain compatible.
    if (Array.isArray(data.window)) {
      const window = new Set(data.window);
      lists[channel] = (lists[channel] || []).filter(m => window.has(m.id));
    }
    merge(channel, data.messages, replace);
    reset[channel] = !!data.reset;
    if (first) {
      bootstrapped[channel] = true;
      const p = prefs();
      if (!p.lastSeen[channel]) { p.lastSeen[channel] = newest[channel] || 0; savePrefs(p); }
      lastSeen[channel] = p.lastSeen[channel];
    }
    if (!lastSeen[channel]) lastSeen[channel] = Number(prefs().lastSeen[channel]) || 0;
    // The first read of a channel is its history, not a notification: the panel renders it, no sound and no badge.
    const added = first ? [] : (lists[channel] || []).filter(m => Number(m.seq) > before && (m.kind === 'moment' || !isHidden(m.nick)));
    if (added.length) emit('messages', { channel, messages: added, reset: replace });
    emit('channel', { channel, messages: lists[channel] || [] });
    return lists[channel] || [];
  }

  async function pollChannel(channel) {
    if (!enabled()) return [];
    try { return await readChannel(channel, { after: newest[channel] || 0 }); }
    catch (e) { pollFailed = true; emit('error', { channel, code: e.code || 'chat-unavailable' }); return []; }
  }

  /* Online counter. The server counts signed-in accounts; this module only shows a bare number and never a drop that
     the server marks as cold (warm:false after a restart). A missing field means unknown and changes nothing. */
  function applyOnline(data) {
    if (!data || typeof data !== 'object' || !pulseOn()) return;
    if (!('online' in data)) return;
    let next = data.online;
    if (next !== null && !(Number.isSafeInteger(next) && next >= 0)) return;
    if (data.warm === false && onlineValue !== null) return;
    if (data.warm === false) next = null;
    armOnlineStale();
    if (next === onlineValue) return;
    onlineValue = next;
    emit('online', { online: onlineValue });
  }
  /* 1.45b: a number older than two slow cycles (missed pulses, hidden tab, dead network) is stale: drop it to unknown. */
  const ONLINE_STALE_MS = 2 * SLOW_MS + 10000;
  let onlineTimer = null;
  function clearOnlineTimer() { if (onlineTimer) { clearTimeout(onlineTimer); onlineTimer = null; } }
  function armOnlineStale() { clearOnlineTimer(); onlineTimer = setTimeout(markOnlineStale, ONLINE_STALE_MS); }
  function markOnlineStale() {
    clearOnlineTimer();
    if (onlineValue === null) return;
    onlineValue = null;
    emit('online', { online: null });
  }
  /* The server turns the counter on by sending config.online as an object ({pulseSeconds}); null means off
     (server/chat-config.js chatConfigValue). */
  const pulseOn = () => !!(cfg && cfg.enabled && cfg.online && typeof cfg.online === 'object');
  const online = () => (pulseOn() ? onlineValue : null);

  /* Pulse: one cheap call with the online number and the newest sequence of each channel; a channel is read only when
     its newest sequence moved. */
  async function pulse() {
    if (!enabled() || document.hidden || halted) return;
    const admission = accessEpoch;
    let data;
    try { data = await api('pulse'); }
    catch (e) {
      if (e.status === 503 && e.code === 'chat-disabled' && cfg && admission === accessEpoch) { cfg = { ...cfg, online: null }; onlineValue = null; emit('online', { online: null }); emit('config', cfg); }
      else if (admission === accessEpoch) markOnlineStale();   // 1.45b: a failed pulse never leaves an old count on screen
      throw e;
    }
    if (admission !== accessEpoch || !enabled()) return;
    applyOnline(data);
    const top = data && data.newest && typeof data.newest === 'object' ? data.newest : {};
    for (const id of ['global', 'moments']) {        // the shared channels the pulse reports (server/pt-chat.js pulse route)
      const seq = Number(top[id]);
      if (!Number.isFinite(seq) || seq <= (newest[id] || 0)) continue;
      await pollChannel(id);
    }
  }

  /* Viewer mute: device-local list of nicks (the message carries no account id). */
  function isHidden(nick) { const k = nickKey(nick); return !!k && prefs().hiddenNicks.some(n => nickKey(n) === k); }
  function hiddenNicks() { return prefs().hiddenNicks.slice(); }
  function announceLists() { for (const channel of Object.keys(lists)) emit('channel', { channel, messages: messages(channel) }); }
  function hideNick(nick) {
    const k = nickKey(nick); if (!k) return false;
    const p = prefs();
    if (p.hiddenNicks.some(n => nickKey(n) === k)) return true;
    if (p.hiddenNicks.length >= MAX_HIDDEN) throw Object.assign(new Error('hide-full'), { code: 'hide-full' });
    p.hiddenNicks.push(String(nick).trim().slice(0, 40)); savePrefs(p); emit('prefs', p); announceLists();
    return true;
  }
  function unhideNick(nick) {
    const k = nickKey(nick); const p = prefs();
    p.hiddenNicks = p.hiddenNicks.filter(n => nickKey(n) !== k); savePrefs(p); emit('prefs', p); announceLists();
  }
  const messages = channel => (lists[channel] || []).filter(m => m.kind === 'moment' || !isHidden(m.nick));

  function unread(channel) {
    const last = Number(lastSeen[channel]) || 0;
    return messages(channel).filter(m => Number(m.seq) > last).length;
  }
  function totalUnread() { return channels().reduce((n, c) => n + (c.serverOnly || c.id === 'global' ? unread(c.id) : 0), 0); }
  function markRead(channel) {
    const p = prefs();
    p.lastSeen[channel] = newest[channel] || 0;
    savePrefs(p); lastSeen[channel] = p.lastSeen[channel];
    emit('unread', { channel, unread: 0 });
  }

  /* One frame every 2 s at most, counted from the moment a send starts, so a failed or refused send also waits. The lock
     is the only guard: nothing here retries a send. */
  const sendWait = () => Math.max(0, sendLockUntil - Date.now());
  async function send(text, channel = 'global') {
    if (halted) throw Object.assign(new Error(halted), { code: halted });
    if (sendWait() > 0) throw Object.assign(new Error('wait'), { code: 'wait', data: { retryAfterMs: sendWait() } });
    sendLockUntil = Date.now() + SEND_GAP_MS;
    const epoch=clanEpoch, admission=accessEpoch;
    const data = channel==='club' && G.Clans ? await G.Clans.chatSend(text) : await api('post', { method: 'POST', body: { v: VERSION, channel, text } });
    if(admission !== accessEpoch || !enabled() || (channel==='club' && epoch!==clanEpoch)){
      const code=data.error||'stale';throw Object.assign(new Error(code),{code});
    }
    if(data.error)throw Object.assign(new Error(data.error),{code:data.error});
    if (data && data.message) {
      // A post before the first history read establishes the same scope and ordering barrier.
      if(channel==='club'&&clanResponseScope===null)clanResponseScope=data.membership;
      if(Number.isSafeInteger(data.revision)) {
        if(data.revision<=(responseRevision[channel]||0))return data;
        responseRevision[channel]=data.revision;
      }
      readApplied[channel]=readIssued[channel]=(readIssued[channel]||0)+1;
      merge(channel, [data.message]);
      markRead(channel);
      emit('sent', data.message);
    }
    return data;
  }

  async function report(id, reason) {
    if(typeof id==='string' && id.startsWith('clan:') && G.Clans) {
      const data=await G.Clans.chatReport(id,reason);
      if(data.error)throw Object.assign(new Error(data.error),{code:data.error});return data;
    }
    return await api('report', { method: 'POST', body: { v: VERSION, id, reason } });
  }

  async function gg(id) {
    const admission = accessEpoch;
    const data = await api('gg', { method: 'POST', body: { v: VERSION, id } });
    if (admission !== accessEpoch || !enabled()) return data;
    for (const channel of Object.keys(lists)) {
      const m = (lists[channel] || []).find(x => x.id === id);
      if (m) { m.gg = Number(data.count) || 0; emit('gg', { id, count: m.gg }); emit('channel', { channel, messages: lists[channel] }); break; }
    }
    return data;
  }

  /* One tick: the open channel always, the others for the badge. Called by the UI's 5 s timer; no request while the
     tab is hidden. A notification sound is played only for messages that were not caused by this page and only when
     the panel is closed; the UI owns the level mapping through a small WebAudio helper. */
  async function tick(openChannel = null) {
    if (!enabled() || document.hidden || halted) return;
    ticks++;
    const target = openChannel || active;
    await pollChannel(target);
    if (ticks % 6 === 0) {
      for (const c of channels()) {
        if (c.id === target) continue;
        if (c.id === 'group' || (c.id==='club' && c.locked)) continue;
        await pollChannel(c.id);
      }
    }
  }

  function notify(channel, count) {
    if (!count || count <= 0) return;
    const level = soundOf(channel);
    if (!level) return;
    const now = Date.now();
    if (now - lastSoundAt < 4000) return;
    lastSoundAt = now;
    if (G.Audio && typeof G.Audio.chat === 'function') G.Audio.chat(level);
    else if (G.Audio) G.Audio.sfx(level >= 3 ? 'confirm' : level === 2 ? 'click' : 'hover');
  }

  function setActive(channel) { active = channel; }

  /* One self-rescheduling timer owns every cycle. delay(): 10 s with the panel open, 60 s closed, 120 s after two
     failed cycles in a row; the first success restores the base. A hidden tab skips the cycle and sends nothing. */
  const delay = () => failures >= 2 ? SLOW_MS : (mode === 'open' ? POLL_OPEN_MS : PULSE_MS);
  async function cycle() {
    if (cycleBusy || !enabled() || halted || document.hidden) return;
    cycleBusy = true; lastCycleAt = Date.now(); pollFailed = false;
    const admission = accessEpoch;
    try {
      if (mode === 'open') await tick(active);
      else if (pulseOn()) await pulse();
      else await tick(null);
      if (admission !== accessEpoch) return;
      failures = pollFailed ? failures + 1 : 0;
    } catch { if (admission === accessEpoch) failures++; }
    finally { cycleBusy = false; }
  }
  function arm() {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
    if (!enabled() || halted) return;
    pollTimer = setTimeout(async () => { await cycle(); arm(); }, delay());
  }
  function startPolling(openChannel) {
    setActive(openChannel || active);
    mode = 'open'; arm();
  }
  /* Back to the closed-panel cadence; stopPolling(true) stops everything (signed out, disabled, halted). */
  function stopPolling(all = false) {
    if (soundTimer) clearTimeout(soundTimer); soundTimer = null;
    mode = 'closed';
    if (all === true) { if (pollTimer) clearTimeout(pollTimer); pollTimer = null; return; }
    arm();
  }
  /* Config refresh, sign-in and tab focus start or wake the cycle. */
  function startPulse() { if (!enabled() || halted || pollTimer) return; arm(); wake(); }   // the first cycle runs at once, so the counter shows without a 60 s wait
  function wake() {
    if (!enabled() || halted || document.hidden) return;
    if (Date.now() - lastCycleAt < FOCUS_GAP_MS) return;
    cycle().then(arm).catch(() => {});
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

  return {
    VERSION, refresh, readChannel, pollChannel, send, report, gg, tick, notify, clearClan, resetAccess,
    startPolling, stopPolling, startPulse, pulse, setActive, markRead, unread, totalUnread,
    prefs, setSound, setHidden, soundOf, hideNick, unhideNick, hiddenNicks, isHidden, sendWait,
    get online() { return online(); },
    get halted() { return halted; },
    get enabled() { return enabled(); },
    get config() { return cfg; },
    get configReady() { return configReady; },
    get channels() { return channels(); },
    get canPost() { return canPost(); },
    get me() { return me(); },
    messages(channel) { return messages(channel).slice(); },
    newest(channel) { return Number(newest[channel]) || 0; },
    on, off
  };
})();
