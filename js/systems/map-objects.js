/* Map objects of the 1.1 economy. Every 240 s world phase places a fresh set around the player:
 * paid, free and cursed Pokeballs, Meowth's shop, a sleeping Snorlax, Ditto, summon altars and (1.1b)
 * difficulty altars. Pokeballs, Meowth, Snorlax and Ditto open with E (or the touch E button) in reach;
 * only altars still open by standing next to them. Gold rocks are world props (world.js). Objects are local
 * to each player, like altars and springs.
 * Difficulty altar (1.1b): stand 2 s; for the rest of the run +15% enemies, +10% enemy health and +20% gold
 * and stardust per altar, at once a free Pokeball and a yellow ticket; at most 3 per run (G.HARD_ALTAR). */
G.MapObj = (() => {
  const PHASE = 240;
  /* Yellow tickets of an altar (G.TICKETS.altarT1): the whole part, and one more with the fraction as chance. */
  function altarTickets(o) {
    const k = G.TICKETS.altarT1, n = Math.floor(k) + (Math.random() < k - Math.floor(k) ? 1 : 0);
    for (let i = 0; i < n; i++) G.Pickups.drop('ticket', o.x + 10 + 8 * i, o.y - 6, 1, 'altar');
  }
  const PLAN = { paid: 8, free: 2, cursed: 1, meowth: 1, snorlax: 1, ditto: 1, altar: [1, 2], hard: [2, 3] };
  const STAND = { altar: 2, hard: 2 };
  // Opened with E in reach, no waiting.
  const KEYED = new Set(['paid', 'free', 'cursed', 'meowth', 'snorlax', 'ditto', 'hypno']);
  const HARD = G.HARD_ALTAR = G.HARD_ALTAR || { max: 3, enemies: 0.15, hp: 0.10, reward: 0.20 };
  const DEX = { meowth: 52, snorlax: 143, ditto: 132, hypno: 97 };
  // DRAFT: owner playtest must approve the price multiplier and per-run limit.
  const HYPNO_K = 1;
  const HYPNO_MAX_PER_RUN = 3;
  // The run owns the budget; rebuilding map objects must not renew it.
  function hypnoUsed(pl) {
    const used = pl.hypnoUses;
    return used === undefined ? 0 : Number.isSafeInteger(used) && used >= 0 ? used : HYPNO_MAX_PER_RUN;
  }
  const hypnoPrice = pl => G.Balls.price(pl) * HYPNO_K;
  const solo = () => !G.Coop?.active && !G.Game?.duel;
  const hypnoRegion = () => G.World.region || 'biome:' + G.World.biome;
  const RING = [360, 1500];
  const AMBUSH = [15, 25], ALTAR_ELITES = [1, 3], ELITE_HP = 3;
  const BUFFS = [
    { stats: { dmg: 0.10 }, icon: 'fist', key: 'obj.buff.dmg' },
    { stats: { atkSpd: 0.10 }, icon: 'clock', key: 'obj.buff.atkSpd' },
    { stats: { luck: 15 }, icon: 'star', key: 'obj.buff.luck' },
    { stats: { hp: 20 }, icon: 'heart', key: 'obj.buff.hp' }
  ];
  const COL = { paid: '#ff5f6d', free: '#5fd4ff', cursed: '#b06bff', altar: ['#ffd23f', '#ff9a3d', '#ff5f6d'], hard: '#ff3b3b' };
  let list = [], phase = -1, ambush = null, nextId = 1, shop = null;
  let hard = 0;                  // Difficulty altars used this run.
  let keyTarget = null, keyHint = 0;

  // E opens the object in reach. The game's input map drops E (G.PROTO), so the key is read here.
  addEventListener('keydown', e => { if ((e.code || e.key) === 'KeyE' && !e.repeat) pressE(); });

  const blocked = () => G.Game.localExtractionActive || G.Rift.inArena || G.Judgment.active;
  // Map objects stay local to each player, but their enemies are host-owned in co-op: a guest asks the host,
  // which rolls and spawns on the authoritative side, and the guest renders the replicas. A guest therefore
  // never creates an enemy that the host cannot see (the guest-only enemy class).
  const coopGuest = () => !!(G.Coop && G.Coop.active && !G.Coop.isHost);
  const coopHost = () => !!(G.Coop && G.Coop.active && G.Coop.isHost);

  function retire(o) { o.anim?.dispose(); o.visualClosed = true; }
  function retain(predicate) {
    list = list.filter(o => { if (predicate(o)) return true; retire(o); return false; });
  }
  function reset() { list.forEach(retire); list = []; phase = -1; ambush = null; shop = null; nextId = 1; hard = 0; keyTarget = null; }

  // Consume the visible action at input time, before joystick movement or a slow simulation tick changes reach.
  // The target is marked used synchronously, so paired pointer/touch events cannot grant it twice.
  function pressE() {
    const pl = G.Game && G.Game.player, o = keyTarget;
    if (!pl || pl.dead || G.Game.state !== 'playing' || blocked() || !o || o.used || o.gone || !list.includes(o)) return;
    if (G.U.dist2(pl.x, pl.y, o.x, o.y) >= (o.r + pl.r + 22) ** 2) return;
    if (o.kind === 'paid' && pl.coins < G.Balls.price(pl)) { G.Audio.sfx('error'); G.Spawner.say(G.L('obj.noGold'), 1.6, true); }
    else { G.Audio.sfx('select'); use(pl, o); }
  }

  function spot(pl, r = 16, rnd = Math.random) {
    for (let i = 0; i < 40; i++) {
      const a = rnd() * 6.2832, d = RING[0] + rnd() * (RING[1] - RING[0]);
      const x = pl.x + Math.cos(a) * d, y = pl.y + Math.sin(a) * d * 0.8;
      if (!G.World.isFree(x, y, r)) continue;
      if (list.some(o => G.U.dist2(o.x, o.y, x, y) < 90 * 90)) continue;
      return [x, y];
    }
    return null;
  }

  function place(pl, kind, rnd) {
    const at = spot(pl, kind === 'snorlax' ? 26 : 16, rnd);
    if (!at) return;
    const o = { id: nextId++, kind, x: at[0], y: at[1], t: 0, used: false, gone: 0 };
    if (DEX[kind]) {
      G.Sprites.preload([DEX[kind]]);
      o.anim = new G.Sprites.Animator(DEX[kind], 1, false, G.Sprites.createScope());
      o.r = G.Sprites.bodyRadius(DEX[kind]);
    } else o.r = kind === 'altar' ? 14 : 10;
    list.push(o);
  }

  function populate(pl) {
    retain(o => o.kind === 'cursed' && o.used && !o.gone);   // A running ambush keeps its marker.
    for (const k of ['paid', 'free', 'cursed', 'meowth', 'snorlax', 'ditto']) for (let i = 0; i < PLAN[k]; i++) place(pl, k);
    const n = G.U.randInt(PLAN.altar[0], PLAN.altar[1]);
    for (let i = 0; i < n; i++) place(pl, 'altar');
    // Difficulty altars use their own generator so seeded runs keep the same Math.random stream as 1.1.
    if (hard < HARD.max) {
      let st = (Math.floor(pl.x) * 73856093 ^ Math.floor(pl.y) * 19349663 ^ (phase + 1) * 83492791) >>> 0 || 1;
      const rnd = () => { st ^= st << 13; st ^= st >>> 17; st ^= st << 5; return (st >>> 0) / 4294967296; };
      const m = PLAN.hard[0] + Math.floor(rnd() * (PLAN.hard[1] - PLAN.hard[0] + 1));
      for (let i = 0; i < m; i++) place(pl, 'hard', rnd);
    }
  }

  function update(dt, pl, time) {
    if (!solo()) retain(o => o.kind !== 'hypno');
    if (!pl || blocked()) return;
    const ph = Math.floor(time / PHASE);
    if (ph !== phase) { phase = ph; populate(pl); }
    // Use a separate stream so the extra NPC never changes gameplay RNG.
    if (solo() && !list.some(o => o.kind === 'hypno') && hypnoUsed(pl) < HYPNO_MAX_PER_RUN) {
      let seed = ((phase + 1) * 2654435761) >>> 0;
      place(pl, 'hypno', () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; });
    }
    // The nearest keyed object in reach takes E.
    keyTarget = null;
    let kd = Infinity;
    for (const o of list) {
      if (o.anim) o.anim.update(dt);
      if (o.gone) { o.gone += dt; continue; }
      if (o.used || pl.dead) continue;
      if (o.kind === 'hard' && hard >= HARD.max) { o.used = true; continue; }   // Spent: the altar goes dark.
      const d2 = G.U.dist2(pl.x, pl.y, o.x, o.y), near = d2 < (o.r + pl.r + 22) ** 2;
      if (KEYED.has(o.kind)) { if (near && d2 < kd) { kd = d2; keyTarget = o; } continue; }
      if (!near) { o.t = Math.max(0, o.t - dt * 2); continue; }
      if (o.t === 0) G.Audio.sfx('select');
      o.t += dt;
      if (o.t >= STAND[o.kind]) { o.t = 0; use(pl, o); }
    }
    retain(o => !(o.gone > 1.2));
    if (ambush) tickAmbush(pl);
  }

  function use(pl, o) {
    switch (o.kind) {
      case 'paid':
        if (!G.Balls.pay(pl)) return;
        o.used = true; o.gone = 0.01; burst(o, COL.paid);
        G.Balls.open({});
        break;
      case 'free':
        o.used = true; o.gone = 0.01; burst(o, COL.free);
        G.Balls.open({});
        break;
      case 'cursed': startAmbush(pl, o); break;
      case 'altar': summon(pl, o); break;
      case 'hard': harden(pl, o); break;
      case 'meowth': openShop(pl, o); break;
      case 'snorlax': wake(pl, o); break;
      case 'ditto': copy(pl, o); break;
      case 'hypno': forget(pl, o); break;
    }
  }

  function burst(o, col) {
    G.FX.burst(o.x, o.y - 8, col, 18, 160);
    G.FX.ring(o.x, o.y - 6, 4, 40, col, 0.4, 3);
  }

  // Enemies for ambushes and altars come from the current spawn table.
  function enemyAt(pl, time, d0, d1) {
    const def = G.Enemies.pickAt(time);
    if (!def) return null;
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * 6.2832, d = G.U.rand(d0, d1);
      const x = pl.x + Math.cos(a) * d, y = pl.y + Math.sin(a) * d * 0.8;
      if (!G.World.isFree(x, y, 14)) continue;
      const sc = G.Enemies.scale(time);
      const e = new G.Enemy(def, x, y, Object.assign({}, sc, { hp: sc.hp * G.Enemies.earlyHpScaled(time) }));
      G.MegaMode?.applyEnemy?.(e, time);   // 1.45b: Mega-mode HP x2..x3; no-op otherwise (damage via Spawner.damageFactor)
      G.EnemyMgr.add(e);
      G.FX.ring(x, y, 4, 36, '#b06bff', 0.4, 3);
      return e;
    }
    return null;
  }

  function startAmbush(pl, o) {
    o.used = true;
    if (coopGuest()) {
      // The host rolls the ambush and owns its foes; this client keeps the marker, the cue and the reward
      // (the cursed ball opens here when the host reports the last foe gone), exactly as in a local run.
      G.Coop.toHost(['mo', 'cursed', Math.round(o.x), Math.round(o.y), o.id]);
      burst(o, COL.cursed);
      G.Audio.sfx('boss');
      G.Spawner.say(G.L('obj.ambush'), 3, true);
      ambush = { o, foes: [], remote: true };
      return;
    }
    const time = G.Game.st.time, n = G.U.randInt(AMBUSH[0], AMBUSH[1]), foes = [];
    for (let i = 0; i < n; i++) { const e = enemyAt(pl, time, 170, 280); if (e) foes.push(e); }
    burst(o, COL.cursed);
    G.Audio.sfx('boss');
    G.Spawner.say(G.L('obj.ambush'), 3, true);
    ambush = { o, foes };
    if (!foes.length) endAmbush();
  }
  function tickAmbush() {
    if (ambush.remote) return;                 // The host's completion fact closes a guest's ambush.
    const live = new Set(G.EnemyMgr.all());
    ambush.foes = ambush.foes.filter(e => !e.dead && e.hp > 0 && live.has(e));
    if (!ambush.foes.length) endAmbush();
  }
  function endAmbush() {
    const o = ambush.o;
    ambush = null;
    o.gone = 0.01;
    G.Balls.open({ boost: 1, title: G.L('obj.cursedTitle') });
  }

  function summon(pl, o) {
    o.used = true;
    if (coopGuest()) {
      // The host decides the elite count and spawns the foes. The requester keeps the local ritual: ring,
      // sound, line and the altar's tickets (tickets are host-owned drops, so this call stays a no-op on a
      // guest exactly as it was before the change).
      G.Coop.toHost(['mo', 'altar', Math.round(o.x), Math.round(o.y), o.id]);
      return;
    }
    const time = G.Game.st.time, n = o.elites || (o.elites = G.U.randInt(ALTAR_ELITES[0], ALTAR_ELITES[1]));
    for (let i = 0; i < n; i++) {
      const e = enemyAt(pl, time, 120, 200);
      if (!e) continue;
      e.maxHp = e.hp = Math.round(e.maxHp * ELITE_HP);
      e.dmg *= 1.3; e.xp = Math.round(e.xp * 3);
      e.mini = true;                       // Counts as a mini-boss and drops a Pokeball (G.Eco.onKill).
    }
    G.FX.ring(o.x, o.y - 8, 6, 90, COL.altar[n - 1], 0.6, 5);
    G.Audio.sfx('boss');
    altarTickets(o);   // rc-1.1b: yellow tickets per summon altar (G.TICKETS.altarT1; counts toward the run cap).
    G.Spawner.say(G.L('obj.altar', n), 2.6, true);
  }

  /* Host: spawn the enemies a guest's map object asked for. The rolls are the same ones a local trigger used
     (same ranges, scaling and mini-boss flag); only the authority moved. Returns the parts the caller needs to
     report the outcome back to the requester. */
  function hostSpawn(kind, x, y) {
    if (!coopHost()) return null;
    // The host's own simulation state decides: no map-object foes inside a Rift arena, during Judgment, or while
    // the host is on a choice/end screen. The guest gets an explicit refusal and keeps its object.
    if (G.Rift.inArena || G.Judgment.active || G.Game.state !== 'playing') return null;
    const time = G.Game.st.time, pl = { x, y };
    if (kind === 'cursed') {
      const n = G.U.randInt(AMBUSH[0], AMBUSH[1]), ids = [];
      for (let i = 0; i < n; i++) { const e = enemyAt(pl, time, 170, 280); if (e) ids.push(e.id); }
      return { ids };
    }
    if (kind === 'altar') {
      const n = G.U.randInt(ALTAR_ELITES[0], ALTAR_ELITES[1]);
      for (let i = 0; i < n; i++) {
        const e = enemyAt(pl, time, 120, 200);
        if (!e) continue;
        e.maxHp = e.hp = Math.round(e.maxHp * ELITE_HP);
        e.dmg *= 1.3; e.xp = Math.round(e.xp * 3);
        e.mini = true;
      }
      return { n };
    }
    return null;
  }

  /* Guest: the host finished rolling the altar; show the same ritual the local path showed. */
  function remoteAltar(ref, n) {
    const o = list.find(x => x.id === ref && x.kind === 'altar');
    if (!o) return;
    const k = Math.max(ALTAR_ELITES[0], Math.min(ALTAR_ELITES[1], Number(n) | 0));
    o.elites = k;
    G.FX.ring(o.x, o.y - 8, 6, 90, COL.altar[k - 1], 0.6, 5);
    G.Audio.sfx('boss');
    altarTickets(o);
    G.Spawner.say(G.L('obj.altar', k), 2.6, true);
  }

  /* Guest: every host-owned foe of this ambush is gone; open the reward locally, as the local path did. */
  function remoteAmbushDone(ref) {
    if (!ambush || !ambush.remote || ambush.o.id !== ref) return;
    endAmbush();
  }

  /* Guest: the host refused the request (stale position or an unavailable host state). Restore the object and
     close a remote ambush without the cursed-ball reward; a local object is never consumed by a refusal. */
  function remoteRefuse(ref, kind) {
    const o = list.find(x => x.id === ref);
    if (!o) return;
    if (kind === 'cursed') {
      if (!ambush || !ambush.remote || ambush.o.id !== ref) return;
      ambush = null;
    }
    o.used = false; o.gone = 0; o.t = 0;
  }

  /* Difficulty altar: one more step of danger and reward, at once a free Pokeball and a yellow ticket. */
  function harden(pl, o) {
    o.used = true;
    if (hard >= HARD.max) return;
    hard++;
    // Gold: the run multiplier grows from 1 + 0.2 (n - 1) to 1 + 0.2 n.
    pl.coinMul = pl.coinMul * (1 + HARD.reward * hard) / (1 + HARD.reward * (hard - 1));
    G.FX.ring(o.x, o.y - 8, 6, 110, COL.hard, 0.7, 6);
    G.FX.burst(o.x, o.y - 14, COL.hard, 26, 180);
    G.Camera.kick(0.4);
    G.Audio.sfx('boss');
    altarTickets(o);
    G.Spawner.say(G.L('obj.hard', hard, Math.round(HARD.enemies * 100), Math.round(HARD.hp * 100), Math.round(HARD.reward * 100)), 3.2, true);
    G.Balls.open({ title: G.L('obj.hardTitle') });
    if (hard >= HARD.max) for (const x of list) if (x.kind === 'hard') x.used = true;
  }

  // Meowth's shop keeps its stock and price growth for the region.
  function openShop(pl, o) {
    o.used = true;                         // Reopens after the player steps away.
    if (!o.stock) o.stock = { offers: stockOffers(pl, 0), buys: 0, refreshes: 0 };
    const S = o.stock;
    G.Game.openChoice(done => {
      shop = o;
      const ball = () => G.Balls.price(pl);
      const priced = () => S.offers.map(x => ({ id: x.id, sold: x.sold, price: G.Eco.shopPrice(ball(), G.Items.BY[x.id].rarity, S.buys) }));
      const render = () => G.PickUI.shop({ pl, offers: priced(), refresh: G.Eco.refreshPrice(ball(), S.refreshes) }, h);
      const h = {
        buy(i) {
          const x = S.offers[i], p = priced()[i];
          if (!x || x.sold || pl.coins < p.price || !G.RunItems.add(pl, x.id)) return;
          pl.coins -= p.price; x.sold = true; S.buys++;
          G.Audio.sfx('coin');
          G.Spawner.say(G.L('obj.got', G.Items.name(x.id), pl.stacks(x.id)), 2, true);
          render();
        },
        refresh() {
          const p = G.Eco.refreshPrice(ball(), S.refreshes);
          if (pl.coins < p) return;
          pl.coins -= p; S.refreshes++;
          S.offers = stockOffers(pl, 0);
          G.Audio.sfx('select');
          render();
        },
        leave() { shop = null; o.away = true; done(); }
      };
      render();
    }, { kind: 'shop', id: o.id });
  }
  function stockOffers(pl, boost) {
    return G.RunItems.roll(pl, 3, { boost }).map(id => ({ id, sold: false }));
  }

  function wake(pl, o, restored = null) {
    o.used = true;
    const recipe = restored || { kind: 'snorlax', id: o.id, buff: G.U.pick(BUFFS), gold: 2 * G.Balls.price(pl) };
    const b = recipe.buff, gold = recipe.gold;
    G.Audio.sfx('select');
    G.Game.openChoice(done => {
      G.PickUI.snorlax({ buff: { icon: b.icon, text: G.L(b.key) }, gold }, pick => {
        if (pick === 'buff') { pl.setBuff('snorlax' + o.id, b.stats); G.Spawner.say(G.L(b.key), 2.2, true); }
        else { const g = G.Balls.gold(pl, gold); G.FX.dmgText(pl.x, pl.y - pl.bodyH - 6, '+' + g, '#ffd23f', true); G.Audio.sfx('coin'); }
        o.gone = 0.01;
        done();
      });
    }, recipe);
  }

  function copy(pl, o) {
    o.used = true;
    G.Game.openChoice(done => {
      G.PickUI.ditto({ pl }, id => {
        if (id && G.RunItems.add(pl, id)) G.Spawner.say(G.L('obj.got', G.Items.name(id), pl.stacks(id)), 2.2, true);
        o.gone = 0.01;
        done();
      });
    }, { kind: 'ditto', id: o.id });
  }

  function forget(pl, o) {
    if (!solo()) return;
    const region = hypnoRegion(), price = hypnoPrice(pl);
    const reason = () => !list.includes(o) || !solo() || pl.dead || G.Game.player !== pl || region !== hypnoRegion() ? 'hypno.unavailable'
      : hypnoUsed(pl) >= HYPNO_MAX_PER_RUN ? 'hypno.limit'
      : pl.moves.length <= 1 ? 'hypno.last'
      : hypnoPrice(pl) !== price ? 'hypno.unavailable' : pl.coins < price ? 'obj.noGold' : null;
    const error = reason();
    if (error) { G.Spawner.say(G.L(error), 2, true); return; }
    o.used = true;
    G.Game.openChoice(done => {
      let settled = false;
      G.PickUI.hypno({ pl, price, remaining: HYPNO_MAX_PER_RUN - hypnoUsed(pl) }, id => {
        if (settled) return;
        settled = true;
        if (id) {
          const error = reason();
          if (!error && pl.forgetMove(id)) {
            pl.coins -= price;
            pl.hypnoUses = hypnoUsed(pl) + 1;
            o.gone = 0.01;
          } else if (error) G.Spawner.say(G.L(error), 2, true);
        }
        if (!o.gone) o.used = false;
        done();
      });
    });
  }

  // Meowth reopens once the player has stepped away.
  function rearm(pl) {
    for (const o of list) if (o.kind === 'meowth' && o.away && G.U.dist2(pl.x, pl.y, o.x, o.y) > (o.r + pl.r + 60) ** 2) { o.away = false; o.used = false; }
  }

  // Drawing.

  function ballArt(ctx, x, y, col, s = 1) {
    const r = 8 * s;
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.beginPath(); ctx.ellipse(x, y, r * 1.1, r * 0.45, 0, 0, 6.2832); ctx.fill();
    const cy = y - r - 1;
    ctx.fillStyle = '#f4f6fb'; ctx.beginPath(); ctx.arc(x, cy, r, 0, 6.2832); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, cy, r, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#10182a'; ctx.fillRect(x - r, cy - 1, r * 2, 2);
    ctx.beginPath(); ctx.arc(x, cy, r * 0.34, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#f4f6fb'; ctx.beginPath(); ctx.arc(x, cy, r * 0.2, 0, 6.2832); ctx.fill();
    ctx.lineWidth = 1.4; ctx.strokeStyle = '#10182a'; ctx.beginPath(); ctx.arc(x, cy, r, 0, 6.2832); ctx.stroke();
  }

  function art(ctx, id, x, y, size) {
    const im = G.ItemIcons.object(id);
    if (!im) return false;
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(im, Math.round(x - size / 2), Math.round(y - size), size, size);
    ctx.imageSmoothingEnabled = prev;
    return true;
  }

  function progress(ctx, o, x, y, col) {
    if (!o.t || !STAND[o.kind]) return;
    const k = Math.min(1, o.t / STAND[o.kind]);
    ctx.save();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.55)';
    ctx.beginPath(); ctx.arc(x, y, 13, 0, 6.2832); ctx.stroke();
    ctx.strokeStyle = col;
    ctx.beginPath(); ctx.arc(x, y, 13, -Math.PI / 2, -Math.PI / 2 + k * 6.2832); ctx.stroke();
    ctx.restore();
  }

  function label(ctx, txt, x, y, col) {
    ctx.save();
    ctx.font = '700 9px Pixelify, monospace'; ctx.textAlign = 'center';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(txt, x, y);
    ctx.fillStyle = col; ctx.fillText(txt, x, y);
    ctx.restore();
  }

  const BALL_ART = { paid: 'pokeball', free: 'pokeball-free', cursed: 'pokeball-cursed' };

  function drawOne(ctx, o, pl, now) {
    if (o.visualClosed) return;
    const fade = o.gone ? Math.max(0, 1 - o.gone / 1.2) : 1;
    if (fade <= 0) return;
    ctx.save();
    ctx.globalAlpha = fade;
    const bob = Math.sin(now * 3 + o.id) * 1.5;
    switch (o.kind) {
      case 'paid': case 'free': case 'cursed': {
        const col = COL[o.kind], opened = o.gone || (o.kind === 'cursed' && o.used);
        if (o.kind === 'cursed' && o.used) { ctx.globalAlpha = fade * (0.5 + Math.sin(now * 8) * 0.2); }
        ctx.globalAlpha *= 0.3; ctx.fillStyle = col;
        ctx.beginPath(); ctx.ellipse(o.x, o.y, 16, 7, 0, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = fade;
        const id = BALL_ART[o.kind] + (opened ? '-open' : '');
        if (!art(ctx, id, o.x, o.y + 2 + (opened ? 0 : bob), 32)) ballArt(ctx, o.x, o.y + bob, col);
        if (o.kind === 'paid' && !o.used) {
          const p = G.Balls.price(pl), ok = pl.coins >= p, txt = G.L('eco.goldN', p);
          const tag = G.ItemIcons.object('price-tag');
          if (tag) {
            ctx.font = '700 9px Pixelify, monospace';
            const w = ctx.measureText(txt).width;
            const prev = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
            ctx.drawImage(tag, Math.round(o.x - w / 2 - 16), Math.round(o.y - 38), 14, 14);
            ctx.imageSmoothingEnabled = prev;
            label(ctx, txt, o.x + 2, o.y - 27, ok ? '#ffd23f' : '#8f98ab');
          } else label(ctx, txt, o.x, o.y - 30, ok ? '#ffd23f' : '#8f98ab');
        }
        progress(ctx, o, o.x, o.y - 12, col);
        break;
      }
      case 'altar': {
        const col = COL.altar[(o.elites || 2) - 1];
        if (!o.used) { ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.ellipse(o.x, o.y, 26, 11, 0, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]); }
        if (!art(ctx, o.used ? 'altar-summon-on' : 'altar-summon', o.x, o.y + 4, 36)) {
          ctx.fillStyle = '#3a4258'; ctx.fillRect(o.x - 11, o.y - 12, 22, 12);
          ctx.fillStyle = '#596482'; ctx.fillRect(o.x - 13, o.y - 15, 26, 4);
          if (!o.used) { ctx.globalAlpha = fade * (0.6 + Math.sin(now * 4) * 0.3); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(o.x, o.y - 22 + bob, 5, 0, 6.2832); ctx.fill(); ctx.globalAlpha = fade; }
        }
        progress(ctx, o, o.x, o.y - 14, col);
        break;
      }
      case 'hard': {
        // Painted altar (assets/objects/altar-challenge*.png); the code plinth with a red skull flame is the fallback.
        const col = COL.hard, lit = !o.used;
        if (lit) { ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.ellipse(o.x, o.y, 26, 11, 0, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]); }
        if (art(ctx, o.used ? 'altar-challenge-on' : 'altar-challenge', o.x, o.y + 4, 36)) { progress(ctx, o, o.x, o.y - 14, col); break; }
        ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(o.x, o.y, 15, 6, 0, 0, 6.2832); ctx.fill();
        ctx.fillStyle = lit ? '#3b1d26' : '#2c2f3a'; ctx.fillRect(o.x - 11, o.y - 13, 22, 13);
        ctx.fillStyle = lit ? '#6e2a35' : '#454a59'; ctx.fillRect(o.x - 14, o.y - 17, 28, 5);
        ctx.fillStyle = lit ? '#a8323f' : '#5a6070'; ctx.fillRect(o.x - 9, o.y - 10, 18, 2);
        if (lit) {
          ctx.globalAlpha = fade * (0.65 + Math.sin(now * 5 + o.id) * 0.3);
          ctx.fillStyle = col; ctx.beginPath(); ctx.arc(o.x, o.y - 25 + bob, 6, 0, 6.2832); ctx.fill();
          ctx.globalAlpha = fade;
          label(ctx, '\u2620', o.x, o.y - 22 + bob, '#fff1f1');
        }
        progress(ctx, o, o.x, o.y - 14, col);
        break;
      }
      default: {
        const h = G.Sprites.bodyHeight(DEX[o.kind], 1);
        // Ground markers: Meowth's stall stands behind it, Ditto sits on its puddle, Snorlax on its pillow.
        if (o.kind === 'meowth') art(ctx, 'meowth-stall', o.x + 22, o.y - 2, 48);      // 48x48 art at 1:1 world px (rc-1.1b art)
        if (o.kind === 'ditto') art(ctx, 'ditto-marker', o.x, o.y + 10, 30);
        if (o.kind === 'snorlax') art(ctx, 'snorlax-marker', o.x, o.y + 8, 40);
        G.Sprites.drawShadow(ctx, DEX[o.kind], o.x, o.y, 1);
        o.anim.draw(ctx, o.x, o.y, { alpha: fade });
        if (o.kind === 'snorlax' && !o.used) label(ctx, 'z z', o.x + 10, o.y - h - 2 - Math.abs(Math.sin(now * 2)) * 4, '#c9d6ff');
        if (o.kind === 'meowth' && !o.used) label(ctx, G.L('obj.meowthTag'), o.x, o.y - h - 4, '#ffd23f');
        progress(ctx, o, o.x, o.y - h / 2, '#ffd23f');
      }
    }
    if (o === keyTarget && !o.used && !o.gone) keyCap(ctx, o.x, o.y - (DEX[o.kind] ? G.Sprites.bodyHeight(DEX[o.kind], 1) + 18 : 44), now);
    ctx.restore();
  }

  /* Small key cap "E" above the object in reach. */
  function keyCap(ctx, x, y, now) {
    const s = 14, yy = Math.round(y + Math.sin(now * 5) * 1.5);
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(16,24,42,.9)'; ctx.fillRect(Math.round(x - s / 2), yy - s, s, s);
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 1.5; ctx.strokeRect(Math.round(x - s / 2) + 0.5, yy - s + 0.5, s - 1, s - 1);
    ctx.font = '700 10px Pixelify, monospace'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd23f';
    ctx.fillText('E', x, yy - 3);
  }

  /* Screen layer after the HUD: the difficulty badge under the clock and, on touch screens, the E button. */
  function drawScreen(ctx, w, h) {
    const pl = G.Game.player;
    if (!pl) return;
    const L = G.HUD && G.HUD.layout ? G.HUD.layout() : null;
    if (hard > 0 && L && L.top && L.top.y) {
      const txt = '\u2620 ' + hard;
      ctx.save();
      ctx.font = '800 11px Pixelify, monospace';
      // On the line under the clock, right of the Pokeball price (hud-eco.js centres that line on w / 2).
      const tw = Math.ceil(ctx.measureText(txt).width) + 12, x = Math.round(w / 2 + 26), y = L.top.y - 14;
      ctx.fillStyle = 'rgba(80,12,20,.88)'; ctx.fillRect(x, y, tw, 14);
      ctx.strokeStyle = COL.hard; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, tw - 1, 13);
      ctx.fillStyle = '#ffe0e0'; ctx.textAlign = 'center'; ctx.fillText(txt, x + tw / 2, y + 11);
      ctx.restore();
    }
    if (!G.Touch.active || !keyTarget || keyTarget.used || keyTarget.gone || G.Game.state !== 'playing') return;
    // Left of the dash button, at its height; the move icons sit lower in the middle.
    const sa = G.Touch.safeArea(), r = 22;
    const d = G.HUD && G.HUD.dashGeom && G.HUD.dashGeom();
    const x = d ? d.x - d.r - 14 - r : w - 38 - G.Touch.safeArea().right - 25 - 14 - r, y = d ? d.y : h - 108 - sa.bottom;
    ctx.save();
    ctx.fillStyle = 'rgba(10,16,28,.72)'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#ffd23f'; ctx.stroke();
    ctx.font = '800 18px Pixelify, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffd23f';
    ctx.fillText('E', x, y + 1);
    ctx.restore();
    G.Touch.addButton(x - r, y - r, r * 2, r * 2, pressE, 6);
  }

  function drawables() {
    if (blocked()) return [];
    const pl = G.Game.player, now = performance.now() / 1000;
    if (pl) rearm(pl);
    return list.filter(o => o.kind !== 'hypno' || solo()).map(o => ({ y: o.y, draw: ctx => drawOne(ctx, o, pl, now) }));
  }

  /* Up to two edge-arrow targets: the nearest affordable paid ball (or free ball), then Meowth or Snorlax. */
  function arrows(pl) {
    if (!pl || blocked()) return [];
    const near = kinds => {
      let best = null, bd = Infinity;
      for (const o of list) {
        if (o.used || o.gone || !kinds.includes(o.kind)) continue;
        const d = G.U.dist2(pl.x, pl.y, o.x, o.y);
        if (d < bd) { bd = d; best = o; }
      }
      return best;
    };
    const out = [];
    const ball = near(pl.coins >= G.Balls.price(pl) ? ['paid', 'free'] : ['free']);
    if (ball) out.push({ x: ball.x, y: ball.y - 10, col: COL[ball.kind], label: G.L('obj.arrowBall') });
    const npc = near(['meowth', 'snorlax']);
    if (npc) out.push({ x: npc.x, y: npc.y - 14, col: '#ffd23f', label: G.L(npc.kind === 'meowth' ? 'obj.meowthTag' : 'obj.snorlax') });
    return out.slice(0, 2);
  }

  return { captureSolo() { return {list,phase,ambush,nextId,hard,keyTarget,keyHint}; },
    restoreSolo(s) { reset(); ({list,phase,ambush,nextId,hard,keyTarget,keyHint}=s); },  HYPNO_K, HYPNO_MAX_PER_RUN, restoreDuelChoice(recipe) {
    const pl = G.Game.player, o = list.find(x => x.id === recipe.id);
    if (!o) throw Error('Duel object unavailable');
    if (recipe.kind === 'shop') openShop(pl, o);
    else if (recipe.kind === 'snorlax') wake(pl, o, recipe);
    else if (recipe.kind === 'ditto') copy(pl, o);
    else throw Error('Duel object recipe');
  }, duelCheckpoint(s) { if (s) ({ list, phase, ambush, nextId, shop, hard, keyTarget, keyHint } = s); return { list, phase, ambush, nextId, shop, hard, keyTarget, keyHint }; },  reset, update, drawables, arrows, drawScreen, get list() { return list; }, get shopOpen() { return !!shop; },
           /* Co-op authority: the host rolls a guest's map-object foes; the guest applies the host's outcome. */
           hostSpawn, remoteAltar, remoteAmbushDone, remoteRefuse,
           /* Difficulty altars used this run and their multipliers (spawner, end of run). */
           get hard() { return hard; },
           get hardK() { return { enemies: 1 + HARD.enemies * hard, hp: 1 + HARD.hp * hard, reward: 1 + HARD.reward * hard }; },
           /* The object E would open now (tests, bot). */
           get keyTarget() { return keyTarget; },
           pressE,
           /* Test hook: place an object next to the player. */
           debugPlace(kind, dx = 40, dy = 0) {
             const pl = G.Game.player;
             const o = { id: nextId++, kind, x: pl.x + dx, y: pl.y + dy, t: 0, used: false, gone: 0, r: 10 };
             if (DEX[kind]) { o.anim = new G.Sprites.Animator(DEX[kind], 1, false, G.Sprites.createScope()); o.r = G.Sprites.bodyRadius(DEX[kind]); }
             list.push(o); return o;
           } };
})();
