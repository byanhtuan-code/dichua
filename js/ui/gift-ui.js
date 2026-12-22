/* Gift plaque and window (owner P1 #6). Visual package: the VFX Gift art (REPORT-VFX-GIFT-20261107): native
 * 32/48/64 gift icon on the plaque, one 8-frame opening (90 ms per frame, 720 ms total, the last frame held) and the
 * static final frame for Calm, Reduce motion or the system preference. Presentation only: playback never claims,
 * repeats a claim or sends a request, and the Claim button is authoritative and available at once.
 *
 * The plaque appears on the menu for a signed-in player while a campaign is open and unclaimed. The window shows the
 * campaign text and the gift (Universal Mega Stone at 64 px from the existing 32 px source, exact 2x nearest); Claim
 * stores the deterministic token through G.Limited, so a reload, a second tab or a replayed server answer cannot
 * create a second stone. After a claim the next open campaign is offered the same way. Guests sign in first:
 * nothing is requested or shown before that. */
G.GiftUI = (() => {
  const $ = id => document.getElementById(id);
  const L = key => { try { return G.L(key); } catch (e) { return ''; } };
  const signedIn = () => (!!G.Cloud && G.Cloud.signedIn === true) || (!!G.Server && G.Server.on === true);
  let plaque = null, modal = null, reveal = null, revealRaf = 0, busy = false, started = false, timer = 0, epoch = 0;
  /* The owner an awaited answer belongs to: the save object, its line and the cloud identity generation. */
  function identity() {
    const save = G.DB && G.DB.save;
    return { save: save || null, created: save && save.created, signedIn: signedIn(), epoch };
  }
  function sameIdentity(at) {
    const save = G.DB && G.DB.save;
    return !!at && at.save === (save || null) && at.created === (save && save.created) &&
      at.signedIn === signedIn() && at.epoch === epoch;
  }
  function onMenu() { return !!(G.UI && typeof G.UI.isOpen === 'function' && G.UI.isOpen('scr-menu')); }

  /* The VFX contract: assets/gift/*.png, 128 px frames, 90 ms each, eight frames, one pass, index clamped to 7. */
  const ICON = size => 'assets/gift/gift-' + ([32, 48, 64].includes(size) ? size : 32) + '.png';
  const OPEN = Object.freeze({ frame: 128, frames: 8, frameMs: 90, durationMs: 720 });
  const frameAt = ms => Math.min(OPEN.frames - 1, Math.floor((Number.isFinite(ms) && ms > 0 ? ms : 0) / OPEN.frameMs));
  function reduced() {
    try { if (G.Settings && (G.Settings.get('calm') === true || G.Settings.get('reduceMotion') === true)) return true; }
    catch (e) { /* Settings are not ready yet. */ }
    try { return !!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (e) { return false; }
  }

  function cancelReveal() {
    if (revealRaf) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(revealRaf);
      else clearTimeout(revealRaf);
    }
    revealRaf = 0;
  }
  function showFrame(index) {
    if (!reveal) return;
    const frame = Math.max(0, Math.min(OPEN.frames - 1, index));
    reveal.style.backgroundPosition = (-frame * OPEN.frame) + 'px 0';
  }
  /* The exact final frame. Also used when the preference changes while the window is open: the pass stops and the
     open gift stays visible instead of disappearing. */
  function showFinal() {
    cancelReveal();
    if (!reveal) return;
    reveal.classList.add('still');
    reveal.style.backgroundPosition = '0 0';
  }
  /* One pass per opened window. A re-render (the refresh tick, a cloud event) never restarts it. */
  function playReveal() {
    if (!reveal) return;
    if (reduced()) { showFinal(); return; }
    cancelReveal();
    reveal.classList.remove('still');
    showFrame(0);
    if (typeof requestAnimationFrame !== 'function' || typeof performance === 'undefined') { showFrame(OPEN.frames - 1); return; }
    const startedAt = performance.now();
    const step = now => {
      const elapsed = Math.max(0, Number(now) - startedAt);
      showFrame(frameAt(elapsed));
      if (elapsed < OPEN.durationMs) revealRaf = requestAnimationFrame(step);
      else { revealRaf = 0; showFrame(OPEN.frames - 1); }
    };
    revealRaf = requestAnimationFrame(step);
  }
  /* Calm / Reduce motion flipped while the window is open: stop the pass and keep the final pose. Turning it off
     again leaves this window static instead of replaying the effect. */
  function syncMotion() { if (reveal && reduced()) showFinal(); }

  function stoneIcon(size) {
    try { return (G.MegaVisualAssets && G.MegaVisualAssets.universal(size)) || ''; } catch (e) { return ''; }
  }
  function applyGift(id, expected) {
    const save = G.DB && G.DB.save;
    if (!save || (expected && save !== expected) || G.DB.foreign) return false;
    if (!G.Limited || typeof G.Limited.grantGiftStone !== 'function') return false;
    if (!G.Limited.grantGiftStone(save, id)) return false;
    try { if (G.DB.commit) G.DB.commit(true); } catch (e) { /* The local save keeps the token; the next commit syncs it. */ }
    return true;
  }
  /* Claimed campaigns are re-applied to a save that lost the token (fresh device, cleared storage). The token id is
     deterministic, so the call is a no-op when the stone is already there; the save must still be the one the load
     started for. */
  function applyOwned(at) {
    if (!sameIdentity(at)) return;
    for (const id of G.Gift.state.owned) applyGift(id, at.save);
  }

  function mountPlaque() {
    if (plaque) return;
    plaque = document.createElement('button');
    plaque.id = 'gift-plaque'; plaque.type = 'button'; plaque.className = 'btn small gift-plaque';
    plaque.hidden = true;
    plaque.setAttribute('aria-label', L('campaignGift.aria') || 'Gift');
    const icon = document.createElement('img');
    icon.className = 'gift-plaque-icon'; icon.alt = ''; icon.width = icon.height = 32; icon.draggable = false;
    icon.src = ICON(32);
    icon.srcset = ICON(32) + ' 1x, ' + ICON(48) + ' 1.5x, ' + ICON(64) + ' 2x';
    const label = document.createElement('span'); label.className = 'gift-plaque-label'; label.textContent = L('campaignGift.title');
    plaque.append(icon, label);
    plaque.onclick = open;
    document.body.appendChild(plaque);
  }
  function mountModal() {
    if (modal) return;
    modal = document.createElement('div');
    modal.id = 'gift-modal'; modal.className = 'gift-overlay'; modal.hidden = true;
    modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-labelledby', 'gift-modal-title');
    const card = document.createElement('div'); card.className = 'box gift-card';   // kit panel; css/gift-kit.css restates the kit frame over gift.css
    const title = document.createElement('h2'); title.id = 'gift-modal-title'; title.className = 'gift-title';
    // Decorative VFX opening. The card text names the gift, so the sheet needs no accessible name and an empty alt.
    const box = document.createElement('div'); box.className = 'gift-reveal'; box.setAttribute('aria-hidden', 'true'); reveal = box;
    const text = document.createElement('p'); text.className = 'gift-text';
    const item = document.createElement('div'); item.className = 'gift-item';
    const icon = document.createElement('img');
    icon.className = 'gift-item-icon'; icon.alt = ''; icon.width = icon.height = 64; icon.draggable = false;
    const stone = stoneIcon(32); if (stone) icon.src = stone;   // 2x nearest: no native 64 px source exists
    const itemText = document.createElement('div'); itemText.className = 'gift-item-text';
    const name = document.createElement('b'); name.className = 'gift-item-name';
    const count = document.createElement('small'); count.className = 'gift-item-count';
    itemText.append(name, count); item.append(icon, itemText);
    const error = document.createElement('p'); error.className = 'gift-error'; error.hidden = true;
    const row = document.createElement('div'); row.className = 'gift-actions';
    const claim = document.createElement('button'); claim.id = 'gift-claim'; claim.type = 'button'; claim.className = 'btn gold';
    const close = document.createElement('button'); close.type = 'button'; close.className = 'btn small ghost'; close.textContent = '×';
    close.setAttribute('aria-label', L('campaignGift.close') || 'Close'); close.onclick = closeModal;
    claim.onclick = claimGift;
    row.append(claim, close);
    card.append(title, box, text, item, error, row); modal.append(card);
    modal.addEventListener('click', event => { if (event.target === modal) closeModal(); });
    document.body.appendChild(modal);
  }
  function fill(gift) {
    $('gift-modal-title').textContent = L(gift.titleKey) || L('campaignGift.subtitle');
    modal.querySelector('.gift-text').textContent = L(gift.textKey);
    modal.querySelector('.gift-item-name').textContent = L(gift.itemKey) || L('campaignGift.item.universalMegaStone');
    modal.querySelector('.gift-item-count').textContent = '×' + (gift.count || 1);
    const error = modal.querySelector('.gift-error'); error.hidden = true; error.textContent = '';
  }
  function open() {
    const gift = G.Gift.pending();
    if (!gift || busy) return;
    mountModal();
    fill(gift);
    modal.hidden = false;
    if (plaque) plaque.hidden = true;
    const claim = $('gift-claim'); claim.disabled = false; claim.textContent = L('campaignGift.claim') || 'Claim';
    playReveal();                                   // never gates the button above
  }
  function closeModal() {
    if (!modal) return;
    modal.hidden = true;
    cancelReveal();
    sync();
  }
  function setBusy(on) {
    const claim = modal && $('gift-claim');
    if (claim) { claim.disabled = on || busy; claim.textContent = on ? (L('campaignGift.claimed') || 'Claimed') : (L('campaignGift.claim') || 'Claim'); }
  }
  function fail() { if (!modal) return; const error = modal.querySelector('.gift-error'); error.textContent = L('campaignGift.error') || 'The gift could not be claimed. Try again.'; error.hidden = false; }

  async function claimGift() {
    const gift = G.Gift.pending();
    if (!gift || busy) return;
    const at = identity();
    busy = true; setBusy(true);
    try {
      let answer;
      try { answer = await G.Gift.claim(gift.id); }
      catch (e) { answer = { ok: false, error: 'gift-offline' }; }
      // A late answer for another owner or save is never applied, not even to the current save.
      if (!sameIdentity(at)) { closeModal(); await refresh(); return; }
      if (!answer.ok) { fail(); return; }
      applyGift(answer.gift.id, at.save);
      closeModal();
      await refresh();
    } catch (e) {
      try { if (sameIdentity(at)) fail(); else { closeModal(); await refresh(); } } catch (x) { /* Nothing left to show. */ }
    } finally {
      busy = false;
      if (modal && !modal.hidden) setBusy(false);
      else if (started) sync();
    }
    const next = G.Gift.pending();          // gifts accumulate: after Claim the next window opens at once
    if (next && next.id !== gift.id) open();
  }

  function sync() {
    mountPlaque();
    const gift = G.Gift.pending();
    const show = !!gift && !busy && onMenu() && (!modal || modal.hidden);
    plaque.hidden = !show;
    if (!gift && modal && !modal.hidden) closeModal();
  }

  /* Whether the slow visibility tick may issue a request: only on the menu, only while the tab is visible, never after
     a known `enabled:false` answer (the server flag is off; events still re-check after a sign-in or a menu entry). */
  function pollAllowed() {
    try {
      if (typeof document !== 'undefined' && document.hidden) return false;
      if (!signedIn() || !onMenu()) return false;
      if (G.Gift && G.Gift.known === true && G.Gift.enabled !== true) return false;
      return true;
    } catch (e) { return false; }
  }

  /* The shared screen switcher has no event of its own; wrap it the same way the menu does. Entering the menu loads
     once, leaving it only re-syncs the plaque, so no screen change can leave the plaque over a run. */
  let menuHooks = null;
  function installMenuHooks() {
    const ui = G.UI;
    if (!ui || menuHooks || typeof ui.show !== 'function') return;
    menuHooks = { show: ui.show, hide: ui.hide, hideAll: ui.hideAll };
    ui.show = (id, keepMenu) => {
      const out = typeof menuHooks.show === 'function' ? menuHooks.show(id, keepMenu) : undefined;
      if (id === 'scr-menu') refresh(); else sync();
      return out;
    };
    if (typeof menuHooks.hide === 'function') ui.hide = id => { const out = menuHooks.hide(id); sync(); return out; };
    if (typeof menuHooks.hideAll === 'function') ui.hideAll = () => { const out = menuHooks.hideAll(); sync(); return out; };
  }

  async function refresh() {
    if (!started) return;
    const at = identity();
    if (!at.signedIn) {
      try { if (G.Gift.reset) G.Gift.reset(); } catch (e) { /* Nothing to clear. */ }
      if (plaque) plaque.hidden = true;
      if (modal && !modal.hidden) closeModal();
      return;
    }
    await G.Gift.load();
    if (!sameIdentity(at)) return;            // an answer from another owner or save
    applyOwned(at);
    sync();
  }

  function start() {
    if (started) return; started = true;
    mountPlaque();
    installMenuHooks();
    let lastSigned = signedIn();
    if (G.Cloud && typeof G.Cloud.on === 'function') G.Cloud.on((status, change) => {
      const nowSigned = signedIn();
      if (!change || change.sameIdentity !== true || nowSigned !== lastSigned) {
        epoch++;
        try { if (G.Gift.reset) G.Gift.reset(); } catch (e) { /* Nothing to clear. */ }
        lastSigned = nowSigned;
        refresh();
      }
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    if (G.Settings && typeof G.Settings.on === 'function') {
      G.Settings.on(key => { if (key === 'calm' || key === 'reduceMotion' || key === 'potato') syncMotion(); });
    }
    try {
      const media = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
      if (media && typeof media.addEventListener === 'function') media.addEventListener('change', syncMotion);
      else if (media && typeof media.addListener === 'function') media.addListener(syncMotion);
    } catch (e) { /* No media query support: the CSS fallback still shows the final frame. */ }
    // Slow backstop only: the menu hook, Cloud events and visibility already cover normal changes.
    timer = setInterval(() => { if (pollAllowed()) refresh(); }, 60000);
    refresh();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }
  return { refresh, open, close: closeModal, claim: claimGift, get ready() { return started; },
    stop() { clearInterval(timer); cancelReveal(); started = false; },
    // Regression hooks: the VFX contract, the reduced-motion rule and the polling gate; no state or rewards.
    _test: { frameAt, reduced, icon: ICON, timing: OPEN, pollAllowed, identity } };
})();
