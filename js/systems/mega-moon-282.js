/* Mega 282 signature (Mega Moonblast): gameplay only; the picture is the accepted gallery art (js/entities/mega-282-scene.js draws
 * the 282 recipe, js/entities/mega-282-recipe.js, with these targets). Owner 17.11: «там был взрыв об первого врага, распадался скил
 * и наносил урон случайным целям еще кругами».
 * A cast charges for CH seconds, then the move splits into N orbs launched GAP seconds apart, each flying FLY seconds (the recipe's timeline).
 * Orb 1 lands on the FIRST enemy (the aimed nearest enemy): that impact is a normal hit. Orbs 2..N land on RANDOM enemies near the first
 * one (light bias toward groups); with no other enemy near, they land on random ground points around it. Every landing ring damages each
 * enemy inside it once (once per ring per enemy), through G.Combat.packHit, so type, crit, run stats and damage numbers are the ordinary
 * path. The cast replaces the native start-move cast for this signature (no parallel damage). Gameplay runs whatever the visual settings. */
G.MegaMoon282 = (() => {
  const ID = 'mega-signature-282';
  // DRAFT for owner playtest: split of the shared x1.10 signature budget (POWER_DRAFT). The first enemy takes IMPACT_SHARE of the move's
  // damage from the burst; each ring hit deals RING_SHARE.
  const IMPACT_SHARE = 0.70, RING_SHARE = 0.30;
  // DRAFT, owner playtest 18.11 ("add a little"): one knob, 282 per-cast damage budget x1.15. Cadence, visuals and targeting unchanged.
  const DAMAGE_BUDGET_MUL = 1.15;
  // Timeline and ring size of the accepted recipe (tools/mega-282-reference/recipe.js MN = { CH: 0.46, GAP: 0.07, FLY: 0.32 }; accepted bake R = 50.6, N = 6,
  // assets/mega-signatures/signature-282-v1.manifest.json params.recipe).
  const N = 6, CH = 0.46, GAP = 0.07, FLY = 0.32, RING_R = 50.6;
  // Split targets: enemies within SPLIT_R of the first enemy; weight 1 + GROUP_BIAS x (neighbours within GROUP_R): a light bias toward groups.
  const SPLIT_R = 200, GROUP_R = 60, GROUP_BIAS = 0.5, SCATTER_MIN = 60, SCATTER_MAX = 120, AHEAD = 140;
  let casts = [];
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  // The replacement damage path runs only with the 282 release flag exactly true (owner 17.11: withheld until the owner's OK on the video).
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega282V1 === true;
  const landAt = i => CH + i * GAP + FLY;

  /* Orbs 2..N: weighted random picks among the enemies near the first point, without repeats until the pool is used up; scatter points
     around the first point when there is no other enemy. */
  function splitTargets(first, p0, enemies, rand) {
    const pool = enemies.filter(e => alive(e) && e !== first && Math.hypot(e.x - p0.x, e.y - p0.y) <= SPLIT_R);
    const weight = e => 1 + GROUP_BIAS * pool.filter(o => o !== e && Math.hypot(o.x - e.x, o.y - e.y) <= GROUP_R).length;
    const out = [];
    let left = pool.slice();
    for (let i = 1; i < N; i++) {
      if (!pool.length) {
        const a = rand() * Math.PI * 2, d = SCATTER_MIN + rand() * (SCATTER_MAX - SCATTER_MIN);
        out.push({ target: null, at: { x: p0.x + Math.cos(a) * d, y: p0.y + Math.sin(a) * d } });
        continue;
      }
      if (!left.length) left = pool.slice();
      const ws = left.map(weight), total = ws.reduce((a, b) => a + b, 0);
      let r = rand() * total, k = 0;
      while (k < left.length - 1 && r >= ws[k]) { r -= ws[k]; k++; }
      const e = left.splice(k, 1)[0];
      out.push({ target: e, at: { x: e.x, y: e.y } });
    }
    return out;
  }

  function cast(pl, m, sig, ghost, rand = Math.random) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    const first = alive(sig?.target) ? sig.target : null;
    const p0 = first ? { x: first.x, y: first.y } : { x: pl.x + Math.cos(pl.aim || 0) * AHEAD, y: pl.y + Math.sin(pl.aim || 0) * AHEAD };
    const beams = [{ target: first, at: p0 }, ...splitTargets(first, p0, G.EnemyMgr?.all?.() || [], rand)].map((b, i) => ({ ...b, i, landed: false }));
    const rec = { id: ID, pl, m, from: { x: pl.x, y: pl.y }, beams, t: 0 };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, target: first, moon: rec });
    return true;
  }

  function land(rec, b) {
    b.landed = true;
    const amount = rec.m.dmg * rec.pl.atk * DAMAGE_BUDGET_MUL;
    if (b.i === 0 && alive(b.target)) G.Combat.packHit(rec.pl, b.target, amount * IMPACT_SHARE, rec.m);
    for (const e of G.EnemyMgr?.queryCircle?.(b.at.x, b.at.y, RING_R) || []) {
      if (!alive(e) || (b.i === 0 && e === b.target)) continue;          // the first enemy already took the burst from this orb
      G.Combat.packHit(rec.pl, e, amount * RING_SHARE, rec.m, { ring: true });
    }
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || !casts.length) return;
    for (let i = casts.length - 1; i >= 0; i--) {
      const rec = casts[i];
      if (rec.pl.dead) { casts.splice(i, 1); continue; }
      rec.t += dt;
      for (const b of rec.beams) {
        if (b.landed) continue;
        if (alive(b.target)) b.at = { x: b.target.x, y: b.target.y };   // an orb follows its enemy until it lands
        if (rec.t >= landAt(b.i)) land(rec, b);
      }
      if (rec.beams.every(b => b.landed)) casts.splice(i, 1);
    }
  }

  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; }

  return Object.freeze({ handles, cast, update, clear, splitTargets, landAt,
    get impactShare() { return IMPACT_SHARE; }, get ringShare() { return RING_SHARE; }, get damageBudgetMul() { return DAMAGE_BUDGET_MUL; }, get orbs() { return N; }, get ringRadius() { return RING_R; },
    get splitRadius() { return SPLIT_R; }, get active() { return casts.length; } });
})();
