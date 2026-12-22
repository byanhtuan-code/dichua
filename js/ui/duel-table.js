/* Weekly and season tables (P5). The rows come from GET /api/duel/board, the same endpoint the server tests use; the
   client only sorts nothing and never computes a rating. The caller place is highlighted when the answer carries it. */
G.DuelTable = (() => {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function rows(container, board) {
    const head = `<tr><th>${esc(G.L('duel.place'))}</th><th>${esc(G.L('duel.player'))}</th><th>${esc(G.L('duel.wins'))}</th>`
      + `<th>${esc(G.L('duel.losses'))}</th><th>${esc(G.L('duel.points'))}</th></tr>`;
    const body = board.rows.length
      ? board.rows.map(r => `<tr${board.me && r.account_id === board.me.account_id ? ' class="me"' : ''}><td>${r.place}</td>`
        + `<td>${esc(r.name || '—')}</td><td>${r.wins | 0}</td><td>${r.losses | 0}</td><td>${r.points | 0}</td></tr>`).join('')
      : `<tr><td colspan="5" class="empty">${esc(G.L('duel.noGames'))}</td></tr>`;
    let meRow = '';
    if (board.me && !board.rows.some(r => r.account_id === board.me.account_id)) {
      meRow = `<tr class="me"><td>${board.me.place || '—'}</td><td>${esc(board.me.name || G.L('duel.you'))}</td>`
        + `<td>${board.me.wins | 0}</td><td>${board.me.losses | 0}</td><td>${board.me.points | 0}</td></tr>`;
    }
    container.innerHTML = `<table class="duel-table"><thead>${head}</thead><tbody>${body}${meRow}</tbody></table>`;
  }

  async function render(container, period) {
    const board = await G.DuelNet.board(period || 'week');
    rows(container, board);
    return board;
  }

  return { render };
})();
