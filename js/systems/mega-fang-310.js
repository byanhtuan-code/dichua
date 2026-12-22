/* Mega 310 gameplay. The accepted seven-bite recipe supplies timing and the actual jaw pixel rectangles.
 * Targets track living enemies until each bite lands; landed marks keep their world coordinates while the hero walks away.
 * Replaces Thunder Shock only under mega310V1. Damage uses the ordinary packHit path; the release flag stays OFF. */
G.MegaFang310 = (() => {
  const ID = 'mega-signature-310', CADENCE = 3, BITES = 7, FIRST = 0.133, GAP = 0.155, CLOSE = 0.10, DURATION = 2;
  let active = [];
  let remainder = new WeakMap();
  const live = e => !!e && !e.dead && !e.remote && Number.isFinite(e.x) && Number.isFinite(e.y);
  const enemies = () => (G.EnemyMgr?.all?.() || []).filter(live);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega310V1 === true;
  const nearest = (at, pool) => pool.reduce((best, e) => !best || Math.hypot(e.x - at.x, e.y - at.y) < Math.hypot(best.x - at.x, best.y - at.y) ? e : best, null);
  const budget = (pl, m) => m.dmg * pl.atk * Math.max(1, m.count | 0) * CADENCE / Math.max(0.05, m.cd * pl.cdMul);
  // At the bite, the accepted recipe centres its jaws bodyH/2 above its chain point.
  function track(rec, slot) {
    if (!live(slot.target)) slot.target = nearest(slot, enemies());
    if (!slot.target) return;
    slot.x = slot.target.x;
    slot.y = slot.target.y - (slot.target.bodyH || 44) / 2 + rec.cfg.bodyH / 2;
  }
  function cast(pl, m, aim, ghost) {
    if (ghost || !pl || pl.dead || !live(aim?.target)) return false;
    const pool = enemies(), used = new Set(), origin = { x: pl.x, y: pl.y }, slots = [];
    let target = aim.target;
    for (let i = 0; i < BITES; i++) {
      used.add(target);
      slots.push({ target, x: target.x, y: target.y, landed: false });
      const linked = pool.filter(e => e !== target && Math.hypot(e.x - target.x, e.y - target.y) <= 170);
      target = nearest(target, linked.filter(e => !used.has(e))) || nearest(target, linked) || target;
    }
    const cfg = { bodyH: 44, jawS: 2, dashY: 25, dashDelay: 0.117, flashDelay: 0.167, riderHold: 0.15,
      early: { end: 0.15, lift: [[0, 4.1], [0.0167, 4.1], [0.0333, 10], [0.1167, 10], [0.1333, 11.9], [0.15, 11.9]] }, chain: [] };
    // Carry the fractional HP across casts instead of permanently rounding away the DPS-equivalence fraction.
    const wanted = budget(pl, m) + (remainder.get(pl) || 0), amount = Math.round(wanted);
    remainder.set(pl, wanted - amount);
    const rec = { owner: pl, move: m, origin, cfg, slots, time: 0, next: 0, amount };
    for (const slot of slots) track(rec, slot);
    sync(rec);
    active.push(rec);
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, record: rec });
    return true;
  }
  function sync(rec) {
    rec.cfg.chain = rec.slots.map((s, i) => ({ tb: FIRST + i * GAP, x: s.x - rec.origin.x, y: s.y - rec.origin.y }));
  }
  function overlaps(rect, rec, e) {
    const x = e.x - rec.origin.x, y = e.y - (e.bodyH || 44) / 2 - rec.origin.y, r = Math.max(0, e.r || 0);
    const dx = x - Math.max(rect[0], Math.min(rect[0] + rect[2], x));
    const dy = y - Math.max(rect[1], Math.min(rect[1] + rect[3], y));
    return dx * dx + dy * dy <= r * r;
  }
  function bite(rec, i) {
    // Use exactly the recipe frame at jaw closure even when a long simulation frame crosses several bite times.
    const t = FIRST + i * GAP + CLOSE;
    const rects = window.Recipe310.biteRects(rec.cfg, i, t);
    // Enemy.hurt rounds each hit. Distribute the rounded cumulative budget so seven small hits do not lose seven rounding fractions.
    const amount = Math.round(rec.amount * (i + 1) / BITES) - Math.round(rec.amount * i / BITES);
    for (const e of enemies()) if (rects.some(rect => overlaps(rect, rec, e))) G.Combat.packHit(rec.owner, e, amount, rec.move, { tick: i, damageLimit: Infinity });
    rec.slots[i].landed = true;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (G.MEGA_FLAGS?.mega310V1 !== true) { clear(); return; }
    for (const rec of active) {
      if (rec.owner.dead || rec.owner.visualDisposed) continue;
      rec.time += dt;
      for (const slot of rec.slots) if (!slot.landed) track(rec, slot);
      sync(rec);
      while (rec.next < BITES && rec.time + 1e-9 >= FIRST + rec.next * GAP + CLOSE) {
        const slot = rec.slots[rec.next];
        if (slot.target && !live(slot.target)) { track(rec, slot); sync(rec); }
        bite(rec, rec.next++);
      }
    }
    active = active.filter(rec => !rec.owner.dead && !rec.owner.visualDisposed && rec.time < DURATION);
  }
  const clear = owner => { active = owner ? active.filter(rec => rec.owner !== owner) : []; if (owner) remainder.delete(owner); else remainder = new WeakMap(); };
  return Object.freeze({ handles, cast, update, clear, budget, get cadence() { return CADENCE; }, get active() { return active; } });
})();
G.MegaGameplay?.register({ id: 'mega-signature-310', flag: 'mega310V1', ...G.MegaFang310 });
