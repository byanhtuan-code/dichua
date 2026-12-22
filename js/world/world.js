/* Infinite open world with obstacles. Seeded tile terrain includes floor, blocking walls and liquid. Props include indestructible trees, breakable rocks and chests, cuttable grass, temporary-power altars, rechargeable healing springs, timed locked chests and traps. Interactive behavior lives in systems/interact.js. setArena() creates a distant enclosed legendary arena. Flying, Ghost and boss entities ignore terrain. Entity coordinates identify their feet. Chunk data is cheap and persistent; rendered chunk images are cached only when visible. */
G.World = (() => {
  const T = G.Tiles.T;                     // Art pixels per tile.
  const N = 16;                            // Tiles per chunk.
  const TS = T * G.Sprites.PX;             // World tile size: 32.
  const CW = N * TS;                       // World chunk size: 512.
  const FLOOR = 0, WALL = 1, LIQUID = 2;
  const KIND = ['floor', 'wall', 'liquid'];

  let seed = 1, biome = 0, region = null;
  let extractionPlacementDone = false, extractionPlacementLocked = false;
  let arena = null;                        // Arena { tx, ty, r } in tiles.
  let data = new Map();                    // Chunk data keyed by cx,cy; swapped while an arena is preheated.
  // Hot-path cache: collide/terrainAt/propAtTile ask for the same chunk thousands of times per frame. Holding the last
  // chunk object avoids building cx+',' + cy keys and a Map lookup per tile; every data replacement/eviction clears it.
  let lastChunk = null;
  let images = new Map();                  // cx,cy -> baked canvas.
  // Blend old and new biome palettes over FADE seconds.
  const FADE = G.REGIONS.lookFade;
  let regionEpoch = -1;
  let fade = null;                         // { from, images, t }
  const MAX_IMAGES = 48, MAX_DATA = 400;
  const BAKE_MS = 3;                       // Shared image-generation budget per animation frame.
  let bakeQueue = [], bakeFrame = null;
  // A distant arena is built ahead of the port that jumps the camera onto it: chunk data by the slice in update(), chunk
  // images as ordinary jobs on the shared bake queue, into side maps that setArena installs. Nothing is drawn from them
  // and the live maps are untouched.
  let warm = null;                         // { spec, bi, keys, paints, total, chunks, images } for the next setArena.
  const WARM_MS = 6;                       // Work budget per frame for the arena data and the bake requests.
  const WARM_COLS = 3, WARM_ROWS = 5;      // Chunk block requested ahead around the arena centre (the portrait view).

  function cancelBakes() {
    if (bakeFrame !== null) cancelAnimationFrame(bakeFrame);
    bakeFrame = null; bakeQueue = [];
  }

  function bakeImages() {
    bakeFrame = null;
    const start = performance.now();
    while (bakeQueue.length && performance.now() - start < BAKE_MS) {
      const job = bakeQueue[0], next = job.steps.next();
      if (next.done) {
        if (job.cache.size > MAX_IMAGES) job.cache.delete(job.cache.keys().next().value);
        job.cache.set(job.key, next.value);
        bakeQueue.shift();
      }
    }
    if (bakeQueue.length) bakeFrame = requestAnimationFrame(bakeImages);
  }
  const broken = new Set();                // Destroyed props keyed by tx,ty.
  let nextPropId = 1;
  let groundTint = null;                   // Ghost Night menu backdrop: [{ op, color }] fills over the ground only.
  const TINT_PROPS = new Set(['grass', 'tree']), tints = new WeakMap();

  // Noise.

  const H = (x, y, s) => G.U.hash(x, y, s);

  function vnoise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = H(xi, yi, s), b = H(xi + 1, yi, s), c = H(xi, yi + 1, s), d = H(xi + 1, yi + 1, s);
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  }
  const fbm = (x, y, s) => vnoise(x, y, s) * 0.65 + vnoise(x * 2.13 + 17, y * 2.13 - 9, s + 1) * 0.35;

  /* Uncached terrain for a tile. */
  function arenaDist(tx, ty) { return arena ? Math.hypot(tx - arena.tx, ty - arena.ty) : Infinity; }

  /* Clear arena corridor between the southern player entrance and northern legendary spawn. Themes with clear also reserve the Arceus landing area five tiles north. */
  function arenaSafe(tx, ty) {
    const lx = tx - arena.tx, ly = ty - arena.ty;
    return (Math.abs(lx) <= 2 && ly >= -6 && ly <= 5) || Math.hypot(lx, ly) < 2.5 ||
           (arena.th.clear > 0 && Math.hypot(lx, ly + 5) < arena.th.clear);
  }

  function terrainRaw(tx, ty) {
    const ad = arenaDist(tx, ty);
    if (ad < arena_outer()) {
      if (ad >= arena.r) return WALL;
      if (arenaSafe(tx, ty)) return FLOOR;
      const th = arena.th;
      // Type-specific 2x2 pillars and liquid pools.
      if (th.pillars && ad < arena.r - 2 && H(tx >> 1, ty >> 1, seed + 31 + arena.tx) < th.pillars) return WALL;
      if (th.pools && ad < arena.r - 1.5 && fbm(tx / 3.2, ty / 3.2, seed + 37 + arena.tx) < th.pools) return LIQUID;
      return FLOOR;
    }
    const d = Math.hypot(tx, ty);
    if(region)return G.Regions.terrain(region,tx,ty,seed,fbm);
    if (d < 9) return FLOOR;                          // Initial clearing.
    const ramp = G.U.clamp((d - 9) / 8, 0, 1);       // Safe starting area.
    if (fbm(tx / 13, ty / 13, seed + 101) < 0.04 + 0.23 * ramp) return LIQUID;
    if (fbm(tx / 8, ty / 8, seed + 202) > 1 - 0.27 * ramp) return WALL;
    return FLOOR;
  }

  // Chunk data.

  function chunkData(cx, cy) {
    const cached = lastChunk;
    if (cached && cached.cx === cx && cached.cy === cy) return cached;
    const k = cx + ',' + cy;
    let c = data.get(k);
    if (c) { lastChunk = c; return c; }

    c = { cx, cy, terr: new Uint8Array(N * N),
          props: [], propAt: new Map(), liquids: [] };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const tx = cx * N + i, ty = cy * N + j;
      const t = terrainRaw(tx, ty);
      c.terr[j * N + i] = t;
      if (t === LIQUID) c.liquids.push(tx, ty);
    }
    if (data.size > MAX_DATA) {
      const oldest = data.keys().next().value;
      if (lastChunk && data.get(oldest) === lastChunk) lastChunk = null;
      data.delete(oldest);
    }
    data.set(k, c);
    placeProps(c);
    // Keep query order and object identity while skipping ordinary decoration.
    c.specials = c.props.filter(p => SPECIAL.has(p.type));
    lastChunk = c;
    return c;
  }

  function terrainAt(tx, ty) {
    const cx = Math.floor(tx / N), cy = Math.floor(ty / N);
    const c = chunkData(cx, cy);
    return c.terr[(ty - cy * N) * N + (tx - cx * N)];
  }

  const sameArena = (a, b) => !!a && !!b && a.tx === b.tx && a.ty === b.ty && a.r === b.r && a.type === b.type;

  /* Chunk coordinates of an arena, in the same ring setArena generates and clears around it. */
  function arenaKeys(a) {
    const R = a.r + 9, keys = [];
    const x0 = Math.floor((a.tx - R) / N), x1 = Math.floor((a.tx + R) / N);
    const y0 = Math.floor((a.ty - R) / N), y1 = Math.floor((a.ty + R) / N);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) keys.push(cx + ',' + cy);
    return keys;
  }

  /* Chunk images worth requesting ahead: the block the camera shows once it jumps onto the arena. */
  function warmPaintKeys(a) {
    const c0 = Math.floor(a.tx / N) - ((WARM_COLS - 1) >> 1), r0 = Math.floor(a.ty / N) - ((WARM_ROWS - 1) >> 1), keys = [];
    for (let cy = r0; cy < r0 + WARM_ROWS; cy++) for (let cx = c0; cx < c0 + WARM_COLS; cx++) keys.push(cx + ',' + cy);
    return keys;
  }

  /* Build an arena ahead of the port in the given biome; setArena installs it when it arrives with the same spec. */
  function preheatArena(a, bi = biome) {
    if (!a) { warm = null; return; }
    if (warm && warm.bi === bi && sameArena(warm.spec, a)) return;
    const spec = { tx: a.tx, ty: a.ty, r: a.r, type: a.type,
      th: G.Tiles.ARENA_THEMES[a.type] || G.Tiles.ARENA_THEMES.normal };
    const paints = warmPaintKeys(spec);
    warm = { spec, bi, keys: arenaKeys(spec), paints, total: paints.length, chunks: new Map(), images: new Map() };
  }

  /* A few milliseconds per frame: arena chunk data, then the image requests on the shared bake queue. */
  function stepPreheat() {
    if (!warm || (!warm.keys.length && !warm.paints.length)) return;
    const live = data, liveArena = arena;
    data = warm.chunks; arena = warm.spec; lastChunk = null;
    try {
      const until = performance.now() + WARM_MS;
      do {
        if (warm.keys.length) {
          const [cx, cy] = warm.keys.shift().split(',').map(Number);
          chunkData(cx, cy);
        } else {
          const [cx, cy] = warm.paints.shift().split(',').map(Number);
          // Enqueues paintChunkSteps against the captured arena samples; the shared budget paints it, never this call.
          chunkImage(cx, cy, warm.bi, warm.images);
        }
      } while ((warm.keys.length || warm.paints.length) && performance.now() < until);
    } finally { data = live; arena = liveArena; lastChunk = null; }
  }

  const arena_outer = () => (arena ? arena.r + 7 : 0);

  function placeProps(c) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (c.terr[j * N + i] !== FLOOR) continue;
      const tx = c.cx * N + i, ty = c.cy * N + j;
      if (Math.hypot(tx, ty) < 7) continue;
      if (broken.has(tx + ',' + ty)) continue;

      // Require surrounding floor to avoid walls and water.
      let open = true;
      for (let b = -1; b <= 1 && open; b++) for (let a = -1; a <= 1; a++)
        if (terrainRaw(tx + a, ty + b) !== FLOOR) { open = false; break; }

      // Use arena-specific decoration and keep the corridor clear.
      const ad = arenaDist(tx, ty);
      if (ad < arena_outer() + 2) {
        if (!arena || ad >= arena.r - 1.2 || arenaSafe(tx, ty)) continue;
        const pr = arena.th.props, hh = H(tx, ty, seed + 777);
        let at = null;
        if (open && hh < (pr.tree || 0)) at = 'tree';
        else if (open && hh < (pr.tree || 0) + (pr.rock || 0)) at = 'rock';
        else if (hh > 1 - (pr.grass || 0)) at = 'grass';
        if (at) { const p = makeProp(at, tx, ty); c.props.push(p); if (p.solid) c.propAt.set((ty - c.cy * N) * N + (tx - c.cx * N), p); }
        continue;
      }

      const h = H(tx, ty, seed + 404);
      const grove = fbm(tx / 10, ty / 10, seed + 505) > 0.6;
      let type = null, kind = 0;
      // Rare interactives outside the initial clearing.
      const hs = H(tx, ty, seed + 909);
      if (open && Math.hypot(tx, ty) > 12 && hs < 0.0032) {
        // 1.1b: no big chests in new worlds; difficulty and summon altars (systems/map-objects.js) take their place.
        if (hs >= 0.0008 && hs < 0.0011) continue;   // Former big-chest tile stays empty, so trees and paths do not shift.
        type = hs < 0.0004 ? 'altar' : hs < 0.0008 ? 'spring' : 'trap';
        kind = Math.floor(H(tx, ty, seed + 910) * (type === 'altar' ? 4 : 3));
      }
      if (type) { /* Already selected. */ }
      else if (open && Math.hypot(tx, ty) > 10 && H(tx, ty, seed + 1212) < G.GOLD_ROCK_P) type = 'goldrock';
      else if (open && !(region&&G.Regions.path(G.Regions.BY[region],tx,ty,seed,fbm)) && h < (region?G.Regions.BY[region].tree:(grove ? 0.07 : 0.006))) type = 'tree';
      else if (open && h > 0.992) type = 'rock';
      // 1.1b: small chests are no longer generated; a plain rock keeps the same solid tile, so paths match 1.1.
      else if (open && h > 0.985 && h <= 0.992 && H(tx, ty, seed + 606) < 0.07) type = 'rock';
      else if (region?h>1-G.Regions.BY[region].grass:fbm(tx / 5, ty / 5, seed + 707) > 0.66 && H(tx, ty, seed + 808) < 0.75) type = 'grass';
      if (!type) continue;

      const p = makeProp(type, tx, ty, kind);
      c.props.push(p);
      if (p.solid) c.propAt.set((ty - c.cy * N) * N + (tx - c.cx * N), p);
    }
  }

  const PROP = {
    tree:  { solid: true,  hp: Infinity, r: 13 },
    rock:  { solid: true,  hp: 34,       r: 12 },
    goldrock: { solid: true, hp: 60,     r: 12 },
    chest: { solid: true,  hp: 22,       r: 12 },
    grass: { solid: false, hp: 1,        r: 14 },
    altar:    { solid: true,  hp: Infinity, r: 9 },
    spring:   { solid: false, hp: Infinity, r: 22, flat: true },
    bigchest: { solid: true,  hp: Infinity, r: 14 },
    trap:     { solid: false, hp: Infinity, r: 9, flat: true }
  };
  const SPECIAL = new Set(['altar', 'spring', 'bigchest', 'trap']);

  function makeProp(type, tx, ty, kind = 0) {
    const d = PROP[type];
    return {
      id: nextPropId++, type, tx, ty, kind,
      x: tx * TS + TS / 2, y: ty * TS + TS - 4,
      r: d.r, hp: d.hp, maxHp: d.hp, solid: d.solid, flat: !!d.flat,
      destructible: d.hp !== Infinity, flash: 0,
      wiggle: H(tx, ty, 9) * 6.28,
      used: false, charge: 1, open: 0          // Altar, spring or locked chest.
    };
  }

  // Queries.

  const tileOf = v => Math.floor(v / TS);

  function kindAt(x, y) { return KIND[terrainAt(tileOf(x), tileOf(y))]; }
  function isWall(x, y) { return terrainAt(tileOf(x), tileOf(y)) === WALL; }
  function isLiquid(x, y) { return terrainAt(tileOf(x), tileOf(y)) === LIQUID; }
  function liquidKind() { return G.Tiles.BIOMES[biome].liquid; }

  /* Liquid effect for the supplied types: { slow, dmg, every, color, slide }, with damage as a percentage of maximum health. Matching types ignore their corresponding hazards. */
  const LIQ = {
    water: { slow: 0.6, immune: ['water'] },     // Water types swim without slowing.
    swamp: { slow: 0.45, immune: ['water'] },
    lava:   { dmg: 0.06, flat: 5, every: 0.5, color: '#ff8a3d', immune: ['fire'] },
    poison: { dmg: 0.035, flat: 3, every: 0.5, color: '#c86bdc', immune: ['poison', 'steel'] },
    spark:  { dmg: 0.045, flat: 4, every: 0.7, color: '#ffe14d', immune: ['electric', 'ground'] },
    ice:    { slide: true, immune: ['ice'] }
  };
  function liquidEffect(types) {
    const e = LIQ[liquidKind()] || LIQ.water;
    if (e.immune && types && types.some(t => e.immune.includes(t))) return {};
    return e;
  }

  function propAtTile(tx, ty) {
    const cx = Math.floor(tx / N), cy = Math.floor(ty / N);
    const c = chunkData(cx, cy);
    // Local tile index inside the chunk: no per-tile string key on the collision path, same object as before.
    return c.propAt.get((ty - cy * N) * N + (tx - cx * N)) || null;
  }

  /* Can a walking entity traverse this tile? Used by pathing.js. */
  function walkable(tx, ty) {
    const t = terrainAt(tx, ty);
    if (t === WALL) return false;
    if (t === LIQUID && (LIQ[liquidKind()] || {}).dmg) return false;   // Lava, poison or electric hazard.
    const p = propAtTile(tx, ty);
    return !(p && p.solid);
  }

  /* Can a circle of radius r fit here? */
  function isFree(x, y, r = 12, allowLiquid = false) {
    const t0x = tileOf(x - r), t1x = tileOf(x + r), t0y = tileOf(y - r), t1y = tileOf(y + r);
    for (let ty = t0y; ty <= t1y; ty++) for (let tx = t0x; tx <= t1x; tx++) {
      const t = terrainAt(tx, ty);
      if (t === WALL || (!allowLiquid && t === LIQUID)) return false;
      const p = propAtTile(tx, ty);
      if (p && G.U.dist2(x, y, p.x, p.y) < (r + p.r) ** 2) return false;
    }
    return true;
  }

  /* Destructible props, including grass, intersecting a circle. */
  function propsInCircle(x, y, r) {
    const out = [];
    const c0x = Math.floor((x - r) / CW), c1x = Math.floor((x + r) / CW);
    const c0y = Math.floor((y - r) / CW), c1y = Math.floor((y + r) / CW);
    for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
      const c = chunkData(cx, cy);
      for (const p of c.props) {
        if (!p.destructible || p.hp <= 0) continue;
        if (G.U.dist2(x, y, p.x, p.y) <= (r + p.r) ** 2) out.push(p);
      }
    }
    return out;
  }

  /* Nearby interactive props: altars, springs, locked chests and traps. */
  function specialsNear(x, y, r) {
    const out = [];
    const c0x = Math.floor((x - r) / CW), c1x = Math.floor((x + r) / CW);
    const c0y = Math.floor((y - r) / CW), c1y = Math.floor((y + r) / CW);
    for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
      for (const p of chunkData(cx, cy).specials) {
        if (G.U.dist2(x, y, p.x, p.y) <= (r + p.r) ** 2) out.push(p);
      }
    }
    return out;
  }

  /* Nearest rock or chest for targeting when no enemies remain. */
  function nearestBreakable(x, y, r) {
    let best = null, bd = r * r;
    for (const p of propsInCircle(x, y, r)) {
      if (!p.solid) continue;
      const d = G.U.dist2(x, y, p.x, p.y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /* Push a circle out of walls and solid props with sliding. Return whether a collision occurred. */
  function collide(e) {
    const r = e.r;
    let hit = false;
    for (let pass = 0; pass < 2; pass++) {
      const t0x = tileOf(e.x - r), t1x = tileOf(e.x + r), t0y = tileOf(e.y - r), t1y = tileOf(e.y + r);
      for (let ty = t0y; ty <= t1y; ty++) for (let tx = t0x; tx <= t1x; tx++) {
        if (terrainAt(tx, ty) === WALL) {
          // Nearest point on the tile box to the circle center.
          const bx0 = tx * TS, by0 = ty * TS, bx1 = bx0 + TS, by1 = by0 + TS;
          const qx = G.U.clamp(e.x, bx0, bx1), qy = G.U.clamp(e.y, by0, by1);
          let dx = e.x - qx, dy = e.y - qy;
          const d2 = dx * dx + dy * dy;
          if (d2 >= r * r) continue;
          hit = true;
          if (d2 > 1e-6) {
            const d = Math.sqrt(d2);
            e.x += dx / d * (r - d); e.y += dy / d * (r - d);
          } else {
            // If the center is inside the box, exit through the closest side.
            const l = e.x - bx0, rr = bx1 - e.x, u = e.y - by0, b = by1 - e.y;
            const m = Math.min(l, rr, u, b);
            if (m === l) e.x = bx0 - r; else if (m === rr) e.x = bx1 + r;
            else if (m === u) e.y = by0 - r; else e.y = by1 + r;
          }
        }
        const p = propAtTile(tx, ty);
        if (p && p.solid) {
          const dx = e.x - p.x, dy = e.y - p.y;
          const min = r + p.r, d2 = dx * dx + dy * dy;
          if (d2 < min * min) {
            hit = true;
            const d = Math.sqrt(d2) || 0.01;
            e.x = p.x + dx / d * min; e.y = p.y + dy / d * min;
          }
        }
      }
      // A pass that moved nothing leaves the same inputs for the second pass: it cannot change the result.
      if (!hit) break;
    }
    return hit;
  }

  /* Projectile collision: wall, solid prop or null. */
  function projectileBlock(x, y, r) {
    const tx = tileOf(x), ty = tileOf(y);
    if (terrainAt(tx, ty) === WALL) return 'wall';
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const p = propAtTile(tx + a, ty + b);
      if (p && p.solid && G.U.dist2(x, y, p.x, p.y) < (r + p.r) ** 2) return p;
    }
    return null;
  }

  // Damage to props.

  function damageProp(p, amount, color = '#fff') {
    if (!p.destructible || p.hp <= 0) return false;
    p.hp -= amount;
    p.flash = 0.08;
    if (p.type !== 'grass') G.FX.spark(p.x, p.y - 10, color, 0, -1, 3);
    if (p.hp <= 0) { destroyProp(p); return true; }
    return false;
  }

  /* Break a tile prop; also handles co-op network events. */
  function breakAt(tx, ty) {
    const k = tx + ',' + ty;
    if (broken.has(k)) return;
    const c = data.get(Math.floor(tx / N) + ',' + Math.floor(ty / N));
    const p = c && c.props.find(o => o.tx === tx && o.ty === ty);
    if (p) destroyProp(p, true); else broken.add(k);
  }

  function destroyProp(p, fromNet = false) {
    broken.add(p.tx + ',' + p.ty);
    if (G.Coop.active && !fromNet) G.Coop.propBroken(p);
    const cx = Math.floor(p.tx / N), cy = Math.floor(p.ty / N);
    const c = data.get(cx + ',' + cy);
    if (c) {
      c.props.splice(c.props.indexOf(p), 1);
      const specialIndex = c.specials.indexOf(p);
      if (specialIndex !== -1) c.specials.splice(specialIndex, 1);
      c.propAt.delete((p.ty - c.cy * N) * N + (p.tx - c.cx * N));
    }
    const B = G.Tiles.BIOMES[biome];
    G.Audio.sfx(p.type === 'grass' ? 'grass' : p.type === 'chest' ? 'chest' : 'break');
    if (p.type === 'grass') {
      G.FX.burst(p.x, p.y - 6, B.grass[1], 6, 70);
      const r = Math.random();
      if (r < 0.05) G.Pickups.drop('heal', p.x, p.y);
      else if (r < 0.11) G.Pickups.drop('coin', p.x, p.y, 1);
      return;
    }
    if (p.type === 'rock') {
      G.FX.burst(p.x, p.y - 10, B.rock[1], 14, 140);
      G.FX.ring(p.x, p.y - 8, 4, 26, B.rock[2], 0.3, 3);
      const r = Math.random();
      if (r < 0.40) G.Pickups.dropXp(p.x, p.y, 6);
      if (r > 0.75) G.Pickups.drop('coin', p.x, p.y, 2);
      if (r > 0.94) G.Pickups.drop('heal', p.x + 8, p.y);
      return;
    }
    if (p.type === 'goldrock') {
      // 8-15 gold times the region multiplier, through the normal coin pickups.
      G.FX.burst(p.x, p.y - 10, '#ffd23f', 18, 160);
      G.FX.ring(p.x, p.y - 8, 4, 30, '#ffe27a', 0.35, 3);
      const k = 1 + G.GOLD_ROCK_REGION * Math.floor(((G.Game.st && G.Game.st.time) || 0) / 240);
      let left = Math.round(G.U.randInt(8, 15) * k);
      while (left > 0) { const v = Math.min(left, G.U.randInt(2, 4)); left -= v; G.Pickups.drop('coin', p.x + G.U.rand(-14, 14), p.y + G.U.rand(-10, 10), v); }
      return;
    }
    if (p.type === 'chest') {
      if (!G.FXStage3?.chest(p, false)) { G.FX.burst(p.x, p.y - 10, '#f2c443', 22, 180); G.FX.ring(p.x, p.y - 8, 6, 46, '#f2c443', 0.45, 4); }
      G.Camera.kick(0.25);
      const n = G.U.randInt(4, 7);
      for (let i = 0; i < n; i++) G.Pickups.drop('coin', p.x + G.U.rand(-14, 14), p.y + G.U.rand(-10, 10), 3);
      G.Pickups.drop(Math.random() < 0.5 ? 'heal' : 'magnet', p.x, p.y);
      G.Pickups.dropXp(p.x, p.y, 20);
      if (Math.random() < 0.08) G.Pickups.drop('item', p.x, p.y - 12, 0);
      return;
    }
    if (p.type === 'bigchest') {
      // Large loot: coins, tickets and enough experience for a level.
      if (!G.FXStage3?.chest(p, true)) { G.FX.burst(p.x, p.y - 12, '#f2c443', 34, 220); G.FX.ring(p.x, p.y - 8, 6, 80, '#f2c443', 0.6, 5); }
      G.Camera.kick(0.4);
      for (let i = 0; i < 9; i++) G.Pickups.drop('coin', p.x + G.U.rand(-22, 22), p.y + G.U.rand(-14, 14), 4);
      for (let i = 0; i < G.TICKETS.chestT1; i++) G.Pickups.drop('ticket', p.x + G.U.rand(-16, 16), p.y + G.U.rand(-10, 10), 1, 'chest');
      if (Math.random() < G.TICKETS.chestT10) G.Pickups.drop('ticket10', p.x, p.y - 10, 1, 'chest');
      // 1.1: a free Pokeball, like ordinary chests (8%); the 1.0 held-item roll no longer exists.
      if (Math.random() < 0.08) G.Pickups.drop('item', p.x + 14, p.y - 14, 0);
      G.Pickups.dropXp(p.x, p.y, G.Game.levelXp(), false, false, false, 'chest');
      G.Progress.event('chest');
      return;
    }
    if (p.type === 'trap') G.Interact.trapEffect(p);
  }

  // Rendering.

  function chunkImage(cx, cy, bi = biome, cache = images) {
    const k = cx + ',' + cy;
    let img = cache.get(k);
    if (img) return img;
    const at = (tx, ty) => KIND[terrainAt(tx, ty)];
    // Continuous dirt field sampled on a grid by tiles.js.
    // Interpolate per pixel for organic patch boundaries.
    const S = 6 * G.Tiles.T;
    const dirtField = (gx, gy) => region&&G.Tiles.REGION_LOOKS[region].includes(bi)?(G.Regions.path(G.Regions.BY[region],gx/T,gy/T,seed,fbm)?.85:.2):fbm(gx / S, gy / S, seed + 303);
    if (!bakeQueue.some(job => job.cache === cache && job.key === k)) {
      // Preserve the original terrain/prop creation order before deferring image work.
      const samples = new Map();
      const sample = (tx, ty) => {
        const key = tx + ',' + ty;
        if (!samples.has(key)) samples.set(key, at(tx, ty));
        return samples.get(key);
      };
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const tx = cx * N + i, ty = cy * N + j, kind = sample(tx, ty);
        sample(tx, ty - 1);
        if (kind === 'wall' || kind === 'liquid') {
          sample(tx, ty - 1); sample(tx, ty + 1); sample(tx - 1, ty); sample(tx + 1, ty);
          if (kind === 'liquid') {
            sample(tx - 1, ty - 1); sample(tx + 1, ty - 1);
            sample(tx - 1, ty + 1); sample(tx + 1, ty + 1);
          }
        }
      }
      const capturedAt = (tx, ty) => samples.get(tx + ',' + ty);
      bakeQueue.push({ cache, key: k, steps: G.Tiles.paintChunkSteps(cx, cy, N, capturedAt, dirtField, bi, seed) });
      if (bakeFrame === null) bakeFrame = requestAnimationFrame(bakeImages);
    }
    return null;
  }

  /* Smoothed biome fade progress from 0 to 1, or null. */
  function fadeK() { if (!fade) return null; const x = Math.min(1, fade.t / FADE); return x * x * (3 - 2 * x); }

  function visibleChunks(cam, pad = 0) {
    const out = [];
    const x0 = Math.floor((cam.left() - pad) / CW), x1 = Math.floor((cam.left() + cam.w + pad) / CW);
    const y0 = Math.floor((cam.top() - pad) / CW), y1 = Math.floor((cam.top() + cam.h + pad) / CW);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) out.push([cx, cy]);
    return out;
  }

  function drawGround(ctx, cam) {
    ctx.imageSmoothingEnabled = false;
    const k = fadeK(), visible = visibleChunks(cam);
    // Drop obsolete requests on camera jumps; ready image caches keep their existing limit. The preheated arena is
    // requested before the camera reaches it, so its jobs are kept until setArena installs them or drops them.
    const wanted = new Set(visible.map(([cx, cy]) => cx + ',' + cy));
    bakeQueue = bakeQueue.filter(job => (wanted.has(job.key) && (job.cache === images || job.cache === fade?.images)) ||
      (warm && job.cache === warm.images));
    const draw = (cx, cy, bi = biome, cache = images) => {
      const img = chunkImage(cx, cy, bi, cache);
      if (img) ctx.drawImage(img, cx * CW, cy * CW, CW + 1, CW + 1);
      else {
        ctx.fillStyle = G.Tiles.BIOMES[bi].floor[0];
        ctx.fillRect(cx * CW, cy * CW, CW + 1, CW + 1);
      }
    };
    for (const [cx, cy] of visible) {
      // One-pixel overlap prevents seams at fractional scales.
      if (k == null) { draw(cx, cy); continue; }
      // Fade from the old biome underneath to the new biome above.
      draw(cx, cy, fade.from, fade.images);
      ctx.globalAlpha = k;
      draw(cx, cy);
      ctx.globalAlpha = 1;
    }
    // Tint the ground before liquid, props and sprites are drawn, so only the terrain changes colour.
    if (groundTint) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const f of groundTint) { ctx.globalCompositeOperation = f.op; ctx.fillStyle = f.color; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height); }
      ctx.restore();
    }
  }

  /* Animated water highlights and bubbles for lava, poison and electricity. */
  function drawLiquid(ctx, cam, t) {
    const B = G.Tiles.BIOMES[biome];
    const lava = B.liquid === 'lava' || B.liquid === 'poison' || B.liquid === 'spark';
    ctx.fillStyle = B.foam;
    const P = G.Sprites.PX;
    for (const [cx, cy] of visibleChunks(cam)) {
      const c = chunkData(cx, cy);
      for (let i = 0; i < c.liquids.length; i += 2) {
        const tx = c.liquids[i], ty = c.liquids[i + 1];
        const x = tx * TS, y = ty * TS;
        if (!cam.sees(x + TS / 2, y + TS / 2, TS)) continue;
        const ph = H(tx, ty, 77) * 6.28;
        const k = (Math.sin(t * (lava ? 2.2 : 1.6) + ph) + 1) / 2;
        ctx.globalAlpha = lava ? 0.35 + k * 0.5 : k * 0.7;
        const sx = x + Math.floor(H(tx, ty, 78) * 12 + 2) * P;
        const sy = y + Math.floor(H(tx, ty, 79) * 12 + 2) * P;
        ctx.fillRect(sx + Math.round(k * 2) * P, sy, P * (lava ? 2 : 3), P);
        if (lava && k > 0.8) ctx.fillRect(sx, sy - P * 2, P, P);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* Visible props for Y-sorting with entities. */
  function visibleProps(cam) {
    const out = [];
    for (const [cx, cy] of visibleChunks(cam, 60)) {
      for (const p of chunkData(cx, cy).props) if (cam.sees(p.x, p.y, 70)) out.push(p);
    }
    return out;
  }

  /* A prop sprite with the ground tint (grass and trees belong to the ground), baked once per sprite and tint. */
  function tinted(img) {
    let c = tints.get(img);
    if (c && c.tint === groundTint) return c;
    c = document.createElement('canvas');
    c.width = img.width; c.height = img.height; c.tint = groundTint;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    for (const f of groundTint) { x.globalCompositeOperation = f.op; x.fillStyle = f.color; x.fillRect(0, 0, c.width, c.height); }
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(img, 0, 0);
    tints.set(img, c);
    return c;
  }

  function drawProp(ctx, p, t) {
    const P = G.Sprites.PX;
    const variant = p.type === 'grass' ? (Math.sin(t * 2.4 + p.wiggle) > 0.55 ? 1 : 0)
                  : p.type === 'rock' || p.type === 'goldrock' ? (p.hp < p.maxHp * 0.5 ? 1 : 0)
                  : p.type === 'altar' ? p.kind * 2 + (p.used ? 1 : 0)
                  : p.type === 'spring' ? (p.charge < 0.15 ? 1 : 0)
                  : p.type === 'trap' ? p.kind : 0;
    if (p.type === 'goldrock' && G.ItemIcons) {
      // Artist sprite when present (assets/objects/goldrock*.png); the painted rock is the fallback.
      const art = G.ItemIcons.object(variant ? 'goldrock-broken' : 'goldrock');
      if (art) {
        ctx.fillStyle = 'rgba(0,0,0,.3)';
        ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * 1.1, p.r * 0.38, 0, 0, 6.2832); ctx.fill();
        const prev = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false;
        ctx.drawImage(art, Math.round(p.x - 16), Math.round(p.y - 30), 32, 32);
        if (p.flash > 0) { ctx.globalAlpha = 0.6; ctx.drawImage(G.Sprites.white(art), Math.round(p.x - 16), Math.round(p.y - 30), 32, 32); ctx.globalAlpha = 1; }
        ctx.imageSmoothingEnabled = prev;
        return;
      }
    }
    let img = G.Tiles.propSprite(biome, p.type, variant);
    if (groundTint && TINT_PROPS.has(p.type)) img = tinted(img);
    const w = img.width * P, h = img.height * P;
    if (p.flat) {
      // Flat props remain on the ground, centered in their tile.
      ctx.drawImage(img, Math.round(p.x - w / 2), Math.round(p.y - 8 - h / 2), w, h);
      if (p.type === 'spring' && p.charge >= 0.15 && Math.sin(t * 3 + p.wiggle) > 0.92) {
        G.FX.twinkle(p.x + G.U.fxRand(-20, 20), p.y - 8 + G.U.fxRand(-6, 6));
      }
      return;
    }
    if (p.type === 'altar' && !p.used) {
      // Pulsing orb halo.
      const col = ['#ff5f6d', '#5fd4ff', '#ff8ad8', '#ffd23f'][p.kind];
      ctx.save();
      ctx.globalAlpha = 0.22 + Math.sin(t * 3 + p.wiggle) * 0.1;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(p.x, p.y - h + 11 * P, 13, 0, 6.2832); ctx.fill();
      ctx.restore();
    }
    if (p.type === 'bigchest' && p.open > 0) {
      ctx.save();
      ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y - h / 2, 26, -Math.PI / 2, -Math.PI / 2 + 6.2832 * Math.min(1, p.open / G.Interact.CHEST_TIME));
      ctx.stroke();
      ctx.restore();
    }
    if (p.type !== 'grass') {
      ctx.fillStyle = 'rgba(0,0,0,.3)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * 1.1, p.r * 0.38, 0, 0, 6.2832); ctx.fill();
    }
    ctx.save();
    const x = Math.round(p.x - w / 2), y = Math.round(p.y - h + (p.type === 'grass' ? 4 : 2));
    const k = fadeK();
    if (k != null) {
      // Fade out the previous prop while the new prop appears.
      let old = G.Tiles.propSprite(fade.from, p.type, variant);
      if (groundTint && TINT_PROPS.has(p.type)) old = tinted(old);
      ctx.globalAlpha = 1 - k;
      ctx.drawImage(old, Math.round(p.x - old.width * P / 2), Math.round(p.y - old.height * P + (p.type === 'grass' ? 4 : 2)), old.width * P, old.height * P);
      ctx.globalAlpha = k;
    }
    ctx.drawImage(img, x, y, w, h);
    if (p.flash > 0) { ctx.globalAlpha = 0.6; ctx.drawImage(G.Sprites.white(img), x, y, w, h); }
    ctx.restore();
  }

  function update(dt, cam) {
    extractionPlacementLocked = true;
    stepPreheat();
    if (fade && !fade.regionTime && (fade.t += dt) >= FADE) fade = null;
    for (const [cx, cy] of visibleChunks(cam, 60)) {
      for (const p of chunkData(cx, cy).props) if (p.flash > 0) p.flash -= dt;
    }
  }

  // World control.

  // Compatibility kind matches the exact native kindAt call; terrainKind is the tile-centre classification.
  function extractionPlacementTile(tx, ty) {
    if (!Number.isSafeInteger(tx) || !Number.isSafeInteger(ty)) throw Error('PLACEMENT_TILE');
    return Object.freeze({ kind: kindAt(tx, ty), terrainKind: kindAt(tx * TS + TS / 2, ty * TS + TS / 2), walkable: walkable(tx, ty) });
  }
  // This hook commits only a private initializer's geometry resolver. It never changes this world.
  function prepareExtractionPlacement(plan) {
    if (plan?.enabled !== true) return false;
    if (extractionPlacementDone || extractionPlacementLocked || plan.seed !== seed || region !== 'hoenn' || G.Coop?.active || typeof plan.commit !== 'function') throw Error('PLACEMENT_LEASE');
    for (const c of plan.chests) {
      const p = extractionPlacementTile(c.tile.tx, c.tile.ty);
      if (!p.walkable || p.terrainKind !== 'floor') throw Error('PLACEMENT_NOT_WALKABLE');
    }
    plan.commit(); extractionPlacementDone = true;
    return Object.freeze({ removedTrees: 0, floorTiles: 0 });
  }

  function reset(s,regionId=null) {
    extractionPlacementDone = false; extractionPlacementLocked = false;
    region=G.Regions?.BY[regionId]?regionId:null;
    seed = (s | 0) || 1;
    cancelBakes();
    data.clear(); lastChunk = null; images.clear(); broken.clear(); warm = null;
    fade = null; arena = null; regionEpoch = -1;
  }

  /* @param i Biome index; G.Tiles.ARENA and above identify rift arenas. @param instant Skip fading at run start. Biome selection wraps around the available list. */
  function setBiome(i, instant = false) {
    const n = G.Tiles.BIOMES.length;
    const b = ((i % n) + n) % n;
    if (b === biome) return;
    cancelBakes();
    // Keep terrain unchanged while gradually blending the palette.
    fade = instant ? null : { from: biome, images, t: 0 };
    biome = b;
    images = new Map();
  }

  function biomeName() { return G.Tiles.BIOMES[biome].name; }

  // Absolute simulation time also handles returning from a rift across a boundary.
  // Only image caches change: terrain, chunk data and broken props stay intact.
  function setRegionTime(time) {
    if(!region||arena)return;
    const palettes=G.Tiles.REGION_LOOKS[region],epoch=Math.floor(Math.max(0,time)/G.REGIONS.lookInterval);
    const phase=epoch%palettes.length,target=palettes[phase],elapsed=Math.max(0,time)-epoch*G.REGIONS.lookInterval;
    if(epoch!==regionEpoch||biome!==target){
      if(epoch>0&&elapsed+1e-9<FADE){
        setBiome(palettes[(epoch-1)%palettes.length],true);
        setBiome(target);
      }else setBiome(target,true);
      regionEpoch=epoch;
    }
    if(fade){fade.regionTime=true;fade.t=elapsed;if(elapsed+1e-9>=FADE)fade=null;}
  }

  /* Vignette in screen coordinates. */
  function drawVignette(ctx, w, h) {
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.34, w / 2, h / 2, Math.max(w, h) * 0.78);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,.5)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  return {
    captureSolo() { return {seed,biome,region,arena,data,broken,nextPropId,regionEpoch}; },
    restoreSolo(s) {
      cancelBakes(); warm = null; fade = null; images.clear(); lastChunk = null;
      ({seed,biome,region,arena,data,nextPropId,regionEpoch}=s);
      broken.clear(); for (const key of s.broken) broken.add(key);
    },
    // Terrain is deterministic; retain only changed props, never tile arrays or baked canvases.
    duelCheckpoint(s) {
      if (s) {
        ({ seed, biome, region, arena, regionEpoch, nextPropId } = s);
        data.clear(); images.clear(); fade = null; broken.clear();
        for (const k of s.broken) broken.add(k);
        for (const saved of s.props) {
          const c = chunkData(Math.floor(saved.tx / N), Math.floor(saved.ty / N));
          const p = c.props.find(p => p.tx === saved.tx && p.ty === saved.ty);
          if (p) Object.assign(p, saved);
        }
      }
      const props = [...data.values()].flatMap(c => c.props.filter(p => p.hp !== p.maxHp || p.used || p.charge !== 1 || p.open > 0));
      return { seed, biome, region, arena, regionEpoch, nextPropId, props, broken };
    },
    extractionPlacementTile, prepareExtractionPlacement, TS, CW, reset, setBiome, setRegionTime, biomeName, liquidKind, liquidEffect, walkable,
    kindAt, isWall, isLiquid, isFree, collide, projectileBlock, propsInCircle, nearestBreakable,
    damageProp, breakAt, specialsNear, update,
    breakProp(p) { if (!broken.has(p.tx + ',' + p.ty)) destroyProp(p); },
    /* Rift arena in tile coordinates: { tx, ty, r }, or null. */
    setArena(a) {
      arena = a;
      // The preheated arena is exactly the data and the images this call would generate now, so install them instead.
      const warmed = a && warm && !warm.keys.length && !warm.paints.length && sameArena(warm.spec, a) ? warm : null;
      warm = null;
      cancelBakes();
      if (!a) return;
      a.th = G.Tiles.ARENA_THEMES[a.type] || G.Tiles.ARENA_THEMES.normal;
      // Discard any previously generated chunks in this area.
      const R = a.r + 9;
      for (const k of [...data.keys(), ...images.keys()]) {
        const [cx, cy] = k.split(',').map(Number);
        if (Math.abs(cx * N + N / 2 - a.tx) < R + N && Math.abs(cy * N + N / 2 - a.ty) < R + N) { data.delete(k); lastChunk = null; images.delete(k); }
      }
      if (warmed) {
        for (const [k, c] of warmed.chunks) data.set(k, c);
        for (const [k, img] of warmed.images) images.set(k, img);
        lastChunk = null;
      }
    },
    preheatArena,
    /* Harness view of the preheat: null when nothing is warmed, otherwise data left, requests queued, images painted. */
    get preheatState() {
      return warm ? { ready: !warm.keys.length && !warm.paints.length && warm.images.size >= warm.total,
        left: warm.keys.length + warm.paints.length, chunks: warm.chunks.size, images: warm.images.size,
        total: warm.total } : null;
    },
    get arena() { return arena; }, drawGround, drawLiquid, visibleProps, drawProp, drawVignette,
    get groundTint() { return groundTint; }, set groundTint(v) { groundTint = v || null; },
    get biome() { return biome; },get region() { return region; },get weatherBiome(){return region?0:biome;},
    get regionLook(){return {epoch:regionEpoch,phase:Math.max(0,regionEpoch)%3,blend:fadeK(),from:fade?.from??null,images:images.size,oldImages:fade?.images.size||0};}
  };
})();
