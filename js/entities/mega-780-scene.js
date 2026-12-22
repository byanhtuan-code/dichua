/* Mega 780 Boomburst scene hook. Wraps G.MegaSignatureFX (loaded before it, after the other scene hooks) so that, only while
 * G.MEGA_FLAGS.mega780V1 is exactly true, a cast record from js/systems/mega-boomburst-780.js is drawn for the 'mega-signature-780'
 * effect id. With the flag off (undefined = off) every call is delegated unchanged; every other effect id is delegated too.
 * Presentation only: positions and hits are read from the record, the live caster and the live foes; nothing is written to the
 * world or to the record (the scene keeps its own per-record state in a WeakMap).
 * Art, baked by tools/mega-780-bake.cjs from pixelfx library effects in Drampa's ramp (tools/mega-780-art, offline): the deep breath
 * at the mouth (spell-charge); for each wave a burst at the caster's feet (ground-slam; the second adds the emp-blast sound bubble,
 * the third the mana-burst rings), bigger per wave; a hit pop on every foe each wave reaches (blunt-hit, crit-hit for the last);
 * stun sparks over each foe the last wave stuns (stunned); and the own glass crack of the last wave on the pixelfx core, scaled to R,
 * spreading and then fading out as the tail. The sound rings are pixel squares drawn at run time on the live hit front (floor
 * ellipse around the caster, squash 0.62): a dashed front, two wavy distortion bands behind it and a soft violet band, each wave
 * thicker; the last wave is white with an outer halo. The pack is lazy-loaded on the first cast (warm() never fetches it). The
 * caster stays visible. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-780', INDEX = 'assets/mega-signatures/signature-780-v1-frames.json', PACK = 'assets/mega-signatures/signature-780-v1-frames.bin';
  const SQ = 0.62, SPEED = 520, FADE = 0.3, INHALE = 0.45, CRACK_AT = 1.25, CRACK_FADE = 0.5;
  const RING = ['#6b58ff', '#a99cff', '#fff6e0', '#ffffff'];
  const on = () => G.MEGA_FLAGS?.mega780V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const clamp = v => Math.max(0, Math.min(1, v));
  let records = [], pack = null, loadPromise = null;
  const scene = new WeakMap();
  // Fetch the index and bin once, then decode every clip frame off the main thread.
  function load() {
    if (loadPromise) return loadPromise;
    loadPromise = new Promise(resolve => idle(async () => {
      try {
        const [ir, pr] = await Promise.all([fetch(INDEX), fetch(PACK)]);
        if (!ir.ok || !pr.ok) throw new Error('scene asset');
        const index = await ir.json(), bytes = new Uint8Array(await pr.arrayBuffer());
        if (!Array.isArray(index.frames) || !index.frames.length || bytes.length !== index.binBytes) throw new Error('scene pack');
        const bitmaps = await Promise.all(index.frames.map(([off, len]) => createImageBitmap(new Blob([bytes.subarray(off, off + len)], { type: 'image/png' }))));
        pack = { index, bitmaps };
        resolve(pack);
      } catch { loadPromise = null; resolve(null); }
    }));
    return loadPromise;
  }
  // Frame of a clip s seconds in (a clip may carry its own fps in the index).
  const frameAt = (key, sec) => Math.floor(sec * (pack?.index.clips[key]?.fps || pack?.index.fps || 60));
  function clip(ctx, key, f, x, y, k = 1) {
    const c = pack?.index.clips[key];
    if (!c || f < 0 || f >= c.count) return;
    const bm = pack.bitmaps[c.first + f];
    if (!bm) return;
    if (k === 1) ctx.drawImage(bm, Math.round(x - c.ox), Math.round(y - c.oy));
    else ctx.drawImage(bm, Math.round(x - c.ox * k), Math.round(y - c.oy * k), Math.round(c.w * k), Math.round(c.h * k));
  }
  const sq = (ctx, x, y, s, col, a) => { if (a <= 0) return; ctx.globalAlpha = a; ctx.fillStyle = col; ctx.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  // Mouth height above the feet: half the body height (Mega Drampa: 111 px), at most 60 px.
  const mouth = pl => Math.min(60, 0.5 * (pl.bodyH || G.Sprites?.bodyHeight?.(pl.dex) || 40));
  function state(rec) {
    let s = scene.get(rec);
    if (!s) { s = { pops: [], seen: rec.waves.map(() => new Set()) }; scene.set(rec, s); }
    return s;
  }
  // One sound ring: a dashed floor ellipse at the hit front, a soft violet band and two wavy distortion bands just inside it.
  function ring(ctx, x, y, r, i, a, spin, T) {
    if (r < 2 || a <= 0) return;
    const s = 2 + i;
    const dots = (rr, size, col, k, skip, wob) => {
      if (rr < 2) return;
      const n = Math.min(320, Math.max(16, Math.round(Math.PI * 2 * rr * 0.81 / (size * 1.1))));
      for (let q = 0; q < n; q++) {
        if (skip && (q + spin) % skip === 0) continue; // gaps break the ring into sound dashes
        const an = q / n * Math.PI * 2, rw = rr + (wob ? wob * Math.sin(an * 7 + T * 14 + i) : 0);
        sq(ctx, x + Math.cos(an) * rw, y + Math.sin(an) * rw * SQ, size, col, a * k);
      }
    };
    dots(r - 7 - 3 * i, 4 + i, RING[0], 0.16, 0, 0);
    dots(r - 12 - 5 * i, 2, RING[1], 0.35, 5, 2 + i);
    dots(r - 6 - 2 * i, 2, RING[1], 0.55, 4, 1.5);
    if (i === 2) dots(r + 3, 2, RING[2], 0.4, 3, 0);
    dots(r, s, i === 2 ? RING[3] : RING[2], 1, 7, 0);
  }
  function drawRec(ctx, rec) {
    const T = rec.time, fps = pack.index.fps, pl = rec.pl, x = rec.x, y = rec.y, hy = y - mouth(pl), ga = ctx.globalAlpha, st = state(rec);
    // new hits since the last frame, read from the record's own per-wave hit sets
    rec.waves.forEach((w, i) => { for (const e of w.hit) if (!st.seen[i].has(e)) { st.seen[i].add(e); st.pops.push({ e, i, t: T }); } });
    // the glass crack of the last wave, under everything else; it spreads, holds and fades out as the tail
    if (T >= CRACK_AT) {
      const c = pack.index.clips.crack, f = frameAt('crack', T - CRACK_AT), k = rec.R / (pack.index.crackR || rec.R), bh = 2 * (y - hy);
      // This hook draws above the sprites: leave the caster's body out so the floor cracks read as under it.
      ctx.save();
      ctx.beginPath(); ctx.rect(x - 4000, y - 4000, 8000, 8000); ctx.rect(x - 0.3 * bh, y - bh, 0.6 * bh, bh + 4); ctx.clip('evenodd');
      ctx.globalAlpha = ga * clamp((rec.end - T) / CRACK_FADE);
      clip(ctx, 'crack', Math.min(f, c.count - 1), x, y, k);
      ctx.restore();
    }
    ctx.globalAlpha = ga;
    // the burst at the caster's feet as each wave leaves, under the rings
    for (const w of rec.waves) if (T >= w.t0) clip(ctx, 'wave' + w.i, frameAt('wave' + w.i, T - w.t0), x, y);
    for (const w of rec.waves) {
      const tau = T - w.t0;
      if (tau < 0) continue;
      const full = w.R / SPEED, f = (tau - full) / FADE;
      if (f >= 1) continue;
      const r = f <= 0 ? Math.min(w.R, tau * SPEED) : w.R * (1 + 0.06 * f);
      ring(ctx, x, y, r, w.i, ga * (f <= 0 ? 1 : 1 - f), Math.floor(tau * 20) + w.i * 3, T);
      ctx.globalAlpha = ga;
    }
    // the deep breath at the mouth
    if (T < INHALE) clip(ctx, 'breath', Math.floor(T * fps), x, hy);
    // a pop on every foe each wave reaches, and stun sparks over the foes the last wave stuns
    for (const p of st.pops) {
      const e = p.e, eh = e.bodyH || 24;
      if (e.dead || !Number.isFinite(e.x)) continue;
      clip(ctx, 'pop' + p.i, frameAt('pop' + p.i, T - p.t), e.x, e.y);
      if (p.i === 2) clip(ctx, 'stun', frameAt('stun', T - p.t), e.x, e.y - eh - 2);
    }
    ctx.globalAlpha = ga;
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost || !options.boom780) return false;
      records.push(options.boom780);
      load();
      return true;
    },
    update(dt) {
      base.update(dt);
      records = records.filter(r => !r.done && !r.pl?.dead && !r.pl?.visualDisposed);
    },
    draw(ctx) {
      base.draw(ctx);
      if (!records.length || !pack || !on() || !visible() || reduced()) return;
      ctx.save();
      try {
        ctx.globalAlpha *= Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1));
        ctx.imageSmoothingEnabled = false;
        for (const rec of records) if (!rec.done) drawRec(ctx, rec);
      } finally { ctx.restore(); }
    },
    clear(owner) { records = owner ? records.filter(r => r.pl !== owner) : []; return base.clear(owner); },
    async warm() { await base.warm(); }
  });
})();
