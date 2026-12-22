/* Mega 381 gameplay: the accepted charged beam sweeps out and back toward a live enemy.
 * Each sweep deals half of one native-DPS-equivalent cast budget per enemy through Combat.packHit.
 * The recipe supplies the actual drawn beam cells, not an expanded collision lane. Ground sparks are decorative;
 * their world positions are captured at emission and never recomputed from a later caster position. */
G.MegaLuster381 = (() => {
  const ID = 'mega-signature-381', STEP = 1 / 60, CAST_SECONDS = 3, LIFE = 1.9;
  const WIDTH = 34.4, BODY_H = 30, PR = 12, REACH = 260;
  let casts = [];
  const live = enemy => enemy && !enemy.dead && !enemy.remote && Number.isFinite(enemy.x) && Number.isFinite(enemy.y);
  const handles = move => move?.megaSignature === ID && G.MEGA_FLAGS?.mega381V1 === true;
  const origin = rec => ({ x: Math.round(rec.player.x), y: Math.round(rec.player.y) });
  // Eligibility requires actual painted-cell witnesses in BOTH budgeted sweeps.
  // Cache only identical relative points; moving actors are re-evaluated. No target or art radius is enlarged.
  const eligibility = new Map();
  const centre = player => player;
  function inside(player, enemy) {
    if (!live(enemy) || Math.hypot(enemy.x-player.x,enemy.y-player.y)>REACH) return false;
    const x=enemy.x-Math.round(player.x), y=enemy.y-Math.round(player.y), key=x+','+y;
    if (eligibility.has(key)) return eligibility.get(key);
    const recipe=window.Recipe381;
    if (!recipe?.hitCells) return false;
    const spec={a0:Math.atan2(y+BODY_H*.5,x),dir:1,W:WIDTH,bodyH:BODY_H,pr:PR};
    // Conservative witnesses at the centre of each full-width sweep. Each accepted point
    // is in actual native-timeline painted cells in BOTH passes; never widen geometry.
    // Two samples bound moving-coordinate misses independently of target count.
    let mask=0;
    for (const [pass,frame] of [[0,42],[1,75]]) {
      let t=0;for(let i=0;i<frame;i++)t+=STEP;
      if(recipe.hitCells(t,spec).some(([cx,cy,w,h])=>x>=cx&&x<cx+w&&y>=cy&&y<cy+h))mask|=1<<pass;
    }
    if(eligibility.size>=256) eligibility.clear();
    eligibility.set(key,mask===3);return mask===3;
  }
  // Advance one exact candidate per simulation tick; back off only after a complete miss sweep.
  // Keep a successful target across cooldowns as a fallback, but keep re-scanning (one candidate per tick)
  // only enemies strictly nearer than it, so a nearer eligible arrival is chosen for the next cast.
  const searches = new Map(), SEARCH_BACKOFF = 0.25;
  // Like fresh projectile selection, an unusable held target cannot retain its nearer-only sleep.
  function forgetHeld(state) { state.target=null; state.pool=null; state.cursor=0; state.next=-Infinity; }
  function advanceSearch(state, now) {
    if (state.target && !live(state.target)) forgetHeld(state);
    if (now < state.next || now === state.last) return;
    state.last=now;
    const player=state.player, held=state.target, dist=e=>Math.hypot(e.x-player.x,e.y-player.y);
    const limit=held ? dist(held) : REACH;
    if (!state.pool) {
      state.pool=(G.EnemyMgr?.all?.() || state.enemies || []).filter(e=>live(e) && e!==held && (held ? dist(e)<limit : dist(e)<=limit))
        .sort((a,b)=>dist(a)-dist(b));
      state.cursor=0;
      if(!state.pool.length){state.pool=null;if(held)state.next=now+SEARCH_BACKOFF;return;}
    }
    const target=state.pool[state.cursor++];
    if (target && live(target) && (!held || dist(target)<limit) && inside(player,target)) { state.target=target; state.pool=null; return; }
    if (state.cursor>=state.pool.length) { state.pool=null; state.next=now+SEARCH_BACKOFF; }
  }
  function search(player, enemies) {
    const now=player.combatT ?? G.Game?.st?.time ?? 0;
    let state=searches.get(player);
    if (!state) { state={player,enemies,next:-Infinity,last:-Infinity,pool:null,cursor:0,target:null}; searches.set(player,state); }
    state.enemies=enemies;
    if (state.target && (!live(state.target) || !inside(player,state.target))) forgetHeld(state);
    advanceSearch(state,now);
    const target=state.target;
    return target ? {target,x:target.x,y:target.y,angle:Math.atan2(target.y-player.y,target.x-player.x)} : null;
  }
  function updateSearches() {
    for (const [player,state] of searches) {
      if (player.dead || player.visualDisposed || G.MEGA_FLAGS?.mega381V1 !== true) { searches.delete(player); continue; }
      advanceSearch(state,player.combatT ?? G.Game?.st?.time ?? 0);
    }
  }
  const nearest = player => search(player,G.EnemyMgr?.all?.())?.target || null;
  const castK = (move, player) => CAST_SECONDS / Math.max(0.05, move.cd * player.cdMul);

  function cfg(rec) {
    const at = origin(rec);
    return { a0: rec.angle, dir: 1, W: WIDTH, bodyH: BODY_H, pr: PR,
      groundMarks: rec.marks.map(mark => ({ x: mark.x - at.x, y: mark.y - at.y })) };
  }
  function aim(rec) {
    if (!live(rec.target)) rec.target = nearest(rec.player);
    if (live(rec.target)) {
      const at = origin(rec);
      // The accepted beam starts halfway up the body, so aim its drawn centre toward the enemy's world point.
      rec.angle = Math.atan2(rec.target.y - at.y + BODY_H * 0.5, rec.target.x - at.x);
    }
  }
  function cast(player, move, signature, ghost) {
    if (ghost || !player || player.dead || !Number.isFinite(player.x) || !Number.isFinite(player.y)) return false;
    const target = live(signature?.target) ? signature.target : nearest(player);
    if (!target || !inside(player,target)) return false;
    const rec = { player, move, target, angle: 0, t: 0, age: 0, marks: [], hit: [new Set(), new Set()], over: false,
      budget: move.dmg * player.atk * castK(move, player) };
    aim(rec); casts.push(rec);
    G.MegaSignatureFX?.cast(player, move, { ghost: false, target, luster: rec });
    return true;
  }
  function tick(rec) {
    const recipe = window.Recipe381, geo = recipe.geometry;
    aim(rec);
    const spec = cfg(rec), at = origin(rec);
    while (rec.marks.length < 24 && rec.t + 1e-9 >= geo.charge + rec.marks.length * 0.04) {
      const point = recipe.groundPoint(rec.marks.length, spec);
      rec.marks.push({ x: at.x + point.x, y: at.y + point.y });
    }
    const cells = recipe.hitCells(rec.t, spec);
    if (!cells.length) return;
    const pass = Math.min(1, Math.floor(Math.max(0, rec.t - geo.charge) / geo.sweep));
    for (const enemy of G.EnemyMgr?.queryCircle?.(at.x, at.y, REACH + WIDTH * 2) || []) {
      if (!live(enemy) || rec.hit[pass].has(enemy)) continue;
      const x = enemy.x - at.x, y = enemy.y - at.y;
      if (!cells.some(([cx, cy, w, h]) => x >= cx && x < cx + w && y >= cy && y < cy + h)) continue;
      rec.hit[pass].add(enemy);
      G.Combat.packHit(rec.player, enemy, rec.budget / 2, rec.move, { luster: true, sweep: pass });
    }
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    updateSearches();
    for (const rec of casts) {
      if (rec.player.dead || rec.player.visualDisposed) { rec.over = true; continue; }
      rec.age += dt;
      while (rec.t + STEP <= Math.min(rec.age, LIFE) + 1e-9) { rec.t += STEP; tick(rec); }
      if (rec.age >= LIFE) rec.over = true;
    }
    casts = casts.filter(rec => !rec.over);
  }
  function clear(owner) {
    if (owner) searches.delete(owner); else searches.clear();
    for (const rec of casts) if (!owner || rec.player === owner) rec.over = true;
    casts = owner ? casts.filter(rec => rec.player !== owner) : [];
  }
  return Object.freeze({ handles, cast, update, clear, cfg, origin, castK, centre, inside, search, get active() { return casts.length; } });
})();
