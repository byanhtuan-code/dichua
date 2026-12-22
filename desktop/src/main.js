'use strict';
// PokéTide desktop: one window on the online game. The page gets no Node access (contextIsolation, sandbox, no preload);
// the game keeps running while the window is minimized or behind other windows (no background throttling), so Auto goes on.
const { app, BrowserWindow, Menu, shell, dialog, session, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const background = require('./background');

const APP_NAME = 'PokéTide';
app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.poketide.desktop');

// Chromium side of "keep running in the background": no timer throttling, no renderer backgrounding, occlusion ignored.
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

const SELFTEST = process.env.POKETIDE_SELFTEST_OUT || '';
const DEV = !app.isPackaged;
// The self-check never touches the user's profile: its data lives next to its report.
if (SELFTEST) app.setPath('userData', path.join(path.dirname(path.resolve(SELFTEST)), 'selftest-userdata'));

// A second start only hands focus to the running window (second-instance below) and leaves.
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

let win = null;
let cfg = null;

// Quit: storage is flushed first, then Chromium shuts down. After Google's sign-in page had been open, that shutdown sometimes
// never returned (T106 test, about 1 run in 4). Once everything is flushed, a watchdog thread ends the process if shutdown
// takes longer than 8 s; it runs off the main thread because the main loop is the part that is stuck.
let flushed = false;
app.on('will-quit', e => {
  if (flushed) return;
  e.preventDefault(); flushed = true;
  const ses = session.defaultSession;
  Promise.allSettled([ses.cookies.flushStore(), Promise.resolve().then(() => ses.flushStorageData())]).finally(() => {
    try {
      const { Worker } = require('worker_threads');
      const w = new Worker('const a=new Int32Array(new SharedArrayBuffer(4));Atomics.wait(a,0,0,8000);process.kill(' + process.pid + ');', { eval: true });
      w.unref();
    } catch (err) { /* No watchdog: the normal shutdown still runs. */ }
    app.quit();
  });
});

/* ---------- window state ---------- */
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
// The window's size limits on a work area: 800×500 at most, never more than the area itself (a 720-DIP-wide scaled monitor
// must not get an 800-DIP window that spills onto its neighbour).
const MIN_W = 800, MIN_H = 500, DEF_W = 1280, DEF_H = 800;
function limitsFor(area) {
  return area ? { minWidth: Math.min(MIN_W, area.width), minHeight: Math.min(MIN_H, area.height) } : { minWidth: MIN_W, minHeight: MIN_H };
}
function primaryArea() {
  try {
    const d = typeof screen.getPrimaryDisplay === 'function' ? screen.getPrimaryDisplay() : screen.getAllDisplays()[0];
    return d && d.workArea;
  } catch (e) { return null; }
}
// Bounds for a new window: the saved ones fitted to the display they open on (or the primary one when that display is gone).
function fitBounds(saved) {
  const ok = n => Number.isFinite(n);
  const b = { x: saved.x, y: saved.y, width: saved.width | 0, height: saved.height | 0 };
  // Off-screen (a monitor that is gone): keep the size, let the OS place it.
  const home = ok(b.x) && ok(b.y) && screen.getAllDisplays().find(d => {
    const a = d.workArea;
    return b.x + 100 > a.x && b.y + 50 > a.y && b.x < a.x + a.width - 100 && b.y < a.y + a.height - 50;
  });
  if (!home) { delete b.x; delete b.y; }
  const area = home ? home.workArea : primaryArea();
  const lim = limitsFor(area);
  b.width = Math.max(lim.minWidth, b.width); b.height = Math.max(lim.minHeight, b.height);
  // Never larger than the work area (a saved 32767 px height came from an oversized window), and kept inside it.
  if (area) {
    b.width = Math.min(b.width, area.width); b.height = Math.min(b.height, area.height);
    if (home) {
      b.x = Math.max(area.x, Math.min(b.x, area.x + area.width - b.width));
      b.y = Math.max(area.y, Math.min(b.y, area.y + area.height - b.height));
    }
  }
  return { bounds: b, limits: lim };
}
function readState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if (!s || !Number.isFinite(s.width) || !Number.isFinite(s.height)) return null;
    return { ...fitBounds(s), maximized: !!s.maximized, fullscreen: !!s.fullscreen };
  } catch (e) { return null; }
}
function writeState() {
  if (!win || win.isDestroyed()) return;
  try {
    const b = win.getNormalBounds();
    fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized(), fullscreen: win.isFullScreen() }));
  } catch (e) { /* A lost window position is harmless. */ }
}

