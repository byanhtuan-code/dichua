// C4 Extraction fixture: native state layer for the artist's accepted recipe packet.
// Data-only bridge. Balloon/ring/chest anchors, z-order and occlusion are recomputed with the real fixture
// conventions and compared against the artist's declared rectangles; any drift throws instead of being accepted.
// No renderer call, HUD write, network, reward, timer, registration or feature enablement.
import { packet as artistPacket } from '../artist/scene-native-recipes-20261109/NATIVE-RECIPES.js';

/* S1b: the artist packet is a static import (the linker takes no top-level await or dynamic import). */
export const enabled = false;
export const registered = false;

/* Exact artist packet this layer consumes. Geometry is the artist's; nothing here re-authors art or placement. */
export const PACKET = Object.freeze({
  file: 'local-source-34cff169fac857b6f70a',
  sha256: 'edde37402f0c965b37666bd08ab5ee31f3547af2f3e5889280e2fd789244a416',
  status: 'ARTIST_AUTHOR_READY_OFF',
  review: 'REVIEW-DS art-native-recipes-20261109: PASS static/Node, OFF, no P0-P2'
});

/* Native chest prop: game sprite is 16x14 art pixels at PX=2 (see js/world/tiles.js PAINT.chest). */
export const CHEST = Object.freeze({ type: 'chest', artW: 16, artH: 14, hp: 22, r: 12, artOffsetY: 2 });
export const STATES = Object.freeze(['idle', 'charging', 'launch']);
export const VIEWPORTS = Object.freeze(['phone', 'desktop']);

const copy = value => JSON.parse(JSON.stringify(value));
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const fail = (code, detail) => { throw new Error(code + (detail ? ': ' + detail : '')); };

function recipe(viewport, state) {
  if (!VIEWPORTS.includes(viewport)) fail('UNKNOWN_VIEWPORT', String(viewport));
  if (!STATES.includes(state)) fail('UNKNOWN_STATE', String(state));
  const found = artistPacket.recipes.find(item => item.viewport.id === viewport && item.state === state);
  if (!found) fail('MISSING_RECIPE', viewport + ':' + state);
  return found;
}

/* Recipe index only. Returns identities, never renderer handles. */
export function listStates() {
  return artistPacket.recipes.map(item => ({ id: item.id, viewport: item.viewport.id, state: item.state, enabled: item.enabled, registered: item.registered }));
}

export function getState(viewport, state) {
  return copy(recipe(viewport, state));
}

/* Fixture controller phases -> artist visual states. Arrival has no artist state: its motion is the runtime descriptor. */
export function stateForPhase(phase, options = {}) {
  const ringVisible = options.ringVisible === true;
  if (phase === 'arrive') return { state: 'idle', motion: 'descriptor', note: 'artist packet has no arrive state; arrival frames come from the runtime descriptor' };
  if (phase === 'idle') return { state: ringVisible ? 'charging' : 'idle', motion: 'descriptor' };
  if (phase === 'leave' || phase === 'hidden') return { state: 'launch', motion: 'descriptor' };
  return fail('UNKNOWN_PHASE', String(phase));
}

