/* Mega 80 signature (Mega Shell Spin): gameplay only; the picture is the accepted gallery art v70 (js/entities/mega-80-scene.js draws
 * js/entities/mega-80-fx.js on the caster's feet, following the caster: a spinning shell with a blue ring pulsing under it).
 * Owner 17.11 spec for every Mega signature (fixed 3 s cooldown, aim by type, x1.10 damage with numbers, area pieces dealing real damage),
 * applied to 80 as confirmed by MAIN 17.11: the shell spin replaces the native Water Gun cast (no projectile, no parallel damage); the
 * visible ring is one caster-following contact zone. As with Mega 362, first real contact spends one enemy's cast
 * budget in the original ten rounded slices, through G.Combat.packHit; a cast-time ledger remains until the ring ends. The ten visual pulses keep their art/timing.
 * Budget (MAIN 17.11, option 1: the owner's "x1.10 of a strong ordinary move" is damage per second): one cast deals what the ordinary
 * move would deal over DPS_WINDOW seconds, x1.10 (the signature damage already carries x1.10), so an enemy kept in the ring takes x1.10
 * of the ordinary move's damage per second.
 * Each fixed 3 s cast restarts the accepted scene; its last 0.6 s tail can finish when no next cast occurs.
 * Contact ends with the visible ring; a new 3 s cast replaces the prior record. Inert unless G.MEGA_FLAGS.mega80C145 is exactly true (1.45; mega80V70, the
 * visual's release flag, is already on in production and keeps its meaning). */
