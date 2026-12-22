/* Upgrades (1.15): stat upgrades for one species at a time, bought with stardust (G.SpeciesUpgrades, save.pupg).
 * Left: the upgrade grid with level bars and prices. Right: portrait of the selected species, its purchased levels
 * and the second starting move picker. Top: search and a picker over caught species (the partner by default) and
 * the stardust balance. The screen builds its own section, so it needs no markup in dev.html; the menu entry calls
 * G.UpgradesUI.open(). */
G.UpgradesUI = (() => {
  const ID = 'scr-species';
  let dex = null, query = '', built = false;
  let onBack = null, generation = 0;
  let purchase = null, intentGeneration = 0, screenActive = false;
  function invalidate() { ++intentGeneration; purchase?.abort.abort(); purchase = null; G.PCBulkUI?.close(); }
  const visible = () => isOpen() && ![...document.querySelectorAll('section.scr')].some(s =>
    s.id !== ID && s.id !== 'scr-menu' && !s.classList.contains('hidden'));
  function back(id = generation) {
    if (id !== generation || !isOpen()) return;
    // Reject stale events even before the external-screen observer has delivered its batch.
    for (const s of document.querySelectorAll('section.scr')) {
      if (s.id !== ID && s.id !== 'scr-menu' && !s.classList.contains('hidden')) { close(); return; }
    }
    const callback = onBack;
    close(); G.Audio.sfx('back');
    if (callback) callback(); else if (G.MenuUI) G.MenuUI.open();
  }

  // Effect of a species upgrade at a level, as text; same per-level values as G.SpeciesUpgrades.perks.
  const EFFECT = {
    hp: l => G.L('lab.unit.hp', l * 8), atk: l => `+${l * 4}%`, spd: l => `+${l * 3}%`, cd: l => `-${l * 3}%`, def: l => `-${l * 2}%`,
    regen: l => G.L('lab.unit.regen', (l * 0.2).toFixed(1)), magnet: l => `+${l * 12}%`, xp: l => `+${l * 5}%`, coins: l => `+${l * 8}%`,
    crit: l => `${l * 3}%`
  };
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dust = n => `<span class="dust-ic"></span> ${Math.floor(n).toLocaleString('en')}`;
  const el = id => document.getElementById(id);

  // Layout for this screen only; the shared stylesheet can take it over (see the 1.15 coder 1 report).
  const CSS = `#scr-species .spu-box{max-width:min(1100px,96vw)}
#scr-species .spu-top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0 10px}
#scr-species .spu-top .field{min-width:0;flex:1 1 180px}
#scr-species .spu-main{display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:12px;align-items:start}
#scr-species .spu-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}
#scr-species .spu-card{display:flex;flex-direction:column;gap:4px;padding:8px}
#scr-species .spu-card .hd{display:flex;align-items:center;gap:6px}
#scr-species .spu-bar{display:flex;gap:2px}
#scr-species .spu-bar i{flex:1;height:6px;border-radius:2px;background:rgba(255,255,255,.18)}
#scr-species .spu-bar i.on{background:#ffd23f}
#scr-species .spu-side{display:flex;flex-direction:column;gap:8px;padding:10px;align-items:stretch}
#scr-species .spu-side .who{display:flex;align-items:center;gap:10px}
#scr-species .spu-side ul{margin:0;padding-left:18px}
#scr-species .start2-picker{display:flex;flex-direction:column;gap:4px}
@media (min-height:521px){#scr-species{padding-top:66px}}
@media (max-width:720px){#scr-species .spu-main{grid-template-columns:1fr}#scr-species .spu-side{order:-1}}`;

  function build() {
    if (built) return;
    built = true;
    const style = document.createElement('style'); style.id = 'species-upgrades-css'; style.textContent = CSS; document.head.appendChild(style);
    const sec = document.createElement('section');
    sec.id = ID; sec.className = 'scr dim hidden';
    sec.innerHTML = `<div class="box wide spu-box">
      <div class="row between"><h2>${esc(G.L('upg.title'))}</h2><b id="spu-dust" class="lab-dust"></b><button class="btn small" id="spu-auto">${esc(G.L('pc.bulk.auto'))}</button><button class="btn small ghost" id="spu-back">${esc(G.L('html.84a715a785'))}</button></div>
      <div class="spu-top"><input class="field" id="spu-search" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(G.L('upg.search'))}" aria-label="${esc(G.L('upg.search'))}">
        <select class="field" id="spu-pick" aria-label="${esc(G.L('upg.pick'))}"></select></div>
      <p class="sub">${esc(G.L('upg.stack'))}</p>
      <div class="spu-main"><div class="spu-grid" id="spu-grid"></div><div class="panel spu-side" id="spu-side"></div></div></div>`;
    document.body.appendChild(sec);
    el('spu-auto').onclick = () => {
      if (purchase) return;
      const target = dex, id = intentGeneration;
      G.PCBulkUI?.open({ kind: 'auto', dex: target }, render, () => visible() && dex === target && id === intentGeneration);
    };
    el('spu-search').oninput = e => { invalidate(); query = e.target.value.trim().toLowerCase(); renderPicker(); };
    el('spu-pick').onchange = e => { invalidate(); dex = +e.target.value; render(); };
    // Opening any other screen closes this one, since the shared screen list does not know it.
    new MutationObserver(() => {
      if (sec.classList.contains('hidden')) { if (screenActive) close(); return; }
      for (const s of document.querySelectorAll('section.scr')) if (s !== sec && s.id !== 'scr-menu' && !s.classList.contains('hidden')) { close(); return; }
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
    addEventListener('keydown', e => {
      if (e.code !== 'Escape' || !isOpen()) return;
      if (G.PCBulkUI?.active) return;
      e.preventDefault(); e.stopImmediatePropagation(); back();
    }, true);
    G.DB.onForeign?.(() => { if (isOpen()) { invalidate(); G.UI.toast(G.PCBulkUI.message('other-tab')); render(); } });
    G.DB.onLeave?.(close);
    addEventListener('pagehide', close);
  }

  /* Caught species, the partner first, then by dex number. */
  function caught(save) {
    const list = Object.keys(save.owned || {}).map(Number).filter(d => G.DEX_BY[d]);
    return list.sort((a, b) => (b === save.partner) - (a === save.partner) || a - b);
  }

  /* @param target Species to show; the partner by default. */
  function open(target = null, options = {}) {
    const s = G.DB.save;
    if (!s) return;
    if (G.PCUI?.active) G.PCUI.close();
    build();
    invalidate();
    const id = ++generation; onBack = typeof options.onBack === 'function' ? options.onBack : null;
    el('spu-back').onclick = () => back(id);
    const list = caught(s);
    dex = target && s.owned[target] ? +target : (s.owned[s.partner] ? s.partner : list[0] || null);
    query = ''; el('spu-search').value = '';
    // Same layering as the Lab: the menu stays underneath.
    for (const sc of document.querySelectorAll('section.scr')) if (sc.id !== 'scr-menu') sc.classList.add('hidden');
    el(ID).classList.remove('hidden');
    screenActive = true;
    renderPicker();
    el('spu-back').focus({ preventScroll: true });
  }

  function close() { screenActive = false; invalidate(); ++generation; onBack = null; const sec = el(ID); if (sec && !sec.classList.contains('hidden')) sec.classList.add('hidden'); }
  const isOpen = () => !!el(ID) && !el(ID).classList.contains('hidden');

  function renderPicker() {
    const s = G.DB.save, pick = el('spu-pick');
    const list = caught(s).filter(d => !query || G.DEX_BY[d].name.toLowerCase().includes(query) || String(d) === query.replace(/^#/, ''));
    if (dex && !list.includes(dex) && list.length) dex = list[0];
    pick.innerHTML = list.map(d => `<option value="${d}">#${d} ${esc(G.DEX_BY[d].name)}${d === s.partner ? ' · ' + esc(G.L('upg.partner')) : ''}</option>`).join('');
    if (dex) pick.value = dex;
    render();
  }

  function render() {
    const s = G.DB.save;
    if (!s || !built) return;
    el('spu-auto').disabled = !!purchase;
    el('spu-grid').setAttribute('aria-busy', String(!!purchase));
    el('spu-dust').innerHTML = dust(s.coins || 0);
    const grid = el('spu-grid'), side = el('spu-side');
    if (!dex || !s.owned[dex]) { grid.innerHTML = ''; side.innerHTML = `<p class="sub">${esc(G.L('upg.empty'))}</p>`; return; }
    const levels = s.speciesUpg?.[dex] || {};
    grid.innerHTML = '';
    for (const u of G.SpeciesUpgrades.LIST) {
      const lvl = G.SpeciesUpgrades.level(levels, u.id), maxed = lvl >= u.max, price = maxed ? 0 : G.SpeciesUpgrades.cost(u.id, lvl);
      const card = document.createElement('div');
      card.className = 'panel spu-card'; card.dataset.upg = u.id;
      card.innerHTML = `<div class="hd">${G.Icons.html(u.icon, 28)}<b>${u.name}</b></div>
        <div class="sub">${u.unit}</div>
        <div class="spu-bar" aria-label="${esc(G.L('lab.level', lvl, u.max))}">${Array.from({ length: u.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div>
        <div class="eff">${G.L('lab.now')} <b>${EFFECT[u.id](lvl)}</b>${maxed ? '' : ` → <b class="to">${EFFECT[u.id](lvl + 1)}</b>`}</div>
        <button class="btn small ${maxed ? '' : 'gold'}" data-buy="${u.id}" data-sfx="none" ${maxed || (s.coins || 0) < price ? 'disabled' : ''}>${maxed ? G.L('lab.max') : dust(price)}</button>`;
      if (purchase) card.querySelector('[data-buy]').disabled = true;
      card.querySelector('[data-buy]').onclick = () => buy(u.id);
      grid.appendChild(card);
    }
    const mon = G.DEX_BY[dex], bought = G.SpeciesUpgrades.LIST.filter(u => G.SpeciesUpgrades.level(levels, u.id) > 0);
    side.innerHTML = `<div class="who">${G.UI.portrait(dex, dex === s.partner && !!s.partnerShiny && G.DB.ownsShiny(dex), 72)}
        <div><b>${esc(mon.name)}</b><div class="sub">#${dex}${dex === s.partner ? ' · ' + esc(G.L('upg.partner')) : ''}</div></div></div>
      <b>${esc(G.L('upg.bought'))}</b>
      ${bought.length ? `<ul>${bought.map(u => { const l = G.SpeciesUpgrades.level(levels, u.id); return `<li>${u.name} · ${G.L('lab.level', l, u.max)} · <b>${EFFECT[u.id](l)}</b></li>`; }).join('')}</ul>`
        : `<p class="sub">${esc(G.L('upg.none'))}</p>`}`;
    const picker = G.StartMoveUI && G.StartMoveUI.second(dex, render);
    if (picker) side.appendChild(picker);
  }

  async function buy(id) {
    if (purchase || !visible() || G.PCBulkUI?.active) return;
    const binding = G.DB.binding?.(), target = dex, epoch = intentGeneration;
    const token = purchase = { abort: new AbortController() };
    const live = () => purchase === token && visible() && dex === target && epoch === intentGeneration && binding === G.DB.binding?.();
    const request = Object.freeze({ kind: 'species', dex: target, id });
    render();
    try {
      const r = G.DB.mutatePC ? await G.DB.mutatePC(request, { binding, live, signal: token.abort.signal }) : { reason: 'unsupported' };
      if (!live()) return;
      if (r.ok && r.status === 'committed') {
        if (!r.replay) { G.Audio.sfx('buy'); G.UI.refreshCoins(); G.UI.toast(G.L('lab.bought', G.SpeciesUpgrades.BY[id].name, r.level)); }
      } else G.UI.toast(r.reason === 'dust' ? G.L('upg.noDust') : G.PCBulkUI.message(r.reason));
    } catch (e) { if (live()) G.UI.toast(G.PCBulkUI.message('changed')); }
    finally { if (purchase === token) { purchase = null; if (visible() && binding === G.DB.binding?.()) render(); } }
  }

  return { open, close, render, get isOpen() { return isOpen(); }, get dex() { return dex; } };
})();
