/* Fusions view of the Pokémon (PC) screen: event book, leaderboard and the four-state skin switch.
   Mounted by G.PCUI through three optional hooks (attach, leave on a view switch, leave on close). It reuses the PC
   shell classes (pc-head, pc-body, pc-grid, pc-card, pc-panel) so it looks like the collection it lives in.
   Authority: every amount, phase, charge, claim and right comes from the server (state?me=1, board). This file
   never applies a reward: a claim goes through G.SCFusion.claim, which adopts the server's save. A style change is an
   ordinary save field that the server validates (server/pt-cloud.js); the switch shows it as equipped only after the
   canonical appearance confirms it. While /api/me does not advertise the event, no button exists and no request is sent. */
G.SCFusionUI = (() => {
  const L = (key, ...a) => G.L('scFusion.' + key, ...a);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const MODEL_BODY = 100;   // target body height (px) of a card model
  /* The integer pixel scale that brings a sprite's body (animMeta ay) to about `body` px, so models of different native sizes look equally big. */
  function modelScale(key, body, fallback = 3) {
    try { const ay = G.Sprites?.animMeta?.(key, 'Idle')?.ay; if (Number.isFinite(ay) && ay > 0) return Math.max(1, Math.min(8, Math.round(body / ay))); } catch { /* default scale */ }
    return fallback;
  }
  const DAY = 86400000, HOUR = 3600000, SYNC_EVERY = 5 * 60000;
  const MODES = ['normal', 'shiny', 'fusion', 'shinyFusion'];
  const TABS = ['event', 'board'];
  const MODE_KEY = { normal: 'scToggle.normal', shiny: 'scToggle.shiny', fusion: 'scToggle.fusion', shinyFusion: 'scToggle.shinyFusion' };
  const LOCK_KEY = { base: 'scLock.base', entitlement: 'scLock.entitlement', shiny: 'scLock.shiny', 'shiny-entitlement': 'scLock.shiny', region: 'scLock.region', form: 'scLock.form' };
  let screen = null, kit = null, button = null, root = null, inside = false;
  let view = 'loading', tab = 'event', board = null, busy = null, pickFor = null, serial = 0, looks = {};
  let syncing = null, syncedAt = 0, syncedIdentity = null, lastLook = '';

  const data = () => G.SCCosmeticsData;
  const forms = () => (data() ? data().SC_FORMS : []);
  const regionOpen = (save, region) => { try { return !!(G.Regions && region && G.Regions.unlocked(region, G.Regions.ensure(save))); } catch { return false; } };
  const model = () => G.SCCosmeticsModel?.create({ regionOpen, ownsShiny: (save, dex) => G.DB.ownsShiny(dex) === true,
    spriteShiny: key => !!G.SPRITE_SC_FORMS?.[key]?.sh });
  const shown = () => G.SCFusion?.advertised === true && G.Cloud?.signedIn === true;
  const identity = () => (G.Server?.campaignGeneration?.() ?? '') + ':' + (G.Server?.historyKey?.() || '') + ':' + (G.DB?.save?.created ?? '');

  function refreshButton() {
    G.Fu26Event?.sync();
    if (!button) return;
    button.hidden = !shown();
    button.setAttribute('aria-pressed', String(inside));
    if (!shown() && inside) leave();
  }

  /* PC mount hook: one button in the view row and one hidden view container in the shell. */
  function attach(pcScreen, kitFn) {
    if (!pcScreen || screen === pcScreen) return;
    screen = pcScreen; kit = typeof kitFn === 'function' ? kitFn : () => {};
    const views = screen.querySelector('.pc-views'), shell = screen.querySelector('.pc-shell');
    if (!views || !shell) return;
    button = document.createElement('button'); button.id = 'pc-view-fusion'; button.type = 'button'; button.hidden = true;
    button.textContent = G.L('scTab.fusion'); button.onclick = enter;
    views.appendChild(button); kit(views);
    root = document.createElement('section'); root.id = 'pc-fusion'; root.className = 'pc-fusion hidden';
    root.setAttribute('aria-labelledby', 'pc-view-fusion');
    shell.insertBefore(root, screen.querySelector('.pc-actions'));
    refreshButton();
  }

  function enter() {
    if (!shown() || !root) return;
    inside = true; tab = 'event'; pickFor = null; looks = {};
    screen.querySelector('.pc-shell').classList.add('pc-fusion-on');
    // fu26 event hub look (css/sc-fusion.css, fu26 section): set only while the view is open, so the closed PC screen stays unchanged.
    root.classList.remove('hidden'); root.classList.add('fu26-hub');
    mountTabs();
    setHeading(true);
    refreshButton(); load();
  }
  function leave() {
    if (!inside) return;
    inside = false; serial++; pickFor = null; busy = null;
    if (root) { G.UI.disposeSprites(root); root.replaceChildren(); root.classList.add('hidden'); root.classList.remove('fu26-hub'); root.removeAttribute('data-phase'); }
    screen?.querySelector('.pc-shell')?.classList.remove('pc-fusion-on');
    setHeading(false);
    refreshButton();
  }
  /* The hub lives inside the Pokemon screen: while it is shown the screen heading names the event (scTab.fusion), and the collection
     heading (pc.title, unchanged) comes back when the hub closes. Restore only what this view set, so another owner of the heading is left alone. */
  let headingSet = null;
  function setHeading(on) {
    const h = screen?.querySelector('.pc-head')?.querySelector('h2');
    if (!h) return;
    if (on) { headingSet = G.L('scTab.fusion'); h.textContent = headingSet; }
    else if (headingSet !== null) { if (h.textContent === headingSet) h.textContent = G.L('pc.title'); headingSet = null; }
  }

  /* Capability, canonical appearance + personal state, then the board. Stale answers are dropped by serial. */
  async function load() {
    const id = ++serial; view = 'loading'; board = null; render();
    try {
      await G.SCFusion.refreshCapability();
      if (id !== serial || !inside) return;
      if (!G.SCFusion.enabled) { view = 'error'; render(); return; }
      const appearance = await G.SCFusion.refreshAppearance();
      if (id !== serial || !inside) return;
      const answer = await G.SCFusion.board();
      if (id !== serial || !inside) return;
      board = answer && answer.status === 200 && answer.body?.ok === true && Array.isArray(answer.body.rows) ? answer.body : null;
      const st = G.SCFusion.readState();
      view = appearance?.ok === true && plain(st) && plain(st.me) ? 'ready' : 'error';
      syncedAt = Date.now(); syncedIdentity = identity();
    } catch { if (id === serial && inside) view = 'error'; }
    if (id === serial && inside) render();
  }

  const span = (key, ms) => { const d = Math.floor(Math.max(0, ms) / DAY), h = Math.floor((Math.max(0, ms) % DAY) / HOUR); return L(key, d, h); };
  const date = at => { try { return new Date(at).toLocaleDateString(G.I18n.locale()); } catch { return new Date(at).toISOString().slice(0, 10); } };
  function rewardText(reward) {
    if (!plain(reward)) return '';
    const parts = [];
    if (plain(reward.tickets)) { if (reward.tickets.t1) parts.push(G.L('online.rw.t1', reward.tickets.t1)); if (reward.tickets.t10) parts.push(G.L('online.rw.t10', reward.tickets.t10)); }
    if (plain(reward.megaStone)) parts.push(L('reward.stone', reward.megaStone.quantity || 1));
    if (plain(reward.skin)) parts.push(L('reward.skin'));
    if (plain(reward.shinySet)) parts.push(L('reward.shinySet'));
    return parts.join(' · ');
  }
  function phaseLine(st) {
    if (st.phase === 'soon') return [L('phase.soon'), span('startsIn', st.start - st.now)];
    if (st.phase === 'live') return [L('phase.live'), span('timeLeft', st.end - st.now)];
    if (st.phase === 'after') return [L('phase.after'), L('claimUntil', date(st.claimUntil))];
    return [L('phase.closed'), L('closedNote')];
  }

  /* Card data: base ownership from the save, rights from the server's canonical projection only. */
  function rows(st) {
    const save = G.DB.save, canon = st.me.appearance || {}, rights = plain(canon.forms) ? canon.forms : {}, styles = plain(canon.styles) ? canon.styles : {};
    return forms().map(f => {
      const right = rights[f.formKey], style = styles[String(f.baseDex)];
      const row = { formKey: f.formKey, baseDex: f.baseDex, nameKey: f.nameKey,
        baseOwned: !!save?.owned?.[f.baseDex], shinyOwned: G.DB.ownsShiny(f.baseDex) === true,
        fusionOwned: plain(right), shinyFusionOwned: plain(right) && right.shiny === true, regionOpen: regionOpen(save, f.baseRegion) };
      row.selected = plain(style) && style.form === f.formKey ? (style.shiny ? 'shinyFusion' : 'fusion')
        : plain(style) ? null : (save?.partner === f.baseDex && save.partnerShiny && row.shinyOwned ? 'shiny' : 'normal');
      return row;
    });
  }
  const gate = (row, mode) => G.SCCosmeticsView.modeGate(row, mode);

  /* The look shown in a card: the player's own choice until an arrow moves it. The four looks cycle in MODES order; a look the player cannot use stays
     visible (so the lock is understood) but is never equipped. */
  const lookOf = row => (Number.isInteger(looks[row.formKey]) ? looks[row.formKey] : Math.max(0, MODES.indexOf(row.selected)));
  function cardHtml(row) {
    const name = G.L(row.nameKey), base = G.DEX_BY[row.baseDex]?.name || '#' + row.baseDex;
    const status = row.shinyFusionOwned ? L('status.shiny') : row.fusionOwned ? L('status.owned') : L('status.locked');
    const mode = MODES[lookOf(row)], why = gate(row, mode), on = row.selected === mode, dis = busy ? ' disabled' : '';
    const cardWhy = !row.baseOwned ? 'base' : !row.fusionOwned ? 'entitlement' : !row.regionOpen ? 'region' : null;   // the card-level caption, as before
    const lookLock = why && (!cardWhy || G.L(LOCK_KEY[why] || 'scLock.form') !== G.L(LOCK_KEY[cardWhy])) ? `<small class="pc-panel-note fu26-look-lock">${esc(G.L(LOCK_KEY[why] || 'scLock.form'))}</small>` : '';
    const arrow = (dir, key) => `<button type="button" class="fu26-arrow fu26-arrow-${dir < 0 ? 'prev' : 'next'}" data-sc-step="${dir}" data-sc-form="${esc(row.formKey)}"${dis} aria-label="${esc(tryL(key) || '')}"><i aria-hidden="true"></i></button>`;
    // The four looks stay reachable by name for assistive tech and tests as hidden handles; the visible control is the arrow pair.
    const handles = MODES.map(m => `<button type="button" class="fu26-mode-handle" tabindex="-1" aria-hidden="true" data-sc-mode="${m}" data-sc-form="${esc(row.formKey)}" data-sc-dex="${row.baseDex}" aria-pressed="${row.selected === m}"${gate(row, m) || busy ? ' disabled' : ''}>${esc(G.L(MODE_KEY[m]))}</button>`).join('');
    return `<article class="pc-card pc-fusion-card" data-sc-card="${esc(row.formKey)}" data-sc-look="${mode}"><div class="pc-card-top"><small>#${String(row.baseDex).padStart(3, '0')}</small><span>${esc(status)}</span></div>
      <div class="fu26-model-row">${arrow(-1, 'variantPrev')}<div class="pc-sprite fu26-model"></div>${arrow(1, 'variantNext')}</div>
      <div class="fu26-look${why ? ' is-locked' : ''}" role="group" aria-label="${esc(L('switch', name))}"><b class="fu26-look-name" aria-live="polite">${esc(G.L(MODE_KEY[mode]))}${on ? ' ✓' : ''}</b>${lookLock}</div>
      <h3>${esc(name)}</h3><p class="pc-fusion-base">${esc(L('base', base))}</p>${cardWhy ? `<p class="pc-panel-note">${esc(G.L(LOCK_KEY[cardWhy]))}</p>` : ''}<div class="fu26-mode-handles">${handles}</div></article>`;
  }

  /* Arrow: move the shown look one step; equip it only when the player may use it (same gate and same save path as before). */
  function stepLook(formKey, dir) {
    const st = G.SCFusion.readState(); if (!plain(st) || !plain(st.me)) return;
    const row = rows(st).find(r => r.formKey === formKey); if (!row) return;
    const next = (lookOf(row) + dir + MODES.length) % MODES.length;
    looks[formKey] = next;
    if (!gate(row, MODES[next]) && row.selected !== MODES[next]) setMode(row.baseDex, MODES[next], row.formKey); else render();
  }

  /* Real reward icon per milestone from existing game art: yellow ticket (G.Icons), universal Mega Stone, and for the skin tier the skin sprite + stone. */
  function tierIcon(st, tier) {
    const r = plain(tier.reward) ? tier.reward : {}, parts = [];
    if (plain(r.skin)) {
      const skins = winnableSkins(st), chosen = st.me?.claims?.skin, key = (skins.find(f => f.formKey === chosen) || skins[0])?.formKey;
      if (key) parts.push(`<span class="fu26-ti-skin" data-sc-tier-skin="${esc(key)}"></span>`);
    }
    if (plain(r.tickets) && r.tickets.t1) { try { parts.push(G.Icons.html('ticket', 20, 'fu26-ti-img')); } catch { /* icon module missing */ } }
    if (plain(r.megaStone)) parts.push(stoneImg('fu26-ti-img'));
    return parts.length ? `<i class="fu26-tier-ico${parts.length > 1 ? ' is-pair' : ''}" data-sc-tier-icon="${tier.tier}" aria-hidden="true">${parts.join('')}</i>` : '';
  }

  function tierHtml(st, tier) {
    const claims = st.me.claims || {}, done = Array.isArray(claims.milestones) && claims.milestones.includes(String(tier.tier));
    const open = st.phase === 'live' || st.phase === 'after', can = !done && open && st.me.charge >= tier.need, key = 'milestone:' + tier.tier;
    let action;
    if (done) action = `<span class="pc-tag">${esc(L('claimed'))}</span>`;
    else if (st.me.charge < tier.need) action = `<span class="pc-fusion-need">${esc(L('needMore', tier.need - st.me.charge))}</span>`;
    else if (!open) action = `<span class="pc-fusion-need">${esc(L('claimsClosed'))}</span>`;
    else if (plain(tier.reward.skin)) action = `<button type="button" data-sc-pick="${tier.tier}"${busy ? ' disabled' : ''}>${esc(L(busy === key ? 'claiming' : 'pickSkin'))}</button>`;
    else action = `<button type="button" class="primary" data-sc-claim="milestone" data-sc-key="${tier.tier}"${busy ? ' disabled' : ''}>${esc(L(busy === key ? 'claiming' : 'claim'))}</button>`;
    let picker = '';
    if (can && pickFor === String(tier.tier) && plain(tier.reward.skin)) {
      const owned = plain(st.me.appearance?.forms) ? st.me.appearance.forms : {};
      picker = `<div class="pc-panel-row pc-fusion-pick" role="group" aria-label="${esc(L('pickSkin'))}">${forms().map(f =>
        `<button type="button" data-sc-claim="milestone" data-sc-key="${tier.tier}" data-sc-pickform="${esc(f.formKey)}"${owned[f.formKey] || busy ? ' disabled' : ''}>${esc(G.L(f.nameKey))}</button>`).join('')}<button type="button" data-sc-cancel="1">${esc(L('cancel'))}</button></div>`;
    }
    return `<li class="pc-fusion-tier${done ? ' is-claimed' : can ? ' is-ready' : ' is-locked'}">${tierIcon(st, tier)}<div class="pc-panel-row"><b>${esc(L('need', tier.need))}</b><span>${esc(rewardText(tier.reward))}</span>${action}</div>${picker}</li>`;
  }

  function prizeHtml(st) {
    const claims = st.me.claims || {}, bands = st.rewards?.prizes || [];
    // Cumulative tiers (b1 / top10 / top50 / top100): me.claims.prizes lists every allocated tier; the single `prize` is the old-client mirror.
    const mineList = Array.isArray(claims.prizes) ? claims.prizes.filter(plain) : plain(claims.prize) ? [claims.prize] : [];
    const lines = bands.map(b => `<li data-band="${esc(b.id)}"><span>${esc(b.from === b.to ? L('place', b.from) : L('places', b.from, b.to))}</span><span>${esc(rewardText(b.reward))}</span></li>`).join('');
    const mine = mineList.map(prize => {
      // The #1 shiny set is granted at award time and never expires; its button only shows when that grant is still pending.
      const band = bands.find(b => b.id === prize.id), key = 'prize:' + prize.id, open = st.phase === 'live' || st.phase === 'after' || !!(band && plain(band.reward.shinySet));
      return `<div class="pc-panel-row" data-mine="${esc(prize.id)}"><b>${esc(L('yourPrize'))}</b><span>${esc(band ? rewardText(band.reward) : '')}</span>${prize.claimed
        ? `<span class="pc-tag">${esc(L('claimed'))}</span>`
        : open ? (band && plain(band.reward.skin) ? `<span class="pc-fusion-need">${esc(L('pickInBook'))}</span>` : `<button type="button" class="primary" data-sc-claim="prize" data-sc-key="${esc(prize.id)}"${busy ? ' disabled' : ''}>${esc(L(busy === key ? 'claiming' : 'claim'))}</button>`)
        : `<span class="pc-fusion-need">${esc(L('claimsClosed'))}</span>`}</div>`;
    }).join('');
    const pending = !mineList.length && st.phase === 'after' && claims.settled !== true && Number.isSafeInteger(st.me.rank) && st.me.rank <= (st.boardSize || 100)
      ? `<p class="pc-panel-note">${esc(L('prizePending'))}</p>` : '';
    return `<ul class="pc-fusion-prizes">${lines}</ul>${mine}${pending}`;
  }

  /* Leaderboard row identity: the player's avatar, the nickname (opens the existing trainer card, which reads the existing profile and applies its own
     privacy rules) and the clan tag (opens the existing clan directory). All three come from the board row; nothing is fetched here. */
  function rowWho(r) {
    // A player without a chosen avatar shows the portrait of the partner of the credited run, as the other boards do (never an empty square).
    const chosen = Number.isSafeInteger(r.avatarDex) && r.avatarDex > 0, dex = chosen ? r.avatarDex : (Number.isSafeInteger(r.partner) && r.partner > 0 ? r.partner : 0);
    let avatar = '';
    try { avatar = G.OnlineUI?.avatar ? G.OnlineUI.avatar(dex, chosen && r.avatarShiny === true, typeof r.frame === 'string' ? r.frame : '', 28, typeof r.avatarArt === 'string' ? r.avatarArt : '') : ''; } catch { avatar = ''; }
    const nick = typeof r.nick === 'string' && r.nick ? r.nick : '';
    const name = nick ? `<button type="button" class="fu26-lb-nick" data-sc-nick="${esc(nick)}" translate="no">${esc(nick)}</button>` : `<span translate="no">?</span>`;
    const tag = typeof r.clanTag === 'string' && r.clanTag ? `<button type="button" class="fu26-lb-clan" data-sc-clan="${esc(r.clanTag)}" translate="no">[${esc(r.clanTag)}]</button>` : '';
    return `<span class="fu26-lb-ava">${avatar}</span>${name}${tag}`;
  }

  /* The nickname always opens the trainer card (it shows its own loading and "no data" states). The button shows it is busy until the card has its answer,
     and a card that cannot open falls back to the full profile, then to a message: never a dead click. This view's own handler is the only path
     (no global data attribute), so the release build and the dev page behave the same. */
  function openCard(button) {
    const nick = button.dataset.scNick;
    button.classList.add('is-opening'); button.setAttribute('aria-busy', 'true');
    const done = () => { button.classList.remove('is-opening'); button.removeAttribute('aria-busy'); };
    const fail = () => { done(); try { G.UI.toast(G.L('trainer.noData'), 2600); } catch { /* no toast */ } };
    let result;
    try { result = G.TrainerCard?.open ? G.TrainerCard.open(nick) : G.OnlineUI?.openProfile?.(nick); } catch { fail(); return; }
    Promise.resolve(result).then(ok => { done(); if (ok === false && G.OnlineUI?.openProfile) { try { G.OnlineUI.openProfile(nick); } catch { fail(); } } }, fail);
  }

  function boardRowsHtml(entries, rank) {
    return entries === null ? `<p class="pc-panel-note">${esc(L('boardError'))}</p>`
      : entries.length ? `<ol class="pc-fusion-board">${entries.map(r => `<li${rank === r.rank ? ' class="is-me"' : ''}><span>#${esc(r.rank)}</span><span class="fu26-lb-who">${rowWho(r)}</span><b>${esc(r.score)}</b></li>`).join('')}</ol>`
      : `<p class="pc-panel-note">${esc(L('boardEmpty'))}</p>`;
  }

  function boardHtml(st) {
    const me = st.me, rows = board ? board.rows.slice(0, 10) : null;
    const meLine = Number.isSafeInteger(me.rank) ? L('myRank', me.rank, me.score) : L('noRun');
    const w = st.rules?.score;
    const rule = plain(w) ? `<p class="pc-panel-note">${esc(L('scoreRule', w.killPoints, w.levelPoints, w.secondsPerPoint / 60))}</p>` : '';
    return `<p><b>${esc(meLine)}</b></p>${rule}${boardRowsHtml(rows, me.rank)}`;
  }

  function leaderboardHtml() {
    const rank = board?.me?.rank;
    const entries = board?.rows ?? null;
    const hasRun = Number.isSafeInteger(rank);
    const own = hasRun && !entries.some(r => r.rank === rank) ? L('boardYourPlace', rank, board.me.score)
      : board?.signedIn === true && board.me === null ? L('boardNoRun') : '';
    return `${boardRowsHtml(entries, rank)}${own ? `<p class="pc-fusion-board-own${hasRun ? ' is-me' : ''}">${esc(own)}</p>` : ''}`;
  }

  /* Rewards showcase of the hub: every winnable skin (sprite + name) and every Mega Stone reward (icon + amount + how it is won).
     Display only; the skin list and the amounts are the server's (rewards.skins, rewards.book, rewards.prizes). Labels are optional
     dictionary keys: a key the dictionary does not carry yet leaves its label empty instead of breaking the hub. */
  const tryL = (key, ...a) => { try { const t = L(key, ...a); return t === 'scFusion.' + key ? '' : t; } catch { return ''; } };
  const stoneSrc = () => { try { return (G.MegaVisualAssets && G.MegaVisualAssets.universal(32)) || ''; } catch { return ''; } };
  const stoneImg = cls => { const src = stoneSrc(); return src ? `<img class="${cls}" src="${esc(src)}" width="32" height="32" alt="">` : ''; };
  function winnableSkins(st) {
    // Only what the server lists as winnable (rewards.skins). No local fallback: the local SC forms include a regional form that is not a Fusion reward.
    const known = forms(), keys = Array.isArray(st.rewards?.skins) ? st.rewards.skins : [];
    return keys.map(k => known.find(f => f.formKey === k)).filter(Boolean);
  }
  function stoneSources(st) {
    const out = [];
    for (const t of st.rewards?.book || []) if (plain(t.reward) && plain(t.reward.megaStone)) out.push({ qty: t.reward.megaStone.quantity || 1, where: L('need', t.need), id: 'book-' + t.tier });
    for (const b of st.rewards?.prizes || []) if (plain(b.reward) && plain(b.reward.megaStone)) out.push({ qty: b.reward.megaStone.quantity || 1, where: b.from === b.to ? L('place', b.from) : L('places', b.from, b.to), id: 'prize-' + b.id });
    return out;
  }
  /* Ticket rewards of the milestone book (amounts and thresholds are the server's: rewards.book[].reward.tickets.t1). */
  function ticketSources(st) {
    const out = [];
    for (const t of st.rewards?.book || []) if (plain(t.reward) && plain(t.reward.tickets) && t.reward.tickets.t1) out.push({ qty: t.reward.tickets.t1, where: L('need', t.need), id: 'book-' + t.tier });
    return out;
  }
  function ticketIcon() { try { return G.Icons.html('ticket', 32, 'fu26-rw-ticket-img'); } catch { return ''; } }
  function rewardsHtml(st) {
    const skins = winnableSkins(st).map(f => `<li class="fu26-rw-skin" data-sc-reward-skin="${esc(f.formKey)}"><div class="pc-sprite fu26-rw-sprite"></div><span>${esc(G.L(f.nameKey))}</span></li>`).join('');
    const stones = stoneSources(st).map(x => `<li class="fu26-rw-stone-tile" data-sc-reward-stone="${esc(x.id)}">${stoneImg('fu26-rw-stone')}<b>${esc(L('reward.stone', x.qty))}</b><small>${esc(x.where)}</small></li>`).join('');
    const tickets = ticketSources(st).map(x => `<li class="fu26-rw-ticket-tile" data-sc-reward-ticket="${esc(x.id)}">${ticketIcon()}<b>×${esc(String(x.qty))}</b><small>${esc(x.where)}</small></li>`).join('');
    return `<section class="fu26-rewards" aria-label="${esc(tryL('rewards'))}"><h3>${esc(tryL('rewards'))}</h3>
      ${skins ? `<div class="fu26-rw-group"><h4>${esc(tryL('rewardsSkins'))}</h4><ul class="fu26-rw-list">${skins}</ul></div>` : ''}
      <div class="fu26-rw-group"><h4>${esc(tryL('rewardsStones'))}</h4><ul class="fu26-rw-list">${stones}</ul></div>
      ${tickets ? `<div class="fu26-rw-group"><h4>${esc(tryL('rewardsTickets'))}</h4><ul class="fu26-rw-list">${tickets}</ul></div>` : ''}</section>`;
  }

  function chargeRule(st) {
    const rules = Array.isArray(st.rules?.charge) ? st.rules.charge : [], lim = st.rules?.limits || {};
    const of = id => rules.find(r => r.id === id)?.min;
    const t = of('time'), k = of('kills'), lv = of('level');
    if (!Number.isSafeInteger(t) || !Number.isSafeInteger(k) || !Number.isSafeInteger(lv)) return '';
    return `<p class="pc-panel-note">${esc(L('chargeRule', Math.round(t / 60), k, lv, lim.runCap, lim.dailyCap))}</p>`;
  }

  function mountTabs() {
    root.innerHTML = `<div class="tabs pc-fusion-tabs" role="tablist" aria-labelledby="pc-view-fusion">${TABS.map(k =>
      `<button type="button" class="gen-tab" role="tab" id="pc-fusion-tab-${k}" aria-controls="pc-fusion-panel-${k}" data-sc-tab="${k}">${esc(L(k === 'event' ? 'tabEvent' : 'board'))}</button>`).join('')}</div>
      ${TABS.map(k => `<div class="pc-fusion-tabpanel" id="pc-fusion-panel-${k}" role="tabpanel" aria-labelledby="pc-fusion-tab-${k}" tabindex="0" hidden></div>`).join('')}`;
    const buttons = root.querySelectorAll('[data-sc-tab]');
    buttons.forEach((button, i) => {
      button.onclick = () => { if (tab !== TABS[i]) { tab = TABS[i]; render(); } };
      button.onkeydown = event => {
        const next = { ArrowLeft: (i + TABS.length - 1) % TABS.length, ArrowRight: (i + 1) % TABS.length, Home: 0, End: TABS.length - 1 }[event.key];
        if (!Number.isInteger(next)) return;
        event.preventDefault();
        buttons[next].focus(); buttons[next].click();
      };
    });
  }

  function render() {
    if (!root || !inside) return;
    G.UI.disposeSprites(root);
    const panel = root.querySelector('#pc-fusion-panel-' + tab);
    for (const k of TABS) {
      const selected = k === tab, button = root.querySelector('#pc-fusion-tab-' + k);
      button.classList.toggle('on', selected);
      button.setAttribute('aria-selected', String(selected));
      button.setAttribute('tabindex', selected ? '0' : '-1');
      const body = root.querySelector('#pc-fusion-panel-' + k);
      body.hidden = !selected;
      if (!selected) body.replaceChildren();
    }
    if (view === 'loading') { root.setAttribute('data-phase', 'loading'); panel.innerHTML = `<p class="pc-panel-hint" role="status">${esc(L('loading'))}</p>`; return; }
    const st = G.SCFusion.readState();
    if (view === 'error' || !plain(st) || !plain(st.me)) {
      root.setAttribute('data-phase', 'error');
      panel.innerHTML = `<div class="pc-fusion-error" role="alert"><p>${esc(L('error'))}</p><button type="button" data-sc-retry="1">${esc(L('retry'))}</button></div>`;
      kit(panel); panel.querySelector('[data-sc-retry]').onclick = load; return;
    }
    const [phase, detail] = phaseLine(st), cap = (st.rewards?.book || []).reduce((m, t) => Math.max(m, t.need), 0) || 1;
    const claims = st.me.claims || {}, pct = Math.min(100, Math.round(100 * st.me.charge / cap));
    root.setAttribute('data-phase', ['soon', 'live', 'after', 'closed'].includes(st.phase) ? st.phase : 'closed');
    panel.innerHTML = tab === 'board' ? leaderboardHtml() : `<header class="pc-fusion-head"><div><span class="pc-eyebrow">${esc(phase)}</span><h3>${esc(L('title'))}</h3><p>${esc(detail)}</p></div>
      <div class="pc-fusion-charge"><span><i class="fu26-shard" aria-hidden="true"></i>${esc(L('charge', st.me.charge, cap))}</span><div class="pc-fusion-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${cap}" aria-valuenow="${Math.min(cap, st.me.charge)}"><i style="width:${pct}%"></i></div>
      <small>${esc(L('today', claims.today || 0, claims.dailyCap || st.rules?.limits?.dailyCap || 0))}</small></div></header>
      ${rewardsHtml(st)}
      <div class="pc-body pc-fusion-body"><div class="pc-grid pc-fusion-grid">${rows(st).map(cardHtml).join('')}</div>
      <aside class="pc-panel pc-fusion-panel"><section><h3>${esc(L('book'))}</h3>${chargeRule(st)}<ol class="pc-fusion-tiers">${(st.rewards?.book || []).map(t => tierHtml(st, t)).join('')}</ol></section>
      <section><h3>${esc(L('board'))}</h3>${boardHtml(st)}</section><section><h3>${esc(L('prizes'))}</h3>${prizeHtml(st)}</section></aside></div>`;
    for (const card of root.querySelectorAll('[data-sc-card]')) {
      const row = rows(st).find(r => r.formKey === card.dataset.scCard), mode = MODES[lookOf(row)];
      // The model shows the look being viewed: the base species (normal / shiny) or the fusion skin (fusion / shiny fusion).
      const key = mode === 'fusion' || mode === 'shinyFusion' ? row.formKey : row.baseDex;
      // Same visual size for every model: the integer scale that brings this sprite's body to the target height.
      const k = modelScale(key, MODEL_BODY);
      try { card.querySelector('.pc-sprite').appendChild(G.UI.spriteCanvas(key, 220, 200, { scale: k, shadow: true, shiny: mode === 'shiny' || mode === 'shinyFusion' })); } catch { /* art missing */ }
    }
    for (const tile of root.querySelectorAll('[data-sc-reward-skin]')) {
      const f = forms().find(x => x.formKey === tile.dataset.scRewardSkin);
      if (f) try { tile.querySelector('.pc-sprite').appendChild(G.UI.spriteCanvas(f.formKey, 92, 72, { scale: modelScale(f.formKey, 64, f.baseDex === 646 ? 1 : 2), shadow: true })); } catch { /* art missing */ }
    }
    for (const holder of root.querySelectorAll('[data-sc-tier-skin]')) {
      try { holder.appendChild(G.UI.spriteCanvas(holder.dataset.scTierSkin, 24, 24, { scale: 1, shadow: false })); } catch { /* art missing */ }
    }
    kit(panel);
    root.querySelectorAll('[data-sc-mode]').forEach(b => { b.onclick = () => setMode(+b.dataset.scDex, b.dataset.scMode, b.dataset.scForm); });
    root.querySelectorAll('[data-sc-nick]').forEach(b => { b.onclick = () => openCard(b); });
    root.querySelectorAll('[data-sc-clan]').forEach(b => { b.onclick = () => G.ClansUI?.openDirectory?.(); });
    root.querySelectorAll('[data-sc-step]').forEach(b => { b.onclick = () => stepLook(b.dataset.scForm, +b.dataset.scStep); });
    root.querySelectorAll('[data-sc-pick]').forEach(b => { b.onclick = () => { pickFor = b.dataset.scPick; render(); }; });
    root.querySelectorAll('[data-sc-cancel]').forEach(b => { b.onclick = () => { pickFor = null; render(); }; });
    root.querySelectorAll('[data-sc-claim]').forEach(b => { b.onclick = () => claim(b.dataset.scClaim, b.dataset.scKey, b.dataset.scPickform); });
  }

  function failText(r) {
    const s = r?.body?.status || r?.error || '';
    const map = { locked: 'err.locked', closed: 'err.closed', 'skin-taken': 'err.skinTaken', applied: 'err.applied', pick: 'err.pick',
      'no-save': 'err.save', 'save-line': 'err.save', identity: 'err.save', conflict: 'err.conflict', 'local-changed': 'err.conflict',
      busy: 'err.busy', 'cloud-refused': 'err.busy', 'sc-feature-off': 'err.off', off: 'err.off' };
    return map[s] ? L(map[s]) : r?.status === 0 || r?.error === 'offline' ? G.L('online.offline') : L('err.refused');
  }

  /* One claim intent. The button is disabled while it is in flight; the answer is the server's, the view reloads. */
  async function claim(kind, key, pick) {
    if (busy || !inside || (kind !== 'milestone' && kind !== 'prize')) return;
    const id = serial; busy = kind + ':' + key; render();
    let r; try { r = await G.SCFusion.claim(kind, String(key), pick || undefined); } catch { r = { ok: false, error: 'unavailable' }; }
    busy = null; pickFor = null;
    if (id !== serial || !inside) return;
    G.UI.toast(r && r.ok ? L(r.body?.status === 'claimed' ? 'alreadyClaimed' : 'granted') : failText(r), 2600);
    if (r && r.ok) G.UI.refreshCoins();
    load();
  }

  /* Style switch: the model validates, the save field is uploaded, and the canonical answer decides what is shown. */
  async function setMode(dex, mode, formKey) {
    if (busy || !inside || !G.DB.save) return;
    const m = model(), save = G.DB.save;
    const res = m ? m.setStyle(save, dex, mode, mode === 'fusion' || mode === 'shinyFusion' ? formKey : null) : { ok: false, reason: 'form' };
    if (!res.ok) { G.UI.toast(G.L(LOCK_KEY[res.reason] || 'scLock.form'), 2600); return; }
    const id = serial; busy = 'style'; render();
    save.scStyle = JSON.parse(JSON.stringify(res.scStyle));
    if (save.partner === dex && (mode === 'normal' || mode === 'shiny')) save.partnerShiny = mode === 'shiny';
    G.DB.commit();
    let pushed = false, confirmed = null;
    try { pushed = await G.Cloud.push(); confirmed = await G.SCFusion.refreshAppearance(); } catch { pushed = false; }
    busy = null;
    if (id !== serial || !inside) return;
    if (!pushed || confirmed?.ok !== true) G.UI.toast(L('err.style'), 2600);
    render();
  }

  /* Background sync from the menu: at most once per five minutes per identity, and only while the server advertises it. */
  function menuShown() {
    refreshButton();
    if (!shown() || syncing || (identity() === syncedIdentity && Date.now() - syncedAt < SYNC_EVERY)) return;
    syncing = (async () => {
      try {
        await G.SCFusion.refreshCapability();
        if (G.SCFusion.enabled) await G.SCFusion.refreshAppearance();
        syncedAt = Date.now(); syncedIdentity = identity();
      } catch { /* The ordinary sprite stays; the next menu opening tries again. */ }
      finally { syncing = null; }
      G.Fu26Event?.sync();
      repaintPartner();
    })();
  }
  function repaintPartner() {
    const s = G.DB.save, cv = document.getElementById('menu-partner');
    if (!s || !cv || !G.UI.isOpen('scr-menu') || !G.DEX_BY[s.partner]) return;
    const look = G.SCLook?.lookFor(s.partner) || null, sig = look ? look.key + (look.shiny ? '/s' : '') : '';
    if (sig === lastLook) return;
    lastLook = sig;
    const shiny = !!s.partnerShiny && G.DB.ownsShiny(s.partner);
    G.UI.sprite(cv, look ? look.key : s.partner, { lively: true, scale: 4, hero: true, shiny: look ? look.shiny : shiny });
  }

  /* Entry from the fu26 menu banner: the PC screen is already open; switch it to this view. False while not advertised. */
  function open() { if (!shown() || !root) return false; if (!inside) enter(); return inside; }

  if (typeof G.Server?.listen === 'function') G.Server.listen(() => refreshButton());
  return Object.freeze({ attach, leave, open, menuShown, get active() { return inside; }, get view() { return view; } });
})();

