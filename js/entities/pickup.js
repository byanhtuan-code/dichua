/* XP orbs and pickups. Orbs rest until inside magnet range, then accelerate toward a player. Merge older XP pickups above the limit. The cooperative host creates authoritative IDs and decides collection; replicas move toward the nearest living player. */
G.Pickups = (() => {
  let list = [];
  const MAX = 420;
  let nextId = 1;

  const KIND = {
    egg: { color: '#fff7da', glow: '#c47bff', r: 9 },
    xp:    { color: '#7fe0ff', glow: '#2a8fd0', r: 4.5 },
    xpBig: { color: '#ffd95e', glow: '#c08a10', r: 7 },
    heal:  { color: '#5fe08a', glow: '#1f8f4d', r: 6.5 },
    magnet:{ color: '#ff9ed8', glow: '#b03d84', r: 6.5 },
    bomb:  { color: '#ff7b3d', glow: '#b03d10', r: 6.5 },
    coin:  { color: '#ffd23f', glow: '#b8860b', r: 5.5 },
    ticket:   { color: '#ffd23f', glow: '#c08a10', r: 7 },
    ticket10: { color: '#c47bff', glow: '#8a3fd0', r: 8 },
    item:     { color: '#ffd23f', glow: '#c08a10', r: 9 }       // The pickup value contains the item ID.
  };
  /* Ticket rates and the per-run cap live in G.TICKETS (proto-config.js). Boss, Mega and rift tickets drop in entities/enemy.js. */
  const T = () => G.TICKETS;

  function clear() { list = []; }
  function all() { return list; }

  function push(o) {
    // Only the cooperative host creates drops; peers receive replicas.
    if (G.Coop.active && !G.Coop.isHost) return;
    o.id = nextId++;
    list.push(o);
    if (G.Coop.isHost) G.Coop.pickupAdded(o);
    if (list.length > MAX) {
      // Merge the two oldest XP pickups to bound their count.
      const i = list.findIndex(p => p.kind === 'xp' || p.kind === 'xpBig');
      if (i >= 0) {
        const a = list.splice(i, 1)[0];
        const j = list.findIndex(p => p.kind === 'xp' || p.kind === 'xpBig');
        if (j >= 0) { list[j].value += a.value; list[j].kind = 'xpBig'; }
        if (G.Coop.isHost) G.Coop.pickupGone(a.id);
      } else {
        const a = list.shift();
        if (G.Coop.isHost) G.Coop.pickupGone(a.id);
      }
    }
  }

  /* Replica of a host-owned pickup. */
  function addRemote(id, kind, x, y, value) {
    if (list.some(p => p.id === id)) return;
    const o = orb(kind, x, y, value);
    o.id = id;
    list.push(o);
  }

  function removeId(id) {
    const i = list.findIndex(p => p.id === id);
    if (i < 0) return null;
    return list.splice(i, 1)[0];
  }

  /* A magnet attracts every pickup toward the nearest living player. */
  function pullAll() { for (const o of list) o.pulled = true; }

  function collect(pickup, player, onCollect) {
    if (pickup.kind === 'xp' || pickup.kind === 'xpBig' || pickup.kind === 'coin') G.FX.sheet(pickup.kind === 'coin' ? 'popcoin' : 'popxp', pickup.x, pickup.y - 8);
    else if (pickup.kind === 'item' && G.FXStage3) G.FXStage3.ball(pickup);
    onCollect(pickup, player);
  }

  function settle(players, onCollect, collectAll) {
    const pending = [];
    for (let index = list.length - 1; index >= 0; index--) {
      const pickup = list[index];
      if (!collectAll && !pickup.pulled) continue;
      let collector = null, nearest = Infinity;
      for (const player of players) {
        const distance = G.U.dist2(player.x, player.y, pickup.x, pickup.y);
        if (distance < nearest) { nearest = distance; collector = player; }
      }
      if (!collector) continue;
      list.splice(index, 1);
      pending.push([pickup, collector]);
    }
    for (const [pickup, collector] of pending) collect(pickup, collector, onCollect);
  }

  /* @param plain Award only XP, as for Judgment legendaries. */
  function dropXp(x, y, value, boss = false, legend = false, plain = false, src = 'enemy') {
    if (boss) {
      // Bosses release several large XP orbs and their rewards.
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * 6.2832, d = G.U.rand(10, 70);
        push(orb('xpBig', x + Math.cos(a) * d, y + Math.sin(a) * d, Math.ceil(value / 14)));
      }
      if (plain) return;
      push(orb('heal', x + 24, y, 0));
      push(orb('magnet', x - 24, y, 0));
      return;
    }
    push(orb(value >= 20 ? 'xpBig' : 'xp', x, y, value));
    if (Math.random() < T().enemy) drop('ticket', x + G.U.rand(-6, 6), y, 1, src);

    // Occasional drops.
    const r = Math.random();
    if (r < 0.012) push(orb('heal', x + G.U.rand(-8, 8), y, 0));
    else if (r < 0.020) push(orb('magnet', x, y, 0));
    else if (r < 0.026) push(orb('bomb', x, y, 0));
  }

  /* Drop a heal, magnet, bomb or coin pickup. */
  /* src tags tickets with their source for the run summary (chest, boss, legend, enemy, event, altar). */
  function drop(kind, x, y, value = 0, src = null) {
    if ((kind === 'ticket' || kind === 'ticket10') && !underCap(kind)) return;
    push(orb(kind, x, y, value, src));
  }
  /* Per-run ticket cap (G.TICKETS.capT1 / capT10): once reached, tickets stop dropping. Counted on the local player. */
  function underCap(kind) {
    if (G.Game?.endless?.rewards) return false;
    const pl = G.Game && G.Game.player;
    if (!pl) return true;
    const c = pl.tkDrop || (pl.tkDrop = { t1: 0, t10: 0 }), k = kind === 'ticket' ? 't1' : 't10';
    if (c[k] >= (k === 't1' ? T().capT1 : T().capT10)) return false;
    c[k]++;
    return true;
  }

  function orb(kind, x, y, value, src = null) {
    const a = Math.random() * 6.2832;
    return {
      kind, x, y, value, src,
      vx: Math.cos(a) * G.U.rand(10, 46), vy: Math.sin(a) * G.U.rand(10, 46),
      t: Math.random() * 6.28, pulled: false
    };
  }

  /* @param players One player or a team list; fallen players cannot collect. onCollect receives the pickup and collecting player. */
  function update(dt, players, onCollect) {
    if (!Array.isArray(players)) players = [players];
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.t += dt * 4;

      // Nearest living player, which is always the local player in solo play.
      let pl = null, d2 = Infinity;
      for (const o of players) {
        if (o.dead && players.length > 1) continue;
        const dd = G.U.dist2(o.x, o.y, p.x, p.y);
        if (dd < d2) { d2 = dd; pl = o; }
      }
      if (!pl) continue;
      const dx = pl.x - p.x, dy = pl.y - p.y;
      const mag2 = pl.magnet * pl.magnet;

      if (p.pulled || d2 < mag2) {
        p.pulled = true;
        const d = Math.sqrt(d2) || 1;
        const pull = 240 + 1400 / d;
        p.vx = G.U.damp(p.vx, (dx / d) * pull, 7, dt);
        p.vy = G.U.damp(p.vy, (dy / d) * pull, 7, dt);
      } else {
        p.vx *= Math.pow(0.02, dt);
        p.vy *= Math.pow(0.02, dt);
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (d2 < 15 * 15) collect(list.splice(i, 1)[0], pl, onCollect);
    }
  }

  // VFX stage 2: XP crystals and coins as outlined pixel sprites (art pixel rows: o outline, d dark, m mid, l light,
  // w white), drawn from canvases built once, with a soft additive glow. Small enough to read at 20+ at once.
  const GEM = ['..o..', '.olo.', 'olwmo', 'olmdo', '.omd.', '..o..'];
  const GEM_BIG = ['...o...', '..olo..', '.olwmo.', 'olwmmdo', '.olmdo.', '..omd..', '...o...'];
  const COIN = [['.ooo.', 'olllo', 'olwlo', 'olmlo', 'ommdo', '.ooo.'], ['..o..', '.olo.', '.owo.', '.olo.', '.omo.', '..o..'],
                ['.ooo.', 'omllo', 'omwlo', 'omldo', 'ommdo', '.ooo.']];
  const ART = {
    xp: { rows: [GEM], pal: { o: '#0f2f78', d: '#2a8fd0', m: '#4fb4ff', l: '#7fe0ff', w: '#ffffff' } },
    xpBig: { rows: [GEM_BIG], pal: { o: '#6b4300', d: '#c08a10', m: '#ffd23f', l: '#ffe066', w: '#ffffff' } },
    coin: { rows: COIN, pal: { o: '#4a2c08', d: '#86520c', m: '#c48412', l: '#ffd23f', w: '#fff6c4' } }
  };
  let art = null;
  function buildArt() {
    if (typeof document === 'undefined') return null;
    const PX = G.Sprites.PX, out = {};
    for (const [kind, a] of Object.entries(ART)) {
      out[kind] = a.rows.map(rows => {
        const c = document.createElement('canvas'); c.width = rows[0].length * PX; c.height = rows.length * PX;
        const x = c.getContext('2d');
        rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') { x.fillStyle = a.pal[ch]; x.fillRect(i * PX, j * PX, PX, PX); } }));
        return c;
      });
      const g = document.createElement('canvas'); g.width = g.height = 24;
      const gx = g.getContext('2d'), grad = gx.createRadialGradient(12, 12, 0, 12, 12, 12);
      grad.addColorStop(0, KIND[kind].glow + '88'); grad.addColorStop(1, KIND[kind].glow + '00');
      gx.fillStyle = grad; gx.fillRect(0, 0, 24, 24);
      out[kind].glow = g;
    }
    return out;
  }
  function drawArt(ctx, p) {
    const PX = G.Sprites.PX, frames = art[p.kind], y = p.y - 6 - Math.abs(Math.sin(p.t * 0.8)) * 3;
    const img = frames[p.kind === 'coin' ? Math.floor(p.t * 1.2) % frames.length : 0];
    const x0 = Math.round(p.x / PX) * PX - Math.floor(img.width / PX / 2) * PX, y0 = Math.round((y + 2) / PX) * PX - img.height;
    ctx.globalAlpha = 0.28; ctx.fillStyle = '#000';
    ctx.fillRect(Math.round(p.x / PX - 2) * PX, Math.round(p.y / PX) * PX, 5 * PX, PX);
    ctx.globalAlpha = 1;
    if (G.Settings.fx > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(frames.glow, p.x - 12, y - 14);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(img, x0, y0);
    // A one-pixel glint now and then on crystals.
    if (p.kind !== 'coin' && Math.floor(p.t * 2) % 7 === 0) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x0 + img.width - PX, y0 + PX, PX, PX); }
  }

  function draw(ctx) {
    if (!art) art = buildArt();
    for (const p of list) {
      if (!G.Camera.sees(p.x, p.y, 30)) continue;
      if (art && art[p.kind]) { drawArt(ctx, p); continue; }
      const k = KIND[p.kind];
      const bounce = Math.abs(Math.sin(p.t * 0.8)) * 3;
      const r = k.r;
      const y = p.y - 6 - bounce;

      ctx.globalAlpha = 0.28;
      ctx.fillStyle = '#000';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, r * 0.9, r * 0.35, 0, 0, 6.2832); ctx.fill();

      ctx.globalAlpha = 0.3;
      ctx.fillStyle = k.glow;
      ctx.beginPath(); ctx.arc(p.x, y, r * 2, 0, 6.2832); ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = k.color;
      if (p.kind === 'xp' || p.kind === 'xpBig') {
        ctx.beginPath();
        ctx.moveTo(p.x, y - r); ctx.lineTo(p.x + r * 0.78, y);
        ctx.lineTo(p.x, y + r); ctx.lineTo(p.x - r * 0.78, y);
        ctx.closePath(); ctx.fill();
      } else if (p.kind === 'egg') {
        ctx.beginPath();ctx.ellipse(p.x,y,r*.75,r,0,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=({common:'#5fe08a',rare:'#4fb4ff',ultra:'#c47bff'})[p.value];
        ctx.fillRect(p.x-4,y-4,4,5);ctx.fillRect(p.x+2,y+2,3,3);
      } else if (p.kind === 'coin') {
        // Spin a coin by narrowing its ellipse.
        const sx = Math.max(0.25, Math.abs(Math.cos(p.t * 0.9)));
        ctx.beginPath(); ctx.ellipse(p.x, y, r * sx, r, 0, 0, 6.2832); ctx.fill();
        ctx.fillStyle = '#b8860b';
        ctx.beginPath(); ctx.ellipse(p.x, y, r * sx * 0.5, r * 0.5, 0, 0, 6.2832); ctx.fill();
      } else {
        // Use pixel icons for berries, magnets and bombs.
        const ICON = { heal: 'berry', magnet: 'magnet', bomb: 'bomb', ticket: 'ticket', ticket10: 'ticket10' };
        const sz = p.kind === 'ticket10' || p.kind === 'item' ? 24 : 18;
        if (p.kind === 'item') {
          // A pulsing golden item highlight remains visible at a distance.
          ctx.globalAlpha = 0.35 + Math.sin(p.t * 1.5) * 0.15;
          ctx.fillStyle = '#ffe14d';
          ctx.beginPath(); ctx.arc(p.x, y, 18, 0, 6.2832); ctx.fill();
          ctx.globalAlpha = 1;
        }
        G.Icons.draw(ctx, p.kind === 'item' ? 'ball' : ICON[p.kind], p.x - sz / 2, y - sz / 2 - 1, sz);
        continue;
      }
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.beginPath(); ctx.arc(p.x - r * 0.25, y - r * 0.3, r * 0.28, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  return { captureSolo() { return {list,nextId}; },
    restoreSolo(s) { ({list,nextId}=s); },  MAX, bumpIds(n) { if (Number.isSafeInteger(n) && n > nextId) nextId = n; }, duelCheckpoint(s) { if (s) ({ list, nextId } = s); return { list, nextId }; },  clear, all, dropXp, drop, update, draw, addRemote, removeId, pullAll, settle, KIND, get count() { return list.length; } };
})();
