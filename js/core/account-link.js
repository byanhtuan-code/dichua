/* 1.15.1: one account in Telegram and in the browser. The Mini App and the browser keep separate cookies, and Google
   refuses sign-in inside Telegram, so the two are linked with a one-time code the server issues (/api/link/*):
   - Mini App -> browser: "Link with browser account" opens https://<site>/link?c=<code> in the external browser; the
     server keeps the code through the Google sign-in and lands on /?link=1, where this module asks which progress stays;
   - browser -> Mini App: "Play in Telegram" opens t.me/<bot>?startapp=link_<code>; the Mini App reads start_param.
   Saves are never added together: when both accounts hold progress the player keeps one, the other is archived on the
   server. After a link this browser takes the server's copy as it is (its own copy is kept as a local backup), so a
   local save never overwrites the chosen one. The code is only a hint here: the server checks it and the session. */
G.AccountLink = (() => {
  const K_PENDING = 'pt.link.pending', K_SEEN = 'pt.link.seen', TTL = 10 * 60 * 1000;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* Ignored. */ } };
  const tg = () => (window.Telegram && window.Telegram.WebApp) || null;
  const inTelegram = () => !!(tg() && tg().initData);
  let busy = false;

  // The browser side lands on /?link=1 after /link; the mark survives the Google sign-in round trip (10 minutes).
  (function captureReturn() {
    let p; try { p = new URLSearchParams(location.search); } catch (e) { return; }
    if (p.get('link') !== '1') return;
    write(K_PENDING, { at: Date.now() });
    p.delete('link');
    const q = p.toString();
    try { history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash); } catch (e) { /* Ignored. */ }
  })();

  // The Mini App side: start_param link_<code>. A Mini App reload keeps the same launch data, so a code is handled once.
  function telegramCode() {
    const p = G.TG && G.TG.startParam, m = /^link_([A-Za-z0-9_-]{16,59})$/.exec(p || '');
    return m && !(read(K_SEEN) || []).includes(m[1]) ? m[1] : '';
  }
  function markSeen(code) { if (code) write(K_SEEN, [code].concat(read(K_SEEN) || []).slice(0, 5)); }
  function webPending() { const p = read(K_PENDING); if (p && Date.now() - (p.at || 0) < TTL) return true; if (p) write(K_PENDING, null); return false; }
  const pending = () => !!(inTelegram() ? telegramCode() : webPending());

  function modal(html) {
    const el = document.createElement('section');
    el.className = 'scr dim cloud-modal link-modal'; el.style.zIndex = 80;
    el.innerHTML = `<div class="box center" style="width:min(560px,100%)">${html}</div>`;
    document.body.appendChild(el); return el;
  }
  // Buttons answer once: a double click or a second tap cannot send two requests.
  function ask(html, wire) {
    return new Promise(done => {
      const el = modal(html);
      el.querySelectorAll('[data-a]').forEach(b => {
        b.onclick = () => { el.querySelectorAll('button').forEach(x => { x.disabled = true; }); el.remove(); done(b.dataset.a); };
      });
      if (wire) wire(el);
    });
  }
  const btn = (a, key, cls = '') => `<button class="btn ${cls}" data-a="${a}">${esc(G.L(key))}</button>`;
  const row = (...b) => `<div class="row wrap" style="justify-content:center;gap:8px">${b.join('')}</div>`;

  function card(title, s) {
    const x = s || {}, n = v => (Number.isFinite(+v) ? +v : 0);
    return `<div class="cloud-card"><h3>${esc(title)}</h3><p>${esc(G.L('link.nick', x.nick || '—'))}</p>` +
      `<p>${esc(G.L('link.level', n(x.level), n(x.stars)))}</p><p>${esc(G.L('link.dust', n(x.dust)))}</p>` +
      `<p>${esc(G.L('link.caught', n(x.caught)))}</p><p>${esc(G.L('link.best', G.U.mmss(n(x.bestTime)), n(x.bestLevel)))}</p></div>`;
  }
  const empty = s => !s || s.empty === true || (s.empty == null && !(+s.caught > 0) && !(+s.runs > 0));

  const ERR = { 'clan-both':'clan-both', code: 'code', expired: 'code', used: 'code', 'not-found': 'code', linked: 'linked', 'signed-out': 'signin', disabled: 'server' };
  function errorKey(r) {
    if (r.status === 401) return 'link.err.signin';
    return 'link.err.' + ((r.body && ERR[r.body.error]) || 'server');
  }
  const post = (path, body) => G.Cloud.api(path, { method: 'POST', body: JSON.stringify(body || {}), timeout: 10000 });

  // flush() joins an upload already in flight (it carries the save as it was), and a 409 it settles (its own upload
  // that landed unanswered, or the player's choice of save) still answers false. The second call decides: it is true
  // only when nothing is left to upload or this upload landed.
  const synced = async () => { await G.Cloud.flush(); return G.Cloud.flush(); };

  // Every confirmation says what a link gives the other account: a link from someone else must not pass as a gift.
  const warn = () => `<p class="sub link-warn">${esc(G.L('link.warn'))}</p>`;

  /* Both sides of a code: preview, the player's choice, finish. Returns 'linked', 'cancel' or 'error'. A code that
     arrived from outside (from: the side that made it) first asks whether to go on at all; expired, used and repeated
     codes are answered by the preview before that, without the extra step. */
  async function run(code, from) {
    if (busy) return 'cancel';
    busy = true;
    try {
      // The server compares the latest progress of this browser, and a link keeps or archives the server's copy as it
      // is: with an upload that failed, or one that was already in flight with an older copy, stop before the preview.
      if (!(await synced())) { G.UI.toast(G.L('link.err.server'), 6000); return 'error'; }
      const body = code ? { code } : {};
      const pre = await post('/api/link/preview', body);
      if (pre.status !== 200 || !pre.body || !pre.body.ok) { G.UI.toast(G.L(errorKey(pre)), 6000); return 'error'; }
      let keep;
      if (pre.body.already) keep = null;
      else {
        if (from) {
          const go = await ask(`<h2>${esc(G.L('link.incomingTitle'))}</h2><p class="sub">${esc(G.L(from === 'tg' ? 'link.incomingTg' : 'link.incomingWeb'))}</p>` +
            row(btn('go', 'link.continue', 'gold'), btn('cancel', 'link.cancel')));
          if (go !== 'go') return 'cancel';
        }
        const t = pre.body.tg, w = pre.body.web, cards = (...c) => `<div class="cloud-cards">${c.join('')}</div>`;
        if (!empty(t) && !empty(w)) {
          for (;;) {
            keep = await ask(`<h2>${esc(G.L('link.choiceTitle'))}</h2><p class="sub">${esc(G.L('link.choiceText'))}</p>` +
              cards(card(G.L('link.tgCopy'), t), card(G.L('link.webCopy'), w)) +
              row(btn('tg', 'link.keepTg', 'gold'), btn('web', 'link.keepWeb', 'gold'), btn('cancel', 'link.cancel')));
            if (keep === 'cancel') return 'cancel';
            const sure = await ask(`<h2>${esc(G.L('link.confirmTitle'))}</h2><p class="sub">${esc(G.L(keep === 'tg' ? 'link.confirmTg' : 'link.confirmWeb'))}</p>` + warn() +
              row(btn('yes', 'link.link', 'gold'), btn('no', 'link.back')));
            if (sure === 'yes') break;
          }
        } else {
          // One account is empty (or both): nothing to choose, the progress that exists stays.
          keep = empty(t) && !empty(w) ? 'web' : 'tg';
          const only = keep === 'web' ? card(G.L('link.webCopy'), w) : card(G.L('link.tgCopy'), t);
          const a = await ask(`<h2>${esc(G.L('link.confirmTitle'))}</h2><p class="sub">${esc(G.L(empty(t) && empty(w) ? 'link.bothEmpty' : 'link.oneText'))}</p>` +
            (empty(t) && empty(w) ? '' : cards(only)) + warn() + row(btn('yes', 'link.link', 'gold'), btn('cancel', 'link.cancel')));
          if (a !== 'yes') return 'cancel';
        }
      }
      if (keep) {
        const fin = await post('/api/link/finish', Object.assign({ keep }, body));
        if (fin.status !== 200 || !fin.body || !fin.body.ok) { G.UI.toast(G.L(errorKey(fin)), 6000); return 'error'; }
      }
      await G.Cloud.afterLink();
      G.UI.toast(G.L('link.done'), 5000);
      return 'linked';
    } finally { busy = false; }
  }

  /* Called by G.Cloud.afterReady before the usual reconcile. Returns true when a link was made (the save is settled). */
  async function resume() {
    if (inTelegram()) {
      const code = telegramCode();
      if (!code) return false;
      markSeen(code);
      if (!G.Cloud.signedIn) { G.UI.toast(G.L('link.err.signin'), 6000); return false; }
      return (await run(code, 'web')) === 'linked';      // The code was made in a browser.
    }
    if (!webPending()) return false;
    if (!G.Cloud.signedIn) {
      // The code waits in the server's cookie; Google brings the player back here and the mark resumes the link.
      if (!G.Cloud.canSignIn) { write(K_PENDING, null); G.UI.toast(G.L('cloud.noteInApp'), 6000); return false; }
      const a = await ask(`<h2>${esc(G.L('link.signInTitle'))}</h2><p class="sub">${esc(G.L('link.signInText'))}</p>` +
        row(btn('google', 'cloud.signInGoogle', 'gold'), btn('cancel', 'link.cancel')));
      if (a === 'google' && G.Cloud.signIn()) return false;
      write(K_PENDING, null);
      return false;
    }
    write(K_PENDING, null);
    return (await run('', 'tg')) === 'linked';           // The code was made in the Mini App.
  }

  /* Settings: start a link from this side. */
  async function start() {
    if (busy || !G.Cloud.signedIn) return;
    busy = true;
    let r;
    // The other side's preview shows this side's numbers: upload pending progress first.
    try { if (await synced()) r = await post('/api/link/start'); } finally { busy = false; }
    if (!r) { G.UI.toast(G.L('link.err.server'), 6000); return; }
    if (r.status !== 200 || !r.body || !r.body.ok) { G.UI.toast(G.L(errorKey(r)), 6000); return; }
    const code = typeof r.body.code === 'string' && /^[A-Za-z0-9_-]{16,59}$/.test(r.body.code) ? r.body.code : '';
    if (inTelegram()) {
      const url = location.origin + '/link?c=' + encodeURIComponent(code);
      const open = () => { const a = tg(); try { if (a && a.openLink) a.openLink(url); else window.open(url, '_blank', 'noopener'); } catch (e) { /* Ignored. */ } };
      if (!code) { G.UI.toast(G.L(r.body.linked ? 'link.already' : 'link.err.server'), 5000); return; }
      open();
      const a = await ask(`<h2>${esc(G.L('link.openedTitle'))}</h2><p class="sub">${esc(G.L('link.openedText'))}</p>` +
        row(btn('done', 'link.finished', 'gold'), `<button class="btn" id="link-again">${esc(G.L('link.openAgain'))}</button>`, btn('close', 'link.close')),
        el => { el.querySelector('#link-again').onclick = open; });
      // The browser may have kept its progress: read the server's copy now (the usual reconcile, never a silent overwrite).
      if (a === 'done') await G.Cloud.refresh();
      return;
    }
    const base = G.TG && G.TG.SHARE_URL && /\?startapp$/.test(G.TG.SHARE_URL) ? G.TG.SHARE_URL : '';
    if (!base) { G.UI.toast(G.L('link.err.server'), 5000); return; }
    const url = code ? base + '=link_' + code : base;
    await ask(`<h2>${esc(G.L('link.tgTitle'))}</h2><p class="sub">${esc(G.L(code ? 'link.tgText' : 'link.already'))}</p>` +
      row(`<a class="btn gold" id="link-tg" href="${esc(url)}" target="_blank" rel="noopener">${esc(G.L('link.openTelegram'))}</a>`, btn('close', 'link.close')),
      el => { el.querySelector('#link-tg').addEventListener('click', () => setTimeout(() => el.querySelector('[data-a=close]')?.click(), 0)); });
  }

  return { pending, resume, start, get canStart() { return !!(G.Cloud.available && G.Cloud.signedIn && G.Cloud.linkEnabled); }, get inTelegram() { return inTelegram(); } };
})();
