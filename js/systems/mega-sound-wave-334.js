/* Mega 334: accepted Recipe334 (CH .22, GAP .22, WT .5, five rings, radius 276, ground squash .62).
 * Each expanding ground ring hits an enemy once when its front crosses it. Origin is the cast world point;
 * movement never drags emitted rings. Damage budget is native DPS x1.10 over 3 seconds, divided into five waves.
 * Normal combat hits retain type/critical/damage-number handling. No parallel native Dragon Rage cast. */
G.MegaSoundWave334 = (() => {
  const ID = 'mega-signature-334', FLAG = 'mega334V1', N = 5, R = 276, SQ = 0.62;
  let casts = [];
  const alive = e => e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const budget = (pl, m) => m.dmg * pl.atk * 3 / (m.cd * (pl.cdMul || 1));
  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !alive(sig?.target)) return false;
    const rec = { pl, m, x: pl.x, y: pl.y, t: 0, r0: (pl.r || 12) + 6,
      damage: budget(pl, m) / N, hits: Array.from({ length: N }, () => new Set()) };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, target: sig.target, play334: rec });
    return true;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const rec of casts) {
      const prev = rec.t; rec.t += dt;
      if (rec.pl.dead) continue;
      for (let w = 0; w < N; w++) {
        const start = 0.22 + w * 0.22;
        if (rec.t < start || prev > start + 0.5) continue;
        const lo = prev <= start ? 0 : rec.r0 + (R - rec.r0) * Math.min(1, (prev - start) / 0.5);
        const hi = rec.r0 + (R - rec.r0) * Math.min(1, (rec.t - start) / 0.5);
        for (const e of G.EnemyMgr?.queryCircle?.(rec.x, rec.y, R) || []) {
          if (!alive(e) || rec.hits[w].has(e)) continue;
          const d = Math.hypot(e.x - rec.x, (e.y - rec.y) / SQ);
          if (d < lo || d > hi) continue;
          rec.hits[w].add(e); G.Combat.packHit(rec.pl, e, rec.damage, rec.m);
        }
      }
    }
    casts = casts.filter(c => !c.pl.dead && c.t < 1.6);
  }
  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; }
  G.MegaGameplay?.register({ id: ID, flag: FLAG, cast, update, clear });
  return Object.freeze({ cast, update, clear, budget, get active() { return casts.length; } });
})();
