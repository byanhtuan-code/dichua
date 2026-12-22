/* 1.15 full-map legend: an "On the map now" list of the objects present this frame, nearest first, with their icon,
 * name and distance in meters (1 tile = 32 world px = 1 m). Tracked targets come first and are marked. A click or tap on a
 * row centers the full map on that object; the "My position" row centers it on the player again. The list is rebuilt
 * only when the full map renders (open, resize, pick), never per frame. hud-map.js owns the data and the drawing. */
G.MapLegend = (() => {
  const TILE = 32, MAX_ROWS = 40;
  const meters = (dx, dy) => Math.round(Math.hypot(dx, dy) / TILE);

  /* Interface text with the key itself as the fallback until the integrator adds the 1.15 keys to the dictionaries. */
  function t(key, ...args) {
    try { return G.L(key, ...args); } catch (e) { return key; }
  }

  /* Legend rows for targets ({ kind, x, y, ref, key }) around the player: tracked ones first, then by distance. */
  function rows(list, pl, isTracked, nameOf) {
    const out = list.map(o => ({ key: o.key, kind: o.kind, ref: o.ref, x: o.x, y: o.y,
      name: nameOf(o.kind), m: meters(o.x - pl.x, o.y - pl.y), tracked: isTracked(o) }));
    out.sort((a, b) => (b.tracked - a.tracked) || (a.m - b.m));
    return out.slice(0, MAX_ROWS);
  }

  /* Rebuild the list in ul. drawIcon(canvas, kind) paints a row icon; onCenter(row or null) centers the map. */
  function render(ul, list, { centered, tracked, max, drawIcon, onCenter }) {
    if (!ul) return;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    let html = `<li class="on map-now-head"><span><b>${esc(t('minimap.now'))}</b> · ${esc(t('minimap.tracking', tracked, max))}</span></li>`;
    html += `<li class="on" data-row="me" role="button" tabindex="0" style="cursor:pointer${centered ? '' : ';outline:1px solid rgba(64,214,255,.45)'}">` +
      `<canvas width="24" height="24" data-me="1"></canvas><span><b>${esc(t('minimap.me'))}</b></span></li>`;
    if (!list.length) html += `<li><span>${esc(t('minimap.empty'))}</span></li>`;
    list.forEach((r, i) => {
      const sel = centered === r.key ? ';outline:1px solid rgba(64,214,255,.45)' : '';
      html += `<li class="on" data-row="${i}" role="button" tabindex="0" style="cursor:pointer${sel}">` +
        `<canvas width="24" height="24" data-kind="${esc(r.kind)}"></canvas>` +
        `<span><b>${esc(r.name)}</b> ${esc(t('minimap.meters', r.m))}${r.tracked ? ' ◎' : ''}</span></li>`;
    });
    ul.innerHTML = html;
    ul.querySelectorAll('canvas[data-kind]').forEach(c => drawIcon(c, c.dataset.kind));
    ul.querySelectorAll('canvas[data-me]').forEach(c => drawIcon(c, 'me'));
    // One delegated handler per list element; the rows it reads are swapped on every render.
    ul._rows = list;
    if (!ul._legend) {
      ul._legend = true;
      const pick = e => {
        const li = e.target.closest && e.target.closest('li[data-row]');
        if (!li) return;
        onCenterRef.fn(li.dataset.row === 'me' ? null : ul._rows[+li.dataset.row] || null);
      };
      ul.addEventListener('click', pick);
      ul.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); } });
    }
    onCenterRef.fn = onCenter;
  }
  const onCenterRef = { fn: () => {} };

  return { rows, render, meters, t, TILE, MAX_ROWS };
})();
