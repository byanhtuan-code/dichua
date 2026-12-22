// PKG-B5: full map on key M inside an extraction run (presentation over the game's own map; no server action, no run state of ours).
// The game already owns the map (G.Game.toggleMap, G.HudMap). In a run the extraction runtime covers the game screens, so the map screen is raised above it by css/xb-map.css,
// and key M is routed to the same toggleMap call a tap on the minimap makes. M opens only while playing (or closes the open map); Esc with the map open closes the map (never leaves the run).
// The event is consumed only when we call toggleMap, so the game's own M handling cannot toggle twice.
const ART = 'art/b5/';
export function createMapKey({ G, document, window }) {
  let disposed = false, decorTimer = 0, decor = null;
  // v27: artist zone-map frame (9-slice, 12 px) and four compass plates (N gold rim) around the game's own map canvas. Integer scale only (x1 below 1000 px, x2 above); pointer-events none, so the map's hit mapping is untouched.
  function removeDecor() { decor?.remove(); decor = null; }
  function buildDecor(stage, cv) {
    // Layout px (offset*/client*), not bounding rects: the game scales its UI with --ui-scale, which a bounding rect would include twice.
    // v29: the game scales its UI by --ui-scale (~1.1); art sizes are divided by it so the ON-SCREEN scale is the integer 1 or 2.
    const ui = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1, sc0 = window.innerWidth >= 1000 ? 2 : 1, hi = sc0 === 2 ? '@2x' : '', sc = sc0 / ui, edge = 12 * sc, cl = cv.offsetLeft, ct = cv.offsetTop, cw = cv.clientWidth, ch = cv.clientHeight;
    decor = document.createElement('div'); decor.className = 'xb5-decor'; decor.style.cssText = 'left:' + (cl - edge) + 'px;top:' + (ct - edge) + 'px;width:' + (cw + 2 * edge) + 'px;height:' + (ch + 2 * edge) + 'px;';
    const frame = document.createElement('div'); frame.className = 'xb5-frame'; frame.style.cssText = 'border-width:' + edge + 'px;border-image:url(' + ART + 'zone-map-frame-9slice-v2' + hi + '.png) ' + (12 * sc0) + ' / ' + edge + 'px stretch;';
    decor.append(frame);
    for (const [k, x, y] of [['n', 50, 0], ['e', 100, 50], ['s', 50, 100], ['w', 0, 50]]) {
      const p = document.createElement('span'); p.className = 'xb5-plate'; p.style.cssText = 'left:' + x + '%;top:' + y + '%;width:' + 16 * sc + 'px;height:' + 16 * sc + 'px;margin:' + (-8 * sc) + 'px 0 0 ' + (-8 * sc) + 'px;background-image:url(' + ART + 'zone-map-compass-plate-16x16-n2' + hi + '.png);background-size:' + 32 * sc + 'px ' + 16 * sc + 'px;background-position:' + (k === 'n' ? -16 * sc : 0) + 'px 0;font-size:' + 10 * sc + 'px;line-height:' + 16 * sc + 'px;';
      p.textContent = G.L('extractionMap.' + k); decor.append(p);
    }
    stage.append(decor);
  }
  function syncDecor() {
    const scr = document.getElementById('scr-map'), open = !!scr && !scr.classList.contains('hidden') && !!G.HudMap?.open;
    if (!open) { removeDecor(); return; }
    const cv = document.getElementById('map-canvas'), stage = cv?.parentElement; if (!cv || !stage) return;
    const key = cv.clientWidth + 'x' + cv.offsetLeft + 'x' + window.innerWidth;
    if (decor && decor.dataset.key === key) return;
    removeDecor(); buildDecor(stage, cv); decor.dataset.key = key;
  }
  decorTimer = setInterval(syncDecor, 250);
  const editable = t => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
  function onKey(e) {
    // Esc with the map open closes the map only: the extraction 'Back (Esc)' handler would otherwise leave the run (seen in probe-b5d on the unpatched stand).
    if (!disposed && e.code === 'Escape' && G.HudMap?.open && G.Game && typeof G.Game.toggleMap === 'function') { e.stopImmediatePropagation(); e.preventDefault(); G.Game.toggleMap(); return; }
    if (disposed || e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || editable(e.target)) return;
    const game = G.Game; if (!game || typeof game.toggleMap !== 'function') return;
    const open = !!G.HudMap?.open;
    if (!open && (game.state !== 'playing' || document.querySelector('#extraction-backpack .xb-panel'))) return;
    e.stopImmediatePropagation(); e.preventDefault(); game.toggleMap();
  }
  window.addEventListener('keydown', onKey, true);
  function dispose() { if (disposed) return; disposed = true; clearInterval(decorTimer); removeDecor(); window.removeEventListener('keydown', onKey, true); }
  return Object.freeze({ dispose });
}
