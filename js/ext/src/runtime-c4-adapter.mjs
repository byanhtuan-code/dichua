// Accepted C4 R5c adapter with one optional in-sort balloon draw port; original default renderer retained.
export function createAdapter({G,document,fetch,Image}) {
const window={};
// C4 Extraction R2 fixture adapter. Uses the real G.World terrain/liquid/prop renderer and the real G.HUD primitives;
// no product file is edited. Completed native tiles R2 and balloon R3 are loaded from their existing packages and drawn
// in world space (ground tiles, then Y-sorted decor/balloon), never as a screen-space overlay. No stand is started here.
window.ExtractionFixture = (() => {
  const TS = 32;                            // world pixels per tile (G.World.TS, 16 art pixels * PX 2)
  const PX = 2;
  const BALLOON_SHEETS = { idle: '/balloon-r3/sprites/balloon-idle.png', arrive: '/balloon-r3/sprites/balloon-arrive.png', leave: '/balloon-r3/sprites/balloon-leave.png' };
  let state = null, hudInstance = null, stateLayer = null;
  const assets = { status: 'pending', manifest: null, images: new Map(), ground: [], decor: [], nativeProps: [], balloon: null };

  const resolve = file => file.startsWith('/') ? file : '/assets/' + file;
  const loadImage = src => new Promise((resolveImage, reject) => {
    const img = new Image();
    img.onload = () => resolveImage(img);
    img.onerror = () => reject(new Error('asset failed: ' + src));
    img.src = src;
  });

  /* Optional native asset package. A missing manifest keeps the fixture on the real Hoenn base and marks assets pending. */
  async function loadAssets(manifestUrl) {
    try {
      const response = await fetch(manifestUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error('no manifest');
      const manifest = await response.json();
      const files = new Set();
      for (const entry of manifest.groundTiles || []) files.add(resolve(entry.file));
      for (const entry of manifest.decor || []) files.add(resolve(entry.file));
      if (manifest.balloon) { files.add(resolve(manifest.balloon.file)); for (const file of Object.values(BALLOON_SHEETS)) files.add(resolve(file)); }
      if (manifest.evacRing && manifest.evacRing.status === 'ready') files.add(resolve(manifest.evacRing.file));
      const images = new Map();
      for (const file of files) images.set(file, await loadImage(file));
      assets.status = 'loaded';
      assets.manifest = manifest;
      assets.images = images;
      assets.ground = manifest.groundTiles || [];
      assets.decor = manifest.decor || [];
      assets.nativeProps = manifest.nativeProps || [];
      assets.evacRing = manifest.evacRing || null;
      assets.balloon = manifest.balloon || null;
      if (assets.balloon) { assets.balloon.state = assets.balloon.state || 'idle'; assets.balloon.sheets = Object.fromEntries(Object.entries(BALLOON_SHEETS).map(([name, file]) => [name, images.get(resolve(file))])); }
    } catch (error) {
      assets.status = 'pending';
      assets.manifest = null;
      assets.images = new Map();
      assets.ground = [];
      assets.decor = [];
      assets.nativeProps = [];
      assets.evacRing = null;
      assets.balloon = null;
    }
    window.__fixtureAssets = assets.status;
    return assets.status;
  }

  function camera(centerX, centerY, width, height) {
    const left = centerX - width / 2, top = centerY - height / 2;
    return {
      w: width, h: height,
      left: () => left, top: () => top,
      sees(x, y, r) { return x + r >= left && x - r <= left + width && y + r >= top && y - r <= top + height; }
    };
  }

  function drawGroundTiles(ctx) {
    if (assets.status !== 'loaded') return;
    ctx.imageSmoothingEnabled = false;
    for (const entry of assets.ground) {
      const img = assets.images.get(resolve(entry.file));
      if (img) ctx.drawImage(img, 0, 0, img.width, img.height, entry.tx * TS, entry.ty * TS, TS, TS);
    }
  }

  function drawDecor(ctx, entry) {
    const img = (entry.sheets && entry.sheets[entry.state || 'idle']) || assets.images.get(resolve(entry.file));
    if (!img) return;
    const [ax, ay] = entry.anchor || [img.width / 2, img.height - 1];
    const x = Math.round(entry.tx * TS + TS / 2 - ax * PX);
    const y = Math.round(entry.ty * TS + TS - 4 - ay * PX);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, img.width, img.height, x, y, img.width * PX, img.height * PX);
  }

  function drawEvacRing(ctx, worldX, worldY) {
    const entry = assets.evacRing;
    if (!entry || entry.status !== 'ready') return;
    const img = (entry.sheets && entry.sheets[entry.state || 'idle']) || assets.images.get(resolve(entry.file));
    if (!img) return;
    const frame = entry.frame;
    ctx.imageSmoothingEnabled = false;
    const index = Math.max(0, Math.min((entry.frames || 1) - 1, entry.index | 0));
    ctx.drawImage(img, index * frame.width, 0, frame.width, frame.height,
      Math.round(worldX - frame.anchor[0] * PX), Math.round(worldY - frame.anchor[1] * PX),
      frame.width * PX, frame.height * PX);
  }

  function drawNativeProp(ctx, entry) {
    const biome = G.Tiles.REGION_BIOMES.hoenn;
    const img = G.Tiles.propSprite(biome, entry.type, entry.variant || 0);
    if (!img) return;
    const w = img.width * PX, h = img.height * PX;
    const x = Math.round(entry.tx * TS + TS / 2 - w / 2);
    const y = Math.round(entry.ty * TS + TS - 4 - h + (entry.type === 'grass' ? 4 : 2));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, x, y, w, h);
  }

  function drawBalloon(ctx, override = null) {
    const entry = assets.balloon;
    if (!entry || (entry.hidden && !override)) return;
    const sheet = override ? override.sheet : entry.state || 'idle';
    const img = (entry.sheets && entry.sheets[sheet]) || assets.images.get(resolve(entry.file));
    if (!img) return;
    const frame = entry.frame || { width: 64, height: 96, anchor: [32, 90] };
    const frames = Math.max(1, Math.floor(img.width / frame.width));
    const index = Math.max(0, Math.min(frames - 1, Number.isFinite(override ? override.frame : entry.index) ? (override ? override.frame : entry.index) | 0 : 0));
    const left = entry.world ? Math.round(entry.world.x) : Math.round(entry.tx * TS + TS / 2 - frame.anchor[0] * PX);
    const top = entry.world ? Math.round(entry.world.y) : Math.round(entry.ty * TS + TS - 4 - frame.anchor[1] * PX);
    if (G.ExtractionBalloon) return G.ExtractionBalloon.draw(ctx, { foot: { x: left + frame.anchor[0] * PX, y: top + frame.anchor[1] * PX }, scale: PX });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, index * frame.width, 0, frame.width, frame.height,
      left, top, frame.width * PX, frame.height * PX);
  }

  function setBalloonState(state, index = 0) {
    if (!assets.balloon) return false;
    if (state === 'hidden') { assets.balloon.hidden = true; return true; }
    if (!BALLOON_SHEETS[state]) throw new Error('unknown balloon state: ' + state);
    assets.balloon.hidden = false;
    assets.balloon.state = state;
    assets.balloon.index = Math.max(0, index | 0);
    return true;
  }

  /* Native state layer from the accepted artist recipe packet (map/fixture/native-recipes.mjs). Data only:
     balloon sheet/frame, flat ring, native chest prop and Y-sort keys. No HUD, reward or extra art. */
  function setStateLayer(layer) {
    stateLayer = layer || null;
    return stateLayer !== null;
  }

  function drawChest(ctx) {
    if (!stateLayer || !stateLayer.chest) return;
    G.World.drawProp(ctx, stateLayer.chest.prop, state.time || 0);
  }

  function init(options) {
    state = options;
    const world = document.getElementById('world');
    world.width = options.width;
    world.height = options.height;
    return state;
  }

  function renderWorld() {
    if (!state) throw new Error('fixture not initialised');
    const { width, height, centerX, centerY, seed, time = 0 } = state;
    const canvas = document.getElementById('world');
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    G.World.reset(seed, 'hoenn');
    G.World.setRegionTime(time);
    const cam = camera(centerX, centerY, width, height);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(Math.round(-cam.left()), Math.round(-cam.top()));
    G.World.drawGround(ctx, cam);
    drawGroundTiles(ctx);
    G.World.drawLiquid(ctx, cam, time);
    if (stateLayer) {
      const ring = stateLayer.ring;
      if (ring && ring.visible && ring.world) drawEvacRing(ctx, ring.world.x, ring.world.y);
    } else if (assets.evacRing && assets.evacRing.status === 'ready' && state.view === 'hud-evacuation') drawEvacRing(ctx, cam.left() + width * assets.evacRing.screen.x, cam.top() + height * assets.evacRing.screen.y);
    const ordered = G.World.visibleProps(cam).map(prop => ({ y: prop.y, draw: () => G.World.drawProp(ctx, prop, time) }));
    for (const entry of assets.decor) ordered.push({ y: entry.ty * TS + TS - 4, draw: () => drawDecor(ctx, entry) });
    for (const entry of assets.nativeProps) ordered.push({ y: entry.ty * TS + TS - 4, draw: () => drawNativeProp(ctx, entry) });
    if (stateLayer && stateLayer.chest) ordered.push({ y: stateLayer.chest.sortY, draw: () => drawChest(ctx) });
    /* The layer override is passed to the draw only: shared assets.balloon state is never rewritten, so clearing
       the layer restores the untouched base sheet/frame (no leftover launch frame). */
    const layerBalloon = stateLayer ? { sheet: stateLayer.balloon.sheet, frame: stateLayer.balloon.frame } : null;
    if (assets.balloon) ordered.push({ y: stateLayer ? stateLayer.balloon.sortY : assets.balloon.ty * TS + TS - 4, draw: () => drawBalloon(ctx, layerBalloon) });
    ordered.sort((a, b) => a.y - b.y).forEach(item => item.draw());
    ctx.restore();
    G.World.drawVignette(ctx, width, height);
    return { props: ordered.length, assets: assets.status };
  }

  function mountHud(mountExtractionUI) {
    if (!state) throw new Error('fixture not initialised');
    const root = document.getElementById('hud-root');
    const canvas = document.getElementById('ui');
    canvas.width = state.width;
    canvas.height = state.height;
    canvas.style.width = state.width + 'px';
    canvas.style.height = state.height + 'px';
    const hud = mountExtractionUI({ root, canvas, HUD: G.HUD, assetBase: '/game/assets',
      onIntent: intent => { window.__fixtureIntent = intent; } });
    hud.setView(state.view || 'hud-opening');
    hud.draw({ width: state.width, height: state.height, evacuation: { x: state.width * 0.55, y: state.height * 0.56 } });
    hudInstance = hud;
    return hud;
  }

  return { disposeOwnedAssets(){assets.images.clear();assets.ground=[];assets.decor=[];assets.nativeProps=[];assets.balloon=null;assets.evacRing=null;assets.manifest=null;assets.status="disposed";state=null;stateLayer=null;}, drawBalloon, drawGroundTiles, drawDecor, drawEvacRing, drawNativeProp, init, loadAssets, renderWorld, mountHud, setBalloonState, setStateLayer, get assets() { return assets.status; }, get hud() { return hudInstance; }, get stateLayer() { return stateLayer; } };
})();

return window.ExtractionFixture;
}
