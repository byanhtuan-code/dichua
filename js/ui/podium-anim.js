/* 1.15: leaderboard podium models move. online-ui.js paints each top-3 partner as the first Idle frame and marks the canvas
   data-ready; this module then plays the native Idle frames of the sheet's front-facing row and adds a light hop, staggered
   per step. Nearest-neighbour drawing, no new assets. One requestAnimationFrame loop serves every podium; it stops when no
   podium is on screen or the tab is hidden, and never starts with "Reduce effects" (calm) or prefers-reduced-motion, which
   keep the static frame. */
G.PodiumAnim = (() => {
  const HOP_EVERY = 2.6, HOP_TIME = 0.36;          // Seconds between hops and length of one hop.
  const items = new Map();                          // canvas -> { m, sheet, bounds, total, phase }
  let raf = 0, t0 = 0, readFailed = false;

  const reduced = () => {
    try { if (G.Settings && G.Settings.get('calm')) return true; } catch (e) { /* Settings not ready. */ }
    return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  };

  /* Union of the opaque pixels of every frame in the front-facing row, so the model neither jitters nor gets clipped. */
  function prepare(cv, index) {
    const dex = Number(cv.dataset.partner), m = G.Sprites.animMeta(dex, 'Idle', false);
    if (!m || !(m.n > 1)) return null;
    const scope = G.Sprites.createScope();
    const sheet = scope.sheet(dex, 'Idle', false);
    if (!sheet || !sheet.ready) { scope.close(); return null; }
    try {
    const strip = document.createElement('canvas'); strip.width = m.w * m.n; strip.height = m.h;
    const ctx = strip.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(sheet.img, 0, 0, m.w * m.n, m.h, 0, 0, m.w * m.n, m.h);
    // Privacy browsers may refuse canvas reads: then every frame is drawn whole.
    let px = null;
    try { px = ctx.getImageData(0, 0, strip.width, m.h).data; }
    catch (error) { if (!readFailed) { readFailed = true; console.error('[PodiumAnim] frame bounds without canvas read:', error); } }
    let left = 0, top = 0, right = m.w - 1, bottom = m.h - 1;
    if (px) {
      left = m.w; top = m.h; right = -1; bottom = -1;
      for (let y = 0; y < m.h; y++) for (let x = 0; x < strip.width; x++) if (px[(y * strip.width + x) * 4 + 3]) {
        const fx = x % m.w;
        if (fx < left) left = fx; if (fx > right) right = fx; if (y < top) top = y; if (y > bottom) bottom = y;
      }
    }
    if (right < left) { scope.close(); return null; }
    const d = Array.isArray(m.d) && m.d.length === m.n ? m.d : Array(m.n).fill(8);
    return { m, sheet, scope, d, total: d.reduce((a, b) => a + b, 0), bounds: { left, top, width: right - left + 1, height: bottom - top + 1 }, phase: index * 0.85 };
    } catch (error) { scope.close(); throw error; }
  }

  function frameAt(it, ticks) {
    let t = ticks % it.total;
    for (let i = 0; i < it.d.length; i++) { if (t < it.d[i]) return i; t -= it.d[i]; }
    return 0;
  }

  function draw(cv, it, sec, still = false) {
    const width = Math.floor(cv.parentElement.clientWidth), height = Math.floor(cv.parentElement.clientHeight);
    if (!width || !height) return;
    if (cv.width !== width) cv.width = width;
    if (cv.height !== height) cv.height = height;
    const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false;
    const b = it.bounds, fit = Math.min(2, width / b.width, height / b.height), scale = fit >= 1 ? Math.floor(fit) : fit;
    const w = Math.round(b.width * scale), h = Math.round(b.height * scale);
    // Hop: a short sine arc every HOP_EVERY seconds; between hops the feet rest on the step.
    const p = ((sec + it.phase) % HOP_EVERY) / HOP_TIME;
    const lift = still || p >= 1 ? 0 : Math.round(Math.sin(Math.PI * p) * Math.max(2, Math.round(3 * scale)));
    const f = still ? 0 : frameAt(it, sec * 60);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(it.sheet.img, f * it.m.w + b.left, b.top, b.width, b.height, Math.floor((width - w) / 2), height - h - lift, w, h);
    cv.dataset.frame = f; cv.dataset.lift = lift;
  }

  function tick(now) {
    raf = 0;
    if (document.hidden || reduced()) return;
    const sec = (now - t0) / 1000;
    for (const [cv, it] of items) {
      // A closed board keeps its canvases in a hidden window: drop them; a reopened board paints new ones.
      if (!cv.isConnected || !cv.getClientRects().length || cv.dataset.podiumClosed === 'true') { remove(cv); continue; }
      draw(cv, it, sec);
    }
    if (items.size) raf = requestAnimationFrame(tick);
  }
  function start() { if (!raf && items.size && !document.hidden && !reduced()) { if (!t0) t0 = performance.now(); raf = requestAnimationFrame(tick); } }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

  function remove(cv) {
    const item = items.get(cv);
    if (item) { items.delete(cv); item.scope.close(); }
  }

  // Drop only this board generation, including when no future animation frame runs.
  function drop(root) {
    if (!root) return;
    for (const cv of [...items.keys()]) if (cv === root || root.contains(cv)) remove(cv);
    const canvases = root.matches?.('.on-podium-sprite') ? [root] : root.querySelectorAll('.on-podium-sprite');
    for (const cv of canvases) { cv.dataset.ready = 'false'; cv.dataset.podiumClosed = 'true'; }
    if (!items.size) stop();
  }

  /* Pick up podium canvases that online-ui.js has just painted. */
  function scan() {
    for (const cv of [...items.keys()]) if (!cv.isConnected || !cv.getClientRects().length || cv.dataset.podiumClosed === 'true') remove(cv);
    document.querySelectorAll('.on-podium-sprite[data-ready="true"]').forEach((cv, i) => {
      if (items.has(cv)) return;
      if (!cv.isConnected || !cv.getClientRects().length || cv.dataset.podiumClosed === 'true') return;
      const it = prepare(cv, i);
      if (it) items.set(cv, it);
    });
    if (items.size) start(); else stop();
  }

  function init() {
    new MutationObserver(scan).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-ready'] });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });
    // Switching "Reduce effects" on stops the loop and settles every model on its first frame, feet on the step.
    if (G.Settings && G.Settings.on) G.Settings.on(k => {
      if (k !== 'calm') return;
      if (reduced()) { stop(); for (const [cv, it] of items) if (cv.isConnected) draw(cv, it, 0, true); } else start();
    });
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', init); else init();

  return { scan, drop, get running() { return !!raf; }, get count() { return items.size; } };
})();
