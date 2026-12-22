// Composition point for the B packages (presentation only). Each package is its own module; the list below is the only coupling.
// URL switch for review: ?bpk=hud,death (default: all present). ?bpk=none disables every B package (BASE look).
// Stylesheets are reference counted per document: the link is created by the first composer that needs it and removed with the last one;
// a link that already existed (not created here) is never removed.
import {createHudB} from './hud-b.mjs';
import {createDeathCard} from './death-card.mjs';
import {createChestRing} from './chest-ring.mjs';
import {createMapKey} from './map-key.mjs';
import {createQuickBar} from './quick-bar.mjs';
import {createToasts} from './toasts.mjs';
const PACKAGES = {hud: createHudB, death: createDeathCard, ring: createChestRing, map: createMapKey, qbar: createQuickBar, toast: createToasts};
const owners = new WeakMap();
function acquire(document, name) {
  const id = 'xb-css-' + name; let m = owners.get(document); if (!m) owners.set(document, m = new Map());
  const rec = m.get(id) || {count: 0, own: false};
  if (rec.count === 0) { const found = document.getElementById(id); if (found) rec.own = false; else { const l = document.createElement('link'); l.id = id; l.rel = 'stylesheet'; l.href = 'css/xb-' + name + '.css'; document.head.append(l); rec.own = true; } }
  rec.count++; m.set(id, rec); return id;
}
function release(document, id) {
  const m = owners.get(document), rec = m?.get(id); if (!rec) return;
  if (--rec.count <= 0) { if (rec.own) document.getElementById(id)?.remove(); m.delete(id); }
}
// onBack leaves through the installed host (G.ExtractionHost, set by install() in entry.mjs); the old window.ExtractionFullLocal global was never defined, so Back did nothing.
export function createBPackages({G, document, window, api}) {
  const q = new URLSearchParams(window.location.search).get('bpk');
  const want = q === 'none' ? [] : q ? q.split(',') : Object.keys(PACKAGES);
  const live = [], css = []; let disposed = false;
  for (const name of want) {
    if (name === 'death' && api.transport.run()?.route === 'shore') continue;
    const make = PACKAGES[name]; if (!make) continue;
    css.push(acquire(document, name));
    live.push(make({G, document, window, api, onBack: () => { void G.ExtractionHost?.leave(); }}));
  }
  return Object.freeze({dispose() { if (disposed) return; disposed = true; for (const m of live.splice(0)) m.dispose(); for (const id of css.splice(0)) release(document, id); }, modules: live});
}
