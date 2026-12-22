/* Collection → Research tab (1.1, E8): species research by region, filters, tile card and research eggs. */
G.ResearchUI = (() => {
  const $ = id => document.getElementById(id);
  let mode = 'col', region = 0, typeF = null, ownF = 'all', sel = null;

  /* Adds the Collection / Research tabs to the Pokédex once. Returns true when Research is shown. */
  function mount() {
    const box = $('scr-dex').querySelector('.box');
    if (!$('dex-mode')) {
      const tabs = document.createElement('div');
      tabs.id = 'dex-mode'; tabs.className = 'dex-mode';
      tabs.innerHTML = `<button class="gen-tab" data-mode="col">${G.L('research.tabCollection')}</button><button class="gen-tab" data-mode="res">${G.L('research.tab')}</button>`;
      box.querySelector('.row').after(tabs);
      const body = document.createElement('div');
      body.id = 'research-body'; body.className = 'research hidden';
      box.appendChild(body);
      tabs.querySelectorAll('button').forEach(b => b.onclick = () => {
        mode = b.dataset.mode; G.Audio.sfx('select');
        if (mode === 'col') { show(false); G.MenuUI.dex(); } else render();
      });
    }
    if (mode === 'res') { render(); return true; }
    show(false);
    return false;
  }

  function show(res) {
    $('dex-mode').querySelectorAll('button').forEach(b => b.classList.toggle('on', (b.dataset.mode === 'res') === res));
    $('dex-gens').classList.toggle('hidden', res);
    $('scr-dex').querySelector('.split').classList.toggle('hidden', res);
    $('research-body').classList.toggle('hidden', !res);
  }

  const pct = p => Math.floor(p * 100);

  function render() {
    show(true);
    const s = G.DB.save, R = G.Regions.ALL, regs = G.Regions.ensure(s);
    const all = G.DEX.filter(p => p.gen === region + 1 && G.SPRITE_META[p.dex]);
    const list = all.filter(p => {
      const own = !!s.owned[p.dex], sh = !!(s.shiny && s.shiny[p.dex]);
      if (typeF && !p.types.includes(typeF)) return false;
      if (ownF === 'own' && !own) return false;
      if (ownF === 'miss' && own) return false;
      if (ownF === 'shiny' && !sh) return false;
      return true;
    });
    const researched = all.filter(p => G.Research.done(s, p.dex)).length, owned = all.filter(p => s.owned[p.dex]).length;
    const tabs = R.map((r, i) => {
      const open = G.Regions.unlocked(r.id, regs);
      return `<button class="gen-tab${i === region ? ' on' : ''}${open ? '' : ' locked'}" data-r="${i}"><b>${r.name}</b></button>`;
    }).join('');
    const types = Object.keys(G.U.TYPE_COLOR).map(t =>
      `<button class="chip type${typeF === t ? ' on' : ''}" data-t="${t}" title="${G.U.TYPE_NAME[t]}">${G.Icons.html('type:' + t, 16)}</button>`).join('');
    const owns = [['all', 'research.fAll'], ['own', 'research.fOwn'], ['miss', 'research.fMiss'], ['shiny', 'research.fShiny']]
      .map(([k, key]) => `<button class="chip${ownF === k ? ' on' : ''}" data-o="${k}">${G.L(key)}</button>`).join('');
    const tiles = list.map(p => tile(s, p)).join('') || `<p class="sub">${G.L('research.empty')}</p>`;
    $('research-body').innerHTML = `<div class="gen-tabs research-regions">${tabs}</div>
      <div class="filters research-types">${types}</div>
      <div class="filters">${owns}<button class="chip gold" id="research-random">${G.L('research.random')}</button></div>
      <div class="research-grid">${tiles}</div>
      <p class="sub research-sum">${G.L('research.summary', R[region].name, researched, all.length, owned)}</p>
      <div id="research-card" class="panel research-card hidden"></div>`;
    const body = $('research-body');
    body.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { region = +b.dataset.r; render(); });
    body.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { typeF = typeF === b.dataset.t ? null : b.dataset.t; render(); });
    body.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { ownF = b.dataset.o; render(); });
    body.querySelectorAll('[data-dex]').forEach(b => b.onclick = () => { sel = +b.dataset.dex; open(sel); });
    body.querySelectorAll('.research-tile.unknown .research-sil').forEach(el => {
      const dex = +el.closest('[data-dex]').dataset.dex;
      el.replaceWith(G.UI.spriteCanvas(dex, 48, 48, { scale: 1, silhouette: true }));
    });
    $('research-random').onclick = randomPartner;
    if (sel && list.some(p => p.dex === sel)) open(sel);
  }

  function tile(s, p) {
    const e = G.Research.of(s, p.dex), prog = e ? e.p : 0, done = !!(e && e.done), own = !!s.owned[p.dex];
    const copies = G.Copies.of(s, p.dex, false);
    const known = own || done;
    // Portraits are square, so the unknown silhouette uses the sprite, filled with the frame blue.
    const pic = known ? G.UI.portrait(p.dex, false, 48) : '<span class="research-sil"></span>';
    const cls = ['research-tile', own ? 'own' : done ? 'done' : 'unknown', p.rarity === 5 ? 'r5' : p.rarity === 4 ? 'r4' : ''].join(' ');
    return `<button class="${cls}" data-dex="${p.dex}">${pic}
      <b>${known ? p.name : '???'}</b>
      <span class="research-bar"><i style="width:${pct(prog)}%"></i></span>
      ${done && !e.egg ? `<span class="research-egg" title="${G.L('research.eggWaiting')}"></span>` : ''}
      ${copies >= 2 ? `<span class="badge-copies">${G.L('copies.badge', copies)}</span>` : ''}</button>`;
  }

  /* Tile card: knockouts, threshold, where the species comes from; delivers a waiting reward. */
  function open(dex) {
    const s = G.DB.save, p = G.DEX_BY[dex], e = G.Research.of(s, dex) || { p: 0, done: 0, egg: 0 };
    const src = G.Research.source(dex), reg = G.Regions.ALL[p.gen - 1].name;
    const known = !!s.owned[dex] || !!e.done;
    const ko = (s.koByDex && s.koByDex[dex]) || 0;
    const how = src === 'rift' ? G.L('research.howRift', pct(G.RESEARCH.legendWin))
      : src === 'never' ? G.L('research.howNever', reg, G.RESEARCH.ghostEvery, pct(G.RESEARCH.ghostStep))
      : src === 'boss' ? G.L('research.howBoss', reg, G.Research.need(dex))
      : G.L('research.howWild', reg, G.Research.need(dex));
    const card = $('research-card');
    card.classList.remove('hidden');
    card.innerHTML = `<div class="row between"><b>${known ? p.name : '???'} · ${G.UI.stars(p.rarity, 10)}</b><button class="btn tiny ghost" id="research-close">×</button></div>
      <p>${G.L('research.progress', pct(e.p))} · ${G.L('research.ko', ko)}</p><p class="sub">${how}</p>
      ${e.done && !e.egg ? `<button class="btn small gold" id="research-claim">${G.L('research.claim')}</button>` : ''}`;
    $('research-close').onclick = () => { sel = null; card.classList.add('hidden'); };
    const claim = $('research-claim');
    if (claim) claim.onclick = () => {
      const r = G.Research.deliver(s, dex, {});
      if (!r.egg && !r.copy) { G.UI.toast(G.L('research.noRoom')); return; }
      G.DB.commit(true); G.Audio.sfx('buy');
      G.UI.toast(r.egg ? G.L('research.eggSent', p.name) : G.L('copies.copy', r.copy.copies));
      render();
    };
  }

  function randomPartner() {
    const s = G.DB.save, mine = Object.keys(s.owned).map(Number).filter(d => G.DEX_BY[d] && d !== s.partner);
    if (!mine.length) return;
    s.partner = mine[Math.floor(Math.random() * mine.length)];
    s.partnerShiny = false;
    G.DB.commit();
    G.Audio.sfx('confirm');
    G.UI.toast(G.DEX_BY[s.partner].name + G.L('ui.62088a5d3c'));
  }

  return { mount, render, open: dex => { mode = 'res'; G.MenuUI.dex(); if (dex) { region = G.DEX_BY[dex].gen - 1; sel = dex; render(); } },
           get mode() { return mode; } };
})();
