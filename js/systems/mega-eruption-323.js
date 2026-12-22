/* Mega 323 signature (Mega Eruption): gameplay only; the picture is the accepted gallery art (r7v41, owner-accepted r7v40 14.11:
 * js/entities/mega-323-scene.js draws js/entities/mega-323-fx.js). Owner 17.11 spec for every Mega signature: fixed 3 s cooldown, aim by
 * type, damage like a strong ordinary move (x1.10) with visible numbers, every damaging visual piece deals real damage.
 * The accepted reference (gallery 323, mg-erupcion) is ONE crater that erupts on a group of enemies away from the caster; every enemy on
 * the crater shows a number when it lands (REF f72) and a second, twice as large one 0.15 s later (REF f81); the dotted rings and the
 * orbit ellipses are decoration (the effect source says so: "never a damage radius").
 * So a cast replaces the native start-move cast (Ember: no projectile, no parallel damage): one crater on the densest group (the area aim),
 * fixed on the ground; at each tick every live enemy inside the drawn crater takes its share of the cast budget through G.Combat.packHit,
 * so type, crit, run stats and damage numbers are the ordinary path. The scene gets that single crater point and no printed numbers
 * (damage 0), so every number on screen is a real hit. Gameplay runs whatever the visual settings.
 * Inert unless G.MEGA_FLAGS.mega323V1 is exactly true (1.45 rollout, one form at a time after the owner's OK). */
G.MegaEruption323 = (() => {
  const ID = 'mega-signature-323';
  // DRAFT for owner playtest: hit times in seconds after the cast and the share of the cast budget each one deals. The scene lands its
  // crater at 0.30 s (mega-323-fx.js nodes[0]: 0.30 + i x 0.07, white flash 0.30-0.52 s); REF shows the second wave 9 frames (0.15 s)
  // after the first, with numbers twice the first ones (109 then 218), hence the 1 : 2 split.
  const TICKS = Object.freeze([0.30, 0.45]), SHARES = Object.freeze([1 / 3, 2 / 3]);
  // Damage per second (MAIN addendum 17.11 15:25): an enemy kept on the crater takes x1.10 of the base move's damage per second. One cast
  // deals what the ordinary move deals over DPS_WINDOW seconds (the fixed 3 s signature cooldown; the scene lasts 2.6 s, so it never forces
  // a longer wait), x1.10 (the signature damage already carries POWER_DRAFT). One per-form constant.
  const DPS_WINDOW = 3;
  // Ember's effective projectile count includes its learned upgrades and the player's extra-projectile stats. Preserve that native
  // per-cast hit budget when replacing the projectiles, rather than reducing a multi-projectile Ember to one projectile's damage.
  const budget = (pl, m) => m.dmg * pl.atk * Math.max(1, m.count | 0) * DPS_WINDOW / Math.max(0.05, m.cd * (Number.isFinite(pl.cdMul) ? pl.cdMul : 1));
  // Drawn crater in world units: the dark ring sprite blast-ring-dark-brown-96x56 (alpha bounds 96 x 55 art px) at AP 6.4 x PK 0.765 canvas
  // px per art px, canvas at K = 3.2 px per world unit; centre = target - RY_FX x 0.12 / K (mega-323-fx.js p.y = n.p.y - RY*.12, RY = 38 x 3.6).
  const PX = 6.4 * 0.765 / 3.2, RX = 48 * PX, RY = 27.5 * PX, CENTRE_DY = -38 * 3.6 * 0.12 / 3.2;
  let casts = [];
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega323V1 === true;
  const centre = p => ({ x: p.x, y: p.y + CENTRE_DY });
  /* True when an enemy's ground point (or its body circle) reaches inside the crater ellipse centred at c. */
  function inside(c, e) {
    const r = Number.isFinite(e.r) ? e.r : 0, dx = (e.x - c.x) / (RX + r), dy = (e.y - c.y) / (RY + r);
    return dx * dx + dy * dy <= 1;
  }
  const within = (at, enemies) => { const c = centre(at); return (enemies || []).filter(e => alive(e) && inside(c, e)); };

  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    const at = sig && finite(sig.x, sig.y) ? { x: sig.x, y: sig.y } : alive(sig?.target) ? { x: sig.target.x, y: sig.target.y } : null;
    if (!at) return false;
    const rec = { id: ID, pl, m, at, amount: budget(pl, m), t: 0, next: 0 };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, target: sig?.target || null, targets: [at], damage: 0 });
    return true;
  }

  function tick(rec) {
    const amount = rec.amount * SHARES[rec.next];
    for (const e of within(rec.at, G.EnemyMgr?.all?.())) G.Combat.packHit(rec.pl, e, amount, rec.m, { tick: rec.next });
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || !casts.length) return;
    for (let i = casts.length - 1; i >= 0; i--) {
      const rec = casts[i];
      if (rec.pl.dead) { casts.splice(i, 1); continue; }
      rec.t += dt;
      while (rec.next < TICKS.length && rec.t >= TICKS[rec.next]) { tick(rec); rec.next++; }
      if (rec.next >= TICKS.length) casts.splice(i, 1);
    }
  }

  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; }

  return Object.freeze({ handles, cast, update, clear, centre, inside, within, budget,
    get ticks() { return TICKS; }, get shares() { return SHARES; }, get dpsWindow() { return DPS_WINDOW; },
    get radiusX() { return RX; }, get radiusY() { return RY; }, get active() { return casts.length; } });
})();
G.MegaGameplay.register({ id: 'mega-signature-323', flag: 'mega323V1', cast: G.MegaEruption323.cast, update: G.MegaEruption323.update, clear: G.MegaEruption323.clear });
