G.MegaSignatureFX = (() => {
  const catalog = Object.freeze({"mega-signature-6":{"path":"assets/mega-signatures/signature-6.png","width":37,"height":39,"origin":[6,46],"frames":15,"fps":30,"columns":4,"duration":0.48,"staticFrame":3},"mega-signature-65":{"path":"assets/mega-signatures/signature-65.png","width":44,"height":42,"origin":[4,47],"frames":14,"fps":30,"columns":4,"duration":0.44,"staticFrame":3},"mega-signature-94":{"path":"assets/mega-signatures/signature-94.png","width":34,"height":43,"origin":[-1,40],"frames":17,"fps":30,"columns":5,"duration":0.52,"staticFrame":3},"mega-signature-115":{"path":"assets/mega-signatures/signature-115.png","width":35,"height":64,"origin":[-10,54],"frames":12,"fps":30,"columns":5,"duration":0.36,"staticFrame":3},"mega-signature-142":{"path":"assets/mega-signatures/signature-142.png","width":42,"height":35,"origin":[8,40],"frames":15,"fps":30,"columns":4,"duration":0.46,"staticFrame":3},"mega-signature-150":{"path":"assets/mega-signatures/signature-150.png","width":34,"height":44,"origin":[0,50],"frames":15,"fps":30,"columns":5,"duration":0.46,"staticFrame":3},"mega-signature-80":{"path":"assets/mega-signatures/signature-80.png","width":36,"height":37,"origin":[6,44],"frames":16,"fps":30,"columns":5,"duration":0.5,"staticFrame":3},"mega-signature-208":{"path":"assets/mega-signatures/signature-208.png","width":48,"height":37,"origin":[-8,41],"frames":13,"fps":30,"columns":4,"duration":0.4,"staticFrame":3},"mega-signature-229":{"path":"assets/mega-signatures/signature-229.png","width":45,"height":33,"origin":[-6,40],"frames":12,"fps":30,"columns":3,"duration":0.38,"staticFrame":3},"mega-signature-248":{"path":"assets/mega-signatures/signature-248.png","width":45,"height":37,"origin":[8,42],"frames":17,"fps":30,"columns":4,"duration":0.52,"staticFrame":3}});
  const images = new Map();
  let active = [], epoch = 0, warming = false;
  const idle = callback => typeof requestIdleCallback === 'function'
    ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  function load(id) {
    if (images.has(id)) return images.get(id);
    const entry = catalog[id];
    const promise = new Promise(resolve => idle(async () => {
      const image = new Image();
      image.decoding = 'async';
      try {
        const loaded = new Promise((done, fail) => { image.onload = done; image.onerror = fail; });
        image.src = entry.path;
        await loaded;
        if (typeof image.decode === 'function') await image.decode();
        resolve(image);
      } catch { images.delete(id); resolve(null); }
    }));
    images.set(id, promise);
    return promise;
  }
  async function warm() {
    if (warming || !visible()) return;
    warming = true;
    const token = epoch;
    try {
      for (const id of Object.keys(catalog)) {
        if (token !== epoch || !visible()) break;
        await load(id);
      }
    } finally { warming = false; }
  }
  function cast(player, move, options = {}) {
    const id = move?.megaEffect;
    if (!catalog[id] || options.ghost || !visible()) return false;
    if (![player?.x, player?.y, player?.aim].every(Number.isFinite)) return false;
    const token = epoch;
    const placement = { x: player.x, y: player.y, angle: player.aim };
    load(id).then(image => {
      if (!image || token !== epoch || !visible()) return;
      const cap = [4, 8, 12][G.Settings?.fx ?? 1] ?? 8;
      if (active.length >= cap) return;
      active.push({ ...placement, id, image, time: 0, static: reduced() });
    });
    return true;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt < 0) return;
    for (const effect of active) effect.time += dt;
    active = active.filter(effect => effect.time < (effect.static ? 0.12 : catalog[effect.id].duration));
  }
  function draw(ctx) {
    if (!visible()) return;
    for (const effect of active) {
      const entry = catalog[effect.id];
      const isStatic = effect.static || reduced();
      const frame = isStatic ? entry.staticFrame : Math.min(entry.frames - 1, Math.floor(effect.time * entry.fps));
      ctx.save();
      try {
        ctx.globalAlpha *= G.Settings?.attackAlpha(true) ?? 1;
        ctx.imageSmoothingEnabled = false;
        ctx.translate(Math.round(effect.x), Math.round(effect.y - (G.LIFT ?? 0)));
        ctx.rotate(effect.angle);
        ctx.drawImage(effect.image, (frame % entry.columns) * entry.width, Math.floor(frame / entry.columns) * entry.height,
          entry.width, entry.height, -entry.origin[0], -entry.origin[1] + 24, entry.width, entry.height);
      } finally { ctx.restore(); }
    }
  }
  function clear() { epoch++; active = []; }
  return Object.freeze({ cast, update, draw, clear, warm, ids: Object.freeze(Object.keys(catalog)) });
})();
