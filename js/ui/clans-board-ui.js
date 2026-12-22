// Clans V2 block 1: Clans tab of the Leaderboard window and the "How clans work" popup. Logic and kit markup only;
// the window style belongs to its screen owner. Shown only while the server reports CLAN_BOARD_ENABLED (G.Clans.feature).
G.ClansBoard = (() => {
  const t = k => G.L('clans.' + k);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => (Number(n) || 0).toLocaleString(G.I18n?.locale?.() || 'en');
  const available = () => !!(G.Clans && G.Clans.feature && G.Clans.feature('board'));
  function emblemHtml(icon) {
    const img = G.ClansUI?.emblem?.(icon);
    if (!img) return '';
    img.width = 24; img.height = 24; img.setAttribute('aria-hidden', 'true'); img.alt = '';
    return img.outerHTML;
  }
  const row = x => `<tr${x.mine ? ' class="mine"' : ''}><td class="rk">${esc(x.rank)}</td><td><span class="clans-board-name">${emblemHtml(x.icon)}<b translate="no">${esc(x.name)}</b>${Number.isSafeInteger(x.level) ? `<small class="clans-board-level">${esc(G.L('clans.levelShort', x.level))}</small>` : ''}</span></td>
    <td class="num">${esc(x.members)}</td><td translate="no">${esc(x.best || '—')}</td><td class="num">${x.rank === 1 ? '—' : '−' + num(x.gap)}</td><td class="num">${num(x.points)}</td></tr>`;
  // Pure markup for one server answer; states: loading (null), error, empty, filled. Exported for tests.
  function boardHtml(r) {
    if (!r) return `<p class="sub" role="status">${esc(t('loading'))}</p>`;
    if (!r.ok) return `<p class="sub" role="status">${esc(t('boardError'))}</p><button type="button" class="btn small" data-clans-board-refresh>${esc(t('refresh'))}</button>`;
    const head = `<p class="sub">${esc(G.L('clans.boardAllTime'))}${esc(t('separator'))}${esc(G.L('clans.boardCount', r.clanCount))}</p>`
      + (r.pendingReceipts ? `<p class="sub" role="status">${esc(t('weeklySync'))}</p><button type="button" class="btn small" data-clans-board-refresh>${esc(t('refresh'))}</button>` : '');
    if (!r.top.length) return head + `<p class="sub">${esc(t('boardEmpty'))}</p>`;
    return head + `<div class="clans-table-wrap"><table class="on-table"><thead><tr><th scope="col" class="rk">${esc(t('weeklyRank'))}</th><th scope="col">${esc(t('boardClan'))}</th>
      <th scope="col" class="num">${esc(t('members'))}</th><th scope="col">${esc(t('boardBest'))}</th><th scope="col" class="num">${esc(t('boardGap'))}</th><th scope="col" class="num">${esc(t('weeklyPoints'))}</th></tr></thead>
      <tbody>${r.top.map(row).join('')}</tbody></table></div>`;
  }
  // "Your clan" bar: own place and points, or a Find a clan button when the player has no clan.
  function mineHtml(r, inClan) {
    if (!r || !r.ok) return '';
    if (!inClan) return `<button type="button" class="btn small" data-clans-find>${esc(t('findClan'))}</button>`;
    if (!r.own) return '';
    return esc(G.L('clans.boardMine', r.own.rank, r.own.name, num(r.own.points)));
  }
  // Leaderboard window tab. alive() says whether the window still shows this request.
  async function render(board, mine, alive = () => true) {
    board.innerHTML = boardHtml(null); mine.textContent = '';
    const r = await G.Clans.board();
    if (!alive()) return;
    if (r.disabled) { board.innerHTML = `<p class="sub">${esc(G.L('online.offline'))}</p>`; return; }
    board.innerHTML = boardHtml(r);
    const inClan = !!G.Clans.inClan?.();
    mine.innerHTML = mineHtml(r, inClan);
    board.querySelectorAll('[data-clans-board-refresh]').forEach(b => { b.onclick = () => render(board, mine, alive); });
    mine.querySelectorAll('[data-clans-find]').forEach(b => { b.onclick = () => G.ClansUI?.openDirectory?.(); });
  }
  // How clans work: every paragraph is bound to the server's rules summary (server/pt-clans-rules.js), so the text describes only
  // what this build does. A point source shows only while its weight is above 0; the wins requirement only while it is enforced.
  // Pure: returns [[titleKey, [[textKey, ...args], ...]], ...]. Exported for tests.
  const SOURCES = [['knockout', 'howPointsKnockout'], ['guardian', 'howPointsGuardian'], ['alpha', 'howPointsAlpha'], ['legendary', 'howPointsLegendary'], ['win', 'howPointsWin']];
  function howSections(rules) {
    const r = rules || {}, out = [], pts = r.points || {};
    const lines = [];
    if (pts.mode === 'days') lines.push(['howPointsDays']);
    else {
      const on = SOURCES.filter(([k]) => Number(pts.weights?.[k]) > 0);
      if (on.length) { lines.push(['howPointsRuns'], ...on.map(([k, key]) => [key, pts.weights[k]])); if (Number(pts.cap) > 0) lines.push(['howPointsCap', pts.cap]); }
      else lines.push(['howPointsOff']);
    }
    out.push(['howPointsTitle', lines]);
    out.push(['howBoardTitle', [['howBoard']]]);
    const f = r.founding;
    out.push(['howFoundTitle', f ? [['howFound', f.cost, f.days], ...(Number(f.wins) > 0 ? [['howFoundWins', f.wins]] : [])] : [['howFoundFree']]]);
    if (r.seats) out.push(['howSeatsTitle', [['howSeats', r.seats.initial], ...(Number(r.seats.step) > 0 ? [['howSeatsBank', r.seats.step, r.seats.max]] : [])]]);
    out.push(['howJoinTitle', [['howJoin']]]);
    out.push(['howRolesTitle', [['howRoles'], ...(Number(r.handoverDays) > 0 ? [['howRolesHandover', r.handoverDays]] : [])]]);
    return out;
  }
  let popup = null;
  function closeHow() { if (popup) { popup.remove(); popup = null; } }
  function howItWorks(rules = G.Clans?.rules?.()) {
    closeHow();
    const panel = document.createElement('section');
    panel.className = 'scr dim clans-dialog clans-how'; panel.id = 'clans-how'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', 'clans-how-title');
    const body = howSections(rules).map(([title, lines]) => `<h3>${esc(t(title))}</h3>${lines.map(([key, ...args]) => `<p>${esc(G.L('clans.' + key, ...args.map(num)))}</p>`).join('')}`).join('');
    panel.innerHTML = `<div class="box clans-box"><div class="row between clans-header"><h2 id="clans-how-title">${esc(t('howTitle'))}</h2><button type="button" class="btn small ghost" data-close>${esc(t('close'))}</button></div>
      <div class="clans-body">${body}</div></div>`;
    panel.querySelector('[data-close]').addEventListener('click', closeHow);
    panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeHow(); } });
    document.body.append(panel); popup = panel;
    panel.querySelector('[data-close]').focus();
    return panel;
  }
  return { available, render, boardHtml, mineHtml, howItWorks, closeHow, howSections };
})();
