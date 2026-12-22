/* T036 Endless mode screens (ops/specs/SPEC-ENDLESS-145-20261117.md): Menu > Endless > owned-partner selection > Start, the
   Continue prompt between waves, and the result box of the run summary (completed waves, time, submission state with a retry
   of the same attempt, never a second score). Same panel and card styles as the Daily challenge; flag endless145 OFF keeps
   the tile hidden and nothing here runs. */
G.EndlessUI = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => G.OnlineUI.esc(s);
  const PARTNER_KEY = 'pt.endless.partner';
  let view = 0, entering = false, pendingOpen = null;

  /* Owned species, by dex number. */
  function owned(save = G.DB.save) {
    return save && save.owned ? Object.keys(save.owned).map(Number).filter(d => Number.isSafeInteger(d) && G.DEX_BY[d]).sort((a, b) => a - b) : [];
  }
  function chosen(list) {
    let d = 0;
    try { d = Number(localStorage.getItem(PARTNER_KEY)) || 0; } catch (e) { d = 0; }
    if (list.includes(d)) return d;
    const own = G.DB.save && G.DB.save.partner;
    return list.includes(own) ? own : list[0] || 0;
  }
  const statusText = () => !G.Cloud?.endless145 ? G.L('endless.practiceNote') : G.EndlessNet.online() ? G.L('endless.rankedNote')
    : !(G.Server && G.Server.on) ? G.L('endless.guestNote') : G.L('online.needNick');
  const clock = ms => G.U.mmss(Math.floor((ms | 0) / 1000));

  function boardHtml(body) {
    const rows = (body && body.rows) || [], myNick = G.Server?.me?.player?.nick;
    if (!rows.length) return `<p class="sub">${esc(G.L('endless.boardEmpty'))}</p>`;
    return `<table class="on-table"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th scope="col" aria-label="${esc(G.L('boardLabels.avatar'))}"></th>
      <th scope="col">${esc(G.L('board.colPlayer'))}</th><th scope="col" class="num">${esc(G.L('endless.colWaves'))}</th><th scope="col" class="num">${esc(G.L('board.colTime'))}</th></tr></thead>
      <tbody>${rows.slice(0, 20).map(x => `<tr class="${x.nick === myNick ? 'mine' : ''}"><td class="rk">${x.rank | 0}</td>
      <td>${G.OnlineUI.avatar(x.avatarDex || x.partner, x.avatarDex ? x.avatarShiny : false, x.frame, 24)}</td><td><a href="#" class="on-plink" data-nick="${esc(x.nick)}" translate="no">${esc(x.nick)}</a></td>
      <td class="num">${x.waves | 0}</td><td class="num">${clock(x.clearMs)}</td></tr>`).join('')}</tbody></table>`
      + (body.me ? `<p class="on-goal">${esc(G.L('endless.myBest', body.me.rank, body.me.waves, clock(body.me.clearMs)))}</p>` : '');
  }

  async function open() {
    if (!G.Endless.enabled()) return;
    const v = ++view;
    G.OnlineUI.open(G.L('menu.endless'), `<div id="en-body"><p class="sub">${esc(G.L('online.loading'))}</p></div>`);
    const list = owned(), host = $('en-body');
    if (!host) return;
    if (!list.length) { host.innerHTML = `<p class="sub">${esc(G.L('endless.noPartner'))}</p>`; return; }
    const pick = chosen(list);
    host.innerHTML = `<div class="dl-head"><span id="en-portrait">${G.UI.portrait(pick, false, 56)}</span><div>
        <label class="duel-field"><span>${esc(G.L('endless.partner'))}</span><select class="field" id="en-partner">${list.map(d =>
          `<option value="${d}"${d === pick ? ' selected' : ''}>${esc(G.DEX_BY[d].name)}</option>`).join('')}</select></label></div></div>
      <p class="sub">${esc(G.L('endless.text'))}</p><p class="sub">${esc(G.L(G.Cloud?.endlessRewards ? 'endless.rewardRules' : 'endless.noRewards'))}</p>
      <p class="sub" id="en-pause-note">${esc(G.L('endless.pauseNote'))}</p>
      <p class="note" id="en-status" role="status">${esc(statusText())}</p>
      <button class="btn gold" id="en-play" type="button">${esc(G.L('endless.start'))}</button>
      ${G.Cloud?.endless145 ? `<h3>${esc(G.L('endless.board'))}</h3><div id="en-board"><p class="sub">${esc(G.L('online.loading'))}</p></div>` : ''}`;
    $('en-partner').onchange = e => {
      const d = Number(e.target.value) || 0;
      try { localStorage.setItem(PARTNER_KEY, String(d)); } catch (err) { /* Storage may be blocked. */ }
      $('en-portrait').innerHTML = G.UI.portrait(d, false, 56);
      pendingOpen = null;
    };
    $('en-play').onclick = () => start(v);
    if (!G.Cloud?.endless145) return;
    G.EndlessNet.resendKept().catch(() => {});
    const b = await G.EndlessNet.board();
    if (v !== view || !$('en-board')) return;
    $('en-board').innerHTML = b.ok ? boardHtml(b.body) : `<p class="sub">${esc(G.L('online.offline'))}</p>`;
    $('en-board').querySelectorAll('.on-plink').forEach(a => { a.onclick = e => { e.preventDefault(); G.OnlineUI.openProfile(a.dataset.nick); }; });
  }

  /* Start: a signed-in player with the server on opens a server attempt first (a lost answer is retried with the same open id). */
  async function start(v) {
    if (entering || v !== view || !$('en-play')) return;
    const partner = Number($('en-partner').value) || 0;
    if (!owned().includes(partner)) return;
    entering = true; $('en-play').disabled = true;
    try {
      let info = { ranked: false, attemptId: null, partner, ...(G.Cloud?.endlessRewards ? { rewards: true } : {}) };
      if (G.EndlessNet.online()) {
        $('en-status').textContent = G.L('endless.opening');
        if (G.EndlessNet.kept()) {
          const resent = await G.EndlessNet.resendKept();
          if (v !== view || !G.OnlineUI.isOpen || !$('en-play') || Number($('en-partner').value) !== partner) return;
          if (resent && !G.EndlessNet.summarySettled(resent)) {
            $('en-status').textContent = G.L('endless.openFailed');
            return;
          }
        }
        pendingOpen = pendingOpen && pendingOpen.partner === partner ? pendingOpen : { id: G.EndlessNet.newOpenId(), partner };
        const r = await G.EndlessNet.open(pendingOpen.id, partner);
        if (v !== view || !G.OnlineUI.isOpen) return;
        if (!r.ok) {
          $('en-status').textContent = G.L(r.status === 200 && r.body && r.body.error === 'partner' ? 'endless.partnerRefused' : 'endless.openFailed');
          if (r.status === 200) pendingOpen = null;
          return;
        }
        pendingOpen = null;
        info = { ranked: true, attemptId: r.body.attemptId, partner, hbMs: r.body.hbMs, ...(r.body.rewards ? { rewards: true } : {}) };
      }
      G.OnlineUI.close();
      G.UI.toast(G.L(info.ranked ? 'endless.rankedStart' : 'endless.practiceStart'), 3000);
      G.Game.startRun(null, { endless: info });
    } finally { entering = false; const b = $('en-play'); if (b) b.disabled = false; }
  }

  // ---------- between waves ----------

  let breakEl = null, onKey = null;
  function showBreak(n, onContinue) {
    hideBreak();
    breakEl = document.createElement('div');
    breakEl.className = 'endless-break'; breakEl.setAttribute('role', 'dialog'); breakEl.setAttribute('aria-live', 'polite');
    const claim = G.Game.endless?.ranked && G.Game.endless.rewards && !G.Endless.run?.wasPaused;
    breakEl.innerHTML = `<b>${esc(G.L('endless.cleared', n))}</b><span>${esc(G.L('endless.next', n + 1))}</span>
      <div class="endless-break-row"><button class="btn gold" type="button" data-act="continue">${esc(G.L('endless.continue'))}</button>
      <button class="btn" type="button" data-act="quit">${esc(G.L(claim ? 'endless.claimQuit' : 'endless.quit'))}</button></div>`;
    const go = () => { hideBreak(); onContinue(); };
    breakEl.querySelector('[data-act=continue]').onclick = go;
    breakEl.querySelector('[data-act=quit]').onclick = () => { if (G.Endless.confirmQuit()) { hideBreak(); G.Game.quitEndless(); } };
    onKey = e => {
      if (G.Game.endless?.rewards && e.target === breakEl?.querySelector('[data-act=quit]')) return;
      if (e.key === 'Enter' && breakEl && G.Game.state === 'playing') { e.preventDefault(); go(); }
    };
    addEventListener('keydown', onKey);
    document.body.appendChild(breakEl);
    breakEl.querySelector('[data-act=continue]').focus?.();
  }
  function hideBreak() {
    if (onKey) removeEventListener('keydown', onKey);
    onKey = null;
    if (breakEl) breakEl.remove();
    breakEl = null;
  }

  // ---------- run summary ----------

  function rewardText(receipt) {
    if (receipt.reason === 'paid') return G.L('endless.rewardPaid', receipt.dust, receipt.t1);
    if (receipt.reason === 'no-waves') return G.L('endless.rewardNoWaves');
    if (receipt.reason === 'daily-cap') return G.L('endless.rewardCap');
    if (['save-unavailable', 'invalid-wallet', 'save-too-large'].includes(receipt.reason)) return G.L('endless.rewardWallet');
    return G.L('endless.rewardUnranked');
  }

  /* The result box of the summary: completed waves and time; a server attempt is ended once, a failure offers a retry. */
  async function afterRun(done, ok) {
    const box = $('over-rank');
    if (!done || !box) return;
    const res = done.result;
    const note = key => `<p class="sub">${esc(G.L(key))}</p>`;
    const line = `<p class="sub">${esc(G.L('endless.summary', res.waves, G.U.mmss(res.clear_s)))}</p>`
      + (done.info.rewards ? '' : note('endless.noRewards'));
    if (!done.info.attemptId) { box.innerHTML = line + (done.info.rewards ? note('endless.rewardRules') : '') + `<p class="sub">${esc(G.L('endless.practice'))}</p>`; return; }
    const send = async () => {
      box.innerHTML = line + `<p class="sub">${esc(G.L(done.info.rewards ? 'endless.rewardPending' : 'endless.submitting'))}</p>`;
      const r = await G.Endless.submit(done);
      if (!box.isConnected) return;
      if (r.ok) {
        const b = r.body;
        const rewardLine = b.receipt ? `<p class="sub">${esc(rewardText(b.receipt))}</p>`
          : done.info.rewards ? note('endless.noRewards') : '';
        // Ranked: the account's place on the board; not ranked (timeline, gaps, or not told why): «not ranked».
        box.innerHTML = line + rewardLine + `<div class="on-rank"><b>${esc(b.ranked && ok && b.best ? G.L('endless.accepted', b.best, b.waves) : b.ranked && ok ? G.L('endless.notListed', b.waves | 0) : G.L('endless.unranked', b.waves | 0))}</b></div>`;
        return;
      }
      if (!r.retry) { box.innerHTML = line + `<p class="sub">${esc(G.L('endless.notCounted'))}</p>`; return; }
      box.innerHTML = line + `<p class="sub">${esc(G.L('endless.submitFailed'))}</p><button class="btn" type="button" id="en-retry">${esc(G.L('endless.retry'))}</button>`;
      $('en-retry').onclick = () => send().catch(() => {});
    };
    await send();
  }

  return { open, start, showBreak, hideBreak, afterRun, owned, get breakOpen() { return !!breakEl; } };
})();