G.MegaShell80 = (() => {
  const ID = 'mega-signature-80';
  // Accepted visual pulse restarts (reference frame22 at age0). They determine the painted contact radius, not global hit snapshots.
  const RESETS = Object.freeze([21, 40, 59, 78, 96, 115, 134, 153, 172, 190]);
  const PULSES = Object.freeze(RESETS.map(f => Math.max(0, (f - 22) / 60))), PULSE_SHARE = 1 / RESETS.length;
  // Drawn ring at its largest (mega-80-fx.js ringDiam max 394 canvas px at camera 3.2, ry = 0.58 rx; centre RING_DY = 13 / 3.2 world below
  // the feet; feet = y - LIFT + 24, the scene's anchor).
  const RX = 394 / 2 / 3.2, RY = RX * 0.58, FEET_DY = 24, CENTRE_DY = 13 / 3.2, DURATION = 3.60;
  // Damage budget uses the fixed gameplay period, independent of the presentation tail.
  const DPS_WINDOW = 3;
  /* Per-cast budget: signature damage per projectile x effective Water Gun shot count x ordinary casts in DPS_WINDOW.
     Use the same effective cooldown the ordinary move would use. */
  const budget = (pl, m) => Math.max(1, m.count | 0) * m.dmg * pl.atk * DPS_WINDOW / Math.max(0.05, m.cd * (Number.isFinite(pl.cdMul) ? pl.cdMul : 1));
  let casts = [], cues = [];
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega80C145 === true;
  const footprint = (pl, age) => G.Mega80FX?.contactFrame?.({ x: pl.x, y: pl.y - (G.LIFT ?? 0) + FEET_DY }, age);
  const centre = pl => footprint(pl, 0);
  // Exact sawtooth radius from mega-80-fx.js ringDiam (age0=reference frame22); maximum footprint/body overlap stays unchanged.
  const CONTACT_END = (222 - 22) / 60;
  const POST_HIT_CUE = 0.12;
  function radiusAt(age) { return Number.isFinite(age) ? footprint({ x: 0, y: 0 }, age)?.rx ?? 0 : RX; }
  function inside(c, e, age = Infinity) {
    const rx = radiusAt(age), ry = rx * 0.58;
    const r = Number.isFinite(e.r) ? e.r : 0, dx = (e.x - c.x) / (rx + r), dy = (e.y - c.y) / (ry + r);
    return dx * dx + dy * dy <= 1;
  }
  const within = (pl, enemies, age = Infinity) => { const c = footprint(pl, Number.isFinite(age) ? age : 0); return c ? (enemies || []).filter(e => alive(e) && inside(c, e, age)) : []; };
  function nearest(pl, enemies) {
    let best = null, bd = Infinity;
    for (const e of enemies || []) if (alive(e)) { const d = Math.hypot(e.x - pl.x, e.y - pl.y); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  // MAIN decision B (18.11 05:35): preserve the existing in-ring cluster aim; otherwise face the nearest live enemy.
  // Same nearest-enemy fallback as383 sigAim / ranged Mega448; this changes cast readiness, never the contact footprint.
  function search(pl, enemies) {
    const all = (enemies || []).filter(alive), d = e => Math.hypot(e.x - pl.x, e.y - pl.y), cand = within(pl, all);
    const cluster = 90; // Existing MegaSignatures.CLUSTER_R, unchanged.
    let target = null, best = -1, x, y;
    for (const e of cand) {
      const near = cand.filter(q => Math.hypot(q.x - e.x, q.y - e.y) <= cluster);
      if (near.length > best || (near.length === best && d(e) < d(target))) {
        best = near.length; target = e; x = near.reduce((a, q) => a + q.x, 0) / near.length; y = near.reduce((a, q) => a + q.y, 0) / near.length;
      }
    }
    if (!target) { target = nearest(pl, all); if (!target) return null; x = target.x; y = target.y; }
    return { angle: Math.atan2(y - pl.y, x - pl.x), target, x, y };
  }
  /* True while this caster's previous shell is still on screen (the scene shows one at a time). */
  const busy = pl => casts.some(c => c.pl === pl && c.t < DURATION);

  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    casts = casts.filter(c => c.pl !== pl);
    const rec = { id: ID, pl, m, t: 0, amount: budget(pl, m), dealt: new Map(), received: new Map(), spill: 0 };
    casts.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, target: sig?.target || null, x: sig?.x, y: sig?.y });
    pulse(rec);                                                   // the painted ring is live with the shell
    return true;
  }

  // Passed383 resolved-unit carry, bounded by each enemy's per-cast allowance.
  function contact(rec, e, damage) {
    const own = Object.getOwnPropertyDescriptor(e, 'hurt'), hurt = e.hurt;
    const restore = () => { if (own) Object.defineProperty(e, 'hurt', own); else delete e.hurt; };
    let allowance = null;
    e.hurt = function(amount, color, dx, dy, knock, label) {
      restore();
      const room = Math.max(0, rec.amount - (rec.received.get(e) || 0));
      const fresh = Math.min(Math.max(1, Math.round(amount)), room);
      const carried = Math.min(rec.spill, Math.max(0, room - fresh));
      rec.spill -= carried;
      allowance = fresh + carried;
      return hurt.call(e, Math.ceil(allowance), color, dx, dy, knock, label, allowance);
    };
    try {
      const result = G.Combat.packHit(rec.pl, e, damage, rec.m, { piece: 'ring', creditEffective: true });
      if (allowance !== null) {
        rec.received.set(e, (rec.received.get(e) || 0) + result.effective);
        if (result.killed) rec.spill += Math.max(0, allowance - result.effective);
      }
      return result.effective;
    } finally { if (allowance === null) restore(); }
  }

  function pulse(rec) {
    if (rec.t >= CONTACT_END || !footprint(rec.pl, rec.t)?.live) return;
    const amount = rec.amount;
    for (const e of within(rec.pl, G.EnemyMgr?.all?.(), rec.t)) {
      const sent = rec.dealt.get(e) || 0, give = Math.min(amount, amount - sent);
      if (!(give > 0)) continue;
      rec.dealt.set(e, sent + give);
      let effective = 0;
      // Preserve the old ten independently rounded Enemy.hurt slices, including their individual crit rolls.
      for (let slice = 0; slice < RESETS.length; slice++) {
        effective += contact(rec, e, give * PULSE_SHARE);
      }
      if (effective > 0) cues.push({ ...footprint(rec.pl, rec.t), pl: rec.pl, remaining: POST_HIT_CUE, until: performance.now() + POST_HIT_CUE * 1000 });
    }
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const cue of cues) cue.remaining -= dt;
    cues = cues.filter(c => c.remaining > 0);
    for (let i = casts.length - 1; i >= 0; i--) {
      const rec = casts[i];
      if (rec.pl.dead) { casts.splice(i, 1); continue; }
      rec.t += dt;
      pulse(rec);
      if (rec.t >= DURATION) casts.splice(i, 1);
    }
  }

  function hidden() {
    return !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion') || G.Settings?.get('hideAttacks')) || (G.Settings?.attackAlpha?.(true) ?? 1) <= 0;
  }
  // Registered on the shared MegaGameplay contact-cue dispatch; never rely on the hideAttacks-gated air-field pass alone.
  function drawCue(ctx) {
    if (G.MEGA_FLAGS?.mega80C145 !== true) return;
    const obscured = hidden();
    ctx.save();
    try {
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineWidth = 1.5; ctx.strokeStyle = '#6ec7ee'; ctx.setLineDash?.([3, 2]);
      const painted = new Set(), keyOf = c => [c.x, c.y, c.rx, c.ry].join('|');
      const draw = c => { const key = keyOf(c); if (painted.has(key)) return; painted.add(key);
        ctx.beginPath(); ctx.ellipse(c.x, c.y, c.rx, c.ry, 0, 0, Math.PI * 2); ctx.stroke(); };
      for (const rec of casts) {
        if (rec.pl.dead) continue;
        const c = footprint(rec.pl, rec.t);
        // A cold/disabled v70 scene has no authored ring: keep contact visible with the unconditional substitute.
        if (c?.live) {
          if (obscured || G.MegaSignatureFX?.hasMega80Ring?.(rec.pl) !== true) draw(c);
          else painted.add(keyOf(c)); // The authored ring already paints this exact footprint.
        }
      }
      // Each actual contact keeps its own world footprint even while the live aura follows elsewhere.
      for (const cue of cues) {
        const faint = cue.pl.dead && !G.Coop?.active && !G.Rift?.inArena;
        if (cue.remaining > 0 && (!faint || performance.now() < cue.until)) draw(cue);
      }
    } finally { ctx.restore(); }
  }

  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; cues = owner ? cues.filter(c => c.pl !== owner) : []; }

  G.MegaGameplay?.registerContactCue?.(ID, drawCue);
  return Object.freeze({ handles, cast, update, clear, drawCue, centre, inside, within, search, busy, budget, get dpsWindow() { return DPS_WINDOW; },
    get pulses() { return PULSES; }, get pulseShare() { return PULSE_SHARE; }, get radiusX() { return RX; }, get radiusY() { return RY; },
    radiusAt, get contactEnd() { return CONTACT_END; }, get startAge() { return DURATION - DPS_WINDOW; } /* picture clock only (owner 18.11 cycle), never read by contact */, get duration() { return DURATION; }, get active() { return casts.length; } });
})();
