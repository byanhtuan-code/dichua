/* Solo rift encounter card. Combat ownership stays in Rift/Game. */
G.RiftIntro = (() => {
  let proceed = null, blockedUntil = 0, heldConfirm = null;
  const $ = id => document.getElementById(id);
  let presentation = null;

  function clearPresentation() {
    if (!presentation) return;
    const old = presentation; presentation = null;
    for (const animation of old.animations) {
      try { animation.cancel(); } catch (e) {
        // A broken animation API must not prevent removal of presentation nodes.
        try { animation.effect = null; } catch (ignored) { /* Best-effort target release. */ }
      }
    }
    for (const node of old.nodes) { node.onload = node.onerror = null; node.remove(); }
  }

  function present(mon) {
    clearPresentation();
    const state = presentation = { animations: [], nodes: [] };
    const art = $('rift-intro-art');
    const quiet = typeof art.animate !== 'function' || ['skipCinematics', 'potato', 'reduceMotion', 'calm'].some(key => G.Settings.get(key)) || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animate = (node, frames, options) => {
      if (quiet) return true;
      try {
        const animation = node.animate(frames, options);
        if (!animation || typeof animation.cancel !== 'function') throw new Error('Invalid animation handle');
        state.animations.push(animation);
        return true;
      } catch (e) {
        clearPresentation();
        return false;
      }
    };
    // Image declarations are supplied separately with their per-species provenance.
    // Never borrow another boss's image or fetch remote content from the encounter.
    const entry = G.RIFT_INTRO_IMAGES && G.RIFT_INTRO_IMAGES[mon.dex];
    art.dataset.imageCoverage = 'missing';
    if (entry && entry.dex === mon.dex && entry.releaseApproved === true && entry.source &&
        /^assets\/rift-intro\/[a-zA-Z0-9_-]+\.(webp|png|jpg)$/.test(entry.src)) {
      const image = document.createElement('img');
      image.alt = ''; image.setAttribute('aria-hidden', 'true');
      image.style.cssText = 'position:absolute;inset:8% 0;width:100%;height:84%;object-fit:cover;z-index:-1;pointer-events:none';
      image.onload = () => {
        if (presentation !== state) return;
        art.dataset.imageCoverage = 'ready';
        animate(image, [{ clipPath: 'inset(0 50%)' }, { clipPath: 'inset(0 0)' }], { duration: 600, delay: quiet ? 0 : 220, fill: 'both', easing: 'ease-out' });
      };
      image.onerror = () => { if (presentation === state) { art.dataset.imageCoverage = 'failed'; image.remove(); } };
      state.nodes.push(image); art.prepend(image); image.src = entry.src;
    }
    if (quiet) return;
    const source = $('game');
    if (!source || !source.width || !source.height) return;
    if (shatter(source, state)) {
      const cv = art.querySelector('canvas');
      if (cv) animate(cv, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'translateY(0)' }], { delay: 650, duration: 350, fill: 'both' });
      return;
    }
    // Fallback while the shatter sheet loads: the paused game frame itself separates; no screenshot API or external asset.
    for (const side of [-1, 1]) {
      const piece = document.createElement('canvas');
      const ratio = Math.min(1, 1600 / source.width);
      piece.width = Math.max(1, Math.round(source.width * ratio));
      piece.height = Math.max(1, Math.round(source.height * ratio));
      const ctx = piece.getContext('2d');
      if (!ctx) continue;
      ctx.drawImage(source, 0, 0, piece.width, piece.height);
      piece.setAttribute('aria-hidden', 'true');
      piece.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:90;pointer-events:none';
      piece.style.clipPath = side < 0 ? 'polygon(0 0,53% 0,47% 35%,54% 60%,46% 100%,0 100%)' : 'polygon(53% 0,100% 0,100% 100%,46% 100%,54% 60%,47% 35%)';
      state.nodes.push(piece); $('scr-rift-intro').append(piece);
      if (!animate(piece, [{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${side * 65}vw)`, opacity: 0 }], { duration: 720, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'both' })) return;
    }
    const cv = art.querySelector('canvas');
    if (cv) animate(cv, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'translateY(0)' }], { delay: 320, duration: 350, fill: 'both' });
  }

  // VFX stage 2 (Rift A): the paused game frame cracks and falls away in shards over the encounter card. The baked
  // sheet 'rift' (pixelfx shatter) gives per frame a mask of where the old frame still shows, plus crack colour and light.
  function shatter(source, state) {
    const c = G.FXSheets && G.FXSheets.get('rift');
    if (!c) return false;
    const d = c.d, ratio = Math.min(1, 1600 / source.width);
    const w = Math.max(1, Math.round(source.width * ratio)), h = Math.max(1, Math.round(source.height * ratio));
    const make = () => { const n = document.createElement('canvas'); n.width = w; n.height = h; return n; };
    const still = make(), cover = make(), view = make();
    const sx = still.getContext('2d'), cx = cover.getContext('2d'), vx = view.getContext('2d');
    if (!sx || !cx || !vx) return false;
    sx.drawImage(source, 0, 0, w, h);
    view.setAttribute('aria-hidden', 'true');
    view.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:90;pointer-events:none;image-rendering:pixelated';
    state.nodes.push(view); $('scr-rift-intro').append(view);
    const start = performance.now();
    const tick = now => {
      if (presentation !== state || !view.isConnected) return;
      const i = Math.floor((now - start) / 1000 * d.fps);
      if (i >= d.n) { view.remove(); return; }
      const fx = (i % d.cols) * d.w, fy = Math.floor(i / d.cols) * d.h;
      cx.globalCompositeOperation = 'copy'; cx.imageSmoothingEnabled = false;
      cx.drawImage(c.mask, fx, fy, d.w, d.h, 0, 0, w, h);
      cx.globalCompositeOperation = 'source-in'; cx.drawImage(still, 0, 0);
      vx.clearRect(0, 0, w, h); vx.imageSmoothingEnabled = false;
      vx.drawImage(c.img, fx, fy, d.w, d.h, 0, 0, w, h);
      vx.drawImage(cover, 0, 0);
      if (c.light) { vx.globalCompositeOperation = 'lighter'; vx.drawImage(c.light, fx, fy, d.w, d.h, 0, 0, w, h); vx.globalCompositeOperation = 'source-over'; }
      requestAnimationFrame(tick);
    };
    tick(start);
    return true;
  }

  function confirm() {
    if (!proceed || document.hidden) return;
    const next = proceed;
    proceed = null; // Consume before any callback: repeated clicks cannot spawn again.
    clearPresentation();
    blockedUntil = performance.now() + 350;
    $('rift-intro-enter').blur();
    G.UI.hide('scr-rift-intro');
    $('rift-intro-art').replaceChildren();
    G.Touch.reset(); G.Input.endFrame();
    next();
  }

  function show(mon, shiny, next) {
    if (proceed) return;
    proceed = next;
    $('rift-intro-name').textContent = mon.name;
    $('rift-intro-types').innerHTML = G.UI.typeChips(mon.types);
    $('rift-intro-shiny').classList.toggle('hidden', !shiny);
    const cv = G.UI.spriteCanvas(mon.dex, 280, 240, {
      shiny, fitContent: true, targetHeight: 160, reducedMotion: true, shadow: false
    });
    cv.setAttribute('aria-hidden', 'true');
    $('rift-intro-art').replaceChildren(cv);
    $('rift-intro-enter').onclick = confirm;
    G.UI.show('scr-rift-intro');
    present(mon);
    $('rift-intro-enter').focus({ preventScroll: true });
  }

  function reset() {
    const wasOpen = !!proceed;
    proceed = null;
    clearPresentation();
    heldConfirm = null;
    G.UI.hide('scr-rift-intro');
    $('rift-intro-art').replaceChildren();
    if (wasOpen) G.Game.riftIntro(false);
  }

  // Consume confirmation before the game's keyboard listener sees it. Keep a
  // held key consumed until release, including browser-generated repeat events.
  addEventListener('keydown', e => {
    const key = e.code || e.key;
    const confirmation = key === 'Space' || key === 'Enter' || key === 'NumpadEnter';
    if (heldConfirm === key || (confirmation && performance.now() < blockedUntil)) {
      G.Input.endFrame();
      e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    if (!proceed) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (confirmation && !e.repeat) {
      confirm();
      heldConfirm = key;
    } else if (key === 'Tab') $('rift-intro-enter').focus();
  }, true);
  addEventListener('keyup', e => { if ((e.code || e.key) === heldConfirm) heldConfirm = null; }, true);
  // A key released outside the page may never deliver keyup to this window.
  addEventListener('blur', () => { heldConfirm = null; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) heldConfirm = null; });
  // A second tap must not fall through the dismissed card onto the dash HUD.
  for (const name of ['pointerdown', 'touchstart']) addEventListener(name, e => {
    if (performance.now() < blockedUntil) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, { capture: true, passive: false });

  return { show, reset, get active() { return !!proceed; } };
})();
