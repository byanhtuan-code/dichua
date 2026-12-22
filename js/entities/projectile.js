/* Shared projectile list for player shots, enemy shots and orbiting orbs. Orbs are owner-anchored projectiles with a rehit interval. Simulation coordinates remain on the ground plane; draw sprites G.LIFT units above their shadows. Walls and solid props block projectiles through combat.js. */
G.Projectiles = (() => {
  let list = [];
  let nextId = 1;

  function clear() { list = []; }
  function all() { return list; }

  /* Create a player projectile. */
  function spawn(o) {
    const p = Object.assign({
      id: nextId++, x: 0, y: 0, vx: 0, vy: 0,
      dmg: 10, r: 6, life: 1.4, t: 0,
      pierce: 0, hits: null, friendly: true,
      color: '#fff', homing: 0, slow: 0, burn: 0, poison: 0, knock: 0,
      orb: false, rehit: 0.34, hitLog: null, phits: null
    }, o);
    if (p.friendly && !p.orb && !p.phits) p.phits = new Set();
    list.push(p);
    return p;
  }

  /* Create an owner-anchored orb for its active move group. */
  function spawnOrb(o) {
    return spawn(Object.assign({
      orb: true, life: Infinity, pierce: Infinity, hitLog: new Map()
    }, o));
  }

  /* Remove one player's or all players' orbs when move state changes. */
  function clearOrbs(owner) { list = list.filter(p => !p.orb || (owner && p.owner !== owner)); }

  function update(dt, player, enemies) {
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.t += dt;

      if (p.orb) {
        // Orbit around the owning player.
        const o = p.owner || player;
        p.oa += p.ospeed * dt;
        p.x = o.x + Math.cos(p.oa) * p.orad;
        p.y = o.y + Math.sin(p.oa) * p.orad * 0.7;
        continue;
      }

      if (p.t >= p.life) { list.splice(i, 1); continue; }

      // A boomerang reverses after its boom delay and can hit targets again
      // while returning, then disappears on reaching its owner.
      if (p.boom) {
        const o = p.owner || player;
        if (!p.back && p.t >= p.boom) { p.back = true; p.hits = new Set(); }
        if (p.back) {
          const [dx, dy] = G.U.norm(o.x - p.x, o.y - p.y);
          p.vx = G.U.damp(p.vx, dx * p.bsp, 7, dt);
          p.vy = G.U.damp(p.vy, dy * p.bsp, 7, dt);
          if (G.U.dist2(p.x, p.y, o.x, o.y) < (o.r + 8) ** 2) { list.splice(i, 1); continue; }
        }
      }

      // Homing gradually bends velocity toward the nearest enemy.
      if (p.homing > 0 && p.friendly) {
        const tg = nearest(enemies, p.x, p.y, 340);
        if (tg) {
          const [dx, dy] = G.U.norm(tg.x - p.x, tg.cy() - p.y);
          const sp = Math.hypot(p.vx, p.vy);
          p.vx = G.U.damp(p.vx, dx * sp, p.homing, dt);
          p.vy = G.U.damp(p.vy, dy * sp, p.homing, dt);
        }
      }

      p.px = p.x; p.py = p.y;          // Previous position supports swept collision in combat.js.
      if (p.vis && p.vis.trail && G.Camera.sees(p.x, p.y, 20)) {
        p.trailT = (p.trailT || 0) - dt;
        if (p.trailT <= 0) { p.trailT = 0.04; G.FX.withAlly(p.friendly && !!p.owner && p.owner !== G.Game.player, () => G.FX.trail(p.vis.trail, p.vis.pal, p.x, p.y - G.LIFT, p.vx, p.vy)); }
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Discard outside the viewport with a generous margin. 1.15a: the base 100 % view, so the view zoom does not
      // lengthen projectile lifetime (the margin keeps the cut outside the 130 % view on common screens).
      if (!G.Camera.baseSees(p.x, p.y, 260)) { list.splice(i, 1); continue; }
    }
  }

  function nearest(enemies, x, y, maxDist) {
    let best = null, bd = maxDist * maxDist;
    for (const e of enemies) {
      if (e.dead) continue;
      const d = G.U.dist2(x, y, e.x, e.cy());
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  function remove(p) {
    const i = list.indexOf(p);
    if (i >= 0) list.splice(i, 1);
  }

  function draw(ctx) {
    const L = G.LIFT;
    // "Hide my attacks" removes the local player's shots from view; enemy shots stay visible.
    const all = list;
    if (G.Settings.get('hideAttacks')) list = list.filter(p => !(p.friendly && p.owner === G.Game.player));
    try { drawList(ctx, L); } finally { list = all; }
  }

  function drawList(ctx, L) {
    // Draw all shadows first.
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    for (const p of list) {
      ctx.save(); ctx.globalAlpha *= G.Settings.attackAlpha(p.friendly, !!p.owner && p.owner !== G.Game.player);
      ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * 0.9, p.r * 0.38, 0, 0, 6.2832); ctx.fill();
      ctx.restore();
    }
    // Enemy shots show a red ground ring to mark a damaging threat.
    ctx.fillStyle = 'rgba(255,60,80,.35)';
    for (const p of list) {
      if (p.friendly) continue;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * 1.5, p.r * 0.6, 0, 0, 6.2832); ctx.fill();
    }
    for (const p of list) {
      const v = p.vis || G.VFX.forType('normal');
      const shape = v.proj;
      const a = p.orb ? 1 : Math.min(1, (p.life - p.t) * 4);
      let angle = 0;
      if (G.VFX.isDir(shape)) angle = p.orb ? p.oa + Math.PI / 2 : Math.atan2(p.vy, p.vx);
      else if (G.VFX.spins(shape)) angle = p.t * 9;
      G.VFX.draw(ctx, shape, v.pal, p.x, p.y - L, {
        angle, alpha: a * G.Settings.attackAlpha(p.friendly, !!p.owner && p.owner !== G.Game.player), scale: p.r >= 8 ? 1.5 : 1,
        frame: Math.floor(p.t * 12)
      });
      G.MegaGengarMove?.draw(ctx, p, a * G.Settings.attackAlpha(p.friendly, !!p.owner && p.owner !== G.Game.player));
    }
  }

  return { captureSolo() { return {list,nextId}; },
    restoreSolo(s) { ({list,nextId}=s); },  duelCheckpoint(s) { if (s) ({ list, nextId } = s); return { list, nextId }; },  clear, all, spawn, spawnOrb, clearOrbs, update, remove, draw, nearest,
           get count() { return list.length; } };
})();
