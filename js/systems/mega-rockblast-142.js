/* Mega 142 gameplay. Accepted craft-v3 paint is reused by Mega142Recipe; only targets, world coordinates and damage are live.
 * Owner 17 November: fixed 3 s cadence, native DPS x1.10, nearest-enemy projectiles, stationary impact marks (ADDENDUM 1/2/3).
 * Seven rocks launch 0.08 s apart at 420 u/s and bounce to at most three distinct enemies, speed x0.86 and damage x0.85 per bounce.
 * New gameplay is OFF unless mega142C145 is exactly true. The existing visual flag and every other form remain unchanged. */
G.MegaRockBlast142 = (() => {
  const ID = 'mega-signature-142', COUNT = 7, GAP = 0.08, SPEED = 420, REACH = 320, BOUNCE = 180;
  const POWER_DRAFT = 1; // One per-form run-parity knob; no tuning until the ordinary-play comparison.
  const MAPS = ['A', 'B', 'C'], EVENTS = ['puffs', 'chips', 'sparks', 'stars'];
  let casts = [];
  const live = e => !!e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega142C145 === true;
  function nearest(x, y, enemies, range, seen) {
    return (enemies || []).filter(e => live(e) && !seen?.has(e) && Math.hypot(e.x - x, e.y - y) <= range)
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
  }
  function aim(pl, enemies) {
    const target = nearest(pl.x, pl.y, enemies, REACH)[0];
    return target ? { angle: Math.atan2(target.y - pl.y, target.x - pl.x), target, x: target.x, y: target.y } : null;
  }
  const cadenceScale = (pl, m) => 3 / Math.max(0.05, m.cd * pl.cdMul);
  function emit(rec, kind, x, y, last = false) {
    if (!G.Mega142Recipe) return;
    const ev = G.Mega142Recipe.event(kind, rec.t, x, y, 142 + rec.eventN++, last);
    if (kind === 'hit' && rec.impactN++ % 3 !== 0) ev.stars = [];
    for (const key of EVENTS) rec.ev[key].push(...ev[key]);
  }
  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !Number.isFinite(pl.x) || !Number.isFinite(pl.y)) return false;
    const target = aim(pl, G.EnemyMgr?.all?.());
    if (!target) return false;
    casts.push({ pl, m, t: 0, damage: m.dmg * pl.atk * cadenceScale(pl, m) * (m.count || 1) / COUNT * POWER_DRAFT,
      rocks: Array.from({ length: COUNT }, (_, i) => ({ i, map: MAPS[i % 3], wait: i * GAP, seen: new Set(), hops: 0,
        x: pl.x, y: pl.y, rot: i, trail: 0, history: [], active: false, done: false })),
      ev: { rocks: [], puffs: [], chips: [], sparks: [], stars: [] }, eventN: 0, impactN: 0, impacts: [] });
    return true;
  }
  // Collision against the actual 2x accepted glyph pixels, in the same rounded centre and rotation as its drawing.
  function touches(rock, enemy) {
    const rows = G.Mega142Recipe?.maps[rock.map];
    if (!rows) return false;
    const dx = enemy.x - Math.round(rock.x), dy = enemy.y - Math.round(rock.airY ?? rock.y);
    const co = Math.cos(rock.rot), si = Math.sin(rock.rot), x = (dx * co + dy * si) / 2, y = (-dx * si + dy * co) / 2;
    const radius = Math.max(0, enemy.r || 0) / 2, w = rows[0].length, h = rows.length;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (rows[j][i] !== '.') {
      const px = Math.max(i - w / 2 - x, 0, x - (i + 1 - w / 2));
      const py = Math.max(j - h / 2 - y, 0, y - (j + 1 - h / 2));
      if (px * px + py * py <= radius * radius) return true;
    }
    return false;
  }
  function select(rock, enemies) {
    const near = nearest(rock.x, rock.y, enemies, rock.hops ? BOUNCE : REACH, rock.seen).slice(0, rock.hops ? 3 : 1);
    return near.length ? near[(rock.i + rock.hops) % near.length] : null;
  }
  function finish(rec, rock) { rock.done = true; rock.active = false; emit(rec, 'hit', rock.x, rock.y, true); }
  function step(rec, dt) {
    const enemies = G.EnemyMgr?.all?.() || [];
    for (const rock of rec.rocks) {
      if (rock.done || rec.t < rock.wait) continue;
      if (!rock.active) {
        const target = aim(rec.pl, enemies);
        if (!target) { rock.done = true; continue; }
        rock.active = true; rock.born = rec.t; rock.target = target.target;
        rock.x = rec.pl.x + Math.cos(target.angle) * 14; rock.y = rec.pl.y + Math.sin(target.angle) * 14;
        rock.legLength = Math.hypot(rock.target.x - rock.x, rock.target.y - rock.y);
        emit(rec, 'launch', rock.x, rock.y);
      }
      if (rec.t - rock.born >= 4) { finish(rec, rock); continue; }
      if (!live(rock.target) || rock.seen.has(rock.target)) rock.target = select(rock, enemies);
      if (!rock.target) { finish(rec, rock); continue; }
      const dx = rock.target.x - rock.x, dy = rock.target.y - rock.y, d = Math.hypot(dx, dy);
      const travel = Math.min(d, SPEED * (rock.hops ? 0.86 : 1) * dt);
      if (d > 0) { rock.x += dx / d * travel; rock.y += dy / d * travel; }
      const progress = 1 - Math.min(1, Math.hypot(rock.target.x - rock.x, rock.target.y - rock.y) / Math.max(1e-6, rock.legLength));
      rock.airY = rock.y - (rock.hops ? Math.sin(progress * Math.PI) * Math.min(26, 8 + rock.legLength * 0.16) : 0);
      rock.rot += (rock.i % 2 ? 1 : -1) * 15 * dt;
      rock.history.push([rec.t, rock.x, rock.airY, rock.rot]);
      rock.history = rock.history.filter(q => rec.t - q[0] <= 4 / 60 + 1e-8);
      rock.trail += travel;
      if (rock.trail >= 16) { rock.trail %= 16; emit(rec, 'trail', rock.x, rock.y); }
      const enemy = enemies.find(e => live(e) && !rock.seen.has(e) && touches(rock, e));
      if (!enemy) continue;
      rock.seen.add(enemy);
      G.Combat.packHit(rec.pl, enemy, rec.damage * Math.pow(0.85, rock.hops), rec.m, { rock: rock.i, bounce: rock.hops });
      rec.impacts.push(Object.freeze({ x: rock.x, y: rock.y, t: rec.t }));
      rock.hops++;
      rock.target = rock.hops < 3 ? select(rock, enemies) : null;
      if (rock.target) rock.legLength = Math.hypot(rock.target.x - rock.x, rock.target.y - rock.y);
      emit(rec, 'hit', rock.x, rock.y, !rock.target);
      if (!rock.target) { rock.done = true; rock.active = false; }
    }
  }
  function update(dt) {
    if (G.MEGA_FLAGS?.mega142C145 !== true) { clear(); return; }
    if (!Number.isFinite(dt) || dt <= 0) return;
    // Substeps keep the drawn glyph collision from skipping small enemies on a long frame.
    for (let left = dt; left > 1e-9;) {
      const part = Math.min(left, 1 / 120); left -= part;
      for (const rec of casts) { rec.t += part; step(rec, part); }
    }
    for (const rec of casts) for (const key of EVENTS) rec.ev[key] = rec.ev[key].filter(q => rec.t - q.t < (q.life || 0.2));
    casts = casts.filter(rec => rec.rocks.some(r => !r.done) || EVENTS.some(k => rec.ev[k].length));
  }
  function draw(ctx) {
    const opacity = Math.max(0, Math.min(1, G.Settings?.attackAlpha?.(true) ?? 1));
    if (!G.Mega142Recipe || G.Settings?.get('hideAttacks') || opacity <= 0) return;
    for (const rec of casts) {
      rec.ev.rocks = rec.rocks.filter(r => r.active && !r.done).map(r => ({ map: r.map, sample: () => ({
        sx: r.x, sy: r.y, x: r.x, y: r.airY ?? r.y, rot: r.rot, hop: r.hops > 0,
        hist: [4, 3, 2, 1].map(j => r.history.findLast(q => q[0] <= rec.t - j / 60 + 1e-8)).filter(Boolean).map(q => [q[1], q[2], q[3]]) }) }));
      ctx.save();
      try {
        ctx.translate(0, -(G.LIFT || 0));
        const factor = ctx.globalAlpha * opacity;
        const paint = factor === 1 ? ctx : new Proxy(ctx, {
          get(target, key) { if (key === 'globalAlpha') return target.globalAlpha / factor; const value = target[key]; return typeof value === 'function' ? value.bind(target) : value; },
          set(target, key, value) { target[key] = key === 'globalAlpha' ? value * factor : value; return true; }
        });
        G.Mega142Recipe.drawFrame(paint, rec.ev, rec.t * 60, 60);
      }
      finally { ctx.restore(); }
    }
  }
  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; }
  return Object.freeze({ handles, aim, cast, update, draw, clear, touches, cadenceScale,
    get active() { return casts; }, get power() { return POWER_DRAFT; } });
})();
G.MegaGameplay?.register({ id: 'mega-signature-142', flag: 'mega142C145', ...G.MegaRockBlast142 });
