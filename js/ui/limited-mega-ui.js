/* Limited Mega banner view. One gold tab right of the last region opens a scene: the selected Mega's banner art,
 * the normal and shiny models, the explaining sentence under the scene, the block about the selected Mega (its run
 * minute and the enhanced version of its move), the seven-form selector, the Status bars for 600/1200/1500 and
 * 100/200/500 with their Choose buttons, and the ordinary pull buttons. Paid pulls go through G.GachaUI.pullLimited,
 * which owns the window check, the tickets and the single canonical write; this file is presentation only. The scene,
 * its two blocks, the form row and the pull buttons sit on the left, Status and the odds/history panel on the right, as
 * ordinary banners keep their rates panel on the right. Every redraw comes from G.LimitedWindow.onChange, so the panel
 * never stays on "window unavailable" while the window is live. */
G.LimitedUI = (() => {
  const $ = G.UI.$;
  const ID = 'limited-panel';
  let open = false, unsubscribe = null;
  // The open species list: `{ id }` of the pending choice it belongs to, or null. Kept here, not in the DOM, so a redraw
  // after a clock answer or a save change rebuilds the list in place instead of losing it.
  let picker = null;
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const forms = () => G.LIMITED_MEGA.forms;
  const form = key => forms().find(f => f.key === key) || null;
  const name = key => { const f = form(key); return f && G.DEX_BY[f.dex] ? G.DEX_BY[f.dex].name : key; };

  /* Days and hours left, rounded up: the menu and the banner strip share this. */
  function remaining(ms) {
    const total = Math.max(0, Math.ceil(ms / 60000));
    const days = Math.floor(total / 1440), minutes = total % 1440;
    return days > 0 ? { days, hours: Math.floor(minutes / 60) } : { days: 0, hours: Math.max(1, Math.ceil(minutes / 60)) };
  }
  /* Fraction of a threshold already walked, 0-1. */
  const barPercent = (every, to) => Math.max(0, Math.min(1, (every - to) / every));
  /* Everything the scene shows: the selected form, ownership and both guarantee meters. */
  function sceneModel(save) {
    const data = G.Limited.data(save), target = G.Limited.selected(save), progress = G.Limited.progress(save);
    const legacyTarget = !forms().some(f => f.key === target.key), form = legacyTarget ? forms()[0] : target;
    return {
      form, legacyTarget,
      owned: data.owned[form.key] === true,
      shiny: data.shiny[form.key] === true,
      progress,
      picks: progress.availablePicks,
      stones: progress.availableStones
    };
  }
  /* Odds rows for the limited pool: the rate, how many species of that rarity the player owns, and the pool size. */
  function odds(save) {
    const owned = save.owned || {};
    return G.Gacha.RATES.slice().reverse().map(([rarity, rate]) => {
      const pool = G.Limited.pool(rarity);
      return { rarity, rate, owned: pool.filter(p => owned[p.dex]).length, total: pool.length };
    });
  }
  const isOpen = () => open;
  /* The strip's clock: what the window state means for the player. */
  function clockLabel(state) {
    const left = state.end ? remaining(state.end - state.now) : null;
    return state.phase === 'after' ? G.L('limited.ended') : state.phase === 'before' ? G.L('limited.starts')
      : state.phase === 'offline' ? G.L('limited.offline') : state.phase === 'disabled' ? G.L('limited.disabled')
        : state.phase === 'mismatch' ? G.L('limited.rulesChanged')
          : G.L('limited.endsIn', left.days, left.hours);
  }
  /* A choice, a stone or a target change is a save edit like the ordinary target: it waits for a settled save. */
  const blocked = save => !!(G.GachaUI && G.GachaUI.spendBlocked && G.GachaUI.spendBlocked(save));
  /* The pull buttons follow the window and the reveal state only; tickets are checked by the paid path. */
  const pullEnabled = (live, busy) => !!live && !busy;

  function mount() {
    G.LimitedPack2UI?.mount();
    if (document.getElementById('limited-tab')) return;
    const tabs = $('gacha-gens');
    const tab = document.createElement('button');
    tab.id = 'limited-tab'; tab.type = 'button'; tab.className = 'gen-tab lm-tab';
    tab.textContent = G.L('limited.tab');
    tab.onclick = () => (open ? close() : openView());
    tabs.appendChild(tab);
    const panel = document.createElement('section');
    panel.id = ID; panel.className = 'lm-panel hidden';
    panel.setAttribute('aria-label', G.L('limited.title'));
    $('scr-gacha').querySelector('.box.wide').appendChild(panel);
  }

  function regionTabs() {
    const list = document.querySelectorAll('#gacha-gens .gen-tab');
    return Array.from(list || []).filter(t => !t.classList.contains('lm-tab'));
  }

  function openView() {
    if (!document.getElementById(ID)) return;
    const screen = $('scr-gacha');
    screen.classList.add('lm-open');
    $('limited-tab').classList.add('on');
    $('limited-panel').classList.remove('hidden');
    open = true;
    for (const t of regionTabs()) t.classList.remove('on');     // One banner is selected at a time.
    if (G.LimitedWindow) {
      if (!unsubscribe && G.LimitedWindow.onChange) unsubscribe = G.LimitedWindow.onChange(() => { if (open) render(); });
      G.LimitedWindow.start();
    }
    render();
  }

  function close() {
    const screen = $('scr-gacha');
    screen.classList.remove('lm-open');
    picker = null;
    const tab = $('limited-tab');
    if (tab) tab.classList.remove('on');
    const panel = $('limited-panel');
    if (panel) panel.classList.add('hidden');
    open = false;
    if (unsubscribe) { unsubscribe(); unsubscribe = null; }
    if (G.LimitedWindow) G.LimitedWindow.stop();
    if (G.GachaUI) G.GachaUI.open();                            // Put the region banner back as it was.
  }

  /* Owner 05.11: one colour pair per form — the bright glow and the deep tone of the same hue that replaces the old
     dark plate behind the art (Charizard X blue flame, Gengar purple, Tyranitar green). A shiny form keeps its own
     palette. Only colours live here; the scene itself is CSS. */
  const COLORS = Object.freeze({
    'charizard-x': Object.freeze({ glow: '#4fc8ff', deep: '#12406f' }),
    alakazam: Object.freeze({ glow: '#ffc94a', deep: '#6b4a12' }),
    gengar: Object.freeze({ glow: '#a45bff', deep: '#3a1a6b' }),
    kangaskhan: Object.freeze({ glow: '#ff9f55', deep: '#6b3a17' }),
    aerodactyl: Object.freeze({ glow: '#b9a6ff', deep: '#3d2f6b' }),
    'mewtwo-y': Object.freeze({ glow: '#ff6fd2', deep: '#6b1a4d' }),
    tyranitar: Object.freeze({ glow: '#5fe08a', deep: '#14512c' })
  });
  const SHINY_COLORS = Object.freeze({
    'charizard-x': Object.freeze({ glow: '#8fb4ff', deep: '#1b2a5e' }),
    alakazam: Object.freeze({ glow: '#ffb3e6', deep: '#5e2a4b' }),
    gengar: Object.freeze({ glow: '#e8e8ff', deep: '#4a4a6b' }),
    kangaskhan: Object.freeze({ glow: '#b6f27a', deep: '#2f5a1a' }),
    aerodactyl: Object.freeze({ glow: '#d6c8ff', deep: '#3a2f5e' }),
    'mewtwo-y': Object.freeze({ glow: '#a8f0b0', deep: '#1f5a3a' }),
    tyranitar: Object.freeze({ glow: '#7fd4ff', deep: '#1b3a6b' })
  });
  const palette = (id, shiny) => (shiny ? SHINY_COLORS : COLORS)[id] || COLORS[id] || { glow: '#ffd447', deep: '#3a2b66' };

  /* The scene: the form art stands where the MEGA letters used to — large, centred, behind everything and muted by CSS
     so it reads as a backdrop; the two sprite models in front are the hero. The glow layer sits between them, around
     the pedestals only. A shiny form keeps its own palette. Preview 9 item 1: only the form name stays in the scene; the
     explaining sentence moved under it, so the scene is picture and models and nothing else. */
  function sceneHtml(model) {
    if (model.legacyTarget) return '<div class="lm-scene"><p class="lm-scene-text">' + esc(G.L('limited.protectedTarget')) + '</p></div>';
    const c = palette(model.form.id, model.shiny);
    return `<div class="lm-scene" data-scene data-palette="${model.shiny ? 'shiny' : 'normal'}" style="--lm-glow:${c.glow};--lm-deep:${c.deep}">
            <div class="lm-art" data-art></div>
            <div class="lm-glow" aria-hidden="true"></div>
            <div class="lm-models"><div class="lm-pedestal" data-normal></div><div class="lm-pedestal" data-shiny></div></div>
            <div class="lm-caption"><h3 data-name></h3></div>
          </div>`;
  }

  /* A run second as the clock the menu already prints (1800 -> "30:00"). */
  const minuteLabel = seconds => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

  /* Preview 9 item 2: what this Mega does in a run, read from game data and never typed here.
       minute  — G.Mega.soloAt, the second a solo run unlocks Mega Evolve (its own enemies.Mega file); the co-op value
                 stays beside it because the same form is stronger there at G.MEGA_PLAYER.at.
       skill   — the form's own signature move: G.Moves.startFor picks the species' first move and the definition carries
                 its name and the one-line description. P9-B R3: the block shows that move itself, not its ordinary
                 evolution, because a Mega does not change the move it evolves into.
       A source that is not loaded yet leaves the value null and the block says so; nothing is filled in by hand. */
  function megaInfo(form) {
    const soloAt = Number.isFinite(G.Mega?.soloAt) && G.Mega.soloAt > 0 ? G.Mega.soloAt : null;
    const coopAt = Number.isFinite(G.MEGA_PLAYER?.at) && G.MEGA_PLAYER.at > 0 ? G.MEGA_PLAYER.at : null;
    const moves = G.Moves, mon = form && G.DEX_BY ? G.DEX_BY[form.dex] : null;
    const moveId = mon && moves && moves.startFor ? moves.startFor(mon) : null;
    const from = moveId && moves.BY_ID ? moves.BY_ID[moveId] : null;
    const signature = G.MegaSignatures?.lookup(form?.key);
    const skill = signature ? { id: moveId, name: G.L(signature.nameKey), line: G.L(signature.descriptionKey) }
      : from && from.name ? { id: moveId, name: from.name, line: from.desc || '' } : null;
    return { form: (form && form.id) || '', soloAt, coopAt, minute: soloAt ? minuteLabel(soloAt) : '',
      coopMinute: coopAt ? minuteLabel(coopAt) : '', skill };
  }

  /* P9-B R3: the one Mega effect the code really applies today. js/systems/mega-gengar-move.js rewrites Gengar's Shadow
     Ball into a homing projectile, and it only does so for that move id (see its `move?.id !== 'shadow-ball'` guard). The
     line therefore follows the loaded module and the form's own first move, not a list of species typed into this file:
     load that module for another form's move and the line appears there by itself. */
  function megaEffect(info) {
    if (!info || !info.skill) return null;
    if (!G.MegaGengarMove || typeof G.MegaGengarMove.projectile !== 'function') return null;
    return info.skill.id === 'shadow-ball' ? 'limited.megaEffectHoming' : null;
  }

  /* The block under the scene: the run minute and the signature move of the selected form. Laid out as the owner's
     reference — a lead line, then a row of icon cells with a label, the value and one line under it. Every value comes
     from megaInfo; only the wording is the dictionary's. Owner 05.11 14:48: the move cell shows the move icon the combat
     HUD draws — G.Icons 'move:<id>', the same call as js/ui/hud.js (draw) and js/ui/atlas-ui.js (html) — instead of a
     star. */
  function infoHtml(model) {
    if (model.legacyTarget) return '';
    const info = megaInfo(model.form);
    const icon = name => (G.Icons && G.Icons.html ? G.Icons.html(name, 16) : '');
    const moveIcon = id => (id ? icon('move:' + id) : '');
    const cell = (kind, glyph, label, value, line) => `<div class="lm-mi-cell" data-mi-${kind}>${glyph}
            <div class="lm-mi-body"><span class="lm-mi-label">${esc(label)}</span><b>${esc(value)}</b>
            <span class="lm-mi-line">${esc(line)}</span></div></div>`;
    const minute = cell('minute', icon('clock'), G.L('limited.infoMinute'),
      info.minute || G.L('limited.infoMissing'),
      info.coopMinute ? G.L('limited.infoMinuteLine', info.coopMinute) : G.L('limited.infoMinuteSolo'));
    const skill = info.skill
      ? cell('skill', moveIcon(info.skill.id), G.L('limited.infoSkill'), info.skill.name, info.skill.line)
      : cell('skill', '', G.L('limited.infoSkill'), G.L('limited.infoMissing'), G.L('limited.infoSkillLine'));
    const effect = megaEffect(info);
    const mega = effect ? `<p class="lm-mi-mega" data-mi-mega><span class="lm-mi-label">${esc(G.L('limited.megaEffect'))}</span>
            <b>${esc(G.L(effect))}</b></p>` : '';
    return `<div class="lm-megainfo" data-megainfo style="--lm-glow:${palette(model.form.id, model.shiny).glow}">
            <p class="lm-mi-lead">${esc(G.L('limited.infoLead', G.L('limited.megaOf', name(model.form.key))))}</p>
            <div class="lm-mi-cells">${minute}${skill}</div>
            ${mega}
            <div class="lm-mi-actions" data-mega-entry></div>
          </div>`;
  }

  /* One form thumbnail: the in-game sprite of that form, its shiny sprite when that shiny is open. A static frame
     (steady, no lively) keeps the row cheap on phones. */
  function formButton(f, model, held, save) {
    const shiny = !!model.progress.shinyOwned[f.key];
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lm-form' + (!model.legacyTarget && f.key === model.form.key ? ' on' : '') + (model.progress.owned[f.key] ? ' owned' : '');
    b.dataset.form = f.key; b.dataset.shiny = shiny ? '1' : '0'; b.disabled = held;
    b.title = `${G.DEX_BY[f.dex].name}${model.progress.owned[f.key] ? ' · ' + G.L('limited.owned') : ''}`;
    b.appendChild(G.UI.spriteCanvas(f.key, 56, 56, { fitContent: true, targetHeight: 52, steady: true, shiny }));
    // The copy this panel was drawn for: a click after the save changed under it is refused, never spent on the other.
    b.onclick = () => { if (blocked(save)) return render(); if (G.Limited.select(save, f.key)) { G.DB.commit(true); } render(); };
    return b;
  }

  function render() {
    const panel = $('limited-panel');
    if (!panel || !open) return;
    const save = G.DB.save, model = sceneModel(save), state = G.LimitedWindow ? G.LimitedWindow.state() : { phase: 'offline', end: 0, now: 0 };
    const live = state.phase === 'live';
    const ended = clockLabel(state);
    const held = blocked(save);
    panel.innerHTML = `
      <div class="lm-strip"><span class="lm-gold">${esc(G.L('limited.title'))}</span><span class="lm-clock">${esc(ended)}</span>
        <span class="lm-guarantee">${esc(G.L('limited.guaranteeLine', G.LIMITED_MEGA.guarantee))}</span></div>
      <div class="lm-cols">
        <div class="lm-left">
          ${sceneHtml(model)}
          <p class="lm-scene-text" data-scene-text>${esc(G.L('limited.sceneText'))}</p>
          ${infoHtml(model)}
          <div class="lm-forms" data-forms></div>
          <div class="gacha-pulls">
            <button type="button" class="btn grow" data-pull="1" data-use="t1"><span>${esc(G.L('limited.pull1'))}</span> ${G.Icons.html('ticket', 18)} 1</button>
            <button type="button" class="btn gold grow" data-pull="10" data-use="t1"><span>${esc(G.L('limited.pull10'))}</span> ${G.Icons.html('ticket', 18)} 10</button>
            <button type="button" class="btn gold grow" data-pull="10" data-use="t10"><span>${esc(G.L('limited.pull10'))}</span> ${G.Icons.html('ticket10', 18)} 1</button>
            <button type="button" class="btn" data-pull="100" data-use="t1"><span>${esc(G.L('gacha.batch100'))}</span> ${G.Icons.html('ticket', 18)} 100</button>
            <button type="button" class="btn" data-pull="100" data-use="t10"><span>${esc(G.L('gacha.batch100'))}</span> ${G.Icons.html('ticket10', 18)} 10</button>
          </div>
          <p class="note" data-tickets></p>
        </div>
        <aside class="lm-right">
          <div class="lm-status" data-status></div>
          <div class="panel lm-info" data-info></div>
        </aside>
      </div>`;
    // The muted art is the backdrop of the scene; the colours come from the form palette in sceneHtml.
    if (!model.legacyTarget) {
    panel.querySelector('[data-art]').style.backgroundImage = `url("${model.form.banner}")`;
    panel.querySelector('[data-name]').textContent = `${G.L('limited.megaOf', name(model.form.key))}`;
    const normal = panel.querySelector('[data-normal]'), shiny = panel.querySelector('[data-shiny]');
    normal.replaceChildren(G.UI.spriteCanvas(model.form.key, 150, 170, { lively: true, scale: 2, dir: 1 }));
    shiny.replaceChildren(G.UI.spriteCanvas(model.form.key, 150, 170, { lively: true, scale: 2, dir: 1, shiny: true }));
    normal.classList.toggle('lm-owned', model.owned);
    shiny.classList.toggle('lm-owned', model.shiny);
    }
    const formsBox = panel.querySelector('[data-forms]');
    for (const f of forms()) formsBox.appendChild(formButton(f, model, held, save));
    const status = panel.querySelector('[data-status]');
    status.appendChild(bar(G.L('limited.barNormal', G.LIMITED_MEGA.guarantee), G.LIMITED_MEGA.guarantee, model.progress.normal.to));
    status.appendChild(bar(G.L('limited.barShiny', G.LIMITED_MEGA.shinyGuarantee), G.LIMITED_MEGA.shinyGuarantee, model.progress.shiny.to));
    status.appendChild(bar(G.L('limited.barStone', G.LIMITED_MEGA.universalStone), G.LIMITED_MEGA.universalStone, model.progress.stone.to));
    for (const pick of G.LIMITED_MEGA.picks) status.appendChild(bar(G.L('limited.barPick', pick.every, G.Gacha.RARITY_NAME[pick.rarity]), pick.every, model.progress.picks.find(p => p.rarity === pick.rarity).to));
    if (model.stones.length) status.appendChild(chooseRow((model.stones[0].stoneType ? G.L('megaMenu.balance', G.L('megaMenu.regional', G.Regions?.BY?.[model.stones[0].stoneType.slice(9)]?.name || model.stones[0].stoneType.slice(9)), 1) : G.L('limited.stoneReady')), held, save, model.stones[0].id, () => stoneList(model.stones[0], save)));
    // Owner 07.11 (P0 #7): a row whose choice was spent elsewhere, or whose pending list closed, does not keep a stale
    // list open. Every pending pick has its own row and its own Choose button, so nothing is spent by a neighbour.
    if (picker && !model.picks.some(p => p.id === picker.id) && !model.stones.some(s => s.id === picker.id)) picker = null;
    for (const pick of model.picks) status.appendChild(chooseRow(G.L('limited.pickReady', G.Gacha.RARITY_NAME[pick.rarity]), held, save, pick.id, () => pickList(pick, save)));
    // Owner 05.11 16:27 (R2), 17:06 (R3): the row is the ordinary banner's row — five buttons, the same classes, and the
    // same rules. Each hundred-draw is ten ten-draws, so it is priced in its own currency: a hundred single tickets or ten
    // ten-pull tickets, which is what the ordinary buttons hint at too. The click re-checks inside pullLimited, so a stale
    // panel cannot spend.
    for (const b of panel.querySelectorAll('[data-pull]')) {
      const n = +b.dataset.pull, use = b.dataset.use || 't1';
      const pay = n === 100 ? (use === 't10' ? save.tickets.t10 >= 10 : save.tickets.t1 >= 100) : !!G.Gacha.costOf(save, n, use);
      b.disabled = !pullEnabled(live, G.GachaUI && G.GachaUI.open_) || !pay;
      if (n === 100) b.title = G.L(use === 't10' ? 'gacha.batch100.needT10' : 'gacha.batch100.needT1');
      b.onclick = async () => { await G.GachaUI.pullLimited(n, use); render(); };
    }
    panel.querySelector('[data-tickets]').textContent = G.L('limited.tickets', save.tickets.t1, save.tickets.t10);
    // Entry to Mega Evolve, the tab that lives in the Other group (C, js/ui/mega-menu-ui.js). Preview 9 item 4: the
    // banner is a link to that one tab, not a second copy of it, so it calls the published G.MegaMenu.open() and falls
    // back to the collection screen while that tab is not in this build yet. It sits under the Mega block as the one gold
    // action of the left column, the place the owner's reference keeps for it.
    const entryBox = panel.querySelector('[data-mega-entry]');
    if (entryBox && (G.MegaMenu || G.MegaMenuUI)) {
      const entry = document.createElement('button');
      entry.type = 'button'; entry.className = 'btn small gold lm-collection'; entry.id = 'lm-mega-collection';
      entry.textContent = G.L('megaMenu.title'); entry.title = G.L('megaMenu.entryNote');
      entry.onclick = () => (G.MegaMenu && G.MegaMenu.open ? G.MegaMenu.open() : G.MegaMenuUI.open());
      entryBox.appendChild(entry);
    }
    if (G.GachaInfo) G.GachaInfo.mount(panel.querySelector('[data-info]'), save, 'limited');
    // 1.46 banner Mega: use the shared stone odds/spend panel beside the Limited guarantees. The panel is absent
    // with MEGA_LIMITED_DROPS off; Limited's existing form selector supplies its target (no second picker).
    if (G.MegaRegionUI) G.MegaRegionUI.render(panel.querySelector('[data-info]'), save, 'limited', held, () => {});
  }

  function bar(label, every, to) {
    const row = document.createElement('div');
    row.className = 'lm-bar';
    const percent = Math.round(barPercent(every, to) * 100);
    row.innerHTML = `<span class="lm-bar-label">${esc(label)}</span><span class="lm-track"><i style="width:${percent}%"></i></span><span class="lm-bar-left">${to}</span>`;
    return row;
  }

  /* One pending choice: its label, the Choose button and, while open, the species list directly under that row. The open
     id lives in `picker`, so a redraw rebuilds the list in place. Owner 07.11 (P0 #7): the list used to be appended to
     the end of the whole panel, which on a 1366x768 screen lands below the fold, so the button looked dead. */
  function chooseRow(label, held, save, id, build) {
    const row = document.createElement('div');
    row.className = 'lm-choose';
    const line = document.createElement('p');
    line.className = 'lm-choose-line';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn small gold'; b.textContent = G.L('limited.choose');
    b.disabled = !!held;
    b.setAttribute('aria-expanded', picker && picker.id === id ? 'true' : 'false');
    b.onclick = () => {
      if (blocked(save)) return render();
      picker = picker && picker.id === id ? null : { id };
      render();
    };
    line.append(document.createTextNode(label + ' '), b);
    row.appendChild(line);
    if (picker && picker.id === id) row.appendChild(build());
    return row;
  }

  /* save: the copy the row was drawn for. Each cell checks and spends that copy only (T2); a spent choice closes the list
     and is written once. */
  function pickList(pick, save) {
    const list = document.createElement('div');
    list.className = 'lm-picker';
    list.setAttribute('role', 'group');
    const pool = G.Limited.pool(pick.rarity);
    let full = 0;
    for (const mon of pool) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'lm-pick' + (save.owned[mon.dex] ? ' owned' : '');
      b.textContent = mon.name;
      // A full stack would be recycled into coins, so that species must not eat the choice; the model refuses it too.
      const open = G.Limited.pickGate(save, pick.id, mon.dex) === 'ok';
      b.disabled = !open;
      if (!open) full++;
      b.onclick = () => {
        if (blocked(save)) return render();
        if (G.Limited.choosePick(save, pick.id, mon.dex)) { picker = null; G.DB.commit(true); }
        render();
      };
      list.appendChild(b);
    }
    if (full) {
      const hint = document.createElement('p');
      hint.className = 'lm-hint';
      hint.textContent = G.L('limited.pickFull');
      list.appendChild(hint);
    }
    return list;
  }

  function stoneList(stone, save) {
    const list = document.createElement('div');
    list.className = 'lm-picker';
    list.setAttribute('role', 'group');
    for (const f of forms()) {
      if (save.limitedMega.owned[f.key] || (stone.stoneType && stone.stoneType !== 'regional:' + f.regionId)) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'lm-pick';
      b.textContent = G.DEX_BY[f.dex].name;
      b.onclick = () => {
        if (blocked(save)) return render();
        if (G.Limited.chooseStone(save, stone.id, f.key)) { picker = null; G.DB.commit(true); }
        render();
      };
      list.appendChild(b);
    }
    return list;
  }

  return { mount, open: openView, close, isOpen, render, remaining, barPercent, clockLabel, pullEnabled, sceneModel, odds,
    sceneHtml, formButton, palette, minuteLabel, megaInfo, megaEffect, infoHtml };
})();
