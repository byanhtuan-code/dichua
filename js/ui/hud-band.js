/* Unified top band of the shared combat HUD (hud-menu-proposal.md, "Shared combat HUD": HP/level top-left, elapsed time
   top-centre, boss only below the timer, minimap top-right). Flag G.UnifiedUI (js/ui/unified-ui.js), default OFF: while it
   is off this module returns null, js/ui/hud.js keeps its own placement and the OFF HUD draws exactly what it drew before.
   The band is ONE row: the HP/level partner panel keeps the top-left corner, the elapsed-time plaque takes the room to its
   right (centred on the screen when the measured plaque fits) and the boss bar follows under the plaque's block. On touch
   screens the top-right corner belongs to the pause button (hud.js drawTouchPause), so the plaque stops before it. When the
   room is narrower than the plaque, the plaque takes the free line under the top-left block instead, so it never overlaps
   the panel and never leaves the screen; hud.js then ends the items row left of the plaque and keeps the boss bar and the
   status row under the plaque's block.
   Only geometry: every number is one the HUD already lays out (the partner panel's right edge, the pause button's column,
   the panel's own screen inset, the measured plaque width). It draws nothing and reads no game state. */
G.HudBand = (() => {
  const GAP = 10;   // the clearance drawClock already keeps between the partner panel and its plaque
  const on = () => !!(G.UnifiedUI && G.UnifiedUI.enabled());
  /* w, pw: the top group's width and the measured plaque width, both before the top group's interface-size scale.
     panel: the HUD layout's partner panel (it carries `right`, the end of the health numbers). right: the band's limit in
     the same pre-scale pixels (the pause button's column on touch screens) or null for the panel's own screen inset.
     Returns { x, own } (own: the plaque takes the line under the top-left block) or null while the flag is off. */
  function timer(w, pw, panel, right) {
    if (!on()) return null;
    const left = (panel.right || 0) + GAP, limit = right === null || right === undefined ? w - panel.x : right;
    if (limit - left >= pw) return { x: Math.round(G.U.clamp(Math.round(w / 2 - pw / 2), left, limit - pw)), own: false };
    return { x: Math.round((w - pw) / 2), own: true };
  }
  return { timer };
})();