/* Real renderer geometry for one state. Throws on any drift between the artist rectangle and the native rules. */
export function layersFor(options = {}) {
  const viewport = options.viewport;
  const state = options.state;
  const frame = options.frame;
  const manifest = options.manifest;
  if (!frame || !Number.isFinite(frame.centerX) || !Number.isFinite(frame.centerY)) fail('MISSING_FRAME');
  if (!manifest || !manifest.balloon || !manifest.evacRing) fail('MISSING_MANIFEST');

  const data = recipe(viewport, state);
  const ts = data.grid.world, scale = data.grid.scale;
  const width = frame.width, height = frame.height;
  const left = Math.round(frame.centerX - width / 2), top = Math.round(frame.centerY - height / 2);
  if (data.camera.left !== left || data.camera.top !== top) fail('CAMERA_DRIFT', JSON.stringify({ declared: data.camera, fixture: { left, top } }));

  /* Balloon: the sprite's world top-left comes from the accepted manifest, never from the artist's screen copy.
     The rectangle, frame/anchor and the Y-sort key (native WORLD feet) are derived and compared;
     a displaced manifest is refused instead of being echoed back as if it were verified. */
  const balloonFrame = manifest.balloon.frame;
  if (!balloonFrame || balloonFrame.width !== 64 || balloonFrame.height !== 96) {
    fail('BALLOON_FRAME_DRIFT', JSON.stringify({ frame: balloonFrame }));
  }
  if (!Array.isArray(balloonFrame.anchor) || balloonFrame.anchor[0] !== 32 || balloonFrame.anchor[1] !== 90) {
    fail('BALLOON_ANCHOR_DRIFT', JSON.stringify({ anchor: balloonFrame.anchor }));
  }
  const balloonWorld = { x: Math.round(manifest.balloon.world.x), y: Math.round(manifest.balloon.world.y) };
  const balloonRect = { x: balloonWorld.x - left, y: balloonWorld.y - top, w: balloonFrame.width * scale, h: balloonFrame.height * scale };
  const declaredBalloon = data.balloon.screenRect;
  if (balloonRect.x !== declaredBalloon.x || balloonRect.y !== declaredBalloon.y || balloonRect.w !== declaredBalloon.w || balloonRect.h !== declaredBalloon.h) {
    fail('BALLOON_DRIFT', JSON.stringify({ declared: declaredBalloon, fixture: balloonRect }));
  }
  const acceptedScreen = manifest.balloon.screen && manifest.balloon.screen[viewport];
  if (acceptedScreen && (acceptedScreen.left !== balloonRect.x || acceptedScreen.top !== balloonRect.y
    || acceptedScreen.right !== balloonRect.x + balloonRect.w || acceptedScreen.bottom !== balloonRect.y + balloonRect.h)) {
    fail('BALLOON_SCREEN_DRIFT', JSON.stringify({ accepted: acceptedScreen, fixture: balloonRect }));
  }
  /* Y-sort key is the world-space feet line, the same coordinate system as world props, decor and chest. */
  const balloonFeet = balloonWorld.y + balloonFrame.height * scale;
  const balloonTileSort = Number.isFinite(manifest.balloon.ty) ? manifest.balloon.ty * ts + ts - 4 : null;
  if (balloonTileSort !== null && balloonFeet !== balloonTileSort) {
    fail('BALLOON_SORT_DRIFT', JSON.stringify({ tileFeet: balloonTileSort, fixture: balloonFeet }));
  }
  const balloonSheet = data.balloon.animation === 'leave' ? 'leave' : 'idle';

  /* Evacuation ring: flat ground sprite at the accepted HUD screen fraction, anchor-carried, z below Y-sort. */
  const ringFrame = manifest.evacRing.frame;
  let ring = null;
  if (data.ring.visible) {
    const worldX = left + Math.round(width * manifest.evacRing.screen.x);
    const worldY = top + Math.round(height * manifest.evacRing.screen.y);
    const rect = { x: worldX - ringFrame.anchor[0] * scale - left, y: worldY - ringFrame.anchor[1] * scale - top, w: ringFrame.width * scale, h: ringFrame.height * scale };
    if (Math.abs(rect.x - data.ring.screenRect.x) > 1 || Math.abs(rect.y - data.ring.screenRect.y) > 1 || rect.w !== data.ring.screenRect.w || rect.h !== data.ring.screenRect.h) {
      fail('RING_DRIFT', JSON.stringify({ declared: data.ring.screenRect, fixture: rect }));
    }
    ring = { visible: true, z: data.ring.z, rect, world: { x: worldX, y: worldY }, nativeRect: data.ring.nativeRect, occlusion: data.ring.occlusion, decision: data.ring.decision };
  } else {
    ring = { visible: false, z: data.ring.z, rect: data.ring.screenRect, occlusion: data.ring.occlusion, decision: data.ring.decision };
  }

  /* Chest: existing native prop, feet anchor at tile bottom inset like every Y-sorted decor entry. */
  const chestX = data.chest.tile[0] * ts + ts / 2;
  const chestY = data.chest.tile[1] * ts + ts - 4;
  const chestRect = {
    x: chestX - Math.round(CHEST.artW * scale / 2) - left,
    y: chestY - Math.round(CHEST.artH * scale) + CHEST.artOffsetY - top,
    w: CHEST.artW * scale,
    h: CHEST.artH * scale
  };
  if (chestRect.x !== data.chest.screenRect.x || chestRect.y !== data.chest.screenRect.y || chestRect.w !== data.chest.screenRect.w || chestRect.h !== data.chest.screenRect.h) {
    fail('CHEST_DRIFT', JSON.stringify({ declared: data.chest.screenRect, fixture: chestRect }));
  }
  const chestSortY = data.chest.sortWorldY;
  if (chestSortY !== chestY) fail('CHEST_SORT_DRIFT', JSON.stringify({ declared: chestSortY, fixture: chestY }));

  /* Z-order: ring is flat ground layer 0 before the Y-sorted bundle; chest and balloon share that bundle. */
  const order = data.renderOrder.slice();
  if (order.indexOf('ring-if-visible-z0') !== 3 || order.indexOf('y-sorted-native-props/decor/chest/balloon') !== 4) fail('ORDER_DRIFT', JSON.stringify(order));

  return freeze({
    viewport, state,
    camera: { left, top, width, height },
    balloon: {
      sheet: balloonSheet,
      animation: data.balloon.animation,
      frame: data.balloon.frame,
      nativeRect: data.balloon.nativeRect,
      anchor: data.balloon.anchor,
      world: balloonWorld,
      rect: balloonRect,
      sortY: balloonFeet,
      offsetsApplied: data.balloon.offsetsApplied,
      staticSampleOnly: data.balloon.staticSampleOnly
    },
    ring,
    chest: {
      prop: { type: CHEST.type, x: chestX, y: chestY, hp: CHEST.hp, maxHp: CHEST.hp, r: CHEST.r, wiggle: 0, open: 0, flat: false },
      rect: chestRect,
      sortY: chestSortY,
      source: 'existing native G.Tiles chest sprite, no new art'
    },
    order,
    drawOrder: ['ring', 'ySorted(chest, props, decor, balloon)'].map((id, index) => ({ id, index })),
    hud: { reservedRects: data.hud.reservedRects, textReferences: data.hud.textReferences || null },
    provisional: true
  });
}

