/* Application startup. */
(() => {
  // If a source file fails to load, for example on an interrupted mobile connection,
  // show an error instead of starting with an incomplete game.
  const NEED = ['U', 'I18n', 'Settings', 'DB', 'Audio', 'Input', 'Touch', 'Sprites', 'Camera', 'Moves', 'Enemies', 'Upgrades', 'Items',
                'Eggs', 'EggsUI', 'World', 'FX', 'Projectiles', 'EnemyMgr', 'Pickups', 'Player', 'Combat', 'Spawner', 'LevelUp', 'Gacha',
                'Rift', 'Weather', 'Progress', 'Hazards', 'Social', 'Net', 'Coop', 'Ranking', 'Icons', 'UI', 'HUD',
                'MenuUI', 'RunUI', 'SettingsUI', 'Game', 'Flow',
                'Moves12Data', 'Moves12Text', 'Moves12Combat', 'Moves12Art', 'Moves12Bridge', 'SimClock'];
  function broken() {
    // Production builds keep G private inside the bundle; see tools/build.js.
    const miss = NEED.filter(k => typeof G !== 'object' || !G[k]);
    if (!miss.length) return false;
    const el = document.getElementById('boot');
    el.innerHTML = G.L ? G.L('boot.failed') : '<button onclick="location.reload()">↻</button>';
    console.warn('[Startup] missing:', miss.join(', '));
    return true;
  }

  // Maintenance prevents entry or startup while servers are being migrated.
  // Pause writes while account or save data is being copied.
  // Use the dev query parameter for local testing.
  const MAINTENANCE = false;
  function maintenance() {
    if (!MAINTENANCE) return false;
    const el = document.getElementById('boot');
    el.innerHTML = G.L('boot.maintenance',G.GAME_NAME);
    return true;
  }

  // 27.10 (owner): someone else's frame, decided by js/core/lang-boot.js before anything loads.
  const FOREIGN = !!window.PT_FOREIGN_FRAME;
  // Nothing starts in someone else's frame (no save, cloud, run or service worker): only the way to the official site.
  function frameScreen() {
    const el = document.getElementById('boot'), host = new URL(G.LINKS.site).host;
    const box = document.createElement('div'), text = document.createElement('p'), link = document.createElement('a');
    text.textContent = G.L('frame.official', host);
    link.className = 'btn gold'; link.href = G.LINKS.site; link.target = '_blank'; link.rel = 'noopener';
    link.textContent = G.L('frame.open', host);
    box.className = 'boot-in'; box.append(text, link);
    el.replaceChildren(box);
    el.classList.add('frame-guard');
  }

  function boot() {
    if (FOREIGN) { frameScreen(); return; }
    if (maintenance()) return;
    if (broken()) return;
    document.title = G.GAME_NAME;
    document.querySelector('meta[name="description"]').content = G.L('meta.description');
    document.querySelectorAll('[data-game-name]').forEach(el => el.textContent = G.GAME_NAME);
    G.I18n.startDom();
    // Wait for the pixel font to avoid layout shifts on first render.
    // 1.1a, 1.15b: the Cyrillic face (Fusion Pixel subset) loads only for Cyrillic text; ask for it too so canvas text is right from the first frame.
    // 31.10: Traditional Chinese has its own subset (assets/fonts/cjk-zh-Hant.css); the sample text selects the right faces.
    const CJK_SAMPLE = { zh: '简体中文', 'zh-Hant': '繁體中文', ja: '日本語' };
    const sample = CJK_SAMPLE[G.I18n.lang];
    const cjk = sample && document.fonts?.load ? [document.fonts.load('16px Pixelify', sample), document.fonts.load('700 16px Pixelify', sample)] : [];
    let plate;
    if (G.UI_V2_ENABLED === true && document.fonts?.load) {
      let deadline;
      plate = Promise.race([
        document.fonts.load('800 16px "Plate Rounded"').catch(() => {}),
        new Promise(resolve => { deadline = setTimeout(resolve, 1500); })
      ]).finally(() => clearTimeout(deadline));
    }
    const ready = document.fonts && document.fonts.load ? Promise.all([document.fonts.load('16px Pixelify'), document.fonts.load('700 16px Pixelify', 'Жж'), ...cjk]) : Promise.resolve();
    // Move art never blocks the game: a failure is logged and the game starts with the procedural effects.
    const fontsReady = ready.catch(() => {});
    (plate ? Promise.all([fontsReady, plate]) : fontsReady).then(() => {
      Promise.resolve().then(() => G.Moves12Bridge.ready()).catch(error => console.error('[moves12 art]', error));
      G.Flow.boot();
    });
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', boot);
  else boot();

  // Register the installable PWA only over HTTP(S), not local file URLs.
  if (!FOREIGN && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('[PWA]', e.message)));
  }
})();
