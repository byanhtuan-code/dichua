'use strict';
// Minimized windows get no paint frames from Windows, so requestAnimationFrame drops to about 1 per second even with background
// throttling off, and a frame-driven game loop nearly stops. While the window is minimized or hidden, each animation-frame request
// is also backed by a ~60 Hz timer (timers are not throttled in this app); whichever fires first runs the callback once.
// The game's code is unchanged: this wraps the page's requestAnimationFrame/cancelAnimationFrame from the outside.
const SHIM = `(() => {
  if (window.__ptDesktopBg) return true;
  const nativeRaf = window.requestAnimationFrame.bind(window), nativeCancel = window.cancelAnimationFrame.bind(window);
  const pending = new Map(); let seq = 0, bg = false;
  const arm = (id, p) => { if (bg && !p.timer) p.timer = setTimeout(() => p.run(performance.now()), 16); };
  window.requestAnimationFrame = function (cb) {
    const id = ++seq;
    const p = { timer: 0, native: 0, run: t => {
      if (!pending.has(id)) return;
      pending.delete(id); nativeCancel(p.native); clearTimeout(p.timer);
      cb(t);
    } };
    pending.set(id, p);
    p.native = nativeRaf(p.run);
    arm(id, p);
    return id;
  };
  window.cancelAnimationFrame = function (id) {
    const p = pending.get(id); if (!p) return;
    pending.delete(id); nativeCancel(p.native); clearTimeout(p.timer);
  };
  window.__ptDesktopBg = on => { bg = !!on; if (bg) pending.forEach((p, id) => arm(id, p)); return bg; };
  return true;
})()`;

function attach(win, isAppPage) {
  const wc = win.webContents;
  const background = () => win.isMinimized() || !win.isVisible();
  const sync = () => {
    if (win.isDestroyed() || !isAppPage(wc.getURL())) return;
    wc.executeJavaScript('window.__ptDesktopBg && window.__ptDesktopBg(' + background() + ')', false).catch(() => {});
  };
  wc.on('dom-ready', () => {
    if (!isAppPage(wc.getURL())) return;
    wc.executeJavaScript(SHIM, false).then(sync).catch(() => {});
  });
  for (const ev of ['minimize', 'restore', 'hide', 'show']) win.on(ev, sync);
}

module.exports = { attach, SHIM };
