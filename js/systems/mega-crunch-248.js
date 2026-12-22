/* Mega 248 signature (Mega Crunch): gameplay only; the picture is the accepted v46 pack (js/entities/mega-248-scene.js), owner 17.11
 * "248 animation is OK, I cannot see damage". MAIN 17.11 option B under the owner's rule "aim by type / burst on the first enemy" (as 282): the cast
 * picks the nearest live enemy in Rock Throw reach (G.MegaSignatures.aim) and the scene anchors the same frames so the jaws' centre lands
 * on it (bite point fixed at the cast). The cast replaces the native Rock Throw (no rock, no parallel damage).
 * Damage pieces = the drawn pieces around the bite point (pack v46, measured: jaws shut at 0.50 s, ellipse 58 x 38; shock ring grows to
 * 107 x 67 at 0.80 s): the bite hits once at 0.50 s, the ring once at 0.80 s, each enemy at most once per piece, through G.Combat.packHit
 * (numbers). Budget (DPS rule): the ordinary move's damage over DPS_WINDOW x1.10; the bite deals BITE_SHARE of it and the ring RING_SHARE,
 * so the bitten enemy (inside both) takes x1.10 of Rock Throw's damage per second; a per-cast per-enemy accumulator caps it at 1 budget.
 * Inert unless G.MEGA_FLAGS.mega248C145 is exactly true (1.45; mega248V2, the visual's flag, is on in production). */
G.MegaCrunch248 = (() => {
  const ID = 'mega-signature-248';
  const DPS_WINDOW = 3.0;
  // DRAFT knobs for the owner: split of the cast's budget between the bite and the ring (sum 1, as 282's 0.70 / 0.30).
  const BITE_SHARE = 0.70, RING_SHARE = 0.30;
  // ONE per-form constant (brief ADDENDUM 2): run-level parity; 1 for an aimed move unless its solo run falls below Rock Throw's.
  const RUN_PARITY_K = 1;
  const PIECES = Object.freeze([
    Object.freeze({ name: 'bite', at: 0.50, rx: 58, ry: 38, share: BITE_SHARE }),
    Object.freeze({ name: 'ring', at: 0.80, rx: 107, ry: 67, share: RING_SHARE })
  ]);
  const DURATION = 80 / 60;
  let casts = [];
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega248C145 === true;
  const inPiece = (c, p, e) => { const dx = (e.x - c.x) / p.rx, dy = (e.y - c.y) / p.ry; return dx * dx + dy * dy <= 1; };
  const budget = (pl, m) => RUN_PARITY_K * m.dmg * pl.atk * DPS_WINDOW / Math.max(0.05, m.cd * (Number.isFinite(pl.cdMul) ? pl.cdMul : 1));

  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    const t = alive(sig?.target) ? sig.target : null;
    if (!t) return false;
    const at = { x: t.x, y: t.y };                                    // the bite point: the target's place at the cast (the jaws do not chase)
    casts.push({ id: ID, pl, m, t: 0, at, done: new Set(), dealt: new Map() });
    G.MegaSignatureFX?.cast(pl, m, { ghost: false, target: t, x: at.x, y: at.y });
    return true;
  }

  function strike(rec) {
    const amount = budget(rec.pl, rec.m);
    for (let i = 0; i < PIECES.length; i++) {
      const p = PIECES[i];
      if (rec.done.has(i) || rec.t < p.at) continue;
      rec.done.add(i);
      for (const e of G.EnemyMgr?.all?.() || []) {
        if (!alive(e) || !inPiece(rec.at, p, e)) continue;
        const sent = rec.dealt.get(e) || 0, give = Math.min(amount * p.share, amount - sent);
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
      strike(rec);
      if (rec.done.size >= PIECES.length || rec.t >= DURATION) casts.splice(i, 1);
    }
  }

  function clear(owner) { casts = owner ? casts.filter(c => c.pl !== owner) : []; }

  return Object.freeze({ handles, cast, update, clear, budget, pieces: PIECES, get dpsWindow() { return DPS_WINDOW; },
    get runParityK() { return RUN_PARITY_K; }, get active() { return casts.length; } });
})();
