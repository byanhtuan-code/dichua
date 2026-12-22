/* Patch notes: the New / Changes / Fixes bullets of each version (G.CHANGELOG, text in js/data/lang-en-changelog.js) in a
 * kit window. Opened from the "Patch notes" button of the What's new screen; the newest version also opens once per device
 * the first time the menu shows it with no other screen on top. The seen version is a per-device convenience only. */
G.ChangelogUI = (() => {
  const KEY = 'pt.changelog.seen';
  const SECTIONS = [['new', 'changelog.new'], ['chg', 'changelog.chg'], ['fix', 'changelog.fix']];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let el = null, opener = null;
  const list = () => (Array.isArray(G.CHANGELOG) ? G.CHANGELOG : []);
  function seen() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function markSeen(version) { try { localStorage.setItem(KEY, version); } catch (e) { /* Ignored: shown again next time. */ } }

  function fmt(d) {
    const [y, m, day] = String(d).split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleDateString(G.I18n.locale(), { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function entryHtml(e) {
    return `<article class="cl-entry"><h3>${esc(G.L('changelog.version', e.version))} <small class="news-date">${esc(fmt(e.date))}</small></h3>` +
      SECTIONS.filter(([k]) => Array.isArray(e[k]) && e[k].length).map(([k, label]) =>
        `<section class="cl-sec"><span class="news-tag ${k}">${esc(G.L(label))}</span>` +
        `<ul class="news-ul">${e[k].map(key => `<li>${esc(G.L(key))}</li>`).join('')}</ul></section>`).join('') + '</article>';
  }
  function mount() {
    if (el) return el;
    el = document.createElement('section');
    el.id = 'scr-changelog'; el.className = 'scr dim hidden';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'cl-title');
    el.innerHTML = `<div class="box cl-box"><div class="row between"><h2 id="cl-title"></h2><button class="btn small ghost" id="cl-close" type="button"></button></div><div id="cl-body" class="cl-body" tabindex="0"></div></div>`;
    document.body.appendChild(el);
    el.querySelector('#cl-close').onclick = close;
    return el;
  }
  /* Modal keys while open: Escape closes; Tab and Shift+Tab stay on Close and the scrollable body. The listener sits on the
     dialog and stops the event, so js/core/input.js (which swallows Tab and maps Escape to back/pause) never sees it. */
  function onKey(e) {
    if (!isOpen()) return;
    const k = e.key;
    if (k === 'Escape' || k === 'Esc') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (k !== 'Tab') return;
    e.preventDefault(); e.stopPropagation();
    const stops = [el.querySelector('#cl-close'), el.querySelector('#cl-body')];
    const at = stops.indexOf(document.activeElement);
    stops[(at < 0 ? 0 : at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus({ preventScroll: true });
  }
  function open() {
    const entries = list();
    if (!entries.length) return false;
    mount();
    el.querySelector('#cl-title').textContent = G.L('changelog.title');
    el.querySelector('#cl-close').textContent = G.L('changelog.close');
    el.querySelector('#cl-body').innerHTML = entries.map(entryHtml).join('');
    const wasOpen = isOpen();
    el.classList.remove('hidden');
    if (!wasOpen) {   // a repeated open keeps the first opener and adds no second listener
      opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      el.addEventListener('keydown', onKey);
    }
    el.querySelector('#cl-close').focus({ preventScroll: true });
    markSeen(entries[0].version);
    return true;
  }
  function close() {
    if (!el || !isOpen()) return;
    el.classList.add('hidden');
    el.removeEventListener('keydown', onKey);
    const back = opener; opener = null;
    if (back && back.isConnected) back.focus({ preventScroll: true });   // the What's new button, or the menu control
  }
  const isOpen = () => !!el && !el.classList.contains('hidden');

  /* Called by the menu on every open (js/ui/menu.js). After the menu has painted, the newest version opens once if
     nothing else is on screen; a busy menu waits for a later open. */
  function mountMenu() {
    const newsClose = document.getElementById('news-close');
    if (newsClose && !document.getElementById('btn-changelog')) {
      const b = document.createElement('button');
      b.id = 'btn-changelog'; b.type = 'button'; b.className = 'btn small'; b.textContent = G.L('changelog.open');
      b.onclick = open;
      newsClose.before(b);
    }
    const top = list()[0];
    if (!top || seen() === top.version) return;
    setTimeout(() => {
      if (seen() === top.version || isOpen()) return;
      const other = [...document.querySelectorAll('.scr:not(.hidden)')].some(s => s.id !== 'scr-menu');
      if (!other && G.UI.isOpen('scr-menu')) open();
    }, 0);
  }

  return { open, close, isOpen, mountMenu, entryHtml };
})();
