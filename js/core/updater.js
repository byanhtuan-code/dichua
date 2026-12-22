/* Production update handling. Poll the bundle fingerprint in version.json every five minutes and on tab return. Reload only when idle, after deferring active gacha, shop, settings or text-entry interactions. Never interrupt an active run: save results and reload after returning to the menu. Allow a brief pending-upload flush before reload; offline progress remains local. Development and file URLs do not auto-update. */
G.Updater = (() => {
  const EVERY = 5 * 60 * 1000, COUNTDOWN = 5;
  const tag = document.querySelector('script[src*="app.min.js?v="]');
  const mine = tag ? (tag.getAttribute('src').match(/v=([0-9a-f]+)/) || [])[1] : null;
  let pending = false, lastCheck = 0, timer = 0, counting = false;

  async function check() {
    if (!mine || pending) return;
    lastCheck = Date.now();
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      if (j && j.v && j.v !== mine) { pending = true; console.log(G.L('text.2e66a234ad'), j.v, G.L('text.859c3dafed'), mine + ')'); }
    } catch (e) { /* Offline: check again on the next scheduled attempt. */ }
  }

  /* Whether reload can proceed without interrupting an interaction. */
  function safe() {
    if (!G.Game || G.Game.state !== 'ui') return false;                   // An active run or its results screen.
    if (['scr-gacha', 'scr-upgrades', 'scr-species', 'scr-settings'].some(id => document.getElementById(id) && G.UI.isOpen(id))) return false;
    const fx = document.getElementById('pull-fx');
    if (fx && !fx.classList.contains('hidden')) return false;             // A gacha reveal is still running.
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return false;   // The player is typing a password or nickname.
    return true;
  }

  async function reload() {
    // Allow up to six seconds to flush pending progress before reload.
    const dirty = G.DB.syncState && G.DB.syncState !== 'ok' && G.DB.syncState !== 'local';
    if (dirty) { try { await Promise.race([G.DB.flush(), new Promise(r => setTimeout(r, 6000))]); } catch (e) { /* Retain this value in the current browser. */ } }
    location.reload();
  }

  function countdown() {
    counting = true;
    let n = COUNTDOWN;
    const tick = () => {
      if (!safe()) { counting = false; G.UI.toast('', 1); return; }     // A run started while waiting; defer the reload.
      if (n <= 0) { reload(); return; }
      G.UI.toast(G.L('text.b08d77f05b') + n + G.L('text.6e4d068f9e'), 1500);
      n--;
      setTimeout(tick, 1000);
    };
    tick();
  }

  function loop() {
    if (pending && !counting && safe()) countdown();
    if (!pending && Date.now() - lastCheck > EVERY) check();
  }

  function init() {
    if (!mine || !location.protocol.startsWith('http')) return;
    clearInterval(timer);
    timer = setInterval(loop, 2000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastCheck > 60000) check(); });
    setTimeout(check, 30000);
  }

  return { init, check, get pending() { return pending; }, get version() { return mine; } };
})();
