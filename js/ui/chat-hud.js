/* In-run chat dock and online plate, drawn on the HUD canvas with the HUD's own plaque, palette and pixel font
   (placement A of the chat UI gate, controller v3 PASS_WITH_NOTES 14.11).
   - Dock, desktop: a small plate at the bottom left (98x28). Phone: an icon button of 40x40 plus the 2 px outline = a 44 px
     tap target, placed right of the move slots at the bottom row. A drag that starts in the left half of the screen
     starts the floating joystick (js/core/touch.js down()), so nothing of chat sits there on a phone. The button and the
     panel are placed from the geometry the HUD publishes (slots, DASH, minimap), never from constants of their own.
     Tapping it (or clicking it) opens the chat panel through the same Touch button path as the DASH button.
   - Online plate: "N online", right-aligned to the timer plate with a 5 px gap, drawn only when the server gave a
     number. Nothing is drawn while chat is off, hidden in Settings, halted by an out-of-date page or presenting a
     Mega scene. All text comes from the chat dictionary, which is loaded lazily after the config says chat is on. */
G.ChatHud = (() => {
  const F = (weight, size) => `${weight} ${size}px Pixelify,"Segoe UI",system-ui,sans-serif`;
  const BUBBLE = ['.######.', '#......#', '#.#.#..#', '#......#', '.######.', '..#.....', '.#......'];
  const GAP = 5;                       // visible gap between the online plate and the timer plate (outlines excluded)
  let last = { dock: null, online: null };

  function pixels(ctx, x, y, size, color) {
    ctx.fillStyle = color;
    BUBBLE.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') ctx.fillRect(x + i * size, y + j * size, size, size); });
  }
  const text = (key, ...args) => {
    const out = G.L('chat.' + key, ...args);
    return typeof out === 'string' && !out.startsWith('chat.') ? out : null;     // dictionary not loaded yet
  };
  function active(pl) {
    if (!G.Chat || !G.Chat.enabled || G.Chat.halted || G.Chat.prefs().hidden) return false;
    if (G.MegaSequence && G.MegaSequence.presenting && G.MegaSequence.presenting(pl)) return false;
    return true;
  }

  function drawOnline(ctx, w, phone) {
    const n = G.Chat.online;
    last.online = null;
    const label = n === null ? null : text('online', n);
    if (!label) return;
    const H = G.HUD, C = H.palette, L = H.layout();
    if (!L || !L.clockX) return;
    const scale = phone ? 1 : 1.2;
    const size = phone ? 11 : 12 * scale, height = phone ? 22 : Math.round(20 * scale);
    ctx.font = F(700, size);
    const tw = Math.ceil(ctx.measureText(label).width), pw = tw + (phone ? 26 : Math.round(22 * scale));
    const x = Math.round(L.clockX - pw - GAP - 4), y = phone ? 9 : 8;      // 4 = the two 2 px outlines between the plates
    if (x < (L.panel && L.panel.right ? L.panel.right : 0) + 8) return;     // too narrow: leave the partner panel alone
    H.plaque(ctx, x, y, pw, height, 'rgba(27,42,107,.8)');
    ctx.fillStyle = '#5fe08a'; ctx.beginPath(); ctx.arc(x + (phone ? 10 : 9 * scale), y + height / 2, phone ? 4 : 3.5 * scale, 0, 6.2832); ctx.fill();
    ctx.fillStyle = C.white; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(label, x + (phone ? 18 : 16 * scale), y + height / 2 + 4);
    last.online = { x, y, w: pw, h: height };
  }

  function drawPhoneButton(ctx, w, h, label) {
    const H = G.HUD, C = H.palette, sa = G.Touch.safeArea();
    const slots = H.slotsGeom && H.slotsGeom();
    const size = 40, x = Math.round((slots ? slots.x + slots.w : w / 2 + 40) + 16);
    ctx.font = F(700, 12);
    const width = Math.max(size, Math.min(Math.ceil(ctx.measureText(label).width) + 8, w - x - Math.min(44, sa.right) - 6));
    const y = h - 18 - Math.min(28, sa.bottom) - size - 2;                  // bottom edge level with the move slots
    H.plaque(ctx, x, y, width, size, 'rgba(27,42,107,.8)');
    const bubble = 2.4;
    pixels(ctx, Math.round(x + (width - 8 * bubble) / 2), y + 5, bubble, C.wave);
    ctx.font = F(700, 12); ctx.fillStyle = C.white; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(label, x + width / 2, y + 34, width - 8);
    const unread = G.Chat.totalUnread();
    if (unread > 0) {
      const bw = 18, bh = 15, bx = x + width - bw + 4, by = y - 6;
      H.plaque(ctx, bx, by, bw, bh, C.yellow);
      ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.font = F(800, 11);
      ctx.fillText(unread > 9 ? '9+' : String(unread), bx + bw / 2, by + bh - 3.5);
    }
    last.dock = { x: x - 2, y: y - 2, w: width + 4, h: size + 4 };
    G.Touch.addButton(x - 2, y - 2, width + 4, size + 4, () => { if (G.ChatUI) G.ChatUI.open('global'); });
  }

  function drawDock(ctx, w, h, phone) {
    last.dock = null;
    if (G.ChatUI && G.ChatUI.isOpen) return;            // the panel is open; the dock is not needed
    const label = G.L('hud.chatLabel');
    if (!label) return;
    if (phone) { drawPhoneButton(ctx, w, h, label); return; }
    const H = G.HUD, C = H.palette;
    const sa = G.Touch.active ? G.Touch.safeArea() : { left: 0, bottom: 0 };
    const pw = 98, ph = 28;
    const x = 10 + (G.Touch.active ? Math.min(44, sa.left) : 0), y = h - ph - 12 - (G.Touch.active ? Math.min(28, sa.bottom) : 0);
    H.plaque(ctx, x, y, pw, ph, 'rgba(27,42,107,.8)');
    const bubble = 1.8;
    pixels(ctx, x + 8, Math.round(y + (ph - 7 * bubble) / 2 - 2), bubble, C.wave);
    ctx.font = F(700, 13); ctx.fillStyle = C.white; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    const unread = G.Chat.totalUnread();
    ctx.fillText(label, x + 8 + 8 * bubble + 6, y + ph / 2 + 4.5, pw - 8 - 8 * bubble - 6 - (unread > 0 ? 28 : 6));
    if (unread > 0) {
      const bw = 18, bh = 14, bx = x + pw - bw - 6, by = y + (ph - bh) / 2;
      H.plaque(ctx, bx, by, bw, bh, C.yellow);
      ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.font = F(800, 10);
      ctx.fillText(unread > 9 ? '9+' : String(unread), bx + bw / 2, by + bh - 3.5);
    }
    last.dock = { x: x - 2, y: y - 2, w: pw + 4, h: ph + 4 };
    G.Touch.addButton(x - 2, y - 2, pw + 4, ph + 4, () => { if (G.ChatUI) G.ChatUI.open('global'); });
  }

  /* HUD entry point (hud.js, after the move slots). w and h are HUD pixels. */
  function draw(ctx, w, h, pl) {
    last = { dock: null, online: null };
    if (!active(pl)) return;
    const phone = G.Touch.active || h < 500 || w < 500;
    ctx.save();
    drawOnline(ctx, w, phone);
    drawDock(ctx, w, h, phone);
    ctx.restore();
  }

  return { draw, rects: () => ({ dock: last.dock && { ...last.dock }, online: last.online && { ...last.online } }) };
})();
