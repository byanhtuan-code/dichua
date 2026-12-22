/* Mega 475 signature (Mega Psycho Cut): gameplay and live picture, 1.45. The accepted gallery art (v10, tools/mega-475-reference/recipe.js)
 * is drawn here live, piece by piece, with the same primitives, palettes and timings, but placed in the world instead of baked around a
 * fixed harness (owner 17.11 ADDENDUM 3):
 *   - the two crescents launch from where the caster stands at launch and fly toward the nearest live enemy (aim fixed at launch);
 *   - an X mark appears at the world point where a crescent touched an enemy, stays there, and bursts DELAY s later;
 *   - no field rectangle is drawn (owner correction, 18.11).
 * Damage comes only from drawn pieces, through G.Combat.packHit (type, crit, run stats and damage numbers are the ordinary path):
 *   - a crescent hits an enemy whose body centre is inside the drawn crescent radius, once per crescent;
 *   - a burst hits enemies whose body centre is inside the drawn burst ring around the mark, once per mark.
 * Owner 17.11 spec: fixed 3 s cooldown (G.MegaSignatures contract), aim at the nearest enemy (projectile), damage x1.10 of the base move
 * per second (brief ADDENDUM 1). Inert unless G.MEGA_FLAGS.mega475V1 is exactly true (ships OFF). */
