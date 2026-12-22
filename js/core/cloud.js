/* Google sign-in and cloud saves. The server does the sign-in (functions/api, server/pt-cloud.js); this module asks
   /api/config whether it is on and keeps this browser's save in step with /api/save. Except for a verified PC
   rebase, when both saves hold progress the player picks one and confirms before it replaces the other. Recoverable
   errors retry later; an incompatible PC save pauses Cloud for this document without replacing local progress.
   Without the feature nothing is requested. */
G.Cloud = (() => {
  // 1.15.1: the sync mark moved to a new key. A tab still running the 1.15 build keeps reading the old one, so after an
  // account link (or any upload from this build) its revision is stale and the server answers 409 instead of letting
  // its old copy overwrite the account. K_LINKED remembers the link: the linked save's origin and the time. K_LINK_AT is
  // the server's link time (linkedAt in /api/save) this device has already settled.
  const K_RESULT = 'pt.login.result', K_SYNC = 'pt.cloud.sync2', K_SYNC_115 = 'pt.cloud.sync', K_LINKED = 'pt.link.done', K_LINK_AT = 'pt.link.at', K_API = 'pt.api', K_BACKUP = 'pt.backup.';
  const RUN_GAP = 30 * 60 * 1000, EVENT_GAP = 15 * 1000, PULL_GAP = 5 * 60 * 1000, RETRY = 5 * 60 * 1000;
  let available = false, googleAvailable = false, signedIn = false, status = 'local', rev = 0, linkEnabled = false, archived = false, discordLink = false, socialFollow = null;
  let coopRewardsEnabled = false, coopRewardOwner = null, coopOwed = null, coopRewardTimer = null, coopRewardPolling = 0;
  let extractionShoreEnabled = false;
  let megaModeEnabled = false, extractionEnabled = false, megaExtraForms = Object.freeze([]);
  // Mega access A2 flags: true only when this page's /api/config said so; every other answer is OFF.
  let megaRegionPools = false, megaLevels = false, megaOldStoneLevels = false, a2ServerWallet = false;
  let megaBannerOpenPool = false, megaLimitedDrops = false;   // 1.46 banner Mega flags, OFF unless /api/config says true
  let soloRunSaveEnabled = false;
  let runClearProof = false, runClearMaxRunMs = null;
  let regionFinalMark = false;   // T040: the server keeps regional final-boss win marks (REGION_FINAL_MARK_ENABLED)
  let endlessRewards = false;
  let endless145 = false;           // T036: the server's Endless board bit (ENDLESS_145_ENABLED), absent = off
  let lastRunPush = 0, lastPush = 0, lastPull = 0, retryAt = 0, pushT = null, pushing = null, pendingChoice = null, choosing = false, linkedElsewhere = false;
  let lastRead = null;         // the last /api/save answer pull() worked on
  let recovering409 = false;   // a 409 recovery (pull + reconcile, which may re-send once) is running
  let acceptedUpload = null;   // T125: the last upload of this page the server stored: { at: its save stamp, created, guard } (see flush)
  // T117: grants the server holds for the stored line (server/save-grants.js), from the last /api/save answer: { created, list }.
  let held = { created: null, list: [] }, mergeTried = null;
  // The proof of a sent copy leaves out the fields the server owns (it keeps its stored c8Economy / unlockedMega), so a copy it
  // stored on a later revision (a rebase over grant writes) is still recognised as this device's own after a lost answer.
  // c8Gen is written by the server; c8Grants is bookkeeping the server prunes once acknowledged (server/save-grants.js).
  const withoutServerOwned = x => { const { c8Economy, unlockedMega, c8Gen, c8Grants, ...rest } = x || {}; return rest; };
  const newUploadId = () => { try { return crypto.randomUUID().replaceAll('-', ''); } catch (e) { return (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 32); } };
  const proofHash = x => saveHash(withoutServerOwned(x));
  function noteGrants(body, created) {
    if (!body || !Number.isSafeInteger(created)) return;
    held = { created, list: Array.isArray(body.grants) ? body.grants.filter(g => g && typeof g.id === 'string' && Number.isSafeInteger(g.heldRev)) : [] };
  }
  /* Apply each held grant once, by id: only to the same save line, only once this copy is synced at or after the revision the
     server held it at (so the copy is the one that lacks it), and only if the copy does not already list the id. The effect and
     the id go in together; the next upload carries the id and the server acknowledges the grant. */
  function applyGrants() {
    const local = G.DB.save;
    if (!held.list.length || !signedIn || !local || local.created !== held.created || uploadBlocked || restoring || choosing || pendingChoice ||
        G.DB.foreign || c8Busy || pushing || inRunNow() || pendingRestore() || pendingCopies()) return false;
    const have = new Set(Array.isArray(local.c8Grants) ? local.c8Grants : []), rev = syncInfo().rev || 0;
    const due = held.list.filter(g => rev >= g.heldRev && !have.has(g.id) && (g.kind === 'mega' || (g.kind === 'daily' && Number.isSafeInteger(g.t1) && g.t1 > 0)));
    if (!due.length) return false;
    const patch = JSON.parse(JSON.stringify(local));
    for (const g of due) {
      if (g.kind === 'daily') patch.tickets = { ...(patch.tickets || {}), t1: ((patch.tickets && patch.tickets.t1) || 0) + g.t1 };
      have.add(g.id);
    }
    // Never trimmed here (Review A #1749 P1-2): an id the server can still return as held must stay; the server drops acknowledged ids.
    patch.c8Grants = [...(Array.isArray(local.c8Grants) ? local.c8Grants : []), ...due.map(g => g.id)];
    patch.updated = Math.max(Date.now(), (local.updated || 0) + 1);
    if (!G.DB.replaceLocal(patch, G.DB.localGuard())) return false;
    held = { ...held, list: held.list.filter(g => !due.includes(g)) };
    schedule(1200);
    return true;
  }
  let uploadBlocked = false; // Semantic save incompatibility pauses Cloud for this document's lifetime.
  let restoring = false;     // Q38: while a restore runs, ordinary uploads wait (a queued one would send the swapped save).
  const K_RESTORE_ACK = 'pt.cloud.restore2';
  let restoreAck = null, restoreResuming = null, restoreSuperseded = false;
  const listeners = new Set();
  let identityNotification = 0;

  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return k === K_RESTORE_ACK ? { unreadable: true } : null; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  /* T117 #1755 P1-1: the sync mark names the cloud save its revision belongs to. `gen` is the save generation from the last
     /api/save answer (a deleted and re-uploaded cloud save starts its revisions over under a new one); the server rebases an
     upload over grant writes only when the mark's generation is the stored one. A mark whose revision comes from a server answer
     takes that answer's generation; a mark that only carries its revision on (a pending upload record, a rollback to the base it
     read) names its own with an explicit `gen`. Before any answer in this page the stored mark's generation is kept. */
  let seenGen;
  const noteGen = body => { if (body) seenGen = Number.isSafeInteger(body.gen) ? body.gen : 0; };   // absent = 0: a save from before generations
  const write = (k, v) => {
    if (k !== K_SYNC || !v || typeof v !== 'object' || Object.hasOwn(v, 'gen')) return store(k, v);
    const gen = seenGen !== undefined ? seenGen : (read(K_SYNC) || {}).gen;
    return store(k, Number.isSafeInteger(gen) ? { ...v, gen } : v);
  };
  const syncInfo = () => read(K_SYNC) || read(K_SYNC_115) || { rev: 0, updated: 0 };
  /* Q38 hotfix: each kind of replaced save has one slot (pt.backup.<name>). A slot holding more progress is never
     overwritten by a copy with less; that copy goes to pt.backup.<name>.last instead, so a second "take the cloud" on
     a device cannot drop the larger copy it kept the first time. */
  // More progress (A3 SR-8): more species first; runs decide only when the species are equal.
  const ahead = (a, b) => {
    const x = Object.keys(a.owned || {}).length, y = Object.keys(b.owned || {}).length;
    return x > y || (x === y && ((a.stats && a.stats.runs) || 0) > ((b.stats && b.stats.runs) || 0));
  };
  function keep(name, save) {
    const old = read(K_BACKUP + name), a = old && old.save;
    if (a && saveHash(a) === saveHash(save)) return true;   // Already kept: its date (and age, D-362) stays as it was.
    const more = a && hasProgress(a) && ahead(a, save);
    return write(K_BACKUP + name + (more ? '.last' : ''), { at: Date.now(), save });
  }
  function setStatus(s, sameIdentity = false, accountSignedOut = false) {
    sameIdentity = sameIdentity === true && Number.isSafeInteger(G.DB?.save?.created) && G.DB.save.created >= 0;
    if (!sameIdentity) identityNotification++;
    // F1 invariant: 'ok' is never shown while this tab holds progress that is neither sent nor offered as a choice (unsent); the continuation is armed instead.
    if (s === 'ok' && !uploadBlocked && unsentIdle()) { s = 'pending'; watchUnsent(); }
    status = uploadBlocked ? 'update-required' : s === 'ok' && read(K_RESTORE_ACK) ? 'pending' : s;
    // The latch, or an honest failure status (offline, conflict, quota...), retires the watcher: those keep their own retry paths.
    if (unsentT && !UNSENT_STATUS.includes(status)) { clearTimeout(unsentT); unsentT = null; }
    const change = Object.freeze({ sameIdentity: sameIdentity === true, created: G.DB?.save?.created,
      ...(accountSignedOut ? { accountSignedOut: true } : {}) });
    listeners.forEach(fn => { try { fn(status, change); } catch (e) { /* Ignored. */ } });
  }

  // Google refuses sign-in inside embedded browsers (Telegram, Instagram, VK, Facebook, Android WebView and similar).
  function inAppBrowser(ua = navigator.userAgent || '') {
    if (/Telegram|Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|MicroMessenger|VKAndroidApp|VKClient|vkontakte|TikTok|musical_ly|Bytedance|Snapchat|Twitter|LinkedInApp|Pinterest|; wv\)|\bwv\b.*Chrome/i.test(ua)) return true;
    return /iPhone|iPad|iPod/.test(ua) && /AppleWebKit/.test(ua) && !/Safari\//.test(ua);
  }
  const inTelegram = () => !!(window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData);
  // An ordinary browser UA does not make a framed game a top-level OAuth surface. Do not start a redirect
  // inside an embedding page or navigate its parent; use the existing open-in-browser guidance instead.
  function inFrame() {
    try { return window.self !== window.top; } catch { return true; }
  }
  const blockedContext = () => inAppBrowser() || inTelegram() || inFrame();

  // The return from Google lands on /?login=google&status=...&reason=...: keep the result, clean the address at once.
  (function captureReturn() {
    let p; try { p = new URLSearchParams(location.search); } catch (e) { return; }
    if (p.get('login') === 'google') {
      write(K_RESULT, { status: ['ok', 'conflict', 'error'].includes(p.get('status')) ? p.get('status') : 'error', reason: p.get('reason') || null, at: Date.now() });
      for (const k of ['login', 'status', 'reason', 'result']) p.delete(k);
    }
    const q = p.toString();
    if (q !== location.search.replace(/^\?/, '')) { try { history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch (e) { /* Ignored. */ } }
  })();

  // The API exists only on the deployed site (or the local test server); plain static hosting is never probed.
  const shouldProbe = () => { try { if (sessionStorage.getItem(K_API) === 'local') return true; } catch (e) { /* Ignored. */ } return location.protocol === 'https:'; };

  async function api(path, opts = {}) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), opts.timeout || 8000);
    try {
      const r = await fetch(path, { method: opts.method || 'GET', credentials: 'same-origin', cache: 'no-store', keepalive: !!opts.keepalive,
        headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(megaExtraForms.length ? { 'X-PT-Mega-Extras': megaExtraForms.join(',') } : {}),
          ...((path==='/api/mega-run'||path==='/api/save'&&G.SoloRun?.parked) && G.SoloRun?.leaseHeader ? {'X-PT-Solo-Run':G.SoloRun.leaseHeader}: {}) }, body: opts.body, signal: ctl.signal });
      let body = null; try { body = await r.json(); } catch (e) { body = null; }
      return { status: r.status, body };
    } catch (e) { return { status: 0, body: null }; }
    finally { clearTimeout(t); }
  }

  /* 1.15.1: the sync mark also keeps a hash of the synced save without its stamp. Some writers commit with nothing
     changed (eggs on every pagehide), which only moves the stamp; that is not progress to defend with a choice. */
  function saveHash(s) {
    if (!s) return 0;
    const { updated, ...rest } = s;
    if (coopRewardsEnabled) delete rest._w;
    const text = JSON.stringify(rest);
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return h >>> 0;
  }
  function sameProgress(local, remote) {
    if (!local || !remote) return false;
    const equal = (left, right) => {
      if (left === right) return true;
      if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
      if (Array.isArray(left) !== Array.isArray(right)) return false;
      const keys = Object.keys(left);
      return keys.length === Object.keys(right).length && keys.every(key =>
        Object.prototype.hasOwnProperty.call(right, key) && equal(left[key], right[key]));
    };
    const { updated: localUpdated, ...localProgress } = local;
    const { updated: remoteUpdated, ...remoteProgress } = remote;
    if (coopRewardsEnabled) { delete localProgress._w; delete remoteProgress._w; }
    return equal(localProgress, remoteProgress);
  }
  function hasProgress(s) { return !!(s && (s.partner || (s.stats && s.stats.runs > 0) || Object.keys(s.owned || {}).length)); }
  function summary(s) {
    if (!s) return null;
    return { partner: s.partner && G.DEX_BY[s.partner] ? G.DEX_BY[s.partner].name : 'ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â', runs: (s.stats && s.stats.runs) || 0,
             best: (s.stats && s.stats.bestTime) || 0, owned: Object.keys(s.owned || {}).length, coins: s.coins || 0, updated: s.updated || 0 };
  }

  let copiesReceipt = null;
  let cloud = null;            // Last cloud copy read this session: { save, rev, linkedAt }.
  // The link time as a number: milliseconds, an ISO date, or plain true (any link) all work.
  const linkTime = v => (v === true ? 1 : typeof v === 'string' ? +v || Date.parse(v) || 0 : +v || 0);
  function rememberCoopOwed(body) {
    coopOwed = Array.isArray(body?.coopOwed) ? body.coopOwed : null;
    if (coopOwed) coopRewardsEnabled = true;
    if (coopOwed && /^[a-f0-9]{32}$/.test(body.coopRewardOwner || '')) coopRewardOwner = body.coopRewardOwner;
    if (body?.signedIn === false) coopRewardOwner = null;
  }

  function queueCoopRewards(delay = 0) {
    if (!coopRewardsEnabled || !signedIn || coopRewardTimer !== null) return;
    coopRewardTimer = setTimeout(() => {
      coopRewardTimer = null;
      void collectCoopRewards().catch(() => {});
    }, delay);
  }

  async function collectCoopRewards() {
    const playable = () => inRunNow() && G.Game?.state !== 'over';
    const ready = () => coopRewardsEnabled && signedIn && !uploadBlocked && !linkedElsewhere && !playable() &&
      !G.DB.guest && !G.DB.foreign && !G.DB.heldTab && !pendingChoice && !busy();
    if (!ready()) {
      if (!playable() && (coopRewardPolling || coopOwed?.length)) queueCoopRewards(5000);
      return;
    }
    if (coopRewardPolling > 0 || coopOwed?.length) {
      // Read first, then reconcile. An uncertain claim is recovered from this same path.
      if (coopRewardPolling > 0) coopRewardPolling--;
      const refreshed = await pull();
      if (!refreshed) {
        if (coopRewardPolling > 0 || coopRewardsEnabled && signedIn) { coopRewardPolling = Math.max(coopRewardPolling, 1); queueCoopRewards(15000); }
        return;
      }
      if (refreshed.rev !== (syncInfo().rev || 0)) await reconcile(false);
      if (!ready() || !coopOwed?.length) {
        if (coopRewardPolling > 0) queueCoopRewards(5000);
        return;
      }
      if (dirty() && !await push()) { queueCoopRewards(15000); return; }
      if (!ready() || !coopOwed?.length || !G.DB.save) return;
      c8Busy = true;
      try {
        const claim = async () => {
          if (playable() || G.DB.foreign || linkedElsewhere || !signedIn || dirty()) return;
          const info = syncInfo(), guard = G.DB.localGuard(), epoch = G.Game?.runEpoch;
          if (!info.rev || info.rev !== rev || !G.DB.validSnapshot(guard)) return;
          const keys = coopOwed?.slice(0, 16).map(item => item.key);
          if (!keys?.length) return;
          const response = await api('/api/save', { method: 'PUT', body: JSON.stringify({ rev: info.rev, coopClaim: keys, a2: 2 }) });
          if (!G.DB.sameSession(guard)) return;
          rememberCoopOwed(response.body);
          const { resolvedSave, rev: next } = response.body || {};
          if (response.status === 200 && next === info.rev + 1 && resolvedSave?.created === G.DB.save?.created &&
              !playable() && epoch === G.Game?.runEpoch && syncInfo().rev === info.rev && G.DB.validSnapshot(guard) &&
              G.DB.replaceLocal(resolvedSave, guard) &&
              write(K_SYNC, { rev: next, updated: G.DB.save.updated, hash: saveHash(G.DB.save) })) {
            rev = next;
            cloud = { save: resolvedSave, rev, linkedAt: cloud?.linkedAt || 0 };
            if (G.UI.onlyMenu?.() === false) G.UI.refreshCoins(); else refreshMenu();     // T135: never closes a panel
          } else coopRewardPolling = Math.max(coopRewardPolling, 1);
        };
        const locks = globalThis.navigator?.locks;
        if (locks?.request) await locks.request('poketide-c8-economy', { ifAvailable: true }, lock => lock && claim());
        else await claim(); // D1 CAS and the local snapshot guard also fence WebViews without Web Locks.
      } finally { c8Busy = false; }
      if (coopRewardPolling > 0 || coopOwed?.length) queueCoopRewards(5000);
    }
  }

  function requestCoopRewards() {
    if (!coopRewardsEnabled || !signedIn) return;
    coopRewardPolling = Math.max(coopRewardPolling, 12);
    queueCoopRewards();
  }

  /* T125: opts.liveRun (the 409 recovery only). A run changes the save all the time, so a read taken during one almost always
     returns to a changed save and was dropped: the recovery never reached reconcile, the sync mark stayed on the old revision and
     every upload of the run met the same 409. While the run is live reconcile swaps nothing (it moves the sync mark, re-sends this
     browser's save or postpones the choice to the menu), so the read is kept against the save as it is now. Still dropped as
     before: another storage session (account change), another tab's copy, and any read outside a live run. */
  const liveRun = () => !!(G.Game && G.Game.state && G.Game.state !== 'ui' && G.Game.state !== 'over');
  async function pull(opts = {}) {
    if (uploadBlocked) return undefined;
    let adoptionGuard = opts.read ? opts.read.guard : G.DB.localGuard();
    lastPull = Date.now();
    const r = opts.read ? opts.read.answer : await api('/api/save');   // T135: connectLate reads first and applies in one step
    lastRead = r;
    if (!G.DB.validSnapshot(adoptionGuard)) {
      if (!opts.liveRun || !liveRun() || !G.DB.sameSession(adoptionGuard) || G.DB.foreign || G.DB.heldTab) return undefined;
      adoptionGuard = G.DB.localGuard();
      if (!adoptionGuard) return undefined;
    }
    if (uploadBlocked) return undefined;
    rememberCoopOwed(r.body);
    if (r.status === 200 && r.body && r.body.signedIn) { signedIn = true; if (r.body.save) noteGen(r.body); noteGrants(r.body, r.body.save?.created); if (held.list.length) setTimeout(applyGrants, 0); cloud = { guard: adoptionGuard, save: r.body.save, rev: r.body.rev || 0, linkedAt: linkTime(r.body.linkedAt), upload: r.body.upload || null, gen: Number.isSafeInteger(r.body.gen) ? r.body.gen : 0 }; setStatus('ok'); return cloud; }
    if (r.status === 401 || (r.status === 200 && r.body && r.body.signedIn === false)) { const was = signedIn; signedIn = false; cloud = null; setStatus(was ? 'signed-out' : 'guest', false, true); return null; }
    setStatus(r.body && r.body.error === 'quota' ? 'quota' : 'offline');
    return undefined;
  }

  async function telegramLogin() {
    const tg = window.Telegram && window.Telegram.WebApp, data = tg && typeof tg.initData === 'string' ? tg.initData : '';
    if (!data) return false;
    const r = await api('/api/tg/login', { method: 'POST', body: JSON.stringify({ initData: data }), timeout: 8000 });
    return r.status === 200 && !!(r.body && r.body.ok);
  }

  /* Online update: maintenance is announced by /api/config (the page itself runs no server code, so it costs no request).
     The screen covers the game, keeps keys away from it and asks again every minute; the local save is not touched. */
  function maintenanceScreen(m) {
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const left = m && m.until > Date.now() ? Math.ceil((m.until - Date.now()) / 60000) : 0;
    let el = document.getElementById('scr-maint');
    if (!el) { el = document.createElement('section'); el.id = 'scr-maint'; el.className = 'scr dim'; el.style.zIndex = 200; document.body.appendChild(el); }
    el.innerHTML = `<div class="box pt-frame"><h2>${esc(G.L('maint.title'))}</h2><p>${esc(left ? G.L('maint.back', left) : G.L('maint.soon'))}</p><p>${esc(G.L('maint.safe'))}</p></div>`;
    el.classList.remove('hidden');
    try { if (G.Game && G.Game.state === 'playing' && G.Game.togglePause) G.Game.togglePause(); } catch (e) { /* Menu only. */ }
    if (!maintenanceScreen.armed) {
      maintenanceScreen.armed = true;
      addEventListener('keydown', e => { if (document.getElementById('scr-maint')) { e.stopPropagation(); e.preventDefault(); } }, true);
      setInterval(async () => {
        const c = await api('/api/config', { timeout: 5000 });
        if (c.status === 200 && c.body && !c.body.maintenance) location.reload();
      }, 60000);
    }
  }

  /* What one /api/config answer turns on. Returns true when sign-in is available. Runs at start and, when the start got no
     answer, once from connectLate in the menu: never during a run. */
  function applyConfig(r) {
    coopRewardsEnabled = r.status === 200 && r.body?.coopRewardReceipts === true;
    megaModeEnabled = r.status === 200 && r.body?.megaModeEnabled === true;
    megaExtraForms = Object.freeze(r.status === 200 && Array.isArray(r.body?.megaExtraForms) ?
      (G.MEGA_EXTRA_FORMS?.list(r.body.megaExtraForms.filter(Number.isSafeInteger).join(',')) || []).map(form => form.dex) : []);
    extractionShoreEnabled = r.status === 200 && r.body?.extractionShoreEnabled === true;
    extractionEnabled = r.status === 200 && r.body?.extractionEnabled === true;
    megaRegionPools = r.status === 200 && r.body?.megaRegionPools === true;
    a2ServerWallet = r.status === 200 && r.body?.a2ServerWallet === true;
    megaLevels = r.status === 200 && r.body?.megaLevels === true;
    megaOldStoneLevels = r.status === 200 && r.body?.megaOldStoneLevels === true;
    megaBannerOpenPool = megaRegionPools && r.body?.megaBannerOpenPool === true;
    megaLimitedDrops = megaRegionPools && r.body?.megaLimitedDrops === true;
    soloRunSaveEnabled = r.status === 200 && r.body?.soloRunSaveEnabled === true;
    regionFinalMark = r.status === 200 && r.body?.regionFinalMark === true;
    runClearProof = r.status === 200 ? r.body?.runClearProof === true : null;
    runClearMaxRunMs = runClearProof ? r.body.runClearMaxRunMs : null;
    endlessRewards = r.status === 200 && r.body?.endlessRewards === true;
    endless145 = r.status === 200 && r.body?.endless145 === true;
    if (r.status === 200 && r.body && r.body.maintenance) { maintenanceScreen(r.body.maintenance); return false; }
    if (extractionEnabled) G.ExtractionLoader?.start();
    googleAvailable = r.status === 200 && !!r.body?.googleLogin;
    available = r.status === 200 && !!(r.body && (r.body.googleLogin || r.body.telegramLogin || r.body.passwordLogin));
    if (!available) return false;
    linkEnabled = !!r.body.linkEnabled;
    socialFollow = r.body.socialFollow || null;
    discordLink = !!r.body.discordLink;               // 1.2: js/ui/discord-link-ui.js
    telegramOffered = !!r.body.telegramLogin;
    return true;
  }

  /* Probe the API and read the cloud copy once at start. */
  async function init() {
    extractionShoreEnabled = false;
    megaModeEnabled = false; extractionEnabled = false; megaExtraForms = Object.freeze([]);
    megaModeEnabled = false; extractionEnabled = false; megaExtraForms = Object.freeze([]);
    megaRegionPools = false; megaLevels = false; megaOldStoneLevels = false; a2ServerWallet = false;
    megaBannerOpenPool = false; megaLimitedDrops = false;
    await G.DB.ready();
    if (uploadBlocked) return;
    if (!shouldProbe()) return;
    const r = await api('/api/config', { timeout: 5000 });
    if (uploadBlocked) return;
    if (!settledAnswer(r)) late = newLate(true);
    if (!applyConfig(r)) return;
    // 1.7: inside the Telegram Mini App the signed initData signs the player in (the server checks it; the unsigned
    // copy is never sent). Once per page load; the usual reconcile below then compares this device with the cloud.
    if (telegramOffered) telegramDone = await telegramLogin();
    const c = await pull();
    if (c === undefined && !uploadBlocked && (lastRead.status === 200 || !settledAnswer(lastRead))) late = newLate(false);
    if (pendingCopies() || pendingRestore()) setStatus('pending');
    else if (!signedIn) setStatus('guest');
  }

  /* T135: the start got no answer (a timeout, a lost connection, a 5xx) to /api/config or to the first /api/save read. It used to
     leave a signed-in player unconnected until a reload: no upload, no C8 claim. The start is repeated here instead, one attempt
     at a time, on LATE_WAIT and then only when the menu opens (PULL_GAP apart) or the browser comes back online. A definite
     answer (no sign-in here, maintenance, a guest) ends it. Requests go out, and answers are applied, only in the main menu with
     nothing open over it: a run keeps the configuration it started with, and its save is compared with the cloud after it, as at a page start. */
  const LATE_WAIT = [3000, 10000, 30000, 120000, 300000], LATE_LOOK = 3000;
  let late = null;             // { config: ask /api/config too, tries, last, at (next attempt, null = none planned), running, timer }
  let telegramOffered = false, telegramDone = false;
  function newLate(config) { return { config, tries: 0, last: Date.now(), at: null, running: false, timer: null }; }
  // An answer that asking again would not change. A 200 without a JSON body is a cut-off answer.
  function settledAnswer(r) { return r.status === 200 ? !!r.body && typeof r.body === 'object' : r.status >= 400 && r.status < 500 && ![408, 425, 429].includes(r.status); }
  function endLate() { if (late) clearTimeout(late.timer); late = null; }
  const lateReady = () => !!(G.Game && G.Game.state === 'ui' && G.UI.onlyMenu?.() && !G.OnlineUI?.isOpen && !G.Coop?.active && !G.C8MegaClaims?.waiting &&
    G.DB.save && !G.DB.guest && !choosing && !restoring);
  function planLate(wait) {
    const my = late;
    if (wait !== undefined) my.at = Date.now() + wait;
    clearTimeout(my.timer);
    // Only looks at the page until the attempt is due and the menu is open.
    my.timer = setTimeout(() => { my.timer = null; if (late === my) lookLate(); }, Math.max(LATE_LOOK, my.at - Date.now()));
  }
  function lookLate() {
    if (!late || late.running) return;
    if (uploadBlocked) { endLate(); return; }
    if (late.at === null) return;
    if (Date.now() < late.at || !lateReady()) { planLate(); return; }
    void connectLate().catch(() => {});
  }
  // The menu opened, or the browser is online again: an attempt that is due goes now; a spent plan gets one more.
  function wakeLate(gap) {
    if (!late || late.running || !lateBooted) return;
    if (Date.now() - late.last >= gap) late.at = Date.now();
    lookLate();
  }
  let lateHeld = false;        // a choice found by connectLate waits until no panel is open
  let lateBooted = false;      // afterReady ran: the page start no longer reads the same state
  async function connectLate() {
    const my = late;
    clearTimeout(my.timer); my.timer = null; my.running = true; my.last = Date.now();
    let left = false;          // the player left the menu: nothing was applied, the attempt does not count
    try {
      const config = my.config ? await api('/api/config', { timeout: 5000 }) : null;
      if (late !== my || uploadBlocked) return;
      if (config && !settledAnswer(config)) return;
      if (!lateReady()) { left = true; return; }
      const body = config && config.status === 200 ? config.body : null;
      if (config && (!body || body.maintenance || !(body.googleLogin || body.telegramLogin || body.passwordLogin))) {
        endLate(); applyConfig(config); refreshMenu(); return;
      }
      if ((body ? body.telegramLogin : telegramOffered) && !telegramDone) {
        telegramDone = await telegramLogin();
        if (late !== my || uploadBlocked) return;
        if (!lateReady()) { left = true; return; }
      }
      // Saved solo runs: SoloRun.boot must not meet a run begun meanwhile, so its answers are read while the page is still unconnected.
      const solo = G.SoloRun?.prepare && (body ? body.soloRunSaveEnabled === true : soloRunSaveEnabled);
      const prepared = solo ? await G.SoloRun.prepare() : null;
      if (late !== my || uploadBlocked || (solo && !prepared)) return;
      if (!lateReady()) { left = true; return; }
      const guard = G.DB.localGuard(), answer = guard ? await api('/api/save') : null;
      if (late !== my || uploadBlocked || !answer || !settledAnswer(answer)) return;
      if (!lateReady()) { left = true; return; }
      if (!G.DB.validSnapshot(guard)) return;
      if (solo) {
        if (G.DB.foreign || G.DB.heldTab || !prepared.current()) return;       // the tabs are settled first
        if (G.AccountLink?.pending()) { endLate(); return; }                    // a link asks the player and the server: left to the next page start
      }
      // No network wait from here to the end of SoloRun.boot: no run can start between the flags, the sign-in state and the saved run.
      endLate();
      if (config) applyConfig(config);
      await pull({ read: { guard, answer } });
      if (pendingCopies() || pendingRestore()) setStatus('pending');
      else if (!signedIn && status !== 'guest') setStatus('guest');
      if (signedIn) {
        if (dirty()) owedSend = true;                        // what was played unconnected is sent even if this comparison is dropped
        await afterReady(true, 'late', prepared && prepared.answer(answer));
        watchUnsent();
        coopAtMenu();
      }
      if (G.UI.onlyMenu()) refreshMenu();                    // a panel opened meanwhile stays; the menu repaints when it closes
    } finally {
      if (late === my) {
        my.running = false;
        if (left) planLate(0);
        else if (++my.tries < LATE_WAIT.length) planLate(LATE_WAIT[my.tries]);
        else my.at = null;
      }
    }
  }
  addEventListener('online', () => wakeLate(EVENT_GAP));

  // Server acceptance and durable local counter reconciliation are separate acknowledgements.
  function counterSnapshot(source, list) {
    if (!source || !Array.isArray(list)) return null;
    const result = [];
    for (const tuple of list) {
      if (!Array.isArray(tuple) || tuple.length < 5) return null;
      const [dex, shiny, got, out, tin] = tuple;
      if (![got, out, tin].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
      const entry = (shiny ? source.shiny : source.owned)?.[dex];
      const values = ['got', 'out', 'tin', 'used', 'rec'].map(k => entry?.[k] == null ? (k === 'got' && entry ? 1 : 0) : entry[k]);
      if (!values.every(n => Number.isSafeInteger(n) && n >= 0)) return null;
      result.push([dex, !!shiny, !!entry, ...values]);
    }
    return result;
  }
  function counterAfter(before, list) {
    if (!before || before.length !== list.length) return null;
    return before.map((row, i) => [row[0], row[1], true, list[i][2], list[i][3], list[i][4], row[6], row[7]]);
  }
  function countersUnchanged(receipt, next) {
    const current = counterSnapshot(G.DB.save, receipt.copies);
    if (!current) return false;
    if (Object.prototype.hasOwnProperty.call(receipt, 'counterBefore')) {
      if (!Array.isArray(receipt.counterBefore) || !Array.isArray(receipt.counterAfter)) return false;
      const text = JSON.stringify(current);
      return text === JSON.stringify(receipt.counterBefore) || text === JSON.stringify(receipt.counterAfter);
    }
    // Older metadata needs either its unchanged full fingerprint or already matching confirmed counters.
    if (saveHash(G.DB.save) === receipt.localHash) return true;
    return Array.isArray(next) && next.length === current.length && current.every((row, i) =>
      row[2] && row[3] === next[i][2] && row[4] === next[i][3] && row[5] === next[i][4]);
  }

  function finishFreshCopies(remote) {
    const receipt = pendingCopies();
    if (!receipt || !remote || !remote.save || !G.DB.validSnapshot(remote.guard) ||
        G.DB.save.created !== receipt.created || remote.save.created !== receipt.created || remote.rev < receipt.rev) {
      setStatus('pending'); return false;
    }
    if (remote.rev > receipt.rev && saveHash(G.DB.save) !== saveHash(remote.save)) {
      setStatus('pending'); return false; // A later server save requires the existing explicit progress choice.
    }
    // Use only counters actually confirmed by this fresh response, retaining every other current local field.
    const counters = [];
    for (const [dex, shiny] of receipt.copies) {
      const entry = (shiny ? remote.save.shiny : remote.save.owned)?.[dex];
      if (!entry) { setStatus('pending'); return false; }
      const got = entry.got == null ? 1 : entry.got, out = entry.out == null ? 0 : entry.out, tin = entry.tin == null ? 0 : entry.tin;
      if (![got, out, tin].every(n => Number.isSafeInteger(n) && n >= 0)) { setStatus('pending'); return false; }
      counters.push([dex, shiny, got, out, tin]);
    }
    if (!countersUnchanged(receipt, counters)) { setStatus('pending'); return false; }
    if (!applyCopies(counters)) { setStatus('pending'); return false; }
    // Acknowledge the server snapshot, never unrelated progress earned locally since that upload.
    const confirmedHash = saveHash(remote.save), sameContent = saveHash(G.DB.save) === confirmedHash;
    if (!write(K_SYNC, { rev: remote.rev, updated: sameContent ? G.DB.save.updated : remote.save.updated, hash: confirmedHash })) {
      setStatus('pending'); return false;
    }
    rev = remote.rev; copiesReceipt = null; setStatus(dirty() ? 'pending' : 'ok');
    return true;
  }

  function pendingCopies() { return copiesReceipt || syncInfo().copiesReceipt; }
  function finishCopies() {
    const receipt = pendingCopies();
    if (!receipt) return true;
    copiesReceipt = receipt;
    if (!G.DB.save || G.DB.save.created !== receipt.created || saveHash(G.DB.save) !== receipt.localHash) {
      setStatus('pending'); return false;
    }
    if (!receipt.applied) {
      if (!countersUnchanged(receipt, receipt.copies)) { setStatus('pending'); return false; }
      if (!applyCopies(receipt.copies)) { setStatus('pending'); return false; }
      receipt.applied = true; receipt.localHash = saveHash(G.DB.save);
    }
    if (!write(K_SYNC, { rev: receipt.rev, updated: G.DB.save.updated, hash: saveHash(G.DB.save) })) {
      setStatus('pending'); return false;
    }
    rev = receipt.rev; copiesReceipt = null; setStatus('ok');
    return true;
  }

  /* Upload this browser's save, unless the cloud moved on (409: reconcile instead). While a choice between two saves
     is open or postponed to the menu, uploads wait: each one would only meet the same 409 again. */
  function push(opts = {}) {
    if (G.SoloRun?.blocksUploads) return Promise.resolve(false);
    if (c8Busy) return Promise.resolve(false);
    if (pendingCopies()) return Promise.resolve(finishCopies());
    if (uploadBlocked) return Promise.resolve(false);
    if (restoring) return Promise.resolve(false);           // Q38: the restore sends its own copy (SR-2).
    if (pendingRestore()) return resumeRestore();
    if (!signedIn || !G.DB.save || linkedElsewhere) return Promise.resolve(false);
    // 1.15a: never upload this tab's copy over what another tab saved; settle the two first.
    if (G.DB.foreign) { tabCheck(); return Promise.resolve(false); }
    // An upload already in flight sent the save as it was when it started. Once it lands, a save changed since then goes
    // up as well, so the caller's promise covers the save as of the call. The catch-up passes every check again; force
    // stays with the first upload.
    if (pushing) { const keepalive = opts.keepalive; return pushing.then(ok => (ok && dirty() ? push({ keepalive }) : ok)); }
    if ((pendingChoice || choosing) && !opts.force) return Promise.resolve(false);
    // A claim this page can no longer stand behind (a run quit through a path that never reached its finish, a marker of
    // a closed page) is dropped before it goes out: only a live run or its finished settlement is ever tagged.
    G.MegaMode?.normalize?.();
    const uploadGuard = G.DB.snapshotGuard();
    if (!uploadGuard) return Promise.resolve(false);
    const s = G.DB.save, info = syncInfo(), sentAt = s.updated, sentHash = saveHash(s);
    const megaMarker = s.megaModePending;
    // a2: 2 marks an upload of a build that knows the A2 server wallet (server/mega-region-wallet.js walletSaveFence).
    // T117: the server answers every /api/save read with the last upload's id and revision (reconcile recognises its own write).
    const uploadId = newUploadId();
    // gen: the generation of the cloud save this copy's revision belongs to (see `write`); absent on a mark from before it existed.
    const body = JSON.stringify({ rev: info.rev || 0, save: s, a2: 2, uploadId, ...(Number.isSafeInteger(info.gen) ? { gen: info.gen } : {}), ...(opts.mergeProbe ? { probe: true } : {}), ...(megaMarker ? { runMode: 'mega' } : {}) });
    // Remember what is being sent: if the answer never arrives (page closed, timeout, lost connection), the next 409
    // or start recognises the cloud copy as this browser's own. Every stamp sent on the same base revision is kept,
    // since only one of them can have landed.
    // F1: each sent copy is remembered by its stamp AND its content (the hash of what the server stores: the save without the Mega marker). A stamp alone does not identify an upload: another
    // device may store a different save with the same stamp on the same revision, and taking that copy for this device's own lets this device upload over it (randomized schedule 454).
    const base = (info.rev || 0) + 1, same = !!info.pending && info.pending.rev === base, sent = same ? [].concat(info.pending.updated) : [];
    const proofs = same && Array.isArray(info.pending.sent) ? info.pending.sent : [], { megaModePending: sentMarker, ...stored } = s;
    write(K_SYNC, { rev: info.rev || 0, updated: info.updated || 0, hash: info.hash, gen: info.gen, ...(info.readBase ? { readBase: info.readBase } : {}),
      pending: { rev: base, updated: sent.concat(sentAt).slice(-8), sent: proofs.concat([[sentAt, proofHash(stored), uploadId]]).slice(-8) } });
    const identityAtPush = identityNotification, createdAtPush = s.created;
    lastPush = Date.now(); setStatus('syncing', true);
    pushing = api('/api/save', { method: 'PUT', body, keepalive: opts.keepalive && body.length < 60000 }).then(async r => {
      pushing = null;
      if (!G.DB.sameSession(uploadGuard)) return false;
      // T117: a start-up merge probe (reconcile) the server did not accept changes nothing here; the caller asks the player.
      if (opts.mergeProbe && r.status !== 200) return false;
      if (r.status === 200) noteGen(r.body);
      rememberCoopOwed(r.body);
      if (coopOwed?.length) queueCoopRewards();
      if (r.status === 409 && r.body && r.body.campaignReceipt === true) {
        // W4-4 K2: the server holds a Discord gift receipt this copy lacks (the reason stays 'pc-update' for older
        // builds, which stop there). Not an old build: the gift is put back into this copy (one replayed claim,
        // G.CampaignGifts.recover) and the copy goes up again. Nothing latches.
        const fixed = G.CampaignGifts && G.CampaignGifts.recover ? await G.CampaignGifts.recover().catch(() => false) : false;
        if (fixed) return push({ keepalive: opts.keepalive });
        retryAt = Date.now() + RETRY; setStatus('offline');
        return false;
      }
      if (r.status === 409 && r.body && r.body.reason === 'clan-economy') {
        G.UI?.toast(errorText('clan-economy'), 6000);
      }
      if (r.status === 409 && r.body && ['pc-update', 'social-follow-refresh'].includes(r.body.reason)) {
        if (r.body.reason !== 'social-follow-refresh' && !r.body.updateRequired && !opts.pcRebased && !megaMarker &&
            info.rev > 0 && r.body.rev === info.rev && G.Stars?.invest && G.DB.validSnapshot(uploadGuard)) {
          const fetched = cloud?.rev === info.rev ? { ...cloud, signedIn } : (await api('/api/save')).body;
          if (!G.DB.validSnapshot(uploadGuard) || pushing || uploadBlocked || syncInfo().rev !== info.rev || !signedIn || linkedElsewhere) return false;
          const rebased = fetched?.signedIn && fetched.rev === info.rev && linkTime(fetched.linkedAt) <= (read(K_LINK_AT) || 0) &&
            rebasePcCopies(s, fetched.save, uploadGuard);
          if (rebased && keep('device', s) && G.DB.replaceLocal(rebased, uploadGuard)) return push({ ...opts, pcRebased: true });
        }
        uploadBlocked = true;
        clearTimeout(pushT); pushT = null;
        setStatus('update-required');
        return false;
      }
      if(r.status===409 && r.body?.reason==='solo-run-active') {
        await G.SoloRun?.lostLease();return false;
      }
      if (r.status === 200) {
        acceptedUpload = { at: sentAt, created: createdAtPush, guard: uploadGuard };
        // The stamp that was sent, not the live one: changes made while the upload was in flight stay dirty.
        G.MegaMode?.acknowledge(s, megaMarker, sentAt);
        let acceptedIvEv = null;
        if (G.IvEv?.on() && r.body.ivev) {
          acceptedIvEv = G.IvEv.merge(JSON.parse(body).save, r.body.ivev);
          if (G.DB.save === s && identityAtPush === identityNotification && createdAtPush === s.created) {
            const next = G.IvEv.merge(JSON.parse(JSON.stringify(s)), r.body.ivev);
            G.DB.replaceLocal(next, G.DB.localGuard());
          }
        }
        let markersHash = acceptedIvEv ? saveHash(acceptedIvEv) : null;
        if (coopRewardsEnabled && Object.hasOwn(r.body, 'coopMarkers')) {
          const accepted = acceptedIvEv || JSON.parse(body).save;
          if (r.body.coopMarkers) accepted.coopCredited = r.body.coopMarkers;
          else delete accepted.coopCredited;
          markersHash = saveHash(accepted);
          if (s === G.DB.save && s.updated === sentAt &&
              JSON.stringify(s.coopCredited ?? null) !== JSON.stringify(r.body.coopMarkers)) {
            const patch = r.body.resolvedSave || { ...s };
            if (r.body.coopMarkers) patch.coopCredited = r.body.coopMarkers;
            else delete patch.coopCredited;
            if (G.DB.replaceLocal(patch, G.DB.localGuard())) markersHash = saveHash(G.DB.save);
          }
        }
        if (r.body.copies) {
          copiesReceipt = { rev: r.body.rev, copies: r.body.copies, created: G.DB.save.created, localHash: saveHash(G.DB.save), applied: false };
          copiesReceipt.counterBefore = counterSnapshot(JSON.parse(body).save, r.body.copies);
          copiesReceipt.counterAfter = counterAfter(copiesReceipt.counterBefore, r.body.copies);
          write(K_SYNC, { ...syncInfo(), gen: seenGen !== undefined ? seenGen : syncInfo().gen, copiesReceipt });
          return finishCopies();
        }
        // The server stores an accepted Mega record without its marker: once this device's claim is acknowledged, the synced copy is the save without it (nothing is left unsent).
        const syncedHash = megaMarker && G.DB.save === s && !s.megaModePending ? saveHash(s) : (markersHash ?? sentHash);
        if (!write(K_SYNC, { rev: r.body.rev, updated: sentAt, hash: syncedHash })) { setStatus('pending'); return false; }
        rev = r.body.rev; retries409 = 0; if (!dirty()) { clearTimeout(pushT); pushT = null; }   // nothing left to send: a queued retry is obsolete
        setStatus('ok', signedIn && !linkedElsewhere && G.DB.save === s && identityAtPush === identityNotification && createdAtPush === G.DB.save?.created);
        noteGrants(r.body, s.created); applyGrants(); return true;
      }
      if (r.status === 401) { signedIn = false; setStatus('signed-out', false, true); return false; }
      // The mode is off on the server: the record of this finished Mega run is refused, so its settlement is rolled back
      // here and the ordinary progress is sent once. The account never stays unable to upload.
      if (r.status === 403 && r.body && r.body.error === 'mega-mode-disabled' && !opts.abandoned) {
        const { megaModePending: settledMarker, ...settled } = s, settledText = JSON.stringify(settled);
        // F1 (Review A P1 on baf77405): this revision was read from the cloud and holds exactly this settled progress (an equal copy recovered after a lost answer; it may be another device's
        // accepted result). A refusal of the new request is no proof that result never landed: the cloud copy is taken as it is, without the claim. Nothing is rolled back, sent or credited, the
        // claim is not acknowledged as this device's, and the pre-run copy stays in this browser.
        if (info.readBase && cloud && cloud.save && cloud.rev === info.rev && G.DB.save === s && s.updated === sentAt && sameProgress(settled, cloud.save)) {
          if (!G.DB.replaceLocal(cloud.save, G.DB.localGuard())) { retryAt = Date.now() + RETRY; setStatus('offline'); return false; }
          if (!write(K_SYNC, { rev: cloud.rev, updated: G.DB.save.updated, hash: saveHash(G.DB.save) })) { setStatus('pending'); return false; }
          rev = cloud.rev; setStatus('ok');
          return true;
        }
        if (!G.MegaMode?.abandon(s, megaMarker, sentAt)) { retryAt = Date.now() + RETRY; setStatus('offline'); return false; }
        // F1 (Review A P1 on baf77405): the cloud is never overwritten by an older copy without the player's choice. abandon may put back the pre-run copy; when the sync mark's revision was
        // only READ from the cloud (an equal copy recovered after a lost answer: readBase), that copy does not descend from it, so it goes up on the revision it does descend from. The server
        // then answers 409 and the ordinary reconcile adopts the newer cloud (this copy kept as a backup) or asks the player. A save that only lost its marker still descends from the read copy.
        const { megaModePending: leftMarker, ...left } = G.DB.save === s ? s : {}, rolledBack = JSON.stringify(left) !== settledText;
        const back = rolledBack && info.readBase ? info.readBase : info;
        write(K_SYNC, { rev: back.rev || 0, updated: back.updated || 0, hash: back.hash, gen: back.gen });
        return push({ keepalive: opts.keepalive, force: opts.force, abandoned: true });
      }
      // 1.15.1: 'archived' means this save is the line an account link archived; it is never uploaded again.
      if (r.status === 409 && r.body?.reason === 'clan-economy') G.UI.toast(G.L('cloud.err.clan-economy'), 10000);
      if (r.status === 409) {
        if (r.body && r.body.reason === 'archived') archived = true;
        // The recovery below may re-send once (pushOver, after it recognised its own earlier upload). A refusal of that re-send ends the recovery; the outer recovery then decides (later409): the change
        // stays in this browser and dirty, and is sent again on a short bounded timer, or the status says it is not saved. Without this bound a server that keeps refusing was asked again after every refusal.
        if (recovering409) return false;
        recovering409 = true;
        const storedBefore = acceptedUpload;
        try { const c = await pull({ liveRun: true }); if (c) { await reconcile(false); refreshMenu(); } } finally { recovering409 = false; }
        // T125: the recovery's re-send was stored. What changed while it was in flight is an ordinary later change (its commit queued its own upload), not a refused one.
        if (acceptedUpload === storedBefore) later409(r.body && r.body.reason, uploadGuard);
        return false;
      }
      retryAt = Date.now() + RETRY;
      setStatus(r.body && r.body.error === 'quota' ? 'quota' : r.status === 413 ? 'too-large' : 'offline');
      return false;
    });
    return pushing;
  }
  function schedule(ms) { if (uploadBlocked) return; owedSend = true; clearTimeout(pushT); pushT = setTimeout(() => { pushT = null; push(); }, Math.max(0, ms)); }   // a fired timer is no longer a queued upload
  /* F1: a 409 whose recovery left the change unsent (the pull failed, or the server refused the re-send while it holds a pending operation: a daily reward delivery or a Mega unlock) is sent again
     on a short timer, at most RETRY_409.length times per episode, through the ordinary push (sync mark revision, guards, server CAS and fences). The player is told the save is pending. Nothing is
     retried while a choice is open or postponed, after an account change, or for a refusal that cannot pass by itself; then the change stays local and dirty and the failure toast says so. */
  const RETRY_409 = [5000, 30000], TRANSIENT_409 = [undefined, null, 'daily-delivery-pending', 'mega-unlock-pending'];
  let retries409 = 0;
  function later409(reason, guard) {
    if (!dirty() || choosing || pendingChoice || uploadBlocked || !signedIn || linkedElsewhere || restoring || c8Busy || !G.DB.sameSession(guard) || pendingCopies() || pendingRestore()) return;
    if (!TRANSIENT_409.includes(reason) || retries409 >= RETRY_409.length) {
      // Terminal: a retry still queued (a flush may have spent the budget before it fired) is retired, so it cannot start a new episode after the failure toast.
      clearTimeout(pushT); pushT = null; retries409 = 0; retryAt = Date.now() + RETRY; setStatus('conflict'); G.UI?.toast(errorText('retry'), 6000); return;
    }
    if (!retries409) G.UI?.toast(G.L('cloud.st.syncing'), 3000);
    const wait = RETRY_409[retries409++];
    retryAt = 0; setStatus('syncing', true);
    clearTimeout(pushT); pushT = setTimeout(() => { pushT = null; push(); }, wait);
  }

  function rebasePcCopies(local, remote, guard) {
    if (!remote || !local.created || local.created !== remote.created || remote.pcVersion !== 1 || local.megaModePending ||
        !G.Copies?.plan || !G.Stars?.invest || !G.DB.previewLocal || inRunNow() || pendingRestore() || G.DB.heldTab) return null;
    const expected = JSON.parse(JSON.stringify(local)), candidate = G.DB.previewLocal(remote, guard);
    if (!candidate || !sameProgress(remote, candidate)) return null;
    const recycle = [], stars = [];
    for (const coll of ['owned', 'shiny']) {
      for (const [dex, entry] of Object.entries(expected[coll] || {})) {
        const previous = candidate[coll]?.[dex];
        if (!previous || !entry) return null;
        const rec = entry.rec ?? 0, oldRec = previous.rec ?? 0, used = entry.used ?? 0, oldUsed = previous.used ?? 0;
        if (![rec, oldRec, used, oldUsed].every(value => Number.isSafeInteger(value) && value >= 0) || rec > oldRec || used < oldUsed) return null;
        if (used > oldUsed) {
          if (used - oldUsed > G.STARS.max) return null;
          stars.push({ dex, shiny: coll === 'shiny', qty: used - oldUsed });
          if (Object.hasOwn(previous, 'used')) entry.used = oldUsed;
          else delete entry.used;
        }
        if (rec < oldRec) recycle.push({ dex, shiny: coll === 'shiny', qty: oldRec - rec });
      }
    }
    const plan = G.Copies.plan(expected, recycle);
    // T117: server-owned fields (c8Upload, c8Gen, ...) are the server's to keep; they never make the two copies different progress.
    if (!plan.ok || !G.Copies.recycle(expected, plan).ok || !sameProgress(withoutServerOwned(expected), withoutServerOwned(candidate))) return null;
    let restored = false;
    for (const { dex, shiny, qty } of stars) for (let count = 0; count < qty; count++) {
      if (G.Stars.invest(candidate, dex, shiny) !== false) continue;
      const coll = shiny ? 'shiny' : 'owned', entry = candidate[coll][dex], original = local[coll][dex];
      // Repair only a one-copy shortfall caused by recycling this entry. Keep the cloud's recycle and payout.
      if (restored || (entry.rec ?? 0) <= (original.rec ?? 0) || G.Copies.count(original) < 1 || G.Copies.count(entry) !== 1 ||
          !Number.isSafeInteger(entry.got) || entry.got >= G.Copies.MAX_GOT) return false;
      // The repaired counter and the star travel in the same revision-checked upload. Retrying that save does not add again.
      entry.got += 1;
      if (G.Stars.invest(candidate, dex, shiny) === false) return false;
      restored = true;
    }
    candidate.updated = Math.max(local.updated, candidate.updated);
    return candidate;
  }

  /* Upload this browser's save over the cloud copy it last read. Copies recycled on that copy stay recycled: the server
     refuses a save whose rec went back (server/pt-trade.js), which otherwise leaves "Use this device's progress" stuck
     on 409. Only rec is raised; copies (got) are never taken from the other copy, so a choice cannot bring copies or
     currency across, and got is lifted just enough that the entry holds no negative copies. When the server still
     refuses (copies this device spent were recycled there too), the raised entries are put back as they were. */
  async function pushOver(other) {
    const adoptionGuard = G.DB.localGuard();
    if (!G.DB.validSnapshot(adoptionGuard)) return false;
    if (rebasePcCopies(G.DB.save, other, adoptionGuard) !== null) return push();
    const s = JSON.parse(JSON.stringify(G.DB.save));
    const undo = liftRec(s, other);
    if (undo.length && !G.DB.replaceLocal(s, adoptionGuard)) return false;    // Stored without a commit, like applyCopies.
    const rollbackGuard = G.DB.localGuard();
    const ok = await push();
    if (!ok && uploadBlocked && undo.length && G.DB.validSnapshot(rollbackGuard)) {
      const restored = JSON.parse(JSON.stringify(G.DB.save));
      for (const [coll, d, prev] of undo) { const box = restored[coll]; if (prev) box[d] = prev; else delete box[d]; }
      G.DB.replaceLocal(restored, rollbackGuard) || setStatus('pending');
    }
    return ok;
  }
  /* A conflicting device copy is not an economic merge. Keep the server's full progress and recover only its name.
     The original device copy remains available as a local backup; recovery of that retained backup uses this path too. */
  async function recoverDeviceName(c, selected = G.DB.save, fromRestore = false) {
    if (!signedIn || uploadBlocked || c8Busy || pushing || (restoring && !fromRestore) || G.DB.foreign || G.DB.guest || inRunNow() || !c?.save || !navigator.locks?.request) return false;
    const local = G.DB.save, snapshot = JSON.stringify(local), identity = identityNotification, line = local?.created;
    const game = G.Game, runEpoch = game?.runEpoch;
    const durable = () => { const { base, ...copy } = G.DB.storedCopy || {}; return JSON.stringify(copy); };
    // A run may start and finish while the lock or HTTP response is pending.
    const stable = () => !inRunNow() && G.Game === game && G.Game?.runEpoch === runEpoch && signedIn && !uploadBlocked && !G.DB.foreign && G.DB.save === local && local?.created === line && identityNotification === identity && JSON.stringify(local) === snapshot && durable() === snapshot;
    if (!stable()) return false;
    const wasRestoring = restoring;
    restoring = true; clearTimeout(pushT); pushT = null;
    try {
      return await navigator.locks.request('poketide-c8-economy', { ifAvailable: true }, async lock => {
        if (!lock || !stable() || !keep('device', local)) return false;
        // Mark only copies retained by this restricted conflict operation. Older recovery contracts stay separate.
        const slot = ['device', 'device.last'].find(name => { const b = read(K_BACKUP + name); return b && saveHash(b.save) === saveHash(local); });
        const backup = slot && read(K_BACKUP + slot);
        if (!backup || !write(K_BACKUP + slot, { ...backup, recovery: 'name-only' })) return false;
        // Even a server that predates deviceChoice receives cloud state, never the old wallet or old receipts.
        const next = JSON.parse(JSON.stringify(c.save));
        if (typeof selected?.name === 'string') next.name = selected.name;
        if (!stable()) return false;
        const response = await api('/api/save', { method: 'PUT', body: JSON.stringify({ rev: c.rev, save: next, deviceChoice: true }) });
        if (!stable()) return false;
        rememberCoopOwed(response.body);
        if (coopOwed?.length) queueCoopRewards();
        if (response.status !== 200 || !response.body?.resolvedSave || response.body.rev !== c.rev + 1 || response.body.resolvedSave.created !== c.save.created) {
          if (response.status === 409 && response.body?.reason === 'clan-economy') G.UI?.toast(errorText('clan-economy'), 6000);
          setStatus(response.status === 409 ? 'conflict' : 'error', true);
          return false;
        }
        try {
          // F1 (randomized schedule 2312): the resolved save is applied over the save as it is now (stable() verified it; the guard taken when the cloud was read may predate a stamp-only
          // commit), and a refusal is a failure: otherwise the sync mark would name the new revision for the old device copy, and the next upload would overwrite the server's progress.
          if (!G.DB.replaceLocal(response.body.resolvedSave, G.DB.localGuard())) throw new Error('Device recovery could not store the resolved save');
          if (durable() !== JSON.stringify(G.DB.save)) throw new Error('Device recovery readback failed');
          if (!write(K_SYNC, { rev: response.body.rev, updated: G.DB.save.updated, hash: saveHash(G.DB.save) })) throw new Error('Device recovery sync write failed');
        } catch (e) {
          uploadBlocked = true; setStatus('update-required');
          return false;
        }
        rev = response.body.rev;
        cloud = { ...c, save: response.body.resolvedSave, rev };
        setStatus('ok', local.created === G.DB.save.created);
        return true;
      });
    } finally { restoring = wasRestoring; }
  }
  /* Raise rec in s to the other copy's rec (see pushOver). Returns the entries as they were, to put them back. */
  function liftRec(s, other) {
    const undo = [];
    for (const coll of ['owned', 'shiny']) {
      const from = (other && other[coll]) || {};
      for (const d of Object.keys(from)) {
        const o = from[d], rec = o && Number.isSafeInteger(o.rec) && o.rec > 0 ? o.rec : 0;
        if (!rec) continue;
        const box = s[coll] = s[coll] || {}, e = box[d] && typeof box[d] === 'object' ? box[d] : null;
        if (e && Number.isSafeInteger(e.rec) && e.rec >= rec) continue;
        const n = v => Number.isSafeInteger(v) && v >= 0 ? v : 0;
        undo.push([coll, d, e && { ...e }]);
        const got = !e ? 0 : Number.isSafeInteger(e.got) && e.got >= 0 ? e.got : 1;   // Old entries count as got 1.
        const next = e || (box[d] = { at: Date.now(), from: 'cloud', got: 0, out: 0, rec: 0 });
        next.got = Math.max(got, rec + n(next.out) + n(next.used));
        next.rec = rec;
      }
    }
    return undo;
  }

  /* Called by G.DB after every local write. Run ends upload at most every 30 minutes, important events every 15 s. */
  function onCommit(kind) {
    if (uploadBlocked) return;
    if (!signedIn) return;
    const now = Date.now();
    if (kind === true) owedSend = true;        // an important change must reach the cloud (F1 watcher); a routine write or a run inside the run gap rides the next upload by design
    if (now < retryAt) { watchUnsent(); return; }
    // A finished Mega settlement is the one run upload that cannot wait for the gap: its claim is open until the server
    // answers, and keeping it open used to cost ordinary runs their place on the board.
    if (kind === 'run') {
      const settled = G.MegaMode?.urgent?.() === true;
      if (settled || now - lastRunPush >= RUN_GAP) { lastRunPush = now; schedule(settled ? 0 : 1200); }
    }
    else if (kind === true) schedule(Math.max(1200, EVENT_GAP - (now - lastPush)));
    watchUnsent();
  }
  const dirty = () => { const info = syncInfo(); return !!(G.DB.save && (G.DB.save.updated > (info.updated || 0) || (info.hash && saveHash(G.DB.save) !== info.hash))); };

  /* F1 invariant (Review A/B on a6ba5a52): while this tab holds progress that differs from both its last synced copy and the cloud copy it read (unsent), the player is never left at 'ok' without
     an upload in flight or queued, or the choice dialog open. It is checked where the status is set (setStatus), after every durable write (onCommit, another tab's write) and when a confirmed
     choice is dropped because the save moved. When nothing is under way, a continuation with a bounded backoff settles the tabs (as many times as another tab writes), reads the cloud again and
     reconciles: an upload, an adoption of a newer cloud copy (this one kept as a backup) or the choice dialog. An invalidated read or an unsettled tab comparison only re-arms it; no snapshot,
     session or account guard is bypassed, nothing is merged and nothing is sent that the ordinary push would not send. It stops as soon as the progress is sent, adopted or offered, and it
     stands down while the status already tells the truth (offline, conflict after the bounded 409 retries, quota...): those keep their own retry paths (retryAt, focus, the next commit). */
  const UNSENT_WAIT = [1000, 5000, 30000, RETRY], UNSENT_STATUS = ['ok', 'pending', 'syncing'];
  // owedSend: a change this tab must upload was made (an important event, a settled run, a run past the run gap: whatever queues an upload); it stays owed until the progress is sent or
  // resolved, even when that upload stopped without sending it (another tab's copy, a held choice). Routine writes and runs inside the run gap never set it: they ride the next upload.
  let unsentT = null, unsentTry = 0, unsentRunning = false, owedChoice = false, owedSend = false;
  function unsent() {
    const s = G.DB?.save;
    if (!signedIn || uploadBlocked || linkedElsewhere || !s || !hasProgress(s)) return (owedChoice = owedSend = false);
    if (G.DB.foreign || G.DB.heldTab) return true;                            // another tab's copy waits to be settled first (a tab check skipped while a dialog was open)
    const info = syncInfo();
    if (info.hash ? saveHash(s) === info.hash : !dirty()) return (owedChoice = owedSend = false);          // nothing beyond the synced copy
    if (cloud && cloud.save && sameProgress(s, cloud.save)) return (owedChoice = owedSend = false);          // already the cloud's progress
    // Progress that the ordinary schedule defers on purpose (the run gap, a routine write: it rides the next upload or the pagehide flush) on the same base meets no conflict and is not owed
    // here, so the upload gaps stay as they are. It is owed after a change that must be sent (owedSend, until sent or resolved), when the cloud moved past this device's base, another tab
    // holds the shared storage, or a confirmed choice was dropped.
    return owedSend || owedChoice || !!G.DB.foreign || !!G.DB.heldTab || !cloud || cloud.rev > (info.rev || 0);
  }
  const busy = () => !!(pushing || choosing || recovering409 || restoring || c8Busy || pendingCopies() || pendingRestore());
  const underWay = () => !!pushT || busy();
  const unsentIdle = () => unsent() && !underWay();
  function watchUnsent(now = false) {
    if (!unsent()) { unsentTry = 0; return; }
    if (!UNSENT_STATUS.includes(status)) return;                              // an honest failure status keeps its own retry path (retryAt, focus, the next commit)
    if (unsentT && !now) return;
    clearTimeout(unsentT);
    unsentT = setTimeout(() => resumeUnsent(now), now ? 0 : UNSENT_WAIT[Math.min(unsentTry, UNSENT_WAIT.length - 1)]);
  }
  /* kicked: a dropped choice or a settled tab comparison continues at once, without waiting for an upload queued on the ordinary gap (that upload would only meet the same conflict);
     an ordinary check leaves a queued upload to do its work, so the upload gaps stay as they are. */
  async function resumeUnsent(kicked = false) {
    unsentT = null;
    if (unsentRunning) return;                                                 // the running pass re-checks when it ends
    // A run postpones it: nothing is swapped during a run, and atMenu looks again in the menu (with pendingChoice). An open dialog is the player's: its answer looks again.
    if (!unsent() || !UNSENT_STATUS.includes(status) || inRunNow() || choosing) { unsentTry = 0; return; }
    if (lateHeld && !G.UI.onlyMenu()) { unsentTry = 0; watchUnsent(); return; }
    const held = lateHeld; lateHeld = false;
    unsentTry++;
    let again = false;
    {
      unsentRunning = true;
      try {
        // Settling the tabs never waits behind a queued upload: that upload would only find the other tab's copy and stop (push -> tabCheck).
        if ((G.DB.foreign || G.DB.heldTab) && !choosing && !restoring && !c8Busy) {
          const asked = tabAsks;
          await tabCheck();
          again = tabAsks !== asked;                                          // the player answered a comparison that another write made stale: offer the tabs again now
        }
        if (unsent() && !(kicked ? busy() : underWay()) && !G.DB.foreign && !G.DB.heldTab && !inRunNow()) {
          const fresh = await pull();
          if (fresh && !choosing) { await reconcile(false); if (!held || G.UI.onlyMenu()) refreshMenu(); }
        }
      } finally { unsentRunning = false; }
    }
    watchUnsent(again);
  }

  /* Decide between this browser's save and the cloud copy. Returns true when the browser holds a save afterwards.
     atBoot: true at the page start; 'late' for the same comparison made later in the menu (connectLate), where a run may begin meanwhile. */
  async function reconcile(atBoot) { const done = await reconcileCopies(atBoot); applyGrants(); return done; }
  async function reconcileCopies(atBoot) {
    if (pendingRestore()) return resumeRestore();
    if (pendingCopies()) {
      if (finishCopies() || finishFreshCopies(cloud)) return true;
      const receipt = pendingCopies();
      if (!cloud || !G.DB.validSnapshot(cloud.guard) || cloud.save?.created !== receipt.created || cloud.rev < receipt.rev) return false;
      return choose(G.DB.save, cloud);
    }
    if (uploadBlocked) return !!G.DB.save;
    if (!signedIn || !cloud) return !!G.DB.save;
    if (choosing) return true;                           // One choice at a time.
    if (G.DB.foreign) { await tabCheck(); if (G.DB.foreign || choosing) return true; }
    if (uploadBlocked) return !!G.DB.save;
    if (!G.DB.validSnapshot(cloud.guard)) return false;
    const local = G.DB.save, mine = hasProgress(local);
    let info = syncInfo();
    const cloudHash = cloud.save ? saveHash(cloud.save) : 0;
    // T117: the server may have stored this device's upload on a later revision (a rebase over grant writes); the content proof
    // (proofHash, without server-owned fields; saveHash for proofs written by an older build) identifies it either way.
    const cloudProof = cloud.save ? proofHash(cloud.save) : 0;
    // Review A #1749 P1-3: the server names the last upload it took (upload: id, revision; kept beside the save). A grant producer may have
    // changed the save on later revisions before this page read it; the sync mark then moves to the revision this device's own
    // upload became (never past it, so a later grant is not taken as held by this copy), and the ordinary steps below adopt the
    // newer cloud or, with a newer local change, send it on that revision (the server rebases it over grant writes).
    const own = cloud.save && cloud.upload, ownSent = own && info.pending && Array.isArray(info.pending.sent) ? info.pending.sent.find(e => e[2] && e[2] === own.id) : null;
    let ownLanded = false;
    if (ownSent && Number.isSafeInteger(own.rev) && own.rev > (info.rev || 0) && own.rev < cloud.rev) {
      // own: this mark is the device's own upload with the cloud already past it; kept until the next mark is written (#1755 P1-2).
      info = { rev: own.rev, updated: ownSent[0], own: true, ...(seenGen !== undefined ? { gen: seenGen } : {}) }; write(K_SYNC, info); ownLanded = true;
    }
    const ownHere = !!ownSent && own.rev === cloud.rev;
    if (info.pending && cloud.save && cloud.rev >= info.pending.rev && Array.isArray(info.pending.sent) && (ownHere || info.pending.sent.some(([at, h]) => at === cloud.save.updated && (h === cloudHash || h === cloudProof)))) {
      const readBase = info.readBase || { rev: info.rev || 0, updated: info.updated || 0, hash: info.hash, gen: info.gen };
      info = { rev: cloud.rev, updated: cloud.save.updated, gen: cloud.gen }; write(K_SYNC, info);     // Our own unanswered upload.
      // F1: the server stores an accepted Mega record without its marker (server/pt-cloud.js:389), and a lost answer leaves the finished marker here, so the recovered copy differs from this
      // save by that marker alone. Revision, stamp and content do not identify WHICH device's upload landed (another device may have stored the same result: Review A on 8a44251c), and the
      // server echoes no upload id. So the claim is NOT acknowledged here: the sync mark moves to the server revision without a dialog, the marker and its pre-run copy stay, and the save
      // (with its marker) is sent again; only this device's own accepted upload acknowledges it, through the ordinary 200 path. The content is equal, so nothing on the server is lost.
      const marker = local && local.megaModePending;
      if (marker && marker.phase === 'finished' && local.updated === cloud.save.updated) {
        const { megaModePending, ...rest } = local;
        if (sameProgress(rest, cloud.save) || sameProgress(withoutServerOwned(rest), withoutServerOwned(cloud.save))) {
          // readBase: this revision was read, not proven by this device's accepted upload; a rollback of the claim returns to the base it descends from (403 path in push).
          write(K_SYNC, { rev: cloud.rev, updated: cloud.save.updated, hash: saveHash(cloud.save), readBase }); rev = cloud.rev; seeLink(); schedule(1200);
          return true;
        }
      }
    }
    // Never swap saves during a run; the menu picks this up again (atMenu). Steps that keep this browser's save may run.
    const inRun = atBoot !== true && G.Game && G.Game.state !== 'ui' && G.Game.state !== 'over';
    if (!cloud.save) {                                   // Empty account: it takes this browser's progress.
      if (mine) { write(K_SYNC, { rev: 0, updated: 0 }); await push(); }
      return !!local;
    }
    // Review A on 084ec62a P2-1: a cloud save of another generation (deleted and uploaded again elsewhere) has moved even when its
    // revision number equals this copy's mark: this copy does not descend from it, so it is never pushed over it without a choice.
    const cloudMoved = cloud.rev !== info.rev || (cloud.gen || 0) !== (info.gen || 0), localMoved = !!local && local.updated > (info.updated || 0) && !(info.hash && info.hash === saveHash(local));
    // 1.15.1: the account was linked on another device since this one last synced (or the server refused this save as
    // the archived line). The linked progress is taken without a choice, so the archived line can never come back.
    const newLink = cloud.linkedAt > (read(K_LINK_AT) || 0);
    if (archived || (newLink && mine && (info.rev || info.updated))) {
      const sameLine = !archived && local.created && local.created === cloud.save.created;
      if (sameLine && cloud.save.updated === info.updated) {
        // This device holds the kept line and the cloud has not changed since its last upload: only the revision moved.
        seeLink(); write(K_SYNC, { rev: cloud.rev, updated: info.updated, hash: info.hash }); rev = cloud.rev;
        if (localMoved) await push();
        return true;
      }
      if (!sameLine) {
        if (inRun) { pendingChoice = true; return true; }
        // Acknowledge the linked line only after durable adoption.
        if (!keep('link', local)) return false;
        if (!G.DB.replaceLocal(cloud.save, cloud.guard)) return false;
        archived = false; seeLink();
        write(K_SYNC, { rev: cloud.rev, updated: G.DB.save.updated, hash: saveHash(G.DB.save) }); rev = cloud.rev;
        setTimeout(() => G.UI.toast(G.L('link.adopted'), 6000), atBoot ? 600 : 0);
        return true;
      }
    }
    if (newLink) seeLink();
    // 1.15.1: after a link this browser holds the linked save. A local copy of another origin (written by a tab that
    // still had the old account open) is never uploaded on its own: the player chooses.
    const linked = read(K_LINKED), foreign = mine && linked && linked.created && local.created && local.created !== linked.created && cloud.save.created === linked.created;
    if (foreign && !inRun) { await choose(local, cloud); return true; }
    if (foreign) { pendingChoice = true; return true; }
    // T117: fields the server owns (it keeps its stored c8Economy / unlockedMega) never make two copies different progress.
    if (mine && (sameProgress(local, cloud.save) || sameProgress(withoutServerOwned(local), withoutServerOwned(cloud.save)))) {
      // An upload this device sent and never saw answered (the pagehide flush of the page it replaced) may still land after this read: keep its record, or the 409 that follows cannot recognise that save as this
      // device's own and ends in the 'Two saves found' choice with the user's change unsent.
      write(K_SYNC, { rev: cloud.rev, updated: local.updated, hash: saveHash(local), ...(info.pending && info.pending.rev > cloud.rev ? { pending: info.pending } : {}) });
      rev = cloud.rev; seeLink(); return true;
    }
    // A device that already chose itself over this copy (and met 409 on an older build) settles here without a dialog.
    if (mine && !cloudMoved && localMoved) { await pushOver(cloud.save); return true; }
    if (inRun) { pendingChoice = true; return true; }
    if (!mine) return adopt(cloud) !== false;
    if (cloudMoved && !localMoved && info.rev) {
      // 1.3.1 (Q38): at start too the player is told. The copy this device held is named only when Settings will offer
      // it (A3 SG-1): a copy behind the cloud is kept but not restorable (D-364), so the plain toast stays then.
      const adopted = adopt(cloud);
      if (adopted === false) return false;
      const kept = adopted && backups().some(x => x.name === 'device' || x.name === 'device.last');
      if (!atBoot) G.UI.toast(G.L('cloud.updatedElsewhere'), 4000);
      else setTimeout(() => G.UI.toast(G.L(kept ? 'cloud.adoptedKept' : 'cloud.updatedElsewhere'), kept ? 6000 : 4000), 600);
      return true;
    }
    // T117: at start, the cloud moved on since this copy last synced. If only grant writes moved it (a Daily delivery, a Mega
    // unlock), the server takes this upload on the newer revision and returns the grants; tried once per pair of revisions, never
    // over an upload in flight or inside a 409 recovery. Any refusal ends in the choice below as before.
    // #1755 P1-2: the same once the mark stands on this device's own landed upload (ownLanded now, or `own` kept on the mark by an
    // earlier pass: a 409 during a run moves the mark and postpones the rest to the menu, where the proof is no longer at hand).
    const mergeKey = (info.rev || 0) + ':' + cloud.rev;
    if ((atBoot || ownLanded || info.own === true) && !pushing && (!recovering409 || ownLanded) && info.rev && cloud.rev > info.rev && cloud.rev - info.rev <= 16 && local.created === cloud.save.created && mergeTried !== mergeKey) {
      mergeTried = mergeKey;
      if (await push({ mergeProbe: true })) return true;
      if (choosing || pendingChoice || uploadBlocked || !signedIn) return true;
      if (atBoot === 'late' && liveRun()) { pendingChoice = true; return true; }
      if (atBoot === 'late' && !G.UI.onlyMenu()) { lateHeld = true; return true; }     // asked once the panel is closed (resumeUnsent)
    }
    // Both sides hold different progress: the player chooses.
    await choose(local, cloud);
    return true;
  }

  const seeLink = () => { if (cloud && cloud.linkedAt) write(K_LINK_AT, cloud.linkedAt); };
  // Returns true when this browser's progress was kept (pt.backup.device or device.last).
  function adopt(c) {
    if (uploadBlocked) return false;
    const has = !!(G.DB.save && hasProgress(G.DB.save));
    const kept = has && keep('device', G.DB.save);
    if (has && !kept) { setStatus('pending'); return false; }
    if (!G.DB.replaceLocal(c.save, c.guard)) return false;
    if (!write(K_SYNC, { rev: c.rev, updated: G.DB.save.updated, hash: saveHash(G.DB.save) })) return false;
    rev = c.rev; copiesReceipt = null; setStatus('ok');
    return kept;
  }

  /* 1.3.1 (Q38): a choice that keeps far less progress than it replaces is pointed out before the player confirms. */
  function muchLess(kept, lost) {
    const x = summary(kept), y = summary(lost);
    return !!(x && y) && ((y.owned >= 10 && x.owned * 2 <= y.owned) || (y.runs >= 10 && x.runs * 2 <= y.runs));
  }
  function lessNote(kept, lost) {
    if (!muchLess(kept, lost)) return '';
    const x = summary(kept), y = summary(lost);
    return `<p class="sub cloud-warn">${G.L('cloud.warnSmaller', x.owned, x.runs, y.owned, y.runs)}</p>`;
  }

  function card(title, s) {
    const x = summary(s);
    return `<div class="cloud-card"><h3>${title}</h3><p>${G.L('cloud.partner', x.partner)}</p><p>${G.L('cloud.runs', x.runs, G.U.mmss(x.best))}</p>` +
      `<p>${G.L('cloud.owned', x.owned, x.coins)}</p><small>${x.updated ? new Date(x.updated).toLocaleString(G.I18n.locale()) : ''}</small></div>`;
  }
  function modal(html) {
    const el = document.createElement('section');
    el.className = 'scr dim cloud-modal'; el.style.zIndex = 80; el.innerHTML = `<div class="box center" style="width:min(560px,100%)">${html}</div>`;
    document.body.appendChild(el); return el;
  }
  /* "Keep cloud progress" or "Use this device's progress"; the loser is replaced only after a confirmation. */
  function choose(local, c, restoreResolution = null) {
    if (uploadBlocked) return Promise.resolve(false);
    const choiceGuard = G.DB.snapshotGuard(), shown = local ? JSON.parse(JSON.stringify(local)) : null;
    choosing = true;
    return new Promise(answered => {
      const done = v => { answered(v); watchUnsent(); };      // F1: the watcher stands down while the player decides and looks again once the dialog is answered
      const ask = () => {
        const el = modal(`<h2>${G.L('cloud.choiceTitle')}</h2><p class="sub">${G.L('cloud.choiceText')}</p>` +
          `<div class="cloud-cards">${card(G.L('cloud.cloudCopy'), c.save)}${card(G.L('cloud.deviceCopy'), local)}</div>` +
          `<div class="row" style="justify-content:center"><button class="btn gold" data-c="cloud">${G.L('cloud.keepCloud')}</button><button class="btn" data-c="device">${G.L('cloud.recoverDeviceName')}</button></div>`);
        el.querySelectorAll('[data-c]').forEach(b => { b.onclick = () => { el.remove(); confirmPick(b.dataset.c); }; });
      };
      const confirmPick = which => {
        if (uploadBlocked) { choosing = false; done(false); return; }
        const el = modal(`<h2>${G.L('cloud.confirmTitle')}</h2><p class="sub">${G.L(which === 'cloud' ? 'cloud.confirmCloud' : 'cloud.confirmDeviceName')}</p>` +
          (which === 'cloud' ? lessNote(c.save, local) : lessNote(local, c.save)) +
          `<div class="row" style="justify-content:center"><button class="btn gold" data-a="yes">${G.L('cloud.replace')}</button><button class="btn" data-a="no">${G.L('cloud.back')}</button></div>`);
        el.querySelector('[data-a=no]').onclick = () => { el.remove(); ask(); };
        el.querySelector('[data-a=yes]').onclick = async () => {
          el.remove(); choosing = false;
          if (uploadBlocked) { done(false); return; }
          // F1: a writer that committed while the dialog was open (eggs, a menu tick) only moved the stamp: the player compared the same progress, so the choice stands on the save as it is now. Real
          // progress since then, or another account: nothing is replaced, the player is told, and the cloud is read again so the choice is offered with the current copies.
          let moved = !G.DB.validSnapshot(choiceGuard);
          if (moved && restoreResolution) { done(false); return; }     // A restore keeps its own contract (unchanged).
          // Stamp-only means BOTH copies of this browser still hold what the player compared: this tab's memory and the durable stored save. Another tab may have stored new progress (G.DB.foreign,
          // possibly before its storage event arrives); that progress is never replaced here: the re-read below settles the tabs first (reconcile -> tabCheck) and the choice is offered again.
          const durable = () => { const stored = G.DB.storedCopy; if (!stored || typeof stored !== 'object') return null; const { base, ...copy } = stored; return copy; };
          if (moved && G.DB.sameSession(choiceGuard) && G.DB.save && !G.DB.foreign && sameProgress(shown, G.DB.save) && sameProgress(shown, durable())) moved = false;
          if (moved) {
            done(false);
            // The unresolved cloud choice continues through the unsent-progress watcher (watchUnsent): it settles the tabs first (however many times another tab writes meanwhile), reads the cloud
            // again and offers the choice with fresh copies, and it keeps going after an invalidated read (Review A/B on a6ba5a52). Nothing is owed when this tab's progress is already the cloud's.
            if (G.DB.sameSession(choiceGuard)) { G.UI.toast(errorText('retry'), 6000); owedChoice = true; watchUnsent(true); }
            return;
          }
          if (restoreResolution) { done(await restoreResolution(which, c, choiceGuard)); return; }
          // The cloud copy is applied over the save as it is now (the guard taken when the cloud was read may predate a stamp-only commit); its content is the copy the player chose.
          if (which === 'cloud') { if (adopt({ ...c, guard: G.DB.localGuard() }) === false) { choosing = false; G.UI.toast(errorText('retry'), 6000); done(false); return; } G.UI.toast(G.L('cloud.usingCloud'), 3500); }   // not applied (the device copy could not be kept, or the snapshot moved): say so, nothing was replaced
          else {
            const recovered = await recoverDeviceName(c);
            G.UI.toast(G.L(recovered ? 'cloud.recoveredDeviceName' : 'cloud.restoreMoved'), recovered ? 3500 : 5000);
          }
          done(which);
        };
      };
      ask();
    });
  }

  /* 1.15a: another tab of this browser wrote the save (js/core/db.js). Same order as a cloud conflict: nothing is
     replaced during a run; in the menu a tab with no changes of its own reloads the other tab's copy, and a tab that
     changed its save meanwhile (a run, as a rule) lets the player choose. Returns once settled or postponed. */
  let tabPending = false, tabAsks = 0;      // tabAsks: tab comparisons shown (the unsent-progress watcher offers the tabs again after a stale answer)
  const inRunNow = () => !!(G.Game && G.Game.state && G.Game.state !== 'ui');
  // New interface text falls back to the closest existing key until the catalogs carry it (docs/save-safety/strings.json).
  const say = (k, alt, ...a) => { try { return G.L(k, ...a); } catch (e) { return G.L(alt, ...a); } };
  const tabCheck = () => carry(tabSettle), heldCheck = () => carry(heldSettle);
  /* F1: settling the tabs may put another tab's copy (or a held copy) here; that copy carries the change its tab had not sent yet, which this tab now owes as well (unsent() clears it
     when nothing differs). The unsent-progress watcher looks again once the tabs are settled. reloadStored replaces the content in place, so the content is compared, not the object. */
  async function carry(settle) {
    const before = G.DB.save && saveHash(G.DB.save);
    try { return await settle(); }
    finally { if ((G.DB.save && saveHash(G.DB.save)) !== before) owedSend = true; watchUnsent(true); }
  }
  async function tabSettle() {
    if (uploadBlocked) return;
    if (choosing) return;
    if (!G.DB.foreign) {
      // D-216: a copy another tab's write replaced is held in a slot (db.js keepReplaced); offer it like a copy held at close.
      if (!G.DB.heldTab) return;
      if (inRunNow()) { tabPending = true; return; }
      tabPending = false;
      await heldCheck();
      refreshMenu();
      return;
    }
    if (inRunNow()) { tabPending = true; return; }
    tabPending = false;
    // D-216: this tab's last commit was replaced without being seen: the player chooses, the copy is not dropped silently.
    if (!G.DB.tabChanged && !G.DB.overwritten) {
      G.DB.reloadStored();
      refreshMenu();
      G.UI.toast(say('cloud.tabUpdated', 'cloud.updatedElsewhere'), 3500);
      return;
    }
    await chooseTab();
    refreshMenu();
  }
  function chooseTab() {
    const mine = JSON.parse(JSON.stringify(G.DB.save)), t0 = Date.now();
    return tabDialog(G.DB.storedCopy, G.DB.save, which => {
      // The other tab already answered for this copy: nothing is applied twice.
      if (G.DB.slotState(mine, t0) === 'settled') { G.UI.toast(say('cloud.tabUpdated', 'cloud.updatedElsewhere'), 3500); return; }
      // The copy that loses is kept in this browser, as with a cloud choice.
      if (which === 'other') G.DB.reloadStored(true);
      else { keep('othertab', G.DB.storedCopy); G.DB.keepThisTab(); if (signedIn) push(); }
    });
  }
  /* A tab was closed or reloaded before its player answered: its held copy is offered again against the loaded save.
     Until the answer the held copy stays as it is; afterwards it is kept, marked settled. */
  async function heldSettle() {
    if (uploadBlocked) return;
    let b;
    while (!uploadBlocked && !choosing && (b = G.DB.heldTab)) {
      const held = b;
      await tabDialog(G.DB.save, held.save, which => {
        if (G.DB.slotState(held.save) !== 'open') { G.UI.toast(say('cloud.tabUpdated', 'cloud.updatedElsewhere'), 3500); return; }
        if (which === 'other') { G.DB.settleHeld(false); return; }
        keep('othertab', G.DB.save);
        G.DB.settleHeld(true);
        if (signedIn) push();
      });
    }
  }
  function tabDialog(other, mine, apply) {
    const tabChoiceGuard = G.DB.snapshotGuard();
    if (uploadBlocked) return Promise.resolve(false);
    choosing = true; tabAsks++;
    return new Promise(answered => {
      const done = v => { answered(v); watchUnsent(); };      // F1: as in choose()
      const ask = () => {
        const el = modal(`<h2>${G.L('cloud.choiceTitle')}</h2><p class="sub">${say(inRunNow() ? 'cloud.tabText' : 'w3.polish.tabMenu', 'cloud.choiceText')}</p>` +
          `<div class="cloud-cards">${card(say('cloud.tabOther', 'cloud.cloudCopy'), other)}${card(say('cloud.tabThis', 'cloud.deviceCopy'), mine)}</div>` +
          `<div class="row" style="justify-content:center"><button class="btn gold" data-c="other">${say('cloud.keepOther', 'cloud.keepCloud')}</button><button class="btn" data-c="this">${say('cloud.useThis', 'cloud.useDevice')}</button></div>`);
        el.classList.add('tab-choice');
        el.querySelectorAll('[data-c]').forEach(b => { b.onclick = () => { el.remove(); confirmPick(b.dataset.c); }; });
      };
      const confirmPick = which => {
        if (uploadBlocked) { choosing = false; done(false); return; }
        const el = modal(`<h2>${G.L('cloud.confirmTitle')}</h2><p class="sub">${which === 'other' ? say('cloud.confirmOther', 'cloud.confirmCloud') : say('cloud.confirmThis', 'cloud.confirmDevice')}</p>` +
          (which === 'other' ? lessNote(other, mine) : lessNote(mine, other)) +
          `<div class="row" style="justify-content:center"><button class="btn gold" data-a="yes">${G.L('cloud.replace')}</button><button class="btn" data-a="no">${G.L('cloud.back')}</button></div>`);
        el.classList.add('tab-choice');
        el.querySelector('[data-a=no]').onclick = () => { el.remove(); ask(); };
        el.querySelector('[data-a=yes]').onclick = () => {
          el.remove(); choosing = false;
          if (uploadBlocked) { done(false); return; }
          if (!G.DB.validSnapshot(tabChoiceGuard)) { done(false); return; }
          apply(which);
          done(which);
        };
      };
      ask();
    });
  }
  if (G.DB && G.DB.onForeign) G.DB.onForeign(() => { tabCheck(); });

  /* After the local save is ready: report a failed sign-in, then reconcile with the cloud copy. */
  async function afterReady(restored, how = true, soloAnswers = null) {
    lateBooted = true;
    if (late && late.at === null && !late.running) planLate(LATE_WAIT[0]);
    if (uploadBlocked) return restored;
    const result = read(K_RESULT);
    if (result) {
      try { localStorage.removeItem(K_RESULT); } catch (e) { /* Ignored. */ }
      if (result.status === 'error' && Date.now() - (result.at || 0) < 10 * 60 * 1000) setTimeout(() => G.UI.toast(errorText(result.reason), 6000), 600);
      else if (result.status !== 'error' && signedIn) setTimeout(() => G.UI.toast(G.L('cloud.signedIn'), 3500), 600);
    }
    // 1.15.1: a link between the Telegram and the browser account (js/core/account-link.js) settles the save itself.
    if (available && G.AccountLink && G.AccountLink.pending() && await G.AccountLink.resume().catch(() => false)) return !!G.DB.save || restored;
    if (G.DB.save) await heldCheck();
    if (uploadBlocked) return restored;
    if (!available || !signedIn) return restored;
    if (soloRunSaveEnabled && await G.SoloRun?.boot(soloAnswers)) return true;
    return reconcile(how);
  }
  /* 1.15.1: after a link the server holds the chosen progress. Take it as it is (this browser's copy stays as a local
     backup); with no cloud copy at all (both accounts were empty) this browser's progress becomes the account's. */
  async function afterLink() {
    if (uploadBlocked) return false;
    const c = await pull();
    if (!c || !G.DB.validSnapshot(c.guard)) return false;
    if (c.save) {
      if (G.DB.save && hasProgress(G.DB.save) && !keep('link', G.DB.save)) return false;
      if (!G.DB.replaceLocal(c.save, c.guard)) return false;
      write(K_SYNC, { rev: c.rev, updated: G.DB.save.updated, hash: saveHash(G.DB.save) }); rev = c.rev;
    } else if (hasProgress(G.DB.save)) { write(K_SYNC, { rev: 0, updated: 0 }); await push({ force: true }); }
    seeLink();
    // Other tabs of this browser hear about it (storage event) and stop uploading their copy of the old account.
    write(K_LINKED, { at: Date.now(), created: (G.DB.save && G.DB.save.created) || 0 });
    refreshMenu();
    return true;
  }
  /* 1.15.1 (P2-3): a reward route (mail, promo, trade, Daily) refused this save's line as the one a link archived.
     Same as an archived upload: the linked copy is taken without a choice, this one goes to the backup, and nothing
     is applied locally. Returns true when the linked copy is now on this device. */
  async function onArchived() {
    if (uploadBlocked) return false;
    if (!signedIn) return false;
    archived = true;
    const c = await pull();
    if (c) { await reconcile(false); refreshMenu(); }
    return !archived;
  }
  /* Read the cloud before mail, trades or a promo code when the last read is older than PULL_GAP, so a link made on
     another device is settled before a reward is claimed here. */
  async function freshen() {
    if (uploadBlocked) return;
    if (!signedIn || Date.now() - lastPull < PULL_GAP) return;
    const c = await pull();
    if (c && (c.rev !== syncInfo().rev || c.linkedAt > (read(K_LINK_AT) || 0))) { await reconcile(false); refreshMenu(); }
  }
  // Upload pending progress now (before a link compares the two accounts).
  const flush = async () => {
    if (pendingCopies()) {
      if (finishCopies()) return true;
      const fresh = await pull();
      return fresh ? finishFreshCopies(fresh) : false;
    }
    if (!signedIn || !dirty()) return true;
    const local = G.DB.save, at = local.updated, created = local.created, earlier = acceptedUpload;
    if (await push()) return true;
    // T125: a refused upload (409) whose recovery re-sent the save is a sent save: the server stored a copy of this save line, from this
    // page and storage session, stamped at or after the call. push answers the same way for an upload stored while the save moved on.
    const done = acceptedUpload;
    return !!done && done !== earlier && signedIn && !uploadBlocked && !linkedElsewhere && G.DB.sameSession(done.guard) &&
      done.created === created && G.DB.save?.created === created && done.at >= at;
  };
  const ERRORS = ['state', 'denied', 'token', 'unavailable', 'retry', 'disabled', 'origin', 'server', 'clan-economy', 'clan-escrow'];
  function errorText(reason) { return G.L('cloud.err.' + (ERRORS.includes(reason) ? reason : 'server')); }

  /* Leave for Google; the local save is written first so nothing waits in memory. */
  function signIn() {
    if (!canSignIn()) return false;
    if (G.DB.save && G.DB.commit() !== true) { G.UI.toast(G.L('gift.unavailable')); return false; }
    location.href = '/api/auth/google/start';
    return true;
  }
  async function signOut() {
    if (dirty()) await push();
    const r = await api('/api/auth/logout', { method: 'POST' });
    signedIn = false; cloud = null; setStatus('guest', false, r.status === 200 && r.body?.ok === true);
  }
  async function deleteCloudSave() {
    const r = await api('/api/save', { method: 'DELETE' });
    if (r.status !== 200) return { ok: false, error: errorText(r.body?.error==='clan-escrow'?'clan-escrow':r.status === 401 ? 'state' : 'unavailable') };
    signedIn = false; cloud = null;
    try { localStorage.removeItem(K_SYNC); localStorage.removeItem(K_SYNC_115); } catch (e) { /* Ignored. */ }
    setStatus('guest', false, true);
    return { ok: true };
  }
  const canSignIn = () => googleAvailable && !signedIn && !blockedContext();

  /* 1.15.1: another tab of this browser linked the account. This tab's copy belongs to the account as it was, so it
     uploads nothing more and reloads at the menu (a run in progress ends first). */
  addEventListener('storage', e => {
    if (e && e.key !== K_LINKED) { otherTabWrote(e); return; }
    if (uploadBlocked || e.key !== K_LINKED || !e.newValue || !signedIn) return;
    linkedElsewhere = true; clearTimeout(pushT);
    setStatus(status); // A link notification is an identity boundary even when the save line is unchanged.
    // Writers on pagehide (eggs) would put this tab's old copy back into storage: take the linked one first.
    const linkedSave = read('ps.save.poketide-local');
    if (linkedSave && !G.DB.replaceLocal(linkedSave, G.DB.localGuard())) return false;
    if (!G.Game || G.Game.state === 'ui' || G.Game.state === 'over') location.reload();
  });
  /* F1: another tab wrote the save or the sync mark (db.js may have taken that tab's copy here without a question). This tab may now show progress that is not in the cloud while the other
     tab holds its upload or its choice: the status says 'pending' instead of 'ok', and turns back once the progress is sent. The tab that made the change keeps the upload and the dialog,
     so a choice is never asked in two tabs at once. */
  function otherTabWrote(e) {
    if (uploadBlocked || !signedIn || linkedElsewhere || !(e.key === K_SYNC || /^ps\.save\./.test(e.key || ''))) return;
    if (status !== 'ok' && status !== 'pending') return;
    const s = G.DB?.save, info = syncInfo();
    const unsynced = !!s && hasProgress(s) && (info.hash ? saveHash(s) !== info.hash : dirty()) && !(cloud && cloud.save && sameProgress(s, cloud.save));
    if (unsynced && status === 'ok') setStatus('pending', true);
    else if (!unsynced && status === 'pending' && !pendingChoice && !busy()) setStatus('ok', true);
  }
  // Tab close uploads pending progress; returning to the tab reads the cloud at most every 5 minutes.
  addEventListener('pagehide', () => { if (signedIn && dirty()) push({ keepalive: true }); });
  document.addEventListener('visibilitychange', async () => {
    if (!signedIn) return;
    if (document.hidden) { if (dirty()) push({ keepalive: true }); return; }
    if (Date.now() - lastPull < PULL_GAP) return;
    const c = await pull();
    if (c && (pendingCopies() || c.rev !== syncInfo().rev)) { await reconcile(false); refreshMenu(); }
  });
  /* The server recounts traded copies on every upload (1.3): out = given away in trades, tin = received in trades, got
     moved to match. This browser takes the same numbers; stored without a commit, since the cloud already has them. */
  function applyCopies(list) {
    if (uploadBlocked) return;
    const adoptionGuard = G.DB.localGuard();
    if (!G.DB.validSnapshot(adoptionGuard)) return false;
    const s = JSON.parse(JSON.stringify(G.DB.save));
    if (!s) return false;
    s.owned = s.owned || {}; s.shiny = s.shiny || {};
    for (const [dex, shiny, got, out, tin] of list) {
      const box = shiny ? s.shiny : s.owned;
      if (!box[dex]) box[dex] = { at: Date.now(), from: 'trade' };
      if (shiny && !s.owned[dex]) s.owned[dex] = { at: Date.now(), from: 'trade' };
      Object.assign(box[dex], { got, out, tin });
    }
    return !!G.DB.replaceLocal(s, adoptionGuard);
  }
  /* Read the cloud copy now and settle it with this browser (1.3: right after a trade the server changed). */
  async function refresh() {
    if (uploadBlocked) return false;
    if (!signedIn) return false;
    if (pendingRestore()) return resumeRestore();
    const c = await pull();
    if (c && (pendingCopies() || c.rev !== syncInfo().rev)) { await reconcile(false); refreshMenu(); }
    if (coopOwed?.length) queueCoopRewards();
    return !!c;
  }
  /* Q38 hotfix: "Restore a previous copy" in Settings. A choice, a link or another tab never drops the replaced save:
     it goes to pt.backup.<name> (or <name>.last, see keep) in this browser. These are offered newest first, except a
     copy equal to the current one. D-362: each kept copy can be restored once (pt.backup.used remembers it across
     reloads; a new copy in the same slot is a new copy), and only copies kept in the last 14 days are offered. */
  const BACKUPS = ['cloud', 'device', 'link', 'othertab', 'restore'].flatMap(n => [n, n + '.last']);
  const K_USED = K_BACKUP + 'used', MAX_AGE = 14 * 24 * 60 * 60 * 1000;
  // A copy is known by its content: the same progress kept again (or in another slot) counts as already used.
  const copyId = (name, b) => String(saveHash(b.save));
  const used = () => { const u = read(K_USED); return Array.isArray(u) ? u : []; };
  // A3 SR-3, D-364 (owner): only a copy with more progress than the current save can come back, compared as keep()
  // does (more species first, runs only on a tie). A copy from before a pull or a purchase is never ahead of the one
  // after it, so a restore cannot replay a pull or undo spending.
  const offered = (name, b) => !!(b && b.save && hasProgress(b.save) && b.at > 0 && Date.now() - b.at <= MAX_AGE && !used().includes(copyId(name, b)) &&
    (!G.DB.save || ahead(b.save, G.DB.save)));
  function backups() {
    const now = G.DB.save ? saveHash(G.DB.save) : 0;
    return BACKUPS.map(name => ({ name, b: read(K_BACKUP + name) }))
      .filter(x => offered(x.name, x.b) && saveHash(x.b.save) !== now)
      .map(x => ({ name: x.name, at: x.b.at, ...summary(x.b.save) }))
      .sort((a, b) => b.at - a.at);
  }
  /* Put a kept copy back. Signed in, it goes to the server first with the revision this browser last synced (the
     server writes only if the cloud still has that revision); the server copy changes only if it takes it. The
     progress it replaces is kept first as pt.backup.restore (restore.last when restoring from restore), so a restore
     can itself be undone; the source slot is never written. Failed canonical adoption retains current progress;
     uncertain server acceptance or failed local acknowledgement keeps a durable receipt for recovery. */
  async function restore(name) {
    const fail = error => ({ ok: false, error });
    if (restoring) return fail('cloud.restoreMoved');
    if (pendingRestore()) return await resumeRestore() ? { ok: true } : fail('cloud.restoreMoved');
    const b = BACKUPS.includes(name) ? read(K_BACKUP + name) : null;
    if (!offered(name, b) || !G.DB.save) return fail('cloud.restoreFailed');
    if (restoring || c8Busy || pendingCopies() || uploadBlocked || choosing || pendingChoice || G.DB.foreign || inRunNow()) return fail('cloud.restoreFailed');
    const startGuard = G.DB.localGuard();
    if (!startGuard) return fail('cloud.restoreMoved');
    restoring = true; clearTimeout(pushT); pushT = null;
    try { return await withRestoreWriter(() => restoreNow(name, b, fail, startGuard), () => fail('cloud.restoreMoved')); }
    finally {
      restoring = false;
      // Progress that was waiting for its upload (or came back after a refused restore) goes up as usual.
      if (signedIn && !uploadBlocked && dirty()) schedule(1200);
    }
  }
  // Serialize receipt ownership across current documents; old clients still meet canonical/revision guards.
  function withRestoreWriter(run, refused) {
    if (!navigator.locks?.request) return Promise.resolve().then(run);
    return navigator.locks.request('poketide:canonical-save-writer:v1', { ifAvailable: true }, lock => lock ? run() : refused());
  }
  async function restoreNow(name, b, fail, startGuard) {
    if (!startGuard || !offered(name, b)) return fail('cloud.restoreMoved');
    if (pushing) await pushing;
    if (!G.DB.validSnapshot(startGuard)) return fail('cloud.restoreMoved');
    const here = name === 'restore' ? 'restore.last' : 'restore';
    const prev = JSON.parse(JSON.stringify(G.DB.save)), slot = read(K_BACKUP + here);
    let c = null;
    if (signedIn) {
      c = await pull();
      if (!c) return fail('cloud.restoreFailed');
      if (!G.DB.validSnapshot(startGuard)) return fail('cloud.restoreMoved');
      // The cloud moved since this browser last synced: settle that first (it may ask the player), restore later. The
      // answer does not wait for the player's choice.
      if (c.save && c.rev !== syncInfo().rev) { reconcile(false).then(refreshMenu, () => {}); return fail('cloud.restoreMoved'); }
    }
    if (c?.save && b.recovery === 'name-only') {
      const ok = await recoverDeviceName(c, b.save, true);
      if (!ok) return fail('cloud.restoreMoved');
      write(K_USED, used().concat(copyId(name, b)).slice(-20));
      refreshMenu();
      return { ok: true };
    }
    if (!write(K_BACKUP + here, { at: Date.now(), save: prev })) return fail('cloud.restoreFailed');
    const next = G.DB.previewLocal(b.save, startGuard);
    if (!next) return fail('cloud.restoreMoved');
    next.updated = Date.now();
    if (c) liftRec(next, c.save);
    // PREPARED precedes adoption. No failed intent write can leave a selected backup eligible for ordinary upload.
    const sourceId = copyId(name, b);
    const preparedOperation = Object.freeze({ id: sourceId + ':' + Date.now() + ':' + Math.random().toString(36).slice(2), sourceId,
      created: next.created, rev: (c?.save ? c.rev : 0) + 1,
      sentAt: next.updated, sentHash: saveHash(next), sent: next, beforeHash: saveHash(prev),
      localOnly: !c, accepted: false, phase: 'PREPARED' });
    if (read(K_RESTORE_ACK) || !write(K_RESTORE_ACK, preparedOperation)) { setStatus('pending'); return fail('cloud.restoreFailed'); }
    restoreAck = preparedOperation;
    const applyGuard = G.DB.localGuard();
    if (!applyGuard || !G.DB.replaceLocal(next, applyGuard)) {
      if (slot) write(K_BACKUP + here, slot); else { try { localStorage.removeItem(K_BACKUP + here); } catch (e) { /* Ignored. */ } }
      return fail('cloud.restoreFailed');
    }
    // Offline adoption also needs a durable source receipt before success can be published.
    if (!c) {
      restoreAck = { ...preparedOperation, phase: 'LOCAL', accepted: true, copies: [] };
      if (!writeRestore(preparedOperation, K_RESTORE_ACK, restoreAck) || !finishRestoreAck(restoreAck)) { setStatus('pending'); return fail('cloud.restoreFailed'); }
      refreshMenu(); return { ok: true };
    }
    const s = G.DB.save, rollbackGuard = G.DB.localGuard();
    // DB migration adds its existing defaults during adoption. Pin the actual canonical request snapshot once.
    const operation = Object.freeze({ ...preparedOperation, sent: JSON.parse(JSON.stringify(s)), sentHash: saveHash(s), sentAt: s.updated });
    restoreAck = { ...operation, phase: 'INFLIGHT' };
    if (!writeRestore(preparedOperation, K_RESTORE_ACK, restoreAck)) { restoreAck = preparedOperation; setStatus('pending'); return fail('cloud.restoreFailed'); }
    const r = await api('/api/save', { method: 'PUT', body: JSON.stringify({ rev: c.save ? c.rev : 0, save: s, a2: 2 }) });
    // Another loaded session may have explicitly resolved this durable operation while the request was pending.
    if (read(K_RESTORE_ACK)?.id !== operation.id) { setStatus('pending'); return fail('cloud.restoreMoved'); }
    rememberCoopOwed(r.body);
    if (coopOwed?.length) queueCoopRewards();
    if (r.status !== 200 && read(K_RESTORE_ACK)?.accepted) {
      // A different document already confirmed this operation from a fresh server read; uncertainty cannot undo it.
      restoreAck = read(K_RESTORE_ACK); setStatus('pending'); return fail('cloud.restoreMoved');
    }
    if (r.status === 200) {
      const pending = read(K_RESTORE_ACK);
      if (!pending || pending.id !== operation.id) { setStatus('pending'); return fail('cloud.restoreMoved'); }
      restoreAck = { ...operation, phase: 'ACCEPTED', accepted: true, rev: r.body.rev, copies: r.body.copies || [] };
      writeRestore(operation, K_RESTORE_ACK, restoreAck); // The pre-request intent remains recoverable if this write fails.
    } else if (r.status !== 0 && r.status < 500) {
      restoreAck = { ...operation, phase: 'REFUSED' };
      writeRestore(operation, K_RESTORE_ACK, restoreAck);
    } else {
      // An uncertain response may hide a committed write. Keep its intent until a fresh read resolves it.
      restoreAck = { ...operation, phase: 'UNKNOWN' };
      writeRestore(operation, K_RESTORE_ACK, restoreAck);
    }
    // This response belongs to the exact durable and in-memory copy sent, not a later adopted line or commit.
    if (!ownsRestore(operation) || !rollbackGuard || !G.DB.validSnapshot(rollbackGuard)) {
      setStatus('pending');
      return fail('cloud.restoreMoved');
    }
    if (r.status !== 200) {
      if (r.status === 0 || r.status >= 500) { setStatus('pending'); return fail('cloud.restoreMoved'); }
      // Retain the replaced progress for recovery even when a response refuses the restore.
      if (!G.DB.replaceLocal(prev, rollbackGuard)) { setStatus('pending'); return fail('cloud.restoreMoved'); }
      if (!writeRestore(operation, K_RESTORE_ACK, null)) { setStatus('pending'); return fail('cloud.restoreFailed'); }
      restoreAck = null;
      if (r.status === 409 && r.body && r.body.campaignReceipt === true) {
        const recoveryGuard = G.DB.localGuard();
        const fixed = G.CampaignGifts && G.CampaignGifts.recover ? await G.CampaignGifts.recover().catch(() => false) : false;
        if (!G.DB.sameSession(recoveryGuard)) return fail('cloud.restoreMoved');
        setStatus(fixed ? 'pending' : 'offline');
        return fail('cloud.restoreMoved');
      }
      if (r.status === 409 && r.body && r.body.reason === 'pc-update') { uploadBlocked = true; clearTimeout(pushT); pushT = null; setStatus('update-required'); }
      return fail(r.status === 409 && r.body?.reason === 'clan-economy' ? 'cloud.err.clan-economy' : r.status === 409 ? 'cloud.restoreMoved' : 'cloud.restoreFailed');
    }
    if (!finishRestoreAck(restoreAck)) return fail('cloud.restoreFailed');
    refreshMenu();
    return { ok: true };
  }

  function pendingRestore() {
    const durable = read(K_RESTORE_ACK);
    if (restoreAck && (durable?.id !== restoreAck.id || durable?.sentHash !== restoreAck.sentHash || durable?.created !== restoreAck.created ||
        (durable?.sourceId ?? durable?.id) !== (restoreAck.sourceId ?? restoreAck.id))) { restoreAck = null; restoreSuperseded = true; }
    if (restoreAck && durable?.accepted && !restoreAck.accepted) restoreAck = durable;
    return restoreAck || durable;
  }
  // Sequential ownership checks are not distributed CAS. Recheck before each durable mutation and after callbacks.
  function ownsRestore(receipt) {
    const durable = read(K_RESTORE_ACK);
    return !!(receipt && durable && typeof receipt.id === 'string' && receipt.id.length > 0 &&
      Number.isSafeInteger(receipt.created) && receipt.created >= 0 && Number.isInteger(receipt.sentHash) &&
      durable.id === receipt.id && durable.created === receipt.created &&
      (durable.sourceId ?? durable.id) === (receipt.sourceId ?? receipt.id) && durable.sentHash === receipt.sentHash);
  }
  function writeRestore(receipt, key, value) { return ownsRestore(receipt) && write(key, value); }
  // Ignore only server-confirmed trade counters when recognizing a sent save after a lost acknowledgement.
  function restoreShape(save) {
    const s = JSON.parse(JSON.stringify(save));
    for (const box of [s.owned, s.shiny]) for (const entry of Object.values(box || {})) {
      if (entry && typeof entry === 'object') { delete entry.got; delete entry.out; delete entry.tin; }
    }
    return saveHash(s);
  }
  function finishRestoreAck(receipt) {
    const fail = () => { setStatus('pending'); return false; };
    if (!ownsRestore(receipt) || !receipt?.accepted || !receipt.sent || !G.DB.save || G.DB.foreign || G.DB.heldTab || G.DB.save.created !== receipt.created) return fail();
    const { base, ...stored } = G.DB.storedCopy || {};
    if (saveHash(stored) !== saveHash(G.DB.save)) return fail();
    const before = counterSnapshot(receipt.sent, receipt.copies), after = counterAfter(before, receipt.copies);
    if (!before || !after || !countersUnchanged({ copies: receipt.copies, counterBefore: before, counterAfter: after }, receipt.copies)) return fail();
    if (!ownsRestore(receipt) || (receipt.copies.length && !applyCopies(receipt.copies))) return fail();
    if (!writeRestore(receipt, K_USED, [...new Set(used().concat(receipt.sourceId ?? receipt.id))].slice(-20))) return fail();
    if (!receipt.localOnly && !writeRestore(receipt, K_SYNC, { rev: receipt.rev, updated: receipt.sentAt, hash: receipt.sentHash })) return fail();
    if (!writeRestore(receipt, K_RESTORE_ACK, null)) return fail();
    restoreAck = null; if (!receipt.localOnly) rev = receipt.rev;
    setStatus(!signedIn ? 'local' : dirty() ? 'pending' : 'ok');
    return true;
  }
  function resumeRestore() {
    if (restoreSuperseded) { restoreSuperseded = false; setStatus('pending'); return Promise.resolve(false); }
    if (restoring) return Promise.resolve(false);
    if (restoreResuming) return restoreResuming;
    restoreResuming = withRestoreWriter(resumeRestoreNow, () => { setStatus('pending'); return false; }).finally(() => { restoreResuming = null; });
    return restoreResuming;
  }
  async function resumeRestoreNow() {
    const receipt = pendingRestore();
    if (restoreSuperseded) { restoreSuperseded = false; setStatus('pending'); return false; }
    if (!receipt || (!signedIn && !receipt.localOnly)) { setStatus('pending'); return false; }
    restoreAck = receipt;
    if (receipt.localOnly) {
      const persisted = G.DB.storedCopy;
      const { base, ...stored } = persisted || {};
      if (!persisted || G.DB.foreign || saveHash(stored) !== saveHash(G.DB.save)) { setStatus('pending'); return false; }
      if (!receipt.accepted && saveHash(G.DB.save) === receipt.beforeHash) {
        if (!writeRestore(receipt, K_RESTORE_ACK, null)) { setStatus('pending'); return false; }
        restoreAck = null; setStatus(signedIn ? 'pending' : 'local'); return false;
      }
      if (!receipt.accepted && saveHash(G.DB.save) !== receipt.sentHash) { setStatus('pending'); return false; }
      const accepted = { ...receipt, accepted: true, phase: 'LOCAL', copies: [] };
      if (!writeRestore(receipt, K_RESTORE_ACK, accepted)) { setStatus('pending'); return false; }
      restoreAck = accepted; return finishRestoreAck(accepted);
    }
    if (receipt.accepted && finishRestoreAck(receipt)) return true;
    const remote = await pull();
    if (!ownsRestore(receipt)) { setStatus('pending'); return false; }
    if (!remote?.save || !G.DB.validSnapshot(remote.guard) || G.DB.foreign || G.DB.heldTab) { setStatus('pending'); return false; }
    const { base, ...stored } = G.DB.storedCopy || {};
    if (saveHash(stored) !== saveHash(G.DB.save)) { setStatus('pending'); return false; }
    if (G.DB.save?.created !== receipt.created) { setStatus('pending'); return false; }
    if (receipt.accepted && remote.save.created === receipt.created && remote.rev >= receipt.rev) return resolveRestoreChoice(receipt, remote);
    if (['PREPARED', 'REFUSED'].includes(receipt.phase) && remote.save.created === receipt.created) return resolveRestoreChoice(receipt, remote);
    if (!remote?.save || !G.DB.validSnapshot(remote.guard) || remote.save.created !== receipt.created ||
        remote.rev !== receipt.rev || remote.save.updated !== receipt.sentAt || restoreShape(remote.save) !== restoreShape(receipt.sent)) {
      // An observed mismatch proves neither acceptance nor permanent rejection. Only an explicit progress choice
      // may discharge this local intent; do not acknowledge it as a successful restore or replay its PUT.
      if (remote.save.created === receipt.created) return resolveRestoreChoice(receipt, remote);
      setStatus('pending'); return false;
    }
    const copies = [];
    for (const [shiny, box] of [[false, remote.save.owned], [true, remote.save.shiny]]) for (const [dex, e] of Object.entries(box || {})) {
      copies.push([+dex, shiny, e.got ?? 1, e.out ?? 0, e.tin ?? 0]);
    }
    restoreAck = { ...receipt, accepted: true, copies };
    writeRestore(receipt, K_RESTORE_ACK, restoreAck);
    if (finishRestoreAck(restoreAck)) return true;
    return resolveRestoreChoice(restoreAck, remote);
  }
  function resolveRestoreChoice(receipt, remote) {
    if (choosing || inRunNow()) { pendingChoice = true; setStatus('pending'); return false; }
    return choose(G.DB.save, remote, async (which, fresh, guard) => {
      const fail = () => { setStatus('pending'); return false; };
      if (!ownsRestore(receipt) || !G.DB.validSnapshot(guard) || !G.DB.validSnapshot(fresh.guard)) return fail();
      // The selected source is already kept. Re-keeping only DB-added defaults would turn it into a false new copy id.
      if (!keep('cloud', fresh.save) || !ownsRestore(receipt) || (saveHash(G.DB.save) !== receipt.sentHash && !keep('device', G.DB.save))) return fail();
      // Returning to cloud before any PUT keeps the unused source eligible for a later restore.
      const keepUnsent = which === 'cloud' && receipt.phase === 'PREPARED' && !receipt.accepted;
      if (!keepUnsent && !writeRestore(receipt, K_USED, [...new Set(used().concat(receipt.sourceId ?? receipt.id))].slice(-20))) return fail();
      if (!ownsRestore(receipt) || (which === 'cloud' && !G.DB.replaceLocal(fresh.save, fresh.guard))) return fail();
      if (!writeRestore(receipt, K_SYNC, { rev: fresh.rev, updated: fresh.save.updated, hash: saveHash(fresh.save) })) return fail();
      if (!writeRestore(receipt, K_RESTORE_ACK, null)) return fail();
      restoreAck = null; pendingChoice = false; rev = fresh.rev; setStatus(dirty() ? 'pending' : 'ok');
      return true;
    });
  }
  /* The confirmation for restore: the current progress and the kept copy side by side. Resolves with restore's answer,
     or null when the player went back. */
  function restoreAsk(name) {
    const b = BACKUPS.includes(name) ? read(K_BACKUP + name) : null;
    if (!offered(name, b) || !G.DB.save || choosing) return Promise.resolve(null);
    const now = summary(G.DB.save), kept = summary(b.save), label = G.L('cloud.bk.' + name.replace('.last', ''));
    return new Promise(done => {
      // D-362: the copy's Pokémon count and the date it was kept, in the confirmation itself.
      const el = modal(`<h2>${G.L('cloud.restoreTitle')}</h2><p class="sub">${G.L(signedIn && b.recovery === 'name-only' ? 'cloud.confirmDeviceName' : 'cloud.restoreConfirm', now.owned, now.runs, kept.owned, kept.runs)}</p>` +
        `<p class="sub">${G.L('cloud.bkLine', label, kept.owned, kept.runs)} <small>${new Date(b.at).toLocaleString(G.I18n.locale())}</small></p>` +
        `<div class="cloud-cards">${card(G.L('cloud.restoreNow'), G.DB.save)}${card(label, b.save)}</div>` +
        `<div class="row" style="justify-content:center"><button class="btn gold" data-a="yes">${G.L('cloud.replace')}</button><button class="btn" data-a="no">${G.L('cloud.back')}</button></div>`);
      el.querySelector('[data-a=no]').onclick = () => { el.remove(); done(null); };
      el.querySelector('[data-a=yes]').onclick = async () => {
        el.remove();
        const r = await restore(name);
        G.UI.toast(G.L(r.ok ? (signedIn && b.recovery === 'name-only' ? 'cloud.recoveredDeviceName' : 'cloud.restored') : r.error), r.ok ? 3500 : 5000);
        done(r);
      };
    });
  }
  function refreshMenu() { if (G.Game && G.Game.state === 'ui' && G.UI.isOpen('scr-menu')) G.MenuUI.open(); }
  function coopAtMenu() {
    if (!coopRewardsEnabled || !signedIn) return;
    G.CoopBoardClient?.retryRewardFinishes?.();
    if (coopRewardPolling || coopOwed?.length) queueCoopRewards();
  }
  /* A choice postponed during a run is offered back in the menu. */
  async function atMenu() {
    if (uploadBlocked) return;
    if (linkedElsewhere) { location.reload(); return; }
    wakeLate(PULL_GAP);
    if (tabPending || G.DB.foreign) await tabCheck();
    if (G.DB.heldTab && !G.DB.foreign) { await heldCheck(); refreshMenu(); }
    if (pendingChoice && signedIn && cloud) { pendingChoice = null; await reconcile(false); if (G.MenuUI) G.MenuUI.open(); }
    coopAtMenu();
    watchUnsent();                                                            // F1: whatever a run postponed is owed again in the menu
  }

  async function postPasswordAuth() {
    if (uploadBlocked) return false;
    endLate();                                               // this sign-in does its own start; an attempt in flight applies nothing
    // Do not repeat Telegram's startup sign-in after a user deliberately chose password authentication.
    const config = await api('/api/config', { timeout: 5000 });
    coopRewardsEnabled = config.status === 200 && config.body?.coopRewardReceipts === true;
    googleAvailable = config.status === 200 && !!config.body?.googleLogin;
    available = config.status === 200 && !!(config.body && (config.body.googleLogin || config.body.telegramLogin || config.body.passwordLogin));
    if (!available) return false;
    await pull();
    if (!available || !signedIn) return false;
    if (G.DB.save) await heldCheck();
    if (uploadBlocked) return false;
    // Authentication may switch account while the old sync markers still exist. Never infer a progress choice from them.
    if (!G.DB.foreign && !choosing && hasProgress(G.DB.save) && hasProgress(cloud?.save) && saveHash(G.DB.save) !== saveHash(cloud.save)) {
      await choose(G.DB.save, cloud);
      return true;
    }
    return reconcile(false);
  }

  // C8 economy operations serialize this document and refuse to adopt over concurrent local progress.
  let c8Busy = false;
  let c8Adoption = null;
  // Inspect captured snapshots only after refusal; output known field names and booleans, never values.
  function c8MemoryDurableFacts(memory, durable) {
    const allowed = new Set(['v','name','created','updated','coins','owned','shiny','fav','partner','partnerShiny','megaStyle','starter','personality','upgrades','pupg','speciesUpg','pstart2','tickets','pity','fresh','legends','arenas','itemsFound','evoMoves','ach','missions','profile','stats','lab','itemsUnlocked','archive','koByDex','regionBest','research','researchKo','pupgDone','eggs','regions','regionRewards','c8Economy','megaForms','evt','history','pbind','pban']);
    try {
      const a = JSON.parse(memory), b = JSON.parse(durable);
      if (!a || !b || Array.isArray(a) || Array.isArray(b) || typeof a !== 'object' || typeof b !== 'object') return {memoryDurableAnalysisComplete:false};
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
      if (keys.length > 128) return {memoryDurableAnalysisComplete:false};
      const different = keys.filter(key => JSON.stringify(a[key]) !== JSON.stringify(b[key]));
      const known = different.filter(key => allowed.has(key));
      const raw = {memoryDurableFields:known.slice(0,8),memoryDurableFieldsTruncated:known.length>8,
        memoryDurableOtherFields:different.some(key => !allowed.has(key)),memoryDurableTopOrderOnly:different.length===0 && memory!==durable};
      try {
        let budget = 32768;
        const equal = (x,y,depth=0) => {
          if (--budget < 0 || depth > 32) throw Error('bounded');
          if (x === y) return true;
          if (x === null || y === null || typeof x !== typeof y || typeof x !== 'object' || Array.isArray(x) !== Array.isArray(y)) return false;
          const names = Object.keys(x);
          return names.length === Object.keys(y).length && names.every(key => Object.hasOwn(y,key) && equal(x[key],y[key],depth+1));
        };
        const changed = keys.filter(key => !equal(a[key],b[key]));
        const valueFields = changed.filter(key => allowed.has(key));
        return {...raw,memoryDurableAnalysisComplete:true,memoryDurableCanonicalEqual:changed.length===0,
          memoryDurableClass:changed.length?'value-change':memory===durable?'equal':'order-only',
          memoryDurableValueFields:valueFields.slice(0,8),memoryDurableValueFieldsTruncated:valueFields.length>8,
          memoryDurableOtherValueFields:changed.some(key => !allowed.has(key))};
      } catch { return {...raw,memoryDurableAnalysisComplete:false,memoryDurableClass:'unknown'}; }
    } catch { return {memoryDurableAnalysisComplete:false,memoryDurableClass:'unknown'}; }
  }
  const C8_DAILY_DELIVERY_PROTOCOL = 'native-daily-original/v1';
  const C8_DAILY_DELIVERY_FIELDS = ['protocol', 'id', 'admission', 'created', 'finishId'];
  function c8DailyDeliveryIdentity(value) {
    return value && Object.keys(value).sort().join('|') === [...C8_DAILY_DELIVERY_FIELDS].sort().join('|') &&
      value.protocol === C8_DAILY_DELIVERY_PROTOCOL && Number.isSafeInteger(value.created) && value.created >= 0 &&
      ['id', 'admission', 'finishId'].every(key => /^[a-f0-9]{32}$/.test(value[key] || ''));
  }
  function c8DailyDeliveryResponse(identity, result) {
    const delivery = result?.delivery;
    return delivery && C8_DAILY_DELIVERY_FIELDS.every(key => delivery[key] === identity[key]) &&
      ['committed', 'acknowledged'].includes(delivery.state) && Number.isSafeInteger(delivery.creditedRevision) &&
      delivery.creditedRevision > 0 && Number.isSafeInteger(delivery.revision) && delivery.revision >= delivery.creditedRevision &&
      delivery.save && !Array.isArray(delivery.save) && delivery.save.created === identity.created;
  }
  async function c8Operation(path, payload, expected = {}, options = {}) {
    const calendarRecovery = path === '/api/daily-calendar' && payload.action === 'restore';
    const operationId = calendarRecovery ? payload.op : payload.id;
    const calendarFields = ['op', 'created', 'day', 'ordinal', 'cycle', 'missed'];
    const receiptKind = calendarRecovery ? 'calendar-restore' : options.receiptKind === 'mega-unlock' ? 'mega-unlock' :
      options.receiptKind === 'daily-original-delivery' ? 'daily-original-delivery' : 'legacy';
    const fusion = path === '/api/event/sc-claim';
    if (fusion && G.SC_FORMS_ENABLED !== true) return {ok:false,error:'sc-feature-off'};
    const receiptOnly = options.receiptOnly === true;
    const dailyDelivery = options.receiptKind === 'daily-original-delivery';
    const typedUnlock=options.receiptKind==='mega-unlock';
    const a2Receipt=receiptOnly && path==='/api/mega-region/pull' && payload.protocol===2;
    const unlockFields=['id','created','dex','formKey','stoneType'];
    const checks = {};
    const refused = (guard, result, status) => ({ ...result, diagnostic: { guard, receiptOnly, ...checks,
      ...(Number.isInteger(status) && status >= 0 && status <= 599 ? { httpStatus: status } : {}) } });
    const settlement = calendarRecovery || receiptOnly || (path === '/api/limited' && payload.action === 'cancel');
    const ready = () => checks.ready = !!(signedIn && !uploadBlocked && !restoring && !choosing && !pendingChoice && !G.DB.foreign &&
      !G.DB.guest && G.Game.state === 'ui' && !pushing && !pendingRestore() && !pendingCopies());
    if ((options.receiptKind !== undefined && !dailyDelivery && !typedUnlock) ||
        (!['/api/mega','/api/calendar','/api/limited','/api/daily-calendar','/api/social-follow','/api/event/sc-claim','/api/mega-region/pull','/api/mega-region/spend'].includes(path) && !dailyDelivery) ||
        (dailyDelivery && path !== '/api/mega-daily') || (typedUnlock && path!=='/api/mega') || c8Busy || !ready() || !navigator.locks?.request) return refused('availability',{ ok: false, error: 'unavailable' });
    if (typedUnlock ? (payload.action!=='unlock'||payload.version!==2||!/^[a-f0-9]{32}$/.test(payload.id||'')||!Number.isSafeInteger(payload.created)||!Number.isSafeInteger(payload.dex)||typeof payload.formKey!=='string'||typeof payload.stoneType!=='string') : dailyDelivery ? (!receiptOnly || !c8DailyDeliveryIdentity(payload)) :
        (receiptOnly && ((!a2Receipt && path !== '/api/limited') || !/^[A-Za-z0-9_-]{16,64}$/.test(payload.id || '')))) return refused('receipt-request',{ok:false,error:'identity'});
    if (!settlement && (!await flush() || !ready())) return refused('flush',{ ok: false, error: 'cloud-refused' });
    c8Busy = true;
    try {
      return await navigator.locks.request('poketide-c8-economy', { ifAvailable: true }, async lock => {
        if (!lock || !ready()) return refused('lock-ready',{ ok: false, error: 'busy' });
        await G.Server.refresh(true);
        const durable = () => { const { base, ...copy } = G.DB.storedCopy || {}; return JSON.stringify(copy); };
        const identity = G.Server.historyKey(), before = JSON.stringify(G.DB.save), stored = durable(), line = G.DB.save?.created;
        const adoptionGuard = G.DB.localGuard();
        const fusionEpoch = fusion ? G.Server.campaignGeneration() : null;
        if (path === '/api/social-follow' && before !== stored) return refused('social-local-durable',{ok:false,error:'local-changed'});
        if (!identity || !Number.isSafeInteger(line)) return refused('local-identity',{ ok: false, error: 'identity' });
        if ((expected.owner && expected.owner !== identity) || (expected.created !== undefined && expected.created !== line) ||
            (payload.created !== undefined && payload.created !== line)) return refused('expected-identity',{ ok: false, error: 'identity' });
        const response = dailyDelivery ? await api('/api/mega-daily?' + new URLSearchParams({
          action: 'delivery', protocol: payload.protocol, id: payload.id, admission: payload.admission,
          created: String(payload.created), finishId: payload.finishId
        })) : a2Receipt ? await api('/api/mega-region/pull?operation='+encodeURIComponent(payload.id)+'&epoch='+encodeURIComponent(payload.epoch)) : typedUnlock && receiptOnly ? await api('/api/mega?operation='+encodeURIComponent(payload.id)) : receiptOnly ? await api('/api/limited?operation=' + encodeURIComponent(payload.id)) :
          await api(path, { method: 'POST', body: JSON.stringify({ ...payload, created: line, rev: syncInfo().rev || 0 }) });
        if (response.status !== 200 || !response.body?.ok) return refused('response',{ ok: false, status: response.status, error: response.body?.error || 'unavailable',
          terminal: response.body?.terminal === true, ...(response.body?.committed === true ? {committed:true} :
            response.body?.terminal === true && response.body?.committed === false ? {committed:false} : {uncertain:true}), body: response.body },response.status);
        let result = response.body;
        if (fusion && (!['granted','claimed'].includes(result.status) || !result.save || !Number.isSafeInteger(result.rev) || result.kind !== payload.kind || result.key !== (payload.kind === 'milestone' ? payload.key : payload.id))) return refused('fusion-receipt',{ok:false,error:'identity',uncertain:true},response.status);
        if (fusion && G.Server.campaignGeneration() !== fusionEpoch) return refused('fusion-epoch',{ok:false,committed:true,error:'local-changed'},response.status);
        if (path === '/api/social-follow' && (result.platform !== payload.platform || !result.save || !Number.isSafeInteger(result.rev))) return refused('social-binding',{ok:false,error:'identity',uncertain:true},response.status);
        if(typedUnlock&&(!result.operation||result.operation.state!=='committed'||result.operation.owner!==identity||!unlockFields.every(k=>result.operation.intent?.[k]===payload[k])||result.receipt?.version!==2||result.receipt.operationId!==payload.id||!['created','formKey','stoneType'].every(k=>result.receipt[k]===payload[k])||!Number.isSafeInteger(result.receipt.revision)||result.receipt.revision>result.rev||!result.mega?.forms?.some(f=>f.formKey===payload.formKey&&f.dex===payload.dex&&f.owned===true)))return refused('receipt-binding',{ok:false,error:'identity',uncertain:true},response.status);
        if (dailyDelivery) {
          if (!c8DailyDeliveryResponse(payload, result)) return refused('receipt-binding',{ok:false,error:'identity',uncertain:true},response.status);
          result = { ...result, save: result.delivery.save, rev: result.delivery.revision };
        }
        if (path === '/api/limited' && (!result.receipt || !result.operation || result.operation.state !== 'committed' ||
            !['id','created','window','dex','n','use',...(payload.catalogRevision?['catalogRevision','targetId','formKey','regionId','rewardStoneType']:[])].every(k => result.receipt[k] === payload[k] && result.operation.intent?.[k] === payload[k]))) {
          return refused('receipt-binding',{ok:false,error:'identity',uncertain:true},response.status);
        }
        // Mega A2 server-paid region pull: the receipt and the operation must describe exactly this request.
        if (path === '/api/mega-region/pull' && (!result.receipt || !result.operation || result.operation.state !== 'committed' ||
            !Array.isArray(result.receipt.results) || !['id','created','gen','n','use'].every(k => result.receipt[k] === payload[k] && result.operation.intent?.[k] === payload[k])))
          return refused('receipt-binding',{ok:false,error:'identity',uncertain:true},response.status);
        // Mega A2 1.46 server stone spend: the receipt and the operation name exactly this stone, use and save line.
        if (path === '/api/mega-region/spend' && (!result.receipt || !result.operation || result.operation.state !== 'committed' ||
            !['id','stone','use'].every(k => result.receipt[k] === payload[k] && result.operation.intent?.[k] === payload[k]) ||
            result.receipt.created !== line || result.operation.intent?.created !== line || !result.save))
          return refused('receipt-binding',{ok:false,error:'identity',uncertain:true},response.status);
        if (path==='/api/mega-region/pull' && payload.protocol===2 &&
            (!['protocol','epoch','targetRevision'].every(k=>result.receipt[k]===payload[k]&&result.operation.intent?.[k]===payload[k]) ||
             !result.save || payload.action!=='target'&&result.receipt.results.length!==payload.n || !Number.isSafeInteger(result.economyRevision) || result.save.a2Economy?.epoch!==payload.epoch ||
             result.save.a2Economy?.revision!==result.economyRevision ||
             (G.DB.save.a2Economy?.epoch===payload.epoch && result.economyRevision<G.DB.save.a2Economy.revision)))
          return refused('a2-receipt-binding',{ok:false,error:'identity',uncertain:true},response.status);
        const accepted = {committed:true,serverAccepted:true};
        if (path === '/api/daily-calendar' && payload.action === 'restore' &&
            (!result.save || !Number.isSafeInteger(result.rev) || result.receipt?.via !== 'restore' ||
             !['op','ordinal','cycle','missed'].every(key => result.receipt[key] === payload[key]) ||
             result.receipt.requestDay !== payload.day))
          return refused('calendar-receipt-binding',{ok:false,...accepted,error:'identity',uncertain:true},response.status);
        if (!(checks.sameHistory = G.Server.historyKey() === identity)) return refused('history-changed',{ ok: false, ...accepted, error: 'local-changed' },response.status);
        if (!ready()) return refused('ready-after',{ ok: false, ...accepted, error: 'local-changed' },response.status);
        if (!(checks.saveUnchanged = JSON.stringify(G.DB.save) === before)) return refused('memory-changed',{ ok: false, ...accepted, error: 'local-changed' },response.status);
        if (!(checks.durableUnchanged = durable() === stored)) return refused('durable-changed',{ ok: false, ...accepted, error: 'local-changed' },response.status);
        if (result.save) {
          if (!(checks.lineSame = result.save.created === line)) return refused('result-line',{ ok: false, ...accepted, error: 'identity' },response.status);
          if (!(checks.revisionValid = !(!Number.isSafeInteger(result.rev) || result.rev < (syncInfo().rev || 0)))) return refused('result-revision',{ ok: false, ...accepted, error: 'identity' },response.status);
          const ownAttempt = c8Adoption && c8Adoption.id === operationId && c8Adoption.identity === identity && c8Adoption.line === line && c8Adoption.snapshot === before &&
            (c8Adoption.receiptKind || 'legacy') === receiptKind &&
            (!calendarRecovery || calendarFields.every(key => c8Adoption.calendarIdentity?.[key] === payload[key])) &&
            (!typedUnlock||unlockFields.every(k=>c8Adoption.unlockIdentity?.[k]===payload[k])) &&
            (!dailyDelivery || C8_DAILY_DELIVERY_FIELDS.every(key => c8Adoption.dailyIdentity?.[key] === payload[key]));
          if (settlement && !ownAttempt && !(checks.memoryDurableEqual = before === stored)) {
            Object.assign(checks,c8MemoryDurableFacts(before,stored));
            return refused('settlement-memory-durable',{ok:false,...accepted,error:'local-changed'},response.status);
          }
          if (settlement && !ownAttempt && (checks.dirty = !!dirty()) && !(checks.dirtyHashSame = syncInfo().hash === saveHash(G.DB.save))) return refused('settlement-dirty-hash',{ok:false,...accepted,error:'local-changed'},response.status);
          if (!keep('c8-economy', G.DB.save)) return refused('backup-write',{ ok: false, ...accepted, error: 'storage' },response.status);
          try { const adopted = G.DB.replaceLocal(result.save, adoptionGuard); if ((fusion || payload.protocol===2&&path==='/api/mega-region/pull') && !adopted) return refused('replace-local',{ok:false,...accepted,error:'storage'},response.status); }
          catch { c8Adoption = {id:operationId,identity,line,snapshot:JSON.stringify(G.DB.save),receiptKind,...(calendarRecovery?{calendarIdentity:{...payload}}:typedUnlock?{unlockIdentity:{...payload}}:dailyDelivery?{dailyIdentity:{...payload}}:{})}; return refused('replace-local',{ok:false,...accepted,error:'storage'},response.status); }
          c8Adoption = {id:operationId,identity,line,snapshot:JSON.stringify(G.DB.save),receiptKind,...(calendarRecovery?{calendarIdentity:{...payload}}:typedUnlock?{unlockIdentity:{...payload}}:dailyDelivery?{dailyIdentity:{...payload}}:{})};
          if (durable() !== JSON.stringify(G.DB.save)) return refused('adopt-readback',{ ok: false, ...accepted, error: 'storage' },response.status);
          const info = { rev: result.rev, updated: G.DB.save.updated, hash: saveHash(G.DB.save) };
          if (!write(K_SYNC, info)) return refused('sync-write',{ ok: false, ...accepted, error: 'storage' },response.status);
          rev = result.rev; cloud = { save: result.save, rev: result.rev, linkedAt: cloud?.linkedAt || 0 };
          c8Adoption = null;
        }
        return { ok: true, status: 200, body: result, serverAccepted:true, ...(result.save ? {durableAdopted:true} : {}) };
      });
    } finally { c8Busy = false; }
  }

  // A different tab may have advanced the shared sync record before its storage event arrives here.
  // Never flush this tab's older wallet using that other tab's revision merely to prepare a paid purchase.
  async function calendarPrepare() {
    if (!signedIn || uploadBlocked || c8Busy || restoring || choosing || pendingChoice || G.DB.foreign || G.DB.guest ||
        G.Game.state !== 'ui' || pushing || pendingRestore() || pendingCopies() || (syncInfo().rev || 0) !== rev) return false;
    return flush();
  }

  return { init, afterReady, postPasswordAuth, onCommit, signIn, signOut, deleteCloudSave, push, refresh, atMenu, applyCopies, inAppBrowser, hasProgress, errorText,
           requestCoopRewards,
           get coopRewards() { return coopRewardsEnabled && signedIn; },
           get coopRewardOwner() { return signedIn ? coopRewardOwner : null; },
           get soloRunSaveEnabled() { return soloRunSaveEnabled; }, get regionFinalMark() { return regionFinalMark; }, get runClearProof() { return runClearProof; },
           get runClearMaxRunMs() { return runClearMaxRunMs; },
           get endless145() { return endless145; }, get endlessRewards() { return endlessRewards; },
           get soloRevision() { return rev; },
           soloAccepted(result, replace = false) {
             if (!result?.save || !Number.isSafeInteger(result.rev)) throw Error('Invalid solo save receipt');
             // 1.46 adopt() applies a copy only under a snapshot guard; the account copy is taken over the save as it is now.
             if (replace) { adopt({save:result.save,rev:result.rev,guard:G.DB.localGuard()});
               if (Number(G.DB.save?.created) !== Number(result.save.created) || rev !== result.rev) throw Error('Solo save receipt was not applied'); }
             else { write(K_SYNC,{rev:result.rev,updated:result.save.updated,hash:saveHash(result.save)}); rev=result.rev; }
             cloud={save:result.save,rev:result.rev};
           },
           api, afterLink, flush, calendarPrepare, c8Operation, inTelegram, onArchived, freshen, backups, restore, restoreAsk,
           // In the Mini App a signed-in player is told how to reach the same progress in the browser.
           get noteKey() { return available && !googleAvailable ? 'password.signInNote' : inTelegram() && signedIn ? (linkEnabled ? 'link.noteTelegram' : 'cloud.noteSignedIn') : 'cloud.noteInApp'; },
           on(fn) { listeners.add(fn); },
           get megaModeEnabled() { return megaModeEnabled; },
           get megaRegionPools() { return megaRegionPools; }, get a2ServerWallet() { return a2ServerWallet; }, get megaLevels() { return megaLevels; }, get megaOldStoneLevels() { return megaOldStoneLevels; }, get megaBannerOpenPool() { return megaBannerOpenPool; }, get megaLimitedDrops() { return megaLimitedDrops; },
           get megaExtraForms() { return megaExtraForms; },
           get extractionShoreEnabled() { return extractionShoreEnabled; },
           get extractionEnabled() { return extractionEnabled; },
           get pcWriteBlocked() { return c8Busy || restoring || !!pendingRestore() || !!pendingCopies(); },
           get available() { return available; }, get signedIn() { return signedIn; }, get status() { return status; },
           get canSignIn() { return canSignIn(); }, get linkEnabled() { return linkEnabled; }, get discordLink() { return discordLink; }, get socialFollow() { return socialFollow; }, get blockedHere() { return available && blockedContext(); } };
})();
