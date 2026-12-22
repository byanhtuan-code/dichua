/* "What's new" screen: a feed of article cards with an article pane on wide screens, or a list that opens one article at a time on phones. Unread articles carry a red dot and the menu button shows how many are unread; read state is stored on this device. */
G.NewsUI = (() => {
  const $ = G.UI.$;
  const KEY = 'pt.news.read';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TAG = { new: 'news.tagNew', patch: 'news.tagPatch', update: 'news.tagUpdate' };
  // Catalog text is escaped first; **bold** is the only markup it may carry.
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const plain = s => String(s).replace(/\*\*(.+?)\*\*/g, '$1');
  function block(b) {
    if (typeof b === 'string') return `<p>${inline(b)}</p>`;
    if (b.h) return `<h4 class="news-h">${inline(b.h)}</h4>`;
    if (b.ul) return `<ul class="news-ul">${b.ul.map(li => `<li>${inline(li)}</li>`).join('')}</ul>`;
    // A callout opens with its own words (for example **Important:**); the kind only sets its colour and mark.
    return `<div class="news-note ${b.kind === 'warn' ? 'warn' : 'info'}" role="note">${inline(b.note)}</div>`;
  }
  // Rich articles render their blocks; older ones keep one escaped paragraph per body entry.
  const articleHtml = a => a.blocks ? a.blocks.map(block).join('') : a.body.map(p => `<p>${esc(p)}</p>`).join('');
  let current = null;
  // Articles whose `requires` flag is off stay hidden (T024).
  const list = () => G.NEWS.filter(a => !a.requires || !!G[a.requires]);

  function read() { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) { return new Set(); } }
  function markRead(id) {
    const r = read(); r.add(id);
    try { localStorage.setItem(KEY, JSON.stringify([...r])); } catch (e) { /* Ignored. */ }
  }
  const unread = () => { const r = read(); return list().filter(a => !r.has(a.id)); };

  function init() {
    const b = $('btn-news');
    b.innerHTML = G.ItemIcons.topHtml('news', 18, G.Icons.html('book', 18)) + `<span>${G.L('news.button')}</span><b class="news-badge hidden"></b>`;
    b.onclick = open;
    $('news-close').onclick = close;
    refresh();
  }
  function refresh() {
    const n = unread().length, badge = $('btn-news').querySelector('.news-badge');
    $('btn-news').classList.toggle('new', n > 0);
    if (badge) { badge.textContent = n; badge.classList.toggle('hidden', !n); }
  }

  function fmt(d) {
    const [y, m, day] = d.split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleDateString(G.I18n.locale(), { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function renderList() {
    const r = read();
    $('news-list').innerHTML = list().slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).map(a =>
      `<button class="news-card cell${a.id === current ? ' on' : ''}${r.has(a.id) ? '' : ' unread'}" data-news="${esc(a.id)}">` +
      `<span class="news-meta"><span class="news-tag ${esc(a.tag)}">${G.L(TAG[a.tag] || TAG.update)}</span><small>${fmt(a.date)}</small><i class="news-dot"></i></span>` +
      `<b>${esc(a.headline || a.title)}</b><span class="news-sum">${esc(plain(a.sum || a.body[0] || ''))}</span></button>`).join('');
    $('news-list').querySelectorAll('[data-news]').forEach(el => { el.onclick = () => show(el.dataset.news); });
  }

  function renderArticle() {
    const a = list().find(x => x.id === current);
    $('news-article').innerHTML = a
      ? `<button class="btn small ghost news-back">${G.L('news.back')}</button>` +
        `<span class="news-tag ${esc(a.tag)}">${G.L(TAG[a.tag] || TAG.update)}</span> <small class="news-date">${fmt(a.date)}</small>` +
        `<h3>${esc(a.headline || a.title)}</h3>${articleHtml(a)}`
      : `<p class="news-pick">${G.L('news.pick')}</p>`;
    const back = $('news-article').querySelector('.news-back');
    if (back) back.onclick = () => { current = null; $('scr-news').classList.remove('reading'); renderList(); renderArticle(); };
  }

  function show(id) {
    current = id;
    markRead(id);
    $('scr-news').classList.add('reading');
    renderList(); renderArticle(); refresh();
    $('news-article').scrollTop = 0;
  }

  // rc-1.1b: the newest article (by date) opens at once in the right pane and is highlighted in the list;
  // on phones, where the list and the article take turns, the list shows first as before.
  const newest = () => list().slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
  function open() {
    $('scr-news').classList.remove('reading');
    $('scr-news').classList.remove('hidden');
    current = null; renderArticle();
    const pane = $('news-article'), wide = pane.offsetWidth > 0 && getComputedStyle(pane).display !== 'none';
    const top = newest();
    current = wide && top ? top.id : null;
    if (current) markRead(current);
    renderList(); renderArticle(); refresh();
  }
  function close() { $('scr-news').classList.add('hidden'); }

  return { init, open, close, show, refresh, articleHtml, list };
})();
