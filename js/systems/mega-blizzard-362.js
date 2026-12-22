/* Mega 362 signature (Mega Blizzard): gameplay only; the picture is the accepted gallery art (js/entities/mega-362-scene.js draws the
 * v47a blizzard disc, js/entities/mega-362-fx.js + the baked pack, centred on the caster's feet and following the caster).
 * Owner 17.11 spec for every Mega signature: fixed 3 s cooldown, aim by type, damage like a strong ordinary move (x1.10) with visible
 * numbers, area pieces dealing real damage. The accepted reference (gallery 362, mg-ventisca) is a disc around the caster with damage
 * numbers on the enemies inside its live zone, and no beam.
 * A cast replaces the native Ice Beam (no parallel beam). While the accepted plate is strong, the first real contact per enemy delivers
 * the unchanged full cast budget once per cast
 * through G.Combat.packHit, so type, crit, run stats and damage numbers are the ordinary path. Gameplay runs whatever the visual settings.
 * The disc is a caster-following aura (DECISIONS 17.11 19:06); it is not a fixed landing mark.
 * Inert unless G.MEGA_FLAGS.mega362V37 is exactly true (1.45 rollout, one form at a time after the owner's OK). */
G.MegaBlizzard362 = (() => {
  const ID = 'mega-signature-362';
  // One aura piece, as the passed65/248 pieces: first real contact consumes this enemy's cast budget.
  // The drawn zone rises after0.10s and ends at2.10s (mega-362-fx.js timeline.zone); residual art is not damage.
  const CONTACT_START = 0.10, CONTACT_END = 2.10;
  // Same passed65/248 budget pattern; fixed3s window and existing362 K unchanged.
  const DPS_WINDOW = 3.0;
  const RUN_PARITY_K = 2.4;
  const budget = (pl, m) => RUN_PARITY_K * m.dmg * pl.atk * DPS_WINDOW / Math.max(0.05, m.cd * (Number.isFinite(pl.cdMul) ? pl.cdMul : 1));
  // Disc of the accepted art in world units (effect.mjs: R = (57 + 57 + 14) x SCALE 0.96, FLAT 0.65; centre = feet + 2 x SCALE, feet = y - LIFT + 24).
  const RX = 128 * 0.96, RY = 128 * 0.96 * 0.65, FEET_DY = 24, CENTRE_DY = 2 * 0.96;
  let casts = [];
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega362V37 === true;
  /* Centre of the drawn disc for a caster at (x, y): the scene's feet anchor plus the effect's centre offset. */
  const centre = pl => ({ x: pl.x, y: pl.y - (G.LIFT ?? 0) + FEET_DY + CENTRE_DY });
  /* True when an enemy's ground point is inside the drawn disc ellipse (hit area = drawn area; no body-radius margin, Review B minor). */
  // Same expansion as mega-362-fx.js plan.R; targeting uses the mature ellipse, contact uses the current painted radius.
  const ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  const radiusAt = age => (57 + 57 * ease((age - 0.15) / 0.20) + 14 * ease((age - 0.36) / 0.26)) * 0.96 * (age < 0.15 ? 0.45 + 0.55 * ease(age / 0.15) : 1);
  function inside(c, e, age = Infinity) {
    const rx = radiusAt(age), ry = rx * 0.65;
    const dx = (e.x - c.x) / rx, dy = (e.y - c.y) / ry;
    return dx * dx + dy * dy <= 1;
  }
  const within = (pl, enemies, age = Infinity) => { const c = centre(pl); return (enemies || []).filter(e => alive(e) && inside(c, e, age)); };

  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    const rec = { id: ID, pl, m, t: 0, amount: budget(pl, m), dealt: new Map() };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, target: sig?.target || null, x: sig?.x, y: sig?.y });
    return true;
  }

  function tick(rec) {
    if (rec.t <= CONTACT_START || rec.t >= CONTACT_END) return;
    const amount = rec.amount;
    for (const e of within(rec.pl, G.EnemyMgr?.all?.(), rec.t)) {
      const sent = rec.dealt.get(e) || 0, give = Math.min(amount, amount - sent);
      if (!(give > 0)) continue;
      rec.dealt.set(e, sent + give);
      G.Combat.packHit(rec.pl, e, give, rec.m, { piece: 'aura', creditEffective: true });
    }
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || !casts.length) return;
    for (let i = casts.length - 1; i >= 0; i--) {
      const rec = casts[i];
      if (rec.pl.dead) { casts.splice(i, 1); continue; }
      rec.t += dt;
      tick(rec);
      if (rec.t >= CONTACT_END) casts.splice(i, 1);
    }
  }

  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; }

  return Object.freeze({ handles, get runParityK() { return RUN_PARITY_K; }, cast, update, clear, centre, inside, within, budget, get dpsWindow() { return DPS_WINDOW; },
    radiusAt, get contactStart() { return CONTACT_START; }, get contactEnd() { return CONTACT_END; }, get radiusX() { return RX; }, get radiusY() { return RY; }, get active() { return casts.length; } });
})();
