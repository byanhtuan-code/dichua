// T041 unified seasons: the "This season" view of each season board of the Leaderboard window (Solo period tab; Clans,
// Co-op runs and Duel switch This season | All time) with its "Season N final" view, and the "Season N · ends in …" line.
// Shown only while G.SEASONS is exactly true AND the server's
// /api/me carries seasonInfo (server flag SEASONS_ENABLED on, migration 0056 present). Every number comes from the server.
G.SeasonsUI = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => (Number(n) || 0).toLocaleString(G.I18n?.locale?.() || 'en');
  let size = 2, skew = 0;
  const final = {};
  const available = () => G.SEASONS === true && !!G.Server?.me && Object.prototype.hasOwnProperty.call(G.Server.me, 'seasonInfo');
  // Server time from /api/me (seasonInfo.now), so the countdown follows the server clock, not the device clock.
  let seenInfo = null;
  const info = () => {
    const s = (available() && G.Server.me.seasonInfo) || null;
    if (s && s !== seenInfo) { seenInfo = s; if (Number.isFinite(s.now)) skew = s.now - Date.now(); }
    return s;
  };
  /* "Season 1 · ends in 12 d 4 h" (under a day: hours and minutes). skew = server now - local now from the last answer. */
  function countdown(s, now = Date.now() + skew) {
    if (!s) return '';
    const left = Math.max(0, s.endsAt - now), d = Math.floor(left / 86400000), h = Math.floor(left % 86400000 / 3600000), m = Math.floor(left % 3600000 / 60000);
    return G.L('seasons.header', s.no, d > 0 ? G.L('seasons.leftDays', d, h) : G.L('seasons.leftHours', h, m));
  }
  const headerText = () => countdown(info());
  // G.Rewards.text takes the claimed-item list shape (js/net/server.js); a season reward is dust/tickets only.
  const reward = r => r && G.Rewards?.text ? G.Rewards.text(['dust', 't1', 't10'].filter(k => r[k]).map(k => ({ kind: k, n: r[k] }))) : '';
  function tableHtml(r) {
    const rows = Array.isArray(r.rows) ? r.rows : [];
    if (!rows.length) return `<p class="sub">${esc(G.L('seasons.empty'))}</p>`;
    const head = cols => `<thead><tr><th scope="col" class="rk">${esc(G.L('boardLabels.place'))}</th>${cols.map(([k, n]) => `<th scope="col"${n ? ' class="num"' : ''}>${esc(G.L(k))}</th>`).join('')}</tr></thead>`;
    if (r.board === 'clans') return `<table class="on-table">${head([['seasons.colClan'], ['seasons.colPoints', 1]])}<tbody>${rows.map(x => `<tr><td class="rk">${esc(x.place)}</td><td translate="no">${esc(x.name)}</td><td class="num">${num(x.score)}</td></tr>`).join('')}</tbody></table>`;
    if (r.board === 'coop') return `<table class="on-table">${head([['board.colTeam'], ['boardLabels.knockouts', 1], ['board.colTime', 1]])}<tbody>${rows.map(x => `<tr><td class="rk">${esc(x.place)}</td><td translate="no">${esc((x.team || []).join(', '))}</td><td class="num">${num(x.score)}</td><td class="num">${G.U.mmss((x.timeMs || 0) / 1000)}</td></tr>`).join('')}</tbody></table>`;
    if (r.board === 'duel') return `<table class="on-table">${head([['board.colPlayer'], ['board.colRating', 1], ['board.colWld', 1]])}<tbody>${rows.map(x => `<tr><td class="rk">${esc(x.place)}</td><td translate="no">${esc(x.name)}</td><td class="num">${num(x.score)}</td><td class="num">${esc(`${x.wins}-${x.losses}-${x.draws}`)}</td></tr>`).join('')}</tbody></table>`;
    return `<table class="on-table">${head([['board.colPlayer'], ['board.colTime', 1], ['boardLabels.knockouts', 1]])}<tbody>${rows.map(x => `<tr><td class="rk">${esc(x.place)}</td><td translate="no">${esc(x.name)}</td><td class="num">${G.U.mmss(x.score)}</td><td class="num">${num(x.kills)}</td></tr>`).join('')}</tbody></table>`;
  }
  /* Pure markup for one answer (exported for tests). */
  function boardHtml(r) {
    if (!r) return `<p class="sub" role="status">${esc(G.L('online.loading'))}</p>`;
    if (!r.ok) return `<p class="sub" role="status">${esc(G.L('online.offline'))}</p>`;
    if (!r.season) return `<p class="sub">${esc(G.L('seasons.none'))}</p>`;
    const title = r.final ? G.L('seasons.finalTitle', r.season.no) : r.settling ? G.L('seasons.settling', r.season.no) : G.L('seasons.thisSeason');
    const note = r.board === 'solo' ? G.L('seasons.noRewardsSolo') : r.rewards && !r.final ? G.L('seasons.rewardsNote') : '';
    return `<p class="sub"><b>${esc(title)}</b>${note ? ` · ${esc(note)}` : ''}</p>` + tableHtml(r);
  }
  function mineHtml(r) {
    if (!r || !r.ok || !r.season) return '';
    const m = r.me;
    if (!m) return esc(G.L(r.final ? 'seasons.meNoneFinal' : 'seasons.meNone'));
    // Beyond the server's count cap the place is "1000+", never a false #1000.
    const place = m.over ? '1000+' : Number.isSafeInteger(m.place) ? m.place : '—';
    return esc(G.L(r.final ? 'seasons.meFinal' : 'seasons.me', place)) + (m.reward ? ` · ${esc(G.L(m.mailed ? 'seasons.rewardMailed' : 'seasons.rewardPending', reward(m.reward)))}` : '');
  }
  /* One board's season view: "This season" (live) and a "Season N final" switch for the last finished season. */
  async function render(boardEl, mineEl, alive, { board = 'solo', region = 'kanto' } = {}) {
    const key = board;
    const finalOn = !!final[key];
    // One toggle: the board's own tab/switch already says "This season"; pressed = the last finished season's final view.
    const tabs = `<button type="button" class="btn small ${finalOn ? '' : 'ghost'}" aria-pressed="${finalOn}" data-season-final="${finalOn ? 0 : 1}">${esc(G.L('seasons.lastFinal'))}</button>`;
    const sizes = board === 'coop' ? [2, 3, 4].map(n => `<button type="button" class="btn small ${n === size ? '' : 'ghost'}" data-season-size="${n}">${esc(G.L('board.composition', n))}</button>`).join('') : '';
    const frame = body => `<div class="row wrap">${tabs}${sizes}</div>${body}`;
    boardEl.innerHTML = frame(boardHtml(null)); mineEl.textContent = '';
    const rerender = () => render(boardEl, mineEl, alive, { board, region });
    const wire = () => {
      boardEl.querySelectorAll('[data-season-size]').forEach(b => { b.onclick = () => { size = +b.dataset.seasonSize; rerender(); }; });
      boardEl.querySelectorAll('[data-season-final]').forEach(b => { b.onclick = () => { final[key] = b.dataset.seasonFinal === '1'; rerender(); }; });
    };
    wire();
    let season = null;
    if (finalOn) {
      const s = await G.Server.seasons().catch(() => null);
      if (!alive()) return;
      const prev = s && s.status === 200 && s.body && s.body.previous;
      season = prev && prev.state === 'closed' ? prev.id : null;
      if (!season) { boardEl.innerHTML = frame(`<p class="sub">${esc(G.L('seasons.noFinal'))}</p>`); wire(); return; }
    }
    const r = await G.Server.seasonBoard({ board, region, size, season }).catch(() => null);
    if (!alive()) return;
    const body = r && r.status === 200 ? r.body : { ok: false };
    if (body && Number.isFinite(body.now)) skew = body.now - Date.now();
    boardEl.innerHTML = frame(boardHtml(body)); wire();
    mineEl.innerHTML = mineHtml(body);
  }
  return { available, info, countdown, headerText, boardHtml, mineHtml, render };
})();
