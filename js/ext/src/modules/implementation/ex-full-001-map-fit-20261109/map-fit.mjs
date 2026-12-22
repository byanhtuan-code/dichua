// EX-FULL-001 map-fit: does the accepted geometry land on real, reachable ground in the assembly map?
// Pure analysis over injected world accessors — no DOM, renderer, HUD, Game/Player, network or write. OFF.
//
// It answers three questions the geometry packet itself cannot:
//   1. is every chest tile (and the evacuation tile) real floor, not wall/liquid?
//   2. can the player actually WALK from the evacuation centre to each chest, on the assembled map?
//   3. did the server->native transform get applied exactly once per box?

export const enabled = false;
export const registered = false;
export const NATIVE_READY = false;

/* A bounded search keeps "reachable" honest: a 40-tile detour around a tree cluster is not reachability. */
export const DEFAULT_MARGIN_TILES = 16;

const fail = (code, detail) => { throw new Error(code + (detail === undefined ? '' : ': ' + detail)); };

export function analyse(options = {}) {
  const { geometry, boxes, world, seed, marginTiles = DEFAULT_MARGIN_TILES } = options;
  if (!geometry || typeof geometry.chestFor !== 'function' || !geometry.EVAC) fail('MAP_FIT_GEOMETRY_REQUIRED');
  if (!Array.isArray(boxes)) fail('MAP_FIT_BOXES_REQUIRED');
  if (!world || typeof world.reset !== 'function' || typeof world.walkable !== 'function' || typeof world.kindAt !== 'function') fail('MAP_FIT_WORLD_REQUIRED');

  if (seed !== undefined) world.reset(seed);
  /* Optional placement hook: runs right after the world reset, before any reachability is measured. */
  if (typeof options.prepare === 'function') options.prepare({ seed, world });
  const tile = 32;
  const evacTile = { tx: Math.floor(geometry.EVAC.x / tile), ty: Math.floor(geometry.EVAC.y / tile) };

  const bounds = {
    tx0: Math.floor(geometry.VALLEY.bounds.left / tile) - marginTiles,
    ty0: Math.floor(geometry.VALLEY.bounds.top / tile) - marginTiles,
    tx1: Math.ceil(geometry.VALLEY.bounds.right / tile) + marginTiles,
    ty1: Math.ceil(geometry.VALLEY.bounds.bottom / tile) + marginTiles
  };
  const inside = (tx, ty) => tx >= bounds.tx0 && tx <= bounds.tx1 && ty >= bounds.ty0 && ty <= bounds.ty1;
  /* kindAt takes WORLD PIXELS: query the tile centre, never the tile index (tileOf() would divide twice). */
  const kindAtTile = (tx, ty) => world.kindAt(tx * tile + tile / 2, ty * tile + tile / 2);

  const reachable = new Set();
  const queue = [evacTile];
  if (world.walkable(evacTile.tx, evacTile.ty)) reachable.add(evacTile.tx + ',' + evacTile.ty);
  while (queue.length) {
    const { tx, ty } = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = tx + dx, ny = ty + dy;
      if (!inside(nx, ny)) continue;
      const key = nx + ',' + ny;
      if (reachable.has(key) || !world.walkable(nx, ny)) continue;
      reachable.add(key);
      queue.push({ tx: nx, ty: ny });
    }
  }

  const chests = boxes.map(box => {
    const chest = geometry.chestFor(box);
    const t = chest.tile;
    const kind = kindAtTile(t.tx, t.ty);
    const targets = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => ({ tx: t.tx + dx, ty: t.ty + dy }))
      .filter(point => inside(point.tx, point.ty) && world.walkable(point.tx, point.ty));
    const reachableHere = targets.some(point => reachable.has(point.tx + ',' + point.ty));
    return {
      boxId: box.id, type: box.type, feet: chest.feet, tile: t, kind,
      walkableSelf: world.walkable(t.tx, t.ty),
      approachTargets: targets.length,
      reachable: reachableHere,
      reason: kind !== 'floor' ? 'not-floor' : (targets.length === 0 ? 'no-approach' : (reachableHere ? null : 'disconnected'))
    };
  });

  const ids = new Set();
  const duplicateIds = [];
  const feet = new Map();
  const duplicateFeet = [];
  let transformAppliedOnce = true;
  for (const box of boxes) {
    const chest = geometry.chestFor(box);
    if (ids.has(chest.boxId)) duplicateIds.push(chest.boxId);
    ids.add(chest.boxId);
    const key = chest.feet.x + ',' + chest.feet.y;
    if (feet.has(key)) duplicateFeet.push([chest.boxId, feet.get(key)]);
    feet.set(key, chest.boxId);
    /* Re-deriving from the produced feet must be refused: that is what a second application looks like. */
    let refused = false;
    try { geometry.chestFor({ id: box.id, x: chest.feet.x, y: chest.feet.y }); } catch { refused = true; }
    if (!refused) transformAppliedOnce = false;
  }

  const unreachable = chests.filter(chest => !chest.reachable);
  const nonFloor = chests.filter(chest => chest.kind !== 'floor');
  return Object.freeze({
    seed: seed === undefined ? null : seed,
    evac: { tile: evacTile, kind: kindAtTile(evacTile.tx, evacTile.ty), walkable: world.walkable(evacTile.tx, evacTile.ty) },
    bounds,
    reachableTiles: reachable.size,
    chests: Object.freeze(chests.map(chest => Object.freeze(chest))),
    unreachable: Object.freeze(unreachable.map(chest => Object.freeze(chest))),
    nonFloor: Object.freeze(nonFloor.map(chest => Object.freeze(chest))),
    exactlyOnce: Object.freeze({
      boxes: boxes.length, objects: chests.length, idsUnique: duplicateIds.length === 0,
      duplicateIds: Object.freeze(duplicateIds), duplicateFeet: Object.freeze(duplicateFeet),
      transformAppliedOnce
    }),
    ok: unreachable.length === 0 && nonFloor.length === 0 && duplicateIds.length === 0 && transformAppliedOnce
  });
}
