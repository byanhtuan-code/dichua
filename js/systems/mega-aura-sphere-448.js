/* Mega 448 signature (Mega Aura Sphere): gameplay and live picture, 1.45. The accepted gallery art (v8, tools/mega-448-reference/recipe.js)
 * is drawn here live, piece by piece, with the same primitives, palette and timings, placed in the world instead of baked around a fixed
 * harness (owner 17.11 ADDENDUM 3):
 *   - the sphere charges on the caster for 0.7 s, then flies from where the caster stands toward the nearest live enemy (aim fixed at launch);
 *   - the splash ring opens at the world point where the sphere landed and stays there;
 *   - the split orbs leave the splash point and home on the nearest live enemies around it; each hit spark stays at its world point.
 * Damage comes only from drawn pieces, through G.Combat.packHit (type, crit, run stats and damage numbers are the ordinary path):
 *   - the splash hits an enemy once when the drawn inner ring reaches its feet;
 *   - an orb hits the enemy it reaches (body within the drawn orb).
 * Owner 17.11 spec: fixed 3 s cooldown (G.MegaSignatures contract), aim at the nearest enemy (projectile), damage x1.10 of the base move
 * per second (brief ADDENDUM 1). Inert unless G.MEGA_FLAGS.mega448V1 is exactly true (ships OFF). */
