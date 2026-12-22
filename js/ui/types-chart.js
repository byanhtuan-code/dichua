/* 1.3.1 Types tab (Atlas) and the /types page: the attack-type chart and the weather effects. Every number is read from
 * G.Types.mult and G.Weather.KINDS, so the reference cannot drift from combat; tools/types-page.mjs builds the static
 * page from the same data(). No gameplay state is read or changed. */
G.TypesChart = (() => {
  const round = m => +m.toFixed(2);

  /* Chart rows (attack type) by columns (defending type), the range for two defending types, and the weather kinds. */
  function data() {
    const types = Object.keys(G.Types.CHART);
    const rows = types.map(atk => ({ type: atk, cells: types.map(def => round(G.Types.mult(atk, [def]))) }));
    let lo = 1, hi = 1;
    for (const atk of types) for (let i = 0; i < types.length; i++) for (let j = i + 1; j < types.length; j++) {
      const m = G.Types.mult(atk, [types[i], types[j]]);
      lo = Math.min(lo, m); hi = Math.max(hi, m);
    }
    const weather = Object.entries(G.Weather.KINDS).map(([kind, d]) => {
      const mult = Object.entries(d.mult).map(([type, m]) => ({ type, mult: round(m) }));
      return { kind, name: d.name, color: d.color,
        boost: mult.filter(x => x.mult > 1), weaken: mult.filter(x => x.mult < 1),
        safe: d.safe ? d.safe.slice() : null, slow: !!d.slow };
    });
    return { types, rows, dual: { min: round(lo), max: round(hi) }, weather };
  }

  /* The three marked values of the chart, strongest first; an unmarked cell is x1. */
  function marks(d = data()) {
    return [...new Set(d.rows.flatMap(r => r.cells))].filter(m => m !== 1).sort((a, b) => b - a);
  }
  const markClass = m => m > 1 ? 'strong' : m >= 0.5 ? 'weak' : 'minimal';

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const typeName = t => G.L('type.' + t);
  const chip = t => `<span class="type" style="background:${G.U.TYPE_COLOR[t]}">${esc(typeName(t))}</span>`;
  const list = (items, sep) => items.map(t => typeName(t)).join(sep);

  /* Atlas Types tab body. */
  function html() {
    const d = data(), legend = { strong: 'types.strong', weak: 'types.weak', minimal: 'types.minimal' };
    const head = `<tr><th scope="col" class="types-corner"><span>${esc(G.L('types.attack'))}</span><span>${esc(G.L('types.defense'))}</span></th>` +
      d.types.map(t => `<th scope="col" title="${esc(typeName(t))}" aria-label="${esc(typeName(t))}">${G.Icons.html('type:' + t, 16)}</th>`).join('') + '</tr>';
    const body = d.rows.map(r => `<tr><th scope="row">${chip(r.type)}</th>` + r.cells.map((m, i) =>
      m === 1 ? `<td aria-label="${esc(typeName(d.types[i]))} ×1"></td>` :
        `<td class="types-${markClass(m)}" aria-label="${esc(typeName(d.types[i]))} ×${m}">${m}</td>`).join('') + '</tr>').join('');
    const weather = d.weather.map(w => {
      const parts = [];
      if (w.boost.length) parts.push(`<span class="types-strong">${esc(G.L('types.weatherBoost'))}</span> ` + w.boost.map(x => chip(x.type) + ` ×${x.mult}`).join(' '));
      if (w.weaken.length) parts.push(`<span class="types-weak">${esc(G.L('types.weatherWeaken'))}</span> ` + w.weaken.map(x => chip(x.type) + ` ×${x.mult}`).join(' '));
      if (w.safe) parts.push(esc(G.L('types.weatherChip', list(w.safe, ', '))));
      if (w.slow) parts.push(esc(G.L('types.weatherSlow', list(w.safe || [], ', '))));
      return `<li><b style="color:${w.color}">${esc(w.name)}</b>${parts.map(p => `<p>${p}</p>`).join('')}</li>`;
    }).join('');
    return `<p class="types-intro">${esc(G.L('types.intro'))}</p>` +
      `<p class="types-legend">${marks(d).map(m => `<span class="types-${markClass(m)}">${esc(G.L(legend[markClass(m)], m))}</span>`).join('')}<span>${esc(G.L('types.neutral'))}</span></p>` +
      `<div class="types-scroll" tabindex="0" role="region" aria-label="${esc(G.L('atlas.types'))}"><table class="types-table"><thead>${head}</thead><tbody>${body}</tbody></table></div>` +
      `<p class="types-note">${esc(G.L('types.dual', d.dual.min, d.dual.max))} ${esc(G.L('types.both'))}</p>` +
      `<h2>${esc(G.L('types.weatherTitle'))}</h2><p class="types-note">${esc(G.L('types.weatherIntro'))}</p><ul class="types-weather">${weather}</ul>`;
  }

  return { data, marks, markClass, html };
})();