/* ---------- navigation policy ---------- */
// In the window: the game's own origin, and Google's sign-in origin (the game's Google login is a top-level redirect that returns
// here). Exact origins only; port 443 is implied by https. Everything else (Discord, Telegram, contact links, docs) opens in the
// system browser.
const AUTH_ORIGINS = Object.freeze(['https://accounts.google.com']);
function parse(raw) { try { return new URL(raw); } catch (e) { return null; } }
// The game's own pages: same scheme and origin as the configured URL. blob:, data:, filesystem: etc. are refused even though
// URL.origin reports the inner origin for some of them.
function isGameUrl(u) { return !!u && u.protocol === cfg.protocol && u.origin === cfg.origin; }
function isAuthUrl(u) { return !!u && u.protocol === 'https:' && AUTH_ORIGINS.includes(u.origin); }
function inWindow(raw) { const u = parse(raw); return isGameUrl(u) || isAuthUrl(u); }
function inAppPage(raw) { return isGameUrl(parse(raw)); }
function openOutside(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:' || u.protocol === 'tg:') shell.openExternal(u.href);
  } catch (e) { /* Not a URL: ignored. */ }
}

/* ---------- menu ---------- */
function about() {
  dialog.showMessageBox(win, {
    type: 'info', title: 'About ' + APP_NAME, buttons: ['OK'], noLink: true,
    message: APP_NAME + ' ' + app.getVersion(),
    detail: 'Desktop app for the online game at ' + cfg.origin + '\n\n' +
      'Electron ' + process.versions.electron + ', Chromium ' + process.versions.chrome + '\n' +
      'Third-party licences: LICENSE.electron.txt and LICENSES.chromium.html in the install folder.'
  });
}
function buildMenu() {
  const toggleFull = () => { if (win) win.setFullScreen(!win.isFullScreen()); };
  const tpl = [
    { label: 'Game', submenu: [
      // From the offline page (a data: URL) a reload must go back to the game, not reload the error page.
      { label: 'Reload', accelerator: 'F5', click: () => { if (win) { if (inAppPage(win.webContents.getURL())) win.webContents.reload(); else win.loadURL(cfg.url); } } },
      { label: 'Home', click: () => win && win.loadURL(cfg.url) },
      { label: 'Full screen', accelerator: 'F11', click: toggleFull },
      { type: 'separator' },
      { label: 'Zoom in', accelerator: 'CmdOrCtrl+=', click: () => win && win.webContents.setZoomLevel(win.webContents.getZoomLevel() + 0.5) },
      { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: () => win && win.webContents.setZoomLevel(win.webContents.getZoomLevel() - 0.5) },
      { label: 'Actual size', accelerator: 'CmdOrCtrl+0', click: () => win && win.webContents.setZoomLevel(0) },
      { type: 'separator' },
      { label: 'Quit', accelerator: 'Alt+F4', role: 'quit' }
    ] },
    { label: 'Help', submenu: [
      { label: 'Check for updates', click: () => checkUpdates(true) },
      { label: 'About ' + APP_NAME, click: about }
    ] }
  ];
  if (DEV) tpl.push({ label: 'Dev', submenu: [{ role: 'toggleDevTools' }] });
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

/* ---------- updates ---------- */
let updater = null;
function checkUpdates(manual) {
  if (!app.isPackaged || !cfg.updateUrl) {
    if (manual) dialog.showMessageBox(win, { type: 'info', message: 'Updates are not configured for this build.' });
    return;
  }
  try {
    if (!updater) {
      updater = require('electron-updater').autoUpdater;
      updater.setFeedURL({ provider: 'generic', url: cfg.updateUrl });
      updater.autoDownload = true;
      updater.autoInstallOnAppQuit = true;
      // "Restart now" = silent install, then the new version starts (T107): with no arguments the assisted installer would open
      // its wizard and not start the app again. "Later" leaves it to autoInstallOnAppQuit (silent, no restart).
      updater.on('update-downloaded', info => {
        dialog.showMessageBox(win, {
          type: 'info', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1, noLink: true,
          message: APP_NAME + ' ' + info.version + ' is ready', detail: 'It installs when you restart or quit the app.'
        }).then(r => { if (r.response === 0) updater.quitAndInstall(true, true); }).catch(() => {});
      });
      updater.on('error', () => { /* Offline or no feed yet: the game still runs; next start tries again. */ });
    }
    const p = updater.checkForUpdates();
    if (manual && p) p.then(r => {
      const v = r && r.updateInfo && r.updateInfo.version;
      if (!v || v === app.getVersion()) dialog.showMessageBox(win, { type: 'info', message: 'You have the latest version (' + app.getVersion() + ').' });
    }).catch(() => dialog.showMessageBox(win, { type: 'warning', message: 'Could not check for updates right now.' }));
    else if (p) p.catch(() => {});
  } catch (e) { /* Never let the updater take the game down. */ }
}

/* ---------- window ---------- */
function createWindow() {
  const st = readState();
  const first = st ? null : fitBounds({ width: DEF_W, height: DEF_H }); // no saved state: the default size, fitted to the primary display
  win = new BrowserWindow({
    title: APP_NAME,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#0a1430',
    ...(st || first).bounds,
    ...(st || first).limits,
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
      backgroundThrottling: false,
      devTools: DEV,
      spellcheck: false
    }
  });
  if (st && st.maximized) win.maximize();
  if (st && st.fullscreen) win.setFullScreen(true);
  win.once('ready-to-show', () => { if (!SELFTEST) win.show(); }); // The self-check stays hidden.

  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    // Popups never open inside the app: same-origin pages load in this window, the rest go to the system browser.
    if (inAppPage(url)) wc.loadURL(url); else openOutside(url);
    return { action: 'deny' };
  });
  background.attach(win, inAppPage);
  const guard = (e, url) => { if (!inWindow(url)) { e.preventDefault(); openOutside(url); } };
  wc.on('will-navigate', guard);
  wc.on('will-redirect', guard);
  wc.on('will-attach-webview', e => e.preventDefault());
  wc.on('page-title-updated', e => e.preventDefault()); // The title stays the app name.
  if (!DEV) wc.on('before-input-event', (e, input) => {
    const k = String(input.key || '').toUpperCase();
    if (input.type === 'keyDown' && (k === 'F12' || ((input.control || input.meta) && input.shift && (k === 'I' || k === 'J' || k === 'C')))) e.preventDefault();
  });

  // Crash-safe: a dead or hung page is reloaded, the app itself stays up.
  let lastCrash = 0;
  wc.on('render-process-gone', (e, d) => {
    if (d.reason === 'clean-exit') return;
    const now = Date.now(), fast = now - lastCrash < 30000; lastCrash = now;
    setTimeout(() => { if (win && !win.isDestroyed()) wc.loadURL(cfg.url); }, fast ? 5000 : 500);
  });
  win.on('unresponsive', () => {
    dialog.showMessageBox(win, { type: 'warning', buttons: ['Wait', 'Reload'], defaultId: 0, noLink: true, message: 'The game is not responding.' })
      .then(r => { if (r.response === 1 && win && !win.isDestroyed()) wc.reload(); }).catch(() => {});
  });
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    if (!isMain || code === -3) return; // -3: aborted by a newer navigation.
    const html = '<!doctype html><meta charset="utf-8"><title>PokéTide</title><body style="background:#0a1430;color:#fff;font:16px system-ui;display:grid;place-items:center;height:100vh;margin:0">' +
      '<div style="text-align:center"><p>Cannot reach the game right now.</p><p style="opacity:.7">' + String(desc).replace(/[<>&"]/g, '') + '</p>' +
      '<p>Check the connection, then press F5.</p></div>';
    wc.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {});
  });

  let saveTimer = null;
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(writeState, 500); };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, saveSoon);
  // Closing while a third-party page (Google sign-in) is open left Chromium hanging on quit (T106 test). Leave that page first.
  let leaving = false;
  win.on('close', e => {
    writeState();
    if (leaving || inAppPage(wc.getURL())) return;
    e.preventDefault(); leaving = true;
    const go = () => { if (win && !win.isDestroyed()) win.close(); };
    wc.once('did-finish-load', go); wc.once('did-fail-load', go);
    setTimeout(go, 3000);
    wc.loadURL('about:blank').catch(() => {});
  });
  win.on('closed', () => { win = null; });

  win.loadURL(cfg.url).catch(() => { /* did-fail-load shows the offline page. */ });
  if (SELFTEST) require('./selftest').run({ app, win, cfg, out: SELFTEST });
}

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
});