/* fu26 look of the Fusion event (sc-fusion-1): a banner above the Play group of the main menu opens the event hub, which is
   the Fusions view of the Pokémon screen (G.SCFusionUI above) dressed in the fu26 art (css/sc-fusion.css, fu26 section;
   assets/event-fu26). Rules, charge, book, board and prizes are the existing server event; nothing here grants anything.
   Shown only while /api/me advertises the event (server flag SC_FUSION_EVENT=1 with a valid window) to a signed-in player,
   and hidden once the last state answer says the event is closed. It sends no request of its own: the phase line is read
   from the last validated state that G.SCFusionUI.menuShown refreshed. Without the advertisement no element is created, so
   the menu stays exactly as it is. The text uses the existing Fusion dictionary keys. */
G.Fu26Event = (() => {
  const DAY = 86400000, HOUR = 3600000;
  let banner = null;
  const L = (key, ...a) => G.L('scFusion.' + key, ...a);
  const advertised = () => G.SCFusion?.advertised === true && G.Cloud?.signedIn === true;
  const lastState = () => { try { const st = G.SCFusion?.readState?.(); return st && typeof st === 'object' ? st : null; } catch { return null; } };
  const span = (key, ms) => L(key, Math.floor(Math.max(0, ms) / DAY), Math.floor((Math.max(0, ms) % DAY) / HOUR));
  const date = at => { try { return new Date(at).toLocaleDateString(G.I18n.locale()); } catch { return new Date(at).toISOString().slice(0, 10); } };

  /* "Event live · 9 d 4 h left"; empty until the first state answer of this identity. */
  function phaseLine(st) {
    if (!st || !Number.isFinite(st.now)) return '';
    if (st.phase === 'soon') return L('phase.soon') + ' · ' + span('startsIn', st.start - st.now);
    if (st.phase === 'live') return L('phase.live') + ' · ' + span('timeLeft', st.end - st.now);
    if (st.phase === 'after') return L('phase.after') + ' · ' + L('claimUntil', date(st.claimUntil));
    return '';
  }

  function remove() { if (banner) { banner.remove(); banner = null; } }

  /* Create, update or remove the banner from the current advertisement and the last state. Idempotent. */
  function sync() {
    const menu = document.getElementById('scr-menu'), play = menu ? menu.querySelector('.mg-play') : null;
    const st = lastState(), closed = !!st && (st.phase === 'closed' || st.phase === 'off');
    if (!advertised() || closed || !play || !play.parentElement) { remove(); return false; }
    if (!banner || banner.parentElement !== play.parentElement) {
      remove();
      banner = document.createElement('button');
      banner.type = 'button';
      banner.className = 'menu-item fu26-banner';
      banner.dataset.sfx = 'click';
      banner.innerHTML = '<i class="fu26-banner-ico" aria-hidden="true"></i><span class="fu26-banner-t"><b></b><small></small></span><i class="fu26-banner-go" aria-hidden="true">›</i>';
      banner.onclick = open;
      play.parentElement.insertBefore(banner, play);
    }
    banner.querySelector('b').textContent = L('title');
    const line = phaseLine(st), small = banner.querySelector('small');
    small.textContent = line;
    small.hidden = !line;
    return true;
  }

  /* Open the hub: the Pokémon screen, switched to the Fusions view. */
  function open() {
    if (!advertised() || !G.DB?.save || !G.PCUI || !G.SCFusionUI) return false;
    G.PCUI.open();
    return G.SCFusionUI.open() === true;
  }

  return Object.freeze({ sync, open, get shown() { return !!banner; } });
})();
