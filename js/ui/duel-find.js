/* Duel screens (P1/P4/P5/P7): rules, partner, search, room code, found countdown, result and the tables. One overlay
   built once and reused; the match itself is started through G.DuelNet, whose events drive this module. No text is
   written in code: every string is a duel.* key from js/data/duel-lang.js. */
G.DuelUI = (() => {
  let root = null, screens = {}, screen = 'find', countdownTimer = null, hudTimer = null, tablePeriod = 'week', bound = false;
  let currentDex = 1, inMatch = false;

  const q = sel => root && root.querySelector(sel);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function partnerList() {
    const starters = (G.STARTERS || []).filter(s => G.DEX_BY && G.DEX_BY[s.dex]);
    return starters.map(s => {
      const name = (G.DEX_BY[s.dex] && G.DEX_BY[s.dex].name) || ('#' + s.dex);
      return `<option value="${s.dex}">${esc(name)}</option>`;
    }).join('');
  }

  function savedDex() {
    try { const v = Number(localStorage.getItem('ps.duelDex')); if (G.STARTERS.some(s => s.dex === v)) return v; } catch (e) { /* ignored */ }
    const own = G.DB && G.DB.save && G.DB.save.partner;
    return (G.STARTERS || []).some(s => s.dex === own) ? own : (G.STARTERS[0] || { dex: 1 }).dex;
  }

  function build() {
    if (root) return root;
    root = document.createElement('div');
    root.id = 'duel-panel'; root.className = 'duel-panel hidden';
    root.innerHTML = `
      <div class="duel-card" role="dialog" aria-modal="true" aria-labelledby="duel-heading">
        <header class="duel-head"><h2 id="duel-heading"></h2><button type="button" class="duel-x" aria-label="${esc(G.L('duel.close'))}">×</button></header>
        <section class="duel-screen" data-screen="rules"></section>
        <section class="duel-screen" data-screen="find"></section>
        <section class="duel-screen" data-screen="search"></section>
        <section class="duel-screen" data-screen="found"></section>
        <section class="duel-screen" data-screen="left"></section>
        <section class="duel-screen" data-screen="result"></section>
        <section class="duel-screen" data-screen="table"></section>
      </div>`;
    document.body.appendChild(root);
    for (const el of root.querySelectorAll('.duel-screen')) screens[el.dataset.screen] = el;
    q('.duel-x').onclick = close;
    buildRules(); buildFind(); buildSearch(); buildFound(); buildLeft(); buildResult(); buildTable();
    return root;
  }

  function buildRules() {
    screens.rules.innerHTML = `<h3>${esc(G.L('duel.rulesTitle'))}</h3><ul class="duel-rules">
      <li>${esc(G.L('duel.rulesSurvive'))}</li><li>${esc(G.L('duel.rulesSentence'))}</li>
      <li>${esc(G.L('duel.rulesExit'))}</li><li>${esc(G.L('duel.rulesEven'))}</li>
      <li>${esc(G.L('duel.rulesBeta'))}</li></ul>
      <div class="duel-actions"><button type="button" class="btn duel-btn primary" data-act="rules-ok">${esc(G.L('duel.rulesOk'))}</button></div>`;
    q('[data-act=rules-ok]').onclick = () => {
      try { localStorage.setItem('ps.duelRules', '1'); } catch (e) { /* ignored */ }
      show('find');
    };
  }

  function buildFind() {
    screens.find.innerHTML = `<h3>${esc(G.L('duel.subtitle'))}</h3>
      <label class="duel-field"><span>${esc(G.L('duel.pickPartner'))}</span><select class="field" id="duel-partner">${partnerList()}</select></label>
      <div class="duel-actions"><button type="button" class="btn duel-btn primary" data-act="find">${esc(G.L('duel.find'))}</button>
      <button type="button" class="btn duel-btn" data-act="invite">${esc(G.L('duel.invite'))}</button>
      <button type="button" class="btn duel-btn" data-act="table">${esc(G.L('duel.table'))}</button></div>
      <div class="duel-join"><label class="duel-field"><span>${esc(G.L('duel.joinTitle'))}</span>
        <input class="field" id="duel-code" maxlength="6" autocomplete="off" placeholder="${esc(G.L('duel.codePlaceholder'))}" /></label>
        <button type="button" class="btn duel-btn" data-act="join">${esc(G.L('duel.join'))}</button></div>
      <p class="duel-note">${esc(G.L('duel.notice'))}</p>`;
    q('#duel-partner').value = String(savedDex());
    q('#duel-partner').onchange = e => { currentDex = Number(e.target.value) || 1; persistDex(); };
    q('[data-act=find]').onclick = () => search();
    q('[data-act=invite]').onclick = () => invite();
    q('[data-act=join]').onclick = () => joinByCode();
    q('[data-act=table]').onclick = () => openTable();
    q('#duel-code').onkeydown = e => { if (e.key === 'Enter') joinByCode(); };
  }

  function buildSearch() {
    screens.search.innerHTML = `<div class="duel-spin" aria-hidden="true"></div><h3 data-el="search-title"></h3>
      <p class="duel-timer" data-el="timer"></p><p class="duel-note" data-el="search-note"></p>
      <div class="duel-actions"><button type="button" class="btn duel-btn" data-act="wait" hidden>${esc(G.L('duel.waitMore'))}</button>
      <button type="button" class="btn duel-btn danger" data-act="cancel">${esc(G.L('duel.cancel'))}</button></div>`;
    q('[data-act=cancel]').onclick = () => cancelSearch();
    q('[data-act=wait]').onclick = () => { q('[data-act=wait]').hidden = true; q('[data-el=search-note]').textContent = ''; };
  }

  function buildFound() {
    screens.found.innerHTML = `<h3>${esc(G.L('duel.found'))}</h3>
      <div class="duel-vs"><div class="duel-fighter"><b>${esc(G.L('duel.you'))}</b><span data-el="you-name"></span><span data-el="you-mon"></span></div>
      <i>vs</i><div class="duel-fighter"><b>${esc(G.L('duel.opponent'))}</b><span data-el="opp-name"></span><span data-el="opp-mon"></span></div></div>
      <p class="duel-countdown" data-el="count"></p>`;
  }

  function buildLeft() {
    screens.left.innerHTML = `<h3 data-el="left-title">${esc(G.L('duel.leftTitle'))}</h3><p class="duel-note" data-el="left-text"></p>
      <div class="duel-actions"><button type="button" class="btn duel-btn" data-act="left-menu">${esc(G.L('duel.menu'))}</button></div>`;
    q('[data-act=left-menu]').onclick = () => close();
  }

  /* Without a valid continuation: count down to the server's exit, then wait for the
     result screen (G.DuelNet polls the match). */
  function showLeft(info) {
    build();
    if (countdownTimer) clearInterval(countdownTimer);
    q('[data-el=left-title]').textContent = G.L(info.out ? 'duel.outTitle' : 'duel.leftTitle');
    if (info.out) { q('[data-el=left-text]').textContent = G.L('duel.outText'); openPanel(); show('left'); return; }   // N1: the server counts this side out
    const outAt = Date.now() + (info.outInMs || 0), text = q('[data-el=left-text]');
    const paint = () => {
      const s = Math.ceil(Math.max(0, outAt - Date.now()) / 1000);
      text.textContent = s > 0 ? G.L('duel.leftText', s) : G.L('duel.leftWait');
    };
    paint();
    countdownTimer = setInterval(paint, 500);
    openPanel();
    show('left');
  }

  function buildResult() {
    screens.result.innerHTML = `<h3 data-el="outcome"></h3><p class="duel-reason" data-el="reason"></p>
      <table class="duel-result"><tbody>
        <tr><th>${esc(G.L('duel.you'))}</th><td data-el="you-points"></td><td data-el="you-time"></td></tr>
        <tr><th>${esc(G.L('duel.opponent'))}</th><td data-el="opp-points"></td><td data-el="opp-time"></td></tr>
      </tbody></table>
      <p class="duel-rating" data-el="rating"></p>
      <p class="duel-note" data-el="no-loot"></p>
      <div class="duel-actions"><button type="button" class="btn duel-btn primary" data-act="again">${esc(G.L('duel.again'))}</button>
      <button type="button" class="btn duel-btn" data-act="continue">${esc(G.L('duel.continue'))}</button>
      <button type="button" class="btn duel-btn" data-act="menu">${esc(G.L('duel.menu'))}</button>
      <button type="button" class="btn duel-btn" data-act="table">${esc(G.L('duel.table'))}</button></div>`;
    q('[data-act=again]').onclick = again;
    q('[data-act=continue]').onclick = () => { close(); };
    q('[data-act=menu]').onclick = toMenu;
    screens.result.querySelector('[data-act=table]').onclick = () => openTable();
  }

  function buildTable() {
    screens.table.innerHTML = `<h3>${esc(G.L('duel.table'))}</h3>
      <div class="duel-tabs"><button type="button" class="duel-tab on" data-period="week">${esc(G.L('duel.week'))}</button>
      <button type="button" class="duel-tab" data-period="season">${esc(G.L('duel.season'))}</button></div>
      <div class="duel-table-wrap" data-el="table"></div>
      <div class="duel-actions"><button type="button" class="btn duel-btn" data-act="back">${esc(G.L('duel.back'))}</button></div>`;
    for (const tab of root.querySelectorAll('.duel-tab')) tab.onclick = () => setPeriod(tab.dataset.period);
    q('[data-act=back]').onclick = () => show(inMatch ? 'result' : 'find');
  }

  function setPeriod(period) {
    tablePeriod = period;
    for (const tab of root.querySelectorAll('.duel-tab')) tab.classList.toggle('on', tab.dataset.period === period);
    G.DuelTable.render(q('[data-el=table]'), period).catch(() => { q('[data-el=table]').innerHTML = `<p class="duel-note">${esc(G.L('duel.error'))}</p>`; });
  }

  function openTable() { show('table'); setPeriod(tablePeriod); }

  function show(name) {
    build();
    screen = name;
    for (const key of Object.keys(screens)) screens[key].classList.toggle('hidden', key !== name);
    q('.duel-x').hidden = inMatch;
    const titles = { rules: 'duel.rulesTitle', find: 'duel.title', search: 'duel.title', found: 'duel.found', result: 'duel.title', table: 'duel.table' };
    q('#duel-heading').textContent = G.L(titles[name] || 'duel.title');
  }

  function persistDex() { try { localStorage.setItem('ps.duelDex', String(currentDex)); } catch (e) { /* ignored */ } }

  function dexNow() {
    const sel = q('#duel-partner');
    if (sel) currentDex = Number(sel.value) || currentDex;
    return currentDex;
  }

  async function search() {
    const cfg = await G.DuelNet.config();
    if (!cfg || !cfg.enabled) return toast('duel.unavailable');
    if (!cfg.signedIn) return toast('duel.signIn');
    if (!cfg.allowed) return toast(cfg.reason === 'profile-required' ? 'duel.signIn' : 'duel.unavailable');
    show('search');
    q('[data-act=wait]').hidden = true;
    q('[data-el=search-title]').textContent = G.L('duel.searching');
    q('[data-el=search-note]').textContent = '';
    G.DuelNet.search(dexNow());
  }

  /* Owner 05.11: the host can copy the invitation code, the way the co-op lobby does. Both labels are the co-op ones,
     which every catalog already carries (coop.ui.copy / coop.ui.copied), so no duel.* key is added. The code is taken
     from the room the server returned, never from the DOM text, and a refused or missing clipboard falls back to a toast
     with the code itself so it can still be retyped. */
  async function copyCode(code) {
    const text = String(code == null ? '' : code).replace(/\s+/g, '');
    if (!text) return;
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('no clipboard');
      await navigator.clipboard.writeText(text);
      G.UI.toast(G.L('coop.ui.copied'), 3000);
    } catch (e) {
      G.UI.toast(G.L('coop.ui.code') + ': ' + text, 9000);
    }
  }

  async function invite() {
    const cfg = await G.DuelNet.config();
    if (!cfg || !cfg.enabled) return toast('duel.unavailable');
    if (!cfg.signedIn) return toast('duel.signIn');
    const room = await G.DuelNet.invite(dexNow());
    if (!room) return;
    show('search');
    q('.duel-spin').classList.add('hidden');
    q('[data-el=search-title]').textContent = G.L('duel.roomTitle');
    q('[data-el=timer]').innerHTML = `<b class="duel-code">${esc(room.code)}</b>` +
      `<button type="button" class="btn duel-btn duel-copy" data-act="copy">${esc(G.L('coop.ui.copy'))}</button>`;
    q('[data-act=copy]').onclick = () => { copyCode(room.code); };
    q('[data-el=search-note]').textContent = G.L('duel.roomHint');
    q('[data-act=cancel]').textContent = G.L('duel.cancel');
  }

  async function joinByCode() {
    const code = (q('#duel-code').value || '').trim().toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(code)) return toast('duel.codePlaceholder');
    show('search');
    q('[data-el=search-title]').textContent = G.L('duel.searching');
    q('[data-el=search-note]').textContent = '';
    await G.DuelNet.join(code, dexNow());
  }

  async function cancelSearch() {
    await G.DuelNet.cancel();
    resetSearchScreen();
    show('find');
  }

  function resetSearchScreen() {
    q('.duel-spin') && q('.duel-spin').classList.remove('hidden');
    q('[data-el=search-note]').textContent = '';
    q('[data-el=timer]').textContent = '';
    q('[data-act=wait]').hidden = true;
    q('[data-act=cancel]').textContent = G.L('duel.cancel');
  }

  function showFound(match) {
    show('found');
    q('[data-el=opp-name]').textContent = match.opponent ? match.opponent.name : '';
    const mon = match.opponent && G.DEX_BY[match.opponent.dex];
    q('[data-el=opp-mon]').textContent = mon ? mon.name : '';
    const own = G.DEX_BY[dexNow()];
    q('[data-el=you-name]').textContent = (G.Server && G.Server.me && G.Server.me.player && G.Server.me.player.nick) || '';
    q('[data-el=you-mon]').textContent = own ? own.name : '';
  }

  function startCountdown(info) {
    inMatch = true;
    q('.duel-x').hidden = true;
    const until = Date.now() + Math.max(0, Number(info.waitMs) || 0);
    if (countdownTimer) clearInterval(countdownTimer);
    const step = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      q('[data-el=count]').textContent = G.L('duel.startingIn', left);
    };
    step();
    countdownTimer = setInterval(step, 250);
  }

  function onStarted() {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = null;
    if (root) root.classList.add('hidden');       // the match owns the screen: close even though inMatch blocks the X
    G.DuelHUD.show(true);
    G.DuelHUD.setOwn(Date.now());
    if (hudTimer) clearInterval(hudTimer);
    hudTimer = setInterval(() => G.DuelHUD.tick(Date.now()), 1000);
  }

  function showResult(result) {
    build();
    inMatch = false;
    if (countdownTimer) clearInterval(countdownTimer);
    G.DuelHUD.show(false);
    if (hudTimer) clearInterval(hudTimer);
    hudTimer = null;
    const outcome = result.outcome === 'win' ? 'duel.win' : result.outcome === 'draw' ? 'duel.draw' : 'duel.loss';
    q('[data-el=outcome]').textContent = G.L(outcome);
    q('[data-el=outcome]').className = 'duel-outcome ' + result.outcome;
    q('[data-el=reason]').textContent = G.L('duel.reason.' + (result.reason || 'draw'));
    q('[data-el=you-points]').textContent = G.L('duel.yourPoints', result.youPoints | 0);
    q('[data-el=opp-points]').textContent = G.L('duel.opponentPoints', result.opponentPoints | 0);
    const clock = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    q('[data-el=you-time]').textContent = clock(result.youEndT);
    q('[data-el=opp-time]').textContent = clock(result.opponentEndT);
    q('[data-el=no-loot]').textContent = G.L('duel.noLoot');
    const ratingEl = q('[data-el=rating]');
    ratingEl.textContent = '';
    if (result.ratingDelta != null) {
      const signed = G.DuelNet.signedDelta(result.ratingDelta);
      G.DuelNet.board('season').then(board => {
        const points = board.me ? board.me.points : null;
        ratingEl.textContent = points == null ? G.L('duel.rating') + ' ' + signed : G.L('duel.ratingDelta', points, signed);
      }).catch(() => { ratingEl.textContent = G.L('duel.rating') + ' ' + signed; });
    }
    openPanel();
    show('result');
  }

  function again() {
    G.DuelNet.reset();
    resetSearchScreen();
    show('find');
  }

  function toMenu() {
    G.DuelNet.reset();
    if (G.Game && G.Game.state !== 'ui' && G.Game.state !== 'over') G.Game.quit();
    close();
    if (G.Flow && G.Flow.goMenu) G.Flow.goMenu();
  }

  function toast(key) { if (G.UI && G.UI.toast) G.UI.toast(G.L(key), 2600); }

  function openPanel() {
    build();
    root.classList.remove('hidden');
  }

  function open() {
    build();
    openPanel();
    let seen = false;
    try { seen = localStorage.getItem('ps.duelRules') === '1'; } catch (e) { /* ignored */ }
    if (!seen) return show('rules');
    show('find');
  }

  function close() {
    if (!root) return;
    if (inMatch) return;                       // the match owns the screen until its result
    root.classList.add('hidden');
  }

  function bind() {
    if (bound) return;
    bound = true;
    G.DuelNet.on('searching', info => {
      show('search');
      q('.duel-spin').classList.remove('hidden');
      q('[data-el=search-title]').textContent = G.L('duel.searching');
      q('[data-el=search-note]').textContent = '';
      const started = info.since;
      if (countdownTimer) clearInterval(countdownTimer);
      countdownTimer = setInterval(() => {
        const s = Math.max(0, Math.floor((Date.now() - started) / 1000));
        q('[data-el=timer]').textContent = s + 's';
      }, 500);
    });
    G.DuelNet.on('long', () => {
      q('[data-el=search-title]').textContent = G.L('duel.noOpponents');
      q('[data-act=wait]').hidden = false;
    });
    G.DuelNet.on('expired', () => { resetSearchScreen(); show('find'); toast('duel.searchExpired'); });
    G.DuelNet.on('found', match => showFound(match));
    G.DuelNet.on('countdown', info => startCountdown(info));
    G.DuelNet.on('started', onStarted);
    G.DuelNet.on('opponent', opp => { G.DuelHUD.setOpponent(opp); G.DuelHUD.setOwn(Date.now()); });
    G.DuelNet.on('result', result => showResult(result));
    G.DuelNet.on('left', info => showLeft(info));
    G.DuelNet.on('out', info => showLeft({ ...info, out: true }));
    G.DuelNet.on('error', e => {
      resetSearchScreen();
      show(inMatch ? 'result' : 'find');
      const key = e.status === 401 ? 'duel.signIn' : e.code === 'version' ? 'duel.updateRequired' : e.code === 'code-expired' ? 'duel.codeExpired' : e.status === 403 ? 'duel.unavailable' : 'duel.error';
      toast(key);
    });
    // A failed request no longer marks the opponent stale: the HUD judges the link from G.DuelNet.state.sendFailures / lastReplyAt.
  }

  return {
    init() { build(); bind(); },
    open() { bind(); open(); },
    close,
    showResult,
    get screen() { return screen; },
    get isOpen() { return !!root && !root.classList.contains('hidden'); },
    get dex() { return currentDex; }
  };
})();
