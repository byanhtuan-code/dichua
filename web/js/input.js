// Mouse, keyboard and touch, turned into calls on the game.

import { settings } from './store.js';
import { $, el, mods, clamp } from './util.js';

const MOB_ICONS = {
  box: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="4 2.6"/><circle cx="9.5" cy="10" r="1.7" fill="currentColor"/><circle cx="14.5" cy="14" r="1.7" fill="currentColor"/></svg>',
  order: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2.3" fill="currentColor"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  army: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 19.5l5.5-5.5M19.5 4.5l-9.5 9.5M14.5 4.5h5v5M19.5 19.5l-5.5-5.5M4.5 4.5l5.5 5.5M9.5 4.5h-5v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  clear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
};

export function wireInput({ canvas, game, hud, menu, hooks }) {
  const active = () => !menu.name && hooks.inGame();
  const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');
  const isTouchDevice = () => matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 820;
  const held = new Set();
  let edge = [0, 0], grab = null;

  // ---------------------------------------------------------- mobile HUD controls

  let touchTool = null; // null (thong minh) | 'box' (quet chon) | 'order' (ra lenh chuot phai)
  let lastCursor = '', lastSelFlag = false, lastMobSync = 0;

  const ripple = (x, y, kind = 'tap') => {
    const r = el(`div.touch-ripple.${kind}`, { style: { left: `${x}px`, top: `${y}px` } });
    document.body.append(r);
    setTimeout(() => r.remove(), 420);
  };

  const setTouchTool = (next) => {
    touchTool = touchTool === next ? null : next;
    mobPad.dataset.tool = touchTool ?? '';
    for (const b of mobPad.querySelectorAll('[data-mob]')) {
      b.classList.toggle('active', b.dataset.mob === touchTool);
    }
  };

  const buildCenter = () => [Math.round(innerWidth * 0.5), Math.round(innerHeight * 0.42)];

  const clearSelection = () => {
    setTouchTool(null);
    game.pointer(4, 0, 0, 0);
    const cur = hud.d?.state?.cursor;
    if (cur) {
      game.pointer(3, 0, 0, 0);
      game.key('Escape', 0);
      return;
    }
    const handled = game.key('Escape', 0);
    if (!handled && hud.d?.sel) {
      // Fallback bo chon bang click vao goc mep ngoai
      game.pointer(1, 2, 2, 0);
      game.pointer(2, 2, 2, 0);
    }
  };

  const selectScreenArmy = () => {
    setTouchTool(null);
    game.pointer(4, 0, 0, 0);
    if (hud.d?.state?.cursor) {
      game.pointer(3, 0, 0, 0);
      game.key('Escape', 0);
    }
    const m = 8;
    game.pointer(1, m, m, 0);
    game.pointer(0, innerWidth - m, innerHeight - m, 0);
    game.pointer(2, innerWidth - m, innerHeight - m, 0);

    // Kiem tra sau 1 frame de dam bao chi giu quan chien dau (khong keo nham Kien Tho)
    requestAnimationFrame(() => {
      const sel = hud.d?.sel;
      const onlyWorkers = sel && (sel.icon === 'u0' || (Array.isArray(sel.many) && sel.many.length > 0 && sel.many.every((x) => x[1] === 0)));
      const isBuilding = sel && /^b\d+/.test(sel.icon ?? '');
      if (!sel || onlyWorkers || isBuilding) {
        if (onlyWorkers || isBuilding) {
          if (!game.key('Escape', 0)) {
            game.pointer(1, 2, 2, 0);
            game.pointer(2, 2, 2, 0);
          }
        }
        const totalArmy = hud.d?.top?.army ?? 0;
        hud.note?.({
          text: totalArmy > 0
            ? 'Không có quân chiến đấu trong khung hình. Bấm nút Quân rảnh trên bản đồ để nhảy tới.'
            : 'Bạn chưa có quân chiến đấu. Hãy xây Hố Luyện Hàm để chiêu mộ.',
          kind: 'warn',
        });
      }
    });
  };

  const mobPad = el('div', { id: 'mob-pad', class: 'mob-only-ctrl' },
    el('button', { type: 'button', data: { mob: 'box' }, title: 'Quét chọn quân', html: `${MOB_ICONS.box}<span>Quét</span>` }),
    el('button', { type: 'button', data: { mob: 'order' }, title: 'Chế độ ra lệnh', html: `${MOB_ICONS.order}<span>Lệnh</span>` }),
    el('button', { type: 'button', data: { mob: 'army' }, title: 'Chọn quân chiến đấu trên màn hình', html: `${MOB_ICONS.army}<span>Quân</span>` }),
    el('button', { type: 'button', data: { mob: 'clear' }, title: 'Hủy chọn nhanh', html: `${MOB_ICONS.clear}<span>Hủy</span>` }),
  );

  const mobAction = el('div', { id: 'mob-action', class: 'plate mob-only-ctrl', hidden: true },
    el('span.mob-act-msg', {}),
    el('button.btn.gold.tiny', { type: 'button', data: { mobact: 'place' } }, 'Đặt tại đây'),
    el('button.btn.tiny', { type: 'button', data: { mobact: 'cancel' } }, 'Hủy'),
  );
  const mobActMsg = $('.mob-act-msg', mobAction);
  const mobActPlace = $('[data-mobact="place"]', mobAction);

  mobPad.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    const b = e.target.closest('[data-mob]');
    if (!b || !active()) return;
    e.preventDefault();
    hooks.sound?.('click');
    const act = b.dataset.mob;
    if (act === 'box') setTouchTool('box');
    else if (act === 'order') setTouchTool('order');
    else if (act === 'army') selectScreenArmy();
    else if (act === 'clear') clearSelection();
  });

  mobAction.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    const b = e.target.closest('[data-mobact]');
    if (!b || !active()) return;
    e.preventDefault();
    hooks.sound?.('click');
    if (b.dataset.mobact === 'place') {
      const [cx, cy] = buildCenter();
      game.pointer(0, cx, cy, 0);
      game.pointer(1, cx, cy, 0);
      game.pointer(2, cx, cy, 0);
      ripple(cx, cy, 'order');
    } else {
      clearSelection();
    }
  });

  hud.root.append(mobPad, mobAction);

  const syncMobileUi = (now) => {
    if (now - lastMobSync < 120) return;
    lastMobSync = now;
    const cur = hud.d?.state?.cursor || '';
    const hasSel = !!hud.d?.sel;
    if (cur !== lastCursor || hasSel !== lastSelFlag) {
      lastCursor = cur;
      lastSelFlag = hasSel;
      const clearBtn = $('[data-mob="clear"]', mobPad);
      if (clearBtn) clearBtn.classList.toggle('lit', hasSel || !!cur || !!touchTool);
      const orderBtn = $('[data-mob="order"]', mobPad);
      if (orderBtn) orderBtn.classList.toggle('ready', hasSel && !cur);

      if (isTouchDevice() && (cur === 'build' || cur === 'attack' || cur === 'ping')) {
        mobAction.hidden = false;
        mobActPlace.hidden = cur !== 'build';
        mobActMsg.textContent = cur === 'build'
          ? 'Kéo bản đồ căn vị trí xanh rồi bấm Đặt, hoặc chạm đất'
          : cur === 'attack' ? 'Chạm điểm tiến công trên bản đồ' : 'Chạm vị trí muốn đánh dấu';
        if (cur === 'build') {
          const [cx, cy] = buildCenter();
          game.pointer(0, cx, cy, 0);
        }
      } else {
        mobAction.hidden = true;
      }
    }
  };

  // ---------------------------------------------------------- mouse

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (!active()) return;
    canvas.focus({ preventScroll: true });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    if (e.pointerType === 'touch') return down(e);
    if (e.button === 0) game.pointer(1, e.clientX, e.clientY, mods(e));
    if (e.button === 2) game.pointer(3, e.clientX, e.clientY, mods(e));
    if (e.button === 1) { grab = { turn: e.altKey }; canvas.classList.add('grab'); e.preventDefault(); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!active()) return;
    if (e.pointerType === 'touch') return drag(e);
    if (grab) {
      if (grab.turn) game.turn(e.movementX * 0.006);
      else game.pan(-e.movementX / innerHeight, e.movementY / innerHeight);
      return;
    }
    game.pointer(0, e.clientX, e.clientY, mods(e));
  });
  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') return up(e);
    if (e.button === 0 && active()) game.pointer(2, e.clientX, e.clientY, mods(e));
    if (e.button === 1) { grab = null; canvas.classList.remove('grab'); }
  });
  canvas.addEventListener('pointercancel', (e) => { if (e.pointerType === 'touch') up(e, true); game.pointer(4, 0, 0, 0); grab = null; });
  addEventListener('wheel', (e) => {
    if (!active() || e.target.closest?.('#feed')) return;
    e.preventDefault();
    const px = e.deltaY * [1, 34, 400][e.deltaMode];
    game.zoom(-clamp(px, -300, 300) / (e.ctrlKey ? 260 : 1300), e.clientX, e.clientY);
  }, { passive: false });

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !settings.get('edge')) { edge = [0, 0]; return; }
    const m = 3;
    edge = [e.clientX <= m ? -1 : e.clientX >= innerWidth - 1 - m ? 1 : 0, e.clientY <= m ? 1 : e.clientY >= innerHeight - 1 - m ? -1 : 0];
  });
  document.addEventListener('mouseleave', () => { edge = [0, 0]; });
  addEventListener('blur', () => { held.clear(); edge = [0, 0]; });

  // ---------------------------------------------------------- keys

  const PACE = [0.5, 1, 1.5, 2, 3, 4];
  const pace = (d) => {
    const now = hud.d.state.speed ?? 1, i = PACE.findIndex((p) => p >= now - 0.01);
    game.option('speed', PACE[clamp((i < 0 ? PACE.length - 1 : i) + d, 0, PACE.length - 1)]);
  };
  hooks.speed = () => { const i = PACE.findIndex((p) => p >= (hud.d.state.speed ?? 1) - 0.01); game.option('speed', PACE[(i + 1) % PACE.length]); };

  addEventListener('keydown', (e) => {
    if (typing()) return;
    if (menu.name) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        if (menu.name === 'pause') hooks.resume();
        else if (menu.name === 'end') hooks.resume();
        else if (['guide', 'settings', 'load', 'online'].includes(menu.name)) menu.back();
        else return;
        e.preventDefault();
      }
      return;
    }
    if (!hooks.inGame() || document.querySelector('dialog[open]')) return;
    if (/^Arrow/.test(e.code)) { held.add(e.code); e.preventDefault(); return; }
    if (e.code === 'Tab') { e.preventDefault(); return; }
    if (e.repeat && !/^Key[QWERTASDFGZXCVB]$/.test(e.code)) return;
    switch (e.code) {
      case 'Enter': case 'NumpadEnter': if (hooks.online()) hud.talk(true); e.preventDefault(); return;
      case 'F10': hooks.menu(); e.preventDefault(); return;
      case 'KeyP': case 'Pause': hooks.pause(); e.preventDefault(); return;
      case 'Equal': case 'NumpadAdd': pace(1); return;
      case 'Minus': case 'NumpadSubtract': pace(-1); return;
      case 'BracketLeft': game.turn(-0.26); return;
      case 'BracketRight': game.turn(0.26); return;
      case 'Backspace': game.straighten(); e.preventDefault(); return;
    }
    if (game.key(e.code, mods(e))) e.preventDefault();
    else if (e.code === 'Escape') { hooks.menu(); e.preventDefault(); }
  });
  addEventListener('keyup', (e) => held.delete(e.code));

  // ---------------------------------------------------------- fingers (mobile optimized)

  const fingers = new Map();
  let mode = null, press = 0, spread = 0, lastTap = { t: 0, x: 0, y: 0 };
  const mid = () => { const f = [...fingers.values()]; return { x: f.reduce((a, p) => a + p.x, 0) / f.length, y: f.reduce((a, p) => a + p.y, 0) / f.length }; };
  const gap = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

  function down(e) {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    clearTimeout(press);
    if (fingers.size === 1) {
      if (touchTool === 'box') {
        mode = 'box';
        navigator.vibrate?.(10);
        ripple(e.clientX, e.clientY, 'box');
        game.pointer(1, e.clientX, e.clientY, 0);
        return;
      }
      mode = 'tap';
      press = setTimeout(() => {
        if (mode !== 'tap') return;
        mode = 'box';
        navigator.vibrate?.(12);
        ripple(e.clientX, e.clientY, 'box');
        game.pointer(1, e.clientX, e.clientY, 0);
      }, 240);
    } else {
      if (mode === 'box') game.pointer(4, 0, 0, 0);
      mode = 'pinch';
      spread = Math.max(gap(), 10);
    }
  }

  function drag(e) {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const before = mid();
    f.x = e.clientX; f.y = e.clientY;
    if (mode === 'tap' && Math.hypot(f.x - f.x0, f.y - f.y0) > 12) { mode = 'pan'; clearTimeout(press); }
    if (mode === 'box') { game.pointer(0, f.x, f.y, 0); return; }
    if (mode === 'pan' || mode === 'pinch') {
      const now = mid();
      const base = Math.max(360, Math.min(innerWidth, innerHeight));
      game.pan(-(now.x - before.x) / base, (now.y - before.y) / base);
      if (fingers.size > 1) {
        const g = gap();
        if (g > 10 && spread > 10) game.zoom(Math.log(g / spread) * 0.45, now.x, now.y);
        spread = Math.max(g, 10);
      } else if (hud.d?.state?.cursor === 'build') {
        const [cx, cy] = buildCenter();
        game.pointer(0, cx, cy, 0);
      }
    }
  }

  function up(e, cancelled) {
    const f = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    clearTimeout(press);
    if (!f) return;
    if (!cancelled && mode === 'tap') {
      const cur = hud.d?.state?.cursor;
      const nowT = performance.now();
      const dbl = !cur && touchTool !== 'order' && (nowT - lastTap.t < 300) && Math.hypot(f.x - lastTap.x, f.y - lastTap.y) < 34;

      if (cur === 'build' || cur === 'attack' || cur === 'ping') {
        game.pointer(0, f.x, f.y, 0);
        game.pointer(5, f.x, f.y, 0);
        ripple(f.x, f.y, 'order');
      } else if (touchTool === 'order') {
        game.pointer(0, f.x, f.y, 0);
        game.pointer(3, f.x, f.y, 0);
        ripple(f.x, f.y, 'order');
      } else if (dbl) {
        game.pointer(1, f.x, f.y, 0);
        game.pointer(2, f.x, f.y, 0);
        ripple(f.x, f.y, 'box');
        lastTap.t = 0;
      } else {
        game.pointer(0, f.x, f.y, 0);
        game.pointer(5, f.x, f.y, 0);
        ripple(f.x, f.y, 'tap');
        lastTap = { t: nowT, x: f.x, y: f.y };
      }
    }
    if (!cancelled && mode === 'box') {
      game.pointer(2, f.x, f.y, 0);
      if (touchTool === 'box') setTouchTool(null);
    }
    mode = fingers.size === 1 ? 'pan' : fingers.size ? mode : null;
  }

  /** Every picture: keep scrolling while a key or an edge is held, plus sync mobile controls. */
  return () => {
    if (!active()) {
      game.scroll(0, 0);
      mobAction.hidden = true;
      return;
    }
    syncMobileUi(performance.now());
    let x = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0), y = (held.has('ArrowUp') ? 1 : 0) - (held.has('ArrowDown') ? 1 : 0);
    if (!x && !y && document.hasFocus()) [x, y] = edge;
    const v = 1.15 * settings.get('pace') * (x && y ? 0.75 : 1);
    game.scroll(x * v, y * v);
  };
}