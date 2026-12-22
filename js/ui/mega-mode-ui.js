/* Mega mode picker: a mini-Pokédex of the playable forms. G.MegaMode.choices owns eligibility and
 * G.MegaMode.admission owns the run; this window only paints, previews and confirms a form. A card click
 * never starts a run: Choose confirms the focused unlocked form, Play then starts it. */
G.MegaModeUI = (() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ICON = {
    check: '<svg class="mp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l5 5L21 5"/></svg>',
    lock: '<svg class="mp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3M5 10h14v12H5zM12 14v4"/></svg>',
    info: '<svg class="mp-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7v1"/></svg>',
    back: '<svg class="mp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4l-8 8 8 8"/></svg>',
    play: '<svg class="mp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3l14 9L7 21z"/></svg>',
    retry: '<svg class="mp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 8a9 9 0 1 0 1 7M20 2v7h-7"/></svg>'
  };
  let current = null;

  // Playable forms only. The catalogue also carries preview-only entries (a coming-soon placeholder); the picker
  // never shows them, and no species list is typed here.
  const hiddenForm = key => key === '382/f/0001' || G.MegaForms?.isHidden?.(key) === true; // fail-closed: the local key hides it even if the shared list is absent
  const catalog = () => (G.MEGA_COLLECTION_CATALOG || G.PLAYER_MEGAS || []).filter(form => !form.previewOnly && !hiddenForm(`${form.dex}/f/${form.form}`));
  const rowMap = () => {
    const rows = typeof G.MegaForms?.list === 'function' ? G.MegaForms.list({}) : null;
    return new Map((Array.isArray(rows) ? rows : []).map(row => [row.formKey, row]));
  };
  const formName = form => G.L('mega.' + form.kind, G.DEX_BY[form.dex].name);
  const art = form => G.MEGA_SCENE?.[form.dex]?.art || '';
  // The description key follows the original art name (charizard-x-owner.png -> megaPicker.desc.charizard-x), so the
  // copy map stays the one C2 translates and no species list is duplicated in code.
  const slug = form => {
    const match = /\/mega\/(?:pack2\/)?([a-z0-9-]+)-owner\.png$/.exec(art(form));
    return match ? match[1] : '';
  };
  const description = form => {
    const id = slug(form);
    if (!id) return '';
    try { return G.L('megaPicker.desc.' + id); } catch (e) { return ''; }
  };
  // Mega identity types: the pack entries carry them; the original seven name them as the scene palette and accent.
  // Base-species type order keeps the primary type first ("Fire/Dragon", not "Dragon/Fire").
  const types = form => {
    const scene = G.MEGA_SCENE?.[form.dex], pack = G.MEGA_PACK2?.byDex?.[form.dex];
    const list = pack?.types ? [...pack.types] : [...new Set([scene?.palette, scene?.accent].filter(Boolean))];
    const base = G.DEX_BY[form.dex]?.types || [];
    const order = type => { const at = base.indexOf(type); return at < 0 ? 99 : at; };
    return list.sort((a, b) => order(a) - order(b));
  };
  const regionName = id => G.Regions?.BY?.[id]?.name || '';
  const typeChips = list => list.map(type => `<span class="type" style="background:${esc(G.U.TYPE_COLOR?.[type] || '#365485')}">${esc(G.U.TYPE_NAME?.[type] || G.L('type.' + type))}</span>`).join('');

  function sprite(form, w, h, targetHeight) {
    return G.UI.spriteCanvas(form.key, w, h, { fitContent: true, targetHeight, reducedMotion: true, shadow: false, steady: true });
  }

  function stateOf(items) {
    const owned = items.filter(item => item.owned === true).length;
    return { owned, total: items.length };
  }

  function paint() {
    const view = current;
    if (!view) return;
    const dialog = view.dialog;
    const scrollTop = dialog.querySelector('.mp-grid')?.scrollTop || 0;
    const forms = catalog();
    const rows = rowMap();
    const ownership = G.MegaMode.ownership();
    const incomplete = ownership === 'unconfirmed' || ownership === 'disabled';
    const eligible = new Set(G.MegaMode.choices().map(form => form.key));
    const items = forms.map(form => ({ form, owned: eligible.has(form.key) ? true : incomplete ? null : false }));
    const byKey = new Map(items.map(item => [item.form.key, item]));
    if (!byKey.has(view.focused)) view.focused = items[0]?.form.key || null;
    if (view.chosen && byKey.get(view.chosen)?.owned !== true) view.chosen = null;
    const focused = byKey.get(view.focused) || null;
    const chosen = view.chosen ? byKey.get(view.chosen) : null;
    const unknown = incomplete && focused?.owned !== true;
    const counts = stateOf(items);
    const locked = !!focused && focused.owned !== true;
    const notice = unknown ? 'megaPicker.unconfirmedHint' : locked ? 'megaPicker.lockedHint' : chosen ? 'megaPicker.chosenHint' : 'megaPicker.flow';
    const ownLabel = item => item.owned === true ? ICON.check : item.owned === false ? ICON.lock : '?';
    const ownText = item => G.L(item.owned === true ? 'megaMenu.owned' : item.owned === false ? 'megaMenu.locked' : 'megaMenu.unknownOwnership');
    const card = item => {
      const form = item.form;
      const on = form.key === view.focused;
      const cls = 'mp-card cell' + (on ? ' focused' : '') + (item.owned === false ? ' locked' : item.owned === null ? ' unknown' : '');
      const label = G.L('megaPicker.cardLabel', formName(form), ownText(item));
      return `<button type="button" class="${cls}" data-form="${esc(form.key)}" data-focus="card:${esc(form.key)}"` +
        ` aria-pressed="${on}" aria-label="${esc(label)}">` +
        `<span class="mp-no">#${String(form.dex).padStart(3, '0')}</span>` +
        `<span class="mp-badge ${item.owned === true ? 'ok' : item.owned === null ? 'unknown' : ''}">${ownLabel(item)}</span>` +
        `<span class="mp-stage">${art(form) ? `<img class="mp-art" src="${esc(art(form))}" alt="" draggable="false" decoding="async">` : ''}` +
        `<span class="mp-sprite" data-sprite="${esc(form.key)}"></span></span>` +
        `<span class="mp-name">${esc(formName(form))}</span></button>`;
    };
    const detail = focused ? (
      `<div class="mp-detail-top"><span>${esc(G.L('megaMenu.form'))}</span>` +
      `<span class="mp-own ${unknown ? 'unknown' : focused.owned === true ? 'ok' : 'closed'}">${ownLabel(focused)} ${esc(ownText(focused))}</span></div>` +
      `<div class="mp-hero ${unknown ? 'unknown' : focused.owned === true ? '' : 'locked'}" data-hero="${esc(focused.form.key)}">` +
      `${unknown || focused.owned !== true ? `<span class="mp-hero-mark">${unknown ? '?' : ICON.lock}</span>` : ''}</div>` +
      `<h3 class="mp-title">${esc(formName(focused.form))}</h3>` +
      `<div class="mp-meta"><span class="mp-types">${typeChips(types(focused.form))}</span>` +
      `<span class="mp-region">${esc(G.L('pc.gen'))}: ${esc(regionName(rows.get(focused.form.key)?.regionId))}</span></div>` +
      `<p class="mp-desc ${unknown ? 'alert' : ''}">${esc(unknown ? G.L('megaPicker.unconfirmedBody') : description(focused.form))}</p>` +
      `<button type="button" id="mp-choose" data-focus="choose" class="btn ${chosen ? 'selected' : 'gold'} mp-choose"${unknown ? '' : focused.owned !== true || chosen ? ' disabled' : ''}>` +
      `${unknown ? ICON.retry + ' ' + esc(G.L('megaPicker.retry')) : chosen ? ICON.check + ' ' + esc(G.L('first.selected')) : esc(G.L('html.1c4c8859ae'))}</button>`
    ) : '';
    const status = unknown ? esc(G.L('megaPicker.unavailable'))
      : chosen ? `${ICON.check}<span>${esc(G.L('megaPicker.selection'))}:</span> <b>${esc(formName(chosen.form))}</b>`
      : esc(G.L('megaPicker.none'));
    const playable = !!chosen && !unknown && !view.busy;
    dialog.innerHTML =
      `<header class="mp-head"><img class="mp-dex" src="assets/ui/menu-dex.png" alt="" aria-hidden="true">` +
      `<div><p class="mp-eyebrow">${esc(G.L('megaMode.title'))}</p><h2 id="mega-mode-title">${esc(G.L('dex.megaForms'))}</h2></div>` +
      `<p class="mp-sub">${esc(G.L('megaMode.subtitle'))}</p></header>` +
      `<p class="mp-notice${unknown ? ' error' : ''}"${unknown ? ' role="alert"' : ''}>${ICON.info}${esc(G.L(notice))}</p>` +
      `<div class="mp-body"><section class="mp-catalog" aria-label="${esc(G.L('dex.megaForms'))}">` +
      `<div class="mp-bar"><span class="mp-filter">${esc(G.L('megaMenu.all'))}</span>` +
      `<span class="mp-count">${esc(incomplete ? G.L('megaMenu.unknownOwnership') : G.L('megaPicker.count', counts.owned, counts.total))}</span></div>` +
      `<div class="mp-grid">${items.map(card).join('')}</div></section>` +
      `<aside class="mp-detail panel" aria-label="${esc(focused ? formName(focused.form) : G.L('megaMenu.form'))}">${detail}</aside></div>` +
      `<footer class="mp-foot"><button type="button" id="mp-back" data-focus="back" class="btn mp-back">${ICON.back} ${esc(G.L('megaMode.back'))}</button>` +
      `<div class="mp-status" role="status">${status}</div>` +
      `<button type="button" id="mp-play" data-focus="play" class="btn mp-play${playable ? ' gold' : ''}"${playable ? '' : ' disabled'}>${ICON.play} ${esc(G.L('html.06d92aef37'))}</button></footer>`;
    for (const host of dialog.querySelectorAll('[data-sprite]')) {
      const item = byKey.get(host.dataset.sprite);
      if (item) host.appendChild(sprite(item.form, 40, 46, 34));
    }
    const hero = dialog.querySelector('[data-hero]');
    if (hero) {
      const item = byKey.get(hero.dataset.hero);
      if (item) hero.appendChild(sprite(item.form, 112, 122, 112));
    }
    dialog.querySelectorAll('.mp-card').forEach(cardEl => {
      cardEl.onclick = () => {
        const key = cardEl.dataset.form;
        if (view.focused !== key) { view.focused = key; view.chosen = null; }
        view.focusKey = 'card:' + key;
        paint();
      };
    });
    const choose = dialog.querySelector('#mp-choose');
    if (choose) choose.onclick = () => {
      if (unknown) { retry(); return; }
      if (!focused || focused.owned !== true || chosen) return;
      view.chosen = focused.form.key; view.focusKey = 'play';
      paint();
    };
    dialog.querySelector('#mp-back').onclick = () => close();
    const play = dialog.querySelector('#mp-play');
    play.onclick = () => {
      const item = view.chosen ? byKey.get(view.chosen) : null;
      if (!item || item.owned !== true || unknown || view.busy) return;
      const start = () => {
        if (current !== view || view.chosen !== item.form.key) return;
        try { G.Game.startRun(null, { megaMode: { dex: item.form.dex } }); close(); }
        catch (error) { console.error('[Mega mode] start failed', error); paint(); G.UI.toast(G.L('megaMode.unavailable')); }
      };
      const refresh = G.MegaMode.refreshRegionProof?.(item.form.dex);
      if (!refresh) return start();
      view.busy = true;
      play.disabled = true;
      return refresh.then(confirmed => {
        view.busy = false;
        if (current !== view) return;
        if (confirmed) start();
        else G.UI.toast(G.L('megaMode.unavailable'));
        if (current === view) paint();
      });
    };
    const target = dialog.querySelector(`[data-focus="${view.focusKey || 'card:' + view.focused}"]`) ||
      dialog.querySelector(`[data-form="${view.focused}"]`) || dialog.querySelector('#mp-play');
    const grid = dialog.querySelector('.mp-grid');
    if (grid) grid.scrollTop = scrollTop;
    target?.focus({ preventScroll: true });
    if (target?.classList?.contains('mp-card')) target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  async function retry() {
    const view = current;
    if (!view || view.busy) return;
    view.busy = true; paint();
    try { await Promise.all([G.MegaLedger?.refresh?.(), G.MegaMode.refreshRegionProof?.()]); } catch (e) { /* ownership stays unconfirmed */ }
    view.busy = false;
    if (current === view) { view.focusKey = 'choose'; paint(); }
  }

  function close() {
    const view = current;
    if (!view) return;
    current = null;
    if (view.dialog.open) { try { view.dialog.close(); } catch (error) { /* already closed */ } }
    G.UI.disposeSprites(view.dialog);
    view.dialog.remove();
    document.getElementById('mega-mode-entry')?.focus();
  }

  function open() {
    if (!G.MegaMode.enabled() || G.Game.state !== 'ui') return;
    const previous = document.getElementById('mega-mode-dialog');
    if (previous) { G.UI.disposeSprites(previous); previous.remove(); }
    const dialog = document.createElement('dialog');
    dialog.id = 'mega-mode-dialog'; dialog.className = 'panel mega-picker';
    dialog.setAttribute('aria-labelledby', 'mega-mode-title');
    dialog.onclose = () => { if (current?.dialog === dialog) close(); };
    // Grid navigation: arrows move the focus inside the five-column catalogue; Enter/Space are the native card click.
    dialog.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code)) return;
      const cards = [...dialog.querySelectorAll('.mp-card')];
      const at = cards.indexOf(document.activeElement);
      if (at < 0) return;
      event.preventDefault();
      const columns = cards.filter(card => card.offsetTop === cards[0].offsetTop).length || 5;
      const step = event.code === 'ArrowLeft' ? -1 : event.code === 'ArrowRight' ? 1 : event.code === 'ArrowUp' ? -columns : columns;
      const target = cards[Math.max(0, Math.min(cards.length - 1, at + step))];
      target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    });
    document.body.appendChild(dialog);
    current = { dialog, focused: catalog()[0]?.key || null, chosen: null, focusKey: null, busy: false };
    dialog.showModal();
    const view = current;
    const refresh = G.MegaMode.refreshRegionProof?.();
    paint();
    return refresh?.then(() => { if (current === view) paint(); });
  }

  function mountMenu() {
    const entry = document.getElementById('mega-mode-entry');
    if (!entry) return;
    entry.hidden = !G.MegaMode.enabled();
    // The mode tile replaces the stand-in universal stone only while the mode is enabled. With the flag off the page
    // keeps the stone it already had, so no new art is requested or decoded (VFX Mega-mode art package, README).
    const art = entry.querySelector('.mi-ico img');
    if (art) {
      const wanted = G.MegaMode.enabled() ? 'assets/mega-mode/mega-mode-tile-24.png' : 'assets/mega/stones/universal-32.png';
      const current = typeof art.getAttribute === 'function' ? art.getAttribute('src') : art.src;
      if (current !== wanted) art.src = wanted;
    }
    entry.querySelector('.mg-label').textContent = G.L('megaMode.title');
    entry.querySelector('.mg-sub').textContent = G.L('megaMode.subtitle');
    const badge = entry.querySelector('.mg-test');
    if (badge) badge.textContent = G.L('modeSelect.megaTest');
    entry.onclick = open;
  }
  return { open, mountMenu };
})();
