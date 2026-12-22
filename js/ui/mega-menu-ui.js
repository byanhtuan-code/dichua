// Dedicated collection view. MegaForms owns projection; MegaLedger owns all financial operations and readback.
G.MegaMenuUI = (() => {
  let current = null, sequence = 0;
  const text = (key, ...args) => G.L('megaMenu.' + key, ...args);
  const allowedForms = () => G.MEGA_COLLECTION_CATALOG || G.PLAYER_MEGAS || [];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const identity = () => JSON.stringify([G.Server?.historyKey?.() || null, G.DB?.save?.created || null]);
  const live = view => current === view && view.token === sequence && view.root.isConnected && identity() === view.identity;
  const number = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const regionName = id => G.Regions?.BY?.[id]?.name || text('unknownRegion');
  const formName = row => G.L('mega.' + row.kind, G.DEX_BY[row.dex].name);
  const stoneName = type => type === 'universal' ? text('universal') : text('regional', regionName(type.slice(9)));
  const balance = (state, type) => number(type === 'universal' ? state?.balances?.universal : state?.balances?.regional?.[type.slice(9)]);
  const localStones = type => (G.Limited?.availableStones?.(G.DB?.save) || []).filter(stone =>
    !type || (stone.stoneType || 'universal') === type);
  const button = (id, caption, disabled = false) => `<button type="button" class="btn" id="${id}" ${disabled ? 'disabled' : ''}>${esc(caption)}</button>`;
  /* Owner item 4: the arrow between the normal form and the Mega. A thin double chevron, softer and simpler than the
     old pixel arrow in the reference; drawn here, so it adds no file and no licence. */
  const arrows = () => '<svg class="mm-row-arrow" viewBox="0 0 20 14" width="20" height="14" aria-hidden="true" focusable="false">' +
    '<path d="M3.6 2.6 L9 7 L3.6 11.4"/><path d="M11 2.6 L16.4 7 L11 11.4"/></svg>';
  const backChevron = () => '<svg class="mm-back-arrow" viewBox="0 0 10 14" width="10" height="14" aria-hidden="true" focusable="false">' +
    '<path d="M7 2.6 L2.6 7 L7 11.4"/></svg>';
  /* Owner item 3: the window points back to the limited banner it was opened from. Its name is the banner's own key;
     no new dictionary entry is needed. */
  function bannerName() {
    for (const key of ['limited.title', 'megaMenu.title']) {
      try { const value = G.L(key); if (value && value !== key) return value; } catch (e) { /* next key */ }
    }
    return text('title');
  }
  function pending() {
    const status = G.MegaLedger?.unlockStatus;
    const unresolved = !!status && !['idle', 'settled', 'terminal-refused'].includes(status.state);
    return { status, unresolved, id: status?.id || null };
  }
  /* Owner request (10.11): Primal Kyogre is not shown in the Mega Evolutions list until it is introduced. Display filter only:
     the form, its species data, saves, ownership and rewards are untouched. Set to [] to show it again. */
  // Fail-closed (C13 P2-2): the accepted 1.42a gate stubs G.MegaForms without the shared list, so the local key stays and is united with it.
  const LOCAL_HIDDEN = Object.freeze(['382/f/0001']);
  const hiddenFromList = () => [...new Set([...LOCAL_HIDDEN, ...(G.MegaForms?.HIDDEN_FROM_LIST || [])])];
  function catalog() {
    if (typeof G.MegaForms?.list !== 'function' || typeof G.MegaForms?.owns !== 'function') return null;
    let list;
    try { list = G.MegaForms.list({}); } catch (e) { return null; }
    if (!Array.isArray(list)) return null;
    const seen = new Set();
    return list.filter(row => {
      const native = allowedForms().find(m => m.key === row.formKey && m.dex === row.dex);
      if (!native || seen.has(row.formKey) || hiddenFromList().includes(row.formKey)) return false;
      seen.add(row.formKey); return true;
    }).map(row => {
      const form = allowedForms().find(m => m.key === row.formKey);
      return { ...row, kind: form.kind, previewOnly: form.previewOnly === true, comingSoon: form.comingSoon === true };
    });
  }
  // A limited-banner form is owned by its receipts alone; every other source still needs the C8 ledger state.
  // Mega A2: a form from a spent region stone is owned by that receipt alone too (only reported with its flag on).
  function owned(row) { return (row.acquiredVia === 'limited' || row.acquiredVia === 'region' || !!G.MegaLedger?.state) && G.MegaForms.owns(row.formKey) === true; }
  /* The silhouette of a row comes from the projection the window paints, not from a second opinion: a form the projection
     cannot prove is a closed Pokédex shadow, and it is repainted only when that proof itself changes. */
  const closedForm = row => !(row.known === true && row.owned === true);
  const ownershipLabel = row => row.comingSoon ? 'comingSoon' : row.previewOnly ? 'preview' : row.known !== true ? 'unknownOwnership' : owned(row) ? 'owned' : 'locked';
  const narrowView = () => globalThis.matchMedia?.('(max-width: 700px), (max-width: 1000px) and (max-height: 480px)').matches === true;
  /* Whether the viewport can show this host at all: the sprite loop paints only what its observer sees, and that observer
     is clipped by the scrolling list exactly like this. */
  function onScreen(host) {
    const box = host.getBoundingClientRect();
    const clip = host.closest('#mm-list, #mm-detail')?.getBoundingClientRect();
    const top = Math.max(0, clip ? clip.top : 0), bottom = Math.min(innerHeight, clip ? clip.bottom : innerHeight);
    const left = Math.max(0, clip ? clip.left : 0), right = Math.min(innerWidth, clip ? clip.right : innerWidth);
    return box.bottom > top && box.top < bottom && box.right > left && box.left < right;
  }
  const typedReady = state => state?.version === 2 && state.confirmed === true && state.owner === G.Server?.historyKey?.() &&
    state.created === G.DB?.save?.created && !!state.balances && state.revision != null && typeof G.MegaLedger?.unlockForm === 'function';
  function stoneMark(type, size = 32) {
    const url = G.MegaVisualAssets?.stone(type, size);
    return url ? `<img class="mm-stone" src="${esc(url)}" width="${size}" height="${size}" alt="" aria-hidden="true">` : '<span class="mm-stone-unavailable" aria-hidden="true">?</span>';
  }
  /* Everything one paint reads, recomputed each time so a stale selection never sticks. */
  function look(view) {
    const rows = catalog(), ledger = G.MegaLedger?.state, operation = pending(), typed = typedReady(ledger);
    const stones = localStones(), local = G.MegaForms?.localReady?.() === true;
    const regional = { ...ledger?.balances?.regional };
    for (const stone of stones) if (typeof stone.stoneType === 'string' && stone.stoneType.startsWith('regional:')) {
      const region = stone.stoneType.slice(9);
      regional[region] = (number(regional[region]) || 0) + 1;
    }
    const state = (local || stones.length) ? { ...ledger, balances: { ...ledger?.balances,
      universal: (balance(ledger, 'universal') || 0) + stones.filter(stone => !stone.stoneType).length,
      regional } } : ledger;
    /* Preview 9.2: only the window's own action blocks the controls. The ledger's shared busy flag belongs to whatever
       read or operation is in flight anywhere; drawing it here disabled the form, the stones and the status line for the
       length of a background refresh. The click path still refuses to spend while that flag is taken (unlockIntent). */
    let locked = view.busy || operation.unresolved || (!typed && !(local && stones.length)) || !!view.error;
    const visible = (rows || []).filter(r => view.mode !== 'regions' || !view.region || r.regionId === view.region);
    if (view.mode === 'regions') visible.sort((a, b) =>
      (G.Regions.ALL.findIndex(r => r.id === a.regionId) - G.Regions.ALL.findIndex(r => r.id === b.regionId)) ||
      (allowedForms().findIndex(m => m.key === a.formKey) - allowedForms().findIndex(m => m.key === b.formKey)));
    if (!visible.some(r => r.formKey === view.selected)) view.selected = visible[0]?.formKey || null;
    const selected = visible.find(r => r.formKey === view.selected), regions = G.Regions?.ALL || [];
    locked = locked || !selected || selected.known !== true || selected.previewOnly;
    const eligibleType = selected?.regionId && G.Regions?.BY?.[selected.regionId] ? 'regional:' + selected.regionId : null;
    const types = [eligibleType, 'universal'].filter(Boolean);
    if (!types.includes(view.stoneType)) view.stoneType = types.find(t => (balance(state, t) || 0) > 0) || types[0];
    const walletTypes = ['universal', ...regions.filter(region => (rows || []).some(row => row.regionId === region.id)).map(region => 'regional:' + region.id)];
    // The counter follows the displayed list: a hidden form the player owns is not counted (display only, nothing is changed).
    // Numerator and denominator both come from the listed rows, so the counter can never exceed the list (e.g. "30 / 28").
    const count = rows ? rows.filter(owned).length : null;
    const awaitingLedger = !ledger && G.Server?.me?.c8MegaEnabled === true;
    const status = view.busy ? 'busy' : operation.unresolved ? 'pending' : view.error || (!rows ? 'unavailable' : awaitingLedger ? 'loading' : view.confirmed === view.selected && selected && owned(selected) ? 'confirmed' : 'ready');
    return { rows, state, operation, typed, local, locked, visible, selected, regions, types, walletTypes, count, status };
  }
  function focusControl(target, reveal = false) {
    target.focus({ preventScroll: true });
    // Horizontal phone controls keep the focused filter or refresh action inside the visible strip.
    if (reveal || (narrowView() && target.closest('.mm-controls'))) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function close() {
    const view = current; if (!view) return;
    current = null; ++sequence; clearInterval(view.timer);
    document.documentElement?.classList?.remove('mm-reading');
    removeEventListener('keydown', view.keys, true); removeEventListener('pagehide', close);
    G.UI.disposeSprites(view.root); view.root.remove();
    if (view.returnFocus?.isConnected) view.returnFocus.focus({ preventScroll: true });
  }
  function keys(view, event) {
    if (!live(view)) { if (current === view) close(); return; }
    if (event.code === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); return; }
    if (event.code === 'Tab') {
      const controls = [...view.root.querySelectorAll('button,select,[tabindex]')].filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
      if (!controls.length) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const at = controls.indexOf(document.activeElement), step = event.shiftKey ? -1 : 1;
      focusControl(controls[(at + step + controls.length) % controls.length], true);
    } else if (view.root.contains(event.target) && ['Enter','NumpadEnter','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(event.code)) {
      event.stopImmediatePropagation(); // Keep native button/select/scroll defaults, not gameplay input.
    }
  }
  function model(host, key, locked, large, view, shiny = false) {
    const form = allowedForms().find(row => row.key === key);
    host.setAttribute('role', 'img');
    host.setAttribute('aria-label', form ? `${formName({ ...form, formKey: key })} · ${text(locked ? 'locked' : 'owned')}` : `${G.DEX_BY[key]?.name || ''} · ${text('normal')}`);
    if (form?.previewOnly) {
      const canvas = G.UI.spriteCanvas(form.spriteKey, large ? 216 : 46, large ? 160 : 56,
        { fitContent: true, targetHeight: large ? 118 : 40, reducedMotion: true, shadow: false, steady: true, silhouette: true });
      canvas.setAttribute('aria-hidden', 'true'); canvas.classList.add('mm-locked');
      const caption = document.createElement('small');
      caption.className = 'mm-model-state'; caption.textContent = G.L('megaPack2.' + (form.artStatus === 'PLACEHOLDER' ? 'placeholder' : 'artPreview'));
      host.dataset.asset = form.artStatus === 'PLACEHOLDER' ? 'placeholder' : 'ready'; host.append(canvas);
      if (large) host.append(caption);
      return;
    }
    if (!(G.DEX_BY[key] || G.SPRITE_FORMS?.[key])) { host.dataset.asset = 'error'; host.textContent = text('modelError'); return; }
    try {
      const canvas = G.UI.spriteCanvas(key, large ? 216 : (narrowView() ? 46 : 58), large ? 160 : 56,
        { fitContent: true, targetHeight: large ? (narrowView() ? 118 : 142) : (narrowView() ? 40 : 46), reducedMotion: true, shadow: false, steady: true, silhouette: locked, shiny: !!shiny && !locked });
      canvas.setAttribute('aria-hidden', 'true'); canvas.classList.toggle('mm-locked', locked);
      const caption = document.createElement('small'); caption.className = 'mm-model-state'; caption.textContent = text('modelLoading');
      host.dataset.asset = 'loading'; host.appendChild(canvas); host.appendChild(caption);
      view.models.push({ host, canvas, caption, at: performance.now() });
    } catch (e) { host.dataset.asset = 'error'; host.textContent = text('modelError'); }
  }
  /* The right pane only: the form, its ownership, the version, the stone choice and the unlock button. */
  function styleHtml(row) {
    // Only a Limited shiny receipt (owner 'local') offers the second version; the save holds the choice, not the right.
    // Reuses the existing "Normal"/"Shiny" dictionary keys; C2 needs no new translation for this control.
    if (!row || !owned(row) || row.shiny !== true) return '';
    const shiny = G.Mega?.megaStyle?.(row.formKey) === 'shiny';
    return `<div class="mm-version" role="group" aria-label="${esc(text('form'))}">` +
      `<button type="button" class="mm-version-choice" id="mm-version-normal" aria-pressed="${!shiny}">${esc(text('normal'))}</button>` +
      `<button type="button" class="mm-version-choice" id="mm-version-shiny" aria-pressed="${shiny}">${esc(G.L('pc.shiny'))}</button></div><p class="mm-help" data-mega-style-help>${esc(text('shinyChoiceHelp'))}</p>`;
  }
  function detailHtml(view, snap) {
    const { selected, types, typed, locked } = snap;
    if (selected?.previewOnly) {
      const form = G.MEGA_PACK2.byDex[selected.dex];
      return button('mm-back-list', text('backToForms')) +
        `<div id="mm-hero" class="mm-hero"></div><div class="mm-detail-name"><h3>${esc(formName(selected))}</h3><span class="mm-pill">${esc(text(ownershipLabel(selected)))}</span></div><div class="mm-preview-types">${form.types.map(type => `<span class="mm-pill">${esc(G.L('type.' + type))}</span>`).join('')}</div><p class="mm-help">${esc(G.L('megaPack2.previewOnly'))}</p><p class="mm-preview-motif">${esc(G.L('megaPack2.motif.' + form.motif))}</p><div class="mm-preview-palettes">${[['normalPalette', form.palette], ['shinyPalette', form.shinyPalette]].map(([key, palette]) => `<span>${esc(G.L('megaPack2.' + key))}<span class="mm-preview-swatches" aria-hidden="true">${palette.map(color => `<i style="background:${color}"></i>`).join('')}</span></span>`).join('')}</div>`;
    }
    return button('mm-back-list', text('backToForms')) + (selected ? `<div id="mm-hero" class="mm-hero"></div><div class="mm-detail-name"><h3>${esc(formName(selected))}</h3><span class="mm-pill">${esc(text(ownershipLabel(selected)))}</span></div>${styleHtml(selected)}${G.MegaRegionUI ? G.MegaRegionUI.levelHtml(selected, owned(selected)) : ''}<p class="mm-help">${esc(text('activation'))}</p>${!G.DB?.save?.owned?.[selected.dex] ? `<p class="mm-help">${esc(text('baseMissing'))}</p>` : ''}${!typed && !snap.local ? `<p>${esc(text('typedUnavailable'))}</p>` : ''}<h4 id="mm-stone-label">${esc(text('chooseStone'))}</h4><div id="mm-stone" class="mm-stone-choices" role="group" aria-labelledby="mm-stone-label">${types.map((t, i) => `<button type="button" id="mm-stone-${i}" class="mm-choice" aria-pressed="${t === view.stoneType}" ${locked || owned(selected) ? 'disabled' : ''}>${stoneMark(t, 32)}<span>${esc(stoneName(t))}</span><strong>${balance(snap.state, t) ?? '—'}</strong></button>`).join('')}</div>${button('mm-unlock', owned(selected) ? text('owned') : text('unlock', stoneName(view.stoneType)), locked || owned(selected) || !(balance(snap.state, view.stoneType) > 0))}<p class="mm-help">${esc(text('unlockHint'))}</p>${typed && !(balance(snap.state, view.stoneType) > 0) && !owned(selected) ? `<p>${esc(text('insufficient'))}</p>` : ''}` : '');
  }
  const walletHtml = snap => snap.walletTypes.map(t => `<span class="mm-balance">${stoneMark(t, 24)}${esc(text('balance', t === 'universal' ? text('universalShort') : regionName(t.slice(9)), balance(snap.state, t) ?? '—'))}</span>`).join('');
  /* A3 T-1: the unlock click's guard and payload in one place. A busy window, a busy ledger, a locked or owned form, an
     unreadable projection or an empty balance yields no intent at all, so the ledger is never called with another stone
     than the one the player picked. The caller keeps the liveness check for the click itself. */
  function unlockIntent(view, snap) {
    const selected = snap?.selected;
    if (!selected || view.busy || G.MegaLedger?.busy || snap.locked) return null;
    const row = catalog()?.find(item => item.formKey === selected.formKey);
    if (row?.previewOnly) return null;
    if (!row || row.known !== true || owned(selected)) return null;
    if ((view.stoneType === 'universal' || view.stoneType === 'regional:' + selected.regionId) && !G.DB?.foreign && !G.DB?.heldTab &&
        !G.GachaUI?.spendBlocked?.(G.DB?.save) && (G.MegaForms?.localReady?.() || typedReady(G.MegaLedger?.state))) {
      const stone = localStones(view.stoneType)[0];
      if (stone) return { formKey: selected.formKey, stoneType: view.stoneType, localStone: stone.id };
    }
    if (!typedReady(G.MegaLedger?.state)) return null;
    if (!(balance(G.MegaLedger.state, view.stoneType) > 0)) return null;
    return { formKey: selected.formKey, stoneType: view.stoneType };
  }
  /* Attach the right pane's handler set; both a full paint and a selection paint use it. */
  function wireDetail(view, snap) {
    const root = view.root, selected = snap.selected;
    root.querySelector('#mm-detail').dataset.preview = String(selected?.previewOnly === true);
    root.querySelector('#mm-back-list').onclick = () => { view.pane = 'list'; repaint(view, view.rowFocus); };
    if (!selected) return;
    model(root.querySelector('#mm-hero'), selected.formKey, !owned(selected), true, view,
      selected.shiny === true && G.Mega?.megaStyle?.(selected.formKey) === 'shiny');
    for (const [id, style] of [['mm-version-normal', 'normal'], ['mm-version-shiny', 'shiny']]) {
      const choice = root.querySelector('#' + id);
      if (!choice) continue;
      choice.onclick = () => {
        if (!live(view) || choice.disabled || !G.Mega?.setMegaStyle?.(selected.formKey, style)) return;
        G.DB.commit(true);
        paintDetail(view, id);
      };
    }
    snap.types.forEach((type, i) => {
      const choice = root.querySelector('#mm-stone-' + i);
      if (!choice) return;
      choice.onclick = () => {
        if (!live(view) || snap.locked || owned(selected)) return;
        view.stoneType = type; paintDetail(view, 'mm-stone-' + i);
      };
    });
    if (G.MegaRegionUI?.wireLevel) G.MegaRegionUI.wireLevel(root, selected, () => paintDetail(view, 'mm-back-list'));
    const unlock = root.querySelector('#mm-unlock');
    if (!unlock) return;
    unlock.onclick = () => {
      if (!live(view)) return;
      const intent = unlockIntent(view, snap);
      if (!intent) return;
      if (intent.localStone) {
        // A synchronous save operation uses the same deterministic token and receipt as the Limited banner.
        // Re-read the intent on every click; an already spent token can never be replayed into another form.
        if (G.Limited.chooseStone(G.DB.save, intent.localStone, intent.formKey)) {
          G.DB.commit(true); view.confirmed = intent.formKey; sync(view);
        }
        return;
      }
      operate(view, () => G.MegaLedger.unlockForm({ formKey: intent.formKey, stoneType: intent.stoneType }), intent.formKey);
    };
  }
  function listHtml(view, snap) {
    const { visible, state: ledger } = snap;
    if (!visible.length) return `<p>${esc(text(snap.rows ? 'empty' : 'unavailable'))}</p>`;
    return visible.map((r, i) => `${view.mode === 'regions' && (i === 0 || visible[i - 1].regionId !== r.regionId) ? `<h3 class="mm-group"><span>${esc(regionName(r.regionId))}</span><small>${stoneMark('regional:' + r.regionId, 24)}${esc(text('balance', stoneName('regional:' + r.regionId), balance(ledger, 'regional:' + r.regionId) ?? '—'))}</small></h3>` : ''}<button type="button" class="mm-row ${r.formKey === view.selected ? 'is-selected' : ''}" id="mm-row-${i}" aria-pressed="${r.formKey === view.selected}" aria-label="${esc(text('select', formName(r)))}"><span class="mm-pair"><span id="mm-base-${i}" class="mm-model mm-normal"></span><span class="mm-row-stone">${stoneMark('regional:' + r.regionId, 32)}</span>${arrows()}<span id="mm-form-${i}" class="mm-model mm-mega"></span></span><span class="mm-row-copy"><strong>${esc(formName(r))}</strong><span>${esc(regionName(r.regionId))}</span></span><span class="mm-row-state">${esc(text(ownershipLabel(r)))}</span></button>`).join('');
  }
  function footerHtml(view, snap) {
    const { operation } = snap, gacha = typeof G.GachaUI?.open === 'function';
    return (operation.unresolved && operation.id ? button('mm-check', text('check'), view.busy || typeof G.MegaLedger?.queryUnlock !== 'function') + button('mm-retry', text('retry'), view.busy || typeof G.MegaLedger?.retryUnlock !== 'function') + `<small>${esc(text('retryHint'))}</small>` : '') +
      `<button type="button" class="btn mm-banner" id="mm-banner" ${gacha ? '' : 'disabled'}>${backChevron()}${esc(bannerName())}</button>`;
  }
  /* The footer's recovery buttons and the way back to the banner; the footer is rewritten only when its content moves. */
  function wireFooter(view, snap) {
    const root = view.root;
    const check = root.querySelector('#mm-check'), retry = root.querySelector('#mm-retry'), banner = root.querySelector('#mm-banner');
    if (check) check.onclick = () => operate(view, () => G.MegaLedger.queryUnlock(snap.operation.id));
    if (retry) retry.onclick = () => operate(view, () => G.MegaLedger.retryUnlock(snap.operation.id));
    if (banner) banner.onclick = () => toLimitedBanner();
  }
  function repaint(view, focusId) {
    if (!live(view)) return;
    const root = view.root, prior = focusId || (root.contains(document.activeElement) ? document.activeElement.id : null);
    if (view.pane === 'list' && root.dataset.pane === 'list') view.listScroll = root.querySelector('#mm-list')?.scrollTop ?? view.listScroll;
    const listScroll = view.listScroll || 0, detailScroll = root.querySelector('#mm-detail')?.scrollTop || 0;
    G.UI.disposeSprites(root); view.models = [];
    const snap = look(view), next = drawn(view, snap);
    root.dataset.pane = view.pane;
    root.innerHTML = `<div class="box pt-frame mm-frame" aria-busy="${view.busy}">
      <header class="mm-header"><div><h2 id="mm-title">${esc(text('title'))}</h2><p id="mm-count">${esc(next.count)}</p></div>${button('mm-close', text('close'))}</header>
      <div class="mm-controls"><div class="mm-toolbar"><div class="mm-wallet">${next.wallet}</div>${button('mm-refresh', text('refresh'), view.busy)}</div>
      <nav class="mm-nav" aria-label="${esc(text('title'))}">${button('mm-special', text('collection'))}${button('mm-regions', text('regions'))}<select id="mm-region" aria-label="${esc(text('regions'))}" ${view.mode === 'regions' ? '' : 'hidden'}><option value="">${esc(text('all'))}</option>${snap.regions.map(r => `<option value="${esc(r.id)}" ${r.id === view.region ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></nav></div>
      <p id="mm-status" class="mm-status" role="status">${esc(next.status)}</p>
      <div class="mm-layout"><div id="mm-list" class="mm-list" tabindex="0">${listHtml(view, snap)}</div>
      <aside id="mm-detail" class="mm-detail" tabindex="0" aria-label="${esc(text('form'))}">${next.detail}</aside></div>
      <footer class="mm-footer" id="mm-footer">${next.footer}</footer></div>`;
    view.shown = next;
    root.querySelector('#mm-close').onclick = close;
    root.querySelector('#mm-refresh').onclick = () => refresh(view);
    root.querySelector('#mm-special').setAttribute('aria-pressed', String(view.mode === 'special'));
    root.querySelector('#mm-regions').setAttribute('aria-pressed', String(view.mode === 'regions'));
    root.querySelector('#mm-special').onclick = () => { view.mode = 'special'; view.pane = 'list'; view.listScroll = 0; repaint(view, 'mm-special'); };
    root.querySelector('#mm-regions').onclick = () => { view.mode = 'regions'; view.pane = 'list'; view.listScroll = 0; repaint(view, 'mm-regions'); };
    root.querySelector('#mm-region').onchange = event => { view.region = event.target.value; view.pane = 'list'; view.listScroll = 0; repaint(view, 'mm-region'); };
    wireFooter(view, snap);
    snap.visible.forEach((row, i) => {
      model(root.querySelector('#mm-base-' + i), row.dex, false, false, view);
      model(root.querySelector('#mm-form-' + i), row.formKey, closedForm(row), false, view);
      root.querySelector('#mm-row-' + i).onclick = () => selectForm(view, i, row.formKey);
    });
    wireDetail(view, snap);
    root.querySelector('#mm-list').scrollTop = listScroll; root.querySelector('#mm-detail').scrollTop = detailScroll;
    const target = prior && root.querySelector('#' + prior), fallback = root.querySelector(narrowView() ? (view.pane === 'detail' ? '#mm-back-list' : '#mm-special') : '#mm-refresh');
    focusControl(target && !target.disabled && (!narrowView() || target.getClientRects().length) ? target : fallback);
  }
  /* Owner item 2 + A3 D-1: choosing one of the seven forms is a tab switch, not a reload. The window, its list and every
     sprite already painted stay where they are, and nothing is fetched — the right pane, the row labels and the wallet
     follow the fresh snapshot. A ledger that moved since the last paint needs no whole frame either: the rows, the wallet
     and the status are patched in place from the same snapshot (Preview 9.2), so a click never throws away the list. */
  function paintDetail(view, focusId) {
    if (!live(view)) return;
    const root = view.root, aside = root.querySelector('#mm-detail');
    if (!aside) { repaint(view, focusId); return; }
    const scroll = aside.scrollTop;
    G.UI.disposeSprites(aside);
    view.models = view.models.filter(item => !aside.contains(item.host));
    const snap = look(view), next = drawn(view, snap), shown = view.shown;
    root.dataset.pane = view.pane;
    paintRows(view, snap, next, shown);
    paintChrome(view, snap, next, shown);
    aside.innerHTML = next.detail;
    view.shown = next;
    wireDetail(view, snap);
    aside.scrollTop = scroll;
    const target = (focusId && root.querySelector('#' + focusId)) || (narrowView() && view.pane === 'detail' ? root.querySelector('#mm-back-list') : null);
    if (target && !target.disabled && target.getClientRects().length) target.focus({ preventScroll: true });
  }
  function selectForm(view, index, formKey) {
    if (!live(view)) return;
    if (view.pane === 'list') view.listScroll = view.root.querySelector('#mm-list')?.scrollTop ?? view.listScroll;
    view.selected = formKey; view.confirmed = null; view.rowFocus = 'mm-row-' + index; view.pane = 'detail';
    paintDetail(view, narrowView() ? 'mm-back-list' : view.rowFocus);
  }
  /* Owner item 3: the window returns to the limited banner (Gacha, its Limited tab) instead of the C8 calendar. */
  function toLimitedBanner() {
    close();
    const panel = document.getElementById('limited-panel');
    if (typeof G.GachaUI?.open === 'function') G.GachaUI.open();
    if (panel && typeof G.LimitedUI?.open === 'function') G.LimitedUI.open();
  }
  /* Preview 9.2, owner bug "the window refreshes about every five seconds". Everything the frame shows, as plain data:
     the rows in the order they are drawn, what each row says, the wallet, the status line and the right pane. This is the
     only thing the 500 ms tick compares. Values the window does not draw stay out of it — the ledger's shared busy flag,
     a re-read that brings the same numbers back as a new object, the ledger revision, an unlock status printed nowhere —
     so a background read or operation can no longer rebuild the frame, the list and all fourteen sprites. */
  function drawn(view, snap) {
    return {
      mode: view.mode, region: view.region, pane: view.pane, selected: view.selected,
      keys: snap.visible.map(row => row.formKey),
      labels: snap.visible.map(row => text(ownershipLabel(row))),
      names: snap.visible.map(row => text('select', formName(row))),
      closed: snap.visible.map(row => closedForm(row)),
      count: text('count', snap.count ?? '—', snap.rows?.length ?? '—'), busy: view.busy === true, narrow: narrowView(),
      wallet: walletHtml(snap), status: text(snap.status), detail: detailHtml(view, snap), footer: footerHtml(view, snap)
    };
  }
  const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => value === b[i]);
  /* 'all' = the drawn page itself changed (another mode or region, another set of forms, another viewport class, which
     bakes the sprite sizes): only that needs a new frame. 'values' = the same page with other numbers. null = nothing the
     window draws moved, so nothing is written at all. */
  function moved(shown, next) {
    if (!shown) return 'all';
    if (shown.mode !== next.mode || shown.region !== next.region || shown.narrow !== next.narrow ||
      !sameList(shown.keys, next.keys)) return 'all';
    for (const key of ['labels', 'names', 'closed']) if (!sameList(shown[key], next[key])) return 'values';
    return shown.selected !== next.selected || shown.pane !== next.pane || shown.busy !== next.busy ||
      shown.count !== next.count || shown.wallet !== next.wallet || shown.status !== next.status ||
      shown.detail !== next.detail || shown.footer !== next.footer ? 'values' : null;
  }
  /* Everything outside the list and the right pane, written only where the value moved. */
  function paintChrome(view, snap, next, shown) {
    const root = view.root, busy = String(view.busy === true);
    const frame = root.querySelector('.mm-frame');
    if (frame && frame.getAttribute('aria-busy') !== busy) frame.setAttribute('aria-busy', busy);
    const button = root.querySelector('#mm-refresh');
    if (button && button.disabled !== (view.busy === true)) button.disabled = view.busy === true;
    const count = root.querySelector('#mm-count');
    if (count && (!shown || shown.count !== next.count)) count.textContent = next.count;
    const wallet = root.querySelector('.mm-wallet');
    if (wallet && (!shown || shown.wallet !== next.wallet)) wallet.innerHTML = next.wallet;
    const status = root.querySelector('#mm-status');
    if (status && (!shown || shown.status !== next.status)) status.textContent = next.status;
    const footer = root.querySelector('#mm-footer');
    if (footer && (!shown || shown.footer !== next.footer)) { footer.innerHTML = next.footer; wireFooter(view, snap); }
  }
  /* The row band: which row is selected, what each row says, and — only when a row's ownership really moved — that one
     sprite. No row element is ever replaced here. */
  function paintRows(view, snap, next, shown) {
    const root = view.root, rows = [...root.querySelectorAll('.mm-row')];
    if (!shown || rows.length !== snap.visible.length || rows.length !== shown.keys.length) return;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], data = snap.visible[i], on = data.formKey === view.selected;
      if (row.classList.contains('is-selected') !== on) { row.classList.toggle('is-selected', on); row.setAttribute('aria-pressed', String(on)); }
      const label = row.querySelector('.mm-row-state');
      if (label && label.textContent !== next.labels[i]) label.textContent = next.labels[i];
      if (row.getAttribute('aria-label') !== next.names[i]) row.setAttribute('aria-label', next.names[i]);
      if (shown.closed[i] !== next.closed[i]) {
        const host = row.querySelector('#mm-form-' + i);
        if (host) {
          G.UI.disposeSprites(host);
          view.models = view.models.filter(item => item.host !== host && !host.contains(item.host));
          host.replaceChildren();
          model(host, data.formKey, next.closed[i], false, view);
        }
      }
    }
  }
  /* Rewrite only the nodes whose value moved: a row label, a row's accessibility name, the wallet, the status line, the
     right pane, and the silhouette of a row whose ownership really changed. No row element, no sprite and no focus is
     touched when nothing moved, which is what makes an idle window DOM-silent. */
  function patch(view, snap, next) {
    if (!live(view)) return;
    const root = view.root, aside = root.querySelector('#mm-detail'), shown = view.shown;
    paintRows(view, snap, next, shown);
    paintChrome(view, snap, next, shown);
    if (aside && shown.detail !== next.detail) {
      const scroll = aside.scrollTop, focused = aside.contains(document.activeElement) ? document.activeElement : null;
      G.UI.disposeSprites(aside);
      view.models = view.models.filter(item => !aside.contains(item.host));
      aside.innerHTML = next.detail;
      wireDetail(view, snap);
      aside.scrollTop = scroll;
      // The pane this player was working in is rebuilt: keep the keyboard on it instead of dropping focus on <body>.
      if (focused) {
        const again = document.querySelector('#' + focused.id);
        const back = root.querySelector('#mm-back-list');
        if (again && !again.disabled) again.focus({ preventScroll: true });
        else if (back) back.focus({ preventScroll: true });
      }
    }
    if (root.dataset.pane !== view.pane) root.dataset.pane = view.pane;
    view.shown = next;
  }
  /* One frame, only the moved parts of it, or nothing at all — the same decision after every read, every operation and
     every 500 ms tick. */
  function sync(view) {
    if (!live(view)) return;
    const snap = look(view), next = drawn(view, snap), change = moved(view.shown, next);
    if (!change) return;
    if (change === 'all') repaint(view); else patch(view, snap, next);
    // A frame built while the window was busy has its refresh button disabled, so focusing it was a no-op; once the
    // read is in, the dialog must hold the keyboard rather than the tile that opened it.
    if (!view.root.contains(document.activeElement)) {
      const target = view.root.querySelector(narrowView() ? (view.pane === 'detail' ? '#mm-back-list' : '#mm-special') : '#mm-refresh');
      if (target && !target.disabled) focusControl(target);
    }
  }
  async function refresh(view) {
    if (!live(view) || view.busy) return;
    view.busy = true; view.error = null; sync(view);
    try { if (!await G.MegaLedger?.refresh?.()) { if (live(view)) view.error = 'error'; } }
    catch (e) { if (live(view)) view.error = 'error'; }
    finally { view.busy = false; if (live(view)) sync(view); }
  }
  async function operate(view, action, formKey = null) {
    if (!live(view) || view.busy || G.MegaLedger?.busy) return;
    view.busy = true; view.error = null; sync(view);
    try {
      const result = await action();
      if (!live(view)) return;
      // A successful POST is not UI ownership. Only the fresh account-bound projection can confirm it.
      const fresh = await G.MegaLedger.refresh();
      if (!live(view)) return;
      if (fresh && formKey && G.MegaForms.owns(formKey) === true) view.confirmed = formKey;
      else if (!result?.ok || !fresh || formKey) view.error = pending().unresolved ? null : 'error';
    } catch (e) { if (live(view)) view.error = pending().unresolved ? null : 'error'; }
    finally { view.busy = false; if (live(view)) sync(view); }
  }
  async function open(opts = {}) {
    if (G.Coop?.restoreTerminal || G.Coop?.restoreCommitting || ['playing','riftintro'].includes(G.Game?.state)) return false;
    close();
    const root = document.createElement('section'); root.id = 'scr-mega-menu'; root.className = 'scr dim mm-screen';
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'mm-title');
    const back = opts.returnFocus && opts.returnFocus.isConnected ? opts.returnFocus : document.activeElement;
    const view = current = { root, identity: identity(), token: ++sequence, returnFocus: back, mode: 'regions', region: '', pane: 'list', listScroll: 0, rowFocus: null, selected: opts.formKey || null, stoneType: null, models: [], busy: false, error: null, confirmed: null, from: opts.from || null };
    document.body.appendChild(root);
    document.documentElement?.classList?.add('mm-reading');
    view.keys = event => keys(view, event);
    addEventListener('keydown', view.keys, true); addEventListener('pagehide', close);
    view.timer = setInterval(() => {
      if (!live(view) || ['playing','riftintro'].includes(G.Game?.state)) { if (current === view) close(); return; }
      // The window's own action owns the frame; a background read does not. Compare only what is drawn and write only
      // what moved, so an idle window runs this tick forever without touching a single node (Preview 9.2).
      if (!view.busy) sync(view);
      /* A sprite below the fold is not loading forever, it is simply not drawn yet: the sprite loop only paints what the
         viewport shows, and an ancestor's overflow clips it exactly as the observer does. Preview 9.2: count the 12 s only
         from the moment the host is really on screen, so an idle window never rewrites a caption of a row the player has
         not scrolled to (the old rule turned six such rows into "unavailable" after twelve seconds). */
      for (const item of view.models) if (item.host.dataset.asset === 'loading') {
        if (item.canvas.dataset.pixelScale) { item.host.dataset.asset = 'ready'; item.caption.textContent = ''; }
        else if (!onScreen(item.host)) item.seenAt = 0;
        else if (!item.seenAt) item.seenAt = performance.now();
        else if (performance.now() - item.seenAt > 12000) { item.host.dataset.asset = 'error'; item.caption.textContent = text('modelError'); }
      }
    }, 500);
    await refresh(view);
    return live(view);
  }
  function mountMenu() {
    if (current) close();
    // Preview 9 R2: the entry is an ordinary tile of the Other group's grid in the page itself (title, subtitle, stone
    // icon and the click are the menu's own), so nothing is mounted or removed here. Kept because js/ui/menu.js calls it
    // on init and on every open.
  }
  return { mountMenu, open, close, dispose: close };
})();
// Preview 9 (team): the limited banner's button and the Other group's tile both open the collection through
// G.MegaMenu.open(opts). opts may carry { formKey, returnFocus, from }; G.MegaMenuUI stays for older callers.
G.MegaMenu = Object.freeze({
  open: opts => G.MegaMenuUI.open(opts && typeof opts === 'object' ? opts : {}),
  close: () => G.MegaMenuUI.close(),
  dispose: () => G.MegaMenuUI.close(),
  get isOpen() { return !!document.getElementById('scr-mega-menu'); }
});
