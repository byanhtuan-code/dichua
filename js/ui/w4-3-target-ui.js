/* Banner target controls. Selection uses the same persistence owner as ordinary pulls. */
G.GachaTargetUI = (() => {
  function render(anchor, save, gen, disabled, change) {
    let box = document.getElementById('gacha-target');
    if (!box) { box = document.createElement('div'); box.id = 'gacha-target'; anchor.after(box); }
    box.replaceChildren();
    const goal = G.Gacha.target(save, gen);
    const status = document.createElement('p'); status.className = 'note';
    status.textContent = goal ? G.L('gacha.target.progress', G.DEX_BY[goal.dex].name, G.Gacha.TARGET_PITY - goal.n)
      : G.L('gacha.target.none', G.Gacha.TARGET_PITY);
    const row = document.createElement('div'); row.className = 'gacha-target-row';
    const label = document.createElement('span'); label.className = 'note'; label.id = 'gacha-target-label'; label.textContent = G.L('gacha.target.label');
    // Kit choice group instead of a native select; values stay the option strings ('' removes the target, else the dex number as a string).
    const options = [{ value: '', text: G.L('gacha.target.remove'), id: 'gacha-target-choice-none' }];
    for (const mon of G.Gacha.targetPool(gen)) options.push({ value: String(mon.dex), text: mon.name + ' · ' + '★'.repeat(mon.rarity), id: 'gacha-target-choice-' + mon.dex });
    const select = G.UI.choice({ id: 'gacha-target-choice', label: G.L('gacha.target.label'), options, value: goal ? String(goal.dex) : '', disabled, scroll: 168 });
    const apply = document.createElement('button'); apply.type = 'button'; apply.className = 'btn'; apply.id = 'gacha-target-apply';
    apply.textContent = G.L('gacha.target.apply'); apply.disabled = disabled;
    apply.onclick = () => {
      const picked = select.get(), dex = picked === '' ? null : +picked;
      if ((goal ? goal.dex : null) === dex) return;
      if (goal && !window.confirm(G.L('gacha.target.confirm'))) return;
      change(dex);
    };
    row.append(label, select.root, apply); box.append(status, row);
  }
  return { render };
})();
