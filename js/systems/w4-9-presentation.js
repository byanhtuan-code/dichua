/* Device presentation helpers. No account, combat or transport state is changed. */
G.W49Presentation = (() => {
  let next = 0, previous = -1, limit = 0;
  function allowFrame(ts, cap) {
    cap = cap === 30 || cap === 60 ? cap : 0;
    if (!cap) { next = 0; previous = ts; limit = 0; return true; }
    const step = 1000 / cap;
    if (cap !== limit || ts < previous || ts - previous > 1000) next = ts;
    previous = ts; limit = cap;
    if (ts + 0.01 < next) return false;
    next = Math.max(next + step, ts);
    return true;
  }
  return { allowFrame };
})();
