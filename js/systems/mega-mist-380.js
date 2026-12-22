/* Mega 380 signature (Mega Mist Ball): gameplay only; the picture is the accepted gallery art (js/entities/mega-380-scene.js draws the
 * recipe js/entities/mega-380-recipe.js with these balls). Owner 17.11: the Mega move casts on a fixed 3 s cooldown, aims at the nearest
 * enemy and follows it (projectile), every damaging piece deals real damage through the normal hit path.
 * Reference (accepted gallery clip, reports/mega-craft-mf380-20261115): three mist balls charge at the caster's body edge (CH 0.24 s, one
 * every GAP 0.16 s), fly to their enemies and burst there into a mist disc (radius R x 0.95 on the ground, drawn flat by SQ) with a
 * shock ring, cracks, puffs and feathers. The drawn burst is the damaging piece: every live enemy whose centre is inside the drawn
 * mist ellipse takes the burst once. The cast replaces the native start-move cast for this signature (no parallel damage).
 * DPS rule (owner addendum 17.11): an enemy kept inside the mist takes x1.10 of the base move's damage per second. The signature
 * copy already carries x1.10 (G.MegaSignatures.power); the cast comes every SIGNATURE_CD_SECONDS, the base move every its own cd, so
 * one cast deals CAST_K = SIGNATURE_CD_SECONDS / native cooldown times the move damage to an enemy inside (Dragon Rage: cd 1.0, K = 3).
 * Learned cooldown upgrades and the player's cooldown multiplier remain part of the native DPS comparison. The
 * three balls share that budget per enemy (an enemy inside two mists takes the budget once, never more per cast). Gameplay runs whatever
 * the visual settings. */
