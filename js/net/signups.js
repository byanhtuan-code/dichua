/* Optional monthly account-activity gate. report records an account's first visit of a month; check caches whether new registrations remain available. Existing accounts may still sign in. Requests avoid unnecessary preflight calls, and service failure never blocks play. The gate is currently disabled; enabling it requires a separately configured backend. */
G.Signups = (() => {
  const URL = 'https://relay.poketide.invalid/mau';
  const CACHE = 30 * 60 * 1000, K_OPEN = 'ps.mau.open';
  let open = true, checkedAt = 0;
  try {
    const c = JSON.parse(localStorage.getItem(K_OPEN) || 'null');
    if (c && typeof c.open === 'boolean') { open = c.open; checkedAt = c.t || 0; }
  } catch (e) { /* Ignored. */ }

  const month = () => new Date(Date.now() - 8 * 3600e3).toISOString().slice(0, 7);
  const OFF = true;
  const enabled = () => !OFF && /^https?:$/.test(location.protocol) && !(G.FIREBASE_CONFIG || {}).emulator;
  const reportedKey = uid => 'ps.mau.' + uid + '.' + month();

  function remember(j) {
    if (typeof j.open !== 'boolean') return;
    open = j.open; checkedAt = Date.now();
    try { localStorage.setItem(K_OPEN, JSON.stringify({ open, t: checkedAt })); } catch (e) { /* Ignored. */ }
  }

  /* Whether new accounts can be created this month. */
  async function check() {
    if (!enabled()) return true;
    if (Date.now() - checkedAt < CACHE) return open;
    try { remember(await (await fetch(URL)).json()); } catch (e) { /* An unavailable service does not block registration. */ }
    return open;
  }

  /* The registration gate already counted a newly created account. */
  function markNew(uid) {
    try { localStorage.setItem(reportedKey(uid), '1'); } catch (e) { /* Ignored. */ }
  }

  /* Report this account's activity once per month. */
  async function report(user) {
    if (!enabled() || !user) return;
    const key = reportedKey(user.uid);
    try { if (localStorage.getItem(key)) return; } catch (e) { /* Ignored. */ }
    try {
      const tok = await user.getIdToken();
      const r = await fetch(URL, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: tok });
      if (r.ok) {
        remember(await r.json());
        try { localStorage.setItem(key, '1'); } catch (e) { /* Ignored. */ }
      }
    } catch (e) { /* Retry on the next opportunity. */ }
  }

  /* Next month's name for the availability notice. */
  function nextMonthName() {
    const d = new Date(); d.setMonth(d.getMonth() + 1, 1);
    return d.toLocaleString(G.I18n.locale(), { month: 'long' });
  }

  return { check, report, markNew, nextMonthName, get closed() { return !open; } };
})();
