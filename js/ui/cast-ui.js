/* Move switch presentation (rc-1.1b): the slot badge (A / OFF / 10), the grey icon of a switched-off slot,
 * the slot tap region and the pause-menu On / Off switches. */
G.CastUI = (() => {
  const F = (w, s) => `${w} ${s}px Pixelify,"Segoe UI",system-ui,sans-serif`;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* Draw slot i's key number and switch badge, grey the icon when the slot is off, and register the tap region. */
  function slot(ctx, x, y, S, g, i, pl, col) {
    const m = g[0];
    if (!m) return;
    const st = G.CastMode.state(m);
    const C = G.HUD ? G.HUD.palette : { deep: '#1B2A6B', wave: '#40D6FF', yellow: '#FFD640', ink: '#141028', white: '#FFFFFF' };
    const cut = (px, py, w, h, c, fill) => { ctx.beginPath(); ctx.moveTo(px + c, py); ctx.lineTo(px + w - c, py); ctx.lineTo(px + w, py + c); ctx.lineTo(px + w, py + h - c); ctx.lineTo(px + w - c, py + h); ctx.lineTo(px + c, py + h); ctx.lineTo(px, py + h - c); ctx.lineTo(px, py + c); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); };
    if (st !== 'auto') {
      // Switched off (or a dash waiting for 10:00): the icon turns grey and darker.
      ctx.save();
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = '#808080'; ctx.fillRect(x, y, S, S);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(20,16,40,.45)'; ctx.fillRect(x, y, S, S);
      ctx.restore();
    }
    ctx.font = F(800, 9);
    ctx.textAlign = 'left';
    ctx.fillStyle = col;
    ctx.fillText(String(i + 1), x + 4, y + 10);
    // Badge in the top-right corner: A when firing, OFF when switched off, 10 for a dash waiting for 10:00.
    if (m.kind !== 'orbit') {
      const label = G.L('cast.badge.' + st);
      const bw = Math.max(13, Math.ceil(ctx.measureText(label).width) + 6), bx = x + S - bw - 3, by = y + 3;
      cut(bx - 1, by - 1, bw + 2, 13, 2, C.ink);
      cut(bx, by, bw, 11, 2, st === 'auto' ? C.deep : st === 'off' ? '#5a6275' : C.wave);
      ctx.fillStyle = st === 'auto' ? C.wave : st === 'off' ? C.white : C.ink;
      ctx.textAlign = 'center';
      ctx.fillText(label, bx + bw / 2, by + 9);
    }
    G.Touch.addButton(x, y, S, S, () => { if (!G.CastMode.cardsDue(pl)) G.CastMode.toggleSlot(pl, i); }, 4);
  }

  /* Pause menu: an On / Off switch per slot. A committed Mega shows its signature name through the same
     G.MegaSignatures.view the damage table and run-end list use; the slot, its move id and the switch are unchanged. */
  function renderPause(el, pl) {
    if (!el) return;
    const slots = pl ? pl.slots.map((g, i) => ({ g, i })).filter(x => x.g.length && x.g[0].kind !== 'orbit') : [];
    if (!slots.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<h3 class="cast-title">${esc(G.L('cast.title'))}</h3><p class="note">${esc(G.L('cast.help'))}</p>` +
      slots.map(({ g, i }) => {
        const on = G.CastMode.state(g[0]) === 'auto';
        return `<div class="cast-row"><span class="cast-name">${i + 1} · ${esc(g.map(m => (G.MegaSignatures?.view(pl, m) || m).name).join(' + '))}</span><div class="chips">` +
          `<button class="chip ${on ? 'on' : ''}" data-cast-slot="${i}" data-cast-v="on">${esc(G.L('cast.on'))}</button>` +
          `<button class="chip ${on ? '' : 'on'}" data-cast-slot="${i}" data-cast-v="off">${esc(G.L('cast.off'))}</button></div></div>`;
      }).join('');
    el.onclick = e => {
      const b = e.target.closest('[data-cast-slot]');
      if (!b) return;
      const i = +b.dataset.castSlot, on = G.CastMode.state(pl.slots[i][0]) === 'auto';
      if ((b.dataset.castV === 'on') !== on) G.CastMode.toggleSlot(pl, i);
      const scrollTop = el.scrollTop;
      const restoreFocus = G.UI_V2_ENABLED === true && document.activeElement === b;
      renderPause(el, pl);
      if (G.UI_V2_ENABLED === true) el.scrollTop = scrollTop;
      if (restoreFocus) el.querySelector(`[data-cast-slot="${i}"][data-cast-v="${b.dataset.castV}"]`)?.focus({ preventScroll: true });
    };
  }

  return { slot, renderPause };
})();
