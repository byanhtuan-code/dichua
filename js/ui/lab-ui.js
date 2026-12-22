/* The Lab (1.1): account upgrades bought with stardust and the item list (unlock conditions, unlock for
 * stardust, Archive). Replaces the 1.0 per-species upgrade screen. First visit shows a 3-step tour. */
G.LabUI = (() => {
  const $ = id => document.getElementById(id);
  let tab = 'up', tourStep = -1, banOpen = false;

  // Effect of an upgrade at a level, as text; null = no next level.
  const EFFECT = {
    hp: l => G.L('lab.unit.hp', l * 8), atk: l => `+${l * 4}%`, spd: l => `+${l * 3}%`, cd: l => `-${l * 3}%`, def: l => `-${l * 2}%`,
    regen: l => G.L('lab.unit.regen', (l * 0.2).toFixed(1)), magnet: l => `+${l * 12}%`, xp: l => `+${l * 5}%`, coins: l => `+${l * 8}%`,
    moves: l => `${1 + l}`, crit: l => `${l * 3}%`, reroll: l => `+${l}`, ban: l => `${l}`, luck: l => `+${l * 5}`,
    skip: l => `${l}`, choice4: l => `${3 + l}`, revive: l => `${l}`, archive: l => `${l}`
  };

  function open() {
    G.UI.show('scr-upgrades', true);
    render();
    const s = G.DB.save;
    if (s && !(s.settings && s.settings.labTour)) { tourStep = 0; tour(); }
  }

  function dust(n) { return `<span class="dust-ic"></span> ${n.toLocaleString('en')}`; }

  function render() {
    const s = G.DB.save;
    if (!s) return;
    $('lab-dust').innerHTML = dust(s.coins);
    document.querySelectorAll('#lab-tabs [data-tab]').forEach(b => {
      b.classList.toggle('on', b.dataset.tab === tab);
      b.onclick = () => { tab = b.dataset.tab; G.Audio.sfx('select'); render(); };
    });
    if (tab === 'up') renderUpgrades(s); else renderItems(s);
  }

  function renderUpgrades(s) {
    const lab = G.Eco.lab(s), box = $('lab-body');
    box.className = 'lab-list';
    box.innerHTML = '';
    for (const u of G.Upgrades.LIST) {
      const lvl = Math.min(u.max, lab[u.id] || 0), maxed = lvl >= u.max, price = maxed ? 0 : G.Upgrades.cost(u.id, lvl);
      const el = document.createElement('div');
      // Repertoire (the second starting move) gets a light gold frame; its price and texts work as in every row.
      el.className = 'panel lab-row' + (u.id === 'moves' ? ' lab-key' : '');
      el.innerHTML = `<div class="ic">${G.Icons.html(u.icon, 32)}</div>
        <div class="grow"><b>${u.name}</b> <span class="lv">${G.L('lab.level', lvl, u.max)}</span>
          <div class="sub">${u.unit}</div>
          <div class="eff">${G.L('lab.now')} <b>${EFFECT[u.id](lvl)}</b>${maxed ? '' : ` → <b class="to">${EFFECT[u.id](lvl + 1)}</b>`}</div></div>
        <button class="btn small ${maxed ? '' : 'gold'}" data-buy data-sfx="none" ${maxed || s.coins < price ? 'disabled' : ''}>${maxed ? G.L('lab.max') : dust(price)}</button>`;
      el.querySelector('[data-buy]').onclick = () => buy(u.id);
      box.appendChild(el);
      if (u.id === 'ban' && lvl > 0) {
        const b = document.createElement('button');
        b.className = 'btn small ghost lab-sub';
        b.textContent = G.L('lab.banMoves', (s.pban && s.pban[s.partner] || []).length, lvl);
        b.onclick = () => { banOpen = !banOpen; render(); };
        box.appendChild(b);
        if (banOpen) box.appendChild(banPicker(s, lvl));
      }
    }
  }

  function buy(id) {
    const s = G.DB.save, lab = G.Eco.lab(s), u = G.Upgrades.BY[id], now = lab[id] || 0;
    if (now >= u.max) return;
    const price = G.Upgrades.cost(id, now);
    if (s.coins < price) return;
    const had = Object.prototype.hasOwnProperty.call(lab, id), before = lab[id];
    s.coins -= price;
    lab[id] = now + 1;
    // Like the starting-move picker: a stored account whose save could not be written gets its dust and level back,
    // so the purchase is never shown as made while storage refused it. A guest save is kept in memory only.
    if (!G.DB.commit(true) && !G.DB.guest) {
      s.coins += price;
      if (had) lab[id] = before; else delete lab[id];
      G.UI.toast(G.L('first.storage'));
      render();
      return;
    }
    G.Audio.sfx('buy');
    G.UI.refreshCoins();
    G.UI.toast(G.L('lab.bought', u.name, now + 1));
    render();
  }

  // Pre-run move bans for the current partner (save.pban[dex], 1.0 feature kept).
  function banPicker(s, max) {
    const dex = s.partner, mon = G.DEX_BY[dex], start = G.startMoveOf(dex);
    s.pban = s.pban || {};
    const list = s.pban[dex] || (s.pban[dex] = []);
    const ids = G.Moves.poolFor(mon).filter(id => id !== start);
    // The stored second starting move that the run would use cannot be banned here; the player changes it first.
    // Removing a ban is always allowed.
    const second = G.start2Allowed && G.start2Allowed(s) ? G.startMove2Of(dex, s, start, G.start2Bans(s, dex)) : null;
    const locked = id => id === second && !list.includes(id);
    const el = document.createElement('div');
    el.className = 'panel chips lab-bans';
    el.innerHTML = ids.map(id => `<button class="chip ${list.includes(id) ? 'on ban' : ''}${locked(id) ? ' w3-9-starter-locked' : ''}" data-id="${id}"${locked(id) ? ' disabled aria-disabled="true"' : ''}>${G.Icons.html('move:' + id, 16)} ${G.Moves.BY_ID[id].name}${locked(id) ? ' · ' + G.L('start2.title') : ''}</button>`).join('');
    if (ids.some(locked)) {
      const hint = document.createElement('small');hint.className = 'w3-9-starter-hint';
      hint.textContent = G.L('w3.polish.starterHint');el.appendChild(hint);
    }
    el.querySelectorAll('[data-id]').forEach(b => {
      b.onclick = () => {
        const i = list.indexOf(b.dataset.id);
        if (i < 0 && locked(b.dataset.id)) return;
        if (i >= 0) list.splice(i, 1); else if (list.length < max) list.push(b.dataset.id);
        G.DB.commit(); render();
      };
    });
    return el;
  }

  function renderItems(s) {
    const box = $('lab-body');
    box.className = 'lab-items';
    const slots = G.Eco.archiveSlots(s), arch = s.archive || [];
    let html = `<p class="sub lab-note">${G.L('lab.itemsHelp')}${slots ? ' ' + G.L('lab.archiveHelp', arch.length, slots) : ''}</p><div class="lab-grid">`;
    for (const r of G.Items.RARITIES.slice().reverse()) for (const it of G.Items.LIST.filter(x => x.rarity === r)) {
      const u = G.Eco.unlockInfo(s, it.id), inArch = arch.includes(it.id);
      let state;
      if (!u || u.unlocked) state = `<span class="st ok">${G.L('lab.open')}</span>` + (slots ? `<button class="btn tiny ${inArch ? 'gold' : 'ghost'}" data-arch="${it.id}">${G.L(inArch ? 'lab.archived' : 'lab.archive')}</button>` : '');
      else if (u.met) state = `<button class="btn tiny gold" data-unlock="${it.id}" ${s.coins < u.dust ? 'disabled' : ''}>${G.L('lab.unlockFor')} ${dust(u.dust)}</button>`;
      else state = `<span class="st lock">${G.L('lab.cond.' + u.stat, u.need)} · ${u.have}/${u.need}</span>`;
      html += `<div class="panel lab-item ${u && !u.unlocked ? 'locked' : ''} ${inArch ? 'arch' : ''}" style="--rc:${G.Items.color(it.id)}">
        ${G.ItemIcons.html(it.id, 32)}<div class="grow"><b style="color:${G.Items.color(it.id)}">${G.Items.name(it.id)}</b>
        <span class="mx">×${it.max}</span><div class="ds">${G.Items.desc(it.id)}</div>${state}</div></div>`;
    }
    box.innerHTML = html + '</div>';
    box.querySelectorAll('[data-unlock]').forEach(b => b.onclick = () => {
      const s = G.DB.save, id = b.dataset.unlock, coins = s.coins, map = s.itemsUnlocked;
      const had = !!map && Object.prototype.hasOwnProperty.call(map, id), before = had ? map[id] : undefined;
      if (G.Eco.unlock(s, id)) {
        // Same rule as buy(): a stored account whose save could not be written gets its dust back and the item stays locked.
        if (!G.DB.commit(true) && !G.DB.guest) {
          s.coins = coins;
          if (!map) delete s.itemsUnlocked; else if (had) map[id] = before; else delete map[id];
          G.UI.toast(G.L('first.storage'));
        } else { G.Audio.sfx('buy'); G.UI.refreshCoins(); G.UI.toast(G.L('lab.unlocked', G.Items.name(id))); }
      }
      render();
    });
    box.querySelectorAll('[data-arch]').forEach(b => b.onclick = () => {
      if (!G.Eco.toggleArchive(G.DB.save, b.dataset.arch)) G.UI.toast(G.L('lab.archiveFull'));
      G.DB.commit(); render();
    });
  }

  // First-visit tour: stardust, upgrades, items.
  function tour() {
    const el = $('lab-tour');
    if (tourStep < 0 || tourStep > 2) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.innerHTML = `<div class="panel"><b>${G.L('lab.tour' + tourStep + 't')}</b><p>${G.L('lab.tour' + tourStep)}</p>
      <div class="row between"><span class="sub">${tourStep + 1} / 3</span><button class="btn small gold" id="lab-tour-next">${G.L(tourStep < 2 ? 'lab.next' : 'lab.done')}</button></div></div>`;
    $('lab-tour-next').onclick = () => {
      tourStep++;
      if (tourStep === 2) { tab = 'items'; render(); }
      if (tourStep > 2) {
        const s = G.DB.save;
        s.settings = s.settings || {};
        s.settings.labTour = 1;
        G.DB.commit();
        tab = 'up'; render();
      }
      tour();
    };
  }

  return { open, render };
})();
