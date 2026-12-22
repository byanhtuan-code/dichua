/* Mega 303 signature (Mega Play Rough, Mega Mawile): gameplay only; the picture is the accepted gallery recipe
 * (js/entities/mega-gallery/recipe-303.js, drawn by js/entities/mega-gallery-scene.js with the centres chosen here).
 * Reference (reports/mega-craft-mf303-20261115/RECIPE.md, accepted clip media/ours-303-q3e.mp4): two jaws fly to the two densest
 * crowd centres within 230 of the caster (crowd = enemies within 50); jaw 2 starts 0.09 s after jaw 1 and skips enemies within 49.5
 * of the first centre; each jaw bites 3 times, at 0.382 / 0.642 / 0.902 s after its own start; a bite damages every enemy inside it.
 * - Enemy anchoring: the centres are the aimed crowd (G.MegaSignatures.aim, cluster 50, reach 230) and the second densest one.
 * - World anchoring: each centre is a fixed WORLD point taken at cast; it never moves with the caster or with an enemy.
 * - Hit area = the drawn ground ring of the recipe (dots at R x 1.15 = 63.25, Y squash 0.62), nothing larger.
 * - Damage per second x1.10 of native Metal Claw (brief ADDENDUM 1): per-cast budget = signature damage (x1.10 POWER_DRAFT) x atk x
 *   DPS_WINDOW / (move cooldown x cdMul); one third per bite, at most BITES bites per enemy per cast (overlapping jaws never stack).
 * Every bite goes through G.Combat.packHit, so type, crit, run stats and damage numbers are the ordinary path.
 * The cast replaces the native Metal Claw cast for this signature (no parallel damage) while mega303V1 is exactly true. */
G.MegaPlayRough303 = (() => {
  const ID = 'mega-signature-303', FLAG = 'mega303V1';
  // DPS window: the fixed signature cadence in seconds (G.MegaSignatures.cooldownSeconds = 3). DRAFT knob for the owner.
  const DPS_WINDOW = 3.0;
  // Timeline and geometry of the accepted recipe (recipe-303.js: R = 55, FIGHT = 0.78, TB = FIGHT / 3; jaw i starts i x 0.09 s later;
  // a bite lands at 0.2 + k x TB + 0.7 x TB; ground ring r = R x 1.15 with squash 0.62).
  const R = 55, OUT = 0.2, TB = 0.78 / 3, LAG = 0.09, BITES = 3, RX = R * 1.15, RY = R * 1.15 * 0.62;
  const REACH = 230, CROWD = 50, SKIP = R * 0.9;
  let casts = [];
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  const biteAt = (i, k) => i * LAG + OUT + k * TB + 0.7 * TB;
  const inside = (c, e) => { const dx = (e.x - c.x) / RX, dy = (e.y - c.y) / RY; return dx * dx + dy * dy <= 1; };

  /* The densest crowd centre (most enemies within CROWD) among live enemies within REACH of the caster, skipping enemies within SKIP of `skip`. */
  function crowd(pl, enemies, skip) {
    const pool = enemies.filter(e => alive(e) && Math.hypot(e.x - pl.x, e.y - pl.y) <= REACH);
    let best = null, n0 = -1;
    for (const e of pool) {
      if (skip && Math.hypot(e.x - skip.x, e.y - skip.y) < SKIP) continue;
      const n = pool.reduce((c, o) => c + (Math.hypot(o.x - e.x, o.y - e.y) <= CROWD ? 1 : 0), 0);
      if (n > n0 || (n === n0 && Math.hypot(e.x - pl.x, e.y - pl.y) < Math.hypot(best.x - pl.x, best.y - pl.y))) { best = e; n0 = n; }
    }
    return best;
  }

  /* Per-cast damage budget for one enemy (all its bites together). */
  const budget = (pl, m) => m.dmg * pl.atk * DPS_WINDOW / (m.cd * (pl.cdMul || 1));

  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    const enemies = G.EnemyMgr?.all?.() || [];
    const first = alive(sig?.target) ? sig.target : crowd(pl, enemies, null);
    if (!first) return false;
    const second = crowd(pl, enemies, first);
    const c0 = { x: first.x, y: first.y };
    // No second crowd: the reference's fallback offset next to the first centre.
    const c1 = second ? { x: second.x, y: second.y } : { x: c0.x + 27.5 * Math.cos(Math.PI / 4), y: c0.y + 19.25 * Math.sin(Math.PI / 4) };
    const rec = { id: ID, pl, m, t: 0, perBite: budget(pl, m) / BITES, centres: [c0, c1], bites: [0, 0], hits: new Map() };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, target: first, play303: rec });
    return true;
  }

  function bite(rec, i) {
    const c = rec.centres[i];
    for (const e of G.EnemyMgr?.queryCircle?.(c.x, c.y, RX) || []) {
      if (!alive(e) || !inside(c, e)) continue;
      const n = rec.hits.get(e) || 0;
      if (n >= BITES) continue;                                         // overlapping jaws never exceed the per-cast budget
      rec.hits.set(e, n + 1);
      G.Combat.packHit(rec.pl, e, rec.perBite, rec.m);
    }
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || !casts.length) return;
    for (let i = casts.length - 1; i >= 0; i--) {
      const rec = casts[i];
      if (rec.pl.dead) { casts.splice(i, 1); continue; }
      rec.t += dt;
      for (let j = 0; j < 2; j++) while (rec.bites[j] < BITES && rec.t >= biteAt(j, rec.bites[j])) { bite(rec, j); rec.bites[j]++; }
      if (rec.bites[0] >= BITES && rec.bites[1] >= BITES) casts.splice(i, 1);
    }
  }

  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; }

  const api = Object.freeze({ cast, update, clear, crowd, budget, biteAt, inside,
    get active() { return casts.length; }, get dpsWindow() { return DPS_WINDOW; }, get area() { return { rx: RX, ry: RY }; } });
  G.MegaGameplay?.register({ id: ID, flag: FLAG, cast, update, clear });
  return api;
})();
