/* rc-1.1b: the Contact button in the top bar (a code envelope until the sheet 10 art arrives) and its small window. The address
   is not translated. 1.2: the thank-you line left Legal notice (owner, 23.10); the MIT notice stays in LICENSE
   and CREDITS.md, linked from that window. 27.10 (owner): the game mail replaces the personal address and X link. */
G.ContactUI = (() => {
  const MAIL = G.LINKS.mail;
  const DISCORD_URL = G.LINKS.discord;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Envelope drawn in code (crisp pixels), the fallback until assets/ui/top-contact.png exists.
  const ENVELOPE = size => `<svg class="pix" width="${size}" height="${size}" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">` +
    '<rect x="1" y="3" width="10" height="7" fill="#101018"/><rect x="2" y="4" width="8" height="5" fill="#f4f6fb"/>' +
    '<rect x="2" y="4" width="1" height="1" fill="#7a8fc7"/><rect x="3" y="5" width="1" height="1" fill="#7a8fc7"/><rect x="4" y="6" width="1" height="1" fill="#7a8fc7"/>' +
    '<rect x="5" y="7" width="2" height="1" fill="#7a8fc7"/><rect x="7" y="6" width="1" height="1" fill="#7a8fc7"/><rect x="8" y="5" width="1" height="1" fill="#7a8fc7"/><rect x="9" y="4" width="1" height="1" fill="#7a8fc7"/></svg>';
  // Stand-in for the Discord mark until the official file is added (a plain chat bubble, not the Discord logo).
  const BUBBLE = size => `<svg class="pix" width="${size}" height="${size}" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">` +
    '<rect x="1" y="1" width="10" height="8" fill="#101018"/><rect x="2" y="2" width="8" height="6" fill="#f4f6fb"/><rect x="3" y="9" width="2" height="2" fill="#101018"/>' +
    '<rect x="3" y="8" width="1" height="2" fill="#f4f6fb"/><rect x="4" y="4" width="1" height="2" fill="#5865f2"/><rect x="7" y="4" width="1" height="2" fill="#5865f2"/></svg>';
  let el = null;

  /* 1.2: the Discord button icon, top bar ('top') or main menu ('menu'). The official white Discord mark, unmodified
     (assets/ui/discord-mark@2x.png from the Discord brand kit, see CREDITS.md), sits in the 20/32 centre of the artist's
     frame (assets/ui/<where>-discord-frame@2x.png, art sheet 12 #16). Without the frame the mark fills our standard
     button; without the mark the code bubble stands in. */
  function discordIcon(where, size) {
    const has = id => !!(G.ITEM_ART && G.ITEM_ART.ui.includes(id));
    const framed = has(where + '-discord-frame'), inner = framed ? Math.round(size * 20 / 32) : size;
    const mark = has('discord-mark') ? `<img class="pix discord-mark" src="assets/ui/discord-mark@2x.png" width="${inner}" height="${inner}" alt="" draggable="false">` : BUBBLE(inner);
    const frame = framed ? `background-image:url(assets/ui/${where}-discord-frame@2x.png)` : '';
    const box = where === 'menu' ? '' : `width:${size}px;height:${size}px;`;           // The menu sizes its icons in CSS.
    return `<span class="discord-ic${framed ? ' framed' : ''}" style="${box}${frame}">${mark}</span>`;
  }
  const openDiscord = () => openLink(DISCORD_URL);

  // Outside links: Telegram's own browser inside the Mini App, a new tab elsewhere.
  function openLink(url) {
    const tg = window.Telegram && window.Telegram.WebApp;
    if (tg && tg.initData && typeof tg.openLink === 'function') tg.openLink(url);
    else window.open(url, '_blank', 'noopener');
  }

  function open() {
    if (!el) {
      el = document.createElement('section');
      el.id = 'scr-contact'; el.className = 'scr dim hidden'; el.style.zIndex = 62;
      document.body.appendChild(el);
      el.addEventListener('click', e => { if (e.target === el) close(); });
      addEventListener('keydown', e => { if (e.key === 'Escape' && !el.classList.contains('hidden')) { e.stopPropagation(); close(); } }, true);
    }
    const mail = `<a href="mailto:${MAIL}" class="contact-mail" translate="no">${MAIL}</a>`;
    // 27.10 (owner): the only official site and channels; the names and addresses are not translated.
    const official = esc(G.L('contact.official', '\u0000', G.GAME_NAME, '\u0001', '\u0002'))
      .replace('\u0000', `<span translate="no">${esc(new URL(G.LINKS.site).host)}</span>`)
      .replace('\u0001', `<a href="${G.LINKS.telegram}" class="contact-tg" target="_blank" rel="noopener" translate="no">@${esc(G.LINKS.telegramBot)}</a>`)
      .replace('\u0002', `<a href="mailto:${MAIL}" class="contact-official-mail" translate="no">${MAIL}</a>`);
    el.innerHTML = `<div class="box contact-box pt-frame"><div class="row between"><h2>${esc(G.L('contact.title'))}</h2>
      <button class="btn small ghost" id="contact-close">${esc(G.L('html.4b0816bbd5'))}</button></div>
      <p class="contact-text">${esc(G.L('contact.text', '\u0000')).replace('\u0000', mail)}</p>
      <p class="contact-official">${official}</p>
      <a href="${DISCORD_URL}" class="btn small ghost contact-discord" target="_blank" rel="noopener" aria-label="${esc(G.L('contact.discordLabel'))}">${esc(G.L('contact.discord'))}</a></div>`;
    el.querySelector('#contact-close').onclick = close;
    el.querySelector('.contact-discord').onclick = e => { e.preventDefault(); openLink(DISCORD_URL); };
    el.querySelector('.contact-tg').onclick = e => { e.preventDefault(); openLink(G.LINKS.telegram); };
    el.classList.remove('hidden');
  }
  function close() { if (el) el.classList.add('hidden'); }

  /* 1.3.1 (D-346): the official site line. 'login' is the short line on the sign-in screen; 'notice' is the full text with
     the official channels, shown in About and just above the menu credits. The site, names and addresses are not translated. */
  function officialHtml(kind) {
    const site = `<span translate="no">${esc(new URL(G.LINKS.site).host)}</span>`;
    if (kind === 'login') return esc(G.L('official.login', '\u0000')).replace('\u0000', site);
    const channels = esc(G.L('official.channels', '\u0000', '\u0001', '\u0002'))
      .replace('\u0000', `<a href="${G.LINKS.telegram}" data-official-link target="_blank" rel="noopener" translate="no">@${esc(G.LINKS.telegramBot)}</a>`)
      .replace('\u0001', `<a href="${DISCORD_URL}" data-official-link target="_blank" rel="noopener" translate="no">Discord</a>`)
      .replace('\u0002', `<a href="mailto:${MAIL}" translate="no">${MAIL}</a>`);
    return `<span class="official-notice">${esc(G.L('official.notice', '\u0000', G.GAME_NAME)).replace('\u0000', site)}</span> <span class="official-channels">${channels}</span>`;
  }

  /* The menu copy steps aside wherever it would touch anything painted on the menu screen or the top bar: larger
     interface sizes and short windows bring the partner column down to it. Measured each time, not listed by size. */
  function fitOfficial() {
    const block = document.getElementById('credits-official'), line = document.getElementById('credits-line');
    if (!block || !line) return;
    block.classList.remove('official-off');
    if (!block.getClientRects().length) return;
    const o = block.getBoundingClientRect(), PAD = 2;
    const paints = e => e.children.length === 0 || /^(BUTTON|IMG|CANVAS|A)$/.test(e.tagName) || e.classList.contains('menu-group') || e.classList.contains('partner-card');
    for (const e of document.querySelectorAll('#scr-menu:not(.hidden) *, #topbar:not(.hidden) *')) {
      if (line.contains(e) || !paints(e)) continue;
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || r.left >= o.right + PAD || o.left >= r.right + PAD || r.top >= o.bottom + PAD || o.top >= r.bottom + PAD) continue;
      const c = getComputedStyle(e);
      if (c.visibility === 'hidden' || +c.opacity === 0) continue;
      block.classList.add('official-off'); return;
    }
  }

  function init() {
    const login = document.getElementById('login-official'), credits = document.getElementById('credits-official');
    if (login) login.innerHTML = officialHtml('login');
    if (credits) credits.innerHTML = officialHtml('notice');
    // Fit again when the window, the interface size, the menu or the footer itself changes.
    let fitPending = false;
    const fit = () => {
      if (fitPending) return;
      fitPending = true;
      requestAnimationFrame(() => { fitPending = false; fitOfficial(); });
    }, menu = document.getElementById('scr-menu');
    addEventListener('resize', fit);
    if (window.MutationObserver) {
      const mo = new MutationObserver(fit);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
      if (menu) mo.observe(menu, { attributes: true, attributeFilter: ['class'] });
    }
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(fit);
      document.querySelectorAll('#credits-line, #scr-menu .menu-left, #scr-menu .menu-groups').forEach(e => ro.observe(e));
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    // Outside links open in Telegram's own browser inside the Mini App, as in the Contact window.
    document.addEventListener('click', e => {
      const a = e.target.closest && e.target.closest('a[data-official-link]');
      if (a) { e.preventDefault(); openLink(a.href); }
    });
    const settings = document.getElementById('btn-settings');
    if (settings && !document.getElementById('btn-contact')) {
      const b = document.createElement('button');
      b.id = 'btn-contact'; b.className = 'btn small ghost'; b.title = G.L('contact.title');
      b.innerHTML = G.ItemIcons.topHtml('contact', 20, ENVELOPE(20));
      b.onclick = open;
      settings.parentNode.insertBefore(b, settings);
    }
    // 1.2: Discord in the top bar, before Contact.
    const contact = document.getElementById('btn-contact');
    if (contact && !document.getElementById('btn-discord')) {
      const d = document.createElement('button');
      d.id = 'btn-discord'; d.type = 'button'; d.className = 'btn small ghost';
      d.title = G.L('contact.discordLabel'); d.setAttribute('aria-label', G.L('contact.discordLabel'));
      d.innerHTML = discordIcon('top', 20);
      d.onclick = openDiscord;
      contact.parentNode.insertBefore(d, contact);
    }
  }
  return { init, open, close, openLink, openDiscord, discordIcon, officialHtml, ENVELOPE };
})();
