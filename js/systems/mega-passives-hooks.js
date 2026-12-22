/* Mega passive hooks and solo combat adapter (flag OFF).
 * Contract:
 *  - G.MegaPassives.FLAG is the module default and is false. create() returns the shared inert runtime unless the caller
 *    passes opts.enabled === true, so a host that does not opt in gets zero effect (no state, no listeners, no output).
 *  - Deterministic: no random source, no wall clock. Time only advances through tick(dt). Same call sequence = same output.
 *  - Output only: hooks return/emit plain request objects for a host to apply later. They never touch HP, resources,
 *    rewards, economy or shiny state, and no request type carries such a field (whitelist REQUEST_TYPES).
 *  - Lifecycle: start() arms, stop() clears all state and listeners. After stop() every hook is inert again.
 *  - Extra hits (echo, repeat, extra strike, arc, pierce, retaliation) are flagged isExtra by the host and never retrigger
 *    passives (no recursion). Numbers come from G.MegaPassivesDraft and are DRAFT for owner playtest, not approved balance.
 */
G.MegaPassives = (() => {
  const FLAG = true;
  const REQUEST_TYPES = Object.freeze(['burst', 'heal', 'shield', 'repeatHit', 'extraStrike', 'arc', 'aura', 'slow', 'trail', 'mark', 'dot', 'speedBuff', 'pierce', 'echo', 'retaliate', 'curse', 'weaken']);
  const inert = Object.freeze({
    active: false, start() {}, stop() {}, tick: () => [], dash() {}, directHit: () => ({ mul: 1, requests: [] }), kill: () => [],
    damageTaken: ev => ({ amount: ev && Number.isFinite(ev.amount) ? ev.amount : 0, requests: [], survived: false }),
    modifiers: () => ({ speedMul: 1, slowDurationMul: 1, cdMul: 1, signatureCdMul: 1 }), subscribe: () => () => {}
  });
  const MAXDT = 10; // per-tick cap in seconds; bounds elapsed-interval catch-up (not a balance value)
  const num = (v, d = 0) => (Number.isFinite(v) ? v : d);

  function build(def) {
    const R = def.rules;
    const has = t => R.find(r => r.t === t) || null;
    const fresh = () => ({ on: false, maxHp: 0, hp: 0, now: 0, idle: 0, moveT: 0, stillT: 0, moving: false, lastMoveT: 0, hits: 0, runFlags: null,
      cd: {}, seen: new Set(), pend: {}, stack: 0, streakId: null, streakN: 0, marks: new Map(),
      taken: 0, healT: 0, healReady: false, shieldT: 0, killHeal: { t: 0, sum: 0 }, buffUntil: -1, attacker: null, attackerUntil: -1, dashT: -1, pulseT: {}, busy: false });
    const S = { listeners: new Set(), ...fresh() };
    // Reset every piece of transformation state; keep only host subscriptions (stop() clears those separately).
    const reset = () => { const keep = S.listeners; for (const k of Object.keys(S)) delete S[k]; Object.assign(S, fresh(), { listeners: keep }); };
    const emit = (out, req) => { if (!S.on) return; out.push(Object.freeze(req)); const was = S.busy; S.busy = true; try { for (const fn of [...S.listeners]) if (S.on) fn(req); } finally { S.busy = was; } };
    const ready = (k, cd) => { if (S.now < (S.cd[k] ?? -1)) return false; S.cd[k] = S.now + cd; return true; };

    function inMul() {
      let m = 1;
      for (const r of R) if (r.t === 'inMul') {
        const w = r.when || 'always';
        if (w === 'still' && S.stillT < num(r.after)) continue;
        if (w === 'hpBelow' && !(S.maxHp > 0 && S.hp / S.maxHp < r.hp)) continue;
        m *= r.v;
      }
      return m;
    }
    function dmgBonus(ev) {
      let b = 0; const tid = ev.targetId, f = ev.flags || {};
      for (const r of R) {
        if (r.t === 'dmgMul') {
          const w = r.when || 'always';
          if (w === 'boss' && !ev.boss) continue;
          if (w === 'tgt:burning' && !f.burning) continue;
          if (w === 'tgt:slowed' && !f.slowed) continue;
          if (w === 'firstFull') { if (!(num(ev.hpFrac) >= 1) || S.seen.has(tid)) continue; S.seen.add(tid); }
          b += r.v;
        } else if (r.t === 'killStack') b += S.stack;
        else if (r.t === 'streak' && S.streakId === tid && S.streakN >= r.n) b += r.mul;
        else if (r.t === 'markAttacker' && S.attacker === tid && S.now < S.attackerUntil) b += r.mul;
      }
      return b;
    }
    function consumeCharges(ev, out) {
      let b = 0;
      for (const r of R) {
        const k = r.t;
        if (k === 'chargeIdle' && S.idle >= r.after) { b += r.mul; if (!r.keep) S.idle = 0; }
        else if (k === 'chargeMove' && S.moveT >= r.after && ready('chargeMove', r.cd)) { b += r.mul; S.moveT = 0; }
        else if (k === 'chargeDash' && S.dashT >= 0 && S.now - S.dashT <= r.window && ready('chargeDash', r.cd)) { b += r.mul; S.dashT = -1; }
        else if (k === 'moveBuff' && S.moveT >= r.after) b += r.mul;
        else if (k === 'chargeHeal' && S.healReady) { S.healReady = false; S.healT = 0; emit(out, { type: 'heal', pct: r.pct, ofMaxHp: true, source: 'chargeHeal' }); }
        else if (k === 'chargeMoveClean' && S.moveT >= r.after && S.idle >= r.after) { S.moveT = 0; emit(out, { type: 'pierce', ...r.req, targetId: ev.targetId }); }
        else if (k === 'markConsume') {
          const m0 = S.marks.get(ev.targetId), m = m0 && S.now < m0.until ? m0 : null;
          if (m0 && !m) S.marks.delete(ev.targetId);
          if (m) { b += r.mul; S.marks.delete(ev.targetId); S.cd['mk' + ev.targetId] = S.now + r.cdPerFoe; }
          else if (S.now >= (S.cd['mk' + ev.targetId] ?? -1) && !m) { S.marks.set(ev.targetId, { until: S.now + r.dur }); emit(out, { type: 'mark', targetId: ev.targetId, dur: r.dur }); }
        } else if (k === 'markDot') {
          if (S.marks.size && !S.marks.has(ev.targetId)) S.marks.clear();
          S.marks.set(ev.targetId, { until: S.now + r.dur });
          emit(out, { type: 'mark', targetId: ev.targetId, dur: r.dur, refreshOnly: true });
          emit(out, { type: 'dot', targetId: ev.targetId, frac: r.frac, dur: r.dur, perSecond: true, noStack: true });
        }
      }
      return b;
    }

    function directHit(ev) {
      const out = [];
      if (!S.on || S.busy || !ev) return { mul: 1, requests: out };
      if (ev.isExtra) return { mul: 1, requests: out };
      S.hits++;
      const tid = ev.targetId, st = has('streak');
      if (st) { if (S.streakId === tid) S.streakN++; else { S.streakId = tid; S.streakN = 1; } }
      const mul = 1 + dmgBonus(ev) + consumeCharges(ev, out);
      for (const r of R) {
        if (r.t === 'nth' && S.hits % r.n === 0) {
          const q = { ...r.req, targetId: tid };
          if (q.type === 'speedBuff') { q.refreshOnly = true; S.buffUntil = S.now + q.dur; S.buffMul = q.mul; }
          emit(out, q);
        } else if (r.t === 'echo') emit(out, { type: 'echo', frac: r.frac, targetId: tid, noRecursion: true });
        else if (r.t === 'onHit') emit(out, { ...r.req, targetId: tid });
      }
      return { mul, requests: S.on ? out : [] };
    }
    function kill(ev) {
      const out = [];
      if (!S.on || S.busy || !ev || ev.isExtra) return out;
      for (const r of R) {
        if (r.t === 'killBurst') {
          if (r.needs === 'burning' && !(ev.flags && ev.flags.burning)) continue;
          if (ready('killBurst', r.cd)) emit(out, { type: 'burst', frac: r.frac, radius: r.radius, at: ev.at || null });
        } else if (r.t === 'killHeal') {
          if (S.now - S.killHeal.t >= 1) { S.killHeal.t = S.now; S.killHeal.sum = 0; }
          const add = Math.min(r.pct, Math.max(0, r.capPerSec - S.killHeal.sum));
          if (add > 0) { S.killHeal.sum += add; emit(out, { type: 'heal', pct: add, ofMaxHp: true, source: 'kill' }); }
        } else if (r.t === 'killStack') S.stack = Math.min(r.cap, S.stack + r.per);
      }
      return S.on ? out : [];
    }
    function damageTaken(ev) {
      const out = [];
      const raw = ev && Number.isFinite(ev.amount) ? Math.max(0, ev.amount) : 0;
      if (!S.on || S.busy) return { amount: raw, requests: out, survived: false };
      S.hp = num(ev.hp, S.hp);
      S.maxHp = num(ev.maxHp, S.maxHp);
      let amount = raw * inMul();
      // Deterministic dodge (no random source): every n-th incoming hit while transformed is fully avoided.
      const dg = has('dodge'); S.taken++;
      if (dg && raw > 0 && S.taken % dg.n === 0) amount = 0;
      const shield = Math.min(amount, num(ev.shield));
      if (amount > shield) S.idle = 0;
      S.attacker = ev.sourceId ?? null;
      let survived = false, survivorHp;
      const so = has('surviveOnce');
      if (so && S.hp - (amount - shield) <= 0 && S.runFlags && !S.runFlags[def.key + ':survived']) {
        S.runFlags[def.key + ':survived'] = true; survived = true;
        survivorHp = S.maxHp * so.hpFrac;
        amount = shield + Math.max(0, S.hp - survivorHp);
      }
      for (const r of R) {
        if (r.t === 'retaliate' && amount > shield && ready('retaliate', r.cd)) emit(out, { type: 'retaliate', frac: r.frac, radius: r.radius, isExtra: true });
        else if (r.t === 'markAttacker') { S.attacker = ev.sourceId ?? null; S.attackerUntil = S.now + r.dur; emit(out, { type: 'mark', targetId: ev.sourceId ?? null, dur: r.dur, single: true }); }
        else if (r.t === 'moveBuff' && amount > shield) S.moveT = 0;
      }
      return { amount, requests: S.on ? out : [], survived, survivorHp };
    }
    function tick(dt, st = {}) {
      const out = [];
      if (!S.on || S.busy || !(typeof dt === 'number' && dt > 0 && Number.isFinite(dt))) return out;
      dt = Math.min(dt, MAXDT);
      S.now += dt; S.idle += dt;
      for (const [id, m] of S.marks) if (S.now >= m.until) S.marks.delete(id);
      S.moving = !!st.moving; if (Number.isFinite(st.hp)) S.hp = st.hp;
      if (S.moving) { S.moveT += dt; S.stillT = 0; } else { S.stillT += dt; const mb = has('moveBuff'); if (!mb || S.stillT >= mb.clearStill) S.moveT = 0; }
      if (st.dashed) S.dashT = S.now;
      for (const r of R) {
        if (r.t === 'pulse') {
          S.pulseT[r.every] = (S.pulseT[r.every] || 0) + dt;
          while (S.pulseT[r.every] >= r.every) { S.pulseT[r.every] -= r.every; emit(out, { ...r.req, isExtra: true, at: 'self' }); }
        } else if (r.t === 'regen') emit(out, { type: 'heal', pct: r.pct * dt, ofMaxHp: true, source: 'regen' });
        else if (r.t === 'trail' && S.moving) { S.pend.trail = (S.pend.trail || 0) + dt; while (S.pend.trail >= r.every) { S.pend.trail -= r.every; emit(out, { type: 'trail', dur: r.dur, frac: r.frac, perFoeCd: r.perFoeCd }); } }
        else if (r.t === 'chargeHeal') { S.healT += dt; if (S.healT >= r.every) S.healReady = true; }
        else if (r.t === 'shieldTimed') { S.shieldT += dt; while (S.shieldT >= r.every) { S.shieldT -= r.every; emit(out, { type: 'shield', pct: r.pct, ofMaxHp: true, noStack: true }); } }
        else if (r.t === 'shieldIdle' && S.idle >= r.after && ready('shieldIdle', r.cd)) emit(out, { type: 'shield', pct: r.pct, ofMaxHp: true, noStack: true });
      }
      if (S.buffUntil >= 0 && S.now >= S.buffUntil) S.buffUntil = -1;
      return out;
    }
    return Object.freeze({
      active: true,
      start(ctx = {}) { reset(); Object.assign(S, { on: true, maxHp: num(ctx.maxHp), hp: num(ctx.maxHp), runFlags: ctx.runFlags || {} }); },
      stop() { reset(); S.listeners.clear(); },
      tick, directHit, kill, damageTaken,
      dash() { if (S.on) S.dashT = S.now; },
      modifiers() {
        if (!S.on) return { speedMul: 1, slowDurationMul: 1, cdMul: 1, signatureCdMul: 1 };
        const sp = has('speed'), sh = has('slowShorten');
        return { speedMul: (sp ? sp.mul : 1) * (S.buffUntil >= 0 ? 1 + num(S.buffMul) : 1), slowDurationMul: sh ? sh.mul : 1, cdMul: cdMulOf(def, false), signatureCdMul: cdMulOf(def, true) };
      },
      subscribe(fn) { if (typeof fn !== 'function') return () => {}; S.listeners.add(fn); return () => S.listeners.delete(fn); }
    });
  }
  /* Cooldown multiplier of a passive: ordinary moves, or the Mega signature move when signature === true. Only a rule
   * with signature: true reaches the signature move (owner exception 17.11, DECISIONS.md:2241: Lopunny 3 s -> 2.25 s). */
  function cdMulOf(def, signature) {
    let m = 1;
    for (const r of (def && def.rules) || []) if (r.t === 'cdMul' && (!signature || r.signature === true)) m *= r.v;
    return m;
  }
  /* Host query without a runtime: 1 unless opts.enabled === true (flag OFF = zero effect). */
  function cooldownMul(key, opts) {
    if (!opts || opts.enabled !== true) return 1;
    return cdMulOf(G.MegaPassivesDraft && G.MegaPassivesDraft.get(key), opts.signature === true);
  }
  /* Owner 17.11 (DECISIONS.md:2243, «Складываем»): Mega, passive and Mega level bonuses ADD:
   *   total = 1 + (megaMul - 1) + (passiveMul - 1) + levelBonus      (never multiplied together)
   * megaMul = G.MEGA.dmg (or .hp), passiveMul = directHit().mul, levelBonus = per-level fraction x (level - 1). */
  function combine(megaMul, passiveMul, levelBonus) {
    return 1 + (num(megaMul, 1) - 1) + (num(passiveMul, 1) - 1) + num(levelBonus, 0);
  }
  function create(key, opts) {
    if (!opts || opts.enabled !== true) return inert;
    const D = G.MegaPassivesDraft;
    const def = D && (opts.candidate === true ? D.candidate && D.candidate(key) : D.get(key));
    return def ? build(def) : inert;
  }
  const runs = new WeakMap();
  const leveledAttack = new WeakMap();

  function stop(player) {
    const run = runs.get(player);
    run?.binding?.runtime.stop();
    if (run) run.binding = null;
  }

  function binding(player) {
    if (!FLAG || !player) return null;
    const game = G.Game;
    const form = player.playerMega;
    if (player !== game?.player || player.remote || player.dead || player.visualDisposed ||
        game.training || game.daily || game.event || game.duel || G.Coop?.active || !form || form.kind === 'coop') {
      stop(player);
      return null;
    }
    let run = runs.get(player);
    if (!run || run.epoch !== game.runEpoch) {
      stop(player);
      run = { epoch: game.runEpoch, flags: {}, binding: null };
      runs.set(player, run);
    }
    if (run.binding?.form !== form) {
      stop(player);
      const runtime = G.MegaPassives.create(form.key, { enabled: true });
      runtime.start({ maxHp: player.maxHp, runFlags: run.flags });
      run.binding = { player, form, runtime, shield: 0, now: 0, dots: new Map(), controls: new WeakMap() };
    }
    return run.binding.runtime.active ? run.binding : null;
  }

  function modifiers(player) { return binding(player)?.runtime.modifiers(); }
  function recordDash(player) { binding(player)?.runtime.dash(); }
  function setAttackScale(player, scale) { if (player.playerMega) leveledAttack.set(player.playerMega, scale); }

  function attackScale(player) {
    if (player.playerMega.kind === 'ko') {
      const group = 1 + (player.mods?.buffs?.dmg || 0);
      const bonus = player.buffSrc?.koMega?.dmg || 0;
      return group / Math.max(Number.EPSILON, group - bonus);
    }
    return leveledAttack.get(player.playerMega) ?? G.MEGA_PLAYER?.attack ?? 1;
  }

  function liveEnemy(enemy) {
    return enemy && !enemy.dead && !enemy.remote && G.Moves12Combat?.control(enemy)?.kind !== 'charm';
  }

  function prepareHit(player, enemy, damage, extra, range) {
    if (extra || !(damage > 0)) return null;
    const state = binding(player);
    if (!state || !liveEnemy(enemy) || enemy.id == null || !Number.isFinite(enemy.hp) || !Number.isFinite(enemy.maxHp) || enemy.maxHp <= 0) return null;
    const flags = { burning: enemy.burn > 0, slowed: enemy.slow > 0 };
    const event = { targetId: enemy.id, flags, boss: !!enemy.boss, hpFrac: enemy.hp / enemy.maxHp };
    const hit = state.runtime.directHit(event);
    const scale = attackScale(player);
    return { state, enemy, event, requests: hit.requests, range, damage: hit.mul === 1 ? damage : damage / scale * combine(scale, hit.mul, 0) };
  }

  function finishHit(hit) {
    if (!hit || binding(hit.state.player) !== hit.state) return;
    const { state, enemy, event, requests, damage, range } = hit;
    const killed = enemy.dead && event.hpFrac > 0;
    const killRequests = killed ? state.runtime.kill({ ...event, at: { x: enemy.x, y: enemy.y } }) : [];
    applyRequests(state, requests, damage, enemy, range);
    applyRequests(state, killRequests, damage);
  }

  function takeDamage(player, damage) {
    const state = binding(player);
    if (!state) return null;
    const hit = state.runtime.damageTaken({ amount: damage, hp: player.hp, maxHp: player.maxHp, shield: state.shield });
    const absorbed = Math.min(state.shield, hit.amount);
    state.shield -= absorbed;
    return { state, amount: hit.amount - absorbed, survivorHp: hit.survived ? hit.survivorHp : null, requests: hit.requests };
  }

  function finishDamage(hit) {
    if (hit && binding(hit.state.player) === hit.state) applyRequests(hit.state, hit.requests, hit.state.player.atk);
  }

  function extraDamage(state, enemy, damage) {
    if (!liveEnemy(enemy) || !(damage > 0) || binding(state.player) !== state) return;
    const before = Math.max(0, enemy.hp) + (enemy.shield || 0);
    const apply = () => enemy.hurt(damage, '#b8a6f0');
    if (G.Moves12Bridge) G.Moves12Bridge.withHit({ owner: state.player, source: 'mega-passive', noLink: true, isExtra: true }, apply);
    else apply();
    const loss = Math.max(0, before - Math.max(0, enemy.hp) - (enemy.shield || 0));
    state.player.dmgDealt += loss;
    G.RunStats?.damage('other', loss);
  }

  function nearby(at, radius, excluded, strongest) {
    if (!at || !Number.isFinite(radius) || radius <= 0) return [];
    const distance = enemy => G.U.dist2(at.x, at.y, enemy.x, enemy.y);
    return G.EnemyMgr.queryCircle(at.x, at.y, radius)
      .filter(enemy => enemy !== excluded && liveEnemy(enemy) && distance(enemy) <= radius * radius)
      .sort((left, right) => (strongest ? right.maxHp - left.maxHp : 0) || distance(left) - distance(right) || left.id - right.id);
  }

  function controlFor(state, enemy) {
    let control = state.controls.get(enemy);
    if (!control) { control = {}; state.controls.set(enemy, control); }
    return control;
  }

  function applySlow(enemy, amount, duration) {
    if (liveEnemy(enemy) && Number.isFinite(duration) && duration > 0) enemy.applySlow?.(amount, duration);
  }

  function applyRequests(state, requests, basis, target, range) {
    const player = state.player;
    for (const req of requests) {
      const damage = basis * req.frac;
      switch (req.type) {
        case 'repeatHit': case 'extraStrike': case 'echo':
          extraDamage(state, target, damage);
          break;
        case 'burst': case 'retaliate': case 'aura':
          for (const enemy of nearby(req.type === 'burst' ? req.at : player, req.radius)) {
            if (req.slow) applySlow(enemy, req.slow, req.slowDur);
            extraDamage(state, enemy, damage);
          }
          break;
        case 'arc': case 'curse': {
          const reach = range ?? G.Combat?.targetReach(player.activeMove());
          for (const enemy of nearby(target || player, reach, target, req.pick === 'strongest').slice(0, req.targets)) {
            if (req.type === 'arc') extraDamage(state, enemy, damage);
            else {
              controlFor(state, enemy).fearUntil = state.now + req.fear;
              state.dots.set(enemy, { dps: damage, left: req.dur, pending: 0, elapsed: 0 });
            }
          }
          break;
        }
        case 'slow':
          applySlow(target, req.amount, req.dur);
          break;
        case 'weaken':
          if (liveEnemy(target)) Object.assign(controlFor(state, target), { weaken: req.amount, weakenUntil: state.now + req.dur });
          break;
        case 'dot': {
          const existing = state.dots.get(target);
          state.dots.clear();
          if (liveEnemy(target)) state.dots.set(target, { dps: damage, left: req.dur, pending: existing?.pending ?? 0, elapsed: existing?.elapsed ?? 0 });
          break;
        }
        case 'heal':
          player.heal(player.maxHp * req.pct, 'mega-passive:' + state.form.key);
          break;
        case 'shield':
          state.shield = Math.max(state.shield, player.maxHp * req.pct);
          break;
      }
    }
  }

  function update(player, dt, moving) {
    const state = binding(player);
    if (!state || !Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, MAXDT);
    state.now += dt;
    for (const [enemy, dot] of state.dots) {
      if (!liveEnemy(enemy) || G.EnemyMgr.get(enemy.id) !== enemy) { state.dots.delete(enemy); continue; }
      const elapsed = Math.min(dt, dot.left);
      dot.left -= elapsed;
      dot.pending += dot.dps * elapsed;
      dot.elapsed += elapsed;
      if (dot.elapsed >= 1 || dot.left <= 0) {
        const damage = dot.left <= 0 ? Math.round(dot.pending) : Math.floor(dot.pending);
        extraDamage(state, enemy, damage);
        dot.pending = Math.max(0, dot.pending - damage);
        dot.elapsed %= 1;
      }
      if (dot.left <= 0 || enemy.dead) state.dots.delete(enemy);
    }
    const requests = state.runtime.tick(dt, { hp: player.hp, moving });
    if (requests.length) applyRequests(state, requests, player.atk);
  }

  function enemyControl(enemy) {
    const state = binding(G.Game?.player);
    const control = state?.controls.get(enemy);
    if (!control) return null;
    return { feared: control.fearUntil > state.now, weaken: control.weakenUntil > state.now ? control.weaken : 0 };
  }

  return Object.freeze({ FLAG, REQUEST_TYPES, create, inert, cooldownMul, combine, modifiers, recordDash, stop, setAttackScale,
    prepareHit, finishHit, takeDamage, finishDamage, update, enemyControl });
})();
