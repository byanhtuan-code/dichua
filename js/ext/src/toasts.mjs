// PKG-B8: run-start banner and pre-evacuation announcement (presentation only).
// Reads the authenticated run view (windows, backpackMax), the calibrated server clock and the native geometry (evac zone, player). Writes nothing, calls no server action.
// Observed in the reference capture: a "Loot and get out alive!" start banner with a sub-pill (first evacuation time, backpack) and a green "Evacuation in 25 s" banner
// with a bearing/distance sub-line before a flight lands. NOT built: the "Evacuation open" banner, hold text and anything after a successful evacuation (never observed),
// Red Night (no such rule in our run) and the reference backpack tier numeral (meaning unknown; we show our slot count).
import {readRunPhase} from './run-phase.mjs';
export const ANNOUNCE_MS = 25000, SHOW_MS = 4200;
const DIRS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];
// Pure helpers (exported for the checks). Screen y grows downwards: atan2(dy, dx) with dy>0 = south.
export function dirKey(dx, dy) { const a = Math.atan2(dy, dx); return DIRS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8]; }
export function clockText(ms) { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
export function nextAnnounce(windows, now, done) {
  for (let i = 0; i < windows.length; i++) { const w = windows[i]; if (done.has(i)) continue; const left = w.startMs - now; if (left > 0 && left <= ANNOUNCE_MS) return {index: i, left}; }
  return null;
}
export function createToasts({G, document, window, api}) {
  const L = (k, ...a) => G.L(k, ...a);
  let disposed = false, timer = 0, hideTimer = 0, node = null, nodeKey = null, startShown = false; const done = new Set();
  // Screens raised above the run frame while they are open (css/extraction-prerun.css). A banner inside the frame would be painted
  // under them, so nothing is delivered or consumed meanwhile; a banner on screen when one opens is taken back and offered again.
  const RAISED = ['scr-rift-intro', 'scr-bond'];
  const covered = () => RAISED.some(id => { const s = document.getElementById(id); return !!s && !s.classList.contains('hidden'); });
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const view = () => { try { return api.transport.run(); } catch { return null; } };
  const serverNow = () => { try { const n = api.transport.clock.read(); return Number.isFinite(n) ? n : null; } catch { return null; } };
  const canvas = () => document.querySelector('#extraction-full-runtime canvas.extraction-live-canvas');
  function show(kind, title, sub, key) {
    node?.remove(); clearTimeout(hideTimer); nodeKey = key;
    node = el('div', 'xb8-toast ' + kind); node.setAttribute('role', 'status'); node.append(el('div', 'xb8-title', title), el('div', 'xb8-sub', sub));
    (document.getElementById('extraction-full-runtime') || document.body).append(node);
    hideTimer = setTimeout(() => { node?.remove(); node = null; nodeKey = null; }, SHOW_MS);
  }
  function tick() {
    if (disposed) return;
    const v = view(), now = serverNow(), cv = canvas();
    if (!v || now == null || !Array.isArray(v.windows) || !v.windows.length || !cv) return;
    if (G.Game?.state === 'ui') return;
    if (covered()) { if (node) takeBack(); return; }
    if (node) return; // one banner at a time
    const phase = readRunPhase(v, now);
    if (!startShown) {
      // A start banner taken back under a rift screen gives way to a warning that became due meanwhile.
      startShown = true; const first = v.windows[0];
      if (!(phase?.warning && !done.has('swarm-' + phase.warning)) && !nextAnnounce(v.windows, now, done)) {
        show('start', L('extractionToast.start'), L('extractionToast.startSub', clockText(first.startMs - (v.startedAt ?? now)), v.backpackMax ?? 0), 'start');
        return;
      }
    }
    if (phase?.warning && !done.has('swarm-' + phase.warning)) {
      done.add('swarm-' + phase.warning);
      if (phase.warning === 30) done.add('swarm-60'); // Never replay a stale 60 s warning after a delayed refresh.
      show('swarm', L('extractionToast.swarm', phase.warning), '', 'swarm-' + phase.warning);
      return;
    }
    const next = nextAnnounce(v.windows, now, done); if (!next) return;
    let geo = null; try { geo = api.readGeometry(); } catch { /* geometry unavailable this frame */ }
    const z = geo?.evac, P = G.Game?.player; if (!z || !P) return;
    done.add(next.index);
    const dx = z.x - P.x, dy = z.y - P.y, m = Math.round(Math.hypot(dx, dy) * (geo.metersPerPixel || 0.03125));
    show('soon', L('extractionToast.soon', Math.max(1, Math.round(next.left / 1000))), m < 3 ? L('extractionToast.soonHere') : L('extractionToast.soonSub', L('extractionToast.dir.' + dirKey(dx, dy)), m), next.index);
  }
  function takeBack() { clearTimeout(hideTimer); node.remove(); node = null; if (nodeKey === 'start') startShown = false; else done.delete(nodeKey); nodeKey = null; }
  timer = setInterval(tick, 250); tick();
  function dispose() { if (disposed) return; disposed = true; clearInterval(timer); clearTimeout(hideTimer); node?.remove(); node = null; }
  return Object.freeze({dispose, tick});
}
