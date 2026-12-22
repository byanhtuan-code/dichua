/* Server clock for the limited Mega window. The endpoint's answer is the only source of truth: the client counts
 * elapsed time monotonically for the display, refreshes while a view holds the clock, and treats an answer older than
 * MAX_AGE_MS as offline, so a wrong device clock can neither open the banner early nor keep it open after the end.
 * Views subscribe with onChange and redraw after every answer, including a failed one: the panel must never stay on
 * the "no answer yet" state while the window is live.
 *
 * This is the only refresher of /api/limited/state. Views (the menu line, the Limited panel) take a named hold while
 * they are on screen; one timer serves all holds. The timer asks every REFRESH_MS while the page is visible, and
 * earlier, once, just after the known start or end of the window, so the gate opens and closes on time without
 * polling. A hidden page asks nothing; when it becomes visible again it asks at once if the last answer is older than
 * REFRESH_MS. A failed answer is retried after RETRY_MS, doubling up to REFRESH_MS. A paid pull still asks the endpoint
 * itself (refresh) right before it rolls, and the server checks the window again for a server-paid purchase. */
G.LimitedWindow = (() => {
  const REFRESH_MS = 300000, MAX_AGE_MS = REFRESH_MS + 60000, RETRY_MS = 30000, EDGE_MS = 1000, REDRAW_MS = 60000;
  let clock = null, receivedAt = 0, receivedWall = 0, timer = null, redraw = null, failures = 0;
  const listeners = new Set(), holds = new Set();
  const offline = () => ({ id: '', enabled: false, start: 0, end: 0, now: 0, phase: 'offline' });
  const hidden = () => typeof document !== 'undefined' && !!document && document.hidden === true;
  function publish() {
    for (const fn of [...listeners]) {
      try { fn(); } catch (e) { /* A view must never break the clock. */ }
    }
  }
  function accept(state) {
    if (!state || !Number.isSafeInteger(state.now) || !Number.isSafeInteger(state.start) ||
      !Number.isSafeInteger(state.end) || typeof state.id !== 'string' || typeof state.phase !== 'string') {
      clock = null; return false;
    }
    clock = Object.freeze({ id: state.id, enabled: state.enabled === true, start: state.start, end: state.end, now: state.now,
      rules: typeof state.rules === 'string' ? state.rules : '' });
    receivedAt = performance.now();
    receivedWall = Date.now();
    return true;
  }
  const elapsed = () => Math.max(0, performance.now() - receivedAt);
  /* Age of the last answer. A monotonic clock may stand still while a phone sleeps, so the wall clock also counts:
   * whichever says older wins, which can only close the banner earlier, never keep it open. */
  function age() {
    if (!clock) return Infinity;
    const wall = Date.now() - receivedWall;
    return Math.max(elapsed(), wall > 0 ? wall : 0);
  }
  /* The rules this page plays by, as the endpoint fingerprints its own copy. An answer without the field (an older
   * deployment) is not a mismatch: only a declared and different fingerprint closes the banner. */
  const declaredRules = () => (clock && clock.rules) || '';
  function rulesMatch() {
    const declared = declaredRules();
    if (!declared || !G.LimitedMerge || !G.LIMITED_MEGA) return true;
    return declared === G.LimitedMerge.rulesFingerprint(G.LIMITED_MEGA);
  }
  function state() {
    if (!clock) return offline();
    if (age() > MAX_AGE_MS) return { ...offline(), id: clock.id, start: clock.start, end: clock.end };
    const now = clock.now + elapsed();
    // The end instant is already closed: a window that ended exactly now cannot be pulled on. A live window whose
    // rules differ from this page's is not playable either (F-4).
    const phase = !clock.enabled ? 'disabled' : now < clock.start ? 'before' : now >= clock.end ? 'after'
      : rulesMatch() ? 'live' : 'mismatch';
    return { id: clock.id, enabled: clock.enabled, start: clock.start, end: clock.end, now, rules: declaredRules(), phase };
  }
  const live = () => state().phase === 'live';
  const running = () => holds.size > 0 && !hidden();
  /* The next ask: the regular interval, or just after the next window edge if that comes first. */
  function nextDelay() {
    if (!clock) return Math.min(REFRESH_MS, RETRY_MS * 2 ** Math.max(0, failures - 1));
    let delay = REFRESH_MS;
    if (clock.enabled) {
      const now = clock.now + elapsed();
      const edge = now < clock.start ? clock.start : now < clock.end ? clock.end : 0;
      if (edge) delay = Math.min(delay, edge - now + EDGE_MS);
    }
    return Math.max(EDGE_MS, delay);
  }
  function unschedule() {
    if (timer) { clearTimeout(timer.id); timer = null; }
    if (redraw) { clearInterval(redraw); redraw = null; }
  }
  function schedule() {
    unschedule();
    if (!running() || typeof setTimeout !== 'function') return;
    // A timer acts only while it is the current one, so a stale or synchronously fired callback is a no-op.
    const token = {};
    token.id = setTimeout(() => { if (timer !== token) return; timer = null; if (running()) refresh(); }, nextDelay());
    timer = token;
    // Local redraw only (no request): countdowns move on between answers.
    if (typeof setInterval === 'function') redraw = setInterval(publish, REDRAW_MS);
  }
  async function refresh() {
    try {
      const response = await fetch('/api/limited/state', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('limited-window');
      const ok = accept(await response.json());
      failures = ok ? 0 : failures + 1;
      return ok;
    } catch (error) { clock = null; failures++; return false; } finally { publish(); schedule(); }
  }
  /* Ask now only when the last answer is missing or older than the interval; otherwise just keep the timer. */
  function wake() {
    if (!running()) { unschedule(); return; }
    if (age() >= REFRESH_MS) refresh();
    else { publish(); schedule(); }
  }
  /* Redraw after every answer; returns the unsubscribe. */
  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function hold(name) {
    const first = holds.size === 0;
    holds.add(String(name));
    if (first) wake();
  }
  function release(name) {
    holds.delete(String(name));
    if (!holds.size) unschedule();
  }
  const start = () => hold('panel');
  const stop = () => release('panel');
  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => { if (hidden()) unschedule(); else wake(); });
  }
  return { MAX_AGE_MS, REFRESH_MS, RETRY_MS, EDGE_MS, accept, state, live, rulesMatch, refresh, onChange, hold, release,
    start, stop, age, holds: () => [...holds] };
})();
