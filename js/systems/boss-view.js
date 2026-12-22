/* Ground outline and essential HUD remain visible with reduced effects enabled. */
G.BossView122 = {
  draw(ctx, fight) {
    const s = fight.snapshot(), t = G.BOSS_FINAL.tune;
    ctx.save(); ctx.strokeStyle = s.color; ctx.lineWidth = t.line;
    ctx.beginPath(); ctx.arc(s.center.x, s.center.y, s.radius, 0, Math.PI * 2); ctx.stroke();
    // ART-PLACEHOLDER: existing arena scenery plus geometric cover columns.
    for (const c of s.columns) {
      ctx.fillStyle = '#46586a'; ctx.fillRect(c.x - c.r, c.y - t.columnHeight, c.r * 2, t.columnHeight);
      ctx.fillStyle = '#7c939e'; ctx.beginPath();
      ctx.ellipse(c.x, c.y - t.columnHeight, c.r, c.r / 2, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  },
  hud(ctx, width, fight, result) {
    const s = fight.snapshot(), t = G.BOSS_FINAL.tune, w = Math.min(t.hudWidth, width - t.hudX * 2);
    // Native HUD is drawn first; reserve its current screen-space rows without mutating them.
    const layout = G.HUD?.layout?.();
    const bottom = layout ? Math.max(layout.panel.y + layout.panel.h,
      layout.row.y + layout.row.h, layout.top.y, layout.boss?.bottom || 0) : t.hudY + t.hudHeight;
    const y = Math.max(t.hudY, bottom + t.padding);
    ctx.save(); ctx.fillStyle = '#111824'; ctx.fillRect(t.hudX, y, w, t.hudHeight);
    ctx.strokeStyle = s.color; ctx.strokeRect(t.hudX, y, w, t.hudHeight);
    ctx.fillStyle = '#f0f4fa'; ctx.font = t.titleSize + 'px sans-serif'; ctx.textBaseline = 'top';
    const labels = [G.L('boss.title'), G.L('boss.phase', s.phase), G.L(result === 'victory' ? 'boss.victory' : 'boss.' + s.mechanic)];
    labels.forEach((line, i) => ctx.fillText(line, t.hudX + t.padding, y + t.padding + i * t.lineHeight, w - t.padding * 2));
    ctx.fillStyle = s.color; ctx.fillRect(t.hudX + t.padding, y + t.hudHeight - t.padding,
      (w - t.padding * 2) * s.hp / s.maxHp, t.bar);
    ctx.restore();
  }
};
