// PKG-B3: hold-to-open ring and prompt for the nearest chest (presentation only).
// Mirrors the EXISTING hold (the server/native hold duration is read from the geometry: requiredHoldMs, 3 s or 7 s with a key); it does not change
// the hold, the open, any timing or any server call. Progress is derived from the sim clock (G.Game.st.time), so it stands still while the
// level-up cards pause the run. Art: art/b3/hold-ring-00..12 (13 frames); text from the dictionary.
const ART = 'art/b3/hold-ring-';
export function ringFrame(k) { return String(Math.max(0, Math.min(12, Math.round(k * 12)))).padStart(2, '0'); }
export function createChestRing({G, document, window, api}) {
  const L = (k, ...a) => G.L(k, ...a);
  let disposed = false, timer = 0, root = null, img = null, pct = null, curId = null, t0 = 0, lastFrame = '';
  let flagged = false;
  const flag = on => { if (on === flagged) return; flagged = on; window.__xb3Ring = Math.max(0, (window.__xb3Ring || 0) + (on ? 1 : -1)); if (!window.__xb3Ring) delete window.__xb3Ring; };
  const el = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; return n; };
  const canvas = () => document.querySelector('#extraction-full-runtime canvas.extraction-live-canvas');
  function build() {
    root = el('div', 'xb3-ring'); img = el('img', 'xb3-ring-img'); img.alt = ''; img.width = 32; img.height = 32; pct = el('span', 'xb3-ring-pct');
    root.append(img, pct); root.style.display = 'none';
    (document.getElementById('extraction-full-runtime') || document.body).append(root);
  }
  function hide(reset = true) { if (root) root.style.display = 'none'; flag(false); if (reset) curId = null; }
  function tick() {
    if (disposed) return;
    if (!root) build();
    // During a level-up the run is paused: keep the ring and its progress exactly as they are (the base hold keeps its state too).
    if (G.Game?.state === 'levelup') return;
    const cv = canvas(), cr = cv?.getBoundingClientRect(); let geo = null;
    try { geo = api.readGeometry(); } catch { /* unavailable for a frame */ }
    const box = geo?.chest, C = G.Camera, P = G.Game?.player;
    if (!geo) { hide(false); return; } // a transient geometry read failure must not restart the progress
    if (G.Game?.state === 'ui') { hide(false); return; } // paused/suspended: hide only, keep the progress
    if (!cr || !cr.width || !box || !C || !P) { hide(); return; }
    const inReach = Math.hypot(P.x - box.x, P.y - box.y) <= box.radius;
    const sx = cr.left + cr.width / 2 + (box.x - C.x) * C.scale, sy = cr.top + cr.height / 2 + (box.y - C.y) * C.scale;
    if (!inReach) { hide(); return; }
    const req = box.requiredHoldMs || 3000, now = (G.Game.st?.time ?? 0) * 1000;
    if (curId !== box.boxId) { curId = box.boxId; t0 = now; }
    const k = Math.min(1, Math.max(0, (now - t0) / req));
    const f = ringFrame(k); if (f !== lastFrame) { img.src = ART + f + '.png'; lastFrame = f; }
    root.style.display = 'flex'; flag(true); root.style.left = sx + 'px'; root.style.top = Math.max(sy - 44 * C.scale, innerHeight <= 520 ? 243 : 0) + 'px'; // v16: short viewports keep the ring below the top HUD plates (the Evacuation plate ends near y 183 at 844x390; ring box 44 px centred => top >= 222, also clears the flight strip that ends near y 220)
    pct.textContent = L('extractionHold.percent', Math.floor(k * 100));
    // No separate prompt pill: the base HUD already shows the 'Hold to open' plate at the bottom; a second pill collided with it in the 1x shots.
  }
  timer = setInterval(tick, 50); tick();
  function dispose() { if (disposed) return; disposed = true; clearInterval(timer); root?.remove(); root = null; flag(false); }
  return Object.freeze({dispose, tick});
}
