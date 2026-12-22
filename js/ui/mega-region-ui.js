/* Mega access A2 UI (spec sections 6 and 9.5). Two pieces, both empty while their flag is off:
 *  - render(): the Mega Stones strip under the region banner's pity lines (js/ui/gacha-ui.js refresh): owned/pool badge,
 *    target select, pity line, stored stones with a "Use stone" button (preview, confirm, server spend), and an (i) panel with the approved rates and the
 *    pool with owned/coming marks. States: hidden (flag off, or no ready form in the region), filled, all owned, error.
 *  - levelHtml(): the level bar in the Mega collection card (js/ui/mega-menu-ui.js detailHtml). States: locked (not
 *    owned: no bar), 0/5, partial, max, and error (unreadable level data: no bar, no action).
 * There is no loading state: the pool and the drops live in the save, which is already loaded when the banner paints.
 * All text comes from the English dictionary (js/data/lang-en-mega-region.js). */
G.MegaRegionUI = (() => {
  const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const cfg = () => G.MEGA_REGION_POOLS;
  function formName(key) {
    const dex = parseInt(key, 10), m = (G.MEGAS || []).find(f => f.key === key) || (G.PLAYER_MEGAS || []).find(f => f.key === key);
    const base = G.DEX_BY?.[dex]?.name || String(dex);
    return G.L(m?.kind === 'megaX' ? 'megaRegion.formX' : m?.kind === 'megaY' ? 'megaRegion.formY' : m?.kind === 'primal' ? 'megaRegion.formPrimal' : 'megaRegion.form', base);
  }
  const ownedKey = (save, key) => G.MegaRegion.ownedForms(save).has(key) || G.MegaForms?.owns?.(key) === true;
  const readable = save => save.megaRegion === undefined || (isMap(save.megaRegion) &&
    ['stones', 'receipts'].every(k => save.megaRegion[k] === undefined || isMap(save.megaRegion[k])));

  /* Strip state for one generation banner, or null when nothing is shown. Pure; exported for tests. */
  function state(save, gen) {
    if (G.MegaRegionClient?.on?.() !== true) return null;
    // 1.46 banner Mega: gen 'limited' is the Limited banner's strip, shown only with MEGA_LIMITED_DROPS on (signed in).
    if (gen === 'limited' && G.MegaRegionClient.limitedServer?.() !== true) return null;
    const region = gen === 'limited' ? 'limited' : G.MegaRegion.regionOfGen(gen);
    const open = !!region && G.MegaRegionClient.openFor?.(region) === true, pool = region ? G.MegaRegion.pool(region, undefined, open) : [];
    if (!pool.length) {
      // Owner answers 17.11: Galar keeps its banner with no Mega section (empty list); Alola/Paldea show their listed
      // forms as "Coming soon" with silhouettes of existing sprites (Q5). Nothing here can drop or be spent.
      const soon = region ? G.MegaRegion.coming(region) : [];
      return cfg()?.open?.bossFormsDisplay === 'comingShadow' && soon.length ? { kind: 'comingSoon', region, coming: soon } : null;
    }
    // Guest or signed out (MAIN 17.11): the panel with a sign-in line and button; no target, stones or actions.
    if (G.MegaRegionClient.collects?.() !== true) return { kind: 'guest', region };
    if (!readable(save)) return { kind: 'error', region };
    const owned = pool.filter(k => ownedKey(save, k));
    const stored = G.MegaRegion.storedStones(save).filter(s => s.region === region);
    // A stored stone is usable when the server would spend it now (G.MegaRegionClient.preview: dry run on a copy).
    // Wallet accounts (A2_SERVER_WALLET) spend through the wallet transaction only; until it carries spends, none here.
    const usable = stored.filter(s => G.MegaRegionClient.preview(s.id) !== null);
    return { kind: owned.length === pool.length ? 'allOwned' : 'filled', region, pool, coming: G.MegaRegion.coming(region),
      owned, target: limitedTarget(save, region, pool) ?? G.MegaRegion.target(save, region, undefined, open),
      pityLeft: region === 'limited' ? limitedPity(save, pool) : G.MegaRegion.pityLeft(save, region, open),
      stored: stored.length, usable: usable.map(s => s.id), levels: G.MegaRegionClient.levelsOn(), ...(open ? { open: true, rates: G.MegaRegion.rates(region, true) } : {}) };
  }

  /* Limited: the target is the banner's selected Mega (G.Limited.selected), never a second picker. */
  function limitedTarget(save, region, pool) {
    if (region !== 'limited') return null;
    const key = G.Limited?.selected?.(save)?.key;
    return typeof key === 'string' && pool.includes(key) ? key : null;
  }
  function limitedPity(save, pool) {
    if (!limitedTarget(save, 'limited', pool)) return null;
    const miss = save?.megaRegion?.miss?.limited;
    return Math.max(1, G.MegaRegion.rates('limited', true).targetPityMisses + 1 - (Number.isSafeInteger(miss) && miss >= 0 ? miss : 0));
  }
  /* 1.46 lines of a banner whose new flag is on ('' otherwise, so a flag-off strip is unchanged). */
  function bannerLines(st) {
    if (!st.open) return { head: '', info: '', found: '' };
    const p = k => `<p class="mr-line">${esc(G.L(k))}</p>`, lim = st.region === 'limited', L = G.LIMITED_MEGA;
    const head = lim ? p('megaBanner.limitedRoll') + `<p class="mr-line">${esc(G.L('megaBanner.limitedTarget'))}${st.target ? ' ' + esc(formName(st.target)) : ''}</p>`
      : p('megaBanner.openPool') + (st.coming.length ? p('megaBanner.openPoolSoon') : '');
    const info = (lim && L ? `<p>${esc(G.L('megaBanner.limitedRewards', L.guarantee, L.shinyGuarantee, L.universalStone))}</p>` : '') +
      ['megaBanner.flatChance', 'megaBanner.ownPity', 'megaBanner.extraItem', 'megaBanner.otherGuarantees', 'megaBanner.ownedOnly'].map(k => `<p>${esc(G.L(k))}</p>`).join('');
    // Stored stones of this banner name where they were found (open-pool forms come from other regions).
    const name = lim ? G.L('limited.title') : (G.Regions?.BY?.[st.region]?.name || st.region);
    const found = st.stored ? `<p class="mr-line">${esc(G.L('megaBanner.foundOn', name))}</p>` : '';
    return { head, info, found };
  }
  function stripHtml(st, disabled) {
    if (st.kind === 'guest') return `<div class="mr-head">${esc(G.L('megaRegion.title'))}</div><p class="mr-line">${esc(G.L('megaRegion.signIn'))}</p>
      <button type="button" class="btn mr-signin" data-mr-signin="1">${esc(G.L('megaRegion.signInButton'))}</button>`;
    if (st.kind === 'comingSoon') return `<div class="mr-head">${esc(G.L('megaRegion.title'))}</div><p class="mr-line">${esc(G.L('megaRegion.comingSoon'))}</p>
      <ul class="mr-shadows">${st.coming.map(k => `<li class="mr-shadow" data-mr-dex="${parseInt(k, 10)}"><span>${esc(G.L('megaRegion.comingSoonForm'))}</span></li>`).join('')}</ul>`;
    if (st.kind === 'error') return `<div class="mr-head">${esc(G.L('megaRegion.title'))}</div><p class="mr-line mr-error" role="alert">${esc(G.L('megaRegion.error'))}</p>`;
    const c = st.rates ? { ...cfg(), ...st.rates } : cfg(), dot = st.usable.length ? '<span class="mr-dot" aria-hidden="true"></span>' : '';
    const extra = bannerLines(st), label = st.open ? 'megaBanner.infoLabel' : 'megaRegion.infoLabel';
    const pick = st.region === 'limited' ? '' : null;
    const opts = [`<option value=""${st.target ? '' : ' selected'}>${esc(G.L('megaRegion.noTarget'))}</option>`]
      .concat(st.pool.map(k => `<option value="${esc(k)}"${st.target === k ? ' selected' : ''}>${esc(formName(k))}${st.owned.includes(k) ? ' ✓' : ''}</option>`)).join('');
    const pity = st.target ? G.L('megaRegion.pity', st.pityLeft) : G.L('megaRegion.pickTarget', Math.round(c.targetShare * 100));
    const done = st.kind === 'allOwned' ? `<p class="mr-line">${esc(G.L(st.levels ? 'megaRegion.allOwnedLevels' : 'megaRegion.allOwnedKept'))}</p>` : '';
    const stored = st.stored ? `<p class="mr-line">${esc(G.L('megaRegion.stored', st.stored))}${st.usable.length ?
      ` <button type="button" class="btn mr-use" data-mr-use="${esc(st.usable[0])}"${disabled ? ' disabled' : ''}>${esc(G.L('megaRegion.useStone'))}</button>` : ''}</p>` : '';
    const list = st.pool.map(k => `<li>${esc(formName(k))} — ${esc(G.L(st.owned.includes(k) ? 'megaRegion.owned' : 'megaRegion.notOwned'))}</li>`)
      .concat(st.coming.map(k => `<li class="mr-coming">${esc(formName(k))} — ${esc(G.L('megaRegion.coming'))}</li>`)).join('');
    return `<div class="mr-head">${dot}${esc(G.L('megaRegion.title'))} <span class="mr-count">${esc(G.L('megaRegion.ownedCount', st.owned.length, st.pool.length))}</span></div>
      ${extra.head}${pick ?? `<label class="mr-line">${esc(G.L('megaRegion.target'))} <select class="mr-target"${disabled ? ' disabled' : ''}>${opts}</select></label>`}
      <p class="mr-line">${esc(pity)}</p>${done}${stored}${extra.found || ''}
      <details class="mr-info"><summary aria-label="${esc(G.L(label))}">i</summary>${extra.info}
        <p>${esc(G.L('megaRegion.rateDrop', c.dropOneIn))}</p><p>${esc(G.L('megaRegion.rateShiny', c.shinyOneIn))}</p>
        <p>${esc(G.L('megaRegion.rateTarget', Math.round(c.targetShare * 100), c.targetPityMisses))}</p>
        <p>${esc(G.L('megaRegion.rateTen'))}</p>
        <p>${esc(G.L(st.levels ? 'megaRegion.rateLevel' : 'megaRegion.rateLevelOff', c.levelMax, Math.round(c.levelDamage * 100), Math.round(c.levelHp * 100)))}</p>
        <ul class="mr-pool">${list}</ul></details>`;
  }

  /* Paint (or remove) the strip after `anchor`. `act(change)` runs a save change under the banner's own guards and
   * commits it once (gacha-ui.js). Off: removes nothing that was never created and creates nothing. */
  function render(anchor, save, gen, disabled, act) {
    const stripId = gen === 'limited' ? 'mega-region-strip-limited' : 'mega-region-strip';
    const old = document.getElementById(stripId);
    const st = state(save, gen);
    if (!st) { if (old) old.remove(); return null; }
    const box = old || document.createElement('div');
    box.id = stripId; box.className = 'mr-strip';
    box.innerHTML = stripHtml(st, disabled);
    const pending=G.MegaRegionClient.walletMode?.()?G.MegaRegionClient.pending():[];
    if (pending.length) {
      const cancelable=pending.find(e=>e.state==='queued');
      box.innerHTML+=`<p class="mr-line">${esc(G.L('megaRegion.queueCount',pending.length))}</p><button type="button" class="btn" data-mr-retry="1">${esc(G.L('megaRegion.queueRetry'))}</button>${cancelable?`<button type="button" class="btn" data-mr-cancel="${esc(cancelable.id)}">${esc(G.L('megaRegion.queueCancel'))}</button>`:''}`;
      box.querySelector('[data-mr-retry]').onclick=()=>G.GachaUI.resumeRegionDraw();
      const cancel=box.querySelector('[data-mr-cancel]');
      if(cancel)cancel.onclick=async()=>{await G.MegaRegionClient.cancel(cancel.dataset.mrCancel);G.GachaUI.refresh();};
    }
    if (!old) anchor.after(box);
    // Silhouettes: the existing base-species sprite, painted black by css (.mr-shadow canvas). No new art.
    for (const li of box.querySelectorAll('.mr-shadow')) {
      const dex = Number(li.dataset?.mrDex ?? li.getAttribute?.('data-mr-dex'));
      if (Number.isSafeInteger(dex) && G.UI?.spriteCanvas) li.appendChild(G.UI.spriteCanvas(dex, 48, 48, { scale: 1 }));
    }
    const select = box.querySelector('.mr-target');
    if (select) select.onchange = G.MegaRegionClient.walletMode?.() ? async()=>{
      const r=await G.MegaRegionClient.setTarget(gen,select.value||null);
      if(!r?.ok)G.UI.toast(G.L('megaRegion.pullFailed'));
      G.GachaUI.refresh();
    } : () => act(() => G.MegaRegion.setTarget(save, st.region, select.value || null, st.open === true));
    // Sign-in opens the existing login flow (js/game.js G.Flow.toLogin, as js/ui/settings-ui.js does).
    const signIn = box.querySelector('[data-mr-signin]');
    if (signIn) signIn.onclick = () => G.Flow?.toLogin?.();
    // 1.46: the server spends the stone (G.MegaRegionClient.spend). The player first sees the species, variant and outcome
    // and confirms; the overflow dust at the level cap is named with its amount. Cancel or a refusal changes nothing.
    const use = box.querySelector('[data-mr-use]');
    if (use) use.onclick = async () => {
      const id = use.dataset.mrUse ?? use.getAttribute?.('data-mr-use'), p = G.MegaRegionClient.preview(id);
      if (use.disabled || !p) return;
      const name = formName(p.form), next = G.MegaRegion.level(G.DB.save, p.form, false) + 1;
      const ask = p.use === 'dust' ? G.L('megaRegion.confirm.dust', name, p.dust) : p.use === 'level' ? G.L('megaRegion.confirm.level', name, next) :
        G.L(p.use === 'shiny' ? 'megaRegion.confirm.shiny' : 'megaRegion.confirm.unlock', name);
      if (!confirm(ask)) return;
      use.disabled = true;
      const r = await G.MegaRegionClient.spend(id);
      G.UI?.toast?.(r.ok ? (p.use === 'dust' ? G.L('megaRegion.use.dust', p.dust) : G.L('megaRegion.use.' + p.use)) : G.L('megaRegion.spendFailed'));
      render(anchor, G.DB.save, gen, disabled, act);
    };
    return st;
  }

  /* Level bar for an owned form in the collection card; '' when MEGA_LEVELS is off, the form is locked, or the level
   * data cannot be read. */
  function levelHtml(row, owned) {
    if (G.MegaRegionClient?.levelsOn?.() !== true || !row || owned !== true) return '';
    const save = G.DB?.save;
    if (!save || (save.megaLevel !== undefined && !isMap(save.megaLevel))) return '';
    const old = G.MegaRegionClient.oldOn?.() === true, c = cfg(), lv = G.MegaRegion.level(save, row.formKey, old);
    const spare = old ? G.MegaRegionClient.oldStonesFor(save, row.formKey) : [];
    const segs = Array.from({ length: c.levelMax }, (_, i) => `<span class="mr-seg${i < lv ? ' on' : ''}"></span>`).join('');
    const note = lv >= c.levelMax ? G.L('megaRegion.levelMax') : lv === 0 ? G.L('megaRegion.levelZero') : '';
    return `<div class="mr-level" role="group" aria-label="${esc(G.L('megaRegion.levelLabel', lv, c.levelMax))}">
      <div class="mr-level-head">${esc(G.L('megaRegion.levelLabel', lv, c.levelMax))}</div><div class="mr-bar">${segs}</div>
      <p class="mm-help">${esc(G.L('megaRegion.levelBonus', Math.round(lv * c.levelDamage * 100), Math.round(lv * c.levelHp * 100)))}</p>
      ${note ? `<p class="mm-help">${esc(note)}</p>` : ''}${spare.length ? `<button type="button" class="btn mr-oldlevel" id="mr-oldlevel" data-mr-old="${esc(spare[0].id)}">${esc(G.L('megaRegion.oldLevel', spare.length))}</button>` : ''}</div>`;
  }
  /* Collection card: wire the "level up with a stored stone" button, when levelHtml drew one. One commit per spend. */
  function wireLevel(root, row, repaint) {
    const btn = root?.querySelector?.('#mr-oldlevel');
    if (!btn || !row) return;
    btn.onclick = () => {
      if (btn.disabled || !G.MegaRegionClient.levelWithOldStone(btn.dataset.mrOld, row.formKey)) return;
      G.DB.commit(true);
      G.UI?.toast?.(G.L('megaRegion.use.level'));
      repaint();
    };
  }
  return Object.freeze({ state, render, levelHtml, wireLevel, formName });
})();
