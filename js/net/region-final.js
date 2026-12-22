/* T040: the server run of an ordinary solo region run with a regional finale, its live boss-phase marks and the permanent,
   cosmetic regional win mark (server/region-final.js, migration 0055). Owner: the mark is cosmetic and never feeds clan-win
   evidence, so this module uses only /api/region-final and never the run-clear proof (/api/run-clear, T027's receipts and
   streaks): a finale win adds no solo receipt, streak step or clan statistic.
   Dormant unless both flags are on: the finale (G.BOSS_FINAL.on) and the server mark (/api/config regionFinalMark), and the
   player is signed in. Otherwise no request is sent. The server owns the run id, the clock, the boss-phase start, the phase
   times, the clear and the mark; this module only reports the moments as they happen.
   A victory whose answer was lost stays in a local outbox, one entry per region, and shows as unconfirmed with a retry; a mark
   is shown only after the server confirmed it. No save, reward or currency depends on any answer here. */
G.RegionFinalNet = (() => {
  const KEY = 'pt.region-final.outbox/3';
  const rand = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(x => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[x & 63]).join(''); };
  const sessionId = rand(24);   // one per page load: the server refuses another session for this run
  const API = '/api/region-final/';
  const clock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  let run = null, watch = 0, marks = null, last = null;
  const sending = new Map();     // region -> in-flight send
  const on = () => G.BOSS_FINAL?.on === true && G.Cloud?.regionFinalMark === true && G.Cloud?.signedIn === true;
  const listeners = new Set();
  const emit = () => { for (const fn of [...listeners]) try { fn(); } catch (_) { /* a view cannot stop the proof */ } };

  /* The outbox: { region: defeat body }, so a second regional win never overwrites the first one's pending retry. */
  function readOutbox() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
      return Object.fromEntries(Object.entries(v).filter(([region, b]) => b && typeof b === 'object' && b.region === region && typeof b.runId === 'string' &&
        Number.isSafeInteger(b.koAfterP3Ms) && Number.isSafeInteger(b.p3RttMs)));
    } catch (_) { return {}; }
  }
  function writeOutbox(map) { try { if (Object.keys(map).length) localStorage.setItem(KEY, JSON.stringify(map)); else localStorage.removeItem(KEY); } catch (_) { /* memory copy remains */ } }
  const putOutbox = body => writeOutbox({ ...readOutbox(), [body.region]: body });
  const dropOutbox = (region, runId) => { const m = readOutbox(); if (m[region] && m[region].runId === runId) { delete m[region]; writeOutbox(m); } };

  async function post(op, body) {
    const r = await G.Cloud.api(API + op, { method: 'POST', body: JSON.stringify(body) });
    return r.status === 200 ? r.body : { ok: false, error: r.status ? 'http-' + r.status : 'offline', retry: r.status === 0 || r.status >= 500 };
  }
  /* Steps of one run go out in order on its own chain; a step before the open answered waits for it. */
  function step(r, op, body = {}) {
    if (!r || r.closed) return Promise.resolve(null);
    r.chain = r.chain.then(() => r.runId ? post(op, { sessionId, runId: r.runId, ...body }) : null).catch(() => null);
    return r.chain;
  }
  function stopWatch() { if (watch) clearInterval(watch); watch = 0; }
  /* Pause and resume follow the game state; a missed pause only makes the server time longer, never shorter. */
  function tick() {
    const r = run; if (!r || r.closed) { stopWatch(); return; }
    if (G.Game.runEpoch !== r.epoch) { close(r); return; }
    if (r.won) return;
    const paused = G.Game.state === 'paused';
    if (paused !== r.paused) { r.paused = paused; void step(r, paused ? 'pause' : 'resume'); }
  }
  function close(r) { r.closed = true; if (run === r) run = null; stopWatch(); }

  /* Native run start. ctx: { epoch, ordinary, region }. */
  function start(ctx) {
    // A forgotten run is ended as quit first; the new open waits for that.
    let prior = Promise.resolve();
    if (run && !run.closed) { const old = run; if (!old.won) prior = step(old, 'end', { outcome: 'quit' }); close(old); }
    run = null; last = null;   // the result line of a new run never shows an older victory
    if (!ctx || !ctx.ordinary || !on() || !G.BOSS_FINAL.regions?.includes(ctx.region) || !G.BOSS_FINAL.bosses?.[ctx.region]) return;
    const r = { epoch: ctx.epoch, region: ctx.region, runId: null, paused: false, boss: false, phases: new Set(), won: false, closed: false, chain: null };
    r.chain = prior.then(() => post('open', { sessionId, openId: rand(22), region: ctx.region }))
      .then(a => { if (a && a.ok && typeof a.runId === 'string') r.runId = a.runId; else r.closed = true; }).catch(() => { r.closed = true; });
    run = r;
    stopWatch(); watch = setInterval(tick, 500);
  }
  const live = r => r && !r.closed && !r.won && G.Game.runEpoch === r.epoch;
  /* The regional finale began (js/systems/boss-final.js enter). */
  function boss() {
    const r = run;
    if (!live(r) || r.boss) return;
    r.boss = true; void step(r, 'boss');
  }
  /* The boss crossed its phase 2 or 3 threshold, live: the server stamps the moment on its own clock. */
  function phase(n) {
    const r = run;
    if (!live(r) || !r.boss || (n !== 2 && n !== 3) || r.phases.has(n)) return;
    r.phases.add(n);
    // The server stamps phase 3 when the report arrives, somewhere between this crossing and its answer. Both moments are kept
    // on the local monotonic clock: the KO offset is measured from the crossing and the round trip bounds the stamp's place.
    if (n === 3) r.p3Cross = clock();
    void step(r, 'phase', { phase: n }).then(a => { if (n === 3 && a && a.ok) r.p3Ack = clock(); });
  }
  /* The finale was won. s: the encounter snapshot (region, dex). */
  function victory(s) {
    const r = run;
    if (!live(r) || !r.boss || !s || s.region !== r.region) return;
    r.won = true;
    const time_s = Math.max(0, Math.floor(G.Game.st.time));
    const koLocal = clock();   // the KO on the local monotonic clock
    last = { region: r.region, state: 'pending' }; emit();
    r.chain = r.chain.then(() => {
      if (!r.runId) { last = { region: r.region, state: 'error', error: 'no-run' }; emit(); return; }
      // The phase 3 answer is earlier on this chain, so its round trip is known here. The server reads the KO as the interval
      // [stamp + offset - rtt, stamp + offset] (server/region-final.js koIntervalOf).
      const cross = r.p3Cross ?? koLocal;
      const koAfterP3Ms = Math.max(0, Math.round(koLocal - cross));
      const p3RttMs = Math.max(0, Math.round((r.p3Ack ?? cross) - cross));
      const body = { sessionId, runId: r.runId, region: r.region, dex: s.dex, time_s, koAfterP3Ms, p3RttMs };
      putOutbox(body);
      return send(body);
    }).catch(() => null);
  }
  /* The defeat clears the run, records it and grants the mark in one idempotent server batch, so a retry resends the same body. */
  function send(body) {
    if (sending.has(body.region)) return sending.get(body.region);
    last = { region: body.region, state: 'pending' }; emit();
    const p = (async () => {
      const d = await post('defeat', body);
      if (d && d.ok) {
        dropOutbox(body.region, body.runId);
        if (d.mark) { marks = marks || new Map(); marks.set(d.mark.region, d.mark.at); }
        last = { region: body.region, state: d.mark ? 'ok' : 'error' };
      } else {
        // A refusal the server will repeat (forged, unfinished, another account) leaves no outbox entry, so no retry is offered.
        if (d && !d.retry) dropOutbox(body.region, body.runId);
        last = { region: body.region, state: d && d.retry ? 'pending' : 'error', error: d && d.error };
      }
      emit();
      return last;
    })().finally(() => { sending.delete(body.region); });
    sending.set(body.region, p);
    return p;
  }
  /* Resends every pending region; answers the last result, or null when nothing was pending. */
  async function retry() {
    if (!on()) return null;
    const pending = Object.values(readOutbox());
    let out = null;
    for (const body of pending) out = await send(body);
    return out;
  }
  /* Native run end. A run that won its finale needs no end: the server cleared it with the defeat. */
  function end(epoch, dead, won) {
    const r = run;
    if (!r || r.epoch !== epoch || r.closed) return;
    if (!won && !r.won) void step(r, 'end', { outcome: dead ? 'lost' : 'quit' });
    close(r);
  }
  /* Server marks for the regional board: Map region -> time, or null when unknown/off. */
  async function loadMarks() {
    if (!on()) { marks = null; return null; }
    const r = await G.Cloud.api(API + 'marks');
    if (r.status === 200 && r.body?.ok && Array.isArray(r.body.marks)) {
      marks = new Map(r.body.marks.filter(m => m && typeof m.region === 'string').map(m => [m.region, Number(m.at) || 0]));
    }
    if (Object.keys(readOutbox()).length) void retry();
    emit();
    return marks;
  }
  /* The board state of one region: 'ok' (server mark), 'pending' (its victory waits in the outbox), or null. */
  function markOf(region) {
    if (!on()) return null;
    if (marks?.has(region)) return 'ok';
    return Object.hasOwn(readOutbox(), region) ? 'pending' : null;
  }
  return { start, boss, phase, victory, end, retry, loadMarks, markOf,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /* A retry has something to send only while the outbox holds a victory. */
    get canRetry() { return on() && Object.keys(readOutbox()).length > 0; },
    get last() { return last; }, get active() { return !!run && !run.closed; }, get runId() { return run?.runId || null; } };
})();
