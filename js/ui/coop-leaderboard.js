/* Co-op leaderboard view (spec: reports/COOP-LEADERBOARD-TZ-144-20261116.md). It renders the two co-op boards in the same
   table layout as the ranking and clan leaderboards, and it explains the one thing the ranked path adds: the boards rank
   server-stored, server-checked rows only, so a run that was stored unranked is explained instead of silently missing.
   Text comes from the language catalogs (coopLb.* keys, plus the board.* / boardLabels.* keys the window already uses).

   The view is OFF by default, like the server flag it belongs to: `active()` is false until a server answer that carries
   `ranked: true` turns it on (js/net/coop-board-client.js and js/ui/online-ui.js call setRanked). With it off the released
   window renders the released markup and nothing here runs, so the released board is byte for byte unchanged.

   The functions are pure strings so the view can be checked without a DOM; nothing here reads a score from the client. */
G.CoopLeaderboard = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // OFF until the server says the boards are running the ranked rules. Never enabled by a URL flag or a local setting.
  let ranked = false;
  const active = () => ranked === true;
  const setRanked = on => { ranked = on === true; };

  /* The four statuses the route can answer with, as text: a board that is not migrated yet, an offline window, a table
     with rows and an empty table. The same keys the released window uses, so no message is duplicated. */
  const notice = ({ status, body, soon }) => {
    if (status !== 200) return esc(soon ? G.L('board.coopSoon') : G.L('online.offline'));
    return (body && body.ranked === true) ? esc(G.L('coopLb.rankedOnly')) : '';
  };

  const rowsBest = rows => `<table class="on-table"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th>${esc(G.L('board.colTeam'))}</th><th class="num">${esc(G.L('board.colTime'))}</th><th class="num">${esc(G.L('boardLabels.knockouts'))}</th></tr></thead><tbody>${
    rows.map(x => `<tr><td class="rk">${x.rank}</td><td translate="no">${esc((x.team || []).join(', '))}</td><td class="num">${G.U.mmss(x.timeMs / 1000)}</td><td class="num">${x.kills.toLocaleString(G.I18n.locale())}</td></tr>`).join('')
  }</tbody></table>`;

  const rowsKills = (rows, myNick) => `<table class="on-table"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th>${esc(G.L('board.colPlayer'))}</th><th class="num">${esc(G.L('boardLabels.knockouts'))}</th><th class="num">${esc(G.L('board.colRuns'))}</th></tr></thead><tbody>${
    rows.map(x => `<tr class="${x.nick === myNick ? 'mine' : ''}"><td class="rk">${x.rank}</td><td translate="no">${esc(x.nick)}</td><td class="num">${x.kills.toLocaleString(G.I18n.locale())}</td><td class="num">${x.runs}</td></tr>`).join('')
  }</tbody></table>`;

  /* One panel of one board. `kind` is 'best' (team runs) or 'kills' (weekly per player); `status` and `body` are the
     answer of /api/coop-board/* as the net layer returns it. The tabs themselves stay with the window. */
  function panel({ kind = 'best', status, body, soon = false, myNick = null } = {}) {
    const head = notice({ status, body, soon });
    const rows = status === 200 && body && Array.isArray(body.rows) ? body.rows : [];
    if (status !== 200) return head ? `<p class="sub">${head}</p>` : '';
    const table = rows.length ? (kind === 'kills' ? rowsKills(rows, myNick) : rowsBest(rows)) : `<p class="sub">${esc(G.L('coopLb.empty'))}</p>`;
    return (head ? `<p class="sub">${head}</p>` : '') + table;
  }

  /* The player's own line under the table: the rank of their best run and the status of their last stored run. The status
     is the server's record (body.lastRun), never inferred from a missing rank (review B5). The server can answer both at
     once - an older ranked best and a newer run that was stored unranked - so the latest unranked status is always shown
     and is never masked by the older best (review, diff Review B P2). */
  function mine({ kind = 'best', status, body } = {}) {
    if (status !== 200 || !body) return '';
    const last = body.lastRun;
    const unranked = last && last.status && last.status !== 'ranked' ? G.L('coopLb.partialNote') : '';
    if (kind === 'kills') {
      const me = body.me ? G.L('board.killsMe', body.me.rank, body.me.kills) : '';
      return [me, unranked].filter(Boolean).join(' ');
    }
    const best = body.me ? G.L('board.coopMe', body.me.rank, G.U.mmss(body.me.timeMs / 1000)) : '';
    return [best, unranked].filter(Boolean).join(' ');
  }

  /* The window asks the same route the released board uses; the answer carries `ranked` when the server runs the ranked
     rules, and that answer alone may turn this view on. */
  async function load(kind, query = {}) {
    const r = kind === 'kills' ? await G.Server.coopKills() : await G.Server.coopBest(query);
    if (r && r.status === 200 && r.body && r.body.ranked === true) setRanked(true);
    return r;
  }

  // Test seam only: the flag is never persisted, so a reload starts OFF like every other unreleased co-op flag.
  function reset() { ranked = false; }

  /* ---- V2 team board (server answers `teams: true`, flag COOP_BOARD_V2). Every value shown is the server's: nicks, per
     member knockouts, team knockouts, server-bounded time, server finish date. Result, zone and builds are not recorded
     server-side yet, so there is no column or button for them. Existing kit classes only (on-table, on-podium*, btn,
     sub); the window's style pass belongs to its screen owner. ---- */
  const teamsOn = body => !!(body && body.teams === true);
  const num = n => Number(n || 0).toLocaleString(G.I18n.locale());
  const teamName = x => (x.members || []).map(m => m.nick).join(', ');
  /* The member's partner portrait with the existing portrait helper and sprite assets (G.UI.portrait); nothing when the
     server sent no partner or the species is unknown to this client. */
  const icon = (m, size = 20) => Number.isSafeInteger(m && m.dex) && G.DEX_BY && G.DEX_BY[m.dex] && G.UI && G.UI.portrait
    ? G.UI.portrait(m.dex, m.shiny === true, size) : '';
  const perMember = x => (x.members || []).map(m => `${icon(m)}<span translate="no">${esc(m.nick)}</span> ${num(m.kills)}`).join(' · ');
  const rankText = x => x.over ? x.rank + '+' : String(x.rank);
  /* Owner 17.11: win / not win. A run stored before the result existed (or by an older client) shows '—'. */
  const resultText = r => r === 'win' ? G.L('coopLb.win') : r === 'not-win' ? G.L('coopLb.notWin') : '—';

  /* Top three, shown 2-1-3 like the solo podium; each step opens the run detail. Owner item 6 (17.11): one line per member with
     the partner portrait, nick and that member's knockouts; the team knockouts and the run time stay on the line below. */
  function teamPodium(rows) {
    if (!rows || !rows.length) return '';
    const slots = [[rows[1], 2], [rows[0], 1], [rows[2], 3]].filter(([x]) => x);
    return `<h3 class="on-podium-title">${esc(G.L('board.podiumTitle'))}</h3><div class="on-podium-steps coop-team-steps">${slots.map(([x, slot]) =>
      `<button type="button" class="on-podium on-podium-${slot}" data-coop-run="${esc(x.runId)}" title="${esc(teamName(x))}"><span class="coop-pod-members">${(x.members || []).map(m => `<span class="coop-pod-member">${icon(m, 24)}<span class="coop-pod-nick" translate="no">${esc(m.nick)}</span> <span class="coop-pod-kos">${num(m.kills)}</span></span>`).join('')}</span><span class="on-podium-meta"><span class="on-podium-time">${esc(num(x.kills))} · ${esc(G.U.mmss(x.timeMs / 1000))}</span></span><span class="on-podium-step"><b class="on-podium-rank">#${esc(x.rank)}</b></span></button>`).join('')}</div>`;
  }

  function teamTable(rows, myRunId = null) {
    if (!rows || !rows.length) return `<p class="sub">${esc(G.L('coopLb.noTeams'))}</p>`;
    return `<table class="on-table coop-teams"><thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th><th scope="col">${esc(G.L('board.colTeam'))}</th><th scope="col">${esc(G.L('coopLb.colMembers'))}</th><th scope="col" class="num">${esc(G.L('coopLb.colGap'))}</th><th scope="col" class="num">${esc(G.L('coopLb.colTeamKos'))}</th><th scope="col">${esc(G.L('coopLb.colResult'))}</th><th scope="col" class="num">${esc(G.L('board.colTime'))}</th></tr></thead><tbody>${
      rows.map(x => `<tr class="${x.runId === myRunId ? 'mine' : ''}"><td class="rk">${x.rank}</td><td><a href="#" class="on-plink" data-coop-run="${esc(x.runId)}" translate="no">${esc(teamName(x))}</a></td><td>${perMember(x)}</td><td class="num">${x.gap ? '-' + num(x.gap) : '—'}</td><td class="num">${num(x.kills)}</td><td>${esc(resultText(x.result))}</td><td class="num">${G.U.mmss(x.timeMs / 1000)}</td></tr>`).join('')
    }</tbody></table>`;
  }

  /* "How it is ranked" box. */
  const howRanked = () => `<details class="sub coop-how"><summary>${esc(G.L('coopLb.howTitle'))}</summary><p>${esc(G.L('coopLb.howBody'))}</p></details>`;

  /* "Your best team" bar: signed out, no team yet, or rank with the knockout gap to first place. The server's record of
     the caller's latest run (body.lastRun) is shown beside it when that run was stored but not ranked, never inferred from
     a missing rank and never masked by an older ranked best (review B P2, same rule as mine()). */
  function myTeam(body) {
    if (!teamsOn(body)) return '';
    if (!body.signedIn) return G.L('coopLb.signIn');
    const me = body.me, last = body.lastRun;
    const bar = !me ? G.L('coopLb.myTeamNone')
      : me.gap ? G.L('coopLb.myTeam', rankText(me), num(me.kills), num(me.gap)) : G.L('coopLb.myTeamTop', rankText(me), num(me.kills));
    const unranked = last && last.status && last.status !== 'ranked' ? G.L('coopLb.partialNote') : '';
    return [bar, unranked].filter(Boolean).join(' ');
  }

  /* A member's self-reported build (owner 17.11 (a)): moves, run items and species upgrades, always labelled as
     self-reported; names come from the game catalogs, unknown ids show as plain text. Display only. */
  function buildBlock(b) {
    const moves = (Array.isArray(b.moves) ? b.moves : []).map(m => {
      const mv = G.Moves && G.Moves.BY_ID && G.Moves.BY_ID[m.id];
      return `${mv && G.Icons ? G.Icons.html('move:' + m.id, 16) : ''}${esc(mv && mv.name ? mv.name : m.id)}${m.lvl ? ' ' + num(m.lvl) : ''}`;
    }).join(', ');
    const items = Object.entries(b.items || {}).map(([id, n]) => `${esc(G.Items && G.Items.BY && G.Items.BY[id] && G.Items.name ? G.Items.name(id) : id)} ×${num(n)}`).join(', ');
    const upgrades = Object.entries(b.upgrades || {}).map(([id, n]) =>
      `${esc(G.Upgrades && G.Upgrades.BY && G.Upgrades.BY[id] ? G.Upgrades.BY[id].name : id)} ${num(n)}`).join(', ');
    return `<details><summary>${esc(G.L('online.build'))}</summary><p class="sub">${esc(G.L('coopLb.selfReported'))}</p>` +
      `<p>${esc(G.L('atlas.moves'))}: ${moves || '—'}</p><p>${esc(G.L('atlas.items'))}: ${items || '—'}</p>` +
      `<p>${esc(G.L('menu.speciesUpgrades'))}: ${upgrades || '—'}</p></details>`;
  }

  /* Run detail from GET /api/coop-board/run: team knockouts, time, date and per member knockouts and damage. */
  function runDetail({ status, body } = {}, showCards = false) {
    const back = `<button type="button" class="btn small coop-back" data-coop-back>${esc(G.L('coopLb.back'))}</button>`;
    if (status === 'loading') return `${back}<p class="sub" role="status">${esc(G.L('online.loading'))}</p>`;
    if (status !== 200 || !body) return `${back}<p class="sub">${esc(G.L('online.offline'))}</p><button type="button" class="btn small" data-coop-retry>${esc(G.L('coop.ui.retry'))}</button>`;
    const date = new Date(body.finishedAt).toLocaleDateString(G.I18n.locale());
    return `${back}<h3>${esc(G.L('coopLb.detailTitle'))}</h3><table class="on-table coop-run"><tbody><tr><th scope="row">${esc(G.L('coopLb.colTeamKos'))}</th><td class="num">${num(body.kills)}</td></tr><tr><th scope="row">${esc(G.L('coopLb.colResult'))}</th><td>${esc(resultText(body.result))}</td></tr><tr><th scope="row">${esc(G.L('board.colTime'))}</th><td class="num">${G.U.mmss(body.timeMs / 1000)}</td></tr><tr><th scope="row">${esc(G.L('coopLb.detailDate'))}</th><td class="num">${esc(date)}</td></tr></tbody></table><table class="on-table coop-run"><thead><tr><th scope="col">${esc(G.L('board.colPlayer'))}</th><th scope="col" class="num">${esc(G.L('boardLabels.knockouts'))}</th><th scope="col" class="num">${esc(G.L('coopLb.detailDamage'))}</th></tr></thead><tbody>${
      (body.members || []).map((m, index) => {
        const card = showCards && typeof m.nick === 'string' && m.nick.trim() && m.nick.length <= 32
          ? ` <button type="button" class="btn small" data-coop-card="${index}" aria-label="${esc(G.L('coopLb.openTrainerCard', m.nick))}">${esc(G.L('trainer.title'))}</button>` : '';
        return `<tr><td>${icon(m)}<span translate="no">${esc(m.nick)}</span>${card}</td><td class="num">${num(m.kills)}</td><td class="num">${num(Math.round(m.damage))}</td></tr>${m.build ? `<tr><td colspan="3">${buildBlock(m.build)}</td></tr>` : ''}`;
      }).join('')
    }</tbody></table><p class="sub">${esc(G.L('coopLb.hostDamage'))}</p>`;
  }

  return { active, setRanked, reset, panel, mine, load, notice, teamsOn, teamPodium, teamTable, howRanked, myTeam, runDetail };
})();
