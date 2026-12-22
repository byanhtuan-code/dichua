/* Second starting move picker (Lab Repertoire). The first starting move stays the species default in this release,
   so only the second choice is offered: Random or a legal move from G.start2Choices. Shown on the Upgrades screen. */
G.StartMoveUI = (() => {
  /* Picker for dex, or null when the Lab grants one starting move or the catalogs lack the keys. */
  function second(dex, changed = () => {}) {
    const save = G.DB.save;
    if (!G.start2Allowed(save) || !G.DEX_BY[dex]) return null;
    let text;
    try { text = { title: G.L('start2.title'), random: G.L('start2.random'), hint: G.L('start2.hint') }; } catch (e) { return null; }
    const root = document.createElement('label'); root.className = 'start2-picker';
    const title = document.createElement('span'); title.textContent = text.title; root.appendChild(title);
    const select = document.createElement('select'); select.className = 'field'; select.dataset.startMove2 = dex;
    const add = (value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; select.appendChild(o); };
    add('', text.random);
    const bans = G.start2Bans(save, dex), first = G.startMoveOf(dex);
    for (const id of G.start2Choices(dex, first, bans)) add(id, G.Moves.BY_ID[id].name);
    const current = () => G.startMove2Of(dex, save, first, bans) || '';
    select.value = current();
    root.appendChild(select);
    const note = document.createElement('small'); note.textContent = text.hint; root.appendChild(note);
    select.onchange = () => {
      const before = JSON.parse(JSON.stringify(save.pstart2 || {}));
      if (!G.setStartMove2(save, dex, select.value)) { select.value = current(); return; }
      // A guest save is kept in memory only, so a failed commit is reverted only for a stored account.
      if (!G.DB.commit() && !G.DB.guest) { save.pstart2 = before; select.value = current(); G.UI.toast(G.L('first.storage')); return; }
      G.Audio.sfx('select'); changed();
    };
    return root;
  }
  return { second };
})();