G.MegaPsychoCut475 = (() => {
  const ID = 'mega-signature-475';
  // Timings and sizes of the accepted recipe (reports/mega-craft-mf475-20261115/RECIPE.md, recipe.js): charge, speed, range, mark delay, burst.
  const CH = 0.45, SPD = 380, RANGE = 560, DELAY = 0.9, BURST = 0.45, N = 2, SPREAD = 0.32;
  // Drawn burst ring at its widest (recipe: d = 4 + 22, vertical squash 0.7) and the body centre above the feet used for hit tests.
  const BURST_RX = 26, BURST_RY = 26 * 0.7, BODY_DY = 14, MARK_DY = 12;
  // ONE constant (brief ADDENDUM 1, DPS rule): a cast deals what the base move deals over DPS_WINDOW seconds (the fixed 3 s cadence),
  // the signature copy already carries x1.10 (G.MegaSignatures POWER_DRAFT). A target touched by both crescents and both bursts takes
  // the whole budget; the split crescent : burst = 1 : 0.8 is the recipe's (second cut 0.8 x the first). DRAFT, not balance-tuned.
  const DPS_WINDOW = 3.0, BURST_K = 0.8;
  const budget = (pl, m) => m.dmg * pl.atk * DPS_WINDOW / Math.max(0.05, m.cd * (Number.isFinite(pl.cdMul) ? pl.cdMul : 1));
  const unit = (pl, m) => budget(pl, m) / (N * (1 + BURST_K));
  const PSY = ['#3a0430', '#c8207e', '#ff6bd6', '#ffb0ec', '#ffffff'], LEAF = ['#06301a', '#1e8a3e', '#5fd06a', '#b8f4bc', '#ffffff'];
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), TAU = Math.PI * 2;
  const hsh = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const out3 = u => 1 - Math.pow(1 - clamp(u), 3);
  const finite = (...v) => v.every(Number.isFinite);
  const alive = e => !!e && !e.dead && !e.remote && finite(e.x, e.y);
  const lift = () => G.LIFT ?? 0;
  let casts = [];

  const handles = m => m?.megaSignature === ID && G.MEGA_FLAGS?.mega475V1 === true;
  /* Drawn crescent radius at distance d along its path (recipe crescentPair). */
  const crescentR = d => Math.round(30 * (1 + 0.4 * d / RANGE));
  /* Body centre of an enemy in draw space (world x, world y - LIFT - BODY_DY). */
  const body = e => ({ x: e.x, y: e.y - lift() - BODY_DY });
  /* Centre of a crescent of a cast at time T, in draw space (null before launch or after its range). */
  function cutAt(rec, c, T) {
    if (!rec.launch || T < CH || T >= CH + RANGE / SPD) return null;
    const d = Math.min(RANGE, (T - CH) * SPD);
    return { x: rec.launch.x + c.cx0 + Math.cos(c.b) * d, y: rec.launch.y + c.cy0 + Math.sin(c.b) * d, d, r: crescentR(d) };
  }
  const inCut = (cut, e) => { const b = body(e); return Math.hypot(b.x - cut.x, b.y - cut.y) <= cut.r; };
  const inBurst = (mk, e) => { const b = body(e), dx = (b.x - mk.x) / BURST_RX, dy = (b.y - mk.y) / BURST_RY; return dx * dx + dy * dy <= 1; };
  // Admit only stationary targets intersected by BOTH drawn crescent paths at native simulation steps.
  const eligibility=new Map(), centre=player=>player;
  function inside(player,enemy) {
    if(!alive(enemy)||Math.hypot(enemy.x-player.x,enemy.y-player.y)>RANGE)return false;
    const x=enemy.x-player.x,y=enemy.y-player.y,key=x+','+y;if(eligibility.has(key))return eligibility.get(key);
    const a0=Math.atan2(y,x),rec={launch:{x:player.x,y:player.y-lift()}},cuts=[];
    for(let q=0;q<N;q++){const b=a0+(q-(N-1)/2)*SPREAD;cuts.push({b,cx0:Math.cos(b)*18,cy0:-14+Math.sin(b)*10});}
    let mask=0,t=0;for(let frame=1;frame<=Math.ceil((CH+RANGE/SPD)*60);frame++){
      t+=1/60;for(let i=0;i<N;i++){if(mask&(1<<i))continue;const c=cutAt(rec,cuts[i],t);if(c&&inCut(c,enemy))mask|=1<<i;}if(mask===3)break;
    }
    if(eligibility.size>=256)eligibility.clear();eligibility.set(key,mask===3);return mask===3;
  }
  function deliver(rec,enemy,amount,piece) {
    const remaining=rec.budget-(rec.spent.get(enemy)||0);
    if(remaining<=1e-9)return;
    const bounded=Math.min(amount,remaining);rec.spent.set(enemy,Math.min(rec.budget,(rec.spent.get(enemy)||0)+bounded));
    G.Combat.packHit(rec.pl,enemy,bounded,rec.m,{piece});
  }
  // Advance one exact candidate per simulation tick; back off only after a complete miss sweep.
  // Keep a successful target across cooldowns as a fallback, but keep re-scanning (one candidate per tick)
  // only enemies strictly nearer than it, so a nearer eligible arrival is chosen for the next cast.
  const searches = new Map(), SEARCH_BACKOFF = 0.25;
  // Like fresh projectile selection, an unusable held target cannot retain its nearer-only sleep.
  function forgetHeld(state) { state.target=null; state.pool=null; state.cursor=0; state.next=-Infinity; }
  function advanceSearch(state, now) {
    if (state.target && !alive(state.target)) forgetHeld(state);
    if (now < state.next || now === state.last) return;
    state.last=now;
    const player=state.player, held=state.target, dist=e=>Math.hypot(e.x-player.x,e.y-player.y);
    const limit=held ? dist(held) : RANGE;
    if (!state.pool) {
      state.pool=(G.EnemyMgr?.all?.() || state.enemies || []).filter(e=>alive(e) && e!==held && (held ? dist(e)<limit : dist(e)<=limit))
        .sort((a,b)=>dist(a)-dist(b));
      state.cursor=0;
      if(!state.pool.length){state.pool=null;if(held)state.next=now+SEARCH_BACKOFF;return;}
    }
    const target=state.pool[state.cursor++];
    if (target && alive(target) && (!held || dist(target)<limit) && inside(player,target)) { state.target=target; state.pool=null; return; }
    if (state.cursor>=state.pool.length) { state.pool=null; state.next=now+SEARCH_BACKOFF; }
  }
  function search(player, enemies) {
    const now=player.combatT ?? G.Game?.st?.time ?? 0;
    let state=searches.get(player);
    if (!state) { state={player,enemies,next:-Infinity,last:-Infinity,pool:null,cursor:0,target:null}; searches.set(player,state); }
    state.enemies=enemies;
    if (state.target && (!alive(state.target) || !inside(player,state.target))) forgetHeld(state);
    advanceSearch(state,now);
    const target=state.target;
    return target ? {target,x:target.x,y:target.y,angle:Math.atan2(target.y-player.y,target.x-player.x)} : null;
  }
  function updateSearches() {
    for (const [player,state] of searches) {
      if (player.dead || player.visualDisposed || G.MEGA_FLAGS?.mega475V1 !== true) { searches.delete(player); continue; }
      advanceSearch(state,player.combatT ?? G.Game?.st?.time ?? 0);
    }
  }
  const nearest = (pl,enemies) => search(pl,enemies)?.target || null;

  function cast(pl, m, sig, ghost) {
    if (ghost || !pl || pl.dead || !finite(pl.x, pl.y)) return false;
    const target = alive(sig?.target) ? sig.target : nearest(pl, G.EnemyMgr?.all?.());
    if (!target || !inside(pl,target)) return false;
    // Fixed cast point for world-space effects; the removed dim rectangle never follows the caster.
    const rec = { id: ID, pl, m, t: 0, origin: { x: pl.x, y: pl.y - lift() }, target, aimPoint: target ? { x: target.x, y: target.y } : null,
      a0: Number.isFinite(sig?.angle) ? sig.angle : (target ? Math.atan2(target.y - pl.y, target.x - pl.x) : (pl.aim || 0)),
      launch: null, cuts: [], marks: [], endT: Infinity, budget: budget(pl,m), spent: new Map() };
    casts.push(rec);
    return true;
  }

  /* At launch the crescents leave from the caster's feet of that moment, aimed at the target's position of that moment. */
  function launch(rec) {
    const pl = rec.pl, t = rec.target;
    if (alive(t)) rec.a0 = Math.atan2(t.y - pl.y, t.x - pl.x);
    rec.launch = { x: pl.x, y: pl.y - lift() };
    for (let q = 0; q < N; q++) { const b = rec.a0 + (q - (N - 1) / 2) * SPREAD; rec.cuts.push({ b, cx0: Math.cos(b) * 18, cy0: -14 + Math.sin(b) * 10, seen: new Set() }); }
  }

  function step(rec, enemies) {
    const T = rec.t, pl = rec.pl, u = rec.budget / (N * (1 + BURST_K));
    if (!rec.launch && T >= CH) launch(rec);
    for (const c of rec.cuts) {
      const cut = cutAt(rec, c, T);
      if (!cut) continue;
      for (const e of enemies) if (alive(e) && !c.seen.has(e) && inCut(cut, e)) {
        c.seen.add(e);
        // The mark stays at the world point where the crescent touched the enemy (never follows the enemy or the caster).
        rec.marks.push({ x: e.x, y: e.y - lift() - MARK_DY, th: T, k: rec.marks.length, done: false });
        deliver(rec,e,u,'cut');
      }
    }
    for (const mk of rec.marks) if (!mk.done && T >= mk.th + DELAY) {
      mk.done = true;
      for (const e of enemies) if (alive(e) && inBurst(mk, e)) deliver(rec,e,BURST_K*u,'burst');
    }
    if (rec.launch && T >= CH + RANGE / SPD && rec.marks.every(mk => mk.done)) {
      const last = rec.marks.reduce((a, mk) => Math.max(a, mk.th + DELAY), CH + RANGE / SPD);
      rec.endT = Math.min(rec.endT, last);
    }
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    updateSearches();
    if (!casts.length) return;
    const enemies = G.EnemyMgr?.all?.() || [];
    for (let i = casts.length - 1; i >= 0; i--) {
      const rec = casts[i];
      rec.t += dt;
      if (!rec.pl.dead) step(rec, enemies);
      if (rec.t >= rec.endT + BURST || (rec.pl.dead && rec.t >= CH + RANGE / SPD + DELAY + BURST)) casts.splice(i, 1);
    }
  }

  function clear(owner) { if(owner) searches.delete(owner); else searches.clear(); casts = owner ? casts.filter(c => c.pl !== owner) : []; }

  // Drawing: the recipe primitives, in world pixels (the game camera scales them, nearest neighbour).
  let g;
  const A = a => { g.globalAlpha = clamp(a) * g._k; };
  const px = (x, y, s, c, a = 1) => { A(a); g.fillStyle = c; g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  const disc = (x, y, r, c, sq = 0.62, a = 1) => { A(a); g.fillStyle = c; const ry = Math.max(1, r * sq); for (let dy = -Math.floor(ry / 2) * 2; dy < ry; dy += 2) { const k = (dy + 1) / ry, w = Math.round(r * Math.sqrt(Math.max(0, 1 - k * k))); g.fillRect(Math.round(x) - w, Math.round(y + dy), w * 2, 2); } };
  const rg = (x, y, r, c, s = 3, sq = 0.62, a = 1) => { const n = Math.max(16, Math.round(TAU * r * (1 + sq) / 2 / (0.8 * s))); for (let q = 0; q < n; q++) { const an = q / n * TAU; px(x + Math.cos(an) * r, y + Math.sin(an) * r * sq, s, c, a); } };
  const seg = (x0, y0, x1, y1, c, s, a = 1) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / s)); for (let i = 0; i <= n; i++) px(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, s, c, a); };
  const spark = (x, y, c, k) => { px(Math.round(x / 2) * 2, Math.round(y / 2) * 2, 2, c, k > 0.66 ? 1 : k > 0.33 ? 0.66 : 0.33); };
  const FLAME = ['..o..', '.odo.', '.odo.', 'odmdo', 'omlmo', 'omwmo', '.ooo.'], SH = { o: 0, d: 1, m: 2, l: 3, w: 4 };
  const flame = (x, y, P, a) => { A(a); FLAME.forEach((r, j) => { for (let i = 0; i < 5; i++) { const c = SH[r[i]]; if (c === undefined) continue; g.fillStyle = P[c]; g.fillRect(Math.round(x) - 2 + i, Math.round(y) - 3 + j, 1, 1); } }); };
  const CACHE = {};
  function crescentSpr(R, P) {
    const key = R + P[2]; if (CACHE[key]) return CACHE[key];
    if (typeof document === 'undefined') return null;
    const S = 2 * R + 4, c = document.createElement('canvas'); c.width = S; c.height = S; const k = c.getContext('2d'), o = 0.42 * R;
    for (let y = -R - 1; y <= R + 1; y++) for (let x = -R - 1; x <= R + 1; x++) {
      const d1 = Math.hypot(x, y), d2 = Math.hypot(x + o, y); if (d1 > R || d2 < 0.92 * R) continue;
      const edge = d2 - 0.92 * R, rim = R - d1;
      k.fillStyle = rim < 1.5 ? P[0] : edge < 1.5 ? P[4] : edge < 3.5 ? P[3] : edge < 7 ? P[2] : P[1]; k.fillRect(x + R + 2, y + R + 2, 1, 1);
    }
    return (CACHE[key] = c);
  }
  const crescent = (x, y, R, rot, P, a) => { const s = crescentSpr(R, P); if (!s) return; A(a); g.save(); g.translate(Math.round(x), Math.round(y)); g.rotate(rot); g.drawImage(s, -s.width / 2, -s.height / 2); g.restore(); };
  function crescentPair(cx, cy, a, d, fade) {
    const Rr = crescentR(d), spin = d * 0.012, ux = Math.cos(a), uy = Math.sin(a);
    for (let q = 4; q >= 1; q--) { const x = cx - ux * 9 * q, y = cy - uy * 9 * q; crescent(x, y - 3, Rr, a + 0.55 + spin, PSY, 0.12 * (5 - q) * fade); crescent(x, y + 3, Rr, a - 0.55 - spin, LEAF, 0.12 * (5 - q) * fade); }
    crescent(cx, cy - 3, Rr, a + 0.55 + spin, PSY, fade); crescent(cx, cy + 3, Rr, a - 0.55 - spin, LEAF, fade);
    disc(cx + ux * 4, cy, 3, '#ffffff', 1, fade);
  }
  function drawOne(rec) {
    const T = rec.t, o = rec.origin;
    if (T < CH) {
      // Charge: drawn on the caster (a wind-up on the body, like the caster's own animation).
      const pl = rec.pl, cx = pl.dead ? o.x : pl.x, cy = pl.dead ? o.y : pl.y - lift(), u = clamp(T / CH);
      g.save(); g.translate(Math.round(cx), Math.round(cy));
      rg(0, 0, 18 + 6 * u, PSY[2], 2, 0.62, 0.8); rg(0, 0, 12 + 4 * u, LEAF[2], 2, 0.62, 0.8);
      const y0 = -18, L = 4 + 14 * u; seg(4, y0, 4 + L, y0 - 0.7 * L, PSY[2], 3); seg(4, y0, 4 + L, y0 - 0.7 * L, PSY[4], 1); seg(-4, y0, -4 - 0.7 * L, y0 - 0.6 * L, LEAF[2], 3); seg(-4, y0, -4 - 0.7 * L, y0 - 0.6 * L, LEAF[4], 1);
      for (let q = 0; q < 10; q++) { const an = q / 10 * TAU + T * 4, d = (1 - u) * 28; px(Math.cos(an) * d, -14 + Math.sin(an) * d, 2, q % 2 ? PSY[3] : LEAF[3]); }
      for (let i = 0; i < 16; i++) { const t0 = hsh(i, 1) * CH, a = T - t0; if (a < 0 || a > 0.35) continue; const an = hsh(i, 2) * TAU, r = 10 + 6 * hsh(i, 3); flame(Math.cos(an) * r + (hsh(i, 4) * 20 - 10) * a, -14 + Math.sin(an) * r - (40 + 40 * hsh(i, 5)) * a, i % 2 ? PSY : LEAF, Math.min(1, (0.35 - a) / 0.35 * 1.6)); }
      g.restore();
      return;
    }
    const L0 = rec.launch || o;
    if (T < CH + 0.1) disc(L0.x, L0.y - 14, 60, '#ffffff', 1, 0.5 * (1 - (T - CH) / 0.1));
    for (const c of rec.cuts) {
      const cut = cutAt(rec, c, T);
      if (!cut) continue;
      const fade = 1 - clamp((cut.d / RANGE - 0.85) / 0.15);
      crescentPair(cut.x, cut.y, c.b, cut.d, fade);
      for (let i = 0; i < 16; i++) { const t0 = hsh(i, 6) * (T - CH), a = (T - CH) - t0; if (a > 0.35) continue; spark(cut.x - Math.cos(c.b) * 12 + (hsh(i, 7) * 12 - 6) - 80 * Math.cos(c.b) * a, cut.y + (hsh(i, 8) * 40 - 20) + (hsh(i, 9) * 40 - 20) * a, i % 2 ? '#ffb0ec' : '#b8f4bc', 1 - a / 0.35); }
    }
    for (const mk of rec.marks) {
      const mx = mk.x, my = mk.y, v = T - mk.th, i = mk.k;
      if (v >= 0 && v < 0.3) for (let k = 0; k < 6; k++) { const dr = Math.pow(0.9, 60 * v); spark(mx + (hsh(k, 10 + i) * 160 - 80) * v * dr * 0.5, my + 2 + (-80 + 120 * hsh(k, 11)) * v * dr * 0.5, k % 2 ? '#ffb0ec' : '#b8f4bc', 1 - v / 0.3); }
      if (v >= 0 && v < DELAY) { const on = Math.sin(T * 30) > 0; seg(mx - 6, my - 6, mx + 6, my + 6, on ? '#fff' : PSY[2], 2); seg(mx + 6, my - 6, mx - 6, my + 6, on ? '#fff' : LEAF[2], 2); }
      else if (v >= DELAY && v < DELAY + BURST) {
        const w = (v - DELAY) / BURST, L = 3 + out3(w) * 2, a = 1 - 0.8 * w;
        seg(mx - L, my - 0.8 * L, mx + L, my + 0.8 * L, PSY[2], 4, a); seg(mx + L, my - 0.8 * L, mx - L, my + 0.8 * L, LEAF[2], 4, a); seg(mx - L, my - 0.8 * L, mx + L, my + 0.8 * L, '#fff', 1, a); seg(mx + L, my - 0.8 * L, mx - L, my + 0.8 * L, '#fff', 1, a);
        for (let k = 0; k < 10; k++) { const an = k / 10 * TAU, d = 4 + out3(w) * 22; px(mx + Math.cos(an) * d, my + Math.sin(an) * d * 0.7, 2, k % 2 ? PSY[3] : LEAF[3], a); }
        if (w < 0.8) for (let k = 0; k < 10; k++) { const vv = v - DELAY, dr = Math.pow(0.9, 60 * vv); spark(mx + (hsh(k, 12) * 240 - 120) * vv * dr * 0.5, my + 2 + (-120 + 180 * hsh(k, 13)) * vv * dr * 0.5, k % 2 ? '#fff' : '#b8f4bc', 1 - vv / 0.4); }
      }
    }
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

  return Object.freeze({ handles, cast, update, clear, draw, budget, unit, centre, inside, search, inCut, inBurst, cutAt, crescentR, body,
    get casts() { return casts; }, get dpsWindow() { return DPS_WINDOW; }, get burstK() { return BURST_K; }, get count() { return N; },
    get timings() { return { CH, SPD, RANGE, DELAY, BURST }; }, get burstRadius() { return { x: BURST_RX, y: BURST_RY }; }, get active() { return casts.length; } });
})();
