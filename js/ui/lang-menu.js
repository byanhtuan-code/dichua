/* 1.1a: language menu in the top bar. A code-drawn globe button (same size as the other top-bar icons) opens a small list
   of the released languages (G.I18n.langs) with their native names; the current one is marked. Choosing one saves it and reloads, the same
   path the old Settings control used (G.I18n.set). Esc or a click outside closes the list; it is clamped inside the
   screen on narrow phones. The top bar is hidden during a run, so the menu is too. In the Telegram Mini App the game
   still follows Telegram's language until the player picks one here (js/core/lang-boot.js). */
G.LangMenu = (() => {
  // 12x12 globe with meridians, drawn in 1-unit blocks like the contact envelope.
  const GLOBE = size => `<svg class="pix" width="${size}" height="${size}" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">` +
    '<rect x="4" y="0" width="4" height="1" fill="#101018"/><rect x="2" y="1" width="2" height="1" fill="#101018"/><rect x="8" y="1" width="2" height="1" fill="#101018"/>' +
    '<rect x="1" y="2" width="1" height="2" fill="#101018"/><rect x="10" y="2" width="1" height="2" fill="#101018"/><rect x="0" y="4" width="1" height="4" fill="#101018"/>' +
    '<rect x="11" y="4" width="1" height="4" fill="#101018"/><rect x="1" y="8" width="1" height="2" fill="#101018"/><rect x="10" y="8" width="1" height="2" fill="#101018"/>' +
    '<rect x="2" y="10" width="2" height="1" fill="#101018"/><rect x="8" y="10" width="2" height="1" fill="#101018"/><rect x="4" y="11" width="4" height="1" fill="#101018"/>' +
    '<rect x="4" y="1" width="4" height="10" fill="#5fb4ff"/><rect x="2" y="2" width="8" height="8" fill="#5fb4ff"/><rect x="1" y="4" width="10" height="4" fill="#5fb4ff"/>' +
    '<rect x="5" y="1" width="1" height="10" fill="#f4f6fb"/><rect x="1" y="5" width="10" height="1" fill="#f4f6fb"/>' +
    '<rect x="3" y="2" width="1" height="8" fill="#9fd4ff"/><rect x="8" y="2" width="1" height="8" fill="#9fd4ff"/><rect x="2" y="3" width="8" height="1" fill="#9fd4ff"/><rect x="2" y="8" width="8" height="1" fill="#9fd4ff"/></svg>';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let btn = null, list = null;

  function close() { if (list) list.classList.add('hidden'); if (btn) btn.setAttribute('aria-expanded', 'false'); }
  function isOpen() { return !!list && !list.classList.contains('hidden'); }
  function open() {
    if (!list) {
      list = document.createElement('div');
      list.id = 'top-lang-menu'; list.className = 'lang-menu top-lang-menu hidden'; list.setAttribute('role', 'listbox');
      document.body.appendChild(list);
      addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) { e.stopPropagation(); close(); } }, true);
      addEventListener('pointerdown', e => { if (isOpen() && !list.contains(e.target) && !btn.contains(e.target)) close(); }, true);
    }
    list.innerHTML = G.I18n.langs.map(l => `<button type="button" class="lang-opt ${l === G.I18n.lang ? 'on' : ''}" role="option" aria-selected="${l === G.I18n.lang}" data-lang="${l}" lang="${l}" translate="no">` +
      `<b>${esc(G.I18n.codes[l])}</b><span>${esc(G.I18n.names[l])}</span>${l === G.I18n.lang ? '<i>✓</i>' : ''}</button>`).join('');
    list.querySelectorAll('[data-lang]').forEach(b => { b.onclick = () => { const l = b.dataset.lang; close(); if (l !== G.I18n.lang) G.I18n.set(l); }; });
    list.classList.remove('hidden');
    btn.setAttribute('aria-expanded', 'true');
    // Under the button, kept inside the screen (zoom from the interface size applies to the list as well).
    const r = btn.getBoundingClientRect(), k = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
    const w = list.offsetWidth * k, left = Math.max(6, Math.min(innerWidth - w - 6, r.right - w));
    list.style.left = (left / k) + 'px'; list.style.top = ((r.bottom + 6) / k) + 'px';
    const first = list.querySelector('.on') || list.querySelector('button'); if (first) first.focus({ preventScroll: true });
  }

  function init() {
    const settings = document.getElementById('btn-settings');
    if (!settings || document.getElementById('btn-globe')) return;
    btn = document.createElement('button');
    btn.id = 'btn-globe'; btn.className = 'btn small ghost'; btn.type = 'button';
    btn.title = G.L('ui.0094338860'); btn.setAttribute('aria-label', G.L('ui.0094338860')); btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = G.ItemIcons.topHtml('lang', 20, GLOBE(20));
    btn.onclick = () => (isOpen() ? close() : open());
    const contact = document.getElementById('btn-contact');
    settings.parentNode.insertBefore(btn, contact || settings);
  }
  return { init, open, close, get isOpen() { return isOpen(); }, GLOBE };
})();
