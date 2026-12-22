/* Simulation time source for gameplay logic that previously read performance.now() directly.
   By default nowMs() returns performance.now(), so normal play keeps wall-clock behavior.
   install(fn) and reset() exist only for deterministic test harnesses: a harness that steps
   the simulation itself can make route lifetimes, visibility throttles and retries follow
   its own clock. Rendering pulses and blinks keep reading performance.now(). */
G.SimClock = (() => {
  let source = null;

  /* Current time in milliseconds. */
  function nowMs() { return source ? source() : performance.now(); }

  /* Test hook: replace the time source with fn, which returns milliseconds. */
  function install(fn) {
    if (typeof fn !== 'function') throw new TypeError('SimClock.install expects a function');
    source = fn;
  }

  /* Test hook: restore performance.now(). */
  function reset() { source = null; }

  return { nowMs, install, reset, get installed() { return !!source; } };
})();
