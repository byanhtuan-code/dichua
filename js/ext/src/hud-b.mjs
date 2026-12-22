// PKG-B2 (corrected): flight notch bar and edge marker for the extraction run (presentation only).
// Reads the authenticated run view (windows), the calibrated server clock (transport.clock.read) and the native geometry (evac zone, metersPerPixel)
// plus the camera. Writes nothing, calls no server action, changes no timing. Text comes from the I18n dictionary; the notch art is art/b2.
// Corrections after the independent review: server clock (F1), zone-extent test for the marker (F2), hide/restore on unavailable data (F3).
import {readRunPhase} from './run-phase.mjs';
const ART = 'art/b2/';
// Pure helpers (exported for the review checks).
export function windowState(w, now) { return now > w.endMs ? 'done' : now >= w.startMs ? 'open' : 'wait'; }
// A circle (zone) intersects the viewport rectangle: no marker is needed while any part of the zone is on screen.
export function zoneIntersects(sx, sy, rPx, rect) {
  const nx = Math.min(rect.right, Math.max(rect.left, sx)), ny = Math.min(rect.bottom, Math.max(rect.top, sy));
  return Math.hypot(sx - nx, sy - ny) <= rPx;
}
export function createHudB({G, document, window, api}) {
  const L = (k, ...a) => G.L(k, ...a);
  let disposed = false, timer = 0, strip = null, flag = null, label = null, notches = [];
  const el = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; return n; };
  const view = () => { try { return api.transport.run(); } catch { return null; } };
  const serverNow = () => { try { const n = api.transport.clock.read(); return Number.isFinite(n) ? n : null; } catch { return null; } };
  const canvas = () => document.querySelector('#extraction-full-runtime canvas.extraction-live-canvas');
  const plate = () => document.querySelector('#extraction-full-runtime [data-hud-plate="evac"]');
  function hide() { if (strip) strip.style.display = 'none'; if (flag) flag.style.display = 'none'; }
  function build(count) {
    strip = el('div', 'xb2-strip'); strip.setAttribute('role', 'img');
    notches = Array.from({length: count}, () => { const cell = el('span', 'xb2-cell'), n = el('img', 'xb2-notch'); n.alt = ''; n.width = 8; n.height = 10; cell.append(n); strip.append(cell); return n; });
    flag = el('div', 'xb2-flag'); const pole = el('span', 'xb2-flag-img'); label = el('span', 'xb2-flag-label'); flag.append(pole, label); flag.setAttribute('aria-label', L('extractionHud.edgeFlag'));
    (document.getElementById('extraction-full-runtime') || document.body).append(strip, flag);
  }
  function tick() {
    if (disposed) return;
    const v = view(), now = serverNow();
    if (!v || !Array.isArray(v.windows) || !v.windows.length || now == null) { hide(); return; }
    if (strip && notches.length !== v.windows.length) { strip.remove(); flag.remove(); strip = flag = null; }
    if (!strip) build(v.windows.length);
    const phase = readRunPhase(v, now);
    strip.dataset.runPhase = phase?.phase || '';
    notches.forEach((notch, i) => { notch.parentElement.dataset.redNight = String(i === 4 && phase != null); });
    let cur = 0, firstWait = -1;
    v.windows.forEach((w, i) => { const s = windowState(w, now); notches[i].src = ART + (s === 'done' ? 'flight-notch-lit.png' : s === 'open' ? 'flight-notch-current.png' : 'flight-notch-off.png'); notches[i].parentElement.dataset.state = s; if (s === 'open') cur = i + 1; if (s === 'wait' && firstWait < 0) firstWait = i + 1; });
    const idx = cur || (firstWait > 0 ? firstWait : v.windows.length);
    strip.setAttribute('aria-label', L('extractionHud.flights', idx, v.windows.length));
    strip.classList.toggle('open', cur > 0); flag.classList.toggle('open', cur > 0);
    const c = canvas(), p = plate(), cr = c?.getBoundingClientRect();
    if (!cr || !cr.width) { hide(); return; }
    if (p) { const r = p.getBoundingClientRect(); strip.style.display = 'flex'; strip.style.left = r.left + r.width / 2 + 'px'; strip.style.top = r.bottom + 4 + 'px'; } else strip.style.display = 'none';
    let geo = null; try { geo = api.readGeometry(); } catch { /* geometry unavailable for a frame */ }
    const z = geo?.evac, C = G.Camera;
    if (!z || !C || !G.Game?.player) { flag.style.display = 'none'; return; }
    const sx = cr.left + cr.width / 2 + (z.x - C.x) * C.scale, sy = cr.top + cr.height / 2 + (z.y - C.y) * C.scale;
    if (zoneIntersects(sx, sy, (z.radius || 0) * C.scale, cr)) { flag.style.display = 'none'; return; }
    // v18 phone layout (controller v3): keep the whole pennant on screen (side pad = pennant width), stay below the left Backpack button, and stay left of the right column (pause, minimap, dash).
    const phone = cr.width < 1000, pad = phone ? 36 : 16, rightCol = phone ? cr.right - 135 : cr.right - pad;
    let cy = Math.min(cr.bottom - pad - 14, Math.max(cr.top + pad + 34, sy)), cx = Math.max(cr.left + pad, sx);
    if (phone && cx > rightCol) cx = rightCol; else cx = Math.min(cr.right - pad, cx);
    const leftHud = cx < cr.left + (phone ? 250 : 320);
    const fy = leftHud ? Math.max(cy, cr.top + 250) : cy;
    const m = Math.round(Math.hypot(z.x - G.Game.player.x, z.y - G.Game.player.y) * (geo.metersPerPixel || 0.03125));
    label.textContent = L('extractionHud.distance', m); flag.style.display = 'flex'; flag.style.left = cx + 'px'; flag.style.top = fy + 'px';
  }
  timer = setInterval(tick, 150); tick();
  function dispose() { if (disposed) return; disposed = true; clearInterval(timer); strip?.remove(); flag?.remove(); strip = flag = null; }
  return Object.freeze({dispose, tick});
}
