/* Mega 115 gameplay uses the shipped v43 rock-slide rings, anchored to the caster's feet at cast time.
 * The first drawn ring to touch each enemy spends that enemy's 3 s damage budget through the native hit path. */
G.MegaRockSlide115 = (() => {
  const ID = 'mega-signature-115', BASE_MOVE = 'tackle';
  // Impact sites and times of the shipped pack (tools clip-v43: contacts x, y = offsets from the caster's feet in world units; t = seconds
  // after the cast at which the impact is drawn; wave 1 are the primary impacts (scale 1), wave 2 the secondary ones (scale 0.75)).
  const SITES = Object.freeze([
    [0.5, 2.3, 94.8, 1], [0.5, 132.9, -88.5, 1], [0.6, -135.4, -89.1, 1], [0.7, 95.3, -109.2, 1], [0.8, -69.1, 55.8, 1], [0.9, 30.8, 59.5, 1],
    [1.0, -168, 14.4, 1], [1.733, -97.1, -135.8, 0.75], [1.883, -123.8, -83.1, 0.75], [2.033, -19, 83.4, 0.75], [2.183, 29.7, 55.4, 0.75]
  ].map(([t, x, y, s]) => Object.freeze({ t, x, y, s })));
  // The drawn ground ring of an impact (clip-v43 back layer): an ellipse centred 4 units below the site, rx = (23 + 10 u) x scale,
  // ry = 0.6 rx, visible for 0.04 <= u < 0.8 and clipped by the end of the 2.7 s pack.
  const HIT_LAG = 0.04, RING_END = 0.8, PACK_END = 2.7, RING_DY = 4, FLAT = 0.6, FEET_DY = 24;
  const CUE_TAIL = 0.12;
  const ringR = (s, age = HIT_LAG) => (23 + 10 * age) * s;
  const ringLive = (age, site) => age >= site.t + HIT_LAG && age < Math.min(site.t + RING_END, PACK_END);
  // DRAFT for owner playtest (one constant): per-cast damage = signature move damage x cadence / the base move's own cooldown, so an
  // enemy kept inside a ring takes x1.10 of the base move's damage per second.
  const cadenceScale = (pl, m) => (G.MegaSignatures?.cooldownSeconds ?? 3) / Math.max(0.05, (m?.cd ?? G.Moves?.BY_ID?.[BASE_MOVE]?.cd ?? 0.5) * (pl?.cdMul ?? 1));
  // Match combat.js native cooldown, including learned upgrades, player reduction and its 0.05 s floor. Snapshot the scale at cast time.
  let casts = [];
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega115C145 === true;
  /* The feet anchor of the drawn scene for a caster at (x, y). */
  const centre = pl => ({ x: pl.x, y: pl.y - (G.LIFT ?? 0) + FEET_DY });
  /* True when an enemy's ground point (or its body circle) reaches inside the drawn ring of site s around the feet anchor c. */
  function inRing(c, s, e, R = ringR(s.s)) {
    const r = Number.isFinite(e.r) ? e.r : 0;
    const dx = (e.x - (c.x + s.x)) / (R + r), dy = (e.y - (c.y + s.y + RING_DY)) / (R * FLAT + r);
    return dx * dx + dy * dy <= 1;
  }
  /* True when an enemy is inside any impact ring of the cast, as drawn. Used to wait for an enemy before casting. */
  const inside = (c, e) => SITES.some(s => inRing(c, s, e));
  const within = (pl, s, enemies) => inArea(centre(pl), s, enemies);
  const inArea = (origin, s, enemies) => (enemies || []).filter(e => alive(e) && inRing(origin, s, e));

  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    casts.push({ pl, m, origin: centre(pl), budget: m.dmg * pl.atk * cadenceScale(pl, m), hit: new Set(), cues: [], t: 0 });
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, target: sig?.target || null, x: sig?.x, y: sig?.y });
    return true;
  }

  function impact(rec, site, index, enemies) {
    const radius = ringR(site.s, rec.t - site.t);
    for (const enemy of enemies) {
      if (!alive(enemy) || !inRing(rec.origin, site, enemy, radius)) continue;
      if (rec.hit.has(enemy)) continue;
      rec.hit.add(enemy);
      G.Combat.packHit(rec.pl, enemy, rec.budget, rec.m, { impact: index, damageLimit: Infinity });
      rec.cues[index] = { radius, until: rec.t + CUE_TAIL };
      recordDrawContact(rec, index, enemy);
    }
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || !casts.length) return;
    for (let i = casts.length - 1; i >= 0; i--) {
      const rec = casts[i];
      if (!handles(rec.m) || rec.pl.dead) { casts.splice(i, 1); continue; }
      rec.t += dt;
      if (rec.t >= PACK_END) {
        if (!rec.cues.some(cue => rec.t < cue.until)) casts.splice(i, 1);
        continue;
      }
      const enemies = G.EnemyMgr?.all?.() || [];
      for (const [index, site] of SITES.entries()) {
        if (ringLive(rec.t, site)) impact(rec, site, index, enemies);
      }
    }
  }

  const drawContacts = new WeakMap();
  function recordDrawContact(rec, index, enemy) {
    let sites = drawContacts.get(rec);
    if (!sites) drawContacts.set(rec, sites = []);
    const contacts = (sites[index] || []).filter(contact => rec.t < contact.until);
    contacts.push({ x: enemy.x, y: enemy.y, r: Number.isFinite(enemy.r) ? enemy.r : 0, until: rec.cues[index].until });
    sites[index] = contacts;
  }

  function drawContactCue(ctx) {
    const painted = G.MegaSignatureFX?.takeRockSlide115Paint?.(ctx);
    if (G.MEGA_FLAGS?.mega115C145 !== true) return;
    for (const rec of casts) {
      if (rec.pl.dead) continue;
      const alpha = G.Settings?.attackAlpha?.(true, rec.pl !== G.Game?.player) ?? 1;
      const hidden = G.Settings?.get('hideAttacks') || alpha <= 0;
      const sameFrame = !hidden && painted?.caster === rec.pl && painted.x === rec.origin.x && painted.y === rec.origin.y
        && painted.frame === Math.floor(rec.t * painted.fps);
      ctx.save();
      ctx.globalAlpha *= hidden ? 1 : alpha;
      ctx.strokeStyle = '#d7aa77';
      ctx.lineWidth = 2;
      for (const [index, site] of SITES.entries()) {
        const cue = rec.cues[index];
        const liveRing = ringLive(rec.t, site);
        const recentHit = cue && rec.t < cue.until;
        const contacts = (drawContacts.get(rec)?.[index] || []).filter(contact => rec.t < contact.until);
        const padding = contacts.reduce((largest, contact) => Math.max(largest, contact.r), 0);
        if (liveRing && sameFrame && ringLive(painted.frame / painted.fps, site)) {
          const paintedRadius = ringR(site.s, painted.frame / painted.fps - site.t);
          const coversHits = contacts.every(contact => inRing(rec.origin, site, { x: contact.x, y: contact.y, r: 0 }, paintedRadius));
          if (!recentHit || coversHits) continue;
        }
        const radius = liveRing ? ringR(site.s, rec.t - site.t) : recentHit ? cue.radius : 0;
        if (!radius) continue;
        ctx.beginPath();
        ctx.ellipse(rec.origin.x + site.x, rec.origin.y + site.y + RING_DY, radius + padding, radius * FLAT + padding, 0, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; }

  return Object.freeze({ handles, cast, update, drawContactCue, clear, centre, inside, within, inRing, ringR, cadenceScale,
    get sites() { return SITES; }, get active() { return casts.length; } });
})();
G.MegaGameplay.register({ id: 'mega-signature-115', flag: 'mega115C145', cast: G.MegaRockSlide115.cast, update: G.MegaRockSlide115.update, clear: G.MegaRockSlide115.clear });
G.MegaGameplay.registerContactCue('mega-signature-115', G.MegaRockSlide115.drawContactCue);
