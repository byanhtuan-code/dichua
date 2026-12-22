/* Co-op entry point (P5.1/P6). One button in the menu, visible only when GET /api/coop/config answers
   beta.enabled && beta.allowed. It is the product consumer of G.CoopUIProvider.openLobby(): the build
   mismatch modal and the blocked start live in the provider, so no other screen has to know the gate.
   The button is added here instead of index.html/dev.html because the co-op UI is an optional module:
   the combined integration loads this file (reports/HOOK-UI-entry.md) and nothing else is needed. */
G.CoopUIEntry = (() => {
  const L = key => G.L('coop.ui.' + key);
  let button = null, host = null, busy = false, status = 'idle', gate = null, session = null, subscribed = false;

  function provider() { return G.CoopUIProvider && typeof G.CoopUIProvider.openLobby === 'function' ? G.CoopUIProvider : null; }

  function makeButton() {
    const b = document.createElement('button');
    b.type = 'button'; b.id = 'pt-coop-entry'; b.className = 'menu-item pt-coop-entry'; b.hidden = true;
    b.dataset.focus = 'coop-entry';
    const label = document.createElement('span'); label.textContent = L('title');
    const sub = document.createElement('small'); sub.textContent = L('subtitle');
    b.append(label, sub);
    b.onclick = event => { if (event && typeof event.preventDefault === 'function') event.preventDefault(); open(); };
    return b;
  }

  function container() {
    if (typeof document === 'undefined') return null;
    return document.querySelector('#scr-menu .mg-play') || document.body || null;
  }

  function tileEl() {
    return typeof document === 'undefined' ? null : document.querySelector('#scr-menu [data-go="coop-soon"]');
  }

  /* The button takes the grey co-op tile's place in the Play group's grid; at the end of section.mg-play it fell outside
     every row and showed as a faint line (rc, 04.11, the same fault the Duel button had). Without the tile, or when a
     caller names a parent, it goes to that parent's end as before. */
  function place(parent) {
    const tile = parent ? null : tileEl(), target = tile ? tile.parentElement : (parent || container());
    if (!target) return null;
    if (!button) button = makeButton();
    if (tile) { if (button.nextElementSibling !== tile) target.insertBefore(button, tile); }
    else if (button.parentElement !== target) target.append(button);
    return button;
  }

  function visible(on) {
    if (!button) return;
    button.hidden = on !== true;
    button.setAttribute('aria-hidden', on === true ? 'false' : 'true');
  }

  function syncRoom() {
    // The lobby overlay owns the screen while a room is open; the entry hides until the player leaves.
    if (!button) return;
    if (session && session.room) visible(false);
    else visible(gate && gate.enabled === true && gate.allowed === true);
  }

  /* Read the config gate and show/hide the entry (force: past the provider's config cache). Returns the gate facts. */
  async function refresh(force = false) {
    const p = provider();
    if (!p) { gate = { enabled: false, allowed: false, turnAvailable: false, build: 'unavailable' }; visible(false); return gate; }
    const cfg = await p.loadConfig(force === true);
    gate = p.configGate(cfg);
    status = gate.enabled && gate.allowed ? 'allowed' : 'hidden';
    if (gate.enabled !== true || gate.allowed !== true) visible(false);
    else syncRoom();
    return gate;
  }

  /* The click path: the provider re-checks the gate and the build, shows the update modal on mismatch
     and only then attaches the lobby. A refusal leaves the page untouched. */
  async function open() {
    const p = provider();
    if (!p || busy) return { status: busy ? 'busy' : 'unavailable' };
    busy = true;
    try {
      const result = await p.openLobby((typeof document !== 'undefined' && document.body) || container());
      status = result.status;
      if (result.status === 'ok') {
        session = result.session || null;
        if (session && !subscribed) {
          subscribed = true;
          session.on('members', syncRoom);
          session.on('end', syncRoom);
        }
        syncRoom();
      } else if (result.status === 'beta-closed') {
        gate = { enabled: false, allowed: false, turnAvailable: false, build: (gate && gate.build) || 'unavailable' };
        visible(false);
      }
      return result;
    } finally { busy = false; }
  }

  function mount(parent) {
    if (typeof document === 'undefined') return null;
    place(parent);
    refresh();
    return button;
  }

  function boot() {
    if (typeof document === 'undefined') return;
    if (typeof window !== 'undefined' && window.PT_FOREIGN_FRAME) return;                 // Someone else's frame: no button, no request (js/core/lang-boot.js).
    if (!button) place(null);
    refresh();
    // A sign-in, a sign-out or a new nickname changes the gate (the server answers profile-required without a nick): ask
    // again then too, as the Duel entry does (e29c876d).
    if (typeof G !== 'undefined' && G.Server && typeof G.Server.listen === 'function') G.Server.listen(() => { refresh(true).catch(() => {}); });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    mount, boot, refresh, open,
    get button() { return button; },
    get session() { return session; },
    get status() { return status; },
    get gate() { return gate; },
    get busy() { return busy; }
  };
})();
