/* Activation effects of the KO-driven temporary Mega (js/systems/ko-mega.js). Presentation only: nothing here touches the
 * simulation, the evolution queue, stats, the save or the network.
 *  - First activation of a run: the look of the evolution scene (baked 'evo' sheet, dark-blue and pale washes, shock ring)
 *    as a short NON-pausing overlay around the player. It never calls Player.evolveStarter and never pushes evolutionQueue.
 *  - Later activations: one rainbow flash, drawn over the HUD (additive, hue cycled, peak alpha from G.KO_MEGA.fx).
 * Calm / reduced motion: no flash; the first overlay keeps only its faint wash. Every activation (first included) also shows the kmega.start banner. */
G.KoMegaFx = (() => {
  let overlay = null, flash = null;
  const quiet = () => !!G.Settings?.get?.('calm') || !!G.Settings?.get?.('reduceMotion');
  const cfg = () => G.KO_MEGA.fx;

  function start(pl, first, form) {
    const name = G.DEX_BY[form.dex]?.name || '';
    // The banner is shown on every activation; the first one also gets the evolution-look overlay, later ones the rainbow flash.
    G.Spawner?.say(G.L('kmega.start', name), 2.4);
    if (first) {
      overlay = { t: 0 }; flash = null;
      G.FXSheets?.preload('evo');
    } else {
      overlay = null;
      flash = quiet() ? null : { t: 0 };
    }
  }
  const reset = () => { overlay = null; flash = null; };

  /* World-space look around the partner, drawn after the scene like Player.drawEvolution; dt is simulation time. */
  function draw(ctx, w, h, pl, dt) {
    if (!overlay) return;
    overlay.t += dt;
    const dur = cfg().firstS;
    if (overlay.t >= dur || !pl || pl.visualDisposed) { overlay = null; return; }
    const c = G.EVOLUTION, p = overlay.t / dur, energy = Math.sin(p * Math.PI), calm = quiet();
    const swap = Math.abs(p - 0.5) < 0.12 ? 1 - Math.abs(p - 0.5) / 0.12 : 0;
    ctx.save();
    ctx.fillStyle = 'rgba(12,20,60,' + (calm ? 0.1 : energy * 0.32) + ')'; ctx.fillRect(0, 0, w, h);
    if (!calm) { ctx.fillStyle = 'rgba(255,249,208,' + swap * c.impactWash * 0.45 + ')'; ctx.fillRect(0, 0, w, h); }
    if (!calm) {
      ctx.scale(G.Camera.scale, G.Camera.scale); G.Camera.apply(ctx);
      const y = pl.y, cy = y - pl.bodyH / 2;
      if (G.FXSheets?.get('evo')) {
        // The whole baked pass is played inside the shorter overlay.
        const f = Math.min(G.FXSheets.frames('evo') - 1, Math.floor(p * G.FXSheets.frames('evo')));
        G.FXSheets.draw(ctx, 'evo', f, pl.x, y);
      } else {
        const r = c.auraRadius, glow = ctx.createRadialGradient(pl.x, cy, 0, pl.x, cy, r);
        glow.addColorStop(0, 'rgba(255,255,255,' + 0.8 * energy + ')'); glow.addColorStop(0.3, 'rgba(255,250,190,' + 0.6 * energy + ')');
        glow.addColorStop(1, 'rgba(140,225,255,0)');
        ctx.fillStyle = glow; ctx.fillRect(pl.x - r, cy - r, r * 2, r * 2);
      }
      const ring = G.U.clamp((p - 0.4) / 0.4, 0, 1);
      if (ring > 0 && ring < 1) {
        ctx.strokeStyle = 'rgba(255,255,255,' + (1 - ring) + ')'; ctx.lineWidth = 6 * (1 - ring) + 1;
        ctx.beginPath(); ctx.ellipse(pl.x, pl.y, 18 + ring * c.auraRadius * 2, 8 + ring * c.auraRadius, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
    // No label here: the kmega.start banner (every activation) is the label, so the text is not doubled.
  }

  /* HUD-space rainbow flash, over the HUD. At most one at a time; no label, no sheet. */
  function drawFlash(ctx, w, h, dt) {
    if (!flash) return;
    flash.t += dt;
    const dur = cfg().flashS;
    if (flash.t >= dur || quiet()) { flash = null; return; }
    const p = flash.t / dur, a = cfg().flashAlpha * Math.sin(p * Math.PI);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(0, 0, w, h), shift = p * 360;
    for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, 'hsla(' + Math.round((shift + i * 60) % 360) + ',100%,60%,' + a.toFixed(3) + ')');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  return { start, draw, drawFlash, reset, get overlayActive() { return !!overlay; }, get flashActive() { return !!flash; } };
})();
