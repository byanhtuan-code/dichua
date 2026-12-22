/* Shared UI utilities: screen visibility, animated DOM canvas sprites, delegated button sounds, audio controls, notifications, coins, type chips and stars. */
G.UI = (() => {
  const $ = id => document.getElementById(id);
  let markTopbar = () => {};
  let topbarBottom = null;
  const SCREENS = ['scr-regions', 'scr-atlas', 'scr-rift-intro', 'scr-eggs', 'scr-login', 'scr-test', 'scr-menu',
                   'scr-dex', 'scr-upgrades', 'scr-gacha', 'scr-levelup', 'scr-pause', 'scr-over',
                   'scr-nick', 'scr-friends', 'scr-lobby', 'scr-rank', 'scr-item', 'scr-goals', 'scr-bond', 'scr-mod', 'scr-pick'];

  function show(id, keepMenu = false) {
    G.CardTip?.hide();
    if (id !== 'scr-pc' && G.PCUI?.active) G.PCUI.close();
    if(id!=='scr-regions'&&G.RegionsUI?.active)G.RegionsUI.close();
    if (id !== 'scr-atlas' && G.AtlasUI?.active) G.AtlasUI.close();
    for (const s of SCREENS) if (s !== id && !(keepMenu && s === 'scr-menu')) { closeSprites($(s)); $(s).classList.add('hidden'); }
    $(id).classList.remove('hidden');
    if (id === 'scr-menu') G.FXStage3?.warm?.();
  }
  function hide(id) {
    G.CardTip?.hide();
    if (id === 'scr-pc' && G.PCUI?.active) { G.PCUI.close(); return; }
    if (id === 'scr-atlas') G.AtlasUI?.close(); closeSprites($(id)); $(id).classList.add('hidden');
  }
  function hideAll() { G.CardTip?.hide(); if (G.PCUI?.active) G.PCUI.close(); G.RegionsUI?.close(); G.AtlasUI?.close(); for (const s of SCREENS) { closeSprites($(s)); $(s).classList.add('hidden'); } }
  function isOpen(id) { return !$(id).classList.contains('hidden'); }
  /* The main menu with nothing over it. Gacha, the PC, the Dex and other panels leave #scr-menu open underneath. */
  function onlyMenu() {
    return isOpen('scr-menu') && SCREENS.every(s => s === 'scr-menu' || !$(s) || !isOpen(s)) &&
      ![...document.querySelectorAll('.scr:not(.hidden), dialog[open], [aria-modal="true"]')].some(el => el.id !== 'scr-menu' && el.getClientRects().length);
  }

  /* Top bar with coins, user and sound controls outside runs. */
  function chrome(on) {
    $('topbar').classList.toggle('hidden', !on);
    $('credits-line').classList.toggle('hidden', !on);
    if (!on) $('sound-panel').classList.add('hidden');
    if (on) { refreshCoins(); G.DailyUI?.refreshStatus(); }
  }

  // 1.1b: the online nick wins over the local save name ('Player') once the server knows it.
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const shownName = () => (G.Server && G.Server.me && G.Server.me.player && G.Server.me.player.nick) || G.DB.user || '';
  function refreshCoins() {
    const s = G.DB.save;
    $('coins').textContent = s ? s.coins.toLocaleString(G.I18n.locale()) : '0';
    const t = (s && s.tickets) || { t1: 0, t10: 0 };
    $('tickets-pill').innerHTML = `${G.Icons.html('ticket', 18)} ${t.t1} &nbsp;${G.Icons.html('ticket10', 18)} ${t.t10}`;
    // Sync indicator: green means saved remotely, yellow means saving,
    // red means offline; save locally and upload after reconnection.
    const st = G.DB.guest ? 'guest' : G.DB.syncState;
    const TIP = { ok: G.L('ui.fa4a5a98b2'), syncing: G.L('ui.d61b048b31'), pending: G.L('ui.d61b048b31'),
                  offline: G.L('ui.06496d9d24'), local: G.L('ui.c97c8c0915'), guest: G.L('ui.9f614150b8') };
    // 1.1a: a Google or Telegram sign-in keeps the local guest save, so the server nick wins over the guest label too.
    const nick = G.Server && G.Server.me && G.Server.me.player && G.Server.me.player.nick;
    $('user-pill').innerHTML = G.ItemIcons.topHtml('profile', 18, G.Icons.html(nick || !G.DB.guest ? 'crown' : 'user', 18)) + ' <span translate="no">' + (nick ? esc(nick) : G.DB.guest ? G.T(G.L('ui.c065100b65')) : esc(shownName())) + '</span>' + (G.Top3Badge ? G.Top3Badge.chipForMe() : '') +
      `<i class="sync ${st}" title="${TIP[st] || ''}"></i>`;
    const name = $('user-pill').querySelector('span[translate="no"]');
    name.title = name.textContent;
    name.tabIndex = 0;
    // W3-9 shows the full name; 1.3.9: the click then goes on to the badge, which opens the profile (it used to stop here, so
    // a click on the nick never reached the profile).
    name.onclick = () => toast(name.textContent, 4000);
    name.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); name.click(); } };
    $('user-pill').title = TIP[st] || '';
    G.DailyUI?.paintStatus();
  }

  let toastEl = null, toastT = 0;
  function toast(msg, ms = 2200) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    // During a run the move slots sit at the bottom, so the toast moves up above them.
    toastEl.classList.toggle('in-run', !!(G.Game && G.Game.state === 'playing'));
    toastEl.style.display = 'block';
    clearTimeout(toastT);
    toastT = setTimeout(() => { toastEl.style.display = 'none'; }, ms);
  }

  function typeChips(types) {
    return types.map(t => `<span class="type" style="background:${G.U.TYPE_COLOR[t]}">${G.U.TYPE_NAME[t]}</span>`).join('');
  }

  /* Display the ball associated with the rarity; see G.Icons.rarity. */
  function stars(n, size = 12) { return G.Icons.rarity(n, size > 16 ? 24 : 12); }

  // Interface sounds.

  const CLICKABLE = '.btn, .menu-item, .tab, .chip, .card, .cell:not(.locked), .answer, .gen-tab';
  let lastHover = null;

  function wireSounds() {
    document.addEventListener('pointerover', e => {
      const el = e.target.closest(CLICKABLE);
      if (el && el !== lastHover && !el.disabled) G.Audio.sfx('hover');
      lastHover = el;
    });
    document.addEventListener('click', e => {
      const el = e.target.closest(CLICKABLE);
      if (!el) return;
      // Buttons with custom purchase, draw or selection sounds handle their own audio; silent placeholders too.
      if (el.dataset.sfx === 'none') return;
      if (el.disabled) { G.Audio.sfx('error'); return; }
      G.Audio.sfx(el.matches('[data-back]') ? 'back' : el.dataset.sfx || 'click');
    }, true);
  }

  /* Volume controls shared by the top bar and pause screen. */
  function soundControls(box) {
    const st = G.Audio.settings;
    box.innerHTML = G.L('ui.0c0b9cd953', G.Icons.html('sound', 18), Math.round(st.music * 100), G.Icons.html('sound', 18), Math.round(st.sfx * 100), st.muted ? 'gold' : '', st.muted ? G.L('ui.380dd6cb37') : G.L('ui.a5eb1be258'));
    box.querySelectorAll('input[type=range]').forEach(r => {
      r.oninput = () => G.Audio.setVolume(r.dataset.k, r.value / 100);
      r.onchange = () => G.Audio.sfx('click');
    });
    box.querySelector('[data-mute]').onclick = () => { G.Audio.toggleMute(); soundControls(box); refreshSoundIcon(); };
  }

  function refreshSoundIcon() {
    $('btn-sound').innerHTML = G.Audio.settings.muted ? G.ItemIcons.topHtml('sound-off', 20, G.Icons.html('mute', 20)) : G.ItemIcons.topHtml('sound-on', 20, G.Icons.html('sound', 20));
  }

  // Legal notice.

  let legalBack = null;

  function openLegal() {
    legalBack = SCREENS.find(s => isOpen(s)) || null;
    const canDelete = G.DB.loggedIn && !G.DB.guest;
    $('legal-delete').disabled = !canDelete;
    if (!G.PROTO.accounts) $('legal-delete').style.display = 'none';
    $('legal-del-msg').textContent = canDelete ? '' : G.L('ui.15cb316b69');
    $('scr-legal').classList.remove('hidden');
  }

  /* Account deletion confirmation. Password accounts reauthenticate with a password; Google accounts use the provider window. Return { pass }, or null on cancellation. */
  function confirmDelete() {
    if (!G.DB.nameAccount) return Promise.resolve(confirm(G.T(G.L('ui.c55bd4295c'))) ? { pass: '' } : null);
    return new Promise(done => {
      const el = document.createElement('section');
      el.className = 'scr dim';
      el.style.zIndex = 70;
      el.innerHTML = G.L('ui.81d4b6a131');
      document.body.appendChild(el);
      const inp = el.querySelector('input');
      const end = v => { el.remove(); done(v); };
      el.querySelector('[data-a=no]').onclick = () => end(null);
      el.querySelector('[data-a=yes]').onclick = () => { if (inp.value) end({ pass: inp.value }); else inp.focus(); };
      inp.onkeydown = e => { if (e.key === 'Enter' && inp.value) end({ pass: inp.value }); if (e.key === 'Escape') end(null); };
      setTimeout(() => inp.focus(), 50);
    });
  }

  function closeLegal() { $('scr-legal').classList.add('hidden'); }

  function wireLegal() {
    document.addEventListener('click', e => {
      if (e.target.closest('[data-legal]')) { e.preventDefault(); openLegal(); }
    });
    $('legal-close').onclick = closeLegal;
    $('legal-delete').onclick = async () => {
      const ok = await confirmDelete();
      if (!ok) return;
      $('legal-delete').disabled = true;
      const r = await G.DB.deleteAccount(ok.pass);
      if (!r.ok) { $('legal-del-msg').textContent = r.error; $('legal-delete').disabled = false; return; }
      closeLegal();
      toast(G.L('ui.206c9674b2'));
      G.Audio.music(null);
      G.Flow.toLogin();
    };
  }

  function initChrome() {
    G.Icons.installCss();
    wireLegal();
    G.DB.onSync(() => { if (!$('topbar').classList.contains('hidden')) refreshCoins(); });
    wireSounds();
    refreshSoundIcon();
    $('btn-sound').onclick = () => {
      const p = $('sound-panel');
      p.classList.toggle('hidden');
      if (!p.classList.contains('hidden')) soundControls(p);
    };
    // Wave 2: on an upright phone the top bar wraps onto two or three rows; screens under it read its real bottom edge.
    const bar = $('topbar');
    if (bar) {
      markTopbar = () => {
        if (bar.classList.contains('hidden')) return;
        const bottom = Math.ceil(bar.getBoundingClientRect().bottom);
        if (bottom !== topbarBottom) { topbarBottom = bottom; document.documentElement.style.setProperty('--topbar-bottom', bottom + 'px'); }
      };
      if (window.ResizeObserver) new ResizeObserver(markTopbar).observe(bar);
      addEventListener('resize', markTopbar); markTopbar();
    }
  }

  // Sprites in DOM canvases.

  const live = new Set();
  // Canvas -> its sprite record, so sprite() finds a canvas's previous record without scanning every live sprite (a PC grid
  // of N cards was O(N^2)). A record is current only while it is still in live.
  const byCanvas = new WeakMap();
  // At most two visible selected previews use the critical resource reserve.
  const MAX_CRITICAL_PREVIEWS = 2;
  function closeSprite(s) {
    s.a.dispose();
    if (s.rawScope) s.rawScope.close();
    s.rawScope = null; s.rawHeld = new Set(); s.suspended = true; s.critical = false;
  }
  function closeSprites(root) {
    if (!root) return;
    for (const s of live) if (root.contains(s.cv)) closeSprite(s);
  }
  // A caller replacing DOM children retires their records instead of waiting for a tick.
  function disposeSprites(root) {
    if (!root) return;
    for (const s of [...live]) if (root.contains(s.cv)) {
      closeSprite(s); live.delete(s); if (io) io.unobserve(s.cv);
    }
  }
  function resumeSprite(s) {
    if (!s.suspended) return;
    // Perf (16.11): counted in place instead of copying every live sprite into a temporary array on each resume.
    let criticalCount = 0;
    for (const other of live) if (!other.suspended && other.critical) criticalCount++;
    s.critical = !!(s.opts.hero || s.opts.fitContent) && criticalCount < MAX_CRITICAL_PREVIEWS;
    const old = s.a, scope = G.Sprites.createScope({ critical: s.critical });
    const a = new G.Sprites.Animator(s.dex, old.scale, old.shiny, scope);
    // Reopening ownership must not restart an animation or alter its phase.
    for (const key of ['base', 'cur', 'frame', 't', 'speed', 'once', 'hold', 'done', 'dir']) a[key] = old[key];
    s.a = a;
    s.rawScope = s.opts.fitContent ? G.Sprites.createScope({ critical: s.critical }) : null;
    s.suspended = false;
  }
  // Animate only visible canvases; the collection may contain hundreds.
  const seen = new WeakMap();
  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver(es => es.forEach(e => seen.set(e.target, e.isIntersecting)), { rootMargin: '80px' })
    : null;

  /* Animate a species inside a canvas. Options include anim=Idle, dir=0, shiny, silhouette, lively, spin, shadow=true and scale=2. A fixed integer pixel scale keeps collection sprites consistent. The hero preview may shrink oversized sprites to fit. */
  function sprite(cv, dex, opts = {}) {
    const prev = byCanvas.get(cv);
    if (prev && live.has(prev)) { closeSprite(prev); live.delete(prev); }
    const a = new G.Sprites.Animator(dex, 1, !!opts.shiny);
    a.dir = opts.dir || 0;
    a.loop(opts.anim || 'Idle');
    const s = { cv, ctx: cv.getContext('2d'), a, dex, opts, t: opts.fitContent ? 3.5 : Math.random() * 3, spinT: 0, sparkT: 0,
      suspended: true, critical: false, rawScope: null, rawHeld: new Set() };
    live.add(s); byCanvas.set(cv, s);
    if (io) io.observe(cv);
    return s;
  }

  // Opt-in for first-partner cards: integer-sized artwork, including every frame
  // of the current animation, without scaling the canvas with CSS.
  const contentBounds = new WeakMap();let boundsReadFailed = false;
  function bounds(sheet, m, dir, frame) {
    let rows = contentBounds.get(sheet.img);
    if (!rows) { rows = new Map(); contentBounds.set(sheet.img, rows); }
    const key = dir + ':' + frame;
    if (rows.has(key)) return rows.get(key);
    const tmp = document.createElement('canvas');tmp.width = m.w;tmp.height = m.h;
    const ctx = tmp.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(sheet.img, frame * m.w, dir * m.h, m.w, m.h, 0, 0, m.w, m.h);
    // Privacy browsers may refuse canvas reads: then the whole frame is the content box.
    let px;
    try { px = ctx.getImageData(0, 0, tmp.width, m.h).data; }
    catch (error) {
      if (!boundsReadFailed) { boundsReadFailed = true; console.error('[UI] content bounds without canvas read:', error); }
      const whole = { x: 0, y: 0, w: m.w, h: m.h };rows.set(key, whole);return whole;
    }
    let x0 = m.w, y0 = m.h, x1 = 0, y1 = 0;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < tmp.width; x++) if (px[(y * tmp.width + x) * 4 + 3]) {
      const fx = x % m.w;x0 = Math.min(x0, fx);x1 = Math.max(x1, fx);y0 = Math.min(y0, y);y1 = Math.max(y1, y);
    }
    const b = { x: x0, y: y0, w: Math.max(1, x1 - x0 + 1), h: Math.max(1, y1 - y0 + 1) };
    rows.set(key, b);return b;
  }
  // The box holding every frame of one animation row, so the scale and anchor stay put while the animation plays.
  function spanBounds(sheet, m, dir) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let f = 0; f < m.n; f++) {
      const b = bounds(sheet, m, dir, f);
      x0 = Math.min(x0, b.x);y0 = Math.min(y0, b.y);x1 = Math.max(x1, b.x + b.w);y1 = Math.max(y1, b.y + b.h);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function fitContent(s) {
    const {cv, ctx, a, dex} = s;
    const requested = new Set();
    const get = anim => { const record = s.rawScope.sheet(dex, anim, a.shiny); if (record) requested.add(record); return record; };
    const idle = get('Idle'), idleMeta = G.Sprites.animMeta(dex, 'Idle', a.shiny);
    let sheet = get(a.cur), m = G.Sprites.animMeta(dex, a.cur, a.shiny), frame = a.frame;
    for (const previous of s.rawHeld) if (!requested.has(previous)) s.rawScope.release(previous);
    s.rawHeld = requested;
    // Keep existing pixels while Idle loads, rather than clearing a ready preview.
    if (!idle || !idle.ready) return true;
    if (!sheet || !sheet.ready) { sheet = idle;m = idleMeta;frame = 0; }
    const row = Math.min(a.dir, m.r - 1), ib = bounds(idle, idleMeta, Math.min(a.dir, idleMeta.r - 1), 0);
    let b = bounds(sheet, m, row, Math.min(frame, m.n - 1)), pad = 8;
    const width = Math.floor(cv.parentElement.clientWidth), height = Math.floor(cv.parentElement.clientHeight);
    if (!width || !height) return true;
    // Q42: a steady preview (region cards) is sized and anchored by the box of the whole animation, so a frame with wider
    // wings never drops the scale a step; that box may use the 4 px margin. When even that box does not fit at scale 1,
    // each frame is fitted on its own as before.
    if (s.opts.steady) { const span = spanBounds(sheet, m, row); if (span.w <= width - 2 && span.h <= height - 2) { b = span;pad = 2; } }
    if (cv.width !== width) cv.width = width;
    if (cv.height !== height) cv.height = height;
    ctx.imageSmoothingEnabled = false;ctx.clearRect(0, 0, width, height);
    const target = s.opts.targetHeight || (innerWidth <= 520 || innerHeight <= 520 ? 56 : 72);
    const k = Math.max(1, Math.min(Math.round(target / ib.h), Math.floor((width - pad) / b.w), Math.floor((height - pad) / b.h)));
    const x = Math.round((width - b.w * k) / 2) - b.x * k, y = Math.round((height - b.h * k) / 2) - b.y * k;
    // A fitted preview can be a closed entry too (the Mega collection's unknown forms): the same silhouette the plain
    // path draws — black keep-alpha at 55% — so one look covers every unknown species, in the Pokédex and here alike.
    if (s.opts.silhouette) { ctx.save(); ctx.filter = 'brightness(0)'; ctx.globalAlpha = 0.55; }
    ctx.drawImage(sheet.img, Math.min(frame, m.n - 1) * m.w, row * m.h, m.w, m.h, x, y, m.w * k, m.h * k);
    if (s.opts.silhouette) ctx.restore();
    const pixelScale = String(k);
    if (cv.dataset.pixelScale !== pixelScale) cv.dataset.pixelScale = pixelScale;
    return true;
  }

  function tick(dt) {
    // A position-only layout shift does not trigger ResizeObserver.
    markTopbar();
    for (const s of live) {
      if (!s.cv.isConnected) { closeSprite(s); live.delete(s); if (io) io.unobserve(s.cv); continue; }
      if (s.cv.offsetParent === null) { closeSprite(s); continue; } // Hidden screen.
      if (io && seen.get(s.cv) === false) continue;         // Outside the viewport.
      if (document.hidden) continue;                       // A hidden tab is not teardown.
      resumeSprite(s);
      if (!s.opts.reducedMotion || !matchMedia('(prefers-reduced-motion: reduce)').matches) s.a.update(dt);

      if (s.opts.lively) {
        s.t -= dt;
        if (s.t <= 0) { s.t = G.U.rand(2.5, 4.5); s.a.play(G.U.pick(['Attack', 'Shoot', 'Charge'])); }
      }
      if (s.opts.spin) {
        s.spinT += dt;
        if (s.spinT > 1.4) { s.spinT = 0; s.a.dir = (s.a.dir + 7) % 8; }
      }

      if (s.opts.fitContent && fitContent(s)) continue;

      const { cv, ctx } = s;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.imageSmoothingEnabled = false;

      // Use integer scaling for crisp pixels.
      const m = G.Sprites.animMeta(s.dex, 'Idle');
      const ay = m ? m.ay : 24;
      let k = s.opts.scale || 2;
      if (s.opts.hero) k = Math.max(1, Math.min(k, Math.floor(cv.height * 0.8 / ay)));
      s.a.scale = k / G.Sprites.PX;
      // Center the body in the frame when the full sprite does not fit.
      const big = ay * k > cv.height * 0.8;
      const fx = cv.width / 2, fy = big ? cv.height / 2 + ay * k * 0.45 : cv.height * 0.88;

      if (s.opts.shadow !== false && !s.opts.silhouette) {
        ctx.fillStyle = 'rgba(0,0,0,.35)';
        ctx.beginPath(); ctx.ellipse(fx, fy, 9 * k, 3.4 * k, 0, 0, 6.2832); ctx.fill();
      }
      if (s.opts.silhouette) {
        ctx.save();
        ctx.filter = 'brightness(0)';
        ctx.globalAlpha = 0.55;
        s.a.draw(ctx, fx, fy);
        ctx.restore();
      } else {
        s.a.draw(ctx, fx, fy);
      }

      // Shiny sparkles spawn at random positions around the sprite.
      if (s.opts.shiny && !s.opts.silhouette) {
        s.tw = s.tw || [];
        s.sparkT -= dt;
        if (s.sparkT <= 0 && s.tw.length < 4) {
          s.sparkT = G.U.rand(0.18, 0.45);
          s.tw.push({ x: fx + G.U.rand(-0.32, 0.32) * cv.width, y: G.U.rand(0.12, 0.7) * cv.height, t: 0, life: G.U.rand(0.5, 0.8) });
        }
        for (let i = s.tw.length - 1; i >= 0; i--) {
          const w = s.tw[i];
          w.t += dt;
          if (w.t >= w.life) { s.tw.splice(i, 1); continue; }
          G.Icons.twinkle(ctx, w.x, w.y, w.t / w.life, Math.max(2, k));
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  /* Create an animated sprite canvas for a grid. */
  /* Portrait image markup; a missing shiny portrait swaps to the normal one (see the error listener below). */
  function portrait(dex, shiny = false, size = 40) {
    const mon = G.DEX_BY[dex], col = mon ? G.U.TYPE_COLOR[mon.types[0]] : '#8fa3c4';
    // 1.6: the gold mastery ribbon gives this species a golden portrait frame.
    const gold = G.Mastery && G.DB && G.DB.save && G.Mastery.gold(G.DB.save, dex);
    return `<img class="pt-portrait${gold ? ' pt-gold' : ''}" src="${G.Sprites.portraitSrc(dex, shiny)}" data-fallback="${G.Sprites.portraitSrc(dex, false)}" width="${size}" height="${size}" alt="" style="border-color:${col}">`;
  }
  addEventListener('error', e => {
    const img = e.target;
    if (img && img.classList && img.classList.contains('pt-portrait') && img.dataset.fallback && !img.src.endsWith(img.dataset.fallback)) img.src = img.dataset.fallback;
  }, true);

  function spriteCanvas(dex, w, h, opts) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    sprite(cv, dex, opts);
    return cv;
  }

  /* Kit choice group: the replacement for a native <select>. A radiogroup of .chip buttons (roving tabindex, arrow keys move the choice, Enter/Space
     and a gamepad confirm press the focused chip). Values keep their exact type (string, number, ''): get() returns the very value passed in options,
     never a DOM-stringified copy. opts: {id, label (aria), options: [{value, text, id?}], value, disabled, scroll (px), onChange(value)}. */
  function choice(opts) {
    const root = document.createElement('div'); root.className = 'chips ui-choice'; root.setAttribute('role', 'radiogroup');
    if (opts.id) root.id = opts.id; if (opts.label) root.setAttribute('aria-label', opts.label);
    if (opts.scroll) root.style.cssText = 'max-height:' + opts.scroll + 'px;overflow:auto';
    const items = (opts.options || []).map(o => ({ value: o.value, text: o.text, id: o.id }));
    let value = opts.value, disabled = !!opts.disabled;
    const buttons = items.map(item => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.setAttribute('role', 'radio'); b.textContent = item.text;
      if (item.id) b.id = item.id;
      b.addEventListener('click', () => pick(item.value));
      b.addEventListener('keydown', e => {
        const i = buttons.indexOf(b), step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        // An arrow aimed at a chip is consumed here so the window-level gameplay key listener never sees it (the Mega calendar capture listener lets it through).
        if (e.stopPropagation) e.stopPropagation();
        if (disabled || !buttons.length) return;
        e.preventDefault(); const next = buttons[(i + step + buttons.length) % buttons.length]; next.focus(); pick(items[buttons.indexOf(next)].value);
      });
      root.append(b); return b;
    });
    function paint() {
      let tab = items.findIndex(item => item.value === value); if (tab < 0) tab = 0;
      buttons.forEach((b, i) => { const on = items[i].value === value; b.className = 'chip' + (on ? ' on' : ''); b.setAttribute('aria-checked', String(on)); b.tabIndex = i === tab ? 0 : -1; b.disabled = disabled; });
    }
    function pick(next) { if (disabled || next === value) return; value = next; paint(); if (opts.onChange) opts.onChange(value); }
    paint();
    return { root, get: () => value, set(next) { value = next; paint(); }, setDisabled(flag) { disabled = !!flag; paint(); } };
  }

  return { $, show, hide, hideAll, isOpen, onlyMenu, chrome, refreshCoins, toast, typeChips, stars, confirmDelete, choice,
           sprite, spriteCanvas, disposeSprites, portrait, tick, initChrome, soundControls };
})();

// Type and move emblems read canvas pixels inside G.Icons (a pinned licensed module that stays unchanged). Browsers
// that refuse those reads would make G.Icons.url and html throw. Wrapped here: the same result when reads work; when
// they are refused, a PNG of the emblem canvas (or an empty image) and one console error.
(() => {
  const { url, html } = G.Icons;
  let failed = false;
  const report = error => { if (!failed) { failed = true; console.error('[Icons] emblem without canvas read:', error); } };
  const fallback = name => {
    try { return G.Icons.canvas(name).toDataURL('image/png'); }
    catch { return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'); }
  };
  G.Icons.url = (...args) => { try { return url(...args); } catch (error) { report(error); return fallback(args[0]); } };
  G.Icons.html = (...args) => {
    try { return html(...args); } catch (error) {
      report(error);
      const [name, size = 20, cls = ''] = args;
      return `<img class="pix ${cls}" src="${fallback(name)}" width="${size}" height="${size}" alt="" draggable="false">`;
    }
  };
})();

/* Read-only card details. The explicit information button never confirms its parent card. */
G.CardTip = (() => {
  let tip = null, owner = null, timer = null, serial = 0, wired = false;
  function hide() {
    clearTimeout(timer);
    if (owner) { owner.removeAttribute('aria-describedby'); owner.setAttribute('aria-expanded', 'false'); }
    tip?.remove(); tip = null; owner = null;
  }
  function show(button, title, lines) {
    hide();
    if (!button.isConnected) return;
    owner = button;
    tip = document.createElement('div');
    tip.id = 'card-details-' + ++serial;
    tip.className = 'card-details-tip'; tip.setAttribute('role', 'tooltip');
    // Read-only details never take the pointer: on a short screen the tip can cover its own card, and a
    // tap that opens it on focus must still reach the card instead of being swallowed (R9 844x390 RU).
    tip.style.cssText = 'position:fixed;z-index:90;pointer-events:none;box-sizing:border-box;max-width:min(320px,calc(100vw - 16px));max-height:calc(100dvh - 16px);overflow:auto;padding:10px;border:1px solid #ffd23f;border-radius:8px;background:#101827;color:#eaf2ff;font:13px/1.4 sans-serif;white-space:pre-line;box-shadow:0 4px 18px #0008';
    const heading = document.createElement('b'); heading.textContent = title;
    const body = document.createElement('div'); body.textContent = lines.filter(Boolean).join('\n');
    tip.append(heading, body); document.body.append(tip);
    button.setAttribute('aria-describedby', tip.id); button.setAttribute('aria-expanded', 'true');
    position();
  }
  function position() {
    if (!owner?.isConnected || !tip) { hide(); return; }
    const r = owner.getBoundingClientRect(), t = tip.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(r.left, innerWidth - t.width - 8)) + 'px';
    const top = r.top >= t.height + 12 ? r.top - t.height - 4 : r.bottom + 4;
    tip.style.top = Math.max(8, Math.min(top, innerHeight - t.height - 8)) + 'px';
  }
  function attach(card, title, lines) {
    if (!wired) {
      wired = true;
      addEventListener('pointerdown', e => { if (owner && !owner.contains(e.target) && !tip?.contains(e.target)) hide(); }, true);
      addEventListener('keydown', e => { if (owner && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); hide(); } }, true);
      addEventListener('resize', hide); addEventListener('blur', hide);
      document.addEventListener('visibilitychange', hide);
      document.addEventListener('scroll', e => {
        if (!owner || tip?.contains(e.target)) return;
        // Native Tab and controller scrollIntoView must not dismiss the details they just opened.
        if (owner === document.activeElement) position(); else hide();
      }, true);
    }
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'card-details'; button.dataset.sfx = 'none';
    button.textContent = '\u24d8'; button.setAttribute('aria-label', title); button.setAttribute('aria-expanded', 'false');
    button.style.cssText = 'position:relative;flex:none;min-width:44px;min-height:44px;align-self:center;border:1px solid currentColor;border-radius:8px;background:#101827;color:#ffd23f;font-size:22px;cursor:pointer';
    let touch = false, held = false, start = null;
    button.addEventListener('pointerdown', e => {
      touch = e.pointerType !== 'mouse'; held = false; start = { x: e.clientX, y: e.clientY }; clearTimeout(timer);
      if (touch) timer = setTimeout(() => { held = true; show(button, title, lines); }, 400);
    }, { passive: true });
    const cancel = () => { clearTimeout(timer); held = true; };
    button.addEventListener('pointercancel', cancel, { passive: true });
    button.addEventListener('pointermove', e => { if (touch && start && (Math.abs(e.clientX - start.x) > 10 || Math.abs(e.clientY - start.y) > 10)) cancel(); }, { passive: true });
    button.addEventListener('pointerleave', () => { clearTimeout(timer); if (!touch && owner === button) hide(); }, { passive: true });
    button.addEventListener('pointerup', () => clearTimeout(timer), { passive: true });
    button.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(button, title, lines); }, { passive: true });
    button.addEventListener('focus', () => { if (!touch) show(button, title, lines); });
    button.addEventListener('blur', () => { touch = false; if (owner === button) hide(); });
    button.addEventListener('keydown', e => {
      // Keep Enter/Space in the native button path, away from card ban/selection handlers.
      if (['Enter', 'NumpadEnter', 'Space'].includes(e.code)) { touch = false; e.stopPropagation(); }
    });
    button.addEventListener('click', e => {
      e.stopPropagation(); clearTimeout(timer);
      if (held) { held = false; return; }
      if (owner === button) hide(); else show(button, title, lines);
    });
    card.addEventListener('focus', () => show(card, title, lines));
    card.addEventListener('blur', () => { if (owner === card) hide(); });
    card.appendChild(button);
    return button;
  }
  function scroll(from, info) {
    if (!tip || owner !== from || tip.scrollHeight <= tip.clientHeight + 1) return false;
    const y = info.y || 0;
    tip.scrollTop += Math.round(Math.sign(y) * y * y * (info.dt || 0) * 1.4);
    return true;
  }
  // Registered before GamepadUI; consume only overflow of the currently focused details owner.
  G.Gamepad?.onAction((action, info) => action === 'scroll'
    && (info.ctx === 'ui' || info.ctx === 'overlay')
    && owner === document.activeElement && scroll(owner, info));
  return { attach, hide };
})();
