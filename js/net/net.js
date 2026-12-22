/* Room networking uses a star topology: the host talks to each guest over a WebRTC data channel and forwards shared events. Signaling (SDP and ICE) goes through the room service in signal.js; there is no database relay for gameplay. Each link is kept alive with a small ping, watched for silence, and repaired in place: first an ICE restart on the same connection, then a fresh connection, all inside a grace window during which the game keeps the player's slot. Peer modes: connecting, direct, unstable (silent for a moment), reconnecting (repair in progress), failed (grace expired) and closed (left). API includes open, close, send, toHost, broadcast, peer callbacks and connection-mode queries. */
G.Net = (() => {
  const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
                { urls: 'stun:stun.cloudflare.com:3478' }];
  const CONNECT_MS = 12000;   // First connection attempt budget before a fresh attempt.
  const PING_MS = 1000;       // Keepalive and round-trip probe on every open channel.
  const STALE_MS = 3000;      // Silence that marks a link unstable (the game shows "reconnecting").
  const RESTART_MS = 5000;    // Silence that triggers an ICE restart; repeated every RESTART_EVERY.
  const RESTART_EVERY = 4000;
  const REBUILD_MS = 20000;   // Silence after which the host replaces the connection entirely.
  const GRACE_MS = 45000;     // Silence after which the link is given up and the slot freed. Matches the server's lossGraceSeconds, and is the same budget the state recovery deadline uses.
  // A peer heard again inside the grace window gets one bounded reconnection window instead of expiring on
  // the silence deadline, so a network that comes back still has time to rebuild the link (the stand bar
  // calls this budget recoverS).
  const RECOVER_MS = 10000;
  const HANDSHAKE_MS = 3000;   // A new SDP exchange needs a moment after a long outage; it is not balance.
  // A state recovery on a live link is not a loss: while packets keep arriving the guest stays held and asks
  // for the snapshot again no more often than this, so a slow host never loses the guest's slot.
  const SNAPSHOT_MS = 5000;
  // A signaling socket that refuses a send is retried at the watchdog rate at most, never in a burst.
  const SIG_RETRY_MS = 500;
  // Held on a live link for this long means the host stopped applying state: the guest's run ends honestly
  // instead of hanging for ever. The owner can retune this number.
  const STALLED_MS = 120000;
  // Whole-state traffic has its own bounded unordered channel. Reliable facts bypass this budget.
  const HIGH_WATER = 64 * 1024;

  const cfg = () => G.COOP_CONFIG || {};
  const iceServers = () => cfg().ice && !(cfg().iceExpiresAt <= Date.now()) ? cfg().ice : STUN;
  const DIRECT_FIRST_MS = 9000, PAIR_TTL_MS = 30 * 60 * 1000, PAIR_CACHE_MAX = 128;
  // Tab-local hints contain no credentials and expire after a network can have changed.
  const relayPairs = new Map();
  const pairKey = u => JSON.stringify([uid, u].sort());
  function needsRelay(u) {
    const t = Date.now();
    for (const [key, until] of relayPairs) if (until <= t) relayPairs.delete(key);
    return relayPairs.has(pairKey(u));
  }
  function rememberRelay(u) {
    const key = pairKey(u);
    relayPairs.delete(key);
    if (relayPairs.size >= PAIR_CACHE_MAX) relayPairs.delete(relayPairs.keys().next().value);
    relayPairs.set(key, Date.now() + PAIR_TTL_MS);
  }
  function peerIce(u, p) {
    if (p.established || p.relay || needsRelay(u)) { p.relay = true; return iceServers(); }
    const stun = iceServers().map(s => ({ urls: (Array.isArray(s.urls) ? s.urls : [s.urls]).filter(url => /^stun:/.test(url)) })).filter(s => s.urls.length);
    return stun.length ? stun : STUN;
  }
  async function enableRelay(u, p) {
    if (p.established || p.relayLoading || Date.now() - (p.relayAttemptAt || 0) < 10000) return;
    p.relayLoading = true; p.relayAttemptAt = Date.now();
    try {
      if (G.Signal.ensureTurn && !(await G.Signal.ensureTurn())) return;
      if (!currentPeer(u, p) || p.established || p.mode === 'direct' || p.mode === 'closed' || p.mode === 'failed') return;
      if (!iceServers().some(s => (Array.isArray(s.urls) ? s.urls : [s.urls]).some(url => /^turns?:/.test(url)))) return;
      p.relay = true;
      // Fresh negotiation also handles an unanswered direct offer without rolling m-lines back.
      if (isHost) rebuild(u, p);
      else signal(u, { rq: 'restart', cid: p.cid, relay: 1 });
    } catch (e) { /* The existing connection deadline remains authoritative. */ }
    finally { p.relayLoading = false; }
  }

  let uid = null, roomId = null, isHost = false, hostUid = null, watchT = 0;
  const peers = new Map();         // uid -> peer record, see newRecord
  const handlers = new Set(), peerHandlers = new Set();
  const stats = { sent: 0, recv: 0, bytesSent: 0, bytesRecv: 0, skipped: 0, restarts: 0, rebuilds: 0, relaySent: 0 };
  let cidSeq = 0, genSeq = Math.floor(Date.now() / 10), build = null, buildPromise = null;
  const protocolErrors = new Map();
  let runKey = null, nativeMegaRun = false;
  const MEGA_VERSION = 'coop-mega/1';
  let resumeAdmission = null;
  function finishAdmission(a, state) {
    if (resumeAdmission !== a || a.settled) return;
    a.settled = true; clearTimeout(a.timer);
    if (state !== 'resumed') {
      // Suppress callbacks until the owned partial transport has been retired.
      if (roomId === a.room && peers.get(a.host) === a.peer && runKey === a.expected) close();
    }
    if (resumeAdmission === a) resumeAdmission = null;
    a.resolve({ state });
  }
  function admissionCurrent(a, p, dc, cid) {
    return resumeAdmission === a && !a.settled && a.signaled === true && roomId === a.room && uid === a.member.uid && hostUid === a.host &&
      a.peer === p && peers.get(a.host) === p && p.dc === dc && p.cid === cid && dc?.readyState === 'open' && a.stillCurrent();
  }
  function admitResume({ room, host, member, runKey: expected, stillCurrent, commit }, { timeoutMS = 8000 } = {}) {
    if (roomId || resumeAdmission || !expected || !stillCurrent()) return Promise.resolve({ state: 'deferred' });
    return new Promise(resolve => {
      const a = { room, host, member, expected, stillCurrent, commit, resolve, phase: 'pending', settled: false };
      resumeAdmission = a;
      a.timer = setTimeout(() => finishAdmission(a, 'deferred'), timeoutMS);
      try { open(room, false, host, member, a); } catch (e) { finishAdmission(a, 'deferred'); }
      if (resumeAdmission === a) a.peer = peers.get(host);
    });
  }
  function cancelResume() { const a = resumeAdmission; if (a && a.phase === 'pending') finishAdmission(a, 'superseded'); }

  /* Build fingerprint exchanged in hello. Order: the bundle fingerprint the page was loaded with (app.min.js?v=, read by
     G.Updater), a configured 64-hex runtimeHash, then a fallback chosen by what THIS page actually loaded:
     - packaged page (one bundle script): the bundle's own bytes, hashed exactly as tools/build.js names it
       (first 10 hex of SHA-1), so it equals the ?v= value a 1.44 client of the same build sends;
     - source page: the runtime inputs it loaded as separate scripts (game, net, coop, signal), SHA-256 as before.
     The page's own <script> elements name the files: the packaged bundle carries no source paths and never requests
     files that are not in the package (rule-22 closure rows 5-8). */
  const SOURCE_INPUTS = [/(^|\/)game\.js$/, /(^|\/)net\/net\.js$/, /(^|\/)net\/coop\.js$/, /(^|\/)net\/signal\.js$/];
  const BUNDLE = /(^|\/)app\.min\.js(\?|$)/;
  const hex = buf => [...new Uint8Array(buf)].map(n => n.toString(16).padStart(2, '0')).join('');
  async function bytesOf(src, cache) {
    const r = await fetch(src, { cache });
    if (!r.ok) throw new Error('runtime fingerprint unavailable');
    return new Uint8Array(await r.arrayBuffer());
  }
  async function identifyBuild() {
    if (G.Updater?.version) return G.Updater.version;
    if (/^[a-f0-9]{64}$/.test(cfg().runtimeHash || '')) return cfg().runtimeHash;
    const srcs = [...document.querySelectorAll('script[src]')].map(s => s.getAttribute('src') || '');
    const bundle = srcs.find(s => BUNDLE.test(s));
    if (bundle) {
      // The browser cache holds the bytes this page ran; a packaged build never falls through to source paths.
      return hex(await crypto.subtle.digest('SHA-1', await bytesOf(bundle, 'force-cache'))).slice(0, 10);
    }
    const files = SOURCE_INPUTS.map(re => srcs.find(s => re.test(s.split('?')[0])));
    if (files.some(f => !f)) throw new Error('runtime fingerprint unavailable');
    const parts = await Promise.all(files.map(f => bytesOf(f, 'no-store')));
    const bytes = new Uint8Array(parts.reduce((n, a) => n + a.length, 0));
    let at = 0; for (const a of parts) { bytes.set(a, at); at += a.length; }
    return hex(await crypto.subtle.digest('SHA-256', bytes));
  }

  /* The fingerprint is only needed once a peer channel actually opens: computing it earlier would race the
     room bootstrap (TURN credentials) for the same network and page it in before a connection exists. */
  function buildOnce() {
    if (!buildPromise) { buildPromise = identifyBuild(); buildPromise.catch(() => {}); }
    return buildPromise;
  }

  function reject(u, p, code) {
    protocolErrors.set(u, code); p.ready = false;
    setMode(u, p, 'failed');
    const pc = p.pc; p.pc = null; p.dc = null; p.du = null;
    try { pc?.close(); } catch (e) { /* Already closed. */ }
  }
  async function hello(u, p) {
    const dc = p.dc;
    try { build = await buildOnce(); } catch (e) { if (p.dc === dc) reject(u, p, 'build-unavailable'); return; }
    if (p.dc !== dc || !dc || dc.readyState !== 'open') return;
    rawSend(p, { k: '~hello', build, connGen: p.cid, runGen: p.runGen, runKey, megaVersion: MEGA_VERSION });
  }
  function control(u, p, m) {
    if (m?.k === '~hello' || m?.k === '~ack') p.megaVersion = m.megaVersion || null;
    if (nativeMegaRun && (m?.k === '~hello' || m?.k === '~ack') && p.megaVersion !== MEGA_VERSION) {
      reject(u,p,'mega-version');return true;
    }
    if (m?.k === '~hello' && !isHost) {
      const a = resumeAdmission;
      if (a) {
        const dc = p.dc, cid = p.cid;
        // Build completion may belong to an older channel in the same peer record.
        if (!build) {
          buildOnce().then(v => { if (admissionCurrent(a, p, dc, cid)) { build = v; control(u, p, m); } })
            .catch(() => { if (admissionCurrent(a, p, dc, cid)) finishAdmission(a, 'deferred'); });
          return true;
        }
        if (a.phase !== 'pending' || !admissionCurrent(a, p, dc, cid)) return true;
        if (m.build !== build || m.connGen !== cid || !Number.isSafeInteger(m.runGen) || m.runGen < p.runGen || m.runKey !== a.expected) return true;
        p.runKey = m.runKey; p.runGen = m.runGen;
        try {
          if (!rawSend(p, { k: '~ack', build, connGen: cid, runGen: p.runGen, megaVersion: MEGA_VERSION })) { finishAdmission(a, 'deferred'); return true; }
          if (!admissionCurrent(a, p, dc, cid)) { finishAdmission(a, 'superseded'); return true; }
          p.ready = true; a.phase = 'committing';
          if (a.commit() !== true || !admissionCurrent(a, p, dc, cid)) throw new Error('resume initialization incomplete');
          a.phase = 'committed'; finishAdmission(a, 'resumed');
          if (currentPeer(u, p) && p.dc === dc) { setMode(u, p, 'direct'); completeStateRecovery(p); }
        } catch (e) { a.phase = 'terminal-failed'; finishAdmission(a, 'initializer-failed'); }
        return true;
      }
      if (!build) { buildOnce().then(v => { build = v; if (peers.get(u) === p) control(u, p, m); }).catch(() => reject(u, p, 'build-unavailable')); return true; }
      if (m.build !== build) { rawSend(p, { k: '~reject', code: 'build-mismatch' }); reject(u, p, 'build-mismatch'); return true; }
      if (m.connGen !== p.cid || !Number.isSafeInteger(m.runGen) || m.runGen < p.runGen) return true;
      if (runKey && m.runKey !== runKey) return true;
      p.runKey = m.runKey; p.runGen = m.runGen;
      if (rawSend(p, { k: '~ack', build, connGen: p.cid, runGen: p.runGen, megaVersion: MEGA_VERSION })) { p.ready = true; if (!p.stateRecovering || p.cid !== p.stateRecoveryCid) setMode(u, p, 'direct'); completeStateRecovery(p); }
      return true;
    }
    if (m?.k === '~ack' && isHost) {
      if (m.build !== build) { reject(u, p, 'build-mismatch'); return true; }
      if (m.connGen === p.cid && m.runGen === p.runGen) { p.ready = true; if (!p.stateRecovering || p.cid !== p.stateRecoveryCid) setMode(u, p, 'direct'); completeStateRecovery(p);
        if (p.startPending) { const start = p.startPending; p.startPending = null; if (!send(u, start, false)) p.startPending = start; }
      }
      return true;
    }
    if (m?.k === '~reject') { reject(u, p, 'build-mismatch'); return true; }
    return false;
  }
  /* 1.42f: a host that reloaded keeps the key of its run and numbers its connections above anything the guests remember
     (a guest ignores an offer whose connection number is lower than the one it holds, js/net/net.js applySignal). */
  function seedHostResume(key) {
    if (!isHost || typeof key !== 'string' || !key) return false;
    runKey = key; nativeMegaRun = false; cidSeq = Math.max(cidSeq, Math.floor(Date.now() / 1000));
    return true;
  }
  function prepareRun(cfg) {
    if (!isHost) return cfg;
    if (G.Coop?.terminalPending) throw new Error('previous co-op events await acknowledgement');
    if (cfg.megaBinding && !G.Coop?.isVerifiedMegaStart?.(cfg)) throw new Error('native mega run is unverified');
    if (cfg.runKey && cfg.runKey === runKey) return cfg;
    nativeMegaRun = !!cfg.megaBinding;
    runKey = cfg.runKey = nativeMegaRun ? cfg.megaBinding.runKey : String(++genSeq) + ':' + String(cfg.seed);
    for (const [u, p] of peers) {
      p.runGen = ++genSeq; p.runKey = runKey; p.ready = false;
      snapshotClear(p);
      setMode(u, p, 'reconnecting'); hello(u, p);
    }
    return cfg;
  }
  function beginRun(cfg) {
    if (cfg.megaBinding && !G.Coop?.isVerifiedMegaStart?.(cfg)) throw new Error('native mega run is unverified');
    if (isHost) prepareRun(cfg);
    else {
      nativeMegaRun = !!cfg.megaBinding;
      if (typeof cfg.runKey !== 'string') { for (const [u, p] of peers) reject(u, p, 'run-uncommitted'); return; }
      runKey = cfg.runKey;
      for (const p of peers.values()) if (p.runKey !== runKey) { p.ready = false; snapshotClear(p); }
    }
  }
  function receive(u, p, m, reliable) {
    if (!currentPeer(u, p)) return;
    if (reliable && control(u, p, m)) return;
    if (resumeAdmission) return;
    if (!p.ready || m?.connGen !== p.cid || m?.runGen !== p.runGen || (runKey && p.runKey !== runKey)) return;
    if (reliable && (m.k === 'f' || m.k === 'k')) { reject(u, p, 'state-channel'); return; }
    if (!reliable && m.k !== 'f' && m.k !== 'k') { reject(u, p, 'unreliable-event'); return; }
    if (m.k === 'f' && (!Array.isArray(m.ev) || m.ev.length)) { reject(u, p, 'frame-events'); return; }
    if (!isHost && m.k === 'f' && G.CoopMetrics?.collecting) {
      try { G.CoopMetrics?.observe(p.metricsObservation?.turn, p.metricsObservation?.rtt, performance.now(), performance.now() - (p.metricsObservation?.at ?? -Infinity) < 3000 && G.Coop?.metricsPlaying === true && !document.hidden && p.mode === 'direct', p.metricsObservation?.at); } catch (e) { /* Observation is optional. */ }
    }
    deliver(u, m);
  }

  function emitPeer(u) {
    if (resumeAdmission) return;
    const p = peers.get(u);
    peerHandlers.forEach(fn => { try { fn(u, p ? p.mode : 'closed', p ? p.failReason : undefined); } catch (e) { console.warn(e); } });
  }
  function setMode(u, p, mode) {
    if (p.mode === mode) return;
    p.mode = mode;
    p.modeAt = Date.now();
    // A usable link starts a new episode: the silence clock and the reconnection window are both cleared.
    if (mode === 'direct') { p.lostAt = 0; p.recoverAt = 0; p.established = true; }
    emitPeer(u);
  }
  /* A peer is heard again after a loss while it still has time left: one bounded reconnection window opens
     from that packet. The window starts once per episode and is never extended by later packets, so two
     losses in a row cannot add their windows together. */
  function heard(p) {
    const t = Date.now();
    if (p.mode === 'direct' || !p.lostAt || p.recoverAt) return;
    if (t >= graceDeadline(p)) return;
    p.recoverAt = t;
  }
  /* The slot, the state recovery and the silence deadline share one instant: silence of GRACE_MS after the
     loss marks it, and a reconnection opened by a returning packet moves it to RECOVER_MS after that packet.
     The silence clock is the link's, not the state stream's: any packet, the keepalive ping included, renews it.
     A host that stalls (a slow device) keeps the guest on the same slot instead of ending the guest's run.
     Only genuine silence stamps a loss, so a state recovery on a live line never opens the shorter window. */
  function graceDeadline(p) {
    // The forty five second hold is measured from the loss mark, not from the newest packet: a peer that answers and
    // then goes silent again must not push the deadline forward for another full window.
    const mark = p.lostAt || (p.lastRx ? p.lastRx + STALE_MS : 0);
    // While the host is replacing a lost connection, give the SDP handshake three more seconds before the
    // silence deadline, so a thirty second outage still lands inside the hold rather than a second after it.
    const grace = mark + GRACE_MS + (p.stateRecovering ? HANDSHAKE_MS : 0);
    // The slot is held for GRACE_MS from the loss mark. A packet heard inside that window proves the line is
    // back and opens one bounded recovery window of its own, but a transient packet must never shorten the
    // forty five second hold: use the later of the two. State recovery alone never stamps a loss, so a slow host
    // on a live line keeps the slot.
    return p.recoverAt ? Math.max(grace, p.recoverAt + RECOVER_MS) : grace;
  }

  /* Retire a peer record with a reason the game can turn into honest words: 'lost' for a line that went
     silent, 'stalled' for a live line whose host stopped applying state. */
  function failPeer(u, p, reason) {
    p.ready = false; p.failReason = reason;
    const old = p.pc; p.pc = null; p.dc = null; p.du = null;
    try { if (old) old.close(); } catch (e) { /* Already closed. */ }
    setMode(u, p, 'failed');
    peers.delete(u);
  }

  // Room lifecycle.

  /* @param id Room id. @param host Whether this client hosts. @param hostId Host uid. @param me {uid, name, dex, shiny}. */
  function open(id, host, hostId, me, admission = null) {
    if (!admission && resumeAdmission) cancelResume();
    if (roomId === id) return;
    if (!admission) close();
    // The lobby (social-ui.js) passes no identity yet; the account is the signaling identity.
    me = me || { uid: (G.Social.me || {}).uid, name: (G.Social.me || {}).name, dex: G.DB.save && G.DB.save.partner };
    uid = me.uid; roomId = id; isHost = host; hostUid = hostId;
    protocolErrors.clear(); runKey = admission ? admission.expected : null; build = null; buildPromise = null;
    G.Signal.on(onSignalEvent);
    if (!isHost) { peers.set(hostId, newRecord()); if (admission) admission.peer = peers.get(hostId); }
    G.Signal.connect({ room: id, uid, name: me.name, dex: me.dex, shiny: me.shiny, host });
    watchT = setInterval(watch, 500);
  }

  function close() {
    const a = resumeAdmission;
    if (a && !a.settled) { a.settled = true; clearTimeout(a.timer); a.resolve({ state: a.phase === 'committing' ? 'initializer-failed' : 'superseded' }); }
    for (const u of [...peers.keys()]) drop(u, true);
    if (roomId) { G.Signal.off(onSignalEvent); G.Signal.leave(); }
    clearInterval(watchT);
    roomId = null; isHost = false; hostUid = null; nativeMegaRun = false;
    if (resumeAdmission === a) resumeAdmission = null;
  }

  function onSignalEvent(ev, a, b) {
    // The room service owns identity: the lobby's uid is only a hint until hello arrives.
    if (ev === 'hello') {
      if (resumeAdmission && (a.uid !== resumeAdmission.member.uid || a.host !== resumeAdmission.host)) { finishAdmission(resumeAdmission, 'deferred'); return; }
      if (resumeAdmission) resumeAdmission.signaled = true;
      uid = a.uid; hostUid = a.host; isHost = uid === hostUid;
      // A pre-hello guest record can be this client once authenticated identity arrives.
      drop(uid, true);
    }
    else if (ev === 'sig') onSignal(a, b);
    else if (ev === 'members') syncMembers(a.map(m => m.uid));
    else if (ev === 'closed') for (const u of [...peers.keys()]) drop(u);
    // The signaling socket is back after a loss: a guest asks for a restart at once instead of waiting.
    else if (ev === 'state' && a === 'open' && !isHost) { const p = peers.get(hostUid); if (p && p.mode !== 'direct' && p.mode !== 'connecting') repair(hostUid, p, true); }
  }

  /* The host connects new members and forgets those the room service removed. */
  function syncMembers(uids) {
    if (!roomId) return;
    if (isHost) {
      for (const u of uids) if (u !== uid && !peers.has(u) && peers.size < playerLimit() - 1) connect(u);
      for (const u of [...peers.keys()]) if (!uids.includes(u)) drop(u);
    } else if (!uids.includes(hostUid)) drop(hostUid);
  }

  // WebRTC.

  function playerLimit() { return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 1000 ? 3 : 4; }

  function newRecord() {
    return { roomId, pc: null, dc: null, cid: 0, mode: 'connecting', modeAt: Date.now(), t0: Date.now(), directStartedAt: Date.now(), lastRx: 0, lostAt: 0,
             restartAt: 0, rtt: 0, turn: false, pendingIce: [], restarts: 0, ready: false, runGen: 0, snapAt: -Infinity, snapBy: 0, sigFailAt: 0 };
  }

  // A retained callback is not a current peer after leave, replacement or a same-room reopen.
  function currentPeer(u, p) { return !!roomId && p.roomId === roomId && peers.get(u) === p; }

  // One recovery budget per peer, shared by both channels: the in-band snapshot request that Coop sends and the
  // signaling rebuild that Net sends must not add up to two independent rates. A held guest asks once per
  // SNAPSHOT_MS in total; a new connection generation keeps the window of an unfinished recovery episode,
  // while a finished recovery, a new run or a new peer record may start again with an immediate request.
  function snapshotOpen(u, t) {
    const p = peers.get(u);
    return !!p && t - (p.snapAt ?? -Infinity) >= SNAPSHOT_MS;
  }
  function snapshotSpend(u, t, by) { const p = peers.get(u); if (p) { p.snapAt = t; if (by) p.snapBy = by; } }
  function snapshotClear(p) { p.snapAt = -Infinity; }

  function makePc(u, p) {
    let pc;
    try { pc = new RTCPeerConnection({ iceServers: peerIce(u, p) }); }
    catch (e) { setMode(u, p, 'failed'); return null; }
    p.pc = pc;
    p.turn = false;
    const cid = p.cid;
    pc.onicecandidate = e => { if (e.candidate && p.pc === pc) signal(u, { c: e.candidate.toJSON(), cid }); };
    pc.oniceconnectionstatechange = () => {
      if (p.pc !== pc) return;
      // A failed ICE agent cannot recover by itself: restart at once instead of waiting for silence.
      if (pc.iceConnectionState === 'failed') repair(u, p, true);
    };
    return pc;
  }

  function wireChannel(u, p, dc) {
    p.dc = dc;
    dc.onopen = () => { if (p.dc !== dc) return; p.lastRx = Date.now(); if (isHost) hello(u, p); checkTurn(u, p); };
    // A closed channel means the SCTP association is gone; only a fresh connection helps.
    dc.onclose = () => { if (p.dc === dc && p.mode !== 'closed') { p.dc = null; if (!p.lostAt) p.lostAt = Date.now(); setMode(u, p, 'reconnecting'); if (isHost) rebuild(u, p); } };
    dc.onmessage = e => {
      if (!currentPeer(u, p) || p.dc !== dc || typeof e.data !== 'string' || e.data.length > 262144) return;
      p.lastRx = Date.now();
      heard(p);
      stats.bytesRecv += e.data.length || 0;
      if (p.ready && !p.stateRecovering && p.mode !== 'direct' && p.mode !== 'closed') setMode(u, p, 'direct');
      let m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m && m.k === '~p') { rawSend(p, { k: '~q', a: m.a, remoteAt: Date.now() }); return; }
      if (m && m.k === '~q') { const r = Date.now() - m.a; if (!isHost && Number.isFinite(m.remoteAt) && r >= 0 && (p.clockRTT === undefined || r <= p.clockRTT)) { p.clockRTT = r; p.clockOffset = m.remoteAt - (m.a + r / 2); } p.rtt = p.rtt ? p.rtt * 0.8 + r * 0.2 : r; return; }
      receive(u, p, m, true);
    };
  }

  /* Second channel for whole-state frames: unordered, never retransmitted. A lost frame is simply replaced by
     the next one, so packet loss no longer delays everything queued behind it (head-of-line blocking). */
  function wireState(u, p, du) {
    p.du = du;
    du.onclose = () => { if (p.du === du) p.du = null; };
    du.onmessage = e => {
      if (p.du !== du || typeof e.data !== 'string' || e.data.length > 262144) return;
      p.lastRx = Date.now();
      heard(p);
      stats.bytesRecv += e.data.length || 0;
      if (p.ready && !p.stateRecovering && p.mode !== 'direct' && p.mode !== 'closed' && p.dc && p.dc.readyState === 'open') setMode(u, p, 'direct');
      let m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      receive(u, p, m, false);
    };
  }

  /* Detect channels relayed through TURN and reduce frame frequency to limit bandwidth. */
  async function checkTurn(u, p) {
    try {
      const pc = p.pc, st = await pc.getStats();
      if (!currentPeer(u, p) || p.pc !== pc) return;
      const selected = [];
      st.forEach(s => {
        if (s.type === 'transport' && s.selectedCandidatePairId) selected.push(st.get(s.selectedCandidatePairId));
      });
      // Legacy stats may identify selection on the pair itself. Nomination alone is not selection.
      if (!selected.length) st.forEach(s => { if (s.type === 'candidate-pair' && s.selected === true) selected.push(s); });
      const pairs = selected.filter(s => s?.type === 'candidate-pair' && s.state === 'succeeded');
      if (!pairs.length) return;
      p.turn = pairs.some(s => st.get(s.localCandidateId)?.candidateType === 'relay' || st.get(s.remoteCandidateId)?.candidateType === 'relay');
      if (p.turn) rememberRelay(u);
      else relayPairs.delete(pairKey(u));
    } catch (e) { /* Ignored. */ }
  }

  /* Host opens a guest connection, or replaces a dead one while keeping the record. */
  async function connect(u, keep) {
    if (!roomId) return;
    let p = peers.get(u);
    if (!p) { p = newRecord(); peers.set(u, p); emitPeer(u); }
    else if (!keep) return;
    p.cid = ++cidSeq * 1000 + Math.floor(Math.random() * 1000);
    p.runGen = ++genSeq; p.runKey = runKey; p.ready = false;
    p.t0 = Date.now();
    const pc = makePc(u, p);
    if (!pc) return;
    wireChannel(u, p, pc.createDataChannel('g', { ordered: true }));
    // State never falls back to the reliable fact channel, including forced flushes.
    wireState(u, p, pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 }));
    try {
      await pc.setLocalDescription(await pc.createOffer());
      p.offerN = (p.offerN || 0) + 1;
      if (p.pc === pc && peers.get(u) === p) signal(u, { sdp: pc.localDescription.toJSON(), cid: p.cid, n: p.offerN, ...(p.relay ? { relay: 1 } : {}) });
    } catch (e) { console.warn('[Net] offer:', e.message); }
  }

  /* Repair a silent or failed link: the host restarts ICE on the same connection; a guest asks the host. */
  async function repair(u, p, now) {
    if (!roomId || p.mode === 'closed' || p.mode === 'failed') return;
    const t = Date.now();
    if (!now && t - p.restartAt < RESTART_EVERY) return;
    p.restartAt = t;
    if (!p.lostAt) p.lostAt = t;
    if (p.mode === 'direct' || p.mode === 'unstable' || p.mode === 'connecting') setMode(u, p, 'reconnecting');
    if (!isHost) { signal(u, { rq: 'restart', cid: p.cid }); return; }
    if (p.repairing) return;
    const pc = p.pc;
    if (!pc || pc.signalingState === 'closed') { rebuild(u, p); return; }
    // Never roll a local offer back to fit a restart offer in: browsers may renumber the m-lines of the next
    // offer, and the peer then refuses it ("order of m-lines in subsequent offer doesn't match"). Replacing the
    // connection is the honest repair when a negotiation is already in progress.
    // Our own restart offer is already waiting for its answer: there is nothing to send until it arrives.
    if (pc.signalingState === 'have-local-offer') return;
    // A remote offer we have not answered yet is a glare: replacing the connection is safer than answering over it.
    if (pc.signalingState !== 'stable') { rebuild(u, p); return; }
    stats.restarts++; p.restarts++; p.repairing = true;
    try {
      // Established links keep their original repair ladder. Offer configured relay candidates at its
      // ICE-restart step, without replacing a live connection merely because the initial 9s elapsed.
      if (p.established && typeof pc.setConfiguration === 'function') {
        try { pc.setConfiguration({ iceServers: iceServers() }); } catch (e) { /* Keep the normal ICE repair on its current configuration. */ }
      }
      await pc.setLocalDescription(await pc.createOffer({ iceRestart: true }));
      p.offerN = (p.offerN || 0) + 1;
      if (p.pc === pc && peers.get(u) === p) signal(u, { sdp: pc.localDescription.toJSON(), cid: p.cid, r: 1, n: p.offerN, ...(p.relay ? { relay: 1 } : {}) });
    } catch (e) { if (p.pc === pc) { console.warn('[Net] ice restart:', e.message); rebuild(u, p); } }
    finally { p.repairing = false; }
  }

  /* Host: replace the connection but keep the peer record and its grace clock. */
  function rebuild(u, p) {
    if (!isHost || !roomId || p.mode === 'closed' || p.mode === 'failed') return;
    stats.rebuilds++;
    const old = p.pc; p.pc = null; p.dc = null; p.du = null;
    try { if (old) old.close(); } catch (e) { /* Ignored. */ }
    p.restartAt = Date.now();
    connect(u, true);
  }

  function completeStateRecovery(p) {
    // Old-generation keepalives or repeated hello cannot acknowledge a replacement request.
    if (p.stateRecovering && p.cid === p.stateRecoveryCid) return;
    p.stateRecovering = false; p.stateRecoveryStarted = null;
    // A handshake is not applied state: the window of an unfinished recovery stays closed here. It is opened by
    // a genuinely applied fresh state, a new run or a new peer record, all of which are handled where they happen.
  }

  // Retire a stalled SCTP association without changing room/run identity or logical event cursors.
  function rebuildState(u, p) {
    const t = Date.now();
    if (!p.ready || p.stateRecovering || t - (p.stateRecoveryAt ?? -Infinity) < RESTART_EVERY) return false;
    p.stateRecoveryAt = t; p.stateRecovering = true; p.stateRecoveryStarted = t; p.stateRecoveryCid = p.cid;
    // A rebuild on a live line is not a loss: the silence clock keeps running from the last packet, and only
    // genuine silence opens the shorter reconnection window.
    setMode(u, p, 'reconnecting');
    rebuild(u, p);
    return true;
  }
  /* Emit one recovery request on the signaling channel. The socket reports a refused send by throwing, so a
     failed enqueue must not spend the shared window, must not open a recovery this client never asked for, and
     must not be retried at the watchdog rate: the caller only spends the window after this returns true. */
  function emitRecovery(u, p) {
    const t = Date.now();
    if (t - (p.sigFailAt || 0) < SIG_RETRY_MS) return false;
    try {
      signal(u, { rq: 'state-rebuild', cid: p.cid, runGen: p.runGen, runKey });
      p.sigFailAt = 0;
      return true;
    } catch (e) {
      if (!p.sigFailAt) console.warn('[Net] recovery signal:', e.message);
      p.sigFailAt = t;
      return false;
    }
  }
  function recoverState(u) {
    const p = peers.get(u), t = Date.now();
    if (!roomId || !runKey || !p || !p.ready || p.mode === 'closed' || p.mode === 'failed') return false;
    if (isHost) return rebuildState(u, p);
    // The shared budget also covers Coop's in-band request, so the two channels cannot double the rate. The
    // budget is spent only after the signaling enqueue was accepted; a refused socket leaves the window to the
    // in-band fallback instead of blocking it for five seconds.
    if (p.stateRecovering || !snapshotOpen(u, t)) return false;
    if (!emitRecovery(u, p)) return false;
    p.stateRecoveryAt = t; p.stateRecovering = true; p.stateRecoveryStarted = t; p.stateRecoveryCid = p.cid;
    p.snapAt = t; p.snapBy = 'signal';
    setMode(u, p, 'reconnecting');
    return true;
  }
  /* A retry of an already open recovery, callable from either scheduler: the co-op tick asks for it before it
     falls back to the in-band channel, so a restored socket is used at the first free shared window instead of
     losing every boundary to the cheaper path. Returns true only when this call actually emitted the request.
     The retry belongs to the generation the recovery was opened on. While a replacement handshake or a run
     change is still unconfirmed the host cannot answer a request for that record, so the window is left unspent
     instead of being billed for a retry that would be dropped. The watchdog applies the same two conditions
     before its own re-ask, so both schedulers charge the window only for a record they can ask about. */
  function retryRecovery(u) {
    const p = peers.get(u), t = Date.now();
    if (!p || !p.stateRecovering || !p.ready || p.mode === 'closed' || p.mode === 'failed') return false;
    if (p.cid !== p.stateRecoveryCid) return false;
    if (!snapshotOpen(u, t)) return false;
    if (!emitRecovery(u, p)) return false;
    p.stateRecoveryAt = t; p.snapAt = t; p.snapBy = 'signal';
    return true;
  }

  /* Watchdog: keepalive pings, silence detection and the repair ladder. */
  function watch() {
    const t = Date.now();
    for (const [u, p] of peers) {
      if (p.mode === 'closed' || p.mode === 'failed') continue;
      if (!p.established && !p.relay && p.mode !== 'direct' && t - p.directStartedAt >= DIRECT_FIRST_MS) enableRelay(u, p);
      if (p.mode === 'direct' && !p.turn && t - (p.turnCheckAt || 0) >= 10000) { p.turnCheckAt = t; checkTurn(u, p); }
      if (p.stateRecovering) {
        // Freshness recovery has its own budget; old-channel traffic cannot renew it, but a peer heard again
        // does open the same reconnection window as the silence path below.
        if (t >= graceDeadline(p)) {
          failPeer(u, p, 'lost'); continue;
        }
        // A live line whose host stopped applying state is not a lost link: the guest stays held and re-asks
        // at most once per SNAPSHOT_MS, sharing that window with the in-band request Coop sends. The re-ask
        // belongs to a record the run has confirmed: after a run change the record keeps its generation number
        // and loses its confirmation, and asking the host to rebuild that record would bill the window for a
        // request the hello of the new run has not made reachable yet. Only the stall fuse below ends the run,
        // and only once the link itself has been quiet for the stall budget.
        if (!isHost && p.ready && p.cid === p.stateRecoveryCid && snapshotOpen(u, t) && emitRecovery(u, p)) {
          p.stateRecoveryAt = t;
          p.snapAt = t;
          p.snapBy = 'signal';
        }
        if (p.stateRecoveryStarted && t - p.stateRecoveryStarted >= STALLED_MS && t - p.lastRx <= STALE_MS) {
          failPeer(u, p, 'stalled'); continue;
        }
      }
      if (isHost && !p.ready && p.dc?.readyState === 'open') hello(u, p);
      if (p.ready && p.startPending) { const start = p.startPending; if (send(u, start, false)) p.startPending = null; }
      if (p.dc && p.dc.readyState === 'open' && t - (p.pingAt || 0) >= PING_MS) { p.pingAt = t; rawSend(p, { k: '~p', a: t }); }
      // Optional read-only stats reuse this scheduler; no new timer or gameplay message.
      if (!isHost && G.CoopMetrics?.collecting && G.Coop?.metricsPlaying === true && !document.hidden && p.mode === 'direct' && !p.metricsFlight && t - (p.metricsAt || 0) >= 1000) {
        p.metricsAt = t; p.metricsFlight = true;
        const pc = p.pc;
        G.CoopMetrics.sample(pc).then(value => { if (currentPeer(u, p) && p.pc === pc) p.metricsObservation = value; })
          .catch(() => {}).finally(() => { p.metricsFlight = false; });
      }
      if (p.mode === 'connecting') {
        if (t - p.t0 > CONNECT_MS) { if (!p.lostAt) p.lostAt = p.t0; if (isHost) rebuild(u, p); else repair(u, p, true); }
      } else {
        const quiet = t - p.lastRx;
        // The grace window starts when the line became silent, not at the last packet: the deadline is
        // STALE_MS + GRACE_MS from that packet, so it never lands on the packet itself and does not depend on
        // how often this watchdog happens to run.
        if (p.mode === 'direct' && quiet > STALE_MS) { p.lostAt = p.lastRx + STALE_MS; setMode(u, p, 'unstable'); }
        // Silence is silence whatever the mode: a peer that has not been heard for STALE_MS marks a loss, so a
        // recovery that runs on a genuinely dead line keeps the forty five second budget and the shorter window.
        else if (quiet > STALE_MS && !p.lostAt) p.lostAt = p.lastRx + STALE_MS;
        if (p.mode !== 'direct' && quiet > RESTART_MS) {
          if (isHost && quiet > REBUILD_MS && t - p.restartAt > RESTART_EVERY && p.restarts >= 2) { p.restarts = 0; rebuild(u, p); }
          else repair(u, p);
        }
      }
      // A host that moved to the background is not a lost line: that case keeps its own longer budget and is
      // a deliberate exception to the single forty five second grace. Otherwise the shared deadline applies, and a
      // returning packet opened the reconnection window inside it.
      if (p.lostAt && p.mode !== 'direct' && t >= (!isHost && G.Coop?.hostAway ? (p.lostAt + 120000) : graceDeadline(p))) {
        clearTimeout(p.timer);
        const oldPc = p.pc; p.pc = null; p.dc = null; p.du = null;
        try { if (oldPc) oldPc.close(); } catch (e) { /* Ignored. */ }
        setMode(u, p, 'failed');
        // Terminal for this record; a later offer or membership change starts a fresh one.
        peers.delete(u);
      }
    }
  }

  async function onSignal(from, sig) {
    if (!sig || typeof sig !== 'object' || (!isHost && from !== hostUid) || !peers.has(from)) return;
    // Signals of one peer are applied one at a time. Two overlapping negotiations (a restart offer racing an
    // answer, a competing offer during our own offer) otherwise leave the SDP states out of step: the browser
    // rejects the answer in the "stable" state, and a later offer no longer matches the m-line order.
    const peer = peers.get(from);
    const next = (peer.sigChain || Promise.resolve()).then(() => applySignal(from, sig)).catch(() => {});
    peer.sigChain = next;
    await next;
  }

  async function applySignal(from, sig) {
    let p = peers.get(from);
    if (!p) return;
    // Signaling is evidence of recovery only after its run, connection and negotiation have been accepted.
    // heard() opens at most one window per loss episode and refuses packets after the deadline.
    if (sig.runKey !== undefined && sig.runKey !== runKey) return;
    try {
      if (sig.rq === 'state-rebuild') {
        if (isHost && runKey && sig.runKey === runKey && sig.cid === p.cid && sig.runGen === p.runGen) { heard(p); rebuildState(from, p); }
        return;
      }
      // The legacy restart envelope has no run identity, so it may request repair but cannot open a window.
      if (sig.rq === 'restart') {
        if (isHost && sig.cid === p.cid) {
          if (sig.relay === 1 && !p.relay && p.mode !== 'direct') enableRelay(from, p);
          else repair(from, p, false);
        }
        return;
      }
      if (sig.sdp && sig.sdp.type === 'offer') {
        if (isHost) return;
        if (!Number.isSafeInteger(sig.cid) || sig.cid < p.cid) return;
        if (!p || p.mode === 'closed') { p = newRecord(); peers.set(from, p); }
        if (sig.cid === p.cid && sig.n && p.remoteOfferN && sig.n <= p.remoteOfferN) return;
        if (sig.relay === 1) {
          p.relay = true;
          if (p.pc?.setConfiguration) p.pc.setConfiguration({ iceServers: iceServers() });
        }
        p.remoteOfferN = sig.n || 0;
        if (sig.r && p.pc && p.cid === sig.cid) {
          // ICE restart on the existing connection. The guest is the polite side: a host offer that arrives
          // while our own offer is still pending wins, so the pending offer is rolled back before it is applied
          // (a polite rollback is exactly the case the browser supports; it never renumbers the host's m-lines).
          if (p.pc.signalingState === 'have-local-offer') await p.pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
          await p.pc.setRemoteDescription(sig.sdp);
          heard(p);
          await p.pc.setLocalDescription(await p.pc.createAnswer());
          signal(from, { sdp: p.pc.localDescription.toJSON(), cid: p.cid, n: sig.n });
          return;
        }
        // A fresh connection replaces any previous one; the grace clock keeps running.
        const old = p.pc; p.pc = null; p.dc = null; p.du = null;
        try { if (old) old.close(); } catch (e) { /* Ignored. */ }
        p.cid = sig.cid; p.ready = false; p.t0 = Date.now();
        const pc = makePc(from, p);
        if (!pc) return;
        pc.ondatachannel = e => { if (p.pc === pc) { if (e.channel.label === 'u') wireState(from, p, e.channel); else if (e.channel.label === 'g') wireChannel(from, p, e.channel); } };
        await pc.setRemoteDescription(sig.sdp);
        if (peers.get(from) === p && p.pc === pc) heard(p);
        await pc.setLocalDescription(await pc.createAnswer());
        signal(from, { sdp: pc.localDescription.toJSON(), cid: p.cid, n: sig.n });
        for (const c of p.pendingIce.splice(0)) if (c.cid === p.cid) await pc.addIceCandidate(c.c).catch(() => {});
      } else if (sig.sdp && sig.sdp.type === 'answer') {
        // Only the answer to the latest offer counts; answers to superseded restart offers are ignored.
        if (p && p.pc && p.cid === sig.cid && sig.n === p.offerN && p.pc.signalingState === 'have-local-offer') {
          const pc = p.pc;
          await pc.setRemoteDescription(sig.sdp);
          if (peers.get(from) === p && p.pc === pc) heard(p);
        }
      } else if (sig.c) {
        // Candidates of an older connection are ignored; early ones wait for the offer.
        if (p && p.pc && p.cid === sig.cid && p.pc.remoteDescription) await p.pc.addIceCandidate(sig.c).catch(() => {});
        else if (p) { p.pendingIce.push(sig); if (p.pendingIce.length > 64) p.pendingIce.shift(); }
      }
    } catch (e) {
      console.warn('[Net] signaling:', e.message);
    }
  }

  /* T025 A1: the room service moved the run's leadership. The link follows it in place: every old peer record is retired
     silently (the run continues, so this is not a departure), the run key is kept, and a new leader numbers its
     connections above anything the members remember (the same rule as seedHostResume). */
  function a1Retarget(next, key) {
    if (!roomId || typeof next !== 'string' || !next || resumeAdmission) return false;
    for (const u of [...peers.keys()]) drop(u, true);
    hostUid = next; isHost = next === uid;
    if (typeof key === 'string' && key) runKey = key;
    if (isHost) { nativeMegaRun = false; cidSeq = Math.max(cidSeq, Math.floor(Date.now() / 1000)); syncMembers((G.Signal.members || []).map(m => m.uid)); }
    else peers.set(next, newRecord());
    return true;
  }

  function signal(to, sig) { G.Signal.send(to, sig); }

  function drop(u, silent) {
    const p = peers.get(u);
    if (!p) return;
    p.mode = 'closed';
    try { if (p.dc) p.dc.close(); } catch (e) { /* Ignored. */ }
    try { if (p.pc) p.pc.close(); } catch (e) { /* Ignored. */ }
    peers.delete(u);
    if (!silent) emitPeer(u);
  }

  // Transport send and receive.

  function rawSend(p, msg) {
    try { const s = JSON.stringify(msg); p.dc.send(s); stats.bytesSent += s.length; return true; } catch (e) { return false; }
  }

  /* Returns false when the message was not sent. Droppable messages (whole-state frames) are skipped while
     the channel is backed up, so a slow link degrades the frame rate instead of filling the send buffer. */
  function send(to, msg, droppable) {
    if (resumeAdmission) return false;
    if (!roomId) return false;
    const p = peers.get(to);
    if (!p || !p.ready || !p.dc || p.dc.readyState !== 'open') return false;
    if (msg.k === 'f' && (!Array.isArray(msg.ev) || msg.ev.length)) { reject(to, p, 'frame-events'); return false; }
    msg = Object.assign({}, msg, { runGen: p.runGen, connGen: p.cid });
    // A keep-only list is a tiny state-channel message: it may pass the high-water mark that skips whole frames,
    // because it is what removes replicas the host no longer has when ordinary frames are being dropped.
    const state = msg.k === 'f' || msg.k === 'k';
    const ch = state ? p.du : p.dc;
    if (!ch || ch.readyState !== 'open') return false;
    if (state && msg.k === 'f' && ch.bufferedAmount > HIGH_WATER) { stats.skipped++; return false; }
    stats.sent++;
    try { const s = JSON.stringify(msg); ch.send(s); stats.bytesSent += s.length; return true; } catch (e) { return false; }
  }

  function toHost(msg, droppable) { return !isHost && hostUid ? send(hostUid, msg, droppable) : false; }
  function broadcast(msg, except) {
    if (msg.k === 'start') prepareRun(msg);
    for (const [u, p] of peers) if (u !== except && !send(u, msg) && msg.k === 'start') p.startPending = Object.assign({}, msg);
  }

  function deliver(from, msg) {
    stats.recv++;
    handlers.forEach(fn => { try { fn(from, msg); } catch (e) { console.error('[Net] message:', e); } });
  }

  return {
    open, close, syncMembers, seedHostResume, a1Retarget, send, toHost, broadcast, playerLimit, beginRun, prepareRun, recoverState, admitResume, cancelResume,
    megaCompatible(members) { return members.every(m => m.uid === uid || (peers.get(m.uid)?.ready && peers.get(m.uid)?.megaVersion === MEGA_VERSION)); },
    stateRecovering(u) { return !!peers.get(u)?.stateRecovering; },
    /* The shared recovery budget, exposed so the co-op layer can spend the same window with its in-band
       request instead of keeping a second, faster clock of its own. */
    snapshotAllowed(u) { return snapshotOpen(u, Date.now()); },
    snapshotTaken(u) { snapshotSpend(u, Date.now(), 'inband'); },
    snapshotReset(u) { const p = peers.get(u); if (p) snapshotClear(p); },
    retryRecovery,
    /* One shared window, two channels, explicit ownership: read-only view for the co-op layer and for evidence. */
    snapshotState(u) {
      const p = peers.get(u), t = Date.now();
      return p ? { recovering: !!p.stateRecovering, allowed: snapshotOpen(u, t), lastBy: p.snapBy,
        failing: !!p.sigFailAt, sinceMS: p.snapAt === -Infinity ? null : t - p.snapAt } : null;
    },
    /* True while the co-op layer should leave the shared window to the signaling recovery: a recovery is open
       and its last attempt was accepted. After a refused send the in-band channel may use the free window. */
    snapshotYield(u) { const p = peers.get(u); return !!p && p.stateRecovering && !p.sigFailAt; },
    endRun() { runKey = null; nativeMegaRun = false; },
    generation(u) { const p = peers.get(u); return p?.ready ? { runGen: p.runGen, connGen: p.cid } : null; },
    protocolError(u) { return protocolErrors.get(u) || null; },
    repairNow() { for (const [u, p] of peers) repair(u, p, true); },
    /* Fresh TURN credentials from the room service. A working link is never torn: browsers that can change
       their configuration are updated in place, and only records that have no direct channel yet are rebuilt. */
    refreshIce() {
      for (const [u, p] of peers) {
        if (!p.pc || p.mode === 'closed' || p.mode === 'failed') continue;
        const servers = p.mode === 'direct' ? iceServers() : peerIce(u, p);
        if (typeof p.pc.setConfiguration === 'function') {
          try { p.pc.setConfiguration({ iceServers: servers }); continue; }
          catch (e) { /* The next repair reads the new configuration anyway. */ }
        }
        if (p.mode === 'direct') continue;
        if (isHost) rebuild(u, p);
        else repair(u, p, true);
      }
    },
    get roomId() { return roomId; },
    on(fn) { handlers.add(fn); }, off(fn) { handlers.delete(fn); },
    onPeer(fn) { peerHandlers.add(fn); },
    mode(u) { const p = peers.get(u); return p ? p.mode : 'closed'; },
    /* Links that are not plainly direct use a lower send frequency. */
    slow(u) { const p = peers.get(u); return !p || p.mode !== 'direct'; },
    /* TURN-backed direct channels use a moderately reduced send frequency. */
    // The retired experimental switch is never enabled by the mandatory state channel.
    fast() { return false; },
    hostNow() { if (isHost) return Date.now(); const p = peers.get(hostUid); return Number.isFinite(p?.clockOffset) ? Date.now() + p.clockOffset : null; },
    viaTurn(u) { const p = peers.get(u); return !!p && p.mode === 'direct' && !!p.turn; },
    /* Diagnostics for the stand and the lobby: mode, smoothed round trip, queued bytes, silence. */
    info(u) { const p = peers.get(u); return p ? { mode: p.mode, rtt: Math.round(p.rtt), buf: p.dc ? p.dc.bufferedAmount : 0, stateBuf: p.du ? p.du.bufferedAmount : 0, quiet: p.lastRx ? Date.now() - p.lastRx : -1, turn: p.turn } : null; },
    peers() { return [...peers.keys()]; },
    get open_() { return !!roomId; },
    get isHost() { return isHost; },
    get uid() { return uid; },
    get hostUid() { return hostUid; },
    stats,
    GRACE_MS
  };
})();
