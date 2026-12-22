/* In-place Mega Evolution presentation on the field ("A-r4"): a pixel DNA helix, an explosion burst, a rainbow ring and a top banner.
   Presentation only: no scene, no pause, no state of its own. The native activation owns every state change (activation,
   health, stats, once/checkpoint authority, rewards); this module only draws around the hero and never touches battle timing.
   Gated by G.PROTO.megaFieldEvolve (default OFF). With the flag off nothing here is called: Player.draw checks the flag once
   and runs its original draw statement unchanged. The effect itself is the generated js/ui/mega-field-pixelfx.js (pixelfx, MIT;
   see THIRD_PARTY/pixelfx). Reduced motion (calm / reduceMotion / OS setting) shows the banner only: no snapshot, no dim, no flash,
   no effect layers, and the new form is drawn normally by the caller. */
G.MegaField = (() => {
  const px = () => G.MegaPixelfx;
  const enabled = () => G.PROTO?.megaFieldEvolve === true;
  // Effect frame in art pixels (one art pixel = G.Sprites.PX world pixels); the hero's feet sit at FEET inside it.
  const FW = 360, FH = 300, FEET = [180, 205], U = 0.75;
  const BANNER = { in: [2.55, 2.85], out: [4.05, 4.4] }, T_SWAP = 2.1, T_END = 4.6;
  const running = new WeakMap(), snaps = new WeakMap(), pending = new WeakSet();
  let clock = null, banner = null, bannerTimer = 0;
  const now = () => clock ? clock() : (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
  const calm = () => !!G.Settings?.get?.('calm') || !!G.Settings?.get?.('reduceMotion') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  /* ---- hero snapshot: the old hero (normal and white silhouette), because the native swap disposes its animator at commit ---- */
  const SW = 256, SS = 2, SFEET = [128, 200];
  function snapshot(player) {
    if (typeof document === 'undefined' || !player?.anim?.draw) return;
    try {
      const mk = () => { const c = document.createElement('canvas'); c.width = c.height = SW * SS; return c; };
      const normal = mk(), c = normal.getContext('2d');
      c.scale(SS, SS); player.anim.draw(c, SFEET[0], SFEET[1], {});
      const white = mk(), w = white.getContext('2d');
      w.drawImage(normal, 0, 0); w.globalCompositeOperation = 'source-atop'; w.fillStyle = '#ffffff'; w.fillRect(0, 0, SW * SS, SW * SS);
      snaps.set(player, { normal, white });
    } catch (e) { snaps.delete(player); }
  }
  function release(player) {
    const s = snaps.get(player);
    if (!s) return;
    for (const c of [s.normal, s.white]) { c.width = 0; c.height = 0; }
    snaps.delete(player);
  }

  /* ---- one run per Mega swap ---- */
  function makeRun() {
    if (calm()) return { t0: now(), still: true };
    const P = px(), fx = P.createFx(P.effect, { x: FEET[0], y: FEET[1], u: U, light: 1 });
    const mk = () => { const c = document.createElement('canvas'); c.width = FW; c.height = FH; return { c, x: c.getContext('2d'), img: new ImageData(FW, FH) }; };
    return { t0: now(), steps: 0, fx, frame: P.createFrame(FW, FH), back: mk(), front: mk(), drawnAt: -1, still: false };
  }
  function start(player) {
    pending.delete(player);
    if (running.has(player)) return false; // one play per swap
    if (!player || typeof document === 'undefined' || !px()) { release(player); return false; }
    let run; try { run = makeRun(); } catch (e) { release(player); return false; }
    running.set(player, run); return true;
  }
  function stop(player) {
    pending.delete(player);
    if (!running.delete(player)) return;
    release(player); removeBanner();
  }
  const elapsed = r => now() - r.t0;
  /* Advance the deterministic effect to the clock (60 Hz steps; a long hitch catches up at most 12 steps) and cache both layers. */
  function advance(r) {
    const t = elapsed(r), P = px();
    let want = Math.floor(t * 60);
    if (want - r.steps > 12) r.steps = want - 12;
    while (r.steps < want) { r.fx.update(1 / 60); r.steps++; }
    if (r.drawnAt !== r.steps) {
      r.drawnAt = r.steps;
      P.clearFrame(r.frame); r.fx.draw(r.frame, 'back'); P.composite(r.frame, r.back.img.data, null); r.back.x.putImageData(r.back.img, 0, 0);
      P.clearFrame(r.frame); r.fx.draw(r.frame, 'front'); P.composite(r.frame, r.front.img.data, null); r.front.x.putImageData(r.front.img, 0, 0);
    }
    return Math.min(t, P.D);
  }

  /* ---- drawing ---- */
  function placeLayer(ctx, player, canvas) {
    const k = G.Sprites?.PX || 2;
    ctx.save(); ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, Math.round(player.x - FEET[0] * k), Math.round(player.y - FEET[1] * k), FW * k, FH * k);
    ctx.restore();
  }
  /* Screen-space fill over the whole canvas, behind (dim) or over (flash) the hero. */
  function screenFill(ctx, player, fn) {
    const m = ctx.getTransform?.(), cv = ctx.canvas;
    if (!m || !cv) return;
    const sx = m.a * player.x + m.c * player.y + m.e, sy = m.b * player.x + m.d * player.y + m.f;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); fn(ctx, cv.width, cv.height, sx, sy); ctx.restore();
  }
  function drawSnapshot(ctx, player, alpha, tn) {
    const s = snaps.get(player);
    ctx.save(); ctx.imageSmoothingEnabled = false; ctx.globalAlpha *= alpha;
    const x = Math.round(player.x - SFEET[0]), y = Math.round(player.y - SFEET[1]);
    ctx.drawImage(s.normal, x, y, SW, SW);
    if (tn > 0) { ctx.globalAlpha *= tn; ctx.drawImage(s.white, x, y, SW, SW); }
    ctx.restore();
  }
  /* True while this module owns the hero's draw: from the start of the native activation until the run ends. */
  const active = player => running.has(player) || pending.has(player);
  /* The hero's whole draw while active. `normal()` is the caller's own original draw of the hero, so the hero looks exactly
     as it always does whenever the effect does not replace it. */
  function drawHero(ctx, player, alpha, normal) {
    const r = running.get(player);
    if (!r) { if (snaps.has(player)) drawSnapshot(ctx, player, alpha, 0); else normal(); return; } // activation pending
    const t = elapsed(r);
    if (t >= T_END + 0.02) { stop(player); normal(); return; }
    bannerStep(player, r, t);
    if (r.still) { normal(); return; } // reduced motion: the banner only
    const tt = advance(r), st = px().stage(tt), tn = Math.round(st.tint * 6) / 6;
    if (st.dim > 0) screenFill(ctx, player, (c, w, h, sx, sy) => {
      c.fillStyle = 'rgba(14,8,30,' + (0.62 * st.dim) + ')'; c.fillRect(0, 0, w, h);
      const g = c.createRadialGradient(sx, sy, h * 0.2, sx, sy, h * 0.95);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + (0.55 * st.dim) + ')'); c.fillStyle = g; c.fillRect(0, 0, w, h);
    });
    placeLayer(ctx, player, r.back.c);
    if (tt < T_SWAP && snaps.has(player)) drawSnapshot(ctx, player, alpha, tn);
    else {
      if (snaps.has(player)) release(player); // the old hero is no longer drawn after the swap
      normal();
      if (tn > 0 && player.anim?.draw) player.anim.draw(ctx, player.x, player.y, { flash: true, alpha: alpha * tn });
    }
    if (st.flash > 0) screenFill(ctx, player, (c, w, h) => {
      c.fillStyle = 'rgba(255,255,255,' + st.flash + ')'; c.fillRect(0, 0, w, h);
      if (tt > 2.12) { c.fillStyle = 'rgba(190,170,255,' + (0.18 * st.flash) + ')'; c.fillRect(0, 0, w, h); }
    });
    placeLayer(ctx, player, r.front.c);
  }

  /* ---- top banner: kit panel, repo portrait, Pixelify text from dictionary keys; slides in and leaves by itself (~1.5 s) ---- */
  function removeBanner() { clearTimeout(bannerTimer); banner?.remove(); banner = null; }
  function bannerStep(player, r, t) {
    if (t < BANNER.in[0]) return;
    if (t >= BANNER.out[1]) { removeBanner(); return; }
    if (!banner) {
      if (typeof document === 'undefined') return;
      const m = G.PLAYER_MEGAS?.find(f => f.dex === player.dex) || {}, base = G.DEX_BY?.[player.dex]?.name || '';
      banner = document.createElement('div'); banner.id = 'mega-field-banner'; banner.setAttribute('role', 'status');
      Object.assign(banner.style, { position: 'fixed', top: 'max(8px, 3.5vh)', left: '50%', zIndex: '30', pointerEvents: 'none',
        display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 18px 8px 8px', maxWidth: 'calc(100vw - 24px)',
        background: 'linear-gradient(var(--box1, #2c519f), var(--box2, #1a3170))', border: '3px solid var(--edge, #f4f8ff)', borderRadius: '12px',
        boxShadow: '0 0 0 3px var(--edge-out, #0b1838), inset 0 0 0 2px var(--edge-in, #5b83d6)', font: '16px/1.2 var(--font, system-ui)',
        color: 'var(--ink, #fff)', textShadow: '2px 2px 0 var(--shadow, #0a1430)', willChange: 'transform' });
      const img = document.createElement('img'); img.alt = '';
      img.onerror = () => { img.onerror = null; img.src = 'assets/pokemon/' + player.dex + '/portrait.png'; }; // the base portrait if a form portrait is missing
      img.src = 'assets/pokemon/' + (m.key || (player.dex + '/f/0001')) + '/portrait.png';
      Object.assign(img.style, { width: '56px', height: '56px', imageRendering: 'pixelated', border: '3px solid var(--gold, #ffd23f)', borderRadius: '8px', background: '#1a3170' });
      const col = document.createElement('div'), k = document.createElement('div'), n = document.createElement('div');
      k.textContent = String(G.L('mega.evolve.banner.kicker')).toUpperCase(); Object.assign(k.style, { fontSize: '12px', color: 'var(--muted, #b9cbf0)', letterSpacing: '.04em' });
      n.textContent = G.L('mega.' + (m.kind || 'mega'), base); Object.assign(n.style, { fontSize: '26px', fontWeight: '700' });
      col.append(k, n); banner.append(img, col); document.body.appendChild(banner);
      bannerTimer = setTimeout(removeBanner, 7000);
    }
    const bi = 1 - Math.pow(1 - clamp((t - BANNER.in[0]) / (BANNER.in[1] - BANNER.in[0])), 3), slide = r.still ? 0 : (1 - bi) + smooth(BANNER.out[0], BANNER.out[1], t);
    banner.style.transform = 'translate(-50%, ' + (-slide * 150) + '%)';
  }

  /* Same contract as G.MegaSequence.activate: { finished } resolves like the scene's commit. The native commit runs at once;
     the old hero stays on screen from the snapshot, then the effect plays once for this swap. Reduced motion takes no snapshot. */
  function activate(commitOnce, player) {
    return (async () => {
      pending.add(player);
      if (!calm()) snapshot(player);
      let answer;
      try { answer = await commitOnce(); } catch (error) { pending.delete(player); release(player); throw error; }
      const result = typeof answer === 'boolean' ? { ok: answer, nativeResult: answer } : answer;
      if (result?.ok !== true) { pending.delete(player); release(player); }
      return result;
    })();
  }
  return { setClock: fn => { clock = fn; }, enabled, active, activate, start, stop, drawHero,
    isRunning: p => running.has(p), hasSnapshot: p => snaps.has(p), FEET, FW, FH, U, BANNER };
})();
