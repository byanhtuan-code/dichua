G.MegaAquaJet319 = (() => {
  const ID = 'mega-signature-319', FLAG = 'mega319V1', TORPEDOES = 5, RATE = 60, MARK_LIFE = 0.26, MARK = '#d4eeff';
  const quiet = () => !!G.Settings?.get('calm') || !!G.Settings?.get('reduceMotion');
  const live = enemy => enemy && !enemy.dead && !enemy.remote && Number.isFinite(enemy.x) && Number.isFinite(enemy.y);
  let casts = [];
  function cast(player, move, aim, ghost) {
    if (ghost || !live(player) || !live(aim?.target)) return false;
    const origin = { x: player.x, y: player.y }, record = { player, origin, iterator: null, marks: [], hits: new Set(), age: 0, frameIndex: -1, frame: null, ended: false };
    // Unchanged per-torpedo slice. On an enemy's first drawn bite the whole cast is paid as the five old slices, each through the
    // ordinary hurt rounding, so credit is never lost to missed torpedoes and never exceeds the old five-bite total (382 hit set).
    const damage = move.dmg * player.atk * Math.max(1, move.count | 0) * 3 / (TORPEDOES * Math.max(0.05, move.cd * player.cdMul));
    record.iterator = G.Mega319Recipe.steps({ N: TORPEDOES,
      enemies: () => (G.EnemyMgr.all() || []).filter(live).map(enemy => ({ id: enemy, x: enemy.x - origin.x, y: enemy.y - origin.y, radius: enemy.r || 0 })),
      bite(enemy) { if (!live(enemy)) return; record.marks.push({ x: enemy.x, y: enemy.y, age: 0 }); if (record.hits.has(enemy)) return; record.hits.add(enemy);
        for (let slice = 0; slice < TORPEDOES && live(enemy); slice++) G.Combat.packHit(player, enemy, damage, move, { damageLimit: Infinity }); }
    });
    casts.push(record);
    if (G.Settings?.get('calm') || G.Settings?.get('reduceMotion')) G.MegaSignatureFX?.cast(player, move, { ghost: false, target: aim.target });
    return true;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    casts = casts.filter(cast => {
      if (G.MEGA_FLAGS?.[FLAG] !== true || !live(cast.player)) return false;
      cast.age += dt;
      for (const mark of cast.marks) mark.age += dt;
      cast.marks = cast.marks.filter(mark => mark.age < MARK_LIFE);
      while (!cast.ended && cast.frameIndex < Math.floor(cast.age * RATE)) {
        const step = cast.iterator.next();
        if (step.done) { cast.ended = true; break; }
        cast.frame = step.value;
        cast.frameIndex++;
      }
      return !cast.ended || cast.marks.length > 0;
    });
  }
  function drawMarks(ctx, alpha) {
    for (const cast of casts) for (const mark of cast.marks) {
      ctx.save();
      try {
        ctx.globalAlpha = alpha; ctx.fillStyle = MARK;
        ctx.fillRect(Math.round(mark.x - 8), Math.round(mark.y - 16), 16, 4);
      } finally { ctx.restore(); }
    }
  }
  // Contact cue: when attacks are hidden or fully transparent, every bite still shows its still splash mark.
  function contactCue(ctx) {
    if (G.MEGA_FLAGS?.[FLAG] !== true) return;
    const opacity = G.Settings?.attackAlpha(true) ?? 1;
    if (G.Settings?.get('hideAttacks') || !(opacity > 0)) drawMarks(ctx, 0.85);
  }
  function draw(ctx) {
    if (G.MEGA_FLAGS?.[FLAG] !== true || G.Settings?.get('hideAttacks')) return;
    const opacity = G.Settings?.attackAlpha(true) ?? 1;
    if (!(opacity > 0)) return;
    // Calm / reduced motion: the animated recipe is off, so each bite keeps a still splash mark at its contact point
    // (like the passed reduced-motion fallbacks), and damage is never invisible.
    if (quiet()) { drawMarks(ctx, 0.85 * opacity); return; }
    for (const cast of casts) {
      if (!cast.frame) continue;
      ctx.save();
      try {
        ctx.translate(cast.origin.x, cast.origin.y);
        ctx.imageSmoothingEnabled = false;
        const ink = new Proxy(ctx, {
          get(target, key) { const value = target[key]; return key === 'globalAlpha' ? value / opacity : typeof value === 'function' ? value.bind(target) : value; },
          set(target, key, value) { target[key] = key === 'globalAlpha' ? value * opacity : value; return true; }
        });
        ink.globalAlpha = 1;
        G.Mega319Recipe.drawFrame(ink, cast.frame, 0);
      } finally { ctx.restore(); }
    }
  }
  function clear(owner) { casts = owner ? casts.filter(cast => cast.player !== owner) : []; }
  G.MegaGameplay.register({ id: ID, flag: FLAG, cast, update, clear });
  G.MegaGameplay.registerContactCue?.(ID, contactCue);
  return Object.freeze({ draw, contactCue });
})();
