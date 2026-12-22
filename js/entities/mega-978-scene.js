/* Mega 978 Taunt scene hook. Wraps G.MegaSignatureFX (loaded before it, after the other scene hooks) so that, only while
 * G.MEGA_FLAGS.mega978V1 is exactly true, a cast record from js/systems/mega-taunt-978.js is drawn for the 'mega-signature-978'
 * effect id. With the flag off (undefined = off) every call is delegated unchanged; every other effect id is delegated too.
 * Presentation only: positions are read from the record, its foes and the live caster, nothing is written to the world.
 * Art (own), drawn at run time: the three fish (the base Tatsugiri Idle sheet, recoloured orange, pink and yellow) hopping and
 * jeering over Mega Tatsugiri, an anger mark over every angry foe, the dashed pile mark on the floor, rush streaks behind the foes
 * being dragged in, then the fish bouncing on the pile like pinballs and flung away by the final blow. Baked clips from
 * tools/mega-978-bake.cjs (pixelfx core, offline): the pile crash, the bumper flash of each fish and the water and dragon blow,
 * scaled to R. The pack is lazy-loaded on the first cast (warm() never fetches it). The caster stays visible. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base) return;
  const SCENE_ID = 'mega-signature-978', INDEX = 'assets/mega-signatures/signature-978-v1-frames.json', PACK = 'assets/mega-signatures/signature-978-v1-frames.bin';
  const SQ = 0.62, ANGRY = 0.15, TAUNT = 0.55, CRASH = 1.1, PULL_END = 1.3, BOOM = 2.0, FLY = 0.15, HOP = 0.3, PILE_R = 46, FISH_K = 1.75, END = 2.9;
  const FISH = [['#c2410c', '#ff8a3d'], ['#be185d', '#ff6fae'], ['#b88a00', '#ffd23f']], HUE = [0, -34, 42];
  const VEIN = ['.#...#.', '##...##', '.......', '.......', '.......', '##...##', '.#...#.'];
  const STAR = ['..#..', '.###.', '#####', '.###.', '.#.#.'];
  const on = () => G.MEGA_FLAGS?.mega978V1 === true;
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  const clamp = v => Math.max(0, Math.min(1, v));
  const frac = v => v - Math.floor(v);
  let records = [], pack = null, loadPromise = null, fishSrc = null, fishTint = null;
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
  function clip(ctx, key, f, x, y, k = 1) {
    const c = pack?.index.clips[key];
    if (!c || f < 0 || f >= c.count) return;
    const bm = pack.bitmaps[c.first + f];
    if (!bm) return;
    if (k === 1) ctx.drawImage(bm, Math.round(x - c.ox), Math.round(y - c.oy));
    else ctx.drawImage(bm, Math.round(x - c.ox * k), Math.round(y - c.oy * k), Math.round(c.w * k), Math.round(c.h * k));
  }
  const sq = (ctx, x, y, s, col, a) => { if (a <= 0) return; ctx.globalAlpha = a; ctx.fillStyle = col; ctx.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s); };
  const height = e => e.bodyH || G.Sprites?.bodyHeight?.(e.dex, e.scale || 1) || 2 * (e.r || 10);
  const alive = e => !!e && !e.dead && Number.isFinite(e.x) && Number.isFinite(e.y);
  // The three fish: the base Tatsugiri Idle sheet, recoloured once by a hue turn of its coloured pixels (white and outline stay).
  function hueTurn(r, g, b, deg) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 510, d = (mx - mn) / 255;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (s < 0.25 || !deg) return [r, g, b];
    let h = mx === mn ? 0 : mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
    h = ((h * 60 + deg) % 360 + 360) % 360;
    const c = d, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = mn / 255, i = Math.floor(h / 60);
    const [a, bb, cc] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][i];
    return [Math.round((a + m) * 255), Math.round((bb + m) * 255), Math.round((cc + m) * 255)];
  }
  function fishSheets() {
    const s = G.Sprites?.sheet?.(978, 'Idle'), m = G.Sprites?.animMeta?.(978, 'Idle');
    if (!s?.ready || !m || typeof document === 'undefined') return null;
    if (fishSrc === s.img && fishTint) return { m, sheets: fishTint };
    fishSrc = s.img;
    fishTint = HUE.map(deg => {
      const c = document.createElement('canvas'); c.width = s.img.width; c.height = s.img.height;
      const g = c.getContext('2d'); g.drawImage(s.img, 0, 0);
      if (deg) {
        const id = g.getImageData(0, 0, c.width, c.height), d = id.data;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3]) [d[i], d[i + 1], d[i + 2]] = hueTurn(d[i], d[i + 1], d[i + 2], deg);
        g.putImageData(id, 0, 0);
      }
      return c;
    });
    return { m, sheets: fishTint };
  }
  // One fish, feet at (x, y), facing row `dir` of the sheet, Idle frame from the wall clock.
  function fish(ctx, fs, i, x, y, dir, a, T) {
    if (!fs || a <= 0) return;
    const m = fs.m, total = m.d.reduce((s, v) => s + v, 0);
    let tick = Math.floor(T * 60 * 1.6) % total, f = 0;
    for (; f < m.n - 1 && tick >= m.d[f]; f++) tick -= m.d[f];
    const k = FISH_K, row = Math.min(dir, m.r - 1);
    ctx.globalAlpha = a;
    ctx.drawImage(fs.sheets[i], f * m.w, row * m.h, m.w, m.h, Math.round(x - m.ax * k), Math.round(y - m.ay * k), Math.round(m.w * k), Math.round(m.h * k));
  }
  // Fish i over the caster while taunting: in a row over its head, hopping in turn and turning left and right.
  function tauntSpot(pl, i, T) {
    const ph = T * 3.2 + i / 3, top = pl.y - Math.min(56, height(pl)) - 2;
    return { x: pl.x + (i - 1) * 24, y: top - 13 * Math.abs(Math.sin(Math.PI * ph)), dir: Math.floor(ph) % 2 ? 2 : 6, ph };
  }
  // Fish i bouncing on the pile: it lands on top of the heap every 0.3 s, fish 1 and 2 0.1 and 0.2 s after fish 0.
  function bounceSpot(rec, i, T) {
    const top = rec.y - 18, tau = T - CRASH - 0.1 * i, u = tau < 0 ? 0 : frac(tau / HOP), sway = Math.sin(2 * Math.PI * (T - CRASH) / 0.9 + i * 2.1);
    return { x: rec.x + (i - 1) * 22 + 18 * sway, y: top - 62 * Math.sin(Math.PI * u), dir: sway > 0 ? 2 : 6, top };
  }
  const sprite = (ctx, rows, pal, x, y, u, a) => rows.forEach((row, r) => [...row].forEach((ch, c) => {
    if (pal[ch]) sq(ctx, x + (c - (row.length - 1) / 2) * u, y + (r - rows.length + 1) * u, u, pal[ch], a);
  }));
  // Where fish i is after the blow: flung up and out (2.00-2.45 s), then dropping back onto the caster's head (2.45-2.85 s).
  function homeSpot(rec, i, T) {
    const tau = T - BOOM, s = bounceSpot(rec, i, BOOM), up = { x: s.x + (i - 1) * 40, y: s.top - 95 };
    if (tau < 0.45) { const u = tau / 0.45; return { x: s.x + (up.x - s.x) * u, y: s.top + (up.y - s.top) * u - 30 * Math.sin(Math.PI * u), dir: i ? 2 : 6, spin: true }; }
    const h = tauntSpot(rec.pl, i, T), u = clamp((tau - 0.45) / 0.4);
    return { x: up.x + (h.x - up.x) * u, y: up.y + (h.y - up.y) * u - 40 * Math.sin(Math.PI * u), dir: 0, landed: u >= 1 };
  }
  function drawRec(ctx, rec) {
    // The same tiny tolerance as the gameplay clock, so each phase is drawn on the frame its hit lands.
    const T = rec.time + 1e-6, pl = rec.pl, ga = ctx.globalAlpha, fps = pack.index.fps, wall = performance.now() / 1000, fs = fishSheets();
    // the pile mark: a dashed violet floor ring of the crash radius, turning and firming up until the crash
    if (T >= ANGRY && T < CRASH) {
      const k = clamp((T - ANGRY) / (CRASH - ANGRY)), n = 36, spin = T * 1.6;
      for (let q = 0; q < n; q++) {
        if (q % 3 === 2) continue;
        const an = q / n * Math.PI * 2 + spin;
        sq(ctx, rec.x + Math.cos(an) * PILE_R, rec.y + Math.sin(an) * PILE_R * SQ, 3, q % 3 ? '#a99cff' : '#6b58ff', ga * (0.45 + 0.5 * k));
      }
    }
    // rush streaks behind each foe being dragged to the pile
    if (T >= TAUNT && T < PULL_END) {
      for (const e of rec.angry) {
        if (!alive(e)) continue;
        const dx = rec.x - e.x, dy = rec.y - e.y, d = Math.hypot(dx, dy);
        if (d <= 8) continue;
        const ux = dx / d, uy = dy / d, by = e.y - Math.min(20, height(e) * 0.4);
        for (let j = -1; j <= 1; j++) {
          const ox = -uy * 6 * j, oy = ux * 6 * j, len = 16 + 6 * ((j + 2) % 2);
          for (let s = 0; s < len; s += 2) sq(ctx, e.x + ox - ux * (10 + s), by + oy - uy * (10 + s), 2, '#ffffff', ga * 0.75 * (1 - s / len));
        }
        // dust kicked up at the feet
        for (let q = 0; q < 3; q++) { const f = frac(wall * 3 + q / 3 + e.x * 0.01); sq(ctx, e.x - ux * (6 + 14 * f) + (q - 1) * 4, e.y - 2 - 6 * f, 3, '#d8c8a0', ga * 0.7 * (1 - f)); }
      }
    }
    if (T >= CRASH) { ctx.globalAlpha = ga; clip(ctx, 'crash', Math.floor((T - CRASH) * fps), rec.x, rec.y); }
    if (T >= BOOM) { ctx.globalAlpha = ga; clip(ctx, 'blow', Math.floor((T - BOOM) * fps), rec.x, rec.y, rec.R / (pack.index.blowR || rec.R)); }
    // the pile: dizzy stars circling over the heap until the blow
    if (T >= CRASH && T < BOOM) {
      for (let q = 0; q < 4; q++) {
        const an = wall * 5 + q / 4 * Math.PI * 2;
        sprite(ctx, STAR, { '#': q % 2 ? '#ffd23f' : '#fff2a8' }, rec.x + Math.cos(an) * 24, rec.y - 30 + Math.sin(an) * 7, 2, ga);
      }
    }
    // the tail: the water left on the floor shimmers and dries up until the effect ends
    if (T >= BOOM + 0.45 && T < END) {
      const k = 1 - clamp((T - BOOM - 0.45) / (END - BOOM - 0.45)), r = rec.R * 0.75;
      for (let q = 0; q < 40; q++) {
        const an = q / 40 * Math.PI * 2, rr = r * (0.35 + 0.65 * frac(q * 0.618));
        sq(ctx, rec.x + Math.cos(an) * rr, rec.y + Math.sin(an) * rr * SQ, 2, (q + Math.floor(wall * 10)) % 3 ? '#86ccf5' : '#d4f2ff', ga * 0.7 * k);
      }
    }
    // anger marks over every angry foe, pulsing
    if (T > ANGRY && T < CRASH) {
      const big = Math.floor(wall * 8) % 2 ? 3 : 2;
      for (const e of rec.angry) {
        if (!alive(e)) continue;
        const cx = e.x + 8, cy = e.y - height(e) - 6;
        VEIN.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === '#') sq(ctx, cx + (c - 3) * big, cy + (r - 3) * big, big, '#e0283c', ga); }));
        sq(ctx, cx - 3 * big, cy - 3 * big, 2, '#ff8f9c', ga);
        const f = frac(wall * 2 + e.x * 0.013), g = frac(f + 0.5);
        sq(ctx, cx - 10, cy - 6 - 10 * f, 3, '#ffffff', ga * 0.6 * (1 - f)); sq(ctx, cx + 10, cy - 4 - 10 * g, 3, '#ffffff', ga * 0.6 * (1 - g));
      }
    }
    // the fish
    for (let i = 0; i < 3; i++) {
      if (T < CRASH - FLY) {
        const s = tauntSpot(pl, i, wall);
        fish(ctx, fs, i, s.x, s.y, s.dir, ga, wall + i * 0.2);
      } else if (T < CRASH) {
        // the fish leap from the caster onto the pile
        const u = clamp((T - (CRASH - FLY)) / FLY), a = tauntSpot(pl, i, wall), b = bounceSpot(rec, i, CRASH);
        fish(ctx, fs, i, a.x + (b.x - a.x) * u, a.y + (b.top - a.y) * u - 40 * Math.sin(Math.PI * u), b.dir, ga, wall);
      } else if (T < BOOM) {
        const s = bounceSpot(rec, i, T);
        // a short trail of the fish's colour along its arc
        for (let q = 1; q <= 6; q++) { const p = bounceSpot(rec, i, T - q * 0.02); if (T - q * 0.02 >= CRASH) sq(ctx, p.x, p.y - 14, 5 - Math.floor(q / 2), FISH[i][1], ga * (0.8 - q * 0.12)); }
        fish(ctx, fs, i, s.x, s.y, s.dir, ga, wall);
        for (let j = 0; j < 3; j++) {
          const at = CRASH + 0.1 * i + HOP * j;
          if (T >= at && at < BOOM) { const p = bounceSpot(rec, i, at); ctx.globalAlpha = ga; clip(ctx, 'bump' + i, Math.floor((T - at) * fps), p.x, p.top, 1.6); }
        }
      } else {
        // flung up by the blow, then back home on the caster's head, with a sparkle as each lands
        const s = homeSpot(rec, i, T);
        fish(ctx, fs, i, s.x, s.y, s.spin ? Math.floor(T * 24 + i) % 8 : s.dir, ga * (T > END - 0.08 ? clamp((END - T) / 0.08) : 1), wall);
        if (s.landed) { const f = clamp((T - BOOM - 0.85) / 0.05); sprite(ctx, STAR, { '#': '#ffffff' }, s.x, s.y - 26 - 6 * f, 2, ga * (1 - f)); }
      }
    }
    ctx.globalAlpha = ga;
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) {
      if (!on() || move?.megaEffect !== SCENE_ID) return base.cast(player, move, options);
      if (options.ghost || !options.taunt978) return false;
      records.push(options.taunt978);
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
