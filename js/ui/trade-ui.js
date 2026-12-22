/* 1.3 trades: Menu → Trade (incoming, outgoing, history) and the offer window with two columns, I give / I get.
   Copies follow the 1.0 hotfix and 1.6 stars: n = got - out - used per species (shiny counted apart); only species with n >= 2 can be offered and
   legendary or mythical ones never. The server checks everything again and does the swap; this screen only prepares it. */
G.TradeUI = (() => {
  const $ = G.UI.$;
  const esc = s => G.OnlineUI.esc(s);
  const MAX = 3;
  let tab = 'in', draft = null, epoch = 0;
  // 1.41.9c TRADE_SHINY (server-driven, off by default): list the last shiny copy as locked instead of hiding it.
  // The flag never reaches the copy counters or the request; the server still refuses a last-copy offer.
  // shinyKnown separates "the server said off" from "no response yet", so the flag is read once before the first
  // window opens and the flag-off screen is built by the same code as before.
  let shinyLast = false, shinyKnown = false;

  // Free copies: the shared counter also subtracts recycled copies, so the trade screen offers exactly what the
  // server accepts (n = got - out - used - rec, PC-1).
  const copies = (save, dex, shiny) => G.Copies.of(save, dex, shiny);
  /* Own species that can be offered: n >= 2 and not legendary. With shinyLast, a shiny with n === 1 is listed too,
     marked last, so the window can explain why it stays instead of silently omitting it. */
  function mine() {
    const s = G.DB.save, out = [];
    for (const shiny of [false, true]) for (const d of Object.keys((shiny ? s.shiny : s.owned) || {}).map(Number)) {
      const p = G.DEX_BY[d]; if (!p || p.leg || G.Copies.isFavorite(s, d)) continue;   // a favorite is never offered
      const n = copies(s, d, shiny);
      if (n >= 2) out.push(shinyLast && shiny ? { dex: d, shiny, n, last: false } : { dex: d, shiny, n });
      else if (shinyLast && shiny && n === 1) out.push({ dex: d, shiny, n, last: true });
    }
    return out.sort((a, b) => a.dex - b.dex || a.shiny - b.shiny);
  }
  const key = x => x.dex + (x.shiny ? 's' : '');
  const item = (x, on) => {
    const locked = !!x.last, title = G.DEX_BY[x.dex].name + (locked ? ' · ' + G.L('trade.shinyLast') : '');
    return `<button class="tr-mon ${on ? 'on' : ''} ${x.shiny ? 'sh' : ''}${locked ? ' lock' : ''}" data-k="${key(x)}"${locked ? ' aria-disabled="true" style="opacity:.55;cursor:not-allowed"' : ''} title="${esc(title)}">
    ${G.UI.portrait(x.dex, x.shiny, 40)}<small translate="no">${esc(G.DEX_BY[x.dex].name)}${x.shiny ? ' ★' : ''}</small>${G.UI.stars(G.DEX_BY[x.dex].rarity, 9)}${x.n ? `<i>×${x.n}</i>` : ''}</button>`;
  };
  const line = list => list.map(x => `<span class="tr-chip">${G.UI.portrait(x.dex, x.shiny, 24)}<span translate="no">${esc(G.DEX_BY[x.dex] ? G.DEX_BY[x.dex].name : '#' + x.dex)}${x.shiny ? ' ★' : ''}</span></span>`).join('');
  const err = code => { try { return G.L('trade.err.' + code); } catch (e) { return G.L('online.offline'); } };

  /* The offer window. parent: id of the offer this one answers (counter-offer). */
  async function openOffer(nick, parent = 0, give = [], want = []) {
    const my = ++epoch;                 // a newer list, offer or accept supersedes this operation
    // The flag comes with the trade list; read it once before the first window so the opening screen is final.
    // A failed read keeps the previous known value and leaves the tap as an explicit retry; a failed offerable
    // read never turns a server-side ON into OFF.
    if (!shinyKnown && G.Server.on) {
      const t = await G.Server.trades();
      if (my !== epoch || !G.Server.on) return;
      if (!t.ok) { G.UI.toast(G.L('online.offline'), 3500); return; }
      shinyLast = t.body.shinyLast === true; shinyKnown = true;
    }
    draft = { nick, parent, give: new Set(give.map(key)), want: new Set(want.map(key)), theirs: [] };
    G.OnlineUI.open(G.L(parent ? 'trade.counterTitle' : 'trade.offerTitle', nick), `<p class="sub">${esc(G.L(shinyLast ? 'trade.rulesShiny' : 'trade.rules'))}</p><div class="tr-cols">
      <div><h3>${esc(G.L('trade.give'))}</h3><div class="tr-grid" id="tr-give"></div></div>
      <div><h3>${esc(G.L('trade.get'))}</h3><div class="tr-grid" id="tr-want"><p class="sub">${esc(G.L('online.loading'))}</p></div></div></div>
      <p class="err" id="tr-msg"></p><button class="btn gold" id="tr-send" disabled>${esc(G.L('trade.send'))}</button>`);
    // The last-shiny note exists only while the flag is on and only next to a locked row; the flag-off screen
    // keeps the exact markup it had before.
    const drawOwn = () => {
      const box = $('tr-give'); if (!box) return;
      const own = mine();
      box.innerHTML = own.length ? own.map(x => item(x, draft.give.has(key(x)))).join('') : `<p class="sub">${esc(G.L('trade.noneMine'))}</p>`;
      const note = $('tr-shiny-note');
      if (own.some(x => x.last)) {
        if (!note) box.insertAdjacentHTML('afterend', `<p class="sub" id="tr-shiny-note">${esc(G.L('trade.shinyLast'))}</p>`);
      } else if (note) note.remove();
    };
    drawOwn();
    // Push first so the server sees this device's copies.
    await G.Cloud.push();
    if (my !== epoch) return;
    const r = await G.Server.offerable(nick);
    // Closing the window or opening another screen while the request was in flight must not write into a
    // detached or reused screen; the operation epoch covers a newer Trade screen, the element check a plain exit.
    if (my !== epoch) return;
    const giveBox = $('tr-give'), wantBox = $('tr-want'), sendBox = $('tr-send');
    if (!giveBox || !wantBox || !sendBox) return;
    if (!r.ok) { wantBox.innerHTML = `<p class="sub">${esc(G.L('online.offline'))}</p>`; return; }
    draft.theirs = r.body.list || [];
    wantBox.innerHTML = draft.theirs.length ? draft.theirs.filter(x => !(G.DEX_BY[x.dex] || {}).leg).map(x => item(x, draft.want.has(key(x)))).join('') : `<p class="sub">${esc(G.L('trade.noneTheirs'))}</p>`;
    const wire = (box, set) => box.querySelectorAll('.tr-mon').forEach(b => { b.onclick = () => {
      // A locked last shiny copy can only be taken out again; it is never added to a fresh offer.
      if (b.getAttribute('aria-disabled') === 'true' && !set.has(b.dataset.k)) return;
      if (set.has(b.dataset.k)) set.delete(b.dataset.k); else if (set.size < MAX) set.add(b.dataset.k); else return;
      b.classList.toggle('on', set.has(b.dataset.k)); check();
    }; });
    wire(giveBox, draft.give); wire(wantBox, draft.want);
    const parse = k => ({ dex: parseInt(k, 10), shiny: k.endsWith('s') });
    let sending = false;
    function check() {
      const g = [...draft.give].map(parse), w = [...draft.want].map(parse);
      // A prefill can point at a copy that stopped being spare after the offer was made (a trade, recycle or
      // star spend elsewhere): the same last-copy rule the server applies must keep Send disabled.
      const own = new Map(mine().map(x => [key(x), x]));
      const theirs = new Map(draft.theirs.filter(x => !(G.DEX_BY[x.dex] || {}).leg).map(x => [key(x), x]));
      const missing = g.some(x => { const it = own.get(key(x)); return !it || it.last; }) ||
        w.some(x => { const it = theirs.get(key(x)); return !it || it.last; });
      const shinyOk = g.filter(x => x.shiny).length === w.filter(x => x.shiny).length;
      const ok = g.length > 0 && g.length === w.length && shinyOk && !missing;
      const send = $('tr-send'), msg = $('tr-msg');
      if (send) send.disabled = sending || !ok;
      if (msg) msg.textContent = !g.length && !w.length ? '' : missing ? G.L('trade.err.lastShiny') : g.length !== w.length ? G.L('trade.err.uneven') : !shinyOk ? G.L('trade.err.shiny') : '';
      return ok;
    }
    check();
    sendBox.onclick = async () => {
      if (sending || !check()) return;
      sending = true; check();
      try {
        const r2 = await G.Server.tradeCreate({ to: nick, parent: parent || undefined, give: [...draft.give].map(parse), want: [...draft.want].map(parse) });
        if (r2.ok) { G.UI.toast(G.L('trade.sent', nick), 3500); tab = 'out'; open(); return; }
        const msg = $('tr-msg');
        if (msg) msg.textContent = r2.body && r2.body.error === 'too-new' ? G.L('trade.wait', r2.body.days, r2.body.runs) : err(r2.body && r2.body.error);
      } finally {
        sending = false; check();
      }
    };
  }

  /* Menu → Trade. */
  async function open() {
    ++epoch;
    G.OnlineUI.open(G.L('trade.title'), `<div class="tabs on-tabs">${[['in', 'trade.incoming'], ['out', 'trade.outgoing'], ['hist', 'trade.history']].map(([k, l]) =>
      `<button class="gen-tab ${tab === k ? 'on' : ''}" data-t="${k}">${esc(G.L(l))}</button>`).join('')}</div><div id="tr-list"><p class="sub">${esc(G.L('online.loading'))}</p></div>
      <div class="row wrap on-acts"><input class="field" id="tr-nick" maxlength="16" placeholder="${esc(G.L('trade.nickPlaceholder'))}" translate="no" style="max-width:200px"><button class="btn small" id="tr-new">${esc(G.L('trade.offer'))}</button></div>`);
    document.querySelectorAll('#scr-online [data-t]').forEach(b => { b.onclick = () => { tab = b.dataset.t; open(); }; });
    $('tr-new').onclick = () => { const n = $('tr-nick').value.trim(); if (n) openOffer(n); };
    if (!G.Server.on) { shinyKnown = false; $('tr-list').innerHTML = `<p class="sub">${esc(G.L('trade.signIn'))}</p>`; return; }
    await G.Cloud.freshen();
    const r = await G.Server.trades();
    if (!r.ok) { shinyKnown = false; $('tr-list').innerHTML = `<p class="sub">${esc(G.L('online.offline'))}</p>`; return; }
    const d = r.body; shinyLast = d.shinyLast === true; shinyKnown = true;
    const list = tab === 'in' ? d.incoming : tab === 'out' ? d.outgoing : d.history;
    const wait = !d.eligible && d.wait ? `<p class="on-goal">${esc(G.L('trade.wait', d.wait.days, d.wait.runs))}</p>` : '';
    const left = t => Math.max(0, Math.ceil((t.expires - Date.now()) / 3600000));
    $('tr-list').innerHTML = wait + (list.length ? list.map(t => `<div class="tr-row"><div class="tr-who"><b translate="no">${esc(t.mine ? t.to : t.from)}</b>
        <small>${esc(t.status === 'open' ? G.L('trade.left', left(t)) : G.L('trade.st.' + t.status))}</small></div>
        <div class="tr-swap"><div>${esc(G.L(t.mine ? 'trade.youGive' : 'trade.theyGive'))}${line(t.give)}</div><div>${esc(G.L(t.mine ? 'trade.youGet' : 'trade.youGive'))}${line(t.want)}</div></div>
        ${t.status === 'open' ? `<div class="row wrap tr-acts">${!t.mine ? `<button class="btn small gold" data-acc="${t.id}">${esc(G.L('trade.accept'))}</button><button class="btn small" data-ctr="${t.id}">${esc(G.L('trade.counter'))}</button>` : ''}
          <button class="btn small ghost" data-dec="${t.id}">${esc(G.L(t.mine ? 'trade.cancel' : 'trade.decline'))}</button></div>` : ''}</div>`).join('')
      : `<p class="sub">${esc(G.L('trade.empty'))}</p>`);
    const find = id => list.find(t => String(t.id) === String(id));
    document.querySelectorAll('#tr-list [data-acc]').forEach(b => { b.onclick = () => accept(find(b.dataset.acc), b); });
    document.querySelectorAll('#tr-list [data-dec]').forEach(b => { b.onclick = async () => { b.disabled = true; await G.Server.tradeAction(b.dataset.dec, 'decline'); open(); }; });
    // A counter-offer starts from the same items, the other way round.
    document.querySelectorAll('#tr-list [data-ctr]').forEach(b => { b.onclick = () => { const t = find(b.dataset.ctr); openOffer(t.from, t.id, t.want, t.give); }; });
  }

  /* Accept: upload this device first, the server swaps, then this device takes the new cloud copy. */
  async function accept(t, b) {
    ++epoch;
    b.disabled = true;
    await G.Cloud.push();
    const r = await G.Server.tradeAction(t.id, 'accept');
    if (r.ok) {
      await G.Cloud.refresh();
      G.UI.toast(G.L('trade.done'), 4000);
      await G.Server.refresh(true);
    } else if (!r.archived) G.UI.toast(r.body && r.body.error === 'too-new' ? G.L('trade.wait', r.body.days, r.body.runs) : err(r.body && r.body.error), 4500);
    open();
  }

  function init() {
    const b = document.querySelector('#scr-menu [data-go=trade]');
    if (!b) return;
    if (!b.querySelector('.mi-ico')) b.insertAdjacentHTML('afterbegin', `<span class="mi-ico">${G.Icons.html('cards', 26)}</span>`);
    b.onclick = open;
    b.style.display = G.Server.on ? '' : 'none';   // local sign-in state is known now: no late pop-in
    G.Server.listen(() => { b.style.display = G.Server.on ? '' : 'none'; });
  }
  return { init, open, openOffer, copies, mine, setShinyLast: v => { shinyLast = v === true; } };
})();
