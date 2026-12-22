/* Confirmation is a view of the complete quoted transaction, never an instruction to re-plan silently. */
G.PCBulkUI = (() => {
  const L = (k, ...a) => G.L('pc.bulk.' + k, ...a);
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  let dialog = null, busy = false, epoch = 0, controller = null, invoker = null;
  const message = reason => L(['other-tab', 'held', 'foreign', 'overwritten'].includes(reason) || G.DB.foreign || G.DB.heldTab ? 'otherTab'
    : reason === 'busy' || (reason === 'changed' && G.DB.writerState === 'busy') ? 'pending'
    : ['unsupported', 'adapter'].includes(reason) || (reason === 'changed' && ['unsupported', 'error'].includes(G.DB.writerState)) ? 'unavailable' : 'changed');
  function close() {
    ++epoch; controller?.abort(); controller = null;
    if (dialog) { dialog.close(); dialog.remove(); dialog = null; }
    if (invoker?.isConnected && invoker.getClientRects().length) invoker.focus({ preventScroll: true });
    invoker = null;
  }
  function open(request, refresh = () => {}, callerLive = () => true) {
    if (dialog || busy) return;
    if (!callerLive()) return;
    if (G.DB.foreign) { G.UI.toast(message('other-tab')); return; }
    const plan = G.PCBulk.plan(request);
    if (!plan.ok) { G.UI.toast(message(plan.reason)); return; }
    if (!plan.changes.length) { G.UI.toast(L('empty')); return; }
    const binding = plan.binding, id = ++epoch, abort = controller = new AbortController();
    invoker = document.activeElement;
    dialog = document.createElement('dialog'); dialog.className = 'pc-dialog';
    dialog.setAttribute('aria-labelledby','pc-bulk-title');
    dialog.innerHTML = `<h2 id="pc-bulk-title">${esc(L(request.kind === 'auto' ? 'auto' : 'all'))}</h2>
      <p>${esc(L(request.kind === 'auto' ? 'priority' : 'normalOnly'))}</p>
      <p>${esc(L('total', plan.dust, plan.copies))}</p>
      <ul>${plan.changes.map(x => `<li>${esc(G.DEX_BY[x.dex].name)} · ${esc(x.kind === 'star' ? L('star') : G.SpeciesUpgrades.BY[x.id].name)} ${x.from} → ${x.to} · ${esc(x.kind === 'star' ? L('copy', x.copies) : L('dust', x.price))}</li>`).join('')}</ul>
      <p data-status role="status"></p><div class="pc-dialog-actions"><button data-cancel class="btn ghost">${esc(L('cancel'))}</button><button data-confirm class="btn gold">${esc(L('confirm'))}</button></div>`;
    document.body.appendChild(dialog); dialog.showModal();
    dialog.querySelector('[data-cancel]').focus();
    dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
    dialog.querySelector('[data-cancel]').onclick = close;
    const view = dialog;
    const live = () => dialog === view && id === epoch && callerLive() && binding === G.DB.binding?.();
    dialog.querySelector('[data-confirm]').onclick = async () => {
      if (busy) return;
      if (!live()) { close(); return; }
      busy = true;
      view.querySelector('[data-confirm]').disabled = true;
      view.querySelector('[data-status]').textContent = L('pending');
      try {
        const result = await G.PCBulk.execute(plan, { binding, live, signal: abort.signal });
        if (live()) {
          if (result.ok && result.status === 'committed') {
            close(); if (!result.replay) { G.UI.refreshCoins(); refresh(); G.UI.toast(L('done')); }
          } else view.querySelector('[data-status]').textContent = message(result.reason);
        } else if (dialog === view) {
          close();
        }
      } catch (e) {
        if (live()) view.querySelector('[data-status]').textContent = message('changed');
        else if (dialog === view) close();
      } finally { busy = false; }
    };
  }
  G.DB.onForeign?.(() => { if (dialog) { close(); G.UI.toast(message('other-tab')); } });
  G.DB.onLeave?.(close);
  addEventListener('pagehide', close);
  return { open, close, message, get active() { return !!dialog; } };
})();
