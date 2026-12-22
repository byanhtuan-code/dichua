// Native menu overlay and run button; the adapter owns all receipts and economic state.
G.MegaCalendarUI = (() => {
  /* Display only: the hidden Primal Kyogre form is not listed (fail-closed local key united with the shared list). */
  const visibleMegas = () => G.PLAYER_MEGAS.filter(m => !(m.key === '382/f/0001' || G.MegaForms?.isHidden?.(m.key) === true));
  const esc = value => G.OnlineUI.esc(String(value));
  let selected = 6, serial = 0, runButton = null, clockTimer = null, current = null, runCaption = null;
  const label = m => G.L('mega.' + m.kind, G.DEX_BY[m.dex].name);
  const text = (key, ...args) => G.L('c8.' + key, ...args);
  const button = (id, caption, disabled = false) => `<button type="button" class="btn" style="max-width:100%;padding:8px 10px;font-size:14px;white-space:normal;overflow-wrap:anywhere" id="${id}" ${disabled ? 'disabled' : ''}>${esc(caption)}</button>`;
  const identity = () => JSON.stringify([G.Server?.historyKey?.() || null, G.DB?.save?.created || null]);
  function purchaseState() {
    const engine = G.MegaLedger, pending = engine.pendingPurchase, status = engine.purchaseStatus;
    const supported = typeof engine.queryPurchase === 'function' && typeof engine.reconcilePurchase === 'function' &&
      typeof engine.retryPurchase === 'function' && typeof engine.purchaseBlocked === 'boolean' && !!status;
    const engineBlocked = !!engine.purchaseBlocked || !!pending;
    return { supported, pending, status: status || {}, unresolved: engineBlocked,
      key: JSON.stringify([supported, engineBlocked, pending?.id, pending?.created, status]) };
  }
  const active = view => view === current && view.token === serial && view.host.isConnected &&
    !view.host.closest('#scr-online')?.classList.contains('hidden');
  function dispose(view, restore = false) {
    if (!view) return;
    const ownsCurrent = current === view;
    if (ownsCurrent) { clearInterval(clockTimer); clockTimer = null; }
    removeEventListener('keydown', view.keys, true);
    view.observer?.disconnect();
    if (restore && ownsCurrent) document.getElementById(view.returnFocus)?.focus();
    if (current === view) current = null;
  }
  function restoreFocus(view, id, scroll) {
    const body = view.host.closest('#on-body');
    if (body && scroll != null) body.scrollTop = scroll;
    const target = id && view.host.querySelector('#' + id);
    const sync = view.host.querySelector('#c8-sync');
    (target && !target.disabled ? target : sync && !sync.disabled ? sync : view.host)?.focus({ preventScroll: true });
  }
  function installKeys(view) {
    view.keys = e => {
      if (!active(view)) { dispose(view); return; }
      const screen = view.host.closest('#scr-online');
      if (e.key === 'Escape') return; // OnlineUI retains its native Escape guards and close path.
      if (e.code === 'Tab') {
        const controls = [...screen.querySelectorAll('button,select,input,a[href],[tabindex]')]
          .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
        if (!controls.length) return;
        e.preventDefault(); e.stopImmediatePropagation();
        const index = controls.indexOf(document.activeElement), step = e.shiftKey ? -1 : 1;
        controls[(index + step + controls.length) % controls.length].focus();
      } else if (screen.contains(e.target) && e.target.closest?.('.ui-choice') && e.code.startsWith('Arrow')) {
        return; // A focused kit choice chip handles its own arrows (js/ui/ui.js choice) and stops them before gameplay Input.
      } else if (screen.contains(e.target) && ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','Space','Enter','NumpadEnter'].includes(e.code)) {
        // Keep native select, scrolling and focused-button activation; gameplay Input must not cancel them.
        e.stopImmediatePropagation();
      }
    };
    addEventListener('keydown', view.keys, true);
    if (typeof MutationObserver !== 'undefined') {
      view.observer = new MutationObserver(() => {
        if (!active(view)) dispose(view, !!view.host.closest('#scr-online')?.classList.contains('hidden'));
      });
      view.observer.observe(view.host.closest('#scr-online'), { attributes: true, childList: true, subtree: true });
    }
  }
  async function refresh(view) {
    if (!active(view) || view.work) return;
    view.focusId = view.host.contains(document.activeElement) ? document.activeElement.id : 'c8-sync';
    view.work = true; view.error = null; paint(view);
    try {
      const ok = await G.MegaLedger.refresh();
      if (!active(view)) return;
      view.identity = identity();
      view.error = ok ? null : 'error';
    } catch (e) { if (active(view)) view.error = 'error'; }
    finally { view.work = false; if (active(view)) paint(view); view.focusId = null; }
  }
  async function act(view, action, purchaseAction = false) {
    if (!active(view) || view.work || G.MegaLedger.busy || identity() !== view.identity) return;
    if (!G.MegaLedger.state || (view.error && !purchaseAction) || (purchaseState().unresolved && !purchaseAction)) return;
    view.focusId = view.host.contains(document.activeElement) ? document.activeElement.id : 'c8-sync';
    view.work = true; view.error = null; paint(view);
    let result = null, threw = false;
    try { result = await action(); }
    catch (e) { threw = true; }
    finally {
      // R4 publishes the authoritative barrier and proven stages; the UI never infers settlement from a query result.
      view.work = false;
      if (active(view)) {
        view.error = result?.ok ? null : threw || result?.committed || result?.status === 0 || purchaseState().unresolved ? 'uncertain' : 'error';
        paint(view);
      }
      view.focusId = null;
    }
  }
  async function open() {
    if (G.Coop?.restoreTerminal || G.Coop?.restoreCommitting) return;
    const returnFocus = current?.returnFocus || document.activeElement?.id || 'c8-menu';
    dispose(current);
    const token = ++serial;
    G.OnlineUI.open(text('title'), '<div id="c8-panel" tabindex="0" style="max-width:100%;min-width:0;overflow-wrap:anywhere"></div>');
    const view = current = { token, host: document.getElementById('c8-panel'), work: false, error: null, identity: identity(), returnFocus };
    installKeys(view);
    await refresh(view);
  }
  // Kit chips instead of a native select. The value kept is Number(dex), exactly what the select's onchange produced.
  function megaChoice(locked) {
    return G.UI.choice({ id: 'c8-choice', label: text('choose'), disabled: locked, value: selected,
      options: visibleMegas().map(m => ({ value: m.dex, text: label(m), id: 'c8-choice-' + m.dex })), onChange: v => { selected = Number(v); } });
  }
  function paint(view) {
    if (!active(view)) return;
    const host = view.host, body = host.closest('#on-body');
    const focus = view.focusId || (host.contains(document.activeElement) ? document.activeElement.id : null), scroll = body?.scrollTop;
    clearInterval(clockTimer); clockTimer = null;
    const ledger = G.MegaLedger.state, calendar = G.MegaLedger.calendar, window = G.MegaLedger.window;
    const ready = identity() === view.identity && !!ledger && Array.isArray(ledger.owned) && !!calendar?.reward &&
      Number.isFinite(calendar.next) && !!window && Number.isFinite(window.now) &&
      (!window.enabled || (Number.isFinite(window.start) && Number.isFinite(window.end)));
    const paid = purchaseState(); view.purchaseKey = paid.key;
    view.engineBusy = !!G.MegaLedger.busy;
    const locked = view.work || view.engineBusy || !!view.error || paid.unresolved;
    host.setAttribute('aria-busy', String(view.work || !!G.MegaLedger.busy));
    const pendingForm = paid.pending && G.PLAYER_MEGAS.find(m => m.dex === paid.pending.dex);
    const pendingLabel = paid.pending ? text('pendingDetails', pendingForm ? label(pendingForm) : paid.pending.dex, paid.pending.n, paid.pending.use === 't10' ? '1 🎟 ×10' : paid.pending.n + ' 🎟', paid.pending.window) : '';

    host.innerHTML = button('c8-sync', text('refresh'), view.work) +
      `<p id="c8-status" role="status" data-purchase-state="${esc(paid.status.state || 'unknown')}">${esc(text(view.work || view.engineBusy ? 'busy' : paid.unresolved ? 'uncertain' : view.error || (!ready ? 'error' : 'ready')))}</p>` +
      (paid.pending ? `<p id="c8-pending-details">${esc(pendingLabel)}</p>` : '') +
      (paid.supported && paid.unresolved ? button('c8-query', text('checkStatus'), view.work || view.engineBusy || !ready) : '') +
      (paid.supported && paid.pending && paid.pending.created === G.DB?.save?.created ?
        (paid.status.serverAccepted === true || paid.status.terminalRefused === true || paid.status.durableAdopted === true || paid.status.acknowledged === true
          ? button('c8-reconcile', text('recoverPurchase'), view.work || view.engineBusy || !ready)
          : button('c8-retry', text('retryPurchase'), view.work || view.engineBusy || !ready) + `<p>${esc(text('retryNotice'))}</p>`) : '') +
      (!ready ? '' : `<p>${esc(text('stones', ledger.stones))}</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:8px">${visibleMegas().map(m => `<div class="panel"><strong>${esc(label(m))}</strong><br>${button('c8-unlock-' + m.dex, ledger.owned.includes(m.dex) ? text('owned') : text('unlock'), locked || ledger.owned.includes(m.dex) || !ledger.stones)}</div>`).join('')}</div>
      <h3>${esc(text('calendar'))}</h3><p>${esc(text('nextReward'))} · ${esc(text('day', calendar.next))}${calendar.cycle ? ' · ' + esc(text('cycle', calendar.cycle)) : ''}</p>
      <p>${calendar.reward.dust || 0} ✦ · ${calendar.reward.t1 || 0} 🎟 · ${calendar.reward.t10 || 0} ×10 · ${calendar.reward.egg ? '🥚' : ''}${calendar.reward.stone ? ' · ' + esc(text('stoneReward')) : ''}</p>
      ${calendar.claimedToday ? `<p>${esc(text('claimedToday'))}</p>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap">${button('c8-claim', text('claim'), locked || calendar.claimedToday)}${button('c8-recover', text('recover'), locked || !calendar.missing)}</div>
      <h3>${esc(text('banner'))}</h3>${!paid.supported ? `<p>${esc(text('purchaseUnavailable'))}</p>` : ''}<p>${esc(text('pool'))}</p><p>${esc(text('guarantee'))}</p><p>${esc(text('carry'))}</p><p id="c8-window-text"></p>
      <span id="c8-choice-label">${esc(text('choose'))}</span><div id="c8-choice-host"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${button('c8-pull-one','1 🎟',locked || !paid.supported || window.phase !== 'live')}${button('c8-pull-ten','1 🎟 ×10',locked || !paid.supported || window.phase !== 'live')}</div>`);
    host.querySelector('#c8-sync').onclick = () => refresh(view);
    const query = host.querySelector('#c8-query');
    if (query) query.onclick = () => act(view, () => G.MegaLedger.queryPurchase(), true);
    const recover = host.querySelector('#c8-reconcile');
    if (recover) recover.onclick = () => act(view, () => G.MegaLedger.reconcilePurchase(), true);
    const retry = host.querySelector('#c8-retry');
    if (retry) retry.onclick = () => act(view, () => G.MegaLedger.retryPurchase(), true);
    if (!ready) { restoreFocus(view, focus, scroll); return; }
    host.querySelector('#c8-choice-host').replaceWith(megaChoice(locked).root);
    host.querySelector('#c8-claim').onclick = () => act(view, () => G.MegaLedger.claim(false));
    host.querySelector('#c8-recover').onclick = () => act(view, () => G.MegaLedger.claim(true));
    const purchase = n => {
      const state = purchaseState();
      if (locked || !state.supported || state.unresolved || !active(view) || view.work || G.MegaLedger.busy || view.error || identity() !== view.identity) return;
      return act(view, () => G.MegaLedger.purchase(selected, n, n === 1 ? 't1' : 't10'), true);
    };
    host.querySelector('#c8-pull-one').onclick = () => purchase(1);
    host.querySelector('#c8-pull-ten').onclick = () => purchase(10);
    for (const m of visibleMegas()) host.querySelector('#c8-unlock-' + m.dex).onclick = () => act(view, () => G.MegaLedger.unlock(m.dex));
    function tick() {
      if (!active(view)) { dispose(view); return; }
      if (purchaseState().key !== view.purchaseKey) { paint(view); return; }
      if (!!G.MegaLedger.busy !== view.engineBusy) { paint(view); return; }
      if (!G.MegaLedger.state || identity() !== view.identity) { view.error = 'error'; paint(view); return; }
      const now = window.now + Math.max(0, performance.now() - (window.received ?? performance.now()));
      const phase = !window.enabled ? 'disabled' : now < window.start ? 'before' : now >= window.end ? 'after' : 'live';
      const seconds = Math.max(0, Math.ceil(((phase === 'before' ? window.start : window.end) - now) / 1000));
      const remaining = [Math.floor(seconds / 3600),Math.floor(seconds / 60) % 60,seconds % 60].map(n=>String(n).padStart(2,'0')).join(':');
      const utc = value => new Date(value).toISOString().slice(0,16).replace('T',' ') + ' UTC';
      host.querySelector('#c8-window-text').textContent = `${text(phase)} · ${window.progress} / 600${window.enabled ? ' · ' + remaining + ' · ' + utc(window.start) + ' → ' + utc(window.end) : ''}`;
      for (const id of ['c8-pull-one','c8-pull-ten']) host.querySelector('#' + id).disabled = phase !== 'live' || view.work || !!G.MegaLedger.busy || !!view.error || !purchaseState().supported || purchaseState().unresolved;
    }
    tick(); if (active(view)) clockTimer = setInterval(tick,1000);
    restoreFocus(view, focus, scroll);
  }
  function mountMenu() {
    // Preserve the native menu's read-only entitlement refresh; no transaction is retried here.
    if (!G.MegaLedger.busy) Promise.resolve().then(() => G.MegaLedger.refresh()).catch(() => {});
    // Preview 9 (team): the C8 calendar and stones do not ship, and the Mega window now points back to the limited
    // banner instead of this calendar, so the menu mounts no calendar entry. G.PROTO.c8Calendar and the calendar screen
    // above stay as they are for that package; an entry mounted by an older revision of this page is removed.
    document.getElementById('c8-menu')?.remove();
  }
  function context() {
    if (G.Game.daily || G.Game.event || G.Game.duel || G.Game.training) return { mode: 'excluded' };
    if (G.Coop?.active) {
      try { return G.Coop.megaActivationContext?.() || { mode: 'excluded' }; }
      catch { return { mode: 'excluded' }; }
    }
    return { time: G.Game.st.time, mode: 'solo' };
  }
  G.Cloud?.on?.((_status, change) => {
    const stable = change?.sameIdentity === true && G.Cloud.signedIn && !G.DB?.guest &&
      Number.isSafeInteger(change.created) && change.created >= 0 && change.created === G.DB?.save?.created;
    // Hard identity boundaries retire the original token even if a later read restores identical proof bytes.
    // A proof built from limited-banner receipts alone is bound to the save line, not to the cloud session: the run
    // signature check still retires it when that line changes.
    if (!stable && G.Mega?.soloProofView?.()?.ledger !== false) G.Mega?.retireSoloAuthority?.(G.Game?.player?._c8RunAuthority);
  });
  function confirmedRunProof() {
    const proof = G.MegaLedger?.state;
    return G.Cloud?.signedIn && !G.DB?.guest && proof?.version === 2 && proof.confirmed === true &&
      proof.owner === G.Server?.historyKey?.() && proof.created === G.DB?.save?.created &&
      Array.isArray(proof.owned) ? proof : null;
  }
  async function prepareSoloRun() {
    // A receipt-backed Limited form is ready locally for accounts and guests, without a C8 request.
    if (G.Server?.me?.c8MegaEnabled !== true && G.Mega?.soloProofView?.()?.ledger === false) return true;
    if (G.Server?.me?.c8MegaEnabled !== true || !G.Cloud?.signedIn || G.DB?.guest) return false;
    const save = G.DB.save, created = save?.created;
    try {
      const ok = await G.MegaLedger.refresh();
      return !!ok && G.DB.save === save && G.DB.save?.created === created && !!confirmedRunProof();
    } catch { return false; }
  }
  function soloRunStatus(player, c, choice) {
    if (c.mode !== 'solo' || !player || player.dead || player.evolving || player.playerMega ||
        !G.PLAYER_MEGAS.some(m => m.dex === player.dex)) return 'excluded';
    // Ledger and limited-banner forms alike: the same proof the run authority was captured from.
    const proof = G.Mega.soloProofView?.();
    if (!proof) return 'missing';
    if (!proof.owned.includes(player.dex)) return 'locked';
    if (!player._c8RunAuthority || !G.Mega.validateSoloAuthority(player, player._c8RunAuthority)) return 'stale';
    return choice ? 'ready' : 'waiting';
  }
  function runStatus() {
    const player = G.Game.player, c = context();
    const choice = c.mode === 'solo' ? G.Mega.playerChoice(player, player?._c8RunAuthority, c) : null;
    return soloRunStatus(player, c, choice);
  }
  let runPending = null, runOutcome = null;
  const runBinding = c => JSON.stringify(['mv','room','run','runKey','roomRevision','configVersion','member','dex'].map(k => c[k]));
  const runOwnerLine = () => JSON.stringify([G.Server?.historyKey?.() ?? null, G.DB?.save?.created ?? null]);
  const runSession = () => G.CoopUIRender?.session?.() || null;
  function sameRun(attempt, player, c) {
    return !!attempt && G.Game.state === 'playing' && player === attempt.player && G.Coop === attempt.api &&
      player === G.Coop?.local && c.mode === 'normal' && c.phase === 'playing' && !c.quarantined &&
      runOwnerLine() === attempt.ownerLine && runSession() === attempt.session && runBinding(c) === attempt.binding;
  }
  function runControl() {
    const p = G.Game.player, c = context();
    G.MegaDiscoverUI?.runHint(p, c);
    if (!runButton) {
      runButton = document.createElement('button'); runButton.className = 'btn gold'; runButton.id = 'c8-activate';
      Object.assign(runButton.style, { position: 'fixed', bottom: '104px', left: '50%', zIndex: '30', maxWidth: 'calc(100vw - 32px)', minHeight: '44px', padding: '6px 12px', fontSize: '14px', display: 'inline-flex', alignItems: 'center', gap: '6px' });
      runButton.type = 'button';
      const icon = document.createElement('img'); icon.src = G.MegaVisualAssets.universal(24); icon.alt = ''; icon.width = icon.height = 24; icon.style.imageRendering = 'pixelated';
      const caption = document.createElement('span'); runCaption = caption; caption.textContent = text('activate');
      runButton.append(icon, caption); document.body.appendChild(runButton);
      runButton.onclick = async () => {
        const player = G.Game.player, clickContext = context();
        if (G.Game.state !== 'playing') return null;
        if (clickContext.mode === 'solo') {
          const authority = player?._c8RunAuthority;
          if (!G.Mega.validateSoloAuthority(player, authority) || !G.Mega.playerChoice(player, authority, clickContext)) return false;
          const sequence = G.MegaSequence.activate(player, clickContext, () => {
            const done = G.Mega.activatePlayer(player, authority, clickContext);
            // Mega A2 level (MEGA_LEVELS on only), on the form the activation just applied.
            if (done === true) G.MegaRegionClient?.applyLevel?.(player, player.playerMega?.key);
            return done;
          }, authority);
          runControl();
          const outcome = await sequence.finished;
          const result = outcome?.nativeResult ?? outcome;
          runControl(); return result;
        }
        if (sameRun(runPending, player, clickContext) ||
            !G.Mega.coopPlayerChoice?.(player, G.MegaLedger.state, clickContext) || typeof G.Coop?.activateMega !== 'function') return null;
        const attempt = {player,api:G.Coop,ownerLine:runOwnerLine(),session:runSession(),binding:runBinding(clickContext)};
        runPending = attempt; runOutcome = null; runControl();
        let result;
        try { result = await G.MegaSequence.activate(player, clickContext, () => attempt.api.activateMega(player.dex)).finished; }
        catch (error) { result = {ok:false,error:error?.message || 'unavailable'}; }
        if (runPending === attempt) {
          runPending = null;
          if (sameRun(attempt, G.Game.player, context())) { runOutcome = {attempt,result}; runControl(); }
        }
        return result;
      };
    }
    const pending = sameRun(runPending, p, c), failed = sameRun(runOutcome?.attempt, p, c) && runOutcome.result?.ok !== true;
    const choice = c.mode === 'normal' ? G.Mega.coopPlayerChoice?.(p, G.MegaLedger.state, c) : G.Mega.playerChoice(p, p?._c8RunAuthority, c);
    const status = c.mode === 'solo' ? soloRunStatus(p, c, choice) : null;
    const unavailable = c.mode === 'solo' && c.time >= G.Mega.soloAt &&
      (status === 'stale' || G.Server?.me?.c8MegaEnabled === true && ['missing', 'locked'].includes(status));
    const reason = 'megaMenu.unknownOwnership';
    const safe = G.Touch?.safeArea?.() || {};
    runButton.style.left = '50%'; runButton.style.right = 'auto';
    runButton.style.transform = 'translateX(-50%)';
    runButton.style.top = 'auto';
    runButton.style.bottom = Math.max(104, 104 + (safe.bottom || 0)) + 'px';
    runButton.hidden = G.Game.state !== 'playing' || !(choice || pending || unavailable);
    // Inline flex styling otherwise overrides the browser's hidden-attribute display rule.
    runButton.style.display = runButton.hidden ? 'none' : 'inline-flex';
    runButton.disabled = pending || unavailable || !choice;
    runCaption.textContent = unavailable ? G.L(reason) : text('activate');
    runButton.setAttribute('aria-busy', String(pending));
    runButton.title = unavailable ? G.L(reason) : failed ? text('error') : '';
    runButton.setAttribute('aria-label', unavailable ? G.L(reason) : failed ? text('activate') + '. ' + text('error') : text('activate'));
  }
  return { open, mountMenu, runControl, prepareSoloRun, runStatus, megaChoice, selectedDex: () => selected };
})();
