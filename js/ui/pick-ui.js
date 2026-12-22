/* Item choice screens: Pokeball (1 of 3 or 4), Meowth's shop, Ditto and Snorlax. Keys 1-4 pick a card,
 * R refreshes the shop, Esc leaves the shop. Every screen pauses the run through G.Game.openChoice. */
G.PickUI = (() => {
  const $ = id => document.getElementById(id);
  let keys = null;
  // Typing into a text field must never pick a card.
  const editable = target => !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || ''));

  function itemCard(id, pl, i, extra = '') {
    const it = G.Items.BY[id], have = pl ? pl.stacks(id) : 0;
    const col = G.Items.color(id);
    return `<div class="ico" style="background:${col}33">${G.ItemIcons.html(id, 32)}</div>
      <div class="txt"><div class="nm" style="color:${col}">${G.Items.name(id)}
        <span class="tag-chip" style="background:${col}">${G.ItemIcons.uiHtml('rarity-' + it.rarity, 12)}${G.L('item.rarity.' + it.rarity)}</span>
        <span class="stk">${G.L('eco.stacks', have, it.max)}</span></div>
        <div class="ds">${G.Items.desc(id)}</div>${extra}</div>
      <span class="key">${i + 1}</span>`;
  }

  function show(title, sub, cards, foot = []) {
    // UI v2 (T131): co-op and duel item choices can arrive under Upcoming; it goes without reopening the pause menu.
    if (G.UI_V2_ENABLED === true || G.UI_V2_CHOICE === true) G.MovesUI?.dropRun?.();
    cancelAuto();
    $('pick-title').textContent = title;
    $('pick-sub').innerHTML = sub || '';
    const box = $('pick-cards');
    box.innerHTML = '';
    cards.forEach(c => {
      const el = document.createElement('div');
      el.className = 'card' + (c.off ? ' off' : '');
      el.innerHTML = c.html;
      el.dataset.sfx = 'none';
      if (!c.off) {
        el.tabIndex = 0; el.setAttribute('role', 'button');
        el.onclick = c.onClick;
        el.onkeydown = e => { if (['Enter', 'NumpadEnter', 'Space'].includes(e.code)) { e.preventDefault(); c.onClick(); } };
      }
      if (c.itemId) G.CardTip?.attach(el, G.Items.name(c.itemId), [G.Items.desc(c.itemId), G.L('eco.stacks', c.have, G.Items.BY[c.itemId].max)]);
      box.appendChild(el);
    });
    const f = $('pick-foot');
    f.innerHTML = '';
    for (const b of foot) {
      const el = document.createElement('button');
      el.className = 'btn small' + (b.gold ? ' gold' : ' ghost');
      el.innerHTML = b.label;
      el.disabled = !!b.disabled;
      el.dataset.sfx = 'none';
      el.onclick = b.onClick;
      f.appendChild(el);
    }
    keys = { cards, foot };
    G.UI.show('scr-pick');
  }
  function close() { cancelAuto(); $('scr-pick').classList.remove('hypno-pick'); keys = null; G.UI.hide('scr-pick'); }

  addEventListener('keydown', e => {
    if (!keys || !G.UI.isOpen('scr-pick') || editable(e.target) || G.Game?.megaEvolutionPaused) return;
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (m) {
      const c = keys.cards[+m[1] - 1];
      if (c && !c.off) {
        e.preventDefault(); e.stopPropagation();
        if (!e.repeat) c.onClick();
      }
      return;
    }
    for (const b of keys.foot) if (b.key && e.code === b.key && !b.disabled) {
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat) b.onClick();
      return;
    }
  }, true);

  /* Pokeball: choose one of ids. */
  function items({ title, ids, pl, noAuto = false }, cb) {
    const cards = ids.map((id, i) => ({ itemId: id, have: pl ? pl.stacks(id) : 0, html: itemCard(id, pl, i), onClick: () => { cancelAuto(); G.Audio.sfx('confirm'); close(); cb(id); } }));
    const on = !!(G.PROTO && G.PROTO.autoPick) && !noAuto;
    // Flag off: the call is exactly the old one. Flag on (solo, not restored): an Auto toggle and, when set, a delayed choice.
    show(title, G.L('obj.pickSub'), cards, on ? [{ label: G.L('autopick.btn'), onClick: () => {
      const off = G.Settings.get('autoPickItem') === 'off';
      G.Settings.set('autoPickItem', off ? 'priority' : 'off');
      if (!off) cancelAuto();
      G.Audio.sfx('select');
      $('pick-foot').lastElementChild?.classList.toggle('gold', off);
    } }] : []);
    if (!on) return;
    const foot = $('pick-foot').lastElementChild;
    if (foot) foot.classList.toggle('gold', G.Settings.get('autoPickItem') !== 'off');
    const mode = G.Settings.get('autoPickItem');
    if (mode === 'off') return;
    const at = G.AutoPick.chooseItem(ids, pl, { mode, items: G.Settings.get('autoPickItems') });
    if (at < 0) return;
    const mine = keys;
    autoWire();
    autoTimer = setTimeout(() => {
      autoTimer = null;
      // Only the very screen it was scheduled for; a closed or replaced choice is never picked.
      if (keys !== mine || !G.UI.isOpen('scr-pick') || G.UI.isOpen('scr-pause') || G.Game?.megaEvolutionPaused) return;
      cards[at].onClick();
    }, 700);
  }
  // Delayed auto choice for the ball screen (G.PROTO.autoPick): any key or press on the screen cancels it.
  let autoTimer = null, autoWired = false;
  function cancelAuto() { if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } }
  function autoWire() {
    if (autoWired) return;
    autoWired = true;
    addEventListener('keydown', cancelAuto, true);
    $('scr-pick').addEventListener('pointerdown', cancelAuto, true);
  }

  /* Meowth: offers [{ id, price, sold }], refresh price; handlers buy(i), refresh(), leave(). */
  function shop({ pl, offers, refresh }, h) {
    const gold = `<b class="gold-txt">${G.L('eco.goldN', pl.coins)}</b>`;
    show(G.L('obj.meowth'), G.L('obj.meowthSub') + ' · ' + gold,
      offers.map((o, i) => ({
        itemId: o.id, have: pl.stacks(o.id),
        off: o.sold || pl.coins < o.price || pl.stacks(o.id) >= G.Items.BY[o.id].max,
        html: itemCard(o.id, pl, i, `<div class="price ${pl.coins >= o.price ? 'ok' : 'no'}">${o.sold ? G.L('obj.sold') : G.L('eco.goldN', o.price)}</div>`),
        onClick: () => h.buy(i)
      })),
      [{ label: G.L('obj.refresh', refresh) + ' · <kbd>R</kbd>', key: 'KeyR', disabled: pl.coins < refresh, onClick: h.refresh },
       { label: G.L('obj.leave') + ' · <kbd>Esc</kbd>', key: 'Escape', gold: true, onClick: () => { close(); h.leave(); } }]);
  }

  /* Ditto: copy one owned item (not at its max). */
  function ditto({ pl }, cb) {
    const ids = Object.keys(pl.items).filter(id => pl.stacks(id) < G.Items.BY[id].max);
    if (!ids.length) { show(G.L('obj.ditto'), G.L('obj.dittoNone'), [], [{ label: G.L('obj.leave'), key: 'Escape', gold: true, onClick: () => { close(); cb(null); } }]); return; }
    show(G.L('obj.ditto'), G.L('obj.dittoSub'), ids.map((id, i) => ({ itemId: id, have: pl ? pl.stacks(id) : 0, html: itemCard(id, pl, i), onClick: () => { G.Audio.sfx('confirm'); close(); cb(id); } })));
  }

  /* Snorlax: a run buff or a bag of gold. */
  function snorlax({ buff, gold }, cb) {
    const cards = [
      { html: `<div class="ico" style="background:#5fb0ff33">${G.Icons.html(buff.icon, 32)}</div><div class="txt"><div class="nm">${G.L('obj.buffTitle')}</div><div class="ds">${buff.text}</div></div><span class="key">1</span>`,
        onClick: () => { G.Audio.sfx('confirm'); close(); cb('buff'); } },
      { html: `<div class="ico" style="background:#ffcb3d33">${(G.ITEM_ART && G.ITEM_ART.objects.includes('gold-chest')) ? '<img class="pix" src="assets/objects/gold-chest.png" width="32" height="32" alt="">' : G.Icons.html('coin', 32)}</div><div class="txt"><div class="nm">${G.L('obj.goldTitle')}</div><div class="ds">${G.L('eco.goldN', gold)}</div></div><span class="key">2</span>`,
        onClick: () => { G.Audio.sfx('confirm'); close(); cb('gold'); } }
    ];
    show(G.L('obj.snorlax'), G.L('obj.snorlaxSub'), cards);
  }

  /* A selection only opens confirmation; state changes after explicit consent. */
  function hypno({ pl, price, remaining }, cb) {
    $('scr-pick').classList.add('hypno-pick');
    let settled = false;
    const finish = id => { if (settled) return; settled = true; close(); cb(id); };
    const leave = { label: G.L('obj.leave'), key: 'Escape', onClick: () => finish(null) };
    const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const list = () => {
      show(G.L('hypno.title'), G.L('hypno.choose', price) + ' ' + G.L('hypno.remaining', remaining), pl.moves.map((m, i) => ({
        html: '<div class="txt"><div class="nm">' + esc(m.name) + '</div><div class="ds">' + esc(G.L('hypno.moveLevel', m.lvl)) + '</div></div><span class="key">' + (i + 1) + '</span>',
        onClick: () => show(G.L('hypno.title'), esc(G.L('hypno.confirm', m.name, price) + ' ' + G.L('hypno.remaining', remaining)), [], [
          { label: G.L('hypno.forget'), onClick: () => finish(m.id) },
          { label: G.L('hypno.back'), key: 'Escape', onClick: list }
        ])
      })), [leave]);
      for (const card of $('pick-cards').children) {
        card.tabIndex = 0; card.setAttribute('role', 'button');
        card.onkeydown = e => { if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); card.onclick(); } };
      }
    };
    list();
  }

  return { items, shop, ditto, snorlax, hypno, show, close, get open() { return !!keys; } };
})();
