/* Gengar's Cave: the permanent event hub (Menu → Other group since 1.3.3, a plain entry with the Gengar icon). Tabs: Play (rules and start), Candle Book, Event achievements,
   Board and Prizes. Outside the event window the event tabs are hidden and the hub says "coming soon"; after the end the Book
   and achievements stay open for claims until claimUntil; Board and Prizes (with the Hall of Fame) stay after that. All numbers
   and rewards come from /api/event/state (G.Event).
   Once the event is over (phase after or off) the menu entry turns grey with "Will be back soon". While the account still
   has rewards to take, the cave also offers Claim; the final board stays open to everyone, never a run.
   1.3.3: after the end the cave is the final board (first) and one Claim tab with the Book, night, achievement and place
   blocks while the claim window is open (claimUntil, owner decision 03.11); after it the tab stays only for an unclaimed
   place prize. The other tabs are not shown; their code stays for the next event. */
G.GengarCaveUI = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => G.OnlineUI.esc(s);
  const TABS = ['play', 'book', 'nights', 'ach', 'board', 'prizes'];
  // Event art (art/TASK-ART-12.md, wave 1, accepted 23.10): assets/event-hw26/ui/<name>.png and <name>@2x.png, drawn pixelated.
  // Only names listed here are requested; anything else keeps its CSS stub.
  const ART = new Set([
    ...['play', 'book', 'nights', 'ach', 'board', 'prizes'].map(t => 'hub-tab-' + t),
    'night-card', 'night-card-open', 'night-card-claimed', 'night-card-locked',
    'reward-candles', 'reward-dust', 'reward-title', 'reward-frame', 'reward-avatar', 'egg-dark', 'egg-dark-shiny', 'badge-first-run',
    ...['floor3', 'gengar', 'floor10', 'floor15', 'noheal', 'lit50', 'candles500'].map(a => 'ach-' + a),
    // 1.2 wave 4: the seven hard achievements.
    ...['floor25', 'floor40', 'gengar10', 'noheal10', 'candles3000', 'nights10', 'lit300'].map(a => 'ach-' + a),
    'place-1', 'place-2-3', 'place-4-10', 'place-11-25', 'place-26-100'
  ]);
  const art = (name, w, cls = '', h = w) => ART.has(name)
    ? `<img class="gc-art ${cls}" src="assets/event-hw26/ui/${name}.png" srcset="assets/event-hw26/ui/${name}@2x.png 2x" width="${w}" height="${h}" alt="" aria-hidden="true" draggable="false">` : '';
  /* Reward icons in the order of the reward object: candles, dust, the Dark Egg, title, frame, avatar. */
  const rewardArt = (rw, size) => !rw ? '' : [rw.candles && 'reward-candles', rw.dust && 'reward-dust',
    rw.egg && rw.egg.kind === 'dark' && ((rw.egg.shinyX || 1) > 1 ? 'egg-dark-shiny' : 'egg-dark'), rw.title && 'reward-title', rw.frame && 'reward-frame',
    rw.avatar && 'reward-avatar'].filter(Boolean).map(n => art(n, size, 'gc-rw-ico')).join('');
  // Place badges of the Prizes tab by the row's last place.
  const PLACE_ART = { 1: 'place-1', 2: 'place-2-3', 3: 'place-2-3', 10: 'place-4-10', 25: 'place-11-25', 50: 'place-26-100', 100: 'place-26-100' };
  // Stand-in icons for achievements without art of their own (none since the 1.2 wave 4 art).
  const ACH_ART = {};
  let tab = 'play', serial = 0, claimView = false;

  const left = ms => {
    const m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), hh = Math.floor(m % 1440 / 60), mm = m % 60;
    return d ? G.L('event.leftDays', d, hh) : G.L('event.leftHours', hh, String(mm).padStart(2, '0'));
  };
  // The phase is re-checked against the window, so an answer fetched before the end (an old tab) never keeps the cave live.
  const phase = s => G.Event.phaseOf(s);
  const closed = s => !['live', 'before'].includes(phase(s));
  const claimable = s => phase(s) === 'live' || (phase(s) === 'after' && Date.now() + ((s.now || 0) - (s._at || 0)) < (s.claimUntil || s.end));
  // After the end: the final board and, while there is something to claim, the Claim tab (claim()).
  const tabsFor = s => !closed(s) ? (phase(s) === 'live' ? TABS : ['play']) : phase(s) !== 'after' ? [] : claimView ? ['board', 'claim'] : ['board'];
  const trySay = (key, ...a) => { try { return G.L(key, ...a); } catch (e) { return ''; } };

  async function open(which) {
    if (which && TABS.includes(which)) tab = which;
    G.OnlineUI.open(G.L('event.caveTitle'), `<div class="gc" id="gc"><p class="sub">${esc(G.L('online.loading'))}</p></div>`);
    const s = await G.Event.config(true);
    if (!$('gc')) return;
    // A closed cave keeps its Claim tab for this visit, so taking the last place prize does not drop the tab under the player.
    claimView = phase(s) === 'after' && !!pendingTab(s);
    if (closed(s) && !which) tab = 'board';
    render(s);
  }

  /* The first tab with a reward the account can still take: Book tiers, night cards and achievements until claimUntil,
     place prizes after the end for good. Mirrors the claim buttons of those tabs. */
  function pendingTab(s) {
    const me = s && s.me;
    if (!me) return null;
    if (claimable(s)) {
      const have = me.candles | 0, next = me.nights && me.nights.next;
      if ((s.book || []).some(t => !(me.book || []).includes(t.tier) && have >= t.need)) return 'book';
      if (next && (s.nights || []).some(x => x.night === next)) return 'nights';
      if ((s.ach || []).some(a => me.ach && me.ach[a.id] === 'open')) return 'ach';
    }
    const band = id => (s.prizes || []).some(p => p.id === id);
    if (phase(s) === 'after' && (me.prizes || []).some(p => p && !p.claimed && band(p.id))) return 'prizes';
    return null;
  }

  /* The menu entry: grey with "Will be back soon" while the cave is closed. It stays a button; open() decides what it shows. */
  function tile(s) {
    const b = document.querySelector('[data-go=cave]');
    if (!b) return;
    const off = closed(s), sub = b.querySelector('small');
    b.classList.toggle('gc-closed', off);
    if (sub) { sub.dataset.i18n = off ? 'event.backSoon' : 'event.menuSub'; sub.textContent = G.L(sub.dataset.i18n); }
  }

  function render(s) {
    const root = $('gc');
    if (!root) return;
    const tabs = tabsFor(s);
    if (!tabs.length) {
      root.innerHTML = `<div class="gc-head"><div><b>${esc(G.L('event.name'))}</b></div></div>
        <div class="gc-body gc-closed-note"><p class="sub">${esc(G.L(s.offline ? 'online.offline' : 'event.backSoon'))}</p></div>`;
      return;
    }
    if (!tabs.includes(tab)) tab = tabs[0];
    root.innerHTML = `<div class="gc-head"><div><b>${esc(G.L('event.name'))}</b>
        <small>${esc(status(s))}</small></div>${s.me ? `<span class="gc-candles" title="${esc(G.L('event.candlesHint'))}"><i class="gc-candle-ico" aria-hidden="true"></i>${(s.me.candles | 0).toLocaleString(G.I18n.locale())}</span>` : ''}</div>
      <div class="tabs gc-tabs" role="tablist"${tabs.length > 1 ? '' : ' hidden'}>${tabs.map(k => `<button class="gen-tab ${k === tab ? 'on' : ''}" role="tab" aria-selected="${k === tab}" data-gc-tab="${k}">${art('hub-tab-' + (k === 'claim' ? 'book' : k), 32, 'gc-tab-ico')}<span>${esc(G.L(k === 'claim' ? 'event.claim' : 'event.tab.' + k))}</span></button>`).join('')}</div>
      <div class="gc-body" id="gc-body"></div>`;
    root.querySelectorAll('[data-gc-tab]').forEach(b => { b.onclick = () => { tab = b.dataset.gcTab; render(G.Event.state || s); }; });
    ({ play, book, nights, ach, board, prizes, claim })[tab](s, $('gc-body'));
  }

  function status(s) {
    const now = Date.now() + ((s.now || 0) - (s._at || 0));
    if (phase(s) === 'live') return G.L('event.endsIn', left(s.end - now));
    if (phase(s) === 'before') return G.L('event.startsIn', left(s.start - now));
    if (phase(s) === 'after') return claimable(s) ? G.L('event.claimUntil', left((s.claimUntil || s.end) - now)) : G.L('event.over');
    return G.L(s.offline ? 'online.offline' : 'event.soon');
  }

  // ---------- Play ----------

  function play(s, body) {
    const live = phase(s) === 'live', signed = G.Server.on && G.Server.me && G.Server.me.player;
    const note = !live ? '' : !G.Server.on ? G.L('event.guestNote') : !signed ? G.L('online.needNick') : G.L('event.rankedNote');
    const best = s.me && s.me.best && s.me.best.floors ? `<p class="on-goal">${esc(G.L('event.myBest', s.me.best.floors, G.U.mmss(s.me.best.time || 0), s.me.best.rank || '—'))}</p>` : '';
    // Task 12: the first listed run of the game day doubles its candles; the server says whether it is used today.
    const first = live && s.me && s.me.firstRun ? `<p class="on-goal gc-first">${art('badge-first-run', 16)}${esc(G.L(s.me.firstRun.used ? 'event.firstRun.used' : 'event.firstRun.on'))}</p>` : '';
    body.innerHTML = `<div class="gc-rules"><p>${esc(G.L(live ? 'event.text' : 'event.soonText'))}</p>
      ${live ? `<ul><li>${esc(G.L('event.rule.floors'))}</li><li>${esc(G.L('event.rule.dark'))}</li><li>${esc(G.L('event.rule.terms'))}</li><li>${esc(G.L('event.rule.candles'))}</li></ul>` : ''}</div>
      ${best}${first}${note ? `<p class="note">${esc(note)}</p>` : ''}
      ${live ? `<button class="btn gold" id="gc-play">${esc(G.L(signed ? 'event.play' : 'event.train'))}</button>` : ''}`;
    if ($('gc-play')) $('gc-play').onclick = () => start(s);
  }

  let starting = false;
  async function start(s) {
    if (starting) return;
    starting = true;
    const btn = $('gc-play'); if (btn) btn.disabled = true;
    try {
      let info = { ranked: false, seed: Math.floor(Math.random() * 1e6), region: (s.mode && s.mode.region) || null };
      if (G.Server.on && G.Server.me && G.Server.me.player) {
        const r = await G.Event.startRun();
        if (r.status === 200 && r.body && r.body.ok === false) {
          G.UI.toast(G.L(r.body.error === 'too-often' ? 'event.tooOften' : 'event.closed'), 3500);
          if (btn) btn.disabled = false;
          if (r.body.error === 'inactive') render(await G.Event.config(true));
          return;
        }
        if (r.ok && r.body.ranked && r.body.runId) info = { ranked: true, runId: String(r.body.runId), seed: r.body.seed | 0, region: r.body.region || info.region, startedAt: r.body.startedAt };
        else if (r.status !== 200) G.UI.toast(G.L('event.offlineTraining'), 3500);
      }
      if (!info.region || !(G.Regions.BY && G.Regions.BY[info.region])) info.region = 'kanto';
      G.OnlineUI.close();
      G.UI.toast(G.L(info.ranked ? 'event.rankedStart' : 'event.training'), 3500);
      G.Game.startRun(null, { event: info });
    } finally { starting = false; }
  }

  // ---------- Candle Book ----------

  function book(s, body) {
    const me = s.me, have = me ? me.candles | 0 : 0, open = claimable(s);
    const list = (s.book || []).slice().sort((a, b) => a.tier - b.tier);
    if (!list.length) { body.innerHTML = `<p class="sub">${esc(G.L('event.soon'))}</p>`; return; }
    const top = list[list.length - 1].need || 1;
    body.innerHTML = `${me ? '' : `<p class="note">${esc(G.L('event.signInClaim'))}</p>`}
      <div class="gc-meter" role="progressbar" aria-valuemin="0" aria-valuemax="${top}" aria-valuenow="${Math.min(have, top)}"><i style="width:${Math.min(100, have / top * 100).toFixed(1)}%"></i></div>
      <ol class="gc-book">${list.map(t => {
        const got = me && (me.book || []).includes(t.tier), ready = me && !got && have >= t.need;
        return `<li class="gc-tier ${got ? 'got' : ready ? 'ready' : ''}"><span class="gc-tier-n">${t.tier}</span>
          <span class="gc-tier-need"><i class="gc-candle-ico" aria-hidden="true"></i>${(t.need | 0).toLocaleString(G.I18n.locale())}</span>
          <span class="gc-tier-rw">${rewardArt(t.reward, 32)}${esc(G.Event.rewardText(t.reward))}</span>
          ${got ? `<span class="gc-done">${esc(G.L('event.got'))}</span>` : ready && open ? `<button class="btn small gold" data-gc-book="${t.tier}">${esc(G.L('event.claim'))}</button>` : ''}</li>`;
      }).join('')}</ol>`;
    wireClaims(body, '[data-gc-book]', b => ['book', Number(b.dataset.gcBook)]);
  }

  // ---------- Night calendar (task 12) ----------

  /* Ten night cards: claimed, open today (the next one, if none was taken this game day), waiting for tomorrow, locked. */
  function nights(s, body) {
    const me = s.me, list = (s.nights || []).slice().sort((a, b) => a.night - b.night), open = claimable(s);
    if (!list.length) { body.innerHTML = `<p class="sub">${esc(G.L('event.soon'))}</p>`; return; }
    const st = me && me.nights ? me.nights : { claimed: 0, today: false, next: null };
    const state = n => n <= st.claimed ? 'claimed' : me && open && n === st.next ? 'open' : 'locked';
    const foot = !me ? G.L('event.nights.signIn') : st.claimed >= list.length ? G.L('event.nights.done') : st.today ? G.L('event.nights.tomorrow') : '';
    body.innerHTML = `<p class="sub">${esc(G.L('event.nights.text'))}</p>${foot ? `<p class="note">${esc(foot)}</p>` : ''}
      <ol class="gc-nights">${list.map(x => {
        const k = state(x.night);
        // Card art 96×128 in four states; the reward sits in the art's safe zone (x20 y32 w56 h64), the number in x34 y113 w28 h7.
        const card = 'night-card' + (k === 'claimed' ? '-claimed' : k === 'open' ? '-open' : x.night > st.claimed + 1 ? '-locked' : '');
        return `<li class="gc-night ${k}"><span class="gc-ncard">${art(card, 96, 'gc-ncard-bg', 128)}
            <span class="gc-ncard-rw">${rewardArt(x.reward, 32)}</span><span class="gc-ncard-n">${x.night}</span></span>
          <b>${esc(G.L('event.nights.night', x.night))}</b><small>${esc(G.Event.rewardText(x.reward))}</small>
          ${k === 'claimed' ? `<span class="gc-done">${esc(G.L('event.got'))}</span>` : k === 'open' ? `<button class="btn small gold" data-gc-night="${x.night}">${esc(G.L('event.claim'))}</button>` : ''}</li>`;
      }).join('')}</ol>`;
    wireClaims(body, '[data-gc-night]', b => ['night', Number(b.dataset.gcNight)]);
  }

  // ---------- Achievements ----------

  function ach(s, body) {
    const me = s.me, open = claimable(s), list = s.ach || [];
    if (!list.length) { body.innerHTML = `<p class="sub">${esc(G.L('event.soon'))}</p>`; return; }
    body.innerHTML = `${me ? '' : `<p class="note">${esc(G.L('event.signInClaim'))}</p>`}<ul class="gc-ach">${list.map(a => {
      const st = me && me.ach ? me.ach[a.id] : null;
      const icon = a.id.replace(/^hw26\./, '');
      return `<li class="${st || 'locked'}" data-gc-ach-id="${esc(a.id)}">${art('ach-' + (ACH_ART[icon] || icon), 32, 'gc-ach-ico')}<div><b>${esc(trySay('event.ach.' + a.id) || a.id)}</b><small>${esc(trySay('event.ach.' + a.id + '.d'))}</small>
        <small class="gc-ach-rw">${esc(G.Event.rewardText(a.reward))}</small></div>
        ${st === 'claimed' ? `<span class="gc-done">${esc(G.L('event.got'))}</span>` : st === 'open' && open ? `<button class="btn small gold" data-gc-ach="${esc(a.id)}">${esc(G.L('event.claim'))}</button>` : `<span class="gc-lock">${esc(G.L('event.locked'))}</span>`}</li>`;
    }).join('')}</ul>`;
    wireClaims(body, '[data-gc-ach]', b => ['ach', b.dataset.gcAch]);
  }

  // ---------- Claim (1.3.3, after the end) ----------

  /* The existing claim blocks under their tab names: Book, nights and achievements until claimUntil, place prizes for good.
     Each block wires its own claim buttons as on its tab. */
  function claim(s, body) {
    const parts = claimable(s) ? ['book', 'nights', 'ach', 'prizes'] : ['prizes'];
    body.innerHTML = parts.map(k => `<section class="gc-claim-part"><h4>${esc(G.L('event.tab.' + k))}</h4><div data-gc-part="${k}"></div></section>`).join('');
    for (const k of parts) ({ book, nights, ach, prizes })[k](s, body.querySelector(`[data-gc-part="${k}"]`));
  }

  function wireClaims(body, sel, args) {
    body.querySelectorAll(sel).forEach(b => {
      b.onclick = async () => {
        b.disabled = true;
        const [kind, x] = args(b);
        const r = await G.Event.claim(kind, x);
        if (!r.ok) G.UI.toast(G.Event.archived(r) ? G.L('event.claimArchived') : r.status === 200 ? G.L('event.claimNo.' + ((r.body && r.body.error) || 'locked')) : G.L('online.offline'), 3000);
        if ($('gc')) render(G.Event.state);
      };
    });
  }

  // ---------- Board ----------

  async function board(s, body) {
    const my = ++serial;
    body.innerHTML = `<p class="sub">${esc(G.L('online.loading'))}</p>`;
    const r = await G.Event.board();
    if (my !== serial || !$('gc-body')) return;
    if (!r.ok) { body.innerHTML = `<p class="sub">${esc(G.L('online.offline'))}</p>`; return; }
    const rows = r.body.rows || [], myNick = G.Server.on && G.Server.me && G.Server.me.player && G.Server.me.player.nick;
    const mine = r.body.me && r.body.me.rank ? `<p class="on-goal">${esc(G.L('event.myPlace', r.body.me.rank, r.body.me.floors | 0, G.U.mmss(r.body.me.time | 0)))}</p>` : '';
    // The Prize column only once the award wrote prize rows (the server adds row.prize); before that it is not there at all.
    const won = rows.some(x => x && x.prize && x.prize.reward);
    body.innerHTML = (rows.length ? `<table class="on-table gc-table${won ? ' gc-won' : ''}"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th scope="col" aria-label="${esc(G.L('boardLabels.avatar'))}"></th><th scope="col">${esc(G.L('board.colPlayer'))}</th><th class="num">${esc(G.L('event.col.floor'))}</th><th class="num">${esc(G.L('event.col.time'))}</th>${won ? `<th>${esc(G.L('event.col.prize'))}</th>` : ''}</tr></thead><tbody>
      ${rows.map(x => `<tr class="${x.nick === myNick ? 'mine' : ''}"><td class="rk">${x.rank}</td><td>${G.OnlineUI.avatar(x.runDex || x.avatarDex, x.runDex ? x.runShiny : x.avatarShiny, x.frame, 24, x.runDex ? '' : x.avatarArt)}</td>
        <td class="gc-nick"><a href="#" class="on-plink" data-nick="${esc(x.nick)}" translate="no">${esc(x.nick)}</a></td><td class="num">${x.floors | 0}</td><td class="num">${G.U.mmss(x.time | 0)}</td>${won ? `<td class="gc-prize-td">${prizeCell(x.prize && x.prize.reward)}</td>` : ''}</tr>`).join('')}</tbody></table>`
      : `<p class="sub">${esc(G.L('event.boardEmpty'))}</p>`) + mine + `<p class="note">${esc(G.L('event.boardSort'))}</p>`;
    body.querySelectorAll('.on-plink').forEach(a => { a.onclick = e => { e.preventDefault(); G.OnlineUI.openProfile(a.dataset.nick); }; });
  }

  /* The board's Prize cell: the shiny sprites and one short label (the title, else the frame, avatar or tickets); the whole
     prize is the tooltip. It shows only what the award wrote for that row, never the band rules. */
  function prizeCell(rw) {
    if (!rw) return '';
    const mons = [rw.mon, ...(rw.mons || [])].filter(m => m && G.DEX_BY[m.dex]);
    const words = [rw.title && `“${G.Event.titleName(rw.title)}”`, rw.frame && G.Event.cosmeticName('frame', rw.frame), rw.avatar && G.Event.cosmeticName('avatar', rw.avatar),
      rw.t1 && G.L('online.rw.t1', rw.t1), G.Event.rewardText({ dust: rw.dust, t10: rw.t10, egg: rw.egg })].filter(Boolean);
    const all = [...mons.map(m => G.DEX_BY[m.dex].name + (m.shiny ? ' ★' : '')), ...words].join(' · ');
    return `<span class="gc-prize-cell" title="${esc(all)}">${mons.map(m => `<span class="gc-prize-mon${m.shiny ? ' shiny' : ''}">${G.UI.portrait(m.dex, !!m.shiny, 24)}</span>`).join('')}${words.length ? `<span class="gc-prize-txt">${esc(words[0])}</span>` : ''}</span>`;
  }

  // ---------- Prizes ----------

  /* One reward as chips: the shiny sprite, the title, the frame and the avatar. */
  function chips(rw) {
    if (!rw) return '';
    const out = [];
    for (const mon of [rw.mon, ...(rw.mons || [])].filter(Boolean)) if (G.DEX_BY[mon.dex]) out.push(`<span class="gc-chip gc-chip-mon ${mon.shiny ? 'shiny' : ''}">${G.UI.portrait(mon.dex, !!mon.shiny, 32)}<span translate="no">${esc(G.DEX_BY[mon.dex].name + (mon.shiny ? ' ★' : ''))}</span></span>`);
    if (rw.title) out.push(`<span class="gc-chip gc-chip-title">${art('reward-title', 16, 'gc-chip-ico')}“${esc(G.Event.titleName(rw.title))}”</span>`);
    if (rw.frame) out.push(`<span class="gc-chip">${ART.has('reward-frame') ? art('reward-frame', 16, 'gc-chip-ico') : `<i class="gc-ring" style="--ring:${G.Event.frameRing(rw.frame) || '#a98cff'}" aria-hidden="true"></i>`}${esc(G.Event.cosmeticName('frame', rw.frame))}</span>`);
    if (rw.avatar) out.push(`<span class="gc-chip">${ART.has('reward-avatar') ? art('reward-avatar', 16, 'gc-chip-ico') : '<i class="gc-ava-ico" aria-hidden="true"></i>'}${esc(G.Event.cosmeticName('avatar', rw.avatar))}</span>`);
    if (rw.t1) out.push(`<span class="gc-chip">${G.Icons.html('ticket', 16)}${esc(G.L('online.rw.t1', rw.t1))}</span>`);
    const rest = G.Event.rewardText({ dust: rw.dust, t10: rw.t10, egg: rw.egg });
    if (rest) out.push(`<span class="gc-chip">${esc(rest)}</span>`);
    return out.join('');
  }

  function prizes(s, body) {
    const list = (s.prizes || []).slice().sort((a, b) => a.from - b.from), mine = (s.me && s.me.prizes) || [];
    const row = id => mine.find(p => p && p.id === id), open = phase(s) === 'after';
    // A prize's frame reaches the Collection only once its row is claimed here, so an unclaimed one with a frame says so.
    const hint = open && mine.some(p => p && p.id && !p.claimed && p.reward && p.reward.frame) ? `<p class="on-goal gc-prize-hint">${esc(G.L('event.prizeClaimHint'))}</p>` : '';
    body.innerHTML = `<p class="sub">${esc(G.L('event.prizesText'))} ${esc(G.L('event.prizesBands'))}</p>` + hint + (list.length ? `<ul class="gc-prizes">${list.map(p =>
      `<li data-gc-band="${esc(p.id)}" class="${p.to <= 3 ? 'podium p' + p.to : ''} ${row(p.id) && row(p.id).claimed ? 'got' : ''}">${PLACE_ART[p.to] ? art(PLACE_ART[p.to], 32, 'gc-place-ico') : ''}<b>${esc(p.from === p.to ? G.L('event.placeExact', p.from) : G.L('event.placeBand', p.from, p.to))}</b>
        <span class="gc-chips">${chips(p.reward)}${p.reward.hall ? `<span class="gc-prize-hall">${esc(G.L('event.hallChip'))}</span>` : ''}</span>
        ${!row(p.id) ? '' : row(p.id).claimed ? `<span class="gc-done">${esc(G.L('event.got'))}</span>` : open ? `<button class="btn small gold" data-gc-prize="${esc(p.id)}">${esc(G.L('event.claim'))}</button>` : ''}</li>`).join('')}</ul>` : '') + hall();
    wireClaims(body, '[data-gc-prize]', b => ['prize', b.dataset.gcPrize]);
  }

  /* Hall of Fame: the final top 3 stay in the cave for good. The server has no hall data yet (API v1.2), so until the
     event ends the section is an empty stub; its list comes with the post-event update. */
  function hall() {
    return `<section class="gc-hall" aria-labelledby="gc-hall-h"><h4 id="gc-hall-h">${esc(G.L('event.hall'))}</h4><p class="sub">${esc(G.L('event.hallSoon'))}</p></section>`;
  }

  /* Wire the menu entry (glue adds <button class="menu-item" data-go="cave">) and the night theme. */
  function init() {
    const b = document.querySelector('[data-go=cave]');
    if (b) {
      // The Gengar art as its icon; the menu may have put an empty icon slot there first (no generic icon for the cave).
      const ico = b.querySelector('.mi-ico'), html = art('ach-gengar', 32) || G.Icons.html('ghost', 26);
      if (!ico) b.insertAdjacentHTML('afterbegin', `<span class="mi-ico">${html}</span>`);
      else if (!ico.firstElementChild) ico.innerHTML = html;
      b.onclick = () => open();
    }
    if (G.EventTheme) G.EventTheme.init();
  }
  return { init, open, render, tile, get tab() { return tab; } };
})();
