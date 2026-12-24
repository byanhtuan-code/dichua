// Mouse, keyboard and touch, turned into calls on the game.

import { settings } from './store.js';
import { mods, clamp } from './util.js';

export function wireInput({ canvas, game, hud, menu, hooks }) {
  const active = () => !menu.name && hooks.inGame();
  const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');
  const held = new Set();
  let edge = [0, 0], grab = null;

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

  // ---------------------------------------------------------- fingers

  const fingers = new Map();
  let mode = null, press = 0, spread = 0;
  const mid = () => { const f = [...fingers.values()]; return { x: f.reduce((a, p) => a + p.x, 0) / f.length, y: f.reduce((a, p) => a + p.y, 0) / f.length }; };
  const gap = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  function down(e) {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    clearTimeout(press);
    if (fingers.size === 1) {
      mode = 'tap';
      press = setTimeout(() => {
        if (mode !== 'tap') return;
        mode = 'box';
        navigator.vibrate?.(12);
        game.pointer(1, e.clientX, e.clientY, 0);
      }, 380);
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
    if (mode === 'tap' && Math.hypot(f.x - f.x0, f.y - f.y0) > 10) { mode = 'pan'; clearTimeout(press); }
    if (mode === 'box') { game.pointer(0, f.x, f.y, 0); return; }
    if (mode === 'pan' || mode === 'pinch') {
      const now = mid();
      game.pan(-(now.x - before.x) / innerHeight, (now.y - before.y) / innerHeight);
      if (fingers.size > 1) { const g = gap(); if (g > 10 && spread > 10) game.zoom(Math.log(g / spread) * 0.45, now.x, now.y); spread = Math.max(g, 10); }
    }
  }
  function up(e, cancelled) {
    const f = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    clearTimeout(press);
    if (!f) return;
    if (!cancelled && mode === 'tap') game.pointer(5, f.x, f.y, 0);
    if (!cancelled && mode === 'box') game.pointer(2, f.x, f.y, 0);
    mode = fingers.size === 1 ? 'pan' : fingers.size ? mode : null;
  }

  /** Every picture: keep scrolling while a key or an edge is held. */
  return () => {
    if (!active()) { game.scroll(0, 0); return; }
    let x = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0), y = (held.has('ArrowUp') ? 1 : 0) - (held.has('ArrowDown') ? 1 : 0);
    if (!x && !y && document.hasFocus()) [x, y] = edge;
    const v = 1.15 * settings.get('pace') * (x && y ? 0.75 : 1);
    game.scroll(x * v, y * v);
  };
}