/* Occlusion is inherited from the artist evidence: accepted occluders, not a clearance requirement. */
export function occlusionReport(options = {}) {
  const layer = layersFor(options);
  const ring = layer.ring;
  if (!ring.visible) return { visible: false, decision: ring.decision };
  const hidden = ring.occlusion || {};
  const occluders = (hidden.occluders || []).map(item => {
    if (!item.rect) {
      /* Declared by tile only (native tree/grass): native sprite bounds own the exact overlap, not this bridge. */
      return { kind: item.kind, tile: [item.tx, item.ty], source: item.source, rect: null, geometricOverlapPx: null, declaredPixels: item.hiddenPixels ?? null };
    }
    const a = item.rect, b = ring.rect;
    const overlap = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    if (!overlap) fail('OCCLUDER_OUTSIDE_RING', item.kind);
    return { kind: item.kind, tile: [item.tx, item.ty], rect: item.rect, declaredPixels: item.hiddenPixels ?? null, geometricOverlapPx: overlap };
  });
  if (!occluders.length) fail('MISSING_OCCLUSION_EVIDENCE');
  return {
    visible: true,
    decision: ring.decision,
    accepted: /^accept/i.test(ring.decision || ''),
    declaredVisiblePixels: hidden.visiblePixels,
    declaredHiddenPixels: hidden.hiddenPixels,
    declaredExpectedPixels: hidden.expectedOpaquePixels,
    occluders,
    note: 'pixel counts are the artist evidence, cited not re-derived; a declared rect is recomputed here, a tile-only occluder stays renderer-owned'
  };
}
