G.MegaPack2Moves = (() => {
  const LIMIT = 12, LIFE = 0.6;
  let effects = [];
  const quiet = () => !!G.Settings?.get('calm') || !!G.Settings?.get('reduceMotion') ||
    !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function committed(player) {
    const game = G.Game, form = G.MEGA_PACK2.byDex[player?.dex];
    if (!form?.releaseReady || !game || game.state !== 'playing' || game.training !== false || game.daily || game.event || game.duel ||
        G.Coop?.active || !player || player !== game.player || player.remote || player.dead || player.evolving ||
        player.visualDisposed || player.playerMega?.kind === 'coop' || player.playerMega?.dex !== form.dex ||
        player.playerMega?.key !== form.key || !Number.isFinite(player.playerMega.at) ||
        !(G.MegaMode?.isPlayer?.(player) || (player.playerMega?.kind === 'ko' ? G.KoMega?.isActive?.(player) === true :
          player.playerMega?.kind !== 'mega-mode' && player.playerMega.at >= G.Mega.soloAt))) return null;
    return form;
  }
  function cast(player, move, { ghost = false } = {}) {
    const form = committed(player);
    if (ghost || !form || move?.id !== form.moveId || move.kind !== form.moveKind ||
        ![player.x, player.y, player.aim].every(Number.isFinite) || G.Settings?.get('hideAttacks')) return false;
    if (effects.length === LIMIT) effects.shift();
    effects.push({ dex: form.dex, x: player.x, y: player.y, angle: player.aim, age: 0,
      epoch: G.Game.runEpoch, player });
    return true;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt < 0) return;
    effects = effects.filter(effect => {
      effect.age += dt;
      return effect.age < LIFE && effect.epoch === G.Game?.runEpoch && !!committed(effect.player);
    });
  }
  function paint(ctx, form, x, y, angle, progress, reduced = false, alpha = 1) {
    if (!form || ![x, y, angle, progress, alpha].every(Number.isFinite) || progress < 0 || progress >= 1 || alpha <= 0) return;
    const phase = Math.floor(progress * 12) / 12, size = reduced ? 12 : 14 + phase * 26;
    ctx.save();
    try {
      ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(angle);
      ctx.globalAlpha *= Math.min(1, alpha) * (1 - progress);
      const count = reduced ? 4 : 8;
      for (let index = 0; index < count; index++) {
        const turn = index / count * Math.PI * 2;
        let px = Math.cos(turn) * size, py = Math.sin(turn) * size * 0.52;
        let width = 4, height = 4;
        if (form.motif === 'shell') { px = 12 + index * 5; py = Math.sin(index + phase * 4) * 7; width = 7; }
        if (form.motif === 'orbs') { px = Math.cos(turn) * size; py = Math.sin(turn) * size; width = height = index % 2 ? 3 : 6; }
        if (form.motif === 'crystals') { px = index * 6; py = (index % 2 ? -1 : 1) * (5 + index); height = 9; }
        if (form.motif === 'pincers') { px = size - index * 3; py = (index % 2 ? -1 : 1) * (index * 2); width = 8; height = 3; }
        if (form.motif === 'horn') { px = 12 + index * 4; py = (index % 2 ? -1 : 1) * (count - index); width = 6; height = 3; }
        if (form.motif === 'embers') { py -= reduced ? 0 : phase * 10; height = 7; }
        if (form.motif === 'petals') { px = Math.cos(turn + phase) * size; py = Math.sin(turn + phase) * size * 0.52; width = 8; }
        ctx.fillStyle = form.palette[index % 2];
        ctx.fillRect(Math.round(px / 2) * 2, Math.round(py / 2) * 2, width, height);
      }
    } finally { ctx.restore(); }
  }
  function draw(ctx) {
    if (G.Settings?.get('hideAttacks')) return;
    const alpha = G.Settings?.attackAlpha?.(true, false) ?? 1;
    for (const effect of effects) {
      if (effect.epoch !== G.Game?.runEpoch || !committed(effect.player)) continue;
      paint(ctx, G.MEGA_PACK2.byDex[effect.dex], effect.x, effect.y - (G.LIFT || 0), effect.angle,
        effect.age / LIFE, quiet(), alpha);
    }
  }
  return Object.freeze({ committed, cast, update, paint, draw, clear() { effects = []; },
    get count() { return effects.length; } });
})();
