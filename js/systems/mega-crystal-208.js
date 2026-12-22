/* Mega 208 gameplay: owner-selected 18-mark crystal rain, fixed 3 s cadence, native DPS x1.10.
 * Ground-hit masks are derived from the actual accepted paint and checked against all 264 unchanged PNG frames.
 * One half-second pulse budget is shared by overlapping marks/casts of an owner, so overlaps do not multiply target DPS.
 * Every painted mark can hit; its id is included in packHit metadata. Cosmetic flight/debris and the pre-hit telegraph do not hit.
 * OFF unless mega208C145 is exactly true; the base Metal Claw and legacy scene remain unchanged when OFF. */
G.MegaCrystal208 = (() => {
  const ID = 'mega-signature-208', CADENCE = 3, PULSE = 0.5, REACH = 200, CLUSTER = 90;
  const POWER_DRAFT = 1; // Only per-form run-parity knob; no source-only tuning.
  const data = G.Mega208Footprints, decoded = new Map();
  let casts = [], clock = 0, serial = 0, owners = new WeakMap();
  const live = e => !!e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega208C145 === true;
  const cadenceScale = (pl, m) => CADENCE / Math.max(0.05, m.cd * pl.cdMul);
  function aim(pl, enemies) {
    const candidates = (enemies || []).filter(e => live(e) && Math.hypot(e.x - pl.x, e.y - pl.y) <= REACH);
    let best = null, bestCount = -1, x = 0, y = 0;
    for (const e of candidates) {
      const near = candidates.filter(q => Math.hypot(q.x - e.x, q.y - e.y) <= CLUSTER);
      if (near.length > bestCount || (near.length === bestCount && Math.hypot(e.x - pl.x, e.y - pl.y) < Math.hypot(best.x - pl.x, best.y - pl.y))) {
        best = e; bestCount = near.length;
        x = near.reduce((s, q) => s + q.x, 0) / near.length; y = near.reduce((s, q) => s + q.y, 0) / near.length;
      }
    }
    return best ? { target: best, x, y, angle: Math.atan2(y - pl.y, x - pl.x) } : null;
  }
  function cast(pl, m, sig, ghost) {
    if (ghost || !data || !pl || pl.dead || !Number.isFinite(pl.x) || !Number.isFinite(pl.y)) return false;
    const target = aim(pl, G.EnemyMgr?.all?.());
    if (!target) return false;
    // Put the first actual damaging mark on the selected cluster; no caster-relative offset survives the cast.
    const origin = Object.freeze({ x: Math.round(target.x) - data.sites[0].cx, y: Math.round(target.y) - data.sites[0].cy });
    const rec = { id: ++serial, pl, m, aim: target, origin, t: 0, hit: new Set(),
      budget: m.dmg * pl.atk * cadenceScale(pl, m) * POWER_DRAFT };
    casts.push(rec); G.Mega208Paint?.cast(rec); return true;
  }
  function bits(id) {
    if (!decoded.has(id)) decoded.set(id, Uint8Array.from(atob(data.patterns[id][4]), c => c.charCodeAt(0)));
    return decoded.get(id);
  }
  function touches(rec, site, enemy, frame) {
    const id = data.frames[frame]?.[site.id];
    if (id === undefined || id < 0) return false;
    const [dx, dy, w, h] = data.patterns[id], r = Math.max(0, enemy.r || 0);
    const x = enemy.x - rec.origin.x - site.cx - dx, y = enemy.y - rec.origin.y - site.cy - dy;
    const bx = Math.max(-x, 0, x - w), by = Math.max(-y, 0, y - h);
    if (bx * bx + by * by > r * r) return false;
    const mask = bits(id), x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(w - 1, Math.floor(x + r));
    const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(h - 1, Math.floor(y + r));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const bit = j * w + i;
      if (!(mask[bit >> 3] & (1 << (bit & 7)))) continue;
      const px = Math.max(i - x, 0, x - i - 1), py = Math.max(j - y, 0, y - j - 1);
      if (px * px + py * py <= r * r) return true;
    }
    return false;
  }
  function pulse() {
    const grouped = new Map();
    for (const rec of casts) {
      if (rec.pl.dead) continue;
      let zones = grouped.get(rec.pl); if (!zones) grouped.set(rec.pl, zones = []);
      // Same floor and clock as the accepted bitmap painter: damage never advances to a not-yet-drawn frame.
      const frame = Math.floor(rec.t * data.fps);
      for (const site of data.sites) if (data.frames[frame]?.[site.id] >= 0) zones.push({ rec, site, frame });
    }
    for (const [pl, zones] of grouped) {
      let state = owners.get(pl); if (!state) owners.set(pl, state = { next: new WeakMap() });
      for (const enemy of G.EnemyMgr?.all?.() || []) {
        if (!live(enemy)) continue;
        const due = state.next.get(enemy) ?? -Infinity;
        if (clock + 1e-9 < due) continue;
        const covering = zones.filter(z => touches(z.rec, z.site, enemy, z.frame));
        if (!covering.length) continue;
        const current = covering[covering.length - 1].rec;
        state.next.set(enemy, clock + PULSE);
        for (const z of covering) z.rec.hit.add(enemy);
        // A union pulse is one real hit, avoiding the normal hit path's per-hit minimum amplifying tiny overlapping shares.
        G.Combat.packHit(pl, enemy, current.budget * PULSE / CADENCE, current.m,
          { sites: [...new Set(covering.map(z => z.site.id))], castIds: [...new Set(covering.map(z => z.rec.id))] });
      }
    }
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || !data) return;
    if (G.MEGA_FLAGS?.mega208C145 !== true) { if (casts.length) clear(); return; }
    for (let left = dt; left > 1e-9;) {
      const part = Math.min(left, 1 / 60); left -= part; clock += part;
      for (const rec of casts) rec.t += part;
      casts = casts.filter(rec => rec.t < data.duration);
      pulse();
    }
    G.Mega208Paint?.update(dt);
  }
  const draw = ctx => G.Mega208Paint?.draw(ctx);
  function clear(owner) {
    casts = owner ? casts.filter(c => c.pl !== owner) : [];
    if (owner) owners.delete(owner); else owners = new WeakMap();
    G.Mega208Paint?.clear(owner);
  }
  return Object.freeze({ handles, aim, cast, touches, update, draw, clear, cadenceScale,
    get active() { return casts; }, get power() { return POWER_DRAFT; } });
})();
G.MegaGameplay?.register({ id: 'mega-signature-208', flag: 'mega208C145', ...G.MegaCrystal208 });
