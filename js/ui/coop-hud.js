/* Canvas consumer of R2 projections. All clocks, positions, permissions and accepted camera transforms are external. */
G.CoopUIHud = (() => {
  const L = (k, ...a) => G.L('coop.ui.' + k, ...a);
  const read = (s, k) => { try { return typeof s?.[k] === 'function' ? s[k]() : null; } catch (e) { return null; } };
  const finite = x => typeof x === 'number' && Number.isFinite(x);
  const seconds = x => finite(x) && x >= 0 ? L('seconds', Math.ceil(x)) : '—';
  /* Elimination countdown label. p.reviveT is the RAISE progress in seconds (js/net/coop.js:1405 sends it, :1800 and :2748 set it), never a deadline, so
     "Elimination in {0}" read from it is wrong (0 s for an unhelped teammate, a held host stuck at 0 s). With the existing latch G.COOP_CONFIG.hudMarkers
     (default OFF) the label uses the real remaining window of G.Coop.down(uid) (host: its own model; guest: the host's last rvd/rvp report, coop.js:2970-2978) and
     is drawn only while a positive window is known; otherwise nothing is invented (no wire change). Latch off: the old text, byte for byte. */
  const windowSecs = uid => { try { const d = G.Coop?.down?.(uid); return d && finite(d.remainingMS) && d.remainingMS > 0 ? d.remainingMS / 1000 : null; } catch (e) { return null; } };
  const downLabel = p => {
    if (G.COOP_CONFIG?.hudMarkers !== true) return L('downLeft', seconds(p.reviveT));
    const s = windowSecs(p.id);
    return s === null ? null : L('downLeft', seconds(s));
  };
  function marker(ctx, w, h, point, text, color, textColor) {
    if (!point || !finite(point.x) || !finite(point.y) || typeof point.onScreen !== 'boolean') return;
    const margin = Math.min(42, w / 4, h / 4), x = Math.max(margin, Math.min(w - margin, point.x)), y = Math.max(margin + 50, Math.min(h - margin - 80, point.y));
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = color;
    if (!point.onScreen) {
      const a = Math.atan2(point.y - y, point.x - x); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill(); ctx.rotate(-a);
    } else { ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke(); }
    ctx.font = '700 12px system-ui'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#141028';
    const label = String(text).slice(0, 36); ctx.strokeText(label, 0, -12); ctx.fillStyle = textColor || color; ctx.fillText(label, 0, -12); ctx.restore();
  }
  // Null or disconnected entries never crash the lookup; any matching mate (connected or not) may supply the colour.
  // The edge badge carries the mate's player colour and 'name · N m' (1 tile = 1 m, as hud-map.js).
  // Host only: a mate whose link is down (G.Coop.mates[].link === false) gets a half-transparent colour and an ellipsis after the name; true or undefined is unchanged.
  const dimColor = c => { const h = /^#([0-9a-f]{6})$/i.exec(c || ''); return h ? `rgba(${parseInt(h[1].slice(0, 2), 16)},${parseInt(h[1].slice(2, 4), 16)},${parseInt(h[1].slice(4), 16)},.5)` : 'rgba(180,185,196,.5)'; };
  function mateMark(p, position, me) {
    const m = G.Coop?.mates?.find(q => q && q.uid === p.id), tile = 32;
    const d = finite(me?.x) && finite(me?.y) ? Math.round(Math.hypot(position.x - me.x, position.y - me.y) / tile) : null;
    const linkDown = m?.link === false, color = m?.color || '#70e6a0';
    return { color, linkDown, text: (p.name || L('player')) + (linkDown ? '…' : '') + (d === null ? '' : ' · ' + G.L('minimap.meters', d)) };
  }
  // Edge badge, always on in the kit path (no flag; COOP_HUD_MARKERS now gates only the minimap dots, js/ui/hud-map.js): the legacy teammate arrow of js/ui/hud.js:758-797 (dark disc, arrow, initial, label opposite the arrow),
  // kept clear of the minimap (G.HudMap.rect) and the dash button (G.HUD.dashGeom()) and spread apart so mates in one direction do not overlap.
  const EDGE_M = 42, STACK_GAP = 38, DISC_R = 17, ARROW_LEN = 28, RING_STEP = 6;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  /* No-go areas: the legacy rectangles for the badge centre (zones) plus the exact minimap rect and dash circle for the full rendered envelope (shapes). */
  function clearZones(w, h) {
    const zones = [], shapes = [], mm = G.HudMap?.rect, dash = G.HUD?.dashGeom?.();
    if (mm && finite(mm.x) && finite(mm.y) && finite(mm.size)) { zones.push({ x0: mm.x - 70, x1: w, y0: 0, y1: mm.y + mm.size + 22, push: 'down' }); shapes.push({ rect: true, x: mm.x, y: mm.y, w: mm.size, h: mm.size }); }
    if (dash && finite(dash.x) && finite(dash.y) && finite(dash.r)) { zones.push({ x0: dash.x - dash.r - 70, x1: w, y0: dash.y - dash.r - 24, y1: h, push: 'up' }); shapes.push({ rect: false, x: dash.x, y: dash.y, r: dash.r }); }
    return { zones, shapes };
  }
  /* items: [{ id, x, y }] off-screen screen points. Returns [{ id, ex, ey, a, crowded }] sorted by id (deterministic, no jitter between frames).
     A badge is accepted only where its whole rendered envelope (disc + the 28 px arrow pointing at the mate) is clear of the minimap and the dash button and
     at least STACK_GAP from every placed badge. When the preferred edge segment cannot fit it, the badge moves along the free ring (the inset screen border),
     nearest first; if even the ring is full the position with the widest spacing is used and 'crowded' is set (never a silent overlap at the same point). */
  function edgeLayout(w, h, items) {
    const { zones, shapes } = clearZones(w, h), lo = EDGE_M + 70, hi = h - EDGE_M - 80, placed = [];
    const inZone = (x, y) => zones.some(z => x > z.x0 && x < z.x1 && y > z.y0 && y < z.y1);
    const fit = (x, y) => { for (const z of zones) if (x > z.x0 && x < z.x1 && y > z.y0 && y < z.y1) y = clamp(z.push === 'down' ? z.y1 : z.y0, lo, hi); return y; };
    const ring = [];
    for (let x = EDGE_M; x <= w - EDGE_M; x += RING_STEP) { ring.push([x, lo]); ring.push([x, hi]); }
    for (let y = lo; y <= hi; y += RING_STEP) { ring.push([EDGE_M, y]); ring.push([w - EDGE_M, y]); }
    const envelopeClear = (x, y, it) => {
      if (inZone(x, y)) return false;
      const a = Math.atan2(it.y - y, it.x - x), tx = x + Math.cos(a) * ARROW_LEN, ty = y + Math.sin(a) * ARROW_LEN;
      if (inZone(tx, ty)) return false;
      for (const s of shapes) {
        if (s.rect) {
          const dx = Math.max(s.x - x, 0, x - (s.x + s.w)), dy = Math.max(s.y - y, 0, y - (s.y + s.h));
          if (Math.hypot(dx, dy) < DISC_R || (tx >= s.x && tx <= s.x + s.w && ty >= s.y && ty <= s.y + s.h)) return false;
        } else if (Math.hypot(x - s.x, y - s.y) < s.r + DISC_R || Math.hypot(tx - s.x, ty - s.y) < s.r) return false;
      }
      return true;
    };
    const spacing = (x, y) => placed.reduce((m, p) => Math.min(m, Math.hypot(p.ex - x, p.ey - y)), Infinity);
    for (const it of [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
      const ex = clamp(it.x, EDGE_M, w - EDGE_M), ey = fit(ex, clamp(it.y, lo, hi)), alongY = it.x < EDGE_M || it.x > w - EDGE_M;
      const cands = [];
      for (const k of [0, 1, -1, 2, -2, 3, -3]) cands.push(alongY ? [ex, fit(ex, clamp(ey + k * STACK_GAP, lo, hi))] : [clamp(ex + k * STACK_GAP, EDGE_M, w - EDGE_M), ey]);
      const near = [...ring].sort((p, q) => Math.hypot(p[0] - ex, p[1] - ey) - Math.hypot(q[0] - ex, q[1] - ey));
      const all = cands.concat(near);
      let pick = all.find(([x, y]) => envelopeClear(x, y, it) && spacing(x, y) >= STACK_GAP), crowded = false;
      if (!pick) {
        crowded = true;
        const clear = all.filter(([x, y]) => envelopeClear(x, y, it));
        pick = (clear.length ? clear : all).reduce((b, p) => (spacing(p[0], p[1]) > spacing(b[0], b[1]) ? p : b));
      }
      placed.push({ id: it.id, ex: pick[0], ey: pick[1], a: Math.atan2(it.y - pick[1], it.x - pick[0]), crowded });
    }
    return placed;
  }
  function drawBadges(ctx, w, h, items) {
    const now = typeof performance !== 'undefined' ? performance.now() / 1000 : 0;
    for (const p of edgeLayout(w, h, items)) {
      const it = items.find(i => i.id === p.id), a = p.a, state = it.down ? (Math.sin(now * 8) > 0 ? '#ff5f6d' : '#ffd0d5') : it.color, col = it.linkDown ? dimColor(state) : state;   // link opacity is applied after the state hue/blink is chosen
      ctx.save(); ctx.translate(p.ex, p.ey);
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 28, Math.sin(a) * 28); ctx.lineTo(Math.cos(a + 2.4) * 14, Math.sin(a + 2.4) * 14); ctx.lineTo(Math.cos(a - 2.4) * 14, Math.sin(a - 2.4) * 14);
      ctx.closePath(); ctx.fill();
      ctx.font = '700 14px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText(it.initial, 0, 5);
      ctx.font = '700 12px system-ui'; ctx.textAlign = Math.cos(a) > 0.3 ? 'right' : Math.cos(a) < -0.3 ? 'left' : 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)';
      const lx = -Math.cos(a) * 30, ly = -Math.sin(a) * 26 + 4;
      ctx.strokeText(it.label, lx, ly); ctx.fillStyle = col; ctx.fillText(it.label, lx, ly);
      ctx.restore();
    }
  }
  function draw(ctx, w, h, px = 12, top = 110) {
    const session = G.CoopUIRender?.session(), lobby = read(session, 'lobby');
    if (!lobby || typeof lobby.generation !== 'string' || lobby.phase !== 'playing' || !G.CoopUIV1) return false;
    const v = G.CoopUIV1.view(); if (!v.me) return false;
    const generation = lobby.generation, pos = read(session, 'positions'), rev = read(session, 'revives'), losses = read(session, 'connectionLosses');
    const toScreen = G.CoopUIRender.hooks().toScreen;
    const positions = pos?.generation === generation && typeof pos.cameraVersion === 'string' ? pos : null;
    const screen = (x, y) => {
      if (!positions || typeof toScreen !== 'function' || !finite(x) || !finite(y)) return null;
      try { return toScreen(x, y, positions.cameraVersion); } catch (e) { return null; }
    };
    ctx.save();
    try {
      let y = top;
      const badges = [];
      for (const p of v.players) {
        if (p.id === v.me) continue;
        ctx.fillStyle = '#112955'; ctx.fillRect(px, y, Math.min(230, w - px - 12), 51);
        const portrait = p.dex === null ? null : G.Sprites?.portrait?.(p.dex, false);
        if (portrait?.ready) { ctx.imageSmoothingEnabled = false; ctx.drawImage(portrait.img, px + 5, y + 5, 36, 36); }
        ctx.font = '700 12px system-ui'; ctx.textAlign = 'left'; ctx.fillStyle = '#fff';
        ctx.fillText((p.name || L('player')).slice(0, 22), px + 46, y + 13);
        ctx.fillText(L('level', p.level === null ? '—' : Math.round(p.level)), px + 46, y + 28);
        ctx.fillStyle = '#141028'; ctx.fillRect(px + 46, y + 33, 150, 6);
        if (p.hp !== null && p.hpMax > 0) { ctx.fillStyle = p.state === 'alive' ? '#5fe08a' : '#ff9aa6'; ctx.fillRect(px + 46, y + 33, 150 * Math.min(1, p.hp / p.hpMax), 6); }
        if (p.state === 'down') { ctx.fillStyle = '#ffd23f'; const t = downLabel(p); if (t !== null) ctx.fillText(t, px + 46, y + 49); }
        else if (p.state === 'out' || p.state === 'spectating') { ctx.fillStyle = '#cbdbf6'; ctx.fillText(L(p.state), px + 46, y + 49); }
        y += 56;
      }
      for (const p of v.players) {
        const position = positions?.players?.find(r => r.id === p.id);
        const proven = position?.fresh === true && finite(position.ageMs) && position.ageMs >= 0 && Number.isSafeInteger(position.sourceEpoch) && Number.isSafeInteger(position.sourceSeq);
        if (proven && p.id !== v.me) {
          const point = screen(position.x, position.y);
          if (point?.onScreen === false && finite(point.x) && finite(point.y)) {
            { const mk = mateMark(p, position, positions.players.find(r => r.id === v.me) || G.Game?.player); badges.push({ id: p.id, x: point.x, y: point.y, label: mk.text, initial: ([...(p.name || L('player'))][0] || '?').toUpperCase(), down: p.state === 'down', color: p.state === 'alive' ? mk.color : '#ff9aa6', linkDown: mk.linkDown }); }
          }
        }
        const revive = rev?.generation === generation ? rev.rows?.find(r => r.id === p.id) : null;
        const fall = position?.fallen;
        const episode = p.state === 'down' && revive?.valid === true && typeof revive.downEpoch === 'string' && fall?.valid === true && fall.downEpoch === revive.downEpoch;
        if (episode && proven) marker(ctx, w, h, screen(fall.x, fall.y), L('downLeft', seconds(revive.downLeftS)), '#ffd23f');
        if (p.id === v.me && p.state === 'down') {
          ctx.fillStyle = '#ffd23f'; ctx.textAlign = 'center'; ctx.font = '700 14px system-ui';
          const t = downLabel(p); if (t !== null) ctx.fillText(t, w / 2, h - 195);
        }
        if (p.id === v.me && episode && proven && finite(revive.helpProgress) && revive.helpProgress >= 0 && revive.helpProgress <= 1) {
          const bw = Math.min(220, w - 32), x = (w - bw) / 2;
          ctx.fillStyle = '#112955'; ctx.fillRect(x, h - 170, bw, 9); ctx.fillStyle = '#5fe08a'; ctx.fillRect(x, h - 170, bw * revive.helpProgress, 9);
          ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(L('helpLeft', seconds(revive.helpLeftS)), w / 2, h - 178);
        }
        const loss = losses?.generation === generation ? losses.rows?.find(r => r.id === p.id && r.valid === true) : null;
        if (loss && finite(loss.lostS) && loss.lostS > 0 && finite(loss.leftS)) {
          ctx.fillStyle = '#ff9aa6'; ctx.textAlign = 'center'; ctx.fillText(L('connectionLeft', p.name, seconds(loss.leftS)), w / 2, y + 12); y += 18;
        }
      }
      if (badges.length) drawBadges(ctx, w, h, badges);
      for (const p of v.pings) marker(ctx, w, h, screen(p.x, p.y), L('ping' + p.kind), '#ffd23f');
      const pause = v.pause;
      if (pause.state === 'paused' || pause.state === 'voting') {
        ctx.font = '700 14px system-ui'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
        ctx.fillText(L(pause.state === 'paused' ? 'pausedFor' : 'pauseVotes', seconds(pause.leftS), finite(pause.votes) ? pause.votes : '—', finite(pause.need) ? pause.need : '—'), w / 2, h - 210);
      }
    } finally { ctx.restore(); }
    return true;
  }
  return { draw, marker };
})();
