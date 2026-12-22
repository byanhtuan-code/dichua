/* Real co-op session provider (the controller the R2 UI consumes). It owns the UI-side authority:
   the beta-0 config gate and build check, the G.Coop.view() projection, the hoststats submission and
   result projection, and the read-only session DTOs (snapshot/lobby/results/errors/positions/revives/
   connectionLosses/renderHooks). It never edits js/net/* or js/core/*: room transport and per-player
   statistics stay with DS-net, and this module only calls the seams G.Net/G.Signal/G.Coop already expose.

   The server contract it follows is REPORT-DS-SERVER-01 §5 (GET /api/coop/config, POST /api/coop/hoststats)
   plus the R2 controller/session DTO (reports/CONTRACT-COOP-SERVER-CONTROLLER-UX-20261024-R1.md). */
G.CoopUIProvider = (() => {
  const CODE = /^[A-F0-9]{12}$/;
  const ROOM = /^[a-f0-9]{32}$/;
  const FRESH_MS = 3000;              // A teammate state older than this is stale for observation (P4).
  const MAX_ELAPSED_MS = 3600000;
  /* MM3a "Find game" (V2) works on the two beta-0 routes that already exist: open-rooms + quick-join.
     It is a bounded pair of rounds, not a queue and not a long poll: coopFetch aborts at 8 s, so a long
     search can only live on the MM1 find/status contract (MM3b) with the D6 numbers. */
  const FIND_ROUNDS = 2;              // The first try plus the one retry a lost seat (full/no-room) buys.
  const FIND_MODE = 'normal';         // The beta-0 server accepts normal runs only (server/coop-config.js).
  /* D6: value pending — the owner sets the poll interval and the search TTL. This constant is only the
     delay between the two rounds of one press (it keeps the retry from hammering the shared 60/min permit
     budget); it is not a product decision, and every test injects 0. */
  const FIND_POLL_MS = 1000;
  /* MM1 matchmaking v1 (D3/D6/D9): one press, two variants, a short poll on find/find-status/find-cancel.
     The server owns every state; this client renders the answer and never invents one. */
  const MM_MODES = ['normal', 'advanced'];
  const MM_STATES = ['searching', 'found', 'none', 'idle'];
  /* D6: value pending — the owner has not set the find/status interval yet. This is only the placeholder
     between two status reads (it also keeps the shared 60/min permit budget intact); every test and
     integration seam injects it through options.findPollMs, so the product default is the single knob. */
  const MM_POLL_MS = 1000;
  /* D6 (owner decision, still an ASSUMPTION until the playtest): the search window is 30 s. The client
     stops polling after it. It never turns a live ticket into "nobody found": the final state comes from
     the last server answer, and an open room the server created is always applied (D7). */
  const MM_SEARCH_MS = 30000;
  /* One bounded read after the local window closed: the server opens the room on the first touch at or after its
     own expiry, so a read that lands a moment early answers `searching` while that room is about to exist. */
  const MM_DEADLINE_GRACE_MS = 250;
  const STATS_KEYS = ['damage', 'kos', 'revives', 'downs', 'activeMs', 'level', 'bestMove'];
  const MOVE_ID = /^[a-zA-Z0-9_-]{1,64}$/;   // Server validateStats rejects any other bestMove id.

  const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const str = v => typeof v === 'string' && v.length > 0 ? v : null;
  const int0 = v => { const n = num(v); return n === null ? 0 : Math.max(0, Math.round(n)); };
  function safeCall(fn, arg, self) { try { return fn.call(self, arg); } catch (e) { return null; } }

  /* ------------------------------------------------------------------ config (P5.1, P6) */

  let configCache = null, configAt = 0, configInflight = null;

  /* G.COOP_CONFIG for the room socket: the same origin's room route (ws or wss) unless a stand set its own, and the build
     the server sent with /api/coop/config, which the room compares with ?v=. False while the build is unknown. */
  function signalingConfig() {
    const c = G.COOP_CONFIG || (G.COOP_CONFIG = { signalUrl: null, ice: null });
    if (!c.signalUrl && typeof location !== 'undefined' && /^https?:$/.test(location.protocol)) c.signalUrl = location.origin.replace(/^http/, 'ws') + '/api/coop/room/';
    if (configCache && typeof configCache.build === 'string' && configCache.build) c.build = configCache.build;
    if (configCache && configCache.relay8hz === true) c.relay8hz = true; else delete c.relay8hz;   // COOP_RELAY_8HZ, default OFF
    if (configCache && configCache.a1Handoff === true) c.a1Handoff = true; else delete c.a1Handoff;   // T025 COOP_A1_HANDOFF, default OFF
    if (configCache && configCache.boardRanked === true) c.boardRanked = true; else delete c.boardRanked;   // COOP_BOARD_RANKED, default OFF
    if (configCache && configCache.boardTeams === true) c.boardTeams = true; else delete c.boardTeams;     // COOP_BOARD_V2 (team boards), default OFF
    // 1.45 F8: the server's damage ceiling per started active second; absent = no cap (posts unchanged).
    if (configCache && Number.isSafeInteger(configCache.damagePerActiveS) && configCache.damagePerActiveS > 0) c.damagePerActiveS = configCache.damagePerActiveS; else delete c.damagePerActiveS;
    if (G.MegaPassives?.FLAG === true && configCache?.megaPassives) c.megaPassives = configCache.megaPassives; else delete c.megaPassives;
    return !!(c.signalUrl && c.build);
  }
  const CONFIG_TTL = 60 * 60 * 1000;   // In-memory, per session; the server already answers no-store.
  /* Lobby truth cadence: one ordinary read every five seconds at most (12/min inside the shared 60/min permit), with
     a bounded backoff when the server refuses or fails. No 1 Hz polling, no growth past one owned timer. */
  const LOBBY_TICK_MS = 5000;
  const LOBBY_BACKOFF_MAX_MS = 30000;

  function clientBuild() {
    return (G.Updater && G.Updater.version) || (G.COOP_CONFIG && G.COOP_CONFIG.build) || null;
  }

  function clearPassivesConfig() {
    if (configCache) delete configCache.megaPassives;
    if (G.COOP_CONFIG) delete G.COOP_CONFIG.megaPassives;
  }

  /* GET /api/coop/config (requires the session; same-origin). Cached in memory for the session. */
  async function loadConfig(force = false) {
    if (!force && configCache && Date.now() - configAt < CONFIG_TTL) return configCache;
    if (configInflight) return configInflight;
    configInflight = (async () => {
      try {
        const r = await coopFetch('/api/coop/config');
        if (r.status !== 200 || !r.body || typeof r.body !== 'object') { clearPassivesConfig(); return null; }
        configCache = r.body; configAt = Date.now();
        if (G.COOP_CONFIG) {
          if (G.MegaPassives?.FLAG === true && r.body.megaPassives) G.COOP_CONFIG.megaPassives = r.body.megaPassives; else delete G.COOP_CONFIG.megaPassives;
          if (r.body.metrics === true && r.body.beta?.allowed === true) G.COOP_CONFIG.metrics = true;
          else delete G.COOP_CONFIG.metrics;
        }
        // Host-down continuation is ON by default; only an explicit server `false` (COOP_HOST_DOWN_CONTINUE='false') restores the old exit.
        if (G.COOP_CONFIG) G.COOP_CONFIG.hostDownContinue = r.body.hostDownContinue !== false;
        // Level B HUD markers (mate colour, name and distance on edge arrows, mate dots on the minimap): server switch COOP_HUD_MARKERS='true'.
        if (G.COOP_CONFIG) G.COOP_CONFIG.hudMarkers = r.body.hudMarkers === true;
        return r.body;
      } catch (e) {
        clearPassivesConfig();
        return null;
      }
      finally { configInflight = null; }
    })();
    return configInflight;
  }

  // A reloaded guest restores from login, before any lobby session bootstraps the room socket.
  async function prepareResumeSignaling(stillCurrent) {
    const cfg = await loadConfig();
    if (!stillCurrent()) return false;
    const gate = configGate(cfg);
    if (!gate.enabled || !gate.allowed || gate.build !== 'match') return false;
    return signalingConfig();
  }

  /* Map the config into the three gate facts the UI needs. */
  function configGate(config) {
    if (!config || typeof config !== 'object') return { enabled: false, allowed: false, turnAvailable: false, build: 'unavailable' };
    const beta = config.beta && typeof config.beta === 'object' ? config.beta : {};
    const turn = config.turn && typeof config.turn === 'object' ? config.turn : {};
    return {
      enabled: beta.enabled === true,
      allowed: beta.allowed === true,
      turnAvailable: turn.available === true,
      build: buildCheck(config)
    };
  }

  function buildCheck(config) {
    const server = config && typeof config.build === 'string' ? config.build : null;
    const client = clientBuild();
    if (!client) return 'unavailable';                 // No client fingerprint to compare against.
    if (!server) return 'unavailable';                 // Server sent no build to compare against.
    return server === client ? 'match' : 'mismatch';
  }

  /* ------------------------------------------------------------------ HTTP */

  async function coopFetch(path, method = 'GET', body) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(path, {
        method, credentials: 'same-origin', cache: 'no-store',
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(G.Cloud?.megaExtraForms?.length ? { 'X-PT-Mega-Extras': G.Cloud.megaExtraForms.join(',') } : {}) },
        body: body ? JSON.stringify(body) : undefined, signal: ctl.signal
      });
      let j = null; try { j = await r.json(); } catch (e) { j = null; }
      return { status: r.status, body: j };
    } catch (e) { return { status: 0, body: null }; }
    finally { clearTimeout(t); }
  }
  async function memberMegaOp(op,input) {
    const fields=op==='start'?['room','runId','requestId','created']:['admission'];
    if (!input || Array.isArray(input) || Object.keys(input).length!==fields.length || !fields.every(k=>Object.hasOwn(input,k)))
      return toError(400,{error:op==='start'?'admission':'participant-selector'});
    const r=await coopFetch('/api/coop/mega-member','POST',{v:clientBuild(),p:1,op,...input});
    return r.status===200?{ok:true,body:r.body}:toError(r.status,r.body);
  }
  // Stateless selectors deliberately work after room clear/reload; only C8's current own history authorizes redemption.
  const registerMegaParticipant=input=>memberMegaOp('start',input);
  const readMegaParticipantEvidence=input=>memberMegaOp('evidence',input);
  const claimMegaParticipant=input=>memberMegaOp('claim',input);
  const cancelMegaParticipant=input=>memberMegaOp('cancel',input); // Explicit journal/user intent only, never a lifecycle hook.

  /* Error codes from REPORT-DS-SERVER-01 §4, mapped to the R2 discriminated command result. */
  function toError(status, body) {
    const code = body && typeof body.error === 'string' ? body.error : null;
    const reloadRequired = code === 'version' || code === 'build-mismatch' || code === 'build-unavailable';
    return { ok: false, error: { code: code || 'unavailable', retryable: status === 0 || status >= 500, reloadRequired } };
  }

  /* ------------------------------------------------------------------ view projection (P5.3) */

  let currentSession = null;

  /* One trace of the last Start run attempt, module-wide: it is what "Copy diagnostics" prints as `start=`, so a
     report from a device names the step that refused instead of the generic toast alone. Step names follow the
     attempt: config, read, peers, prepare, commit, verify, admission, enter, failed. `code`/`status` carry the
     answer that ended it, `peers` how many teammates were already admitted when the readiness wait began. */
  let startTrace = null;
  // P0 #56 (owner, variant A): true when this press fell back to an ordinary run because the profile could not be settled.
  let journalOff = false;
  function startStep(step, extra) {
    startTrace = Object.assign({ peers: null, code: null, status: null }, startTrace || {}, { at: Date.now(), step }, extra || {});
  }
  function startDiagnostics() { return startTrace ? Object.assign({}, startTrace, { ageMS: Math.max(0, Date.now() - startTrace.at) }) : null; }
  // P0 #56 (owner, variant A): one visible line for the host; the same dictionary key reaches the guests inside the start
  // message. A toast that fails must never break the start.
  function megaJournalNotice() {
    try { if (G.UI && typeof G.UI.toast === 'function') G.UI.toast(G.L('coop.ui.megaJournalOff'), 4200); } catch (e) { /* ignore */ }
  }

  /* A co-op start needs every teammate's link admitted (its rate handshake), not merely connected: on the public
     deployment that handshake rides real WebRTC/ICE and finishes a few seconds after the lobby already shows the
     member. Start run used to refuse at once with a generic message when a link was still connecting, which reads
     exactly like "the button does nothing". Wait for the roster it is asked to start, and name the wait when it
     runs out (PEER_WAIT_MS). `current()` is the attempt's own still-valid probe: a room change ends the wait. */
  const PEER_WAIT_MS = 6000, PEER_POLL_MS = 150;
  /* One repeated read of the room when the attempt's first answer was transient (see runStartRun). Short enough to sit
     inside a press, long enough for a rate window or a cold Durable Object to pass. */
  const START_READ_RETRY_MS = 400;
  function waitForPeers(members, current, selfUid) {
    const list = (Array.isArray(members) ? members : []).filter(m => m && m.uid);
    const compatible = part => { try { return typeof G.Net?.megaCompatible === 'function' && G.Net.megaCompatible(part) === true; } catch (e) { return false; } };
    const ready = () => compatible(list);
    if (ready()) { startStep('peers', { peers: list.length }); return Promise.resolve(true); }
    if (typeof setTimeout !== 'function' || typeof Date !== 'object') return Promise.resolve(false);
    const until = Date.now() + PEER_WAIT_MS;
    startStep('peers', { peers: list.filter(m => m.uid === selfUid || compatible([m])).length });
    return new Promise(resolve => {
      const tick = () => {
        if (ready()) { resolve(true); return; }
        if ((typeof current === 'function' && !current()) || Date.now() >= until) { resolve(false); return; }
        setTimeout(tick, PEER_POLL_MS);
      };
      setTimeout(tick, PEER_POLL_MS);
    });
  }

  /* A room with no relay and not one direct link cannot start in this network. The bounded wait above is the
     only honest moment to say so: the panel must explain the network and release the room, instead of leaving
     the player on an endless "Reconnecting". */
  function noDirectPath() {
    if (!(G.Signal && G.Signal.relayUnavailable === true)) return false;
    if (!G.Net || typeof G.Net.peers !== 'function' || typeof G.Net.mode !== 'function') return false;
    let list;
    try { list = G.Net.peers(); } catch (e) { return false; }
    if (!Array.isArray(list) || list.length === 0) return false;
    return list.every(uid => G.Net.mode(uid) !== 'direct');
  }

  function journalIdentity() {
    try {
      const uid=G.DB?.fb?.uid||G.Server?.me?.uid||(G.Net?.roomId?G.Net.uid:null), account=G.Server?.historyKey?.(), created=G.DB?.save?.created;
      // Native verified guest recovery may run before Net.open; C3 owns the signed owner/save-line journal.
      return ROOM.test(account||'') && Number.isSafeInteger(created) && created>=0
        ? JSON.stringify([uid,account,created,G.DB?.fb?.uid,G.Server?.me?.uid,G.DB?.mode,G.DB?.guest,G.Net?.uid]) : null;
    } catch { return null; }
  }
  const NATIVE_START_PREFIX = 'pt.coop.native.start.v1.';
  // This intent precedes prepare, so a process kill needs neither pagehide nor an admission response to recover.
  function nativeStartOwner() {
    try {
      const owner = G.Server?.historyKey?.(), created = G.DB?.save?.created;
      return ROOM.test(owner || '') && Number.isSafeInteger(created) && created >= 0 && !G.DB?.guest
        ? { owner, created } : null;
    } catch { return null; }
  }
  function nativeStartLock(key) {
    // A browser-owned lock survives suspended tabs and is released on document/process loss, without a timer.
    // Older documents did not hold this lock; their intents must never authorize an automatic cancellation.
    if (typeof navigator === 'undefined' || typeof navigator.locks?.request !== 'function') return Promise.resolve(null);
    return new Promise(resolve => {
      try {
        Promise.resolve(navigator.locks.request(key, { ifAvailable: true }, async lock => {
          if (!lock) { resolve(null); return; }
          await new Promise(release => resolve(release));
        })).catch(() => resolve(null));
      } catch { resolve(null); }
    });
  }
  function rememberNativeStart(p) {
    try {
      const identity = nativeStartOwner();
      if (!identity || (p.recoveryOwner && JSON.stringify(identity) !== p.recoveryOwner)) return false;
      const key = NATIVE_START_PREFIX + identity.owner + '.' + identity.created + '.' + p.key;
      const text = JSON.stringify({ v: 1, ...identity, room: p.id, host: p.message.host, key: p.key, runId: p.run?.id || null, locked: !!p.recoveryRelease, entered: p.entered === true });
      localStorage.setItem(key, text);
      if (localStorage.getItem(key) !== text) return false;
      p.recoveryOwner = JSON.stringify(identity); p.recoveryKey = key; p.recoveryText = text;
      return true;
    } catch { return false; }
  }
  function forgetNativeStart(key, text) {
    try { if (key && localStorage.getItem(key) === text) localStorage.removeItem(key); return !key || localStorage.getItem(key) !== text; } catch { return false; }
  }
  const journalFailure=code=>({ok:false,error:{code,retryable:false,reloadRequired:false}});
  const journalAbandoned=()=>({ok:true,body:{state:'abandoned'},abandoned:true});
  // Guest equivalent of P0 #56: no journal record or admission exists for this attempt, so the guest may join the host's
  // run as an ordinary co-op run (no Mega progress recorded). Only a never-begun journal qualifies; any token, retained
  // record or ambiguous admission keeps the fatal answer so a reward can never be recorded twice or half-recorded.
  const journalFallback=()=>({ok:false,fallback:true,error:{code:'mega-journal-unavailable',retryable:false,reloadRequired:false}});
  function validJournalAdmission(token,admission,mode,identity,room,runId,requestId) {
    return token && token.ended===false && G.C8MegaClaims?.current===token && admission?.mode===mode &&
      (typeof G.C8MegaClaims.active!=='function'||G.C8MegaClaims.active(token)) &&
      token.record?.mode===mode && token.record.room===room && token.record.runId===runId && token.record.requestId===requestId &&
      admission.state==='admitted' && ROOM.test(admission.id||'') &&
      admission.created===JSON.parse(identity)[2]; // C3 validates participationRecorded before exposing member readiness.
  }
  // One transient native attempt selector; C3 alone persists admission and recovery facts.
  let guestJournalAttempt=null;
  async function guestJournalReady(cfg,stillCurrent,resumeOnly) {
    const identity=journalIdentity(), binding=cfg?.megaBinding;
    if (!identity || !binding || !G.Coop?.isVerifiedMegaStart?.(cfg) || typeof stillCurrent!=='function') return journalFailure('mega-run-stale');
    const signature=JSON.stringify(cfg), key=JSON.stringify([binding,identity]);
    if (!stillCurrent()) return journalAbandoned();
    if (resumeOnly || guestJournalAttempt?.key!==key) {
      // Recovery reads the unique original C3 journal before any selector allocation or registration.
      guestJournalAttempt=resumeOnly?{key}:{key,requestId:crypto.randomUUID().replaceAll('-','')};
    }
    const attempt=guestJournalAttempt;
    const current=()=>guestJournalAttempt===attempt && stillCurrent() && journalIdentity()===identity && JSON.stringify(cfg)===signature;
    // True only while nothing durable could have been written for this attempt (no token, no retained record).
    const unbegun=()=>!resumeOnly && !G.C8MegaClaims?.current?.record?.requestId && !retainedRecord(binding.room,binding.run);
    let begun=false;
    try {
      if (!G.C8MegaClaims?.beginReady) return resumeOnly?journalFailure('mega-journal-unavailable'):journalFallback();
      const token=await G.C8MegaClaims.beginReady({mode:'coop-member',room:binding.room,runId:binding.run,
        ...(resumeOnly?{recoveryOnly:true}:{requestId:attempt.requestId})});
      if (!current()) return journalAbandoned();
      if (!token) return unbegun()?journalFallback():journalFailure('mega-journal-unavailable');
      begun=true;
      const admission=token && await token.ready;
      if (!current()) return journalAbandoned();
      const requestId=resumeOnly?token?.record?.requestId:attempt.requestId;
      if (!ROOM.test(requestId||'') || !validJournalAdmission(token,admission,'coop-member',identity,binding.room,binding.run,requestId)) return journalFailure('mega-journal-unavailable');
      attempt.requestId=requestId;
      // A legitimate profile refresh may replace the save object used by native verification.
      if (!G.Coop.isVerifiedMegaStart(cfg)) {
        const verified=await G.Coop.verifyMegaStart(cfg,current);
        if (!current()) return journalAbandoned();
        if (!verified) return journalFailure('mega-run-stale');
      }
      if (G.C8MegaClaims.current!==token) return journalFailure('mega-journal-unavailable');
      return {ok:true,token,admission};
    } catch { return current()?(!begun&&unbegun()?journalFallback():journalFailure('mega-journal-unavailable')):journalAbandoned(); }
  }
  // Any retained journal record for this room and run (under ANY request id: reload, second tab) means an admission may
  // exist: never fall back over it. An unreadable record or a failing scan also fails closed.
  function retainedRecord(room,runId) {
    try {
      for (let i=0;i<localStorage.length;i++) {
        const key=localStorage.key(i);
        if (!key||!key.startsWith('pt.c8.mega.claim.v1.')) continue;
        const record=JSON.parse(localStorage.getItem(key));
        if (record?.mode==='coop-member'&&record.room===room&&record.runId===runId) return true;
      }
      return false;
    } catch { return true; }
  }
  function prepareGuestMegaJournal(cfg,stillCurrent,resumeOnly=false) {
    if (currentSession?.room) return currentSession.prepareGuestMegaJournal(cfg,stillCurrent,resumeOnly);
    return guestJournalReady(cfg,stillCurrent,resumeOnly);
  }

  /* The state frame (js/net/coop.js myState/readState) carries no per-player level: a remote replica's
     `pl.level` is the constant 1 from js/entities/player.js, so presenting it would invent a fact. The
     level becomes real only when DS-net appends `local.level` to the frame and readState stores it as
     `pl.net.level` (reports/HOOK-NET-PLAYER-LEVEL.md); until then a teammate level is null and the UI
     renders "—". */
  function wireLevel(pl) {
    const n = pl && pl.net && typeof pl.net === 'object' ? num(pl.net.level) : null;
    return Number.isInteger(n) && n >= 1 ? n : null;
  }

  /* G.Coop.view() projection consumed by coop-v1.js (lobby roster + in-run HUD) and coop-hud.js. */
  function view() {
    const out = { me: null, players: [], pings: [], pause: { state: 'running', votes: null, need: null, leftS: 0 }, link: {} };
    const coop = G.Coop;
    const me = G.Net && G.Net.uid ? G.Net.uid : null;
    out.me = me;
    const pingOf = uid => {
      const info = G.Net && typeof G.Net.info === 'function' ? G.Net.info(uid) : null;
      return info && num(info.rtt) !== null ? Math.round(info.rtt) : null;
    };
    const pushLive = (id, name, dex, pl, ping, level) => {
      if (!id || !pl) return;
      out.players.push({
        id, name: typeof name === 'string' ? name.slice(0, 80) : '',
        dex: Number.isSafeInteger(dex) && dex > 0 ? dex : null,
        level, hp: num(pl.hp), hpMax: num(pl.maxHp),
        state: pl.dead ? 'down' : 'alive',
        reviveT: num(pl.reviveT) !== null && pl.reviveT <= 30 ? pl.reviveT : null,
        ping, ready: null
      });
    };
    if (coop && coop.active) {
      const local = coop.local;
      // The local run level is real (the local Player is advanced by the run, not by the wire).
      if (me && local) pushLive(me, selfName(), local.dex, local, null, num(local.level));
      if (Array.isArray(coop.mates)) for (const m of coop.mates) {
        const pl = m && m.pl ? m.pl : null;
        if (!pl || m.connected !== true) continue;               // A freed slot is not drawn.
        pushLive(m.uid, m.name, m.dex, pl, pingOf(m.uid), wireLevel(pl));
      }
    } else if (currentSession) {
      // Lobby phase: roster comes from the room membership, ping from the live links.
      const l = currentSession.lobby();
      for (const p of (l && l.players) || []) {
        out.players.push({ id: p.id, name: typeof p.name === 'string' ? p.name.slice(0, 80) : '',
          dex: Number.isSafeInteger(p.dex) && p.dex > 0 ? p.dex : null, level: null, hp: null, hpMax: null,
          state: 'alive', reviveT: null, ping: pingOf(p.id), ready: p.ready === true });
      }
    }
    return out;
  }

  function selfName() {
    if (G.Social && G.Social.me && G.Social.me.name) return G.Social.me.name;
    if (G.Server && G.Server.me) {
      const m = G.Server.me;
      if (typeof m.name === 'string' && m.name) return m.name;
      if (m.player && typeof m.player.name === 'string' && m.player.name) return m.player.name;
    }
    if (G.DB && typeof G.DB.user === 'string' && G.DB.user) return G.DB.user;
    const local = G.Coop && G.Coop.local;
    return local && local.tag ? local.tag : '';
  }

  /* ------------------------------------------------------------------ hoststats (P5.4) */

  /* POST /api/coop/hoststats. Only the room host calls this; the response is host-collected and is never
     credited by the server (status:'host-final', acceptedByServer:false). Errors leave the local numbers
     intact and are returned for a neutral message. */
  async function submitHoststats({ room, runKey, elapsedMs, roster }) {
    if (!ROOM.test(room)) return { ok: false, error: { code: 'no-room', retryable: false, reloadRequired: false } };
    const r = await coopFetch('/api/coop/hoststats', 'POST', { room, runKey, elapsedMs, roster });
    if (r.status === 200 && r.body && typeof r.body === 'object' && Array.isArray(r.body.players) && r.body.totals) {
      return { ok: true, body: normalizeHoststats(r.body) };
    }
    return toError(r.status, r.body);
  }

  /* Normalize the 200 hoststats response into the R2 beta0-host result shape. Rows keep exactly the R2
     result vocabulary (no raw per-player level), the provenance is forced to host-final. */
  function normalizeHoststats(body) {
    const keys = ['damage', 'kos', 'revives', 'downs', 'activeMs'];
    const players = [];
    for (const p of Array.isArray(body.players) ? body.players.slice(0, 4) : []) {
      if (!p || !str(p.id)) continue;
      players.push({
        id: p.id, name: typeof p.name === 'string' ? p.name.slice(0, 80) : '',
        damage: int0(p.damage), kos: int0(p.kos), revives: int0(p.revives), downs: int0(p.downs),
        activeMs: int0(p.activeMs),
        bestMove: p.bestMove && str(p.bestMove.id) ? { id: p.bestMove.id.slice(0, 64), damage: int0(p.bestMove.damage) } : null,
        damageShare: num(p.damageShare) ?? 0, dps: num(p.dps) ?? 0
      });
    }
    const totals = body.totals && typeof body.totals === 'object' ? body.totals : {};
    return {
      mode: 'beta0-host', status: 'host-final', acceptedByServer: false,
      players,
      totals: Object.fromEntries(keys.map(k => [k, int0(totals[k])]))
    };
  }

  /* Real per-player level for the hoststats roster. The wire carries no per-player level, so a teammate
     replica is honestly level 1; the local player's real level is used for the local row. Never null: the
     server's validateStats requires an integer >= 1 and would answer 400 hoststats-invalid otherwise. */
  function realLevel(...values) {
    for (const v of values) {
      const n = num(v);
      if (Number.isInteger(n) && n >= 1) return n;
    }
    return 1;
  }

  function bestMoveOf(value, damage) {
    if (!value || !str(value.id) || !MOVE_ID.test(value.id)) return null;
    return { id: value.id, damage: Math.min(int0(value.damage), damage) };
  }

  /* One roster row with exactly the seven fields REPORT-DS-SERVER-01 §5.2 accepts. Unmeasured teammate
     counters stay 0 (honest host data), but level, activeMs bounds and bestMove are always valid. */
  function statsRow(remote, pl, local, elapsed) {
    const s = remote && typeof remote === 'object' ? remote : {};
    let damage = int0(s.damage), kos = int0(s.kos), revives = int0(s.revives), downs = int0(s.downs);
    let activeMs = Math.min(int0(s.activeMs), elapsed);
    let level = realLevel(s.level, pl && pl.level, local && local.level);
    let bestMove = bestMoveOf(s.bestMove, damage);
    if (local) {
      // The local row is the host's own measured state; G.RunStats is the existing client authority.
      const rs = G.RunStats && typeof G.RunStats.summary === 'function' ? safeCall(G.RunStats.summary, local, G.RunStats) : null;
      if (rs) {
        damage = int0(rs.total);
        kos = int0(rs.kills);
        activeMs = Math.min(elapsed, Math.max(0, Math.round((num(rs.time) ?? 0) * 1000)));
        const top = Array.isArray(rs.moves) ? rs.moves[0] : null;
        bestMove = top && str(top.id) && MOVE_ID.test(top.id)
          ? { id: top.id, damage: Math.min(damage, int0(top.dmg)) } : null;
        level = realLevel(rs.level, local.level, pl && pl.level);
      }
    }
    // 1.45 F8: cap the row to the server's damage ceiling (no-op without one); the best move can never exceed the row.
    if (G.Coop && typeof G.Coop.capDamage === 'function') damage = G.Coop.capDamage(damage, activeMs);
    if (bestMove && bestMove.damage > damage) bestMove = { id: bestMove.id, damage };
    return { damage, kos, revives, downs, activeMs, level, bestMove };
  }

  /* Best-effort roster from the host's own state; per-teammate damage/kos/revives/downs are host-authoritative
     and belong to DS-net's stat collection (HOOK-UI-hoststats.md). The identity set comes from the admitted
     room (G.Coop.members), positions/levels from G.Coop.mate(uid).pl, and the local row from G.RunStats. */
  function buildHoststatsRoster(elapsedMs) {
    const coop = G.Coop;
    if (!coop || !coop.active || !coop.isHost) return [];
    const elapsed = Math.min(MAX_ELAPSED_MS, Math.max(0, Math.round(num(elapsedMs) ?? 0)));
    const ids = [], seen = new Set();
    const add = uid => { if (str(uid) && !seen.has(uid) && ids.length < 4) { seen.add(uid); ids.push(uid); } };
    for (const m of Array.isArray(coop.members) ? coop.members : []) add(m && m.uid);
    const me = G.Net && G.Net.uid;
    if (me) add(me);
    for (const m of Array.isArray(coop.mates) ? coop.mates : []) add(m && m.uid);
    const mateStats = typeof coop.mateStats === 'function' ? coop.mateStats : null;
    const roster = [];
    for (const uid of ids) {
      const mate = typeof coop.mate === 'function' ? safeCall(coop.mate, uid, coop) : null;
      const pl = mate && mate.pl ? mate.pl : null;
      const remote = mateStats ? safeCall(mateStats, uid, coop) : null;
      roster.push({ uid, stats: statsRow(remote, pl, uid === me ? coop.local : null, elapsed) });
    }
    return roster;
  }

  /* ------------------------------------------------------------------ session DTO */

  function netInfo(uid) {
    return G.Net && typeof G.Net.info === 'function' ? G.Net.info(uid) : null;
  }

  /* Link status only: ok/poor/reconnecting/left/unknown. A fallen teammate is 'down' (the spectator also
     checks player.dead), never 'left' merely because the body is on the ground. */
  function memberStatus(uid, connected, player) {
    if (connected !== true) return 'left';
    if (player && player.dead === true) return 'down';
    const info = netInfo(uid);
    if (!info) return 'unknown';                 // No direct peer (guest-to-guest) is unknown, not left.
    const mode = info.mode;
    if (mode === 'direct') return 'ok';
    if (mode === 'unstable') return 'poor';
    if (mode === 'connecting' || mode === 'reconnecting') return 'reconnecting';
    if (mode === 'failed' || mode === 'closed') return 'left';
    return 'unknown';
  }

  /* Freshness from the measured peer silence (G.Net.info.quiet, ms since the last received frame).
     Without a measured peer clock the state is not proven fresh and observation is refused. */
  function memberFresh(connected, info, player) {
    if (connected !== true || !player) return false;
    if (!info) return false;
    const quiet = num(info.quiet);
    if (quiet === null || quiet < 0) return false;
    return quiet <= FRESH_MS;
  }

  function playerState(pl) {
    if (!pl) return null;
    const n = pl.net && typeof pl.net === 'object' ? pl.net : pl;
    const x = num(n.x), y = num(n.y);
    return {
      x: x === null ? (num(pl.x) ?? 0) : x,
      y: y === null ? (num(pl.y) ?? 0) : y,
      dead: n.dead === true || n.dead === 1 || pl.dead === true,
      hp: num(n.hp) ?? num(pl.hp),
      maxHp: num(n.maxHp) ?? num(pl.maxHp),
      level: num(pl.level),
      reviveT: num(n.rev) ?? num(pl.reviveT),
      dex: Number.isSafeInteger(pl.dex) ? pl.dex : (Number.isSafeInteger(n.dex) ? n.dex : null)
    };
  }

  function positions(generation) {
    const coop = G.Coop;
    const rows = [];
    if (coop && coop.active) {
      const local = coop.local;
      if (local) rows.push({ id: G.Net && G.Net.uid, x: local.x, y: local.y, ageMs: 0, fresh: true, sourceEpoch: 0, sourceSeq: 0, fallen: null });
      if (Array.isArray(coop.mates)) for (const m of coop.mates) {
        const pl = m && m.pl ? m.pl : null;
        if (m && m.connected === true && pl) {
          const n = pl.net || pl, info = netInfo(m.uid), quiet = info ? num(info.quiet) : null;
          if (finite(n.x) && finite(n.y)) {
            rows.push({ id: m.uid, x: n.x, y: n.y, ageMs: quiet, fresh: quiet !== null && quiet >= 0 && quiet <= FRESH_MS, sourceEpoch: 0, sourceSeq: 0, fallen: null });
          }
        }
      }
    }
    return { generation, sampledAtMs: performance.now(), players: rows, cameraVersion: 'coop' };
  }

  /* World -> HUD CSS-pixel coordinates (before DPR scaling). The R2 contract keeps this as a pure transform;
     the live camera view is read each call, so there is no stale-transform cache to invalidate. */
  function toScreen(x, y, cameraVersion) {
    if (!G.Camera || !finite(x) || !finite(y)) return null;
    const left = G.Camera.left(), top = G.Camera.top(), scale = num(G.Camera.scale) ?? 1;
    const sx = (x - left) * scale, sy = (y - top) * scale;
    const w = G.Camera.cssW || G.Camera.w || 1e9, h = G.Camera.cssH || G.Camera.h || 1e9;
    return { x: sx, y: sy, onScreen: sx >= 0 && sy >= 0 && sx <= w && sy <= h };
  }

  /* Read the room membership out of a server room body. The beta-0 directory answers an array of member
     rows (uid/name/dex/shiny/on/ready); older drafts used a uid-keyed object. Both are accepted once here. */
  function readMembers(body) {
    const raw = body && body.m !== undefined && body.m !== null ? body.m : body && body.members;
    const out = [], seen = new Set();
    const push = (uid, row) => {
      if (!str(uid) || seen.has(uid) || out.length >= 4) return;
      seen.add(uid);
      const r = row && typeof row === 'object' ? row : {};
      out.push({ uid, name: str(r.name) || '', dex: Number.isSafeInteger(r.dex) && r.dex > 0 ? r.dex : null,
        shiny: r.shiny === true, on: r.on !== false, ready: r.ready === true,
        // Lobby rows carry no live player yet; the shape stays uniform with the playing snapshot (P4).
        status: 'ok', fresh: false, player: null });
    };
    if (Array.isArray(raw)) { for (const row of raw) push(row && row.uid, row); }
    else if (raw && typeof raw === 'object') { for (const uid of Object.keys(raw)) push(uid, raw[uid]); }
    return out;
  }

  /* The session returned by attach(). `options.findPollMs` (D6: value pending) is a test/integration seam
     for the interval between the two find rounds; the placeholder constant stays the product default. */
  function createSession(host, gate, options) {
    let room = null, revision = null, generation = 'sess-' + Date.now().toString(36);
    let ready = new Map(), isHost = false, phase = 'idle', ended = false, canStart = false;
    let result = null, error = null, roomMembers = [], viewSel = { requested: null, accepted: null, pending: false, vi: 0 };
    let selfUid = null, selfNick = null;
    let finding = null;   // MM3a search state: one search at a time; a cancelled answer is never applied.
    let match = null;     // MM1 v1 search: the same rule, plus "leaving the lobby abandons it".
    // True when a search ended in `timeout` while the last server answer was still `searching`: the room truth is
    // then unknown, and the next action reads it again before it creates anything.
    let deadlineUnknown = false;
    // A session that has been torn down must never apply a late answer: no room, no state, no listener.
    let destroyed = false;
    let pendingLeaves = 0;
    // Searches removed from the current slot by stopMatch stay reachable, so an abandon/destroy arriving later can
    // still mark them. F1 keeps its meaning: a found room wins an ordinary cancel, never a teardown.
    const detached = new Set();
    // Resolves true only when the server actually accepted the cancellation; a dispatch is not an answer.
    let cancelContract = null;
    // What a cancellation may tell us: this account's own live lobby room. Remembered as truth, never opened here.
    let ownRoomTruth = null;
    // True when a cancellation left the room truth unproven (no discriminator, or the server said `unknown`).
    let truthUnknown = false;
    /* Lobby ready truth. The server is the only authority and a ready change does not bump the revision, so the
       revision alone can never prove the roster. One bounded, once-owned refresh per live lobby keeps it current;
       the shared 60/min permit keeps the headroom for the interactive calls (see LOBBY_TICK_MS). */
    const lobbyTickMs = options && finite(options.lobbyTickMs) ? Math.min(LOBBY_BACKOFF_MAX_MS, Math.max(LOBBY_TICK_MS, Math.round(options.lobbyTickMs))) : LOBBY_TICK_MS;
    let lobbyTimer = null, lobbyInflight = null, lobbyBackoffMs = lobbyTickMs, lobbyEpoch = 0;
    // False once a read failed or was malformed: the cached roster stops being evidence and the lobby must say so.
    let truthValid = true;
    let startInflight = null, nativeStartIntent = null, nativeBoundRun = null, hostMegaAdmission = null, hostMegaReceipt = null;
    /* A second tab must wait for this account's prepared/playing run. Poll its public room until the lobby returns;
       only the server may authorize a guest lease release after host loss; the reward roster stays frozen. */
    let lockedRoom = null, lockedTimer = null, lockedBackoffMs = lobbyTickMs;
    let lobbyReadOrder = 0, lobbyAppliedOrder = 0, lobbyMutations = 0;
    // Every new search gets its own generation, so a late cancellation answer cannot resolve a newer search.
    let searchGeneration = 0;
    const findPollMs = options && finite(options.findPollMs) ? Math.max(0, Math.round(options.findPollMs)) : FIND_POLL_MS;
    const mmPollMs = options && finite(options.findPollMs) ? Math.max(0, Math.round(options.findPollMs)) : MM_POLL_MS;
    const mmSearchMs = options && finite(options.findSearchMs) ? Math.max(0, Math.round(options.findSearchMs)) : MM_SEARCH_MS;
    const mmGraceMs = options && finite(options.findGraceMs) ? Math.max(0, Math.round(options.findGraceMs)) : MM_DEADLINE_GRACE_MS;
    // Hoststats chain: run key/timing, a roster captured while the live state still exists, and one submission.
    let runKey = null, startedAt = 0, sawActive = false, finished = false, capturedRoster = null, runWatch = null;
    // P1-1: the server run that keeps an ordinary co-op run out of the lobby phase ({id, room}); null when it could not be taken.
    let ordinaryRun = null, ordinaryEnding = null, boardRunId = null;
    const turnAvailable = !gate || gate.turnAvailable !== false;
    const listeners = { members: new Set(), status: new Set(), reconnecting: new Set(), end: new Set() };

    const localPlayer = () => (G.Coop && G.Coop.local) || null;
    const localUid = () => selfUid || (G.Net && G.Net.uid) || (G.Social && G.Social.me && G.Social.me.uid) || (G.Server && G.Server.me && G.Server.me.uid) || null;
    const nick = () => selfNick || selfName();

    /* A run that never entered the co-op game leaves an admission nobody can finish. The journal record holds the
       request id, so the slot is freed by that id; a record with a finish or a receipt is kept, never cancelled. */
    const abandonPendingAdmission = pending => {
      if (!pending || pending.entered || !pending.admissionRequestId) return;
      const claim = G.C8MegaClaims;
      if (typeof claim?.cancelAttempt !== 'function') return;
      if (pending.admissionCancellation) return pending.admissionCancellation;
      try {
        return pending.admissionCancellation = Promise.resolve(claim.cancelAttempt(pending.admissionRequestId)).then(answer => {
          // A lifecycle callback can precede the durable record; retry that lookup after beginReady settles.
          if (!answer?.cancelled) pending.admissionCancellation = null;
          return answer;
        }, () => { pending.admissionCancellation = null; return null; });
      } catch (e) { /* The journal owns its own retry. */ }
    };
    /* Closing a page cannot await finally. Persist its cancellation and start one small keepalive rollback now;
       entered runs have no pending intent, so a live run and its reward evidence remain untouched. */
    const onPageHide = () => {
      const pending = nativeStartIntent;
      if (!pending || pending.entered) return;
      pending.pageHidden = true;
      pending.recoveryRelease?.(); pending.recoveryRelease = null;
      // Persist the cancellation before yielding. A destroyed page cannot run the start's finally block.
      abandonPendingAdmission(pending);
      if (journalIdentity() !== pending.identity) return;
      try {
        // Start fetch synchronously in pagehide; the server orders room release and admission cancellation.
        Promise.resolve(fetch('/api/coop/mega-host', { method: 'POST', credentials: 'same-origin', keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ v: clientBuild(), p: 1, op: 'abandon-start', room: pending.id,
            runId: pending.run?.id || null, key: pending.key, created: G.DB.save.created }) })).catch(() => {});
      } catch (e) { /* The durable journal retains cancellation for the next visit. */ }
    };
    if (typeof addEventListener === 'function') addEventListener('pagehide', onPageHide);

    function emit(type) { for (const fn of listeners[type] || []) { try { fn(); } catch (e) { /* Continue. */ } } }

    /* P4: the snapshot must carry the real teammate players, or the spectator can never observe anyone. */
    function liveMembers() {
      const coop = G.Coop;
      if (!coop || !coop.active) return roomMembers;
      const uid = localUid();
      const rows = [];
      if (uid && coop.local) {
        rows.push({ uid, name: nick(), status: coop.local.dead ? 'down' : 'ok', fresh: true, player: playerState(coop.local) });
      }
      for (const m of Array.isArray(coop.mates) ? coop.mates : []) {
        if (!m || !str(m.uid)) continue;
        const connected = m.connected === true;
        const player = playerState(m.pl);
        const info = netInfo(m.uid);
        rows.push({ uid: m.uid, name: str(m.name) || '', status: memberStatus(m.uid, connected, player),
          fresh: memberFresh(connected, info, player), player });
      }
      return rows;
    }

    /* The mounted window draws the lobby and has to hear about the live run once: the host announces its own start,
       the guest only finds out here. Two detectors see it (this read and the 1 Hz watcher), so the announcement is
       made by whichever comes first and is deferred: a read may happen inside the window's own render, and a render
       inside a render would rebuild the panel under itself. */
    let runAnnounced = false;
    function announceRun() {
      if (runAnnounced) return;
      runAnnounced = true;
      if (typeof Promise !== 'function') { emit('status'); return; }
      Promise.resolve().then(() => { if (!destroyed && !finished) emit('status'); });
    }

    function snapshot() {
      const uid = localUid();
      if (G.Coop && G.Coop.active && !sawActive) {
        sawActive = true; startedAt = startedAt || Date.now(); phase = 'playing';
        startRunWatch(); announceRun();
      }
      return {
        signedIn: !!(G.Server && G.Server.on),
        phase: ended ? 'ended' : (G.Coop && G.Coop.active ? 'playing' : room ? 'lobby' : phase),
        room: room ? { id: room.id, code: room.code, host: room.host, maxPlayers: room.maxPlayers } : null,
        local: { uid, name: nick(), dead: !!(G.Coop && G.Coop.local && G.Coop.local.dead), player: localPlayer() },
        members: liveMembers(),
        view: viewSel,
        // A relay the room service refused (/turn 503) is not offered either: the lobby then warns that the
        // team needs a direct path, the same words the config gate uses.
        turnAvailable: turnAvailable && !(G.Signal && G.Signal.relayUnavailable === true)
      };
    }

    function allReady() {
      if (!truthValid) return false;                 // an unproven roster never authorizes a start
      if (!room || !isHost || ended || phase !== 'lobby') return false;
      if (roomMembers.length < 2 || roomMembers.length > 4) return false;
      const uid = localUid();
      if (uid && !roomMembers.some(m => m.uid === uid)) return false;
      return roomMembers.every(m => m.on !== false && ready.get(m.uid) === true);
    }

    /* One strict reading of a server room for the start path. Every field the authorization depends on must be
       present and sane: a missing host, phase, revision, build, protocol or readiness field is unknown truth, not a
       reason to assume the friendly default. Returns null when the body is not a complete room of this shape. */
    function readStrictRoom(body, expectId) {
      if (!body || typeof body !== 'object') return null;
      const id = str(body.room) || str(body.id) || str(body.roomId);
      if (!id || (expectId && id !== expectId)) return null;
      for (const alias of ['room', 'id', 'roomId']) if (body[alias] !== undefined && body[alias] !== id) return null;
      const host = str(body.host);
      if (!host) return null;
      const roomPhase = str(body.phase);
      if (roomPhase !== 'lobby' && roomPhase !== 'prepared' && roomPhase !== 'playing') return null;
      const rev = num(body.revision);
      if (!Number.isSafeInteger(rev) || rev < 0) return null;
      if (str(body.v) !== clientBuild() || body.p !== 1) return null;
      const capacity = num(body.capacity);
      if (!Number.isSafeInteger(capacity) || capacity < 2 || capacity > 4) return null;
      if (body.mode !== 'normal' || !str(body.region) || body.difficulty !== 'normal' || typeof body.public !== 'boolean') return null;
      const raw = Array.isArray(body.m) ? body.m : null;
      if (!raw || raw.length < 1 || raw.length > capacity) return null;
      const seen = new Set(), rows = [];
      for (const row of raw) {
        if (!row || typeof row !== 'object') return null;
        const uid = str(row.uid);
        if (!uid || seen.has(uid)) return null;
        seen.add(uid);
        if (typeof row.on !== 'boolean') return null;
        if (typeof row.ready !== 'boolean') return null;
        if (row.dex !== undefined && row.dex !== null && !(Number.isSafeInteger(row.dex) && row.dex > 0)) return null;
        rows.push({ uid, name: str(row.name) || '', dex: row.dex ?? null, shiny: row.shiny === true, on: row.on, ready: row.ready });
      }
      if (!seen.has(host) || !localUid() || !seen.has(localUid())) return null;
      return { id, host, phase: roomPhase, revision: rev, capacity, rows };
    }

    // A page that observed another page's run keeps reading until its lobby returns. The page playing the run stops.
    function waitingForOwnRun() { return liveRoomPhase(phase) && !G.Coop?.active && !nativeStartIntent && !runAnnounced; }
    function lobbyLive() { return !destroyed && !ended && !!room && (phase === 'lobby' || waitingForOwnRun()); }

    /* Stop every owned timer and invalidate the read in flight: a late answer must not touch the room it no longer
       belongs to. Called on leave, teardown, room replacement and once the run actually starts. */
    function stopLobbyRefresh() {
      if (lobbyTimer !== null) { clearTimeout(lobbyTimer); lobbyTimer = null; }
      lobbyEpoch++;
      lobbyInflight = null;
    }

    function armLobbyRefresh(ms) {
      if (!lobbyLive()) return;
      if (lobbyTimer !== null) clearTimeout(lobbyTimer);
      lobbyTimer = setTimeout(() => { lobbyTimer = null; void refreshLobbyTruth('tick'); }, Math.max(0, Math.round(ms)));
      if (lobbyTimer && typeof lobbyTimer.unref === 'function') lobbyTimer.unref();
    }

    /* One authoritative read of the current room. Ordinary reads are single-flight: an overlapping tick joins the
       request already on the wire instead of opening a second one. A forced read (the start attempt) is always its
       own request - an answer that began before the action is not evidence for the action. */
    function lobbyTruth(forced) {
      if (!room) return Promise.resolve(null);
      if (lobbyInflight && !forced) return lobbyInflight;
      const id = room.id, epoch = lobbyEpoch, gen = generation, order = ++lobbyReadOrder;
      const run = coopFetch('/api/coop/room/' + id, 'GET').then(
        r => ({ r, id, epoch, gen, order }),
        () => ({ r: null, id, epoch, gen, order })
      );
      const p = run.finally(() => { if (lobbyInflight === p) lobbyInflight = null; });
      if (!forced) lobbyInflight = p;
      return p;
    }

    /* Apply one read that is still about the same room, epoch and generation. A revision may only move forward, and
       a read that started before a local mutation can never undo that mutation. */
    /* The cached roster is no longer authoritative. The room is kept (never invented away, never force-left); only
       the start eligibility and the honest lobby state change, and a later validated read restores them. */
    function invalidateTruth(out) {
      if (!room) return;
      if (out && currentLobbyRead(out)) lobbyAppliedOrder = out.order;
      truthValid = false;
      canStart = false;
      emit('status'); emit('members');
    }

    function currentLobbyRead(out) {
      return !!out && lobbyLive() && !lobbyMutations && out.epoch === lobbyEpoch && out.gen === generation &&
        room.id === out.id && out.order >= lobbyAppliedOrder;
    }

    function applyLobbyTruth(out, body) {
      if (!currentLobbyRead(out)) return false;
      if (!body || typeof body !== 'object') return false;
      const id = str(body.id) || str(body.room) || str(body.roomId);
      if (!id || id !== room.id) return false;
      const strict = readStrictRoom(body, room.id);
      if (!strict) return false;
      if (room.host && strict.host !== room.host) return false;
      if (Number.isSafeInteger(revision) && strict.revision < revision) return false;
      const nextPhase = strict.phase, nextRev = strict.revision;
      const rows = strict.rows;
      roomMembers = rows; isHost = room.host ? room.host === localUid() : isHost;
      ready = new Map();
      for (const m of rows) if (m.ready === true) ready.set(m.uid, true);
      revision = nextRev;
      room.maxPlayers = strict.capacity;
      room.region = body.region; room.difficulty = body.difficulty; room.isPublic = body.public;
      lobbyAppliedOrder = out.order;
      if (nextPhase === 'playing') {
        // The room already runs this account while the page never applied a start message: that is its own step in
        // the guest trace, because no attempt will ever run without it.
        if (!G.Coop?.active && rows.some(m => m.uid === localUid()) && typeof G.Coop?.noteNoStart === 'function') G.Coop.noteNoStart();
        phase = 'playing'; ended = false;
      }
      else if (nextPhase === 'prepared') phase = 'prepared';
      else if (phase !== 'playing' || waitingForOwnRun()) phase = 'lobby';
      truthValid = true;
      canStart = allReady();
      emit('members'); emit('status');
      return true;
    }

    async function refreshLobbyTruth(reason) {
      if (!lobbyLive()) return;
      if (lobbyMutations) { armLobbyRefresh(lobbyTickMs); return; }
      const out = await lobbyTruth(reason === 'conflict'); // a409 refresh must not join a pre-mutation poll
      if (!lobbyLive()) return;
      if (!currentLobbyRead(out)) { armLobbyRefresh(lobbyTickMs); return; }
      const r = out && out.r;
      if (!r || r.status !== 200) {
        // The truth is unknown now: say so (the start control must not stay enabled on an old roster) and slow the
        // owned loop down. Nothing is applied and no room is invented.
        invalidateTruth(out);
        lobbyBackoffMs = Math.min(LOBBY_BACKOFF_MAX_MS, Math.max(lobbyTickMs * 2, lobbyBackoffMs * 2));
        armLobbyRefresh(lobbyBackoffMs);
        return;
      }
      const applied = applyLobbyTruth(out, r.body);
      if (!applied) invalidateTruth(out);
      lobbyBackoffMs = applied ? lobbyTickMs : Math.min(LOBBY_BACKOFF_MAX_MS, Math.max(lobbyTickMs * 2, lobbyBackoffMs * 2));
      if (!lobbyLive()) return;
      armLobbyRefresh(lobbyBackoffMs);
    }

    /* Only a refusal is a line a player has to see; a healthy entry leaves no note behind. */
    const guestStartOf = () => {
      try { const trace = G.Coop?.guestStartDiagnostics?.(); return trace && trace.step !== 'entered' ? trace : null; } catch (e) { return null; }
    };

    function lobby() {
      const uid = localUid();
      const players = [];
      const seen = new Set();
      if (uid) {
        seen.add(uid);
        // The room's own row wins over the local profile: a page whose profile is not loaded yet still shows the name
        // and partner the other players see, instead of "Player" and an unknown partner.
        const own = roomMembers.find(m => m && m.uid === uid) || null;
        players.push({ id: uid, name: (own && own.name) || nick(), dex: (own && own.dex) || (G.Coop && G.Coop.local && G.Coop.local.dex) || null,
          shiny: !!(own && own.shiny), connected: true, ready: ready.get(uid) === true });
      }
      for (const m of roomMembers) {
        if (!m || seen.has(m.uid)) continue;
        seen.add(m.uid);
        players.push({ id: m.uid, name: m.name, dex: m.dex, shiny: !!m.shiny, connected: m.on !== false, ready: ready.get(m.uid) === true });
      }
      canStart = allReady();
      const permissions = {
        createRoom: !room && !lockedRoom, joinRoom: !room && !lockedRoom, leaveRoom: canLeaveRoom(), inviteFriend: !!room && isHost,
        listOpenRooms: !room && !lockedRoom, joinOpenRoom: !room && !lockedRoom, findGame: !room && !lockedRoom, cancelFindGame: !room && !lockedRoom,
        findMatch: !room && !lockedRoom, cancelFindMatch: !room && !lockedRoom,
        setReady: !!room && phase === 'lobby',
        setMode: !!room && isHost && phase === 'lobby', setPublic: !!room && isHost && phase === 'lobby',
        startRun: !!room && isHost && phase === 'lobby' && canStart, choosePartner: false, addFriend: false,
        ping: false, pause: false, resume: false, votePause: false
      };
      return {
        generation, signedIn: snapshot().signedIn, roomToken: room ? room.id : null,
        revision, phase: ended ? 'ended' : (G.Coop && G.Coop.active ? 'playing' : room ? (liveRoomPhase(phase) ? phase : 'lobby') : 'inactive'),
        hostId: room ? room.host : null, isHost,
        // Display facts only, taken from the room state; an absent field is unknown (null), never a guess.
        mode: 'normal',   // The beta-0 server supports normal runs only (see js/ui/coop-v1.js mode select).
        region: room ? room.region : null, difficulty: room ? room.difficulty : null, isPublic: room ? room.isPublic : null,
        capacity: room ? room.maxPlayers : playerLimit(), canStart,
        // P0 #56 (owner, variant A): this page fell back to an ordinary run — the panel can show the same warning line.
        megaJournalOff: journalOff === true,
        // The public room that must finish before this page can leave or create another one.
        locked: lockedRoom ? { ...lockedRoom } : null,
        // The guest entry trace (js/net/coop.js): only a refusal is a line a player has to see.
        guestStart: guestStartOf(),
        players, permissions
      };
    }

    function results() {
      return result || { generation, mode: 'beta0-host', status: 'pending', players: [], totals: null };
    }
    function errors() { return error; }

    function friendBindings() { return { generation, rows: [] }; }
    function revives() { return { generation, rows: [] }; }
    function connectionLosses() { return { generation, rows: [] }; }

    function renderHooks() {
      return { attackAlpha: f => (f ? (G.CoopUIPreferences ? G.CoopUIPreferences.alpha() : 1) : 1), toScreen };
    }

    /* Commands return {ok:true,body} | {ok:false,error:{code,retryable,reloadRequired}}. */
    const fail = code => ({ ok: false, error: { code, retryable: false, reloadRequired: false } });
    /* Start run records where it stopped and what answered, so the toast and Copy diagnostics can name the cause, and
       writes the same line to the Console a tester can capture. */
    const startFailed = (code, status = null) => {
      startStep('failed', { code, status });
      if (typeof console !== 'undefined' && console.warn) console.warn('[Coop] start refused:', code, status === null ? '' : 'HTTP ' + status);
    };
    const startFail = (code, status = null) => { startFailed(code, status); return fail(code); };
    /* The terminal answer for a room that cannot be reached: release the room first, then name the cause, so the
       panel explains the network on its no-room state instead of offering a room nobody can join. The message text
       travels with the returned code; the lobby maps `direct-unavailable` to `coop.ui.directUnavailable`. */
    async function releaseUnreachableRoom() {
      startFailed('direct-unavailable');
      const released = await leaveRoom();
      if (!released.ok) return released;
      emit('status');
      return fail('direct-unavailable');
    }
    const startError = (r) => {
      const out = toError(r && r.status, r && r.body);
      startStep('failed', { code: out.error && out.error.code, status: (r && r.status) || null });
      if (typeof console !== 'undefined' && console.warn) console.warn('[Coop] start refused:', out.error && out.error.code, 'HTTP ' + ((r && r.status) || 0));
      return out;
    };

    function setError(code, reloadRequired = false) {
      error = { generation, code: str(code) || 'unavailable', reloadRequired: reloadRequired === true, terminal: false };
    }

    /* A matchmaking descriptor proves ownership, but has no host or roster. Hydrate it before transport opens;
       retaining the descriptor on a failed read lets the next intent recover that same reservation. */
    let hydrationEpoch = 0, hydrationInflight = null;
    function hydrateMatchRoom(view, state, live = () => true) {
      const epoch = hydrationEpoch, gen = searchGeneration;
      if (hydrationInflight && hydrationInflight.id === view.id && hydrationInflight.epoch === epoch && hydrationInflight.gen === gen) return hydrationInflight.promise;
      const current = () => !destroyed && hydrationEpoch === epoch && searchGeneration === gen && !room && live();
      if (!current()) return Promise.resolve({ ok: true, body: { state: 'abandoned' } });
      ownRoomTruth = { ...view, state, generation: gen };
      const pending = (async () => {
        let response;
        try { response = await coopFetch('/api/coop/room/' + view.id, 'GET'); } catch (e) { response = null; }
        if (!current()) return { ok: true, body: { state: 'abandoned' } };
        const body = response && response.body;
        const strict = response && response.status === 200 && readStrictRoom(body, view.id);
        if (!strict || strict.phase !== 'lobby' || strict.revision < view.revision ||
            (strict.host === localUid()) !== (view.role === 'host')) {
          return { ok: false, error: { code: 'unavailable', retryable: true, reloadRequired: false } };
        }
        // This fence is also checked after the read: leave, teardown or a newer search owns the next room.
        if (!current()) return { ok: true, body: { state: 'abandoned' } };
        deadlineUnknown = false; truthUnknown = false;
        applyRoom(body, view.role === 'host');
        return { ok: true, body: { state, room: view.id, role: view.role, waiting: view.waiting } };
      })();
      const entry = { id: view.id, epoch, gen, promise: pending };
      hydrationInflight = entry;
      pending.then(() => { if (hydrationInflight === entry) hydrationInflight = null; },
        () => { if (hydrationInflight === entry) hydrationInflight = null; });
      return pending;
    }

    function takeOwnRoom() {
      // The guard is inline on purpose: a negative control can switch this one condition off and see the blind path.
      if (ownRoomTruth && ownRoomTruth.generation === searchGeneration && !destroyed) {
        return hydrateMatchRoom(ownRoomTruth, ownRoomTruth.state || 'found');
      }
      return null;
    }

    /* A create or join refused with `already-in-room` now carries this account's own room (the same public view create
       answers: never the invitation code, never a member token). A lobby is entered through the ordinary read; anything
       else is shown as a locked account that waits for the run, because the run belongs to another tab or an older session. */
    function ownRoomView(view) {
      if (!view || typeof view !== 'object') return null;
      // The directory's public view names the room `room`; a create answer also uses the same shape. An `id` alias is
      // accepted for a body a test or an older caller built, but the id is normalised here so the two cannot disagree.
      const id = str(view.room) || str(view.id);
      if (!ROOM.test(id || '')) return null;
      if (!Number.isSafeInteger(view.revision) || view.revision < 0) return null;
      if (!['lobby', 'prepared', 'playing'].includes(view.phase)) return null;
      return { ...view, id };
    }
    const liveRoomPhase = value => value === 'prepared' || value === 'playing';
    function canLeaveRoom() {
      return lockedRoom ? true : !!room && !liveRoomPhase(phase) && !G.Coop?.active && !nativeStartIntent?.run;
    }
    function stopLockedRefresh() {
      if (lockedTimer !== null) clearTimeout(lockedTimer);
      lockedTimer = null;
    }
    function armLockedRefresh() {
      stopLockedRefresh();
      if (destroyed || !lockedRoom) return;
      lockedTimer = setTimeout(() => { lockedTimer = null; void refreshLockedRoom(); }, lockedBackoffMs);
      if (lockedTimer && typeof lockedTimer.unref === 'function') lockedTimer.unref();
    }
    async function refreshLockedRoom() {
      const expected = lockedRoom;
      if (destroyed || !expected) return;
      let r = null;
      try { r = await coopFetch('/api/coop/room/' + expected.id, 'GET'); } catch (e) { /* Keep an unknown room locked. */ }
      if (destroyed || lockedRoom !== expected) return;
      if ((r?.status === 404 && r.body?.error === 'no-room') ||
          (r?.status === 403 && r.body?.error === 'not-member')) {
        lockedRoom = null; emit('members'); emit('status'); return;
      }
      const own = r?.status === 200 ? ownRoomView(r.body) : null;
      if (own && own.id === expected.id && own.revision >= expected.revision) {
        lockedBackoffMs = lobbyTickMs;
        adoptOwnRoom(own);
      } else {
        lockedBackoffMs = Math.min(LOBBY_BACKOFF_MAX_MS, Math.max(lobbyTickMs * 2, lockedBackoffMs * 2));
        armLockedRefresh();
      }
    }
    function adoptOwnRoom(view) {
      const own = ownRoomView(view);
      if (!own) return null;
      if (destroyed) return { ok: true, body: { state: 'abandoned' } };
      const host = own.host === localUid();
      if (own.phase === 'lobby') {
        const strict = readStrictRoom(own, own.id);
        if (strict) { stopLockedRefresh(); lockedRoom = null; applyRoom(own, host); return { ok: true, body: { state: 'own-room', room: own.id } }; }
      }
      lockedRoom = { id: own.id, phase: own.phase, host: own.host || null, revision: own.revision, hostAbsent: own.hostAbsent === true };
      armLockedRefresh();
      emit('members'); emit('status');
      return { ok: false, error: { code: 'room-in-run', retryable: false, reloadRequired: false } };
    }
    /* A refusal that names the caller's own room replaces the generic error; every other answer keeps toError(). */
    function ownRoomRefusal(r) {
      return r && r.status === 409 && r.body?.error === 'already-in-room' ? adoptOwnRoom(r.body.room) : null;
    }
    async function leaveLockedRoom() {
      const locked = lockedRoom;
      if (!locked) return { ok: true, body: null };
      if (!canLeaveRoom()) return fail('room-in-run');
      let r;
      try { r = await coopFetch('/api/coop/room/' + locked.id + '/leave', 'POST', { v: clientBuild(), p: 1 }); }
      catch (e) { return fail('request-failed'); }
      if (r.status !== 200 && !((r.status === 404 && r.body?.error === 'no-room') ||
          (r.status === 403 && r.body?.error === 'not-member'))) return toError(r.status, r.body);
      if (lockedRoom === locked) { stopLockedRefresh(); lockedRoom = null; emit('members'); emit('status'); }
      return { ok: true, body: { state: 'left', room: locked.id } };
    }

    /* Explicit create intents are coalesced: a second call while the first is in flight shares its answer, so the
       remembered room is applied once and no second room request can be issued. */
    /* One lifecycle for both explicit intents. A create and a join are the same decision for the server - "this
       account wants a room" - so they share one gate: a pending cancellation is awaited and reconciled first, the
       remembered own room is spent exactly once, an existing room is not duplicated, and a concurrent intent of either
       kind shares the answer instead of posting a second request. Case
       */
    let intentInflight = null;
    function runIntent(work, { mayReconcile = false } = {}) {
      if (G.Server?.on !== true) return Promise.resolve(fail('signed-out'));
      if (intentInflight) return intentInflight;
      const intentEpoch = hydrationEpoch;
      const run = (async () => {
        // The answer that decides whether a room exists is awaited before either intent reads or posts anything.
        if (cancelContract) { await cancelContract.catch(() => false); cancelContract = null; }
        if (destroyed || intentEpoch !== hydrationEpoch) return { ok: true, body: { state: 'abandoned' } };
        const epoch = hydrationEpoch;
        if (!await recoverNativeStarts()) return fail('unavailable');
        if (destroyed || epoch !== hydrationEpoch) return { ok: true, body: { state: 'abandoned' } };
        const recovered = await takeOwnRoom();
        if (recovered) return recovered;                       // a proven own room: recover it
        if (destroyed || epoch !== hydrationEpoch) return { ok: true, body: { state: 'abandoned' } };
        // A cancellation that proved nothing (an `unknown` answer, an older answer without the discriminator, a
        // malformed or inapplicable descriptor) is not absence: neither intent may post or open anything on it. A create
        // may still read the server's own answer first - that can only hand it a real room - while a join has no such
        // read, so it is blocked here and never posted blindly.
        if (truthUnknown && !mayReconcile) return { ok: false, error: { code: 'unavailable', retryable: true, reloadRequired: false } };
        if (room) return { ok: false, error: { code: 'already-in-room', retryable: false, reloadRequired: false } };
        return work();                                         // proven absence: the ordinary intent
      })();
      intentInflight = run;
      run.then(() => { if (intentInflight === run) intentInflight = null; },
        () => { if (intentInflight === run) intentInflight = null; });
      return run;
    }
    function createRoom() { return runIntent(runCreateRoom, { mayReconcile: true }); }

    async function runCreateRoom() {
      const intentEpoch = hydrationEpoch, intentGen = searchGeneration;
      const cfg = await loadConfig();
      const gate = configGate(cfg);
      if (!gate.allowed) return fail('beta-closed');
      if (gate.build === 'mismatch' || gate.build === 'unavailable') return { ok: false, error: { code: 'build-' + gate.build, retryable: false, reloadRequired: true } };
      if (destroyed || intentEpoch !== hydrationEpoch || intentGen !== searchGeneration) return { ok: true, body: { state: 'abandoned' } };
      // A timeout whose last answer was still `searching` leaves the room truth unknown. Read it once before creating
      // anything: if the server already opened the room for this account, enter it instead of pressing into
      // already-in-room. The answer is the server's own; no room is invented here.
      if (deadlineUnknown) {
        // The read itself can settle the doubt: a server answer that names a room resolves it, and only an answer that
        // leaves it open (idle/unknown/error) keeps the intent blocked.
        const seen = await searchStatus();
        if (destroyed || intentEpoch !== hydrationEpoch || intentGen !== searchGeneration) return { ok: true, body: { state: 'abandoned' } };
        if (seen.ok && seen.body.room) {
          return hydrateMatchRoom({ ...seen.body.room, waiting: seen.body.waiting }, seen.body.state);
        }
        if (seen.ok && seen.body.state === 'idle') {
          // `idle` says there is no ticket, not that there is no room: after a cancellation that proved nothing it is
          // not absence, and a create must not be sent behind an unknown room.
          if (truthUnknown) return { ok: false, error: { code: 'unavailable', retryable: true, reloadRequired: false } };
          deadlineUnknown = false;                 // no ticket and no cancellation doubt: absence
        } else {
          // Still unresolved (searching) or the read failed: keep the uncertainty and make the caller retry. A
          // successful answer that simply had no room to offer is the recoverable case - the comment above is the
          // contract, so it must not come back as the non-retryable `unavailable` a failed request produces.
          return seen.ok ? { ok: false, error: { code: 'unavailable', retryable: true, reloadRequired: false } } : seen;
        }
      }
      const s = G.DB && G.DB.save;
      if (destroyed) return { ok: true, body: { state: 'abandoned' } };   // teardown before the request leaves
      const r = await coopFetch('/api/coop/rooms', 'POST', { v: clientBuild(), p: 1, dex: s ? s.partner : 25, shiny: !!(s && s.partnerShiny && G.DB.ownsShiny && G.DB.ownsShiny(s.partner)), mode: 'normal', capacity: playerLimit(),
        // The server sizes the room from phoneHost alone (workers/coop/directory.js create); `capacity` is not read. Same hint as the matchmaking path (find, below); the server owns the rule.
        ...(playerLimit() === 3 ? { phoneHost: true } : {}) });
      if (destroyed) return { ok: true, body: { state: 'abandoned' } };
      if (r.status !== 201 && r.status !== 200) return ownRoomRefusal(r) || toError(r.status, r.body);
      applyRoom(r.body, true); return { ok: true, body: room };
    }

    function joinRoom(code) { return runIntent(() => runJoinRoom(code)); }
    async function runJoinRoom(code) {
      if (!CODE.test(code)) return fail('invalid-code');
      const cfg = await loadConfig();
      const gate = configGate(cfg);
      if (!gate.allowed) return fail('beta-closed');
      if (destroyed) return { ok: true, body: { state: 'abandoned' } };
      const s = G.DB && G.DB.save;
      const r = await coopFetch('/api/coop/join', 'POST', { v: clientBuild(), p: 1, code, dex: s ? s.partner : 25, shiny: !!(s && s.partnerShiny && G.DB.ownsShiny && G.DB.ownsShiny(s.partner)) });
      if (r.status !== 200) return ownRoomRefusal(r) || toError(r.status, r.body);
      applyRoom(r.body, false); return { ok: true, body: room };
    }

    async function leaveRoom() {
      if (lockedRoom) return leaveLockedRoom();
      if (room && !canLeaveRoom()) return fail('room-in-run');
      if (ordinaryRun && isHost) await endOrdinaryRun();   // a live directory run would refuse the host's leave
      abandonFindMatch();
      stopLobbyRefresh();
      ownRoomTruth = null;                       // an answer that arrives after leaving is stale: never applied
      if (!room) return { ok: true, body: null };
      const pendingNative = nativeStartIntent;   // an admission obtained by a run that never entered
      const leavingRoom = room, previousPhase = phase;
      phase = 'idle';                  // no new Start or lobby read while leave is awaiting its response
      pendingLeaves++;
      try {
        // The room route is the one that exists: the host closes the room, a member gives up its seat and its lease.
        const answer = await coopFetch('/api/coop/room/' + room.id + '/leave', 'POST', {});
        if (answer.status !== 200 && !((answer.status === 404 && answer.body?.error === 'no-room') ||
            (answer.status === 403 && answer.body?.error === 'not-member'))) return toError(answer.status, answer.body);
        if (G.Net && typeof G.Net.close === 'function') G.Net.close();
        stopRunWatch();
        room = null; revision = null; roomMembers = []; ready = new Map(); isHost = false; canStart = false;
        ended = false; phase = 'idle'; result = null; error = null; finished = false; sawActive = false; runAnnounced = false;
        capturedRoster = null; runKey = null; startedAt = 0; nativeStartIntent = null; nativeBoundRun = null; ordinaryRun = null;
        abandonPendingAdmission(pendingNative);  // the room is gone: that admission can never reach a finish
        emit('members'); emit('status');
        return { ok: true, body: null };
      } catch (e) { return fail('request-failed'); }
      finally {
        if (room === leavingRoom) phase = previousPhase;
        pendingLeaves = Math.max(0, pendingLeaves - 1);
      }
    }

    async function setReady(arg) {
      if (!room || !Number.isSafeInteger(revision)) return fail('lobby-stale');
      return mutateLobby({ ready: arg && arg.ready === true });
    }

    async function setMode(arg) {
      if (!room || !isHost || !Number.isSafeInteger(revision)) return fail('host-only');
      return mutateLobby({ mode: 'normal', region: arg && arg.region, difficulty: 'normal' });
    }

    async function setPublic(arg) {
      if (!room || !isHost || !Number.isSafeInteger(revision)) return fail('host-only');
      return mutateLobby({ public: arg && arg.isPublic === true });
    }

    async function mutateLobby(fields) {
      if (!lobbyLive() || phase !== 'lobby' || lobbyMutations || nativeStartIntent) return fail('lobby-stale');
      const id = room.id, gen = generation, epoch = ++lobbyEpoch;
      lobbyMutations++;
      invalidateTruth();
      const r = await coopFetch('/api/coop/room/' + id + '/lobby', 'POST', Object.assign({ v: clientBuild(), p: 1, revision }, fields));
      lobbyMutations--;
      if (!lobbyLive() || room.id !== id || generation !== gen || lobbyEpoch !== epoch) return { ok: true, body: { state: 'abandoned' } };
      lobbyEpoch++;                   // reads begun during this mutation cannot restore its old snapshot
      if (r.status !== 200) {
        invalidateTruth();
        if (r.status === 409) await refreshLobbyTruth('conflict');
        return toError(r.status, r.body); // never replay the rejected mutation
      }
      const out = { id, gen, epoch: lobbyEpoch, order: ++lobbyReadOrder };
      if (!applyLobbyTruth(out, r.body)) { invalidateTruth(); return fail('lobby-stale'); }
      return { ok: true, body: r.body };
    }

    /* Native Mega runs prepare/commit on the authenticated server before announcing start.
       The existing legacy start path remains for servers without this feature version. */
    /* Duplicate start intents share one attempt: at most one broadcast and one Flow enter per actual start. */
    function startRun(arg) {
      if (startInflight) return startInflight;
      const run = runStartRun(arg);
      startInflight = run;
      run.then(() => { if (startInflight === run) startInflight = null; },
        () => { if (startInflight === run) startInflight = null; });
      return run;
    }

    async function runStartRun(arg) {
      if (!room || !isHost) return startFail('host-only');
      startStep('config');
      const intentId = room.id, intentEpoch = lobbyEpoch, intentGen = generation;
      const cfg = await loadConfig(true);
      const gate = configGate(cfg);
      if (gate.build !== 'match') { startStep('failed', { code: 'build-' + gate.build }); return { ok: false, error: { code: 'build-' + gate.build, retryable: false, reloadRequired: true } }; }
      if (nativeStartIntent) return runNativeStart(nativeStartIntent);
      const mv = G.CoopPassives?.coopState(cfg.megaPassives ?? null).enabled ? 'coop-mega/2' : 'coop-mega/1';
      if (destroyed || !room || room.id !== intentId || lobbyEpoch !== intentEpoch || generation !== intentGen || !isHost || phase !== 'lobby' || lobbyMutations) return { ok: true, body: { state: 'abandoned' } };
      if (!G.Net || typeof G.Net.broadcast !== 'function' || !G.Flow || typeof G.Flow.startCoop !== 'function') return startFail('unavailable');

      /* The cached roster is never the authorization: read the room that exists now, for this attempt only. A read
         that started before this action is not evidence for it, so the forced read opens its own request.
         One transient answer must not end the press: the read is the attempt's first server contact and the only one
         that can be repeated before anything is published. A transport failure, a 429 or a 5xx is retried once inside
         the same attempt; a 200 whose body fails the strict shape is the room the server actually answered with, so it
         is not retried. rc Preview 9 (owner item): one refused answer used to leave the lobby untouched and only the
         generic toast behind, which reads exactly like a dead button. */
      const startId = room.id, startEpoch = lobbyEpoch;
      startStep('read');
      const transientRead = out => { const r = out && out.r; return !r || r.status === 0 || r.status === 429 || r.status >= 500; };
      let out = await lobbyTruth(true);
      if (transientRead(out) && typeof setTimeout === 'function' && !destroyed && room && room.id === startId && isHost && phase === 'lobby') {
        await new Promise(resolve => setTimeout(resolve, START_READ_RETRY_MS));
        if (!destroyed && room && room.id === startId && isHost && phase === 'lobby') out = await lobbyTruth(true);
      }
      if (destroyed) return { ok: true, body: { state: 'abandoned' } };
      if (!room || room.id !== startId || !isHost || phase !== 'lobby') return { ok: true, body: { state: 'abandoned' } };
      const r = out && out.r;
      if (!currentLobbyRead(out)) return startFail('lobby-stale');
      const rejectTruth = code => { invalidateTruth(out); return startFail(code, (r && r.status) || null); };
      if (!r || r.status !== 200 || !r.body) return rejectTruth('unavailable');
      const strict = readStrictRoom(r.body, startId);
      if (!strict) return rejectTruth('lobby-stale');
      if (room.host && strict.host !== room.host) return rejectTruth('host-only');
      if (!applyLobbyTruth(out, r.body)) return rejectTruth('lobby-stale');
      if (strict.phase !== 'lobby') return rejectTruth('lobby-stale');
      if (arg && Number.isSafeInteger(arg.revision) && arg.revision !== strict.revision) {
        startStep('failed', { code: 'lobby-stale' });
        return { ok: false, error: { code: 'lobby-stale', retryable: true, reloadRequired: false } };
      }
      const rows = strict.rows;
      const uid = localUid();
      if (rows.length < 2 || rows.length > 4) return startFail('not-ready');
      if (uid && !rows.some(m => m.uid === uid)) return startFail('lobby-stale');
      if (!rows.every(m => m.on === true && m.ready === true)) return startFail('not-ready');
      if (lobbyEpoch !== startEpoch) return startFail('lobby-stale');   // a local mutation raced this attempt

      // The validated current snapshot was published before eligibility checks, including an unready roster.
      const message = {
        k: 'start', seed: Math.floor(Math.random() * 1e6), host: room.host,
        members: rows.filter(m => m.on !== false).map(m => ({ uid: m.uid, name: m.name, dex: m.dex, shiny: m.shiny === true }))
      };
      // An unavailable optional journal must not prevent ordinary co-op from starting.
      // Decide before prepare/commit; an ambiguous committed admission still fails closed.
      // P0 #56 (owner, variant A): the room advertises the native Mega journal, but this press may still end on the ordinary
      // path (no claims client, guest save, refresh/owner mismatch, or an unsettled profile). That state is the warning's
      // meaning; it is cleared only when the native path is really taken.
      journalOff = cfg.megaVersion === 'coop-mega/1';
      nativeMega: if (cfg.megaVersion==='coop-mega/1' && typeof G.C8MegaClaims?.beginReady==='function' && !G.DB?.guest) {
        if (!G.Coop?.verifyMegaStart || typeof cfg.version!=='string') return startFail('mega-version');
        // The roster is complete in the lobby before every link is admitted: wait for them here, not never.
        const sameAttempt = () => !destroyed && room?.id === intentId && phase === 'lobby' && isHost && generation === intentGen && lobbyEpoch === startEpoch && !lobbyMutations;
        if (!(await waitForPeers(message.members, sameAttempt, localUid()))) {
          if (destroyed || !sameAttempt()) return { ok: true, body: { state: 'abandoned' } };
          // Without a relay and with no direct link at all, this attempt cannot succeed in this network: name it
          // and release the room. With a relay, or with at least one working link, the old bounded wait stands.
          if (noDirectPath()) return releaseUnreachableRoom();
          return startFail('peers-connecting');
        }
        if (!sameAttempt()) return { ok: true, body: { state: 'abandoned' } };
        if (!journalIdentity()) {
          // A completed save-conflict pull invalidates historyKey before this press. The cached owner is only
          // a comparison fence: a fresh authenticated profile must confirm it before any native run is published.
          const owner = G.Server?.me?.historyKey, save = G.DB?.save, created = save?.created, uid = localUid();
          const mode = G.DB?.mode, guest = G.DB?.guest;
          if (!ROOM.test(owner || '') || !Number.isSafeInteger(created) || created < 0 || guest ||
              typeof G.Server?.refresh !== 'function') break nativeMega;
          let refreshFailed = false;
          try { await G.Server.refresh(true); } catch (e) { refreshFailed = true; }
          if (!sameAttempt() || generation !== intentGen || lobbyEpoch !== intentEpoch || G.DB?.save !== save ||
              G.DB?.save?.created !== created || localUid() !== uid || G.DB?.mode !== mode || G.DB?.guest !== guest) return journalAbandoned();
          const refreshedOwner = G.Server.historyKey?.();
          if (refreshedOwner && refreshedOwner !== owner) return journalAbandoned();
          // Guest-profile / offline press: no native intent exists yet, so the press is never blocked (same as #56).
          if (G.Server?.on !== true) { journalOff = true; break nativeMega; }
          // The fresh co-op config authenticated this account. Optional Mega identity is unavailable;
          // enter only the existing ordinary path, before any native intent/admission is created.
          if (refreshFailed || refreshedOwner !== owner || !journalIdentity()) break nativeMega;
        }
        // P0 #56 (owner, variant A): the save-sync barrier is decided BEFORE the native intent exists and never blocks the
        // run. A profile that cannot be settled degrades this press to an ordinary co-op run, and every player is told that
        // Mega progress is not recorded; the earlier fatal 'mega-journal-unavailable' is not used for this case any more.
        // MAIN review #56: the account and save line this press began with. A change during the barrier is not a
        // sync failure: the old room intent must not start any run (native or ordinary) for another owner or line.
        const settleIdentity = journalIdentity();
        const settleSame = () => sameAttempt() && (journalIdentity() === null || journalIdentity() === settleIdentity);
        if (!(await settleNativeStartProfile(settleSame))) {
          // MAIN review #56: false also means this attempt is gone (left, kicked, lobby changed) - never start then.
          if (destroyed || !sameAttempt()) return { ok: true, body: { state: 'abandoned' } };
          if (journalIdentity() !== settleIdentity) return journalAbandoned();
          journalOff = true;
          break nativeMega;
        }
        const pending={id:room.id,generation,identity:journalIdentity(),key:crypto.randomUUID().replaceAll('-',''),revision:strict.revision,configVersion:cfg.version,mv,message};
        journalOff = false;
        nativeStartIntent=pending;
        stopLobbyRefresh();
        return runNativeStart(pending);
      }
      return enterOrdinaryStart(message, { revision: strict.revision, configVersion: cfg.version });
    }
    // The ordinary co-op start, shared by the normal press and by the native-start fallbacks (nothing durable was written).
    /* P1-1: an ordinary run used to leave the room in the lobby phase on the server, so the directory reaped a healthy
       run after 30 s of host (45 s of guest) signalling silence and the room stayed joinable. The directory's own run
       (prepare-run / commit-run on the existing room route; no journal, no admission, no Mega binding) makes the room
       'playing': it is held through socket silence and refuses new joins. Best effort: any failure leaves the old lobby
       behaviour and never blocks the press. finish-run releases it (endOrdinaryRun). */
    async function lockOrdinaryRun(roomId, lock) {
      if (!lock || !Number.isSafeInteger(lock.revision) || typeof lock.configVersion !== 'string') return null;
      const key = 'ord-' + crypto.randomUUID().replaceAll('-', '');
      try {
        const prepared = await nativeRunOp({ id: roomId }, 'prepare', { key, revision: lock.revision, configVersion: lock.configVersion });
        const run = prepared.status === 200 ? prepared.body?.run : null;
        if (!run || !ROOM.test(run.id || '') || run.key !== key) return null;
        const committed = await nativeRunOp({ id: roomId }, 'commit-run', { runId: run.id });
        if (committed.status === 200) return { id: run.id, room: roomId };
        // The directory may have committed before the answer failed: the room read is the truth.
        const view = await coopFetch('/api/coop/room/' + roomId);
        if (view.status === 200 && view.body?.run?.id === run.id) {
          if (view.body.phase === 'playing') return { id: run.id, room: roomId };
          if (view.body.phase === 'prepared') await nativeRunOp({ id: roomId }, 'cancel-run', { runId: run.id });
        }
        return null;
      } catch (e) { return null; }
    }
    function endOrdinaryRun() {
      const held = ordinaryRun;
      if (!held) return Promise.resolve(true);
      if (ordinaryEnding) return ordinaryEnding;
      const attempt = (async () => {
        try {
          const answer = await nativeRunOp({ id: held.room }, 'finish-run', { runId: held.id });
          const gone = answer.status === 404 || (answer.status === 403 && answer.body?.error === 'not-member') ||
            (answer.status === 409 && answer.body?.error === 'mega-run-stale');
          if (answer.status === 200 || gone) { if (ordinaryRun === held) ordinaryRun = null; return true; }
          return false;
        } catch (e) { return false; }
      })();
      ordinaryEnding = attempt;
      attempt.then(() => { if (ordinaryEnding === attempt) ordinaryEnding = null; });
      return attempt;
    }
    /* `held` is a directory run this press already committed ({id, room}): the native start that fell back after its
       commit-run (see degradeNativeStart) keeps that run as the ordinary hold instead of taking a second one. */
    async function enterOrdinaryStart(message, lock, held = null) {
      if (ordinaryRun) await endOrdinaryRun();   // a previous run's directory hold must be gone before the next prepare
      const origin = { room, id: room && room.id, generation, lobbyEpoch };
      const locked = held || await lockOrdinaryRun(origin.id, lock);
      if (destroyed || !room || room !== origin.room || generation !== origin.generation || !isHost || phase === 'idle') {
        // This press is gone (left, kicked, torn down): a run taken for it is released, nothing starts.
        if (locked) { ordinaryRun = locked; void endOrdinaryRun(); }
        return { ok: true, body: { state: 'abandoned' } };
      }
      if (!locked && G.Cloud?.coopRewards === true) return fail('unavailable');
      ordinaryRun = locked;
      boardRunId = locked?.id || null;
      if (locked) message.boardRunId = locked.id;
      phase = 'playing'; ended = false; finished = false; sawActive = false; runAnnounced = true;
      runKey = 'run-' + Date.now().toString(36); startedAt = Date.now(); capturedRoster = null; result = null; error = null;
      // P0 #56 (owner, variant A): an ordinary run that replaced the native Mega press says so, in the message the guests
      // copy and in a visible toast for the host.
      if (journalOff) message.megaJournal = false;
      stopLobbyRefresh();              // the lobby is over: the owned loop and its pending read are released
      if (journalOff) megaJournalNotice();
      G.Net.broadcast(message);        // One reliable broadcast: every guest starts from this message.
      G.Flow.startCoop(message);      // The host enters the same run locally.
      startRunWatch();
      emit('members');
      return { ok: true, body: message };
    }
    /* 1.42d rc: the Mega journal did not confirm the start (its admission request failed, timed out or never answered)
       AFTER commit-run. The old answer was a failed press plus a rollback that first waited for the same journal to
       recover its admission (every call up to 8 s), so the room stayed 'playing', the host sat on "Please wait" and the
       guest got no start message. The journal is optional (P0 #56): this press continues as an ordinary run on the
       directory run it already committed, with the notice. Nothing is credited: no binding is sent, so no guest
       registers, and the host never begins a claim. The admission attempt, if the server did record one, is cancelled
       by its durable request id in the background (the same call the rollback used), never awaited here.
       A refusal the player can act on (`pending-limit`) keeps the failed press and its rollback. */
    function degradeNativeStart(p, reason) {
      // Not a refusal: the press continues. The step and the console line say so (Copy diagnostics keeps the raw reason).
      startStep('journal-off', { code: reason });
      if (typeof console !== 'undefined' && console.warn) console.warn('[Coop] Mega journal off, continuing as an ordinary run:', reason);
      // One retry of the by-request-id cancel; if both miss, the journal's own recovery sweep resends it from the stored record.
      void Promise.resolve(abandonPendingAdmission(p)).then(a => (a && a.cancelled) ? a : abandonPendingAdmission(p)).catch(() => {});
      p.degraded = true;
      forgetNativeStart(p.recoveryKey, p.recoveryText);
      p.recoveryRelease?.(); p.recoveryRelease = null;
      nativeStartIntent = null; journalOff = true;
      const message = p.message;
      delete message.megaBinding;   // room and runKey stay: the guest's beginRun rejects a start without a runKey
      message.room = p.id;
      startStep('enter', { code: 'journal-off' });
      return enterOrdinaryStart(message, null, { id: p.run.id, room: p.id });
    }
    async function nativeRunOp(p,op,fields) {
      return coopFetch('/api/coop/room/'+p.id+'/mega','POST',{v:clientBuild(),p:1,mv:p.run?.mv ?? p.mv ?? 'coop-mega/1',op,...fields});
    }
    async function hostMegaOp(op,input) {
      const r=await coopFetch('/api/coop/mega-host','POST',{v:clientBuild(),p:1,op,...input});
      return r.status===200?{ok:true,body:r.body}:toError(r.status,r.body);
    }
    async function sessionMemberOp(fn,input) {
      const who=()=>{try{return [localUid(),G.Server?.historyKey?.(),G.DB?.save?.created];}catch{return null;}};
      const origin={room,generation,native:nativeBoundRun,who:JSON.stringify(who())};
      const response=await fn(input);
      const stale=!origin.room||destroyed||pendingLeaves>0||room!==origin.room||generation!==origin.generation||
        nativeBoundRun!==origin.native||JSON.stringify(who())!==origin.who;
      // Keep the actual result for its original durable journal while denying adoption into a replaced/left UI.
      return stale?{...response,abandoned:true}:response;
    }
    async function issueHostMegaEncounter(input) {
      if (!isHost || !nativeBoundRun || !hostMegaAdmission || destroyed || ended) return fail('unavailable');
      const fields=['entryId','kind','nativeSlot','spawnSimTimeMs'];
      if (!input || Object.keys(input).length!==fields.length || !fields.every(k=>Object.hasOwn(input,k))) return fail('unavailable');
      const binding=nativeBoundRun, admission=hostMegaAdmission.id;
      const r=await hostMegaOp('issue',{admission,...input});
      return !destroyed&&nativeBoundRun===binding&&hostMegaAdmission?.id===admission?r:fail('unavailable');
    }
    async function finishHostMegaClaim(input) {
      if (!isHost || !nativeBoundRun || !hostMegaAdmission || destroyed) return fail('unavailable');
      const fields=['finishId','elapsedMs','defeats'];
      if (!input || Object.keys(input).length!==fields.length || !fields.every(k=>Object.hasOwn(input,k)) || !Array.isArray(input.defeats)) return fail('unavailable');
      const binding=nativeBoundRun,admission=hostMegaAdmission.id;
      const claim={room:binding.room,runId:binding.run,finishId:input.finishId,admissionId:admission,elapsedMs:input.elapsedMs,defeats:input.defeats};
      // The C8 native typed journal owns persisted finishId/defeats; never generate a new ID on a retry.
      const r=await hostMegaOp('finish',claim);
      if (r.ok && r.body?.receipt?.accepted===true && nativeBoundRun===binding && hostMegaAdmission?.id===admission) hostMegaReceipt=r.body;
      return r;
    }
    let nativeRecoveryInflight = null;
    function recoverNativeStarts() {
      if (nativeRecoveryInflight) return nativeRecoveryInflight;
      const replay = (async () => {
        try { if (G.Server?.refresh) await G.Server.refresh(); } catch { return false; }
        const owner = nativeStartOwner();
        if (!owner) return true;
        const identity = JSON.stringify(owner);
        const current = () => !destroyed && currentSession === session && identity === JSON.stringify(nativeStartOwner());
        let entries;
        try {
          entries = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
            .filter(key => key?.startsWith(NATIVE_START_PREFIX)).map(key => [key, localStorage.getItem(key)]);
        } catch { return false; }
        for (const [key, text] of entries) {
          let entry;
          try { entry = JSON.parse(text); } catch { continue; }
          if (entry?.v !== 1 || entry.owner !== owner.owner || entry.created !== owner.created ||
              !ROOM.test(entry.room || '') || !str(entry.host) || !/^[A-Za-z0-9_-]{1,64}$/.test(entry.key || '') ||
              (entry.runId !== null && !ROOM.test(entry.runId || '')) ||
              key !== NATIVE_START_PREFIX + owner.owner + '.' + owner.created + '.' + entry.key) continue;
          if (nativeStartIntent?.key === entry.key) continue; // The live document still owns this attempt.
          if (entry.locked !== true) continue; // Legacy or unsupported documents cannot prove loss of ownership.
          const release = await nativeStartLock(key);
          if (!release) continue; // Another document is alive, even if its timers or network are suspended.
          try {
          if (!current()) return false;
          if (localStorage.getItem(key) !== text) continue; // Re-read after acquiring ownership.
          if (entry.entered === true) { forgetNativeStart(key, text); continue; }
          const view = await coopFetch('/api/coop/room/' + entry.room);
          if (!current()) return false;
          const gone = (view.status === 404 && view.body?.error === 'no-room') ||
            (view.status === 403 && view.body?.error === 'not-member');
          if (gone && !entry.runId) { forgetNativeStart(key, text); continue; }
          if (!gone && (view.status !== 200 || view.body?.host !== entry.host)) return false;
          // A vanished room can still have an admitted row: abandon-start cancels only this owner's binding.
          const run = gone ? null : view.body.run;
          // A late answer may never have reached the old document. Recover only its exact original key.
          if (run && (run.key !== entry.key || (entry.runId && run.id !== entry.runId)) && !entry.runId) {
            forgetNativeStart(key, text); continue;
          }
          const answer = await hostMegaOp('abandon-start', { room: entry.room,
            runId: entry.runId || (run?.key === entry.key ? run.id : null), key: entry.key, created: entry.created });
          if (!current()) return false;
          if (!answer.ok || answer.body?.released !== true) return false;
          // The authenticated route, not the local intent, supplies this cold document's canonical UID.
          if (str(answer.body?.self?.uid)) selfUid = answer.body.self.uid;
          forgetNativeStart(key, text);
          } finally { release(); }
        }
        return true;
      })();
      nativeRecoveryInflight = replay;
      replay.then(() => { if (nativeRecoveryInflight === replay) nativeRecoveryInflight = null; },
        () => { if (nativeRecoveryInflight === replay) nativeRecoveryInflight = null; });
      return replay;
    }
    async function cancelOwnedNativeStart(p) {
      if (p.entered) return false;
      if (!p.run) {
        const current=await coopFetch('/api/coop/room/'+p.id);
        if (current.status===200 && current.body?.phase==='lobby' && current.body.run===null) return true;
        if (current.status===200 && current.body?.run?.key===p.key) p.run=current.body.run;
      }
      if (!p.run) return false;
      const answer=await nativeRunOp(p,p.run.startedAt===undefined?'cancel-run':'finish-run',{runId:p.run.id});
      return answer.status===200 && answer.body?.phase==='lobby' && answer.body.run===null;
    }
    async function settleNativeStartProfile(current) {
      if (typeof G.Cloud?.flush !== 'function') return true;
      // Resolve an own-save CAS conflict before publishing a native run. A conflict pull invalidates historyKey
      // even for the same line; C8 must not discover that identity boundary after commit-run. Retry once only,
      // after an authenticated refresh proves the original account, save line and live attempt still match.
      for (let attempt = 0; attempt < 2; attempt++) {
        const synced = await G.Cloud.flush();
        if (typeof G.Server?.refresh === 'function') await G.Server.refresh(true);
        if (!current()) return false;
        if (synced === true) return true;
      }
      return false;
    }

    async function runNativeStart(p) {
      const current=()=>!p.pageHidden&&currentSession===session&&!!p.identity&&journalIdentity()===p.identity&&(!p.nativeSignature||JSON.stringify(p.message)===p.nativeSignature)&&!destroyed&&!pendingLeaves&&nativeStartIntent===p&&room?.id===p.id&&generation===p.generation&&isHost&&phase==='lobby';
      const here=()=>!p.pageHidden&&currentSession===session&&!destroyed&&!pendingLeaves&&nativeStartIntent===p&&room?.id===p.id&&generation===p.generation&&isHost&&phase==='lobby';
      /* Only a refresh of the SAME account's save line (everything in the journal identity equal except `created`) may degrade;
         another account or uid owns neither this run nor its rollback, so it abandons and rolls back as before. */
      const sameAccountSave=()=>{ try { const a=JSON.parse(p.identity), b=JSON.parse(journalIdentity()); a[2]=b[2]=null; return JSON.stringify(a)===JSON.stringify(b); } catch { return false; } };
      const canDegrade=()=>here()&&sameAccountSave();
      try {
        if (!current()) return {ok:true,body:{state:'abandoned'}};
        // P0 #56 (owner, variant A): the same barrier ran in the gate; a race that fails it here abandons this native attempt
        // instead of failing the run — the next press degrades to the ordinary path and shows the warning.
        if (!(await settleNativeStartProfile(current))) { journalOff = true; return journalAbandoned(); }
        if (!current()) return journalAbandoned();
        const owner = nativeStartOwner();
        p.recoveryRelease = owner ? await nativeStartLock(NATIVE_START_PREFIX + owner.owner + '.' + owner.created + '.' + p.key) : null;
        if (!current()) return journalAbandoned();
        if (!rememberNativeStart(p)) {
          // Nothing reached the server yet (no prepare, no commit) and no recovery record could be stored: this press
          // degrades to the ordinary run instead of failing. Later remember calls (after prepare) stay fatal.
          if (!current()) return journalAbandoned();
          // A re-press of an intent an earlier attempt already advanced (a prepared or committed server run, a stored
          // recovery key, an admission request id) is never degraded: a native run may still exist on the server.
          if (p.run || p.recoveryKey || p.admissionRequestId) return startFail('mega-journal-unavailable');
          p.recoveryRelease?.(); p.recoveryRelease = null; nativeStartIntent = null; journalOff = true;
          return enterOrdinaryStart(p.message, { revision: p.revision, configVersion: p.configVersion });
        }
        startStep('prepare');
        const prepared=await nativeRunOp(p,'prepare',{key:p.key,revision:p.revision,configVersion:p.configVersion});
        if (!current()) {p.run=prepared.body?.run;return journalAbandoned();}
        if (prepared.status!==200) return startError(prepared);
        p.run=prepared.body?.run;
        const run=p.run, members=p.message.members;
        if (!run || !ROOM.test(run.id||'') || run.key!==p.key || run.revision!==p.revision || run.configVersion!==p.configVersion ||
            !Array.isArray(run.roster) || run.roster.length!==members.length || !members.every(m=>run.roster.includes(m.uid))) return startFail('mega-run-stale');
        if (!current()) return {ok:true,body:{state:'abandoned'}};
        if (!rememberNativeStart(p)) return startFail('mega-journal-unavailable');
        startStep('commit');
        const committed=await nativeRunOp(p,'commit-run',{runId:run.id});
        if (!current()) {p.run=committed.body?.run||p.run;return journalAbandoned();}
        if (committed.status!==200) return startError(committed);
        p.run=committed.body?.run;
        if (!p.run || !Number.isSafeInteger(p.run.startedAt) || committed.body.roomRevision!==p.revision) return startFail('mega-run-stale');
        const message=p.message;
        message.room=p.id;message.runKey=p.key;
        message.megaBinding={mv:committed.body.mv ?? 'coop-mega/1',room:p.id,run:run.id,runKey:p.key,roomRevision:p.revision,configVersion:p.configVersion};
        p.nativeSignature=JSON.stringify(message);
        startStep('verify');
        const verified=await G.Coop.verifyMegaStart(message,current);
        if (!current()) return {ok:true,body:{state:'abandoned'}};
        if (!verified) return startFail('mega-run-stale');
        if (G.Game?.state !== 'ui') return startFail('mega-initialization');
        // The room is committed now: a teammate whose link is still connecting can still join it here.
        if (!(await waitForPeers(members, current, localUid()))) return current() ? startFail('peers-connecting') : {ok:true,body:{state:'abandoned'}};
        p.admissionRequestId=p.admissionRequestId||crypto.randomUUID().replaceAll('-','');
        startStep('admission');
        if (!G.C8MegaClaims?.beginReady) return degradeNativeStart(p, 'mega-journal-unavailable');
        const token=await G.C8MegaClaims.beginReady({mode:'coop-host',room:p.id,runId:run.id,requestId:p.admissionRequestId});
        // The journal refreshes the profile; a swapped save/identity must not strand a committed run. This press is still
        // here (same room, session, lobby), so it continues as an ordinary run. Anything else (left, hidden, destroyed) abandons.
        if (!current()) return canDegrade() ? degradeNativeStart(p, 'journal-save-refreshed') : {ok:true,body:{state:'abandoned'}};
        const admission=token && await token.ready;
        if (!current()) return canDegrade() ? degradeNativeStart(p, 'journal-save-refreshed') : journalAbandoned();
        if (!validJournalAdmission(token,admission,'coop-host',p.identity,p.id,run.id,p.admissionRequestId)) {
          /* The journal client keeps the server's own reason on the record (pending-limit, admission, a refused
             selector). A full slot line is a refusal the player can act on, so it keeps its own copy; every other
             journal answer continues as an ordinary run (degradeNativeStart). Copy diagnostics carries the raw reason
             either way. */
          const record = token && token.record, answer = record && record.startAnswer && record.startAnswer.error;
          const reason = record && record.disabled ? record.disabled : (typeof answer === 'string' ? answer : null);
          if (reason !== 'pending-limit') return degradeNativeStart(p, reason || 'mega-journal-unavailable');
          startFailed(reason);
          return fail('pending-limit');
        }
        if (!G.Coop.isVerifiedMegaStart(message)) {
          const refreshed=await G.Coop.verifyMegaStart(message,current);
          if (!current()) return journalAbandoned();
          if (!refreshed) return startFail('mega-run-stale');
        }
        if (G.C8MegaClaims.current!==token || G.Game?.state!=='ui') return startFail('mega-journal-unavailable');
        if (!G.Net.megaCompatible?.(members)) return startFail('peers-connecting');
        hostMegaAdmission=admission;hostMegaReceipt=null;
        nativeBoundRun=message.megaBinding;runKey=p.key;startedAt=p.run.startedAt;
        capturedRoster=null;result=null;error=null;ended=false;finished=false;sawActive=false;
        startStep('enter');
        G.Net.broadcast(message);
        G.Flow.startCoop(message);
        if (!G.Coop.active) return startFail('mega-initialization');
        p.entered=true;phase='playing';nativeStartIntent=null;
        // Publish entered before retiring: a failed removeItem must not turn combat into a recoverable start.
        const enteredSaved = rememberNativeStart(p);
        const retired = forgetNativeStart(p.recoveryKey, p.recoveryText);
        if (enteredSaved || retired) { p.recoveryRelease?.(); p.recoveryRelease = null; }
        startRunWatch();emit('members');emit('status');
        return {ok:true,body:message};
      } catch (e) {
        if (typeof console !== 'undefined' && console.warn) console.warn('[Coop] start threw:', e && e.message);
        return startFail('mega-initialization');
      }
      finally {
        if(!p.entered && !p.degraded){
          // Recover/cancel an ambiguous admission while its native run still exists, then release the unentered run.
          // Finish/receipt evidence stays with the journal. Failure is returned only after this rollback was attempted.
          await abandonPendingAdmission(p);
          const released=await cancelOwnedNativeStart(p);
          if (released) forgetNativeStart(p.recoveryKey, p.recoveryText);
          p.recoveryRelease?.(); p.recoveryRelease = null;
          if (released && !destroyed && nativeStartIntent===p && room?.id===p.id && generation===p.generation) {
            nativeStartIntent=null;nativeBoundRun=null;hostMegaAdmission=null;hostMegaReceipt=null;runKey=null;startedAt=0;
            phase='lobby';lobbyEpoch++;invalidateTruth();
            await refreshLobbyTruth('conflict');
          }
        }
      }
    }

    /* One page of POST /api/coop/open-rooms, shared by the manual list and the MM3a search. */
    async function openRoomsPage(cursor) {
      const r = await coopFetch('/api/coop/open-rooms', 'POST', { v: clientBuild(), p: 1, cursor: cursor || null });
      if (r.status !== 200 || !r.body) return toError(r.status, r.body);
      const rooms = Array.isArray(r.body.rooms) ? r.body.rooms : [];
      return { ok: true, body: { rows: rooms.map(n => ({ roomToken: n.room, hostName: n.hostName || '', mode: n.mode, region: n.region, difficulty: n.difficulty, count: n.count, capacity: n.capacity, revision: n.revision })), nextCursor: r.body.next || null } };
    }

    async function listOpenRooms(arg) { return openRoomsPage(arg && arg.cursor); }

    /* One POST /api/coop/quick-join attempt, without applying the room: the caller decides (MM3a). */
    async function quickJoin(roomToken) {
      const r = await coopFetch('/api/coop/quick-join', 'POST', { v: clientBuild(), p: 1, room: roomToken });
      // The status and body travel with a refusal: a 409 `already-in-room` can name this account's own room.
      if (r.status !== 200) return { ...toError(r.status, r.body), status: r.status, body: r.body };
      return { ok: true, body: r.body };
    }

    async function joinOpenRoom(arg) {
      const r = await quickJoin(arg && arg.roomToken);
      if (!r.ok) return ownRoomRefusal({ status: r.status || 409, body: r.body }) || r;
      applyRoom(r.body, false); return { ok: true, body: room };
    }

    /* MM3a ---------------------------------------------------------------- find game on existing routes */

    /* The settings the player searches with: the explicit argument wins, then the lobby state. An unknown
       setting never excludes a room (the client has no standalone region picker yet: D9/MM5 territory). */
    function findSettings(arg) {
      const l = lobby();
      return { region: str(arg && arg.region) || str(l.region) || null,
        difficulty: str(arg && arg.difficulty) || str(l.difficulty) || null };
    }

    /* The first room that can be joined right now: public lobby (open-rooms only lists those), normal mode,
       2..4 seats, one free seat, the asked settings, a well-formed id. A room already tried in this search
       is never tried again. */
    function pickOpenRoom(rows, want, tried) {
      for (const r of rows) {
        if (!r || tried.has(r.roomToken) || !ROOM.test(r.roomToken)) continue;
        if (!Number.isSafeInteger(r.revision) || r.revision < 0) continue;
        if (r.mode !== FIND_MODE) continue;
        if (!Number.isInteger(r.capacity) || r.capacity < 2 || r.capacity > 4) continue;
        if (!Number.isInteger(r.count) || r.count < 0 || r.count >= r.capacity) continue;
        if (want.region !== null && r.region !== want.region) continue;
        if (want.difficulty !== null && r.difficulty !== want.difficulty) continue;
        return r;
      }
      return null;
    }

    /* Stop one search and release its timer; a round waiting on the poll interval is woken, not left hanging. */
    function stopFind(s) {
      if (s.timer) { try { clearTimeout(s.timer); } catch (e) { /* The page is going away. */ } }
      s.timer = null;
      const wake = s.wake; s.wake = null;
      if (wake) wake();
      if (finding === s) finding = null;
    }

    /* The poll interval between the two rounds; a cancel wakes it immediately. */
    function findWait(s) {
      return new Promise(resolve => {
        s.wake = () => resolve();
        s.timer = setTimeout(() => { s.timer = null; const wake = s.wake; s.wake = null; if (wake) wake(); }, findPollMs);
        if (s.timer && typeof s.timer.unref === 'function') s.timer.unref();
      });
    }

    function cancelFindGame() {
      const s = finding;
      if (s) { s.cancelled = true; stopFind(s); }
      return { ok: true, body: { state: 'cancelled' } };
    }

    /* "Find game" (V2): read the open rooms, take one free seat on the asked settings; `full`/`no-room`
       buys exactly one retry after one poll interval (a fresh list), then the answer is an honest `none`.
       Returns {ok:true, body:{state:'found'|'none'|'cancelled'}}; a transport/protocol failure keeps its
       typed error. A cancel stops the search, never a join the server has already accepted. */
    async function findGame(arg) {
      if (G.Server?.on !== true) return fail('signed-out');
      if (room) return fail('already-in-room');
      if (finding) cancelFindGame();          // one search at a time: the older press can never win
      const s = { cancelled: false, timer: null, wake: null }, tried = new Set(), want = findSettings(arg);
      finding = s;
      const finish = body => { stopFind(s); return { ok: true, body }; };
      for (let round = 1; round <= FIND_ROUNDS; round++) {
        if (round > 1) {
          await findWait(s);
          if (s.cancelled) return { ok: true, body: { state: 'cancelled' } };
        }
        const page = await openRoomsPage(null);
        if (s.cancelled) return { ok: true, body: { state: 'cancelled' } };
        if (!page.ok) { stopFind(s); return page; }
        const pick = pickOpenRoom(page.body.rows, want, tried);
        if (!pick) continue;                  // nothing joinable in this round; the retry is the next round
        tried.add(pick.roomToken);
        const joined = await quickJoin(pick.roomToken);
        if (joined.ok) {
          // 200 quick-join means the room stored the membership and the account lease (directory.js add:
          // slot + lease for 30 s..2 h). A cancel pressed while that request was in flight cannot take the
          // seat back, so the only honest answer is to stay: apply the room and report `found`. Returning
          // `cancelled` here would leave a ghost member the host cannot start with.
          applyRoom(joined.body, false);
          return finish({ state: 'found' });
        }
        // Nothing was seated: a cancel now is a clean stop with no server-side trace.
        if (s.cancelled) return { ok: true, body: { state: 'cancelled' } };
        // Only a seat that vanished between the list and the join is retried; every other refusal is final.
        if (joined.error.code !== 'full' && joined.error.code !== 'no-room') { stopFind(s); return joined; }
      }
      return finish({ state: 'none' });
    }

    /* MM1 matchmaking v1 ------------------------------------------------------ find/find-status/find-cancel */

    /* One find answer, reduced to the facts the panel may render. A body without a known state is not an
       answer (the caller keeps its typed error instead of inventing a state); a room reference needs a
       well-formed id and a role, otherwise it stays unknown and nothing is applied. */
    function readSearch(body) {
      const s = body && typeof body === 'object' ? body.search : null;
      if (!s || typeof s !== 'object' || !MM_STATES.includes(s.state)) return null;
      const raw = s.room && typeof s.room === 'object' ? s.room : null;
      const roomId = raw ? (str(raw.id) || str(raw.token)) : null;
      const role = raw && (raw.role === 'host' || raw.role === 'guest') ? raw.role : null;
      return {
        id: str(s.id), state: s.state,
        mode: s.mode === 'advanced' ? 'advanced' : 'normal',
        region: str(s.region), difficulty: str(s.difficulty),
        capacity: Number.isInteger(s.capacity) && s.capacity >= 2 && s.capacity <= 4 ? s.capacity : null,
        startedAt: num(s.startedAt), expiresAt: num(s.expiresAt),
        waiting: Number.isInteger(s.waiting) && s.waiting >= 0 ? s.waiting : null,
        scope: s.scope === 'all' ? 'all' : s.scope === 'region' ? 'region' : null,
        room: roomId && ROOM.test(roomId) && role
          ? { id: roomId, revision: Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0, role }
          : null
      };
    }

    /* Start (or resume) the search. Idempotent by uid on the server: a repeat returns the same ticket. */
    async function startSearch(body) {
      const r = await coopFetch('/api/coop/find', 'POST', body);
      if (r.status !== 200) return toError(r.status, r.body);
      const search = readSearch(r.body);
      if (!search) return fail('unavailable');
      return { ok: true, body: search };
    }

    /* Short status read: the same shape as find, and the ticket's only heartbeat while no socket exists. */
    async function searchStatus() {
      const r = await coopFetch('/api/coop/find/status', 'POST', { v: clientBuild(), p: 1 });
      if (r.status !== 200) return toError(r.status, r.body);
      const search = readSearch(r.body);
      if (!search) return fail('unavailable');
      return { ok: true, body: search };
    }

    /* Best-effort cancel: the ticket has to leave the queue even when the panel closes or the player leaves the
       lobby, otherwise a live partner can be matched with a seat that never connects. The server also drops a
       ticket once the heartbeat window ends, so a lost request degrades to that timeout rather than a stuck seat.
       The body carries the build and protocol like every other find route: without them the server refuses with
       409 version and the seat would stay in the queue. */
    let cancelInflight = null;
    function searchCancel() {
      try { cancelInflight = coopFetch('/api/coop/find/cancel', 'POST', { v: clientBuild(), p: 1 }).catch(() => null); }
      catch (e) { cancelInflight = null; }
      return cancelInflight;
    }

    /* A room descriptor from a cancellation is accepted only when the whole established shape is there: a room id, an
       exact role, a real revision, a usable capacity, and no claim of a phase that cannot be joined. A descriptor that
       fails any of these is not a room, and it is not absence either - the caller keeps its bounded unknown state. */
    function validOwnRoom(view) {
      if (!view || typeof view !== 'object') return null;
      const id = str(view.id);
      if (!id || !ROOM.test(id)) return null;
      if (view.role !== 'host' && view.role !== 'guest') return null;
      const rev = num(view.revision);
      if (!Number.isSafeInteger(rev) || rev < 1) return null;
      if (view.phase !== undefined && view.phase !== null && view.phase !== 'lobby') return null;
      const cap = view.capacity === undefined || view.capacity === null ? 4 : num(view.capacity);
      if (!Number.isSafeInteger(cap) || cap < 2 || cap > 4) return null;
      return { id, role: view.role, revision: rev, capacity: cap };
    }

    /* A cancellation ends the search only when the server acknowledges it. The Directory answers `find-cancel` with
       200 and `{ ok: true }` (workers/coop/directory.js), so that exact application acknowledgment is the only
       accepted outcome: a fulfilled promise, an HTTP status alone, a body without `ok`, `ok: false`, a refusal, a
       failed fetch or an answer that has not arrived yet all leave the room truth unknown. The rule is the same for
       a live search, a detached timed-out search and a search that only left an unknown state behind. */
    function cancelSearchContract({ rememberRoom = true } = {}) {
      const generation = searchGeneration;
      const settle = (accepted, body) => {
        // A late answer belongs to the search that asked: a newer search keeps its own truth.
        if (generation !== searchGeneration || destroyed) return accepted;
        const view = accepted && rememberRoom && body ? body.room : null;
        // Absence is what the server proves (`absent: true`); a room is only a room when the whole descriptor matches the
        // established shape. Anything else - a malformed or inapplicable descriptor, an `unknown` answer, an older
        // server without the discriminator, a refused request - leaves the truth unknown.
        const provenAbsent = !!(accepted && body && body.absent === true);
        const room = validOwnRoom(view) ? view : null;
        truthUnknown = !provenAbsent && !room;
        deadlineUnknown = !accepted || truthUnknown;
        // The answer may name this account's own live room: remember it, and never open it from here.
        ownRoomTruth = room
          ? { id: room.id, revision: room.revision, capacity: room.capacity,
              role: room.role, region: str(room.region), difficulty: str(room.difficulty), generation }
          : null;
        return accepted;
      };
      const pending = Promise.resolve()
        .then(() => searchCancel())
        .then(result => settle(!!(result && result.status === 200 && result.body && result.body.ok === true), result && result.body))
        .catch(() => settle(false, null));
      cancelContract = pending;
      cancelInflight = pending.then(() => null, () => null);
      return pending;
    }

    function stopMatch(s) {
      if (s.timer) { try { clearTimeout(s.timer); } catch (e) { /* The page is going away. */ } }
      s.timer = null;
      const wake = s.wake; s.wake = null;
      if (wake) wake();
      if (match === s) { match = null; detached.add(s); }
    }

    /* The poll interval (D6 pending). A cancel wakes it at once instead of leaving the round hanging. */
    function matchWait(s, ms) {
      return new Promise(resolve => {
        s.wake = () => resolve();
        const explicit = typeof ms === 'number';
        const wait = explicit ? ms : mmPollMs;
        s.timer = setTimeout(() => { s.timer = null; const wake = s.wake; s.wake = null; if (wake) wake(); }, wait);
        // A poll may be dropped when nothing else keeps the page busy; the bounded deadline read must complete,
        // because the answer it carries decides whether a real room exists.
        if (!explicit && s.timer && typeof s.timer.unref === 'function') s.timer.unref();
      });
    }

    /* A cancel ends the search, but a match the server already answered for is still entered: the seat and
       the reservation exist server-side, so reporting `cancelled` would abandon them (MM3a F1 semantics). */
    function cancelFindMatch() {
      const s = match;
      if (s) {
        s.cancelled = true; stopMatch(s); cancelSearchContract();
      } else if (detached.size || deadlineUnknown) {
        // The search is over but its ticket may not be: the room truth stays unknown until the server answers, and a
        // refused or unanswered request keeps it unknown.
        for (const other of detached) other.cancelled = true;
        cancelSearchContract();
      }
      return { ok: true, body: { state: 'cancelled' } };
    }

    /* Leaving the lobby abandons the search: an answer that arrives afterwards is stale and must not open
       a screen the player has already left. */
    function abandonFindMatch() {
      const hydrating = !!hydrationInflight;
      hydrationEpoch++;
      hydrationInflight = null;
      const s = match;
      if (s) { s.abandoned = true; stopMatch(s); }
      for (const other of detached) other.abandoned = true;
      detached.clear();
      if (s || deadlineUnknown || detached.size || hydrating) cancelSearchContract({ rememberRoom: false });
      ownRoomTruth = null;
      if (destroyed) deadlineUnknown = false;   // the session is gone: nothing is left to reconcile
    }

    /* What the panel may show while a search lives: the server's own window and counters, nothing invented.
       One named seam (`secondsLeft`) keeps the countdown out of the UI's clock. */
    function findProgress() {
      const s = match;
      if (!s) return null;
      const search = s.search || {};
      // The cap is the injected D6 window itself, not the built-in constant: a longer window must show longer.
      const seconds = Math.max(0, Math.min(mmSearchMs / 1000, Math.ceil((s.expiresAt - Date.now()) / 1000)));
      return { state: 'searching', mode: s.mode, id: search.id || null,
        waiting: Number.isInteger(search.waiting) ? search.waiting : null,
        scope: search.scope === 'all' ? 'all' : search.scope === 'region' ? 'region' : null,
        expiresAt: s.expiresAt, secondsLeft: Number.isFinite(seconds) ? Math.round(seconds) : 0 };
    }

    /* `found` applies the ordinary lobby through the same path a join uses (role from the answer, so the
       host controls appear only for a host); `none` is the open room the server created (D7) and is entered
       the same way. One room reference reaches applyRoom exactly once, hence exactly one G.Net.open. */
    function settleMatch(s, search) {
      stopMatch(s);
      detached.delete(s);
      if (destroyed) return { ok: true, body: { state: 'abandoned' } };
      if (s.abandoned) return { ok: true, body: { state: 'abandoned' } };
      deadlineUnknown = false;   // a settled room, or the server's own absence, is the truth
      if (search.room) {
        return hydrateMatchRoom({ ...search.room, waiting: search.waiting }, search.state, () => !s.abandoned);
      }
      return { ok: true, body: { state: search.state, room: search.room ? search.room.id : null,
        role: search.room ? search.room.role : null, waiting: search.waiting } };
    }

    /* "Find game" v1 (D9 one press, D3 variant, D2/D6 window): the answer of the server decides every state.
       Returns {ok:true, body:{state:'found'|'none'|'timeout'|'cancelled'|'abandoned'}} or its typed error,
       so a refusal (not-advanced, beta-closed, rate-limit) keeps the code the panel has to explain. */
    async function findMatch(arg) {
      if (room) return fail('already-in-room');
      const recovered = takeOwnRoom();
      if (recovered) return recovered;
      const mode = MM_MODES.includes(arg && arg.mode) ? arg.mode : 'normal';
      deadlineUnknown = false;
      ownRoomTruth = null;
      truthUnknown = false;
      // The outgoing cancellation belongs to the previous search: let it capture that generation before the new one
      // starts, so its answer can never mark this search as unknown.
      if (match) cancelFindMatch();
      searchGeneration++;
      cancelContract = null;                  // one search at a time: the older press can never win
      // The cancel above is a request without a response we wait on; a new ticket must not be created before the
      // old one is actually gone, or the server would delete the fresh ticket when the cancel lands.
      if (cancelInflight) await cancelInflight.catch(() => null);
      const body = { v: clientBuild(), p: 1, mode };
      if (str(arg && arg.region)) body.region = str(arg.region);
      if (str(arg && arg.difficulty)) body.difficulty = str(arg.difficulty);
      if (playerLimit() === 3) body.phoneHost = true;   // our own capacity hint; the server owns the rule
      const s = { cancelled: false, abandoned: false, timer: null, wake: null, mode, search: null,
        startedAt: Date.now(), expiresAt: Date.now() + mmSearchMs };
      match = s;
      const started = await startSearch(body);
      if (s.abandoned) { stopMatch(s); return { ok: true, body: { state: 'abandoned' } }; }
      if (!started.ok) { stopMatch(s); return started; }
      s.search = started.body;
      // The window is the shorter of the D6 client window and the server's own expiry: never extended by a
      // heartbeat, so a ticket the server keeps alive cannot keep the panel polling past D6.
      const serverUntil = num(s.search.expiresAt);
      if (serverUntil !== null) s.expiresAt = Math.min(s.expiresAt, serverUntil);
      emit('status');                              // the shared counter of the first answer is shown at once
      if (s.search.state === 'found' || s.search.state === 'none') return settleMatch(s, s.search);
      // An idle answer to our own find means the server holds no ticket for us any more (the previous one aged
      // out): the search is over, and inventing another "searching" state would be a lie.
      if (s.search.state === 'idle') { stopMatch(s); return { ok: true, body: { state: 'timeout' } }; }
      for (;;) {
        if (s.cancelled) return { ok: true, body: { state: 'cancelled' } };
        if (s.abandoned) return { ok: true, body: { state: 'abandoned' } };
        if (Date.now() >= s.expiresAt) {
          // The window is over: one last honest read, then the client stops. It never reports "nobody
          // found" on its own — only the server may say that (and then it also created the open room).
          let last = await searchStatus();
          // What the last accepted answer said decides whether the room truth is known after this window closes.
          const wasSearching = !!(last && last.ok && last.body.state === 'searching');
          if (s.abandoned) return { ok: true, body: { state: 'abandoned' } };
          // The server opens the room on the first touch at or after its own expiry, so a read that lands a few
          // milliseconds early answers `searching` while the open room is about to exist. One more round crosses
          // that boundary: the client must not report "nobody found" (timeout) while the server holds a room for
          // this account, because the next press would then be refused as already-in-room.
          if (last.ok && last.body.state === 'searching') {
            await matchWait(s, mmGraceMs);
            if (s.cancelled) return { ok: true, body: { state: 'cancelled' } };
            if (s.abandoned) return { ok: true, body: { state: 'abandoned' } };
            const late = await searchStatus();
            if (s.abandoned) return { ok: true, body: { state: 'abandoned' } };
            // A late answer about a previous ticket is not this search's truth: keep the unknown state instead.
            const stale = late.ok && s.search && s.search.id && late.body.id && late.body.id !== s.search.id;
            if (!stale) last = late;
          }
          if (last.ok && (last.body.state === 'found' || last.body.state === 'none')) return settleMatch(s, last.body);
          if (!last.ok && last.error.reloadRequired) { stopMatch(s); return last; }
          stopMatch(s);
          // `timeout` is about the search window, never a claim that no room exists: the server may open it
          // microseconds after this read, so the caller reconciles with the server before creating anything.
          // Only a settled room or an authoritative absence resolves the uncertainty; `searching` and a failed
          // read leave it open, so the next action reconciles instead of creating blind.
          const settled = !!(last && last.ok && (last.body.state === 'found' || last.body.state === 'none'));
          const absent = !!(last && last.ok && last.body.state === 'idle');
          deadlineUnknown = !settled && !absent;
          return { ok: true, body: { state: 'timeout' } };
        }
        await matchWait(s);
        if (s.cancelled) return { ok: true, body: { state: 'cancelled' } };
        if (s.abandoned) return { ok: true, body: { state: 'abandoned' } };
        const next = await searchStatus();
        if (s.abandoned) return { ok: true, body: { state: 'abandoned' } };
        if (!next.ok) { stopMatch(s); return next; }
        s.search = next.body;
        const until = num(s.search.expiresAt);
        if (until !== null && until < s.expiresAt) s.expiresAt = until;   // a shorter server window wins
        emit('status');                              // the mounted panel redraws on every honest state
        if (s.search.state === 'found' || s.search.state === 'none') return settleMatch(s, s.search);
        if (s.search.state === 'idle') {             // the server dropped the ticket: the search is over
          stopMatch(s);
          return { ok: true, body: { state: 'timeout' } };
        }
      }
    }

    /* The first-party friend list. `uid` is the account id the coop invite route requires; the server's
       listVersion is used when present, otherwise a deterministic 32-hex digest of the displayed rows
       keeps the lobby's staleness check meaningful. A row without a server-provided uid cannot be invited
       (nick is not an account identity) and the lobby disables exactly that row. */
    function listVersionOf(rows) {
      const text = rows.map(r => (r.uid || '') + '|' + r.nick).sort().join('\n');
      const hash = seed => {
        let h = seed >>> 0;
        for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i) >>> 0; h = Math.imul(h, 0x01000193) >>> 0; }
        return h.toString(16).padStart(8, '0');
      };
      return hash(0x811c9dc5) + hash(0x9e3779b9) + hash(0x85ebca6b) + hash(0xc2b2ae35);
    }

    async function listFriends() {
      if (G.Server?.on !== true) return fail('signed-out');
      if (!(G.Server && typeof G.Server.friends === 'function')) return { ok: false, error: { code: 'unavailable', retryable: true, reloadRequired: false } };
      const r = await G.Server.friends();
      if (r?.status === 401) return fail('signed-out');
      if (!(r && r.status === 200 && r.body && Array.isArray(r.body.friends))) return { ok: false, error: { code: 'unavailable', retryable: true, reloadRequired: false } };
      const rows = [], names = new Set();
      for (const f of r.body.friends.slice(0, 100)) {
        const nick = f && typeof f.nick === 'string' ? f.nick.slice(0, 32) : '';
        if (!nick || names.has(nick)) continue;
        names.add(nick);
        rows.push({ nick, uid: str(f.uid) });
      }
      const fromServer = r.body.listVersion || r.listVersion;
      const listVersion = typeof fromServer === 'string' && /^[a-f0-9]{32}$/.test(fromServer) ? fromServer : listVersionOf(rows);
      return { ok: true, body: { friends: rows }, listVersion };
    }

    async function inviteFriend(arg) {
      if (!room || !isHost) return fail('host-only');
      const uid = arg && str(arg.uid);
      if (!uid || !/^[A-Za-z0-9_:-]{1,96}$/.test(uid)) return fail('invite-unavailable');
      const r = await coopFetch('/api/coop/room/' + room.id + '/invite', 'POST', { v: clientBuild(), p: 1, uid, listVersion: arg && str(arg.listVersion) });
      if (r.status !== 200) return toError(r.status, r.body);
      return { ok: true, body: r.body };
    }

    async function requestView(uidOrNull) {
      // The negotiated camera selection is UI state; the spectator instance lives in coop-lobby.js.
      viewSel = { requested: uidOrNull || null, accepted: uidOrNull || null, pending: false, vi: (viewSel.vi || 0) + 1 };
      emit('status');
      return { ok: true, body: null };
    }

    async function choosePartner() { return fail('unsupported'); }
    async function addFriend() { return fail('unsupported'); }
    async function ping() { return fail('unsupported'); }
    async function pause() { return fail('unsupported'); }
    async function resume() { return fail('unsupported'); }
    async function votePause() { return fail('unsupported'); }

    /* ------------------------------------------------------------------ run end -> hoststats (P5.4) */

    const elapsedNow = () => startedAt ? Math.min(MAX_ELAPSED_MS, Math.max(0, Date.now() - startedAt)) : 0;
    const clampElapsed = v => { const n = num(v); return Math.min(MAX_ELAPSED_MS, Math.max(0, Math.round(n === null ? elapsedNow() : n))); };

    /* The roster must be read while G.Coop still holds the run; snapshot it once a second during play. */
    function captureRoster() {
      boardRunId = ROOM.test(G.Coop?.boardRunId || '') ? G.Coop.boardRunId : null;
      if (!isHost) return;
      const roster = buildHoststatsRoster(elapsedNow());
      if (roster.length) capturedRoster = roster;
    }

    function stopRunWatch() {
      if (runWatch === null) return;
      try { clearInterval(runWatch); } catch (e) { /* The page is going away. */ }
      runWatch = null;
    }

    function startRunWatch() {
      if (runWatch !== null || typeof setInterval !== 'function') return;
      runWatch = setInterval(watchRun, 1000);
      if (runWatch && typeof runWatch.unref === 'function') runWatch.unref();   // Never hold a node test open.
    }

    function watchRun() {
      if (!room || finished) { stopRunWatch(); return; }
      const active = !!(G.Coop && G.Coop.active);
      if (active) {
        if (!sawActive) { sawActive = true; startedAt = startedAt || Date.now(); phase = 'playing'; announceRun(); }
        captureRoster();
        return;
      }
      if (sawActive) finishRun();       // DS-net exposes no run-end event; this is the integration seam.
    }

    function rosterValid(roster, elapsed) {
      if (!Array.isArray(roster) || roster.length < 2 || roster.length > 4) return false;
      const seen = new Set();
      for (const row of roster) {
        if (!row || !str(row.uid) || seen.has(row.uid)) return false;
        seen.add(row.uid);
        const s = row.stats;
        if (!s || typeof s !== 'object') return false;
        if (Object.keys(s).length !== STATS_KEYS.length || STATS_KEYS.some(k => !(k in s))) return false;
        for (const k of ['damage', 'kos', 'revives', 'downs', 'activeMs']) if (!Number.isSafeInteger(s[k]) || s[k] < 0) return false;
        if (!Number.isSafeInteger(s.level) || s.level < 1) return false;
        if (s.activeMs > elapsed) return false;
        if (s.bestMove !== null && (!s.bestMove || !str(s.bestMove.id) || !MOVE_ID.test(s.bestMove.id) ||
          !Number.isSafeInteger(s.bestMove.damage) || s.bestMove.damage < 0 || s.bestMove.damage > s.damage)) return false;
      }
      return true;
    }

    /* Finish the current run for the host: build the roster from the real state (captured while live),
       POST it once and store the host-final answer in results() or the neutral code in errors(). */
    async function finishRun(opts) {
      const origin={room,generation,runKey,native:nativeBoundRun,admission:hostMegaAdmission?.id,host:isHost};
      const current=()=>!destroyed&&!pendingLeaves&&room===origin.room&&generation===origin.generation&&runKey===origin.runKey&&
        nativeBoundRun===origin.native&&hostMegaAdmission?.id===origin.admission&&isHost===origin.host;
      const abandoned=()=>({ok:true,body:{state:'abandoned'}});
      if (!current()) return abandoned();
      const elapsed = opts && num(opts.elapsedMs) !== null ? clampElapsed(opts.elapsedMs) : clampElapsed();
      if (isHost && nativeBoundRun && !hostMegaReceipt) {
        if (!opts || !str(opts.finishId) || !Array.isArray(opts.defeats)) {
          stopRunWatch();return fail('mega-finalization-pending'); // No empty-claim fallback without the native C8 defeat journal.
        }
        const claim=await finishHostMegaClaim({finishId:opts.finishId,elapsedMs:elapsed,defeats:opts.defeats});
        if (!current()) return abandoned(); // The durable claim remains replayable; an old result owns no current UI continuation.
        if (!claim.ok) return claim;
        if (claim.body?.receipt?.accepted!==true) return fail('mega-finalization-pending');
      }
      if (finished) {
        if (result) return { ok: true, body: result };
        return { ok: false, error: error || { code: 'roster', retryable: false, reloadRequired: false } };
      }
      finished = true; ended = true; phase = 'ended'; stopRunWatch();
      /* T025 A1: this host handed the run to another member, who records it once. No hoststats, no board call and no
         directory finish-run here: the run is still being played. */
      if (isHost && G.Coop?.a1NoResult === true) { ordinaryRun = null; emit('end'); emit('status'); emit('members'); return { ok: true, body: null }; }
      /* P0-a: the board records an ordinary run only while the directory run is still 'playing' (server/coop-board.js
         finishedRun), and the server itself closes the run after recording it. So the directory run is NOT ended here:
         it is ended after the board call settles (releaseRun), or at once on every path that sends no board call. */
      const heldRun = ordinaryRun, ordinaryRunId = heldRun && heldRun.id;
      const releaseRun = () => { if (isHost) void endOrdinaryRun();   // P1-1: the directory run of an ordinary co-op run ends with the run
      };
      if (!isHost) { sendOwnBuild(origin.room && origin.room.id); emit('end'); emit('status'); return { ok: true, body: null }; }   // Guest: pending result; see HOOK-UI-hoststats.
      const roster = opts && Array.isArray(opts.roster) ? opts.roster : (capturedRoster || buildHoststatsRoster(elapsed));
      if (!room || !ROOM.test(room.id || '') || !rosterValid(roster, elapsed)) {
        setError('roster');
        releaseRun();
        emit('end'); emit('status'); emit('members');
        return { ok: false, error: error };
      }
      const answer = await submitHoststats({ room: room.id, runKey: runKey || ('run-' + generation), elapsedMs: elapsed, roster });
      if (!current()) { releaseRun(); return abandoned(); }
      if (answer.ok) { result = Object.assign({ generation }, answer.body); error = null; }
      else setError(answer.error.code, answer.error.reloadRequired);
      emit('end'); emit('status'); emit('members');
      /* The co-op board is a separate best-effort write (owner 05.11 06:07): it goes out after the host's own result is
         stored and shown, never awaited — a slow or dead network cannot delay the result screen — and a failure is only
         logged. The client keeps one finishId per run, so a lost answer is a repeat the server recognises. */
      if (isHost) {
        const settled = answer => {
          if (answer?.pending) return;
          // A 201 means the server recorded the run and closed the directory run itself; anything else (a repeat, an
          // error, no board client) leaves the run to be ended here so the room never stays 'playing'.
          if (answer && answer.status === 201 && heldRun && ordinaryRun === heldRun) ordinaryRun = null;
          else releaseRun();
        };
        try {
          const input = { room: room.id, runId: nativeBoundRun ? nativeBoundRun.run : ordinaryRunId, elapsedMs: elapsed, roster,
            ...(G.COOP_CONFIG?.boardTeams === true ? { result: runResult() } : {}) };
          const sent = G.Cloud?.coopRewards === true
            ? G.CoopBoardClient?.finishRewardRun(input, G.Coop.rewardCheckpointFinal)
            : G.CoopBoardClient?.finish(input);
          sendOwnBuild(room.id);
          if (sent && typeof sent.then === 'function') {
            sent.then(settled, e => { console.warn('[CoopBoard] finish failed', e && e.message); settled(null); });
          } else settled(null);
        } catch (e) { console.warn('[CoopBoard] finish failed', e && e.message); settled(null); }
      }
      return answer.ok ? { ok: true, body: result } : { ok: false, error: error };
    }

    /* Co-op board V2 (owner 17.11). runResult: how this run ended, from the game's own end condition: a co-op run is a
       team finish when the game clock reaches the run limit (js/game.js RUN_MAX_S = 3600 s, :1137-1141), any other end
       is not a win. The server keeps 'win' only when its own bounded time agrees (server/coop-board-teams.js resultOf).
       sendOwnBuild: this player's OWN moves and run items, shown on the board as self-reported; display only. Both are
       sent only when the server announced the team boards (boardTeams); nothing changes otherwise. */
    function runResult() {
      const t = Number(G.Game && G.Game.st && G.Game.st.time);
      return Number.isFinite(t) && t >= 3600 ? 'win' : 'not-win';
    }
    function sendOwnBuild(roomId) {
      const runId = nativeBoundRun?.run || ordinaryRun?.id || boardRunId;
      if (!ROOM.test(runId || '')) return;
      if (G.COOP_CONFIG?.boardTeams !== true || !G.CoopBoardClient?.postBuild) return;
      const pl = G.Game && G.Game.player;
      if (!pl) return;
      const build = { moves: (pl.moves || []).map(m => ({ id: m.id, lvl: m.lvl, evo: !!m.evolved })), items: Object.assign({}, pl.items || {}) };
      try { const p = G.CoopBoardClient.postBuild({ room: roomId, runId, build }); if (p && p.catch) p.catch(() => {}); } catch (e) { /* display only */ }
    }

    /* Guest path (HOOK-UI-hoststats §2): the host relays its normalized response over the reliable
       channel; the integrator calls this with the server body. The guest never invents the numbers. */
    function applyHostResult(body) {
      const normalized = body && Array.isArray(body.players) && body.totals ? normalizeHoststats(body) : null;
      if (!normalized || !normalized.players.length) return fail('results-unavailable');
      result = Object.assign({ generation }, normalized); error = null;
      emit('end'); emit('status'); emit('members');
      return { ok: true, body: result };
    }

    function applyLobbyState(body, fallbackUid, fallbackReady) {
      if (!body || typeof body !== 'object') return;
      if (Number.isSafeInteger(body.revision)) revision = body.revision;
      const rows = readMembers(body);
      if (rows.length) {
        roomMembers = rows;
        ready = new Map();
        for (const r of rows) if (r.ready === true) ready.set(r.uid, true);
      } else if (fallbackUid) {
        if (fallbackReady === true) ready.set(fallbackUid, true);
        else ready.delete(fallbackUid);
      }
      canStart = allReady();
      emit('members'); emit('status');
    }

    function applyRoom(body, host) {
      if (destroyed) return;
      stopLockedRefresh(); lockedRoom = null;
      hydrationEpoch++;
      hydrationInflight = null;
      ownRoomTruth = null;      // a room is being applied: the remembered truth has done its job
      const pendingNative = nativeStartIntent;   // a previous room's attempt dies with the room it belongs to
      const id = body && (str(body.id) || str(body.room) || str(body.roomId));
      const code = body && str(body.code);
      const maxPlayers = num(body.maxPlayers) ?? num(body.capacity) ?? 4;
      if (body && body.self && str(body.self.uid)) selfUid = body.self.uid;
      if (body && body.self && str(body.self.name)) selfNick = body.self.name;
      const hostId = body && str(body.host) ? body.host : (host ? localUid() : null);
      isHost = hostId ? hostId === localUid() : !!host;
      // The room's own settings are kept as the server sent them: an absent field stays null (unknown).
      room = { id, code: code && CODE.test(code) ? code : '', host: hostId, maxPlayers: Math.min(4, Math.max(2, maxPlayers)),
        region: body && str(body.region) ? body.region : null,
        difficulty: body && str(body.difficulty) ? body.difficulty : null,
        isPublic: body && typeof body.public === 'boolean' ? body.public : null };
      revision = num(body && body.revision) ?? 0;
      roomMembers = readMembers(body);
      truthValid = !!readStrictRoom(body, id);
      ready = new Map();
      for (const m of roomMembers) if (m.ready === true) ready.set(m.uid, true);
      phase = 'lobby'; ended = false; finished = false; sawActive = false; runAnnounced = false; capturedRoster = null;
      result = null; error = null; runKey = null; startedAt = 0; nativeStartIntent=null;nativeBoundRun=null; boardRunId=null;
      hostMegaAdmission=null;hostMegaReceipt=null;
      abandonPendingAdmission(pendingNative);   // the attempt cannot resume in this room: free its slot
      canStart = allReady();
      bootstrapRoom(room);
      startRunWatch();
      stopLobbyRefresh();
      if (phase === 'lobby') { lobbyBackoffMs = lobbyTickMs; armLobbyRefresh(lobbyTickMs); }
      emit('members'); emit('status');
    }

    function bootstrapRoom(r) {
      if (!r || !r.id || !G.Net || typeof G.Net.open !== 'function') return;
      // The room socket needs the service URL and the server's build (HOOK-COOP-BOOTSTRAP); nothing else set them in the
      // product page, so G.Signal.connect threw and neither side ever opened the socket: the host never heard of a
      // joined guest (rc Preview 5, 04.11). loadTurn/dial add the ICE servers later, as before.
      if (!signalingConfig()) return;
      G.Net.open(r.id, isHost, r.host || localUid(), { uid: localUid(), name: nick(), dex: G.DB && G.DB.save ? G.DB.save.partner : 25, shiny: !!(G.DB && G.DB.save && G.DB.save.partnerShiny && G.DB.ownsShiny && G.DB.ownsShiny(G.DB.save.partner)) });
    }

    function on(type, cb) {
      if (!listeners[type]) throw new Error('unknown coop event ' + type);
      listeners[type].add(cb);
      return () => listeners[type].delete(cb);
    }

    /* Release the 1 Hz run watcher and subscribers when the lobby screen is replaced. */
    function destroy() {
      const pendingNative=nativeStartIntent;
      destroyed = true;                 // set first: every in-flight answer that lands now is abandoned
      pendingNative?.recoveryRelease?.(); if (pendingNative) pendingNative.recoveryRelease = null;
      if (pendingNative&&!startInflight) void cancelOwnedNativeStart(pendingNative);
      abandonPendingAdmission(pendingNative);   // the lobby screen is gone: free the admission it never entered
      if (typeof removeEventListener === 'function') removeEventListener('pagehide', onPageHide);
      pendingLeaves = 0;
      stopLockedRefresh();
      stopLobbyRefresh();
      stopRunWatch();
      if (finding) cancelFindGame();
      abandonFindMatch();
      for (const type of Object.keys(listeners)) listeners[type].clear();
      finished = true; room = null; roomMembers = []; ready = new Map(); deadlineUnknown = false; cancelContract = null; lockedRoom = null;
      ownRoomTruth = null; truthUnknown = false;
    }

    const session = {
      snapshot, on, lobby, results, errors, friendBindings, revives, connectionLosses, recoverNativeStarts,
      positions: () => positions(generation), renderHooks,
      listFriends, createRoom, joinRoom, leaveRoom, inviteFriend, setReady, setMode, setPublic, startRun, startDiagnostics,
      listOpenRooms, joinOpenRoom, findGame, cancelFindGame, requestView, choosePartner, addFriend, ping, pause, resume, votePause,
      findMatch, cancelFindMatch, findProgress,
      finishRun, submitHoststats: finishRun, applyHostResult, destroy, mount: host, leaveLockedRoom,
      retryGuestStart: () => { try { return G.Coop?.retryGuestStart?.() ?? null; } catch (e) { return null; } },
      get room() { return room; },
      get nativeRun() { return nativeBoundRun?{...nativeBoundRun}:null; },
      issueHostMegaEncounter, finishHostMegaClaim,
      prepareGuestMegaJournal(cfg,stillCurrent,resumeOnly=false) {
        const origin={room,generation,native:nativeBoundRun};
        const current=()=>!destroyed&&!pendingLeaves&&currentSession===session&&room===origin.room&&
          room?.id===cfg?.megaBinding?.room&&generation===origin.generation&&nativeBoundRun===origin.native&&stillCurrent();
        return guestJournalReady(cfg,current,resumeOnly);
      },
      registerMegaParticipant:input=>sessionMemberOp(registerMegaParticipant,input),
      readMegaParticipantEvidence:input=>sessionMemberOp(readMegaParticipantEvidence,input),
      claimMegaParticipant:input=>sessionMemberOp(claimMegaParticipant,input),
      cancelMegaParticipant:input=>sessionMemberOp(cancelMegaParticipant,input),
      get hostMegaAdmission() { return hostMegaAdmission?{...hostMegaAdmission}:null; },
      get hostMegaReceipt() { return hostMegaReceipt?JSON.parse(JSON.stringify(hostMegaReceipt)):null; },
      // Admission is independent of the room kept visible while a leave request is on the wire.
      get incomingStartBlocked() { return destroyed || pendingLeaves > 0; }
    };
    currentSession = session;
    if (typeof setInterval === 'function') startRunWatch();
    return session;
  }

  function playerLimit() {
    if (G.Net && typeof G.Net.playerLimit === 'function') return G.Net.playerLimit();
    return 4;   // HOOK-UI-playerLimit.md: DS-net adds the phone-host-3 rule.
  }

  /* ------------------------------------------------------------------ entry point (P5.1, P6) */

  /* Open the co-op lobby after the config gate and build check. Returns a status code the caller can act on.
     This is the product consumer of the gate, of the update-required modal and of G.CoopUI.attach. */
  async function openLobby(host) {
    const cfg = await loadConfig();
    const gate = configGate(cfg);
    if (!gate.enabled || !gate.allowed) return { status: 'beta-closed' };
    if (gate.build === 'mismatch') { showUpdateRequired(); return { status: 'build-mismatch' }; }
    if (gate.build === 'unavailable') { showUpdateRequired(); return { status: 'build-unavailable' }; }
    const session = createSession(host, gate);
    await session.recoverNativeStarts();
    let ui = null;
    try { ui = G.CoopUI && typeof G.CoopUI.attach === 'function' ? G.CoopUI.attach(session) : null; }
    catch (e) { session.destroy(); throw e; }
    return { status: 'ok', session, ui, turnAvailable: gate.turnAvailable };
  }

  /* The "Update the page" modal (P6). Blocks co-op start until the page is reloaded. */
  function showUpdateRequired() {
    if (typeof document === 'undefined' || !document.body) return;
    let modal = document.getElementById('pt-coop-update');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'pt-coop-update'; modal.className = 'pt-coop-modal'; modal.setAttribute('role', 'alertdialog'); modal.setAttribute('aria-modal', 'true');
      const box = document.createElement('div'); box.className = 'pt-coop-modal-box';
      const title = document.createElement('h2'); title.textContent = G.L('coop.updateRequiredTitle');
      const body = document.createElement('p'); body.textContent = G.L('coop.updateRequiredBody');
      const reload = document.createElement('button'); reload.type = 'button'; reload.className = 'pt-coop-button';
      reload.textContent = G.L('coop.reload');
      reload.onclick = () => { try { location.reload(); } catch (e) { /* The page must be reloaded manually. */ } };
      box.append(title, body, reload); modal.append(box); document.body.append(modal);
    }
    modal.hidden = false;
  }

  function installView() {
    if (G.Coop && typeof G.Coop.view !== 'function') G.Coop.view = view;
    return G.Coop && typeof G.Coop.view === 'function';
  }
  installView();

  return {
    clientBuild, loadConfig, prepareResumeSignaling, configGate, buildCheck, view, installView,
    registerMegaParticipant,readMegaParticipantEvidence,claimMegaParticipant,cancelMegaParticipant,prepareGuestMegaJournal,
    submitHoststats, buildHoststatsRoster, normalizeHoststats, createSession, openLobby, showUpdateRequired, playerLimit, startDiagnostics,
    copyDiagnostics: room => G.CoopUIDiag ? G.CoopUIDiag.copy(room) : Promise.resolve(false)
  };
})();
