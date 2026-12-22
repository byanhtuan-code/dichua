/* Menu tiles that depend on the server (Daily rewards, Clans, Trade, Chat) are page markup, hidden until their module knows the
   account may use them. That answer arrives after the menu is first painted, so the tiles popped in late and the card reflowed.
   This remembers, per browser AND per signed-in account, which of them were shown the last time the answer was known; the page
   script shows them at first paint and the modules reconcile when the real answer arrives. It is visibility only: the server still
   decides access (opening a tile asks the server), and a wrong guess is corrected at once by the real answer.
   Ownership: the record carries the account key (G.Server.historyKey(), the non-secret per-account value) and the local save line
   (G.DB.save.created). Once the server has answered, the record is used only while that exact key is the signed-in one. BEFORE the
   answer the real historyKey() is still null, so the first paint is allowed only for a record whose save line equals the local one,
   while the account is signed in and the answer is pending: a switch to another save line is not trusted, and a switch that keeps the
   same save line is corrected within the answer (visibility only). An unknown owner, a different account, a corrupt record or a missing
   storage all fail closed (not visible). The storage is read on every call, so another tab's sign-out or account switch is seen at
   once; the "storage" event also makes the modules re-decide. Only booleans are stored, key v2 (the old unowned v1 key is dropped). */
G.MenuTileCache = (() => {
  const KEY = 'pt.menu.tiles.v2', OLD_KEY = 'pt.menu.tiles.v1';
  const changed = new Set();
  const owner = () => { try { const k = G.Server && G.Server.historyKey && G.Server.historyKey(); return typeof k === 'string' && k ? k : null; } catch { return null; } };
  function read() {
    try { const raw = JSON.parse(localStorage.getItem(KEY) || 'null'); return raw && typeof raw === 'object' && typeof raw.owner === 'string' && raw.tiles && typeof raw.tiles === 'object' ? raw : null; } catch { return null; }
  }
  function write(record) { try { localStorage.setItem(KEY, JSON.stringify(record)); } catch { /* no storage: no cache */ } }
  function clear() { try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ } }
  try { localStorage.removeItem(OLD_KEY); } catch { /* ignore */ }
  /* Signed in locally but the server's answer (G.Server.me) is not in yet: the cached state is the best guess. */
  /* Sign-out is only known once the Cloud probe has settled: at page load its status is still 'local' (not yet known), and clearing the
     record then would throw the warm cache away on every reload. */
  const definitelyOut = () => !(G.Cloud && G.Cloud.status) || G.Cloud.status === 'guest' || G.Cloud.status === 'signed-out';
  const pending = () => !!(G.Server && G.Server.on && G.Server.me === null);
  /* The local save line: known from the first script on, changes when another account's save is adopted. */
  const line = () => { try { const c = G.DB && G.DB.save && G.DB.save.created; return Number.isSafeInteger(c) ? c : null; } catch { return null; } };
  function cachedVisible(go) {
    const record = read();
    if (!record || record.tiles[go] !== true) return false;
    const key = owner();
    if (key) return record.owner === key;                                    // the server has answered: the exact account
    return pending() && line() !== null && record.line === line();            // not yet: the same local save line, signed in, answer pending
  }
  function remember(go, visible) {
    const key = owner();
    if (!key) { if (!pending() && definitelyOut()) clear(); return; }  // signed out for sure: nothing may stay behind; unknown or unanswered: leave the record alone
    let record = read();
    if (!record || record.owner !== key) record = { owner: key, tiles: {} };   // another account: start over, never reuse its flags
    if (record.tiles[go] === !!visible && record.line === line()) return;
    record.tiles[go] = !!visible; record.line = line();
    write(record);
  }
  /* Cached UI text of a tile (title and subtitle in one language), so a tile whose label comes from a lazily loaded catalog (Chat) can be
     shown complete at first paint. Plain text only, never read for another language. */
  function rememberText(go, lang, title, sub) {
    const key = owner(); if (!key || !lang || !title) return;
    let record = read(); if (!record || record.owner !== key) record = { owner: key, tiles: {} };
    record.labels = record.labels || {};
    const old = record.labels[go];
    if (old && old.lang === lang && old.title === title && old.sub === sub) return;
    record.labels[go] = { lang, title: String(title), sub: String(sub || '') }; record.line = line();
    write(record);
  }
  function cachedText(go, lang) {
    const record = read(), t = record && record.labels && record.labels[go];
    return t && t.lang === lang && typeof t.title === 'string' && t.title ? t : null;
  }
  /* Identity watcher for the modules that re-discover on every server event: changed() is true only when the signed-in state flipped or the
     account key went from one value to another. null -> key (the answer arriving) is the same account, not a change. */
  function watch() {
    let last = { on: !!(G.Server && G.Server.on), key: owner() };   // seeded at creation: the first event is compared with the state the module started from
    return function changed() {
      const on = !!(G.Server && G.Server.on), key = owner(), prev = last;
      last = { on, key: key || (prev && prev.on === on ? prev.key : null) };
      if (prev.on !== on) return true;
      return !!(prev.key && key && prev.key !== key);
    };
  }
  function onChange(fn) { changed.add(fn); }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('storage', event => { if (event.key === KEY || event.key === OLD_KEY || event.key === null) for (const fn of changed) { try { fn(); } catch { /* one listener must not block the others */ } } });
  }
  return { pending, cachedVisible, remember, clear, onChange, watch, rememberText, cachedText };
})();