G.MegaAuraSphere448 = (() => {
  const ID = 'mega-signature-448';
  // Timings and sizes of the accepted recipe (reports/mega-craft-mf448-20261115/RECIPE.md, recipe.js).
  const CHARGE = 0.7, FLY = 520, R = 126.5, SQ = 0.62, RING_T = 0.6, N = 7, ORB_REACH = 260, ORB_LIFE = 1.2, ORB_HIT = 12, AIM_DY = 8, SPARK_T = 0.35;
  // ONE constant (brief ADDENDUM 1, DPS rule): a cast deals what the base move deals over DPS_WINDOW seconds (the fixed 3 s cadence); the
  // signature copy already carries x1.10. Split (DRAFT, not balance-tuned): the splash deals SPLASH_SHARE of the budget, each orb ORB_SHARE,
  // so a lone target hit by the splash and all seven orbs takes the whole budget.
  const DPS_WINDOW = 3.0, SPLASH_SHARE = 0.3, ORB_SHARE = 0.1;
  const budget = (pl, m) => m.dmg * pl.atk * DPS_WINDOW / Math.max(0.05, m.cd * (Number.isFinite(pl.cdMul) ? pl.cdMul : 1));
  const AU = ['#0a1e4a', '#1e4aa0', '#3a8ae8', '#9ad0ff', '#ffffff'];
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), TAU = Math.PI * 2;
  const hsh = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const out3 = u => 1 - Math.pow(1 - clamp(u), 3);
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  const lift = () => G.LIFT ?? 0;
  /* Feet and orb aim point of an enemy in draw space (world y - LIFT). */
  const feet = e => ({ x: e.x, y: e.y - lift() });
  const aimOf = e => ({ x: e.x, y: e.y - lift() - AIM_DY });
  let casts = [];

  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega448V1 === true;
  /* Inner splash ring radius v seconds after impact (recipe: 8 + R x out3(v / 0.6)). */
  const ringR = v => 8 + R * out3(v / RING_T);
  const inRing = (c, r, e) => { const f = feet(e), dx = (f.x - c.x) / r, dy = (f.y - c.y) / (r * SQ); return dx * dx + dy * dy <= 1; };
  function nearest(pl, enemies) {
    let best = null, bd = Infinity;
    for (const e of enemies || []) if (alive(e)) { const d = Math.hypot(e.x - pl.x, e.y - pl.y); if (d < bd) { bd = d; best = e; } }
    return best;
  }

  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    const target = alive(sig?.target) ? sig.target : nearest(pl, G.EnemyMgr?.all?.());
    const a0 = Number.isFinite(sig?.angle) ? sig.angle : (target ? Math.atan2(target.y - pl.y, target.x - pl.x) : (pl.aim || 0));
    casts.push({ id: ID, pl, m, t: 0, target, a0, launch: null, aim: null, tImp: Infinity, splash: null, orbs: [], seen: new Set(), endT: Infinity });
    return true;
  }

  /* At 0.7 s the sphere leaves the caster's hand of that moment toward the target's position of that moment; both points are then fixed. */
  function launch(rec) {
    const pl = rec.pl, t = rec.target;
    if (alive(t)) rec.a0 = Math.atan2(t.y - pl.y, t.x - pl.x);
    const bx = Math.cos(rec.a0) * 16, by = -30 * 0.55 + Math.sin(rec.a0) * 8, o = { x: pl.x, y: pl.y - lift() };
    rec.launch = { x: o.x + bx, y: o.y + by };
    rec.aim = alive(t) ? aimOf(t) : { x: o.x + Math.cos(rec.a0) * 120, y: o.y + Math.sin(rec.a0) * 120 - AIM_DY };
    rec.tImp = CHARGE + Math.hypot(rec.aim.x - rec.launch.x, rec.aim.y - rec.launch.y) / FLY;
  }

  /* At impact: the splash centre (ground under the landing point) and the orbs, aimed at the nearest live enemies around it. */
  function impact(rec, enemies) {
    const a = rec.aim;
    rec.splash = { x: a.x, y: a.y + AIM_DY };
    const tg = enemies.filter(alive).map(e => { const p = aimOf(e); return [Math.hypot(p.x - a.x, p.y - a.y), e]; }).filter(v => v[0] <= ORB_REACH).sort((p, q) => p[0] - q[0]).slice(0, N).map(v => v[1]);
    for (let q = 0; q < N && tg.length; q++) {
      const b = q / N * TAU, e = tg[q % tg.length];
      rec.orbs.push({ x: a.x, y: a.y, vx: Math.cos(b) * 260, vy: Math.sin(b) * 180, e, last: aimOf(e), age: 0, tr: [], hit: null });
    }
  }

  function stepOrb(rec, o, dt) {
    if (o.hit || o.age > ORB_LIFE) return;
    if (alive(o.e)) o.last = aimOf(o.e);
    const tx = o.last.x, ty = o.last.y, d = Math.hypot(tx - o.x, ty - o.y);
    o.tr.push([o.x, o.y]); if (o.tr.length > 2) o.tr.shift();
    if (d < ORB_HIT) {
      o.hit = { t: rec.t, x: tx, y: ty };
      // The orb deals damage only where it is drawn: its target if still there, else an enemy under the orb.
      const victim = alive(o.e) ? o.e : (G.EnemyMgr?.all?.() || []).find(e => alive(e) && Math.hypot(aimOf(e).x - tx, aimOf(e).y - ty) < ORB_HIT);
      if (victim) G.Combat.packHit(rec.pl, victim, ORB_SHARE * budget(rec.pl, rec.m), rec.m, { piece: 'orb' });
      return;
    }
    const sp = 300 + 500 * o.age, st = Math.min(1, dt / 0.5 * 4 + 2 * o.age);
    o.vx += ((tx - o.x) / d * sp - o.vx) * st; o.vy += ((ty - o.y) / d * sp - o.vy) * st;
    o.x += o.vx * dt; o.y += o.vy * dt; o.age += dt;
  }

  function step(rec, enemies, dt) {
    const T = rec.t;
    if (!rec.launch && T >= CHARGE) launch(rec);
    if (rec.launch && !rec.splash && T >= rec.tImp) impact(rec, enemies);
    if (!rec.splash) return;
    const v = T - rec.tImp;
    if (v <= RING_T + dt) {
      const r = ringR(Math.min(v, RING_T));
      for (const e of enemies) if (alive(e) && !rec.seen.has(e) && inRing(rec.splash, r, e)) { rec.seen.add(e); G.Combat.packHit(rec.pl, e, SPLASH_SHARE * budget(rec.pl, rec.m), rec.m, { piece: 'splash' }); }
    }
    for (const o of rec.orbs) stepOrb(rec, o, dt);
    if (v >= RING_T && rec.orbs.every(o => o.hit || o.age > ORB_LIFE)) rec.endT = Math.min(rec.endT, T);
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || !casts.length) return;
    const enemies = G.EnemyMgr?.all?.() || [];
    for (let i = casts.length - 1; i >= 0; i--) {
      const rec = casts[i];
      rec.t += dt;
      if (rec.pl.dead && !rec.launch) { casts.splice(i, 1); continue; }
      step(rec, enemies, dt);
      if (rec.t >= rec.endT + SPARK_T || rec.t > 6) casts.splice(i, 1);
    }
  }

  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; }

  // Drawing: the recipe primitives, in world pixels (the game camera scales them, nearest neighbour).
  let g;
  const A = a => { g.globalAlpha = clamp(a) * g._k; };
  const px = (x, y, s, c, a = 1) => { A(a); g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  const disc = (x, y, r, c, sq = 0.62, a = 1) => { A(a); g.fillStyle = c; const ry = r * sq; for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const k = (dy + 1) / ry, w = Math.round(r * Math.sqrt(Math.max(0, 1 - k * k))); g.fillRect(Math.round(x) - w, Math.round(y + dy), w * 2, 2); } };
  const rg = (x, y, r, c, s = 3, sq = 0.62, a = 1) => { const n = Math.max(16, Math.round(TAU * r * (1 + sq) / 2 / (0.8 * s))); for (let q = 0; q < n; q++) { const an = q / n * TAU; px(x + Math.cos(an) * r, y + Math.sin(an) * r * sq, s, c, a); } };
  const MOTE = ['..o..', '.odo.', '.odo.', 'odmdo', 'omlmo', 'omwmo', '.ooo.'], SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const mote = (x, y, a) => { A(a); MOTE.forEach((r, j) => { for (let i = 0; i < 5; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = AU[c]; g.fillRect(Math.round(x) - 2 + i, Math.round(y) - 3 + j, 1, 1); } }); };
  const spark = (x, y, c, k) => { px(Math.round(x / 2) * 2, Math.round(y / 2) * 2, 2, c, k > 0.66 ? 1 : k > 0.33 ? 0.66 : 0.33); };
  const ball = (x, y, r) => { disc(x, y, r + 6, AU[2], 1, 0.4); disc(x, y, r + 2, AU[1], 1); disc(x, y, r, AU[2], 1); disc(x - 1, y - 1, Math.max(1, r - 4), AU[3], 1); px(x - r / 2, y - 2, 2, AU[4]); };

  function drawOne(rec) {
    const T = rec.t, tt = T;
    if (T < CHARGE) {
      // Charge: on the caster (a wind-up on the body).
      const pl = rec.pl, u = T / CHARGE, r = Math.round(3 + 12 * u + 0.8 * Math.sin(tt * 30)), bx = Math.cos(rec.a0) * 16, by = -30 * 0.55 + Math.sin(rec.a0) * 8;
      g.save(); g.translate(Math.round(pl.x), Math.round(pl.y - lift()));
      disc(0, 1, 20 + 8 * u, AU[1], 0.62, 0.25 + 0.2 * u); rg(0, 0, 22 + Math.round(Math.sin(tt * 20)), AU[3], 2, 0.62, 0.8);
      for (let i = 0; i < 35; i++) { const t0 = hsh(i, 1) * 0.7, a = T - t0; if (a < 0 || a > 0.4) continue; const be = hsh(i, 2) * TAU, d = (22 + 18 * hsh(i, 3)) * (1 - a * 2.2); mote(bx + Math.cos(be) * d, by + Math.sin(be) * d, Math.min(1, (0.4 - a) / 0.4 * 1.6)); }
      for (let i = 0; i < 21; i++) { const t0 = hsh(i, 4) * 0.7, a = T - t0; if (a < 0 || a > 0.4) continue; spark(hsh(i, 5) * 24 - 12 + (hsh(i, 6) * 20 - 10) * a, -hsh(i, 7) * 30 - (40 + 50 * hsh(i, 8)) * a, AU[3], 1 - a / 0.4); }
      ball(bx, by, r); rg(bx, by, r + 5 + 2 * Math.sin(tt * 18), AU[3], 2, 1);
      g.restore();
      return;
    }
    if (!rec.launch) return;
    if (T < rec.tImp) {
      const ux = Math.cos(rec.a0), uy = Math.sin(rec.a0), f = (T - CHARGE) / (rec.tImp - CHARGE), x = rec.launch.x + (rec.aim.x - rec.launch.x) * f, y = rec.launch.y + (rec.aim.y - rec.launch.y) * f;
      for (let q = 14; q >= 1; q--) { const cx = x - ux * 4 * q, cy = y - uy * 4 * q, r = Math.max(2, 15 - q); disc(cx, cy, r, q > 9 ? AU[1] : AU[2], 1, 0.75 - 0.045 * q); if (q < 8) disc(cx, cy, Math.max(1, r - 5), AU[3], 1, 0.75 - 0.045 * q); }
      for (let q = 0; q < 10; q++) { const an = q / 10 * TAU + tt * 9, w = 19 + ((q + Math.floor(tt * 20)) % 3) * 2; px(x + w * Math.cos(an), y + w * Math.sin(an), 4, AU[1]); px(x + (w - 1) * Math.cos(an), y + (w - 1) * Math.sin(an), 2, AU[3]); }
      disc(x, y, 19, AU[0], 1); disc(x, y, 17, AU[1], 1); disc(x, y, 15, AU[2], 1); disc(x - 2, y - 2, 10, AU[3], 1); disc(x - 3, y - 3, 5, AU[4], 1); px(x + 6, y + 5, 2, AU[3]); rg(x, y, 22 + 2 * Math.sin(tt * 24), AU[3], 2, 1);
      for (let i = 0; i < 12; i++) { const a = (hsh(i, 9) * 0.3 + T * 7) % 0.3; spark(x + hsh(i, 10) * 20 - 10, y + hsh(i, 11) * 20 - 10, AU[3], 1 - a / 0.3); }
      return;
    }
    if (!rec.splash) return;
    const v = T - rec.tImp, gx = rec.splash.x, gy = rec.splash.y, ax = rec.aim.x, ay = rec.aim.y;
    if (v < RING_T) { const u = v / RING_T; for (let r = 0; r < 3; r++) rg(gx, gy, 8 + 10 * r + R * out3(u), r ? AU[3] : AU[4], 3, 0.62, 1 - u); }
    if (v < 0.1) rg(gx, gy, R * 0.8, AU[2], 2, 0.62, 1 - v / 0.1);
    if (v < 0.5) for (let i = 0; i < 20; i++) { const dr = Math.pow(0.9, 60 * v), vx = (hsh(i, 12) * 2 - 1) * 200, vy = -160 + 280 * hsh(i, 13); spark(ax + vx * v * dr * 0.5, ay + vy * v * dr * 0.5, i % 2 ? AU[3] : AU[4], 1 - v / 0.5); }
    rec.orbs.forEach((o, k) => {
      if (!o.hit && o.age <= ORB_LIFE) { const p0 = o.tr[0] || [o.x, o.y]; disc(p0[0], p0[1], 4, AU[2], 1, 0.5); disc(o.x, o.y, 8, AU[0], 1); disc(o.x, o.y, 7, AU[1], 1); disc(o.x, o.y, 5, AU[2], 1); disc(o.x - 1, o.y - 1, 3, AU[3], 1); px(o.x - 2, o.y - 2, 2, AU[4]); }
      else if (o.hit) { const hv = T - o.hit.t; if (hv < 0.3) rg(o.hit.x, o.hit.y + 6, 4 + 16 * hv / 0.3, AU[3], 2, 0.62, 1 - hv / 0.3); if (hv < SPARK_T) for (let i = 0; i < 8; i++) { const dr = Math.pow(0.9, 60 * hv), vx = (hsh(i, 14 + k) * 2 - 1) * 90, vy = -90 + 150 * hsh(i, 15); spark(o.hit.x + vx * hv * dr * 0.5, o.hit.y + vy * hv * dr * 0.5, i % 2 ? AU[4] : AU[3], 1 - hv / SPARK_T); } }
    });
  }

  function draw(ctx) {
    if (!casts.length || !ctx || G.Settings?.get?.('hideAttacks')) return;
    g = ctx; ctx.save();
    try {
      ctx.imageSmoothingEnabled = false;
      g._k = Math.min(1, Math.max(0, G.Settings?.attackAlpha?.(true) ?? 1));
      for (const rec of casts) drawOne(rec);
    } finally { ctx.restore(); delete g._k; }
  }

  return Object.freeze({ handles, cast, update, clear, draw, budget, ringR, inRing, feet,
    get casts() { return casts; }, get dpsWindow() { return DPS_WINDOW; }, get shares() { return { splash: SPLASH_SHARE, orb: ORB_SHARE, orbs: N }; },
    get radius() { return R; }, get active() { return casts.length; } });
})();
