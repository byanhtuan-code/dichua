/* Opponent window for a duel run (P4, decision 3): name, level, a coarse HP bar and the opponent's game time; no
   position and no counters that would let a player follow the other run. It is a DOM overlay, not canvas, so it keeps
   its size and contrast at 390 and 1366 and does not depend on the HUD drawing code. On touch screens it sits at the
   top (the virtual stick owns the left bottom corner, design §6); a wide screen keeps it bottom-left.
   The 30 s exit rule is shown as a warning strip when the tab is hidden or when requests stop coming back. */
G.DuelHUD = (() => {
  let root = null, nameEl = null, levelEl = null, hpFill = null, hpText = null, timeEl = null, statusEl = null, warnEl = null;
  let open = false, lastSent = 0, hiddenAt = 0;
  let opp = null, oppAt = 0, linkBadAt = 0, graceUntil = 0;   // last opponent view and when it arrived; when the own link was first seen bad
  const LINK_FAILURES = 2, LINK_HOLD_MS = 4000;   // two failed snapshot requests in a row, or silence of two periods and two seconds; a shown warning stays 4 s

  function build() {
    if (root) return root;
    root = document.createElement('div');
    root.id = 'duel-hud'; root.className = 'duel-hud hidden';
    root.setAttribute('role', 'status'); root.setAttribute('aria-live', 'polite');
    root.innerHTML = '<div class="duel-hud-head"><span class="duel-hud-name"></span><span class="duel-hud-level"></span></div>'
      + '<div class="duel-hud-hp"><i></i><b></b></div>'
      + '<div class="duel-hud-foot"><span class="duel-hud-time"></span><span class="duel-hud-status"></span></div>'
      + '<div class="duel-hud-warn hidden"></div>';
    document.body.appendChild(root);
    nameEl = root.querySelector('.duel-hud-name'); levelEl = root.querySelector('.duel-hud-level');
    hpFill = root.querySelector('.duel-hud-hp i'); hpText = root.querySelector('.duel-hud-hp b');
    timeEl = root.querySelector('.duel-hud-time'); statusEl = root.querySelector('.duel-hud-status');
    warnEl = root.querySelector('.duel-hud-warn');
    return root;
  }

  function show(on) {
    build();
    open = !!on;
    root.classList.toggle('hidden', !on);
    if (!on) { lastSent = 0; opp = null; linkBadAt = 0; warnEl.classList.add('hidden'); }
  }

  function setOpponent(opponent) {
    if (!open || !opponent) return;
    nameEl.textContent = opponent.name || '';
    levelEl.textContent = 'Lv ' + (opponent.level || 1);
    const max = Math.max(1, opponent.hpMax || 1), hp = Math.max(0, Math.min(max, opponent.hp || 0));
    hpFill.style.width = Math.round(hp / max * 100) + '%';
    hpFill.classList.toggle('low', hp / max <= 0.25);
    hpText.textContent = Math.round(hp) + '/' + Math.round(max);
    timeEl.textContent = clock(opponent.time || 0);
    opp = opponent; oppAt = Date.now();
    paintStatus(oppAt);
  }

  function period() {
    const cfg = G.DuelNet && G.DuelNet.state && G.DuelNet.state.config;
    return (cfg && cfg.snapshotSeconds) || 10;
  }

  /* The opponent line says "stale" only when the opponent's own data is old: its age at the last reply plus the time since
     that reply is above two periods and a half, still before the 30 s exit (rc 04.11: a 10 s threshold read as stale all match).
     When our own link is bad we cannot tell, so only the connection warning is shown (no second red message). */
  function paintStatus(now) {
    if (!opp) return;
    const stale = !linkBadAt && ((opp.ageMs || 0) + Math.max(0, now - oppAt)) > period() * 2500;
    statusEl.textContent = stale ? G.L('duel.weak') : opp.status === 'down' ? G.L('duel.out') : '';
    statusEl.classList.toggle('stale', stale);
  }

  function setOwn(lastSentAt) { lastSent = lastSentAt || Date.now(); }

  function clock(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  /* Called once a second by the match loop: shows the exit warning while the tab is hidden or requests stop coming back. */
  function tick(now) {
    if (!open) return;
    if (document.hidden) {
      const left = Math.max(0, 30 - Math.floor((now - hiddenAt) / 1000));
      warnEl.textContent = G.L('duel.returnSoon', left);
      warnEl.classList.remove('hidden');
      linkBadAt = 0; graceUntil = now + 8000;     // a hidden tab sends nothing: judge the link again only after it had time to reply
      return;
    }
    // Own connection: warn only when it is actionable (two requests in a row failed, or no reply for two periods and two
    // seconds), not for one late or lost request, and keep the warning for LINK_HOLD_MS so it does not blink.
    const net = G.DuelNet && G.DuelNet.state, quietMs = net && net.lastReplyAt ? now - net.lastReplyAt : 0;
    const bad = !!net && now > graceUntil && ((net.sendFailures | 0) >= LINK_FAILURES || quietMs > period() * 2000 + 2000);
    if (bad && !linkBadAt) linkBadAt = now;
    else if (!bad && linkBadAt && now - linkBadAt >= LINK_HOLD_MS) linkBadAt = 0;
    warnEl.textContent = linkBadAt ? G.L('duel.connLost') : '';
    warnEl.classList.toggle('hidden', !linkBadAt);
    paintStatus(now);
  }

  function reset() { show(false); if (root) { nameEl.textContent = ''; levelEl.textContent = ''; hpFill.style.width = '0%'; hpText.textContent = ''; timeEl.textContent = ''; statusEl.textContent = ''; } }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { hiddenAt = document.hidden ? Date.now() : 0; if (!document.hidden) { linkBadAt = 0; graceUntil = Date.now() + 8000; } });
  }

  return { show, setOpponent, setOwn, tick, reset, get root() { return root; }, get open() { return open; } };
})();
