/* Hidden leaderboard moderation screen. Access requires the moderation account and server authorization. Reports are sorted by count; moderators can remove entries, ban users or dismiss reports. Banned accounts can be restored. */
G.ModUI = (() => {
  const $ = G.UI.$;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let tab = 'rep';

  function init() {
    $('mod-back').onclick = () => G.RankingUI.open();
    $('mod-purge').onclick = async () => {
      if (!confirm(G.L('ui.2a61027dcf'))) return;
      const b = $('mod-purge');
      b.disabled = true;
      try {
        const r = await G.Ranking.purgeAbove(3600, (i, n) => { b.textContent = G.L('ui.f47cf51d36') + i + ' / ' + n + '…'; });
        G.UI.toast(G.L('ui.31ecaf7e2d') + r.rows + G.L('ui.0e451961ba') + r.boards + G.L('ui.cfbdd84cb0'), 5000);
      } catch (e) { G.UI.toast(G.L('ui.5e05881398') + (e.code || e.message), 5000); }
      b.disabled = false; b.textContent = G.L('ui.30cb7e54f0');
      render();
    };
    document.querySelectorAll('#mod-tabs .tab').forEach(t => { t.onclick = () => { tab = t.dataset.tab; render(); }; });
  }

  function open() {
    if (!G.Ranking.isAdmin()) return;
    G.UI.show('scr-mod', true);
    render();
  }

  const fmt = t => G.U.mmss(t || 0);
  const btn = (label, cls, fn) => { const b = document.createElement('button'); b.className = 'btn small ' + cls; b.textContent = label; b.onclick = fn; return b; };

  async function render() {
    document.querySelectorAll('#mod-tabs .tab').forEach(t => t.classList.toggle('on', t.dataset.tab === tab));
    const list = $('mod-list');
    list.innerHTML = G.L('ui.93da8ac47d');
    try {
      if (tab === 'rep') await renderReports(list);
      else await renderMarked(list);
    } catch (e) {
      list.innerHTML = G.L('ui.9c0d20dcdc') + esc(e.code || e.message) + ').</p>';
    }
  }

  /* Decode leaderboard IDs into mode and period labels. */
  function boardName(b) {
    const [m, p] = b.split('_');
    const mode = m === 'g' ? G.L('ui.dd18fd8637') : G.L('ui.9fc93acaa4');
    const per = p.startsWith('d') ? G.L('ui.565e9824d9') : p.startsWith('w') ? G.L('ui.4dd464d85e') : p.startsWith('m') ? G.L('ui.8311e539fa') : G.L('ui.bea29e92ac');
    const dex = (b.match(/_p(\d+)$/) || [])[1];
    return mode + ' · ' + per + (dex && G.DEX_BY[dex] ? G.L('ui.ab7830d623') + G.DEX_BY[dex].name : '');
  }
  // Arceus judgment at minute thirty limits most runs to roughly 32-33 minutes.
  const SUSPECT_T = 33 * 60;

  async function renderReports(list) {
    const groups = await G.Ranking.reports();
    list.innerHTML = groups.length ? '' : G.L('ui.405c5706d7');
    for (const g of groups) {
      const row = document.createElement('div');
      row.className = 'rk-row mod-row rep';
      const mode = g.board.startsWith('g_') ? 'g' : 's';
      // Current leaderboard entry: level, defeats and species.
      const info = await G.Ranking.entryInfo(g.board, g.e).catch(() => null);
      const t = info ? info.t : g.t;
      const sus = t > SUSPECT_T;
      const mons = document.createElement('span');
      mons.className = 'mons';
      if (info) info.dex.forEach((d, i) => { if (G.DEX_BY[d]) mons.appendChild(G.UI.spriteCanvas(d, 44, 40, { scale: 1, shiny: !!(info.shiny || [])[i] })); });
      row.innerHTML = `<span class="pos" title="veces reportada">${g.n}×</span>`;
      row.appendChild(mons);
      row.insertAdjacentHTML('beforeend', `<span class="who"><b translate="no">${g.names.map(esc).join(' · ')}</b>
          <small>${esc(boardName(g.board))}${info ? G.L('text.ac8fb15f79') + (info.lv || 1) + ' · ' + (info.kills || 0).toLocaleString(G.I18n.locale()) + G.L('ui.bbe72b5c21') : G.L('ui.24a97eb56f')}</small>
          ${sus ? G.L('ui.3ef12e58ee') : ''}</span>
        <span class="time${sus ? ' mod-warn' : ''}">${fmt(t)}</span>`);
      const acts = document.createElement('span');
      acts.className = 'mod-acts';
      const busy = async (fn, msg) => {
        acts.querySelectorAll('button').forEach(b => { b.disabled = true; });
        try { await fn(); G.UI.toast(msg); row.remove(); }
        catch (e) { G.UI.toast(G.L('ui.5e05881398') + (e.code || e.message)); acts.querySelectorAll('button').forEach(b => { b.disabled = false; }); }
      };
      acts.append(
        btn(G.L('ui.c535f29219'), 'ghost', () => busy(async () => {
          await G.Ranking.removeEverywhere(g.e, mode, [], g.board);
          await G.Ranking.dismiss(g.ids);
        }, G.L('ui.3cbbaba41e'))),
        btn(G.L('ui.2488308c83'), 'danger', () => {
          if (!confirm(G.L('ui.96728564e2') + g.names.join(', ') + G.L('ui.338c281a17'))) return;
          busy(async () => {
            const uids = g.e.split('_');
            for (const u of uids) await G.Ranking.setMarked(u, true).catch(() => {});
            await G.Ranking.removeEverywhere(g.e, mode, [], g.board);
            await G.Ranking.dismiss(g.ids);
          }, G.L('ui.22572ca543'));
        }),
        btn(G.L('ui.63a77c77e0'), 'ghost', () => busy(() => G.Ranking.dismiss(g.ids), G.L('ui.710ea1c0b6')))
      );
      row.appendChild(acts);
      list.appendChild(row);
    }
  }

  async function renderMarked(list) {
    const accs = await G.Ranking.markedAccounts();
    list.innerHTML = accs.length ? '' : G.L('ui.cfe40fe166');
    for (const a of accs) {
      const row = document.createElement('div');
      row.className = 'rk-row mod-row';
      row.innerHTML = G.L('ui.921a480653', esc(a.name), a.coins.toLocaleString(G.I18n.locale()), a.t1, a.t10, a.owned, esc(a.uid));
      const acts = document.createElement('span');
      acts.className = 'mod-acts';
      acts.append(btn(G.L('ui.243c254c26'), 'ghost', async () => {
        try { await G.Ranking.setMarked(a.uid, false); G.UI.toast(G.L('ui.84a2441086')); row.remove(); }
        catch (e) { G.UI.toast(G.L('ui.5e05881398') + (e.code || e.message)); }
      }));
      row.appendChild(acts);
      list.appendChild(row);
    }
  }

  return { init, open };
})();
