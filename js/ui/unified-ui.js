/* Unified HUD + menu umbrella switch (hud-menu-proposal.md, Option B first, converging toward A). ONE explicit flag, default OFF: G.PROTO.unifiedUi (js/core/proto-config.js) or the local switch
   G.UnifiedUI.set(true) (localStorage pt.proto.unifiedUi). With the flag OFF this module changes nothing: it never touches the DOM, the save, the account or the server.
   With the flag ON it only (a) marks <body> with "ui-unified" so later presentation rules have one hook, and (b) tells js/ui/menu-shelf.js to group the existing menu tiles as Play / Prepare / Community.
   It adds no destination, resource or mode, and the shared combat HUD (js/ui/hud.js) is not changed by this switch yet. */
G.UnifiedUI = (() => {
  const KEY = 'pt.proto.unifiedUi';
  const doc = () => (typeof document !== 'undefined' ? document : null);
  function stored() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function enabled() { return !!(G.PROTO && G.PROTO.unifiedUi === true) || stored(); }
  function mark(on) { const d = doc(); if (d && d.body && d.body.classList) { if (on) d.body.classList.add('ui-unified'); else d.body.classList.remove('ui-unified'); } }
  /* The local switch: persists only the local key, marks the body, and applies or reverts the menu grouping that the flag turns on. A menu shelf that was switched on separately stays on. */
  function set(on) {
    try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch (e) { /* the switch is local only */ }
    mark(enabled());
    if (G.MenuShelf) { if (enabled()) G.MenuShelf.apply(); else if (!stored2()) G.MenuShelf.revert(); }
    return enabled();
  }
  const stored2 = () => { if (G.PROTO && G.PROTO.menuShelf === true) return true; try { return localStorage.getItem('pt.proto.menuShelf') === '1'; } catch (e) { return false; } };
  function init() { if (enabled()) mark(true); }
  const d0 = doc();
  if (d0) { if (d0.readyState === 'loading') d0.addEventListener('DOMContentLoaded', init, { once: true }); else init(); }
  return { enabled, set };
})();
