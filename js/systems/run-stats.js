/* Per-run combat statistics for the pause and run summary screens. Damage is credited to the move that landed the hit; dash and held-item damage have their own rows. Damage over time from burn and poison is not credited. */
G.RunStats = (() => {
  const WINDOW = 45;                       // Seconds used for the recent damage-per-second column.
  let rows = new Map(), total = 0, streak = 0, best = 0, peaks = peakCounter(), healing = new Map();

  function reset() { rows = new Map(); total = 0; streak = 0; best = 0; peaks = peakCounter(); healing = new Map(); }
  // Match the existing integer-second damage buckets; a peak always covers ten seconds.
  function peakCounter() { return { buckets: new Float64Array(10), second: -1, sum: 0, peakDps10: 0, maxHit: 0 }; }
  function recordPeak(r, amount, second) {
    const gap = second - r.second;
    if (gap >= 10) { r.buckets.fill(0); r.sum = 0; }
    else for (let s = r.second + 1; s <= second; s++) {
      const i = s % 10;
      r.sum -= r.buckets[i]; r.buckets[i] = 0;
    }
    r.second = second;
    r.buckets[second % 10] += amount; r.sum += amount;
    r.peakDps10 = Math.max(r.peakDps10, r.sum / 10);
    r.maxHit = Math.max(r.maxHit, amount);
  }
  // Observe restored HP only; callers retain all healing arithmetic.
  function heal(id, amount) {
    if (!Number.isFinite(amount) || !(amount > 0)) return;
    id = typeof id === 'string' && id.startsWith('item:') && G.Items?.BY[id.slice(5)] ? id : 'other';
    healing.set(id, (healing.get(id) || 0) + amount);
  }
  // A mixed regeneration tick has no causal ordering at the HP cap. Keep it unassigned.
  function regen(pl, amount) {
    const item = G.Items?.BY.leftovers, value = (item?.stats?.regen || 0) * (pl.items?.leftovers || 0);
    const solo = value > 0 && !pl.regenFlat && !(pl.buffs?.regen?.n * pl.buffs?.regen?.amount) &&
      pl.S?.regen === value && pl.mods?.items?.regen === value &&
      Object.entries(pl.mods).every(([group, stats]) => group === 'items' || !stats.regen);
    heal(solo ? 'item:leftovers' : 'other', amount);
  }
  const now = () => (G.Game && G.Game.st ? G.Game.st.time : 0);

  function damage(id, amount) {
    if (!Number.isFinite(amount) || !(amount > 0)) return;
    id = id || 'other';
    let r = rows.get(id);
    if (!r) rows.set(id, r = { id, dmg: 0, peaks: peakCounter(), sum: new Float64Array(WINDOW), stamp: new Int32Array(WINDOW).fill(-1) });
    r.dmg += amount; total += amount;
    const s = Math.floor(now()), i = s % WINDOW;
    if (r.stamp[i] !== s) { r.stamp[i] = s; r.sum[i] = 0; }
    r.sum[i] += amount;
    recordPeak(r.peaks, amount, s);
    recordPeak(peaks, amount, s);
  }

  /* Knockouts without taking damage in between form a streak. */
  function kill() { streak++; if (streak > best) best = streak; }
  function hurt() { streak = 0; }

  function recentDps(r, t, window = WINDOW) {
    const s = Math.floor(t);
    let sum = 0;
    for (let i = 0; i < WINDOW; i++) if (r.stamp[i] > s - window && r.stamp[i] <= s) sum += r.sum[i];
    return sum / Math.max(1, Math.min(window, t));
  }

  /* Whole-percent shares that always add up to 100 (largest remainder). */
  function shares(list) {
    if (!total) return list.map(() => 0);
    const raw = list.map(r => r.dmg / total * 100), out = raw.map(Math.floor);
    let left = 100 - out.reduce((a, b) => a + b, 0);
    raw.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left-- > 0) out[i]++; });
    return out;
  }

  /* Whole-percent shares of the healing total that always add up to 100 (largest remainder). */
  function healShares(list, totalHeal) {
    if (!(totalHeal > 0)) return list.map(() => 0);
    const raw = list.map(r => r.amount / totalHeal * 100), out = raw.map(Math.floor);
    let left = 100 - out.reduce((a, b) => a + b, 0);
    raw.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left-- > 0) out[i]++; });
    return out;
  }

  function summary(pl) {
    const t = now(), list = [...rows.values()].sort((a, b) => b.dmg - a.dmg), pct = shares(list);
    const moves = list.map((r, i) => {
      const sig = r.id.startsWith('mega-signature-') ? G.MegaSignatures?.byId(r.id) : null;
      const m = pl && pl.moves.find(x => x.id === (sig ? sig.baseMoveId : r.id));
      const it = r.id.startsWith('item:') && G.Items.BY[r.id.slice(5)] ? r.id.slice(5) : null;
      const name = sig ? G.L(sig.nameKey) : m ? m.name : it ? G.Items.name(it) : r.id === 'dash' ? G.L('stats.dash') : G.L('stats.other');
      return { id: r.id, name, lvl: m ? m.lvl : null, icon: sig ? 'type:' + sig.damageTypes[0] : m ? 'move:' + m.id : null, parent: sig ? sig.baseMoveId : null, item: it,
               dmg: r.dmg, share: pct[i], dps: recentDps(r, t), dps10: recentDps(r, t, 10), averageDps: r.dmg / Math.max(1, t),
               peakDps10: r.peaks.peakDps10, maxHit: r.peaks.maxHit };
    });
    const heals = [...healing].map(([id, amount]) => ({ id, amount,
      name: id.startsWith('item:') ? G.Items.name(id.slice(5)) : G.L('w3.heal.other') })).sort((a, b) => b.amount - a.amount);
    const totalHealing = heals.reduce((sum, row) => sum + row.amount, 0), healPct = healShares(heals, totalHealing);
    // The report names every source and its share; item rows keep the item id for the icon.
    const healRows = heals.map((r, i) => ({ id: r.id, name: r.name, amount: r.amount, share: healPct[i],
      item: r.id.startsWith('item:') ? r.id.slice(5) : null }));
    return { time: t, kills: pl ? pl.kills : 0, total, coins: pl ? (pl.goldTotal || pl.coins) : 0, best, moves,
      averageDps: total / Math.max(1, t), peakDps10: peaks.peakDps10, maxHit: peaks.maxHit,
      healing: healRows, totalHealing };
  }

  const num = v => v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e4 ? (v / 1e3).toFixed(1) + 'k' : String(Math.round(v));

  /* Shared markup for the pause and run summary screens. */
  function html(s, portrait = '') {
    const compact = G.UI_V2_ENABLED === true;
    const head = [[G.L('stats.time'), G.U.mmss(s.time)], [G.L('stats.kills'), num(s.kills)], [G.L('stats.damage'), num(s.total)],
                  [G.L('stats.coins'), num(s.coins)], [G.L('stats.streak'), num(s.best)]]
      .map(([k, v]) => `<div class="rs-cell"><b>${v}</b><span>${k}</span></div>`).join('');
    const body = s.moves.length ? s.moves.map(m =>
      `<tr><td class="rs-move">${m.item ? G.ItemIcons.html(m.item, 20) : m.icon ? G.Icons.html(m.icon, 20) : ''}<span>${m.name}</span></td>` +
      `<td>${m.lvl ? G.L('stats.level', m.lvl) : ''}</td><td>${num(m.dmg)}</td><td class="rs-share"><i style="width:${m.share}%"></i><span>${m.share}%</span></td><td data-stat="dps10">${num(m.dps10)}</td><td data-stat="average-dps">${num(m.averageDps)}</td></tr>`).join('')
      : `<tr><td colspan="6" class="rs-empty">${G.L('stats.none')}</td></tr>`;
    const healRows = (s.healing || []).map(r => `<tr><td>${r.name}</td><td>${num(r.amount)}</td></tr>`).join('') ||
      `<tr><td colspan="2" class="rs-empty">${G.L('w3.heal.none')}</td></tr>`;
    const healTable = `<h3>${G.L('w3.heal.title')}</h3><table class="rs-table" data-stat="healing"><thead><tr><th>${G.L('w3.heal.title')}</th><th>HP</th></tr></thead><tbody>${healRows}</tbody><tfoot><tr><th>${G.L('w3.heal.total')}</th><td>${num(s.totalHealing || 0)}</td></tr></tfoot></table>`;
    return `<div class="run-stats">${portrait}<div class="rs-head">${head}</div>` +
      `<div class="w3-dps-scroll" tabindex="0"><table class="rs-table"><thead><tr><th>${G.L('stats.move')}</th><th>${G.L('stats.lvl')}</th><th>${G.L('stats.damage')}</th>` +
      `<th>${G.L('stats.share')}</th><th>${G.L(compact ? 'w3.dps.recentShort' : 'w3.dps.recent')}</th><th>${G.L(compact ? 'w3.dps.averageShort' : 'w3.dps.average')}</th></tr></thead><tbody>${body}</tbody></table></div>${healTable}</div>`;
  }

  return { captureSolo() { return {rows,total,streak,best,peaks,healing}; },
    restoreSolo(s) { ({rows,total,streak,best,peaks,healing}=s); },  duelCheckpoint(s) { if (s) ({ rows, total, streak, best, peaks, healing } = s); return { rows, total, streak, best, peaks, healing }; },  reset, damage, heal, regen, kill, hurt, summary, html, WINDOW };
})();
