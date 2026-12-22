/* T036 Endless mode (ops/specs/SPEC-ENDLESS-145-20261117.md, owner «ок» 24.11 with the spec recommendations).
   A separate solo run of timed waves with the player's own owned partner: no Judgment, no regional finale, no rifts or map
   events. Each wave spawns for G.ENDLESS.waveS game seconds through the ordinary spawn stream (G.Spawner.spawnEnemy) at the
   ordinary-curve time of that moment, capped at G.ENDLESS.baseCapS, so damage, speed, population and tier never pass the
   baseline; only health grows, +hpPerWave per wave. Every bossEvery-th wave adds a boss. A wave clears when its timer has run
   out and its own enemies are down; the next wave starts after the Continue prompt. Death or a confirmed Quit ends the
   attempt. Ordinary settlement is gated like a duel. A reward-enabled attempt can credit the wallet on the server. A signed-in
   player with a nickname gets a server attempt (server/endless.js, scoring v2): heartbeats with the cumulative wave and pause
   totals, then ONE end summary of every wave at death or a confirmed Quit (also at pagehide; a summary that could not be sent
   is kept in localStorage and sent from the next page load within the grace period). Client flag
   G.ENDLESS_FLAGS.endless145, default OFF. */
G.EndlessNet = (() => {
  let session = null, pendingResend = null;
  /* Same request shape as G.Event.api: expected refusals are 200 with ok:false; network faults are status 0. keepalive lets the
     summary of a closing page still go out. */
  async function api(path, { method = 'GET', body, keepalive = false } = {}) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null, t = ctl ? setTimeout(() => ctl.abort(), 8000) : 0;
    try {
      const r = await fetch(path, { method, credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined, signal: ctl ? ctl.signal : undefined, ...(keepalive ? { keepalive: true } : {}) });
      let j = null; try { j = await r.json(); } catch (e) { j = null; }
      return { status: r.status, body: j, ok: r.status === 200 && !!j && j.ok === true };
    } catch (e) { return { status: 0, body: null, ok: false }; }
    finally { if (t) clearTimeout(t); }
  }
  const rid = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(x => (x % 36).toString(36)).join(''); };
  /* One id per page load, kept in memory only (a summary kept for the next load carries the session it was made in). */
  function sessionId() {
    if (!session) session = 'e' + rid(20);
    return session;
  }
  /* The server board is used only when the server says it is on and the player is signed in with a nickname. */
  const online = () => G.Cloud?.endless145 === true && !!(G.Server && G.Server.on && G.Server.me && G.Server.me.player);

  // ---------- a summary that could not be sent (crash, closed tab, offline) ----------
  const PENDING_KEY = 'pt.endless.pending';
  const GRACE_MS = 10 * 60 * 1000;   // DRAFT, the server's submitGraceMs (server/endless-config.js)
  function keep(entry) { try { localStorage.setItem(PENDING_KEY, JSON.stringify(entry)); } catch (e) { /* Storage may be blocked. */ } }
  function kept() { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch (e) { return null; } }
  function drop(attemptId) { const k = kept(); if (k && (!attemptId || k.attemptId === attemptId)) try { localStorage.removeItem(PENDING_KEY); } catch (e) { /* ignored */ } }
  const summarySettled = res => res.ok || res.status === 400 || res.status === 200 &&
    ['conflict', 'ended', 'session', 'expired', 'no-attempt'].includes(res.body?.error);
  async function sendSummary(entry, keepalive = false) {
    const res = await api('/api/endless/end', { method: 'POST', body: Object.assign({ sessionId: entry.sessionId, attemptId: entry.attemptId }, entry.summary), keepalive });
    if (res.ok && (res.body.receipt?.dust || res.body.receipt?.t1)) {
      // A replay may follow a purchase. Read the current cloud revision; never apply the receipt as a local delta.
      // A closing page leaves its entry for the next load, including when the server already committed.
      if (keepalive || !await G.Cloud?.refresh?.().catch(() => false)) return res;
    }
    if (summarySettled(res) && res.body?.error !== 'ended') drop(entry.attemptId);
    return res;
  }
  /* Next page load: a kept summary younger than the grace period is sent once more. */
  async function resendKept(now = Date.now()) {
    if (pendingResend) return pendingResend;
    const k = kept();
    if (!k || !k.attemptId || !k.summary) return null;
    if (!(now - (k.lastBeatAt || k.at || 0) < GRACE_MS)) { drop(k.attemptId); return null; }
    // The very same summary: the server judges it by its arrival time alone (and an exact repeat gets the stored result).
    pendingResend = sendSummary(k).finally(() => { pendingResend = null; });
    return pendingResend;
  }
  return {
    api, online, sessionId, newOpenId: () => 'o' + rid(24), keep, kept, drop, sendSummary, resendKept, summarySettled,
    open: (openId, partner) => api('/api/endless/open', { method: 'POST', body: { sessionId: sessionId(), openId, partner } }),
    beat: (attemptId, b) => api('/api/endless/beat', { method: 'POST', body: { sessionId: sessionId(), attemptId, seq: b.seq, wave: b.wave, pausedTotalMs: b.pausedTotalMs } }),
    board: () => api('/api/endless/board')
  };
})();

