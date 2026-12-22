/* 1.2 online screens: first-time nick, leaderboard, profiles (own and others, opened by poketide.com/t/<nick>), mail with gifts,
   promo codes in Settings, the explorer's notebook with frames, and the place block on the run summary.
   1.3 adds the Friends tab of the leaderboard, "Add friend" on profiles, friend requests in Mail and the Daily challenge frame.
   One overlay section (#scr-online) renders whichever view is open; it sits above the menu and closes back to it. */
G.OnlineUI = (() => {
  const $ = G.UI.$;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Server mail may carry a catalog key as "i18n:<key>"; an unknown key shows no text.
  const mailText = m => { if (!m || !m.startsWith('i18n:')) return m; try { return G.L(m.slice(5)); } catch (e) { return ''; } };
  const TYPES = ['normal', 'fire', 'water', 'grass', 'electric', 'psychic', 'ice', 'fighting', 'poison', 'ground', 'flying', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel', 'fairy'];
  const TYPE_FRAME_NEED = 15;
  let nickToken = 0, el = null, view = null, boardQ = { region: null, period: 'w', season: 'current', partner: 0 }, pendingProfile = null, shownNick = false;

  let boardSerial = 0, profileSerial = 0, coopRunSerial = 0, boardTimer = null, clearPodiumSprites = () => {}, readFailed = false;
  let coopTeamsConfirmed, coopTeamsConfirmedMode;

  function overlay() {
    if (el) return el;
    el = document.createElement('section');
    el.id = 'scr-online'; el.className = 'scr dim hidden online'; el.style.zIndex = 55;   // Under Settings (60), above the menu.
    el.innerHTML = '<div class="box online-box pt-frame"><div class="row between"><h2 id="on-title"></h2><button class="btn small ghost" id="on-close"></button></div><div id="on-body" class="on-body"></div></div>';
    document.body.appendChild(el);
    el.querySelector('#on-close').textContent = G.L('html.4b0816bbd5');
    el.querySelector('#on-close').onclick = close;
    el.addEventListener('click', e => { if (e.target === el) close(); });
    return el;
  }
  function open(title, html) {
    nickToken++;   // any new view invalidates an earlier nickname dialog's pending answers
    clearPodiumSprites();
    overlay(); clearInterval(boardTimer); el.classList.toggle('board-view', view === 'board'); el.querySelector('.online-box').classList.toggle('on-board-box', view === 'board'); el.querySelector('#on-title').textContent = title; $('on-body').innerHTML = html; $('on-body').scrollTop = 0; el.classList.remove('hidden');
  }
  function close() { nickToken++; clearPodiumSprites(); clearInterval(boardTimer); boardSerial++; mailSerial++; if (el) el.classList.add('hidden'); view = null; if (G.UI.isOpen('scr-menu')) refreshMenu(); }
  const isOpen = () => !!el && !el.classList.contains('hidden');

  // Painted frames (assets/ui/frames, 48 px art with a 32 px opening; @2x for sharp screens). An empty frame keeps the ring.
  // The region reward frames (region-<id>) follow the region list of js/data/region-dex.js.
  // Ghost Night frames come from G.Event.FRAMES: those with art: true have their picture here, the rest keep their ring.
  const FRAME_ART = new Set([...TYPES.map(t => 'type-' + t), 'season1', 'top100', 'shiny10', 'dex100', 'daily', 'top3-1', 'top3-2', 'top3-3',
    ...((G.Event && G.Event.FRAMES) || []).filter(f => f.art).map(f => f.id),
    ...((G.REGION_DEX && G.REGION_DEX.regions) || []).map(r => 'region-' + r.id)]);
  // top3-1..3 are the artist's painted badge frames: when the files exist the shared frame loader requests them;
  // while a file is absent the on-av-frame error handler restores the native ring instead of fake art.
  // An event avatar (avatarArt, G.Event.avatarArt) takes the place of the Pokémon portrait when its picture ships.
  const face = (dex, shiny, art, size, framed = false) => (art && G.Event && G.Event.avatarArt(art, size, framed)) || (dex && G.DEX_BY[dex] ? G.UI.portrait(dex, shiny, size) : '');
  const ringAvatar = (dex, shiny, frame, size, art = '') => {
    const ring = frame && frame.startsWith('type-') ? G.U.TYPE_COLOR[frame.slice(5)] : { season1: '#40D6FF', top100: '#FFD640', shiny10: '#9ae6ff', dex100: '#7dffa8', daily: '#ff9a3d' }[frame] || (G.Top3Badge && G.Top3Badge.ring(frame)) || (frame && G.Event && G.Event.frameRing(frame)) || (frame && G.RegionRewards && G.RegionRewards.frameRing(frame)) || '#141028';
    return `<span class="on-av" style="--ring:${ring}">${face(dex, shiny, art, size) || `<span class="on-av-empty" style="width:${size}px;height:${size}px"></span>`}</span>`;
  };
  // art: the avatarArt of a profile or board row (event avatar); a name without its picture falls back to the dex portrait.
  const avatar = (dex, shiny, frame, size = 40, art = '') => {
    if (frame && FRAME_ART.has(frame)) {
      const box = Math.round(size * 1.25), inner = Math.round(box * 2 / 3) + 2;
      const pic = face(dex, shiny, art, inner, true) || `<span class="on-av-empty" style="width:${inner}px;height:${inner}px"></span>`;
      return `<span class="on-av framed" style="width:${box}px;height:${box}px" data-av="${esc(JSON.stringify([dex || 0, !!shiny, frame, size, typeof art === 'string' ? art : '']))}"><span class="on-av-in">${pic}</span>` +
        `<img class="on-av-frame" src="assets/ui/frames/${frame}.png" srcset="assets/ui/frames/${frame}@2x.png 2x" width="${box}" height="${box}" alt="" draggable="false"></span>`;
    }
    return ringAvatar(dex, shiny, frame, size, art);
  };
  // A frame picture that does not load falls back to the ring of its frame; a podium frame badge is dropped.
  document.addEventListener('error', e => {
    const img = e.target;
    if (!img || !img.classList) return;
    if (img.classList.contains('on-podium-frame')) { img.remove(); return; }
    const av = img.classList.contains('on-av-frame') && img.closest('.on-av.framed');
    if (!av || !av.dataset.av) return;
    const [dex, shiny, frame, size, art] = JSON.parse(av.dataset.av);
    av.outerHTML = ringAvatar(dex, shiny, frame, size, art);
  }, true);
  // Places past 1000 are not counted exactly.
  const rk = r => r.over ? r.rank + '+' : r.rank;
  // The co-op tables are added by a migration the owner applies; until then the routes refuse with boards-not-ready and
  // the window says "soon" instead of claiming the server is unreachable.
  const boardSoon = r => r.status === 503 && r.body && r.body.error === 'boards-not-ready';
  const regionName = id => (G.Regions.BY[id] || {}).name || id;
  const signInPrompt = () => G.Cloud.canSignIn
    ? `<p class="sub">${esc(G.L('online.signInBoard'))}</p><button class="btn gold" id="on-signin">${esc(G.L('cloud.signInGoogle'))}</button>`
    : `<p class="sub">${esc(G.L(G.Cloud.blockedHere ? G.Cloud.noteKey : 'online.offline'))}</p>`;
  const wireSignIn = () => { const b = $('on-signin'); if (b) b.onclick = () => G.Cloud.signIn(); };

  // ---------- nick ----------
  /* The kit nickname dialog. onDone (a function only: this is also a click handler) runs once after a successful save. Ownership rules: one Save in flight at a time; typing or saving invalidates every
     earlier availability check, and a check answer that arrives after a successful save (the name is now the player's own) or after the window was closed/replaced is ignored, never shown as "taken". */
  function openNick(onDone) {
    view = 'nick';
    open(G.L('online.nickTitle'), `<p class="sub">${esc(G.L('online.nickText'))}</p>
      <input class="field" id="on-nick" maxlength="16" autocomplete="off" spellcheck="false" translate="no">
      <p class="err" id="on-nick-err"></p><button class="btn gold" id="on-nick-ok">${esc(G.L('online.nickSave'))}</button>`);
    const inp = $('on-nick'), err = $('on-nick-err'), ok = $('on-nick-ok'), token = nickToken;
    // Ownership of this opening: the same dialog instance (token bumped by close() and by every other view), and the SAME signed-in account (js/net/server.js: Server.on, Server.me.historyKey; setNick's own
    // refresh(true) re-reads the same account, so a normal success keeps the key). Signed out, or another account, makes every pending answer foreign.
    const account = () => (G.Server.on ? (G.Server.me && G.Server.me.historyKey) || '' : null), owner = account();
    let t = null, seq = 0, busy = false, done = false;
    const mine = () => !done && owner !== null && token === nickToken && view === 'nick' && $('on-nick') === inp && account() === owner;
    inp.oninput = () => { clearTimeout(t); const n = ++seq; err.textContent = ''; t = setTimeout(async () => {
      const v = inp.value.trim(); if (v.length < 3) return;
      const r = await G.Server.checkNick(v);
      if (mine() && n === seq && inp.value.trim() === v && r.body && !r.body.free) err.textContent = G.L('online.nick.' + (r.body.reason || 'taken'));
    }, 400); };
    ok.onclick = async () => {
      if (busy || done) return;
      busy = true; ok.disabled = true; clearTimeout(t); seq++;
      const r = await G.Server.setNick(inp.value.trim());
      if (r.ok) {
        const current = mine(); done = true;
        if (!current) return;   // abandoned, replaced or foreign-account opening: no close, toast or callback (the save itself already happened server-side)
        close();
        G.UI.toast(G.L('online.nickDone', r.body.player.nick), 3500);
        if (typeof onDone === 'function') onDone();
        return;
      }
      busy = false; ok.disabled = false;
      if (mine()) err.textContent = G.L('online.nick.' + ((r.body && r.body.error) || 'server'));
    };
    setTimeout(() => inp.focus(), 50);
  }

  /* D-46: the one-time change from Settings. Step one checks the name and shows the warning; step two confirms
     "old → new". The answer refreshes the player row, so Settings and the menu show the current nick. */
  function openRename(onDone) {
    const from = G.Server.me && G.Server.me.player && G.Server.me.player.nick;
    if (!from) return;
    view = 'rename';
    const ask = (value = '') => {
      open(G.L('online.rename.title'), `<p class="sub">${esc(G.L('online.rename.text', from))}</p>
        <p class="sub"><b>${esc(G.L('online.rename.warn'))}</b></p>
        <input class="field" id="on-nick" maxlength="16" autocomplete="off" spellcheck="false" translate="no" value="${esc(value)}">
        <p class="err" id="on-nick-err"></p><button class="btn gold" id="on-rename-next">${esc(G.L('online.rename.next'))}</button>`);
      const inp = $('on-nick'), err = $('on-nick-err');
      let t = null;
      const check = async v => {
        if (v.toLowerCase() === from.toLowerCase()) return 'same';
        const r = await G.Server.checkNick(v);
        return r.body && !r.body.free ? (r.body.reason || 'taken') : r.body ? null : 'server';
      };
      inp.oninput = () => { clearTimeout(t); err.textContent = ''; t = setTimeout(async () => {
        const v = inp.value.trim(); if (v.length < 3) return;
        const why = await check(v);
        if (inp.value.trim() === v && why) err.textContent = G.L('online.nick.' + why);
      }, 400); };
      $('on-rename-next').onclick = async () => {
        const v = inp.value.trim(), why = await check(v);
        if (why) { err.textContent = G.L('online.nick.' + why); return; }
        confirmStep(v);
      };
      setTimeout(() => inp.focus(), 50);
    };
    const confirmStep = to => {
      open(G.L('online.rename.title'), `<p class="sub" translate="no">${esc(G.L('online.rename.confirm', from, to))}</p>
        <p class="sub"><b>${esc(G.L('online.rename.warn'))}</b></p><p class="err" id="on-nick-err"></p>
        <div class="row wrap" style="gap:8px"><button class="btn gold" id="on-rename-ok">${esc(G.L('online.rename.ok'))}</button>
        <button class="btn" id="on-rename-back">${esc(G.L('online.rename.back'))}</button></div>`);
      const ok = $('on-rename-ok');
      $('on-rename-back').onclick = () => ask(to);
      ok.onclick = async () => {
        ok.disabled = true;                    // one tap, one request
        const r = await G.Server.renameNick(to, from);
        if (r.ok) { close(); G.UI.toast(G.L('online.nickDone', (r.body.player && r.body.player.nick) || to), 3500); if (onDone) onDone(); return; }
        $('on-nick-err').textContent = G.L('online.nick.' + ((r.body && r.body.error) || 'server'));
        if (r.body && r.body.error === 'taken') { ok.disabled = false; ask(to); $('on-nick-err').textContent = G.L('online.nick.taken'); }
        else if (onDone) onDone();
      };
      setTimeout(() => ok.focus(), 50);
    };
    ask();
  }

  // ---------- leaderboard ----------
  const boardNick = x => typeof x.nick === 'string' && x.nick.trim() ? x.nick : '';
  function boardAvatar(x, size) {
    const chosen = x.avatarDex && G.DEX_BY[x.avatarDex];
    const badge = G.Top3Badge ? G.Top3Badge.frame(x.top3) : '';
    return avatar(chosen ? x.avatarDex : x.partner, chosen ? x.avatarShiny : false, badge || (typeof x.frame === 'string' ? x.frame : ''), size, x.avatarArt);
  }
  function wireBoardProfiles(root) {
    root.querySelectorAll('[data-board-nick]').forEach(b => { b.onclick = e => { e.preventDefault(); openProfile(b.dataset.boardNick); }; });
  }
  function paintPodiumSprites(root) {
    const entries = [];
    let closed = false, retryTimer = null;
    const visible = cv => cv.isConnected && cv.getClientRects().length && view === 'board';
    function schedule() {
      if (closed || document.hidden || retryTimer != null) return;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        for (const entry of entries) entry.draw();
      }, 250);
    }
    function unlisten(entry) {
      if (!entry.listening) return;
      entry.listening.removeEventListener('load', entry.draw);
      entry.listening.removeEventListener('error', entry.draw);
      entry.listening = null;
    }
    function closeEntry(entry) {
      if (entry.closed) return;
      entry.closed = true;
      entry.observer.disconnect(); unlisten(entry);
      G.PodiumAnim?.drop(entry.cv);
      entry.scope.close();
    }
    root.querySelectorAll('.on-podium-sprite').forEach(cv => {
      // Board rows expose the run's partner_dex as partner. Profile shiny flags are unrelated.
      const dex = Number(cv.dataset.partner), m = G.Sprites.animMeta(dex, 'Idle', false);
      if (!m) return;
      const scope = G.Sprites.createScope();
      const entry = { cv, scope, closed: false, listening: null, observer: null, draw: null };
      cv.dataset.ready = 'false'; cv.dataset.podiumClosed = 'false';
      let bounds = null;
      const draw = () => {
        if (closed || entry.closed) return;
        if (!cv.isConnected) { closeEntry(entry); return; }
        if (document.hidden || !visible(cv)) return;
        const sheet = scope.sheet(dex, 'Idle', false);
        if (!sheet) { schedule(); return; }
        if (entry.listening !== sheet.img) {
          unlisten(entry); entry.listening = sheet.img;
          sheet.img.addEventListener('load', draw); sheet.img.addEventListener('error', draw);
        }
        if (!sheet.ready) { schedule(); return; }
        if (!bounds) {
          const frame = document.createElement('canvas'); frame.width = m.w; frame.height = m.h;
          const ctx = frame.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(sheet.img, 0, 0, m.w, m.h, 0, 0, m.w, m.h);
          // Privacy browsers may refuse canvas reads: then the whole first frame is drawn.
          let pixels = null;
          try { pixels = ctx.getImageData(0, 0, m.w, m.h).data; }
          catch (error) { if (!readFailed) { readFailed = true; console.error('[Online] podium sprite without canvas read:', error); } }
          if (pixels) {
            let left = m.w, top = m.h, right = -1, bottom = -1;
            for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (pixels[(y * m.w + x) * 4 + 3]) {
              left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
            }
            if (right < left) return;
            bounds = { left, top, width: right - left + 1, height: bottom - top + 1 };
          } else bounds = { left: 0, top: 0, width: m.w, height: m.h };
        }
        const width = Math.floor(cv.parentElement.clientWidth), height = Math.floor(cv.parentElement.clientHeight);
        if (!width || !height) return;
        cv.width = width; cv.height = height;
        const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false;
        const fit = Math.min(2, width / bounds.width, height / bounds.height), scale = fit >= 1 ? Math.floor(fit) : fit;
        const w = Math.round(bounds.width * scale), h = Math.round(bounds.height * scale);
        // Trim only transparent padding of the first native frame; its lowest pixel touches the step.
        ctx.drawImage(sheet.img, bounds.left, bounds.top, bounds.width, bounds.height, Math.floor((width - w) / 2), height - h, w, h);
        cv.dataset.pixelScale = scale; cv.dataset.ready = 'true'; cv.parentElement.classList.add('on-sprite-ready');
      };
      entry.draw = draw;
      entry.observer = new ResizeObserver(draw); entry.observer.observe(cv.parentElement);
      entries.push(entry);
      draw();
    });
    const onVisibility = () => { if (!document.hidden && !closed) entries.forEach(entry => entry.draw()); };
    document.addEventListener('visibilitychange', onVisibility);
    const clear = () => {
      if (closed) return;
      closed = true;
      if (retryTimer != null) clearTimeout(retryTimer);
      retryTimer = null;
      document.removeEventListener('visibilitychange', onVisibility);
      // Explicit teardown must work even when hidden/reduced motion stops every RAF.
      for (const entry of entries) {
        entry.observer.disconnect(); unlisten(entry);
      }
      G.PodiumAnim?.drop(root);
      entries.forEach(closeEntry);
      if (clearPodiumSprites === clear) clearPodiumSprites = () => {};
    };
    clearPodiumSprites = clear;
  }
  function renderPodiums(rows) {
    clearPodiumSprites();
    const podium = $('on-podiums');
    podium.classList.toggle('hidden', !rows.length);
    podium.parentNode.classList.toggle('on-has-podium', !!rows.length);
    // Take the API's first three entries without sorting or changing their ranks. Slots are displayed 2-1-3.
    const slots = [[rows[1], 2], [rows[0], 1], [rows[2], 3]].filter(([x]) => x);
    podium.innerHTML = rows.length ? `<h3 class="on-podium-title">${esc(G.L('board.podiumTitle'))}</h3><div class="on-podium-steps">${slots.map(([x, slot]) => {
      const nick = boardNick(x), name = nick || G.L('board.podiumUnknown'), time = G.U.mmss(x.time);
      return `<button type="button" class="on-podium on-podium-${slot}" data-rank="${esc(x.rank)}" ${nick ? `data-board-nick="${esc(nick)}"` : 'disabled'} aria-label="${esc(G.L('board.podiumProfile', x.rank, name, time))}" title="${esc(name)}">
        <span class="on-podium-name" translate="no">${esc(name)}</span>${G.Top3Badge ? G.Top3Badge.chip(x.top3) : ''}<span class="on-podium-meta"><span class="on-podium-time">${esc(time)}</span>${FRAME_ART.has(x.frame) ? `<img class="on-podium-frame" src="assets/ui/frames/${x.frame}.png" width="24" height="24" alt="" aria-hidden="true" draggable="false">` : ''}</span>
        <span class="on-podium-stage" aria-hidden="true"><span class="on-podium-sprite-fallback"></span><canvas class="on-podium-sprite" data-partner="${esc(Number.isSafeInteger(x.partner) ? x.partner : 0)}"></canvas></span><span class="on-podium-step"><b class="on-podium-rank">#${esc(x.rank)}</b></span></button>`;
    }).join('')}</div>` : '';
    wireBoardProfiles(podium);
    paintPodiumSprites(podium);
  }
  async function openBoard() {
    view = 'board';
    const serial = ++boardSerial;
    if (!boardQ.region) boardQ.region = G.Regions.ensure(G.DB.save).selected;
    const limited = boardQ.period === 'd' || boardQ.period === 'm';
    if (limited) { boardQ.partner = 0; boardQ.friends = false; }
    if (!G.Server.on) boardQ.friends = false;
    boardQ.season = boardQ.period === 'a' ? 'all' : 'current';
    const periods = [['d', 'board.daily'], ['w', 'board.weekly'], ['m', 'board.monthly'], ['a', 'online.allTime'], ['shiny', 'trainer.board'],
      ['coop', 'board.coopBest'], ['coopkills', 'board.coopKills'], ['duel', 'board.duelRating']];
    // Clans tab (all-time clan board) only while the server reports CLAN_BOARD_ENABLED; js/ui/clans-board-ui.js renders it.
    const clansTab = !!G.ClansBoard?.available();
    if (clansTab) periods.push(['clans', 'clans.boardTab']);
    else if (boardQ.period === 'clans') boardQ.period = 'a';
    if (G.GengarCaveUI) periods.push(['event', 'event.menu']);
    // T041 (spec §2): every season board has This season + All time. Solo: a "This season" period next to the four
    // periods. Clans / Co-op runs / Duel: a This season | All time switch inside the tab (below). Only while
    // G.SeasonsUI.available(); otherwise the tab list and every board are the released ones.
    const seasonsOn = !!G.SeasonsUI?.available();
    if (seasonsOn) periods.splice(4, 0, ['season', 'seasons.thisSeason']);
    else if (boardQ.period === 'season') boardQ.period = 'w';
    const modes = [['all', 'board.allPlayers'], ...(!limited ? [['partner', 'online.byPartner'], ...(G.Server.on ? [['friends', 'online.friendsTab']] : [])] : [])];
    const mode = boardQ.friends ? 'friends' : boardQ.partner ? 'partner' : 'all';
    open(G.L('online.boardTitle'), `<div class="on-period-row"><div class="tabs on-tabs" role="tablist">${periods.map(([k,l]) => `<button class="gen-tab ${boardQ.period === k ? 'on' : ''}" role="tab" aria-selected="${boardQ.period === k}" data-period="${k}" ${k === 'd' ? `title="${esc(G.L('board.dailyHint'))}"` : ''}>${esc(G.L(l))}</button>`).join('')}</div><small id="on-reset"></small></div>
      <div class="on-regions" role="group" aria-label="${esc(G.L('board.region'))}">${G.Regions.ALL.map(r => `<button class="gen-tab ${r.id === boardQ.region ? 'on' : ''}" aria-pressed="${r.id === boardQ.region}" data-region="${r.id}">${esc(r.name)}</button>`).join('')}</div>
      <div class="row on-filters">${modes.map(([k,l]) => `<button class="btn small ${mode === k ? '' : 'ghost'}" data-mode="${k}">${esc(G.L(l))}</button>`).join('')}
      ${mode === 'partner' ? `<select id="on-partner">${G.STARTERS.map(s => `<option value="${s.dex}" ${s.dex === boardQ.partner ? 'selected' : ''}>${esc(G.DEX_BY[s.dex].name)}</option>`).join('')}</select>` : ''}
      ${boardQ.friends ? `<small>${esc(G.L('board.friendsLimit'))}</small>` : ''}</div>
      <div class="on-board-layout"><section id="on-podiums" class="on-podiums hidden" aria-label="${esc(G.L('board.podiumTitle'))}"></section><div id="on-board" class="on-board"><p class="sub">${esc(G.L('online.loading'))}</p></div></div><div id="on-mine" class="on-mine"></div>`);
    el.querySelectorAll('[data-period]').forEach(b => { b.onclick = () => {
      // The archived cave keeps its own board and claim rules after the live event ends.
      if (b.dataset.period === 'event') { close(); return G.GengarCaveUI.open('board'); }
      boardQ.period = b.dataset.period; return openBoard();
    }; });
    // One wiring point for the whole window: the Co-op runs tab shows the same region strip as the solo tabs, so the
    // region buttons (and the scroll that keeps the active tab and region on screen) are attached before any branch.
    el.querySelectorAll('[data-region]').forEach(b => { b.onclick = () => { boardQ.region = b.dataset.region; openBoard(); }; });
    const keepVisible = (strip, selected) => { if (strip && selected) strip.scrollLeft = selected.offsetLeft - strip.offsetLeft - 8; };
    keepVisible(el.querySelector('.on-tabs'), el.querySelector('.on-tabs .gen-tab.on'));
    keepVisible(el.querySelector('.on-regions'), el.querySelector('.on-regions .on'));
    if (seasonsOn) $('on-reset').textContent = G.SeasonsUI.headerText();
    const seasonAlive = () => view === 'board' && serial === boardSerial;
    if (boardQ.period === 'season') {
      el.querySelector('.on-filters').style.display = 'none';
      return G.SeasonsUI.render($('on-board'), $('on-mine'), seasonAlive, { board: 'solo', region: boardQ.region });
    }
    // Clans / Co-op runs / Duel: the season switch; "This season" renders the season board, "All time" the released tab.
    const seasonBoard = { clans: 'clans', coop: 'coop', duel: 'duel' }[boardQ.period];
    if (seasonsOn && seasonBoard) {
      const pick = (boardQ.seasonView ||= {})[seasonBoard] || 'season';
      const other = 'online.allTime';   // spec §2: "This season" and "All time" (All time = the released board of the tab)
      el.querySelector('.on-board-layout').insertAdjacentHTML('beforebegin', `<div class="row wrap on-season-switch" role="tablist">${[['season', 'seasons.thisSeason'], ['all', other]]
        .map(([k, l]) => `<button type="button" class="btn small ${pick === k ? '' : 'ghost'}" role="tab" aria-selected="${pick === k}" data-season-view="${k}">${esc(G.L(l))}</button>`).join('')}</div>`);
      el.querySelectorAll('[data-season-view]').forEach(b => { b.onclick = () => { boardQ.seasonView[seasonBoard] = b.dataset.seasonView; openBoard(); }; });
      if (pick === 'season') {
        el.querySelector('.on-filters').style.display = 'none';
        if (seasonBoard !== 'coop') el.querySelector('.on-regions').style.display = 'none';
        return G.SeasonsUI.render($('on-board'), $('on-mine'), seasonAlive, { board: seasonBoard, region: boardQ.region });
      }
    }
    if (boardQ.period === 'clans') {
      el.querySelector('.on-regions').style.display = 'none';
      el.querySelector('.on-filters').style.display = 'none';
      return G.ClansBoard.render($('on-board'), $('on-mine'), () => view === 'board' && serial === boardSerial);
    }
    if (boardQ.period === 'shiny') {
      el.querySelector('.on-regions').style.display = 'none';
      el.querySelector('.on-filters').style.display = 'none';
      const r = await G.Server.shinyBoard(false);
      if (view !== 'board' || serial !== boardSerial) return;
      const rows = r.status === 200 && Array.isArray(r.body?.rows) ? r.body.rows : [];
      $('on-board').innerHTML = r.status !== 200 ? `<p>${esc(G.L('online.offline'))}</p>` : rows.length ? `<table class="on-table"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th scope="col" aria-label="${esc(G.L('boardLabels.avatar'))}"></th><th scope="col">${esc(G.L('board.colPlayer'))}</th><th scope="col" class="num">${esc(G.L('boardLabels.shinySpecies'))}</th></tr></thead><tbody>${rows.map(x => `<tr><td>${x.rank}</td><td>${boardAvatar(x, 24)}</td><td><a href="#" class="on-plink" data-board-nick="${esc(x.nick)}" translate="no">${esc(x.nick)}</a></td><td>${x.shinySpecies} ★</td></tr>`).join('')}</tbody></table>` : `<p>${esc(G.L('trainer.empty'))}</p>`;
      wireBoardProfiles($('on-board'));
      if (G.Server.on) {
        const mine = await G.Server.shinyBoard(true);
        if (view !== 'board' || serial !== boardSerial) return;
        $('on-mine').textContent = mine.status !== 200 ? G.L('online.offline') : mine.body?.me ? G.L('trainer.place', mine.body.me.rank, mine.body.me.shinySpecies) : G.L('trainer.empty');
      }
      return;
    }
    // Co-op and Duel boards (server/coop-board.js, /api/duel/board). They share the window but not its filters.
    // The ranked co-op view (js/ui/coop-leaderboard.js) is OFF until the server answers with ranked:true; while it is off
    // the released markup below is what the window renders.
    const lb = G.CoopLeaderboard && G.CoopLeaderboard.active() ? G.CoopLeaderboard : null;
    if (boardQ.period === 'coop') {
      el.querySelector('.on-filters').style.display = 'none';
      const comp = boardQ.composition || 2;
      const reqMode = G.COOP_CONFIG?.boardTeams; // read before the await: the answer belongs to the mode it was asked under
      const r = await G.Server.coopBest({ composition: comp, region: boardQ.region });
      if (view !== 'board' || serial !== boardSerial) return;
      const rows = r.status === 200 && Array.isArray(r.body?.rows) ? r.body.rows : [];
      const tabs = [2, 3, 4].map(n => `<button class="btn small ${n === comp ? '' : 'ghost'}" data-comp="${n}">${esc(G.L('board.composition', n))}</button>`).join('');
      /* V2 team board (server flag COOP_BOARD_V2): podium, team list, How it is ranked, your best team, run detail. Only
         when the server answered teams:true; otherwise the released/ranked markup below is unchanged. No difficulty tabs:
         only 'normal' exists today (server/coop-config.js). */
      /* The V2 view is selected by THIS successful server answer (review B P1): a fresh page starts with the ranked view
         off, and only a teams:true answer switches to it (setRanked keeps the later tabs consistent). Any other answer keeps
         the released or V1 markup below byte for byte. */
      const teams = r.status === 200 && G.CoopLeaderboard && G.CoopLeaderboard.teamsOn(r.body) ? G.CoopLeaderboard : null;
      if (r.status === 200) { coopTeamsConfirmed = Boolean(teams); coopTeamsConfirmedMode = reqMode; }
      if (teams) {
        teams.setRanked(true);
        const lb = teams;
        const podium = $('on-podiums');
        podium.innerHTML = lb.teamPodium(r.body.rows);
        podium.classList.toggle('hidden', !r.body.rows.length);
        podium.parentNode.classList.toggle('on-has-podium', !!r.body.rows.length);
        $('on-board').innerHTML = `<div class="row wrap">${tabs}</div>` + lb.howRanked() + lb.teamTable(r.body.rows, r.body.me && r.body.me.runId);
        $('on-mine').textContent = lb.myTeam(r.body);
        el.querySelectorAll('[data-comp]').forEach(b => { b.onclick = () => { boardQ.composition = +b.dataset.comp; openBoard(); }; });
        /* Run detail: a pending state at once, its own request serial (only the latest click may paint), Back reopens the
           board, Retry asks again for the same run. */
        const showRun = async runId => {
          const mineSerial = ++coopRunSerial;
          podium.classList.add('hidden');
          const paint = d => {
            const detail = $('on-board');
            const showCards = G.COOP_BOARD_V2_TRAINER_CARD_ENABLED === true && typeof G.TrainerCard?.open === 'function';
            detail.innerHTML = lb.runDetail(d, showCards);
            const back = $('on-board').querySelector('[data-coop-back]');
            if (back) back.onclick = () => openBoard();
            const retry = $('on-board').querySelector('[data-coop-retry]');
            if (retry) retry.onclick = () => showRun(runId);
            if (showCards) detail.querySelectorAll('[data-coop-card]').forEach(button => {
              button.onclick = () => {
                if (view !== 'board' || serial !== boardSerial || mineSerial !== coopRunSerial) return;
                const nick = d.body.members[Number(button.dataset.coopCard)]?.nick;
                return G.TrainerCard.open(nick);
              };
            });
          };
          paint({ status: 'loading' });
          const d = await G.Server.coopRun(runId);
          if (view !== 'board' || serial !== boardSerial || mineSerial !== coopRunSerial) return;
          paint(d);
        };
        el.querySelectorAll('[data-coop-run]').forEach(b => { b.onclick = e => { if (e && e.preventDefault) e.preventDefault(); return showRun(b.dataset.coopRun); }; });
        return;
      }
      $('on-board').innerHTML = `<div class="row wrap">${tabs}</div>` + (lb
        ? lb.panel({ kind: 'best', status: r.status, body: r.body, soon: boardSoon(r) })
        : (r.status !== 200 ? `<p class="sub">${esc(G.L(boardSoon(r) ? 'board.coopSoon' : 'online.offline'))}</p>` : rows.length
          ? `<table class="on-table"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th>${esc(G.L('board.colTeam'))}</th><th class="num">${esc(G.L('board.colTime'))}</th><th class="num">${esc(G.L('boardLabels.knockouts'))}</th></tr></thead><tbody>${rows.map(x => `<tr><td class="rk">${x.rank}</td><td translate="no">${esc((x.team || []).join(', '))}</td><td class="num">${G.U.mmss(x.timeMs / 1000)}</td><td class="num">${x.kills.toLocaleString(G.I18n.locale())}</td></tr>`).join('')}</tbody></table>`
          : `<p class="sub">${esc(G.L('board.coopEmpty'))}</p>`));
      $('on-mine').textContent = lb ? lb.mine({ kind: 'best', status: r.status, body: r.body })
        : (r.status === 200 && r.body?.me ? G.L('board.coopMe', rk(r.body.me), G.U.mmss(r.body.me.timeMs / 1000)) : '');
      /* A V1<->V2 config switch in the same tab drops the answer cached under the old mode (review A, ledger 1437). */
      if (coopTeamsConfirmedMode !== G.COOP_CONFIG?.boardTeams) coopTeamsConfirmed = undefined;
      if (G.COOP_BOARD_V2_RETRY_ENABLED === true && (coopTeamsConfirmed ?? G.COOP_CONFIG?.boardTeams) === true &&
          r.status !== 200 && !boardSoon(r)) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn small';
        retry.dataset.coopBoardRetry = '';
        retry.textContent = G.L('coop.ui.retry');
        retry.onclick = () => {
          if (view === 'board' && serial === boardSerial) return openBoard();
        };
        $('on-board').appendChild(retry);
      }
      el.querySelectorAll('[data-comp]').forEach(b => { b.onclick = () => { boardQ.composition = +b.dataset.comp; openBoard(); }; });
      return;
    }
    if (boardQ.period === 'coopkills') {
      el.querySelector('.on-regions').style.display = 'none';
      el.querySelector('.on-filters').style.display = 'none';
      const r = await G.Server.coopKills();
      if (view !== 'board' || serial !== boardSerial) return;
      const rows = r.status === 200 && Array.isArray(r.body?.rows) ? r.body.rows : [];
      if (r.status === 200 && r.body?.resetsAt) {
        const resetAt = r.body.resetsAt;
        const reset = () => {
          if (view !== 'board' || serial !== boardSerial) return;
          const mins = Math.max(0, Math.ceil((resetAt - Date.now()) / 60000));
          $('on-reset').textContent = G.L('board.resets', Math.floor(mins / 60), mins % 60);
        };
        reset(); boardTimer = setInterval(reset, 60000);
      }
      const myNick = G.Server.me?.player?.nick;
      $('on-board').innerHTML = lb
        ? lb.panel({ kind: 'kills', status: r.status, body: r.body, soon: boardSoon(r), myNick })
        : (r.status !== 200 ? `<p class="sub">${esc(G.L(boardSoon(r) ? 'board.coopSoon' : 'online.offline'))}</p>` : rows.length
          ? `<table class="on-table"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th>${esc(G.L('board.colPlayer'))}</th><th class="num">${esc(G.L('boardLabels.knockouts'))}</th><th class="num">${esc(G.L('board.colRuns'))}</th></tr></thead><tbody>${rows.map(x => `<tr class="${x.nick === myNick ? 'mine' : ''}"><td class="rk">${x.rank}</td><td translate="no">${esc(x.nick)}</td><td class="num">${x.kills.toLocaleString(G.I18n.locale())}</td><td class="num">${x.runs}</td></tr>`).join('')}</tbody></table>`
          : `<p class="sub">${esc(G.L('board.coopEmpty'))}</p>`);
      $('on-mine').textContent = lb ? lb.mine({ kind: 'kills', status: r.status, body: r.body })
        : (r.status === 200 && r.body?.me ? G.L('board.killsMe', rk(r.body.me), r.body.me.kills) : '');
      return;
    }
    if (boardQ.period === 'duel') {
      el.querySelector('.on-regions').style.display = 'none';
      el.querySelector('.on-filters').style.display = 'none';
      let b = null;
      try { b = G.DuelNet ? await G.DuelNet.board('season') : null; } catch (e) { b = null; }
      if (view !== 'board' || serial !== boardSerial) return;
      const rows = b && Array.isArray(b.rows) ? b.rows : [];
      $('on-board').innerHTML = rows.length
        ? `<table class="on-table"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th>${esc(G.L('board.colPlayer'))}</th><th class="num">${esc(G.L('board.colRating'))}</th><th class="num">${esc(G.L('board.colWld'))}</th></tr></thead><tbody>${rows.map(x => `<tr${b.me && x.account_id === b.me.account_id ? ' class="mine"' : ''}><td class="rk">${x.place}</td><td translate="no">${esc(x.name || '—')}</td><td class="num">${x.points}</td><td class="num">${x.wins}-${x.losses}-${x.draws}</td></tr>`).join('')}</tbody></table>`
        : `<p class="sub">${esc(G.L(b ? 'board.duelEmpty' : 'online.offline'))}</p>`;
      $('on-mine').textContent = b && b.me ? G.L('board.duelMe', b.me.place || '—', b.me.points) : '';
      return;
    }
    el.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => {
      boardQ.friends = b.dataset.mode === 'friends';
      boardQ.partner = b.dataset.mode === 'partner' ? boardQ.partner || G.STARTERS[0].dex : 0;
      openBoard();
    }; });
    if ($('on-partner')) $('on-partner').onchange = e => { boardQ.partner = +e.target.value; openBoard(); };
    const q = { ...boardQ };
    // Friends support weekly/all-time only; the period buttons reset unsupported filters.
    const r = await (q.friends ? G.Server.friendsBoard(q) : G.Server.board(q));
    if (view !== 'board' || serial !== boardSerial) return;
    if (r.status !== 200 || !r.body) { $('on-board').innerHTML = `<p class="sub">${esc(G.L('online.offline'))}</p>`; return; }
    const resetAt = q.friends ? (q.period === 'w' ? Date.now() + (7 - (new Date().getUTCDay() + 6) % 7) * 86400000 - (Date.now() % 86400000) : null) : r.body.resetsAt;
    const reset = () => {
      if (view !== 'board' || serial !== boardSerial) return;
      const mins = Math.max(0, Math.ceil((resetAt - Date.now()) / 60000));
      $('on-reset').textContent = (resetAt ? G.L('board.resets', Math.floor(mins / 60), mins % 60) : '') + (seasonsOn ? (resetAt ? ' · ' : '') + G.SeasonsUI.headerText() : '');
    };
    reset(); if (resetAt) boardTimer = setInterval(reset, 60000);
    const myNick = G.Server.me?.player?.nick;
    const rows = Array.isArray(r.body.rows) ? r.body.rows : [];
    renderPodiums(rows);
    $('on-board').innerHTML = rows.length ? `<table class="on-table"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th scope="col" aria-label="${esc(G.L('boardLabels.avatar'))}"></th><th scope="col">${esc(G.L('board.colPlayer'))}</th><th scope="col" class="num">${esc(G.L('board.colTime'))}</th><th scope="col" class="num">${esc(G.L('boardLabels.knockouts'))}</th></tr></thead><tbody>${rows.map(x => `<tr class="${x.nick === myNick ? 'mine' : ''}"><td class="rk">${x.rank}</td>
      <td>${boardAvatar(x, 24)}</td><td>${boardNick(x) ? `<a href="#" class="on-plink" data-nick="${esc(x.nick)}" data-board-nick="${esc(x.nick)}" translate="no">${esc(x.nick)}</a>` : `<span>${esc(G.L('board.podiumUnknown'))}</span>`}<small>${esc(G.DEX_BY[x.partner]?.name || '')}</small>${G.Top3Badge ? G.Top3Badge.chip(x.top3) : ''}</td>
      <td class="num">${G.U.mmss(x.time)}</td><td class="num">${x.kills.toLocaleString(G.I18n.locale())}</td></tr>`).join('')}</tbody></table>` : `<p class="sub">${esc(G.L(q.friends ? 'friends.empty' : 'board.empty', regionName(q.region)))}</p>`;
    wireBoardProfiles($('on-board'));
    if (!G.Server.on) { $('on-mine').innerHTML = signInPrompt(); wireSignIn(); return; }
    if (!myNick) { $('on-mine').innerHTML = `<button class="btn small" id="on-setnick">${esc(G.L('board.setNick'))}</button>`; $('on-setnick').onclick = openNick; return; }
    const ownText = mine => mine ? esc(G.L('online.myPlace', rk(mine), G.U.mmss(mine.time))) + (mine.next ? ` · ${esc(G.L('online.toNext', mine.next.rank, G.U.mmss(mine.next.gap)))}` : '') : esc(G.L('board.noRun', regionName(q.region)));
    if (q.friends) { $('on-mine').innerHTML = ownText(rows.find(x => x.nick === myNick)); return; }
    const m = await G.Server.board(q, true);
    if (view !== 'board' || serial !== boardSerial) return;
    $('on-mine').innerHTML = m.status === 200 ? ownText(m.body?.me) : esc(G.L('online.offline'));
  }

  // ---------- profile ----------
  let profileTab = 'all', profileNick = null;
  const PROFILE_MODES = ['classic', 'coop', 'duel', 'event', 'daily'];
  const PROFILE_TABS = [['all', 'online.tabAll'], ['classic', 'online.tabClassic'], ['coop', 'online.tabCoop'], ['other', 'online.tabOther']];
  async function openProfile(nick) {
    view = 'profile';
    // A new player starts on "All"; switching tabs keeps the same profile open.
    if (profileNick !== nick) { profileNick = nick; profileTab = 'all'; }
    const serial = ++profileSerial;
    const ownNick = G.Server.on && G.Server.me?.player?.nick;
    const local = ownNick && ownNick.toLowerCase() === String(nick).toLowerCase() ? G.DB?.save?.stats : null;
    // Device totals stay provisional; a successful profile read replaces them, even with lower totals.
    const pending = `<div data-stats-source="pending"><p class="sub" role="status">${esc(G.L('online.statsUnsynced'))}</p>${local ? `<div class="on-stats"><div><span>${esc(G.L('online.st.runs'))}</span><b>${Number(local.runs) || 0}</b></div><div><span>${esc(G.L('online.st.kills'))}</span><b>${(Number(local.totalKills) || 0).toLocaleString(G.I18n.locale())}</b></div></div>` : ''}</div>`;
    open(nick, pending + `<p class="sub">${esc(G.L('online.loading'))}</p>`);
    const r = await G.Server.profile(nick);
    if (view !== 'profile' || serial !== profileSerial) return;
    if (r.status !== 200 || !r.body?.player || !Array.isArray(r.body.best) || !Array.isArray(r.body.recent) || !r.body.stats || ![r.body.stats.runs, r.body.stats.kills].every(n => Number.isSafeInteger(n) && n >= 0)) {
      $('on-body').innerHTML = pending + `<p class="sub">${esc(G.L(r.status === 404 ? 'online.noPlayer' : 'online.offline'))}</p>`; return;
    }
    const d = r.body, p = d.player, s = d.stats;
    const modeName = m => G.L('online.mode.' + (PROFILE_MODES.includes(m) ? m : 'unknown'));
    const records = Array.isArray(d.records) ? d.records : [];
    const specialist = Array.isArray(d.specialist) ? d.specialist : [];
    const isOther = x => !['classic', 'coop'].includes(x.mode);
    const shown = (d.recent || []).filter(x => profileTab === 'all' ? true : profileTab === 'classic' ? x.mode === 'classic' : profileTab === 'coop' ? x.mode === 'coop' : isOther(x));
    const runRow = x => `<tr${x.counted === false ? ' class="on-run-not-counted" style="opacity:.65"' : ''}><td>${esc(regionName(x.region))}${x.counted === false ? `<br><small class="on-not-counted">${esc(G.L('online.runNotCounted'))}</small>` : ''}${x.daily ? `<br><small class="on-daily" title="${esc(x.day)}">${G.Icons.html('clock', 16)} ${esc(G.L('online.runDaily'))}</small>` : ''}<br><small class="on-mode">${esc(modeName(x.mode))}</small></td><td>${G.DEX_BY[x.partner] ? G.UI.portrait(x.partner, false, 20) : ''}</td><td class="num">${G.U.mmss(x.time)}</td><td class="num">${x.kills}</td><td class="num">${G.L('ui.ce53f5da8d')}${x.level}</td>
      <td class="on-build">${d.builds && (x.build || []).length ? `<details class="on-build-link"><summary>${esc(G.L('online.build'))}</summary><span>${(x.build || []).map(m => G.Moves.BY_ID[m.id] ? G.Icons.html('move:' + m.id, 16) : '').join('')}</span></details>` : ''}</td>${d.own ? '' : x.daily ? '<td></td>' : `<td><button class="btn small ghost on-rep" data-run="${x.id}" title="${esc(G.L('online.report'))}">!</button></td>`}</tr>`;
    // Without a chosen avatar the profile shows the partner of the latest run.
    const fallback = (d.recent[0] && d.recent[0].partner) || 0;
    const badge = G.Top3Badge ? G.Top3Badge.place(d) : 0;
    // T039 profile showcase (G.PROFILE_V2, OFF): replaces the four statistics tiles with the showcase and statistics blocks.
    const v2 = !!G.ProfileV2 && G.ProfileV2.enabled();
    $('on-body').innerHTML = `<div class="on-prof-head">${avatar(p.avatarDex || fallback, p.avatarDex ? p.avatarShiny : false, badge ? G.Top3Badge.frame(badge) : p.frame, 40, p.avatarArt)}<div><b translate="no">${esc(p.nick)}</b>${G.Top3Badge ? G.Top3Badge.chip(badge) : ''}
        <small>${p.bestRank ? esc(G.L('online.bestRank', p.bestRank, p.bestRankSeason)) : ''}</small></div></div>
      ${v2 ? G.ProfileV2.html(d, { own: d.own }) : `<p class="sub">${esc(G.L('online.statsServer'))}</p>
      <div class="on-stats" data-stats-source="server"><div><span>${esc(G.L('online.st.runs'))}</span><b>${s.runs}</b></div><div><span>${esc(G.L('online.st.kills'))}</span><b>${s.kills.toLocaleString(G.I18n.locale())}</b></div>
        <div><span>${esc(G.L('online.st.species'))}</span><b>${s.species}</b></div><div><span>${esc(G.L('online.st.shiny'))}</span><b>${s.shiny}</b></div></div>`}
      <h3>${esc(G.L('online.records'))}</h3>${records.length ? `<table class="on-table on-records"><thead><tr><th>${esc(G.L('online.recordRegion'))}</th><th>${esc(G.L('online.recordMode'))}</th><th>${esc(G.L('online.recordTime'))}</th><th>${esc(G.L('online.recordKills'))}</th></tr></thead><tbody>${records.map(x => `<tr><td>${esc(regionName(x.region))}</td><td>${esc(modeName(x.mode))}</td><td class="num">${G.U.mmss(x.time)}</td><td class="num">${x.kills}</td></tr>`).join('')}</tbody></table>` : `<p class="sub">${esc(G.L('online.recordsEmpty'))}</p>`}
      <h3>${esc(G.L('online.specialist'))}</h3>${specialist.length ? `<div class="on-specialist">${specialist.map(x => `<span class="on-specialist-chip">${G.DEX_BY[x.partner] ? esc(G.DEX_BY[x.partner].name) : '—'} · ${G.U.mmss(x.time)} · ${esc(G.L('online.place', x.rank ?? '—'))}</span>`).join('')}</div>` : `<p class="sub">—</p>`}
      <h3>${esc(G.L('online.bestByRegion'))}</h3>${d.best.length ? `<table class="on-table"><tbody>${d.best.map(runRow).join('')}</tbody></table>` : `<p class="sub">—</p>`}
      ${d.own && p.hideBuilds ? `<p class="sub">${esc(G.L('online.buildsHiddenOwner'))}</p>` : !d.builds ? `<p class="sub">${esc(G.L('online.buildsHidden'))}</p>` : ''}
      <h3>${esc(G.L('online.recent'))}</h3>
      <div class="on-tabs" role="tablist">${PROFILE_TABS.map(([k, key]) => `<button type="button" class="btn small${profileTab === k ? ' gold' : ''}" role="tab" aria-selected="${profileTab === k}" data-on-tab="${k}">${esc(G.L(key))}</button>`).join('')}</div>
      ${shown.length ? `<table class="on-table"><tbody>${shown.map(runRow).join('')}</tbody></table>` : `<p class="sub">—</p>`}      <div class="row wrap on-acts"><button class="btn small" id="on-share">${esc(G.L('online.share'))}</button>
      ${!d.own && G.TradeUI ? `<button class="btn small gold" id="on-trade">${esc(G.L('trade.offer'))}</button>` : ''}
      ${!d.own && G.FriendListUI && G.Server.on ? `<button class="btn small" id="on-friend">${esc(G.L('friends.add'))}</button>` : ''}
      ${d.own ? `<button class="btn small" id="on-hide">${esc(G.L(p.hideBuilds ? 'online.showBuildsForOthers' : 'online.hideBuildsForOthers'))}</button><button class="btn small" id="on-avatar">${esc(G.L('online.pickAvatar'))}</button><button class="btn small" id="on-frames">${esc(G.L('online.frames'))}</button>` : ''}</div>
      ${d.own && G.Server.me && G.Server.me.admin ? `<p class="note">${esc(G.L('online.adminId'))} <code translate="no">${esc(G.Server.me.accountId)}</code> · <a href="/admin" target="_blank" rel="noopener">/admin</a></p>` : ''}`;
    $('on-share').onclick = () => share(p.nick);
    if (v2) G.ProfileV2.mount($('on-body'), { onEdit: () => { close(); G.GoalsUI.open('profile'); }, onClan: async clan => { const source = () => view === 'profile' && profileSerial === serial && isOpen(); const opened = G.ClansUI?.openClan ? await G.ClansUI.openClan(clan, { stillWanted: source }) : false; if (!source()) return; if (opened) close(); else if (opened === false) G.UI.toast(G.L('profileV2.clanOther'), 3000); } });
    el.querySelectorAll('[data-on-tab]').forEach(b => { b.onclick = () => { profileTab = b.dataset.onTab; openProfile(p.nick); }; });
    if ($('on-trade')) $('on-trade').onclick = () => G.TradeUI.openOffer(p.nick);
    if ($('on-friend')) $('on-friend').onclick = async () => { $('on-friend').disabled = true; await G.FriendListUI.add(p.nick); };
    if (d.own) {
      G.SocialFollow?.mountProfile($('on-body'));
      $('on-hide').onclick = async () => { await G.Server.setProfile({ hide_builds: !p.hideBuilds }); openProfile(p.nick); };
      $('on-avatar').onclick = openAvatar;
      $('on-frames').onclick = openNotebook;
    }
    el.querySelectorAll('.on-rep').forEach(b => { b.onclick = async () => {
      if (!G.Server.on) { G.UI.toast(G.L('online.signInFirst'), 3000); return; }
      if (!confirm(G.L('online.reportConfirm'))) return;
      const rr = await G.Server.report(+b.dataset.run, 'player report');
      G.UI.toast(G.L(rr.ok ? 'online.reported' : 'online.offline'), 3000); b.disabled = true;
    }; });
  }
  /* 1.3.9: the nick badge at the top opens the player's own online profile (stats, Avatar, Frames), also without a board row.
     False when not signed in or without a nick yet, so the caller opens the local profile. */
  function openSelf() {
    const me = G.Server && G.Server.on && G.Server.me && G.Server.me.player;
    if (!me || typeof me.nick !== 'string' || !me.nick) return false;
    openProfile(me.nick);
    return true;
  }
  function share(nick) {
    const url = 'https://poketide.com/t/' + encodeURIComponent(nick);
    if (navigator.share) navigator.share({ title: G.GAME_NAME, url }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => G.UI.toast(G.L('online.copied'), 2500), () => prompt('', url));
    else prompt('', url);
  }

  function openAvatar() {
    view = 'avatar';
    const s = G.DB.save, own = Object.keys(s.owned || {}).map(Number).filter(d => G.DEX_BY[d]).sort((a, b) => a - b);
    // Every event avatar above the Pokémon (G.Event.showcase): the ones this save recorded from a claim can be picked, the
    // rest are grey with how to earn them (owner decision 04.11.2026).
    const evt = G.Event && G.Event.showcase ? G.Event.showcase('avatar', s) : [];
    const evtHtml = evt.length ? `<h3>${esc(G.L('event.avatarsHead'))}</h3><div class="on-frames on-grid-evt">${evt.map(a =>
      `<button class="on-frame on-cell-art ${a.owned ? '' : 'locked'}" data-art="${esc(a.id)}" title="${esc(a.label)}" ${a.owned ? '' : 'disabled style="filter:saturate(.35) brightness(.8)"'}>${G.Event.avatarArt(a.id, 40)}<small>${esc(a.label)}</small>${a.owned ? '' : `<small class="sub">${esc(a.how || G.L('online.locked'))}</small>`}</button>`).join('')}</div>` : '';
    open(G.L('online.pickAvatar'), `<p class="sub">${esc(G.L('online.avatarText'))}</p>${evtHtml}<div class="on-grid">${own.map(d =>
      `<button class="on-cell" data-dex="${d}" title="${esc(G.DEX_BY[d].name)}">${G.UI.portrait(d, false, 40)}</button>` +
      (s.shiny && s.shiny[d] ? `<button class="on-cell sh" data-dex="${d}" data-shiny="1" title="${esc(G.DEX_BY[d].name)} ★">${G.UI.portrait(d, true, 40)}</button>` : '')).join('')}</div>`);
    el.querySelectorAll('.on-cell, .on-cell-art:not([disabled])').forEach(b => { b.onclick = async () => {
      // The server checks the cloud copy of the collection, so upload first.
      await G.Cloud.push();
      const r = await G.Server.setProfile(b.dataset.art ? { avatar_art: b.dataset.art } : { avatar_dex: +b.dataset.dex, avatar_shiny: !!b.dataset.shiny });
      if (r.ok) { G.UI.toast(G.L('online.saved'), 2000); openProfile(r.body.player.nick); }
      else G.UI.toast(G.L('online.offline'), 3000);
    }; });
  }

  // ---------- notebook and frames ----------
  /* Frames: 18 by type (collect 15 species of the type) and four special ones. Unlock state comes from the local collection
     and the server row (best season place). */
  function frames() {
    const s = G.DB.save, owned = s.owned || {}, ko = s.koByDex || {}, me = G.Server.me && G.Server.me.player;
    const byType = TYPES.map(t => {
      const species = G.DEX.filter(p => p.types.includes(t));
      return { t, total: species.length, got: species.filter(p => owned[p.dex]).length, beaten: species.filter(p => ko[p.dex]).length };
    });
    const list = byType.map(x => ({ id: 'type-' + x.t, label: G.U.TYPE_NAME[x.t], open: x.got >= TYPE_FRAME_NEED, prog: Math.min(x.got, TYPE_FRAME_NEED), need: TYPE_FRAME_NEED }));
    const shinies = Object.keys(s.shiny || {}).length, species = Object.keys(owned).filter(d => G.DEX_BY[d]).length;
    list.push({ id: 'season1', label: G.L('online.fr.season1'), open: !!(me && me.bestRank && me.bestRankSeason && me.bestRankSeason <= G.ONLINE.firstSeason), prog: 0, need: 0 });
    list.push({ id: 'top100', label: G.L('online.fr.top100'), open: !!(me && me.bestRank && me.bestRank <= 100), prog: 0, need: 0 });
    list.push({ id: 'daily', label: G.L('online.fr.daily'), open: !!(G.Server.me && G.Server.me.dailyFrame), prog: 0, need: 0 });
    list.push({ id: 'shiny10', label: G.L('online.fr.shiny10'), open: shinies >= 10, prog: Math.min(shinies, 10), need: 10 });
    list.push({ id: 'dex100', label: G.L('online.fr.dex100'), open: species >= 100, prog: Math.min(species, 100), need: 100 });
    // Ghost Night frames the save recorded from a claimed Book tier or place prize (G.Event.frames, Notebook order).
    // Every Ghost Night frame (G.Event.showcase): the ones this save recorded from a claim are open, the rest grey with how
    // to earn them (owner decision 04.11.2026).
    if (G.Event && G.Event.showcase) list.push(...G.Event.showcase('frame', s).map(f => ({ id: f.id, label: f.label, open: f.owned, prog: 0, need: 0, how: f.how })));
    // Region reward frames: open once the region's reward is applied (G.RegionRewards).
    if (G.RegionRewards) list.push(...G.RegionRewards.frames(s));
    return { byType, list };
  }
  function openNotebook() {
    view = 'notebook';
    const { byType, list } = frames(), cur = G.Server.me && G.Server.me.player ? G.Server.me.player.frame : '';
    const next = list.filter(f => !f.open && f.need).sort((a, b) => (b.prog / b.need) - (a.prog / a.need))[0];
    open(G.L('online.notebook'), `${next ? `<p class="on-goal">${esc(G.L('online.nextGoal', next.label, next.prog, next.need))}</p>` : ''}
      <div class="on-types">${byType.map(x => `<div class="on-type" style="--tc:${G.U.TYPE_COLOR[x.t]}"><b>${esc(G.U.TYPE_NAME[x.t])}</b>
        <small>${esc(G.L('online.nb.got', x.got, x.total))}</small><small>${esc(G.L('online.nb.beaten', x.beaten))}</small><i style="width:${Math.round(100 * x.got / x.total)}%"></i></div>`).join('')}</div>
      <h3>${esc(G.L('online.frames'))}</h3><div class="on-frames">${list.map(f => `<button class="on-frame cell ${f.open ? '' : 'locked'} ${cur === f.id ? 'on' : ''}" data-frame="${f.id}" ${f.open && G.Server.on ? '' : 'disabled'}>
        ${avatar(G.DB.save.partner, false, f.id, 36)}<small>${esc(f.label)}</small>${f.open ? '' : `<small class="sub">${f.need ? f.prog + ' / ' + f.need : esc(f.how || G.L('online.locked'))}</small>`}</button>`).join('')}</div>
      ${G.Server.on ? '' : `<p class="sub">${esc(G.L('online.framesSignIn'))}</p>`}`);
    el.querySelectorAll('.on-frame:not([disabled])').forEach(b => { b.onclick = async () => {
      const r = await G.Server.setProfile({ frame: b.dataset.frame === cur ? '' : b.dataset.frame });
      if (r.ok) openNotebook(); else G.UI.toast(G.L('online.offline'), 3000);
    }; });
  }

  // ---------- mail ----------
  let mailSerial = 0;
  // Cloud invalidates the observed account on every sync status. Rebind an open mailbox after a completed sync.
  G.Cloud.on(st => { if (st === 'ok' && view === 'mail' && isOpen()) openMail(); });
  async function openMail() {
    const serial = ++mailSerial, initial = G.CampaignGifts.owner();
    const alive = () => serial === mailSerial && view === 'mail' && G.CampaignGifts.current(initial);
    view = 'mail';
    open(G.L('online.mail'), `<div id="on-mail"><p class="sub">${esc(G.L('online.loading'))}</p></div>`);
    if (!G.Server.on) { $('on-mail').innerHTML = signInPrompt(); wireSignIn(); return; }
    await G.Cloud.freshen();
    if (!alive()) return;
    await G.Server.refresh(true);
    if (!alive()) return;
    const owner = G.CampaignGifts.owner();
    if (G.RegionRewards) await G.RegionRewards.reconcile();   // A region reward whose answer was lost comes back first.
    if (!alive()) return;
    const r = await G.Server.gifts();
    if (!alive()) return;
    if (r.status !== 200) { $('on-mail').innerHTML = `<p class="sub">${esc(G.L('online.offline'))}</p>`; return; }
    for (const id of Array.isArray(r.body.campaignGifts) ? r.body.campaignGifts : []) {
      if (!alive()) return;
      if (!G.CampaignGifts.valid(owner)) break;
      if (!Number.isSafeInteger(id) || id <= 0 || G.CampaignGifts.has(owner.save, id)) continue;
      if (!G.CampaignGifts.prepare(owner)) break;
      const replay = await G.Server.claim(id, true);
      if (!alive()) return;
      if (replay.body && replay.body.campaign === 'discord-link' && replay.body.gift === id) grant(replay.body.reward, replay, owner);
    }
    if (!alive()) return;
    const list = r.body.gifts;
    const campaignReady = G.CampaignGifts.valid(owner);
    const offers = (G.Server.me && G.Server.me.trades) || 0;
    $('on-mail').innerHTML = list.length ? list.map(g => `<div class="on-gift panel"><div><b>${esc(G.Rewards.text(preview(g.reward)))}</b>${g.message ? `<p>${esc(mailText(g.message))}</p>` : ''}
      <small>${new Date(g.at).toLocaleDateString(G.I18n.locale())}</small></div><button class="btn small gold" data-gift="${g.id}"${g.campaign === 'discord-link' && !campaignReady ? ' disabled' : ''}>${esc(G.L('online.claim'))}</button></div>`).join('')
      : `<p class="sub">${esc(G.L('online.mailEmpty'))}</p>`;
    if (offers && G.TradeUI) $('on-mail').insertAdjacentHTML('afterbegin', `<button class="on-gift panel on-trade-note" id="on-mail-trades"><b>${esc(G.L('trade.mailNote', offers))}</b></button>`);
    if ($('on-mail-trades')) $('on-mail-trades').onclick = () => G.TradeUI.open();
    if (G.FriendListUI) G.FriendListUI.intoMail($('on-mail'), openMail);
    if (G.RegionRewards) G.RegionRewards.intoMail($('on-mail'), openMail);
    el.querySelectorAll('[data-gift]').forEach(b => { b.onclick = async () => {
      if (b.disabled || !alive()) return;
      b.disabled = true;
      const gift = list.find(g => String(g.id) === b.dataset.gift), campaign = gift && gift.campaign === 'discord-link';
      if (campaign && !G.CampaignGifts.prepare(owner)) { b.disabled = false; return; }
      const c = await G.Server.claim(b.dataset.gift, campaign);
      // K1: an ordinary gift the server has marked claimed is applied whatever happened to the mailbox meanwhile (a sync
      // status, closing or reopening it), as before W4-4; only another save or save line skips it. Campaign gifts keep
      // the full check: a skipped one comes back through recovery on the next opening.
      if (!campaign) {
        if (c.ok && G.DB.save === owner.save && G.DB.save && G.DB.save.created === owner.line) grant(c.body.reward);
        else if (c.status !== 200 && !c.archived && alive()) G.UI.toast(G.L('online.offline'), 3000);
        await G.Server.refresh(true); if (alive()) openMail();
        return;
      }
      if (!alive()) return;
      // An archived line (P2-3) gets nothing here: the linked copy was taken, and the gift waits for the next tap.
      if (c.body && c.body.campaign === 'discord-link' && c.body.gift === Number(b.dataset.gift) && (c.ok || c.body.error === 'claimed')) grant(c.body.reward, c, owner);
      else if (c.status !== 200 && !c.archived) G.UI.toast(G.L('online.offline'), 3000);
      await G.Server.refresh(true); if (alive()) openMail();
    }; });
  }
  const preview = r => { const got = []; if (r.dust) got.push({ kind: 'dust', n: r.dust }); if (r.t1) got.push({ kind: 't1', n: r.t1 }); if (r.t10) got.push({ kind: 't10', n: r.t10 });
    if (r.mon && G.DEX_BY[r.mon.dex]) got.push({ kind: 'mon', dex: r.mon.dex, shiny: r.mon.shiny }); if (r.egg && G.DEX_BY[r.egg.dex]) got.push({ kind: 'egg', dex: r.egg.dex, shiny: r.egg.shiny }); return got; };
  /* Apply a reward, keep it locally at once, then upload the save. */
  function grant(reward, campaignResponse = null, owner = null) {
    let got;
    if (campaignResponse && campaignResponse.body && campaignResponse.body.campaign === 'discord-link') {
      const result = G.CampaignGifts.apply(owner, campaignResponse);
      if (!result.done || !result.fresh) return;
      got = result.got;
    } else {
      got = G.Rewards.apply(G.DB.save, reward);
      G.DB.commit(true);
    }
    G.Cloud.push();
    G.UI.refreshCoins && G.UI.refreshCoins();
    G.UI.toast(G.L('online.received', G.Rewards.text(got)), 4500);
  }

  // ---------- promo field in Settings → Account ----------
  function promoField(box) {
    box.insertAdjacentHTML('beforeend', `<div class="set-sec"><h3>${esc(G.L('online.promo'))}</h3><div class="row wrap" style="gap:8px">
      <input class="field" id="on-promo" maxlength="32" autocomplete="off" spellcheck="false" translate="no" style="max-width:220px">
      <button class="btn small gold" id="on-promo-ok">${esc(G.L('online.promoUse'))}</button></div><p class="err" id="on-promo-msg"></p></div>`);
    $('on-promo-ok').onclick = async () => {
      const msg = $('on-promo-msg');
      if (!G.Server.on) { msg.textContent = G.L('online.signInFirst'); return; }
      await G.Cloud.freshen();
      const r = await G.Server.promo($('on-promo').value);
      if (r.ok) { grant(r.body.reward); msg.textContent = ''; $('on-promo').value = ''; return; }
      if (r.archived) { msg.textContent = ''; return; }                // The linked copy was taken; the code is still unused.
      msg.textContent = G.L('online.promo.' + ((r.body && r.body.error) || 'server'));
    };
  }

  // ---------- run upload queue (1.15b) ----------
  // A finished run is stored in this browser before it is sent and stays there until the server has it, so a dropped
  // connection no longer loses it from the boards. Retries come 5 s, 30 s and 2 min later, then at every menu visit. Each
  // run carries a random rid: the server answers a repeated rid with the stored run and writes no second row. Runs wait
  // for the account (nick) that played them, at most RUNQ_MAX of them, for RUNQ_AGE (with solo run saves ON: until
  // acknowledged or explicitly rejected). A retry of another run keeps
  // RUNQ_GAP after the last upload, so it never trips the server's minimum gap between two runs (server/plausible.js).
  const K_RUNQ = 'pt.runs.queue', K_RUNLAST = 'pt.runs.last', RUNQ_MAX = 5, RUNQ_AGE = 48 * 3600e3, RUNQ_GAP = 61e3, RUNQ_RETRY = [5e3, 30e3, 120e3];
  const readJson = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const writeJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* Ignored: the run stays in memory for this session. */ } };
  let runMem = null, runTimer = null, runBusy = false, runNotice = null;
  // Only public, coarse reasons are shown. Raw validation diagnostics never enter the interface.
  function runRejection(body) {
    const expired = body && ['late', 'expired', 'window'].includes(body.reason);
    return G.L('online.runNotListed', G.L(expired ? 'online.runWindow' : 'online.runUnverified'));
  }
  // The account's history key when the client knows it (null otherwise, e.g. a stand-in server without it).
  const ownerKey = () => (typeof G.Server.historyKey === 'function' ? G.Server.historyKey() : null);
  // Solo run saves (flag OFF by default): with the flag off the queue keeps its original age and size limits.
  const soloOn = () => G.Cloud?.soloRunSaveEnabled === true;
  const runQueue = () => (runMem = readJson(K_RUNQ, runMem || [])).filter(x => x && x.rid && x.run && (soloOn() || Date.now() - x.at < RUNQ_AGE));
  const saveQueue = q => { runMem = q; writeJson(K_RUNQ, q); };
  function newRid() {
    const a = new Uint8Array(12);
    try { crypto.getRandomValues(a); } catch (e) { for (let i = 0; i < a.length; i++) a[i] = Math.random() * 256 | 0; }
    return Array.from(a, x => (x & 63).toString(36).padStart(2, '0')).join('').slice(0, 20);
  }
  function queueRun(run) {
    if(run.soloRunId && soloOn()) {
      const q=runQueue(),prior=q.find(entry=>entry.rid===run.soloRunId);
      if(prior) {
        if(G.SoloRun?.finishing&&G.SoloRun.runId===run.soloRunId){prior.run=run;saveQueue(q);}
        return prior;
      }
    }
    // D-46: two owner keys. The nick can change once and the history key changes with a Telegram link, so a run is
    // sent when either still matches; an old nick stays reserved for the same account.
    const entry = { rid: run.soloRunId || newRid(), nick: G.Server.me.player.nick, historyKey: ownerKey(), at: Date.now(), tries: 0, run };
    const q = runQueue().concat(entry);
    saveQueue(soloOn() ? q : q.slice(-RUNQ_MAX));
    return entry;
  }
  /* One upload of a queued run: the response, or 'later' when it stays queued. */
  async function sendQueued(entry) {
    const solo = soloOn();
    if (!solo) writeJson(K_RUNLAST, { rid: entry.rid, at: Date.now() });
    const r = await G.Server.submitRun(Object.assign({}, entry.run, { rid: entry.rid }));
    // A fenced history row has not consumed the server's accepted-run gap. Keep it without blocking other rows.
    if(solo && r?.status!==409)writeJson(K_RUNLAST, { rid: entry.rid, at: Date.now() });
    const q = runQueue(), i = q.findIndex(x => x.rid === entry.rid);
    // Sent, or refused for good (a malformed run): it leaves the queue. Offline, a server error or a lost sign-in: it stays.
    const done = r && (r.status === 200 || r.status === 400 || r.status === 403 || r.status === 413);
    if (done) {
      if (i >= 0) { q.splice(i, 1); saveQueue(q); }
      if (r.body && r.body.listed === false && entry.run.mode !== 'coop') runNotice = { nick: entry.nick, body: r.body };
      else if (r.body && r.body.listed === true && runNotice && runNotice.nick === entry.nick) runNotice = null;
      refreshMenu();
      return r;
    }
    if (i >= 0) { q[i].tries = (q[i].tries || 0) + 1; if (solo) q[i].deferUntil=r?.status===409?Date.now()+(RUNQ_RETRY[q[i].tries-1]||120e3):0; saveQueue(q); scheduleRuns(q[i].tries); }
    if(solo && r?.status===409)return 'deferred';
    return 'later';
  }
  function scheduleRuns(tries) {
    const wait = RUNQ_RETRY[tries - 1];
    if (wait == null || runTimer) return;                 // After the third retry: at the next menu visit.
    runTimer = setTimeout(() => { runTimer = null; flushRuns(); }, wait);
  }
  /* Send what is waiting for the signed-in player, oldest first, one at a time. */
  async function flushRuns() {
    await G.C8MegaClaims.drain();
    if (runBusy || !G.Server.on) return;
    let q = runQueue();
    if (q.length !== (runMem || []).length) saveQueue(q);  // Drop runs past their age.
    if (!q.length) return;
    if (!G.Server.me || !G.Server.me.player) await G.Server.refresh();
    const nick = G.Server.me && G.Server.me.player && G.Server.me.player.nick;
    if (!nick) return;
    runBusy = true;
    try {
      const key = ownerKey();
      for (const entry of q.filter(x => x.nick === nick || (key && x.historyKey === key))) {
        if(soloOn() && entry.deferUntil>Date.now())continue;
        const last = readJson(K_RUNLAST, null);
        if (last && last.rid !== entry.rid && Date.now() - last.at < RUNQ_GAP) {
          if (!runTimer) runTimer = setTimeout(() => { runTimer = null; flushRuns(); }, RUNQ_GAP - (Date.now() - last.at));
          return;
        }
        if (await sendQueued(entry) === 'later') return;   // Still offline: the rest waits as well.
      }
    } finally { runBusy = false; }
  }

  // ---------- run summary ----------
  /* Submit a finished solo run and show the place block on the summary. Guests see the sign-in hint. */
  async function afterRun(run, c8Token = null) {
    if(run?.soloRunId) {
      if(c8Token)G.C8MegaClaims.stageSoloFinish(c8Token,run);
      else if(G.Server.me?.player)queueRun({...run,mode:'classic'});
    }
    if(run?.soloRunId && !await G.SoloRun.settled(run.soloRunId)) return null;
    // P2 #8: a co-op history row uses the same queue, rid and retry contract as an ordinary run but writes no summary
    // block and never becomes a solo board entry (the server flags it 'coop' and skips every projection).
    if (run && run.mode === 'coop') {
      if (!G.Cloud?.available || !G.Server?.on) return null;
      if (!G.Server.me || !G.Server.me.player) return null;
      return sendQueued(queueRun(run));
    }
    const typed = c8Token ? await G.C8MegaClaims.finish(c8Token, run) : null;
    const box = $('over-rank');
    if (!box) return;
    box.innerHTML = '';
    if (c8Token) {
      if (typed.typed) {
        const receipt = typed.response?.body?.megaClaim;
        if (receipt?.accepted && ['daily-ranked', 'daily-training'].includes(c8Token.record.mode)) {
          const answer = typed.response.body;
          if (G.C8MegaClaims.requiresDailyDelivery(c8Token)) {
            box.innerHTML = '<p class="sub">' + esc(G.L('online.runQueued')) + '</p>';
            return; // Canonical original reward settles at a legitimate menu; never apply its delta here.
          }
          if (c8Token.record.mode === 'daily-ranked' && !answer.repeat && answer.reward) G.OnlineUI.grant(answer.reward);
          box.innerHTML = '<p class="sub">' + esc(G.L(c8Token.record.mode === 'daily-training' ? 'daily.training' : 'daily.done', answer.me?.rank ?? '?')) + '</p>';
          return; // Replay has no native reward/me; never synthesize another grant.
        }
        box.innerHTML = '<p class="sub">' + esc(receipt?.accepted === false ? runRejection(typed.response.body) : G.L(receipt?.accepted ? 'online.runSubmitted' : 'online.runQueued')) + '</p>';
        return; // Typed finishes never enter the capped/aged native queue.
      }
    }
    if (!G.Cloud.available) return;
    if (!G.Server.on) { box.innerHTML = '<p class="sub">' + esc(G.L('online.signInBoard')) + '</p>'; return; }
    box.innerHTML = `<p class="sub" role="status" aria-live="polite">${esc(G.L('online.runSending'))}</p>`;
    if (!G.Server.me || !G.Server.me.player) await G.Server.refresh();
    if (!G.Server.me || !G.Server.me.player) { box.innerHTML = `<p class="sub">${esc(G.L('online.needNick'))}</p>`; return; }
    const runMode = G.Game.duel ? 'duel' : G.Coop?.active ? 'coop' : G.Game.event ? 'event' : G.Game.daily ? 'daily' : 'classic';
    const entry = queueRun(Object.assign({}, run, { mode: runMode }));
    // Another run uploaded under a minute ago (a queued one, as a rule): wait out the gap, or the server keeps this one off the board.
    const last = readJson(K_RUNLAST, null), wait = last ? RUNQ_GAP - (Date.now() - last.at) : 0;
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    const r = await sendQueued(entry);
    if (r === 'later') { box.innerHTML = `<p class="sub">${esc(G.L('online.runQueued'))}</p>`; return; }
    if (r && r.status === 200 && r.body && r.body.listed === false) { box.innerHTML = `<p class="sub">${esc(runRejection(r.body))}</p>`; return; }
    if (!r || r.status !== 200 || !r.body || !r.body.listed) { box.innerHTML = `<p class="sub">${esc(runRejection(r && r.body))}</p>`; return; }
    if (!r.body.seasonRank) { box.innerHTML = `<p class="sub">${esc(G.L('online.runSubmitted'))}</p>`; return; }
    const s = r.body.seasonRank, a = r.body.allRank;
    box.innerHTML = `<div class="on-rank"><b>${esc(G.L('online.newPlace', rk(s), regionName(r.body.region)))}</b>
      ${r.body.dayRank ? `<small>${esc(G.L('board.resultDaily', rk(r.body.dayRank)))}</small>` : ''}
      ${r.body.monthRank ? `<small>${esc(G.L('board.resultMonthly', rk(r.body.monthRank)))}</small>` : ''}
      ${s.next ? `<small>${esc(G.L('online.toNext', s.next.rank, G.U.mmss(s.next.gap)))}</small>` : ''}
      ${a ? `<small>${esc(G.L('online.allTimePlace', rk(a)))}</small>` : ''}</div>`;
  }

  // ---------- menu ----------
  function refreshMenu() {
    const mail = document.querySelector('#scr-menu [data-go=mail]'), board = document.querySelector('#scr-menu [data-go=board]');
    if (board) board.style.display = G.Cloud.available ? '' : 'none';
    const boardSub = board && board.querySelector('small');
    if (boardSub) {
      const notice = runNotice && runNotice.nick === G.Server.me?.player?.nick;
      boardSub.textContent = notice ? runRejection(runNotice.body) : G.L(G.SeasonsUI?.available() ? 'seasons.boardSubWeek' : 'online.boardSub');
      // Ordinary subtitles may be truncated or hidden on small screens; a refusal must remain readable.
      boardSub.style.display = notice ? 'block' : '';
      boardSub.style.whiteSpace = notice ? 'normal' : '';
      boardSub.style.overflow = notice ? 'visible' : '';
    }
    const daily = document.querySelector('#scr-menu [data-go=daily]'), friends = document.querySelector('#scr-menu [data-go=friendlist]');
    if (daily) daily.style.display = G.Cloud.available ? '' : 'none';
    if (friends) friends.style.display = G.Server.on ? '' : 'none';
    if (mail) {
      mail.style.display = G.Server.on ? '' : 'none';
      const me = G.Server.me || {}, n = (me.gifts || 0) + (me.trades || 0) + (me.friendReq || 0) + (G.RegionRewards ? G.RegionRewards.pending().length : 0), sub = mail.querySelector('small');
      if (sub) { sub.textContent = n ? G.L('online.mailNew', n) : G.L('online.mailSub'); sub.classList.toggle('gold', n > 0); }
    }
  }
  /* Called each time the menu opens: refresh the player row (at most once a minute), ask for a nick once, open a shared profile. */
  async function atMenu() {
    refreshMenu();
    // Region reward: a toast for a newly collected region and a quiet restore of lost answers; the Mail count follows.
    if (G.RegionRewards) G.RegionRewards.atMenu().then(refreshMenu, () => {});
    if (G.Server.on) {
      await G.Server.refresh();
      refreshMenu();
      if (G.Server.me && !G.Server.me.player && !shownNick && G.UI.isOpen('scr-menu')) { shownNick = true; openNick(); return; }
    }
    if (pendingProfile && G.Cloud.available) { const n = pendingProfile; pendingProfile = null; openProfile(n); }
    flushRuns();
  }

  function init() {
    G.TrainerCard?.init();
    // poketide.com/t/<nick> arrives as /?t=<nick> (see _redirects); the profile opens over the menu.
    try {
      const p = new URLSearchParams(location.search), t = p.get('t');
      if (t && /^[\p{L}\p{N}_]{3,16}$/u.test(t)) {
        pendingProfile = t; p.delete('t');
        history.replaceState(history.state, '', location.pathname + (p.toString() ? '?' + p : '') + location.hash);
      }
    } catch (e) { /* Ignored. */ }
    const ICON = { board: 'trophy', mail: 'book', notebook: 'star' };
    for (const go of ['board', 'mail', 'notebook']) {
      const b = document.querySelector(`#scr-menu [data-go=${go}]`);
      if (!b) continue;
      if (!b.querySelector('.mi-ico')) b.insertAdjacentHTML('afterbegin', `<span class="mi-ico">${G.Icons.html(ICON[go], 26)}</span>`);
      b.onclick = () => (go === 'board' ? openBoard() : go === 'mail' ? openMail() : openNotebook());
    }
    G.Server.listen(refreshMenu);
    G.Server.listen(() => { if (G.UI.refreshCoins && !document.getElementById('topbar').classList.contains('hidden')) G.UI.refreshCoins(); });
    // Signing out closes any online window (the nick prompt would otherwise cover the sign-in screen).
    G.Cloud.on(st => { if ((st === 'guest' || st === 'signed-out') && isOpen()) close(); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen() && !G.TrainerCard?.isOpen) { e.stopPropagation(); close(); } }, true);
  }

  const hasAvatarFrame = frame => FRAME_ART.has(frame) || !!G.Event?.FRAMES?.some(entry => entry.id === frame);

  return { init, atMenu, afterRun, runRejection, refreshMenu, open, avatar, hasAvatarFrame, esc, share, grant, promoField, openBoard, openProfile, openSelf, openMail, openNotebook, openNick, openRename, close, frames, get isOpen() { return isOpen(); } };
})();
