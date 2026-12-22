/* Read-only Mega help. The local teaching marker never enters the game save or the server. */
G.MegaDiscoverUI = (() => {
  const seen = new Set();
  const text = (key, ...args) => G.L('megaDiscover.' + key, ...args);
  function timeLabel() {
    const at = G.Mega?.soloAt;
    return Number.isFinite(at) ? Math.floor(at / 60) + ':' + String(Math.floor(at % 60)).padStart(2, '0') : null;
  }
  // Display only (C13 P2-1): a hidden form has no PC / evolution-info card, locked or unlocked.
  const hiddenForm = key => key === '382/f/0001' || G.MegaForms?.isHidden?.(key) === true; // fail-closed: the local key hides it even if the shared list is absent
  function card(dex) {
    const form = G.PLAYER_MEGAS?.find(row => row.dex === dex);
    if (!form || hiddenForm(form.key) || !timeLabel()) return null;
    const unlocked = !!G.Mega?.soloProofView?.()?.owned.includes(dex);
    return { form, unlocked, message: unlocked ? text('unlocked', G.L('mega.' + form.kind, G.DEX_BY[dex].name), timeLabel()) : text('locked') };
  }
  function mountPC(host, dex, save = G.DB?.save) {
    host?.querySelector('[data-mega-discover]')?.remove();
    if (!host || save !== G.DB?.save || !save?.owned?.[dex]) return;
    const view = card(dex);
    if (!view) return;
    const doc = host.ownerDocument || document;
    const section = doc.createElement('section');
    section.setAttribute('data-mega-discover', '');
    section.className = 'mega-discover' + (view.unlocked ? ' is-unlocked' : '');
    const note = doc.createElement('p'); note.textContent = view.message; section.appendChild(note);
    if (view.unlocked && G.MegaMenu?.open) {
      const button = doc.createElement('button'); button.type = 'button'; button.className = 'btn'; button.textContent = text(G.MegaForms?.list?.().some(row => row.formKey === view.form.key && row.owned === true && row.shiny === true) ? 'shinyOpen' : 'open');
      button.onclick = () => G.MegaMenu.open({ formKey: view.form.key, returnFocus: button, from: 'pc' });
      section.appendChild(button);
    }
    host.appendChild(section);
  }
  // HUD rectangles are in canvas CSS pixels. Reserve the entire upper HUD and lower controls.
  function hintRect(width, height, noteHeight, layout, radar, reserved = []) {
    const top = Math.ceil(Math.max(layout?.top?.y || 0, layout?.boss?.bottom || 0,
      radar ? radar.y + radar.size + 16 : 0, height * 0.3 + 24) + 12);
    const bottom = height - 140;
    if (top + noteHeight > bottom) return null;
    let lanes = [[12, width - 12]];
    for (const box of reserved) {
      if (!box || top >= box.y + box.height || top + noteHeight <= box.y) continue;
      lanes = lanes.flatMap(([left, right]) => box.x >= right || box.x + box.width <= left ? [[left, right]] :
        [[left, Math.min(right, box.x - 8)], [Math.max(left, box.x + box.width + 8), right]]).filter(([left, right]) => right - left >= 180);
    }
    const lane = lanes.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    if (!lane) return null;
    const noteWidth = Math.min(480, lane[1] - lane[0]);
    return { x: lane[0] + (lane[1] - lane[0] - noteWidth) / 2, y: top, width: noteWidth };
  }
  function showRunHint(message) {
    const note = document.createElement('div');
    note.className = 'mega-discover-hint'; note.textContent = message;
    note.setAttribute('role', 'status');
    document.body.appendChild(note);
    const until = performance.now() + 8000;
    const place = () => {
      if (G.Game?.state !== 'playing' || performance.now() >= until) { note.remove(); return false; }
      const canvas = document.getElementById('game'), box = canvas?.getBoundingClientRect();
      if (!box?.width || !box.height) { note.remove(); return false; }
      const origin = G.TG?.hudOrigin?.() || { x: 0, y: 0 };
      const width = box.width - origin.x, height = box.height - origin.y;
      note.style.width = Math.max(0, Math.min(480, width - 24)) + 'px';
      let rect;
      for (let pass = 0; pass < 3; pass++) {
        rect = hintRect(width, height, note.getBoundingClientRect().height, G.HUD?.layout?.(), G.HudMap?.rect, [G.HUD?.bossArrow?.()?.rect]);
        if (!rect) { note.remove(); return false; }
        note.style.width = rect.width + 'px';
      }
      note.style.left = (box.left + origin.x + rect.x) + 'px'; note.style.top = (box.top + origin.y + rect.y) + 'px';
      return true;
    };
    if (!place()) return false;
    // Read geometry only during this short-lived notice, including rotation and UI-scale changes.
    const tick = () => { if (place()) setTimeout(tick, 100); };
    setTimeout(tick, 100);
    return true;
  }
  function runHint(player, context) {
    const game = G.Game, save = G.DB?.save, at = G.Mega?.soloAt;
    if (game?.state !== 'playing' || game.daily || game.event || game.duel || game.training || G.Coop?.active ||
        context?.mode !== 'solo' || !Number.isFinite(at) || !Number.isFinite(context.time) ||
        context.time < at - 30 || context.time >= at || !save?.created || G.DB.foreign ||
        player !== game.player || !player || player.dead || player.evolving || player.visualDisposed || player.playerMega ||
        !G.PLAYER_MEGAS?.some(row => row.dex === player.dex) ||
        !G.Mega.validateSoloAuthority(player, player._c8RunAuthority) ||
        !G.Mega.soloProofView?.()?.owned.includes(player.dex)) return false;
    // Scope to the current account/save line; a guest with no account still has a save creation identity.
    const key = 'ps.megaDiscover.v1.' + JSON.stringify([G.Server?.historyKey?.() || 'local', save.created]);
    if (seen.has(key)) return false;
    try { if (localStorage.getItem(key) === '1') { seen.add(key); return false; } } catch { /* Memory-only fallback. */ }
    if (!showRunHint(text('soon', timeLabel()))) return false;
    seen.add(key);
    try { localStorage.setItem(key, '1'); } catch { /* The current page still shows the hint only once. */ }
    return true;
  }
  return { mountPC, runHint, hintRect };
})();
