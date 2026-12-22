G.AtlasUI = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pageSize = 36;
  let selected = null, selectedItem = null, selectedDex = null, frame = null, openNow = false, paused = false, page = 0, tab = 'moves', lastFocus = null;
  let onBack = null, generation = 0, pcInfo = false;
  // The PC content under the species card is inert while the card is open, so Tab and the controller (Back included)
  // stay on the card instead of reaching #pc-back underneath.
  let underCard = [];
  function releasePC() { for (const el of underCard) el.removeAttribute('inert'); underCard = []; }
  // E marker: one handle by the selected species heading, destroyed on every path that replaces or leaves the card.
  let hint = null;
  function destroyHint() { if (hint) { const h = hint; hint = null; try { h.destroy(); } catch (e) { /* already gone */ } } }
  function mountHint(starterDex) {
    destroyHint();
    // The shared tooltip names future species; do not expose undiscovered members of a line.
    if (G.EVOLUTIONS?.[starterDex]?.some(dex => !G.DB.save?.owned?.[dex])) return;
    const root = G.EvolutionHint, body = $('atlas-species-body');
    if (!root || !body) return;
    const next = root.create(starterDex);
    if (!next) return;                       // not a supported runtime starter evolution: no E
    next.element.classList.add('atlas-evolution-hint');
    hint = next;
    const head = body.querySelector('.atlas-species-head');
    if (head && head.parentElement === body) body.insertBefore(next.element, head.nextSibling);
    else body.insertBefore(next.element, body.firstChild);
  }
  /* The component's own Escape handler is a bubble listener on the marker: this capture handler runs first, so it has
     to yield while the marker owns the keystroke, or Atlas would collapse before the tooltip could close. */
  function hintOwnsEscape(element, event) {
    if (!element || !element.isConnected) return false;
    if (element.getAttribute('aria-expanded') !== 'true') return false;
    // Only the marker's own keystroke is yielded: the event target inside the marker (or its tooltip, which the
    // component portals to the body) or the marker being the focused element. Any other target keeps the normal
    // Atlas Escape: a hover-opened tooltip must not hijack navigation from the search field.
    const target = event && event.target;
    const inside = (node) => node && (node === element || (typeof element.contains === 'function' && element.contains(node)));
    const doc = element.ownerDocument || (element.element && element.element.ownerDocument);
    const active = doc ? doc.activeElement : null;
    return inside(target) || active === element;
  }
  const covered = () => ['scr-settings','scr-news','scr-legal','scr-profile'].some(id => $(id) && !$(id).classList.contains('hidden'));
  const moveIcon = (entry, size) => `<span class="atlas-move-icon${entry.evolved ? ' evolved' : ''}" aria-hidden="true">${G.Icons.html('move:' + entry.baseId, size)}${entry.evolved ? `<span class="atlas-evo-icon">${G.Icons.html('up',12)}</span>` : ''}</span>`;
  function stopDemo() { if (frame) { frame.remove(); frame = null; } }
  function startDemo() {
    stopDemo();
    if (!selected || tab !== 'moves' || !openNow || document.hidden || paused || covered()) return;
    frame = document.createElement('iframe');
    frame.id = 'atlas-demo'; frame.title = G.L('atlas.demoTitle', selected.move.name);
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = 'js/ui/atlas-demo.html?move=' + encodeURIComponent(selected.baseId) + '&evolved=' + (selected.evolved ? 1 : 0);
    $('atlas-demo-host').replaceChildren(frame);
  }
  function close() {
    ++generation; onBack = null;
    if (!openNow) return;
    openNow = false; stopDemo(); destroyHint(); selected = selectedItem = selectedDex = null;
    if (pcInfo) { releasePC(); $('atlas-species-detail').classList.add('hidden'); $('atlas-species-detail').classList.remove('atlas-pc-detail'); $('atlas-panel').append($('atlas-species-detail')); }
    G.UI.chrome(true);
  }
  function collapse(focus = true) {
    stopDemo(); destroyHint(); selected = selectedItem = selectedDex = null;
    $('atlas-shell').classList.remove('has-selection');
    $('atlas-detail').classList.add('hidden'); $('atlas-item-detail').classList.add('hidden'); $('atlas-species-detail').classList.add('hidden');
    $('atlas-prompt').classList.remove('hidden');
    renderList();
    if (focus && lastFocus) $(lastFocus)?.focus({preventScroll:true});
  }
  // Header and controller Back share the same one-level stack as keyboard Escape.
  function back(id = generation) {
    if (!openNow || id !== generation || $(pcInfo ? 'scr-pc' : 'scr-atlas').classList.contains('hidden')) return;
    if (hint && hintOwnsEscape(hint.element, { target: document.activeElement })) {
      $('atlas-species-close').focus({preventScroll:true}); return;
    }
    if (!pcInfo && (selected || selectedItem || selectedDex != null)) collapse();
    else { const callback = onBack; close(); if (callback) callback(); else G.MenuUI.open(); }
  }
  function moveEntries() {
    const save = G.DB.save, kind = $('atlas-kind').value;
    const q = $('atlas-search').value.trim().toLocaleLowerCase('en'), type = $('atlas-type').value;
    return G.Atlas.entries().filter(e => (type === 'all' || (type === 'mega' ? e.mega : e.move.type === type)) &&
      (!q || e.move.name.toLocaleLowerCase('en').includes(q) ||
       [...new Set([...e.starts,...e.learns,...e.inherited])].some(d => save?.owned?.[d] && G.DEX_BY[d].name.toLocaleLowerCase('en').includes(q)))).filter(e =>
      (kind === 'all' || e.move.kind === kind) &&
      (!$('atlas-partner').checked || G.Atlas.availableTo(e, save?.partner)) &&
      (!$('atlas-evolves').checked || e.evolution));
  }
  function sortedEntries(items, isMoves) {
    if ($('atlas-sort').value !== 'name') return items;
    const locale = G.I18n?.locale?.() || 'en';
    const key = e => isMoves ? e.baseId : e.item.id;
    const name = e => isMoves ? (G.Atlas.entries().find(x => x.key === e.baseId) || e).move.name :
      e.found ? G.Items.name(e.item.id) : G.L('atlas.unknown');
    // Sort a decorated copy: model order is still available when switching back to catalog mode.
    return items.map((entry, index) => ({ entry, index, name: String(name(entry)) })).sort((a, b) => {
      const order = a.name.localeCompare(b.name, locale);
      if (order) return order;
      const left = key(a.entry), right = key(b.entry);
      return (left < right ? -1 : left > right ? 1 : 0) || a.index - b.index;
    }).map(row => row.entry);
  }
  function renderTypes() {
    const types = ['all', 'mega', ...Object.keys(G.U.TYPE_COLOR)];   // 1.45b: Mega Evolutions section after All types
    $('atlas-types').classList.toggle('hidden', tab !== 'moves' || pcInfo);
    $('atlas-types').innerHTML = types.map(t => {
      const count = new Set(G.Atlas.entries().filter(e => t === 'all' || (t === 'mega' ? e.mega : e.move.type === t)).map(e => e.baseId)).size;
      return '<button type="button" class="btn small atlas-type-button" data-atlas-type="' + t + '" aria-pressed="' + ($('atlas-type').value === t) + '"><span>' + esc(G.L(t === 'all' ? 'atlas.allTypes' : t === 'mega' ? 'atlas.megaMoves' : 'type.' + t)) + '</span><small>' + count + '</small></button>';
    }).join('');
    $('atlas-types').querySelectorAll('[data-atlas-type]').forEach(button => button.onclick = () => {
      $('atlas-type').value = button.dataset.atlasType; page = 0; renderList(); renderTypes();
    });
  }
  function renderList() {
    const isMoves = tab === 'moves';
    if (pcInfo || tab === 'types') return;
    const filtered = isMoves ? [...new Map(moveEntries().map(e => [e.baseId, e])).values()] :
      G.Atlas.items(G.DB.save).filter(e => !e.found || !e.item.name ? !$('atlas-search').value.trim() :
        e.item.name.toLocaleLowerCase().includes($('atlas-search').value.trim().toLocaleLowerCase()));
    const items = sortedEntries(filtered, isMoves);
    const total = isMoves ? G.Atlas.moveCount() : G.Items.LIST.length;
    $('atlas-results').textContent = G.L('atlas.results', items.length, total);
    if (isMoves) {
      $('atlas-list').innerHTML = items.map(entry => {
        const e = G.Atlas.entries().find(x => x.key === entry.baseId), active = selected?.baseId === e.baseId;
        return `<button id="atlas-card-${esc(e.baseId)}" title="${esc(e.move.name)}" class="cell atlas-entry${active ? ' selected' : ''}" data-atlas-key="${esc(e.baseId)}" aria-expanded="${active}" aria-controls="atlas-detail">${moveIcon(e,32)}<span class="type" style="background:${G.U.TYPE_COLOR[e.move.type]}">${esc(G.L('type.' + e.move.type))}</span><b>${esc(e.move.name)}</b><small>${esc(G.L('atlas.kind.' + e.move.kind))}${e.evolution ? ' · ' + esc(e.evolution.name) : ''}</small></button>`;
      }).join('');
      if (selected && !items.some(e => e.baseId === selected.baseId)) collapse(false);
    } else {
      $('atlas-list').innerHTML = items.map(({item,found}) => `<button id="atlas-item-${esc(item.id)}" class="cell atlas-entry atlas-item${found ? '' : ' undiscovered'}${selectedItem === item.id ? ' selected' : ''}" data-atlas-item="${esc(item.id)}" aria-expanded="${selectedItem === item.id}" aria-controls="atlas-item-detail"><span class="atlas-item-icon" aria-hidden="true">${found ? G.ItemIcons.html(item.id,32) : '?'}</span><b>${esc(found ? G.Items.name(item.id) : G.L('atlas.notFound'))}</b><small>${esc(G.L(found ? 'atlas.found' : 'atlas.notFound'))}</small></button>`).join('');
      if (selectedItem && !items.some(e => e.item.id === selectedItem)) collapse(false);
    }
    $('atlas-empty').classList.toggle('hidden', !!items.length);
    $('atlas-list').querySelectorAll('[data-atlas-key]').forEach(b => b.onclick = () => {
      lastFocus = b.id;
      if (selected?.baseId === b.dataset.atlasKey) collapse(); else select(b.dataset.atlasKey);
    });
    $('atlas-list').querySelectorAll('[data-atlas-item]').forEach(b => b.onclick = () => {
      lastFocus = b.id;
      if (selectedItem === b.dataset.atlasItem) collapse(); else selectItem(b.dataset.atlasItem);
    });
  }
  function availability() {
    if (!selected) return;
    const ids = selected[$('atlas-access').value], q = $('atlas-mon-search').value.trim().toLocaleLowerCase();
    const filtered = ids.filter(d => G.DB.save?.owned?.[d] && G.DEX_BY[d].name.toLocaleLowerCase().includes(q));
    page = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
    $('atlas-compatible').innerHTML = filtered.slice(page * pageSize, (page + 1) * pageSize).map(d => `<li>${esc(G.DEX_BY[d].name)}</li>`).join('');
    $('atlas-mon-empty').classList.toggle('hidden', !!filtered.length);
    $('atlas-page').textContent = G.L('atlas.page', page + 1, Math.max(1, Math.ceil(filtered.length / pageSize)), filtered.length);
    $('atlas-prev').disabled = page === 0; $('atlas-next').disabled = (page + 1) * pageSize >= filtered.length;
    $('atlas-access-note').textContent = G.L(selected.evolved ? 'atlas.accessEvolved' : 'atlas.accessBase');
  }
  function revealDetail(id) {
    if (pcInfo) { $(id).classList.remove('hidden'); $(id).scrollTop = 0; $(id).querySelector('button')?.focus({preventScroll:true}); return; }
    $('atlas-shell').classList.add('has-selection'); $('atlas-prompt').classList.add('hidden');
    for (const d of ['atlas-detail','atlas-item-detail','atlas-species-detail']) $(d).classList.toggle('hidden', d !== id);
    $(id).scrollTop = 0;
    // Put keyboard navigation inside the open sheet, including on narrow screens.
    $(id).querySelector('button')?.focus({preventScroll:true});
  }
  function select(key) {
    selected = G.Atlas.entries().find(e => e.key === key); if (!selected) return;
    selectedItem = null; selectedDex = null; page = 0; paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const m = selected.move;
    $('atlas-name').innerHTML = moveIcon(selected,32) + `<span>${esc(m.name)}</span>`;
    $('atlas-version').classList.toggle('hidden', !selected.evolution);
    $('atlas-version').textContent = G.L(selected.evolved ? 'atlas.showBase' : 'atlas.showEvolved');
    $('atlas-badges').innerHTML = G.UI.typeChips([m.type]) + `<span>${esc(G.L('atlas.kind.' + m.kind))} · ${esc(G.L(selected.evolved ? 'atlas.evolved' : 'atlas.base'))}</span>`;
    $('atlas-desc').textContent = m.desc + (selected.evolved ? ' ' + selected.evolution.text : '');
    $('atlas-params').innerHTML = G.Atlas.params(selected).map(p => `<div data-param="${p.key}" data-value="${p.value}"><dt>${esc(p.label)}</dt><dd>${esc(p.display)}</dd></div>`).join('');
    $('atlas-evolution').textContent = selected.evolution ? G.L('atlas.evolution',G.Moves.BY_ID[selected.baseId].name,m.def.maxLvl,selected.evolution.needName,selected.evolution.name) : G.L('atlas.noEvolution');
    $('atlas-partner-note').textContent = G.L(!G.DB.save?.partner ? 'atlas.noPartner' : G.Atlas.availableTo(selected,G.DB.save.partner) ? 'atlas.partnerCan' : 'atlas.partnerCannot');
    $('atlas-demo-toggle').textContent = G.L(paused ? 'atlas.playDemo' : 'atlas.pauseDemo');
    $('atlas-demo-host').textContent = G.L('atlas.demoStopped');
    $('atlas-access').value = 'learns'; $('atlas-mon-search').value = '';
    availability(); revealDetail('atlas-detail'); renderList(); startDemo();
  }
  function selectItem(id) {
    stopDemo(); selected = null; selectedDex = null; selectedItem = id;
    const {item,found} = G.Atlas.items(G.DB.save).find(e => e.item.id === id);
    const detail = $('atlas-item-detail');
    detail.classList.toggle('undiscovered', !found);
    $('atlas-item-name').textContent = found ? G.Items.name(id) : G.L('atlas.notFound');
    $('atlas-item-icon').innerHTML = found ? G.ItemIcons.html(id,64) : '?';
    // An undiscovered entry already says "Not found" as its name; repeating it as the state line reads as a defect.
    $('atlas-item-state').textContent = G.L(found ? 'atlas.found' : 'atlas.notFound');
    $('atlas-item-state').classList.toggle('hidden', !found);
    $('atlas-item-desc').textContent = found ? G.Items.desc(id) : G.L('atlas.hiddenEffect');
    // B29: an undiscovered entry has no source line to show, so the heading and its empty paragraph stay out of the card.
    $('atlas-item-where').classList.toggle('hidden', !found);
    $('atlas-item-source').classList.toggle('hidden', !found);
    $('atlas-item-source').textContent = found ? G.L('atlas.itemSources') : '';
    const u = found ? G.Eco.unlockInfo(G.DB.save,id) : null;
    $('atlas-item-unlock').textContent = u ? G.L('atlas.itemLab',G.L('lab.cond.' + u.stat,u.need)) : '';
    revealDetail('atlas-item-detail'); renderList();
  }
  // ATLAS-2: the species card is a read-only projection; the choose-partner button follows the existing
  // Pokédex path (js/ui/menu.js dex-pick): same save keys, same commit, same toast, no new write path.
  function renderSpeciesCard() {
    const body = $('atlas-species-body'), save = G.DB.save, c = G.Atlas.speciesCard(save, selectedDex);
    if (!c) { body.innerHTML = ''; return; }
    const stat = (label, base, run) =>
      `<div class="atlas-stat"><span>${esc(label)}</span><b>${esc(base)}</b><b class="${run == null ? 'dash' : ''}">${run == null ? '—' : esc(run)}</b></div>`;
    const stats = [
      stat(G.L('ui.518130c35c'), c.base.hp, c.inRun && c.inRun.hp),
      stat(G.L('ui.11170ecb4e'), '×' + c.base.atk.toFixed(2), c.inRun && ('×' + c.inRun.atk.toFixed(2))),
      stat(G.L('ui.c9a5638a13'), c.base.spd, c.inRun && c.inRun.spd)
    ].join('');
    const line = c.line
      ? c.line.map(p => `<span class="atlas-line${p.dex === selectedDex ? ' on' : ''}">${esc(save?.owned?.[p.dex] ? p.name : G.L('atlas.unknown'))}</span>`).join('<span class="atlas-line-arrow">→</span>')
      : `<span class="atlas-note">${esc(G.L('atlas.noEvoLine'))}</span>`;
    const moves = c.moves.map(m => {
      const def = G.Moves.BY_ID[m.id];
      const nums = m.numbers
        ? `<span class="atlas-move-nums">${esc(G.L('atlas.param.dmg'))} ${m.numbers.dmg ?? '—'}${m.numbers.cd != null ? ` · ${esc(G.L('atlas.param.cd'))} ${m.numbers.cd}${esc(G.L('atlas.seconds'))}` : ''}</span>`
        : '';
      return `<li class="atlas-move">${G.Icons.html('move:' + m.id, 16)}<span class="type" style="background:${G.U.TYPE_COLOR[def.type]}">${esc(G.L('type.' + def.type))}</span><b>${esc(def.name)}</b>${m.start ? `<span class="atlas-start">${esc(G.L('atlas.startMove'))}</span>` : ''}${nums}</li>`;
    }).join('');
    const typeList = (list, empty) => list.length ? list.map(t => `<span class="type" style="background:${G.U.TYPE_COLOR[t.type]}">${esc(G.L('type.' + t.type))} ×${t.mult}</span>`).join('') : `<span class="atlas-note">${esc(G.L(empty))}</span>`;
    const personal = c.personal
      ? `<div class="atlas-personal-grid">${[
          [G.L('atlas.copies'), c.personal.copies],
          [G.L('atlas.shiny'), c.personal.shiny],
          [G.L('atlas.stars'), c.personal.stars],
          [G.L('atlas.upgrades'), c.personal.upgrades],
          [G.L('atlas.runs'), c.personal.runs],
          [G.L('atlas.kos'), c.personal.ko],
          [G.L('atlas.best'), c.personal.best ? G.U.mmss(c.personal.best) : '—']
        ].map(([k, v]) => `<div class="atlas-personal"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>`
      : `<p class="atlas-note">${esc(G.L('atlas.notOwned'))}</p>`;
    const pick = c.owned && !c.isPartner ? `<button id="atlas-pick" class="btn gold">${esc(G.L('atlas.choosePartner'))}</button>` :
      c.isPartner ? `<p class="atlas-partner-badge">${G.Icons.html('crown', 14)} ${esc(G.L('atlas.isPartner'))}</p>` : '';
    body.innerHTML = `<div class="atlas-species-head"><canvas id="atlas-species-sprite" width="96" height="96" aria-hidden="true"></canvas><div class="atlas-species-id"><b>${esc(c.name)}</b><span>№ ${String(selectedDex).padStart(3,'0')} · ${esc(G.L('type.' + c.base.types[0]))}</span></div></div>` +
      `<div class="atlas-species-badges">${G.UI.typeChips(c.base.types)}${G.UI.stars(c.base.rarity, 12)}</div>` +
      `<h3>${esc(G.L('atlas.baseStats'))}</h3>` +
      `<div class="atlas-stat-head"><span></span><span>${esc(G.L('atlas.baseLabel'))}</span><span>${esc(G.L('atlas.asPartner'))}</span></div>` +
      `<div class="atlas-stats">${stats}</div>` +
      `<h3>${esc(G.L('atlas.evoLine'))}</h3><p class="atlas-line">${line}</p>` +
      `<h3>${esc(G.L('atlas.movesOf'))}</h3><ul class="atlas-moves">${moves}</ul>` +
      `<h3>${esc(G.L('atlas.weak'))}</h3><p class="atlas-type-list">${typeList(c.weak, 'atlas.noWeak')}</p>` +
      `<h3>${esc(G.L('atlas.resist'))}</h3><p class="atlas-type-list">${typeList(c.resist, 'atlas.noResist')}</p>` +
      `<h3>${esc(G.L('atlas.personal'))}</h3>${personal}${pick}`;
    G.EvolutionInfo?.mount(body,selectedDex,save);
    G.UI.sprite($('atlas-species-sprite'), selectedDex, { scale: 3, hero: true });
    mountHint(selectedDex);
  }
  function selectSpecies(dex) {
    stopDemo(); selected = null; selectedItem = null; selectedDex = dex;
    renderSpeciesCard(); revealDetail('atlas-species-detail'); renderList();
  }
  function switchTab(next) {
    if (!['moves','items','types'].includes(next) || pcInfo) return;
    tab = next; page = 0; collapse(false); $('atlas-search').value = '';
    document.querySelectorAll('[data-atlas-tab]').forEach(b => {
      b.setAttribute('aria-selected', String(b.dataset.atlasTab === tab));
      b.tabIndex = b.dataset.atlasTab === tab ? 0 : -1;
    });
    $('atlas-panel').setAttribute('aria-labelledby','atlas-tab-' + tab);
    $('atlas-panel').classList.toggle('items-mode', tab === 'items');
    // The Types tab is one read-only chart built from the combat tables (types-chart.js), rendered on first view.
    $('atlas-panel').classList.toggle('types-mode', tab === 'types');
    $('atlas-typechart').classList.toggle('hidden', tab !== 'types');
    if (tab === 'types' && !$('atlas-typechart').childElementCount) $('atlas-typechart').innerHTML = G.TypesChart.html();
    $('atlas-move-filters').classList.toggle('hidden', tab !== 'moves');

    const searchKey = tab === 'moves' ? 'atlas.search' : tab === 'items' ? 'atlas.itemSearch' : 'atlas.speciesSearch';
    $('atlas-search-label').textContent = G.L(searchKey);
    $('atlas-search').placeholder = G.L(tab === 'moves' ? 'atlas.searchPlaceholder' : searchKey);
    renderList();
    $('atlas-list').scrollTop = 0; renderTypes();
  }
  function open(options = {}) {
    const dex = options?.speciesDex, targeted = dex !== undefined;
    if (targeted && (!Number.isInteger(dex) || !G.DEX_BY[dex] || !G.DB.save?.owned?.[dex] || typeof options.onBack !== 'function' || !$('scr-pc'))) return false;
    close(); const id = ++generation;
    onBack = typeof options?.onBack === 'function' ? options.onBack : null;
    $('atlas-back').onclick = () => back(id);
    stopDemo(); selected = selectedItem = selectedDex = null; paused = false;
    $('atlas-type').value = $('atlas-kind').value = 'all';

    $('atlas-partner').checked = $('atlas-evolves').checked = false;
    $('atlas-partner').disabled = !G.DB.save?.partner;
    pcInfo = targeted;
    G.UI.show(pcInfo ? 'scr-pc' : 'scr-atlas'); G.UI.chrome(false); openNow = true;
    if (targeted) {
      tab = 'info'; lastFocus = null;
      $('scr-pc').append($('atlas-species-detail')); $('atlas-species-detail').classList.add('atlas-pc-detail');
      underCard = [...$('scr-pc').children].filter(el => el !== $('atlas-species-detail') && el.getAttribute('inert') === null);
      for (const el of underCard) el.setAttribute('inert', '');
      $('atlas-species-close').textContent = G.L('pc.back') + ' · ' + G.L('pc.title');
      selectSpecies(dex);
    } else { switchTab('moves'); $('atlas-search').focus({preventScroll:true}); }
  }
  function init() {
    const shell = $('atlas-shell'), detail = $('atlas-detail');
    shell.classList.add('atlas-v2');
    const heading = shell.querySelector('.atlas-heading');
    shell.replaceChildren(heading);
    shell.insertAdjacentHTML('beforeend', `<div id="atlas-tabs" role="tablist" aria-label="${esc(G.L('atlas.title'))}"><button id="atlas-tab-moves" class="btn" role="tab" data-atlas-tab="moves" aria-controls="atlas-panel">${esc(G.L('atlas.moves'))}</button><button id="atlas-tab-items" class="btn" role="tab" data-atlas-tab="items" aria-controls="atlas-panel">${esc(G.L('atlas.items'))}</button><button id="atlas-tab-types" class="btn" role="tab" data-atlas-tab="types" aria-controls="atlas-panel">${esc(G.L('atlas.types'))}</button></div><div id="atlas-panel" role="tabpanel" class="atlas-layout"><nav id="atlas-types" aria-label="${esc(G.L('atlas.type'))}"></nav><aside class="atlas-browser"><label id="atlas-search-label" for="atlas-search"></label><input id="atlas-search" type="search" autocomplete="off"><div id="atlas-move-filters"><label for="atlas-type">${esc(G.L('atlas.type'))}</label><select id="atlas-type"></select><label for="atlas-kind">${esc(G.L('atlas.kindFilter'))}</label><select id="atlas-kind"></select><label class="atlas-check"><input id="atlas-partner" type="checkbox">${esc(G.L('atlas.myPartner'))}</label><label class="atlas-check"><input id="atlas-evolves" type="checkbox">${esc(G.L('atlas.hasEvolution'))}</label></div><button id="atlas-reset" class="btn small">${esc(G.L('atlas.reset'))}</button><p id="atlas-results" role="status"></p><p id="atlas-empty" class="hidden">${esc(G.L('atlas.empty'))}</p><div id="atlas-list"></div></aside><p id="atlas-prompt">${esc(G.L('atlas.prompt'))}</p></div>`);
    $('atlas-panel').append(detail);
    detail.querySelector('#atlas-all-moves').dataset.i18n = 'atlas.closeDetail';
    detail.querySelector('#atlas-all-moves').textContent = G.L('atlas.closeDetail');
    $('atlas-name').insertAdjacentHTML('afterend','<p id="atlas-partner-note" role="status"></p>');
    $('atlas-panel').insertAdjacentHTML('beforeend', `<article id="atlas-item-detail" class="hidden"><button id="atlas-item-close" class="btn small">${esc(G.L('atlas.closeDetail'))}</button><div id="atlas-item-icon" class="atlas-item-icon" aria-hidden="true"></div><h2 id="atlas-item-name"></h2><p id="atlas-item-state"></p><p id="atlas-item-desc"></p><h3 id="atlas-item-where">${esc(G.L('atlas.whereFind'))}</h3><p id="atlas-item-source"></p><p id="atlas-item-unlock"></p></article>`);
    $('atlas-panel').insertAdjacentHTML('beforeend', '<section id="atlas-typechart" class="hidden"></section>');
    $('atlas-panel').insertAdjacentHTML('beforeend', `<article id="atlas-species-detail" class="hidden"><button id="atlas-species-close" class="btn small">${esc(G.L('atlas.closeDetail'))}</button><div id="atlas-species-body"></div></article>`);
    $('atlas-type').innerHTML = `<option value="all">${esc(G.L('atlas.allTypes'))}</option><option value="mega">${esc(G.L('atlas.megaMoves'))}</option>` + Object.keys(G.U.TYPE_COLOR).map(t => `<option value="${t}">${esc(G.L('type.' + t))}</option>`).join('');
    $('atlas-kind').innerHTML = `<option value="all">${esc(G.L('atlas.allKinds'))}</option>` + [...new Set(G.Atlas.entries().map(e => e.move.kind))].map(k => `<option value="${k}">${esc(G.L('atlas.kind.' + k))}</option>`).join('');

    $('atlas-move-filters').insertAdjacentHTML('afterend', `<label for="atlas-sort">${esc(G.L('atlas.sort'))}</label><select id="atlas-sort"><option value="catalog">${esc(G.L('atlas.sort.catalog'))}</option><option value="name">${esc(G.L('atlas.sort.name'))}</option></select>`);
    $('atlas-sort').value = 'catalog';
    $('atlas-mon-search').placeholder = G.L('atlas.monPlaceholder');
    const refreshList = () => { page = 0; renderList(); renderTypes(); if (selected) availability(); };
    renderTypes();
    $('atlas-search').oninput = refreshList;
    for (const id of ['atlas-type','atlas-kind','atlas-partner','atlas-evolves','atlas-sort']) $(id).onchange = refreshList;
    $('atlas-reset').onclick = () => { $('atlas-search').value = ''; $('atlas-type').value = $('atlas-kind').value = 'all'; $('atlas-sort').value = 'catalog'; $('atlas-partner').checked = $('atlas-evolves').checked = false; refreshList(); };
    $('atlas-back').onclick = back;
    $('atlas-all-moves').onclick = $('atlas-item-close').onclick = () => collapse();
    $('atlas-species-close').onclick = () => back();
    // Choose as partner uses the same save keys, commit and toast as the Pokédex pick button.
    $('atlas-species-detail').addEventListener('click', e => {
      if (!e.target.closest('#atlas-pick')) return;
      const s = G.DB.save, dex = selectedDex;
      if (!s || !s.owned || !s.owned[dex]) return;
      s.partner = dex; s.partnerShiny = false;
      G.DB.commit();
      G.UI.toast(G.DEX_BY[dex].name + G.L('ui.62088a5d3c'));
      renderSpeciesCard(); renderList();
    });
    $('atlas-version').onclick = () => select(selected.baseId + (selected.evolved ? '' : '::evo'));
    $('atlas-access').onchange = () => { page = 0; availability(); }; $('atlas-mon-search').oninput = () => { page = 0; availability(); };
    $('atlas-prev').onclick = () => { page--; availability(); }; $('atlas-next').onclick = () => { page++; availability(); };
    $('atlas-demo-toggle').onclick = () => { paused = !paused; $('atlas-demo-toggle').textContent = G.L(paused ? 'atlas.playDemo' : 'atlas.pauseDemo'); if (paused) { stopDemo(); $('atlas-demo-host').textContent = G.L('atlas.demoStopped'); } else startDemo(); };
    const TABS = ['moves','items','types'];
    document.querySelectorAll('[data-atlas-tab]').forEach(b => {
      b.onclick = () => switchTab(b.dataset.atlasTab);
      b.onkeydown = e => { if (['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) { e.preventDefault(); const i = TABS.indexOf(tab); const next = e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS[TABS.length-1] : TABS[(i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length]; switchTab(next); $('atlas-tab-' + next).focus(); } };
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopDemo(); else startDemo(); });
    const overlays = new MutationObserver(() => {
      if (!openNow) return;
      // The same observer that pauses the demo owns the marker: a cover tears the handle (and its body portal) down,
      // and the uncovered, still-selected card gets exactly one marker back. No extra timer, no per-render observer.
      if (covered() || $(pcInfo ? 'scr-pc' : 'scr-atlas').classList.contains('hidden')) { stopDemo(); destroyHint(); }
      else { startDemo(); if (selectedDex != null) mountHint(selectedDex); }
    });
    overlays.observe($('scr-atlas'),{attributes:true,attributeFilter:['class']});
    for (const id of ['scr-settings','scr-news','scr-legal','scr-profile']) if ($(id)) overlays.observe($(id),{attributes:true,attributeFilter:['class']});
    addEventListener('pagehide',close);
    addEventListener('keydown',e => { if (openNow && e.code === 'Escape') { if (hint && hintOwnsEscape(hint.element, e)) return; e.preventDefault(); e.stopImmediatePropagation(); G.Input.endFrame(); back(); } },true);
  }
  return {init,open,close,get active(){return openNow;}};
})();