G.MegaMist380 = (() => {
  const ID = 'mega-signature-380';
  // Timeline and geometry of the accepted recipe (js/entities/mega-380-recipe.js, cfg R / bodyH / pr of the accepted bake).
  const N = 3, CH = 0.24, GAP = 0.16, SQ = 0.62, R = 70, BODY_H = 28, PR = 12, BURST_DX = -12.5, STEP = 1 / 60;
  // Flight: the clip's ball paths cover about 100-130 world units in 0.15-0.2 s; a ball homes on its enemy and bursts on touch.
  // DRAFT knobs for the owner: SPEED, BURST_SHARE (share of the per-cast budget one burst deals to an enemy inside it).
  const SPEED = 560, TOUCH = 9, MAXT = 1.6, TG_R = 260, AHEAD = 140, LINGER = 1.3, BURST_SHARE = 1;
  // Drawn mist ellipse of the burst (recipe: disc(bx, by, R x 0.95) flattened by SQ).
  const HIT_RX = R * 0.95, HIT_RY = HIT_RX * SQ;
  let casts = [];
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  // The replacement damage path runs only with the 380 release flag exactly true (flag OFF until the owner's OK).
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega380V1 === true;
  // Per-cast damage factor against the base move's damage per second: cast cadence / base cooldown.
  const castK = (move, player) => {
    const base = G.Moves?.BY_ID?.[G.MegaSignatures?.byId?.(ID)?.baseMoveId];
    const nativeCd = (move?.cd > 0 ? move.cd : base?.cd > 0 ? base.cd : 1) * (player?.cdMul > 0 ? player.cdMul : 1);
    return (G.MegaSignatures?.cooldownSeconds ?? 3) / Math.max(0.05, nativeCd);
  };
  const nearest = (list, x, y, maxD, skip) => {
    let best = null, bd = maxD;
    for (const e of list) { if (!alive(e) || (skip && skip.has(e))) continue; const d = Math.hypot(e.x - x, e.y - y); if (d <= bd) { bd = d; best = e; } }
    return best;
  };

  /* Targets of the three balls: the aimed (nearest) enemy first, then the next nearest enemies in reach, distinct while enough exist. */
  function pickTargets(pl, first, enemies) {
    const out = [], used = new Set();
    let t = alive(first) ? first : nearest(enemies, pl.x, pl.y, TG_R);
    for (let i = 0; i < N; i++) {
      if (!t) t = out.length ? out[0] : null;
      out.push(t); if (t) used.add(t);
      t = nearest(enemies, pl.x, pl.y, TG_R, used);
    }
    return out;
  }

  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    const enemies = G.EnemyMgr?.all?.() || [];
    const targets = pickTargets(pl, sig?.target, enemies);
    const balls = targets.map((target, i) => {
      const aim = target ? Math.atan2(target.y - pl.y, target.x - pl.x) : (pl.aim || 0);
      return { i, wait: i * GAP, a: aim, target, pts: null, steps: 0, expected: 2, burstT: Infinity, done: false, center: null };
    });
    const rec = { id: ID, pl, m, from: { x: pl.x, y: pl.y }, balls, t: 0, over: false, dealt: new Map(), lastBurstAt: 0 };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, target: sig?.target || null, mist: rec });
    return true;
  }

  function launch(rec, b) {
    const pl = rec.pl, sx = pl.x + Math.cos(b.a) * (PR + 6), sy = pl.y + Math.sin(b.a) * (PR + 6) * SQ;
    b.pts = [{ x: sx, y: sy }];
    const to = alive(b.target) ? b.target : { x: pl.x + Math.cos(b.a) * AHEAD, y: pl.y + Math.sin(b.a) * AHEAD };
    b.expected = Math.max(3, Math.ceil(Math.hypot(to.x - sx, to.y - sy) / (SPEED * STEP)) + 1);   // for the recipe's rising height only
    if (!alive(b.target)) b.free = to;
  }

  function burst(rec, b, p) {
    b.done = true;
    // the recipe draws the burst BURST_DX left of the last path point: the last point sits so that the burst is centred on p
    b.pts[b.pts.length - 1] = { x: p.x - BURST_DX, y: p.y };
    b.burstT = (b.pts.length - 1) * STEP;
    b.center = { x: p.x, y: p.y };
    rec.lastBurstAt = Math.max(rec.lastBurstAt, b.wait + CH + b.burstT);
    const amount = rec.m.dmg * rec.pl.atk * castK(rec.m, rec.pl) * BURST_SHARE;
    for (const e of G.EnemyMgr?.queryCircle?.(p.x, p.y, HIT_RX + 40) || []) {
      if (!alive(e)) continue;
      const u = (e.x - p.x) / HIT_RX, v = (e.y - p.y) / HIT_RY;
      if (u * u + v * v > 1) continue;                                   // hit area = the drawn mist ellipse
      const give = amount - (rec.dealt.get(e) || 0);                      // one budget per enemy and cast
      if (give <= 1e-6) continue;
      rec.dealt.set(e, (rec.dealt.get(e) || 0) + give);
      G.Combat.packHit(rec.pl, e, give, rec.m, { mist: true });
    }
  }

  function advance(rec, b) {
    const last = b.pts[b.pts.length - 1];
    if (!alive(b.target) && !b.free) b.target = nearest(G.EnemyMgr?.all?.() || [], last.x, last.y, TG_R);   // the enemy died: take the nearest other one
    const to = alive(b.target) ? b.target : b.free;
    if (!to) { burst(rec, b, last); return; }
    const dx = to.x - last.x, dy = to.y - last.y, d = Math.hypot(dx, dy), reach = TOUCH + (alive(b.target) ? (b.target.r || 0) * 0.5 : 0);
    if (d <= reach || (b.steps + 1) * STEP >= MAXT) { burst(rec, b, alive(b.target) ? { x: b.target.x, y: b.target.y } : { x: last.x, y: last.y }); return; }
    const k = Math.min(1, SPEED * STEP / d);
    b.pts.push({ x: last.x + dx * k, y: last.y + dy * k });
    b.steps++;
    if (k >= 1 && !alive(b.target)) burst(rec, b, b.pts[b.pts.length - 1]);
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || !casts.length) return;
    for (let i = casts.length - 1; i >= 0; i--) {
      const rec = casts[i];
      if (rec.pl.dead) { rec.over = true; casts.splice(i, 1); continue; }
      rec.t += dt;
      for (const b of rec.balls) {
        if (b.done || rec.t < b.wait + CH) continue;
        if (!b.pts) launch(rec, b);
        const want = Math.floor((rec.t - b.wait - CH) / STEP + 1e-9);
        while (!b.done && b.steps < want) advance(rec, b);
      }
      if (rec.balls.every(b => b.done) && rec.t >= rec.lastBurstAt + LINGER) { rec.over = true; casts.splice(i, 1); }
    }
  }

  function clear(owner) { for (const c of casts) if (!owner || c.pl === owner) c.over = true; casts = owner ? casts.filter(c => c.pl !== owner) : []; }

  return Object.freeze({ handles, cast, update, clear, pickTargets, castK,
    get balls() { return N; }, get hitRadiusX() { return HIT_RX; }, get hitRadiusY() { return HIT_RY; }, get active() { return casts.length; },
    get geometry() { return Object.freeze({ R, BODY_H, PR, SQ, BURST_DX, CH, GAP }); } });
})();
