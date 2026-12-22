/* Leaderboard screen: solo or group, period, friends filter and historical species filter. Show the current user even outside the top entries. Reads are cached for 30 minutes. */
G.RankingUI = (() => {
  const $ = G.UI.$;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let mode = 's', period = 'w', scope = 'all', dex = null;
  let token = 0;

  function init() {
    const dl = $('rk-dl');
    dl.innerHTML = G.DEX.map(p => `<option value="${esc(p.name)}">`).join('');
    $('rk-poke').onchange = () => {
      const v = $('rk-poke').value.trim().toLowerCase();
      const p = G.DEX.find(x => x.name.toLowerCase() === v);
      if (!v) { setDex(null); return; }
      if (!p) { G.UI.toast(G.L('ui.90a298db22')); return; }
      setDex(p.dex);
    };
    $('rk-clear').onclick = () => { $('rk-poke').value = ''; setDex(null); };
    $('rk-mod').onclick = () => G.ModUI.open();
  }

  /* Selecting a species switches to the historical leaderboard. */
  function setDex(d) {
    dex = d;
    if (d && period !== 'a') period = 'a';
    $('rk-clear').classList.toggle('hidden', !d);
    tabs(); load();
  }

  function open() {
    if (!G.SocialUI.needOnline()) return;
    G.UI.show('scr-rank', true);
    if (!G.Social.started) G.Social.start();
    $('rk-mod').classList.toggle('hidden', !G.Ranking.isAdmin());
    tabs();
    load();
  }

  function tabs() {
    const mk = (box, items, cur, set, cls) => {
      box.innerHTML = '';
      for (const [k, label] of items) {
        const b = document.createElement('button');
        b.className = cls + (k === cur ? ' on' : '');
        b.innerHTML = label;
        b.onclick = () => { set(k); tabs(); load(); };
        box.appendChild(b);
      }
    };
    mk($('rk-mode'), [['s', G.L('ui.b07a291ac4', G.Icons.html('user', 16))], ['g', G.L('ui.b5915b7d3b', G.Icons.html('friends', 16))]],
       mode, k => { mode = k; }, 'gen-tab');
    mk($('rk-period'), G.Ranking.PERIODS, period, k => {
      period = k;
      if (k !== 'a' && dex) { dex = null; $('rk-poke').value = ''; $('rk-clear').classList.add('hidden'); }
    }, 'chip');
    mk($('rk-scope'), [['all', G.L('ui.a4114a83f4')], ['friends', G.L('ui.456ccaa11a')]], scope, k => { scope = k; }, 'chip');
  }

  const fmt = t => t >= 3600 ? Math.floor(t / 3600) + ':' + G.U.mmss(t % 3600).padStart(5, '0') : G.U.mmss(t);

  async function load() {
    const my = ++token;
    const list = $('rk-list');
    list.innerHTML = G.L('ui.93da8ac47d');
    $('rk-me').innerHTML = '';
    let rows = [], me = null;
    try {
      [rows, me] = await Promise.all([
        G.Ranking.top(mode, period, dex, scope === 'friends'),
        G.Social.me ? G.Ranking.myRank(mode, period, dex) : Promise.resolve(null)
      ]);
    } catch (e) {
      if (my !== token) return;
      list.innerHTML = G.L('ui.f7090e505c') + esc(e.code || e.message) + ').</p>';
      return;
    }
    if (my !== token) return;
    list.innerHTML = '';
    if (!rows.length) {
      list.innerHTML = G.L('ui.98e49708f9');
    }
    if (rows.length) list.insertAdjacentHTML('beforeend', `<div class="rk-row rk-heading"><span>${esc(G.L('boardLabels.place'))}</span><span>${esc(G.L('boardLabels.partners'))}</span><span>${esc(G.L('boardLabels.playerStats'))}</span><span>${esc(G.L('board.colTime'))}</span><span aria-hidden="true"></span></div>`);
    const uid = G.Social.uid;
    const b = G.Ranking.board(mode, period, dex), done = G.Ranking.reported();
    rows.forEach((r, i) => list.appendChild(rowEl(r, i + 1, r.uids.includes(uid), b, done)));

    // Build the whole localized sentence rather than translating fragments.
    const en = G.I18n.lang === 'en';
    const pn = en ? { d: 'today', w: G.L('ui.dae1e5f83a'), m: G.L('ui.0bd41b4761'), y: G.L('ui.4acfb88754'), a: G.L('ui.241435c774') }[period]
                  : { d: G.L('ui.5aebe3835d'), w: G.L('ui.db8dbe7ed3'), m: G.L('ui.0c90fde1be'), y: G.L('ui.744b660cf8'), a: G.L('ui.f9686dfd6a') }[period];
    const mon = dex ? G.DEX_BY[dex].name : '';
    const where = en ? (mode === 's' ? 'solo' : 'group') + (dex ? G.L('ui.52074386d5') + mon : '')
                     : (mode === 's' ? G.L('ui.f6d4ba098d') : G.L('ui.a2984987c0')) + (dex ? G.L('ui.810451e703') + mon : '');
    $('rk-me').innerHTML = !G.Social.me ? G.L('ui.ae1ec35453')
      : me && me.out ? (en ? G.L('ui.3cb84ab85e', where, pn)
                           : G.L('ui.39932ed8e1', pn, where))
      : me ? (en ? G.L('ui.ecc8854372', where, pn, me.pos, fmt(me.t))
                 : G.L('ui.035a1198a4', pn, where, me.pos, fmt(me.t)))
      : (en ? G.L('ui.66c1ff388a', where, pn) : G.L('ui.dd0d903c9d', pn, where));
  }

  function rowEl(r, pos, mine, b, done) {
    const el = document.createElement('div');
    el.className = 'rk-row' + (mine ? ' mine' : '') + (pos <= 3 ? ' top' + pos : '');
    el.insertAdjacentHTML('beforeend', `<span class="pos">${pos <= 3 ? G.Icons.html('trophy', 20) : ''}${pos}</span>`);
    const mons = document.createElement('span');
    mons.className = 'mons';
    r.dex.forEach((d, i) => { if (G.DEX_BY[d]) mons.appendChild(G.UI.spriteCanvas(d, 44, 40, { scale: 1, shiny: !!r.shiny[i] })); });
    el.appendChild(mons);
    el.insertAdjacentHTML('beforeend',
      G.L('ui.48dbe9d00c', r.names.map((n, i) => `<a href="#" class="plink" data-u="${esc(r.uids[i] || '')}">${esc(n)}</a>`).join(' · '), r.lv || 1, (r.kills || 0).toLocaleString(G.I18n.locale()), fmt(r.t)));
    el.querySelectorAll('.plink').forEach(a => { a.onclick = e => { e.preventDefault(); if (G.TrainerCard) G.TrainerCard.open(a.textContent); else G.ProfileUI.show(a.dataset.u); }; });
    // Report another user's suspicious entry for moderation.
    if (!mine && G.Social.me) {
      const rep = document.createElement('button');
      const sent = done.has(b + '__' + r.id);
      rep.className = 'rk-rep' + (sent ? ' sent' : '');
      rep.title = sent ? G.L('ui.4f90fb1a87') : G.L('ui.714003a527');
      rep.innerHTML = G.Icons.html('flag', 16);
      rep.onclick = async () => {
        if (rep.classList.contains('sent')) { G.UI.toast(G.L('ui.4dbe2394fc')); return; }
        if (!confirm(G.L('ui.eef3b701b6') + r.names.join(', ') + G.L('ui.4320e912fd'))) return;
        rep.classList.add('sent'); rep.title = G.L('ui.4f90fb1a87');
        await G.Ranking.report(b, r);
        G.UI.toast(G.L('ui.73134206ae'));
      };
      el.appendChild(rep);
    } else el.appendChild(document.createElement('span'));
    return el;
  }

  return { init, open };
})();
