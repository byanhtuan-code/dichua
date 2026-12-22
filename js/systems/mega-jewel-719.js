/* Mega 719: the accepted nine-jewel recipe, with real enemy-directed impacts instead of parallel native Rock Throw.
 * Live flight endpoints track enemies; each landed jewel, crater and its particles stay fixed in cast-local world space.
 * The release flag remains OFF. Timing, palette and shapes are the existing recipe; only the gameplay binding is added. */
G.MegaJewel719 = (() => {
  // The accepted bake (9591a794 tools/mega-719-reference/bake.html) scales this world-unit recipe by camera K=3.2.
  // Do not divide the recipe by 3.2 again: the old generic wrapper made the accepted artwork three times too small.
  const ID = 'mega-signature-719', CADENCE = 3, K = 1, N = 9, FPS = 30, FRAMES = 132;
  let active = [], remainder = new WeakMap();
  const alive = e => !!e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const enemies = () => (G.EnemyMgr?.all?.() || []).filter(alive);
  const nearest = (p, list) => list.reduce((best, e) => !best || Math.hypot(e.x - p.x, e.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? e : best, null);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega719V1 === true;
  const budget = (pl, m) => m.dmg * pl.atk * Math.max(1, m.count | 0) * CADENCE / Math.max(0.05, m.cd * pl.cdMul);
  function cast(pl, m, aim, ghost) {
    if (ghost || !pl || pl.dead || !alive(aim?.target)) return false;
    const origin = { x: pl.x, y: pl.y }, pool = enemies().filter(e => Math.hypot(e.x - pl.x, e.y - pl.y) <= 520)
      .sort((a, b) => Math.hypot(a.x - pl.x, a.y - pl.y) - Math.hypot(b.x - pl.x, b.y - pl.y));
    const targets = Array.from({ length: N }, (_, i) => pool[i % pool.length] || aim.target);
    const wanted = budget(pl, m) + (remainder.get(pl) || 0), amount = Math.round(wanted);
    remainder.set(pl, wanted - amount);
    const rec = { owner: pl, move: m, origin, targets, time: 0, amount, landed: new Set(), sim: null };
    rec.sim = window.CrystalRainRecipe.simulate({ fps: FPS, frames: FRAMES, seed: 719, N, HR: 18.4, rO: 42.16,
      bodyH: 24, a0: 1.42, dir: -1, live: true, targetPoint(i) {
        if (!alive(targets[i])) targets[i] = nearest(origin, enemies());
        const e = targets[i];
        return e ? { x: (e.x - origin.x) * K, y: (e.y - origin.y) * K } : null;
      } });
    rec.sim.advance();
    active.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, record: rec });
    return true;
  }
  function touches(rect, rec, e) {
    const x = (e.x - rec.origin.x) * K, y = (e.y - rec.origin.y) * K, r = Math.max(0, e.r || 0) * K;
    const dx = x - Math.max(rect[0], Math.min(rect[0] + rect[2], x));
    const dy = y - Math.max(rect[1], Math.min(rect[1] + rect[3], y));
    return dx * dx + dy * dy <= r * r;
  }
  function impact(rec, n, i) {
    const mask = window.CrystalRainRecipe.impactRects(rec.sim, n, i);
    const amount = Math.round(rec.amount * (i + 1) / N) - Math.round(rec.amount * i / N);
    for (const e of enemies()) if (mask.some(rect => touches(rect, rec, e))) G.Combat.packHit(rec.owner, e, amount, rec.move, { tick: i });
    rec.landed.add(i);
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (G.MEGA_FLAGS?.mega719V1 !== true) { clear(); return; }
    for (const rec of active) {
      if (rec.owner.dead || rec.owner.visualDisposed) continue;
      rec.time += dt;
      const end = Math.min(FRAMES - 1, Math.floor((rec.time + 1e-9) * FPS));
      while (rec.sim.frames.length <= end) {
        const f = rec.sim.advance(), n = rec.sim.frames.length - 1;
        for (const c of f.cs) if (c.land && !rec.landed.has(c.i)) impact(rec, n, c.i);
      }
    }
    active = active.filter(rec => !rec.owner.dead && !rec.owner.visualDisposed && rec.time < FRAMES / FPS);
  }
  function clear(owner) {
    active = owner ? active.filter(rec => rec.owner !== owner) : [];
    if (owner) remainder.delete(owner); else remainder = new WeakMap();
  }
  return Object.freeze({ handles, cast, update, clear, budget, get active() { return active; }, get scale() { return K; }, get cadence() { return CADENCE; } });
})();
