/* Pokédex Mega detail is a read-only projection, never a partner selection or an unlock operation. */
G.MegaDexUI = (() => {
  function render(host, row) {
    const form = G.PLAYER_MEGAS?.find(form => form.key === row?.formKey && form.dex === row.dex);
    const mon = form && G.DEX_BY[form.dex];
    const registry = G.MegaSignatures;
    if (!mon || typeof registry?.lookup !== 'function' || typeof registry?.types !== 'function') return false;
    const signature = registry.lookup(form.key);
    const known = row.known === true, owned = known && row.owned === true;
    host.innerHTML = '';
    host.dataset.mega = form.key;
    const add = (tag, text, cls) => {
      const node = document.createElement(tag); node.textContent = text;
      if (cls) node.className = cls;
      host.appendChild(node); return node;
    };
    add('h3', known ? G.L('mega.' + form.kind, mon.name) : '???');
    if (known) add('p', G.L('dex.megaSpecies', mon.name), 'sub');
    const scene = G.MEGA_SCENE?.[form.dex], shiny = owned && row.shiny === true;
    if (owned && scene?.art) {
      const art = document.createElement('img'); art.src = shiny && scene.shinyArt ? scene.shinyArt : scene.art;
      art.alt = G.L('mega.' + form.kind, mon.name); art.className = 'pix';
      art.style.maxWidth = '100%'; art.style.maxHeight = '160px'; art.style.objectFit = 'contain';
      host.appendChild(art);
    }
    host.appendChild(G.UI.spriteCanvas(form.key, 160, 120, { scale: 3, silhouette: !owned, shadow: owned, shiny }));
    if (!known) return true;
    const typeHost = add('div', '', 'types');
    for (const type of G.MegaSignatures.types(form)) {
      const chip = document.createElement('span'); chip.className = 'type';
      chip.style.background = G.U.TYPE_COLOR[type]; chip.textContent = G.U.TYPE_NAME[type] || G.L('type.' + type);
      typeHost.appendChild(chip);
    }
    if (signature) {
      add('h4', G.L('dex.megaSignature', G.L(signature.nameKey)));
      add('p', G.L(signature.descriptionKey), 'sub');
    }
    return true;
  }
  return Object.freeze({ render });
})();
