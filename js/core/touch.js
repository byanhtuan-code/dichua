/* Floating pointer control adapted from the owner-provided module.
 * game/src/mobile-controls.js, bindMobileControls (RADIUS=40, fixed origin,
 * length-clamped steer, pointer ownership and capture/reset lifecycle).
 * Adapter: canvas coordinates/HUD hit regions, left-half activation only.
 */
G.Touch = (() => {
  let cv = null, stick = null;
  let active = G.Settings.touch;      // Whether touch input is active.
  let buttons = [];

  const R = () => 40;

  function init(canvas) {
    cv = canvas;
    if (active) document.body.classList.add('touch');
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('lostpointercapture', up);
    addEventListener('pointerup', up);
    addEventListener('pagehide', reset);
    addEventListener('orientationchange', reset);
    cv.addEventListener('contextmenu', e => e.preventDefault());
    // Prevent long presses from opening the iPhone magnifier or selection menu.
    // Cancel native touch selection here while preserving
    // the pointer events used by the joystick.
    // HUD buttons also accept touch events so a second finger works
    // On iPhone WebKit browsers, pointerdown sometimes failed to reach
    // while the first finger continues holding the joystick.
    cv.addEventListener('touchstart', e => {
      if (e.cancelable) e.preventDefault();
      if (!active) { active = true; document.body.classList.add('touch'); }
      for (const t of e.changedTouches) { const p = localPoint(t); const b = hit(p.x, p.y); if (b) press(b); }
    }, { passive: false });
    cv.addEventListener('touchend', () => release());
    cv.addEventListener('touchcancel', () => release(false));
    document.addEventListener('selectstart', e => {
      if (!e.target.closest || !e.target.closest('input, textarea, [contenteditable]')) e.preventDefault();
    });
    addEventListener('blur', reset);
    document.addEventListener('visibilitychange', reset);
  }

  // HUD drawing uses canvas-local CSS pixels, not viewport or backing-store pixels.
  function localPoint(e) {
    const r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (r.width > 0 ? cv.clientWidth / r.width : 1),
             y: (e.clientY - r.top) * (r.height > 0 ? cv.clientHeight / r.height : 1) };
  }

  function hit(x, y) {
    for (let i = buttons.length - 1; i >= 0; i--) {
      const b = buttons[i];
      if (x >= b.x - b.pad && x <= b.x + b.w + b.pad && y >= b.y - b.pad && y <= b.y + b.h + b.pad) return b;
    }
    return null;
  }

  // A touch reaches both touchstart and pointerdown; activate it only once.
  let lastKey = '', lastAt = 0;
  // Buttons with a hold action fire it after 0.5 s; releasing earlier fires the tap action.
  let holding = null;
  function press(b) {
    const k = Math.round(b.x) + ',' + Math.round(b.y), now = performance.now();
    if (k === lastKey && now - lastAt < 350) return;
    lastKey = k; lastAt = now;
    if (!b.hold) { b.fn(); return; }
    release(false);
    const h = holding = { b, timer: setTimeout(() => { if (holding === h) { holding = null; b.hold(); } }, 500) };
  }
  function release(fire = true) {
    const h = holding;
    if (!h) return;
    holding = null;
    clearTimeout(h.timer);
    if (fire) h.b.fn();
  }

  function down(e) {
    const touchy = e.pointerType !== 'mouse';
    if (touchy && !active) { active = true; document.body.classList.add('touch'); }
    const p = localPoint(e);
    const b = hit(p.x, p.y);
    if (b) { e.preventDefault(); press(b); return; }
    if (!touchy || stick || !G.Game || G.Game.state !== 'playing') return;
    // The floating stick appears under the finger, so it must not start in the cut-out or the gesture bar either.
    const safe = safeArea();
    if (p.x < safe.left || p.y < safe.top || p.x >= cv.clientWidth / 2 || p.y >= cv.clientHeight - safe.bottom) return;
    e.preventDefault();
    stick = { id: e.pointerId, ox: p.x, oy: p.y, x: p.x, y: p.y };
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* Ignored. */ }
  }

  function move(e) {
    if (!stick || e.pointerId !== stick.id) return;
    const p = localPoint(e);
    stick.x = p.x; stick.y = p.y;
    if (G.Game.state !== 'playing') reset();
  }

  function up(e) { release(); if (stick && e.pointerId === stick.id) reset(); }
  function reset() {
    release(false);
    const previous=stick; stick=null;
    if (previous && cv?.hasPointerCapture?.(previous.id)) {
      try { cv.releasePointerCapture(previous.id); } catch {}
    }
  }

  function vector() {
    if (!stick) return null;
    const dx=stick.x-stick.ox,dy=stick.y-stick.oy;
    const length=Math.hypot(dx,dy),factor=length>R()?R()/length:1;
    return [dx*factor/R(),dy*factor/R()];
  }

  /* iPhone safe-area insets in pixels, including the home indicator and notch. In the Telegram Mini App the sides and
     the bottom also keep clear of Telegram's controls; the top and left are handled by moving the whole HUD (G.TG.hudOrigin). */
  let safe = null;
  function safeArea() {
    if (safe) return safe;
    const tg = G.TG && G.TG.active ? G.TG.inset : null;
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;' +
      'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(d);
    const cs = getComputedStyle(d);
    safe = { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0,
             bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 };
    if (tg) for (const k of ['right', 'bottom', 'left']) safe[k] = Math.max(safe[k], tg[k]);
    d.remove();
    return safe;
  }
  addEventListener('resize', () => { safe = null; reset(); });
  addEventListener('orientationchange', () => { safe = null; });

  /* The HUD clears and registers its hit regions every frame. */
  function clearButtons() { buttons = []; }
  // Offset of the drawing origin while the HUD is shifted (Telegram header); hit regions stay canvas-local.
  let ox = 0, oy = 0;
  function origin(x, y) { ox = x; oy = y; }
  function addButton(x, y, w, h, fn, pad = 6, hold = null) { buttons.push({ x: x + ox, y: y + oy, w, h, fn, pad, hold }); }

  /* Draw the joystick in CSS screen coordinates. */
  function draw(ctx) {
    if (!stick) return;
    const r = R();
    const dx = stick.x - stick.ox, dy = stick.y - stick.oy, d = Math.hypot(dx, dy);
    const kx = stick.ox + (d > r ? dx / d * r : dx), ky = stick.oy + (d > r ? dy / d * r : dy);
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = 'rgba(10,20,48,.55)';
    ctx.beginPath(); ctx.arc(stick.ox, stick.oy, r, 0, 6.2832); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#f4f8ff';
    ctx.stroke();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath(); ctx.arc(kx, ky, r * 0.42, 0, 6.2832); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#a55f00'; ctx.stroke();
    ctx.restore();
  }

  return { init, vector, draw, clearButtons, addButton, origin, reset, safeArea,
           get active() { return active; }, get stick() { return stick; } };
})();
