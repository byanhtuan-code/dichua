/* Tab-local Duel continuation. No account progress or rating is serialized here. */
G.DuelRunState = (() => {
  const modules = ['World','Enemies','Spawner','EnemyMgr','Projectiles','Pickups','MapObj','Balls','Rift','Judgment','Events','Weather','Hazards','Combat','Mega','RunStats'];
  const types = () => ({ Player: G.Player, Enemy: G.Enemy, Float64Array, Float32Array, Int32Array, Uint32Array, Uint8Array, Int16Array, Uint16Array, Int8Array });
  const decoded = new WeakMap();
  // pathSearch (js/systems/pathing.js:136) holds a live generator and back references to the enemy, the player and the field: it is
  // never plain data. It is skipped, so a restored enemy simply starts a new detour search (pathing.js:127-136).
  const visual = new Set(['scope','borrowedSheets','visualProbe','visualProbeRecords','visualPrevious','pathSearch']);
  const isGenerator = v => Object.prototype.toString.call(v) === '[object Generator]';
  function encode(root) {
    const seen = new Map(), nodes = [], ct = types();
    function ref(v) {
      if (v === undefined) return { u: 1 };
      if (typeof v === 'number' && !Number.isFinite(v)) return { n: String(v) };
      if (v === null || typeof v !== 'object') { if (typeof v === 'function') throw Error('Unsupported Duel callback'); return v; }
      if (seen.has(v)) return { r: seen.get(v) };
      if (nodes.length >= 100000) throw Error('Duel checkpoint too large');
      const id = nodes.length; seen.set(v,id); const n = {}; nodes.push(n);
      if (v instanceof Map) { n.t='Map'; n.v=[...v].map(([k,x])=>[ref(k),ref(x)]); }
      else if (v instanceof Set) { n.t='Set'; n.v=[...v].map(ref); }
      else if (ArrayBuffer.isView(v)) { n.t=v.constructor.name; if (!Object.hasOwn(ct,n.t)) throw Error('Duel array'); n.v=Array.from(v,ref); }
      else {
        n.t = Array.isArray(v) ? 'Array' : v instanceof G.Sprites.Animator ? 'Animator' : v instanceof G.Player ? 'Player' : v instanceof G.Enemy ? 'Enemy' : 'Object';
        if (n.t==='Object' && ![Object.prototype,null].includes(Object.getPrototypeOf(v))) throw Error('Duel object');
        n.v = Object.entries(v).filter(([k,x])=>!visual.has(k) && !isGenerator(x) && !['__proto__','constructor','prototype'].includes(k)).map(([k,x])=>[k,ref(x)]);
      }
      return { r:id };
    }
    const rootRef=ref(root);return JSON.stringify({root:rootRef,nodes});
  }
  function decode(raw) {
    if (typeof raw!=='string' || raw.length>4000000) throw Error('Duel checkpoint size');
    const data=JSON.parse(raw), ct=types();
    if (!Array.isArray(data.nodes) || data.nodes.length>100000) throw Error('Duel graph');
    const all=data.nodes.map(n=>n.t==='Map'?new Map():n.t==='Set'?new Set():n.t==='Array'?[]:n.t==='Animator'?Object.create(G.Sprites.Animator.prototype):Object.hasOwn(ct,n.t) && /Array$/.test(n.t)?new ct[n.t](n.v.length):Object.hasOwn(ct,n.t)?Object.create(ct[n.t].prototype):n.t==='Object'?{}:(()=>{throw Error('Duel type');})());
    function val(v) { if (!v || typeof v!=='object') return v; if (v.u===1) return undefined; if ('n' in v) return Number(v.n); if (!Number.isSafeInteger(v.r) || v.r<0 || v.r>=all.length) throw Error('Duel reference'); return all[v.r]; }
    data.nodes.forEach((n,i)=>{const o=all[i]; if(n.t==='Map')for(const [k,v] of n.v)o.set(val(k),val(v));else if(n.t==='Set')for(const v of n.v)o.add(val(v));else if(Object.hasOwn(ct,n.t) && /Array$/.test(n.t))n.v.forEach((v,j)=>o[j]=val(v));else for(const [k,v] of n.v){if(['__proto__','constructor','prototype'].includes(k))throw Error('Duel key');Object.defineProperty(o,k,{value:val(v),writable:true,enumerable:true,configurable:true});}});
    for (const o of all) {
      if (o instanceof G.Sprites.Animator) { o.scope=null; o.borrowedSheets=new Set(); }
      if (o instanceof G.Enemy) { o.visualPrevious=null; o.visualReady=false; o.visualProbe=null; o.visualProbeRecords=new Set(); }
    }
    const root=val(data.root); decoded.set(root,all); return root;
  }
  function capture() { const game=G.Game.duelCheckpoint(); if(!game)return null;const scene={game};for(const k of modules)scene[k]=G[k].duelCheckpoint();return encode(scene); }
  function inspect(raw, match, snap) {
    const s=decode(raw), p=s.game?.pl;
    if (!p || !(p instanceof G.Player) || !Number.isFinite(s.game.time) || s.game.time<0 || s.game.duelRun?.matchId!==match.matchId || p.dead && !s.Rift?.arena) throw Error('Duel run');
    if (s.game.duelRun.seed !== match.seed || s.game.duelRun.region !== match.region || s.game.duelRun.partner !== match.you.dex ||
        Math.floor(s.game.time) !== snap.time || p.level !== snap.level || Math.max(0, Math.round(p.hp)) !== snap.hp ||
        Math.max(1, Math.round(p.maxHp)) !== snap.hpMax || p.kills !== snap.kills || p.bosses !== snap.bosses ||
        Math.round(p.coins || 0) !== snap.coins || s.Balls.opened !== snap.balls || s.Rift.fights !== snap.rifts ||
        (p.legendWins?.length || 0) !== snap.riftsWon || modules.some(k => !s[k])) throw Error('Duel scene mismatch');
    return s;
  }
  function restore(s, match) {
    const nodes=decoded.get(s); if(!nodes) throw Error('Duel scene not inspected');
    try {
      G.Game.startRun(null,{duel:{matchId:match.matchId,seed:match.seed,region:match.region,partner:match.you.dex,startAt:match.startAt}});
      for(const o of nodes) if(o instanceof G.Sprites.Animator) o.scope=G.Sprites.createScope({critical:true});
      for(const o of nodes) if(o instanceof G.Enemy) {
        o.visualProbe=G.Sprites.createScope({critical:o.visualCritical});
        if(o.visualSuspended || o.visualTerminal){o.anim.dispose();o.visualProbe.close();}
      }
      for(const k of modules)G[k].duelCheckpoint(s[k]);G.Game.duelCheckpoint(s.game);return true;
    } catch(error) {
      G.Game.abortDuelRestore?.();
      for(const o of nodes) { if(o instanceof G.Sprites.Animator)o.dispose(); if(o instanceof G.Enemy)o.visualProbe?.close(); }
      throw error;
    } finally { decoded.delete(s); }
  }
  return { capture, inspect, restore };
})();

