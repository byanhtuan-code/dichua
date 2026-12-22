/* Mega Gengar's Shadow Ball uses the native projectile, collision and damage owners.
 * The only mechanical addition is native homing. The wake is original Canvas geometry,
 * bounded per projectile, with no particles, timers, hit callbacks or persistent state. */
G.MegaGengarMove = (() => {
  const FORM = '94/f/0001';
  const HOMING = 4;

  function committed(player) {
    const game = G.Game;
    if (!game || game.state !== 'playing' || game.training !== false || game.daily || game.event || game.duel ||
        !player || player !== game.player || player.remote || player.dead || player.visualDisposed || player.evolving ||
        player.dex !== 94 || player.playerMega?.dex !== 94 || player.playerMega.key !== FORM) return false;
    if (!G.Coop?.active) {
      if (G.MegaMode?.isPlayer(player)) return player.playerMega.kind === 'mega-mode';
      if (player.playerMega.kind === 'ko') return G.KoMega?.isActive?.(player) === true;
      return player.playerMega.kind !== 'coop' && Number.isFinite(player.playerMega.at) &&
        player.playerMega.at >= G.MEGA_PLAYER.at;
    }
    if (player !== G.Coop.local || player.playerMega.kind !== 'coop' || player.mods?.c8Mega !== true ||
        !Number.isFinite(player._c8MegaHp) || G.Coop.deliveryQuarantined) return false;
    // This passive native read neither requests a permit nor writes delivery/checkpoint state.
    let context;
    try { context = G.Coop.megaActivationContext?.(); } catch { return false; }
    return !!context && context.mv === 'coop-mega/1' && context.mode === 'normal' && context.phase === 'playing' &&
      context.enabled === true && context.observer === false && context.down === false && context.quarantined === false &&
      context.baselineReady === true && context.member === player.uid && context.dex === 94 &&
      Number.isSafeInteger(context.hostTimeMs) && context.hostTimeMs >= G.MEGA_PLAYER.at * 1000;
  }

  function projectile(player, move, { ghost = false } = {}) {
    if (ghost || move?.id !== 'shadow-ball' || move.kind !== 'projectile' || !committed(player)) return null;
    // Do not mutate the shared definition, learned move or Stats.moveFor cache.
    return { homing: Math.max(HOMING, move.homing || 0), megaGengar: true };
  }

  function draw(ctx, p, alpha) {
    if (!p.megaGengar || !p.friendly || p.ghost || alpha <= 0) return;
    const calm = !!G.Settings?.get('calm');
    const angle = Math.atan2(p.vy, p.vx), r = p.r;
    ctx.save();
    try {
      ctx.translate(p.x, p.y - G.LIFT); ctx.rotate(angle);
      ctx.globalAlpha *= alpha;
      ctx.lineWidth = 1.5;
      // Two tapered, interlaced ribbons curl into a single luminous core.
      const ribbons = calm ? 1 : 2;
      for (let strand = 0; strand < ribbons; strand++) {
        ctx.strokeStyle = strand ? '#e8bbff' : '#a177ff';
        ctx.beginPath();
        for (let i = 0; i <= 8; i++) {
          const u = i / 8, x = -r * (1 + 3.5 * u);
          const y = Math.sin(u * 5.5 - p.t * (calm ? 0 : 12) + strand * Math.PI) * r * 0.7 * (1 - u);
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = '#e8bbff'; ctx.globalAlpha *= 0.65;
      ctx.beginPath(); ctx.arc(0, 0, r * 1.35, 0.35, Math.PI * 1.65); ctx.stroke();
      ctx.fillStyle = '#fff1ff';
      ctx.beginPath(); ctx.ellipse(r * 0.3, -r * 0.18, r * 0.35, r * 0.15, -0.4, 0, Math.PI * 2); ctx.fill();
    } finally { ctx.restore(); }
  }

  return Object.freeze({ committed, projectile, draw });
})();
