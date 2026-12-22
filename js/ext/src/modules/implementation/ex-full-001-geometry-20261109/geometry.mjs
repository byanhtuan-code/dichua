// EX-FULL-001 geometry: the single authoritative transform between server extraction layout units and native world
// pixels, plus the native chest objects and the evacuation zone. Data and pure functions only: no DOM, renderer, HUD,
// Game/Player access, network, timer or feature enablement. OFF.
//
// Why this module exists: readWorldState() reports chest x/y in SERVER LAYOUT UNITS (0..1000), while every native
// consumer (player, props, drawProp, collision) works in WORLD PIXELS. The two are not interchangeable, and the ring art
// rectangle is explicitly NOT an authorized collision radius. Both facts are enforced here.

export const enabled = false;
export const registered = false;
export const nativeReady = false;

/* Pinned inputs this packet was derived from. */
export const PINS = Object.freeze({
  serverLayout: Object.freeze({
    file: 'local-source-53df4f18a9a79b56685f',
    boxPlan: 'boxPlan(seed) -> boxes[].x/y are 0..1000 map units; vault ring x 620..980',
    units: 1000
  }),
  nativeTiles: Object.freeze({
    tilePx: 32,
    artPx: 16,
    spritePx: 2,
    chestSprite: Object.freeze({ artW: 16, artH: 14, drawOffsetY: 2, solidRadius: 12 }),
    source: 'js/world/world.js TILEDEF chest { solid: true, r: 12 }; js/world/tiles.js PAINT.chest 16x14'
  }),
  ringArt: Object.freeze({
    file: 'local-source-d582592b1c52257924ff',
    sha256: '950854f141908b818731a38510efdc84a7aef216c3ce303c3e574fb0c334dc55',
    art: Object.freeze({ w: 64, h: 40, anchor: Object.freeze([32, 36]) }),
    status: 'DISPLAY ONLY — never the collision authority'
  })
});

/* Authored valley placement. DRAFT: one authored square, no second region, no per-run randomness. */
export const VALLEY = Object.freeze({
  status: 'DRAFT_AUTHORED',
  units: 1000,                       // server map units, inclusive 0..999.999
  tiles: 64,                         // 64 x 64 tiles = 4 x 4 chunks
  px: 2048,                          // tiles * 32
  scale: 2.048,                      // px per server unit (2048 / 1000)
  origin: Object.freeze({ x: -2224, y: -1904 }),   // world px of server unit (0,0)
  center: Object.freeze({ x: -1200, y: -880 }),    // valley centre, world px
  bounds: Object.freeze({ left: -2224, top: -1904, right: -176, bottom: 144 })
});

/* Evacuation zone: authored centre and gameplay radius in world px. */
export const EVAC = Object.freeze({
  status: 'DRAFT_AUTHORED',
  x: VALLEY.center.x,
  y: VALLEY.center.y,
  radius: 56
});

/* Player feet -> metres. One 32 px tile reads as one metre. DRAFT authored scale, no gameplay numbers. */
export const METERS_PER_PIXEL = 1 / 32;
/* Interaction reach for a chest, world px: inside one tile, outside the chest's own solid radius. */
export const CHEST_REACH_PX = 24;

const finite = value => typeof value === 'number' && Number.isFinite(value);
const fail = (code, detail) => { throw new Error(code + (detail === undefined ? '' : ': ' + detail)); };

/* Server layout unit -> world pixel. Deterministic, integral, clamped to the authored valley. */
export function serverToWorld(unitX, unitY) {
  if (!finite(unitX) || !finite(unitY)) fail('GEOMETRY_UNIT_NOT_FINITE', unitX + ',' + unitY);
  if (unitX < 0 || unitX > VALLEY.units || unitY < 0 || unitY > VALLEY.units) fail('GEOMETRY_UNIT_RANGE', unitX + ',' + unitY);
  return Object.freeze({
    x: Math.round(VALLEY.origin.x + unitX * VALLEY.scale),
    y: Math.round(VALLEY.origin.y + unitY * VALLEY.scale)
  });
}

