/* Anonymous play counter (rc-1.1b): one beacon at the start and one at the end of a run, to /api/ping. The device id is
   a random UUID kept in localStorage (ps.device) or, when storage is closed, in memory for this page. No names, mail
   or account ids. The game never waits for an answer and never logs a failure. Local hosts, ?test pages, debug speed
   and tampered or invincible runs send nothing. */
G.Ping = (() => {
  let mem = null;
  function device() {
    try { const v = localStorage.getItem('ps.device'); if (v && /^[0-9a-f-]{36}$/.test(v)) return v; } catch (e) { /* Storage closed. */ }
    let id = mem;
    if (!id) {
      try { id = crypto.randomUUID(); } catch (e) { id = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)); }
      mem = id;
    }
    try { localStorage.setItem('ps.device', id); } catch (e) { /* Memory only. */ }
    return id;
  }
  function blocked() {
    try {
      const h = location.hostname;
      if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '' || location.protocol === 'file:') return true;
    } catch (e) { return true; }
    return false;
  }
  const lang = () => { try { return String(G.I18n.lang || '').slice(0, 8); } catch (e) { return ''; } };
  const version = () => { try { return String(G.BUILD || (document.querySelector('script[src*="app.min.js"]') || {}).src || '').replace(/^.*[?&]v=/, '').slice(0, 16); } catch (e) { return ''; } };
  /* e: 'start' | 'end'; data: { r, p, t, lvl, ko, y, p10 }; ok: false skips the beacon (debug, tampered runs). */
  function send(e, data = {}, ok = true) {
    try {
      if (!ok || blocked() || !navigator.sendBeacon) return false;
      const body = JSON.stringify({ d: device(), e, v: version(), lang: lang(), ...data });
      return navigator.sendBeacon('/api/ping', new Blob([body], { type: 'application/json' }));
    } catch (err) { return false; }
  }
  return { send, device, blocked };
})();
