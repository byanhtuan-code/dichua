/* Mega 65 signature (Mega Psychic): gameplay only; the picture is the accepted v16 effect (js/entities/mega-65-scene.js plays the baked
 * pack signature-65-v16-layers: caster/floor follow the caster, six zone cells keep their cast-time world points). The v16 clip has six target anchors
 * (assets/mega-signatures/signature-65-v16.json targetAnchors, clip px = world units, relative to (x, y - LIFT)); at each one a pink
 * impact zone opens (radius 38, centred 15 above the anchor) and five of them are lifted and slammed down; a pink floor disc (radius 38
 * at (0, -15)) lies under the caster. The approved ring turn translates the unchanged zone cells, without rotating their pixels.
 * Spec confirmed by MAIN 17.11 (option ii): the cast replaces the native Confusion cast (no projectile, no parallel damage); the damage
 * pieces are the drawn pieces: the floor disc hits once at 0.55 s, each zone once at its slam time (anchor 5, never lifted, at 0.55 s).
 * Every piece hits every live enemy inside it at most once per cast for the full per-cast budget through G.Combat.packHit (numbers).
 * Budget (DPS rule): the ordinary move's damage over DPS_WINDOW seconds x1.10, so an enemy kept in one piece takes x1.10 of Confusion's
 * damage per second. Inert unless G.MEGA_FLAGS.mega65C145 is exactly true (1.45; the 65 row itself is live in production). */
