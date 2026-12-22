/* Canvas HUD uses screen coordinates without the camera transform. */
G.HUD = (() => {
  const F = (w, s) => `${w} ${s}px Pixelify,"Segoe UI",system-ui,sans-serif`;

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function bar(ctx, x, y, w, h, frac, col, bg = 'rgba(0,0,0,.55)') {
    roundRect(ctx, x, y, w, h, h / 2); ctx.fillStyle = bg; ctx.fill();
    if (frac > 0) {
      ctx.save();
      roundRect(ctx, x, y, w, h, h / 2); ctx.clip();
      ctx.fillStyle = col;
      ctx.fillRect(x, y, w * G.U.clamp(frac, 0, 1), h);
      ctx.restore();
    }
  }

  // PokéTide palette (1.0.1): deep blue, wave, white, yellow and outline.
  const C = { deep: '#1B2A6B', wave: '#40D6FF', white: '#FFFFFF', yellow: '#FFD640', ink: '#141028' };
  const v2Plate = (ctx, x, y, w, h, radius, fill = '#18253dee') => {
    ctx.save();
    roundRect(ctx, x + .5, y + .5, w - 1, h - 1, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = '#637896';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  };
  // HUD plates: idle/off = palette ink rgba(20,16,40,a), active = palette deep rgba(27,42,107,a) (UI style pass 16.11).
  // One HUD gold: boss arrow, banner, dash ring, evolved/fused slot edges and the item slot all use C.yellow (UI style pass 16.11).
  const calm = () => G.Settings.get('calm');
  const hpColor = f => f > 0.5 ? '#5fe08a' : f > 0.25 ? C.yellow : '#ff5f6d';

  // Rectangle with 2 px pixel cuts at the corners instead of rounding.
  function chamfer(ctx, x, y, w, h, c = 2) {
    ctx.beginPath();
    ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + c); ctx.lineTo(x + w, y + h - c);
    ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h); ctx.lineTo(x, y + h - c); ctx.lineTo(x, y + c);
    ctx.closePath();
  }
  // Filled pixel-corner plaque with the 2 px outline.
  function plaque(ctx, x, y, w, h, fill) {
    chamfer(ctx, x - 2, y - 2, w + 4, h + 4, 3); ctx.fillStyle = C.ink; ctx.fill();
    chamfer(ctx, x, y, w, h, 2); ctx.fillStyle = fill; ctx.fill();
  }
  // Parallelogram slanted 3 px per 10 px of height.
  function slant(ctx, x, y, w, h) {
    const k = Math.round(h * 0.3);
    ctx.beginPath();
    ctx.moveTo(x + k, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - k, y + h); ctx.lineTo(x, y + h);
    ctx.closePath();
  }

  /* Damage trail shared by the HUD bars and the bar under the hero (wave 2): the lost part stays white and flickers for
     TRAIL_HOLD ms, then shrinks to the new value over TRAIL_FADE ms with an ease-out. A hit during the hold keeps the
     larger trail. The calm setting shows no trail. state is any object kept between frames; returns the trail fraction,
     the trail opacity (flash) and the bar opacity. Only arithmetic per frame: no allocation besides the result. */
  const TRAIL_HOLD = 300, TRAIL_FADE = 450, TRAIL_BLINK = 70;
  function hpTrail(state, frac, now = performance.now()) {
    if (state.f === undefined) { state.f = frac; state.from = frac; state.at = -1e9; state.hit = -1e9; }
    if (frac < state.f - 1e-6) { state.from = Math.max(state.f, trailOf(state, now)); state.at = now; state.hit = now; }
    state.f = frac;
    const quiet = calm(), trail = quiet ? frac : Math.max(frac, trailOf(state, now)), dt = now - state.at;
    const flash = !quiet && dt >= 0 && dt < TRAIL_HOLD && Math.floor(dt / TRAIL_BLINK) % 2 ? 0.45 : 1;
    // Full health fades the bar; a hit keeps it bright for 2 s.
    const alpha = frac >= 0.999 && now - state.hit > 2000 ? 0.35 : 1;
    return { trail, flash, alpha };
  }
  function trailOf(state, now) {
    const t = now - state.at;
    if (t < TRAIL_HOLD) return state.from;
    const k = G.U.clamp((t - TRAIL_HOLD) / TRAIL_FADE, 0, 1), e = 1 - (1 - k) * (1 - k);
    return state.from + (state.f - state.from) * e;
  }

  const CLEAR_TRAIL_MS = 300;
  let fieldHp = new WeakMap(), bossHp = new WeakMap();
  let reducedMotion;
  G.Settings?.on?.(key => {
    if (G.HP_STYLE_ENABLED === true && (key === 'hpStyle' || key === 'potato' || key === 'reduceMotion')) {
      fieldHp = new WeakMap();
      bossHp = new WeakMap();
    }
  });

  function usesClearBar(target) {
    if (G.HP_STYLE_ENABLED !== true) return false;
    if (!G.Settings.clearHpBars() || G.Game?.duel || G.Judgment?.active || target.judge) return false;
    // The co-op guest receives the boss bit without the Mega classification.
    return !target.boss || !(target.legend || target.mega || G.Rift?.inArena || (G.Coop?.active && !G.Coop.isHost));
  }

  function clearTrail(samples, target, fraction) {
    reducedMotion ??= globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (G.Settings.get('reduceMotion') || reducedMotion?.matches) {
      samples.delete(target);
      return fraction;
    }
    const now = performance.now();
    let sample = samples.get(target);
    if (!sample) {
      sample = { fraction, from: fraction, at: now, seen: now };
      samples.set(target, sample);
      return fraction;
    }
    let trail = sample.fraction + (sample.from - sample.fraction) * Math.max(0, 1 - (now - sample.at) / CLEAR_TRAIL_MS);
    if (fraction > sample.fraction || now - sample.seen >= CLEAR_TRAIL_MS) {
      trail = sample.from = fraction;
    } else if (fraction < sample.fraction) {
      sample.from = trail;
      sample.at = now;
    }
    sample.fraction = fraction;
    sample.seen = now;
    return Math.max(fraction, trail);
  }

  function clearBar(ctx, x, y, w, h, line, fraction, color, trail) {
    const fillStyle = ctx.fillStyle;
    ctx.fillStyle = C.ink;
    ctx.fillRect(x - line, y - line, w + 2 * line, h + 2 * line);
    ctx.fillStyle = C.deep;
    ctx.fillRect(x, y, w, h);
    if (fraction > 0) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w * fraction, h);
    }
    // The centered stripe distinguishes recent damage from solid health by shape as well as color.
    if (trail > fraction) {
      ctx.fillStyle = C.white;
      ctx.fillRect(x + w * fraction, y + h / 4, w * (trail - fraction), h / 2);
    }
    ctx.fillStyle = fillStyle;
  }

  /* Slanted bar: outline, dark track, white trail, value fill and optional 10% ticks. */
  function slantBar(ctx, x, y, w, h, frac, col, o = {}) {
    const line = o.line ?? 2;
    slant(ctx, x - line, y - line, w + line * 2, h + line * 2); ctx.fillStyle = C.ink; ctx.fill();
    ctx.save();
    slant(ctx, x, y, w, h); ctx.clip();
    ctx.fillStyle = 'rgba(8,10,30,.85)'; ctx.fillRect(x, y, w, h);
    if (o.trail > frac) { ctx.globalAlpha = o.flash ?? 1; ctx.fillStyle = C.white; ctx.fillRect(x, y, w * G.U.clamp(o.trail, 0, 1), h); ctx.globalAlpha = 1; }
    if (frac > 0) {
      ctx.fillStyle = col; ctx.fillRect(x, y, w * G.U.clamp(frac, 0, 1), h);
      // Top highlight row keeps the fill readable on light regions.
      ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.fillRect(x, y, w * G.U.clamp(frac, 0, 1), Math.max(1, Math.floor(h / 4)));
    }
    if (o.ticks) {
      ctx.fillStyle = 'rgba(20,16,40,.55)';
      const k = h * 0.3, n = o.ticks === true ? 10 : o.ticks;
      for (let i = 1; i < n; i++) {
        const tx = Math.round(x + w * i / n);
        for (let yy = 0; yy < h; yy++) ctx.fillRect(Math.round(tx + k * (1 - yy / h) - k / 2), y + yy, 1, 1);
      }
    }
    ctx.restore();
  }

  // Wave 2: round avatars for the partner and the bosses (circle of diameter s at x, y).
  function circle(ctx, x, y, s) { ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2); }
  const portraits = new Map();let readFailed = false;
  // SpriteCollab portrait at 1:1, cropped from 40 to 36 px and clipped to the round frame in the partner's primary type colour.
  // Falls back to a crop of the Idle frame while the portrait is loading or missing.
  function drawPortrait(ctx,pl,x,y,size) {
    const pt=G.Sprites.portrait(pl.dex,pl.shiny);
    const frame=G.U.TYPE_COLOR[pl.mon.types[0]]||'#8fa3c4';
    circle(ctx,x-4,y-4,size+8);ctx.fillStyle=C.ink;ctx.fill();
    circle(ctx,x-2,y-2,size+4);ctx.fillStyle=frame;ctx.fill();
    ctx.save();circle(ctx,x,y,size);ctx.fillStyle=C.deep;ctx.fill();ctx.clip();
    ctx.imageSmoothingEnabled=false;
    if (pt.ready) {
      const cut=(40-size)/2;
      ctx.drawImage(pt.img,cut,cut,size,size,x,y,size,size);ctx.restore();
      lastPortrait={dex:pl.dex,src:pt.img.src,size};
      return;
    }
    lastPortrait={dex:pl.dex,src:null,size};
    const sheet=G.Sprites.sheet(pl.dex,'Idle',pl.shiny),m=G.Sprites.animMeta(pl.dex,'Idle',pl.shiny);
    if (!sheet?.ready || !m) { ctx.restore(); return; }
    const key=pl.dex+':'+pl.shiny;
    let crop=portraits.get(key);
    if (!crop) {
      const c=document.createElement('canvas');c.width=m.w;c.height=m.h;
      const cx=c.getContext('2d');cx.drawImage(sheet.img,0,0,m.w,m.h,0,0,m.w,m.h);
      // Privacy browsers may refuse canvas reads: then the portrait is the top-centred square of the frame.
      let data=null;
      try{data=cx.getImageData(0,0,m.w,m.h).data;}catch(error){if(!readFailed){readFailed=true;console.error('[HUD] portrait crop without canvas read:',error);}}
      if(data){
        let left=m.w,right=0,top=m.h,bottom=0;
        for(let yy=0;yy<m.h;yy++)for(let xx=0;xx<m.w;xx++)if(data[(yy*m.w+xx)*4+3]>40){left=Math.min(left,xx);right=Math.max(right,xx);top=Math.min(top,yy);bottom=Math.max(bottom,yy);}
        const side=Math.max(1,Math.min(right-left+1,Math.ceil((bottom-top+1)*0.7)));
        crop=[Math.max(0,Math.floor((left+right+1-side)/2)),top,side,side];
      }else{const side=Math.max(1,Math.min(m.w,m.h));crop=[Math.floor((m.w-side)/2),0,side,side];}
      portraits.set(key,crop);
    }
    ctx.drawImage(sheet.img,...crop,x,y,size,size);ctx.restore();
  }

  // Returns the edge arrow placement for a world point, or null when it is on screen.
  function edgeArrow(sx, sy, w, h) {
    if (sx >= 0 && sx <= w && sy >= 0 && sy <= h) return null;
    const M = 52, ex = G.U.clamp(sx, M, w - M), ey = G.U.clamp(sy, M + 70, h - M - 80);
    return { x: ex, y: ey, a: Math.atan2(sy - ey, sx - ex) };
  }

  function drawBossArrow(ctx, w, h, pl, boss, cam) {
    const sx = (boss.x - cam.left()) * cam.scale, sy = (boss.y - cam.top()) * cam.scale;
    const at = edgeArrow(sx, sy, w, h);
    if (!at) return;
    // Keep the label clear of the dash button and move slots near the bottom edge.
    at.y = Math.min(at.y, h - 172); at.a = Math.atan2(sy - at.y, sx - at.x);
    const beat = 0.5 + Math.sin(performance.now() / 1000 * 6) * 0.5;
    const ca = Math.cos(at.a), sa = Math.sin(at.a);
    const label = G.L('hud.bossArrow', boss.name.toUpperCase(), Math.round(G.U.dist(pl.x, pl.y, boss.x, boss.y) / 32));
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.globalAlpha = 0.16 + beat * 0.2;
    ctx.fillStyle = C.yellow;
    ctx.beginPath(); ctx.arc(0, 0, 28 + beat * 7, 0, 6.2832); ctx.fill();
    ctx.globalAlpha = 1;
    const tri = (k) => {
      ctx.beginPath();
      ctx.moveTo(ca * 40 * k, sa * 40 * k);
      ctx.lineTo(Math.cos(at.a + 2.45) * 20 * k, Math.sin(at.a + 2.45) * 20 * k);
      ctx.lineTo(Math.cos(at.a - 2.45) * 20 * k, Math.sin(at.a - 2.45) * 20 * k);
      ctx.closePath();
    };
    tri(1.12); ctx.fillStyle = '#2a1600'; ctx.fill();
    tri(1); ctx.fillStyle = beat > 0.5 ? '#fff1b8' : C.yellow; ctx.fill();
    ctx.font = F(800, 12);
    ctx.textAlign = ca > 0.3 ? 'right' : ca < -0.3 ? 'left' : 'center';
    const lx = -ca * 34, ly = -sa * 30 + 4;
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.85)';
    ctx.strokeText(label, lx, ly);
    ctx.fillStyle = '#ffe58a';
    ctx.fillText(label, lx, ly);
    const textW = ctx.measureText(label).width;
    ctx.restore();
    const labelX = at.x + lx - (ca > 0.3 ? textW : ca < -0.3 ? 0 : textW / 2);
    const left = Math.min(at.x - 46, labelX - 3), top = Math.min(at.y - 46, at.y + ly - 16);
    lastBossArrow = { x: at.x, y: at.y, label, rect: { x: left, y: top,
      width: Math.max(at.x + 46, labelX + textW + 3) - left,
      height: Math.max(at.y + 46, at.y + ly + 4) - top } };
  }
  let lastBossArrow = null, lastPortrait = null, lastDash = null, lastSlots = null;

  // Layout shared by the HUD parts in one frame. row is the line under the partner panel for held items
  // (hud-eco.js, patch 1.1) and buffs; top.y is where the line under the timer ends.
  const lay = { panel: { x: 8, y: 8, w: 0, h: 0 }, row: { x: 52, y: 0, h: 20 }, top: { y: 0 }, boss: null };
  const panelState = { hp: {}, level: 0, flashAt: -1e9 };

  const WIDE_MIN = 1024, TOP_SCALE = 1.35;
  function scaleLayout(k) {
    const m = o => { if (o) for (const key of Object.keys(o)) if (typeof o[key] === 'number') o[key] = Math.round(o[key] * k); };
    m(lay.panel); m(lay.row); m(lay.top); m(lay.clock);
    lay.clockX = Math.round(lay.clockX * k); lay.clockRight = Math.round(lay.clockRight * k);
    lay.scale = k;
  }
  function draw(ctx, w, h, pl, st) {
    lastBossArrow = null;
    lay.scale = 1;
    lay.mode = null;
    lay.status = null;
    lay.clock = null;
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    G.Touch.clearButtons();
    const touch = G.Touch.active;
    const cam = G.Camera;
    const boss = G.HudEco ? G.HudEco.boss(pl) : G.EnemyMgr.all().find(e => e.boss && !e.dead);   // 1.1: nearest, Mega first.

    // rc-1.1b: on wide screens (>= 1024 px) the top group (partner panel, items, buffs, clock, gold and dust line) is drawn
    // TOP_SCALE times larger; phones keep 1. The layout is converted back to screen pixels for everything drawn after it.
    // 1.1a: the interface size setting scales the top group too (1 with Auto); on narrow screens a larger size is capped so
    // the partner panel, clock and minimap never meet.
    const hs = G.Settings.hudScale ? G.Settings.hudScale() : 1;
    let k = (w >= WIDE_MIN ? TOP_SCALE : 1) * hs;
    if (w < WIDE_MIN && hs > 1) k = Math.min(k, w <= 430 ? 1.08 : w <= 600 ? 1.15 : 1.22);
    ctx.save(); ctx.scale(k, k);
    const safe = G.UI_V2_ENABLED === true && touch ? G.Touch.safeArea() : null;
    const hudOrigin = safe ? G.TG?.hudOrigin() : null;
    const safeLeft = safe ? Math.max(0, safe.left - (hudOrigin?.x ?? 0)) / k : 0;
    if (safe) ctx.translate(safeLeft, Math.max(0, safe.top - (hudOrigin?.y ?? 0)) / k);
    drawPartnerPanel(ctx, pl);
    G.MasteryUI.drawHud(ctx, pl);           // 1.6: partner stars on the partner panel.
    if (safe) {
      ctx.translate(-safeLeft, 0);
      lay.panel.x += safeLeft;
      lay.panel.right += safeLeft;
      lay.row.x += safeLeft;
    }
    // Unified top band (js/ui/hud-band.js, flag default OFF): the top-right corner belongs to the pause button that is
    // drawn later in drawTouchPause (40 px button at w - 52 - safe right, plus its 8 px hit pad), so on touch screens the
    // timer must stop before it; without touch the band ends at the partner panel's own screen inset (null).
    const bandRight = touch ? (w - 52 - Math.min(44, G.Touch.safeArea().right) - 8) / k : null;
    drawClock(ctx, w / k, pl, st, bandRight);
    // The Pokeball price sits right under the clock line, so it is drawn after the clock with this frame's layout;
    // held items (patch 1.1) start at lay.row.x and stop short of it; buffs follow them. When the timer took its own line
    // in the unified band, the items row ends left of it instead of running under the plaque.
    const priceLeft = G.HudEco.price(ctx, w / k, pl, F);
    G.HudEco.items(ctx, w / k, pl, F, lay.clock && lay.clock.own ? Math.min(priceLeft, lay.clock.x) : priceLeft);
    drawBuffs(ctx, pl);
    ctx.restore();
    if (safe) {
      for (const rect of [lay.panel, lay.row, lay.clock, lay.top]) rect.y += safe.top / k;
    }
    if (k !== 1) scaleLayout(k);
    drawModeMarker(ctx, pl);
    // While the solo Mega scene presents (owner 05.11, C6), world arrows and labels stay hidden so none of them lands on
    // the scene title; they come back after Continue.
    const megaScene = !!G.MegaSequence?.presenting?.(pl);
    if (!megaScene) G.HudEco.arrows(ctx, w, h, pl, F);
    drawWeather(ctx, w, touch);
    G.HudMap.draw(ctx, w, h, pl);
    G.KoMegaUI?.draw(ctx, w, h, pl);   // KO-Mega meter under the minimap (drawn before the boss bar, whose fallback clears it).
    if (boss) drawBossBar(ctx, w, boss);
    if (!megaScene) drawShinyArrows(ctx, w, h, cam);
    if (G.Coop.active) drawCoop(ctx, w, h, pl, lay.panel.x, lay.row.y + lay.row.h + 4);
    if (!megaScene) drawRift(ctx, w, h, pl, cam);
    // Off-screen bosses get an edge arrow with their name and distance.
    if (boss && !megaScene) drawBossArrow(ctx, w, h, pl, boss, cam);
    // Unified HUD (default OFF, js/ui/unified-ui.js): the one read of the flag. ON, the contextual captions of the modes that exist share ONE status row at the old Rift caption anchor.
    const unified = !!(G.UnifiedUI && G.UnifiedUI.enabled());
    const rowAt = () => (boss ? lay.boss.bottom : lay.top.y) + 14;
    if (G.Rift.inArena) {
      const rowY = rowAt();
      if (unified) drawStatusRow(ctx, w, rowY);
      else {
        ctx.textAlign = 'center';
        ctx.font = F(800, 12);
        ctx.fillStyle = '#d9c2ff';
        ctx.fillText(G.L('ui.959f688746') + G.U.mmss(G.Rift.timeLeft), w / 2, rowY);
      }
    } else if (unified && coopDownCount()) drawStatusRow(ctx, w, rowAt());   // no arena: the row exists only while co-op has downed mates
    // Event countdowns and arrows point to lost creatures, markers and thieves.
    if (!megaScene) G.Events.drawHud(ctx, w, h, pl, F);
    drawRiftNotice(ctx, w, h);
    drawBanner(ctx, w, h);
    drawDash(ctx, w, h, pl, touch);
    drawSlots(ctx, w, h, pl, touch);
    if (G.ChatHud) G.ChatHud.draw(ctx, w, h, pl);   // chat dock and online plate (js/ui/chat-hud.js); nothing while chat is off
    drawTouchPause(ctx, w, touch);
    drawHint(ctx, w, h, st, touch, pl);
    ctx.restore();
  }

  /* Partner panel "Wave": round portrait with a level badge, name, slanted health bar with 10% ticks, numbers beside it and a thin experience bar. */
  function drawPartnerPanel(ctx, pl) {
    const P = 36, x0 = 10, y0 = 10, now = performance.now();
    const tx = x0 + P + 10, bwid = 150;
    const hpText = G.Settings.get('hpText') || 'both';
    const nums = Math.min(Math.ceil(pl.hp), Math.round(pl.maxHp)) + '/' + Math.round(pl.maxHp);
    if (G.UI_V2_ENABLED === true) {
      ctx.font = F(800, 10);
      const end = tx + bwid + (hpText === 'both' ? 6 + Math.ceil(ctx.measureText(nums).width) : 0);
      v2Plate(ctx, x0 - 5, y0 - 5, end - x0 + 13, P + 12, 12);
    }
    if (pl.level > panelState.level && panelState.level > 0) panelState.flashAt = now;
    panelState.level = pl.level;
    drawPortrait(ctx, pl, x0, y0, P);
    // Level-up flash over the portrait.
    const fl = 1 - (now - panelState.flashAt) / 500;
    if (fl > 0 && !calm()) { ctx.save(); ctx.globalAlpha = fl * 0.8; circle(ctx, x0 - 2, y0 - 2, P + 4); ctx.fillStyle = C.white; ctx.fill(); ctx.restore(); }
    // Level badge in the lower-right corner of the portrait.
    ctx.font = F(800, 10);
    const lv = String(pl.level), bw = Math.max(14, Math.ceil(ctx.measureText(lv).width) + 6), bx = x0 + P - bw + 6, by = y0 + P - 8;
    plaque(ctx, bx, by, bw, 12, C.yellow);
    ctx.fillStyle = C.ink; ctx.textAlign = 'center';
    ctx.fillText(lv, bx + bw / 2, by + 10);

    ctx.textAlign = 'left';
    ctx.font = F(800, 12);
    ctx.lineWidth = 3; ctx.strokeStyle = C.ink; ctx.lineJoin = 'round';
    ctx.strokeText(pl.mon.name, tx, y0 + 9);
    ctx.fillStyle = C.white;
    ctx.fillText(pl.mon.name, tx, y0 + 9);

    const f = G.U.clamp(pl.hp / pl.maxHp, 0, 1), tr = hpTrail(panelState.hp, f);
    // 1.1a: Settings > HP display: both (bar and numbers), bar only, or numbers only (large, where the bar was).
    if (hpText !== 'num') {
      if (G.UI_V2_ENABLED === true) {
        bar(ctx, tx, y0 + 14, bwid, 9, f, hpColor(f), '#0e172c');
        if (tr.trail > f) {
          ctx.save();
          roundRect(ctx, tx, y0 + 14, bwid, 9, 4.5);
          ctx.clip();
          ctx.globalAlpha = tr.flash;
          ctx.fillStyle = C.white;
          ctx.fillRect(tx + bwid * f, y0 + 14, bwid * (tr.trail - f), 9);
          ctx.restore();
        }
      } else slantBar(ctx, tx, y0 + 14, bwid, 10, f, hpColor(f), { trail: tr.trail, flash: tr.flash, ticks: true });
    }
    let numsRight = tx + bwid;
    if (hpText === 'both') {
      ctx.font = F(800, 10);
      numsRight = tx + bwid + 6 + Math.ceil(ctx.measureText(nums).width);
      ctx.strokeText(nums, tx + bwid + 6, y0 + 23);
      ctx.fillStyle = C.white; ctx.fillText(nums, tx + bwid + 6, y0 + 23);
    } else if (hpText === 'num') {
      ctx.font = F(800, 13);
      ctx.strokeText(nums, tx, y0 + 25);
      ctx.fillStyle = hpColor(f); ctx.fillText(nums, tx, y0 + 25);
    }
    if (!G.Game.localExtractionActive) {
      if (G.UI_V2_ENABLED === true) bar(ctx, tx, y0 + 29, bwid, 4, pl.xp / pl.xpNext, C.wave, '#0e172c');
      else slantBar(ctx, tx, y0 + 28, bwid, 3, pl.xp / pl.xpNext, C.wave, { line: 1 });
    }

    lay.panel = { x: x0, y: y0, w: tx + bwid - x0, h: P, right: numsRight };
    lay.row = { x: tx, y: y0 + P + 6, h: 20 };
  }

  /* Unified HUD status row: ONE plaque at the place of the Rift arena caption (centred, y is its text baseline: under the boss bar when one is shown, else under the timer). It carries the existing Rift timer text
     and, in co-op, the existing DOWN word with the number of downed mates, joined by a dot; each part appears only while its state exists, and nothing else is hidden or moved (the per-mate DOWN marks, boss bar,
     arrows and notices are drawn exactly as before). The rect is kept in lay.status for the browser evidence. */
  function coopDownCount() {
    return G.Coop && G.Coop.active ? (G.Coop.mates || []).filter(m => m.connected && m.pl && m.pl.dead).length : 0;
  }
  function drawStatusRow(ctx, w, y) {
    const parts = G.Rift.inArena ? [G.L('ui.959f688746') + G.U.mmss(G.Rift.timeLeft)] : [];
    const down = coopDownCount();
    if (down) parts.push(G.L('ui.8f62daf993') + ' ' + down);
    const text = parts.join('  ·  ');
    ctx.font = F(800, 12);
    const tw = Math.ceil(ctx.measureText(text).width), pw = tw + 16, px = Math.round((w - pw) / 2), py = y - 13;
    plaque(ctx, px, py, pw, 18, 'rgba(27,42,107,.8)');
    ctx.textAlign = 'center'; ctx.fillStyle = '#d9c2ff';
    ctx.fillText(text, w / 2, y);
    lay.status = { x: px, y: py, w: pw, h: 18, baseline: y, parts: parts.slice() };
  }

  /* Mega mode is a separate unranked run, not the ordinary Mega activation at 25:00: a small plaque under the partner
     panel names it for the whole run. Ordinary runs, co-op and duels never draw it. Its rect is kept in the layout for
     the browser evidence, like the other HUD geometry. */
  function drawModeMarker(ctx, pl) {
    if (!pl || !G.MegaMode?.isPlayer?.(pl)) return;
    const txt = G.I18n.upper(G.L('megaMode.hud'));
    ctx.font = F(800, 9);
    ctx.textAlign = 'left';
    const w = Math.ceil(ctx.measureText(txt).width) + 14;
    const y = lay.row.y + lay.row.h + 10;
    plaque(ctx, 10, y, w, 14, 'rgba(27,42,107,.9)');
    ctx.fillStyle = C.yellow;
    ctx.fillText(txt, 17, y + 10);
    lay.mode = { x: 10, y, w, h: 14, text: txt };
  }

  /* Buffs and the altar power share the line under the panel with held items. */  function drawBuffs(ctx, pl) {
    const COL = { atk: '#ff6b4d', spd: '#7fe0ff', def: '#b0b8c8', regen: '#5fe08a' };
    const LBL = { atk: G.L('ui.1fa86c7dc3'), spd: G.L('ui.0bbe74b41d'), def: G.L('ui.6dae29c06c'), regen: G.L('ui.e8314c7985') };
    const y = lay.row.y + 3;
    const chip = (txt, col) => {
      ctx.font = F(800, 9);
      const tw = Math.ceil(ctx.measureText(txt).width) + 12;
      plaque(ctx, lay.row.x, y, tw, 13, 'rgba(27,42,107,.85)');
      ctx.fillStyle = col; ctx.textAlign = 'left';
      ctx.fillText(txt, lay.row.x + 6, y + 10);
      lay.row.x += tw + 7;
    };
    for (const k in pl.buffs) {
      const b = pl.buffs[k];
      if (b.n > 0) chip(LBL[k] + ' ×' + b.n, COL[k]);
    }
    if (pl.power) chip(G.I18n.upper(pl.power.def.name) + ' ' + Math.ceil(pl.power.t) + 's', pl.power.def.color);
  }

  // 12 px wave mark drawn in 2 px blocks.
  const WAVE = ['..##..', '.#..#.', '#..##.', '#.#...', '##..##', '######'];
  function waveIcon(ctx, x, y) {
    WAVE.forEach((row, r) => { for (let c = 0; c < 6; c++) if (row[c] === '#') { ctx.fillStyle = r < 2 ? C.white : C.wave; ctx.fillRect(x + c * 2, y + r * 2, 2, 2); } });
  }

  /* Timer in a pixel-corner plaque, then region, defeated and coins as icons. Patch 1.1 adds the Poké Ball price on the next 14 px.
     bandRight (null when the unified flag is off, js/ui/hud-band.js): the unified top band places the same plaque, centred
     between the HP/level panel and the band's right limit, or on the free line under the top-left block when the room is
     narrower than the plaque; the boss bar and the status row then follow under the plaque's block as before. */
  function drawClock(ctx, w, pl, st, bandRight) {
    ctx.font = F(800, 24);
    const t = G.U.mmss(st.time), tw = Math.ceil(ctx.measureText(t).width);
    const pw = tw + 30;
    // js/ui/hud-band.js is optional: without it, or with the flag off, this placement is exactly the old one.
    const at = G.HudBand ? G.HudBand.timer(w, pw, lay.panel, bandRight) : null;
    const band = at && typeof at.x === 'number' && typeof at.own === 'boolean' ? at : null;
    // Centred, but never over the partner panel: on narrow screens (360 px upright, 568 px across) it moves right.
    const x = band ? band.x : Math.round(Math.max(w / 2 - pw / 2, (lay.panel.right || 0) + 10)), y = band && band.own ? lay.row.y : 8;
    if (G.UI_V2_ENABLED === true) v2Plate(ctx, x, y, pw, 28, 10);
    else plaque(ctx, x, y, pw, 28, 'rgba(27,42,107,.8)');
    lay.clockX = x; lay.clockRight = x + pw; lay.clock = { x, y, w: pw, h: 28, own: !!(band && band.own) };
    waveIcon(ctx, x + 7, y + 8);
    ctx.textAlign = 'left'; ctx.fillStyle = C.white;
    ctx.fillText(t, x + 23, y + 23);

    // Region · star kills · coin coins, centred as one line. On its own line the plaque is below the panel, so the line
    // keeps clear of the screen insets only; beside the panel it keeps clear of the health numbers as before.
    const region = G.I18n.upper(G.World.biomeName()), kills = String(pl.kills), coins = String(pl.coins);
    ctx.font = F(700, 10);
    const rw = ctx.measureText(region).width, kw = ctx.measureText(kills).width, cw = ctx.measureText(coins).width;
    const total = rw + 10 + 12 + 3 + kw + 10 + 12 + 3 + cw;
    const own = !!(band && band.own);
    let lx;
    if (own) lx = Math.round(G.U.clamp(x + pw / 2 - total / 2, lay.panel.x, Math.max(lay.panel.x, w - total - lay.panel.x)));
    else lx = Math.round(G.U.clamp(x + pw / 2 - total / 2, (lay.panel.right || 0) + 6, w - total - 6));
    const ly = y + 28 + 15;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(20,16,40,.85)'; ctx.lineJoin = 'round';
    const word = (s2, col) => { ctx.strokeText(s2, lx, ly); ctx.fillStyle = col; ctx.fillText(s2, lx, ly); lx += ctx.measureText(s2).width; };
    word(region, '#b9cbf0'); lx += 10;
    G.Icons.draw(ctx, 'star', lx, ly - 10, 12); lx += 15;
    word(kills, C.white); lx += 10;
    G.Icons.draw(ctx, 'coin', lx, ly - 10, 12); lx += 15;
    word(coins, C.yellow);
    // 14 px kept free under this line for patch 1.1.
    lay.top = { y: ly + 4 + 14 };
  }

  function drawWeather(ctx, w, touch) {
    const wx = G.Weather.current;
    if (wx) {
      ctx.font = F(800, 11);
      ctx.textAlign = 'left';
      const txt = G.I18n.upper(wx.name) + ' · ' + Math.ceil(wx.left) + 's';
      const tw = ctx.measureText(txt).width + 40;
      // When the clock has been pushed right (narrow screens), the weather plaque goes under the top line instead.
      const x0 = w - tw - 16 - (touch ? 56 : 0), y0 = x0 < (lay.clockRight || 0) + 8 ? lay.top.y + 4 : 14;
      roundRect(ctx, x0, y0, tw, 26, 9);
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fill();
      G.Icons.draw(ctx, wx.icon, x0 + 6, y0 + 3, 20);
      ctx.fillStyle = wx.color;
      ctx.fillText(txt, x0 + 32, y0 + 17);
    }

  }

  /* Boss bar (wave 2): a round 30 px portrait on the left; above the bar the name with a BOSS tag and the HP numbers
     (hidden with Settings > HP display = bar only); a slanted bar with 10 segments and the flickering damage trail. */
  const BOSS_SEGMENTS = 10;
  function drawBossBar(ctx, w, boss) {
    const P = 30, bw = Math.min(520, w - 80);
    let x = Math.round((w - bw) / 2) + Math.round(P / 2) + 6, y = lay.top.y + 18, barW = bw - P;
    // Narrow screens: the bar keeps clear of the minimap, left-aligned beside it, or below it when too little room is left.
    const map = G.HudMap && G.HudMap.rect;
    if (map && y - 26 < map.y + map.size && y + 14 > map.y && x + barW > map.x - 8) {
      const left = 12, room = map.x - 8 - left - P - 10;
      if (room >= 180) { x = left + P + 10; barW = room; } else y = Math.round((G.KoMegaUI?.rect?.anchor === 'minimap' ? G.KoMegaUI.rect.bottom + 4 : map.y + map.size) + 30);
    }
    const ax = x - P - 10, ay = y - 9;
    const pt = G.Sprites.portrait(boss.dex, boss.shiny);
    circle(ctx, ax - 3, ay - 3, P + 6); ctx.fillStyle = C.ink; ctx.fill();
    circle(ctx, ax - 1, ay - 1, P + 2); ctx.fillStyle = C.yellow; ctx.fill();
    ctx.save(); circle(ctx, ax, ay, P); ctx.fillStyle = C.deep; ctx.fill(); ctx.clip();
    if (pt.ready) { ctx.imageSmoothingEnabled = false; ctx.drawImage(pt.img, 4, 4, 32, 32, ax, ay, P, P); }
    ctx.restore();
    const f = G.U.clamp(boss.hp / boss.maxHp, 0, 1);
    if (usesClearBar(boss)) {
      clearBar(ctx, x, y, barW, 12, 2, f, C.yellow, clearTrail(bossHp, boss, f));
    } else {
      const tr = hpTrail(boss.__hpTrail || (boss.__hpTrail = {}), f);
      slantBar(ctx, x, y, barW, 12, f, C.yellow, { trail: tr.trail, flash: tr.flash, ticks: BOSS_SEGMENTS });
    }
    // Name and tag on the left, numbers on the right, both just above the bar.
    ctx.lineWidth = 3; ctx.strokeStyle = C.ink; ctx.lineJoin = 'round'; ctx.textAlign = 'left';
    // The map legend already carries "Boss" in every catalog; the tag shows it in upper case.
    const tag = G.L('life.map.k.boss').toLocaleUpperCase(G.I18n?.locale?.()), ty = y - 4;
    ctx.font = F(800, 9);
    const tagW = Math.ceil(ctx.measureText(tag).width) + 8;
    plaque(ctx, x, ty - 10, tagW, 11, '#ff5f6d');
    ctx.fillStyle = C.white; ctx.fillText(tag, x + 4, ty - 1);
    const showNums = (G.Settings.get('hpText') || 'both') !== 'bar';
    const nums = showNums ? Math.min(Math.ceil(boss.hp), Math.round(boss.maxHp)).toLocaleString(G.I18n?.locale?.()) + ' / ' + Math.round(boss.maxHp).toLocaleString(G.I18n?.locale?.()) : '';
    ctx.font = F(800, 10);
    const numsW = nums ? Math.ceil(ctx.measureText(nums).width) : 0, nameX = x + tagW + 8;
    let name = boss.name.toUpperCase();
    ctx.font = F(800, 11);
    // Long names give way to the numbers rather than overlapping them.
    const room = x + barW - numsW - 10 - nameX;
    while (name.length > 1 && ctx.measureText(name).width > room) name = name.slice(0, -2) + '…';
    ctx.strokeText(name, nameX, ty); ctx.fillStyle = C.white; ctx.fillText(name, nameX, ty);
    if (nums) {
      ctx.font = F(800, 10); ctx.textAlign = 'right';
      ctx.strokeText(nums, x + barW, ty); ctx.fillStyle = C.white; ctx.fillText(nums, x + barW, ty);
      ctx.textAlign = 'left';
    }
    lay.boss = { bottom: y + 18, x: ax, y: ty - 12, right: x + barW, bar: { x, y, w: barW, h: 12 } };
  }

  function drawShinyArrows(ctx, w, h, cam) {
    const pulse = 0.6 + Math.sin(performance.now() / 160) * 0.4;
    for (const e of G.EnemyMgr.shinies()) {
      const sx = (e.x - cam.left()) * cam.scale, sy = (e.y - cam.top()) * cam.scale;
      if (sx > 0 && sx < w && sy > 0 && sy < h) continue;
      const M = 34;
      const ex = G.U.clamp(sx, M, w - M), ey = G.U.clamp(sy, M + 60, h - M - 70);
      const a = Math.atan2(sy - ey, sx - ex);
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.translate(ex, ey);
      ctx.fillStyle = '#9ae6ff';
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 24, Math.sin(a) * 24);
      ctx.lineTo(Math.cos(a + 2.5) * 12, Math.sin(a + 2.5) * 12);
      ctx.lineTo(Math.cos(a - 2.5) * 12, Math.sin(a - 2.5) * 12);
      ctx.fill();
      ctx.globalAlpha = 1;
      G.Icons.draw(ctx, 'shiny', -12, -12, 24);
      ctx.restore();
    }

  }

  function drawRift(ctx, w, h, pl, cam) {
    // Rifts show an edge arrow while off-screen and a bouncing arrow when visible;
    // inside the arena, show the remaining encounter time.
    const rift = G.Rift.rift;
    if (rift) {
      const sx = (rift.x - cam.left()) * cam.scale, sy = (rift.y - 40 - cam.top()) * cam.scale;
      const now = performance.now() / 1000, beat = 0.5 + Math.sin(now * 7) * 0.5;
      const label = G.L('ui.959f688746') + Math.round(G.U.dist(pl.x, pl.y, rift.x, rift.y) / 32) + G.L('text.4a4807e2cb') + Math.ceil(rift.ttl) + G.L('text.06d1d860e2');
      const off = sx < 0 || sx > w || sy < 0 || sy > h;
      ctx.save();
      if (off) {
        const M = 52, ex = G.U.clamp(sx, M, w - M), ey = G.U.clamp(sy, M + 70, h - M - 80);
        const a = Math.atan2(sy - ey, sx - ex), ca = Math.cos(a), sa = Math.sin(a);
        ctx.translate(ex, ey);
        // Pulsing halo.
        ctx.globalAlpha = 0.18 + beat * 0.22;
        ctx.fillStyle = '#b48aff';
        ctx.beginPath(); ctx.arc(0, 0, 30 + beat * 8, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = 1;
        const tri = (k) => {
          ctx.beginPath();
          ctx.moveTo(ca * 40 * k, sa * 40 * k);
          ctx.lineTo(Math.cos(a + 2.45) * 20 * k, Math.sin(a + 2.45) * 20 * k);
          ctx.lineTo(Math.cos(a - 2.45) * 20 * k, Math.sin(a - 2.45) * 20 * k);
          ctx.closePath();
        };
        tri(1.12); ctx.fillStyle = '#1a0b33'; ctx.fill();
        tri(1); ctx.fillStyle = beat > 0.5 ? '#e2d0ff' : '#a06bff'; ctx.fill();
        ctx.font = F(800, 12);
        ctx.textAlign = ca > 0.3 ? 'right' : ca < -0.3 ? 'left' : 'center';
        const lx = -ca * 34, ly = -sa * 30 + 4;
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.85)';
        ctx.strokeText(label, lx, ly);
        ctx.fillStyle = '#e2d0ff';
        ctx.fillText(label, lx, ly);
      } else {
        // Bouncing downward arrow above a visible rift.
        const by = sy - 46 - Math.abs(Math.sin(now * 4)) * 10;
        ctx.translate(sx, by);
        ctx.beginPath(); ctx.moveTo(-15, -12); ctx.lineTo(15, -12); ctx.lineTo(0, 8); ctx.closePath();
        ctx.lineWidth = 4; ctx.strokeStyle = '#1a0b33'; ctx.stroke();
        ctx.fillStyle = beat > 0.5 ? '#e2d0ff' : '#a06bff'; ctx.fill();
        ctx.font = F(800, 11); ctx.textAlign = 'center';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.85)';
        const l2 = G.L('ui.959f688746') + Math.ceil(rift.ttl) + G.L('text.06d1d860e2');
        ctx.strokeText(l2, 0, -18); ctx.fillStyle = '#e2d0ff'; ctx.fillText(l2, 0, -18);
      }
      ctx.restore();
    }
  }

  function drawRiftNotice(ctx, w, h) {
    const rift = G.Rift.rift;
    // A rift-opening notice has its own layer so other notices do not hide it.
    if (rift && rift.t < 4.5) {
      const a = Math.min(1, rift.t * 4, (4.5 - rift.t) * 2), pop = 1 + Math.max(0, 0.25 - rift.t) * 1.6;
      const y0 = h * 0.2;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(w / 2, y0); ctx.scale(pop, pop);
      ctx.font = F(800, 20);
      const t1 = G.L('ui.985237ee1f'), t2 = G.L('ui.2a0c885c08');
      const bw = Math.min(w - 24, Math.max(ctx.measureText(t1).width, (ctx.font = F(700, 11), ctx.measureText(t2).width)) + 36);
      roundRect(ctx, -bw / 2, -26, bw, 52, 10);
      ctx.fillStyle = 'rgba(26,11,51,.88)'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#b48aff'; ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = F(800, 20); ctx.fillStyle = '#e2d0ff'; ctx.fillText(t1, 0, -2);
      ctx.font = F(700, 11); ctx.fillStyle = '#c9b0ff'; ctx.fillText(t2, 0, 16);
      ctx.restore();
    }

  }

  function drawBanner(ctx, w, h) {
    const ban = G.Spawner.banner();
    if (ban) {
      const a = Math.min(1, ban.t * 1.6);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = F(800, 22);
      ctx.fillStyle = C.yellow;
      ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 4;
      // The banner starts at the centre; where its line would run under the minimap or the KO-Mega meter (narrow phone frames)
      // it moves left, and is drawn smaller if it still does not fit, so it never covers them.
      const by = h * 0.3;
      let bx = w / 2, limit = w - 8;
      const meter = G.KoMegaUI?.rect;
      if (meter) {
        const tw = ctx.measureText(ban.text).width;
        let left = w / 2 - tw / 2;
        for (const r of [G.HudMap?.rect && { x: G.HudMap.rect.x, y: G.HudMap.rect.y, h: G.HudMap.rect.size }, meter]) {
          if (r && by + 6 > r.y - 2 && by - 22 < r.y + r.h + 2) limit = Math.min(limit, r.x - 10);
        }
        if (left + tw > limit) left = Math.max(8, limit - tw);
        if (left + tw > limit) { ctx.font = F(800, Math.max(12, Math.floor(22 * (limit - 8) / tw))); }
        ctx.textAlign = 'left'; bx = left;   // left edge from here; save/restore keeps the caller's alignment
      }
      ctx.strokeText(ban.text, bx, by);
      ctx.fillText(ban.text, bx, by);
      ctx.restore();
    }

  }

  // Pure geometry of the dash action and of the move-slot row, shared by their drawing and by the KO-Mega meter placement.
  function dashShape(w, h, touch) {
    const safe = G.Touch.safeArea();
    return touch ? { x: w - 46 - safe.right, y: h - 112 - safe.bottom, r: 33 } : { x: w - 42 - 20 - safe.right, y: h - 126 - safe.bottom, r: 42 };
  }
  function slotRow(w, h, pl, touch) {
    const S = 54, GAP = 9, n = Math.max(1, pl.slots.length), totalW = n * S + (n - 1) * GAP;
    return { x: (w - totalW) / 2, y: h - S - 18 - (touch ? Math.min(28, G.Touch.safeArea().bottom) : 0), w: totalW, h: S };
  }

  function drawDash(ctx, w, h, pl, touch) {
    if (!touch) {
      // Desktop action target: prominent beside the move slots, with one shared draw/hit geometry.
      const { x, y, r } = dashShape(w, h, false);
      const ready = pl.dashCd <= 0, progress = G.U.clamp(1 - pl.dashCd / G.DASH.cd, 0, 1);
      lastDash = { x, y, r };
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = ready ? 'rgba(27,42,107,.96)' : 'rgba(20,16,40,.9)';
      if (ready) { ctx.shadowColor = C.yellow; ctx.shadowBlur = 12; }
      ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = ready ? C.yellow : C.ink; ctx.lineWidth = 3; ctx.stroke();   // idle ring: palette ink, opaque as before (MAIN 16.11)
      ctx.beginPath(); ctx.arc(x, y, r - 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.strokeStyle = C.yellow; ctx.lineWidth = 4; ctx.stroke();
      ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = F(800, 27);
      ctx.fillText(ready ? '»' : pl.dashCd.toFixed(1), x, y + 1);
      ctx.font = F(700, 12); ctx.fillText(G.L('hud.space'), x, y + 23);
      ctx.restore();
      G.Touch.addButton(x - r, y - r, r * 2, r * 2, () => pl.dash());
      return;
    }
    // Right-edge dash action; same hit path handles touch and mouse.
    // rc-1.1b: 1.3x larger (radius 25 -> 33); the E button (map-objects.js) reads dashGeom() and stays to its left.
    const { x: dashX, y: dashY, r: dashR } = dashShape(w, h, true);
    lastDash={x:dashX,y:dashY,r:dashR};
    ctx.beginPath(); ctx.arc(dashX,dashY,dashR,0,Math.PI*2);
    ctx.fillStyle='rgba(20,16,40,.85)';ctx.fill();
    ctx.beginPath();ctx.arc(dashX,dashY,dashR,-Math.PI/2,-Math.PI/2+Math.PI*2*(1-pl.dashCd/G.DASH.cd));
    ctx.strokeStyle=C.yellow;ctx.lineWidth=4;ctx.stroke();
    ctx.textAlign='center';ctx.fillStyle='#fff';ctx.font=F(800,23);
    ctx.fillText(pl.dashCd>0?pl.dashCd.toFixed(1):'»',dashX,dashY+8);
    ctx.font=F(700,12);ctx.fillText(touch?G.L('ui.68592184c0'):G.L('hud.space'),dashX,dashY+dashR+16);
    G.Touch.addButton(dashX-dashR,dashY-dashR,dashR*2,dashR*2,()=>pl.dash());

  }

  function drawSlots(ctx, w, h, pl, touch) {
    // Move slots.
    const S = 54, GAP = 9;
    const n = Math.max(1, pl.slots.length);
    const totalW = n * S + (n - 1) * GAP;
    let sx = (w - totalW) / 2;
    // Keep touch controls above the iPhone home indicator's unreliable hit area. slotRow() above mirrors this geometry for the KO-Mega meter.
    const sy = h - S - 18 - (touch ? Math.min(28, G.Touch.safeArea().bottom) : 0);
    lastSlots = { x: sx, y: sy, w: totalW, h: S };   // read by js/ui/chat-hud.js to keep the chat button clear of the slots
    const BOND = '#ff8ad8';
    const cdOf = m => m.kind === 'orbit' ? 0 : G.U.clamp(m.t / (m.cd * pl.cdMul), 0, 1);

    for (let i = 0; i < n; i++) {
      const g = pl.slots[i] || [];
      const m = g[0];
      const shown = G.MegaSignatures?.resolve(pl, m) || m;
      const fused = g.length > 1;
      const on = true;
      const x = sx + i * (S + GAP);
      const y = on ? sy - 6 : sy;
      // Touch or click a move icon to activate it.
      const col = shown ? G.U.TYPE_COLOR[shown.type] : '#4a5468';

      // Background.
      roundRect(ctx, x, y, S, S, 12);
      if (G.UI_V2_ENABLED === true) ctx.fillStyle = '#18253dee';
      else ctx.fillStyle = on ? 'rgba(27,42,107,.95)' : 'rgba(20,16,40,.8)';
      ctx.fill();
      ctx.lineWidth = G.UI_V2_ENABLED === true ? 1 : on ? 2.5 : fused || (m && m.evolved) ? 2 : 1.2;
      // Fusion groups use a pink border; evolved moves use gold.
      ctx.strokeStyle = fused ? BOND : m && m.evolved ? C.yellow : on ? col : 'rgba(140,170,210,.22)';
      ctx.stroke();

      if (!m) continue;

      if (fused) {
        // Render fused moves in a2x2grid with independent cooldowns.
        const CELL = 22, P = (S - CELL * 2) / 3;   // fused-cell size; the palette object stays visible here
        g.forEach((gm, k) => {
          const cx = x + P + (k % 2) * (CELL + P), cy = y + P + Math.floor(k / 2) * (CELL + P);
          const display = G.MegaSignatures?.resolve(pl, gm) || gm;
          G.Icons.draw(ctx, display.megaSignature ? 'type:' + display.type : 'move:' + gm.id, cx, cy, CELL);
          const f = cdOf(gm);
          if (f > 0) { ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(cx, cy, CELL, CELL * f); }
          if (gm.evolved) { ctx.strokeStyle = C.yellow; ctx.lineWidth = 1; ctx.strokeRect(cx + 0.5, cy + 0.5, CELL - 1, CELL - 1); }
          // Flash when activated.
          const fl = 1 - (performance.now() - (gm.castAt || 0)) / 180;
          if (fl > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (fl * 0.55).toFixed(2) + ')'; ctx.fillRect(cx, cy, CELL, CELL); }
        });
      } else {
        // Cooldown fill drains upward.
        const cdFrac = cdOf(m);
        if (cdFrac > 0) {
          ctx.save();
          roundRect(ctx, x, y, S, S, 12); ctx.clip();
          ctx.fillStyle = 'rgba(0,0,0,.6)';
          ctx.fillRect(x, y, S, S * cdFrac);
          ctx.restore();
        }

        // Type emblem and behavior-family badge.
        G.Icons.draw(ctx, shown.megaSignature ? 'type:' + shown.type : 'move:' + m.id, x + (S - 32) / 2, y + (S - 32) / 2 - 2, 32);

        // Move-level dots.
        const dots = m.def.maxLvl;
        const dw = 4, dgap = 2;
        const tw = dots * dw + (dots - 1) * dgap;
        for (let d = 0; d < dots; d++) {
          ctx.fillStyle = d < m.lvl ? col : 'rgba(255,255,255,.18)';
          ctx.fillRect(x + (S - tw) / 2 + d * (dw + dgap), y + S - 9, dw, 3);
        }
      }

      // Key label.
      ctx.font = F(800, 9);
      ctx.fillStyle = fused ? BOND : on ? col : 'rgba(180,200,230,.6)';
      ctx.textAlign = 'left';
      G.CastUI.slot(ctx, x, y, S, g, i, pl, fused ? BOND : col);

      // Selected move label, including a fusion's additional-move count.
      if (on) {
        ctx.font = F(700, 10);
        ctx.textAlign = 'center';
        ctx.fillStyle = fused ? BOND : col;
        // Fit the label to the slot pitch so neighbouring labels never overprint
        // (same measure-and-ellipsize approach as the boss bar). Keep the fusion suffix whole.
        const suffix = fused ? ' +' + (g.length - 1) : '';
        const maxW = S + GAP - 2;
        let nm = shown.name;
        while (nm.length > 1 && ctx.measureText(nm + suffix).width > maxW) nm = nm.slice(0, -2) + '…';
        ctx.fillText(nm + suffix, x + S / 2, y - 7);
      }
    }

    // Stored bond waiting for enough unlinked moves.
    if (pl.bonds > 0) {
      const bx = sx + totalW + 12, by = sy + S / 2 - 12;
      G.Icons.draw(ctx, 'bond', bx, by, 24);
      if (pl.bonds > 1) {
        ctx.font = F(800, 10);
        ctx.textAlign = 'left';
        ctx.fillStyle = BOND;
        ctx.fillText('×' + pl.bonds, bx + 25, by + 20);
      }
    }

    // Held item beside the move slots.
    if (!G.HudEco) {
      const ix = sx - S - 18, iy = sy;
      roundRect(ctx, ix, iy, S, S, 12);
      ctx.fillStyle = pl.item ? 'rgba(40,30,10,.9)' : 'rgba(20,16,40,.55)';
      ctx.fill();
      ctx.lineWidth = pl.item ? 2 : 1;
      ctx.strokeStyle = pl.item ? C.yellow : 'rgba(140,170,210,.18)';
      ctx.stroke();
      if (pl.item) {
        G.Icons.draw(ctx, pl.item, ix + (S - 36) / 2, iy + (S - 36) / 2, 36);
        ctx.font = F(700, 9);
        ctx.textAlign = 'center';
        ctx.fillStyle = C.yellow;
        ctx.fillText(G.Items.BY[pl.item].name, ix + S / 2, iy - 6);
      }
    }

  }

  function drawTouchPause(ctx, w, touch) {
    // Touch pause button.
    if (touch) {
      const sa = G.Touch.safeArea();
      const bx = w - 52 - Math.min(44, sa.right), by = 12 + Math.min(20, sa.top), bs = 40;
      roundRect(ctx, bx, by, bs, bs, 10);
      ctx.fillStyle = 'rgba(20,16,40,.7)'; ctx.fill();
      ctx.lineWidth = G.UI_V2_ENABLED === true ? 1 : 2; ctx.strokeStyle = 'rgba(244,248,255,.8)'; ctx.stroke();
      ctx.fillStyle = '#f4f8ff';
      ctx.fillRect(bx + 13, by + 11, 5, 18); ctx.fillRect(bx + 22, by + 11, 5, 18);
      G.Touch.addButton(bx, by, bs, bs, () => G.Game.togglePause(), 8);
    }

  }

  function drawHint(ctx, w, h, st, touch, pl) {
    // Control hint.
    if (st.time < 14) {
      ctx.font = F(600, 10);
      ctx.textAlign = 'center';
      const hint = touch ? G.L('ui.21a49ae8d6') : G.L('ui.06b76b6c82');
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(20,16,40,.85)'; ctx.lineJoin = 'round';   // the dark label stroke the other HUD labels use
      const y = G.UI_V2_ENABLED === true && touch && pl ? slotRow(w, h, pl, touch).y - 14 : h - 4;
      ctx.strokeText(hint, w / 2, y);
      ctx.fillStyle = 'rgba(180,200,230,.85)';
      ctx.fillText(hint, w / 2, y);
    }

  }

  // Co-op HUD.

  /* Show teammates' health below the local bar, off-screen arrows with names/distances, red flashing fallen-state warnings, and local revive progress. */
  function drawCoop(ctx, w, h, pl, px, top) {
    // The kit HUD answers false outside the playing phase (coop-hud.js draw): then the legacy bars and arrows below draw, so no phase has zero teammate indicator.
    if (G.CoopUIHud && G.CoopUIRender?.session() && G.CoopUIHud.draw(ctx, w, h, px, top)) return;
    const cam = G.Camera;
    const t = performance.now() / 1000;
    let y = top;
    ctx.textAlign = 'left';
    for (const m of G.Coop.mates) {
      if (!m.connected) continue;
      const o = m.pl;
      // Host only: m.link is false while that teammate's link is down (coop.js link handling); dim the row and mark the name with an ellipsis.
      const linkDown = m.link === false, alpha0 = ctx.globalAlpha;
      if (linkDown) ctx.globalAlpha = alpha0 * 0.5;
      ctx.font = F(800, 10);
      ctx.fillStyle = m.color;
      ctx.fillText(linkDown ? m.name + '…' : m.name, px, y + 9);
      const lx = px + 78;
      bar(ctx, lx, y + 1, 110, 8, o.dead ? 0 : o.hp / o.maxHp, o.dead ? '#ff5f6d' : '#5fe08a');
      if (o.dead) {
        ctx.font = F(800, 9);
        ctx.fillStyle = Math.sin(t * 8) > 0 ? '#ff8a96' : '#ffd0d5';
        ctx.fillText(G.L('ui.8f62daf993'), lx + 116, y + 9);
      }
      ctx.globalAlpha = alpha0;
      y += 15;
    }

    // Arrows toward off-screen teammates.
    for (const m of G.Coop.mates) {
      if (!m.connected) continue;
      const o = m.pl;
      const sx = (o.x - cam.left()) * cam.scale, sy = (o.y - o.bodyH * 0.5 - cam.top()) * cam.scale;
      if (sx > 0 && sx < w && sy > 0 && sy < h) continue;
      const M = 42;
      const ex = G.U.clamp(sx, M, w - M), ey = G.U.clamp(sy, M + 70, h - M - 80);
      const a = Math.atan2(sy - ey, sx - ex);
      const metres = Math.round(G.U.dist(pl.x, pl.y, o.x, o.y) / 32);
      const col = o.dead ? (Math.sin(t * 8) > 0 ? '#ff5f6d' : '#ffd0d5') : m.color;
      ctx.save();
      ctx.translate(ex, ey);
      if (m.link === false) ctx.globalAlpha *= 0.5;   // host only: a teammate whose link is down is dimmed, see the name suffix below
      // Arrow.
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.beginPath(); ctx.arc(0, 0, 17, 0, 6.2832); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 28, Math.sin(a) * 28);
      ctx.lineTo(Math.cos(a + 2.4) * 14, Math.sin(a + 2.4) * 14);
      ctx.lineTo(Math.cos(a - 2.4) * 14, Math.sin(a - 2.4) * 14);
      ctx.closePath(); ctx.fill();
      // Teammate initial inside the marker circle.
      ctx.font = F(800, 14);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.fillText(m.name.charAt(0).toUpperCase(), 0, 5);
      // Place the name and distance opposite the arrow to keep the label on-screen.
      const lx = -Math.cos(a) * 30, ly = -Math.sin(a) * 26 + 4;
      ctx.font = F(800, 12);
      const label = (o.dead ? G.L('ui.b8ebe41059') + m.name + (m.link === false ? '…' : '') + G.L('ui.e2c5e298fa') : m.name + (m.link === false ? '…' : '') + ' ') + '· ' + metres + G.L('text.a283e0834c');
      ctx.textAlign = Math.cos(a) > 0.3 ? 'right' : Math.cos(a) < -0.3 ? 'left' : 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)';
      ctx.strokeText(label, lx, ly);
      ctx.fillStyle = col;
      ctx.fillText(label, lx, ly);
      ctx.restore();
    }

    // Local player is down.
    if (pl.dead) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = F(800, 20);
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.75)';
      const msg = G.Coop.players().every(p => p.dead) ? G.L('ui.dfc48f007f') : G.L('ui.280c4dfacd');
      ctx.strokeText(msg, w / 2, h * 0.62);
      ctx.fillStyle = '#ffb0b8';
      ctx.fillText(msg, w / 2, h * 0.62);
      const f = (pl.reviveT || 0) / G.Player.REVIVE_TIME;
      if (f > 0) bar(ctx, w / 2 - 110, h * 0.62 + 12, 220, 10, f, '#5fe08a');
      ctx.restore();
    }
  }

  /* 1.3.1 Settings > Enemy health bars. Enemies show a thin bar after their first hit (js/entities/enemy.js, a pinned
     licensed component that stays unchanged); with the option off, a wounded enemy other than a boss is drawn as if unhurt
     for the length of its draw call, so neither the bar nor its icon offset appears. Bosses always keep their bar. */
  if (G.Enemy && G.Enemy.prototype && typeof G.Enemy.prototype.draw === 'function') {
    const enemyDraw = G.Enemy.prototype.draw;
    G.Enemy.prototype.draw = function (ctx) {
      if (this.boss || !(this.hp < this.maxHp) || G.Settings.get('mobHp') !== false) return enemyDraw.call(this, ctx);
      const hp = this.hp;
      this.hp = this.maxHp;
      try { return enemyDraw.call(this, ctx); } finally { this.hp = hp; }
    };
  }

  if (typeof G.Enemy?.prototype.drawSimulationPose === 'function') {
    // Paint over the pinned field rail inside its existing co-op pose transform.
    const drawPose = G.Enemy.prototype.drawSimulationPose;
    G.Enemy.prototype.drawSimulationPose = function (ctx) {
      const result = drawPose.call(this, ctx);
      if (!usesClearBar(this) || this.dead || this.visualTerminal || this.visualSuspended) return result;
      if (!this.boss && G.Settings.get('mobHp') === false) {
        fieldHp.delete(this);
        return result;
      }
      // Match the pinned renderer's fog boundary so silhouettes never expose HP.
      const player = G.Game.player;
      if (G.Weather.vignette > 0 && player && Math.hypot(this.x - player.x, this.y - player.y) > 160) return result;
      const f = G.U.clamp(this.hp / this.maxHp, 0, 1);
      const trail = clearTrail(fieldHp, this, f);
      if (this.boss || this.hp < this.maxHp) {
        const w = this.boss ? 90 : Math.max(22, this.r * 2);
        clearBar(ctx, this.x - w / 2, this.y - this.bodyH - 10, w, 3.4, 1, f, this.boss ? C.yellow : '#ff5f6d', trail);
      }
      return result;
    };
  }

  return { draw, drawCoop, roundRect, bar, chamfer, plaque, slant, slantBar, hpTrail, hpColor, palette: C, layout: () => lay, bossArrow: () => lastBossArrow, portrait: () => lastPortrait, dashGeom: () => lastDash, slotsGeom: () => lastSlots, dashShape, slotRow };
})();
