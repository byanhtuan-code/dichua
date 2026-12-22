/* Social menu group. One ordinary menu tile (data-go="social", in index.html) replaces the Friends, Trades, Chat and Clans
   tiles of the Other group. Those four stay in the page as the real entry points (their modules show, hide and wire them);
   css/social-menu.css only hides them from the grid. The tile opens a kit panel (G.OnlineUI.open) with one .cell per
   entry that is currently shown; a click closes the panel and clicks the real tile. Titles, subtitles and icons are read
   from the real tiles, so no entry text lives here. */
G.SocialMenu = (() => {
  // 1.45b (owner 18.11): Discord moved into Social; Clans is its own menu tile again.
  const ENTRIES = [['friends', ['friendlist', 'friends']], ['chat', ['chat']], ['discord', ['discord']], ['trade', ['trade']]];
  // fitDiscord() in js/ui/menu.js may set display:none on the Discord tile to save a grid row; inside Social it always counts.
  const ALWAYS = new Set(['discord']);
  let installed = false;
  const q = go => document.querySelector('#scr-menu [data-go="' + go + '"]');
  const shown = b => !!b && !b.hidden && b.style.display !== 'none';
  const pick = list => list.map(q).find(b => b && (ALWAYS.has(b.dataset.go) ? !b.hidden : shown(b))) || null;
  const text = (b, sel) => { const n = b.querySelector(sel); return n ? n.textContent.trim() : ''; };
  function entries() { return ENTRIES.map(([key, list]) => ({ key, src: pick(list) })).filter(e => e.src); }
  function sync() {
    const tile = q('social'); if (!tile) return;
    const any = entries().length > 0;
    tile.hidden = !any; tile.style.display = any ? '' : 'none';
  }
  function open() {
    const list = entries();
    G.OnlineUI.open(G.L('menu.social'), '<div id="social-body"></div>');
    const host = document.getElementById('social-body'); if (!host) return;
    if (!list.length) { const p = document.createElement('p'); p.className = 'sub'; p.textContent = G.L('menu.socialNone'); host.append(p); return; }
    const grid = document.createElement('div'); grid.className = 'grid social-grid';
    for (const { key, src } of list) {
      const cell = document.createElement('button'); cell.type = 'button'; cell.className = 'cell social-cell'; cell.dataset.social = key;
      if (src.dataset.locked === '1') cell.classList.add('locked');   // a tile that explains what is missing, still clickable
      const ico = document.createElement('span'); ico.className = 'social-ico';
      const art = src.querySelector('.mi-ico'); if (art) ico.innerHTML = art.innerHTML;   // the tile's own icon markup, no server text
      const title = document.createElement('b'); title.textContent = text(src, 'span:not(.mi-ico)');
      const sub = document.createElement('small'); sub.textContent = text(src, 'small');
      cell.append(ico, title, sub);
      cell.addEventListener('click', () => { G.OnlineUI.close(); src.click(); });
      grid.append(cell);
    }
    host.append(grid);
  }
  function init() {
    if (installed) return; installed = true;
    sync();
    G.Server?.listen?.(sync);
    const menu = document.getElementById('scr-menu');
    if (menu && typeof MutationObserver === 'function') {
      const watch = new MutationObserver(sync);
      for (const [, list] of ENTRIES) for (const go of list) { const b = q(go); if (b) watch.observe(b, { attributes: true, attributeFilter: ['style', 'hidden'] }); }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true }); else init();
  return { init, open, sync };
})();
