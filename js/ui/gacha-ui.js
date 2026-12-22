/* Generation-specific gacha banners and reveal animation. Probability, pity, shiny and duplicate logic lives in systems/gacha.js. */
G.GachaUI = (() => {
  const $ = G.UI.$;
  let busy = false;
  let gen = 1;
  let pendingSave = null;
  const warnings = [];

  // This is a presentation latch, never a saved snapshot or a persistence/identity primitive.
  function captureOwner() {
    const db = G.DB, save = db.save;
    const signedIn = !!(G.Cloud && G.Cloud.signedIn);
    let account = null;
    try { account = db.mode === 'cloud' ? db.fb && db.fb.uid : signedIn && G.Server && G.Server.historyKey ? G.Server.historyKey() : null; } catch (e) { /* Identity remains unproven. */ }
    return { db, save, line: save && save.created, mode: db.mode, guest: db.guest, signedIn, account };
  }
  function sameOwner(a, b) {
    return a.db === b.db && a.save === b.save && a.line === b.line && a.mode === b.mode && a.guest === b.guest &&
      a.signedIn === b.signedIn && !(a.account && b.account && a.account !== b.account);
  }
  function progress(save) {
    if (!save || typeof save !== 'object') return null;
    const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
    const { updated, base, ...rest } = save;
    return JSON.stringify(sorted(rest));
  }
  function pending() {
    if (!pendingSave) return false;
    const now = captureOwner();
    if (!sameOwner(pendingSave.owner, now)) pendingSave = null;
    else {
      // Only read the current identity and current save. Never commit/replay the old pull to recover it.
      try {
        const identified = now.mode === 'cloud' ? !!now.account : !now.signedIn || !!now.account;
        const stored = G.DB.storedCopy;
        if (identified && !G.DB.foreign && stored && progress(stored) === progress(now.save)) pendingSave = null;
      } catch (e) { /* Keep the unresolved pull paused when the read cannot prove recovery. */ }
    }
    return !!pendingSave;
  }
  // The cloud refused this save for the rest of the page (js/core/cloud.js: update required). A pull would spend
  // tickets on progress that cannot reach the account, so pulls wait before anything is rolled or debited.
  const REFUSED = 'cloud.st.updateRequired';
  const cloudRefused = () => !!(G.Cloud && G.Cloud.signedIn && G.Cloud.status === 'update-required');
  function showSaveState() {
    const blocked = pending() || cloudRefused();
    if (blocked && !warnings.length) {
      for (const [anchor, id] of [['gacha-tickets', 'gacha-save-warning'], ['pull-results', 'pull-save-warning']]) {
        const p = document.createElement('p');
        p.id = id; p.className = 'sub'; p.setAttribute('role', 'status'); p.setAttribute('aria-live', 'polite');
        if (anchor === 'pull-results') $(anchor).before(p); else $(anchor).after(p);
        warnings.push(p);
      }
    }
    for (const p of warnings) { p.hidden = !blocked; p.textContent = blocked ? G.L(pendingSave ? pendingSave.key : REFUSED) : ''; }
    return blocked;
  }
  function retireForeignReveal() {
    if (!resultOwner || sameOwner(resultOwner, captureOwner())) return;
    const old = reveal; reveal = null;
    resultOwner = null;
    G.Slots.stop(); if (old && old.wake) old.wake();
    $('pull-results').innerHTML = ''; clearEffects(); clearMegaDrops(); $('pull-fx').classList.add('hidden'); busy = false;
  }
  /* Whether a save edit may be written now: the same guard the ordinary target choice uses. A choice or a target
   * change made in a held or foreign tab would land in another copy and reach `owned` only through a merge. */
  function spendBlocked(save) {
    if (busy) return true;
    if (showSaveState()) return true;
    const db = G.DB || {};
    return !!(db.foreign || db.heldTab || (save && db.save !== save));
  }
  /* Pure presentation preparation; no batch execution or currency mutation. */
  function summarizeBatch(results) {
    return {
      newCount: results.filter(r => r.isNew).length,
      shinyCount: results.filter(r => r.shiny).length,
      coins: results.reduce((sum, r) => sum + (r.refund || 0), 0),
      cards: results.slice().sort((a, b) => b.rarity - a.rarity)
    };
  }
  let reveal = null;
  let resultOwner = null;
  let skipButton = null;

  function init() {
    $('pull-1').onclick = () => pull(1);
    $('pull-10').onclick = () => pull(10, 't1');
    $('pull-10b').onclick = () => pull(10, 't10');
    $('pull-close').onclick = close;
    let batchAnchor = $('pull-10b');
    for (const [id, use, icon, cost] of [['pull-100', 't1', 'ticket', 100], ['pull-100b', 't10', 'ticket10', 10]]) {
      if ($(id)) continue;
      const button = document.createElement('button');
      button.id = id;
      button.type = 'button';
      button.className = 'btn';
      button.innerHTML = `<span data-i18n="gacha.batch100">${G.L('gacha.batch100')}</span> · ${G.Icons.html(icon, 18)} ${cost}`;
      button.onclick = () => pull(100, use);
      batchAnchor.after(button);
      batchAnchor = button;
    }
    if (!skipButton) {
      skipButton = document.createElement('button');
      skipButton.id = 'pull-skip';
      skipButton.type = 'button';
      skipButton.className = 'btn gold hidden';
      skipButton.dataset.i18n = 'eco.skip';
      skipButton.textContent = G.L('eco.skip');
      skipButton.onclick = skip;
      $('pull-close').before(skipButton);
      addEventListener('keydown', e => {
        if ((e.code === 'Escape' || e.key === 'Escape') && !e.repeat && skip()) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }, true);
    }

    const tabs = $('gacha-gens');
    G.Gacha.BANNERS.forEach(b => {
      const t = document.createElement('button');
      t.className = 'gen-tab';
      t.dataset.gen = b.gen;
      t.innerHTML = G.L('ui.e72111e7be', b.name, b.gen);
      // A region tab is a banner switch, not a second layer: close the Limited scene first so its panel cannot
      // stay over the selected region (owner bug 08.11; the panel used to remain after this click).
      t.onclick = () => {
        gen = b.gen;
        if (G.LimitedUI && G.LimitedUI.isOpen && G.LimitedUI.isOpen()) G.LimitedUI.close();
        else refresh();
      };
      tabs.appendChild(t);
    });
    if (G.LimitedUI) G.LimitedUI.mount();
  }

  function open() {
    if (!G.PROTO.gacha) return;
    G.UI.show('scr-gacha', true);
    G.FXSheets?.preload('beam3', 'beam4', 'beam5');
    refresh();
    if (G.MegaRegionClient?.walletMode?.() && G.MegaRegionClient.pending().length) void resumeRegionDraw();
  }

  function refresh() {
    retireForeignReveal();
    const s = G.DB.save;
    const banner = G.Gacha.BANNERS[gen - 1];
    // The limited banner has its own tab (`.lm-tab`, no data-gen): it is never a locked region and never the
    // region selection, so the two loops below skip it and a region tab is not highlighted while it is open.
    const limited = !!(G.LimitedUI && G.LimitedUI.isOpen && G.LimitedUI.isOpen());
    document.querySelectorAll('#gacha-gens .gen-tab').forEach(t => {
      if (t.classList.contains('lm-tab')) return;
      t.classList.toggle('on', !limited && +t.dataset.gen === gen);
    });
    // R16: banners open with their region.
    const open = G.Regions.genOpen(gen, s);
    document.querySelectorAll('#gacha-gens .gen-tab').forEach(t => {
      if (t.classList.contains('lm-tab')) return;
      t.classList.toggle('locked', !G.Regions.genOpen(+t.dataset.gen, s));
    });
    $('banner').classList.toggle('locked', !open);
    let lock = $('banner-lock');
    if (!lock) { lock = document.createElement('p'); lock.id = 'banner-lock'; lock.className = 'banner-lock'; $('banner').insertBefore(lock, $('gacha-feat')); }
    const need = G.Regions.need(G.Regions.ALL[gen - 1].id);
    lock.classList.toggle('hidden', open);
    // 1.1a: a closed region's banner says "Coming soon" instead of the unlock condition.
    lock.innerHTML = open ? '' : G.Regions.soon(G.Regions.ALL[gen - 1].id) ? '<span class="lock-ic"></span> ' + G.L('regions.soon')
      : !need ? '' : '<span class="lock-ic"></span> ' + G.L('gacha.locked', G.Regions.ALL[gen - 1].name, need.level, need.prev.name);

    const all = G.DEX.filter(p => p.gen === gen);
    const owned = all.filter(p => s.owned[p.dex]).length;
    const shinies = all.filter(p => s.shiny && s.shiny[p.dex]).length;
    const [c1, c2, c3] = banner.color;
    $('banner').style.background =
      `radial-gradient(circle at 80% 30%, rgba(255,210,63,.3), transparent 45%),
       radial-gradient(circle at 15% 80%, rgba(196,123,255,.3), transparent 50%),
       linear-gradient(135deg, ${c1}, ${c2} 55%, ${c3})`;
    $('banner-title').textContent = banner.name + G.L('ui.2f9947f16d');
    $('banner-desc').textContent = G.L('ui.6d422f69e1', all.length, gen);
    $('gacha-owned').innerHTML = G.L('ui.9eef1a7dfc', owned, all.length) +
      (shinies ? G.Icons.html('shiny', 12) + G.L('collection.shinies',shinies) : '');

    const feat = $('gacha-feat');
    feat.innerHTML = '';
    for (const dex of G.Gacha.featured(gen)) {
      feat.appendChild(G.UI.spriteCanvas(dex, 170, 190, { lively: true, scale: 2, dir: 1 }));
    }

    const pity = (s.pity && s.pity[gen]) || 0;
    $('gacha-pity').textContent = G.L('ui.f4aad01db3', banner.name, pity, G.Gacha.PITY_5);
    // 1.15b: new-species guarantee line under the five-star pity line.
    let fresh = $('gacha-fresh');
    if (!fresh) { fresh = document.createElement('p'); fresh.id = 'gacha-fresh'; fresh.className = $('gacha-pity').className; $('gacha-pity').after(fresh); }
    const left = G.Gacha.freshLeft(s, gen);
    fresh.textContent = left ? G.L('gacha.freshIn', left) : G.L('gacha.complete');
    // 1.2 art: the new-species badge before the line (assets/ui/badge-new-species.png; none when the file is missing).
    const badge = G.ItemIcons ? G.ItemIcons.uiHtml('badge-new-species', 16) : '';
    if (badge) fresh.insertAdjacentHTML('afterbegin', badge + ' ');

    $('gacha-rates').innerHTML = G.L('ui.7d2d2205ec') + G.Gacha.RATES.slice().reverse().map(([r, w]) => `
      <div><span style="color:${G.Gacha.RARITY_COLOR[r]}">${G.UI.stars(r, 10)} ${G.Gacha.RARITY_NAME[r]}</span>
      <span>${w}% · ${G.Gacha.pool(r, gen).length}</span></div>`).join('') +
      G.L('ui.b826d5a2f2', G.Icons.html('shiny', 12), G.Gacha.PITY_5);

    const t = s.tickets;
    $('cost-1').innerHTML = `${G.Icons.html('ticket', 18)} 1`;
    $('cost-10').innerHTML = `${G.Icons.html('ticket', 18)} 10`;
    $('cost-10b').innerHTML = `${G.Icons.html('ticket10', 18)} 1`;
    refreshBalance();
    const blocked = showSaveState();
    if (G.GachaTargetUI) G.GachaTargetUI.render(fresh, s, gen,
      busy || blocked || !open || G.DB.foreign || G.DB.heldTab, async dex => {
        if (busy || showSaveState() || G.DB.foreign || G.DB.heldTab || G.DB.save !== s) return;
        if (G.MegaRegionClient?.walletMode?.()) {
          busy=true;
          try { const r=await G.MegaRegionClient.setTarget(gen,dex,'ordinary');if(!r?.ok)G.UI.toast(G.L('megaRegion.pullFailed')); }
          finally {busy=false;refresh();}
          return;
        }
        if (!G.Gacha.setTarget(s, gen, dex)) return;
        const owner = captureOwner();
        let committed, threw = false;
        try { committed = G.DB.commit(true); } catch (e) { threw = true; }
        const persistent = owner.guest === false && ['local', 'cloud'].includes(owner.mode);
        if (committed === 'held' || (persistent && (threw || committed === false))) {
          pendingSave = { owner, key: committed === 'held' ? 'gacha.saveHeld' : 'gacha.savePending' };
          G.UI.toast(G.L(pendingSave.key));
        }
        refresh();
      });
    // Mega A2 strip (flag OFF by default: creates nothing). A change commits once through the banner's own write path.
    if (G.MegaRegionUI) G.MegaRegionUI.render(fresh, s, gen, busy || blocked || !open || G.DB.foreign || G.DB.heldTab, change => {
      if (busy || showSaveState() || G.DB.foreign || G.DB.heldTab || G.DB.save !== s || !change()) return;
      commitPull(captureOwner());
      refresh();
    });
    $('pull-1').disabled = busy || blocked || !open || !G.Gacha.costOf(s, 1);
    $('pull-10').disabled = busy || blocked || !open || !G.Gacha.costOf(s, 10, 't1');
    $('pull-10b').disabled = busy || blocked || !open || !G.Gacha.costOf(s, 10, 't10');
    for (const [id, use, need] of [['pull-100', 't1', 100], ['pull-100b', 't10', 10]]) {
      $(id).disabled = busy || blocked || !open || !(t[use] >= need);
      $(id).title = G.L(use === 't1' ? 'gacha.batch100.needT1' : 'gacha.batch100.needT10');
    }
    if (G.GachaInfo) G.GachaInfo.mount($('gacha-rates'), s, 'gen', gen);
  }

  /* Reflect the current local balance before presenting already committed results. */
  function refreshBalance() {
    const t = G.DB.save.tickets;
    if (G.UI_V2_ENABLED === true) G.UIV2.paintWallet(t);
    $('gacha-tickets').innerHTML = G.L('ui.408d8bcdd2', G.Icons.html('ticket', 18), t.t1, G.Icons.html('ticket10', 18), t.t10);
    G.UI.refreshCoins();
  }

  function waitReveal(owner, ms) {
    return new Promise(resolve => {
      const timer = setTimeout(() => { owner.wake = null; resolve(); }, ms);
      owner.wake = () => { clearTimeout(timer); owner.wake = null; resolve(); };
    });
  }

  function finish(owner) {
    if (reveal !== owner) return;
    reveal = null;
    if (owner.wake) owner.wake();
    // Wave 2: the machine stays above a 1 or 10 pull; the hundred-pull grid takes the whole screen.
    if (owner.batch) $('slot').style.display = 'none';
    skipButton.classList.add('hidden');
    $('pull-close').classList.remove('hidden');
    busy = false;
    refresh();
  }

  /* Presentation only: outcomes were already rolled and committed once by pull(). */
  function skip() {
    retireForeignReveal();
    const owner = reveal;
    if (!owner || $('pull-fx').classList.contains('hidden')) return false;
    G.Slots.stop();
    while (owner.index < owner.results.length) { const i = owner.index++; showCard(owner.results[i], i); }
    finish(owner);
    $('pull-close').focus({ preventScroll: true });
    return true;
  }

  // Wave 2: an epic, legendary or shiny draw flashes the screen in its colour, names its rarity at the top and throws
  // confetti. Reduced effects and prefers-reduced-motion keep only the glowing card.
  const calm = () => {
    try { if (G.Settings && G.Settings.get('calm')) return true; } catch (e) { /* Settings not ready. */ }
    return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  };
  let effects = [], waits = [];
  function clearEffects() { for (const n of effects) n.remove(); effects = []; }
  function celebrate(r) {
    if (!(r.rarity >= 4 || r.shiny) || calm()) return;
    const fx = $('pull-fx'), col = r.shiny ? '#9ae6ff' : G.Gacha.RARITY_COLOR[r.rarity], made = [];
    const flash = document.createElement('div'); flash.className = 'pull-flash';
    const label = document.createElement('div'); label.className = 'pull-rarity';
    label.textContent = (r.shiny ? G.L('ui.d6446a5d7b') : '') + G.I18n.upper(G.Gacha.RARITY_NAME[r.rarity]);
    made.push(flash, label);
    for (let i = 0; i < (r.rarity === 5 || r.shiny ? 36 : 18); i++) {
      const bit = document.createElement('i'); bit.className = 'confetti';
      bit.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;animation-duration:${(0.9 + Math.random() * 0.8).toFixed(2)}s;` +
        `animation-delay:${(Math.random() * 0.25).toFixed(2)}s;background:${i % 3 ? col : '#ffffff'}`;
      made.push(bit);
    }
    for (const n of made) { n.style.setProperty('--rc', col); fx.appendChild(n); }
    effects.push(...made);
    setTimeout(() => { for (const n of made) n.remove(); effects = effects.filter(n => !made.includes(n)); }, 1800);
  }

  function showCard(r, at = -1) {
    const out = $('pull-results');
    const mon = G.DEX_BY[r.dex];
    // Wave 2: a waiting card of the row becomes this card in place, so the row keeps its slots.
    const wait = at >= 0 ? waits[at] : null;
    const c = wait || document.createElement('div');
    if (wait) waits[at] = null;
    c.className = 'pcard r' + r.rarity + (r.shiny ? ' shiny' : '');
    c.style.setProperty('--rc', r.shiny ? '#9ae6ff' : G.Gacha.RARITY_COLOR[r.rarity]);
    c.innerHTML = `<div class="stars">${G.UI.stars(r.rarity, 24)}</div>`;
    c.appendChild(G.UI.spriteCanvas(r.dex, 132, 120, { lively: r.rarity >= 4 || r.shiny, scale: 2, shiny: r.shiny }));
    const tag = r.isNew
      ? `<span class="new">${r.shiny ? G.L('ui.f6ed229a25') : G.L('ui.50f725b00f')}</span>`
      : r.recycled ? G.L('copies.recycledHtml', r.refund) : G.L('copies.copy', r.copies);
    c.insertAdjacentHTML('beforeend', `<b>${r.shiny ? G.Icons.html('shiny', 12) + ' ' : ''}${mon.name}</b><div class="tag">${tag}</div>`);
    if (G.IvEv?.on() && Number.isInteger(r.iv)) {
      const badge = document.createElement('div');
      badge.textContent = G.L('ivev.badge', r.iv > 0 ? '+' + r.iv : r.iv);
      c.appendChild(badge);
    }
    if (!wait) out.appendChild(c);
    beam(c, r);
  }

  // VFX stage 2: a rare, epic or legendary card shows its Pokémon standing in a pillar of light in the rarity colour
  // (baked sheets beam3-5), at the sprite's own pixel scale and cut off by the card's edges. Not in the hundred-pull
  // grid, nor with calm, reduced motion or the system's reduced-motion preference (as the rift card).
  function beam(card, r) {
    const name = 'beam' + r.rarity, d = G.VFX_SHEETS && G.VFX_SHEETS[name];
    if (!d || !G.FXSheets || calm() || $('pull-results').classList.contains('grid100')) return;
    try { if (G.Settings.get('reduceMotion')) return; } catch (e) { /* Settings not ready. */ }
    const sprite = card.querySelector('canvas');
    if (!sprite) return;
    const box = document.createElement('div'), cv = document.createElement('canvas');
    box.className = 'pbeam'; box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none;z-index:0';
    cv.width = d.w; cv.height = d.h;
    cv.style.cssText = 'position:absolute;image-rendering:pixelated';
    box.appendChild(cv);
    card.style.position = 'relative';
    for (const n of card.children) if (n !== box) { if (getComputedStyle(n).position === 'static') n.style.position = 'relative'; n.style.zIndex = '1'; }
    card.insertBefore(box, card.firstChild);
    const ctx = cv.getContext('2d'), start = performance.now();
    let placed = false;
    const tick = now => {
      if (!box.isConnected || !box.offsetParent) return;
      if (!placed) {
        // Same scale as the sprite canvas (art pixels to CSS pixels), the pillar's foot under the sprite's feet.
        const k = sprite.offsetWidth / sprite.width * 2, feet = sprite.offsetTop + sprite.offsetHeight * 0.86;
        cv.style.width = d.w * k + 'px'; cv.style.height = d.h * k + 'px';
        cv.style.left = sprite.offsetLeft + sprite.offsetWidth / 2 - d.ox * k + 'px'; cv.style.top = feet - d.oy * k + 'px';
        placed = true;
      }
      ctx.clearRect(0, 0, cv.width, cv.height);
      G.FXSheets.draw(ctx, name, G.FXSheets.frameAt(name, (now - start) / 1000), d.ox, d.oy, { scale: 1, light: 1 });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* Presentation only: the caller has already rolled and committed the outcome once. */
  async function present(owner, cards, { batch = null, best = 0, reel = [], notices = [] } = {}) {
    const fx = $('pull-fx'), slot = $('slot'), out = $('pull-results');
    out.innerHTML = '';
    clearEffects();
    // Wave 2: a row of empty cards under the machine fills one by one as each spin lands; a hundred pull is a full-width grid.
    out.className = 'pull-results ' + (batch ? 'grid100' : 'row' + cards.length);
    waits = batch ? [] : cards.map(() => {
      const w = document.createElement('div'); w.className = 'pcard wait'; w.innerHTML = G.Icons.html('ball', 28, 'wait-ball');
      out.appendChild(w); return w;
    });
    if (batch) {
      const summary = document.createElement('p');
      summary.className = 'sub';
      summary.textContent = G.L('gacha.batch100.summary', batch.summary.fresh, batch.summary.shiny, batch.summary.coins);
      out.appendChild(summary);
    }
    // Guarantee receipts (a Mega form, the universal stone, a free choice) are shown with the draw that earned them.
    if (notices.length) {
      const note = document.createElement('p');
      note.className = 'sub lm-notice';
      note.textContent = notices.map(notice).join(' · ');
      out.appendChild(note);
    }
    const megas = renderMegaDrops(notices);
    $('pull-close').classList.add('hidden');
    slot.style.display = '';
    fx.classList.remove('hidden');
    skipButton.classList.remove('hidden');
    skipButton.textContent = G.L('eco.skip');
    skipButton.focus({ preventScroll: true });

    // Play the reel animation, then reveal the cards.
    const onPrize = batch ? null : (i, r) => {
      if (reveal !== owner || i < owner.index) return;
      showCard(r, i); owner.index = i + 1; celebrate(r);
    };
    await G.Slots.play(slot, reel, { onPrize });
    retireForeignReveal();
    if (reveal !== owner) return;
    G.Audio.sfx('burst', { rarity: best });
    if (batch) slot.style.display = 'none';

    // The cards fill in as their draws land, but each card's reveal chime still follows the reels, one wave 150 ms
    // apart as before wave 2, so it is not lost under the reel's own chime for the same draw.
    const step = cards.length >= 10 ? 150 : 0;
    for (let i = 0; i < owner.index; i++) {
      G.Audio.sfx('reveal', { rarity: cards[i].rarity });
      await waitReveal(owner, step);
      retireForeignReveal();
      if (reveal !== owner) return;
    }
    while (owner.index < cards.length) {
      const i = owner.index++, r = cards[i];
      showCard(r, i);
      G.Audio.sfx('reveal', { rarity: r.rarity });
      await waitReveal(owner, step);
      retireForeignReveal();
      if (reveal !== owner) return;
    }
    if (megas.some(card => !card.classList.contains('calm'))) {
      await waitReveal(owner, 1600);
      retireForeignReveal();
      if (reveal !== owner) return;
    }
    finish(owner);
  }

  /* One canonical write and the paused-save warning, shared by the ordinary and the limited pull. */
  function commitPull(currentOwner) {
    let committed, threw = false;
    try { committed = G.DB.commit(true); } catch (e) { threw = true; }
    const persistent = currentOwner.guest === false && ['local', 'cloud'].includes(currentOwner.mode);
    if (committed === 'held' || (persistent && (threw || committed === false))) {
      pendingSave = { owner: currentOwner, key: committed === 'held' ? 'gacha.saveHeld' : 'gacha.savePending' };
      G.UI.toast(G.L(pendingSave.key));
    }
    refreshBalance();
    showSaveState();
  }

  async function pull(n, use = 't1') {
    retireForeignReveal();
    if (busy) return;
    if (cloudRefused()) { showSaveState(); G.UI.toast(G.L(REFUSED)); return; }
    if (showSaveState()) { G.UI.toast(G.L(pendingSave.key)); return; }
    // Mega A2 block 9 (MEGA_REGION_POOLS on, signed in): the server pays and rolls this pull; no page pull follows.
    if (G.MegaRegionClient?.serverPaid?.()) return pullServer(n, use);
    busy = true;
    let batch, res;
    try {
      batch = n === 100 ? G.Gacha.pullBatch(G.DB.save, gen, use) : null;
      res = n === 100 ? batch && batch.results : G.Gacha.pull(G.DB.save, n, gen, use);
    } catch (error) { busy = false; throw error; }
    if (!res) { busy = false; G.Audio.sfx('error'); G.UI.toast(G.L('ui.60de6f1d9a')); return; }
    // Mega A2 (flag OFF by default): region stones roll inside the same save change, before the one commit below.
    const megaStones = G.MegaRegionClient ? G.MegaRegionClient.afterPull(gen, res.length) : [];
    if (G.GachaInfo) G.GachaInfo.record(res, gen, G.DB.save);
    G.Progress.checkAch();
    const currentOwner = captureOwner();
    commitPull(currentOwner);
    for (const stone of megaStones) G.UI.toast(G.L(stone.shiny ? 'megaRegion.dropShiny' : 'megaRegion.drop',
      G.MegaRegionUI ? G.MegaRegionUI.formName(stone.form) : stone.form, G.L('megaRegion.use.' + (stone.use || 'stored'), stone.dust)));
    const cards = batch ? summarizeBatch(res).cards : res;
    resultOwner = currentOwner;
    const owner = reveal = { results: cards, index: 0, wake: null, owner: currentOwner, batch: !!batch };
    const best = Math.max(...res.map(r => r.rarity));
    const reel = batch ? batch.steps.map(step => step.reduce((b, r) => r.rarity > b.rarity ? r : b)) : res;
    await present(owner, cards, { batch, best, reel });
  }

  /* Mega A2 block 9: the server-paid region pull (server/mega-region-pull.js). Refused, offline or uncertain: nothing
   * is pulled on the page; the toast asks to try again. On success the adopted save already holds the debit and the
   * results; the applied stones and the gacha info are one ordinary commit, then the usual reveal. */
  async function pullServer(n, use, recovering = false, banner) {
    busy = true;
    let r;
    try { r = await (recovering ? G.MegaRegionClient.resume() : G.MegaRegionClient.pull(gen, n, use, banner)); } catch { r = null; }
    if (!r || r.ok !== true) {
      busy = false; G.Audio.sfx('error');
      G.UI.toast(G.L(r?.queued?'megaRegion.queued':r?.error==='window-closed'?'megaBanner.windowClosed':r?.error==='update-required'?(banner==='limited'?'megaBanner.updateRequired':'megaRegion.updateRequired'):r?.error==='storage'?'megaRegion.queueStorage':'megaRegion.pullFailed'));
      refresh(); return;
    }
    // 1.46: a Limited receipt (MEGA_LIMITED_DROPS) carries its banner and the 600/1200/1500 and pick rewards it earned.
    const limited = r.receipt.banner === 'limited';
    const res = r.receipt.results, batch = r.receipt.n === 100 && Array.isArray(r.receipt.steps) ? hundred(res,r.receipt.steps) : null;
    if (G.GachaInfo) G.GachaInfo.record(res, limited ? 'limited' : gen, G.DB.save);
    if (!G.MegaRegionClient.walletMode?.()) G.Progress.checkAch();
    const currentOwner = captureOwner();
    commitPull(currentOwner);
    for (const stone of r.stones) G.UI.toast(G.L(stone.shiny ? 'megaRegion.dropShiny' : 'megaRegion.drop',
      G.MegaRegionUI ? G.MegaRegionUI.formName(stone.form) : stone.form, G.L('megaRegion.use.' + (stone.use || 'stored'), stone.dust)));
    const cards = batch ? summarizeBatch(res).cards : res;
    resultOwner = currentOwner;
    const owner = reveal = { results: cards, index: 0, wake: null, owner: currentOwner, batch: !!batch };
    const best = Math.max(...res.map(x => x.rarity));
    const reel = batch ? batch.steps.map(step => step.reduce((b, x) => x.rarity > b.rarity ? x : b)) : res;
    await present(owner, cards, { batch, best, reel, notices: limited ? (r.receipt.earned || []) : [] });
    if (G.MegaRegionClient.walletMode?.()) await G.MegaRegionClient.presented(r.receipt.id);
  }
  async function resumeRegionDraw() {
    if (busy || cloudRefused() || showSaveState() || !G.MegaRegionClient?.pending?.().length) return;
    return pullServer(undefined,undefined,true);
  }

  /* Limited banner pull: the window, the guarantees and the counter come from G.Limited; ticket spending, the single
   * canonical write and the reveal are the ordinary path. */
  async function pullLimited(n, use = 't1') {
    retireForeignReveal();
    if (busy) return;
    if (cloudRefused()) { showSaveState(); G.UI.toast(G.L(REFUSED)); return; }
    if (showSaveState()) { G.UI.toast(G.L(pendingSave.key)); return; }
    const identity = captureOwner();
    // A tab that slept through the end of the window, or whose last answer went stale, must ask again before
    // anything is rolled or debited: one answer is never trusted for the rest of the page.
    if (!G.LimitedWindow) { G.UI.toast(G.L('limited.closed')); return; }
    // Busy from the click, not from after the window answer: a second click while the answer is in flight would
    // otherwise pass the check above and pay a second ten-pull (T1, Primary 04.11). Every way out before the reveal
    // takes over clears it again; from the reveal on, finish() clears it as for an ordinary pull.
    busy = true;
    let handed = false, out, cards, owner, batch = null;
    try {
      await G.LimitedWindow.refresh();
      if (!sameOwner(identity, captureOwner())) return;         // The account or the save changed under the answer.
      if (showSaveState()) { G.UI.toast(G.L(pendingSave.key)); return; }
      // A page left open across a rule change plays by thresholds the server no longer has: refuse, and say why.
      if (G.LimitedWindow.state().phase === 'mismatch') { G.UI.toast(G.L('limited.rulesChanged')); return; }
      if (!G.LimitedWindow.live()) { G.UI.toast(G.L('limited.closed')); return; }
      const pack = n === 100;
      // A hundred-draw is ten ten-draws, so it is priced as ten ten-draws: ten ten-pull tickets or a hundred single ones.
      // The shared cost table knows only 1 and 10 draws, so the pack checks its own currency instead of asking it.
      const pay = pack ? (use === 't10' ? G.DB.save.tickets.t10 >= 10 : G.DB.save.tickets.t1 >= 100)
        : !!G.Gacha.costOf(G.DB.save, n, use);
      if (!pay) { G.UI.toast(G.L('limited.ticketsShort')); return; }
      // 1.46 banner Mega (MEGA_LIMITED_DROPS on, signed in): the server pays this pull, applies the same counter rewards
      // and rolls the Mega stone; nothing is pulled on the page. Off: the page pays it exactly as before.
      if (G.MegaRegionClient?.limitedServer?.()) { handed = true; return pullServer(n, use, false, 'limited'); }
      if (pack) {
        // Exactly the ordinary banner's hundred-pull (G.Gacha.pullBatch): ten ten-draws on a draft copy, one commit. Each
        // ten carries the model's own four-star guarantee, so a hundred-draw repeats it ten times instead of once. A step
        // that cannot be paid abandons the whole draft: the live save is never touched and nothing is written.
        const draft = structuredClone(G.DB.save), steps = [], earned = [];
        for (let i = 0; i < 10; i++) {
          const step = G.Limited.apply(draft, 10, use, G.LimitedWindow.state().id);
          if (!step) { G.UI.toast(G.L('limited.ticketsShort')); return; }
          steps.push(step.results); earned.push(...step.earned);
        }
        Object.assign(G.DB.save, draft);
        out = { results: steps.flat(), earned, steps };
      } else {
        out = G.Limited.apply(G.DB.save, n, use, G.LimitedWindow.state().id);
      }
      if (!out) { G.Audio.sfx('error'); G.UI.toast(G.L('limited.closed')); return; }
      if (G.GachaInfo) G.GachaInfo.record(out.results, 'limited', G.DB.save);
      G.Progress.checkAch();
      const currentOwner = captureOwner();
      commitPull(currentOwner);
      cards = out.results;
      // A hundred-draw is revealed the way the ordinary hundred-pull is: the same grid and the same summary line, and its
      // own ten groups from the ten steps. Nothing is recalculated: the cards are G.Limited.apply's own results.
      batch = pack ? hundred(out.results, out.steps) : null;
      resultOwner = currentOwner;
      owner = reveal = { results: cards, index: 0, wake: null, owner: currentOwner, batch: !!batch };
      handed = true;
    } finally { if (!handed) busy = false; }
    const best = Math.max(...cards.map(r => r.rarity));
    // The drum takes one card per ten, exactly like the ordinary hundred-pull above (line ~445): the ten steps are
    // flattened to their best card, so no slot ever receives an array (the ×100 series used to print UNDEFINED).
    await present(owner, cards, { batch, best, reel: batch ? batch.steps.map(step => step.reduce((b, r) => r.rarity > b.rarity ? r : b)) : cards, notices: out.earned });
  }

  /* Grouping for the hundred-draw reveal: the ten steps it really took, plus the fresh/shiny/coins line the ordinary
     hundred-pull prints. */
  function hundred(cards, steps) {
    const groups = steps && steps.length ? steps : [];
    return { steps: groups.length ? groups : [cards], summary: { fresh: cards.filter(r => r.isNew).length,
      shiny: cards.filter(r => r.shiny).length, coins: cards.reduce((sum, r) => sum + (r.refund || 0), 0) } };
  }

  function notice(entry) {
    if (entry.kind === 'regionalStone') {
      const region = entry.stoneType.slice(9);
      return G.L('megaMenu.balance', G.L('megaMenu.regional', G.Regions?.BY?.[region]?.name || region), entry.quantity);
    }
    if (entry.kind === 'stone') return G.L('limited.stoneEarned');
    if (entry.kind === 'pick') return G.L('limited.pickEarned', entry.rarity);
    const form = G.Limited.form(entry.form);
    const name = form && G.DEX_BY[form.dex] ? G.DEX_BY[form.dex].name : '';
    return G.L(entry.kind === 'shiny' ? 'limited.shinyEarned' : 'limited.formEarned', name);
  }

  function clearMegaDrops() {
    const host = $('mega-drops');
    if (!host) return;
    host.innerHTML = '';
    host.classList.add('hidden');
  }

  function megaEntries(notices) {
    return notices.filter(entry => entry?.form && ['normal', 'form', 'shiny'].includes(entry.kind));
  }

  function renderMegaDrops(notices) {
    if (G.PROTO?.megaDropCard !== true) return [];
    const host = $('mega-drops');
    if (!host) return [];
    clearMegaDrops();
    const reduced = calm() || G.Settings?.get('reduceMotion');
    const cards = [];
    for (const entry of megaEntries(notices)) {
      const form = G.Limited.form(entry.form);
      if (!form) continue;
      const name = G.DEX_BY[form.dex]?.name || form.key;
      const shiny = entry.kind === 'shiny';
      const card = document.createElement('div');
      card.className = 'pcard mega-drop r5' + (shiny ? ' shiny' : '') + (reduced ? ' calm' : '');
      card.style.setProperty('--rc', shiny ? '#9ae6ff' : '#ffd23f');
      card.setAttribute('role', 'img');
      card.setAttribute('aria-label', G.L(shiny ? 'limited.shinyEarned' : 'limited.formEarned', name));
      card.innerHTML = `<div class="stars">${G.UI.stars(5, 24)}</div>`;
      card.appendChild(G.UI.spriteCanvas(form.key, 132, 120, { lively: true, scale: 2, shiny }));
      card.insertAdjacentHTML('beforeend', `<b>${shiny ? G.Icons.html('shiny', 12) + ' ' : ''}${name}</b>` +
        `<div class="tag">${G.L(shiny ? 'gacha.megaCardShiny' : 'gacha.megaCard')}</div>`);
      host.appendChild(card);
      cards.push(card);
    }
    host.classList.toggle('hidden', !cards.length);
    if (cards.length && !reduced) {
      const flash = document.createElement('div');
      flash.className = 'mega-flash';
      flash.style.setProperty('--rc', cards.some(card => card.classList.contains('shiny')) ? '#9ae6ff' : '#ffd23f');
      $('pull-fx').appendChild(flash);
      effects.push(flash);
      setTimeout(() => { flash.remove(); effects = effects.filter(node => node !== flash); }, 1400);
    }
    return cards;
  }

  function close() {
    if (busy) return;
    clearEffects();
    clearMegaDrops();
    $('pull-fx').classList.add('hidden');
    refresh();
  }

  if(typeof addEventListener==='function')addEventListener('online',()=>{if(G.UI.isOpen?.('scr-gacha'))void resumeRegionDraw();});
  return { init, open, refresh, resumeRegionDraw, skip, summarizeBatch, pullLimited, spendBlocked, renderMegaDrops, megaEntries, get open_() { return !$('pull-fx').classList.contains('hidden'); } };
})();