G.MegaPsychic65 = (() => {
  const ID = 'mega-signature-65';
  // ONE constant (DPS rule, 65): the damage-per-second window of a cast = the fixed 3 s cooldown (the 2.4 s effect ends before the next cast).
  const DPS_WINDOW = 3.0;
  const R = 38, LIFT_DY = 15, DURATION = 2.4;
  // Per-cast ceiling on one enemy (Review B 17.11, P1): at most CAP_PIECES x budget of base damage per enemy per cast, whatever piece
  // or timing (an enemy moving between the timed pieces cannot collect more). 3 = the most pieces that overlap one r-10 enemy at once.
  const CAP_PIECES = 3;
  // Pieces of the accepted v16 picture: [x, y relative to (x, y - LIFT), hit time s]. Slam = first frame (30 fps) the lift is back to 0.
  const PIECES = Object.freeze([
    Object.freeze({ name: 'floor', x: 0, y: 0, at: 0.55 }),
    Object.freeze({ name: 'zone0', x: 80, y: 30, at: 45 / 30 }), Object.freeze({ name: 'zone1', x: -75, y: -32, at: 43 / 30 }),
    Object.freeze({ name: 'zone2', x: 65, y: -45, at: 41 / 30 }), Object.freeze({ name: 'zone3', x: -65, y: 70, at: 49 / 30 }),
    Object.freeze({ name: 'zone4', x: 55, y: 75, at: 47 / 30 }), Object.freeze({ name: 'zone5', x: -100, y: 10, at: 0.55 })
  ]);
  let casts = [];
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega65C145 === true;
  /* The caster point the pieces hang from (the scene's origin): (x, y - LIFT). */
  const centre = pl => ({ x: pl.x, y: pl.y - (G.LIFT ?? 0) });
  const inPiece = (c, p, e) => Math.hypot(e.x - (c.x + p.x), e.y - (c.y + p.y - LIFT_DY)) <= R + (Number.isFinite(e.r) ? e.r : 0);
  /* True when an enemy is inside any drawn piece (the cast waits for one). */
  const inside = (c, e) => {
    if (inPiece(c, PIECES[0], e)) return true;
    const d = Math.hypot(e.x - c.x, e.y - c.y + LIFT_DY);
    return PIECES.slice(1).some(p => Math.abs(d - Math.hypot(p.x, p.y)) <= R + (Number.isFinite(e.r) ? e.r : 0));
  };
  // Turn anchor positions only: upright crops retain the accepted pixels (enemy-bound zones then move to their enemy, see bind).
  const turn = (p, angle) => ({ ...p, x: p.x * Math.cos(angle) - p.y * Math.sin(angle), y: p.x * Math.sin(angle) + p.y * Math.cos(angle) });
  function layout(pl, enemies) {
    const c = centre(pl), live = (enemies || []).filter(e => alive(e) && inside(c, e));
    let angle = 0, best = -1;
    const candidates = [0];
    for (const e of live) for (const p of PIECES.slice(1)) candidates.push(Math.atan2(e.y - c.y + LIFT_DY, e.x - c.x) - Math.atan2(p.y, p.x));
    for (const candidate of candidates) {
      const zones = PIECES.slice(1).map(p => turn(p, candidate));
      const hits = live.filter(e => zones.some(p => inPiece(c, p, e))).length;
      if (hits > best) { best = hits; angle = candidate; }
    }
    const plan = { centre: c, angle, pieces: PIECES.map((p, i) => i ? (t => ({ ...t, rx: t.x, ry: t.y, target: null, targetId: null }))(turn(p, angle)) : p) };
    bind(plan, enemies);
    return plan;
  }
  // Enemy binding (owner demo, 18.11): each ring zone locks onto a distinct live enemy, nearest first, follows it until its slam and
  // reselects the nearest free live enemy when its own dies. A zone with no enemy left keeps its turned ring point (the fallback).
  const TARGET_RANGE = 220;
  const free = (plan, e) => !plan.pieces.some(p => p.target === e);
  function nearestFree(plan, enemies) {
    const c = plan.centre;
    let best = null, bd = Infinity;
    for (const e of enemies || []) {
      if (!alive(e) || !free(plan, e)) continue;
      const d = Math.hypot(e.x - c.x, e.y - c.y);
      if (d <= TARGET_RANGE && d < bd) { bd = d; best = e; }
    }
    return best;
  }
  function bind(plan, enemies, done) {
    const roster = new Set(enemies || []);
    for (let i = 1; i < plan.pieces.length; i++) {
      const p = plan.pieces[i];
      if (done?.has(i)) continue;
      // unbind dead, non-finite or despawned targets (stash/restore can drop an enemy from the roster without marking it dead)
      if (p.target && (!alive(p.target) || !roster.has(p.target))) { p.target = null; p.targetId = null; }
      if (!p.target) { const e = nearestFree(plan, enemies); if (e) { p.target = e; p.targetId = e.id ?? null; } }
      if (p.target) { p.x = p.target.x - plan.centre.x; p.y = p.target.y - plan.centre.y + LIFT_DY; }
      else { p.x = p.rx; p.y = p.ry; }                                         // fallback: back to the turned ring point
    }
  }
  const within = (pl, enemies) => { const c = centre(pl); return (enemies || []).filter(e => alive(e) && inside(c, e)); };
  const budget = (pl, m) => m.dmg * pl.atk * DPS_WINDOW / Math.max(0.05, m.cd * (Number.isFinite(pl.cdMul) ? pl.cdMul : 1));

  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    const plan = layout(pl, G.EnemyMgr?.all?.());
    casts.push({ id: ID, pl, m, plan, t: 0, done: new Set(), dealt: new Map() });       // dealt: base damage sent to each enemy this cast
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, target: sig?.target || null, x: sig?.x, y: sig?.y, psychicLayout: plan });
    return true;
  }

  function strike(rec) {
    const c = centre(rec.pl);
    for (let i = 0; i < PIECES.length; i++) {
      const p = rec.plan.pieces[i], anchor = i ? rec.plan.centre : c;
      if (rec.done.has(i) || rec.t < p.at) continue;
      rec.done.add(i);
      const amount = budget(rec.pl, rec.m), cap = CAP_PIECES * amount;
      // once per piece per enemy: each piece is checked once, at its own time; the per-cast accumulator clamps the enemy's total at cap
      for (const e of G.EnemyMgr?.all?.() || []) {
        if (!alive(e) || !inPiece(anchor, p, e)) continue;
        const sent = rec.dealt.get(e) || 0, give = Math.min(amount, cap - sent);
        if (!(give > 0)) continue;
        rec.dealt.set(e, sent + give);
        G.Combat.packHit(rec.pl, e, give, rec.m, { piece: p.name });
      }
    }
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || !casts.length) return;
    for (let i = casts.length - 1; i >= 0; i--) {
      const rec = casts[i];
      if (rec.pl.dead) { casts.splice(i, 1); continue; }
      rec.t += dt;
      bind(rec.plan, G.EnemyMgr?.all?.(), rec.done);
      strike(rec);
      if (rec.done.size >= PIECES.length || rec.t >= DURATION) casts.splice(i, 1);
    }
  }

  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; }

  return Object.freeze({ handles, cast, update, clear, centre, inside, within, budget, layout, bind, targetRange: TARGET_RANGE, pieces: PIECES, radius: R, capPieces: CAP_PIECES,
    get dpsWindow() { return DPS_WINDOW; }, get active() { return casts.length; } });
})();
