/* KO-Mega meter (owner 14.11, placement (a)): a small plaque UNDER the minimap, same width family as the map. Label
 * "MEGA {0}%" with a slanted 10-segment bar while it fills; "MEGA {0}s" draining while the temporary form runs. Display only:
 * no touch target, no gamepad focus. Hidden whenever G.KoMega.view() is null (flag off, co-op, not a solo run, no owned Mega,
 * permanent Mega time reached). The existing KO counter under the timer plaque (hud.js drawClock) is not duplicated. The bigger
 * map (key M) covers the screen, so the HUD is not drawn then. */
G.KoMegaUI = (() => {
  let rect = null;
  const FONT = '800 9px Pixelify,"Segoe UI",system-ui,sans-serif';
  const GAP = 4, H = 26;

  // Does the meter box (with its 2 px plaque border) hit a circle / a rectangle?
  const hitCircle = (r, c, pad) => { const dx = Math.max(r.x - 2 - c.x, 0, c.x - (r.x + r.w + 2)), dy = Math.max(r.y - 2 - c.y, 0, c.y - (r.y + r.h + 2)); return Math.hypot(dx, dy) < c.r + pad; };
  const hitRect = (r, q) => r.x - 2 < q.x + q.w && r.x + r.w + 2 > q.x && r.y - 2 < q.y + q.h && r.y + r.h + 2 > q.y;
  /* Position (a) under the minimap. Where that would touch the DASH action, a move slot or run past the screen (568x320), the
     meter falls back to position (b), bottom-left above the move-slot row (MAIN default, pending the owner's word). */
  function place(w, h, pl) {
    const m = G.HudMap.slot(w, h), touch = G.Touch.active;
    const bw = Math.max(80, m.size - Math.max(6, Math.round(m.size * 0.06)));
    const a = { x: Math.round(m.x + (m.size - bw) / 2), y: Math.round(m.y + m.size + GAP), w: bw, h: H };
    const dash = G.HUD.dashShape(w, h, touch), row = G.HUD.slotRow(w, h, pl, touch);
    if (a.y + H + 2 <= h && !hitCircle(a, dash, 6) && !hitRect(a, row)) return { x: a.x, y: a.y, bw, anchor: 'minimap' };
    const left = 12 + (touch ? G.Touch.safeArea().left || 0 : 0);
    return { x: left, y: Math.max(2, row.y - 6 - H), bw: 120, anchor: 'bottomLeft' };
  }

  function draw(ctx, w, h, pl) {
    rect = null;
    const v = G.KoMega?.view?.(pl);
    if (!v || !G.HudMap?.slot) return;
    const hud = G.HUD, C = hud.palette;
    const { x, y, bw, anchor } = place(w, h, pl);
    hud.plaque(ctx, x, y, bw, H, 'rgba(27,42,107,.9)');
    ctx.fillStyle = 'rgba(255,214,64,.55)'; ctx.fillRect(x, y, bw, 1);   // The mode-marker plaque's gold edge.
    const text = v.phase === 'active' ? G.L('kmega.active', v.left) : G.L('kmega.meter', v.pct);
    ctx.save();
    ctx.font = FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(20,16,40,.85)'; ctx.lineJoin = 'round';
    ctx.strokeText(text, x + 6, y + 11); ctx.fillStyle = v.phase === 'active' ? C.yellow : '#c9a6ff'; ctx.fillText(text, x + 6, y + 11);
    hud.slantBar(ctx, x + 6, y + 16, bw - 12, 5, v.pct / 100, v.phase === 'active' ? C.yellow : '#a55cff', { line: 1, ticks: true });
    ctx.restore();
    rect = { x, y, w: bw, h: H, bottom: y + H, phase: v.phase, text, anchor };
  }
  return { draw, get rect() { return rect; }, GAP, H };
})();
