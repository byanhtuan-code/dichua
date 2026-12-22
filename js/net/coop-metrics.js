/* Optional anonymous connection histograms. Nothing is queued across runs or tabs. */
G.CoopMetrics = (() => {
  const edges = [50, 100, 200, 350, 500, 1000], MAX = 65535;
  let run = null, listening = false;
  const enabled = () => G.COOP_CONFIG?.metrics === true && G.Settings?.get('coopMetrics') === true;
  const bucket = value => { const i = edges.findIndex(edge => value <= edge); return i < 0 ? 6 : i; };
  function median(hist) {
    const total = hist.reduce((a, b) => a + b, 0);
    let sum = 0;
    for (let i = 0; i < hist.length; i++) { sum += hist[i]; if (sum >= Math.ceil(total / 2)) return i; }
    return null;
  }
  function begin() {
    if (!enabled()) { run = null; return; }
    if (!listening) {
      G.Settings.on((key, value) => { if (key === 'coopMetrics' && value !== true) run = null; });
      document.addEventListener('visibilitychange', pause);
      listening = true;
    }
    run = { since: performance.now(), bins: [false, true].map(turn => ({ turn, state: Array(7).fill(0), rtt: Array(7).fill(0), count: 0, ms: 0 })), last: null };
  }
  function pause() { if (run) run.last = null; }
  function observe(turn, rtt, now, playing, rttAt = now) {
    if (!enabled()) { run = null; return; }
    if (!run) return; // Opting in mid-run starts with the next run.
    if (!playing || rttAt < run.since || typeof turn !== 'boolean' || !Number.isFinite(rtt) || rtt <= 0 || !Number.isFinite(now)) { pause(); return; }
    const b = run.bins[Number(turn)], last = run.last;
    run.last = { turn, now };
    if (!last || last.turn !== turn) return;
    const gap = now - last.now;
    if (gap <= 0 || b.count >= MAX) return;
    b.state[bucket(gap)]++; b.count++; b.ms += gap;
    if (b.lastRTT !== rttAt) { b.rtt[bucket(rtt)]++; b.lastRTT = rttAt; }
  }
  function end() {
    const current = run; run = null;
    if (!current || !enabled()) return;
    const bins = current.bins.filter(b => b.count >= 20 && b.ms >= 30000)
      .map(b => ({ turn: b.turn, state: median(b.state), rtt: median(b.rtt), n: 1 }));
    if (!bins.length) return;
    const body = JSON.stringify({ v: 1, bins });
    if (body.length > 512) return;
    try {
      Promise.resolve(fetch('/api/coop-metrics', { method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
        cache: 'no-store', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })).catch(() => {});
    } catch (e) { /* Diagnostic failure never affects leaving. */ }
  }
  async function sample(pc) {
    if (!enabled() || !run) return null;
    try {
      const current = run, stats = await pc.getStats(), selected = [];
      if (run !== current || !enabled()) return null;
      stats.forEach(s => { if (s.type === 'transport' && s.selectedCandidatePairId) selected.push(stats.get(s.selectedCandidatePairId)); });
      if (!selected.length) stats.forEach(s => { if (s.type === 'candidate-pair' && s.selected === true) selected.push(s); });
      const pair = selected.find(s => s?.state === 'succeeded' && s.type === 'candidate-pair');
      if (!pair || !Number.isFinite(pair.currentRoundTripTime) || pair.currentRoundTripTime <= 0) return null;
      const local = stats.get(pair.localCandidateId), remote = stats.get(pair.remoteCandidateId);
      if (!local?.candidateType || !remote?.candidateType) return null;
      return { turn: local.candidateType === 'relay' || remote.candidateType === 'relay', rtt: pair.currentRoundTripTime * 1000, at: performance.now() };
    } catch (e) { return null; }
  }
  return { begin, observe, pause, end, sample, get collecting() { return !!run && enabled(); } };
})();
