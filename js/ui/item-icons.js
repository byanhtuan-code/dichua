/* Item and map-object icons. Artist PNGs listed in G.ITEM_ART (generated from assets/items and
 * assets/objects by tools/item-art.cjs at build) are used as soon as they exist; until then items draw
 * in code: type boosters as a type-colored disc with the type emblem, the old 1.0 items with their pixel
 * icon, everything else as a rarity-colored disc with the first letter. */
G.ItemIcons = (() => {
  const cache = new Map(), imgs = new Map();
  const art = kind => (G.ITEM_ART && G.ITEM_ART[kind]) || [];
  const PIX = new Set(['leftovers', 'choiceband', 'quickclaw', 'focussash', 'shellbell', 'amuletcoin', 'luckyegg', 'lifeorb', 'choicescarf', 'rockyhelmet', 'assaultvest']);

  function png(kind, id, file = id) {
    if (!art(kind).includes(id)) return null;
    let im = imgs.get(kind + file);
    if (!im) { im = new Image(); im.src = `assets/${kind}/${file}.png`; imgs.set(kind + file, im); }
    return im.complete && im.naturalWidth ? im : null;
  }

  function drawn(id) {
    let cv = cache.get(id);
    if (cv) return cv;
    cv = document.createElement('canvas'); cv.width = cv.height = 32;
    const c = cv.getContext('2d'), it = G.Items.BY[id];
    const col = it && it.type ? G.U.TYPE_COLOR[it.type] : G.Items.color(id);
    c.fillStyle = '#10182a'; c.beginPath(); c.arc(16, 16, 15, 0, 6.2832); c.fill();
    c.fillStyle = col; c.beginPath(); c.arc(16, 16, 13, 0, 6.2832); c.fill();
    if (it && it.type) G.Icons.draw(c, 'type:' + it.type, 6, 6, 20);
    else if (PIX.has(id)) G.Icons.draw(c, id, 6, 6, 20);
    else {
      c.fillStyle = '#10182a'; c.font = '700 16px Pixelify, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(G.Items.name(id).replace(/[^A-Za-z]/g, '').charAt(0).toUpperCase(), 16, 17);
    }
    cache.set(id, cv);
    return cv;
  }

  function draw(ctx, id, x, y, size) {
    const src = png('items', id) || drawn(id);
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, Math.round(x), Math.round(y), size, size);
    ctx.imageSmoothingEnabled = prev;
  }
  function html(id, size = 32) {
    const src = art('items').includes(id) ? `assets/items/${id}.png` : drawn(id).toDataURL();
    return `<img class="pix item-ic" src="${src}" width="${size}" height="${size}" alt="" draggable="false">`;
  }
  /* Map object artwork if present: the 64 px @2x file, drawn at 32 world px, stays sharp when zoomed. */
  function object(id) { return png('objects', id, id + '@2x'); }
  /* Interface icons from assets/ui (gold, stardust, rarity-*, skip, reroll, banish); '' when missing. */
  function uiHtml(id, size = 16, cls = '') {
    return art('ui').includes(id) ? `<img class="pix ui-ic ${cls}" src="assets/ui/${id}.png" width="${size}" height="${size}" alt="" draggable="false">` : '';
  }
  function ui(id) { return png('ui', id); }
  /* rc-1.1b sheet 10: top bar icon (assets/ui/top-<id>@2x.png) with the code icon as the fallback. */
  function topHtml(id, size, fallback) {
    if (!art('ui').includes('top-' + id)) return fallback;
    return `<img class="pix top-ic" src="assets/ui/top-${id}@2x.png" width="${size}" height="${size}" alt="" draggable="false" data-fallback="${encodeURIComponent(fallback)}" onerror="this.outerHTML=decodeURIComponent(this.dataset.fallback)">`;
  }

  return { draw, html, object, ui, uiHtml, topHtml };
})();
