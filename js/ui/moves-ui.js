/* 1.1a (ported from the 1.4 branch) "Upcoming moves": every move this partner can get, from the pause menu and the menu
 * partner card. Two groups: "Unique to this Pokémon" (starting move, moves the evolution line adds, move evolutions and
 * rift bonds) and "Shared by type" (the type pool).
 * Sources: the starting move, the type pool (G.Moves.poolFor), moves added by the evolved form's types with
 * the level of that evolution (G.EVOLUTIONS, G.EVOLUTION.levels), move evolutions (G.Moves.EVO) and rift
 * bonds. A card shows type, kind, damage, cooldown and growth per level (moves are switched on and off in the pause menu). Filters by kind;
 * moves already taken in this run carry a check mark. One column on narrow screens. */
G.MovesUI = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let ctx = null, filter = 'all', openId = null;

  /* Everything the species can get. dex: current species; base and stage: its in-run evolution line.
     Returns [{ id, src: 'start' | 'pool' | 'evo', level?, via? }] without duplicates, start first. */
  function plan(dex, o) {
    o = o || {};
    const mon = G.DEX_BY[dex];
    if (!mon) return [];
    const out = [], seen = new Set();
    const add = (id, src, extra) => { if (!G.Moves.BY_ID[id] || seen.has(id)) return; seen.add(id); out.push(Object.assign({ id, src }, extra)); };
    add(G.startMoveOf(o.base != null ? o.base : dex), 'start');
    for (const id of G.Moves.poolFor(mon)) add(id, 'pool');
    // Species that evolve in a run: their later forms may add types, and with them moves.
    const base = o.base != null ? o.base : dex, line = G.EVOLUTIONS && G.EVOLUTIONS[base];
    if (line) {
      const stage = o.stage != null ? o.stage : Math.max(0, line.indexOf(dex));
      for (let i = stage + 1; i < line.length; i++) {
        const next = G.DEX_BY[line[i]];
        if (!next) continue;
        for (const id of G.Moves.poolFor(next)) add(id, 'evo', { level: G.EVOLUTION.levels[i - 1], via: next.name });
      }
    }
    return out;
  }

  const kindName = k => G.L('life.kind.' + k);
  /* Shown name of a catalog move: in a run with a committed Mega, the learned base move takes its signature name from
     G.MegaSignatures.view (the source of the pause damage table); ids, check marks and stats stay the base move's. */
  function nameOf(id) {
    const learned = ctx && ctx.pl && ctx.pl.moves && ctx.pl.moves.find(m => m.id === id);
    const shown = learned && G.MegaSignatures && G.MegaSignatures.view(ctx.pl, learned);
    return shown && shown.megaSignature ? shown.name : G.Moves.BY_ID[id].name;
  }
  const pct = v => Math.round(v * 100) / 100;

  /* Level rows 1..max: damage, cooldown and the upgrade that leads to the level. */
  function growth(id) {
    const d = G.Moves.BY_ID[id], rows = [];
    for (let l = 1; l <= d.maxLvl; l++) {
      const s = G.Moves.instance(id, l);
      rows.push({ lvl: l, dmg: s.dmg != null ? Math.round(s.dmg) : null, cd: s.cd != null ? pct(s.cd) : null, up: l > 1 ? d.ups[l - 2].t : '' });
    }
    return rows;
  }

  function growthTable(rows) {
    return `<table class="mv-grow"><thead><tr><th>${esc(G.L('life.moves.lv'))}</th><th>${esc(G.L('life.moves.dmg'))}</th><th>${esc(G.L('life.moves.cd'))}</th><th>${esc(G.L('life.moves.up'))}</th></tr></thead><tbody>`
      + rows.map(r => `<tr><td>${r.lvl}</td><td>${r.dmg != null ? r.dmg : '—'}</td><td>${r.cd != null ? G.L('life.moves.sec', r.cd) : '—'}</td><td>${esc(r.up)}</td></tr>`).join('')
      + '</tbody></table>';
  }

  function cardHtml(e) {
    const d = G.Moves.BY_ID[e.id], got = ctx.pl && ctx.pl.hasMove(e.id);
    const src = e.src === 'start' ? G.L('life.moves.srcStart')
      : e.src === 'evo' ? G.L('life.moves.srcEvo', e.level, esc(e.via)) : G.L('life.moves.srcPool');
    const evo = G.Moves.EVO[e.id];
    let html = `<button type="button" class="mv-card${got ? ' got' : ''}${openId === e.id ? ' open' : ''}" data-id="${e.id}" aria-expanded="${openId === e.id}">`
      + `<span class="mv-ic">${G.Icons.html('move:' + e.id, 24)}</span>`
      + `<span class="mv-main"><b>${esc(nameOf(e.id))}</b><small>${G.U.TYPE_NAME[d.type]} · ${esc(kindName(d.kind))}</small><small class="mv-src">${src}</small></span>`
      + (got ? `<span class="mv-got" title="${esc(G.L('life.moves.got'))}">✓</span>` : '') + '</button>';
    if (openId === e.id) {
      const rows = growth(e.id);
      const midpoint = Math.ceil(rows.length / 2);
      const table = G.UI_V2_ENABLED === true && ctx.pl && rows.length > 5
        ? `<div class="mv-growth">${growthTable(rows.slice(0, midpoint))}${growthTable(rows.slice(midpoint))}</div>`
        : growthTable(rows);
      html += `<div class="mv-detail" data-for="${e.id}">`
        + `<p class="mv-desc">${esc(d.desc || '')}</p>`
        + `<div class="mv-facts"><span>${G.UI.typeChips([d.type])}</span><span>${esc(G.L('life.moves.kind'))}: <b>${esc(kindName(d.kind))}</b></span>`
        + (d.dmg != null ? `<span>${esc(G.L('life.moves.dmg'))}: <b>${Math.round(d.dmg)}</b></span>` : '')
        + (d.cd != null ? `<span>${esc(G.L('life.moves.cd'))}: <b>${G.L('life.moves.sec', pct(d.cd))}</b></span>` : '')
        + '</div>'
        + table
        + (evo ? `<p class="mv-evo">${G.L('life.moves.evo', esc(evo[0]), esc(G.Moves.NEED_NAME[evo[1]] || evo[1]))}</p>` : '')
        + '</div>';
    }
    return html;
  }

  function render() {
    const list = plan(ctx.dex, ctx.line);
    const kinds = [...new Set(list.map(e => G.Moves.BY_ID[e.id].kind))];
    if (filter !== 'all' && !kinds.includes(filter)) filter = 'all';
    const mon = G.DEX_BY[ctx.dex];
    $('moves-who').innerHTML = `${G.UI.portrait(ctx.dex, ctx.shiny, 32)}<b>${esc(mon.name)}</b> <span class="sub">${G.L('life.moves.count', list.length)}</span>`;
    $('moves-filters').innerHTML = [['all', G.L('life.moves.all')], ...kinds.map(k => [k, kindName(k)])]
      .map(([k, l]) => `<button type="button" class="chip${filter === k ? ' on' : ''}" data-kind="${k}">${esc(l)}</button>`).join('');
    const shown = list.filter(e => filter === 'all' || G.Moves.BY_ID[e.id].kind === filter);
    const unique = shown.filter(e => e.src !== 'pool'), shared = shown.filter(e => e.src === 'pool');
    // Move evolutions of every move this partner can get (shown under the unique moves; they never come from the pool).
    const evos = list.filter(e => G.Moves.EVO[e.id]).map(e => ({ from: nameOf(e.id), to: G.Moves.EVO[e.id][0], need: G.Moves.NEED_NAME[G.Moves.EVO[e.id][1]] || G.Moves.EVO[e.id][1] }));
    const bondMax = G.Player && G.Player.BOND_MAX || 4;
    $('moves-list').innerHTML = `<h3 class="mv-group">${esc(G.L('life.moves.unique'))}</h3>` + unique.map(cardHtml).join('')
      + (evos.length ? `<div class="mv-evos"><b>${esc(G.L('life.moves.evoTitle'))}</b>${evos.map(v => `<span>${esc(v.from)} → <b>${esc(v.to)}</b> <small>(${esc(v.need)})</small></span>`).join('')}</div>` : '')
      + `<p class="note mv-bonds"><b>${esc(G.L('life.moves.bondTitle'))}</b> ${esc(G.L('life.moves.bondText', bondMax))}</p>`
      + (shared.length ? `<h3 class="mv-group">${esc(G.L('life.moves.shared'))}</h3>` + shared.map(cardHtml).join('') : '');
    $('moves-filters').querySelectorAll('[data-kind]').forEach(b => { b.onclick = () => {
      filter = b.dataset.kind; openId = null; render();
      if (G.UI_V2_ENABLED === true && ctx.pl) $('moves-filters').querySelector('.on')?.focus({ preventScroll: true });
    }; });
    $('moves-list').querySelectorAll('.mv-card').forEach(b => {
      b.onclick = () => { openId = openId === b.dataset.id ? null : b.dataset.id; render(); const el = $('moves-list').querySelector(`[data-id="${b.dataset.id}"]`); if (el) el.focus({ preventScroll: true }); };
    });
  }

  /* back: called when the screen closes (the pause menu or the main menu reopens). */
  function open(o) {
    ctx = o; filter = 'all'; openId = null;
    if (G.UI_V2_ENABLED === true) $('scr-moves').classList.toggle('v2-run-moves', !!o.pl);
    G.UI.show('scr-moves');
    render();
    if (G.UI_V2_ENABLED === true && o.pl) $('moves-close').focus({ preventScroll: true });
  }
  /* From the pause menu: the run's partner with its current evolution stage. */
  function openRun() {
    const pl = G.Game.player;
    if (!pl) return;
    const coop = !$('pause-coop').classList.contains('hidden');
    open({ dex: pl.dex, shiny: pl.shiny, pl, line: { base: pl.starterDex, stage: pl.evolutionStage || 0 }, back: () => G.RunUI.showPause(coop) });
  }
  /* From the menu partner card. */
  function openPartner() {
    const s = G.DB.save;
    if (!s || !s.partner) return;
    open({ dex: s.partner, shiny: !!s.partnerShiny, pl: null, line: null, back: () => G.MenuUI.open() });
  }
  function close() {
    const back = ctx && ctx.back;
    const fromPause = G.UI_V2_ENABLED === true && !!ctx?.pl;
    G.UI.hide('scr-moves');
    ctx = null;
    if (back) back();
    if (fromPause) $('btn-pause-moves').focus({ preventScroll: true });
  }
  /* The run ended under an open Upcoming screen: drop it without its back callback, so the pause menu stays shut. */
  function dropRun() {
    if ((G.UI_V2_ENABLED !== true && G.UI_V2_CHOICE !== true) || !ctx?.pl) return;
    G.UI.hide('scr-moves');
    ctx = null;
  }

  function init() {
    $('moves-close').onclick = close;
    $('btn-pause-moves').onclick = openRun;
    $('btn-partner-moves').onclick = openPartner;
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', init); else init();

  return { plan, growth, open, openRun, openPartner, close, dropRun, get filter() { return filter; }, get inRun() { return !!ctx?.pl && G.UI.isOpen('scr-moves'); } };
})();
