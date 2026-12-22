/* Deterministic run-local phases. Shape descriptors are consumed by native Hazards. */
G.BossEncounter122 = (() => {
  function create(region, center) {
    const cfg = G.BOSS_FINAL, t = cfg.tune, def = cfg.bosses[region];
    if (!def || !Number.isFinite(center?.x) || !Number.isFinite(center?.y)) throw TypeError('Invalid boss region or center');
    const origin = { x: center.x, y: center.y };
    let elapsed = 0, cooldown = t.firstAttack, phase = 1, serial = 0, hp = t.hp, state = 'active';
    // T040: fight-clock seconds when phases 2 and 3 began and when the boss fell (the server bounds this timeline).
    const at = { 2: null, 3: null, ko: null };
    const columns = def.mechanic === 'columns' ? [
      [-t.columnX, -t.columnY], [t.columnX, -t.columnY], [-t.columnX, t.columnBack], [t.columnX, t.columnBack]
    ].map(([x, y]) => ({ x: origin.x + x, y: origin.y + y, r: t.columnR })) : [];
    const boss = { x: origin.x, y: origin.y + t.bossY };
    const radius = () => def.mechanic === 'circle' ? Math.max(t.minRadius, t.radius - elapsed * t.shrink) : t.radius;
    function damage(n) {
      if (state !== 'active' || !Number.isFinite(n) || n <= 0) return 0;
      const dealt = Math.min(hp, n); hp -= dealt;
      phase = hp <= t.hp * t.phaseThree ? 3 : hp <= t.hp * t.phaseTwo ? 2 : 1;
      for (let p = 2; p <= phase; p++) if (at[p] === null) at[p] = elapsed;
      if (!hp) { state = 'victory'; at.ko = elapsed; }
      return dealt;
    }
    function constrain(p, from) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
      const q = { x: p.x, y: p.y }, body = Number.isFinite(p.hitR) ? Math.max(0, p.hitR) : 0;
      if (from && Number.isFinite(from.x) && Number.isFinite(from.y)) {
        const vx = q.x - from.x, vy = q.y - from.y, a = vx * vx + vy * vy;
        let first = 1;
        if (a > 0) for (const c of columns) {
          const x = from.x - c.x, y = from.y - c.y, r = c.r + body;
          const b = 2 * (x * vx + y * vy), inside = x * x + y * y - r * r;
          const discriminant = b * b - 4 * a * inside;
          if (inside < 0 || discriminant < 0) continue;
          const entry = (-b - Math.sqrt(discriminant)) / (2 * a);
          if (entry >= 0 && entry < first) first = Math.max(0, entry - t.collisionMargin / Math.sqrt(a));
        }
        q.x = from.x + vx * first; q.y = from.y + vy * first;
      }
      for (const c of columns) {
        const x = q.x - c.x, y = q.y - c.y, d = Math.hypot(x, y), limit = c.r + body;
        if (d < limit) { q.x = c.x + (d ? x / d : 1) * limit; q.y = c.y + (d ? y / d : 0) * limit; }
      }
      const x = q.x - origin.x, y = q.y - origin.y, d = Math.hypot(x, y), limit = Math.max(0, radius() - body);
      if (d > limit) { q.x = origin.x + x / d * limit; q.y = origin.y + y / d * limit; }
      return q;
    }
    function beamLength(angle) {
      let length = t.beamLength;
      for (const c of columns) {
        const x = c.x - boss.x, y = c.y - boss.y;
        const along = x * Math.cos(angle) + y * Math.sin(angle);
        const across = Math.abs(-x * Math.sin(angle) + y * Math.cos(angle)), r = c.r + t.beamWidth / 2;
        if (along >= 0 && across <= r) length = Math.min(length, Math.max(0, along - Math.sqrt(r * r - across * across)));
      }
      return length;
    }
    function attack(player) {
      const shapes = [], common = { delay: t.delay[phase - 1], dmg: t.damage[phase - 1], type: def.type, color: def.color };
      const add = h => shapes.push({ ...common, ...h });
      const zone = (x, y, r = t.zoneRadius) => add({ kind: 'zone', x, y, r });
      const beam = angle => add({ kind: 'beam', x: boss.x, y: boss.y, angle, len: beamLength(angle), w: t.beamWidth });
      const aimed = Math.atan2(player.y - boss.y, player.x - boss.x);
      if (def.mechanic === 'circle') {
        if (phase === 2) for (let i = 0; i < 4; i++) beam(aimed + i * Math.PI / 2);
        else {
          if (phase === 3) zone(boss.x, boss.y, t.novaRadius);
          const count = phase === 1 ? 3 : 5;
          for (let i = 0; i < count; i++) {
            const a = i * Math.PI * 2 / count + serial, d = i ? t.spread : 0;
            zone(player.x + Math.cos(a) * d, player.y + Math.sin(a) * d);
          }
        }
      } else if (def.mechanic === 'columns') {
        const count = phase === 1 ? 1 : phase === 2 ? 3 : 8;
        for (let i = 0; i < count; i++) beam(aimed + (phase === 3 ? i * Math.PI / 4 : (i - (count - 1) / 2) * t.fanSpread));
      } else if (def.mechanic === 'tides') {
        // Alternating shore sweeps leave a broad center route; later phases add targeted pools.
        const sign = serial % 2 ? -1 : 1;
        add({ kind: 'beam', x: origin.x - t.radius, y: origin.y + sign * t.waveOffset,
          angle: 0, len: t.radius * 2, w: t.waveWidth * phase });
        if (phase >= 2) zone(player.x, player.y);
        if (phase === 3) add({ kind: 'beam', x: origin.x + sign * t.waveOffset, y: origin.y - t.radius,
          angle: Math.PI / 2, len: t.radius * 2, w: t.waveWidth });
      } else {
        // Temporal lanes rotate between north/south and east/west with a changing safe lane.
        const vertical = serial % 2 === 0, safe = serial % 3 - 1;
        for (let i = -1; i <= 1; i++) {
          if (i === safe) continue;
          add({ kind: 'beam', x: origin.x + (vertical ? i * t.laneGap : -t.radius),
            y: origin.y + (vertical ? -t.radius : i * t.laneGap),
            angle: vertical ? Math.PI / 2 : 0, len: t.radius * 2, w: t.laneWidth });
        }
        if (phase >= 2) zone(player.x, player.y);
        if (phase === 3) zone(boss.x, boss.y, t.novaRadius);
      }
      serial++;
      return shapes;
    }
    function tick(dt, player) {
      if (state !== 'active' || !Number.isFinite(dt) || dt <= 0 || !player || player.dead) return [];
      const step = Math.min(dt, t.maxStep); elapsed += step; cooldown -= step;
      if (cooldown > 0) return [];
      cooldown = t.interval[phase - 1]; return attack(player);
    }
    function snapshot() { return { region, ...def, center: { ...origin }, boss: { ...boss },
      hp, maxHp: t.hp, phase, state, elapsed, serial, radius: radius(), columns: columns.map(c => ({ ...c })),
      phaseAt: { ...at } }; }
    return { damage, tick, constrain, snapshot, stop(reason) { if (state === 'active') state = reason; } };
  }
  return { create };
})();
