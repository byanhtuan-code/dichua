/* Public trainer card. Reads the existing nick-based profile; never writes a save. */
G.TrainerCard = (() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let root = null, serial = 0, previousFocus = null, historyKey = null, initialized = false, backPending = null;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  function model(data) {
    if (!data || !data.player || typeof data.player.nick !== 'string' || !data.player.nick.trim()) return null;
    const p = data.player, extra = data, runs = Array.isArray(data.best) ? data.best : [];
    return {
      nick: p.nick, dex: p.avatarDex || data.recent?.[0]?.partner || 0,
      shiny: !!p.avatarDex && p.avatarShiny === true, frame: typeof p.frame === 'string' ? p.frame : '', art: typeof p.avatarArt === 'string' ? p.avatarArt : '',
      title: typeof extra.title === 'string' ? extra.title : '',
      favs: (Array.isArray(extra.favs) ? extra.favs : []).slice(0, 3).filter(f => f && G.DEX_BY[f.dex]).map(f => ({ dex: f.dex, shiny: f.shiny === true })),
      best: runs.reduce((n, r) => Math.max(n, count(r.time) || 0), 0),
      level: runs.reduce((n, r) => Math.max(n, count(r.level) || 0), 0),
      bosses: count(extra.bosses), legends: count(extra.legends), medals: count(extra.medals), shinyCount: count(extra.shinySpecies)
    };
  }
  function close(fromPop = false) {
    serial++;
    if (!root) return;
    root.remove(); root = null;
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('popstate', onPop);
    if (!fromPop && historyKey && history.state?.trainerCard === historyKey) {
      // A new card waits for this queued navigation, otherwise it can be closed by the previous card's Back.
      backPending = new Promise(resolve => {
        let timer;
        const done = () => { clearTimeout(timer); window.removeEventListener('popstate', done); backPending = null; resolve(); };
        window.addEventListener('popstate', done, { once: true });
        timer = setTimeout(done, 500);
        history.back();
      });
    }
    historyKey = null;
    if (previousFocus?.isConnected) previousFocus.focus();
    previousFocus = null;
  }
  function onPop() { close(true); }
  function onKey(e) {
    if (!root) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    const focusable = [...root.querySelectorAll('button:not([disabled]),a[href]')];
    const first = focusable[0], last = focusable.at(-1);
    if (!first) return;
    if (e.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  }
  function color(frame) {
    const special = { season1: '#40D6FF', top100: '#FFD640', shiny10: '#9ae6ff', dex100: '#7dffa8', daily: '#ff9a3d', 'hw26-top50': '#bcafff' };
    const candidate = (frame.startsWith('type-') && G.U.TYPE_COLOR[frame.slice(5)]) || special[frame] || G.RegionRewards?.frameRing(frame);
    return /^#[\da-f]{3,8}$/i.test(candidate || '') ? candidate : '#304d86';
  }
  function render(data) {
    const m = model(data), content = root?.querySelector('[data-trainer-content]');
    if (!content) return;
    if (!m) { content.textContent = G.L('trainer.noData'); return; }
    const panel = root.querySelector('[data-trainer-panel]'), rank = G.TrainerRank?.describe(m.medals);
    panel.style.setProperty('--trainer-color', color(m.frame));
    if (rank) panel.dataset.trainerRank = String(rank.index);
    else delete panel.dataset.trainerRank;
    const value = n => n === null ? '—' : String(n);
    const metrics = [['best', G.U.mmss(m.best)], ['level', value(m.level)], ['bosses', value(m.bosses)], ['legends', value(m.legends)], ['medals', value(m.medals)], ['shiny', value(m.shinyCount)]];
    content.innerHTML = `<div class="on-prof-head">${G.OnlineUI.avatar(m.dex, m.shiny, m.frame, 56, m.art)}<div><h2 id="trainer-card-title" translate="no">${esc(m.nick)}</h2>${rank ? `<p class="w4-rank-label">${esc(G.L('w4.rank.label', G.L(rank.key)))}</p>` : ''}${m.title ? `<p>${esc(m.title)}</p>` : ''}</div></div>
      <div class="row" data-trainer-favorites>${m.favs.map(f => G.UI.portrait(f.dex, f.shiny, 48)).join('')}</div>
      <dl class="trainer-card-metrics">${metrics.map(([key, v]) => `<div><dt>${esc(G.L('trainer.' + key))}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <div class="row wrap"><button class="btn gold" data-trainer-full>${esc(G.L('trainer.full'))}</button><button class="btn" data-trainer-share>${esc(G.L('online.share'))}</button></div>`;
    content.querySelector('[data-trainer-full]').onclick = () => { close(); G.OnlineUI.openProfile(m.nick); };
    content.querySelector('[data-trainer-share]').onclick = () => G.OnlineUI.share(m.nick);
  }
  async function open(nick) {
    if (typeof nick !== 'string' || !nick.trim() || nick.length > 32) return false;
    const beforeWait = serial;
    if (backPending) await backPending;
    if (beforeWait !== serial) return false;
    const oldKey = historyKey, oldFocus = previousFocus;
    if (root) close(true);
    const id = ++serial;
    previousFocus = oldFocus || document.activeElement;
    root = document.createElement('section');
    root.className = 'trainer-card-overlay';
    root.innerHTML = `<div class="box pt-frame trainer-card-panel" data-trainer-panel role="dialog" aria-modal="true" aria-label="${esc(G.L('trainer.title'))}"><button class="btn small" data-trainer-close aria-label="${esc(G.L('trainer.close'))}">&#215;</button><div data-trainer-content aria-live="polite">${esc(G.L('online.loading'))}</div></div>`;
    root.addEventListener('click', e => { if (e.target === root) close(); });
    root.querySelector('[data-trainer-close]').onclick = () => close();
    document.body.appendChild(root);
    root.querySelector('button').focus();
    document.addEventListener('keydown', onKey, true);
    historyKey = oldKey || 'trainer-' + id;
    try { if (!oldKey) history.pushState({ ...(history.state || {}), trainerCard: historyKey }, ''); }
    catch { historyKey = null; }
    window.addEventListener('popstate', onPop);
    try {
      const response = await G.Server.profile(nick);
      if (!root || id !== serial) return false;
      render(response.status === 200 ? response.body : null);
    } catch { if (root && id === serial) render(null); }
    return true;
  }
  function init() {
    if (initialized) return;
    initialized = true;
    const style = document.createElement('style');
    style.textContent = '.trainer-card-overlay{position:fixed;inset:0;z-index:85;background:#0009;display:flex;align-items:center;justify-content:center;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));box-sizing:border-box}.trainer-card-panel{--trainer-color:#304d86;background:linear-gradient(145deg,var(--trainer-color),#16283e 70%);border-image-slice:4;width:100%;max-width:480px;max-height:100%;overflow:auto;overscroll-behavior:contain;padding:20px;box-sizing:border-box}.trainer-card-panel>[data-trainer-close]{float:right;min-width:44px;min-height:44px}.trainer-card-panel h2{font-size:24px;overflow-wrap:anywhere;margin:0}.trainer-card-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.trainer-card-metrics dd{margin:0;font-weight:bold}.trainer-card-panel [data-trainer-favorites]{gap:16px;margin-top:16px}.trainer-card-panel button{min-height:44px}.trainer-card-panel .on-prof-head{gap:16px;clear:both}.fr-list .fr-name>b{cursor:pointer}';
    document.head.appendChild(style);
    // Capture before each table's existing full-profile handler, preserving the underlying screen.
    document.addEventListener('click', e => {
      const link = e.target.closest?.('[data-board-nick],.on-plink[data-nick],[data-fp],.fr-list .fr-name>b');
      const nick = link && (link.dataset.boardNick || link.dataset.nick || link.dataset.fp || (link.matches('.fr-list .fr-name>b') ? link.textContent : ''));
      if (!nick) return;
      e.preventDefault(); e.stopImmediatePropagation(); open(nick);
    }, true);
  }
  return { open, close, model, init, get isOpen() { return !!root; } };
})();
