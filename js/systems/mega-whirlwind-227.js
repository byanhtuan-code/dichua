G.MegaWhirlwind227 = (() => {
  const ID = 'mega-signature-227', FLAG = 'mega227V1', DASH = 56, REACH = 122, RADIUS = 110.4;
  const FLAT = 0.62, DASH_TIME = 0.14, RESTORE_TIME = 1.2, CUE_TAIL = 0.12;
  const tornadoLive = age => age >= DASH_TIME && age < RESTORE_TIME;
  const live = enemy => enemy && !enemy.dead && !enemy.remote && Number.isFinite(enemy.x) && Number.isFinite(enemy.y);
  let casts = [];
  function aimNearest(player, enemies) {
    let target = null, distance = Infinity;
    for (const enemy of enemies || []) {
      if (!live(enemy)) continue;
      const candidate = Math.hypot(enemy.x - player.x, enemy.y - player.y);
      if (candidate > REACH || candidate >= distance) continue;
      target = enemy;
      distance = candidate;
    }
    return target ? { angle: Math.atan2(target.y - player.y, target.x - player.x), target, x: target.x, y: target.y } : null;
  }
  function cast(player, move, aim, ghost) {
    if (ghost || !live(player) || !live(aim?.target)) return false;
    const start = { x: player.x, y: player.y }, dx = aim.target.x - start.x, dy = aim.target.y - start.y;
    const scale = Math.min(1, DASH / (Math.hypot(dx, dy) || 1));
    const origin = { x: start.x + dx * scale, y: start.y + dy * scale };
    const budget = move.dmg * player.atk * 3 / Math.max(0.05, move.cd * player.cdMul);
    casts.push({ player, move, origin, age: 0, budget, hit: new Set(), cueUntil: 0 });
    G.MegaSignatureFX?.cast(player, move, { ghost: false, target: aim.target, whirlwind: { start, origin } });
    return true;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    casts = casts.filter(cast => {
      if (G.MEGA_FLAGS?.[FLAG] !== true || !live(cast.player)) return false;
      cast.age += dt;
      if (tornadoLive(cast.age)) {
        for (const enemy of G.EnemyMgr.all() || []) {
          if (!live(enemy) || cast.hit.has(enemy) || Math.hypot(enemy.x - cast.origin.x, (enemy.y - cast.origin.y) / FLAT) > RADIUS) continue;
          cast.hit.add(enemy);
          G.Combat.packHit(cast.player, enemy, cast.budget, cast.move, { damageLimit: Infinity });
          cast.cueUntil = cast.age + CUE_TAIL;
        }
      }
      return cast.age < Math.max(RESTORE_TIME, cast.cueUntil);
    });
  }
  function drawContactCue(ctx) {
    const painted = G.MegaSignatureFX?.takeWhirlwind227Paint?.(ctx);
    if (G.MEGA_FLAGS?.[FLAG] !== true) return;
    for (const cast of casts) {
      if (!live(cast.player) || (!tornadoLive(cast.age) && cast.age >= cast.cueUntil)) continue;
      const alpha = G.Settings?.attackAlpha?.(true, cast.player !== G.Game?.player) ?? 1;
      const hidden = G.Settings?.get('hideAttacks') || alpha <= 0;
      if (!hidden && tornadoLive(cast.age) && painted?.caster === cast.player && painted.origin === cast.origin && tornadoLive(painted.age)) continue;
      ctx.save();
      ctx.globalAlpha *= hidden ? 1 : alpha;
      ctx.strokeStyle = '#d4e6ef';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cast.origin.x, cast.origin.y, RADIUS, RADIUS * FLAT, 0, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.restore();
    }
  }
  function clear(owner) { casts = owner ? casts.filter(cast => cast.player !== owner) : []; }
  G.MegaGameplay.register({ id: ID, flag: FLAG, aim: aimNearest, cast, update, clear });
  G.MegaGameplay.registerContactCue(ID, drawContactCue);
})();
