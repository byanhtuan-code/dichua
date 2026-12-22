/* Economy HUD (1.1): gold and the next Pokeball price under the clock, the run's items under the
 * portrait and up to two edge arrows to map objects. Called once from hud.js. */
G.HudEco = (() => {
  const GOLD = '#ffd23f', GREY = '#8f98ab';

  function ball(ctx, x, y, r, col) {
    ctx.fillStyle = '#f4f6fb'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#10182a'; ctx.fillRect(x - r, y - 0.75, r * 2, 1.5);
    ctx.beginPath(); ctx.arc(x, y, r * 0.36, 0, 6.2832); ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = '#10182a'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.stroke();
  }

  // 1.0.1 HUD exposes G.HUD.layout(): row = free row under the partner panel, top.y = end of the 14 px under the clock.
  const lay = () => (G.HUD && G.HUD.layout ? G.HUD.layout() : null);

  /* Gold and the next Pokeball price under the clock (gold only on the old HUD; the 1.0.1 clock line shows it).
     Returns the line's left edge so the items row can stop before it. */
  function priceLine(ctx, w, pl, F) {
    const L = lay();
    if (L && !L.top.y) return Infinity;        // First frame: the clock has not set the layout yet.
    const p = G.Balls.price(pl), ok = pl.coins >= p;
    const a = L ? '' : G.L('eco.goldN', pl.coins), b = '' + p;
    ctx.save();
    ctx.font = F(700, 10); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const wa = a ? ctx.measureText(a).width + 30 : 0, wb = ctx.measureText(b).width;
    const total = wa + 16 + wb;
    let x = w / 2 - total / 2;
    // Right under the region / star / coin line (its baseline is top.y - 18), no empty row between.
    const left = x, y = L ? L.top.y - 10 : 73;
    const goldIc = G.ItemIcons.ui('gold'), ballIc = G.ItemIcons.object('pokeball');
    ctx.imageSmoothingEnabled = false;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)';
    if (a) {
      if (goldIc) ctx.drawImage(goldIc, Math.round(x), Math.round(y - 7), 14, 14); else G.Icons.draw(ctx, 'coin', x, y - 6, 12);
      x += 16;
      ctx.strokeText(a, x, y); ctx.fillStyle = GOLD; ctx.fillText(a, x, y); x += wa - 16;
    }
    if (ballIc) { ctx.globalAlpha = ok ? 1 : 0.45; ctx.drawImage(ballIc, Math.round(x), Math.round(y - 6), 12, 12); ctx.globalAlpha = 1; }
    else ball(ctx, x + 6, y, 5.5, ok ? '#ff5f6d' : GREY);
    x += 16;
    ctx.strokeText(b, x, y); ctx.fillStyle = ok ? GOLD : GREY; ctx.fillText(b, x, y);
    ctx.restore();
    return left;
  }

  /* DS-5: item tooltip in the run HUD. A mouse hover opens it, a finger hold of TIP_HOLD ms opens it on
     touch. It only reads the item data the pause screen and the shop already use (G.Items), never pauses
     the run and never calls preventDefault, so movement, the joystick and the touch buttons keep working.
     Icon rects come from the same canvas transform the bar is drawn with, so the HUD scale and the device
     pixel ratio need no layout read on the frame path. */
  const TIP_HOLD = 400, TIP_SLOP = 10;
  let hits = [], tipEl = null, tipId = '', tipPlayer = null, press = null, bound = null, metrics = null;
  // B32: one-time teaching hint for the touch tooltip. Mouse users learn it by hover, so the chip is touch-only; it
  // goes away on its own tap, on the first opened tooltip or after HINT_MS, and stays dismissed across sessions.
  const HINT_KEY = 'ps.itemsHint', HINT_MS = 9000;
  let hintEl = null, hintTimer = null;
  const touchDevice = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  function hintDismissed() { try { return localStorage.getItem(HINT_KEY) === '1'; } catch (e) { return true; } }
  function hideHint(remember) {
    if (hintTimer) { clearTimeout(hintTimer); hintTimer = null; }
    if (hintEl) { hintEl.remove(); hintEl = null; }
    if (remember) { try { localStorage.setItem(HINT_KEY, '1'); } catch (e) { /* Ignored: the session hint still hides. */ } }
  }
  function showHint(x, y, m) {
    if (hintEl || !touchDevice() || hintDismissed() || !bound || !G.Items || typeof document === 'undefined') return;
    const el = document.createElement('div');
    el.className = 'hud-items-hint';
    el.setAttribute('role', 'note');
    el.textContent = G.L('hud.itemsHoldHint');
    el.style.cssText = 'position:fixed;z-index:69;box-sizing:border-box;max-width:min(260px,calc(100vw - 12px));' +
      'padding:6px 10px;border-radius:9px;background:rgba(8,12,22,.95);border:1px solid rgba(255,210,63,.55);' +
      'color:#fff3c4;font:700 12px/1.3 sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.45);cursor:pointer';
    document.body.appendChild(el);
    hintEl = el;
    // The chip sits under the item row, never above it: the clock and the touch pause button share that side, and a
    // long RU/DE string used to cover them. The row is drawn inside the top-group scale, so map its anchor through
    // the frame transform; the width cap wraps long strings instead of stretching them across the screen.
    const place = () => {
      if (hintEl !== el) return;
      const cm = canvasMetrics(bound), r = cm.r, vw = innerWidth || 0, vh = innerHeight || 0;
      const ax = m ? (m.a * x + m.c * y + m.e) / cm.sx + r.left : x / cm.sx + r.left;
      const ay = m ? (m.b * x + m.d * y + m.f) / cm.sy + r.top : y / cm.sy + r.top;
      const icon = (m ? Math.abs(m.d) : 1) * 18 / cm.sy;
      const top = ay + icon + 6;
      let w = el.offsetWidth, h = el.offsetHeight;
      const left = Math.max(6, Math.min(ax - 2, vw - w - 6)), map = G.HudMap && G.HudMap.rect;
      // On phones the minimap starts near the right edge of the row: wrap the chip a little earlier instead of
      // covering it. The higher row test keeps the check off when the chip is already below the map.
      if (map && left + w > map.x - 6 && top < map.y + map.size && top + h > map.y) {
        el.style.maxWidth = Math.max(150, Math.min(260, map.x - 12 - left)) + 'px';
        w = el.offsetWidth; h = el.offsetHeight;
      }
      const lx = Math.max(6, Math.min(ax - 2, vw - w - 6)), ly = top;
      el.style.left = Math.round(lx) + 'px';
      el.style.top = Math.round(Math.max(6, Math.min(ly, vh - h - 6))) + 'px';
      el.style.visibility = '';
    };
    // The HUD draw that follows the item row fills G.HudMap.rect; on the very first frame of a run that has not
    // happened yet, so wait one frame instead of placing the chip without the minimap constraint.
    el.style.visibility = 'hidden';
    if (!G.HudMap || G.HudMap.rect || typeof requestAnimationFrame !== 'function') place();
    else requestAnimationFrame(place);
    // A finger on the chip only dismisses it; the canvas never sees this press.
    el.addEventListener('pointerdown', event => { event.preventDefault(); event.stopPropagation(); hideHint(true); });
    hintTimer = setTimeout(() => hideHint(true), HINT_MS);
  }

  /* The canvas fills the window, so its rect only changes on resize: read it once (and again on pointerdown)
     instead of on every pointermove, which would force a layout pass per event. */
  function canvasMetrics(canvas, fresh) {
    if (!fresh && metrics && metrics.canvas === canvas && metrics.w === canvas.width && metrics.h === canvas.height) return metrics;
    const r = canvas.getBoundingClientRect();
    metrics = { canvas, w: canvas.width, h: canvas.height, r, sx: r.width ? canvas.width / r.width : 1, sy: r.height ? canvas.height / r.height : 1 };
    return metrics;
  }
  function hitRect(m, id, x, y, w, h) {
    const x0 = m.a * x + m.c * y + m.e, y0 = m.b * x + m.d * y + m.f;
    const x1 = m.a * (x + w) + m.c * (y + h) + m.e, y1 = m.b * (x + w) + m.d * (y + h) + m.f;
    const PAD = 4;      // device pixels, so a finger can land on the 18 px icon
    return { id, x: Math.min(x0, x1) - PAD, y: Math.min(y0, y1) - PAD, w: Math.abs(x1 - x0) + PAD * 2, h: Math.abs(y1 - y0) + PAD * 2 };
  }
  function hitAt(canvas, e, fresh) {
    const m = canvasMetrics(canvas, fresh), x = (e.clientX - m.r.left) * m.sx, y = (e.clientY - m.r.top) * m.sy;
    for (const h of hits) if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
    return null;
  }
  function ensureTip() {
    if (tipEl && tipEl.isConnected) return tipEl;
    const el = document.createElement('div');
    el.className = 'hud-item-tip';
    el.setAttribute('role', 'tooltip');
    el.style.cssText = 'position:fixed;z-index:70;display:none;max-width:230px;padding:7px 9px;border-radius:9px;' +
      'background:rgba(8,12,22,.95);border:1px solid rgba(255,210,63,.55);color:#eaf2ff;font-size:12px;' +
      'line-height:1.35;box-shadow:0 6px 18px rgba(0,0,0,.45);pointer-events:none;white-space:normal';
    document.body.appendChild(el);
    tipEl = el;
    return el;
  }
  function hideTip() {
    tipId = '';
    if (tipEl) tipEl.style.display = 'none';
  }
  function clearPress() {
    if (!press) return;
    clearTimeout(press.timer);
    press = null;
  }
  function showTip(hit) {
    if (!hit || !bound || !tipPlayer) return;
    hideHint(true);                                  // the player just learned the gesture
    const id = hit.id, pl = tipPlayer;
    if (!G.Items || !G.Items.BY || !G.Items.BY[id]) return;
    if (id === tipId && tipEl && tipEl.style.display === 'block') return;
    const el = ensureTip();
    el.replaceChildren();
    const head = document.createElement('div'), name = document.createElement('b'), stacks = document.createElement('span');
    name.textContent = G.Items.name(id);
    name.style.color = G.Items.color ? G.Items.color(id) : GOLD;
    // The stack counter uses the same key the shop and the pause list show; no new strings.
    stacks.textContent = '  ' + G.L('eco.stacks', pl.stacks(id), G.Items.BY[id].max);
    stacks.style.color = GREY;
    head.appendChild(name);
    head.appendChild(stacks);
    const desc = document.createElement('div');
    desc.textContent = G.Items.desc(id);
    desc.style.marginTop = '3px';
    desc.style.color = '#cfd8e6';
    el.appendChild(head);
    el.appendChild(desc);
    tipId = id;
    const m = canvasMetrics(bound);
    el.style.display = 'block';
    el.style.visibility = 'hidden';
    el.style.left = '0px';
    el.style.top = '0px';
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = hit.x / m.sx + m.r.left, top = hit.y / m.sy + m.r.top;
    const iw = hit.w / m.sx, ih = hit.h / m.sy, vw = innerWidth || 0, vh = innerHeight || 0;
    let lx = left + iw / 2 - w / 2, ly = top - h - 6;
    if (ly < 6) ly = top + ih + 6;
    lx = Math.max(6, Math.min(lx, vw - w - 6));
    ly = Math.max(6, Math.min(ly, vh - h - 6));
    el.style.left = Math.round(lx) + 'px';
    el.style.top = Math.round(ly) + 'px';
    el.style.visibility = 'visible';
  }
  function onMove(e) {
    if (press && (Math.abs(e.clientX - press.x) > TIP_SLOP || Math.abs(e.clientY - press.y) > TIP_SLOP)) { clearPress(); hideTip(); }
    if (press || e.pointerType !== 'mouse' || !bound) return;
    const hit = hitAt(bound, e);
    if (hit) { if (hit.id !== tipId) showTip(hit); } else if (tipId) hideTip();
  }
  function onDown(e) {
    if (e.pointerType === 'mouse') return;
    clearPress();
    hideTip();
    const hit = bound && hitAt(bound, e, true);
    // A finger that starts anywhere but an item icon (the joystick, the buttons, the field) opens nothing.
    if (!hit) return;
    const token = { x: e.clientX, y: e.clientY, hit };
    token.timer = setTimeout(() => { if (press === token) { press = null; showTip(token.hit); } }, TIP_HOLD);
    press = token;
  }
  function onUp(e) {
    clearPress();
    if (e && e.pointerType === 'mouse') return;
    hideTip();
  }
  function bind(canvas) {
    if (!canvas || bound === canvas || !canvas.addEventListener) return;
    if (bound) return;
    bound = canvas;
    canvas.addEventListener('pointermove', onMove, { passive: true });
    canvas.addEventListener('pointerdown', onDown, { passive: true });
    canvas.addEventListener('pointerup', onUp, { passive: true });
    canvas.addEventListener('pointercancel', onUp, { passive: true });
    canvas.addEventListener('pointerleave', () => { clearPress(); hideTip(); }, { passive: true });
    addEventListener('blur', () => { clearPress(); hideTip(); });
    addEventListener('resize', () => { metrics = null; clearPress(); hideTip(); hideHint(false); });
    if (document.addEventListener) document.addEventListener('visibilitychange', () => { clearPress(); hideTip(); hideHint(false); });
  }

  function itemsBar(ctx, w, pl, F, limit = Infinity) {
    const ids = Object.keys(pl.items || {});
    tipPlayer = pl;
    if (ctx.canvas) bind(ctx.canvas);
    hits = [];
    if (!ids.length) { if (tipId) hideTip(); hideHint(false); return; }
    const L = lay();
    const S = 18, gap = 3, x0 = L ? L.row.x : 8, y0 = L ? L.row.y + 1 : 58;
    // The row stops before the price line on narrow screens; '+N' covers the rest.
    const room = Math.max(2, Math.floor((Math.min(w * 0.45, 280, (L ? limit - 6 : Infinity)) - x0 - 16) / (S + gap)));
    const shown = ids.length > room ? ids.slice(0, room - 1) : ids;
    ctx.save();
    ctx.font = F(800, 8); ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    const m = ctx.getTransform ? ctx.getTransform() : null;
    shown.forEach((id, i) => {
      const x = x0 + i * (S + gap);
      ctx.fillStyle = 'rgba(10,16,28,.6)'; ctx.fillRect(x - 1, y0 - 1, S + 2, S + 2);
      G.ItemIcons.draw(ctx, id, x, y0, S);
      if (m) hits.push(hitRect(m, id, x - 1, y0 - 1, S + 2, S + 2));
      const n = pl.stacks(id);
      if (n > 1) {
        ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText(n, x + S + 1, y0 + S);
        ctx.fillStyle = '#fff'; ctx.fillText(n, x + S + 1, y0 + S);
      }
    });
    // The tooltip follows the row: an item that left the bar (or scrolled out of the visible part) closes it.
    if (tipId && !hits.some(h => h.id === tipId)) hideTip();
    if (shown.length < ids.length) {
      const x = x0 + shown.length * (S + gap), t = '+' + (ids.length - shown.length);
      ctx.font = F(800, 10); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText(t, x, y0 + S / 2);
      ctx.fillStyle = '#eaf2ff'; ctx.fillText(t, x, y0 + S / 2);
    }
    // Buffs drawn by the 1.0.1 HUD continue after the items.
    if (L) L.row.x = x0 + Math.min(ids.length, room) * (S + gap) + 6;
    ctx.restore();
    showHint(x0, y0, m);
  }

  function arrow(ctx, w, h, cam, a, F) {
    const sx = (a.x - cam.left()) * cam.scale, sy = (a.y - cam.top()) * cam.scale;
    if (sx > 0 && sx < w && sy > 0 && sy < h) return;
    const M = 40, ex = G.U.clamp(sx, M, w - M);
    let ey = G.U.clamp(sy, M + 84, h - M - 80);
    // Keep the arrow and its label clear of the minimap at the top right (rect from the last frame).
    const mm = G.HudMap && G.HudMap.rect;
    if (mm && ex > mm.x - 70 && ey < mm.y + mm.size + 22) ey = Math.min(h - M - 80, mm.y + mm.size + 22);
    // 1.1a: and clear of the dash button, its label and the E button at the bottom right (rect from the last frame):
    // an arrow there used to sit on the button with its label over the E key.
    const dg = G.HUD && G.HUD.dashGeom && G.HUD.dashGeom();
    if (dg && ex > dg.x - dg.r - 130 && ey > dg.y - dg.r - 44) ey = Math.max(M + 84, dg.y - dg.r - 44);
    const ang = Math.atan2(sy - ey, sx - ex), ca = Math.cos(ang), sa = Math.sin(ang);
    ctx.save();
    ctx.translate(ex, ey);
    ctx.globalAlpha = 0.85;
    const img = G.ItemIcons.object('arrow');
    if (img) {
      // The painted arrow (assets/objects/arrow.png) points down, so it turns by ang - 90° and its tip sits outward.
      ctx.save(); ctx.rotate(ang - Math.PI / 2); ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, -12, -4, 24, 24);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.moveTo(ca * 22, sa * 22);
      ctx.lineTo(Math.cos(ang + 2.45) * 11, Math.sin(ang + 2.45) * 11);
      ctx.lineTo(Math.cos(ang - 2.45) * 11, Math.sin(ang - 2.45) * 11);
      ctx.closePath();
      ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.stroke();
      ctx.fillStyle = a.col; ctx.fill();
    }
    // rc-1.1b: readable labels: 12 px times the HUD scale (16 px on wide screens), white with a dark outline on a dim plaque.
    const L = lay(), fs = Math.round(12 * ((L && L.scale) || 1));
    ctx.font = F(700, fs);
    const align = ca > 0.3 ? 'right' : ca < -0.3 ? 'left' : 'center', tx = -ca * 20, ty = -sa * 18 + 3;
    const tw = ctx.measureText(a.label).width, bx = align === 'right' ? tx - tw : align === 'left' ? tx : tx - tw / 2;
    ctx.fillStyle = 'rgba(10,14,30,.55)'; ctx.fillRect(Math.round(bx - 4), Math.round(ty - fs + 1), Math.round(tw + 8), fs + 4);
    ctx.textAlign = align;
    ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,.9)';
    ctx.strokeText(a.label, tx, ty);
    ctx.fillStyle = '#FFFFFF'; ctx.fillText(a.label, tx, ty);
    ctx.restore();
  }

  // top(): the price line and item bar (drawn inside the HUD's top group, which is scaled up on wide screens);
  // arrows(): edge arrows, always in screen pixels.
  function top(ctx, w, pl, F) {
    if (!pl) return;
    const left = priceLine(ctx, w, pl, F);
    itemsBar(ctx, w, pl, F, left);
  }
  // rc-1.1b: the HUD calls price() right after the clock (fresh layout) and items() before the buffs.
  function price(ctx, w, pl, F) { return pl ? priceLine(ctx, w, pl, F) : Infinity; }
  function items(ctx, w, pl, F, limit) { if (pl) itemsBar(ctx, w, pl, F, limit); }
  function arrows(ctx, w, h, pl, F) {
    if (!pl) return;
    // A target picked on the full map (patch-1.4-map) replaces the automatic arrows.
    for (const a of (G.HudMap.arrows() || G.MapObj.arrows(pl))) arrow(ctx, w, h, G.Camera, a, F);
  }
  function draw(ctx, w, h, pl, F) { top(ctx, w, pl, F); arrows(ctx, w, h, pl, F); }

  /* Boss for the boss bar and arrow: a Mega boss first, then the nearest living boss. */
  function boss(pl) {
    let best = null, bd = Infinity;
    for (const e of G.EnemyMgr.all()) {
      if (!e.boss || e.dead) continue;
      const d = (pl ? G.U.dist2(pl.x, pl.y, e.x, e.y) : 0) - (e.mega ? 1e15 : 0);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  return { draw, top, price, items, arrows, boss };
})();
