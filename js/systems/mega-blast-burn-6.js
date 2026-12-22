G.MegaBlastBurn6 = (() => {
  const ID = 'mega-signature-6', FLAG = 'mega6C145';
  const REACH = 300, CLUSTER_RADIUS = 90, MAX_MARKS = 5;
  const FIRST_ERUPTION = 0.9, ERUPTION_GAP = 0.008, PRESENTATION_DURATION = 3.5;
  const SCAR_RADIUS = 41, SCAR_SQUASH = 0.62;
  let active = [], remainder = new WeakMap();
  const on = () => G.MEGA_FLAGS?.[FLAG] === true;
  const alive = enemy => !!enemy && !enemy.dead && !enemy.remote && Number.isFinite(enemy.x) && Number.isFinite(enemy.y);
  const distance = (from, to) => Math.hypot(to.x - from.x, to.y - from.y);

  function aim(player, enemies) {
    const nearby = (enemies || []).filter(enemy => alive(enemy) && distance(player, enemy) < REACH).sort((a, b) => distance(player, a) - distance(player, b));
    let cluster = [], target = null;
    for (const candidate of nearby) {
      const neighbors = nearby.filter(enemy => distance(candidate, enemy) <= CLUSTER_RADIUS);
      if (neighbors.length > cluster.length) { cluster = neighbors; target = candidate; }
    }
    if (!target) return null;
    const marks = [...cluster, ...nearby.filter(enemy => !cluster.includes(enemy))].slice(0, MAX_MARKS);
    const x = cluster.reduce((sum, enemy) => sum + enemy.x, 0) / cluster.length;
    const y = cluster.reduce((sum, enemy) => sum + enemy.y, 0) / cluster.length;
    return { target, x, y, marks, angle: Math.atan2(y - player.y, x - player.x) };
  }

  function cast(owner, move, signatureAim, ghost) {
    if (!on() || ghost || move?.megaSignature !== ID || !owner || owner.dead || owner.remote || !signatureAim?.marks?.length) return false;
    const origin = { x: owner.x, y: owner.y - (G.LIFT ?? 0) + 24 };
    const targets = signatureAim.marks.map(enemy => ({ enemy, x: enemy.x, y: enemy.y })).sort((a, b) => distance(origin, a) - distance(origin, b));
    const budget = move.dmg * owner.atk * Math.max(1, move.count | 0) * G.MegaSignatures.cooldownSeconds / Math.max(0.05, move.cd * owner.cdMul);
    const wanted = budget + (remainder.get(owner) || 0), amount = Math.round(wanted);
    remainder.set(owner, wanted - amount);
    const record = { owner, move, origin, targets, orderedTargets: true, amount, time: 0, next: 0, hit: new Set() };
    active.push(record);
    G.MegaSignatureFX?.cast(owner, move, { blastBurn: record });
    return true;
  }

  function contains(mark, enemy) {
    const x = Math.round(mark.x), y = Math.round(mark.y);
    const vertical = SCAR_RADIUS * SCAR_SQUASH;
    const firstRow = -Math.floor(vertical / 2) * 2;
    const radius = Math.max(0, enemy.r || 0), dx = enemy.x - x, dy = enemy.y - y;
    if (Math.abs(dx) > SCAR_RADIUS + radius || Math.abs(dy) > vertical + radius + 2) return false;
    for (let row = firstRow; row < vertical; row += 2) {
      const width = Math.round(SCAR_RADIUS * Math.sqrt(Math.max(0, 1 - ((row + 1) / vertical) ** 2)));
      const horizontal = Math.max(Math.abs(dx) - width, 0);
      const verticalGap = Math.max(row - dy, dy - row - 2, 0);
      if (width > 0 && horizontal * horizontal + verticalGap * verticalGap <= radius * radius) return true;
    }
    return false;
  }

  function update(dt) {
    if (!on()) { clear(); return; }
    if (!Number.isFinite(dt) || dt < 0 || !active.length) return;
    for (const record of active) {
      const { owner, move, targets, hit } = record;
      if (owner.dead || owner.visualDisposed) continue;
      record.time += dt;
      for (const mark of targets.slice(record.next)) {
        if (!alive(mark.enemy)) continue;
        mark.x = Math.round(mark.enemy.x);
        mark.y = Math.round(mark.enemy.y);
      }
      while (record.next < targets.length && record.time + 1e-9 >= FIRST_ERUPTION + record.next * ERUPTION_GAP) {
        const mark = targets[record.next++];
        for (const enemy of G.EnemyMgr?.all?.() || []) {
          if (!alive(enemy) || hit.has(enemy) || !contains(mark, enemy)) continue;
          hit.add(enemy);
          if (record.amount > 0) G.Combat.packHit(owner, enemy, record.amount, move, { blastBurn: true, damageLimit: Infinity });
        }
      }
    }
    active = active.filter(record => !record.owner.dead && !record.owner.visualDisposed && record.time < PRESENTATION_DURATION);
  }

  function clear(owner) {
    active = owner ? active.filter(record => record.owner !== owner) : [];
    if (owner) remainder.delete(owner); else remainder = new WeakMap();
  }

  return Object.freeze({ id: ID, flag: FLAG, cast, aim, update, clear, has: record => active.includes(record) });
})();
G.MegaGameplay.register(G.MegaBlastBurn6);
