/* 1.4 minimap and full-screen map, reworked for 1.15. The minimap is a circle at the top right under the weather plaque:
 * 128 px on desktop and 96 px on phones, times the interface size setting, covering ~1500 world px around the player,
 * with a localized compass (N/E/S/W). Objects are drawn with the painted assets/objects icons, cached once per size;
 * kinds without art keep their glyph. Enemies are left out on purpose (1.4), except bosses, mega bosses, the wild shiny
 * and the gold thief. Important targets outside the radius stick to the minimap edge.
 * Tap the minimap or press M for the full map, which pauses a solo run and opens only during a run. Settings > Interface
 * turns the minimap off; reduced effects stop the blink. Called once from hud.js.
 * Tracking: a click or tap on an object on the full map tracks it, up to 3 targets; the same click stops it. Tracked
 * targets get a pulsing ring on both maps, a bouncing marker over them while on screen and, off screen, an edge badge with
 * their icon, distance in meters (1 tile = 1 m) and an arrow. A target is dropped once the object is used or gone. While
 * nothing is tracked the automatic object arrows (hud-eco.js) stay. The legend (map-legend.js) lists what is on the map
 * now; a row click centers the map on it. */
G.HudMap = (() => {
  const RADIUS = 1500, BIG_MIN = 1800, BIG_MAX = 6000, MAX_TRACK = 3, TILE = 32;
  const GOLD_SCAN = 2000, GOLD_EVERY = 1000, GOLD_MOVE = 256;
  /* Kind -> colour, glyph and painted icon (assets/objects). Legend order follows this list. */
  const KINDS = {
    boss:     { col: '#ff4a5a', glyph: 'dot', size: 3.5, blink: true },
    mega:     { col: '#c45cff', glyph: 'diamond', size: 4.5, blink: true },
    rift:     { col: '#9f7bff', glyph: 'ring', size: 4 },
    shiny:    { col: '#ffe066', glyph: 'star', size: 4.5, blink: true },
    thief:    { col: '#ffbf3f', glyph: 'diamond', size: 3.5 },
    paid:     { col: '#ffd23f', glyph: 'dot', size: 2.5, icon: 'pokeball' },
    free:     { col: '#ffffff', glyph: 'dot', size: 2.5, icon: 'pokeball-free' },
    cursed:   { col: '#a65cff', glyph: 'dot', size: 2.5, icon: 'pokeball-cursed' },
    ambush:   { col: '#a65cff', glyph: 'ring', size: 4, icon: 'pokeball-cursed-open', blink: true },
    meowth:   { col: '#ffe1a0', glyph: 'square', size: 3, icon: 'meowth-stall' },
    snorlax:  { col: '#5fd4c8', glyph: 'square', size: 3, icon: 'snorlax-marker' },
    ditto:    { col: '#f0a6ff', glyph: 'square', size: 3, icon: 'ditto-marker' },
    hypno:    { col: '#ffe065', glyph: 'square', size: 3 },
    altar:    { col: '#ff9a3d', glyph: 'triangle', size: 3.5, icon: 'altar-summon' },
    hard:     { col: '#ff3b3b', glyph: 'triangle', size: 3.5, icon: 'altar-challenge' },
    goldrock: { col: '#e8b84a', glyph: 'dot', size: 2.5, icon: 'goldrock' },
    lost:     { col: '#7dffb0', glyph: 'dot', size: 3 }
  };
  /* Kinds added in 1.15; their names use minimap.k.* keys, the older ones life.map.k.*. */
  const NEW_KINDS = new Set(['shiny', 'thief', 'ambush', 'goldrock']);
  /* Kinds pinned to the minimap edge when they are farther than its radius. */
  const PIN = new Set(['boss', 'mega', 'rift', 'shiny', 'thief', 'ambush', 'altar', 'hard']);
  /* Kinds that can be tracked from the full map. Bosses keep their own edge arrow (hud.js). */
  const PICK = new Set(['paid', 'free', 'cursed', 'ambush', 'meowth', 'snorlax', 'ditto', 'hypno', 'altar', 'hard', 'rift',
    'shiny', 'thief', 'goldrock', 'lost']);
  const TARGET_COL = '#7dffb0', FONT = '"Pixelify","Segoe UI",sans-serif';
  // Tracker markers and edge badges (drawTracked, badge) use the HUD ink, the same #141028 as the minimap frame and js/ui/hud.js.
  const INK = '#141028';
  const LOST = { lost: true };   // Stable reference for the lost Pokémon, whose position object is rebuilt on every read.
  let rect = null, bigOpen = false, hits = [], tracked = [], view = null, trackers = [], cssSize = 0;
  let gold = { at: -Infinity, x: 0, y: 0, list: [] };

  /* A mega form of a boss. The 1.1 mega bosses mark their enemy with one of these flags. */
  const isMega = e => !!(e && (e.mega || e.megaForm || e.isMega));
  const meters = (dx, dy) => Math.round(Math.hypot(dx, dy) / TILE);
  /* Level B (COOP_HUD_MARKERS): minimap dots for connected mates, in their player colour; outside the disc a dot sticks to the edge. */
  function mateDots(mates, center, k, edge, round) {
    const out = [];
    for (const m of mates || []) {
      if (!m || !m.connected || !m.pl || !Number.isFinite(m.pl.x) || !Number.isFinite(m.pl.y)) continue;
      let dx = (m.pl.x - center.x) * k, dy = (m.pl.y - center.y) * k, edgeDot = false;
      const len = round ? Math.hypot(dx, dy) : Math.max(Math.abs(dx), Math.abs(dy));
      if (len > edge) { const f = edge / len; dx *= f; dy *= f; edgeDot = true; }
      out.push({ uid: m.uid, color: m.color || '#70e6a0', dx, dy, edge: edgeDot });
    }
    return out;
  }

  // Text. The language is fixed for the page, so resolved strings are kept.

  const textCache = new Map();
  /* Interface text, or null while a 1.15 key is not in the dictionaries yet (a miss is not cached, so it resolves once added). */
  function tx(key, ...args) {
    if (!args.length && textCache.has(key)) return textCache.get(key);
    let v = null;
    try { v = G.L(key, ...args); } catch (e) { v = null; }
    if (!args.length && v !== null) textCache.set(key, v);
    return v;
  }
  const nameOf = kind => tx((NEW_KINDS.has(kind) ? 'minimap.k.' : 'life.map.k.') + kind) || kind;

  // Targets.

  /* Gold rocks near the player, rescanned at most once a second or after a long move. */
  function goldRocks(pl) {
    const now = performance.now();
    if (now - gold.at > GOLD_EVERY || Math.hypot(pl.x - gold.x, pl.y - gold.y) > GOLD_MOVE) {
      const props = G.World && G.World.propsInCircle ? G.World.propsInCircle(pl.x, pl.y, GOLD_SCAN) : [];
      gold = { at: now, x: pl.x, y: pl.y, list: props.filter(p => p.type === 'goldrock') };
    }
    return gold.list.filter(p => p.hp > 0);
  }

  /* Every map target, in a fixed order: push(kind, x, y, ref). Used and vanishing objects are skipped; a sprung cursed
     ball is an ambush. */
  function collect(push) {
    const pl = G.Game && G.Game.player;
    for (const o of (G.MapObj ? G.MapObj.list : [])) {
      if (o.gone || (o.kind === 'hypno' && (G.Coop?.active || G.Game?.duel))) continue;
      if (o.kind === 'cursed' && o.used) { push('ambush', o.x, o.y, o); continue; }
      if (!KINDS[o.kind] || o.used) continue;
      push(o.kind, o.x, o.y, o);
    }
    const rift = G.Rift && G.Rift.rift;
    if (rift && !G.Rift.inArena) push('rift', rift.x, rift.y, rift);
    const lost = G.Events && G.Events.lostAt;
    if (lost) push('lost', lost.x, lost.y, LOST);
    for (const e of (G.EnemyMgr ? G.EnemyMgr.all() : [])) {
      if (e.dead) continue;
      if (e.boss) push(isMega(e) ? 'mega' : 'boss', e.x, e.y, e);
      else if (e.shiny) push('shiny', e.x, e.y, e);
      else if (e.behavior === 'thief') push('thief', e.x, e.y, e);
    }
    if (pl) for (const p of goldRocks(pl)) push('goldrock', p.x, p.y, p);
  }
  /* Every map target as a fresh { kind, x, y, ref } (the full map keeps its list across the legend). */
  function targets() { const out = []; collect((kind, x, y, ref) => out.push({ kind, x, y, ref })); return out; }
  /* Perf (16.11): the minimap paints every frame. It reuses one array and pooled target objects, overwritten each frame;
     nothing keeps them past the frame (hits and tracked store their own copies). Same targets, same order. */
  const framePool = [], frameList = [];
  const pushFrame = (kind, x, y, ref) => {
    const t = framePool[frameList.length] || (framePool[frameList.length] = { kind: '', x: 0, y: 0, ref: null });
    t.kind = kind; t.x = x; t.y = y; t.ref = ref; frameList.push(t);
  };
  function frameTargets() {
    frameList.length = 0; collect(pushFrame);
    // Review B (3ded5d80): pooled wrappers past this frame's count must not keep world objects alive.
    for (let i = frameList.length; i < framePool.length && framePool[i].ref !== null; i++) framePool[i].ref = null;
    return frameList;
  }
  /* After a frame, and when the minimap is off or has no player: no list or bucket keeps a world object. The wrappers
     stay for reuse; release(true) also clears every wrapper's ref. */
  function releaseFrame(all = false) {
    for (const t of frameList) t.ref = null;
    frameList.length = 0; byRank[0].length = byRank[1].length = byRank[2].length = 0;
    if (all) for (const t of framePool) t.ref = null;
  }
  /* Draw order: rank 0, then 1 (pinned kinds), then 2 (tracked), each in list order. Equal to the stable sort by rank it
     replaces, without the copy, the comparator or repeated isTracked calls. */
  const byRank = [[], [], []];

  /* Current position of a target's object, or null once it is used, gone or replaced (a new run, an entered rift). */
  function posOf(t) {
    const r = t.ref;
    switch (t.kind) {
      case 'rift': return G.Rift && G.Rift.rift === r && !G.Rift.inArena ? r : null;
      case 'lost': return (G.Events && G.Events.lostAt) || null;
      case 'boss': case 'mega': case 'shiny': case 'thief':
        return !r.dead && G.EnemyMgr && G.EnemyMgr.all().includes(r) ? r : null;
      case 'goldrock': return r.hp > 0 ? r : null;
      case 'ambush': return G.MapObj && G.MapObj.list.includes(r) && r.used && !r.gone ? r : null;
      default: return G.MapObj && G.MapObj.list.includes(r) && !r.used && !r.gone ? r : null;
    }
  }

  // Tracking.

  /* Tracked targets that still exist in this run; the rest are dropped. */
  function live() {
    const pl = G.Game && G.Game.player;
    tracked = tracked.filter(t => t.owner === pl && posOf(t));
    return tracked;
  }
  const isTracked = t => tracked.some(x => x.ref === t.ref && x.kind === t.kind);

  /* Track t ({ kind, ref }) or stop tracking it. Returns 'on', 'off', 'full' or null for a kind that cannot be tracked. */
  function toggle(t) {
    if (!t || !PICK.has(t.kind)) return null;
    live();
    const i = tracked.findIndex(x => x.ref === t.ref && x.kind === t.kind);
    if (i >= 0) { tracked.splice(i, 1); return 'off'; }
    if (tracked.length >= MAX_TRACK) return 'full';
    tracked.push({ kind: t.kind, ref: t.ref, owner: G.Game && G.Game.player });
    return 'on';
  }
  /* 1.4 name kept for callers and tests: toggles one target. Returns the first tracked target. */
  function setTarget(t) { toggle(t); return live()[0] || null; }
  function clearTracking() { tracked = []; releaseFrame(true); }

  /* The object arrows for hud-eco.js: [] while targets are tracked (their badges are drawn here), null for the automatic ones. */
  function arrows() {
    if ((G.Rift && G.Rift.inArena) || (G.Judgment && G.Judgment.active)) return live().length ? [] : null;
    return live().length ? [] : null;
  }

  // Drawing.

  /* Icon canvases, one per (icon, pixel size), built once the image has loaded. */
  const icons = new Map();
  function icon(kind, px) {
    const id = KINDS[kind] && KINDS[kind].icon;
    if (!id || !G.ItemIcons) return null;
    const key = id + '@' + px;
    let cv = icons.get(key);
    if (cv) return cv;
    const img = G.ItemIcons.object(id);
    if (!img) return null;
    cv = document.createElement('canvas'); cv.width = cv.height = px;
    const c = cv.getContext('2d'), k = px / Math.max(img.naturalWidth, img.naturalHeight);
    const iw = Math.max(1, Math.round(img.naturalWidth * k)), ih = Math.max(1, Math.round(img.naturalHeight * k));
    c.imageSmoothingEnabled = false;
    c.drawImage(img, Math.round((px - iw) / 2), Math.round((px - ih) / 2), iw, ih);
    icons.set(key, cv);
    return cv;
  }

  function glyph(ctx, kind, x, y, k = 1, alpha = 1) {
    const d = KINDS[kind], s = d.size * k;
    ctx.globalAlpha = alpha;
    const ic = icon(kind, Math.max(8, Math.round(7 * k + 4)));
    if (ic) {
      // A dark disc keeps the icon readable over the rings and the terrain.
      ctx.fillStyle = 'rgba(11,16,36,.7)'; ctx.beginPath(); ctx.arc(x, y, ic.width / 2 + k, 0, 6.2832); ctx.fill();
      ctx.drawImage(ic, Math.round(x - ic.width / 2), Math.round(y - ic.height / 2));
      ctx.globalAlpha = 1;
      return;
    }
    ctx.fillStyle = '#0b1024';
    ctx.strokeStyle = d.col;
    switch (d.glyph) {
      case 'dot':
        ctx.beginPath(); ctx.arc(x, y, s + k, 0, 6.2832); ctx.fill();
        ctx.fillStyle = d.col; ctx.beginPath(); ctx.arc(x, y, s, 0, 6.2832); ctx.fill();
        break;
      case 'ring':
        ctx.lineWidth = 2 * k; ctx.beginPath(); ctx.arc(x, y, s, 0, 6.2832); ctx.stroke();
        break;
      case 'square':
        ctx.fillRect(Math.round(x - s - k), Math.round(y - s - k), Math.round(2 * (s + k)), Math.round(2 * (s + k)));
        ctx.fillStyle = d.col; ctx.fillRect(Math.round(x - s), Math.round(y - s), Math.round(2 * s), Math.round(2 * s));
        break;
      case 'star': {
        const path = r => {
          ctx.beginPath();
          for (let i = 0; i < 10; i++) {
            const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.45 : r;
            ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
          }
          ctx.closePath();
        };
        path(s + 1.5 * k); ctx.fill();
        ctx.fillStyle = d.col; path(s); ctx.fill();
        break;
      }
      case 'diamond':
      case 'triangle': {
        const path = r => {
          ctx.beginPath();
          if (d.glyph === 'diamond') { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); }
          else { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); }
          ctx.closePath();
        };
        path(s + 1.5 * k); ctx.fill();
        ctx.fillStyle = d.col; path(s); ctx.fill();
        break;
      }
    }
    ctx.globalAlpha = 1;
  }

  /* A pulsing ring around a tracked glyph. */
  function ring(ctx, x, y, k) {
    const beat = 0.5 + Math.sin(performance.now() / 160) * 0.5;
    ctx.save();
    ctx.lineWidth = 2 * k; ctx.strokeStyle = '#0b1024';
    ctx.beginPath(); ctx.arc(x, y, (8 + beat * 2) * k, 0, 6.2832); ctx.stroke();
    ctx.lineWidth = 1.2 * k; ctx.strokeStyle = TARGET_COL;
    ctx.beginPath(); ctx.arc(x, y, (8 + beat * 2) * k, 0, 6.2832); ctx.stroke();
    ctx.restore();
  }

  /* The player marker: a small white cross. */
  function me(ctx, x, y, k = 1) {
    ctx.fillStyle = '#0b1024'; ctx.fillRect(x - 4 * k, y - 1.5 * k, 8 * k, 3 * k); ctx.fillRect(x - 1.5 * k, y - 4 * k, 3 * k, 8 * k);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 3 * k, y - 0.5 * k, 6 * k, k); ctx.fillRect(x - 0.5 * k, y - 3 * k, k, 6 * k);
  }

  /* Compass letters inside the rim; skipped until the 1.15 keys are in the dictionaries. */
  function compass(ctx, cx, cy, r, k) {
    const n = tx('minimap.compass.n'), e = tx('minimap.compass.e'), s = tx('minimap.compass.s'), w = tx('minimap.compass.w');
    if (!n || !e || !s || !w) return;
    ctx.save();
    ctx.font = `700 ${Math.round(8 * k)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(11,16,36,.9)';
    const d = r - 7 * k;
    for (const [txt, x, y, col] of [[n, cx, cy - d, '#ff8a8a'], [e, cx + d, cy, '#b9cbf0'], [s, cx, cy + d, '#b9cbf0'], [w, cx - d, cy, '#b9cbf0']]) {
      ctx.fillStyle = col; ctx.strokeText(txt, x, y); ctx.fillText(txt, x, y);
    }
    ctx.restore();
  }

  /* Draw targets around center (world point) into a square at (x, y) with side size covering radius world px. */
  function paint(ctx, x, y, size, radius, center, pl, o = {}) {
    const k = size / (2 * radius), cx = x + size / 2, cy = y + size / 2, edge = size / 2 - 5;
    const calm = G.Settings.get('calm'), now = performance.now();
    const outside = (dx, dy) => o.round ? Math.hypot(dx, dy) > edge : Math.abs(dx) > edge || Math.abs(dy) > edge;
    const toEdge = (dx, dy) => edge / (o.round ? Math.hypot(dx, dy) : Math.max(Math.abs(dx), Math.abs(dy)));
    ctx.save();
    ctx.beginPath();
    if (o.round) ctx.arc(cx, cy, size / 2, 0, 6.2832); else ctx.rect(x, y, size, size);
    ctx.clip();
    ctx.fillStyle = o.bg || 'rgba(11,16,36,.84)'; ctx.fillRect(x, y, size, size);
    // Faint rings every 500 world px around the player.
    const px = cx + (pl.x - center.x) * k, py = cy + (pl.y - center.y) * k;
    ctx.strokeStyle = 'rgba(64,214,255,.14)'; ctx.lineWidth = 1;
    for (let r = 500; r < radius * 2.9; r += 500) { ctx.beginPath(); ctx.arc(px, py, r * k, 0, 6.2832); ctx.stroke(); }
    live();
    byRank[0].length = byRank[1].length = byRank[2].length = 0;
    for (const t of o.list || frameTargets()) byRank[isTracked(t) ? 2 : PIN.has(t.kind) ? 1 : 0].push(t);
    const g = o.glyph || 1;
    for (let r = 0; r < 3; r++) for (const t of byRank[r]) {
      const tracked = r === 2;
      let dx = (t.x - center.x) * k, dy = (t.y - center.y) * k, alpha = 1;
      if (outside(dx, dy)) {
        if (!PIN.has(t.kind) && !tracked) continue;
        const f = toEdge(dx, dy);
        dx *= f; dy *= f; alpha = 0.75;
      }
      if (KINDS[t.kind].blink && !calm && Math.floor(now / 330) % 2) alpha *= 0.35;
      const gx = Math.round(cx + dx), gy = Math.round(cy + dy);
      if (tracked) ring(ctx, gx, gy, g);
      glyph(ctx, t.kind, gx, gy, g, alpha);
      if (o.hits) o.hits.push({ kind: t.kind, ref: t.ref, x: gx, y: gy });
    }
    if (!o.list) releaseFrame(); else byRank[0].length = byRank[1].length = byRank[2].length = 0;
    if (o.round && G.COOP_CONFIG?.hudMarkers === true && G.Coop?.active) {
      for (const d of mateDots(G.Coop.mates, center, k, edge, true)) {
        const gx = Math.round(cx + d.dx), gy = Math.round(cy + d.dy), r = 3.2 * g;
        ctx.globalAlpha = d.edge ? 0.75 : 1;
        ctx.beginPath(); ctx.arc(gx, gy, r + 1.5, 0, 6.2832); ctx.fillStyle = '#0b1024'; ctx.fill();
        ctx.beginPath(); ctx.arc(gx, gy, r, 0, 6.2832); ctx.fillStyle = d.color; ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    me(ctx, Math.round(px), Math.round(py), g);
    if (o.compass) compass(ctx, cx, cy, size / 2, o.compass);
    ctx.restore();
    // Frame: 2 px ink outline and a thin cyan inner line, like the 1.0.1 windows.
    ctx.save();
    if (o.round) {
      ctx.lineWidth = 2; ctx.strokeStyle = '#141028'; ctx.beginPath(); ctx.arc(cx, cy, size / 2 + 1, 0, 6.2832); ctx.stroke();
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(64,214,255,.45)'; ctx.beginPath(); ctx.arc(cx, cy, size / 2 - 0.5, 0, 6.2832); ctx.stroke();
    } else {
      ctx.lineWidth = 2; ctx.strokeStyle = '#141028'; ctx.strokeRect(x - 1, y - 1, size + 2, size + 2);
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(64,214,255,.45)'; ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
    }
    ctx.restore();
  }

  /* On screen: a bouncing marker over each tracked target. Off screen: an edge badge with its icon, distance and an arrow. */
  function drawTracked(ctx, w, h, pl) {
    const cam = G.Camera;
    trackers = [];
    if (!cam) return;
    const placed = [], M = 40;
    for (const t of live()) {
      const p = posOf(t);
      if (!p) continue;
      const sx = (p.x - cam.left()) * cam.scale, sy = (p.y - cam.top()) * cam.scale;
      if (sx >= 0 && sx <= w && sy >= 0 && sy <= h) {
        const y = Math.round(sy - 34 * Math.max(1, cam.scale / 2) - Math.abs(Math.sin(performance.now() / 220)) * 5);
        ctx.save();
        ctx.beginPath(); ctx.moveTo(sx, y + 8); ctx.lineTo(sx - 7, y); ctx.lineTo(sx + 7, y); ctx.closePath();
        ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
        ctx.fillStyle = TARGET_COL; ctx.fill();
        ctx.restore();
        continue;
      }
      const ex = G.U.clamp(sx, M, w - M);
      let ey = G.U.clamp(sy, M + 84, h - M - 80);
      // Keep clear of the minimap at the top right and the dash button at the bottom right (rects from this frame or the last).
      if (rect && ex > rect.x - 70 && ey < rect.y + rect.size + 26) ey = Math.min(h - M - 80, rect.y + rect.size + 26);
      const dg = G.HUD && G.HUD.dashGeom && G.HUD.dashGeom();
      if (dg && ex > dg.x - dg.r - 130 && ey > dg.y - dg.r - 44) ey = Math.max(M + 84, dg.y - dg.r - 44);
      // Badges for neighbouring targets stack instead of covering each other.
      for (let i = 0; i < 4 && placed.some(q => Math.abs(q.x - ex) < 40 && Math.abs(q.y - ey) < 44); i++) ey += ey > h / 2 ? -46 : 46;
      placed.push({ x: ex, y: ey });
      const dist = meters(p.x - pl.x, p.y - pl.y), ang = Math.atan2(sy - ey, sx - ex);
      badge(ctx, t.kind, ex, ey, ang, dist);
      trackers.push({ kind: t.kind, x: ex, y: ey, m: dist });
    }
  }

  function badge(ctx, kind, x, y, ang, m) {
    ctx.save();
    ctx.translate(x, y);
    // Arrow outside the disc, pointing at the target.
    const ca = Math.cos(ang), sa = Math.sin(ang);
    ctx.beginPath();
    ctx.moveTo(ca * 24, sa * 24);
    ctx.lineTo(ca * 15 + Math.cos(ang + 1.57) * 6, sa * 15 + Math.sin(ang + 1.57) * 6);
    ctx.lineTo(ca * 15 + Math.cos(ang - 1.57) * 6, sa * 15 + Math.sin(ang - 1.57) * 6);
    ctx.closePath();
    ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
    ctx.fillStyle = TARGET_COL; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, 6.2832);
    ctx.fillStyle = 'rgba(20,16,40,.88)'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = TARGET_COL; ctx.stroke();
    const ic = icon(kind, 20);
    if (ic) ctx.drawImage(ic, -10, -10); else glyph(ctx, kind, 0, 0, 1.6);
    const label = tx('minimap.meters', m) || String(m);
    ctx.font = `700 10px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(20,16,40,.9)'; ctx.fillStyle = '#e8f6ff';
    ctx.strokeText(label, 0, 17); ctx.fillText(label, 0, 17);
    ctx.restore();
  }

  /* Minimap side: 128 px on desktop, 96 on phones, times the interface size setting (capped so it never crowds a phone). */
  function sizeFor(w, h, phone) {
    const hs = G.Settings.hudScale ? G.Settings.hudScale() : 1;
    const s = (phone ? 96 : 128) * G.U.clamp(hs, 0.8, phone ? 1.15 : 1.5);
    return Math.round(Math.min(s, Math.min(w, h) * (phone ? 0.3 : 0.28)));
  }

  /* Where the minimap sits (or would sit): also the anchor of the KO-Mega meter under it, so that meter does not jump when
     the minimap is off, in a rift arena or in a judgment. */
  function place(w, h) {
    const touch = G.Touch.active, phone = touch || h < 500 || w < 500;
    const size = sizeFor(w, h, phone);
    const sa = touch ? G.Touch.safeArea() : { right: 0, top: 0 };
    // Under the weather plaque (y 14..40); on touch screens also under the pause button (y 12..52, hit area to y 60).
    const x = Math.round(w - size - (touch ? 12 + Math.min(44, sa.right) : 16));
    let y = touch ? 60 + Math.min(20, sa.top) : 46;   // 60: just below the pause button's 8 px hit pad (hud.js drawTouchPause: y 12..52 + 8), so a tap on either never reaches the other
    // rc-1.1b: when the clock line (x1.35 on wide screens, with the Pokeball price under it) reaches the minimap's column,
    // the minimap moves under that line, and under the weather plaque that then sits there too.
    const L = G.HUD.layout && G.HUD.layout();
    if (L && L.clockRight && L.clockRight + 8 > x) y = Math.max(y, L.top.y + 8 + (G.Weather.current ? 32 : 0));
    return { x, y, size, touch };
  }
  const slot = (w, h) => { const { x, y, size } = place(w, h); return { x, y, size }; };

  /* HUD entry point (hud.js). w and h are HUD pixels. */
  function draw(ctx, w, h, pl) {
    rect = null;
    trackers = [];
    if (!pl || !G.Settings.get('minimap') || G.Rift.inArena || G.Judgment.active) { releaseFrame(true); return; }
    const { x, y, size, touch } = place(w, h);
    rect = { x, y, size };
    drawTracked(ctx, w, h, pl);
    paint(ctx, x, y, size, RADIUS, pl, pl, { round: true, glyph: size / 96, compass: size / 96 });
    // The M key hint on desktop; on touch screens a small "open" badge (the whole circle is the button).
    ctx.save();
    if (!touch) {
      ctx.font = `700 9px ${FONT}`; ctx.textAlign = 'right';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(20,16,40,.85)'; ctx.fillStyle = '#b9cbf0';
      ctx.strokeText('M', x + size - 2, y + size - 2); ctx.fillText('M', x + size - 2, y + size - 2);
    } else {
      const bx = x + size - 9, by = y + size - 9;
      ctx.fillStyle = '#141028'; ctx.beginPath(); ctx.arc(bx, by, 8, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = '#b9cbf0'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(bx - 4, by - 1); ctx.lineTo(bx - 4, by - 4); ctx.lineTo(bx - 1, by - 4);
      ctx.moveTo(bx + 4, by + 1); ctx.lineTo(bx + 4, by + 4); ctx.lineTo(bx + 1, by + 4); ctx.stroke();
    }
    ctx.restore();
    G.Touch.addButton(x, y, size, size, () => G.Game.toggleMap(), 4);
  }

  // Full-screen map.

  /* Stable legend key per object reference. */
  const keys = new WeakMap();
  let nextKey = 1;
  const keyOf = t => { let k = keys.get(t.ref); if (!k) { k = 'o' + nextKey++; keys.set(t.ref, k); } return t.kind + ':' + k; };

  /* 1.4 legend: every kind with its description; used until map-legend.js and the 1.15 keys are integrated. */
  function legendHtml(list) {
    const present = new Set(list.map(t => t.kind));
    return Object.keys(KINDS).filter(kind => !NEW_KINDS.has(kind)).map(kind =>
      `<li class="${present.has(kind) ? 'on' : ''}" data-kind="${kind}"><canvas width="24" height="24" data-glyph="${kind}"></canvas>` +
      `<span><b>${G.L('life.map.k.' + kind)}</b> ${G.L('life.map.d.' + kind)}</span></li>`).join('');
  }
  const newLegend = () => !!G.MapLegend && !!tx('minimap.now');

  function drawLegendIcon(c, kind) {
    const g = c.getContext('2d');
    g.clearRect(0, 0, 24, 24);
    if (kind === 'me') me(g, 12, 12, 1.6); else glyph(g, kind, 12, 12, 1.6);
  }

  /* The point the full map is centered on: the chosen legend row while it exists, else the player. */
  function centerOf(pl) {
    if (view) {
      const p = posOf(view);
      if (p) return { x: p.x, y: p.y };
      view = null;
    }
    return { x: pl.x, y: pl.y };
  }

  function renderBig() {
    const pl = G.Game.player, cv = document.getElementById('map-canvas');
    if (!pl || !cv) return;
    const list = targets(), center = centerOf(pl);
    const legend = document.getElementById('map-legend');
    if (legend) {
      if (newLegend()) {
        live();
        const rows = G.MapLegend.rows(list.map(t => ({ ...t, key: keyOf(t) })), pl, isTracked, nameOf);
        G.MapLegend.render(legend, rows, { centered: view ? keyOf(view) : null, tracked: tracked.length, max: MAX_TRACK,
          drawIcon: drawLegendIcon, onCenter: row => { view = row ? { kind: row.kind, ref: row.ref } : null; renderBig(); } });
      } else if (!legend.childElementCount) {
        legend.innerHTML = legendHtml(list);
        legend.querySelectorAll('canvas[data-glyph]').forEach(c => drawLegendIcon(c, c.dataset.glyph));
      }
    }
    const pick = document.querySelector('#scr-map .map-pick'), hint = tx('minimap.pick');
    if (pick && hint && pick.textContent !== hint) pick.textContent = hint;
    // Layout is read here only: on open, on resize and after a pick, never per frame. clientWidth/Height are layout px,
    // before the window scale (--ui-scale) a bounding rect would include, so the canvas is not scaled twice.
    const stage = cv.parentElement;
    const size = Math.max(160, Math.floor(Math.min(stage.clientWidth, stage.clientHeight)));
    cssSize = size;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.style.width = cv.style.height = size + 'px';
    cv.width = cv.height = Math.round(size * dpr);
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Fit every target, at least BIG_MIN world px around the center.
    let r = BIG_MIN;
    for (const t of list) r = Math.max(r, Math.abs(t.x - center.x) + 120, Math.abs(t.y - center.y) + 120);
    r = Math.max(r, Math.abs(pl.x - center.x) + 120, Math.abs(pl.y - center.y) + 120);
    hits = [];
    paint(ctx, 0, 0, size, Math.min(r, BIG_MAX), center, pl, { bg: '#0b1024', glyph: 1.6, hits, list });
  }

  /* Opens only during a run: playing, or paused by toggleMap itself. */
  function openBig() {
    const scr = document.getElementById('scr-map'), pl = G.Game && G.Game.player, st = G.Game && G.Game.state;
    if (!scr || !pl || (st !== 'playing' && st !== 'paused')) return false;
    const legend = document.getElementById('map-legend');
    if (legend && !newLegend()) legend.innerHTML = '';
    view = null;
    G.UI.show('scr-map');
    bigOpen = true;
    requestAnimationFrame(renderBig);
    // Again once the legend has laid out: the stage size can settle a frame later.
    setTimeout(() => { if (bigOpen) renderBig(); }, 150);
    return true;
  }
  function closeBig() { bigOpen = false; view = null; G.UI.hide('scr-map'); }

  /* Track or release the trackable object nearest to a point on the full map (CSS px of the canvas). */
  function pickAt(px, py, slack) {
    let best = null, bd = slack * slack;
    for (const h of hits) {
      if (!PICK.has(h.kind)) continue;
      const d = (h.x - px) ** 2 + (h.y - py) ** 2;
      if (d <= bd) { bd = d; best = h; }
    }
    if (!best) return false;
    const res = toggle(best);
    if (res === 'full') {
      G.Audio.sfx('error');
      const msg = tx('minimap.full');
      if (msg && G.UI.toast) G.UI.toast(msg);
    } else G.Audio.sfx('select');
    renderBig();
    return res;
  }
  /* Client point -> canvas CSS px. The map window may be scaled (--ui-scale), so the on-screen rect is mapped back. */
  function onPick(e, slack) {
    const r = e.currentTarget.getBoundingClientRect(), k = cssSize && r.width ? cssSize / r.width : 1;
    pickAt((e.clientX - r.left) * k, (e.clientY - r.top) * k, slack);
  }

  function init() {
    const close = document.getElementById('map-close');
    if (close) close.onclick = () => G.Game.toggleMap();
    addEventListener('resize', () => { if (bigOpen) renderBig(); });
    const cv = document.getElementById('map-canvas');
    if (cv) {
      // Mouse: left click (and the 1.4 right click). Touch and pen: a tap.
      cv.addEventListener('contextmenu', e => { e.preventDefault(); onPick(e, 16); });
      cv.addEventListener('pointerup', e => {
        if (e.pointerType === 'mouse') { if (e.button === 0) onPick(e, 16); }
        else onPick(e, 26);
      });
    }
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') addEventListener('DOMContentLoaded', init); else init();
  }

  return { draw, slot, targets, openBig, closeBig, isMega, KINDS, RADIUS, PICK, PIN, MAX_TRACK, TILE, arrows, setTarget, toggle,
    clearTracking, pickAt, meters, mateDots, icon, nameOf,
    /* First tracked target (1.4 single-target name), or null. */
    get target() { return live()[0] || null; },
    get tracked() { return live().map(t => ({ kind: t.kind, ref: t.ref })); },
    /* Test hooks: glyph positions on the full map (CSS px of #map-canvas), edge badges of the last frame, map center. */
    get hits() { return hits; }, get trackers() { return trackers; }, get view() { return view; },
    /* Test hook: world references still held by the per-frame pool, list and rank buckets (0 between frames). */
    get frameRefs() { return framePool.filter(t => t.ref !== null).length + frameList.length + byRank[0].length + byRank[1].length + byRank[2].length; },
    center(row) { view = row ? { kind: row.kind, ref: row.ref } : null; if (bigOpen) renderBig(); },
    get open() { return bigOpen && G.UI.isOpen('scr-map'); }, get rect() { return rect; } };
})();
