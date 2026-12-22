/* Read-only final damage and healing reports. The pause screen keeps the compact healing table; the run summary shows
   both reports in the same card style, one source per card. */
G.DamageReport = (() => {
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const number = value => Number.isFinite(value) ? String(Math.round(value * 10) / 10) : '—';
  function card(name, row, total = false) {
    const cells = [['damage', row.dmg], ['average', row.averageDps], ['peak', row.peakDps10], ['hit', row.maxHit]];
    return `<article class="w4-6-source${total ? ' w4-6-total' : ''}"><h4>${esc(name)}</h4><dl>` +
      cells.map(([key, value]) => `<div><dt>${esc(G.L('w4.damage.' + key))}</dt><dd data-damage="${key}">${number(value)}</dd></div>`).join('') + '</dl></article>';
  }
  /* One healing source: restored HP and its share of the run total, with the item icon when an item earned it. */
  function healCard(row) {
    const icon = row.item && G.ItemIcons ? G.ItemIcons.html(row.item, 18) + ' ' : '';
    return `<article class="w4-6-source" data-heal-source="${esc(row.id)}"><h4>${icon}${esc(row.name)}</h4><dl>` +
      `<div><dt>${esc(G.L('w4.damage.healHp'))}</dt><dd data-heal="amount">${number(row.amount)}</dd></div>` +
      `<div><dt>${esc(G.L('stats.share'))}</dt><dd data-heal="share">${number(row.share)}%</dd></div></dl></article>`;
  }
  function html(s) {
    return `<section class="w4-6-report" aria-label="${esc(G.L('w4.damage.title'))}"><h3>${esc(G.L('w4.damage.title'))}</h3>` +
      card(G.L('w4.damage.total'), { dmg: s.total, averageDps: s.averageDps, peakDps10: s.peakDps10, maxHit: s.maxHit }, true) +
      `<div class="w4-6-sources">${s.moves.length ? s.moves.map(m => card(m.name, m)).join('') : `<p>${esc(G.L('w4.damage.none'))}</p>`}</div>` +
      `<p class="w4-6-note">${esc(G.L('w4.damage.note'))}</p></section>`;
  }
  /* Healing by source, in the same cards; an empty run still names the total as zero. */
  function healingHtml(s) {
    const list = s.healing || [];
    const total = `<article class="w4-6-source w4-6-total"><h4>${esc(G.L('w3.heal.total'))}</h4><dl>` +
      `<div><dt>${esc(G.L('w4.damage.healHp'))}</dt><dd data-heal="amount">${number(s.totalHealing || 0)}</dd></div>` +
      `<div><dt>${esc(G.L('stats.share'))}</dt><dd data-heal="share">100%</dd></div></dl></article>`;
    return `<section class="w4-6-report w4-6-heal" aria-label="${esc(G.L('w3.heal.title'))}"><h3>${esc(G.L('w3.heal.title'))}</h3>` +
      total + `<div class="w4-6-sources">${list.length ? list.map(healCard).join('') : `<p>${esc(G.L('w3.heal.none'))}</p>`}</div>` +
      `<p class="w4-6-note">${esc(G.L('w4.damage.healNote'))}</p></section>`;
  }
  function mount(container, summary) {
    const table = container.querySelector('.w3-dps-scroll');
    if (table) table.outerHTML = html(summary);
    // The summary replaces the compact healing table with the report-style block beside the damage report.
    // The block brings its own "Healing" heading, so the compact table's heading goes with the table.
    const heal = container.querySelector('table[data-stat="healing"]');
    if (!heal) return;
    const title = heal.previousElementSibling;
    if (title && title.tagName === 'H3') title.remove();
    heal.outerHTML = healingHtml(summary);
  }
  return { html, healingHtml, mount };
})();