G.Endless = (() => {
  const C = () => G.ENDLESS;
  let run = null;           // Present only during an Endless run.
  let watch = 0;            // Pause watcher (server clear time is net of pauses).

  const enabled = () => G.ENDLESS_FLAGS?.endless145 === true;
  /* Ordinary-curve time of a moment of wave n, `into` seconds after it started; never past the baseline cap. */
  function curveT(n, into) { return Math.min(C().baseCapS, (n - 1) * C().waveS + G.U.clamp(into, 0, C().waveS)); }
  /* Health factor of wave n (DRAFT +5% per wave, linear). */
  function hpMul(n) { return 1 + C().hpPerWave * Math.max(0, n - 1); }
  const bossWave = n => n > 0 && n % C().bossEvery === 0;
  /* The boss template of the k-th boss wave: the ordinary boss list in turn. */
  function bossOf(n) {
    const list = G.Enemies.BOSSES, k = Math.floor(n / C().bossEvery) - 1;
    return list && list.length ? list[((k % list.length) + list.length) % list.length] : null;
  }

  // ---------- server attempt ----------

  const hiddenNow = () => typeof document !== 'undefined' && document.hidden;
  function syncPause(r = run, at = Date.now(), source) {
    if (!r) return;
    const gamePaused = G.Game.state === 'paused';
    const hidden = hiddenNow();
    const paused = gamePaused || hidden;
    if (paused && r.pauseSince == null) {
      r.pauseSince = at;
      r.pendingHide = source === 'hidden' && !gamePaused;
    }
    if (r.pauseSince == null) return;
    if (!hidden || source === 'game' || source === 'beat') r.pendingHide = false;
    if (!r.pendingHide) r.wasPaused = true;
    if (!paused) {
      r.pausedMs += Math.max(0, at - r.pauseSince);
      r.pauseSince = null;
    }
  }
  /* Unpaused wall time since the attempt started on this page (the server opened it just before). */
  const activeMs = r => Math.max(0, Date.now() - r.startedAt - r.pausedMs - (r.pauseSince != null ? Date.now() - r.pauseSince : 0));
  /* The pause total: the game frozen (pause menu or hidden tab). The Continue prompt is play time (owner, 25.11). */
  function watchPause(r) {
    clearInterval(watch);
    watch = setInterval(r.tick = () => {
      if (run !== r) { clearInterval(watch); return; }
      const at = Date.now();
      syncPause(r, at);
      // Heartbeat every hbMs with the cumulative totals; a lost beat is harmless (the server folds them with MAX).
      if (r.info.attemptId && at - r.lastBeat >= r.hbMs) beat(r, at);
    }, 1000);
  }
  function pausedTotal(r, at, closing = false) {
    const countOpen = r.pauseSince != null && !(closing && r.pendingHide);
    return Math.max(r.wasPaused || countOpen ? 1 : 0, Math.round(r.pausedMs + (countOpen ? Math.max(0, at - r.pauseSince) : 0)));
  }
  function beat(r, at = Date.now()) {
    syncPause(r, at, 'beat');
    r.lastBeat = at;
    G.EndlessNet.beat(r.info.attemptId, { seq: ++r.seq, wave: r.cleared, pausedTotalMs: pausedTotal(r, at) })
      .then(res => { if (res.ok) r.lastBeatOk = Math.max(r.lastBeatOk, at); }, () => {});   // a late answer never moves it back
  }
  /* The one end summary: every cleared wave with its active time, kills and level, the pause total and the game time. */
  function summaryOf(r, outcome, time, closing = false) {
    const at = Date.now();
    syncPause(r, at);
    // pausedTotalMs > 0 leaves the attempt unranked (scoring v2.1): pausing is allowed, a ranked attempt has no pause.
    return { outcome, waves: r.waves.slice(), pausedTotalMs: pausedTotal(r, at, closing), time_s: Math.max(0, Math.floor(time || r.time || 0)) };
  }
  const entryOf = (r, summary) => ({ attemptId: r.info.attemptId, sessionId: G.EndlessNet.sessionId(), summary, at: Date.now(), lastBeatAt: r.lastBeatOk || r.startedAt });

  // ---------- run flow ----------

  /* @param info {ranked, attemptId|null, partner} from G.EndlessUI.start. */
  function begin(info, pl) {
    run = { info: info || { ranked: false, attemptId: null }, wave: 0, cleared: 0, clearTime: 0, phase: 'wave', waveT: 0, acc: 0,
      preloadT: 0, members: [], boss: null, time: 0, kills: 0, level: 1, waves: [], pauseSince: null, pausedMs: 0, wasPaused: false, pendingHide: false,
      startedAt: Date.now(), seq: 0, lastBeat: Date.now(), lastBeatOk: 0, hbMs: (info && info.hbMs) || 10000,
      mon: { dex: pl.starterDex || pl.dex, shiny: !!pl.shiny } };
    syncPause(run, run.startedAt);
    watchPause(run);
    watchHide(run);
    startWave(pl, 1);
  }

  function startWave(pl, n) {
    run.wave = n; run.phase = 'wave'; run.waveT = 0; run.acc = 0; run.members = []; run.boss = null;
    G.Spawner.say(G.L(bossWave(n) ? 'endless.bossWave' : 'endless.waveStart', n), 2.6);
    G.Sprites.preload(G.Enemies.upcomingDex(curveT(n, 0), C().waveS));
    if (bossWave(n)) spawnBoss(pl, n);
  }

  function ringPoint(pl) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, d = G.Camera.outerRadius() + G.U.rand(10, 70);
      const x = pl.x + Math.cos(a) * d, y = pl.y + Math.sin(a) * d * 0.9;
      if (G.World.isFree(x, y, 20)) return [x, y];
    }
    return [pl.x + 300, pl.y];
  }

  function spawnOne(pl) {
    const e = G.Spawner.spawnEnemy(pl, curveT(run.wave, run.waveT));
    if (!e) return null;
    const k = hpMul(run.wave);
    if (k !== 1) e.maxHp = e.hp = Math.max(1, Math.round(e.maxHp * k));
    e.endless = run.wave;
    run.members.push(e);
    return e;
  }

  function spawnBoss(pl, n) {
    const b = bossOf(n);
    if (!b) return null;
    const t = curveT(n, 0), [x, y] = ringPoint(pl), sc = G.Enemies.bossScale(t);
    const e = new G.Enemy(b, x, y, Object.assign({}, sc, { hp: sc.hp * (G.MapObj ? G.MapObj.hardK.hp : 1) }), true);
    // The ordinary boss health floor from the partner's damage, then the wave's health factor.
    const floor = (G.Judgment && G.Judgment.dps ? G.Judgment.dps() : 0) * G.BOSS_FLOOR.boss;
    if (floor > e.maxHp) { e.maxHp = e.hp = Math.round(floor); e.hpFloor = true; }
    e.maxHp = e.hp = Math.max(1, Math.round(e.maxHp * hpMul(n)));
    e.endless = n;
    G.EnemyMgr.add(e);
    run.members.push(e); run.boss = e;
    G.Spawner.say(G.L('endless.bossObjective', e.name), 3.2);
    G.Camera.kick(1.1);
    G.Audio.sfx('boss');
    return e;
  }

  function waveCleared(pl, time) {
    run.cleared = run.wave; run.clearTime = time; run.kills = pl.kills; run.level = pl.level;
    run.phase = 'break'; run.boss = null;
    G.Spawner.say(G.L('endless.cleared', run.cleared), 3);
    G.Audio.sfx('biome');
    G.FX.ring(pl.x, pl.y, 10, G.Camera.outerRadius(), '#8fd6ff', 0.7, 6);
    // The wave record of the summary (active time = unpaused wall time; the Continue prompt counts as play).
    if (run.info.attemptId) { run.waves.push({ n: run.cleared, activeMs: activeMs(run), kills: run.kills, level: run.level }); beat(run); }
    const r = run;
    G.EndlessUI?.showBreak(r.cleared, () => { if (run === r && r.phase === 'break' && G.Game.player) startWave(G.Game.player, r.cleared + 1); });
  }

  /* Called by the game loop instead of G.Spawner.update. Never ends the run itself (death or Quit do). */
  function update(dt, pl, time) {
    if (!run || !pl) return false;
    run.time = time;
    G.Spawner.tickBanner(dt);                       // G.Spawner.update, which owns the banner timer, does not run here.
    if (run.phase === 'break') return false;
    run.waveT += dt;
    if (run.waveT <= C().waveS) {
      const t = curveT(run.wave, run.waveT);
      run.preloadT -= dt;
      if (run.preloadT <= 0) { run.preloadT = 10; G.Sprites.preload(G.Enemies.upcomingDex(t, 60)); }
      // The ordinary spawn stream at curve time t (reduced during a boss fight, as in the ordinary run).
      run.acc += G.Spawner.rate(t) * (G.EnemyMgr.bossAlive() ? 0.25 : 1) * dt;
      let n = Math.floor(run.acc); run.acc -= n;
      while (n-- > 0 && G.EnemyMgr.count < G.Spawner.CAP) spawnOne(pl);
    }
    run.members = run.members.filter(e => !e.dead);
    if (run.waveT >= C().waveS && !run.members.length) waveCleared(pl, time);
    return false;
  }

  // ---------- drawing ----------

  /* Wave, time and enemies remaining under the partner panel; the boss objective on a boss wave. */
  function drawScreen(ctx, w, h) {
    if (!run) return;
    const F = (wt, s) => `${wt} ${s}px Pixelify,"Segoe UI",system-ui,sans-serif`;
    const left = Math.max(0, Math.ceil(C().waveS - run.waveT));
    const txt = run.phase === 'break' ? G.L('endless.hudBreak', run.cleared)
      : left > 0 ? G.L('endless.hud', run.wave, G.U.mmss(left), run.members.length) : G.L('endless.hudClear', run.wave, run.members.length);
    ctx.save();
    ctx.font = F(800, 13); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(6,16,34,.85)'; ctx.fillStyle = '#bfe6ff';
    ctx.strokeText(txt, 76, 56); ctx.fillText(txt, 76, 56);
    if (run.phase === 'wave' && run.boss && !run.boss.dead) {
      const obj = G.L('endless.bossObjective', run.boss.name);
      ctx.font = F(700, 12); ctx.fillStyle = '#ffd27a';
      ctx.strokeText(obj, 76, 73); ctx.fillText(obj, 76, 73);
    }
    ctx.restore();
  }

  // ---------- end of run ----------

  /* Reload or close during a server attempt: the summary of the waves cleared so far goes out with keepalive (outcome quit) and
     is also kept in localStorage, so the next page load can send it within the grace period if keepalive failed. */
  let onHide = null;
  function watchHide(r) {
    if (onHide) removeEventListener('pagehide', onHide);
    onHide = null;
    if (!r || !r.info.attemptId || typeof addEventListener !== 'function') return;
    onHide = event => {
      if (run !== r) return;
      if (event?.persisted === true) {
        r.pendingHide = false;
        r.wasPaused = true;
        return;
      }
      const entry = entryOf(r, summaryOf(r, 'quit', r.time, true));
      G.EndlessNet.keep(entry);
      G.EndlessNet.sendSummary(entry, true).catch(() => {});
    };
    addEventListener('pagehide', onHide);
  }

  /* Close the mode. Returns the attempt result and, for a server attempt, the end summary (kept in localStorage until sent). */
  function finish(pl, time, dead) {
    if (!run) return null;
    const r = run; run = null;
    clearInterval(watch);
    watchHide(null);
    G.EndlessUI?.hideBreak();
    const outcome = dead ? 'lost' : 'quit';
    const entry = r.info.attemptId ? entryOf(r, summaryOf(r, outcome, time)) : null;
    if (entry) G.EndlessNet.keep(entry);
    return { info: r.info, r, outcome, entry,
      result: { waves: r.cleared, clear_s: Math.floor(r.clearTime), time_s: Math.floor(time), kills: pl ? pl.kills : 0, level: pl ? pl.level : 1, mon: r.mon } };
  }

  /* Sends the summary once (a retry sends the very same one: an exact repeat answers the stored result). */
  async function submit(done) {
    const res = await G.EndlessNet.sendSummary(done.entry);
    if (res.ok) return { ok: true, body: res.body };
    return { ok: false, retry: !G.EndlessNet.summarySettled(res), body: res.body };
  }

  return {
    enabled, begin, update, drawScreen, finish, submit, syncPause: (source = 'game') => syncPause(run, Date.now(), source),
    /* Quit inside an Endless run asks first (spec: confirmed Quit ends the attempt). */
    confirmQuit: () => typeof confirm !== 'function' || confirm(G.L('endless.quitConfirm')),
    get active() { return !!run; }, get wave() { return run ? run.wave : 0; }, get cleared() { return run ? run.cleared : 0; },
    get phase() { return run ? run.phase : null; }, get run() { return run; },
    // Exposed for tests: pure helpers with no side effects.
    _test: { curveT, hpMul, bossWave, bossOf, tick: () => run && run.tick && run.tick() }
  };
})();

/* Next page load: a summary kept by a closed or crashed page is sent once the player can be signed in (scoring v2, owner Q2). */
if (typeof addEventListener === 'function') addEventListener('load', () => setTimeout(() => {
  if (G.Endless.enabled() && G.EndlessNet.kept()) G.EndlessNet.resendKept().catch(() => {});
}, 8000));