/* Native object for one server chest. The feet point is the server coordinate; the sprite is the native chest. */
export function chestFor(box, options = {}) {
  if (!box || typeof box !== 'object') fail('GEOMETRY_BOX_REQUIRED');
  if (typeof box.id !== 'string' || !/^b\d{1,3}$/.test(box.id)) fail('GEOMETRY_BOX_ID', String(box.id));
  /* Strict: only real numbers are units. Number(null)===0 and Number('500')===500 would fabricate native feet. */
  const feet = serverToWorld(box.x, box.y);
  const sprite = PINS.nativeTiles.chestSprite;
  const w = sprite.artW * PINS.nativeTiles.spritePx;
  const h = sprite.artH * PINS.nativeTiles.spritePx;
  const hold = options.requiredHoldMs;
  if (hold !== undefined && (!finite(hold) || hold < 0)) fail('GEOMETRY_HOLD_INVALID', String(hold));
  return Object.freeze({
    boxId: box.id,
    server: Object.freeze({ x: box.x, y: box.y }),
    feet,
    tile: Object.freeze({ tx: Math.floor(feet.x / PINS.nativeTiles.tilePx), ty: Math.floor(feet.y / PINS.nativeTiles.tilePx) }),
    sortY: feet.y,
    sprite: Object.freeze({ x: feet.x - w / 2, y: feet.y - h + sprite.drawOffsetY, w, h }),
    radius: sprite.solidRadius,
    reach: CHEST_REACH_PX,
    requiredHoldMs: hold === undefined ? null : hold,
    type: 'chest'
  });
}

/* Native geometry packet for the host port: exactly the shape readGeometry() must return. */
export function geometryFor(runId, boxes = [], options = {}) {
  if (!Number.isSafeInteger(runId) || runId <= 0) fail('GEOMETRY_RUN_ID', String(runId));
  const holdFor = options.requiredHoldMsFor;
  const chests = boxes.map(box => chestFor(box, { requiredHoldMs: typeof holdFor === 'function' ? holdFor(box.id) : undefined }));
  const nearest = options.chestBoxId ? chests.find(chest => chest.boxId === options.chestBoxId) : null;
  return Object.freeze({
    runId,
    metersPerPixel: METERS_PER_PIXEL,
    evac: Object.freeze({ x: EVAC.x, y: EVAC.y, radius: EVAC.radius }),
    chest: nearest ? Object.freeze({ boxId: nearest.boxId, x: nearest.feet.x, y: nearest.feet.y, radius: nearest.reach, requiredHoldMs: nearest.requiredHoldMs }) : null,
    objects: Object.freeze(chests)
  });
}

/* Collision/stand test in world pixels. The ring art rectangle is deliberately irrelevant here. */
export function insideEvac(point) {
  if (!point || !finite(point.x) || !finite(point.y)) fail('GEOMETRY_POINT_REQUIRED');
  return Math.hypot(point.x - EVAC.x, point.y - EVAC.y) <= EVAC.radius;
}

/* Display anchor for the accepted R3 balloon sheet: feet sit on the evacuation centre. Geometry only. */
export function balloonAnchor() {
  const art = PINS.ringArt.art;
  return Object.freeze({ drawX: EVAC.x - art.anchor[0] * PINS.nativeTiles.spritePx, drawY: EVAC.y - 90 * PINS.nativeTiles.spritePx, feet: EVAC });
}

/* One structured packet, so composition and host ports read the same numbers. */
export function packet() {
  return Object.freeze({
    schema: 'ex-full-001-geometry-v1',
    enabled: false, registered: false, nativeReady: false,
    valley: VALLEY,
    evac: EVAC,
    metersPerPixel: METERS_PER_PIXEL,
    chestReachPx: CHEST_REACH_PX,
    chestSprite: PINS.nativeTiles.chestSprite,
    ringArt: PINS.ringArt,
    rule: 'server units 0..1000 -> world px by origin + unit*2.048; feet anchors; art rect never a collision radius'
  });
}
