/* 1.6 interface for partner stars and species mastery: the star row and "Invest a copy" in the collection card,
 * stars and ribbons on collection tiles, the Mastery tab in the collection, the run-summary line and the stars
 * under the HUD portrait (called once from hud.js). */
G.MasteryUI = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const RIB_COL = { 1: '#d08a4a', 2: '#c9d3e6', 3: '#FFD640' };
  let mode = false, confirmFor = null;

  // Pixel star (7x7) and ribbon (8x10) as inline SVG, so they need no font glyphs.
  const STAR_PATH = 'M3 0h1v2h3v1h-1v1h-1v1h1v2h-2v-1h-1v1H1V5h1V4H1V3H0V2h3z';
  function starSvg(on, size = 12) {
    return `<svg class="st-star${on ? ' on' : ''}" width="${size}" height="${size}" viewBox="0 0 7 7" shape-rendering="crispEdges" aria-hidden="true">`
      + `<path d="${STAR_PATH}" fill="${on ? G.STARS.color : 'rgba(185,203,240,.28)'}"/></svg>`;
  }
  function starsHtml(n, size = 12, all = false) {
    let h = '';
    for (let i = 1; i <= G.STARS.max; i++) if (all || i <= n) h += starSvg(i <= n, size);
    return h ? `<span class="st-stars" title="${esc(G.L('stars.title', n, G.STARS.max))}">${h}</span>` : '';
  }
  function ribbonHtml(rib, size = 14) {
    if (!rib) return '';
    const name = G.L('mastery.r' + rib);
    return `<svg class="ms-rib" width="${Math.round(size * 0.8)}" height="${size}" viewBox="0 0 8 10" shape-rendering="crispEdges" role="img" aria-label="${esc(name)}"><title>${esc(name)}</title>`
      + `<path d="M2 0h4v1h1v1h1v3H7v1H6v4L4 8 2 10V6H1V5H0V2h1V1h1z" fill="#141028"/><path d="M2 1h4v1h1v3H6v1H2V5H1V2h1z" fill="${RIB_COL[rib]}"/><path d="M3 6h2v2L4 7 3 8z" fill="${RIB_COL[rib]}"/></svg>`;
  }

  /* Stars and ribbon on a collection tile. */
  function tileBadges(dex) {
    const s = G.DB.save, st = G.Stars.of(s, dex), rib = G.Mastery.entry(s, dex).rib;
    return (st || rib) ? `<span class="tile-ms">${ribbonHtml(rib, 12)}${starsHtml(st, 9)}</span>` : '';
  }

  /* Extra block in the collection card for an owned species. refresh() re-renders the card and grid. toNormal(), when
     given, shows the normal form in the card (Q43: the shiny view of a partner with one shiny copy offers the normal
     copy through the usual confirmation instead of a disabled button). */
  function detail(box, dex, shiny, refresh, toNormal) {
    const s = G.DB.save, mon = G.DEX_BY[dex], stars = G.Stars.of(s, dex), max = G.STARS.max;
    const coll = shiny ? s.shiny : s.owned, left = G.Copies.count(coll && coll[dex]);
    const can = G.Stars.canInvest(s, dex, shiny);
    const ms = G.Mastery.status(s, dex);
    let html = `<div class="st-block panel" data-dex="${dex}"><div class="st-row"><b>${esc(G.L('stars.label'))}</b>${starsHtml(stars, 16, true)}<span class="sub">${stars}/${max}</span></div>`;
    if (stars) html += `<p class="sub st-bonus">${esc(G.L('stars.bonus', Math.round(G.STARS.dmg * stars * 100), Math.round(G.STARS.hp * stars * 100)))}</p>`;
    if (confirmFor === dex + ':' + (shiny ? 1 : 0) && can) {
      html += `<div class="st-confirm panel" role="alertdialog"><p>${esc(G.L('stars.confirm', mon.name, stars + 1, max, left - 1))}</p><p class="st-warn">${esc(G.L('stars.noUndo'))}</p>`
        + `<div class="row"><button class="btn small gold" id="st-yes" type="button">${esc(G.L('stars.yes'))}</button><button class="btn small" id="st-no" type="button">${esc(G.L('stars.no'))}</button></div></div>`;
    } else if (shiny && !can && toNormal && G.Stars.canInvest(s, dex, false)) {
      // Q43: no spare shiny copy, but a spare normal one: the normal form's own button and confirmation, one click away.
      html += `<button class="btn small gold" id="st-invest-normal" type="button">${esc(G.L('stars.invest'))}</button>`
        + `<small class="st-why">${esc(G.L('stars.left', G.Copies.count(s.owned && s.owned[dex])))}</small>`;
    } else {
      html += `<button class="btn small${can ? ' gold' : ''}" id="st-invest" type="button" ${can ? '' : 'disabled'}>${esc(G.L(shiny ? 'stars.investShiny' : 'stars.invest'))}</button>`
        + `<small class="st-why">${esc(stars >= max ? G.L('stars.full') : can ? G.L('stars.left', left) : G.L('stars.need'))}</small>`;
    }
    html += `<p class="sub st-line">${esc(G.L('stars.line'))}</p>`;
    // Mastery of this species.
    const bar = ms.next ? Math.min(100, ms.points / ms.need * 100) : 100;
    html += `<div class="ms-detail">${ribbonHtml(ms.ribbon, 16)}<b>${esc(G.L('mastery.tab'))}</b> <span>${esc(ms.next ? G.L('mastery.toNext', ms.points, ms.need, G.L('mastery.r' + ms.next)) : G.L('mastery.maxed', ms.points))}</span>`
      + `<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(bar)}" aria-label="${esc(G.L('mastery.tab'))}"><i style="width:${bar}%"></i></div></div></div>`;
    box.insertAdjacentHTML('beforeend', html);
    if (stars >= max) { const h = box.querySelector('h3'); if (h) h.classList.add('name-gold'); }
    const big = $('dex-big'); if (big) big.classList.toggle('star-gold', stars >= max);
    const inv = $('st-invest');
    if (inv) inv.onclick = () => { confirmFor = dex + ':' + (shiny ? 1 : 0); G.Audio.sfx('select'); refresh(); };
    const invNormal = $('st-invest-normal');
    if (invNormal) invNormal.onclick = () => { confirmFor = dex + ':0'; G.Audio.sfx('select'); toNormal(); };
    const yes = $('st-yes'), no = $('st-no');
    if (no) no.onclick = () => { confirmFor = null; refresh(); };
    const intentBinding = G.DB.binding(), intent = { kind: 'mastery', dex, shiny };
    if (yes) yes.onclick = async () => {
      yes.disabled = true;
      confirmFor = null;
      const result = await G.DB.mutatePC(intent, { binding: intentBinding, live: () => G.DB.save === s && document.contains(yes) });
      if (G.DB.binding() !== intentBinding || !document.contains(yes)) return;
      const n = result.level;
      if (result.status === 'committed' && !result.replay) { G.Audio.sfx('legend'); G.UI.toast(G.L('stars.done', mon.name, n, max)); }
      if (!result.ok) G.UI.toast(G.L(result.reason === 'other-tab' ? 'cloud.tabText' : 'gift.unavailable'));
      refresh();
    };
  }

  /* Run summary line. rec = G.Mastery.record() result. */
  function runLine(rec) {
    const mon = G.DEX_BY[rec.dex], st = rec.status;
    let h = `<div class="oe-mastery">${G.UI.portrait(rec.dex, false, 24)} ${ribbonHtml(st.ribbon, 14)} <span>${esc(st.next
      ? G.L('mastery.run', mon.name, st.points, st.need, G.L('mastery.r' + st.next)) : G.L('mastery.runMax', mon.name, st.points))}</span></div>`;
    for (const r of rec.ribbons) h += `<div class="oe-mastery-new">${ribbonHtml(r, 16)} <b>${esc(G.L('mastery.got', G.L('mastery.r' + r), mon.name))}</b> <span class="dust-ic"></span> +${G.MASTERY.dust[r]}${r === 2 ? ' · ' + esc(G.L('mastery.titleGot', G.L('mastery.ace', mon.name))) : r === 3 ? ' · ' + esc(G.L('mastery.frameGot')) : ''}</div>`;
    return h;
  }

  // Collection → Mastery tab (next to Collection and Research).

  function setMode(on) {
    mode = on;
    const tab = $('dex-mastery-tab'), body = $('mastery-body');
    if (tab) tab.classList.toggle('on', on);
    if (body) body.classList.toggle('hidden', !on);
    if (on) {
      document.querySelectorAll('#dex-mode .gen-tab:not(#dex-mastery-tab)').forEach(b => b.classList.remove('on'));
      $('dex-gens').classList.add('hidden');
      $('scr-dex').querySelector('.split').classList.add('hidden');
      const rb = $('research-body'); if (rb) rb.classList.add('hidden');
    }
  }
  /* Adds the tab once (after the Research tabs exist). Returns true when the Mastery tab is shown. */
  function mount() {
    const tabs = $('dex-mode');
    if (!tabs) return false;
    if (!$('dex-mastery-tab')) {
      const b = document.createElement('button');
      b.id = 'dex-mastery-tab'; b.className = 'gen-tab'; b.type = 'button'; b.textContent = G.L('mastery.tab');
      b.onclick = () => { G.Audio.sfx('select'); setMode(true); render(); };
      tabs.appendChild(b);
      // Capture phase: leave Mastery before the Collection / Research handlers re-open the Pokédex.
      tabs.addEventListener('click', e => { if (mode && e.target.closest('.gen-tab') && !e.target.closest('#dex-mastery-tab')) setMode(false); }, true);
      const body = document.createElement('div');
      body.id = 'mastery-body'; body.className = 'mastery hidden';
      $('scr-dex').querySelector('.box').appendChild(body);
    }
    if (mode) { setMode(true); render(); return true; }
    return false;
  }

  function render() {
    const s = G.DB.save, body = $('mastery-body');
    const list = Object.keys(s.mastery || {}).map(Number).filter(d => G.DEX_BY[d])
      .map(d => ({ d, st: G.Mastery.status(s, d) })).sort((a, b) => b.st.points - a.st.points || a.d - b.d);
    const head = `<p class="sub ms-sum">${esc(G.L('mastery.sum', list.length, G.Mastery.count(s, 1), G.Mastery.count(s, 2), G.Mastery.count(s, 3)))}</p>`
      + `<p class="note">${esc(G.L('mastery.help', G.MASTERY.bronze, G.MASTERY.silver, G.MASTERY.gold))}</p>`;
    if (!list.length) { body.innerHTML = head + `<p class="sub">${esc(G.L('mastery.empty'))}</p>`; return; }
    body.innerHTML = head + '<div class="ms-list">' + list.map(({ d, st }) => {
      const m = st.m, bar = st.next ? Math.min(100, st.points / st.need * 100) : 100;
      return `<div class="ms-item panel" data-dex="${d}">${G.UI.portrait(d, false, 32)}<div class="grow"><div class="ms-top"><b>${esc(G.DEX_BY[d].name)}</b>${ribbonHtml(st.ribbon, 14)}${starsHtml(G.Stars.of(s, d), 10)}`
        + `<span class="sub">${esc(st.next ? G.L('mastery.toNext', st.points, st.need, G.L('mastery.r' + st.next)) : G.L('mastery.maxed', st.points))}</span></div>`
        + `<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(bar)}" aria-label="${esc(G.DEX_BY[d].name)}"><i style="width:${bar}%"></i></div>`
        + `<small>${esc(G.L('mastery.stats', m.runs, m.ko, G.U.mmss(m.best), m.evo))}</small></div></div>`;
    }).join('') + '</div>';
  }

  // HUD: stars under the partner portrait; a gold outline at ★4 or with the gold mastery ribbon.

  // Round like the partner portrait (hud.js, wave 2); two circles filled even-odd draw a ring.
  function ring(ctx, x, y, s) { ctx.moveTo(x + s, y + s / 2); ctx.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2); }
  const hudCache = { dex: null, at: 0, stars: 0, gold: false };
  function drawHud(ctx, pl) {
    const s = G.DB.save;
    if (!pl || !s) return;
    const now = performance.now();
    if (hudCache.dex !== pl.starterDex || now - hudCache.at > 2000) {
      hudCache.dex = pl.starterDex; hudCache.at = now;
      hudCache.stars = G.Stars.of(s, pl.starterDex);
      hudCache.gold = hudCache.stars >= G.STARS.max || G.Mastery.gold(s, pl.starterDex);
    }
    const P = 36, x0 = 10, y0 = 10;    // Portrait box of the 1.0.1 partner panel (hud.js drawPartnerPanel).
    ctx.save();
    if (hudCache.gold) {
      ctx.beginPath(); ring(ctx, x0 - 2, y0 - 2, P + 4); ring(ctx, x0, y0, P);
      ctx.fillStyle = G.STARS.color; ctx.fill('evenodd');
    }
    const n = hudCache.stars;
    if (n) {
      const w = 7, gap = 2, total = n * w + (n - 1) * gap;
      let x = Math.round(x0 + P / 2 - total / 2);
      const y = y0 + P + 4;
      const p = new Path2D(STAR_PATH);
      for (let i = 0; i < n; i++) {
        ctx.save(); ctx.translate(x, y);
        ctx.fillStyle = '#141028';
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { ctx.save(); ctx.translate(dx, dy); ctx.fill(p); ctx.restore(); }
        ctx.fillStyle = G.STARS.color; ctx.fill(p);
        ctx.restore();
        x += w + gap;
      }
    }
    ctx.restore();
  }

  return { starsHtml, ribbonHtml, tileBadges, detail, runLine, mount, render, drawHud, get mode() { return mode; } };
})();
