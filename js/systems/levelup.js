/* Three-card level-up selection. Cards learn a new move when a slot is free, upgrade a learned move or add a run stat. Fusion may free a move slot. */
G.LevelUp = (() => {

  /* rc-1.1b (B4): run caps for stat cards. Uncapped cards let a level-130 run stand still at 15:00. */
  const MAX = { atk: 20, def: 7, cd: 6, rgn: 8, hp: 12, xp: 4, spd: 8, mag: 6 };
  const STATS = [
    // Only the new Knock Off prerequisite enables this one-time run card; old loadouts keep their pool.
    {id:'crit',icon:'star',title:G.L('moves12.needCrit'),desc:G.L('moves12.critDesc'),max:1,onlyFor:'knock-off',apply:pl=>pl.addCard({crit:0.03})},
    { id: 'hp',   icon: 'heart', title: G.L('text.f3bcd176b1'),        desc: G.L('text.54b4b14bf2'),
      apply: pl => pl.addMaxHp(20), max: MAX.hp },
    { id: 'atk',  icon: 'fist', title: G.L('text.5a44f4cc37'),     desc: G.L('text.a7d0b580ee'),
      apply: pl => pl.addCard({ dmg: 0.10 }), max: MAX.atk },
    { id: 'spd',  icon: 'boot', title: G.L('text.d2e4c28a1d'),      desc: G.L('text.80c4cddc7f'),
      apply: pl => pl.addCard({ spd: 0.07 }), max: MAX.spd },
    { id: 'cd',   icon: 'clock', title: G.L('text.f039761754'),     desc: G.L('eco.card.cd'),
      apply: pl => pl.addCard({ atkSpd: 0.09 }), max: MAX.cd },
    { id: 'def',  icon: 'shield', title: G.L('text.3b757df763'),       desc: G.L('text.50bf80b1de'),
      apply: pl => pl.addCard({ reduce: 0.06 }), max: MAX.def },
    { id: 'rgn',  icon: 'sprout', title: G.L('text.772f39cdc8'),     desc: G.L('text.0ccdab12c6'),
      apply: pl => pl.addCard({ regen: 0.9 }), max: MAX.rgn },
    { id: 'mag',  icon: 'magnet', title: G.L('text.0ef25ed531'),         desc: G.L('text.6b267f4615'),
      apply: pl => pl.addCard({ pickup: 0.30 }), max: MAX.mag },
    { id: 'xp',   icon: 'book', title: G.L('text.9530928930'),  desc: G.L('text.b97898769f'),
      apply: pl => pl.addCard({ xp: 0.12 }), max: MAX.xp },
    { id: 'heal', icon: 'berry', title: G.L('text.ad69d51ce6'),   desc: G.L('text.fe8a088965'),
      apply: pl => pl.heal(pl.maxHp * 0.45) }
  ];
  /* Offered only once every capped stat card is used up: gold equal to a level-up skip. */
  const GOLD = { id: 'gold', icon: 'coin', title: G.L('cards.gold.title'), desc: G.L('cards.gold.desc'),
    apply: pl => { const g = G.Balls.gold(pl, 10 * pl.level); G.FX.dmgText(pl.x, pl.y - pl.bodyH - 6, '+' + g, '#ffd23f', true); } };

  /* Before/after rows shown on cards. Values use the player's current multipliers. */
  const fix = (v, d) => { const t = (+v).toFixed(d); return d ? t.replace(/\.?0+$/, '') : t; };
  const pct = v => (v >= 0 ? '+' : '') + Math.round(v * 100) + '%';
  const MOVE_ROWS = [
    ['dmg', 'card.damage', (m, pl) => fix(m.dmg * pl.atk, 1)],
    ['cd', 'card.cooldown', (m, pl) => fix(m.cd * pl.cdMul, 2) + 's'],
    ['count', 'card.count', m => fix(m.count, 0)],
    ['pierce', 'card.pierce', m => fix(m.pierce, 0)],
    ['radius', 'card.area', m => fix(m.radius, 0)],
    ['dur', 'card.duration', m => fix(m.dur, 1) + 's'],
    ['duration', 'card.duration', m => fix(m.duration, 1) + 's'],
    ['size', 'card.size', m => fix(m.size, 1)],
    ['amount', 'card.bonus', m => pct(m.amount)],
    ['stacks', 'card.stacks', m => fix(m.stacks, 0)],
    ['speed', 'card.projSpeed', m => fix(m.speed, 0)],
    ['width', 'card.width', m => fix(m.width, 0)],
    ['rate', 'card.rate', m => fix(m.rate, 2)],
    ['life', 'card.range', m => fix(m.life, 2) + 's'],
    ['spread', 'card.spread', m => fix(m.spread, 2)],
    ['bounce', 'card.bounce', m => fix(m.bounce, 2)],
    ['pull', 'card.pull', m => fix(m.pull, 2)],
    ['knock', 'card.knock', m => fix(m.knock, 2)],
    ['stun', 'card.stun', m => fix(m.stun, 2)],
    ['charge', 'card.charge', m => fix(m.charge, 2)]
  ];
  function moveRows(pl, before, after) {
    const rows = [];
    for (const [k, label, f] of MOVE_ROWS) {
      if (after[k] == null || (k === 'cd' && after.kind === 'orbit')) continue;
      const to = f(after, pl), from = before && before[k] != null ? f(before, pl) : '—';
      if (before && from === to) continue;
      rows.push({ label: G.L(label), from, to });
    }
    return rows;
  }
  // Keep the compact card unchanged; details include current values even when an upgrade leaves them unchanged.
  function movePreview(pl, before, after) {
    return { rows: moveRows(pl, before, after).slice(0, 4), details: moveRows(pl, null, after) };
  }
  function copyMove(m) { return Object.assign({}, m); }
  const STAT_ROWS = [
    ['maxHp', 'card.maxHp', v => fix(v, 0)],
    ['hp', 'card.hp', v => fix(v, 0)],
    ['atkMul', 'card.attack', v => pct(v - 1)],
    ['spdMul', 'card.speed', v => pct(v - 1)],
    ['cdMul', 'card.cooldownAll', v => pct(v - 1)],
    ['reduction', 'card.damageTaken', v => pct(-v)],
    ['regen', 'card.regen', v => fix(v, 1) + '/s'],
    ['critChance', 'moves12.needCrit', v => pct(v)],
    ['magnet', 'card.pickup', v => fix(v, 0)],
    ['xpMul', 'card.xp', v => pct(v - 1)]
  ];
  /* A detached copy of the player's stat state; applying a card to it previews the result. */
  function previewOf(pl) {
    const f = Object.create(G.Player.prototype);
    Object.assign(f, { mods: JSON.parse(JSON.stringify(pl.mods)), buffSrc: {}, statsVer: 0, armorK: pl.armorK,
      _atkMul: pl._atkMul, _spdMul: pl._spdMul, _cdMul: pl._cdMul, _xpMul: pl._xpMul, _coinMul: pl._coinMul, _magnet: pl._magnet,
      dmgReduce: pl.dmgReduce, regenFlat: pl.regenFlat, maxHp: pl.maxHp, _statHp: pl._statHp, hp: Math.min(pl.hp, pl.maxHp),
      dead: false, buffs: pl.buffs, S: pl.S });
    f.heal = function (n) { this.hp = Math.min(this.maxHp, this.hp + n * this.S.heal); };
    return f;
  }
  function statRows(pl, stat) {
    const f = previewOf(pl), read = o => { const r = {}; for (const [k] of STAT_ROWS) r[k] = o[k]; return r; };
    const before = read(f);
    stat.apply(f);
    const after = read(f), rows = [];
    for (const [k, label, fmt] of STAT_ROWS) {
      const from = fmt(before[k]), to = fmt(after[k]);
      if (from !== to) rows.push({ label: G.L(label), from, to });
    }
    // A heal at full health still shows the unchanged value; other stat cards that change nothing are not offered.
    if (!rows.length && stat.id === 'heal') rows.push({ label: G.L('card.hp'), from: fix(before.hp, 0), to: fix(after.hp, 0) });
    return rows;
  }

  function goldRows(pl) {
    const n = pl.coins | 0;
    return [{ label: G.L('cards.gold.row'), from: fix(n, 0), to: fix(n + Math.floor(10 * pl.level * (pl.coinMul || 1)), 0) }];
  }

  /* Build the weighted candidate card pool. */
  function candidates(pl, complete = false) {
    const out = [];

    // New moves.
    if (pl.hypnoVacancy || pl.slots.length < pl.maxMoves) {
      // Stop offering additional buffs after two;
      // filling all four slots with non-damaging buffs would trap the run.
      const buffs = pl.moves.filter(m => m.kind === 'buff').length;
      const pool = G.Moves.poolFor(pl.mon).filter(id =>
        !pl.hasMove(id) && !(pl.banned && pl.banned.has(id)) && !(buffs >= 2 && G.Moves.BY_ID[id].kind === 'buff'));
      for (const id of (complete ? pool : G.U.pickN(pool, 6))) {
        const d = G.Moves.BY_ID[id];
        out.push({
          w: 10, type: 'new', key: 'new:' + id,
          icon: 'move:' + id, color: G.U.TYPE_COLOR[d.type],
          tag: G.U.TYPE_NAME[d.type],
          title: d.name, desc: d.desc, ...movePreview(pl, null, G.Moves.instance(id)),
          apply: p => p.addMove(id)
        });
      }
    }

    // Move evolutions require maximum level and their acquired stat condition.
    const waiting = {};                   // Map a stat upgrade to the move waiting for its evolution condition.
    for (const m of pl.moves) {
      const ev = G.Moves.evoInfo(m, pl.statsTaken);
      if (!ev) continue;
      if (!ev.ready) { waiting[ev.needs] = m; continue; }
      out.push({
        w: 40, type: 'evo', key: 'evo:' + m.id,
        icon: 'move:' + m.id, color: '#ffd23f', tag: G.L('text.ceec209ca8'),
        title: m.name + ' → ' + ev.name, desc: ev.text,
        ...(() => { const c = copyMove(m); G.Moves.evolve(c); return movePreview(pl, m, c); })(),
        apply: p => {
          G.Moves.evolve(m);
          G.FX.ring(p.x, p.y, 8, 120, '#ffd23f', 0.8, 6);
          G.FX.burst(p.x, p.y - p.bodyH * 0.5, '#ffe14d', 40, 240);
          G.Audio.sfx('legend');
          G.Progress.event('evolve', { move: m.id });
        }
      });
    }

    // Upgrades for learned moves.
    for (const m of pl.moves) {
      const txt = G.Moves.nextUpText(m);
      if (!txt || (pl.cardBans && pl.cardBans.has('up:' + m.id))) continue;
      out.push({
        w: 8, type: 'up', key: 'up:' + m.id,
        icon: 'move:' + m.id, color: G.U.TYPE_COLOR[m.type],
        tag: G.L('text.e1ef43e6c2') + m.lvl + ' > ' + (m.lvl + 1),
        title: m.name, desc: txt,
        ...(() => { const c = copyMove(m); G.Moves.levelUp(c); return movePreview(pl, m, c); })(),
        apply: () => G.Moves.levelUp(m)
      });
    }

    // --- stats ---
    // Always offer and mark upgrades that unlock an evolution.
    // Each upgrade has a maximum purchase count for long runs.
    // Limit indefinitely stacking speed, cooldown and XP upgrades
    // while retaining stat offers required for move evolution.
    // A card that changes no stat (Armor once damage taken is at its limit) counts as used up, unless it unlocks an evolution.
    const rows = {}, rowsOf = s => rows[s.id] || (rows[s.id] = statRows(pl, s));
    const room = s => (!s.onlyFor || pl.hasMove(s.onlyFor)) && (!s.max || (pl.statsTaken[s.id] || 0) < s.max) && !(pl.cardBans && pl.cardBans.has('stat:' + s.id))
      && rowsOf(s).length > 0;
    const eligible = STATS.filter(s => !waiting[s.id] && room(s));
    const pickStats = (complete ? eligible : G.U.pickN(eligible, 5)).concat(STATS.filter(s => waiting[s.id]));
    // Every capped stat used up: the stat cards are the heal and gold.
    if (STATS.every(s => !s.max || !room(s))) pickStats.push(GOLD);
    for (const s of pickStats) {
      const evoFor = waiting[s.id];
      out.push({
        w: evoFor ? 14 : pl.slots.length < pl.maxMoves ? 4 : 7,
        type: 'stat', key: 'stat:' + s.id,
        icon: s.icon, color: evoFor ? '#ffd23f' : '#8fa3c4', tag: evoFor ? G.L('text.516531c760') + evoFor.name : G.L('text.f169ee20ff'),
        title: s.title, desc: s.desc, rows: s === GOLD ? goldRows(pl) : rowsOf(s),
        apply: p => { s.apply(p); p.statsTaken[s.id] = (p.statsTaken[s.id] || 0) + 1; }
      });
    }

    return out;
  }

  /* Return n distinct weighted cards (default: the player's choices, 3 or 4). except: keys to leave out. */
  function offer(pl, n, except = []) {
    n = n || pl.choices || 3;
    const pool = candidates(pl).filter(c => !except.includes(c.key));
    const picked = [];
    const used = new Set();
    // Always include a ready evolution's gold card.
    const evo = pool.findIndex(c => c.type === 'evo');
    if (evo >= 0) { const c = pool.splice(evo, 1)[0]; used.add(c.key); picked.push(c); }

    // Hypno guarantees a replacement offer; accepting it still belongs to the player.
    const replacement = pl.hypnoVacancy ? pool.findIndex(c => c.type === 'new') : -1;
    if (replacement >= 0 && picked.length < n) { const c = pool.splice(replacement, 1)[0]; used.add(c.key); picked.push(c); }

    while (picked.length < n && pool.length) {
      const total = pool.reduce((a, c) => a + c.w, 0);
      let r = Math.random() * total, idx = 0;
      for (let i = 0; i < pool.length; i++) { r -= pool[i].w; if (r <= 0) { idx = i; break; } }
      const c = pool.splice(idx, 1)[0];
      if (used.has(c.key)) continue;
      used.add(c.key);
      picked.push(c);
    }
    return picked;
  }

  return { offer, STATS, MAX, GOLD,
    restoreOffers(pl, keys) {
      const pool = candidates(pl, true);
      return keys.map(key => { const card = pool.find(c => c.key === key); if (!card) throw Error('Duel card unavailable'); return card; });
    }
  };
})();