app.whenReady().then(() => {
  if (!primary) return;
  let packagedUpdateUrl = '';
  try { packagedUpdateUrl = require('../package.json').poketide.updateUrl || ''; } catch (e) { /* none */ }
  // Loopback http is allowed only in an unpackaged dev run; a release build cannot enable it.
  cfg = config.load({ argv: process.argv, env: process.env, userData: app.getPath('userData'), packagedUpdateUrl, dev: DEV });

  // Google refuses sign-in from pages whose user agent names an embedding framework; send the plain Chromium one.
  const ua = app.userAgentFallback.replace(/\s+Electron\/\S+/g, '').replace(/\s+(PokéTide|PokeTide|poketide-desktop)\/\S+/gi, '');
  app.userAgentFallback = ua;
  session.defaultSession.setUserAgent(ua);
  // The page may ask only for what a browser tab would grant silently; camera, mic, location etc. are refused.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['clipboard-sanitized-write', 'fullscreen', 'pointerLock'].includes(perm)));

  buildMenu();
  createWindow();
  if (!SELFTEST) setTimeout(() => checkUpdates(false), 10000);
});

app.on('web-contents-created', (e, contents) => {
  contents.on('will-attach-webview', ev => ev.preventDefault());
});
app.on('window-all-closed', () => app.quit());
