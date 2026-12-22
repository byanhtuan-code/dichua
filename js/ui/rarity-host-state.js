/* Rarity host-state presentation (prototype, flag OFF: G.RARITY_HOST_STATE.enabled; unwired, nothing calls it).
 * Shows what happens AFTER the rarity picker closed and handed the chosen species to a host: Pending, Success or Refused. The picker closes before it calls
 * onConfirm (js/ui/rarity-choice.js confirm()), so these states belong to the host side. This component is pure presentation: the host passes claim() (any function
 * returning a promise of { ok, reason? }) and the component only shows the answer. It defines no claim path, API, rates or entitlement; claim() in the tests is a
 * harness-only stand-in, never server proof.
 * Rules: one claim per component (start() while pending or after settling does nothing), the opener stays disabled while pending, a refusal keeps the chosen species
 * and offers "Choose again" (host reopens the picker with that species), closing the view never resurrects it when a late answer arrives. */
G.RarityHostState = (() => {
  const enabled = () => G.RARITY_HOST_STATE?.enabled === true;

  // Pure model: idle -> pending -> success | refused. No DOM, no timers.
  function createModel(dex) {
    let state = 'idle', reason = null, closed = false, started = false;
    return {
      dex,
      get state() { return state; }, get reason() { return reason; }, get closed() { return closed; },
      begin() { if (started || closed) return false; started = true; state = 'pending'; return true; },
      // A late answer after close is recorded for the host but never changes what is shown.
      settle(result) {
        if (state !== 'pending') return false;
        const ok = !!result && typeof result === 'object' && result.ok === true;
        state = ok ? 'success' : 'refused';
        reason = ok ? null : (result && typeof result === 'object' && typeof result.reason === 'string' && result.reason.trim() ? result.reason.trim().slice(0, 160) : null);
        return !closed;
      },
      close() { closed = true; },
    };
  }

  function open({ dex, name, claim, onChooseAgain, onClose, onSettled, opener, root } = {}) {
    if (!enabled() || typeof claim !== 'function') return null;
    const model = createModel(dex), doc = (root || document.body).ownerDocument || document;
    const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const label = String(name ?? '');
    const box = el('div', 'rhs-box'), line = el('p', 'rhs-text'), actions = el('span', 'rhs-actions');
    line.setAttribute('role', 'status'); line.setAttribute('aria-live', 'polite'); box.append(line, actions);
    const prior = opener && 'disabled' in opener ? opener.disabled : null;
    const restoreOpener = () => { if (opener && prior !== null) opener.disabled = prior; if (opener && opener.isConnected !== false) opener.focus?.(); };
    const notify = (callback, ...args) => { if (typeof callback !== 'function') return; try { callback(...args); } catch (error) { console.warn('Rarity host-state callback failed', error); } };
    function paint() {
      box.dataset.state = model.state; actions.textContent = '';
      const button = (key, fn) => { const b = el('button', 'rhs-btn', G.L(key)); b.type = 'button'; b.addEventListener('click', fn); actions.append(b); return b; };
      if (model.state === 'pending') line.textContent = G.L('rhs.pending', label);
      else if (model.state === 'success') { line.textContent = G.L('rhs.success', label); button('rhs.done', close); }
      else if (model.state === 'refused') {
        line.textContent = model.reason ? G.L('rhs.refused', label) + ' ' + model.reason : G.L('rhs.refused', label);
        button('rhs.again', chooseAgain); button('rhs.close', close);
      }
    }
    // Closing the view while the claim runs keeps the opener disabled until the answer arrives (a second claim must not start); the claim itself is never cancelled here.
    function close() { if (model.closed) return; model.close(); box.remove(); if (model.state !== 'pending') restoreOpener(); notify(onClose, model.state); }
    // The species stays chosen: the host reopens the picker with it preselected if it is still valid. The view is gone before the callback runs.
    function chooseAgain() { if (model.closed || model.state !== 'refused') return; close(); notify(onChooseAgain, model.dex); }
    let startedRun = null;
    function start() {
      if (!model.begin()) return startedRun;
      if (opener && 'disabled' in opener) opener.disabled = true;
      (root || doc.body).append(box); paint();
      startedRun = (async () => {
        let result = null;
        try { result = await claim(model.dex); } catch { result = null; }
        const shown = model.settle(result);
        if (shown) { if (opener && prior !== null) opener.disabled = prior; paint(); }   // success or refusal: the opener is usable again
        else if (model.closed) restoreOpener();                                          // view was closed meanwhile: nothing is drawn, only the opener is released
        notify(onSettled, result, { stale: !shown });
        return model.state;
      })();
      return startedRun;
    }
    return { model, box, start, close, chooseAgain, line, actions };
  }
  return { enabled, createModel, open };
})();
