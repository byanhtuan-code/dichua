/* Presentation only. Native Mega/Coop owns activation, health, stats and once/checkpoint authority. */
G.MegaSequence = (() => {
  const records = new WeakMap(), active = new Set();
  let serial = 0;
  // Scene template records (js/data/mega-scene.js); a form is ready only when its owner art exists.
  const recipes = Object.freeze(Object.fromEntries(Object.values(G.MEGA_SCENE || {}).map(r =>
    [r.dex, Object.freeze({ ...r, key: r.dex + '/f/' + r.form, ready: typeof r.art === 'string' && !!r.art })])));
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
  // Runs one scene-preparation step per task: the render loop paces the work instead of a single long frame.
  const nextTask = fn => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fn);
    else if (typeof setTimeout === 'function') setTimeout(fn, 0);
    else Promise.resolve().then(fn);
  };
  const signature = b => JSON.stringify([b.activationId, b.mode, b.runIdentity, b.ownerLine, b.formKey, b.dex,
    b.member, b.memberEpoch, b.actorEpoch]);
  const slot = b => JSON.stringify([b.mode, b.runIdentity, b.ownerLine, b.formKey, b.member, b.actorEpoch]);
  const RETRIES = 2, PENDING_LIMIT = 6;
  const calm = () => !!G.Settings?.get('calm') || !!G.Settings?.get('reduceMotion') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const sameActor = s => G.Game?.player === s.binding.playerRef && G.Game.runEpoch === s.binding.actorEpoch;
  function removeControl(s) { s.control?.remove(); s.control = null; s.pointer = null; }
  function continueScene(s) {
    if (!s.live || s.suspended || s.phase !== 'awaiting-continue' || !s.committed || !s.current()) return false;
    removeControl(s); s.reveal = calm() ? 0.72 : 1.1; s.continued = true; s.phaseTo('descend'); return true;
  }
  function control(s, w, h, lay) {
    if (s.phase !== 'awaiting-continue' || s.suspended) { removeControl(s); return; }
    if (!s.control) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.megaControl = 'continue';
      button.textContent = G.L('mega.scene.continue'); button.className = 'btn gold';
      Object.assign(button.style, { position: 'fixed', zIndex: '80', minHeight: '44px', padding: '6px 10px',
        fontSize: '14px', border: '2px solid #fff2bd', outlineOffset: '3px', touchAction: 'none' });
      button.onfocus = () => { button.style.outline = '3px solid #40d6ff'; };
      button.onblur = () => { button.style.outline = ''; s.pointer = null; };
      button.onpointerdown = e => {
        e.preventDefault(); e.stopPropagation();
        if (!s.current() || s.phase !== 'awaiting-continue' || e.isPrimary === false || (e.button !== undefined && e.button !== 0)) return;
        s.pointer = e.pointerId; button.focus({ preventScroll: true }); button.setPointerCapture?.(e.pointerId);
      };
      button.onpointerup = e => {
        e.preventDefault(); e.stopPropagation(); const id = s.pointer; s.pointer = null;
        const box = button.getBoundingClientRect();
        if (id !== e.pointerId || e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;
        continueScene(s);
      };
      button.onpointercancel = e => { e.preventDefault(); e.stopPropagation(); s.pointer = null; };
      // Trusted semantic activation supports assistive technology; pointer/keyboard duplicates see an already-consumed state.
      button.onclick = e => { e.preventDefault(); e.stopPropagation(); if (e.isTrusted && e.detail === 0) continueScene(s); };
      document.body.appendChild(button); s.control = button; button.focus({ preventScroll: true });
    }
    // Compact Continue on the band under the name (soloLayout); the hit area stays 44 px tall.
    s.control.style.width = lay.cont.w + 'px';
    s.control.style.left = lay.cont.x + 'px';
    s.control.style.top = lay.cont.y + 'px';
  }
  function hasSuspension(player) { return [...active].some(s => s.live && s.suspended && s.binding.playerRef === player); }
  function suspend(player, reason = 'external-pause') {
    let found = false;
    for (const s of active) if (s.live && s.binding.mode === 'solo' && s.binding.playerRef === player && sameActor(s)) {
      s.suspended = true; s.reason = reason; removeControl(s);
      const pause = s.pause; s.pause = null; pause?.release(); found = true;
    }
    return found;
  }
  function resumePaused(player) {
    const s = [...active].find(s => s.live && s.suspended && s.binding.playerRef === player);
    if (!s || !s.current() || !sameActor(s)) { s?.stale(); return false; }
    const pause = G.Game.acquireMegaPause(player); if (!pause) return false;
    s.pause = pause; s.suspended = false; s.reason = null;
    if (s.error && !s.commitStarted) {
      // A failure that repeats before the commit (offline art, font, native refusal) ends the scene after RETRIES
      // resumes and hands the activation to the native path without the scene, instead of pausing again.
      if (++s.retries > RETRIES) { s.fallback(); return true; }
      s.error = null; s.elapsed = 0; s.impactDrawn = false; s.blackDrawn = false; s.load();
    }
    else if (s.error && s.committed) { s.error = null; s.reveal = -0.2; s.blackDrawn = false; s.load(); }
    else if (s.error && s.commitStarted) {
      // The native commit failed or stayed unconfirmed after it started. Native state decides: an applied form
      // continues to the reveal; otherwise the scene closes and the run plays on (no pending phase without an answer).
      s.error = null;
      if (s.player.playerMega?.key === s.binding.formKey) {
        s.committed = true; s.result = { ok: true, recovered: true }; s.reveal = -0.2; s.blackDrawn = false; s.load();
      } else s.stop('native-failed', false, { ok: false, error: 'native-failed', pending: false });
    }
    return true;
  }
  function onKey(e) {
    const s = [...active].find(s => s.live && s.binding.mode === 'solo' && sameActor(s));
    if (!s || G.SettingsUI?.isOpen) return;
    const code = e.key === ' ' && !e.code ? 'space' : String(e.code || e.key).toLowerCase();
    if (code === 'escape' || code === 'keyp') { e.preventDefault(); e.stopImmediatePropagation(); if (!s.suspended) G.Game.autoPause(); return; }
    if (s.suspended) {
      const target = e.target?.closest?.('#btn-resume');
      if (target && ['enter', 'numpadenter', 'space'].includes(code) && !e.repeat && !G.Input.presentationSuppressed(code)) {
        e.preventDefault(); e.stopImmediatePropagation(); G.Input.suppressUntilRelease(code); target.click();
      }
      return;
    }
    if (s.phase !== 'awaiting-continue' || !s.control) return;
    if (code === 'tab') { e.preventDefault(); e.stopImmediatePropagation(); s.control.focus({ preventScroll: true }); return; }
    if (['enter', 'numpadenter', 'space'].includes(code) && (e.target === s.control || document.activeElement === s.control)) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat && !G.Input.presentationSuppressed(code)) { G.Input.suppressUntilRelease(code); continueScene(s); }
    }
  }
  globalThis.addEventListener?.('keydown', onKey, true);
  function valid(b) {
    return b && typeof b.activationId === 'string' && b.activationId && ['solo', 'coop'].includes(b.mode) &&
      typeof b.runIdentity === 'string' && b.runIdentity && typeof b.ownerLine === 'string' && b.ownerLine &&
      b.playerRef && typeof b.playerRef === 'object' && Number.isSafeInteger(b.actorEpoch) && recipes[b.dex]?.ready &&
      recipes[b.dex].key === b.formKey &&
      G.PLAYER_MEGAS.some(m => m.dex === b.dex && m.key === b.formKey) && b.visualEpoch;
  }
  function begin(input, hooks) {
    if (!valid(input) || typeof hooks?.isCurrent !== 'function' || typeof hooks.commitOnce !== 'function') return null;
    const binding = Object.freeze({ ...input }), player = binding.playerRef, key = slot(binding);
    let owned = records.get(player);
    if (!owned) { owned = new Map(); records.set(player, owned); }
    const prior = owned.get(key);
    if (prior?.binding.activationId === binding.activationId && prior.binding.visualEpoch !== binding.visualEpoch) return null;
    if (prior && (prior.live || prior.commitStarted || prior.binding.activationId === binding.activationId)) {
      return signature(prior.binding) === signature(binding) || prior.binding.activationId !== binding.activationId ? prior.handle : null;
    }
    let s = null;
    const current = () => {
      try { return !player.visualDisposed && !player.dead && hooks.isCurrent(binding, s?.suspended === true) === true; } catch { return false; }
    };
    if (!current()) return null;
    s = { binding, live: true, commitStarted: false, phase: 'loading', elapsed: 0, reveal: 0, waitElapsed: 0,
      normal: null, mega: null, result: null, committed: false, reason: null, retries: 0, pendingElapsed: 0, player };
    let settle;
    const finished = new Promise(resolve => { settle = resolve; });
    function resources() {
      s.resourceEpoch = (s.resourceEpoch || 0) + 1; removeControl(s);
      for (const name of ['art', 'stone']) if (s[name]) { s[name].onload = s[name].onerror = null; s[name] = null; }
      s.black = s.kit = s.px = s.lay = null;
      for (const name of ['normal', 'mega']) { const value = s[name]; s[name] = null; try { value?.dispose(); } catch {} }
      const pause = s.pause; s.pause = null; try { pause?.release(); } catch {}
    }
    function stop(reason, done = false, outcome = null) {
      if (!s.live) return;
      s.live = false; s.reason = reason; s.phase = done ? 'done' : 'cancelled'; active.delete(s); resources();
      if (reason === 'scene-fallback') settle(Promise.resolve().then(() => s.fallbackResult));
      else settle(done ? s.result : outcome || { ok: false, error: reason, pending: !!s.dispatched && !s.committed });
      try { if (current()) hooks.onPhase?.(s.phase, binding); } catch {}
    }
    function phase(next) {
      if (s.phase === next) return;
      s.phase = next;
      try { hooks.onPhase?.(next, binding); } catch { stop('presentation'); }
    }
    function requestCancel(reason = 'cancelled') {
      if (binding.mode === 'solo' && sameActor(s) && !player.visualDisposed && !['scene-exit', 'run-start', 'disposed', 'stale'].includes(reason)) {
        if (G.Game.state === 'megaevolution') G.Game.autoPause();
        if (s.commitStarted) return;
      }
      stop(reason);
      if (sameActor(s) && G.Game.state === 'paused') G.RunUI?.showPause();
    }
    // Scene ends and the native activation runs once without it; finished settles with the native answer.
    s.fallback = () => {
      if (!s.live || s.commitStarted) return;
      s.commitStarted = s.dispatched = true; stop('scene-fallback');
      let answer; try { answer = Promise.resolve(hooks.commitOnce(binding)); } catch { answer = Promise.resolve({ ok: false, error: 'native-error', pending: true }); }
      s.fallbackResult = answer.then(a => a, () => ({ ok: false, error: 'native-uncertain', pending: true }));
    };
    s.handle = Object.freeze({ activationId: binding.activationId, finished,
      get state() { return s.suspended && s.live ? 'suspended' : s.phase; }, cancel: requestCancel, dispose: () => requestCancel('disposed') });
    s.requestCancel = requestCancel;
    s.stop = stop; s.current = () => current() && (!s.pause || s.pause.active()); s.phaseTo = phase;
    s.stale = () => {
      try { hooks.onStale?.(binding); } catch {}
      if (binding.mode === 'solo' && sameActor(s) && G.Game.state === 'megaevolution') G.Game.autoPause();
      stop('stale');
    };
    try {
      if (binding.mode === 'solo') {
        s.pause = G.Game?.acquireMegaPause?.(player);
        if (!s.pause) return null;
      }
      s.normal = player.makeVisualAnimator(binding.dex, 1, !!player.shiny);
      s.mega = player.makeVisualAnimator(binding.formKey, 1, !!binding.shiny);
    } catch { resources(); return null; }
    if (!s.live) return null;
    owned.set(key, s); active.add(s);
    s.fail = reason => {
      if (binding.mode !== 'solo') { stop(reason); return; }
      s.error = reason; removeControl(s);
      if (sameActor(s) && G.Game.state === 'megaevolution') G.Game.autoPause();
      else if (!s.suspended) { stop(reason); return; }
      try { G.UI?.toast(G.L('mega.scene.failed'), 3000); } catch {}
    };
    s.load = () => {
      const epoch = s.resourceEpoch = (s.resourceEpoch || 0) + 1;
      const live = () => s.live && s.resourceEpoch === epoch;
      for (const name of ['art', 'stone']) if (s[name]) s[name].onload = s[name].onerror = null;
      s.artReady = s.fontReady = false; s.stoneReady = binding.mode !== 'solo'; s.black = s.kit = s.lay = null; s.blackDrawn = false; s.waitElapsed = 0; phase('loading');
      try {
        s.art = new Image();
        s.art.onload = () => {
          if (!live()) return;
          if (s.art.naturalWidth !== 1248 || s.art.naturalHeight !== 1248) { s.fail('art-dimensions'); return; }
          try { s.art = faded(s.art, recipes[binding.dex]); } catch { s.fail('art-mask'); return; }
          if (binding.mode === 'solo') {
            // Heavy work stays in loading: masks, tints, rim and reveal cells for the whole scene. It runs one step
            // per frame, in the same order as one synchronous pass, so no single frame pays the whole preparation.
            let plan;
            try { plan = kitPlan(s.art, recipes[binding.dex]); } catch { s.fail('art-mask'); return; }
            const advance = index => {
              if (!live()) { plan = null; return; }
              if (index === plan.steps.length) {
                s.kit = plan.k; s.black = plan.k.black; plan = null; s.artReady = true; return;
              }
              try { plan.steps[index](); } catch { plan = null; s.fail('art-mask'); return; }
              nextTask(() => advance(index + 1));
            };
            nextTask(() => advance(0));
            return;
          }
          s.artReady = true;
        };
        s.art.onerror = () => { if (live()) s.fail('art-load'); }; s.art.src = artFor(recipes[binding.dex], !!binding.shiny);
        if (binding.mode === 'solo') {
          s.stone = new Image();
          s.stone.onload = () => { if (live()) { s.stoneReady = s.stone.naturalWidth === 32 && s.stone.naturalHeight === 32; if (!s.stoneReady) s.fail('stone-dimensions'); } };
          s.stone.onerror = () => { if (live()) s.fail('stone-load'); }; s.stone.src = G.MegaVisualAssets.universal(32);
        }
        const fonts = globalThis.document?.fonts;
        if (!fonts?.load || !fonts.ready) throw new Error('Font readiness unavailable');
        if (binding.mode === 'solo') s.title = titleOf(recipes[binding.dex]);
        const sample = binding.mode === 'solo' ? s.title.full : G.L('mega.scene.prefix') + ' ' + G.DEX_BY[binding.dex].name;
        Promise.all([fonts.ready, fonts.load('700 32px Pixelify', sample)]).then(([, faces]) => {
          if (!live()) return;
          if (!faces?.length || !fonts.check('700 32px Pixelify', sample)) { s.fail('font-load'); return; }
          s.fontReady = true;
        }, () => { if (live()) s.fail('font-load'); });
      } catch { s.fail('resource-load'); }
    };
    s.load();
    try { hooks.onPhase?.('loading', binding); } catch { stop('presentation'); }
    s.commit = () => {
      if (!s.live || s.commitStarted || !s.current()) { if (!s.current()) stop('stale'); return; }
      // Loading cannot dispatch authority or stand in for the separate art phase.
      if (!s.artReady || !s.fontReady || !s.stoneReady) return;
      s.commitStarted = true; phase('native-commit-pending');
      // A phase callback may cancel synchronously. Never dispatch native activation after that cancellation.
      if (!s.live || !s.current()) { stop('stale'); return; }
      // Snapshot only native effect fields. A changed field cannot establish a no-effect refusal.
      const footprint = () => {
        try { return JSON.stringify([player.hp, player.maxHp, player._statHp, player._c8MegaHp,
          player.atkMul, player.spdMul, player.mods]); } catch { return null; }
      };
      const beforeEffect = footprint(), beforeVisual = player.anim, beforeForm = player.playerMega;
      s.dispatched = true;
      let result;
      try { result = hooks.commitOnce(binding); } catch { s.fail('native-error'); return; }
      Promise.resolve(result).then(answer => {
        if (!s.live) return;
        if (!s.current()) { s.stale(); return; }
        // In the pinned native CoopMega/activateMega contract, exact busy is a pre-request refusal.
        // Other errors (including unavailable/transport, partial adoption or extra pending facts) stay latched.
        const noEffectBusy = binding.mode === 'coop' && answer?.ok === false && answer.error === 'busy' &&
          Object.keys(answer).sort().join('|') === 'error|ok' && beforeEffect !== null && footprint() === beforeEffect &&
          player.anim === beforeVisual && player.playerMega === beforeForm && !player.mods?.c8Mega &&
          !player._c8MegaHp && player.playerMega?.key !== binding.formKey;
        if (noEffectBusy) {
          s.commitStarted = false; s.dispatched = false;
          stop('busy', false, { ...answer, pending: false, retryable: true }); return;
        }
        const noEffectSoloRefusal = binding.mode === 'solo' && answer?.ok === false && answer.nativeResult === false &&
          Object.keys(answer).sort().join('|') === 'nativeResult|ok' && beforeEffect !== null &&
          footprint() === beforeEffect && player.anim === beforeVisual && player.playerMega === beforeForm;
        if (noEffectSoloRefusal) {
          s.commitStarted = false; s.dispatched = false; s.fail('native-refused'); return;
        }
        if (answer?.ok !== true || player.playerMega?.key !== binding.formKey) {
          if (binding.mode === 'solo') { s.fail(answer?.error || 'native-unconfirmed'); return; }
          stop(answer?.error || 'native-unconfirmed', false, { ok: false, error: answer?.error || 'native-unconfirmed', pending: true, nativeResult: answer }); return;
        }
        s.result = answer; s.committed = true; s.reveal = binding.mode === 'solo' ? -0.2 : 0; phase('confirmed-reveal');
      }, () => { if (s.live) s.fail('native-uncertain'); });
    };
    return s.handle;
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt < 0) return;
    dt = Math.min(dt, 0.1);
    for (const s of [...active]) {
      if (!s.current()) { s.stale(); continue; }
      if (s.suspended || s.error) continue;
      if (!s.artReady || !s.fontReady || !s.stoneReady) {
        s.waitElapsed += dt;
        if (s.waitElapsed > 6) s.fail(s.artReady ? 'font-or-stone-timeout' : 'art-timeout');
        continue;
      }
      if (s.phase === 'loading') s.phaseTo(s.committed ? 'confirmed-reveal' : 'prepare');
      s.normal?.update(dt); s.mega?.update(dt);
      if (s.binding.mode === 'solo' && s.commitStarted) s.elapsed += dt;
      if (s.binding.mode === 'solo' && s.commitStarted && !s.committed && (s.pendingElapsed += dt) > PENDING_LIMIT) { s.fail('native-timeout'); continue; }
      if (s.committed) {
        const hold = calm() ? 0.72 : 1.1, descent = calm() ? 0.18 : 0.3;
        if (s.binding.mode === 'solo') {
          if (s.continued) {
            s.reveal += dt;
            if (s.reveal >= hold + descent) { s.stop(null, true); continue; }
          } else if (s.blackDrawn) {
            // The black hold starts once the silhouette is fully on the open band, not at native confirmation.
            if (s.reveal < 0) s.reveal = Math.min(0, s.reveal + dt);
            else {
              s.reveal = Math.min(hold, s.reveal + dt);
              if (s.reveal >= hold) s.phaseTo('awaiting-continue');
            }
          }
        } else {
          s.reveal += dt;
          if (s.reveal >= hold + descent) { s.stop(null, true); continue; }
          if (s.reveal >= hold) s.phaseTo('descend');
        }
      } else if (!s.commitStarted) {
        s.elapsed += dt;
        const quiet = calm();
        if (s.elapsed >= (quiet ? 0.4 : 0.8) && s.impactDrawn) s.commit();
        else if (s.elapsed >= (quiet ? 0.3 : 0.65)) s.phaseTo('stone-impact');
        else if (s.elapsed >= (quiet ? 0.12 : 0.18)) s.phaseTo('stone-flight');
        else if (s.elapsed >= 0.1) s.phaseTo('glow');
        else if (s.elapsed >= 0.03) s.phaseTo('lift');
      }
    }
  }
  // C5 D538 sealed SPEC/layout: GAME-space geometry; native HUD draws above this layer.
  function safeRect(w, h) {
    const origin = G.TG?.hudOrigin?.() || { x: 0, y: 0 }, safe = G.Touch?.safeArea?.() || {};
    const hud = G.HUD?.layout?.() || {}, dash = G.HUD?.dashGeom?.();
    const narrow = w / h < 1.2 || w < 600, short = narrow && h < 720;
    const header = Math.max(0, (hud.panel?.y || 0) + (hud.panel?.h || 0),
      (hud.row?.y || 0) + (hud.row?.h || 0), hud.boss?.bottom || 0);
    const controls = dash && dash.y < h ? h - origin.y - dash.y + dash.r : (G.Touch?.active ? 145 : 168) + (safe.bottom || 0);
    const rect = { left: origin.x + 12, right: w - Math.max(12, safe.right || 0),
      top: Math.max(64, h * 0.09, origin.y + header + 12),
      bottom: h - Math.max(narrow ? 112 : 88, h * 0.12, controls + 12) };
    return { origin, safe, dash, narrow, short, rect };
  }
  function sceneLayout(ctx, w, h, dex = 94, diagonal = false) {
    const { origin, safe, narrow, short, rect } = safeRect(w, h);
    const width = rect.right - rect.left, height = rect.bottom - rect.top;
    if (width < 60 || height < 30) throw new Error('No safe cut-in area');
    const compact = height < 240 || w - origin.x - (safe.right || 0) < 300;
    const artSide = compact ? Math.min(w * 0.4, height * 0.8) :
      Math.min(w * (narrow ? 0.88 : 0.48), h * (short ? 0.38 : narrow ? 0.46 : 0.76), height, width);
    const cx = compact ? rect.left + artSide / 2 : clamp(w * (narrow ? 0.5 : 0.39), rect.left + artSide / 2, rect.right - artSide / 2);
    const cy = compact ? (rect.top + rect.bottom) / 2 : clamp(h * (short ? 0.37 : narrow ? 0.4 : 0.5), rect.top + artSide / 2, rect.bottom - artSide / 2);
    const art = { x: cx - artSide / 2, y: cy - artSide / 2, side: artSide };
    const upper = text => G.I18n?.upper ? G.I18n.upper(text) : String(text).toUpperCase();
    const species = G.DEX_BY[dex].name;
    const name = upper(G.T ? G.T(species) : species), prefix = upper(G.L('mega.scene.prefix'));
    const typeX = compact ? art.x + artSide + 12 : narrow ? Math.max(rect.left + 4, w * 0.08) : w * 0.615;
    const maxWidth = rect.right - typeX - 4;
    function row(text, cap, minCap, top) {
      let size = 64; ctx.font = `700 ${size}px Pixelify, sans-serif`;
      let m = ctx.measureText(text);
      const ascent = m.actualBoundingBoxAscent || size * 0.8;
      const fullWidth = Math.max(m.width, (m.actualBoundingBoxLeft || 0) + (m.actualBoundingBoxRight || m.width));
      size *= Math.min(cap / ascent, maxWidth / Math.max(1, fullWidth));
      ctx.font = `700 ${size}px Pixelify, sans-serif`; m = ctx.measureText(text);
      const a = m.actualBoundingBoxAscent || size * 0.8, d = Number.isFinite(m.actualBoundingBoxDescent) ? m.actualBoundingBoxDescent : size * 0.2;
      if (a < minCap - 0.1) return null;
      const left = m.actualBoundingBoxLeft || 0, right = m.actualBoundingBoxRight || m.width;
      return { text, size, x: typeX + left, baseline: top + a, left: typeX, top, width: left + right, height: a + d };
    }
    let rows = [row(prefix, compact ? 18 : Math.max(18, h * (narrow ? 0.03 : 0.045)), 18,
      compact ? cy - 32 : h * (narrow ? 0.615 : 0.3)),
    row(name, compact ? 24 : h * (narrow ? 0.065 : 0.11), 24,
      compact ? cy - 4 : h * (narrow ? 0.675 : 0.385))];
    if (rows.some(r => !r) || rows[1].height + rows[0].height + 10 > height) {
      rows = [row(diagonal ? prefix + ' ' + name : name, 24, diagonal ? 18 : 24, cy - 12)];
      if (!rows[0]) throw new Error('Localized full name cannot fit safe area');
    }
    const rise = clamp(0.36 * w / h, 0.14, 0.64);
    const angle = diagonal ? -Math.atan(rise * h / w) : narrow || compact ? 0 : -8 * Math.PI / 180;
    const pivot = { x: typeX, y: h * 0.35 };
    const points = rows.flatMap(r => [[r.left - 3, r.top - 3], [r.left + r.width + 3, r.top - 3],
      [r.left + r.width + 3, r.top + r.height + 3], [r.left - 3, r.top + r.height + 3]]).map(([x, y]) =>
      [pivot.x + (x - pivot.x) * Math.cos(angle) - (y - pivot.y) * Math.sin(angle),
        pivot.y + (x - pivot.x) * Math.sin(angle) + (y - pivot.y) * Math.cos(angle)]);
    const bounds = { left: Math.min(...points.map(p => p[0])), right: Math.max(...points.map(p => p[0])),
      top: Math.min(...points.map(p => p[1])), bottom: Math.max(...points.map(p => p[1])) };
    const dx = Math.max(0, rect.left - bounds.left) - Math.max(0, bounds.right - rect.right);
    const dy = Math.max(0, rect.top - bounds.top) - Math.max(0, bounds.bottom - rect.bottom);
    if (bounds.right - bounds.left > width || bounds.bottom - bounds.top > height) throw new Error('Title cannot fit safe area');
    return { narrow, compact, rect, art, rows, angle, pivot, dx, dy,
      typeBounds: { left: bounds.left + dx, right: bounds.right + dx, top: bounds.top + dy, bottom: bounds.bottom + dy },
      // Compact diagonal art sits at the left edge: run the band's centre line through it so art and title stay on the band.
      c: compact && diagonal ? cy / h + rise * cx / w : narrow ? 0.72 : 0.8, rise, half: narrow ? 0.23 : 0.28 };
  }
  function bandPath(ctx, w, h, lay, opening = 1) {
    const left = 0.5 - 0.56 * opening, right = 0.5 + 0.56 * opening;
    const y = (x, side) => h * (lay.c - lay.rise * x + side * lay.half * opening);
    ctx.beginPath(); ctx.moveTo(left * w, y(left, -1)); ctx.lineTo(right * w, y(right, -1));
    ctx.lineTo(right * w, y(right, 1)); ctx.lineTo(left * w, y(left, 1)); ctx.closePath();
  }
  function drawBand(ctx, w, h, lay, s, quiet, exit) {
    const solo = s.binding.mode === 'solo';
    const opening = solo ? smooth((s.elapsed - (quiet ? 0.4 : 0.8)) / (quiet ? 0.12 : 0.25)) : 1;
    const entry = solo ? opening : smooth(s.elapsed / (quiet ? 0.12 : 0.18));
    const reveal = s.committed ? smooth(s.reveal / (quiet ? 0.12 : 0.65)) : 0;
    ctx.save(); try {
      ctx.globalAlpha = entry * (1 - exit) * (quiet ? 0.11 : 0.18); ctx.fillStyle = '#111a36'; ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = entry * (1 - exit) * (s.committed ? 1 : 0.35);
      const drift = solo || quiet || lay.compact ? 0 : w * (0.04 * (1 - entry) - 0.04 * exit);
      ctx.translate(drift, -drift * lay.rise * h / w);
      const fill = ctx.createLinearGradient(0, h, w, 0);
      fill.addColorStop(0, '#393c74'); fill.addColorStop(0.5, '#514074'); fill.addColorStop(1, '#151b3a');
      bandPath(ctx, w, h, lay, opening); ctx.fillStyle = fill; ctx.fill(); ctx.save();
      try {
        bandPath(ctx, w, h, lay, opening); ctx.clip();
        const count = quiet || lay.compact ? 12 : lay.narrow ? 48 : 64;
        const fx = w * 0.43, fy = h * (lay.c - lay.rise * 0.43);
        for (let i = 0; i < count; i++) {
          const a = i * Math.PI * 2 / count + Math.sin(i * 2.7) * 0.014, spread = 0.006 + (i % 5) * 0.002;
          const reach = Math.hypot(w, h) * (0.8 + (i % 7) * 0.07);
          ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + Math.cos(a - spread) * reach, fy + Math.sin(a - spread) * reach);
          ctx.lineTo(fx + Math.cos(a + spread) * reach, fy + Math.sin(a + spread) * reach); ctx.closePath();
          ctx.fillStyle = i % 2 ? '#abc3f7' : '#e1e5ff'; ctx.globalAlpha = reveal * (1 - exit) * 0.3; ctx.fill();
        }
        if (!quiet && !lay.compact) for (let i = 0; i < (lay.narrow ? 12 : 18); i++) {
          const y = h * i / 18, motion = s.committed ? 1 - smooth((s.reveal - 0.14) / 0.16) : 0;
          ctx.globalAlpha = motion * (1 - exit) * 0.22; ctx.strokeStyle = '#e1e5ff'; ctx.lineWidth = 1 + i % 2;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y - lay.rise * h); ctx.stroke();
        }
        // Opaque, quiet type zone is clipped to the band and never receives rays over letters. Solo (owner 05.11): no
        // backing, the title sits on the animated band and keeps its contrast with a dark outline and shadow.
        if (!solo) {
          ctx.globalAlpha = entry * (1 - exit) * (s.committed ? 1 : 0.35); ctx.fillStyle = '#151b3a';
          if (lay.narrow) ctx.fillRect(0, h * 0.6, w, h * 0.2); else ctx.fillRect(w * 0.59, 0, w * 0.41, h);
        }
      } finally { ctx.restore(); }
      ctx.globalAlpha = entry * (1 - exit); ctx.lineWidth = 2;
      if (solo) return;
      for (const [side, color] of [[-1, '#a0e5e4'], [1, '#ea689d']]) {
        ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(-0.06 * w, h * (lay.c + lay.rise * 0.06 + side * lay.half));
        ctx.lineTo(w * 1.06, h * (lay.c - lay.rise * 1.06 + side * lay.half)); ctx.stroke();
      }
    } finally { ctx.restore(); }
  }
  function drawResult(ctx, lay, s, quiet, exit, appear = 1) {
    const solo = s.binding.mode === 'solo', reveal = smooth(s.reveal / (quiet ? 0.12 : solo ? 0.65 : 0.14));
    // Solo: the black artwork settles onto the already open band instead of appearing at full size and opacity.
    const size = quiet || lay.compact ? 1 : solo ? 0.94 + appear * 0.06 : 0.96 + reveal * 0.04;
    ctx.save(); try {
      ctx.globalAlpha = (solo ? appear : reveal) * (1 - exit); ctx.imageSmoothingEnabled = true;
      const side = lay.art.side * size;
      const x = lay.art.x + (lay.art.side - side) / 2, y = lay.art.y + (lay.art.side - side) / 2;
      if (solo) {
        if (!s.black) throw new Error('Separate black artwork is not ready');
        if (reveal <= 0) ctx.drawImage(s.black, x, y, side, side);
        else if (reveal >= 1) ctx.drawImage(s.art, x, y, side, side);
        else if (quiet) {
          ctx.globalAlpha = (1 - reveal) * (1 - exit); ctx.drawImage(s.black, x, y, side, side);
          ctx.globalAlpha = reveal * (1 - exit); ctx.drawImage(s.art, x, y, side, side);
        } else for (let row = 0; row < 16; row++) for (let col = 0; col < 16; col++) {
          const distance = (Math.abs(col - 7.5) + Math.abs(row - 7.5)) / 15;
          const image = reveal > distance ? s.art : s.black;
          const x0 = Math.round(x + col * side / 16), y0 = Math.round(y + row * side / 16);
          const x1 = Math.round(x + (col + 1) * side / 16), y1 = Math.round(y + (row + 1) * side / 16);
          ctx.drawImage(image, col * 78, row * 78, 78, 78, x0, y0, x1 - x0, y1 - y0);
        }
      } else ctx.drawImage(s.art, x, y, side, side);
    } finally { ctx.restore(); }
    if (solo && (!s.committed || s.reveal <= 0)) return;
    ctx.save(); try {
      ctx.globalAlpha = reveal * (1 - exit); ctx.translate(lay.dx, lay.dy);
      ctx.translate(lay.pivot.x, lay.pivot.y); ctx.rotate(lay.angle); ctx.translate(-lay.pivot.x, -lay.pivot.y);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
      for (const row of lay.rows) {
        ctx.font = `700 ${row.size}px Pixelify, sans-serif`; ctx.lineWidth = 3;
        // The backing follows measured glyph bounds as well as the broad clipped navy zone.
        ctx.fillStyle = '#151b3a'; ctx.fillRect(row.left - 3, row.top - 3, row.width + 6, row.height + 6);
        ctx.strokeStyle = '#111a36'; ctx.strokeText(row.text, row.x, row.baseline);
        ctx.fillStyle = '#fff6e9'; ctx.fillText(row.text, row.x, row.baseline);
      }
    } finally { ctx.restore(); }
  }
  // ---------- Variant A "pixel" solo scene (owner choice 03.11.2026) ----------
  // lift -> stone -> central slit -> diagonal band over the actor -> black art -> dithered pixel reveal -> diagonal name
  // -> compact Continue -> return. Calm / reduced motion: no flashes, shake, hit-stop, pillar, speed lines or rays, and a
  // radial block wipe. Own low-resolution pixel renderer: one pixel is PIX CSS px, with a solid and an additive plane.
  const PIX = 2, WHITE = [255, 255, 255];
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const ease = { outQuad: x => 1 - (1 - x) ** 2, inQuad: x => x * x, inOutQuad: x => x < 0.5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2,
    outQuart: x => 1 - (1 - x) ** 4, outExpo: x => x >= 1 ? 1 : 1 - 2 ** (-10 * x),
    outBack: x => 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2 };
  const noise = (x, y, k = 0) => {
    let v = (x * 374761393 + y * 668265263 + k * 1442695041) | 0; v = Math.imul(v ^ v >>> 13, 1274126177);
    return ((v ^ v >>> 16) >>> 0) / 4294967296;
  };
  const random = seed => () => {
    seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  // Scene clock (solo): s.elapsed from the press. The band is fully open at `full`; only then does the silhouette slide in,
  // landing at `land`. The black hold, reveal, name and Continue run on s.reveal (-0.2 .. hold), started by that landing.
  const BEAT = {
    normal: { lift: 0.36, impact: 0.65, stop: 0.08, charge: 0.4, slit: 0.8, open: 0.96, full: 1.22, land: 1.4, reveal: 0.62,
      name: 0.5, cells: 24, density: 1 },
    calm: { lift: 0.3, impact: 0.3, stop: 0, charge: 0.2, slit: 0.4, open: 0.48, full: 0.66, land: 0.8, reveal: 0.5,
      name: 0.4, cells: 20, density: 0.3 }
  };
  // Shiny art only when the partner is shiny and the record has it; otherwise the normal owner art.
  const artFor = (rec, shiny) => shiny && typeof rec.shinyArt === 'string' && rec.shinyArt ? rec.shinyArt : rec.art;
  // Type colors (G.VFX.PAL steps: outline, dark, medium, light, highlight) -> band, glow and reveal palette.
  function paletteOf(rec) {
    const PAL = G.VFX?.PAL || {}, main = PAL[rec.palette] || PAL.normal || ['#3e3834', '#7a7068', '#c4bcb0', '#ece6dc', '#ffffff'];
    const second = PAL[rec.accent] || main, mono = second === main;
    return { main, accent: mono ? main[3] : second[3], hot: mono ? main[4] : second[4],
      ramp: ['#07060c', main[0], main[1], main[2], main[3], mono ? main[4] : second[3], mono ? '#ffffff' : second[4], '#ffffff'] };
  }
  // Localized title: G.L(titleKind, name) split at {0} into a small prefix row and a large name row (+ X / Y suffix).
  function titleOf(rec) {
    const upper = t => (G.I18n?.upper ? G.I18n.upper(t) : String(t).toUpperCase()).trim();
    const species = G.DEX_BY[rec.nameKey].name, name = G.T ? G.T(species) : species;
    const [pre, post = ''] = G.L(rec.titleKind, '\u0000').split('\u0000');
    return { prefix: upper(pre), name: upper(name), suffix: upper(post), full: upper(G.L(rec.titleKind, name)) };
  }
  // Title glyph metrics (sum of per-letter advances, as the letters are stamped one by one), cached per text and size:
  // the layout runs every draw and tries several sizes. Only measured after the scene font is ready.
  const METRICS = new Map();
  function measure(ctx, text, size) {
    const key = size + '|' + text; let m = METRICS.get(key);
    if (!m) {
      ctx.font = `700 ${size}px Pixelify, sans-serif`; let width = 0; for (const ch of text) width += ctx.measureText(ch).width;
      const t = ctx.measureText(text);
      m = { width, asc: t.actualBoundingBoxAscent || size * 0.72, desc: Number.isFinite(t.actualBoundingBoxDescent) ? t.actualBoundingBoxDescent : size * 0.12 };
      if (METRICS.size > 2000) METRICS.clear();
      METRICS.set(key, m);
    }
    return m;
  }
  // Optional soft bottom edge (record `fade: [from, to]`, fractions of the art height): alpha falls to zero between the
  // two rows, so a source cropped across the subject ends in a fade instead of a straight cut. The silhouette, tints
  // and reveal cells are then built from the faded copy, so every stage shares the same edge. No fade: the image as is.
  function faded(image, rec) {
    const f = rec?.fade;
    if (!Array.isArray(f)) return image;
    const [from, to] = f;
    if (!(Number.isFinite(from) && Number.isFinite(to) && 0 <= from && from < to && to <= 1)) throw new Error('Bad art fade');
    const c = document.createElement('canvas'); c.width = c.height = 1248;
    const x = c.getContext('2d'); x.drawImage(image, 0, 0);
    const g = x.createLinearGradient(0, from * 1248, 0, to * 1248);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
    x.globalCompositeOperation = 'destination-out'; x.fillStyle = g; x.fillRect(0, from * 1248, 1248, 1248 - from * 1248);
    return c;
  }
  // Built once in loading from the art's alpha: silhouette, two color steps, white, accent rim and reveal cells.
  // The same canvases and the same drawing order as one synchronous pass, as ordered steps; loading runs them one
  // per task and publishes the kit only after the last step, so an incomplete kit can never be drawn.
  function kitPlan(image, rec) {
    const side = 624, pal = paletteOf(rec);
    const canvas = () => { const c = document.createElement('canvas'); c.width = c.height = side; return c; };
    const tint = color => {
      const c = canvas(), x = c.getContext('2d'); x.drawImage(image, 0, 0, side, side);
      x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, side, side); return c;
    };
    const k = { side, pal, ramp: pal.ramp.map(rgb), main: pal.main.map(rgb), accent: rgb(pal.accent), focus: rec.focus || [0.5, 0.4],
      black: null, step1: null, step2: null, white: null, rim: null, cells: {}, reveal: null, stages: null };
    let alpha = null;
    const steps = [
      () => { k.black = tint('#000'); k.step1 = tint(pal.main[2]); k.step2 = tint(pal.accent); k.white = tint('#fff'); },
      () => {
        k.rim = canvas(); k.reveal = document.createElement('canvas');
        k.reveal.width = k.reveal.height = 1248;     // reveal frame at art resolution; only cells whose stage changed are redrawn
        // One full-size draw here moves the art's first full-resolution decode/upload into loading; otherwise the first
        // art cell of the reveal pays it (a single 25-50 ms frame at CPU 4x). The reveal clears this canvas when it starts.
        k.reveal.getContext('2d').drawImage(image, 0, 0);
      },
      () => {
        const r = k.rim.getContext('2d');
        for (const [dx, dy] of [[-5, 0], [5, 0], [0, -5], [0, 5], [-4, -4], [4, 4], [-4, 4], [4, -4], [-2, 0], [2, 0], [0, -2], [0, 2]]) r.drawImage(k.step2, dx, dy);
        r.globalCompositeOperation = 'destination-out'; r.drawImage(k.black, 0, 0);
      },
      () => { alpha = k.black.getContext('2d').getImageData(0, 0, side, side).data; },
      () => {
        for (const n of [BEAT.normal.cells, BEAT.calm.cells]) {
          const used = k.cells[n] = new Uint8Array(n * n), cell = side / n;
          for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let q = 0; q < 36 && !used[j * n + i]; q++) {
            const px = Math.floor((i + (q % 6 + 0.5) / 6) * cell), py = Math.floor((j + (Math.floor(q / 6) + 0.5) / 6) * cell);
            if (alpha[(py * side + px) * 4 + 3] > 20) used[j * n + i] = 1;
          }
        }
        alpha = null;
      }
    ];
    return { k, steps };
  }
  function pixels(w, h) {
    const W = Math.ceil(w / PIX), H = Math.ceil(h / PIX);
    const plane = () => {
      const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), img = x.createImageData(W, H);
      return { c, x, img, u32: new Uint32Array(img.data.buffer), box: [W, H, -1, -1] };
    };
    const solid = plane(), light = plane(), sum = new Float32Array(W * H * 3);
    const mark = (b, x, y) => { if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; };
    const L = {
      W, H, solid: solid.u32, mark: (x, y) => mark(solid.box, x, y),
      put(x, y, c) {
        if (x < 0 || y < 0 || x >= W || y >= H) return;
        solid.u32[y * W + x] = (255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0; mark(solid.box, x, y);
      },
      add(x, y, c, k) {
        x = Math.round(x); y = Math.round(y); if (!(k > 0) || x < 0 || y < 0 || x >= W || y >= H) return;
        const i = (y * W + x) * 3; sum[i] += c[0] * k; sum[i + 1] += c[1] * k; sum[i + 2] += c[2] * k; mark(light.box, x, y);
      },
      // Soft glow quantized to three Bayer-dithered steps, so it stays pixel art.
      // Same pixels as one add() per covered pixel, but clipped to the plane and the disc row by row and written straight
      // into the light sum: the large hero glow covers ~100k pixels per frame.
      glow(x, y, r, c, k) {
        if (!(k > 0) || r < 1) return;
        const rx = Math.round(x), ry = Math.round(y);   // round(x + i) === round(x) + i for integer i
        let x0 = W, x1 = -1;
        for (let j = Math.max(Math.ceil(-r), -ry); j <= r && ry + j < H; j++) {
          const py = ry + j, rest = r * r - j * j; if (rest <= 0) continue;
          const reach = Math.sqrt(rest), b = (py & 3) << 2;
          for (let i = Math.max(Math.ceil(-reach), -rx), ie = Math.min(Math.floor(reach), W - 1 - rx); i <= ie; i++) {
            const d = Math.sqrt(i * i + j * j) / r; if (d >= 1) continue;
            const px = rx + i, q = Math.floor((1 - d) ** 2 * k * 3 + BAYER[b | px & 3]) / 3;
            if (q <= 0) continue;
            const n = (py * W + px) * 3; sum[n] += c[0] * q; sum[n + 1] += c[1] * q; sum[n + 2] += c[2] * q;
            if (px < x0) x0 = px; if (px > x1) x1 = px;
          }
          if (x1 >= x0) { mark(light.box, x0, py); mark(light.box, x1, py); }
        }
      },
      ring(x, y, rx, ry, c, k, half = 0) {
        const n = Math.max(16, Math.ceil(rx * 5));
        for (let i = 0; i < n; i++) {
          const a = i / n * Math.PI * 2; if (half && Math.sin(a) < 0 !== half < 0) continue;
          L.add(x + Math.cos(a) * rx, y + Math.sin(a) * ry, c, k);
        }
      },
      line(x0, y0, x1, y1, c, k) {
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
        for (let i = 0; i <= n; i++) L.add(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c, k);
      },
      star(x, y, size, c, k) {
        L.add(x, y, WHITE, k);
        for (let d = 1; d <= size; d++) { const f = k * (1 - d / (size + 1)); L.add(x + d, y, c, f); L.add(x - d, y, c, f); L.add(x, y + d, c, f); L.add(x, y - d, c, f); }
      },
      // Draws only the touched rectangle of each plane, then clears it.
      flush(ctx) {
        ctx.save(); ctx.imageSmoothingEnabled = false;
        for (const p of [solid, light]) {
          const [x0, y0, x1, y1] = p.box; if (x1 < x0) continue;
          if (p === light) for (let y = y0; y <= y1; y++) for (let x = x0, i = y * W + x0; x <= x1; x++, i++) {
            const j = i * 3, r = sum[j], g = sum[j + 1], b = sum[j + 2];
            if (r || g || b) { p.u32[i] = (255 << 24 | Math.min(255, b) << 16 | Math.min(255, g) << 8 | Math.min(255, r)) >>> 0; sum[j] = sum[j + 1] = sum[j + 2] = 0; }
          }
          const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
          p.x.putImageData(p.img, 0, 0, x0, y0, bw, bh);
          ctx.globalCompositeOperation = p === light ? 'lighter' : 'source-over';
          ctx.drawImage(p.c, x0, y0, bw, bh, x0 * PIX, y0 * PIX, bw * PIX, bh * PIX);
          for (let y = y0; y <= y1; y++) p.u32.fill(0, y * W + x0, y * W + x1 + 1);
          p.box = [W, H, -1, -1];
        }
        ctx.restore();
      }
    };
    return L;
  }
  function spawn(list, kind, x, y, vx, vy, life, c, size = 1) { list.push({ kind, x, y, vx, vy, t: 0, life, c, size }); }
  function stepParts(list, dt) {
    for (const p of list) {
      const f = Math.exp(-(p.kind === 'streak' ? 0 : p.kind === 'star' ? 2.2 : 3.2) * dt);
      p.vx *= f; p.vy *= f; p.x += p.vx * dt; p.y += p.vy * dt; p.t += dt;
    }
    for (let i = list.length - 1; i >= 0; i--) if (list[i].t >= list[i].life) list.splice(i, 1);
  }
  function drawParts(list, L) {
    for (const p of list) {
      const k = 1 - p.t / p.life;
      if (p.kind === 'streak') L.line(p.x, p.y, p.x - p.vx * 0.035, p.y - p.vy * 0.035, p.c, k);
      else if (p.kind === 'spark') { L.add(p.x, p.y, p.c, k); L.add(p.x - p.vx * 0.02, p.y - p.vy * 0.02, p.c, k * 0.5); }
      else L.star(p.x, p.y, Math.round(p.size * (k > 0.5 ? 2 : 1)), p.c, k);
    }
  }
  // Variant A geometry: the slit/band centre line runs through the screen centre and rises left to right, so the lifted
  // actor is always under the band. Art, name and Continue stay below the C5 safe-rect top, inside its sides and fully
  // on screen (M3); `pad` covers the shake and the idle breathe.
  function soloLayout(ctx, w, h, dex, title = titleOf(recipes[dex])) {
    const { origin, safe, dash, rect } = safeRect(w, h), phone = h < 450, pad = 6;
    const rise = clamp(0.36 * w / h, 0.14, 0.64), slope = rise * h / w, angle = -Math.atan(slope);
    const line = x => h / 2 - (x - w / 2) * slope, half = h * (phone ? 0.25 : 0.27);
    const floor = h - Math.max(8, (safe.bottom || 0) + 8);
    const side = Math.round(Math.max(60, Math.min(h * (phone ? 0.66 : 0.76), w * (phone ? 0.34 : 0.44), floor - rect.top - 2 * pad)));
    // The art keeps its size at the safe rect's left edge, leaving the band's right side to the large title.
    const cx = Math.round(rect.left + side / 2 + pad);
    const cy = Math.min(Math.round(clamp(line(cx), rect.top + side / 2 + pad, floor - side / 2 - pad)), Math.floor(floor - side / 2 - pad));
    const art = { x: cx - side / 2, y: cy - side / 2, side, cx, cy };
    // Title (owner feedback on rc 03.11): two large rows on the band right of the art, the prefix ("MEGA") above and the
    // name (+ X / Y) below the centre line, each about half the band's thickness. The size shrinks until the rotated plate
    // fits the safe area and Continue fits under it, so long names (Mega Charizard X) never leave the screen.
    const x = art.x + side + 2, y = line(x), cos = Math.cos(angle), sin = Math.sin(angle);
    const nameText = title.name + (title.suffix ? ' ' + title.suffix : ''), texts = [title.prefix, nameText].filter(Boolean);
    const toScreen = (u, v) => [x + u * cos - v * sin, y + u * sin + v * cos];
    const P = half * cos, gap = Math.max(3, Math.round(P * 0.05)), two = texts.length > 1;
    const ratio = clamp(measure(ctx, texts.join(''), 100).asc / 100, 0.5, 1);
    // Desktop: compact Continue (44 px hit area) stays on the band under the name (variant A), clear of the plate, the art
    // and a touch dash, so the title owns the band from its upper edge down to a strip kept for Continue.
    const cw = phone ? 112 : 124, ch = 44, right = dash && G.Touch?.active ? Math.min(rect.right, origin.x + dash.x - dash.r - 8) : rect.right;
    // Phone (owner 03.11: the title looked squeezed): the title takes the whole band thickness and Continue sits just
    // under its plate, below the band; desktop keeps Continue on the band.
    // `slots` is the top of the HUD move slots with their label (hud.js drawSlots: 54 px slots 24 px above the bottom).
    const vTop = -P + 6, vLow = phone ? P - 6 : P - (ch + 12) * cos - 4, room = vLow - vTop, slots = h - 96 - Math.min(28, safe.bottom || 0);
    let T = null, cont = null;
    for (let size = Math.round((two ? room / 2 - gap - 0.1 * P : room * 0.8) / ratio); size >= 16; size = Math.min(size - 1, Math.round(size * 0.94))) {
      const m = texts.map(t => measure(ctx, t, size)), pad = Math.max(10, Math.round(size * 0.12)), pm = Math.max(6, Math.round(size * 0.08));
      const plate = Math.max(...m.map(r => r.width)) + 2 * pad;
      // The block starts at the band's upper edge; when its rising right end reaches the HUD it slides down across the
      // band, but never into the Continue strip, before the size shrinks.
      const place = dv => {
        const rows = two ? [{ text: texts[0], v: dv - gap, width: m[0].width }, { text: texts[1], v: dv + gap + m[1].asc, width: m[1].width }] :
          [{ text: texts[0], v: dv + Math.round(m[0].asc / 2), width: m[0].width }];
        const top = dv + (two ? -gap - m[0].asc : -m[0].asc / 2) - pm, bottom = rows.at(-1).v + m.at(-1).desc + pm;
        const left = (2 + top * sin) / cos;   // upper-left corner just right of the art square
        const poly = [[left, top], [left + plate, top], [left + plate, bottom], [left, bottom]].map(([u, v]) => toScreen(u, v));
        const box = { left: Math.min(...poly.map(p => p[0])), right: Math.max(...poly.map(p => p[0])),
          top: Math.min(...poly.map(p => p[1])), bottom: Math.max(...poly.map(p => p[1])) };
        return { rows, top, bottom, left, poly, box };
      };
      const base = place(0), lo = vTop - base.top, hi = Math.max(lo, vLow - base.bottom);
      let pl = place(lo);
      if (pl.box.top < rect.top) pl = place(Math.min(hi, lo + (rect.top - pl.box.top) / cos + 1));
      const { rows, top, bottom, left, poly, box } = pl;
      T = { x, y, angle, size, rows, left, text: left + pad, plate, top, bottom, poly, box, prefix: title.prefix, nameText,
        nameLen: [...title.name].length, key: [w, h, size, texts.join('|')].join(':') };
      const edge = px => y + (px - x + bottom * sin) / cos * sin + bottom * cos, end = poly[2][0];   // lower plate edge, its right end
      cont = null;
      for (let bx = Math.round(Math.max(art.x + side + 6, poly[3][0])); bx + cw <= right && bx < end - cw / 2 && !cont; bx += 4) {
        const low = Math.ceil(Math.max(rect.top, phone ? -Infinity : line(bx) - half + 4, edge(bx) + 6)), high = Math.floor(Math.min(floor, phone ? slots : line(bx + cw) + half - 4) - ch);
        if (low <= high) cont = { x: bx, y: phone ? low : clamp(Math.round(line(bx) + half * 0.46 - 5), low, high), w: cw, h: ch };
      }
      if (cont && box.right <= rect.right && box.top >= rect.top && box.bottom <= floor) break;
    }
    cont ||= { x: Math.round(right - cw), y: Math.round(floor - ch), w: cw, h: ch };
    return { w, h, phone, rect, floor, pad, angle, slope, line, half, art, title: T, cont };
  }
  const pack = (c, a = 255) => (a << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0;
  const ROW_NOISE = Float32Array.from({ length: 1024 }, (_, i) => noise(i, 7));
  // Ray angles toward the art centre, cached per screen size and layout. `rows` limits how many rows one call fills, so
  // the table is spread over the first scene frames instead of one ~80k-atan2 frame; a call without it completes it.
  function rayTable(L, lay, rows = Infinity) {
    const fx = lay.art.cx / PIX, fy = lay.art.cy / PIX, key = L.W + ':' + L.H + ':' + fx + ':' + fy;
    if (L.rayKey !== key) { L.rayKey = key; L.rays = new Float32Array(L.W * L.H); L.rayRow = 0; }
    for (let n = 0; n < rows && L.rayRow < L.H; n++, L.rayRow++) {
      const y = L.rayRow;
      for (let x = 0, i = y * L.W; x < L.W; x++, i++) L.rays[i] = Math.atan2(y - fy, x - fx) / (Math.PI * 2) * 28;
    }
    return L.rays;
  }
  // Per-pixel band: written straight into the solid plane (edge glow as translucent pixels).
  function drawSoloBand(L, lay, k, open, grow, o) {
    const C = k.ramp, mid = lay.w / 2, x0 = mid - grow * (mid + 40), x1 = mid + grow * (lay.w - mid + 40);
    const halfA = lay.half * open / PIX, W = L.W, out = L.solid;
    const steps = [C[0], k.main[0], k.main[1], k.main[2], k.main[3]].map(c => pack(c)), line = halfA < 1.2;
    const white = pack(WHITE), rim = pack(o.hot ? WHITE : C[6]), acc = pack(k.accent), halo = [];
    for (let q = 0; q < 64; q++) halo.push(pack(line ? WHITE : k.accent, Math.round(255 * Math.min(1, q / 63 * (line ? 0.9 : 0.32)))));
    const rays = o.rays > 0 ? rayTable(L, lay) : null;
    // Resolve frame-constant properties outside the production pixel loop.
    const flow = o.flow, floor = Math.floor, min = Math.min, max = Math.max, ceil = Math.ceil, abs = Math.abs;
    const rayShift = flow * 0.25, rayAdd = o.rays * 1.1, speedAdd = o.speed * 1.4;
    // Once the band is fully open, its geometry and four quantized shades stay fixed.
    // Keep one bounded scene-local table; animated ray/stripe phases are still evaluated every frame.
    const stable = open === 1 && grow === 1 && halfA >= 2 && W * L.H <= 262144 &&
      (o.rays === 0 || o.rays === 0.7) && (o.speed === 0 || o.speed === 0.55);
    if (stable) {
      const key = [W, L.H, lay.w, halfA, lay.line(0), lay.line(lay.w), rayAdd, speedAdd, white, rim, acc, ...steps].join(':');
      let frame = L.bandFrame;
      if (!frame || frame.key !== key) {
        frame = L.bandFrame = { key, colors: new Uint32Array(W * L.H * 4), rows: new Uint16Array(W * L.H),
          lo: new Int32Array(W), hi: new Int32Array(W), along: new Float64Array(W) };
        for (let x = 0; x < W; x++) {
          const sx = x * PIX + 1, centre = lay.line(sx) / PIX;
          const ya = max(0, floor(centre - halfA - 7)), yb = min(L.H - 1, ceil(centre + halfA + 7));
          frame.lo[x] = ya; frame.hi[x] = yb; frame.along[x] = sx / lay.w;
          for (let y = ya; y <= yb; y++) {
            const d = y + 1 / PIX - centre, ad = abs(d), i = y * W + x, at = i * 4;
            let fixed;
            if (ad > halfA) { const f = 1 - (ad - halfA) / 7; if (f > 0) fixed = halo[floor(f * f * 63)]; else continue; }
            else if (halfA - ad < 1) fixed = rim;
            else if (halfA - ad < 2.6) fixed = acc;
            if (fixed !== undefined) { frame.rows[i] = 1025; frame.colors[at] = fixed; continue; }
            const v = ad / halfA, base = 0.55 + 1.5 * v * v;
            frame.rows[i] = (floor(d * 0.9 + 400) & 1023) + 1;
            for (let flags = 0; flags < 4; flags++) {
              let lv = base; if (flags & 1) lv += rayAdd; if (flags & 2) lv += speedAdd;
              const n = floor(lv); frame.colors[at + flags] = steps[min(4, n + (lv - n > BAYER[(y & 3) << 2 | x & 3] ? 1 : 0))];
            }
          }
        }
      }
      const colors = frame.colors, rows = frame.rows, alongs = frame.along, lows = frame.lo, highs = frame.hi;
      for (let x = 0; x < W; x++) {
        const ya = lows[x], yb = highs[x]; if (ya > yb) continue;
        L.mark(x, ya); L.mark(x, yb);
      }
      // Scan contiguous pixels to avoid strided reads across the cached raster.
      for (let y = 0, i = 0; y < L.H; y++) for (let x = 0; x < W; x++, i++) {
        const row = rows[i]; if (!row) continue;
        let flags = 0;
        if (row !== 1025) {
          if (rays) { const a = rays[i] + rayShift; if (a - floor(a) < 0.34) flags |= 1; }
          if (speedAdd > 0) { const r = ROW_NOISE[row - 1];
            if (r < 0.32) { const u = alongs[x] * (2 + r * 5) - flow * (1.2 + r * 2) + r * 9; if (u - floor(u) < 0.22) flags |= 2; }
          }
        }
        out[i] = colors[i * 4 + flags];
      }
      return;
    }
    for (let x = max(0, floor(x0 / PIX)), xe = min(W - 1, ceil(x1 / PIX)); x <= xe; x++) {
      const sx = x * PIX + 1, centre = lay.line(sx) / PIX, along = sx / lay.w;
      const ya = max(0, floor(centre - halfA - 7)), yb = min(L.H - 1, ceil(centre + halfA + 7));
      if (ya > yb) continue;
      L.mark(x, ya); L.mark(x, yb);
      for (let y = ya; y <= yb; y++) {
        const d = y + 1 / PIX - centre, ad = abs(d), i = y * W + x;
        if (ad > halfA) { const f = 1 - (ad - halfA) / 7; if (f > 0) out[i] = halo[floor(f * f * 63)]; continue; }
        if (line) { out[i] = white; continue; }
        if (halfA - ad < 1) { out[i] = rim; continue; }
        if (halfA - ad < 2.6) { out[i] = acc; continue; }
        // Dark core for the art and the name, brighter toward the edges; rays toward the art and speed lines.
        const v = ad / halfA; let lv = 0.55 + 1.5 * v * v;
        if (rays) { const a = rays[i] + rayShift; if (a - floor(a) < 0.34) lv += rayAdd; }
        if (speedAdd > 0) {
          const r = ROW_NOISE[floor(d * 0.9 + 400) & 1023];
          if (r < 0.32) { const u = along * (2 + r * 5) - flow * (1.2 + r * 2) + r * 9; if (u - floor(u) < 0.22) lv += speedAdd; }
        }
        const n = floor(lv); out[i] = steps[min(4, n + (lv - n > BAYER[(y & 3) << 2 | x & 3] ? 1 : 0))];
      }
    }
    if (grow < 1 || halfA < 2) for (const sx of [x0, x1]) {     // hot slit tips
      const X = sx / PIX, Y = lay.line(sx) / PIX; L.glow(X, Y, 14, WHITE, 0.8 * (1 - open)); L.glow(X, Y, 26, k.accent, 0.6 * (1 - open));
    }
  }
  function drawSoloArt(ctx, s, lay, quiet, o) {
    const k = s.kit, a = lay.art, side = a.side * o.scale, along = q => (1 - ease.outExpo(q)) * lay.w * 0.22;
    const d = quiet ? 0 : along(o.slide), x = a.cx - side / 2 - d * Math.cos(lay.angle), y = a.cy - side / 2 - d * Math.sin(lay.angle);
    const alpha = o.alpha * (quiet ? ease.outQuad(o.slide) : Math.min(1, o.slide * 3));
    if (alpha <= 0) return;
    ctx.save(); ctx.imageSmoothingEnabled = true;
    if (!quiet && o.slide < 1) for (let i = 3; i >= 1; i--) {      // motion smear along the band while it slides in
      const q = along(Math.max(0, o.slide - i * 0.08)); ctx.globalAlpha = alpha * 0.16 * (4 - i) / 3;
      ctx.drawImage(k.black, a.cx - side / 2 - q * Math.cos(lay.angle), a.cy - side / 2 - q * Math.sin(lay.angle), side, side);
    }
    ctx.globalAlpha = alpha;
    if (o.prog <= 0) {
      k.stages = null;
      ctx.drawImage(k.black, x, y, side, side);
      if (o.rim > 0) { ctx.globalAlpha = alpha * o.rim; ctx.drawImage(k.rim, x, y, side, side); }
    } else if (o.prog >= 1) {
      ctx.drawImage(o.flash ? k.white : s.art, x, y, side, side);
      if (o.white > 0) { ctx.globalAlpha = alpha * o.white; ctx.drawImage(k.white, x, y, side, side); }
    } else {
      // Blocks open from the focus (eyes): black -> type color -> accent -> white -> art; calm: a radial wipe.
      // The blocks live in k.reveal at art resolution: a block is redrawn only when its stage changes (a few dozen per
      // frame instead of every block from five sources), and the screen gets one scaled draw, like the finished art.
      const n = quiet ? BEAT.calm.cells : BEAT.normal.cells, used = k.cells[n], cs = side / n, rv = k.reveal.getContext('2d');
      const fx = k.focus[0] * n - 0.5, fy = k.focus[1] * n - 0.5, steps = [k.black, k.step1, k.step2, k.white, s.art];
      if (!k.stages || k.stages.length !== n * n) {      // every block starts black: one draw, not one per block
        k.stages = new Int8Array(n * n); rv.clearRect(0, 0, 1248, 1248); rv.drawImage(k.black, 0, 0, 1248, 1248);
      }
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        if (!used[j * n + i]) continue;
        const loc = quiet ? (o.prog * 1.35 - Math.hypot(i - fx, j - fy) / (n * 0.95)) / 0.14 :
          (o.prog * 1.32 - (Math.abs(i - fx) + Math.abs(j - fy)) / (n * 1.25) - noise(i, j) * 0.12) / 0.2;
        const stage = loc <= 0 ? 0 : quiet ? (loc < 1 ? 2 : 4) : loc < 0.3 ? 1 : loc < 0.55 ? 2 : loc < 0.8 ? 3 : 4;
        if (k.stages[j * n + i] !== stage) {
          k.stages[j * n + i] = stage;
          const x0 = Math.round(i * 1248 / n), y0 = Math.round(j * 1248 / n), bw = Math.round((i + 1) * 1248 / n) - x0, bh = Math.round((j + 1) * 1248 / n) - y0;
          const src = steps[stage], f = src === s.art ? 1 : k.side / 1248;
          rv.clearRect(x0, y0, bw, bh); rv.drawImage(src, x0 * f, y0 * f, bw * f, bh * f, x0, y0, bw, bh);
        }
        if (!quiet && loc > 0.35 && loc < 0.6 && noise(i, j, 3) < 0.35 && o.front.length < 40) o.front.push([(x + (i + 0.5) * cs) / PIX, (y + (j + 0.5) * cs) / PIX]);
      }
      ctx.drawImage(k.reveal, x, y, side, side);
    }
    ctx.restore();
  }
  // Title rows in the band's rotated frame: no plate (owner 05.11), only the accent underline; the prefix row in gold, the
  // name row in white, both with a heavy dark outline and a soft shadow for contrast on the band; a Mega X / Y suffix takes
  // the accent highlight. Letters stamp in one by one (calm: fade); once every letter has
  // landed the finished title is drawn from one cached bitmap instead of re-rasterizing the large glyphs each frame.
  function paintTitle(ctx, T, k, r, B, quiet, alpha) {
    const plate = ease.outQuart(seg(r, B.name, B.name + 0.18)) * T.plate;
    ctx.globalAlpha = alpha; ctx.fillStyle = k.pal.accent; ctx.fillRect(T.left, T.bottom - 3, plate, 3);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
    ctx.font = `700 ${T.size}px Pixelify, sans-serif`; ctx.lineWidth = Math.max(4, T.size * 0.16); ctx.strokeStyle = '#07060c';
    ctx.shadowColor = 'rgba(7, 6, 12, 0.7)'; ctx.shadowBlur = Math.max(4, T.size * 0.12); ctx.shadowOffsetY = Math.max(1, T.size * 0.04);
    T.rows.forEach((row, n) => {
      const name = n === T.rows.length - 1 && T.nameText === row.text, fill = name ? '#fff6e9' : '#ffe8a8', delay = name ? 0.08 : 0;
      let x = T.text, i = 0;
      for (const ch of row.text) {
        const cw = ctx.measureText(ch).width, t0 = B.name + delay + (quiet ? 0 : i * 0.028), u = seg(r, t0, t0 + (quiet ? 0.25 : 0.14));
        if (u > 0) {
          const sc = quiet ? 1 : 1 + 0.5 * (1 - ease.outQuart(u));
          ctx.save(); ctx.translate(x + cw / 2, row.v - T.size * 0.35); ctx.scale(sc, sc); ctx.translate(-cw / 2, T.size * 0.35);
          ctx.globalAlpha = alpha * (quiet ? u : Math.min(1, u * 2.5)); ctx.strokeText(ch, 0, 0);
          ctx.fillStyle = u < 0.45 && !quiet ? '#ffffff' : name && i > T.nameLen ? k.pal.hot : fill; ctx.fillText(ch, 0, 0); ctx.restore();
        }
        x += cw; i++;
      }
    });
  }
  function drawSoloTitle(ctx, s, lay, k, r, B, quiet, alpha) {
    const T = lay.title; if (r < B.name || alpha <= 0) return;
    const longest = Math.max(...T.rows.map(row => [...row.text].length)), done = B.name + 0.08 + (quiet ? 0.25 : (longest - 1) * 0.028 + 0.14);
    ctx.save(); ctx.translate(T.x, T.y); ctx.rotate(T.angle);
    if (r < done) paintTitle(ctx, T, k, r, B, quiet, alpha);
    else {
      // The cache holds device pixels with the rotation already applied and is copied 1:1, so the switch from live
      // glyphs never resamples them (no softening on the first cached frame).
      const t = ctx.getTransform(), m = 6 + Math.ceil(T.size * 0.32), x0 = T.left - m, y0 = T.top - m, x1 = T.left + T.plate + m, y1 = T.bottom + m;
      const xs = [], ys = [];
      for (const [u, v] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { xs.push(t.a * u + t.c * v + t.e); ys.push(t.b * u + t.d * v + t.f); }
      const ox = Math.floor(Math.min(...xs)), oy = Math.floor(Math.min(...ys));
      const key = T.key + ':' + [t.a, t.b, t.c, t.d, t.e - ox, t.f - oy].map(n => n.toFixed(3)).join(',');
      if (s.titleKey !== key) {
        const c = s.titleBitmap ||= document.createElement('canvas');
        c.width = Math.ceil(Math.max(...xs)) - ox; c.height = Math.ceil(Math.max(...ys)) - oy;
        const x = c.getContext('2d'); x.setTransform(t.a, t.b, t.c, t.d, t.e - ox, t.f - oy);
        paintTitle(x, T, k, Infinity, B, quiet, 1); s.titleKey = key;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha;
      ctx.drawImage(s.titleBitmap, ox, oy);
    }
    ctx.restore();
  }
  function drawSolo(ctx, w, h, s, quiet, x, groundY, scale) {
    const rec = recipes[s.binding.dex], B = quiet ? BEAT.calm : BEAT.normal, e = s.elapsed, dens = B.density;
    const still = quiet || !!G.Settings?.get('reduceMotion'), hold = quiet ? 0.72 : 1.1, descent = quiet ? 0.18 : 0.3;
    const out = s.continued ? seg(s.reveal, hold, hold + descent) : 0, r = s.committed ? s.reveal : -1;
    const k = s.kit, pal = k?.pal || paletteOf(rec), C = k?.ramp || pal.ramp.map(rgb), A = rgb(pal.accent);
    const stop = e >= B.impact && e < B.impact + B.stop, dt = stop ? 0 : clamp(e - (s.fxAt ?? e), 0, 0.1); s.fxAt = e;
    const parts = s.parts ||= [], top = s.topParts ||= [], lights = s.lights ||= [], fired = s.fired ||= new Set();
    const rand = s.rand ||= random(s.binding.dex * 7 + 3), range = (a, b) => a + (b - a) * rand(), pick = list => list[Math.floor(rand() * list.length)];
    // Recompute from the current HUD/viewport and measured glyphs every draw; no stale resize cache.
    const lay = s.artReady && s.fontReady && k ? soloLayout(ctx, w, h, s.binding.dex, s.title) : null;
    const safeTop = lay ? lay.rect.top : safeRect(w, h).rect.top;
    const L = s.px?.W === Math.ceil(w / PIX) && s.px.H === Math.ceil(h / PIX) ? s.px : (s.px = pixels(w, h));
    if (lay && !quiet) rayTable(L, lay, 24);   // filled 24 rows a frame from the first scene frame, done before the band opens
    // Actor anchor and lift (calm: 60%, no overshoot); it descends after Continue.
    const liftMax = Math.min(rec.lift ?? 64, h * 0.15);
    const lift = (quiet ? liftMax * 0.6 * ease.outQuad(seg(e, 0, 0.3)) : liftMax * ease.outBack(seg(e, 0.03, B.lift))) * (1 - ease.inQuad(out));
    const y = groundY - lift, chest = y - (G.Sprites?.bodyHeight?.(s.binding.dex, scale) ?? 48 * scale) * 0.55;
    const cx = x / PIX, cy = chest / PIX, foot = groundY / PIX, fs = clamp(h / 640, 0.6, 1);   // actor effects scale with short screens
    const grow = s.continued ? 1 - ease.inQuad(seg(out, 0.65, 1)) : ease.outExpo(seg(e, B.slit, B.open));
    const open = s.continued ? 1 - ease.inOutQuad(seg(out, 0.15, 0.65)) : (quiet ? ease.outQuad : ease.outQuart)(seg(e, B.open, B.full));
    // M1: the charge pillar, chest glow and floor ring are fully gone once the band starts to open.
    const charge = s.continued ? 0 : ease.inQuad(seg(e, B.charge, B.slit)) * (1 - seg(e, B.slit, B.open));
    const ring = s.continued ? 0 : Math.max(charge, seg(e, 0, 0.2)) * (1 - seg(e, B.slit, B.open));

    const once = (key, when, fn) => { if (when && !fired.has(key)) { fired.add(key); fn(); } };
    if (!s.continued && e < B.slit && dt > 0) {            // streaks gather into the chest
      s.gather = (s.gather || 0) + dt;
      const rate = Math.max(0.006, 0.026 - 0.018 * seg(e, 0, B.slit)) / dens;
      for (; s.gather > rate; s.gather -= rate) {
        const a = range(0, Math.PI * 2), d = range(50, 110) * fs, px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d * 0.75;
        spawn(parts, 'streak', px, py, (cx - px) * 2.6, (cy - py) * 2.6, 0.36, pick([C[5], C[6], C[4], A]));
      }
    }
    once('impact', e >= B.impact, () => {
      lights.push({ x: cx, y: cy, r: 60 * fs, c: C[5], k: still ? 0.45 : 1.1, life: 0.5, t: 0 });
      if (!still) lights.push({ x: cx, y: cy, r: 22 * fs, c: WHITE, k: 1.3, life: 0.25, t: 0 });
      for (let i = 0; i < 46 * dens; i++) { const a = range(0, Math.PI * 2), v = range(70, 190) * fs; spawn(parts, 'spark', cx, cy, Math.cos(a) * v, Math.sin(a) * v * 0.8, range(0.25, 0.6), pick([C[7], C[6], C[5]])); }
    });
    if (lay) {
      const acx = lay.art.cx / PIX, acy = lay.art.cy / PIX, rad = lay.art.side / PIX;
      once('slit', e >= B.slit, () => {
        for (const dir of [-1, 1]) for (let i = 0; i < 14 * dens; i++) {
          const v = range(80, 220); spawn(parts, 'spark', w / 2 / PIX, h / 2 / PIX, dir * v * Math.cos(lay.angle), dir * v * Math.sin(lay.angle) + range(-30, 30), range(0.2, 0.45), pick([C[7], C[6]]));
        }
      });
      once('land', !quiet && s.commitStarted && e >= B.land, () => {
        for (let i = 0; i < 18; i++) { const a = range(0, Math.PI * 2); spawn(top, 'star', acx + Math.cos(a) * rad * 0.3, acy + Math.sin(a) * rad * 0.3, Math.cos(a) * 20, Math.sin(a) * 20, range(0.4, 0.9), pick([C[6], C[5], A]), 0.8); }
      });
      once('hero', r >= B.reveal, () => {
        lights.push({ x: acx, y: acy, r: rad * 0.6, c: C[5], k: quiet ? 0.4 : 1, life: 0.6, t: 0, top: true });
        for (let i = 0; i < 30 * dens; i++) { const a = range(0, Math.PI * 2), v = range(40, 140); spawn(top, 'star', acx, acy, Math.cos(a) * v, Math.sin(a) * v, range(0.5, 1.3), pick([C[7], C[6], A]), rand() < 0.3 ? 1.5 : 0.8); }
      });
    }
    once('exit', out >= 0.75, () => {
      lights.push({ x: cx, y: cy, r: 40 * fs, c: C[5], k: 0.9, life: 0.35, t: 0 });
      for (let i = 0; i < 20 * dens; i++) { const a = range(0, Math.PI * 2), v = range(50, 130) * fs; spawn(parts, 'spark', cx, cy, Math.cos(a) * v, Math.sin(a) * v * 0.7, range(0.2, 0.5), pick([C[7], C[6], A])); }
    });
    stepParts(parts, dt); stepParts(top, dt);
    for (const l of lights) l.t += dt;
    for (let i = lights.length - 1; i >= 0; i--) if (lights[i].t >= lights[i].life) lights.splice(i, 1);
    // Shake is visual only (the world is already paused): impact, landing and the end of the reveal.
    let shx = 0, shy = 0;
    const shake = (t, t0, amp, len) => {
      const u = seg(t, t0, t0 + len); if (still || u <= 0 || u >= 1) return;
      const m = amp * (1 - u) ** 2; shx += Math.round(Math.sin(e * 91) * m); shy += Math.round(Math.cos(e * 77) * m);
    };
    shake(e, B.impact, 3, 0.28); if (s.commitStarted) shake(e, B.land, 2.1, 0.22); if (s.committed) shake(r, B.reveal, 2.4, 0.25);

    // World dim and desaturation while the scene owns the screen.
    const dim = (s.continued ? 1 - out : ease.outQuad(seg(e, 0, 0.3))) * (quiet ? 0.6 : 1);
    if (dim > 0) {
      ctx.save(); ctx.globalCompositeOperation = 'saturation'; ctx.globalAlpha = dim * 0.55; ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = dim * 0.36; ctx.fillStyle = pal.main[0]; ctx.fillRect(0, 0, w, h); ctx.restore();
    }
    ctx.save(); ctx.translate(shx, shy);
    // Behind the actor: back half of the floor ring and the charge pillar (never above the safe rect).
    const rr = (26 + 10 * charge) * fs;
    if (ring > 0.02) { L.ring(cx, foot, rr, rr * 0.32, C[5], ring * 0.8, -1); L.ring(cx, foot, rr - 1, (rr - 1) * 0.32, C[6], ring * 0.5, -1); }
    if (charge > 0.02 && !quiet) {
      const tip = Math.max(safeTop / PIX, cy - (70 + 40 * charge) * fs), wide = 1 + Math.round(4 * charge);
      for (let py = Math.floor(tip); py < foot; py++) {
        const f = (py - tip) / Math.max(1, foot - tip); L.add(cx, py, C[7], 0.9 * charge);
        for (let i = 1; i <= wide; i++) { L.add(cx + i, py, i < 2 ? C[6] : C[5], 0.7 * charge * f); L.add(cx - i, py, i < 2 ? C[6] : C[5], 0.7 * charge * f); }
      }
      L.glow(cx, cy - 30 * fs, 30 * fs, C[5], 0.35 * charge);
    }
    L.flush(ctx);
    // Actor: the pre-Mega sprite until the black artwork covers the change (latched: a resumed reload keeps the Mega
    // sprite). The Mega sheet is requested invisibly beforehand, so no loading placeholder pops in.
    const flash = still ? 0 : e >= B.impact && e < B.impact + 0.07 ? 1 : s.continued ? 1 - seg(out, 0.55, 1) :
      seg(e, B.impact + 0.04, B.slit) * 0.85 * (1 - seg(e, B.open, B.full));
    if (s.committed && s.blackDrawn) s.megaShown = true;
    ctx.save(); try {
      ctx.translate(x, y); ctx.scale(scale, scale);
      if (!s.megaShown) { ctx.globalAlpha = 0; s.mega?.draw(ctx, 0, 0, { alpha: 0, flash: false }); ctx.globalAlpha = 1; }
      const actor = s.megaShown ? s.mega : s.normal;
      actor?.draw(ctx, 0, 0, { alpha: 1, flash: false });
      if (flash > 0.02) { ctx.globalAlpha = flash; actor?.draw(ctx, 0, 0, { alpha: 1, flash: true }); }
    } finally { ctx.restore(); }
    // In front: ring front half, chest glow, impact ring and spokes, orbiting glints, particles, small lights.
    if (ring > 0.02) { L.ring(cx, foot, rr, rr * 0.32, C[5], ring * 0.8, 1); L.ring(cx, foot, rr - 1, (rr - 1) * 0.32, C[6], ring * 0.5, 1); }
    if (charge > 0.02) L.glow(cx, cy, (20 + 40 * charge) * fs, C[5], (quiet ? 0.25 : 0.5) * charge);
    const iu = seg(e, B.impact, B.impact + 0.4);
    if (!s.continued && iu > 0 && iu < 1) {
      const ri = (8 + 60 * ease.outQuart(iu)) * fs; L.ring(cx, cy, ri, ri, iu < 0.25 && !still ? WHITE : C[6], 1 - iu); L.ring(cx, cy, ri + 1, ri + 1, A, 0.5 * (1 - iu));
      if (!quiet && iu < 0.6) for (let i = 0; i < 12; i++) {
        const a = i / 12 * Math.PI * 2 + 0.2, r0 = (10 + 34 * ease.outQuart(iu)) * fs, r1 = r0 + 26 * (1 - iu) * fs;
        L.line(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.8, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.8, i % 2 ? C[6] : C[5], 1);
      }
    }
    if (!s.continued && e > B.impact && e < B.slit + 0.1) {
      const q = seg(e, B.impact, B.slit);
      for (let i = 0; i < (quiet ? 2 : 5); i++) { const a = e * 7 + i * Math.PI * 2 / 5, ro = (30 - 18 * q) * fs; L.star(cx + Math.cos(a) * ro, cy + Math.sin(a) * ro * 0.7, 1 + Math.round(2 * q), A, 0.4); }
    }
    drawParts(parts, L);
    for (const l of lights) if (!l.top) L.glow(l.x, l.y, l.r, l.c, l.k * (1 - l.t / l.life));
    L.flush(ctx);
    // The universal stone arcs into the chest and is spent on impact.
    if (s.phase === 'stone-flight' || s.phase === 'stone-impact') {
      const flight = smooth((e - (quiet ? 0.12 : 0.18)) / (quiet ? 0.18 : 0.47));
      if (e < B.impact && s.stoneReady) {
        const fromX = (x > w / 2 ? -1 : 1) * Math.min(110, Math.max(32, w * 0.22));
        ctx.save(); try {
          ctx.translate(x + (quiet ? 0 : fromX * (1 - flight)), chest - (quiet ? 0 : 42 * (1 - flight) + Math.sin(flight * Math.PI) * 24));
          ctx.globalAlpha = quiet ? flight : 1; ctx.rotate(quiet ? 0 : flight * Math.PI * 2);
          ctx.imageSmoothingEnabled = false; ctx.drawImage(s.stone, -16, -16, 32, 32);
        } finally { ctx.restore(); }
      }
      if (s.phase === 'stone-impact') s.impactDrawn = true;
    }
    // The slit/band is deliberately ABOVE the lifted actor, never behind it.
    if (lay && grow > 0) {
      drawSoloBand(L, lay, k, open, grow, { hot: !s.continued && e < B.open + 0.1, flow: e * 1.6,
        rays: quiet ? 0 : r > 0 ? 0.7 * seg(r, 0, 0.3) : 0.25 * open, speed: quiet ? 0 : open * (e < B.land ? 1 : 0.55) });
      L.flush(ctx);
    }
    // M2: the black artwork only slides in once the band is fully open, then the reveal, name and Continue follow.
    const front = [];
    if (lay && s.commitStarted && grow > 0 && open > 0.5) {
      const slide = seg(e, B.full, B.land), idle = !quiet && s.committed && r > B.reveal && !s.continued;
      drawSoloArt(ctx, s, lay, quiet, { slide, front, prog: s.committed ? seg(r, 0, B.reveal) : 0,
        alpha: s.continued ? 1 - seg(out, 0.05, 0.5) : 1,
        scale: (s.continued ? 1 - 0.1 * seg(out, 0, 0.5) : 1) * (idle ? 1 + 0.006 * Math.sin(e * 3.2) : 1),
        rim: seg(e, B.land, B.land + 0.12) * (quiet ? 0.6 : 0.75 + 0.25 * Math.sin(e * 40)),
        flash: !still && r >= B.reveal && r < B.reveal + 0.07, white: still || !s.continued ? 0 : seg(out, 0, 0.25) });
      if (slide >= 1 && s.reveal <= 0) s.blackDrawn = true;
      if (s.committed) drawSoloTitle(ctx, s, lay, k, r, B, quiet, s.continued ? 1 - seg(out, 0, 0.4) : 1);
    }
    // Over the art: reveal-front glints, landing and hero stars, the hero light, hanging glints while waiting.
    for (const [px, py] of front) L.star(px, py, 2, A, 0.35);
    if (lay && !quiet && s.committed && r > B.reveal && !s.continued) for (let i = 0; i < 6; i++) {
      const q = (e * 0.6 + i / 6) % 1, gx = lay.art.cx / PIX + Math.cos(i * 2.1) * lay.art.side * 0.42 / PIX, gy = lay.art.cy / PIX + Math.sin(i * 1.7) * lay.art.side * 0.4 / PIX;
      if (q < 0.5) L.star(gx, gy, q < 0.15 || q > 0.35 ? 1 : 2, A, 0.3);
    }
    drawParts(top, L);
    for (const l of lights) if (l.top) L.glow(l.x, l.y, l.r, l.c, l.k * (1 - l.t / l.life));
    L.flush(ctx);
    ctx.restore();
    if (lay) control(s, w, h, lay);
  }
  function draw(ctx, w, h) {
    if (!(w > 0 && h > 0)) return;
    for (const s of [...active]) {
      if (!s.current()) { s.stale(); continue; }
      if (s.suspended || s.error) { removeControl(s); continue; }
      const quiet = calm(), camera = G.Camera, player = s.binding.playerRef;
      if (!camera || !(camera.scale > 0)) { s.stop('camera-unavailable'); continue; }
      const scale = camera.scale;
      // Match Camera.apply's rounded physical-pixel translation, including camera shake.
      // Recompute each draw: movement, zoom and resize retain the native actor anchor.
      const pixel = scale * camera.dpr;
      const x = player.x * scale + Math.round((-camera.left() + camera._sx) * pixel) / camera.dpr;
      const groundY = player.y * scale + Math.round((-camera.top() + camera._sy) * pixel) / camera.dpr;
      ctx.save();
      try {
        if (s.binding.mode === 'solo') drawSolo(ctx, w, h, s, quiet, x, groundY, scale);
        else drawCoop(ctx, w, h, s, quiet, x, groundY, scale);
      } catch { s.fail('render-error'); } finally { ctx.restore(); }
    }
  }
  // Coop keeps the previous presentation: band, art and title after native confirmation, no solo pause.
  function drawCoop(ctx, w, h, s, quiet, x, groundY, scale) {
    const rise = smooth((s.elapsed - 0.03) / 0.15);
    const descend = s.committed ? smooth((s.reveal - (quiet ? 0.72 : 1.1)) / (quiet ? 0.18 : 0.3)) : 0;
    const lift = quiet ? 0 : rise * (1 - descend) * Math.min(56, h * 0.15);
    const y = groundY - lift;
    // Recompute from current HUD/viewport and measured glyphs every draw; no stale resize cache.
    const lay = s.artReady && s.fontReady ? sceneLayout(ctx, w, h, s.binding.dex, false) : null;
    if (lay) drawBand(ctx, w, h, lay, s, quiet, descend);
    ctx.translate(x, y);
    const glowLevel = smooth((s.elapsed - 0.1) / 0.08) * (1 - descend);
    const glow = ctx.createRadialGradient(0, -12, 0, 0, -12, 82);
    glow.addColorStop(0, quiet ? 'rgba(182,155,255,0.14)' : 'rgba(182,155,255,0.48)');
    glow.addColorStop(1, 'rgba(182,155,255,0)'); ctx.globalAlpha = glowLevel; ctx.fillStyle = glow; ctx.fillRect(-82, -94, 164, 164);
    ctx.globalAlpha = 1;
    if (s.committed) s.megaShown = true;
    ctx.save(); try { ctx.scale(scale, scale);
      if (!s.megaShown) { ctx.globalAlpha = 0; s.mega?.draw(ctx, 0, 0, { alpha: 0, flash: false }); ctx.globalAlpha = 1; }
      (s.megaShown ? s.mega : s.normal)?.draw(ctx, 0, 0, { alpha: 1, flash: false });
    } finally { ctx.restore(); }
    const flight = smooth((s.elapsed - (quiet ? 0.12 : 0.18)) / (quiet ? 0.18 : 0.47));
    if (s.phase === 'stone-flight' || s.phase === 'stone-impact') {
      // Start inside the current viewport and finish inside the lifted actor's body.
      const fromX = (x > w / 2 ? -1 : 1) * Math.min(110, Math.max(32, w * 0.22));
      ctx.save(); try { ctx.globalAlpha = quiet ? flight : 1;
      ctx.translate(quiet ? 0 : fromX * (1 - flight), -12 - (quiet ? 0 : 42 * (1 - flight) + Math.sin(flight * Math.PI) * 24));
      ctx.rotate(quiet ? 0 : flight * Math.PI * 2);
      ctx.fillStyle = '#b69bff'; ctx.strokeStyle = '#65f7dc'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(10, 0); ctx.lineTo(0, 13); ctx.lineTo(-10, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.stroke();
      } finally { ctx.restore(); }
      if (s.phase === 'stone-impact' && !quiet) {
        ctx.save(); try {
          ctx.globalAlpha = 0.18; ctx.strokeStyle = '#e1e5ff'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(0, -12, 18 + 28 * smooth((s.elapsed - 0.65) / 0.15), 0, Math.PI * 2); ctx.stroke();
        } finally { ctx.restore(); }
      }
      if (s.phase === 'stone-impact') s.impactDrawn = true;
    }
    if (lay && s.committed && s.artReady && s.art) { ctx.restore(); ctx.save(); drawResult(ctx, lay, s, quiet, descend); }
  }
  function cancel(player, reason = 'scene-exit') {
    for (const s of [...active]) if (!player || s.binding.playerRef === player) s.requestCancel(reason);
  }
  function presenting(player) { return [...active].some(s => s.binding.playerRef === player && !s.suspended && !s.error && s.current()); }
  function activate(player, context, commitOnce, originalAuthority = null) {
    if (context.mode === 'solo' && !G.Mega?.validateSoloAuthority?.(player, originalAuthority)) {
      return { finished: Promise.resolve({ ok: false, error: 'original-authority' }) };
    }
    // Flag-gated: Mega Evolve in place on the field, no scene and no pause (solo and co-op share this entry). Default OFF.
    if (G.MegaField?.enabled()) {
      const done = G.MegaField.activate(commitOnce, player).then(r => { if (r?.ok) G.MegaField.start(player); return r; });
      return { finished: done };
    }
    // Only forms with owner art in the scene template are presented; the others keep the native activation as is.
    if (!recipes[player?.dex]?.ready) {
      try { return { finished: Promise.resolve(commitOnce()) }; } catch (error) { return { finished: Promise.reject(error) }; }
    }
    const m = G.PLAYER_MEGAS.find(m => m.dex === player.dex), epoch = G.Game.runEpoch;
    const identityLine = JSON.stringify([G.Server?.historyKey?.(), G.DB?.save?.created]);
    const localSolo = context.mode === 'solo' && originalAuthority.owner === 'local';
    const saveCreated = G.DB?.save?.created, signedIn = !!G.Cloud?.signedIn, guest = !!G.DB?.guest;
    let knownHistory = G.Server?.historyKey?.() || G.Server?.me?.historyKey || null;
    const sameIdentity = () => {
      const key = G.Server?.historyKey?.();
      if (!localSolo) return identityLine === JSON.stringify([key, G.DB?.save?.created]);
      // A temporary unknown session key does not change Limited ownership of this save.
      if (G.DB?.save?.created !== saveCreated || !!G.Cloud?.signedIn !== signedIn || !!G.DB?.guest !== guest) return false;
      if (key == null) return true;
      if (!/^[a-f0-9]{32}$/.test(key) || knownHistory && key !== knownHistory) return false;
      knownHistory = key; return true;
    };
    const ownerLine = context.mode === 'solo' ? JSON.stringify([originalAuthority.owner, originalAuthority.created]) : identityLine;
    const mode = context.mode === 'solo' ? 'solo' : 'coop', coop = G.Coop, session = G.CoopUIRender?.session();
    const run = mode === 'solo' ? String(epoch) : JSON.stringify(['room','run','runKey','roomRevision','configVersion','member'].map(k => context[k]));
    const visual = player.anim;
    let confirmedVisual = null;
    // Solo: the version the player chose in the Mega window (a Limited shiny receipt is the only source). Co-op keeps
    // its existing partner-driven scene; the native activation owns that form.
    const shiny = mode === 'solo' ? G.Mega.megaStyle(m.key) === 'shiny' && !!G.SPRITE_FORMS[m.key]?.sh
      : !!player.shiny && !!G.SPRITE_FORMS[m.key]?.sh;
    const binding = { activationId: run + ':' + ++serial, mode, runIdentity: run, ownerLine, formKey: m.key, dex: m.dex,
      shiny, member: mode === 'coop' ? context.member : null, memberEpoch: context.memberEpoch ?? null,
      actorEpoch: epoch, visualEpoch: visual, playerRef: player };
    const isCurrent = (_binding, allowPaused = false) => {
      if (mode === 'solo' && !G.Mega.validateSoloAuthority(player, originalAuthority)) return false;
      const playing = G.Game.state === 'playing' || (mode === 'solo' && (G.Game.megaEvolutionPaused || allowPaused && G.Game.state === 'paused'));
      if (G.Game.player !== player || G.Game.runEpoch !== epoch || !playing || player.evolving ||
          !sameIdentity() ||
          player.anim !== (confirmedVisual || visual)) return false;
      if (mode === 'solo') return !G.Coop.active && !G.Game.daily && !G.Game.event && !G.Game.duel && !G.Game.training;
      const c = coop.megaActivationContext?.();
      return G.Coop === coop && G.CoopUIRender?.session() === session && coop.local === player && c?.mode === 'normal' &&
        c.phase === 'playing' && c.enabled === true && c.observer === false && c.down === false && c.quarantined === false &&
        c.member === player.uid && c.dex === player.dex && (c.memberEpoch ?? null) === binding.memberEpoch &&
        run === JSON.stringify(['room','run','runKey','roomRevision','configVersion','member'].map(k => c[k]));
    };
    const handle = begin(binding, { isCurrent, onStale: () => {
      if (mode === 'solo' && G.Game.player === player && G.Game.runEpoch === epoch &&
          ['playing', 'megaevolution', 'paused'].includes(G.Game.state) && !sameIdentity()) G.Game.toUI();
    }, commitOnce: async () => {
      if (mode === 'solo' && !G.Mega.validateSoloAuthority(player, originalAuthority)) return { ok: false, error: 'original-authority' };
      // Preserve current-common synchronous native adoption tracking before the first await.
      const pending = commitOnce();
      if (player.playerMega?.key === m.key) confirmedVisual = player.anim;
      const answer = await pending;
      // Native may replace the animation synchronously before the promise resolves. Track only its accepted form.
      if (player.playerMega?.key === m.key) confirmedVisual = player.anim;
      return typeof answer === 'boolean' ? { ok: answer, nativeResult: answer } : answer;
    } });
    return handle || { finished: Promise.resolve({ ok: false, error: 'sequence-stale' }) };
  }
  // template(dex): what the scene would show for a template record (data check; no scene is started).
  const template = (dex, shiny = false) => recipes[dex] ? { ready: recipes[dex].ready, art: artFor(recipes[dex], shiny), palette: paletteOf(recipes[dex]), title: titleOf(recipes[dex]) } : null;
  return { begin, activate, update, draw, cancel, presenting, recipes, template, sceneLayout, soloLayout, suspend, resumePaused, hasSuspension };
})();
