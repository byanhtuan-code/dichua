G.LimitedPack2UI = (() => {
  let current = null, returnFocus = null;
  const enabled = () => G.LIMITED_MEGA_PACK2?.enabled === true;
  const text = (key, ...args) => G.L('megaPack2.' + key, ...args);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  function close() {
    if (current) current.remove();
    current = null;
    removeEventListener('keydown', keys, true);
    removeEventListener('pagehide', close);
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  }
  function keys(event) {
    if (!current) return;
    if (event.code === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); }
    if (event.code === 'Tab') {
      const controls = [...current.querySelectorAll('button')].filter(button => !button.disabled);
      if (!controls.length) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const index = controls.indexOf(document.activeElement);
      controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length].focus();
    }
  }
  function open() {
    if (!enabled()) return false;
    if (current) return true;
    const config = G.LIMITED_MEGA_PACK2;
    const forms = G.MEGA_PACK2.forms.filter(form => config.forms.includes(form.key));
    returnFocus = document.activeElement;
    const root = document.createElement('section');
    root.id = 'limited-pack2-panel'; root.className = 'mp2-screen';
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'mp2-title');
    root.innerHTML = `<div class="mp2-frame"><header><div><h2 id="mp2-title">${esc(text('bannerTitle'))}</h2><p>${esc(text('draft'))}</p></div><button type="button" class="btn" id="mp2-close">${esc(G.L('megaMenu.close'))}</button></header><div class="mp2-scroll"><p>${esc(text('previewOnly'))}</p><div class="mp2-forms">${forms.map(form => `<button type="button" class="mp2-form" data-form="${esc(form.key)}"><span class="mp2-preview" aria-hidden="true"></span><strong>${esc(G.L('mega.' + form.kind, G.DEX_BY[form.dex].name))}</strong><small>${esc(text(form.artStatus === 'PLACEHOLDER' ? 'placeholder' : 'artPreview'))}</small></button>`).join('')}</div><h3>${esc(text('plannedThresholds'))}</h3><div class="mp2-milestones">${[['normalAt', config.guarantee], ['shinyAt', config.shinyGuarantee], ['stoneAt', config.universalStone]].map(([key, value]) => `<p>${esc(text(key, value))}</p>`).join('')}</div><p>${esc(text('noTransfer'))}</p></div><footer><p>${esc(text('transactionsUnavailable'))}</p><button type="button" class="btn" disabled>${esc(text('notAvailable'))}</button></footer></div>`;
    current = root; document.body.appendChild(root);
    for (const button of root.querySelectorAll('[data-form]')) {
      const form = forms.find(candidate => candidate.key === button.dataset.form), host = button.querySelector('.mp2-preview');
      if (form.artStatus === 'OWNER_ACCEPTED') {
        const image = document.createElement('img'); image.src = form.art; image.alt = ''; host.append(image);
      } else host.append(G.UI.spriteCanvas(form.spriteKey, 132, 110,
        { fitContent: true, targetHeight: 86, reducedMotion: true, shadow: false, steady: true, silhouette: true }));
    }
    root.querySelector('#mp2-close').onclick = close;
    for (const button of root.querySelectorAll('[data-form]')) button.onclick = () => {
      const key = button.dataset.form;
      if (!enabled() || !forms.some(form => form.key === key)) return;
      close(); G.MegaMenu?.open({ formKey: key });
    };
    addEventListener('keydown', keys, true); addEventListener('pagehide', close);
    root.querySelector('#mp2-close').focus();
    return true;
  }
  function mount() {
    if (!enabled()) return;
    const tabs = document.getElementById('gacha-gens');
    if (!tabs || document.getElementById('limited-pack2-tab')) return;
    const tab = document.createElement('button');
    tab.id = 'limited-pack2-tab'; tab.type = 'button'; tab.className = 'gen-tab lm-tab';
    tab.textContent = text('bannerTitle'); tab.setAttribute('aria-haspopup', 'dialog'); tab.onclick = open;
    tabs.appendChild(tab);
  }
  return Object.freeze({ mount, open, close, enabled });
})();