/* Duel client transport and match controller (P4/P7).
   - HTTP polling only: a search poll every 2 s and a snapshot every 10 s, plus an immediate snapshot on death, on the
     Sentence and when the tab is hidden or shown again. No WebSocket, no WebRTC, nothing is shared with the co-op net.
   - The server is the only source of truth: the client sends its own counters and shows the opponent data the server
     accepted. The client never decides a winner and never writes a rating.
   - A 30 s silence is an exit; the client sends `visible:false` at once when the tab hides and a fresh snapshot on return
     so a short hide costs nothing, and shows the remaining exit time from the moment it stops sending.
   Requires js/ui/duel-entry.js to hold the panel: this module only exposes state and events. */
G.DuelNet = (() => {
  const BUILD = 'duel-v1', PROTOCOL = 1;
  const listeners = Object.create(null);
  /* A snapshot every 5 s (was 10 s): the opponent card is read back only with one's own snapshot, so its age was up to two periods.
     Server rules do not depend on the period (server/duel-snapshot.js has no minimum interval; the 30 s exit is measured from the
     last accepted snapshot). Old clients keep sending every 10 s. */
  const SNAPSHOT_MS = 5000, POLL_MS = 2000, OUT_POLL_MS = 3000;
  const state = {
    config: null, phase: 'idle', match: null, side: null, opponent: null, result: null,
    searchSince: 0, dex: null, seq: 0, error: null, lastSentAt: 0, hiddenAt: 0, finishedSent: false,
    deathSent: false, matchEnded: false, busy: false, sendFailures: 0, lastReplyAt: 0
  };
  const SESSION = 'pt.duel.run.v1';
  let generation = 0;
  let snapshotTimer = null, searchTimer = null, longTimer = null, resultTimer = null, resultPoll = null;

  function on(event, fn) { (listeners[event] || (listeners[event] = [])).push(fn); return () => off(event, fn); }
  function off(event, fn) { const list = listeners[event] || []; const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); }
  function emit(event, data) { for (const fn of listeners[event] || []) { try { fn(data); } catch (e) { console.error('[DuelNet]', event, e); } } }

  function qs() { return '?v=' + encodeURIComponent(BUILD) + '&p=' + PROTOCOL; }

  async function api(route, { method = 'GET', body = null } = {}) {
    const res = await fetch('/api/duel/' + route, {
      method,
      credentials: 'same-origin',
      headers: body === null ? {} : { 'Content-Type': 'application/json' },
      body: body === null ? undefined : JSON.stringify(body)
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      const error = (data && data.error) || 'duel-unavailable';
      throw Object.assign(new Error(error), { code: error, status: res.status, data });
    }
    return data;
  }

  function payload(extra = {}) { return { v: BUILD, p: PROTOCOL, ...extra }; }

  function clearTimers() {
    for (const t of [snapshotTimer, searchTimer, longTimer, resultTimer, resultPoll]) if (t) { clearInterval(t); clearTimeout(t); }
    snapshotTimer = searchTimer = longTimer = resultTimer = resultPoll = null;
  }

  function forgetRun() { try { sessionStorage.removeItem(SESSION); } catch (_) { /* Storage may be disabled. */ } }

  // Remove the live checkpoint at the lethal transition, before the faint animation or next timer.
  function playerFainted(pl) {
    if (state.phase === 'live' && G.Game?.duel && G.Game.player === pl && outForGood(pl)) forgetRun();
  }

  const CHECKPOINT_KEEP_MS = 3000;
  function freshCheckpoint() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SESSION) || 'null');
      return !!saved && saved.matchId === state.match?.matchId && Number.isFinite(saved.at) && Date.now() - saved.at <= CHECKPOINT_KEEP_MS;
    } catch (_) { return false; }
  }

  function checkpoint() {
    if (state.phase !== 'live' || state.matchEnded || !G.Game.duel) return;
    try {
      const owner = G.Server?.historyKey?.(), raw = G.DuelRunState.capture();
      if (!owner || !raw) { forgetRun(); return; }
      const snap = snapshot();
      if (!snap.alive) { forgetRun(); return; }
      state.checkpointError = null;
      sessionStorage.setItem(SESSION, JSON.stringify({ v:1, owner, line:G.DB.save.created, at:Date.now(),
        matchId:state.match.matchId, seed:state.match.seed, region:state.match.region, startAt:state.match.startAt,
        side:state.side, seq:state.seq, snap, raw }));
    } catch (e) {
      // A transient capture failure keeps the previous good record only while it is fresh (CHECKPOINT_KEEP_MS). A record older
      // than that, or an unreadable one, is removed as before, so a persistent failure never leaves an old scene to fall back to.
      state.checkpointError = e.message;
      if (!freshCheckpoint()) forgetRun();
    }
  }

  function reset() {
    generation++; forgetRun();
    clearState();
  }

  function clearState() {
    clearTimers();
    Object.assign(state, { phase: 'idle', match: null, side: null, opponent: null, result: null, searchSince: 0, seq: 0,
      error: null, lastSentAt: 0, hiddenAt: 0, finishedSent: false, deathSent: false, matchEnded: false, outByServer: false, busy: false, sendFailures: 0, lastReplyAt: 0 });
    emit('state', state);
  }

  async function config() {
    try {
      state.config = await api('config' + qs());
      return state.config;
    } catch (e) {
      state.config = { enabled: false, reason: e.code };
      return state.config;
    }
  }

  /* One search or room: the ticket is idempotent on the server, so a double click never opens two. */
  async function search(dex, { code = null } = {}) {
    if (state.busy) return state;
    state.busy = true;
    state.dex = dex;
    try {
      const body = payload({ dex, mode: 'normal', ...(code ? { code } : {}) });
      const data = await api('match', { method: 'POST', body });
      if (data.status === 'found') return found(data);
      state.phase = 'searching';
      state.searchSince = Date.now();
      emit('searching', { since: state.searchSince, ttlMs: data.ttlMs || 30000 });
      longTimer = setTimeout(() => emit('long'), data.ttlMs || 30000);
      pollSearch();
      return state;
    } catch (e) { fail(e); return state; }
    finally { state.busy = false; }
  }

  async function pollOnce() {
    try {
      const data = await api('find/status', { method: 'POST', body: payload({}) });
      if (data.status === 'found') { clearTimers(); found(data); }
      else if (data.status === 'expired') { emit('expired'); reset(); }
      else if (data.status === 'none') { emit('none'); reset(); }
    } catch (e) {
      if (e.status === 401 || e.status === 403) { fail(e); reset(); }
      // A network failure keeps the search open: the next poll retries.
    }
  }

  function pollSearch() {
    if (searchTimer) clearInterval(searchTimer);
    searchTimer = setInterval(pollOnce, POLL_MS);
  }

  async function invite(dex) {
    if (state.busy) return null;
    state.dex = dex;
    try {
      const data = await api('invite', { method: 'POST', body: payload({ dex }) });
      state.phase = 'room';
      state.room = { code: data.code, expiresAt: data.expiresAt };
      emit('room', state.room);
      pollSearch();
      return state.room;
    } catch (e) { fail(e); return null; }
  }

  async function join(code, dex) {
    if (state.busy) return state;
    state.dex = dex;
    try {
      const data = await api('invite/join', { method: 'POST', body: payload({ dex, code }) });
      if (data.status === 'found') found(data);
      else if (data.status === 'waiting-host') {
        // The host stepped away (a phone sending the code): the pair is made when the host's page polls again.
        state.phase = 'searching';
        state.searchSince = Date.now();
        emit('searching', { since: state.searchSince, host: true });
        pollSearch();
      }
      return state;
    } catch (e) { fail(e); return state; }
  }

  async function cancel() {
    try {
      const data = await api('find/cancel', { method: 'POST', body: payload({}) });
      if (data.status === 'found') return found(data);
      reset();
      if (data.absent) emit('cancelled');
      return data;
    } catch (e) { fail(e); return null; }
  }

  function found(data) {
    clearTimers();
    state.phase = 'found';
    state.match = data;
    state.side = data.side;
    state.opponent = data.opponent;
    emit('found', data);
    const waitMs = Math.max(0, Number(data.startAt) - Number(data.serverNow || Date.now()));
    emit('countdown', { waitMs });
    resultTimer = setTimeout(startRun, waitMs + 50);
    return state;
  }

  /* Starts the actual run with the server's seed and region and the player's own starter (game.js sidecar hook). */
  function startRun() {
    if (!state.match) return;
    if (!G.Game || typeof G.Game.startRun !== 'function') { fail({ code: 'unavailable' }); return; }
    state.phase = 'live';
    state.seq = 0;
    state.finishedSent = false;
    state.deathSent = false;
    state.matchEnded = false;
    state.outByServer = false;
    state.sendFailures = 0; state.lastReplyAt = Date.now();
    state.lastSentAt = Date.now();
    try {
      G.Game.startRun(null, { duel: { matchId: state.match.matchId, seed: state.match.seed, region: state.match.region,
        partner: state.dex, startAt: state.match.startAt } });
    } catch (e) { fail({ code: 'unavailable' }); return; }
    beginLoop();
    sendSnapshot();                       // the opponent window opens with the start of the run, not 10 s later
    emit('started', state.match);
  }

  /* A faint inside a rift arena is not the end of the run: the rift sends the player back to the map revived and only
     without its reward (systems/rift.js finish(), game.js keeps the run while G.Rift.inArena). So the Duel counts a side
     out only for a faint on the map, the same one that ends the run (owner, rc Preview 7, item 7). */
  function outForGood(pl) {
    return !!pl.dead && !(G.Rift && G.Rift.inArena);
  }

  function snapshot() {
    const game = G.Game, pl = game && game.player;
    if (!pl || !state.match) return null;
    const time = Math.floor(game.st.time);
    return {
      matchId: state.match.matchId, seq: ++state.seq, at: Date.now(), time,
      level: pl.level | 0, hp: Math.max(0, Math.round(pl.hp)), hpMax: Math.max(1, Math.round(pl.maxHp)),
      kills: pl.kills | 0, bosses: pl.bosses | 0, coins: Math.round(pl.coins || 0),
      balls: (G.Balls && G.Balls.opened) | 0, rifts: (G.Rift && (G.Rift.fights | 0)) || 0,
      riftsWon: (pl.legendWins && pl.legendWins.length) | 0, alive: !outForGood(pl), visible: !document.hidden, score: 0
    };
  }

  async function sendSnapshot() {
    const snap = snapshot();
    if (!snap) return null;
    state.lastSentAt = Date.now();
    try {
      const view = await api('snapshot', { method: 'POST', body: payload({ matchId: state.match.matchId, snapshot: snap }) });
      state.sendFailures = 0; state.lastReplyAt = Date.now();      // the link is fine: the HUD warns only when it is not
      applyView(view);
      return view;
    } catch (e) {
      if (e.status === 409 && e.code === 'snapshot-expired' && serverOut()) return null;   // N1: the server says this side is out
      if (e.status === 400) { emit('invalid', e.data); return null; }   // a refused snapshot is a client bug, not retried forever
      state.sendFailures++;
      emit('offline', e);
      return null;
    }
  }

  /* N1: the server refused a snapshot because this side is already out (workers/duel/hall.js snapshot-expired, F4). Stop the
     loop, drop the checkpoint, tell the player and end the local run, then wait for the result like the left screen does.
     The run's own end hook must not send a death snapshot for a side the server already counts out. */
  function serverOut() {
    if (state.phase !== 'live' || state.matchEnded || !state.match) return false;
    clearTimers(); forgetRun();
    state.outByServer = true; state.deathSent = true; state.phase = 'left';
    emit('out', { matchId: state.match.matchId, opponent: state.opponent });
    try { G.Game?.quit?.(); } catch (_) { /* the run may already be over */ }
    pollResult();
    return true;
  }

  function applyView(view) {
    if (!view) return;
    if (view.opponent) { state.opponent = view.opponent; emit('opponent', view.opponent); }
    if (view.you) emit('you', view.you);
    if (view.status === 'done' && view.result) done(view);
  }

  function done(view) {
    if (state.matchEnded) return;
    forgetRun();
    state.matchEnded = true;
    state.phase = 'result';
    state.result = view.result;
    clearTimers();
    emit('result', { ...view.result, matchId: state.match && state.match.matchId, opponent: state.opponent });
  }

  function beginLoop() {
    if (snapshotTimer) clearInterval(snapshotTimer);
    snapshotTimer = setInterval(() => {
      if (state.matchEnded) return;
      checkpoint();
      const pl = G.Game && G.Game.player;
      if (!pl) return;
      if (!state.deathSent && outForGood(pl)) { state.deathSent = true; sendSnapshot(); return; }
      if (!state.finishedSent && G.Game.st.time >= 35 * 60) { state.finishedSent = true; sendSnapshot(); return; }
      if (Date.now() - state.lastSentAt >= SNAPSHOT_MS) sendSnapshot();
    }, 1000);
  }

  /* Called by the game.js sidecar hook when the run is over (death, quit, time limit). The final snapshot carries the
     last accepted position and alive:false, so the server never has to wait for the 30 s window. */
  function runEnded(stats) {
    if (!state.match || state.matchEnded || state.outByServer) return;
    clearTimers();
    forgetRun();
    state.deathSent = true;
    state.phase = 'ended';
    const snap = stats ? {
      matchId: state.match.matchId, seq: ++state.seq, at: Date.now(), time: Math.floor(stats.time || 0),
      level: stats.level | 0, hp: 0, hpMax: Math.max(1, Math.round(stats.hpMax || 1)), kills: stats.kills | 0,
      bosses: stats.bosses | 0, coins: Math.round(stats.coins || 0), balls: stats.balls | 0, rifts: stats.rifts | 0,
      riftsWon: stats.riftsWon | 0, alive: false, visible: !document.hidden, score: 0
    } : snapshot();
    if (!snap) return;
    if (snap.hp > snap.hpMax) snap.hp = 0;
    api('snapshot', { method: 'POST', body: payload({ matchId: state.match.matchId, snapshot: snap }) })
      .then(applyView).catch(() => {})
      .finally(() => pollResult());
    emit('ended', snap);
  }

  /* Resume only this tab's scene after the authenticated server confirms the same live side.
     Missing/old checkpoints keep the existing left/result screen; a fresh run is never synthesized. */
  async function resume() {
    if (state.phase !== 'idle' || state.match || state.busy) return null;
    const attempt = generation;
    state.busy = true;
    try {
      if (G.DB?.ready) await G.DB.ready();
      if (attempt !== generation) return null;
      if (!G.Server?.historyKey?.() && G.Server?.refresh) await G.Server.refresh();
    } catch(error) {
      if (attempt === generation) { state.busy = false; state.resumeError = error.message; }
      return null;
    }
    // Bind the attempt only after storage and authentication readiness have settled.
    const owner = G.Server?.historyKey?.(), line = G.DB?.save?.created;
    if (!owner || !Number.isFinite(line) || attempt !== generation) { if (attempt === generation) state.busy = false; return null; }
    const sameIdentity = () => owner === G.Server?.historyKey?.() && line === G.DB?.save?.created;
    const current = () => attempt === generation && sameIdentity();
    state.busy = true;
    try {
      let saved = null;
      try { saved = JSON.parse(sessionStorage.getItem(SESSION)); } catch (_) { /* Missing/corrupt storage is not a run. */ }
      let data = await api('find/status', { method: 'POST', body: payload({}) });
      if (!current()) return null;
      if (data?.status === 'searching') data = await api('find/cancel', { method: 'POST', body: payload({}) });
      if (!current()) return null;
      if (!data || data.status !== 'found' || !data.matchId) { forgetRun(); return null; }
      const view = await api('match/' + data.matchId + qs());
      if (!current()) return null;
      if (view.matchId !== data.matchId || view.side !== data.side) { forgetRun(); return null; }
      state.match = data; state.side = data.side; state.opponent = view.opponent || data.opponent;
      if (view.status === 'done' && view.result) { done(view); return 'done'; }
      const proof=view.you?.continuation, age=Date.now()-(saved?.at || 0), limit=((state.config?.returnSeconds)||30)*1000;
      const canResume = view.status==='live' && proof?.allowed===true && saved?.v===1 && saved.owner===owner &&
        saved.line===line && age>=0 && age<limit && saved.matchId===view.matchId && saved.side===view.side &&
        saved.seed===view.seed && saved.region===view.region && saved.startAt===view.startAt && saved.snap?.alive===true &&
        saved.seq>=proof.seq && saved.snap.time>=view.you.time && saved.snap.level>=view.you.level &&
        ['kills','bosses','coins','balls','rifts','riftsWon'].every(k=>saved.snap[k]>=proof[k]);
      if (canResume) {
        if (G.Game.state && G.Game.state !== 'ui') return null;
        const scene = G.DuelRunState.inspect(saved.raw, view, saved.snap);
        if (!current()) return null;
        // Admit with the stored counters first: expiry or a concurrent final result must precede local restoration.
        const snap={...saved.snap,seq:Math.max(saved.seq,proof.seq)+1,at:Date.now(),visible:!document.hidden};
        const admitted=await api('snapshot',{method:'POST',body:payload({matchId:view.matchId,snapshot:snap,resume:true})});
        if (!current() || G.Game.state && G.Game.state !== 'ui') return null;
        if(admitted.status==='done' && admitted.result){done(admitted);return 'done';}
        if(admitted.you?.continuation?.allowed===true) {
          if (!current()) return null;
          G.DuelRunState.restore(scene,view);
          state.dex=view.you.dex;state.seq=snap.seq;state.phase='live';state.matchEnded=false;
          state.deathSent=false;state.finishedSent=false;state.lastSentAt=Date.now();
          beginLoop();applyView(admitted);checkpoint();emit('started',state.match);return 'live';
        }
      }
      forgetRun();state.phase='left';
      emit('left',{matchId:data.matchId,outInMs:Math.max(0,limit-(view.you?.ageMs||0)),opponent:state.opponent});
      pollResult();return 'left';
    } catch(e) {
      if (!current()) return null;
      state.resumeError = e.message;
      if(current() && state.match) { forgetRun();state.phase='left';emit('left',{matchId:state.match.matchId,outInMs:0,opponent:state.opponent});pollResult(); }
      return null;
    } finally {
      if (attempt === generation) {
        if (!sameIdentity()) {
          // Discard only the stale attempt's checkpoint, never a newly installed save-line's scene.
          try { const old = JSON.parse(sessionStorage.getItem(SESSION)); if (old?.owner === owner && old?.line === line) forgetRun(); } catch (_) { /* Leave unrelated storage untouched. */ }
          generation++; clearState();
        } else state.busy = false;
      }
    }
  }

  /* After the run ends the result may still wait for the opponent: poll the match row until it is decided. */
  function pollResult() {
    let tries = 0;
    if (resultPoll) clearInterval(resultPoll);
    resultPoll = setInterval(async () => {
      if (state.matchEnded) { clearInterval(resultPoll); return; }
      if (++tries > 60) { clearInterval(resultPoll); return; }
      try {
        const view = await api('match/' + state.match.matchId + qs());
        applyView(view);
      } catch (e) { /* offline: retry */ }
    }, OUT_POLL_MS);
  }

  function fail(e) {
    const code = (e && (e.code || e.message)) || 'error';
    state.error = code;
    emit('error', { code, status: e && e.status });
  }

  /* A rating delta as the result screen shows it: +25 for a win, draw +10, -5 for a loss (D-1). */
  function signedDelta(value) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return '';
    const n = Number(value);
    return (n > 0 ? '+' : '') + n;
  }

  async function board(period = 'week') { return api('board?period=' + encodeURIComponent(period) + '&mode=normal&' + qs().slice(1)); }

  function leave() {
    reset();
  }

  function visibility(hidden) {
    // Back on the page during a search or an open invite: poll at once, so a friend waiting for this host is paired now.
    if (!hidden && searchTimer && (state.phase === 'room' || state.phase === 'searching')) { pollOnce(); return; }
    if (state.phase !== 'live' && state.phase !== 'ended') return;
    if (hidden) { state.hiddenAt = Date.now(); sendSnapshot(); }
    else { state.hiddenAt = 0; sendSnapshot(); }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => visibility(document.hidden));
  }
  // Leaving the page for good (reload, close, navigation; not a page kept in the back-forward cache) ends a search or an
  // open invite at once, so nobody is paired with a page that is gone. keepalive lets the request outlive the page.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', event => {
      if (event && event.persisted) return;
      checkpoint();
      if (!searchTimer || (state.phase !== 'room' && state.phase !== 'searching')) return;
      try {
        fetch('/api/duel/find/cancel', { method: 'POST', credentials: 'same-origin', keepalive: true,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload({})) });
      } catch (e) { /* the page is going away */ }
    });
  }

  return {
    on, off, config, search, invite, join, cancel, checkpoint, playerFainted, sendSnapshot, runEnded, leave, reset, board, signedDelta, resume,
    get state() { return state; },
    get match() { return state.match; },
    get opponent() { return state.opponent; },
    get result() { return state.result; },
    get configValue() { return state.config; },
    get phase() { return state.phase; }
  };
})();
