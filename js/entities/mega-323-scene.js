/* Mega 323 scene hook. js/entities/mega-signature-fx.js, js/systems/combat.js and the C6/C9 rows stay byte-identical; this file wraps G.MegaSignatureFX (loaded before it) so that
 * the eruption effect (js/entities/mega-323-fx.js) is cast, updated, drawn and cleared next to the baked sheets. Every other effect id is delegated with the arguments it got.
 * Gated by G.MEGA_FLAGS.mega323V1 === true (OFF by default). The effect is anchored to the world points captured at cast time (caster and targets) and never
 * re-reads them, so the crater and rings stay on the ground where they were cast; the native damaging cast always runs.
 * Presentation only: the targets (nearest living enemies in reach) and the printed damage of one hit are read here, nothing is changed in the world.
 * The effect geometry is screen pixels measured at camera scale 3.2; world units are mapped to it at K = 3.2 inside a large virtual canvas so its edge clamps never act. */
(() => {
  const base = G.MegaSignatureFX;
  if (!base || !G.Mega323FX) return;
  const SCENE_ID = 'mega-signature-323', SCENE_ASSET = 'assets/mega-signatures/signature-323.json', K = 3.2, W = 4096, H = 2560, REACH = 520, MAX_TARGETS = 5;
  const on = () => G.MEGA_FLAGS?.mega323V1 === true; // OFF by default: every call is delegated unchanged
  const reduced = () => !!(G.Settings?.get('calm') || G.Settings?.get('reduceMotion'));
  const visible = () => !G.Settings?.get('hideAttacks') && (G.Settings?.attackAlpha(true) ?? 1) > 0;
  const idle = callback => typeof requestIdleCallback === 'function' ? requestIdleCallback(callback, { timeout: 750 }) : setTimeout(callback, 16);
  let active = [], cues = [], pending = [], waiting = false, epoch = 0, stylePromise = null, clock = 0;
  // Contact cue: a procedural crater ring drawn at the gameplay contact ticks (0.30 / 0.45 s) without waiting for the sprite asset, so a cold
  // asset never leaves a hit without a picture. World units match the gameplay crater (G.MegaEruption323: RX 48, RY 27.5 art px x 6.4 x 0.765 / 3.2,
  // centre 38 x 3.6 x 0.12 / 3.2 above the target). Hidden as soon as the full scene for the same cast is on screen.
  const MAX_PENDING = 4, MAX_CUES = 16, CUE_RX = 48 * 6.4 * 0.765 / K, CUE_RY = 27.5 * 6.4 * 0.765 / K, CUE_DY = -38 * 3.6 * 0.12 / K, CUE_IN = 0.30, CUE_END = 1.2;
  function loadStyle() {
    if (stylePromise) return stylePromise;
    stylePromise = new Promise(resolve => idle(async () => {
      try {
        const res = await fetch(SCENE_ASSET);
        if (!res.ok) throw new Error('scene asset');
        if (!G.Mega323FX.setSprites(await res.json())) throw new Error('scene sprites');
        resolve(G.Mega323FX.createEruptionStyle({ enabled: true }));
      } catch { stylePromise = null; resolve(null); }
    }));
    return stylePromise;
  }
  function targetsFor(player) {
    const near = G.EnemyMgr?.queryCircle?.(player.x, player.y, REACH) || [];
    return near.filter(e => e && !e.dead && Number.isFinite(e.x) && Number.isFinite(e.y))
      .sort((a, b) => Math.hypot(player.x - a.x, player.y - a.y) - Math.hypot(player.x - b.x, player.y - b.y)).slice(0, MAX_TARGETS).map(e => ({ x: e.x, y: e.y }));
  }
  function castScene(player, move, options) {
    if (options.ghost || !visible() || reduced() || ![player?.x, player?.y].every(Number.isFinite)) return false;
    const given = Array.isArray(options.targets) ? options.targets.filter(t => t && Number.isFinite(t.x) && Number.isFinite(t.y)).slice(0, MAX_TARGETS).map(t => ({ x: t.x, y: t.y })) : null;
    const targets = given || targetsFor(player);
    if (!targets.length) return false;
    const hit = Number.isFinite(options.damage) ? options.damage : (Number(move.dmg) || 0) * (Number(player.atk) || 1);
    const damage = Math.min(99999, Math.round(hit));
    const numbers = damage > 0 ? targets.map((_, i) => ({ cluster: i % 6, value: String(damage), t: 0.30 + i * 0.07 })) : [];
    const token = epoch, castAt = clock, origin = Object.freeze({ x: player.x, y: player.y }), anchored = Object.freeze(targets.map(t => Object.freeze({ x: t.x, y: t.y })));
    const cue = { targets: anchored, time: 0, covered: false };
    cues.push(cue);
    if (cues.length > MAX_CUES) cues.splice(0, cues.length - MAX_CUES);
    // One shared continuation drains a bounded pending list, so a hung asset load never retains per-cast closures; expiry and clear() drop entries.
    pending.push({ token, castAt, origin, targets: anchored, numbers, cue });
    if (pending.length > MAX_PENDING) pending.splice(0, pending.length - MAX_PENDING);
    if (!waiting) {
      waiting = true;
      loadStyle().then(style => { waiting = false; const list = pending; pending = []; for (const entry of list) admit(style, entry); });
    }
    return true;
  }
  function admit(style, entry) {
    if (!style || entry.token !== epoch || !on() || !visible() || reduced() || active.some(effect => effect.scene)) return;
    const cap = [4, 8, 12][G.Settings?.fx ?? 1] ?? 8;
    // Start at the time already elapsed since the cast (the first cast waits for the sprite asset) so the crater lands with the gameplay ticks.
    const time = clock - entry.castAt;
    if (active.length >= cap || !(time < G.Mega323FX.duration)) return;
    active.push({ scene: true, style, origin: entry.origin, targets: entry.targets, numbers: entry.numbers, time });
    entry.cue.covered = true;
  }
  function drawCue(ctx, cue) {
    const t = cue.time;
    if (cue.covered || t < CUE_IN - 0.02 || t >= CUE_END || typeof ctx.ellipse !== 'function') return;
    const pop = Math.min(1, (t - CUE_IN + 0.02) / 0.08), fade = Math.min(1, (CUE_END - t) / 0.4), second = t >= 0.45 ? Math.max(0, 1 - (t - 0.45) / 0.25) : 0;
    const alpha = Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1)) * Math.max(0, pop) * Math.max(0, fade);
    if (alpha <= 0) return;
    ctx.save();
    try {
      for (const p of cue.targets) {
        const x = p.x, y = p.y + CUE_DY, s = 0.85 + 0.15 * pop;
        ctx.globalAlpha = 0.55 * alpha; ctx.fillStyle = '#45341a';
        ctx.beginPath(); ctx.ellipse(x, y, CUE_RX * s, CUE_RY * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = alpha; ctx.strokeStyle = '#dc8515'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(x, y, CUE_RX * s, CUE_RY * s, 0, 0, Math.PI * 2); ctx.stroke();
        if (second > 0) { ctx.globalAlpha = alpha * second; ctx.strokeStyle = '#ffcb7f'; ctx.lineWidth = 5;
          ctx.beginPath(); ctx.ellipse(x, y, CUE_RX * (1.1 - 0.1 * second), CUE_RY * (1.1 - 0.1 * second), 0, 0, Math.PI * 2); ctx.stroke(); }
      }
    } finally { ctx.restore(); }
  }
  function drawScene(ctx, effect) {
    if (reduced()) return;
    const ox = effect.origin.x, oy = effect.origin.y;
    const rel = p => ({ x: W / 2 + (p.x - ox) * K, y: H / 2 + (p.y - oy) * K });
    const event = { origin: rel(effect.origin), targets: effect.targets.map(rel), damageNumbers: effect.numbers };
    ctx.save();
    try {
      ctx.translate(ox - W / 2 / K, oy - H / 2 / K);
      ctx.scale(1 / K, 1 / K);
      effect.style.draw(ctx, event, effect.time, { width: W, height: H, alpha: Math.min(1, Math.max(0, G.Settings?.attackAlpha(true) ?? 1)) });
    } finally { ctx.restore(); }
  }
  G.MegaSignatureFX = Object.freeze({
    ...base,
    cast(player, move, options = {}) { return on() && move?.megaEffect === SCENE_ID ? castScene(player, move, options) : base.cast(player, move, options); },
    update(dt) {
      base.update(dt);
      if (!Number.isFinite(dt) || dt < 0) return;
      clock += dt;
      for (const effect of active) effect.time += dt; // origin and targets stay as anchored at cast time
      for (const cue of cues) cue.time += dt;
      cues = cues.filter(cue => !cue.covered && cue.time < CUE_END);
      pending = pending.filter(entry => entry.token === epoch && clock - entry.castAt < G.Mega323FX.duration);
      active = active.filter(effect => effect.time < G.Mega323FX.duration);
    },
    draw(ctx) { base.draw(ctx); if (on() && visible() && !reduced()) { for (const cue of cues) drawCue(ctx, cue); for (const effect of active) drawScene(ctx, effect); } },
    clear(owner) { epoch++; active = []; cues = []; pending = []; return base.clear(owner); },
    get retained() { return { pending: pending.length, cues: cues.length, active: active.length, waiting }; },
    async warm() { await base.warm(); if (on() && visible() && G.Mega323FX) await loadStyle(); }
  });
})();
