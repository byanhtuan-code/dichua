/* 1.3 daily challenge: Menu → Daily challenge shows today's region and partner, the time to the next challenge, today's top
   and the player's place; "Play" starts the run with no Lab or partner upgrades. The first start of the day (signed in, with a
   nickname) is the ranked attempt; the server decides, so a second tab or device cannot get another try. */
G.DailyUI = (() => {
  const $ = G.UI.$;
  const esc = s => G.OnlineUI.esc(s);
  const left = ms => { const m = Math.max(0, Math.floor(ms / 60000)); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
  let config = null;
  let status = null, statusOwner = null, requestId = 0;
  let claiming = false;
  let viewId = 0, entering = false;
  const entryOwner = () => JSON.stringify([!!G.Cloud.signedIn, G.Server.historyKey(), G.DB.save?.created]);
  const currentView = (view, host, owner) => view === viewId && host === $('dl-body') && host?.isConnected &&
    G.OnlineUI.isOpen && G.Game.state === 'ui' && owner === entryOwner();


  // Read-only gift state in the top bar. Network reads follow menu/account actions, never clock ticks.
  function paintStatus(now = Date.now()) {
    const gift = $('daily-gift');
    if (!gift) return;
    const remaining = left((G.Eco.utcDay(now) + 1) * 86400000 - now);
    const used = Math.max(G.DB.save?.stats?.lastGiftDay ?? -1, G.DB.storedCopy?.stats?.lastGiftDay ?? -1) >= G.Eco.utcDay(now);
    // Wave 2: a round purple-ticket badge with a short caption ("Free", or the time to the next gift); the full sentence
    // stays in the title and the accessible name.
    const key = !navigator.locks?.request ? 'gift.unavailable' : used ? 'gift.tomorrow' : 'gift.claim', full = G.L(key, remaining);
    const caption = key === 'gift.claim' ? G.L('gacha.free') : key === 'gift.tomorrow' ? remaining : '–';
    const html = `<span class="dg-ico">${G.Icons.html('ticket10', 20)}</span><span class="dg-cap">${esc(caption)}</span>`;
    if (gift.dataset.html !== html) { gift.innerHTML = html; gift.dataset.html = html; }
    gift.title = full; gift.setAttribute('aria-label', full);
    gift.classList.toggle('ready', key === 'gift.claim');
    gift.disabled = used || claiming || !G.DB.save || !navigator.locks?.request;
  }

  async function refreshStatus() {
    paintStatus();
    if (!G.Server.on || !G.Server.me?.player || $('topbar')?.classList.contains('hidden')) return;
    const owner = G.Server.me, id = ++requestId;
    const r = await G.Server.daily();
    if (id !== requestId || owner !== G.Server.me) return;
    status = r.status === 200 && r.body?.signedIn === true ? r.body : null;
    statusOwner = owner; paintStatus();
  }

  /* The player's own ranked attempt today. A missing place gets a coarse explanation, never validation details. */
  function myLine(me) {
    if (!me) return '';
    if (!me.finished) return `<p class="sub">${esc(G.L('daily.myStarted'))}</p>`;
    if (me.rank) return `<p class="on-goal">${esc(G.L('daily.myPlace', me.rank, G.U.mmss(me.time)))}</p>`;
    return `<p class="sub">${esc(G.L('daily.myUnlisted', G.U.mmss(me.time)))} ${esc(G.OnlineUI.runRejection(me))}</p>`;
  }

  async function open() {
    const owner = G.Server.me, id = ++requestId, view = ++viewId, entry = entryOwner();
    G.OnlineUI.open(G.L('daily.title'), `<div id="dl-body"><p class="sub">${esc(G.L('online.loading'))}</p></div>`);
    const host = $('dl-body');
    const r = await G.Server.daily();
    if (!currentView(view, host, entry)) return;
    if (r.status !== 200 || !r.body || !r.body.day) { $('dl-body').innerHTML = `<p class="sub">${esc(G.L('online.offline'))}</p>`; return; }
    config = r.body;
    if (id === requestId && owner === G.Server.me) {
      status = config.signedIn === true ? config : null; statusOwner = owner; paintStatus();
    }
    const me = config.me, signed = G.Server.on && G.Server.me && G.Server.me.player;
    const mon = G.DEX_BY[config.partner], region = (G.Regions.BY[config.region] || {}).name || config.region;
    const statusLabel = !G.Server.on ? G.L('daily.guestNote') : !signed ? G.L('online.needNick') : me ? G.L('daily.usedNote') : G.L('daily.rankedNote');
    const mine = myLine(me);
    $('dl-body').innerHTML = `<div class="dl-head">${G.UI.portrait(config.partner, false, 56)}<div>
        <b>${esc(G.L('daily.partner', mon ? mon.name : '#' + config.partner))}</b><span>${esc(G.L('daily.region', region))}</span>
        <small>${esc(G.L('daily.ends', left(config.ends - Date.now())))}</small></div></div>
      <p class="sub">${esc(G.L('daily.text'))}</p><p class="sub">${esc(G.L('daily.reward'))}</p>${mine}
      <p class="note" id="dl-entry-status" role="status">${esc(statusLabel)}</p>
      <button class="btn gold" id="dl-play">${esc(G.L(signed && !me ? 'daily.play' : 'daily.train'))}</button>
      <h3>${esc(G.L('daily.board'))}</h3><div id="dl-board"><p class="sub">${esc(G.L('online.loading'))}</p></div>`;
    // C8 binds the chosen admission mode; native Daily retains the original training fallback.
    const mode = signed && !me ? 'daily-ranked' : 'daily-training';
    $('dl-play').disabled = !signed && G.Server.me?.c8MegaEnabled === true;
    $('dl-play').onclick = () => play(mode, view, host, entry);
    const b = await G.Server.dailyBoard();
    if (!currentView(view, host, entry) || !$('dl-board')) return;
    const rows = (b.body && b.body.rows) || [], myNick = signed && G.Server.me.player.nick;
    $('dl-board').innerHTML = rows.length ? `<table class="on-table"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th scope="col" aria-label="${esc(G.L('boardLabels.avatar'))}"></th><th scope="col">${esc(G.L('board.colPlayer'))}</th><th scope="col" class="num">${esc(G.L('board.colTime'))}</th><th scope="col" class="num">${esc(G.L('boardLabels.knockouts'))}</th></tr></thead><tbody>${rows.slice(0, 10).map(x => `<tr class="${x.nick === myNick ? 'mine' : ''}"><td class="rk">${x.rank}</td>
      <td>${G.OnlineUI.avatar(x.avatarDex || config.partner, x.avatarDex ? x.avatarShiny : false, x.frame, 24, x.avatarArt)}</td><td><a href="#" class="on-plink" data-nick="${esc(x.nick)}" translate="no">${esc(x.nick)}</a></td>
      <td class="num">${G.U.mmss(x.time)}</td><td class="num">${x.kills.toLocaleString(G.I18n.locale())}</td></tr>`).join('')}</tbody></table>`
      : `<p class="sub">${esc(G.L('daily.empty'))}</p>`;
    $('dl-board').querySelectorAll('.on-plink').forEach(a => { a.onclick = e => { e.preventDefault(); G.OnlineUI.openProfile(a.dataset.nick); }; });
  }

  async function play(mode, view, host, owner) {
    if (entering || !config || !currentView(view, host, owner)) return;
    if (!['daily-ranked', 'daily-training'].includes(mode)) return;
    entering = true; $('dl-play').disabled = true;
    const refusal = () => {
      const note = $('dl-entry-status');
      if (note) note.textContent = G.L(G.C8MegaClaims?.current?.record?.disabled === 'ranked-unavailable' ? 'daily.usedNote' : 'online.offline');
    };
    try {
      if (G.Server.me?.c8MegaEnabled !== true) {
        let ranked = false;
        if (G.Server.on && G.Server.me?.player) {
          const response = await G.Server.dailyStart();
          if (!currentView(view, host, owner)) return;
          // Match native 1.40: an exhausted or refused ranked attempt starts practice with the displayed challenge.
          if (response.ok && response.body?.ranked === true && response.body.config?.day === response.body.day) config = response.body.config;
          ranked = !!(response.ok && response.body?.ranked === true && response.body.day === config.day);
          if (ranked && status?.day === config.day) status = { ...status, me: { started: true } };
        }
        paintStatus(); G.OnlineUI.close();
        G.UI.toast(G.L(ranked ? 'daily.rankedStart' : 'daily.training'), 3500);
        G.Game.startRun(null, { daily: { config, ranked } });
        return;
      }
      if (!G.Server.on || !G.Server.me?.player) { refusal(); return; }
      if (!G.C8MegaClaims?.beginDaily || !G.C8MegaClaims?.dailyRun) { refusal(); return; }
      const token = await G.C8MegaClaims.beginDaily(mode);
      // Server.refresh replaces profile objects on the same account; bind stable identity, line and this menu view.
      if (!currentView(view, host, owner)) return;
      const daily = token && G.C8MegaClaims.dailyRun(token);
      if (!daily) { refusal(); return; }
      if (daily.ranked && status?.day === daily.config.day) status = { ...status, me: { started: true } };
      paintStatus();
      G.OnlineUI.close();
      G.UI.toast(G.L(daily.ranked ? 'daily.rankedStart' : 'daily.training'), 3500);
      G.Game.startRun(null, { daily });
    } catch (e) { if (currentView(view, host, owner)) refusal(); }
    finally { entering = false; if (currentView(view, host, owner)) $('dl-play').disabled = false; }
  }

  /* Run summary: the ranked attempt is closed on the server once; a clean result brings the ticket. */
  async function afterRun(daily, res) {
    const box = $('over-rank');
    if (!box) return;
    if (!daily.ranked) { box.innerHTML = `<p class="sub">${esc(G.L('daily.training'))}</p>`; return; }
    if (!res) { box.innerHTML = `<p class="sub">${esc(G.OnlineUI.runRejection(null))}</p>`; return; }
    const r = await G.Server.dailyFinish({ day: daily.config.day, ...res });
    if (!r.ok || !r.body?.listed) { box.innerHTML = `<p class="sub">${esc(r.status === 200 ? G.OnlineUI.runRejection(r.body) : G.L('online.offline'))}</p>`; return; }
    if (r.body.reward) G.OnlineUI.grant(r.body.reward);
    box.innerHTML = `<div class="on-rank"><b>${esc(G.L('daily.done', r.body.me ? r.body.me.rank : '?'))}</b></div>`;
  }

  function init() {
    const bar = $('topbar');
    if (bar && !$('daily-gift')) {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'css/quick-status.css'; document.head.append(css);
      const gift = document.createElement('button'); gift.id = 'daily-gift'; gift.type = 'button'; gift.className = 'btn small';
      bar.prepend(gift);
      gift.onclick = async () => {
        if (claiming) return;
        claiming = true; paintStatus();
        try {
          const result = await G.Eco.claimDailyGift();
          G.UI.toast(G.L('gift.' + result)); G.UI.refreshCoins();
        } catch (e) { G.UI.toast(G.L('gift.storage')); }
        finally { claiming = false; paintStatus(); }
      };
      paintStatus();
      setInterval(() => { if (!document.hidden && !bar.classList.contains('hidden')) paintStatus(); }, 1000);
      G.Server.listen(() => { status = null; statusOwner = null; ++requestId; refreshStatus(); });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) paintStatus(); });
    }
    const b = document.querySelector('#scr-menu [data-go=daily]');
    if (!b) return;
    if (!b.querySelector('.mi-ico')) b.insertAdjacentHTML('afterbegin', `<span class="mi-ico">${G.Icons.html('clock', 26)}</span>`);
    b.onclick = open;
    const show = () => { b.style.display = G.Cloud.available ? '' : 'none'; };
    show(); G.Server.listen(show);
  }
  return { init, open, afterRun, myLine, paintStatus, refreshStatus, get config() { return config; } };
})();
