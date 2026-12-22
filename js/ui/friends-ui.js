/* 1.3 friends (G.FriendListUI; G.FriendsUI is the older peer-to-peer list, off in PokéTide): Menu → Friends (list of up to 100, requests, add by nickname, own link), "Add friend" on profiles, friend
   requests at the top of Mail and the Friends tab of the leaderboard (drawn by online-ui.js). No chat. */
G.FriendListUI = (() => {
  const $ = G.UI.$;
  const esc = s => G.OnlineUI.esc(s);
  const err = code => { const k = 'friends.err.' + code; const t = G.L(k); return t === k ? G.L('online.offline') : t; };

  /* "Played 3 h ago" from players.last_seen, which the server moves at most once an hour. */
  function seen(ms) {
    if (!ms) return G.L('friends.seenNever');
    const h = Math.floor((Date.now() - ms) / 3600000);
    return h < 1 ? G.L('friends.seenNow') : h < 48 ? G.L('friends.seenHours', h) : G.L('friends.seenDays', Math.floor(h / 24));
  }
  const who = (p, size = 32) => `${G.OnlineUI.avatar(p.avatarDex || p.lastPartner, p.avatarDex ? p.avatarShiny : false, p.frame, size, p.avatarArt)}<div class="fr-name"><b translate="no">${esc(p.nick)}</b>`;

  async function add(nick) {
    const r = await G.Server.friendAdd(nick);
    if (r.ok) { G.UI.toast(G.L(r.body.status === 'friends' ? 'friends.now' : 'friends.sent', nick), 3500); await G.Server.refresh(true); return true; }
    G.UI.toast(err(r.body && r.body.error), 3500);
    return false;
  }

  /* Request rows for Mail and the Friends window. */
  function requestRows(list) {
    return list.map(p => `<div class="on-gift panel fr-req"><div class="fr-who">${who(p)}<small>${esc(new Date(p.at).toLocaleDateString(G.I18n.locale()))}</small></div></div>
      <div class="row fr-acts"><button class="btn small gold" data-fa="${p.id}">${esc(G.L('friends.accept'))}</button><button class="btn small ghost" data-fd="${p.id}">${esc(G.L('friends.decline'))}</button></div></div>`).join('');
  }
  function wireRequests(root, after) {
    root.querySelectorAll('[data-fa],[data-fd]').forEach(b => { b.onclick = async () => {
      b.disabled = true;
      const accept = !!b.dataset.fa, r = await G.Server.friendAnswer(b.dataset.fa || b.dataset.fd, accept ? 'accept' : 'decline');
      if (!r.ok) G.UI.toast(err(r.body && r.body.error), 3500);
      await G.Server.refresh(true); after();
    }; });
  }

  async function open() {
    G.OnlineUI.open(G.L('friends.title'), `<div class="row wrap on-acts fr-add"><input class="field" id="fr-nick" maxlength="16" placeholder="${esc(G.L('friends.addPlaceholder'))}" translate="no" autocomplete="off" spellcheck="false">
      <button class="btn small gold" id="fr-send">${esc(G.L('friends.send'))}</button><button class="btn small" id="fr-link">${esc(G.L('friends.myLink'))}</button></div>
      <div id="fr-body"><p class="sub">${esc(G.L('online.loading'))}</p></div><p class="note">${esc(G.L('friends.noChat'))}</p>`);
    if (!G.Server.on) { $('fr-body').innerHTML = `<p class="sub">${esc(G.L('friends.signIn'))}</p>`; $('fr-send').disabled = true; $('fr-link').disabled = true; return; }
    $('fr-send').onclick = async () => { const n = $('fr-nick').value.trim(); if (n && await add(n)) open(); };
    $('fr-nick').onkeydown = e => { if (e.key === 'Enter') $('fr-send').click(); };
    $('fr-link').onclick = () => { const me = G.Server.me && G.Server.me.player; if (me) G.OnlineUI.share(me.nick); };
    const r = await G.Server.friends();
    if (!$('fr-body')) return;
    if (!r.ok) { $('fr-body').innerHTML = `<p class="sub">${esc(err(r.body && r.body.error))}</p>`; return; }
    const d = r.body;
    $('fr-body').innerHTML = (d.incoming.length ? `<h3>${esc(G.L('friends.incoming'))}</h3>${requestRows(d.incoming)}` : '') +
      `<h3>${esc(G.L('friends.list', d.friends.length, d.max))}</h3>` +
      (d.friends.length ? `<div class="fr-list">${d.friends.map(p => `<div class="fr-row"><div class="fr-who">${who(p)}
          <small>${esc(seen(p.lastSeen))} · ${esc(p.weekTime ? G.L('friends.week', G.U.mmss(p.weekTime)) : G.L('friends.weekNone'))}</small></div></div>
          <div class="row wrap fr-acts"><button class="btn small" data-fp="${esc(p.nick)}">${esc(G.L('friends.profile'))}</button>
          ${G.TradeUI ? `<button class="btn small gold" data-ft="${esc(p.nick)}">${esc(G.L('trade.offer'))}</button>` : ''}
          <button class="btn small ghost" data-fr="${esc(p.nick)}">${esc(G.L('friends.remove'))}</button></div></div>`).join('')}</div>`
        : `<p class="sub">${esc(G.L('friends.empty'))}</p>`) +
      (d.outgoing.length ? `<h3>${esc(G.L('friends.outgoing'))}</h3><p class="sub" translate="no">${d.outgoing.map(o => esc(o.nick)).join(', ')}</p>` : '');
    wireRequests($('fr-body'), open);
    $('fr-body').querySelectorAll('[data-fp]').forEach(b => { b.onclick = () => G.OnlineUI.openProfile(b.dataset.fp); });
    $('fr-body').querySelectorAll('[data-ft]').forEach(b => { b.onclick = () => G.TradeUI.openOffer(b.dataset.ft); });
    $('fr-body').querySelectorAll('[data-fr]').forEach(b => { b.onclick = async () => {
      if (!confirm(G.L('friends.removeConfirm', b.dataset.fr))) return;
      await G.Server.friendRemove(b.dataset.fr); open();
    }; });
  }

  /* Friend requests at the top of Mail. */
  async function intoMail(box, reopen) {
    if (!G.Server.on || !(G.Server.me && G.Server.me.friendReq)) return;
    const r = await G.Server.friends();
    if (!r.ok || !r.body.incoming.length || !box.isConnected) return;
    box.insertAdjacentHTML('afterbegin', `<h3>${esc(G.L('friends.incoming'))}</h3>${requestRows(r.body.incoming)}`);
    wireRequests(box, reopen);
  }

  function init() {
    const b = document.querySelector('#scr-menu [data-go=friendlist]');
    if (!b) return;
    if (!b.querySelector('.mi-ico')) b.insertAdjacentHTML('afterbegin', `<span class="mi-ico">${G.Icons.html('friends', 26)}</span>`);
    b.onclick = open;
    G.Server.listen(() => { b.style.display = G.Server.on ? '' : 'none'; });
  }
  return { init, open, add, intoMail, seen };
})();
